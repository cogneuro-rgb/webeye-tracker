// Analysis of the clinical modules: 9 gaze positions, pupillary light reflex, fatigable ptosis, VOR, convergence,
// antisaccades, blink rate, object tracking among distractors and the red-cyan diplopia chart.
import { approxDeg, median as med0 } from './gaze.js';
import { indexRange, detectSaccades, nystagmusAxis } from './analysis.js';
import { classifyNystagmus } from './nystagmus.js';
import { analyseSVV, analyseOTR, vmisText, VMIS_FLAG } from './analysis3.js';
import { analyseLateropulsion, analyseHIT, analyseCover, analyseHINTS } from './analysis4.js';

export const IRIS_MM = 11.7;
const fin = Number.isFinite;
const median = (a) => med0(a.filter(fin));
const mean = (a) => { const f = a.filter(fin); return f.length ? f.reduce((s, x) => s + x, 0) / f.length : NaN; };
const quant = (a, q) => { const f = a.filter(fin).sort((x, y) => x - y); return f.length ? f[Math.min(f.length - 1, Math.max(0, Math.round(q * (f.length - 1))))] : NaN; };
const f1 = (x, d = 1) => (fin(x) ? (+x).toFixed(d) : '–');
const pct = (x) => (fin(x) ? `${Math.round(x * 100)}%` : '–');
const sgnTxt = (x, d = 1) => (fin(x) ? `${x > 0 ? '+' : ''}${(+x).toFixed(d)}` : '–');
const PD = (deg) => 100 * Math.tan(deg * Math.PI / 180);

// Positions are given from the subject's point of view (R = subject's right). sx/sy: direction (+x right, +y down).
export const GAZE9 = {
  C: { name: 'Primary position', short: 'Primary', sx: 0, sy: 0, yoke: 'straight ahead' },
  R: { name: 'Right gaze', short: 'Right', sx: 1, sy: 0, yoke: 'R lateral rectus · L medial rectus' },
  UR: { name: 'Up-right gaze', short: 'Up-right', sx: 1, sy: -1, yoke: 'R superior rectus · L inferior oblique' },
  U: { name: 'Up gaze', short: 'Up', sx: 0, sy: -1, yoke: 'elevators: SR + IO (both eyes)' },
  UL: { name: 'Up-left gaze', short: 'Up-left', sx: -1, sy: -1, yoke: 'L superior rectus · R inferior oblique' },
  L: { name: 'Left gaze', short: 'Left', sx: -1, sy: 0, yoke: 'L lateral rectus · R medial rectus' },
  DL: { name: 'Down-left gaze', short: 'Down-left', sx: -1, sy: 1, yoke: 'L inferior rectus · R superior oblique' },
  D: { name: 'Down gaze', short: 'Down', sx: 0, sy: 1, yoke: 'depressors: IR + SO (both eyes)' },
  DR: { name: 'Down-right gaze', short: 'Down-right', sx: 1, sy: 1, yoke: 'R inferior rectus · L superior oblique' },
};
// Muscle with the main action in each direction, for each eye (subject's directions).
export const FIELD = {
  R: { R: 'lateral rectus', L: 'medial rectus', UR: 'superior rectus', DR: 'inferior rectus', UL: 'inferior oblique', DL: 'superior oblique', U: 'elevators (SR/IO)', D: 'depressors (IR/SO)' },
  L: { L: 'lateral rectus', R: 'medial rectus', UL: 'superior rectus', DL: 'inferior rectus', UR: 'inferior oblique', DR: 'superior oblique', U: 'elevators (SR/IO)', D: 'depressors (IR/SO)' },
};
const EYE = { R: 'right', L: 'left' };

export const CLINICAL_TYPES = new Set(['gaze9', 'plr', 'ptosis', 'vor', 'convergence', 'antisaccade', 'blink', 'mot', 'diplopia', 'svv', 'otr', 'lateropulsion', 'hit', 'cover', 'hints']);

export function analyseClinical(res, D) {
  switch (res.type) {
    case 'gaze9': return analyseGaze9(res, D);
    case 'plr': return analysePLR(res, D);
    case 'ptosis': return analysePtosis(res, D);
    case 'vor': return analyseVOR(res, D);
    case 'convergence': return analyseConvergence(res, D);
    case 'antisaccade': return analyseAntisaccade(res, D);
    case 'blink': return analyseBlink(res, D);
    case 'mot': return analyseMOT(res, D);
    case 'diplopia': return analyseDiplopia(res);
    case 'svv': return analyseSVV(res);
    case 'otr': return analyseOTR(res);
    case 'lateropulsion': return analyseLateropulsion(res, D);
    case 'hit': return analyseHIT(res, D);
    case 'cover': return analyseCover(res);
    case 'hints': return analyseHINTS(res);
  }
  return { summary: [], notes: [], tables: [], plots: [] };
}

// iris offset difference -> degrees of eye-in-head rotation (calibration slope when available)
function degFn(res) {
  const k = res.rawK;
  return (key, d) => (fin(d) ? (k && k[key] ? k[key] * d : approxDeg(d)) : NaN);
}
const okS = (s) => s.face && !s.blink;
function samplesIn(res, t0, t1, pred = okS) {
  const out = [];
  for (const s of res.samples) if (s.t >= t0 && s.t <= t1 && pred(s)) out.push(s);
  return out;
}
function medKey(arr, k) { return median(arr.map(s => s[k])); }

// centred running median (window seconds)
function smoothMedian(pts, win) {
  const out = [];
  let a = 0, b = 0;
  for (let i = 0; i < pts.length; i++) {
    while (pts[a].t < pts[i].t - win / 2) a++;
    while (b < pts.length && pts[b].t <= pts[i].t + win / 2) b++;
    out.push({ t: pts[i].t, v: median(pts.slice(a, b).map(p => p.v)) });
  }
  return out;
}
function linreg(xs, ys) {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i], y = ys[i];
    if (!fin(x) || !fin(y)) continue;
    n++; sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y;
  }
  if (n < 3) return { slope: NaN, r: NaN, n };
  const cxx = sxx - sx * sx / n, cxy = sxy - sx * sy / n, cyy = syy - sy * sy / n;
  return { slope: cxy / cxx, icpt: (sy - (cxy / cxx) * sx) / n, r: cxy / Math.sqrt(cxx * cyy || 1), n };
}
function corr(xs, ys) { return linreg(xs, ys).r; }
function shadesOf(res, pred, color = '--series-2', label = '') {
  return res.segments.filter(pred).map(s => ({ a: s.t0, b: s.t1, color, label }));
}

