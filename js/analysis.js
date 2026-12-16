// Signal analysis: saccade / fast-phase detection, nystagmus metrics, pursuit gain, saccade metrics, OKN.
import { approxDeg, median } from './gaze.js';
import { analyseClinical, CLINICAL_TYPES } from './analysis2.js';
import { classifyNystagmus } from './nystagmus.js';
import { verticalMisalignment, vmisText } from './analysis3.js';

const R2D = 180 / Math.PI;
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;
const sdev = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
const fin = Number.isFinite;
const f1 = (x, d = 1) => fin(x) ? x.toFixed(d) : '–';
const pct = x => fin(x) ? `${Math.round(x * 100)}%` : '–';

// ---------------------------------------------------------------- data preparation
// Converts a stored result into degree-valued arrays.
export function prepare(res) {
  const S = res.samples, n = S.length;
  const t = new Float64Array(n), x = new Float64Array(n), y = new Float64Array(n);
  const xR = new Float64Array(n), xL = new Float64Array(n), yR = new Float64Array(n), yL = new Float64Array(n);
  const tx = new Float64Array(n), ty = new Float64Array(n), seg = new Int16Array(n);
  const valid = new Uint8Array(n);
  const g = res.geom;
  const degX = g ? (px) => Math.atan((px - res.W / 2) / g.pxPerMm / g.distMm) * R2D : null;
  const degY = g ? (px) => Math.atan((px - res.H / 2) / g.pxPerMm / g.distMm) * R2D : null;
  for (let i = 0; i < n; i++) {
    const s = S[i];
    t[i] = s.t; seg[i] = s.seg;
    if (g && fin(s.gx)) {
      x[i] = degX(s.gx); y[i] = degY(s.gy);
      xR[i] = fin(s.gxR) ? degX(s.gxR) : NaN; xL[i] = fin(s.gxL) ? degX(s.gxL) : NaN;
      yR[i] = fin(s.gyR) ? degY(s.gyR) : NaN; yL[i] = fin(s.gyL) ? degY(s.gyL) : NaN;
    } else {
      x[i] = approxDeg(s.H); y[i] = approxDeg(s.V);
      xR[i] = approxDeg(s.HR); xL[i] = approxDeg(s.HL); yR[i] = approxDeg(s.VR); yL[i] = approxDeg(s.VL);
    }
    tx[i] = g && s.tx != null ? degX(s.tx) : NaN;
    ty[i] = g && s.ty != null ? degY(s.ty) : NaN;
    valid[i] = s.face && !s.blink && fin(x[i]) && fin(y[i]) ? 1 : 0;
  }
  // widen blink / face-loss gaps by 80 ms on each side (lid artefacts)
  const bad = [];
  for (let i = 0; i < n; i++) if (!valid[i]) bad.push(i);
  for (const i of bad) {
    for (let j = i - 1; j >= 0 && t[i] - t[j] <= 0.08; j--) valid[j] = 0;
    for (let j = i + 1; j < n && t[j] - t[i] <= 0.08; j++) valid[j] = 0;
  }
  const dts = []; for (let i = 1; i < n; i++) { const d = t[i] - t[i - 1]; if (d > 0 && d < 0.2) dts.push(d); }
  const dt = median(dts) || 1 / 30;
  return { n, t, x, y, xR, xL, yR, yL, tx, ty, seg, valid, dt, fs: 1 / dt,
    unit: res.calibrated ? '°' : '°≈', calibrated: res.calibrated };
}

export function indexRange(D, t0, t1) {
  let i0 = 0; while (i0 < D.n && D.t[i0] < t0) i0++;
  let i1 = i0; while (i1 < D.n && D.t[i1] <= t1) i1++;
  return [i0, i1];
}

export function velocity(t, p, valid, i0, i1) {
  const v = new Float64Array(i1 - i0).fill(NaN);
  for (let i = i0 + 1; i < i1 - 1; i++) {
    if (valid[i - 1] && valid[i] && valid[i + 1]) {
      const d = t[i + 1] - t[i - 1];
      if (d > 0 && d < 0.25) v[i - i0] = (p[i + 1] - p[i - 1]) / d;
    }
  }
  return v;
}

// Engbert & Kliegl (2003) velocity-threshold saccade detection, adapted to low frame rates.
export function detectSaccades(D, i0, i1, { lambda = 5, minVel = 20, minAmp = 0.6, xKey = 'x', yKey = 'y' } = {}) {
  const X = D[xKey], Y = D[yKey];
  const vx = velocity(D.t, X, D.valid, i0, i1), vy = velocity(D.t, Y, D.valid, i0, i1);
  const msd = (v) => { const f = Array.from(v).filter(fin); if (f.length < 5) return Infinity; const m = median(f); return Math.sqrt(Math.max(1e-9, median(f.map(a => a * a)) - m * m)); };
  const thx = Math.max(lambda * msd(vx), minVel), thy = Math.max(lambda * msd(vy), minVel);
  const groups = [];
  let a = -1;
  for (let k = 0; k <= vx.length; k++) {
    const on = k < vx.length && fin(vx[k]) && ((vx[k] / thx) ** 2 + (vy[k] / thy) ** 2 > 1);
    if (on && a < 0) a = k;
    if (!on && a >= 0) { groups.push([a, k - 1]); a = -1; }
  }
  // merge groups separated by a single sample
  const merged = [];
  for (const gr of groups) {
    const last = merged[merged.length - 1];
    if (last && gr[0] - last[1] <= 2) last[1] = gr[1]; else merged.push([...gr]);
  }
  const out = [];
  for (const [ga, gb] of merged) {
    const A = i0 + ga, B = i0 + gb;
    const pre = Math.max(i0, A - 1), post = Math.min(i1 - 1, B + 1);
    if (!D.valid[pre] || !D.valid[post]) continue;
    const dx = X[post] - X[pre], dy = Y[post] - Y[pre];
    const amp = Math.hypot(dx, dy);
    if (amp < minAmp) continue;
    let peak = 0;
    for (let i = pre; i < post; i++) {
      const d = D.t[i + 1] - D.t[i];
      if (d > 0) peak = Math.max(peak, Math.hypot(X[i + 1] - X[i], Y[i + 1] - Y[i]) / d);
    }
    // central-difference velocity at sample A already "sees" sample A+1, so movement starts between A and A+1
    const tOn = A + 1 < D.n ? (D.t[A] + D.t[A + 1]) / 2 : D.t[A];
    const tOff = Math.max(tOn, B > 0 ? (D.t[B - 1] + D.t[B]) / 2 : D.t[B]);
    out.push({ pre, post, a: A, b: B, tOn, tOff, dx, dy, amp, peak });
  }
  out.thx = thx; out.thy = thy;
  return out;
}

