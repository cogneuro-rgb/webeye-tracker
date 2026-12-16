// Nystagmus classification from the per-position fast/slow-phase analysis: waveform (jerk / pendular, slow-phase
// velocity profile), plane and direction, gaze dependence (Alexander's law, direction-changing), effect of fixation
// removal, conjugacy between the eyes, and the most likely type with its usual causes.
import { detectSaccades, nystagmusAxis, spectralPeak } from './analysis.js';

const fin = Number.isFinite;
const median = (a) => { const f = a.filter(fin).sort((x, y) => x - y); if (!f.length) return NaN; const m = f.length >> 1; return f.length % 2 ? f[m] : (f[m - 1] + f[m]) / 2; };
const f1 = (x, d = 1) => (fin(x) ? (+x).toFixed(d) : '–');
const hDir = (d) => (d > 0 ? 'right' : 'left');
const vDir = (d) => (d > 0 ? 'down' : 'up');

// Slow-phase velocity profile: quadratic fit of each slow phase; index = velocity change across the slow phase relative
// to its mean velocity (+ = accelerating, − = decelerating). Only slow phases drifting opposite to the fast phases count.
function slowPhaseShape(D, i0, i1, sacc, axis, dom) {
  const P = D[axis];
  const bounds = [i0, ...sacc.flatMap(s => [s.pre, s.post]), i1 - 1];
  const idx = [];
  for (let j = 0; j < bounds.length; j += 2) {
    const a = bounds[j] + 1, b = bounds[j + 1] - 1;
    const tt = [], pp = [];
    for (let i = a; i <= b; i++) if (D.valid[i] && fin(P[i])) { tt.push(D.t[i]); pp.push(P[i]); }
    if (tt.length < 6 || tt[tt.length - 1] - tt[0] < 0.15) continue;
    const T = tt[tt.length - 1] - tt[0], mt = (tt[0] + tt[tt.length - 1]) / 2;
    // least squares p = c0 + c1 u + c2 u², u = t − mt
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
    for (let k = 0; k < tt.length; k++) {
      const u = tt[k] - mt, y = pp[k];
      s0++; s1 += u; s2 += u * u; s3 += u ** 3; s4 += u ** 4; y0 += y; y1 += u * y; y2 += u * u * y;
    }
    const det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2);
    if (!det) continue;
    const c1 = (s0 * (y1 * s4 - s3 * y2) - y0 * (s1 * s4 - s3 * s2) + s2 * (s1 * y2 - y1 * s2)) / det;
    const c2 = (s0 * (s2 * y2 - y1 * s3) - s1 * (s1 * y2 - y1 * s2) + y0 * (s1 * s3 - s2 * s2)) / det;
    if (Math.sign(c1) !== -dom || Math.abs(c1) < 0.8) continue;
    idx.push((2 * c2 * T) / c1);       // relative change in velocity over the slow phase
  }
  return idx.length >= 3 ? { index: median(idx), n: idx.length } : null;
}