// ======================================================================== 1. nine positions of gaze
function analyseGaze9(res, D) {
  const deg = degFn(res);
  const U = D.unit;
  const rows = [], by = {};
  for (let si = 0; si < res.segments.length; si++) {
    const sg = res.segments[si];
    if (sg.kind !== 'gaze9') continue;
    const dur = sg.t1 - sg.t0;
    const S = samplesIn(res, sg.t0 + (sg.meta.settle ?? Math.min(1.0, dur * 0.35)), sg.t1);
    const m = { pos: sg.meta.pos, si, n: S.length, tdeg: sg.meta.tdeg, HR: medKey(S, 'HR'), VR: medKey(S, 'VR'), HL: medKey(S, 'HL'), VL: medKey(S, 'VL'),
      opR: medKey(S, 'opR'), opL: medKey(S, 'opL'), mrdR: medKey(S, 'mrdR'), mrdL: medKey(S, 'mrdL') };
    // gaze-evoked nystagmus check in this position
    if (dur >= 3) {
      const [i0, i1] = indexRange(D, sg.t0 + 0.8, sg.t1);
      if (i1 - i0 > 20) {
        const sacc = detectSaccades(D, i0, i1);
        m.nyH = nystagmusAxis(D, i0, i1, sacc, 'x'); m.nyV = nystagmusAxis(D, i0, i1, sacc, 'y');
        m.i0 = i0; m.i1 = i1;
      }
    }
    by[m.pos] = m;
  }
  const C = by.C;
  const summary = [], notes = [];
  if (!C || C.n < 3) {
    summary.push({ level: 'warning', text: 'The primary (centre) position was not recorded well – excursions cannot be measured.' });
  }
  const pts = [], limited = [];
  const findings = {};   // eye|muscle -> {eye, muscle, plane, pos[], weak[], strong[]}
  const addFinding = (eye, muscle, plane, key, weak, strong) => {
    const f = (findings[eye + '|' + muscle] ||= { eye, muscle, plane, pos: [], weak: [], strong: [] });
    f.pos.push(GAZE9[key].short.toLowerCase()); f.weak.push(weak); f.strong.push(strong);
  };
  for (const key of Object.keys(GAZE9)) {
    const m = by[key];
    if (!m || !C) continue;
    const R = { x: deg('HR', m.HR - C.HR), y: deg('VR', m.VR - C.VR) };
    const L = { x: deg('HL', m.HL - C.HL), y: deg('VL', m.VL - C.VL) };
    const p = GAZE9[key];
    // camera-referenced mode has no target: maximal gaze is expected to reach ≥ ~20° (nominal, for the gaze-limitation check only)
    const camRef = !m.tdeg;
    const tx = m.tdeg?.x ?? (camRef ? p.sx * 20 : 0), ty = m.tdeg?.y ?? (camRef ? p.sy * 20 : 0), ecc = Math.hypot(tx, ty);
    // excursion of each eye along the horizontal and vertical components of the target direction
    const exH = p.sx ? { R: R.x * p.sx, L: L.x * p.sx } : null;
    const exV = p.sy ? { R: R.y * p.sy, L: L.y * p.sy } : null;
    const ratioOf = (ex) => { if (!ex) return NaN; const hi = Math.max(ex.R, ex.L); return hi > 0 ? Math.max(0, Math.min(ex.R, ex.L)) / hi : NaN; };
    const rH = ratioOf(exH), rV = ratioOf(exV);
    if (key !== 'C' && m.n >= 3) {
      const comps = [[exH, rH, Math.abs(tx), 'horizontal'], [exV, rV, Math.abs(ty), 'vertical']];
      let both = true, any = false;
      for (const [ex, r, tgt] of comps) { if (!ex || tgt < 5) continue; any = true; if (Math.max(ex.R, ex.L) >= 0.35 * tgt) both = false; }
      if (any && both) limited.push(`${p.short.toLowerCase()} (${f1(Math.hypot(R.x, R.y))} / ${f1(Math.hypot(L.x, L.y))}${U}${camRef ? '' : ` of ${f1(ecc)}°`})`);
      else for (const [ex, r, , plane] of comps) {
        if (!ex || !fin(r)) continue;
        const hi = Math.max(ex.R, ex.L);
        if (hi < 3 || r >= 0.65) continue;
        const weak = ex.R < ex.L ? 'R' : 'L';
        // horizontal deficits belong to the horizontal recti; vertical ones to the vertical muscle of that field
        const fieldKey = plane === 'horizontal' ? (p.sx > 0 ? 'R' : 'L') : key;
        addFinding(weak, FIELD[weak][fieldKey], plane, key, Math.min(ex.R, ex.L), hi);
      }
    }
    const dVert = (R.y - L.y), dVerg = (L.x - R.x);
    Object.assign(m, { R, L, exH, exV, rH, rV, dVert, dVerg });
    if (key !== 'C' && fin(dVert) && Math.abs(dVert) > 3 && m.n >= 3)
      notes.push(`${p.name}: vertical eye positions differ by ${f1(Math.abs(dVert))}${U} relative to primary (${dVert > 0 ? 'right eye lower / left eye higher' : 'right eye higher / left eye lower'}) – an incomitant vertical deviation (e.g. superior oblique / inferior rectus problem) is possible; confirm with cover test or the diplopia chart.`);
    if (m.nyH?.jerk || m.nyV?.jerk) notes.push(`${p.name}: ${m.nyH?.jerk ? `${m.nyH.dom > 0 ? 'right' : 'left'}-beating` : `${m.nyV.dom > 0 ? 'down' : 'up'}-beating`} nystagmus detected (gaze-evoked?).`);
    if (key === 'U' && fin(m.opR) && fin(m.opL) && Math.min(m.opR, m.opL) / Math.max(m.opR, m.opL) < 0.75)
      summary.push({ level: 'warning', text: `Up gaze: lid aperture ${m.opR < m.opL ? 'right' : 'left'} smaller (${f1(m.opR, 2)} vs ${f1(m.opL, 2)} eye-widths) – possible ptosis / lid lag.` });
    const pair = (ex) => (ex ? `${f1(ex.R)} / ${f1(ex.L)}` : '–');
    rows.push([p.short, camRef ? (key === 'C' ? 'camera' : 'maximal') : `${f1(tx)}, ${f1(ty)}`, `${f1(R.x)}, ${f1(R.y)}`, `${f1(L.x)}, ${f1(L.y)}`, pair(exH), pair(exV), f1(Math.min(fin(rH) ? rH : 9, fin(rV) ? rV : 9) === 9 ? NaN : Math.min(fin(rH) ? rH : 9, fin(rV) ? rV : 9), 2), f1(dVert), f1(dVerg), `${f1(m.opR, 2)} / ${f1(m.opL, 2)}`]);
    pts.push({ key, tx: camRef ? null : tx, ty: camRef ? null : ty, R, L });
  }
  // absolute vertical alignment (raw iris positions, + = right eye higher): primary position and lateral gaze
  const vAbs = (m) => (m && m.n >= 3 && fin(m.VR) && fin(m.VL) ? approxDeg(m.VL) - approxDeg(m.VR) : NaN);
  const vC = vAbs(C);
  if (fin(vC)) {
    const t = vmisText({ deg: vC }, 'in the primary position');
    if (t) summary.push({ level: 'warning', text: t });
    else notes.push(`Primary position: eyes vertically level within ${f1(Math.abs(vC))}° (webcam estimate) – no skew deviation evident.`);
  }
  const vRg = vAbs(by.R), vLg = vAbs(by.L);
  if (fin(vRg) && fin(vLg) && Math.abs(vRg) >= VMIS_FLAG && Math.abs(vLg) >= VMIS_FLAG && Math.sign(vRg) !== Math.sign(vLg)) {
    notes.push(vRg > 0
      ? `Vertical deviation reverses with lateral gaze, the <b>abducting eye higher</b> (right eye ${f1(vRg)}° higher in right gaze, left eye ${f1(-vLg)}° higher in left gaze) – pattern of an <b>alternating skew deviation on lateral gaze</b> (cerebellar / cervicomedullary disease).`
      : `Vertical deviation reverses with lateral gaze, the <b>adducting eye higher</b> (left eye ${f1(-vRg)}° higher in right gaze, right eye ${f1(vLg)}° higher in left gaze) – pattern of <b>bilateral superior oblique (IV-nerve) palsy</b> or bilateral inferior oblique overaction.`);
  }
  if (limited.length) summary.push({ level: 'warning', text: `Limited movement of <b>both eyes</b> in ${limited.length === 8 ? 'all 8 directions' : `${limited.length} direction${limited.length > 1 ? 's' : ''}`}: ${limited.join(', ')} (right / left eye${by.C?.tdeg ? ', target' : ', from the camera position'}) – conjugate gaze limitation (gaze palsy), poor effort, or poor tracking / calibration.` });
  for (const f of Object.values(findings)) {
    summary.push({ level: 'critical', text: `<b>${EYE[f.eye][0].toUpperCase() + EYE[f.eye].slice(1)} eye</b>: reduced ${f.plane} movement in ${f.pos.join(', ')} gaze (${f.weak.map(v => f1(v)).join(' / ')}${U} vs ${f.strong.map(v => f1(v)).join(' / ')}${U} for the other eye) – underaction of the ${EYE[f.eye]} <b>${f.muscle}</b> (palsy or restriction) suspected.` });
  }
  if (!summary.some(v => v.level !== 'good') && C) summary.push({ level: 'good', text: 'Both eyes moved together into all recorded positions – no clear limitation detected at webcam resolution.' });
  const cls = classifyNystagmus(D, Object.values(by).filter(m => m.i1 > m.i0).map(m => ({ pos: m.pos, name: GAZE9[m.pos].name, i0: m.i0, i1: m.i1, h: m.nyH, v: m.nyV })));
  if (cls.summary) { summary.push(cls.summary); notes.push(...cls.notes); }
  if (!res.photos || !Object.keys(res.photos).length) notes.push('No eye photographs were captured (camera off or photos disabled).');
  notes.push('Eye positions are eye-in-head rotations relative to the primary position (positive x = subject\'s right, positive y = down). Webcam resolution (~1–2°) cannot detect small deviations; use cover tests / the diplopia chart for those.');
  if (!res.calibrated) notes.push('Uncalibrated: excursions use an anatomical approximation – calibrate first for better amplitudes.');
  const t0 = res.segments[0]?.t0 ?? 0, t1 = res.segments[res.segments.length - 1]?.t1 ?? 0;
  return {
    summary, notes,
    tables: [...(cls.present ? [{ title: 'Nystagmus classification', cols: ['Feature', 'Finding'], rows: cls.features }] : []), { title: 'Eye position in each gaze direction', cols: ['Position', `Target x,y °`, `Right eye x,y ${U}`, `Left eye x,y ${U}`, `Horiz. excursion R / L ${U}`, `Vert. excursion R / L ${U}`, 'Weaker/stronger ratio', `Δ vertical R−L ${U}`, `Δ vergence ${U}`, 'Lid aperture R / L'], rows }],
    figures: [
      ...(res.photos && Object.keys(res.photos).length ? [{ kind: 'gaze9', title: 'Nine positions of gaze – photographs (examiner\'s view)', file: 'gaze9_grid' }] : []),
      { kind: 'gaze9map', title: 'Eye positions (subject\'s view): + target, ● right eye, ■ left eye', pts, unit: U, file: 'gaze9_map' },
    ],
    plots: t1 > t0 ? [{ title: 'Eye position during the 9-position sequence', si: 0, t0, t1, sacc: [], kind: 'gaze9' }] : [],
    legend: 'Yoke muscles per position: ' + Object.values(GAZE9).filter(p => p.sx || p.sy).map(p => `${p.short}: ${p.yoke}`).join(' · '),
  };
}