function linSlope(t, p, valid, a, b) {
  const tt = [], pp = [];
  for (let i = a; i <= b; i++) if (valid[i]) { tt.push(t[i]); pp.push(p[i]); }
  if (tt.length < 4 || tt[tt.length - 1] - tt[0] < 0.12) return null;
  const mt = mean(tt), mp = mean(pp);
  let num = 0, den = 0;
  for (let i = 0; i < tt.length; i++) { num += (tt[i] - mt) * (pp[i] - mp); den += (tt[i] - mt) ** 2; }
  return { slope: num / den, dur: tt[tt.length - 1] - tt[0], n: tt.length };
}

export function validDuration(D, i0, i1) {
  let s = 0;
  for (let i = i0 + 1; i < i1; i++) if (D.valid[i] && D.valid[i - 1]) s += Math.min(0.2, D.t[i] - D.t[i - 1]);
  return s;
}

// Fast/slow phase analysis along one axis ('x' or 'y').
export function nystagmusAxis(D, i0, i1, sacc, axis) {
  const P = D[axis], k = axis === 'x' ? 'dx' : 'dy', ko = axis === 'x' ? 'dy' : 'dx';
  const fast = sacc.filter(s => Math.abs(s[k]) >= 0.6 && Math.abs(s[k]) >= Math.abs(s[ko]) * 0.8);
  const dur = validDuration(D, i0, i1);
  const nPos = fast.filter(s => s[k] > 0).length, nNeg = fast.length - nPos;
  const dom = nPos >= nNeg ? 1 : -1;
  const consistency = fast.length ? Math.max(nPos, nNeg) / fast.length : 0;
  // slow phases between saccades (all saccades, not only axis-dominant)
  const bounds = [i0, ...sacc.flatMap(s => [s.pre, s.post]), i1 - 1];
  const slow = [];
  for (let j = 0; j < bounds.length; j += 2) {
    const a = bounds[j] + (j ? 1 : 0), b = bounds[j + 1] - (j + 1 < bounds.length - 1 ? 1 : 0);
    if (b - a >= 3) { const r = linSlope(D.t, P, D.valid, a, b); if (r) slow.push(r); }
  }
  const slopes = slow.map(s => s.slope);
  const spv = slopes.length ? median(slopes) : NaN;
  const opp = slow.filter(s => Math.sign(s.slope) === -dom && Math.abs(s.slope) > 0.5).length;
  const fracOpp = slow.length ? opp / slow.length : 0;
  const domFast = fast.filter(s => Math.sign(s[k]) === dom);
  const ampFast = median(domFast.map(s => Math.abs(s[k])));
  const rate = dur > 0 ? fast.length / dur : 0;
  const jerk = fast.length >= 3 && rate >= 0.4 && consistency >= 0.75 && fracOpp >= 0.55 && Math.abs(spv) >= 1.0 && Math.sign(spv) === -dom;
  return { nFast: fast.length, nPos, nNeg, dom, consistency, rate, spv, fracOpp, ampFast, jerk, dur, nSlow: slow.length };
}

function resample(D, P, i0, i1, fs) {
  const t0 = D.t[i0], t1 = D.t[i1 - 1];
  const N = Math.floor((t1 - t0) * fs);
  const out = new Float64Array(Math.max(0, N));
  let j = i0;
  let lastGood = NaN;
  for (let k = 0; k < N; k++) {
    const tt = t0 + k / fs;
    while (j < i1 - 1 && D.t[j + 1] < tt) j++;
    let a = j; while (a > i0 && !D.valid[a]) a--;
    let b = j + 1; while (b < i1 - 1 && !D.valid[b]) b++;
    if (D.valid[a] && D.valid[b] && D.t[b] > D.t[a]) {
      const w = (tt - D.t[a]) / (D.t[b] - D.t[a]);
      out[k] = P[a] + Math.max(0, Math.min(1, w)) * (P[b] - P[a]);
      lastGood = out[k];
    } else out[k] = fin(lastGood) ? lastGood : (D.valid[a] ? P[a] : 0);
  }
  return out;
}