function corrDetrended(a, b, valid, i0, i1) {
  const xs = [], ys = [];
  for (let i = i0; i < i1; i++) if (valid[i] && fin(a[i]) && fin(b[i])) { xs.push(a[i]); ys.push(b[i]); }
  if (xs.length < 20) return NaN;
  const d = (v) => { const out = []; for (let i = 2; i < v.length; i++) out.push(v[i] - v[i - 2]); return out; };   // high-pass
  const X = d(xs), Y = d(ys);
  const mx = X.reduce((s, v) => s + v, 0) / X.length, my = Y.reduce((s, v) => s + v, 0) / Y.length;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < X.length; i++) { sxy += (X[i] - mx) * (Y[i] - my); sxx += (X[i] - mx) ** 2; syy += (Y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}

// list: [{pos, name, i0, i1, h?, v?, ph?, pv?}]; pos: centre | left | right | up | down | blank | centre2 | video | oblique keys
export function classifyNystagmus(D, list) {
  const P = [];
  for (const p0 of list) {
    if (!(p0.i1 - p0.i0 > 20)) continue;
    const sacc = detectSaccades(D, p0.i0, p0.i1);
    const h = p0.h || nystagmusAxis(D, p0.i0, p0.i1, sacc, 'x');
    const v = p0.v || nystagmusAxis(D, p0.i0, p0.i1, sacc, 'y');
    const ph = p0.ph !== undefined ? p0.ph : spectralPeak(D, p0.i0, p0.i1, 'x');
    const pv = p0.pv !== undefined ? p0.pv : spectralPeak(D, p0.i0, p0.i1, 'y');
    const p = { ...p0, sacc, h, v, ph, pv };
    for (const e of ['R', 'L']) {
      const DD = { ...D, x: D['x' + e], y: D['y' + e] };
      const s2 = detectSaccades(DD, p0.i0, p0.i1);
      p['e' + e] = { h: nystagmusAxis(DD, p0.i0, p0.i1, s2, 'x'), v: nystagmusAxis(DD, p0.i0, p0.i1, s2, 'y') };
    }
    // nystagmus in one eye only (dissociated) can be too small in the binocular average: use that eye's analysis
    for (const ax of ['h', 'v']) {
      if (p[ax].jerk) continue;
      const cand = ['R', 'L'].filter(e => p['e' + e][ax].jerk);
      if (cand.length === 1) { const e = cand[0]; p[ax] = p['e' + e][ax]; p[ax + 'Eye'] = e; }
    }
    // disconjugate vertical oscillation (see-saw) cancels out in the binocular average: check each eye
    if (!p.v.jerk) {
      const pR = spectralPeak({ ...D, y: D.yR }, p0.i0, p0.i1, 'y'), pL = spectralPeak({ ...D, y: D.yL }, p0.i0, p0.i1, 'y');
      if (pv?.pendular || (pR?.pendular && pL?.pendular)) {
        p.vcorr = corrDetrended(D.yR, D.yL, D.valid, p0.i0, p0.i1);
        if (!pv?.pendular && p.vcorr < -0.3) p.pv = { ...pR, amp: (pR.amp + pL.amp) / 2, pendular: true, disconj: true };
      }
    }
    const Dof = (e) => (e ? { ...D, x: D['x' + e], y: D['y' + e] } : D);
    p.wfH = p.h.jerk ? slowPhaseShape(Dof(p.hEye), p0.i0, p0.i1, p.hEye ? detectSaccades(Dof(p.hEye), p0.i0, p0.i1) : sacc, 'x', p.h.dom) : null;
    p.wfV = p.v.jerk ? slowPhaseShape(Dof(p.vEye), p0.i0, p0.i1, p.vEye ? detectSaccades(Dof(p.vEye), p0.i0, p0.i1) : sacc, 'y', p.v.dom) : null;
    p.nys = p.h.jerk || p.v.jerk || !!ph?.pendular || !!p.pv?.pendular;
    P.push(p);
  }
  const at = (...keys) => P.find(p => keys.includes(p.pos));
  const C = at('centre', 'video', 'C'), Lg = at('left', 'L'), Rg = at('right', 'R'), Ug = at('up', 'U'), Dg = at('down', 'D'), B = at('blank');
  const anyN = P.filter(p => p.nys);
  const features = [];
  if (!anyN.length) return { present: false, type: 'none', features: [['Nystagmus', 'not detected']], summary: null, notes: [] };

  const hJ = anyN.filter(p => p.h.jerk), vJ = anyN.filter(p => p.v.jerk);
  const pend = anyN.filter(p => (p.ph?.pendular && !p.h.jerk) || (p.pv?.pendular && !p.v.jerk));
  const waveform = hJ.length || vJ.length ? (pend.length ? 'mixed jerk + pendular' : 'jerk (slow drift + fast correction)') : 'pendular (sinusoidal)';
  features.push(['Waveform', waveform]);
  // slow-phase profile
  const idx = [...P.map(p => p.wfH?.index), ...P.map(p => p.wfV?.index)].filter(fin);
  const shapeIdx = median(idx);
  const shape = !fin(shapeIdx) ? null : shapeIdx > 0.35 ? 'increasing' : shapeIdx < -0.35 ? 'decreasing' : 'linear';
  if (shape) features.push(['Slow phase', { increasing: 'increasing velocity (accelerating)', decreasing: 'decreasing velocity (decaying)', linear: 'constant velocity (linear)' }[shape] + ` – index ${f1(shapeIdx, 2)}`]);
  // plane / direction per position
  const eyeTag = (e) => (e ? ` (${e === 'R' ? 'right' : 'left'} eye only)` : '');
  const dirOf = (p) => [p.h.jerk ? `${hDir(p.h.dom)}-beating${eyeTag(p.hEye)}` : '', p.v.jerk ? `${vDir(p.v.dom)}-beating${eyeTag(p.vEye)}` : '', !p.h.jerk && p.ph?.pendular ? `pendular H ${f1(p.ph.f)} Hz` : '', !p.v.jerk && p.pv?.pendular ? `pendular V ${f1(p.pv.f)} Hz` : ''].filter(Boolean).join(' + ') || '–';
  const plane = hJ.length && vJ.length ? 'horizontal and vertical (oblique / mixed)' : hJ.length ? 'horizontal' : vJ.length ? 'vertical' : pend.some(p => p.ph?.pendular) && pend.some(p => p.pv?.pendular) ? 'horizontal and vertical' : pend.some(p => p.ph?.pendular) ? 'horizontal' : 'vertical';
  features.push(['Plane', plane + ' (torsional components cannot be measured with a webcam)']);
  features.push(['By position', P.map(p => `${p.name}: ${p.nys ? dirOf(p) : 'none'}`).join(' · ')]);
  // gaze dependence
  let dirChanging = false, uniDir = 0, degree = null, alexander = false;
  if (Lg && Rg && Lg.h.jerk && Rg.h.jerk && Lg.h.dom < 0 && Rg.h.dom > 0) dirChanging = true;
  if (Ug && Dg && Ug.v.jerk && Dg.v.jerk && Ug.v.dom < 0 && Dg.v.dom > 0) dirChanging = true;
  const hPos = [C, Lg, Rg].filter(p => p && p.h.jerk);
  if (!dirChanging && hPos.length && hPos.every(p => p.h.dom === hPos[0].h.dom)) {
    uniDir = hPos[0].h.dom;
    const toward = uniDir > 0 ? Rg : Lg, away = uniDir > 0 ? Lg : Rg;
    degree = away?.h.jerk ? 3 : C?.h.jerk ? 2 : toward?.h.jerk ? 1 : null;
    const sT = toward?.h.jerk ? Math.abs(toward.h.spv) : 0, sC = C?.h.jerk ? Math.abs(C.h.spv) : 0, sA = away?.h.jerk ? Math.abs(away.h.spv) : 0;
    alexander = !!toward && sT >= sC && sC >= sA && sT > sA;
  }
  if (dirChanging) features.push(['Gaze dependence', 'direction-changing – beats toward the direction of gaze']);
  else if (uniDir) features.push(['Gaze dependence', `unidirectional ${hDir(uniDir)}-beating${degree ? `, ${['', '1st', '2nd', '3rd'][degree]} degree (${['', 'only on gaze toward the fast phase', 'also in primary gaze', 'in all gaze positions'][degree]})` : ''}${alexander ? '; stronger on gaze toward the fast phase (Alexander\'s law)' : ''}`]);
  else if (C && !C.nys && anyN.every(p => p.pos !== 'centre' && p.pos !== 'C')) features.push(['Gaze dependence', 'only in eccentric gaze']);
  // fixation
  let fixIncrease = null;
  if (B && C) {
    const sb = Math.max(B.h.jerk ? Math.abs(B.h.spv) : 0, B.v.jerk ? Math.abs(B.v.spv) : 0), sc = Math.max(C.h.jerk ? Math.abs(C.h.spv) : 0, C.v.jerk ? Math.abs(C.v.spv) : 0);
    if (sb > 1.5 && sb >= 1.5 * sc) fixIncrease = true; else if (sc > 1.5 && sb <= sc * 1.1) fixIncrease = false;
    if (fixIncrease != null) features.push(['Fixation removal', fixIncrease ? `increases (SPV ${f1(sc)} → ${f1(sb)} °/s) – suppressed by fixation` : `no increase (SPV ${f1(sc)} → ${f1(sb)} °/s) – not suppressed by fixation`]);
  }
  // conjugacy (per eye)
  let dissociated = null;
  for (const p of anyN) {
    if (!p.h.jerk) continue;
    const r = Math.abs(p.eR.h.spv), l = Math.abs(p.eL.h.spv);
    if (fin(r) && fin(l) && Math.max(r, l) > 1.5 && Math.min(r, l) / Math.max(r, l) < 0.5) {
      const big = r > l ? 'R' : 'L';
      const abducting = (p.pos === 'right' || p.pos === 'R') ? 'R' : (p.pos === 'left' || p.pos === 'L') ? 'L' : null;
      dissociated = { pos: p.name, big, abducting: abducting === big };
    }
  }
  const seesaw = anyN.find(p => p.pv?.pendular && fin(p.vcorr) && p.vcorr < -0.3);
  features.push(['Conjugacy', seesaw && !dissociated ? 'disconjugate – vertical movements in opposite directions' : dissociated ? `dissociated – larger in the ${dissociated.big === 'R' ? 'right' : 'left'} eye (${dissociated.pos})${dissociated.abducting ? ', the abducting eye' : ''}` : 'conjugate (both eyes similar)']);
  if (seesaw) features.push(['Vertical', `disconjugate vertical oscillation (eyes move in opposite directions, r = ${f1(seesaw.vcorr, 2)})`]);
  // periodic alternation (long primary-gaze recordings)
  let pan = false;
  for (const p of [C, B].filter(Boolean)) {
    const dur = D.t[p.i1 - 1] - D.t[p.i0];
    if (dur < 100) continue;
    const n3 = Math.floor((p.i1 - p.i0) / 3);
    const a = nystagmusAxis(D, p.i0, p.i0 + n3, detectSaccades(D, p.i0, p.i0 + n3), 'x');
    const b = nystagmusAxis(D, p.i1 - n3, p.i1, detectSaccades(D, p.i1 - n3, p.i1), 'x');
    if (a.jerk && b.jerk && a.dom !== b.dom) { pan = true; features.push(['Over time', `direction reversed during the ${f1(dur, 0)}-s recording (${hDir(a.dom)} → ${hDir(b.dom)}-beating)`]); }
  }
  // amplitude
  const amps = anyN.flatMap(p => [p.h.jerk ? p.h.ampFast : NaN, p.v.jerk ? p.v.ampFast : NaN, p.ph?.pendular ? p.ph.amp * 2 : NaN, p.pv?.pendular ? p.pv.amp * 2 : NaN]).filter(fin);
  const ampMax = amps.length ? Math.max(...amps) : NaN;
  if (fin(ampMax)) features.push(['Amplitude', `${ampMax < 2 ? 'small' : ampMax < 5 ? 'moderate' : 'large'} (up to ${f1(ampMax)}°)`]);

  // ---- most likely type
  let type, why, causes;
  const primV = C && C.v.jerk && !C.h.jerk;
  if (pan) { type = 'Periodic alternating nystagmus'; why = 'horizontal nystagmus in primary gaze that reverses direction over time'; causes = 'cerebellar nodulus/uvula lesions, Chiari malformation, MS, drugs; treatable with baclofen'; }
  else if (seesaw) { type = 'See-saw nystagmus'; why = 'pendular vertical oscillation with the eyes moving in opposite directions'; causes = 'parasellar / chiasmal lesions (pituitary tumour), midbrain (interstitial nucleus of Cajal), congenital'; }
  else if (dissociated && dissociated.abducting) { type = 'Dissociated (abducting) nystagmus'; why = `jerk nystagmus mainly in the abducting eye on lateral gaze`; causes = 'internuclear ophthalmoplegia (MLF lesion: MS in the young, stroke in the elderly) – look for slow / limited adduction of the other eye'; }
  else if (primV && C.v.dom > 0) { type = 'Downbeat nystagmus (central vestibular)'; why = 'vertical down-beating nystagmus in primary gaze'; causes = 'cerebellar flocculus / craniocervical junction (Chiari), degeneration, anticonvulsants / lithium, Mg / B12 / thiamine deficiency – usually increases in down and lateral gaze'; }
  else if (primV && C.v.dom < 0) { type = 'Upbeat nystagmus (central vestibular)'; why = 'vertical up-beating nystagmus in primary gaze'; causes = 'medulla / pontomesencephalic / cerebellar vermis lesions, Wernicke encephalopathy, MS, stroke'; }
  else if (!hJ.length && !vJ.length && pend.length) {
    const inPrimary = C && (C.ph?.pendular || C.pv?.pendular);
    type = 'Pendular nystagmus'; why = `sinusoidal oscillation without fast phases${inPrimary ? ' in primary gaze' : ''}`;
    causes = 'infantile (congenital) nystagmus if present since early life (horizontal, conjugate, null zone, damped by convergence); acquired pendular nystagmus in MS or oculopalatal tremor (often with vertical/torsional components, may be disconjugate). Rule out head tremor.';
  }
  else if (dirChanging) { type = 'Gaze-evoked nystagmus (direction-changing)'; why = 'beats toward the direction of gaze' + (shape === 'decreasing' ? ' with decaying slow phases (leaky neural integrator)' : ''); causes = 'cerebellar / brainstem disease (flocculus, nucleus prepositus hypoglossi), anticonvulsants, sedatives, alcohol. Low-amplitude, unsustained end-point nystagmus at extreme gaze can be normal.'; }
  else if (uniDir && shape === 'increasing') { type = 'Infantile (congenital) nystagmus pattern'; why = 'horizontal jerk nystagmus with increasing-velocity slow phases'; causes = 'infantile nystagmus syndrome (often with a null zone and damping on convergence; present since early life). Not an acute vestibular finding.'; }
  else if (uniDir && (alexander || degree)) {
    type = 'Peripheral vestibular nystagmus pattern';
    why = `unidirectional horizontal ${hDir(uniDir)}-beating nystagmus${alexander ? ' obeying Alexander\'s law' : ''}${shape === 'linear' ? ', constant-velocity slow phases' : ''}${fixIncrease ? ', increasing without fixation' : fixIncrease === false ? ' (but not suppressed by fixation – consider central causes)' : ''}`;
    causes = `acute vestibular neuritis / labyrinthitis / Ménière attack on the ${hDir(-uniDir)} side (fast phase beats away from the affected ear). In an acute vestibular syndrome check the head-impulse test and skew deviation (HINTS) – a normal head impulse, direction-changing nystagmus or skew point to stroke.`;
  }
  else if (C && !C.nys && fin(ampMax) && ampMax < 2 && anyN.every(p => p.h.rate < 1.5 && p.v.rate < 1.5)) {
    type = 'Possible physiological end-point nystagmus'; why = 'small, low-frequency nystagmus only in eccentric gaze'; causes = 'often normal at extreme gaze (> 30–40°), symmetric and unsustained; if asymmetric or sustained, consider gaze-evoked nystagmus';
  }
  else if (uniDir) { type = `Unidirectional ${hDir(uniDir)}-beating nystagmus`; why = 'horizontal jerk nystagmus in one direction'; causes = 'peripheral vestibular imbalance is most common; persistent or fixation-resistant nystagmus needs a central cause excluded'; }
  else { type = 'Nystagmus – pattern not classifiable'; why = 'mixed or inconsistent findings'; causes = 'review the traces and the eye video; record each gaze position for longer'; }
  features.unshift(['Most likely type', type]);
  const summary = { level: 'critical', text: `<b>Nystagmus classification: ${type}</b> – ${why}. Usual causes: ${causes}.` };
  const notes = ['Classification uses the horizontal and vertical eye traces only; webcam tracking cannot see torsion and misses nystagmus smaller than ~1°. Confirm with video-oculography / clinical examination.'];
  return { present: true, type, features, summary, notes, positions: anyN.map(p => p.pos) };
}