// ---- anisocoria: R − L diameter measured in the same frames (cancels head movement / distance), with its uncertainty
const ANISO_MIN = 0.4;   // mm – smallest clinically meaningful anisocoria
function anisocoria(res, { adapt, light, dark2, flashes }) {
  const summary = [], notes = [];
  const pair = (s) => s.face && !s.blink && fin(s.pR) && fin(s.pL);
  const inSeg = (sg, from = 0.4) => (sg ? res.samples.filter(s => pair(s) && s.t >= sg.t0 + from * (sg.t1 - sg.t0) && s.t <= sg.t1) : []);
  const darkS = [...inSeg(adapt), ...inSeg(dark2)];
  // flash intervals: the last 2.5 s before each next flash are dark too
  for (const f of flashes) for (const s of res.samples) if (pair(s) && s.t >= f.end - 2.5 && s.t <= f.end && s.t >= f.t + f.dur + 2) darkS.push(s);
  let lightS = inSeg(light, 0.3);
  if (!lightS.length) for (const f of flashes) for (const s of res.samples) if (pair(s) && s.t >= f.t + Math.min(0.6, f.dur * 0.6) && s.t <= f.t + f.dur) lightS.push(s);
  const stat = (S) => {
    const d = S.map(s => (s.pR - s.pL) * IRIS_MM);
    if (d.length < 20) return { n: d.length, ok: false };
    const m = median(d), q = (p) => { const a = [...d].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; };
    const spread = (q(0.75) - q(0.25)) / 1.349;
    // frames are correlated (≈ 3 frames / independent value at 30 fps); 95% interval of the median
    const nEff = Math.max(3, d.length / 3), ci = 1.96 * 1.253 * spread / Math.sqrt(nEff);
    return { n: d.length, ok: true, d: m, ci, sdFrame: spread, R: median(S.map(s => s.pR * IRIS_MM)), L: median(S.map(s => s.pL * IRIS_MM)) };
  };
  const dk = stat(darkS), lt = stat(lightS);
  const total = res.samples.filter(s => s.face && !s.blink).length || 1;
  const both = res.samples.filter(pair).length / total;
  const result = { dark: dk, light: lt, both };
  const row = (name, x) => [name, x.n, x.ok ? f1(x.R) : '–', x.ok ? f1(x.L) : '–', x.ok ? sgnTxt(x.d) : '–', x.ok ? `± ${f1(x.ci, 2)}` : '–', x.ok ? (Math.abs(x.d) >= ANISO_MIN && Math.abs(x.d) > x.ci ? 'yes' : Math.abs(x.d) + x.ci < ANISO_MIN ? 'no' : 'uncertain') : 'not measurable'];
  const table = { title: 'Anisocoria (both pupils measured in the same frames)', cols: ['Condition', 'Frames', 'Right mm', 'Left mm', 'R − L mm', '95% interval', `Anisocoria ≥ ${ANISO_MIN} mm`], rows: [row('Dark', dk), row('Light', lt)] };
  if (!dk.ok && !lt.ok) {
    summary.push({ level: 'warning', text: `<b>Anisocoria could not be assessed</b> – both pupils were measured together in only ${pct(both)} of the frames. Improve the pupil/iris contrast (front light, closer to the camera, infrared camera).` });
    return { summary, notes, table, result };
  }
  const sig = (x) => x.ok && Math.abs(x.d) >= ANISO_MIN && Math.abs(x.d) > x.ci;
  const big = (x) => (x.d > 0 ? 'right' : 'left');
  const fmt = (x, nm) => (x.ok ? `${f1(Math.abs(x.d))} ± ${f1(x.ci, 2)} mm in the ${nm} (${big(x)} larger; ${f1(x.R)} / ${f1(x.L)} mm)` : `not measurable in the ${nm}`);
  if (sig(dk) || sig(lt)) {
    let txt = `<b>Anisocoria detected</b>: ${fmt(dk, 'dark')}, ${fmt(lt, 'light')}. `;
    let level = Math.max(dk.ok ? Math.abs(dk.d) : 0, lt.ok ? Math.abs(lt.d) : 0) >= 1 ? 'warning' : 'info';
    // which condition makes it larger? (same-sign difference compared between dark and light)
    if (dk.ok && lt.ok) {
      const ad = Math.abs(dk.d), al = Math.abs(lt.d), sameSide = Math.sign(dk.d) === Math.sign(lt.d) || ad < 0.2 || al < 0.2;
      const lid = lidDiff(res);
      if (sameSide && ad - al >= 0.4) {
        const small = dk.d > 0 ? 'left' : 'right';
        txt += `Greater in the <b>dark</b> → the smaller (<b>${small}</b>) pupil dilates poorly – <b>sympathetic pattern</b>`;
        if (lid && lid.lower === small && lid.diff >= 0.7) { txt += `, with the ${small} upper lid ${f1(lid.diff)} mm lower (mild ptosis) → <b>${small} Horner syndrome</b> likely (in a vestibular / brainstem context consider a lateral medullary lesion; otherwise carotid dissection, apical lung lesion).`; level = 'critical'; }
        else txt += ` (Horner syndrome: look for mild ptosis and anhidrosis on the ${small} side; apraclonidine / cocaine drops confirm).`;
      } else if (sameSide && al - ad >= 0.4) {
        const large = lt.d > 0 ? 'right' : 'left';
        txt += `Greater in the <b>light</b> → the larger (<b>${large}</b>) pupil constricts poorly – <b>parasympathetic pattern</b>`;
        if (lid && lid.lower === large && lid.diff >= 1) { txt += `, with ptosis on the same side (${f1(lid.diff)} mm) → consider a <b>${large} III-nerve palsy</b> (urgent if new and painful – aneurysm).`; level = 'critical'; }
        else txt += ' (tonic / Adie pupil, III-nerve palsy, pharmacological mydriasis, iris damage).';
        if (level !== 'critical') level = 'warning';
      } else if (!sameSide) txt += 'The larger pupil changes side between dark and light – probably measurement error; repeat.';
      else txt += ad <= 1 && al <= 1 ? 'Similar in dark and light → most likely <b>physiological (simple) anisocoria</b> (up to 1 mm in ~20% of people), if both pupils react normally.' : 'Similar in dark and light but > 1 mm – check for a structural cause (iris, previous surgery) or repeat.';
    } else txt += 'Measured in one condition only – the dark / light comparison (Horner vs parasympathetic) needs both.';
    summary.push({ level, text: txt });
  } else {
    const unc = [dk, lt].some(x => x.ok && !(Math.abs(x.d) + x.ci < ANISO_MIN));
    if (unc) summary.push({ level: 'info', text: `Anisocoria <b>uncertain</b>: ${fmt(dk, 'dark')}, ${fmt(lt, 'light')} – the measurement is too noisy to decide about a difference of ${ANISO_MIN} mm. Repeat with better pupil contrast.` });
    else summary.push({ level: both < 0.3 ? 'info' : 'good', text: `No anisocoria (≥ ${ANISO_MIN} mm): difference ${dk.ok ? `${sgnTxt(dk.d)} mm in the dark` : ''}${dk.ok && lt.ok ? ', ' : ''}${lt.ok ? `${sgnTxt(lt.d)} mm in the light` : ''}.` });
  }
  if (both < 0.3) summary[summary.length - 1].text += ` <i>Low confidence: both pupils were measured together in only ${pct(both)} of the frames.</i>`;
  notes.push(`Anisocoria uses frames in which both pupils were measured, so head movement and distance cancel out; the ± value is the 95% uncertainty. A difference of ${ANISO_MIN} mm or more that is larger than its uncertainty is reported. Sizes assume an 11.7 mm iris; a difference in iris size between the eyes would bias them.`);
  return { summary, notes, table, result };
}
// upper-lid height difference (MRD1-like, mm) over the whole recording: which lid is lower?
function lidDiff(res) {
  const S = res.samples.filter(s => s.face && !s.blink && fin(s.mrdR) && fin(s.mrdL));
  if (S.length < 20) return null;
  const d = median(S.map(s => (s.mrdR - s.mrdL) * IRIS_MM));
  return { diff: Math.abs(d), lower: d < 0 ? 'right' : 'left' };
}

// ======================================================================== 2. pupillary light reflex
function pupilSeries(res, key) {
  const pts = [];
  for (const s of res.samples) if (s.face && !s.blink && fin(s[key])) pts.push({ t: s.t, v: s[key] * IRIS_MM });
  // reject outliers vs a 1-s running median, then smooth lightly
  const sm = smoothMedian(pts, 1.0);
  const kept = pts.filter((p, i) => Math.abs(p.v - sm[i].v) < 1.2);
  return smoothMedian(kept, 0.2);
}
function analysePLR(res, D) {
  const out = analysePLR0(res, D);
  if (!res.segments.some(sg => sg.meta?.flash)) {
    out.tables = out.tables.filter(t => t && !/flash/i.test(t.title));
    out.figures = out.figures.filter(f => f.file !== 'pupil_average');
    out.figures.forEach(f => { if (f.file === 'pupil_trace') f.title = 'Pupil diameter (mm) – light phase shaded'; });
    out.legend = '';
  }
  out.tables = out.tables.filter(Boolean);
  return out;
}
function analysePLR0(res, D) {
  const flashes = res.segments.filter(s => s.meta?.flash).map(s => ({ t: s.t0 + s.meta.flash[0], dur: s.meta.flash[1] - s.meta.flash[0], end: s.t1, trial: s.meta.trial }));
  const total = res.samples.filter(s => s.face).length || 1;
  const eyes = {};
  const avg = {};
  for (const e of ['R', 'L']) {
    const P = pupilSeries(res, 'p' + e);
    const trials = [];
    for (const f of flashes) {
      const pre = P.filter(p => p.t >= f.t - 1.0 && p.t < f.t);
      const post = P.filter(p => p.t >= f.t && p.t <= Math.min(f.end, f.t + 4));
      if (pre.length < 3 || post.length < 8) { trials.push({ trial: f.trial, ok: false }); continue; }
      const base = median(pre.map(p => p.v));
      const search = post.filter(p => p.t >= f.t + 0.15 && p.t <= f.t + 2.0);
      if (!search.length) { trials.push({ trial: f.trial, ok: false }); continue; }
      const mn = search.reduce((a, b) => (b.v < a.v ? b : a));
      const amp = base - mn.v, rel = amp / base;
      let lat = NaN, vmax = NaN, t75 = NaN;
      if (amp > 0.05) {
        const on = post.find(p => p.t >= f.t + 0.08 && p.v < base - 0.1 * amp);
        lat = on ? on.t - f.t : NaN;
        for (let i = 1; i < post.length && post[i].t <= mn.t; i++) {
          const dt = post[i].t - post[i - 1].t;
          if (dt > 0 && dt < 0.2) vmax = Math.max(fin(vmax) ? vmax : 0, (post[i - 1].v - post[i].v) / dt);
        }
        const rec = post.find(p => p.t > mn.t && p.v >= mn.v + 0.75 * amp);
        t75 = rec ? rec.t - mn.t : NaN;
      }
      trials.push({ trial: f.trial, ok: true, base, min: mn.v, amp, rel, lat, vmax, t75 });
    }
    const ok = trials.filter(t => t.ok);
    eyes[e] = { P, trials, n: ok.length, valid: P.length / total,
      base: median(ok.map(t => t.base)), min: median(ok.map(t => t.min)), rel: median(ok.map(t => t.rel)),
      lat: median(ok.map(t => t.lat)), vmax: median(ok.map(t => t.vmax)), t75: median(ok.map(t => t.t75)) };
    // event-related average (-1 … +4 s) in mm
    const grid = []; for (let x = -1; x <= 4.0001; x += 1 / 30) grid.push(+x.toFixed(4));
    const acc = grid.map(() => []);
    for (const f of flashes) {
      const seg = P.filter(p => p.t >= f.t - 1.05 && p.t <= f.t + 4.05);
      if (seg.length < 10) continue;
      let j = 0;
      grid.forEach((g, k) => {
        const tt = f.t + g;
        while (j < seg.length - 2 && seg[j + 1].t < tt) j++;
        const a = seg[j], b = seg[j + 1];
        if (a && b && a.t <= tt && b.t >= tt && b.t - a.t < 0.3) acc[k].push(a.v + (b.v - a.v) * (tt - a.t) / (b.t - a.t || 1));
      });
    }
    avg[e] = { t: grid, y: acc.map(a => (a.length ? mean(a) : NaN)) };
  }
  const summary = [], notes = [];
  const R = eyes.R, L = eyes.L;
  // tracking quality flag (per eye)
  const badEyes = ['R', 'L'].filter(e => eyes[e].valid < 0.5);
  if (badEyes.length) {
    const worst = Math.min(R.valid, L.valid);
    summary.push({ level: worst < 0.25 ? 'critical' : 'warning', text: `<b>⚠ Pupil not tracked reliably</b> – measured in ${badEyes.map(e => `${pct(eyes[e].valid)} of frames for the ${EYE[e]} eye`).join(' and ')}. ${worst < 0.25 ? 'The results below are <b>not reliable</b>.' : 'Interpret with caution.'} Low pupil/iris contrast is common with dark-brown irises under visible light: light the face from the front, sit closer (30–40 cm), avoid glare on glasses, or use an infrared camera.` });
  }
  // sustained dark and light phases (pupil size in dark vs light → anisocoria pattern)
  const phase = (ph) => res.segments.find(s => s.meta?.phase === ph);
  const lvl = (e, sg, lastS) => { if (!sg) return NaN; const a = Math.max(sg.t0, sg.t1 - lastS); return median(eyes[e].P.filter(p => p.t >= a && p.t <= sg.t1).map(p => p.v)); };
  const adapt = phase('adapt'), light = phase('light'), dark2 = phase('dark2');
  const sizes = {};
  for (const e of ['R', 'L']) {
    const dk = [lvl(e, adapt, 3), lvl(e, dark2, 3)].filter(fin);
    sizes[e] = { dark: dk.length ? mean(dk) : eyes[e].base, light: fin(lvl(e, light, 3)) ? lvl(e, light, 3) : eyes[e].min };
  }
  for (const e of flashes.length ? ['R', 'L'] : []) {
    const x = eyes[e];
    if (!x.n) { summary.push({ level: 'warning', text: `${EYE[e][0].toUpperCase() + EYE[e].slice(1)} pupil: no usable flash trials.` }); continue; }
    const txt = `${EYE[e][0].toUpperCase() + EYE[e].slice(1)} pupil: ${f1(x.base)} mm → ${f1(x.min)} mm, constriction <b>${pct(x.rel)}</b> (latency ${f1(x.lat * 1000, 0)} ms, max velocity ${f1(x.vmax)} mm/s, 75% re-dilation ${f1(x.t75)} s; ${x.n} flash${x.n > 1 ? 'es' : ''}).`;
    summary.push({ level: x.rel < 0.05 ? 'critical' : x.rel < 0.1 ? 'warning' : 'good', text: txt + (x.rel < 0.05 ? ' No measurable light reaction.' : x.rel < 0.1 ? ' Weak reaction.' : '') });
  }
  const dDark = sizes.R.dark - sizes.L.dark, dLight = sizes.R.light - sizes.L.light;
  const aniso = anisocoria(res, { adapt, light, dark2, flashes });
  for (const v of aniso.summary) summary.push(v);
  notes.push(...aniso.notes);
  if (R.n && L.n) {
    if (fin(R.rel) && fin(L.rel) && Math.abs(R.rel - L.rel) / Math.max(R.rel, L.rel, 0.01) > 0.35)
      summary.push({ level: 'warning', text: `Asymmetric constriction (right ${pct(R.rel)} vs left ${pct(L.rel)}). With both eyes lit together this points to an efferent (III nerve / iris) problem on the weaker side rather than an optic-nerve defect.` });
  }
  if (flashes.length) notes.push('Both eyes see the screen, so a relative afferent pupillary defect (swinging-flashlight test) cannot be tested here.');
  notes.push('Typical healthy response to a bright flash: 20–40% constriction, latency ~200–300 ms. Screen flashes are weaker than a clinical light source; webcam timing adds ±1 frame. Sizes assume an 11.7 mm iris.');
  const t0 = res.segments[0]?.t0 ?? 0, t1 = res.segments[res.segments.length - 1]?.t1 ?? 0;
  const flashShades = flashes.map(f => ({ a: f.t, b: f.t + f.dur, color: '--warning', label: '' }));
  if (light) flashShades.push({ a: light.t0, b: light.t1, color: '--warning', label: 'steady light' });
  return {
    summary, notes,
    tables: [{ title: 'Pupil size in dark and light (≈ mm)', cols: ['Eye', 'Dark', 'Light', 'Dark − light'],
      rows: [...['R', 'L'].map(e => [EYE[e], f1(sizes[e].dark), f1(sizes[e].light), f1(sizes[e].dark - sizes[e].light)]), ['Difference R − L', sgnTxt(dDark), sgnTxt(dLight), '']] },
    aniso.table,
    { title: 'Light reflex (medians over flashes)', cols: ['Eye', 'Baseline (dark) mm', 'Minimum mm', 'Constriction', 'Latency ms', 'Max constriction velocity mm/s', '75% re-dilation s', 'Flashes used', 'Frames measured'],
      rows: ['R', 'L'].map(e => { const x = eyes[e]; return [EYE[e], f1(x.base), f1(x.min), pct(x.rel), f1(x.lat * 1000, 0), f1(x.vmax), f1(x.t75), `${x.n}/${flashes.length}`, pct(x.valid)]; }) },
    { title: 'Individual flashes', cols: ['Flash', 'R baseline mm', 'R constriction', 'R latency ms', 'L baseline mm', 'L constriction', 'L latency ms'],
      rows: flashes.map((f, i) => { const r = R.trials[i] || {}, l = L.trials[i] || {}; return [f.trial, f1(r.base), pct(r.rel), f1(r.lat * 1000, 0), f1(l.base), pct(l.rel), f1(l.lat * 1000, 0)]; }) }],
    figures: [
      { kind: 'series', title: 'Pupil diameter (mm) – flashes shaded', file: 'pupil_trace', t0, t1, yLabel: 'mm', shades: flashShades,
        lines: [{ label: 'Right pupil', color: '--series-3', t: R.P.map(p => p.t), y: R.P.map(p => p.v) }, { label: 'Left pupil', color: '--series-4', t: L.P.map(p => p.t), y: L.P.map(p => p.v) }] },
      { kind: 'series', title: 'Average response to a flash (mm, time from flash onset)', file: 'pupil_average', t0: -1, t1: 4, yLabel: 'mm', relTime: true,
        shades: [{ a: 0, b: flashes[0]?.dur || 1, color: '--warning' }],
        lines: [{ label: 'Right pupil', color: '--series-3', t: avg.R.t, y: avg.R.y }, { label: 'Left pupil', color: '--series-4', t: avg.L.t, y: avg.L.y }] },
    ],
    plots: [],
    plr: { relR: R.rel, relL: L.rel, validR: R.valid, validL: L.valid, darkR: sizes.R.dark, darkL: sizes.L.dark, lightR: sizes.R.light, lightL: sizes.L.light, aniso: aniso.result },
    legend: 'Latency = time from flash onset to 10% of the constriction; velocity = steepest constriction; re-dilation = time from the minimum to 75% recovery.',
  };
}