// Pendular oscillation: dominant spectral peak 1–8 Hz of the detrended position.
export function spectralPeak(D, i0, i1, axis) {
  const fs = Math.min(60, D.fs);
  const p = resample(D, D[axis], i0, i1, fs);
  const N = p.length;
  if (N < fs * 3) return null;
  // detrend (linear)
  const tt = Array.from({ length: N }, (_, i) => i / fs), mt = mean(tt), mp = mean(Array.from(p));
  let num = 0, den = 0; for (let i = 0; i < N; i++) { num += (tt[i] - mt) * (p[i] - mp); den += (tt[i] - mt) ** 2; }
  const sl = num / den; for (let i = 0; i < N; i++) p[i] -= mp + sl * (tt[i] - mt);
  const variance = mean(Array.from(p).map(v => v * v));
  let best = { f: NaN, amp: 0 };
  const fmax = Math.min(8, fs / 2 - 0.5);
  for (let f = 1; f <= fmax; f += 0.1) {
    let re = 0, im = 0;
    for (let i = 0; i < N; i++) { const a = 2 * Math.PI * f * i / fs; re += p[i] * Math.cos(a); im -= p[i] * Math.sin(a); }
    const amp = 2 * Math.hypot(re, im) / N;
    if (amp > best.amp) best = { f, amp };
  }
  const frac = variance > 0 ? (best.amp ** 2 / 2) / variance : 0;
  return { f: best.f, amp: best.amp, frac, pendular: best.amp >= 0.7 && frac >= 0.3 };
}

function squareWaveJerks(sacc) {
  let n = 0;
  for (let i = 0; i + 1 < sacc.length; i++) {
    const a = sacc[i], b = sacc[i + 1];
    const iv = b.tOn - a.tOff;
    if (Math.abs(a.dx) > Math.abs(a.dy) && Math.sign(a.dx) === -Math.sign(b.dx) && a.amp >= 0.5 && a.amp <= 5 &&
        b.amp / a.amp > 0.5 && b.amp / a.amp < 2 && iv >= 0.12 && iv <= 0.5) { n++; i++; }
  }
  return n;
}

function stability(D, i0, i1) {
  const xs = [], ys = [];
  for (let i = i0; i < i1; i++) if (D.valid[i]) { xs.push(D.x[i]); ys.push(D.y[i]); }
  if (xs.length < 5) return { sdx: NaN, sdy: NaN, bcea: NaN, mx: NaN, my: NaN };
  const sx = sdev(xs), sy = sdev(ys), mx = mean(xs), my = mean(ys);
  let c = 0; for (let i = 0; i < xs.length; i++) c += (xs[i] - mx) * (ys[i] - my);
  const rho = c / xs.length / (sx * sy || 1);
  return { sdx: sx, sdy: sy, mx, my, bcea: 2.291 * Math.PI * sx * sy * Math.sqrt(Math.max(0, 1 - rho * rho)) };
}

const hDir = d => d > 0 ? 'right' : 'left';
const vDir = d => d > 0 ? 'down' : 'up';

// ---------------------------------------------------------------- fixation (and video)
function analyseFixation(res, D) {
  const segs = [];
  for (let si = 0; si < res.segments.length; si++) {
    const sg = res.segments[si];
    const skip = sg.meta?.pos === 'video' ? 0 : 1.0;
    const [i0, i1] = indexRange(D, sg.t0 + skip, sg.t1);
    if (i1 - i0 < 10) { segs.push({ si, name: sg.name, pos: sg.meta?.pos, empty: true }); continue; }
    const sacc = detectSaccades(D, i0, i1);
    const h = nystagmusAxis(D, i0, i1, sacc, 'x');
    const v = nystagmusAxis(D, i0, i1, sacc, 'y');
    const ph = spectralPeak(D, i0, i1, 'x'), pv = spectralPeak(D, i0, i1, 'y');
    const st = stability(D, i0, i1);
    const swj = squareWaveJerks(sacc);
    let validN = 0; for (let i = i0; i < i1; i++) validN += D.valid[i];
    const tdeg = sg.meta?.tdeg;
    segs.push({ si, name: sg.name, pos: sg.meta?.pos, i0, i1, sacc: sacc.map(s => [s.tOn, s.tOff]), h, v, ph, pv, st, swj,
      swjRate: swj / (h.dur / 60 || 1), validFrac: validN / (i1 - i0),
      offX: tdeg ? st.mx - tdeg.x : NaN, offY: tdeg ? st.my - tdeg.y : NaN });
  }
  // ---- verdicts
  const U = D.unit;
  const summary = [];
  const desc = (s) => {
    const out = [];
    if (s.h.jerk) out.push(`${hDir(s.h.dom)}-beating (${f1(s.h.rate)} beats/s, SPV ${f1(Math.abs(s.h.spv))}${U}/s)`);
    if (s.v.jerk) out.push(`${vDir(s.v.dom)}-beating (${f1(s.v.rate)} beats/s, SPV ${f1(Math.abs(s.v.spv))}${U}/s)`);
    if (!s.h.jerk && s.ph?.pendular) out.push(`pendular horizontal ${f1(s.ph.f)} Hz, ±${f1(s.ph.amp)}${U}`);
    if (!s.v.jerk && s.pv?.pendular) out.push(`pendular vertical ${f1(s.pv.f)} Hz, ±${f1(s.pv.amp)}${U}`);
    return out;
  };
  const by = {};
  for (const s of segs) if (!s.empty) {
    by[s.pos] = s;
    const d = desc(s);
    if (s.validFrac < 0.6) summary.push({ level: 'warning', text: `${s.name}: only ${pct(s.validFrac)} usable samples (blinks / face lost) – interpret with caution.` });
    summary.push(d.length ? { level: 'critical', text: `${s.name}: nystagmus suspected – ${d.join('; ')}.` }
                          : { level: 'good', text: `${s.name}: no sustained nystagmus detected${s.swjRate > 10 ? ` (square-wave jerks ${f1(s.swjRate, 0)}/min)` : ''}.` });
  }
  // ---- pattern interpretation
  const notes = [];
  const C = by.centre || by.video, L = by.left, R = by.right;
  if (L && R) {
    if (L.h.jerk && R.h.jerk && L.h.dom < 0 && R.h.dom > 0)
      notes.push('Direction-changing horizontal nystagmus (left-beating on left gaze, right-beating on right gaze) = <b>gaze-evoked nystagmus</b>. Seen with cerebellar/brainstem disease, anticonvulsants, sedatives, alcohol. Low-amplitude unsustained end-point nystagmus can be normal at extreme gaze.');
    const all = [C, L, R].filter(Boolean);
    const jerkers = all.filter(s => s.h.jerk);
    if (jerkers.length >= 2 && jerkers.every(s => s.h.dom === jerkers[0].h.dom)) {
      const d = jerkers[0].h.dom; const toward = d > 0 ? R : L, away = d > 0 ? L : R;
      const sT = Math.abs(toward?.h.spv || 0), sA = away?.h.jerk ? Math.abs(away.h.spv) : 0;
      notes.push(`Unidirectional ${hDir(d)}-beating nystagmus at several gaze positions${sT > sA ? ', stronger when looking toward the fast phase (<b>Alexander\'s law</b>)' : ''} – pattern typical of a <b>peripheral vestibular</b> imbalance (acute vestibular neuritis / labyrinth: fast phase beats away from the affected ear). Correlate with head-impulse and skew tests (HINTS).`);
    }
  }
  if (C && C.v.jerk && C.v.dom > 0) notes.push('<b>Downbeat</b> nystagmus in primary gaze – usually central (cerebellar flocculus / craniocervical junction, drugs, Mg/B12/thiamine deficiency).');
  if (C && C.v.jerk && C.v.dom < 0) notes.push('<b>Upbeat</b> nystagmus in primary gaze – usually central (medulla / midbrain / cerebellar vermis, Wernicke).');
  if (by.blank && C) {
    const sb = by.blank.h.jerk ? Math.abs(by.blank.h.spv) : 0, sc = C.h.jerk ? Math.abs(C.h.spv) : 0;
    if (sb > 1.5 && sb >= 1.5 * sc) notes.push('Nystagmus increases when the fixation target is removed (blank screen) – fixation suppression suggests a <b>peripheral</b> origin. (A uniform screen is not true darkness; Frenzel / VNG goggles are more sensitive.)');
  }
  if (by.centre2 && (L || R)) {
    const c2 = by.centre2;
    if (c2.h.jerk && !(C && C.h.jerk)) notes.push(`Nystagmus on return to centre after eccentric gaze (${hDir(c2.h.dom)}-beating) – consider <b>rebound nystagmus</b> (cerebellar).`);
  }
  if (segs.some(s => !s.empty && s.swjRate > 15)) notes.push('Frequent square-wave jerks (>15/min) – can be normal in elderly; prominent in PSP, cerebellar disease.');
  if (segs.some(s => !s.empty && ((s.ph?.pendular && !s.h.jerk) || (s.pv?.pendular && !s.v.jerk)))) notes.push('Pendular oscillation detected – consider acquired pendular nystagmus (MS, oculopalatal tremor) or infantile nystagmus; also rule out head tremor (keep head stabilised).');
  // static vertical alignment of the eyes while fixating the centre (raw iris positions: calibration would absorb it)
  if (C && C.i1 > C.i0 && res.type !== 'nysvideo') {
    const ta = D.t[C.i0], tb = D.t[C.i1 - 1];
    const vm = verticalMisalignment(res.samples.filter(s => s.t >= ta && s.t <= tb));
    const t = vmisText(vm, 'during central fixation');
    if (t) summary.push({ level: 'warning', text: t });
    else if (vm) notes.push(`Vertical alignment during central fixation: eyes level within ${f1(Math.abs(vm.deg))}° (webcam estimate) – no skew deviation evident (small deviations < 2° need a cover test).`);
  }
  if (!notes.length) notes.push('No pathological pattern identified at this sensitivity. Webcam tracking misses low-amplitude (<~1°) and torsional nystagmus.');
  const cls = classifyNystagmus(D, segs.filter(s => !s.empty).map(s => ({ pos: s.pos, name: s.name, i0: s.i0, i1: s.i1, h: s.h, v: s.v, ph: s.ph, pv: s.pv })));
  if (cls.summary) {
    summary.unshift(cls.summary); notes.push(...cls.notes);
    // positions where only the classifier found an oscillation (e.g. disconjugate see-saw, invisible in the binocular average)
    for (const s of segs) if (!s.empty && cls.positions.includes(s.pos)) {
      const v = summary.find(x => x.level === 'good' && x.text.startsWith(`${s.name}: no sustained`));
      if (v) { v.level = 'critical'; v.text = `${s.name}: oscillation found in the individual eyes – see the classification above.`; }
    }
  }

  const rows = segs.filter(s => !s.empty).map(s => [
    s.name, pct(s.validFrac),
    s.h.nFast ? `${s.h.nPos}R / ${s.h.nNeg}L` : '0', f1(s.h.rate), f1(s.h.spv), f1(s.h.ampFast),
    s.v.nFast ? `${s.v.nNeg}U / ${s.v.nPos}D` : '0', f1(s.v.rate), f1(s.v.spv),
    s.ph ? `${f1(s.ph.f)} Hz ±${f1(s.ph.amp)}` : '–', f1(s.swjRate, 0), f1(s.st.bcea, 2), fin(s.offX) ? `${f1(s.offX)}, ${f1(s.offY)}` : '–',
  ]);
  return {
    summary, notes,
    tables: [...(cls.present ? [{ title: 'Nystagmus classification', cols: ['Feature', 'Finding'], rows: cls.features }] : []),
      { title: 'Per-position metrics', cols: ['Position', 'Valid', 'H fast phases', 'H beats/s', `H SPV ${U}/s`, `H amp ${U}`, 'V fast phases', 'V beats/s', `V SPV ${U}/s`, 'H spectral peak', 'SWJ /min', `BCEA ${U}²`, `Offset x,y ${U}`], rows }],
    plots: segs.filter(s => !s.empty).map(s => ({ title: s.name, si: s.si, t0: res.segments[s.si].t0, t1: res.segments[s.si].t1, sacc: s.sacc, kind: 'fix' })),
    legend: 'SPV = slow-phase velocity (+ = rightward / downward drift). Fast phases are counted from the velocity-threshold detector; positive horizontal = subject\'s right.',
    segs,
    nys: nysSummary(by, cls),
  };
}