// ======================================================================== 3. fatigable ptosis
function lidSeries(res, key, t0, t1) {
  const pts = [];
  for (const s of res.samples) if (s.t >= t0 && s.t <= t1 && s.face && !s.blink && fin(s[key])) pts.push({ t: s.t, v: s[key] });
  return pts;
}
function sustainedBelow(sm, from, thr, hold) {
  for (let i = 0; i < sm.length; i++) {
    if (sm[i].t < from || !(sm[i].v < thr)) continue;
    let j = i, ok = true;
    while (j < sm.length && sm[j].t < sm[i].t + hold) { if (!(sm[j].v < thr + 0.3)) { ok = false; break; } j++; }
    if (ok && j < sm.length) return sm[i].t;
  }
  return NaN;
}
function blinkEpisodes(res, t0, t1) {
  const out = [];
  let a = null, last = null;
  for (const s of res.samples) {
    if (s.t < t0 || s.t > t1) continue;
    if (s.face && s.blink) { if (a == null || s.t - last > 0.1) { if (a != null) out.push({ a, b: last }); a = s.t; } last = s.t; }
  }
  if (a != null) out.push({ a, b: last });
  return out;
}
function analysePtosis(res, D) {
  const seg = (ph) => res.segments.find(s => s.meta?.phase === ph);
  const base = seg('base'), up = seg('up'), ret = seg('return');
  const summary = [], notes = [], rows = [], lines = [], marks = [];
  const deg = degFn(res);
  if (!up) return { summary: [{ level: 'warning', text: 'The up-gaze phase was not recorded.' }], notes, tables: [], plots: [] };
  const upStart = up.t0 + 1.5;
  const per = {};
  for (const e of ['R', 'L']) {
    const all = lidSeries(res, 'mrd' + e, res.segments[0].t0, res.segments[res.segments.length - 1].t1).map(p => ({ t: p.t, v: p.v * IRIS_MM }));
    // discard partial-blink frames: aperture far below its running level
    const apAll = lidSeries(res, 'op' + e, res.segments[0].t0, res.segments[res.segments.length - 1].t1);
    const sm = smoothMedian(all, 2.0);
    const smAp = smoothMedian(apAll, 2.0);
    const inUp = sm.filter(p => p.t >= upStart && p.t <= up.t1);
    const b0 = median(inUp.filter(p => p.t <= upStart + 5).map(p => p.v));
    const end = median(inUp.filter(p => p.t >= up.t1 - 5).map(p => p.v));
    const ap0 = median(smAp.filter(p => p.t >= upStart && p.t <= upStart + 5).map(p => p.v));
    const ap1 = median(smAp.filter(p => p.t >= up.t1 - 5 && p.t <= up.t1).map(p => p.v));
    const onset15 = sustainedBelow(inUp, upStart + 2, b0 - 1.5, 3);
    const onset10 = sustainedBelow(inUp, upStart + 2, b0 - 1.0, 2);
    const rg = linreg(inUp.map(p => p.t), inUp.map(p => p.v));
    const prim = base ? median(sm.filter(p => p.t >= base.t0 + 1 && p.t <= base.t1).map(p => p.v)) : NaN;
    let twitch = NaN;
    if (ret) {
      const early = sm.filter(p => p.t >= ret.t0 && p.t <= ret.t0 + 1.5).map(p => p.v);
      const late = median(sm.filter(p => p.t >= ret.t0 + 3 && p.t <= ret.t1).map(p => p.v));
      twitch = early.length ? Math.max(...early.filter(fin)) - late : NaN;
    }
    per[e] = { b0, end, drop: b0 - end, onset15: onset15 - up.t0, onset10: onset10 - up.t0, slope: rg.slope * 60, prim, twitch, apChange: ap1 / ap0 - 1, sm };
    lines.push({ label: `${EYE[e]} lid (MRD1 ≈ mm)`, color: e === 'R' ? '--series-3' : '--series-4', t: sm.map(p => p.t), y: sm.map(p => p.v) });
    if (fin(onset15)) marks.push({ t: onset15, label: `${e} onset`, color: e === 'R' ? '--series-3' : '--series-4' });
    rows.push([EYE[e], f1(prim), f1(b0), f1(end), f1(b0 - end), fin(onset15) ? f1(onset15 - up.t0, 0) : 'none', fin(onset10) ? f1(onset10 - up.t0, 0) : 'none', f1(rg.slope * 60, 2), pct(ap1 / ap0 - 1), f1(twitch)]);
  }
  for (const e of ['R', 'L']) {
    const x = per[e], name = EYE[e][0].toUpperCase() + EYE[e].slice(1);
    if (!fin(x.b0)) { summary.push({ level: 'warning', text: `${name} lid: not measurable (eye not tracked during up-gaze).` }); continue; }
    if (fin(x.onset15)) summary.push({ level: 'critical', text: `${name} lid: <b>fatigable ptosis</b> – the lid fell ≥1.5 mm after <b>${f1(x.onset15, 0)} s</b> of sustained up-gaze (MRD1 ${f1(x.b0)} → ${f1(x.end)} mm).` });
    else if (fin(x.onset10) || x.drop >= 1.0) summary.push({ level: 'warning', text: `${name} lid: mild lid descent during up-gaze (${f1(x.drop)} mm${fin(x.onset10) ? `, ≥1 mm from ${f1(x.onset10, 0)} s` : ''}).` });
    else summary.push({ level: 'good', text: `${name} lid: no fatigable ptosis over ${f1(up.t1 - up.t0, 0)} s of up-gaze (change ${sgnTxt(-x.drop)} mm).` });
    if (fin(x.twitch) && x.twitch >= 1.0) notes.push(`${name} lid overshoots by ${f1(x.twitch)} mm on returning to primary gaze – possible <b>Cogan lid twitch</b> (myasthenia).`);
  }
  if (fin(per.R.prim) && fin(per.L.prim) && Math.abs(per.R.prim - per.L.prim) >= 1.5)
    summary.push({ level: 'warning', text: `Lid asymmetry in primary gaze: MRD1 right ${f1(per.R.prim)} mm vs left ${f1(per.L.prim)} mm (normal ≈ 3.5–5 mm).` });
  // compliance: did the eyes stay up?
  const vEarly = median(samplesIn(res, upStart, upStart + 5).map(s => s.V)), vLate = median(samplesIn(res, up.t1 - 5, up.t1).map(s => s.V));
  const vDrift = deg('V', vLate - vEarly);
  if (fin(vDrift) && vDrift > 3) notes.push(`The eyes drifted down by ${f1(vDrift)}° during the up-gaze phase – the lid follows the eye, so part of the lid descent may reflect gaze drift (or fatigue of the elevators).`);
  const um = up.meta || {};
  if (um.above) notes.push(`Up-gaze: the subject looked at a spot about ${f1(um.want, 0)}° above the screen (the screen reaches only ${f1(um.reach, 0)}° above centre), so eye elevation was not checked against a target – compare the eye position trace if in doubt.`);
  else if (fin(um.want) && fin(um.tdeg?.y) && -um.tdeg.y < um.want - 3)
    summary.push({ level: 'warning', text: `The up-gaze target was only ${f1(-um.tdeg.y, 0)}° above centre (asked ${f1(um.want, 0)}°) because the screen is small – less elevation fatigues the lid less, so a negative result is weaker. Use <i>A spot above the screen</i> (phone) or a larger screen.` });
  const bl = blinkEpisodes(res, upStart, up.t1);
  notes.push(`Blinks during up-gaze: ${bl.length} (${f1(bl.length / ((up.t1 - upStart) / 60), 0)}/min).`);
  notes.push('Myasthenic ptosis typically appears or worsens within 1–2 min of sustained up-gaze and improves after rest or an ice pack. Raising the eyebrows (frontalis) or tilting the head back masks ptosis. Lid landmarks from a webcam are approximate – review the eye video if recorded.');
  const t0 = res.segments[0].t0, t1 = res.segments[res.segments.length - 1].t1;
  return {
    summary, notes,
    tables: [{ title: 'Lid position (MRD1 ≈ upper-lid margin to pupil centre, mm)', cols: ['Eye', 'Primary gaze mm', 'Up-gaze start mm', 'Up-gaze end mm', 'Drop mm', 'Onset ≥1.5 mm (s)', 'First ≥1 mm (s)', 'Slope mm/min', 'Aperture change', 'Lid twitch mm'], rows }],
    figures: [{ kind: 'series', title: 'Upper-lid position (MRD1 ≈ mm) – up-gaze shaded', file: 'ptosis_trace', t0, t1, yLabel: 'mm', shades: [{ a: up.t0, b: up.t1, color: '--series-2', label: 'up-gaze' }], lines, marks }],
    plots: [],
    legend: 'Onset = first time the smoothed lid position stays ≥1.5 mm below its level at the start of up-gaze for ≥3 s (time counted from the start of up-gaze).',
  };
}