// compact description of the nystagmus for the HINTS battery
function nysSummary(by, cls) {
  const P = ['centre', 'video', 'left', 'right', 'blank'].filter(p => by[p]);
  const hd = (p) => (by[p]?.h.jerk ? by[p].h.dom : 0), vd = (p) => (by[p]?.v.jerk ? by[p].v.dom : 0);
  const present = cls.present || P.some(p => hd(p) || vd(p));
  const L = hd('left'), R = hd('right'), C = hd('centre') || hd('video');
  // direction-changing: beats to the left on left gaze and to the right on right gaze (or opposite beats on the two sides)
  const dirChanging = !!(L && R && L !== R);
  const vC = vd('centre') || vd('video');
  const vertical = vC > 0 ? 'downbeat' : vC < 0 ? 'upbeat' : /down-?beat/i.test(cls.type || '') ? 'downbeat' : /up-?beat/i.test(cls.type || '') ? 'upbeat' : '';
  const dirs = P.map(hd).filter(Boolean);
  const dom = !dirChanging && dirs.length && dirs.every(d => d === dirs[0]) ? dirs[0] : 0;
  const spv = (p) => (by[p]?.h.jerk ? Math.abs(by[p].h.spv) : 0);
  const fixSupp = !!(by.blank && spv('blank') > 1.5 && spv('blank') >= 1.5 * spv('centre'));
  return { present, type: cls.type, dirChanging, vertical, dom, fixSupp, byPos: Object.fromEntries(P.map(p => [p, { h: hd(p), v: vd(p), spv: by[p].h.spv }])) , centre: C };
}

// ---------------------------------------------------------------- pursuit
function crossLag(D, i0, i1, P, T) {
  const fs = Math.min(60, D.fs);
  const valid2 = { ...D, valid: D.valid.map((v, i) => v && fin(T[i]) ? 1 : 0) };
  const e = resample(valid2, P, i0, i1, fs), g = resample(valid2, T, i0, i1, fs);
  let best = { lag: 0, r: -2 };
  for (let L = -Math.round(0.1 * fs); L <= Math.round(0.4 * fs); L++) {
    const a = [], b = [];
    for (let i = Math.max(0, -L); i < e.length && i - L < g.length; i++) if (i - L >= 0) { a.push(e[i]); b.push(g[i - L]); }
    if (a.length < 10) continue;
    const ma = mean(a), mb = mean(b);
    let num = 0, da = 0, db = 0;
    for (let k = 0; k < a.length; k++) { num += (a[k] - ma) * (b[k] - mb); da += (a[k] - ma) ** 2; db += (b[k] - mb) ** 2; }
    const r = num / Math.sqrt(da * db || 1);
    if (r > best.r) best = { lag: L / fs, r };
  }
  return best;
}

function analysePursuit(res, D) {
  const out = [];
  for (let si = 0; si < res.segments.length; si++) {
    const sg = res.segments[si], m = sg.meta;
    const [i0, i1] = indexRange(D, sg.t0 + m.lead + 0.6, sg.t1);
    if (i1 - i0 < 20) { out.push({ si, name: sg.name, empty: true }); continue; }
    const ax = m.axis === 'h' ? 'x' : 'y', tk = m.axis === 'h' ? 'tx' : 'ty', k = m.axis === 'h' ? 'dx' : 'dy';
    const P = D[ax], T = D[tk];
    const sacc = detectSaccades(D, i0, i1, { minAmp: 1.0 });
    const mask = new Uint8Array(i1 - i0);
    for (const s of sacc) for (let i = Math.max(i0, s.pre - 1); i <= Math.min(i1 - 1, s.post + 1); i++) mask[i - i0] = 1;
    const ev = velocity(D.t, P, D.valid, i0, i1);
    const allV = { ...D, valid: new Uint8Array(D.n).fill(1) };
    const tv = velocity(D.t, T, allV.valid, i0, i1);
    const tmax = Math.max(...Array.from(tv).filter(fin).map(Math.abs));
    let num = 0, den = 0, nR = 0, dR = 0, nL = 0, dL = 0; const peakR = [];
    for (let j = 0; j < ev.length; j++) {
      if (mask[j] || !fin(ev[j]) || !fin(tv[j]) || Math.abs(tv[j]) < 0.3 * tmax) continue;
      num += ev[j] * tv[j]; den += tv[j] * tv[j];
      if (tv[j] > 0) { nR += ev[j] * tv[j]; dR += tv[j] * tv[j]; } else { nL += ev[j] * tv[j]; dL += tv[j] * tv[j]; }
      if (Math.abs(tv[j]) >= 0.8 * tmax) peakR.push(ev[j] / tv[j]);
    }
    const gain = den ? num / den : NaN, gPos = dR ? nR / dR : NaN, gNeg = dL ? nL / dL : NaN;
    const ax2 = sacc.filter(s => Math.abs(s[k]) >= 1);
    const dur = validDuration(D, i0, i1);
    const sacAmpSum = ax2.reduce((s, a) => s + Math.abs(a[k]), 0);
    const travel = 4 * m.amp * m.freq * dur;
    const lag = crossLag(D, i0, i1, P, T);
    let se = 0, sn = 0; for (let i = i0; i < i1; i++) if (D.valid[i] && fin(T[i])) { se += (P[i] - T[i]) ** 2; sn++; }
    out.push({ si, name: sg.name, axis: m.axis, freq: m.freq, amp: m.amp, gain, gainPeak: median(peakR), gPos, gNeg,
      sacRate: ax2.length / (dur || 1), sacFrac: travel ? sacAmpSum / travel : NaN, lag: lag.lag, r: lag.r, rmse: Math.sqrt(se / (sn || 1)),
      sacc: sacc.map(s => [s.tOn, s.tOff]) });
  }
  const U = D.unit;
  const summary = [];
  const notes = [];
  for (const s of out) {
    if (s.empty) continue;
    const dirs = s.axis === 'h' ? ['rightward', 'leftward'] : ['downward', 'upward'];
    let level = 'good', txt = `${s.name}: gain ${f1(s.gain, 2)}, ${f1(s.sacRate)} catch-up saccades/s`;
    if (!(s.gain >= 0.6) || s.sacFrac > 0.45) { level = 'critical'; txt += ' – low gain / saccadic ("broken-up") pursuit.'; }
    else if (s.gain < 0.8 || s.sacRate > 1.2) { level = 'warning'; txt += ' – borderline pursuit.'; }
    else txt += ' – smooth pursuit within expected range.';
    summary.push({ level, text: txt });
    if (fin(s.gPos) && fin(s.gNeg) && Math.abs(s.gPos - s.gNeg) / ((s.gPos + s.gNeg) / 2) > 0.25) {
      const worse = s.gPos < s.gNeg ? dirs[0] : dirs[1];
      notes.push(`${s.name}: asymmetric pursuit – reduced gain for ${worse} target motion (${f1(s.gPos, 2)} vs ${f1(s.gNeg, 2)}). Ipsilateral pursuit deficits suggest a parieto-occipital / cerebellar lesion on that side.`);
    }
  }
  if (!res.calibrated) notes.push('Uncalibrated: gain values rely on an anatomical approximation – calibrate for meaningful gains.');
  notes.push('Pursuit gain normally falls with target frequency (≈0.9 at 0.2 Hz, ≈0.8 at 0.4 Hz in healthy adults; lower in the elderly). Webcam noise and low frame rate add uncertainty.');
  return {
    summary, notes,
    tables: [{ title: 'Pursuit metrics', cols: ['Segment', 'Velocity gain', 'Peak-velocity gain', 'Gain +dir / −dir', 'Lag (ms)', 'r', `RMSE ${U}`, 'Catch-up sacc/s', 'Saccadic fraction'],
      rows: out.filter(s => !s.empty).map(s => [s.name, f1(s.gain, 2), f1(s.gainPeak, 2), `${f1(s.gPos, 2)} / ${f1(s.gNeg, 2)}`, f1(s.lag * 1000, 0), f1(s.r, 2), f1(s.rmse), f1(s.sacRate), pct(s.sacFrac)]) }],
    plots: out.filter(s => !s.empty).map(s => ({ title: s.name, si: s.si, t0: res.segments[s.si].t0, t1: res.segments[s.si].t1, sacc: s.sacc, kind: 'pursuit', axis: s.axis })),
    legend: 'Gain = eye velocity / target velocity after removing saccades. +dir = rightward or downward target motion.',
    segs: out,
  };
}