// ======================================================================== 4. VOR
function analyseVOR(res, D) {
  const deg = degFn(res);
  const out = [], figures = [];
  const summary = [], notes = [];
  for (const sg of res.segments) {
    if (sg.kind !== 'vor') continue;
    const ax = sg.meta.axis;
    const hk = ax === 'h' ? 'yaw' : 'pitch', pk = ax === 'h' ? 'hx' : 'hy', ek = ax === 'h' ? 'H' : 'V';
    const S = res.samples.filter(s => s.t >= sg.t0 + 1.0 && s.t <= sg.t1 && okS(s) && fin(s[hk]) && fin(s[ek]));
    const name = ax === 'h' ? 'Horizontal' : 'Vertical';
    if (S.length < 30) { out.push({ name: sg.name, empty: true }); summary.push({ level: 'warning', text: `${name} VOR: too few valid frames.` }); continue; }
    const t = S.map(s => s.t);
    let head = S.map(s => s[hk]);
    const c = corr(head, S.map(s => s[pk]));
    let flipped = false;
    if (fin(c) && c < -0.3) { head = head.map(v => -v); flipped = true; }
    const hm = median(head); head = head.map(v => v - hm);
    // light smoothing of head angle (3-point)
    head = head.map((v, i) => (i && i < head.length - 1 ? (head[i - 1] + v + head[i + 1]) / 3 : v));
    const e0 = median(S.map(s => s[ek]));
    const eye = S.map(s => deg(ek, s[ek] - e0));
    const amp = (quant(head, 0.95) - quant(head, 0.05)) / 2;
    const gaze = eye.map((v, i) => v + head[i]);
    const vel = (arr) => arr.map((v, i) => { if (!i || i === arr.length - 1) return NaN; const dt = t[i + 1] - t[i - 1]; return dt > 0 && dt < 0.2 ? (arr[i + 1] - arr[i - 1]) / dt : NaN; });
    const hv = vel(head);
    // catch-up / refixation saccades: frame-to-frame jumps of gaze-in-space that are large relative to the slow drift
    const dg = gaze.map((v, i) => (i ? v - gaze[i - 1] : NaN));
    const thr = Math.max(1.5, 4 * (median(dg.map(Math.abs)) || 0));
    const mask = new Uint8Array(S.length);
    for (let i = 1; i < S.length; i++) if (fin(dg[i]) && Math.abs(dg[i]) > thr && t[i] - t[i - 1] < 0.2) mask[i] = 1;
    let nSac = 0; for (let i = 1; i < S.length; i++) if (mask[i] && !mask[i - 1]) nSac++;
    // zero crossings for frequency
    let zc = 0, side = 0;
    for (const v of head) { const sd = v > 1 ? 1 : v < -1 ? -1 : 0; if (sd && side && sd !== side) zc++; if (sd) side = sd; }
    const dur = t[t.length - 1] - t[0];
    const freq = zc / 2 / (dur || 1);
    const hvp = quant(hv.map(Math.abs), 0.95);
    const keep = (i) => !mask[i];
    const pr = linreg(head.filter((_, i) => keep(i)), eye.filter((_, i) => keep(i)));
    const gainPos = -pr.slope;
    // slow-phase gain: regression of eye on head inside each saccade-free stretch, weighted by head excursion
    let num = 0, den = 0, nP = 0, dP = 0, nN = 0, dN = 0;
    for (let a = 0; a < S.length;) {
      if (mask[a]) { a++; continue; }
      // stretch without saccades, gaps or head-direction reversals
      let b = a;
      const dir = (i) => Math.sign(head[i + 1] - head[i]);
      while (b + 1 < S.length && !mask[b + 1] && t[b + 1] - t[b] < 0.2 && (b === a || dir(b) === dir(a) || Math.abs(head[b + 1] - head[b]) < 0.05)) b++;
      if (b - a >= 2) {
        const hs = head.slice(a, b + 1), es = eye.slice(a, b + 1);
        const range = Math.max(...hs) - Math.min(...hs);
        if (range > 1) {
          const lr = linreg(hs, es);
          if (fin(lr.slope)) {
            const w = range;
            num += -lr.slope * w; den += w;
            if (hs[hs.length - 1] > hs[0]) { nP += -lr.slope * w; dP += w; } else { nN += -lr.slope * w; dN += w; }
          }
        }
      }
      a = b + 1;
    }
    const gainVel = den ? num / den : NaN, gP = dP ? nP / dP : NaN, gN = dN ? nN / dN : NaN;
    const gm = median(gaze.filter((_, i) => keep(i)));
    const gErr = Math.sqrt(mean(gaze.filter((_, i) => keep(i)).map(v => (v - gm) ** 2)));
    const r = { name: sg.name, ax, amp, freq, hvp, gainPos, gainVel, gP, gN, r: -pr.r, sacRate: nSac / (dur || 1), gErr, flipped, c };
    out.push(r);
    const dirs = ax === 'h' ? ['rightward', 'leftward'] : ['downward', 'upward'];
    if (amp < 4) summary.push({ level: 'warning', text: `${name}: the head moved only ±${f1(amp)}° – move about 15–20° each way for a valid measurement.` });
    else {
      const g = fin(gainVel) ? gainVel : gainPos;
      let level = 'good', txt = `${name} VOR slow-phase gain <b>${f1(g, 2)}</b> (position gain ${f1(gainPos, 2)}; head ±${f1(amp, 0)}° at ${f1(freq)} Hz, peak ${f1(hvp, 0)}°/s)`;
      if (!(g >= 0.6)) { level = 'critical'; txt += ' – markedly reduced: the eyes do not counter-rotate enough (bilateral vestibular loss?) – or poor fixation / tracking.'; }
      else if (g < 0.8) { level = 'warning'; txt += ' – reduced.'; }
      else if (g > 1.25) { level = 'warning'; txt += ' – higher than expected (check calibration scaling / head-pose tracking).'; }
      else txt += ' – normal range.';
      summary.push({ level, text: txt });
      if (r.sacRate > 0.8) summary.push({ level: 'warning', text: `${name}: ${f1(r.sacRate)} refixation saccades/s during head movement – catch-up saccades suggest an inadequate VOR.` });
      if (fin(gP) && fin(gN) && Math.abs(gP - gN) / Math.max(0.1, (gP + gN) / 2) > 0.25)
        summary.push({ level: 'warning', text: `${name}: asymmetric gain – ${f1(gP, 2)} for ${dirs[0]} vs ${f1(gN, 2)} for ${dirs[1]} head movement. A unilateral vestibular loss lowers the gain for head turns <b>toward</b> the affected side.` });
    }
    if (flipped) notes.push(`${name}: head-angle sign was aligned using facial landmarks.`);
    figures.push({ kind: 'series', title: `${name} – head angle, eye-in-head angle (inverted) and gaze in space (°)`, file: `vor_${ax}`, t0: t[0], t1: t[t.length - 1], yLabel: '°',
      lines: [{ label: 'Head', color: '--series-2', t, y: head }, { label: '− eye in head', color: '--series-1', t, y: eye.map(v => -v) }, { label: 'Gaze (eye + head)', color: '--series-3', t, y: gaze.map(v => v - gm) }] });
  }
  notes.push('With a visible target this measures the visually-enhanced VOR: at slow head speeds smooth pursuit can mask a vestibular loss. Faster movements (≥1–2 Hz) or a clinical head-impulse test are more sensitive.');
  if (!res.calibrated) notes.push('Uncalibrated: eye angles use an anatomical approximation, so gains near 1 may be off by ~20%. Calibrate first for better gain estimates.');
  return {
    summary, notes,
    tables: [{ title: 'VOR metrics', cols: ['Segment', 'Head amplitude ±°', 'Head frequency Hz', 'Peak head velocity °/s', 'Slow-phase gain', 'Position gain', 'Gain +dir / −dir', 'r', 'Refixation saccades/s', 'Gaze error RMS °'],
      rows: out.filter(r => !r.empty).map(r => [r.name, f1(r.amp), f1(r.freq), f1(r.hvp, 0), f1(r.gainVel, 2), f1(r.gainPos, 2), `${f1(r.gP, 2)} / ${f1(r.gN, 2)}`, f1(r.r, 2), f1(r.sacRate), f1(r.gErr)]) }],
    figures, plots: [],
    legend: 'Slow-phase gain = eye-in-head movement / head movement between saccades (opposite sign); position gain includes catch-up saccades. 1.0 = perfect compensation. +dir = head turning right (horizontal) or pitching down (vertical).',
  };
}

// ======================================================================== 5. convergence
function analyseConvergence(res, D) {
  const deg = degFn(res);
  const segs = res.segments.filter(s => s.kind === 'verg');
  const rows = [], cyc = [], summary = [], notes = [];
  const shades = [];
  let lastFar = null;
  const hasPupil = res.samples.some(s => fin(s.pR) || fin(s.pL));
  for (const sg of segs) {
    if (sg.meta.phase === 'far') { lastFar = sg; continue; }
    shades.push({ a: sg.t0, b: sg.t1, color: '--series-2', label: 'near' });
    if (!lastFar) continue;
    const F = samplesIn(res, lastFar.t0 + 1.0, lastFar.t1 - 0.1), N = samplesIn(res, sg.t0 + 1.2, sg.t1 - 0.1);
    if (F.length < 5 || N.length < 5) { rows.push([sg.meta.cycle, '–', '–', '–', '–', '–', '–', '–']); continue; }
    const fR = medKey(F, 'HR'), fL = medKey(F, 'HL');
    const adR = -deg('HR', medKey(N, 'HR') - fR), adL = deg('HL', medKey(N, 'HL') - fL);
    const verg = adR + adL;
    const vShift = deg('V', medKey(N, 'V') - medKey(F, 'V'));
    const tr = samplesIn(res, sg.t0, sg.t1).map(s => ({ t: s.t - sg.t0, v: deg('HL', s.HL - fL) - deg('HR', s.HR - fR) }));
    const on = verg > 2 ? tr.find(p => p.v >= 0.5 * verg) : null;
    const steady = tr.filter(p => p.t >= 1.2);
    const sus = verg > 2 && steady.length ? steady.filter(p => p.v >= 0.5 * verg).length / steady.length : NaN;
    let pup = NaN, pupR = NaN, pupL = NaN;
    if (hasPupil) {
      const ch = (k) => median(N.map(s => s[k])) / median(F.map(s => s[k])) - 1;
      pupR = ch('pR'); pupL = ch('pL');
      pup = mean([pupR, pupL]);
    }
    cyc.push({ adR, adL, verg, vShift, lat: on ? on.t : NaN, sus, pup, pupR, pupL });
    rows.push([sg.meta.cycle, f1(adR), f1(adL), f1(verg), f1(vShift), on ? f1(on.t * 1000, 0) : '–', pct(sus), pct(pup)]);
  }
  const mv = median(cyc.map(c => c.verg)), mR = median(cyc.map(c => c.adR)), mL = median(cyc.map(c => c.adL));
  const U = D.unit;
  if (!cyc.length) summary.push({ level: 'warning', text: 'No complete near/far cycle could be analysed (eyes not tracked).' });
  else {
    if (!(mv >= 8)) summary.push({ level: 'warning', text: `Reduced convergence: total vergence ${f1(mv)}${U} (right eye adducted ${f1(mR)}${U}, left ${f1(mL)}${U}). Convergence insufficiency is likely if the near point is also remote${(res.opts?.near || 'nose') === 'nose' ? ' – note that the nose tip is a very near target that many healthy people find hard' : ''}.` });
    else summary.push({ level: 'good', text: `Convergence present: total ${f1(mv)}${U} (right eye adducted ${f1(mR)}${U}, left ${f1(mL)}${U}; median latency ${f1(median(cyc.map(c => c.lat)) * 1000, 0)} ms).` });
    const hi = Math.max(mR, mL), lo = Math.min(mR, mL);
    if (hi > 4 && lo / hi < 0.5) {
      const weak = mR < mL ? 'R' : 'L';
      summary.push({ level: 'warning', text: `The <b>${EYE[weak]} eye</b> adducted much less (${f1(lo)}${U} vs ${f1(hi)}${U}) – one eye fails to converge (decompensating exophoria / exotropia, medial rectus weakness, or monocular fixation). In INO convergence is often preserved.` });
    }
    const ms = median(cyc.map(c => c.sus));
    if (fin(ms) && ms < 0.6) summary.push({ level: 'warning', text: `Convergence was not maintained (held for only ${pct(ms)} of the near phase) – the eyes drift apart (convergence fatigue / break).` });
  }
  // near triad: convergence + accommodation + miosis
  const near = res.opts?.near || 'nose';
  const okFrac = (k) => { const f = res.samples.filter(okS); return f.length ? f.filter(s => fin(s[k])).length / f.length : 0; };
  const pv = { R: okFrac('pR'), L: okFrac('pL') };
  const mp = median(cyc.map(c => c.pup)), mpR = median(cyc.map(c => c.pupR)), mpL = median(cyc.map(c => c.pupL));
  const pupilOK = Math.min(pv.R, pv.L) >= 0.4 && fin(mp);
  if (hasPupil && !pupilOK) summary.push({ level: 'warning', text: `⚠ <b>Pupil not tracked reliably</b> (measured in ${pct(pv.R)} / ${pct(pv.L)} of frames, right / left) – the near pupil response cannot be judged. Light the face from the front and sit closer.` });
  const miosis = pupilOK && mp < -0.08;
  if (pupilOK) summary.push({ level: miosis ? 'good' : 'warning', text: miosis ? `Near pupil constriction (miosis) present: right ${pct(-mpR)}, left ${pct(-mpL)} smaller at near.` : `No clear near pupil constriction (${pct(mp)}).${near === 'nose' ? ' The nose tip is a weak accommodative target – repeat with small print at 20–25 cm.' : ''}` });
  const acc = res.accommodation;
  if (near === 'card') {
    if (acc === 'Y') summary.push({ level: 'good', text: 'Accommodation: the small print was seen <b>sharp</b> at 20–25 cm.' });
    else if (acc === 'B') summary.push({ level: 'warning', text: 'Accommodation: the print was <b>blurred</b> at 20–25 cm – reduced accommodation (presbyopia after ~45 years, uncorrected refractive error, or accommodative paresis e.g. tonic pupil, III nerve, drugs).' });
    else if (acc === 'N') summary.push({ level: 'warning', text: 'Accommodation: the print could not be read at 20–25 cm (accommodation insufficient, poor vision, or the target was too small).' });
    const conv = fin(mv) && mv >= 8;
    const parts = [`convergence ${conv ? '✓' : fin(mv) ? '✗' : '?'}`, `accommodation ${acc === 'Y' ? '✓' : acc ? '✗' : '?'}`, `miosis ${pupilOK ? (miosis ? '✓' : '✗') : '?'}`];
    (conv && acc === 'Y' && miosis ? notes : summary).push(conv && acc === 'Y' && miosis ? `Near triad complete: ${parts.join(', ')}.`
      : { level: 'warning', text: `Near (accommodation) reflex: ${parts.join(', ')} – ${conv || acc === 'Y' || miosis ? 'incomplete near triad' : 'near response not demonstrated'}.` });
  }
  // light–near dissociation, using this subject's latest light-reflex result
  const LR = res.lightReflex;
  if (LR && pupilOK) {
    const light = mean([LR.relR, LR.relL]);
    if (fin(light)) {
      const nearC = -mp;
      if (light < 0.1 && nearC >= Math.max(0.08, light + 0.05))
        summary.push({ level: 'critical', text: `<b>Light–near dissociation</b>: pupils constrict ${pct(nearC)} to near but only ${pct(light)} to light (light-reflex test of ${new Date(LR.created).toLocaleDateString()}). Causes: Argyll Robertson pupils (neurosyphilis), tonic (Adie) pupil, dorsal midbrain (Parinaud) syndrome, diabetes, or a severe afferent (optic nerve / retina) defect.` });
      else notes.push(`Light reflex (earlier test): ${pct(light)} constriction; near: ${pct(nearC)} – no light–near dissociation.`);
    }
  } else if (near === 'card' && !LR) notes.push('Run the pupillary light-reflex test for the same subject to compare light and near responses (light–near dissociation).');
  notes.push('Vergence = right-eye adduction + left-eye adduction (eye-in-head, relative to the far dot). Looking at the nose tip also moves the eyes down (vertical shift column).');
  if (!res.calibrated) notes.push('Uncalibrated: angles use an anatomical approximation.');
  const tr = res.samples.filter(okS);
  const t0 = segs[0]?.t0 ?? 0, t1 = segs[segs.length - 1]?.t1 ?? 0;
  const f0 = segs[0] ? samplesIn(res, segs[0].t0 + 1, segs[0].t1) : [];
  const zR = medKey(f0, 'HR'), zL = medKey(f0, 'HL');
  return {
    summary, notes,
    tables: [{ title: 'Near / far cycles', cols: ['Cycle', `R adduction ${U}`, `L adduction ${U}`, `Vergence ${U}`, `Vertical shift ${U}`, 'Latency to 50% ms', 'Sustained', 'Pupil change (R/L mean)'], rows }],
    figures: [{ kind: 'series', title: 'Eye-in-head horizontal position (°, + = subject\'s right) – near phases shaded', file: 'convergence', t0, t1, yLabel: '°', shades,
      lines: [{ label: 'Right eye', color: '--series-3', t: tr.map(s => s.t), y: tr.map(s => deg('HR', s.HR - zR)) },
              { label: 'Left eye', color: '--series-4', t: tr.map(s => s.t), y: tr.map(s => deg('HL', s.HL - zL)) },
              { label: 'Vergence (L − R)', color: '--series-1', t: tr.map(s => s.t), y: tr.map(s => deg('HL', s.HL - zL) - deg('HR', s.HR - zR)) }] }],
    plots: [],
    legend: 'In convergence the right eye moves left (negative) and the left eye moves right (positive).',
  };
}