// ---------------------------------------------------------------- saccades
function analyseSaccade(res, D) {
  const sg = res.segments[0];
  if (!sg) return { summary: [{ level: 'warning', text: 'No data.' }], notes: [], tables: [], plots: [] };
  const [i0, i1] = indexRange(D, sg.t0, sg.t1);
  const sacc = detectSaccades(D, i0, i1, { minAmp: 1.0 });
  const trials = [];
  for (const e of sg.meta.events) {
    const k = e.axis === 'h' ? 'dx' : 'dy', ax = e.axis === 'h' ? 'x' : 'y';
    const step = e.axis === 'h' ? e.to.x - e.from.x : e.to.y - e.from.y;
    const prim = sacc.find(s => s.tOn >= e.t + 0.07 && s.tOn <= e.t + 0.7 && Math.sign(s[k]) === Math.sign(step) && Math.abs(s[k]) >= 0.3 * Math.abs(step));
    const tr = { t: e.t, axis: e.axis, dir: e.dir, step, found: !!prim };
    if (prim) {
      tr.latency = prim.tOn - e.t;
      tr.gain = prim[k] / step;
      tr.peak = prim.peak;
      // final eye position 150–350 ms after the primary saccade
      const [a, b] = indexRange(D, prim.tOff + 0.15, prim.tOff + 0.35);
      const fp = []; for (let i = a; i < b; i++) if (D.valid[i]) fp.push(D[ax][i]);
      tr.finalErr = fp.length ? median(fp) - (e.axis === 'h' ? e.to.x : e.to.y) : NaN;
      if (e.axis === 'h') {
        const pv = (key) => { let p = 0; for (let i = prim.pre; i < prim.post; i++) { const d = D.t[i + 1] - D.t[i]; if (d > 0 && fin(D[key][i + 1]) && fin(D[key][i])) p = Math.max(p, Math.abs(D[key][i + 1] - D[key][i]) / d); } return p; };
        tr.vR = pv('xR'); tr.vL = pv('xL');
        // rightward: left eye adducts; leftward: right eye adducts
        tr.var = step > 0 ? tr.vL / tr.vR : tr.vR / tr.vL;
      }
    }
    trials.push(tr);
  }
  const groups = {};
  const dname = (tr) => tr.axis === 'h' ? (tr.step > 0 ? 'Rightward' : 'Leftward') : (tr.step > 0 ? 'Downward' : 'Upward');
  for (const tr of trials) (groups[dname(tr)] ||= []).push(tr);
  const rows = Object.entries(groups).map(([name, ts]) => {
    const f = ts.filter(t => t.found);
    return [name, `${f.length}/${ts.length}`, f1(median(f.map(t => t.latency)) * 1000, 0), f1(median(f.map(t => t.gain)), 2),
      f1(median(f.map(t => t.peak)), 0), f1(median(f.map(t => Math.abs(t.finalErr))), 1), f.some(t => fin(t.var)) ? f1(median(f.filter(t => fin(t.var)).map(t => t.var)), 2) : '–'];
  });
  const found = trials.filter(t => t.found);
  const lat = median(found.map(t => t.latency)), gain = median(found.map(t => t.gain));
  const summary = [];
  const notes = [];
  if (found.length < trials.length * 0.5) summary.push({ level: 'warning', text: `Only ${found.length}/${trials.length} target jumps produced a detectable saccade – check tracking quality / calibration.` });
  summary.push(lat > 0.3 ? { level: 'warning', text: `Median latency ${f1(lat * 1000, 0)} ms – prolonged (typical 180–250 ms; webcam timing ±${f1(D.dt * 1000, 0)} ms).` }
                         : { level: 'good', text: `Median latency ${f1(lat * 1000, 0)} ms (typical 180–250 ms).` });
  if (gain < 0.75) summary.push({ level: 'warning', text: `Median gain ${f1(gain, 2)} – hypometric saccades (normal ≈0.9–1.0; may also reflect calibration error).` });
  else if (gain > 1.15) summary.push({ level: 'critical', text: `Median gain ${f1(gain, 2)} – hypermetric saccades (dysmetria, suggests cerebellar involvement).` });
  else summary.push({ level: 'good', text: `Median gain ${f1(gain, 2)} – saccade accuracy within expected range.` });
  const g = (n) => median((groups[n] || []).filter(t => t.found).map(t => t.gain));
  const gr = g('Rightward'), gl = g('Leftward');
  if (fin(gr) && fin(gl) && Math.abs(gr - gl) / ((gr + gl) / 2) > 0.25) notes.push(`Horizontal gain asymmetry (right ${f1(gr, 2)} vs left ${f1(gl, 2)}).`);
  const varR = median((groups.Rightward || []).filter(t => fin(t.var)).map(t => t.var)), varL = median((groups.Leftward || []).filter(t => fin(t.var)).map(t => t.var));
  if (fin(varR) || fin(varL)) {
    const lowR = varR < 0.8, lowL = varL < 0.8;
    const txt = `Adduction/abduction peak-velocity ratio: rightward saccades ${f1(varR, 2)} (left eye adducting), leftward ${f1(varL, 2)} (right eye adducting).`;
    if ((lowR || lowL) && D.fs >= 50) summary.push({ level: 'warning', text: `${txt} Slowed adduction of the ${lowR ? 'left' : 'right'} eye – consider ${lowR ? 'left' : 'right'} <b>INO</b> (MLF lesion); confirm clinically.` });
    else notes.push(`${txt} ${D.fs < 50 ? `At ${Math.round(D.fs)} fps peak velocities are heavily under-sampled – ratio is only indicative.` : 'Ratio < 0.8 would suggest INO.'}`);
  }
  notes.push(`Peak velocities are under-estimated at ${Math.round(D.fs)} fps (true 10–20° saccades reach 300–500°/s).`);
  return {
    summary, notes,
    tables: [{ title: 'Saccade metrics (medians)', cols: ['Direction', 'Detected', 'Latency (ms)', 'Gain', `Peak vel. ${D.unit}/s`, `|Final error| ${D.unit}`, 'Add/abd ratio'], rows }],
    plots: (() => { // split long recording into ~20 s chunks
      const ps = []; const T = sg.t1 - sg.t0;
      for (let a = sg.t0; a < sg.t1; a += 20) ps.push({ title: `Saccades ${Math.round(a - sg.t0)}–${Math.round(Math.min(T, a - sg.t0 + 20))} s`, si: 0, t0: a, t1: Math.min(sg.t1, a + 20), sacc: sacc.map(s => [s.tOn, s.tOff]), kind: 'saccade', axis: 'h' });
      return ps;
    })(),
    legend: 'Gain = primary saccade amplitude / target step. Add/abd ratio < 0.8 suggests internuclear ophthalmoplegia (requires ≥ 60 fps for reliability).',
    trials,
  };
}

// ---------------------------------------------------------------- OKN
function analyseOKN(res, D) {
  const out = [];
  for (let si = 0; si < res.segments.length; si++) {
    const sg = res.segments[si], m = sg.meta;
    if (sg.kind !== 'okn') continue;
    const [i0, i1] = indexRange(D, sg.t0 + 1.5, sg.t1);
    if (i1 - i0 < 20) { out.push({ si, name: sg.name, dir: m.dir, empty: true }); continue; }
    const sacc = detectSaccades(D, i0, i1, { minAmp: 0.8 });
    const ny = nystagmusAxis(D, i0, i1, sacc, m.horiz ? 'x' : 'y');
    const k = m.horiz ? 'dx' : 'dy';
    const expected = sacc.filter(s => Math.sign(s[k]) === -m.sgn && Math.abs(s[k]) >= 0.8).length;
    const rate = expected / (ny.dur || 1);
    const spvDir = ny.spv * m.sgn; // positive when slow phase follows the stripes
    const gain = spvDir / m.speed;
    const present = rate >= 0.6 && spvDir > 1;
    out.push({ si, name: sg.name, dir: m.dir, rate, spv: ny.spv, spvDir, gain, present, consistency: ny.consistency, nFast: ny.nFast, ampFast: ny.ampFast, sacc: sacc.map(s => [s.tOn, s.tOff]) });
  }
  const summary = [], notes = [];
  const label = { L: 'leftward', R: 'rightward', U: 'upward', D: 'downward' };
  for (const s of out) {
    if (s.empty) continue;
    summary.push(s.present ? { level: 'good', text: `Stripes ${label[s.dir]}: OKN present – ${f1(s.rate)} beats/s, slow phase ${f1(s.spvDir)}${D.unit}/s (gain ${f1(s.gain, 2)}).` }
                           : { level: 'warning', text: `Stripes ${label[s.dir]}: weak/absent OKN (${f1(s.rate)} beats/s, slow phase ${f1(s.spvDir)}${D.unit}/s).` });
  }
  const pair = (a, b) => {
    const A = out.find(s => s.dir === a && !s.empty), B = out.find(s => s.dir === b && !s.empty);
    if (!A || !B) return;
    const va = res.calibrated ? A.gain : A.rate, vb = res.calibrated ? B.gain : B.rate;
    const ai = (va - vb) / ((Math.abs(va) + Math.abs(vb)) / 2 || 1);
    const what = res.calibrated ? 'gain' : 'beat rate';
    if (Math.abs(ai) > 0.3) summary.push({ level: 'warning', text: `OKN asymmetry: ${what} ${f1(va, 2)} (${label[a]}) vs ${f1(vb, 2)} (${label[b]}) – reduced response for stripes moving ${label[ai < 0 ? a : b]}. A reduced response to targets moving toward one side suggests an ipsilateral parietal / pursuit-pathway lesion.` });
    else notes.push(`${label[a]}/${label[b]} OKN symmetric (${what} ${f1(va, 2)} vs ${f1(vb, 2)}).`);
  };
  pair('L', 'R'); pair('U', 'D');
  notes.push('Fast phases normally beat opposite to stripe motion. Full-field OKN needs a large screen; on small screens gain is lower.');
  return {
    summary, notes,
    tables: [{ title: 'OKN metrics', cols: ['Stimulus', 'Fast phases', 'Beats/s', `Slow-phase vel. ${D.unit}/s`, 'Gain', 'Direction consistency', `Fast-phase amp ${D.unit}`],
      rows: out.filter(s => !s.empty).map(s => [s.name, s.nFast, f1(s.rate), f1(s.spvDir), f1(s.gain, 2), pct(s.consistency), f1(s.ampFast)]) }],
    plots: out.filter(s => !s.empty).map(s => ({ title: s.name, si: s.si, t0: res.segments[s.si].t0, t1: res.segments[s.si].t1, sacc: s.sacc, kind: 'okn', axis: ['L', 'R'].includes(s.dir) ? 'h' : 'v' })),
    legend: 'Slow-phase velocity is positive when the eyes follow the stripes. Gain = slow-phase velocity / stripe speed.',
    segs: out,
  };
}

// Blinks per minute from the per-sample blink flag (episodes of 1+ frames separated by open-eye frames).
export function blinkRate(res) {
  const S = res.samples;
  if (!S || S.length < 30) return NaN;
  let n = 0, inB = false, tFace = 0;
  for (let i = 1; i < S.length; i++) {
    const d = S[i].t - S[i - 1].t;
    if (S[i].face && d > 0 && d < 0.25) tFace += d;
    const b = S[i].face && S[i].blink;
    if (b && !inB) n++;
    inB = b ? true : S[i].face ? false : inB;
  }
  return tFace > 10 ? n / (tFace / 60) : NaN;
}

export function analyse(res) {
  const D = prepare(res);
  let a;
  if (res.type === 'fixation' || res.type === 'video') a = analyseFixation(res, D);
  else if (res.type === 'pursuit') a = analysePursuit(res, D);
  else if (res.type === 'saccade') a = analyseSaccade(res, D);
  else if (res.type === 'okn') a = analyseOKN(res, D);
  else if (res.type === 'nysvideo') a = analyseFixation(res, D);
  else if (CLINICAL_TYPES.has(res.type)) a = analyseClinical(res, D);
  else a = { summary: [], notes: [], tables: [], plots: [] };
  a.plots ||= []; a.figures ||= []; a.tables ||= []; a.notes ||= [];
  a.fs = D.fs; a.unit = D.unit;
  const validFrac = D.n ? D.valid.reduce((s, v) => s + v, 0) / D.n : 0;
  a.quality = { n: D.n, fs: D.fs, validFrac, blinkRate: blinkRate(res) };
  if (D.n < 20 && !res.noSamples) a.summary.unshift({ level: 'critical', text: 'Too few samples recorded – was the camera running and the face visible?' });
  return a;
}