// ======================================================================== 6. antisaccades
function analyseAntisaccade(res, D) {
  const sg = res.segments[0];
  if (!sg) return { summary: [{ level: 'warning', text: 'No data.' }], notes: [], tables: [], plots: [] };
  const [i0, i1] = indexRange(D, sg.t0, sg.t1);
  const sacc = detectSaccades(D, i0, i1, { minAmp: 1.0 });
  const trials = [];
  for (const e of sg.meta.events) {
    if (e.practice || e.t > sg.t1) continue;
    const min = Math.max(1.5, 0.2 * e.amp);
    const cands = sacc.filter(s => s.tOn >= e.t + 0.08 && s.tOn <= e.t + 0.8 && Math.abs(s.dx) >= min && Math.abs(s.dx) >= Math.abs(s.dy) * 0.7);
    const first = cands[0];
    const tr = { t: e.t, side: e.side, amp: e.amp };
    if (!first) tr.kind = 'none';
    else if (Math.sign(first.dx) === e.side) {
      tr.kind = 'error'; tr.lat = first.tOn - e.t;
      const corr = sacc.find(s => s.tOn > first.tOff && s.tOn <= e.t + 1.5 && Math.sign(s.dx) === -e.side && Math.abs(s.dx) >= 0.5 * e.amp);
      tr.corrected = !!corr; tr.corrLat = corr ? corr.tOn - e.t : NaN;
    } else {
      tr.kind = 'correct'; tr.lat = first.tOn - e.t; tr.gain = Math.abs(first.dx) / e.amp;
    }
    trials.push(tr);
  }
  const C = trials.filter(t => t.kind === 'correct'), E = trials.filter(t => t.kind === 'error'), N = trials.filter(t => t.kind === 'none');
  const er = (C.length + E.length) ? E.length / (C.length + E.length) : NaN;
  const latC = median(C.map(t => t.lat)), latE = median(E.map(t => t.lat));
  const corrFrac = E.length ? E.filter(t => t.corrected).length / E.length : NaN;
  const age = Number(res.subject?.age) || 0;
  const limit = age >= 60 ? 0.35 : 0.25;
  const summary = [], notes = [];
  if (N.length > trials.length * 0.4) summary.push({ level: 'warning', text: `No eye movement detected in ${N.length}/${trials.length} trials – check tracking / calibration.` });
  if (fin(er)) summary.push(er > limit ? { level: 'critical', text: `Antisaccade error rate <b>${pct(er)}</b> (${E.length}/${C.length + E.length}) – elevated (typical ${age >= 60 ? '≤35% over 60 y' : '10–25% in adults'}). Reflexive glances toward the cue suggest impaired inhibitory (frontal / prefrontal) control – seen in PSP, Huntington's, Alzheimer's and other dementias, schizophrenia, ADHD; also with fatigue.` }
                         : { level: 'good', text: `Antisaccade error rate ${pct(er)} (${E.length}/${C.length + E.length}) – within the typical range.` });
  if (fin(latC)) summary.push(latC > 0.4 ? { level: 'warning', text: `Correct antisaccade latency ${f1(latC * 1000, 0)} ms – prolonged (typical 250–350 ms).` }
                                         : { level: 'good', text: `Correct antisaccade latency ${f1(latC * 1000, 0)} ms (typical 250–350 ms).` });
  if (E.length >= 3 && corrFrac < 0.8) summary.push({ level: 'warning', text: `Only ${pct(corrFrac)} of errors were corrected – uncorrected errors suggest poor error monitoring (more typical of dementia than of healthy ageing).` });
  notes.push(`Error prosaccade latency ${f1(latE * 1000, 0)} ms; correct antisaccade gain ${f1(median(C.map(t => t.gain)), 2)} (antisaccades are normally hypometric, gain ≈0.8–0.9).`);
  notes.push('Webcam timing has ±1 frame uncertainty; amplitude needs calibration.');
  const side = (s) => trials.filter(t => t.side === s);
  const rowFor = (label, ts) => {
    const c = ts.filter(t => t.kind === 'correct'), e = ts.filter(t => t.kind === 'error');
    return [label, ts.length, c.length, e.length, pct((c.length + e.length) ? e.length / (c.length + e.length) : NaN), f1(median(c.map(t => t.lat)) * 1000, 0), f1(median(e.map(t => t.lat)) * 1000, 0), pct(e.length ? e.filter(t => t.corrected).length / e.length : NaN), f1(median(c.map(t => t.gain)), 2), ts.filter(t => t.kind === 'none').length];
  };
  return {
    summary, notes,
    tables: [{ title: 'Antisaccade performance', cols: ['Cue side', 'Trials', 'Correct', 'Errors', 'Error rate', 'Correct latency ms', 'Error latency ms', 'Errors corrected', 'Antisaccade gain', 'No response'],
      rows: [rowFor('All', trials), rowFor('Cue left', side(-1)), rowFor('Cue right', side(1))] }],
    plots: (() => { const ps = []; for (let a = sg.t0; a < sg.t1; a += 20) ps.push({ title: `Antisaccades ${Math.round(a - sg.t0)}–${Math.round(Math.min(sg.t1, a + 20) - sg.t0)} s (target line = cue position)`, si: 0, t0: a, t1: Math.min(sg.t1, a + 20), sacc: sacc.map(s => [s.tOn, s.tOff]), kind: 'saccade' }); return ps; })(),
    legend: 'Error = first saccade toward the cue. Corrected = followed within 1.5 s by a saccade to the opposite side.',
    trials,
  };
}

// ======================================================================== 7. blink rate
function analyseBlink(res, D) {
  const sg = res.segments[0];
  const cond = sg?.meta?.cond || 'rest';
  const t0 = sg ? sg.t0 + 0.5 : 0, t1 = sg ? sg.t1 : 0;
  const S = res.samples.filter(s => s.t >= t0 && s.t <= t1);
  let tFace = 0;
  for (let i = 1; i < S.length; i++) { const d = S[i].t - S[i - 1].t; if (S[i].face && d > 0 && d < 0.25) tFace += d; }
  const ep = blinkEpisodes(res, t0, t1).map(e => ({ ...e, dur: e.b - e.a + (D.dt || 1 / 30) }));
  const blinks = ep.filter(e => e.dur <= 0.5), long = ep.filter(e => e.dur > 0.5 && e.dur <= 2), closures = ep.filter(e => e.dur > 2);
  const min = tFace / 60;
  const rate = min > 0 ? (blinks.length + long.length) / min : NaN;
  const ons = blinks.concat(long).map(e => e.a).sort((a, b) => a - b);
  const ibi = ons.slice(1).map((v, i) => v - ons[i]);
  const ibiM = mean(ibi), ibiCV = ibi.length > 2 ? Math.sqrt(mean(ibi.map(x => (x - ibiM) ** 2))) / ibiM : NaN;
  // per-eye closure completeness and incomplete blinks from the aperture signal
  const ap = { R: [], L: [] };
  for (const s of S) if (s.face) { if (fin(s.opR)) ap.R.push({ t: s.t, v: s.opR }); if (fin(s.opL)) ap.L.push({ t: s.t, v: s.opL }); }
  const baseOf = (e) => quant(ap[e].map(p => p.v), 0.75);
  const bR = baseOf('R'), bL = baseOf('L');
  const closeRatio = (e, b) => median(blinks.map(x => { const w = ap[e].filter(p => p.t >= x.a - 0.05 && p.t <= x.b + 0.05).map(p => p.v); return w.length ? Math.min(...w) / b : NaN; }));
  const cR = closeRatio('R', bR), cL = closeRatio('L', bL);
  let incomplete = 0;
  {
    const sm = smoothMedian(ap.R.map((p, i) => ({ t: p.t, v: mean([p.v, ap.L[i]?.v]) })), 2.0);
    const raw = ap.R.map((p, i) => ({ t: p.t, v: mean([p.v, ap.L[i]?.v]) }));
    let inDip = false, dipStart = 0, minV = 1;
    for (let i = 0; i < raw.length; i++) {
      const isBlink = ep.some(e => raw[i].t >= e.a - 0.08 && raw[i].t <= e.b + 0.08);
      const low = !isBlink && raw[i].v < 0.7 * sm[i].v;
      if (low && !inDip) { inDip = true; dipStart = raw[i].t; minV = raw[i].v; }
      else if (low) minV = Math.min(minV, raw[i].v);
      else if (inDip) { inDip = false; const d = raw[i].t - dipStart; if (d >= 0.05 && d <= 0.4) incomplete++; }
    }
  }
  const norm = cond === 'talk' ? [10, 35] : [8, 25];
  const summary = [], notes = [];
  if (!fin(rate)) summary.push({ level: 'warning', text: 'Not enough face-tracked time to estimate the blink rate.' });
  else {
    const lvl = rate < norm[0] ? 'warning' : rate > norm[1] ? 'warning' : 'good';
    let txt = `Blink rate <b>${f1(rate, 0)}/min</b> (${blinks.length + long.length} blinks in ${f1(min, 1)} min, ${cond === 'talk' ? 'talking' : 'resting'}; typical ${norm[0]}–${norm[1]}/min).`;
    if (rate < norm[0]) txt += ' Reduced – seen in Parkinson\'s disease and especially PSP; also during concentrated screen viewing.';
    if (rate > norm[1]) txt += ' Increased – dry eye, blepharospasm, tics, anxiety or fatigue.';
    summary.push({ level: lvl, text: txt });
  }
  if (long.length + closures.length > 2) summary.push({ level: 'warning', text: `${long.length} prolonged blinks (0.5–2 s) and ${closures.length} eye closures (> 2 s) – drowsiness, blepharospasm or apraxia of lid opening.` });
  if (fin(cR) && fin(cL) && Math.abs(cR - cL) > 0.25) {
    const weak = cR > cL ? 'right' : 'left';
    summary.push({ level: 'warning', text: `The <b>${weak} eye</b> closes less completely during blinks (residual opening ${pct(Math.max(cR, cL))} vs ${pct(Math.min(cR, cL))}) – consider facial (VII) nerve weakness / lagophthalmos on that side.` });
  }
  notes.push(`Mean blink duration ${f1(mean(blinks.map(b => b.dur)) * 1000, 0)} ms; inter-blink interval ${f1(ibiM)} s (CV ${f1(ibiCV, 2)}); incomplete blinks ≈ ${incomplete}.`);
  notes.push('Blinks are detected from the face-mesh eyelid signal; at 30 fps very short blinks (< 70 ms) can be missed. Screen viewing lowers the blink rate; talking raises it.');
  const allT = ap.R.map(p => p.t);
  return {
    summary, notes,
    tables: [{ title: 'Blink metrics', cols: ['Measure', 'Value'], rows: [
      ['Condition', cond === 'talk' ? 'talking' : 'resting'], ['Face-tracked time', `${f1(tFace, 0)} s`], ['Blinks (≤ 0.5 s)', blinks.length], ['Prolonged blinks (0.5–2 s)', long.length],
      ['Eye closures (> 2 s)', closures.length], ['Blink rate', `${f1(rate, 1)} /min`], ['Mean blink duration', `${f1(mean(blinks.map(b => b.dur)) * 1000, 0)} ms`],
      ['Inter-blink interval (mean, CV)', `${f1(ibiM)} s, ${f1(ibiCV, 2)}`], ['Incomplete blinks', incomplete], ['Residual opening during blinks R / L', `${pct(cR)} / ${pct(cL)}`]] }],
    figures: [{ kind: 'series', title: 'Eyelid aperture (eye-widths) – blinks shaded', file: 'blinks', t0, t1, yLabel: 'aperture', shades: ep.map(e => ({ a: e.a, b: e.b + (D.dt || 0.033), color: '--critical' })),
      lines: [{ label: 'Right eye', color: '--series-3', t: allT, y: ap.R.map(p => p.v) }, { label: 'Left eye', color: '--series-4', t: ap.L.map(p => p.t), y: ap.L.map(p => p.v) }] }],
    plots: [],
  };
}

// ======================================================================== 8. tracking among distractors
function analyseMOT(res, D) {
  const out = [];
  for (let si = 0; si < res.segments.length; si++) {
    const sg = res.segments[si];
    if (sg.kind !== 'mot') continue;
    const m = sg.meta;
    const S = res.samples.filter(s => s.t >= sg.t0 + 0.4 && s.t <= sg.t1 && okS(s) && fin(s.od));
    if (S.length < 15) { out.push({ si, trial: m.trial, empty: true, answer: m.answer }); continue; }
    const tol = Math.max(3, 2.5 * (m.rDeg || 1));
    const on = S.filter(s => s.on === 0 && s.od <= tol).length / S.length;
    const runs = (pred, minDur) => {
      let n = 0, a = null;
      for (let i = 0; i < S.length; i++) {
        if (pred(S[i])) { if (a == null) a = S[i].t; }
        else if (a != null) { if (S[i - 1].t - a >= minDur) n++; a = null; }
      }
      if (a != null && S[S.length - 1].t - a >= minDur) n++;
      return n;
    };
    const capt = runs(s => s.on !== 0 && s.dd < s.od, 0.3);
    const lost = runs(s => s.od > 6, 0.5);
    out.push({ si, trial: m.trial, n: m.n, speed: m.speed, on, medDist: median(S.map(s => s.od)), capt, lost, answer: m.answer });
  }
  const ok = out.filter(o => !o.empty);
  const answered = out.filter(o => o.answer && o.answer.correct != null);
  const acc = answered.length ? answered.filter(o => o.answer.correct).length / answered.length : NaN;
  const onM = mean(ok.map(o => o.on));
  const summary = [], notes = [];
  if (!ok.length) summary.push({ level: 'warning', text: 'No trial had enough tracked gaze samples.' });
  else summary.push(onM < 0.5 ? { level: 'warning', text: `Gaze stayed on the target only <b>${pct(onM)}</b> of the time (median distance ${f1(median(ok.map(o => o.medDist)))}°, ${f1(mean(ok.map(o => o.capt)))} distractor captures per trial) – poor tracking or poor calibration.` }
                               : { level: 'good', text: `Gaze stayed on the target <b>${pct(onM)}</b> of the time (median distance ${f1(median(ok.map(o => o.medDist)))}°, ${f1(mean(ok.map(o => o.capt)))} distractor captures per trial).` });
  if (fin(acc)) summary.push(acc < 0.6 ? { level: 'warning', text: `Picked the right object in ${answered.filter(o => o.answer.correct).length}/${answered.length} trials (${pct(acc)}) – the target was often lost.` }
                                       : { level: 'good', text: `Picked the right object in ${answered.filter(o => o.answer.correct).length}/${answered.length} trials (${pct(acc)}).` });
  notes.push('“On target” = gaze nearer to the target than to any distractor and within 3° (or 2.5 object radii). A distractor capture = gaze nearer a distractor for ≥ 300 ms. Accuracy depends on calibration – calibrate first.');
  if (!res.calibrated) notes.push('Uncalibrated: gaze positions are approximate, so on-target time is under-estimated.');
  return {
    summary, notes,
    tables: [{ title: 'Tracking trials', cols: ['Trial', 'Objects', 'Speed °/s', 'On target', 'Median distance °', 'Distractor captures', 'Lost-target episodes', 'Answer'],
      rows: out.map(o => [o.trial, o.n ?? '–', o.speed ?? '–', o.empty ? '–' : pct(o.on), o.empty ? '–' : f1(o.medDist), o.empty ? '–' : o.capt, o.empty ? '–' : o.lost, !o.answer || o.answer.correct == null ? 'skipped' : o.answer.correct ? 'correct' : 'wrong']) }],
    plots: ok.map(o => ({ title: `Trial ${o.trial} – gaze vs target`, si: o.si, t0: res.segments[o.si].t0, t1: res.segments[o.si].t1, sacc: [], kind: 'pursuit' })),
  };
}

// ======================================================================== 9. diplopia chart (red-cyan)
export function diplopiaCharts(res) {
  const charts = {};
  for (const p of res.points || []) {
    const e = p.chartEye;
    (charts[e] ||= { eye: e, fixEye: p.fixEye, pts: {} }).pts[p.pos] = p;
  }
  for (const ch of Object.values(charts)) {
    for (const p of Object.values(ch.pts)) {
      if (p.missing || !fin(p.cx)) { p.dev = null; continue; }
      const dx = p.cx - p.tx, dy = p.cy - p.ty;
      // eso (+) = displaced toward the nose; hyper (+) = displaced up
      p.dev = { dx, dy, h: ch.eye === 'R' ? -dx : dx, v: -dy };
    }
    const order = ['R', 'UR', 'U', 'UL', 'L', 'DL', 'D', 'DR'];
    const poly = order.map(k => ch.pts[k]).filter(p => p?.dev).map(p => [p.cx, p.cy]);
    let area = 0;
    for (let i = 0; i < poly.length; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]; area += x1 * y2 - x2 * y1; }
    ch.area = poly.length >= 6 ? Math.abs(area) / 2 : NaN;
  }
  return charts;
}
function analyseDiplopia(res) {
  const charts = diplopiaCharts(res);
  const summary = [], notes = [], rows = [];
  const hTxt = (h) => (Math.abs(h) < 0.5 ? 'ortho' : h > 0 ? 'eso' : 'exo');
  const vTxt = (v) => (Math.abs(v) < 0.5 ? '' : v > 0 ? 'hyper' : 'hypo');
  for (const e of ['R', 'L']) {
    const ch = charts[e];
    if (!ch) continue;
    const C = ch.pts.C;
    for (const key of Object.keys(GAZE9)) {
      const p = ch.pts[key];
      if (!p) continue;
      if (!p.dev) { rows.push([`${EYE[e]} eye`, GAZE9[key].short, 'not seen', '–', '–', '–']); continue; }
      rows.push([`${EYE[e]} eye (${EYE[ch.fixEye]} fixing)`, GAZE9[key].short, `${sgnTxt(p.dev.h)}° (${sgnTxt(PD(p.dev.h), 0)} PD) ${hTxt(p.dev.h)}`, `${sgnTxt(p.dev.v)}° (${sgnTxt(PD(p.dev.v), 0)} PD) ${vTxt(p.dev.v)}`, f1(p.rot), `${f1(p.cx)}, ${f1(p.cy)}`]);
    }
    if (C?.dev) {
      const big = Math.abs(C.dev.h) >= 1 || Math.abs(C.dev.v) >= 0.6;
      summary.push({ level: big ? 'warning' : 'good', text: `Primary position, ${EYE[e]} eye (${EYE[ch.fixEye]} eye fixing): ${Math.abs(C.dev.h) < 0.5 ? 'no horizontal deviation' : `${f1(Math.abs(PD(C.dev.h)), 0)} PD ${hTxt(C.dev.h)}`}${Math.abs(C.dev.v) >= 0.5 ? `, ${f1(Math.abs(PD(C.dev.v)), 0)} PD ${vTxt(C.dev.v)}` : ', no vertical deviation'}${fin(C.rot) && Math.abs(C.rot) >= 2 ? `, line tilted ${f1(C.rot)}°` : ''}.` });
      // under / over-action: displacement relative to primary, along the outward direction of each position
      let worst = null, best = null;
      for (const key of Object.keys(GAZE9)) {
        if (key === 'C') continue;
        const p = ch.pts[key];
        if (!p?.dev) continue;
        const ux = p.tx, uy = p.ty, n = Math.hypot(ux, uy) || 1;
        const proj = ((p.dev.dx - C.dev.dx) * ux + (p.dev.dy - C.dev.dy) * uy) / n;
        if (!worst || proj < worst.proj) worst = { key, proj };
        if (!best || proj > best.proj) best = { key, proj };
      }
      if (worst && worst.proj < -2) summary.push({ level: 'critical', text: `${EYE[e][0].toUpperCase() + EYE[e].slice(1)} eye chart displaced inward by ${f1(-worst.proj)}° in ${GAZE9[worst.key].short.toLowerCase()} gaze – suggests <b>underaction of the ${EYE[e]} ${FIELD[e][worst.key]}</b>.` });
      if (best && best.proj > 2) notes.push(`${EYE[e][0].toUpperCase() + EYE[e].slice(1)} eye chart displaced outward by ${f1(best.proj)}° in ${GAZE9[best.key].short.toLowerCase()} gaze – overaction of the ${EYE[e]} ${FIELD[e][best.key]} (often secondary to a palsy of its yoke muscle in the other eye).`);
      const hs = Object.values(ch.pts).filter(p => p.dev).map(p => PD(p.dev.h)), vs = Object.values(ch.pts).filter(p => p.dev).map(p => PD(p.dev.v));
      if (hs.length >= 5) {
        const hr = Math.max(...hs) - Math.min(...hs), vr = Math.max(...vs) - Math.min(...vs);
        notes.push(`${EYE[e][0].toUpperCase() + EYE[e].slice(1)} eye chart: horizontal deviation varies by ${f1(hr, 0)} PD and vertical by ${f1(vr, 0)} PD across positions – ${hr > 5 || vr > 3 ? '<b>incomitant</b> (paralytic / restrictive pattern)' : 'comitant'}.`);
      }
    }
  }
  if (charts.R && charts.L && fin(charts.R.area) && fin(charts.L.area)) {
    const small = charts.R.area < charts.L.area ? 'R' : 'L';
    const ratio = Math.min(charts.R.area, charts.L.area) / Math.max(charts.R.area, charts.L.area);
    if (ratio < 0.8) summary.push({ level: 'warning', text: `The <b>${EYE[small]} eye</b> chart is smaller (${pct(ratio)} of the other) – in a Hess/Lancaster chart the smaller field usually belongs to the eye with the paretic (or restricted) muscle.` });
    else notes.push(`Chart sizes similar (ratio ${f1(ratio, 2)}).`);
  }
  const missing = (res.points || []).filter(p => p.missing).length;
  if (missing) notes.push(`${missing} position(s) marked "cannot see both" – suppression or a very large deviation.`);
  notes.push('Deviation = where the cursor eye points relative to the target (eso + = toward the nose, hyper + = up). PD = prism dioptres (100·tan θ). Line tilt + = clockwise as seen by the subject. Requires normal retinal correspondence; head must stay still and centred.');
  if (!summary.length) summary.push({ level: 'warning', text: 'No positions recorded.' });
  return {
    summary, notes,
    tables: [{ title: 'Deviation at each position', cols: ['Chart', 'Position', 'Horizontal (eso + / exo −)', 'Vertical (hyper + / hypo −)', 'Line tilt °', 'Cursor x,y °'], rows }],
    figures: [{ kind: 'hess', title: 'Diplopia chart (subject\'s view) – target grid and where each eye points', file: 'diplopia_chart' }],
    plots: [],
  };
}
