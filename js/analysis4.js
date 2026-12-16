// Analysis of lateropulsion, the head impulse test, the cover test (test of skew) and the combined HINTS battery.
import { approxDeg } from './gaze.js';
import { CAM_HFOV_DEG } from './tracker.js';
import { indexRange, detectSaccades } from './analysis.js';
import { coverTest, verticalMisalignment, vmisText, COVER_V, COVER_H } from './analysis3.js';

const fin = Number.isFinite;
const median = (a) => { const f = a.filter(fin).sort((x, y) => x - y); if (!f.length) return NaN; const m = f.length >> 1; return f.length % 2 ? f[m] : (f[m - 1] + f[m]) / 2; };
const mean = (a) => { const f = a.filter(fin); return f.length ? f.reduce((s, x) => s + x, 0) / f.length : NaN; };
const sd = (a) => { const f = a.filter(fin); if (f.length < 2) return NaN; const m = mean(f); return Math.sqrt(f.reduce((s, x) => s + (x - m) ** 2, 0) / (f.length - 1)); };
const f1 = (x, d = 1) => (fin(x) ? (+x).toFixed(d) : '–');
const sgn1 = (x, d = 1) => (fin(x) ? `${x > 0 ? '+' : ''}${(+x).toFixed(d)}` : '–');
const pct = (x) => (fin(x) ? `${Math.round(x * 100)}%` : '–');
const PD = (deg) => 100 * Math.tan(deg * Math.PI / 180);
const SIDE = { 1: 'right', '-1': 'left' };
const side = (x) => SIDE[Math.sign(x)] || '–';
const corr = (xs, ys) => {
  let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < xs.length; i++) { const x = xs[i], y = ys[i]; if (!fin(x) || !fin(y)) continue; n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; }
  if (n < 3) return NaN;
  const vx = sxx - sx * sx / n, vy = syy - sy * sy / n;
  return vx > 0 && vy > 0 ? (sxy - sx * sy / n) / Math.sqrt(vx * vy) : NaN;
};
// eye-in-head degrees for a raw difference (calibrated gain if available)
const degFn = (res) => (key, d) => (fin(d) ? (res.rawK && res.rawK[key] ? res.rawK[key] * d : approxDeg(d)) : NaN);

// ======================================================================== lateropulsion
const PULSION_LOC = (s) => `Lateropulsion toward the <b>${s}</b>: typical of a <b>${s} lateral medullary (Wallenberg) infarction</b> – ipsipulsion, from damage to the inferior cerebellar peduncle / dorsolateral medulla; less often a <b>${s === 'right' ? 'left' : 'right'}-sided</b> superior cerebellar peduncle or superior cerebellar artery lesion (contrapulsion – saccades veer away from the lesion). Look for the other signs of Wallenberg syndrome (ipsilateral Horner, facial numbness, ataxia, hoarseness / dysphagia, contralateral body pain-temperature loss).`;

export function analyseLateropulsion(res, D) {
  const summary = [], notes = [], tables = [], figures = [];
  const U = D.unit;
  const segs = res.segments;
  const trialsN = [...new Set(segs.filter(s => s.kind === 'lp').map(s => s.meta.trial))];
  const medIn = (key, a, b) => { const [i0, i1] = indexRange(D, a, b); const v = []; for (let i = i0; i < i1; i++) if (D.valid[i]) v.push(D[key][i]); return median(v); };
  // head position: lateral shift (cm, + = toward the subject's right) from the nose position in the camera image
  const mir = res.mirrored ? -1 : 1;
  const headLat = (a, b) => {
    const S = res.samples.filter(s => s.face && s.t >= a && s.t <= b && fin(s.fx));
    const dist = median(S.map(s => s.dist)), fx = median(S.map(s => s.fx));
    return { fx, dist, tilt: median(S.map(s => s.tilt)) };
  };
  const frameCm = (dist) => (fin(dist) ? 2 * dist * Math.tan(CAM_HFOV_DEG * Math.PI / 360) : NaN);
  const rows = [], T = [];
  for (const k of trialsN) {
    const op = segs.find(s => s.meta.trial === k && s.meta.phase === 'open');
    const cl = segs.find(s => s.meta.trial === k && s.meta.phase === 'closed');
    const ro = segs.find(s => s.meta.trial === k && s.meta.phase === 'reopen');
    if (!op || !cl || !ro || ro.t1 == null) continue;
    const x0 = medIn('x', op.t0 + 1, op.t1), y0 = medIn('y', op.t0 + 1, op.t1);
    // were the eyes closed? (blink / lid-closed frames in the closed phase)
    const CS = res.samples.filter(s => s.t >= cl.t0 + 1 && s.t <= cl.t1);
    const closedFrac = CS.length ? CS.filter(s => s.blink || !s.face).length / CS.length : NaN;
    // first open-eye samples after the 'open' cue
    const [i0, i1] = indexRange(D, ro.t0 + 0.05, ro.t1);
    let first = -1;
    for (let i = i0; i < i1 - 2; i++) if (D.valid[i] && D.valid[i + 1] && D.valid[i + 2]) { first = i; break; }
    const tr = { trial: k, closedFrac, x0, ok: false };
    if (first >= 0 && fin(x0)) {
      const tOpen = D.t[first];
      const xs = [], ys = [];
      for (let i = first; i < i1 && D.t[i] <= tOpen + 0.12; i++) if (D.valid[i]) { xs.push(D.x[i]); ys.push(D.y[i]); }
      tr.tOpen = tOpen - ro.t0;
      tr.dev = median(xs) - x0; tr.devY = median(ys) - y0;
      tr.final = medIn('x', ro.t0 + 1.8, ro.t1) - x0;
      const sac = detectSaccades(D, first, Math.min(i1, indexRange(D, tOpen, tOpen + 1.2)[1]), { minAmp: 1 });
      const corrS = sac.filter(s => fin(tr.dev) && Math.sign(s.dx) === -Math.sign(tr.dev));
      tr.nCorr = corrS.length; tr.corrAmp = corrS.reduce((a, s) => a + Math.abs(s.dx), 0);
      tr.ok = fin(tr.dev) && !(closedFrac < 0.5);
    }
    // head / trunk lean during eye closure vs eyes open
    const h0 = headLat(op.t0 + 0.5, op.t1), h1 = headLat(cl.t1 - 2, cl.t1);
    const fw = frameCm(median([h0.dist, h1.dist]));
    tr.lean = fin(h0.fx) && fin(h1.fx) && fin(fw) ? -(h1.fx - h0.fx) * mir * fw : NaN;
    tr.tiltCh = fin(h0.tilt) && fin(h1.tilt) ? h1.tilt - h0.tilt : NaN;
    T.push(tr);
    rows.push([k, pct(closedFrac), fin(tr.tOpen) ? f1(tr.tOpen, 2) : '–', sgn1(tr.dev), sgn1(tr.devY), tr.nCorr ?? '–', f1(tr.corrAmp), sgn1(tr.final), sgn1(tr.lean), sgn1(tr.tiltCh)]);
  }
  const ok = T.filter(t => t.ok);
  const votes = [];
  if (T.length && T.some(t => t.closedFrac < 0.5)) notes.push(`In ${T.filter(t => t.closedFrac < 0.5).length} of ${T.length} trials the eyes did not stay closed (or the closure was not detected) – those trials were not used.`);
  if (ok.length >= 2) {
    const devs = ok.map(t => t.dev), m = mean(devs), sgn = Math.sign(m);
    const cons = devs.filter(d => Math.sign(d) === sgn && Math.abs(d) >= 1).length / devs.length;
    const corrTrials = ok.filter(t => t.nCorr > 0).length;
    const base = `eyes ${f1(Math.abs(m))}${U} to the ${side(m)} on opening (mean of ${ok.length} trials; same side in ${Math.round(cons * 100)}%), corrective saccades back to the target in ${corrTrials}/${ok.length}`;
    if (Math.abs(m) >= 3 && cons >= 0.75) { summary.push({ level: 'critical', text: `<b>Ocular lateropulsion toward the ${side(m)}</b>: with the eyes closed the eyes drift to the ${side(m)} – ${base}.` }); votes.push(sgn); }
    else if (Math.abs(m) >= 2 && cons >= 0.75) { summary.push({ level: 'warning', text: `Possible ocular lateropulsion toward the ${side(m)} – ${base}.` }); votes.push(sgn); }
    else summary.push({ level: 'good', text: `No consistent ocular lateropulsion: eye position on opening ${sgn1(m)}${U} (SD ${f1(sd(devs))}${U}, ${ok.length} trials).` });
    const dy = mean(ok.map(t => t.devY));
    if (fin(dy) && Math.abs(dy) >= 3) notes.push(`On opening the eyes were also ${f1(Math.abs(dy))}${U} ${dy < 0 ? 'up' : 'down'} – usually Bell's phenomenon (the eyes roll up behind closed lids) or the opening lids; not a lateralising sign.`);
  } else summary.push({ level: 'warning', text: 'Ocular lateropulsion: too few usable eye-opening trials (eyes not detected right after opening, or not kept closed).' });
  // body / head lean
  const leans = T.map(t => t.lean).filter(fin), tilts = T.map(t => t.tiltCh).filter(fin);
  if (leans.length >= 2) {
    const ml = mean(leans), mt = mean(tilts), consL = leans.filter(v => Math.sign(v) === Math.sign(ml) && Math.abs(v) >= 0.5).length / leans.length;
    if ((Math.abs(ml) >= 2 && consL >= 0.75) || (fin(mt) && Math.abs(mt) >= 4)) {
      const s = Math.abs(ml) >= 2 ? Math.sign(ml) : Math.sign(mt);
      summary.push({ level: 'warning', text: `Head / trunk leaned toward the <b>${side(s)}</b> with the eyes closed (${f1(Math.abs(ml))} cm sideways, head tilt change ${sgn1(mt)}°) – possible <b>body lateropulsion</b> (seated; confirm standing / walking).` });
      votes.push(s);
    } else notes.push(`Head position steady with the eyes closed (sideways ${sgn1(ml)} cm, tilt change ${sgn1(mt)}°; webcam estimate).`);
  }
  // saccadic lateropulsion
  const vSeg = segs.find(s => s.kind === 'lpsac' && s.meta.axis === 'v'), hSeg = segs.find(s => s.kind === 'lpsac' && s.meta.axis === 'h');
  const primOf = (sg) => {
    if (!sg || sg.t1 == null) return [];
    const [i0, i1] = indexRange(D, sg.t0, sg.t1);
    const sacc = detectSaccades(D, i0, i1, { minAmp: 1.0 });
    const out = [];
    for (const e of sg.meta.events) {
      const k = e.axis === 'h' ? 'dx' : 'dy';
      const step = e.axis === 'h' ? e.to.x - e.from.x : e.to.y - e.from.y;
      const p = sacc.find(s => s.tOn >= sg.t0 + e.t + 0.07 && s.tOn <= sg.t0 + e.t + 0.7 && Math.sign(s[k]) === Math.sign(step) && Math.abs(s[k]) >= 0.3 * Math.abs(step));
      if (p) out.push({ e, step, p });
    }
    return out;
  };
  const vs = primOf(vSeg);
  if (vs.length >= 4) {
    const dx = vs.map(o => o.p.dx), ang = vs.map(o => Math.atan2(o.p.dx, Math.abs(o.p.dy)) * 180 / Math.PI);
    const m = mean(dx), ma = mean(ang), cons = dx.filter(v => Math.sign(v) === Math.sign(m)).length / dx.length;
    const t = `vertical saccades veer ${f1(Math.abs(m))}${U} to the ${side(m)} (mean angle ${f1(Math.abs(ma))}° from vertical, ${Math.round(cons * 100)}% to that side, ${vs.length} saccades)`;
    if (Math.abs(m) >= 1 && Math.abs(ma) >= 8 && cons >= 0.75) { summary.push({ level: 'critical', text: `<b>Saccadic lateropulsion toward the ${side(m)}</b>: ${t}.` }); votes.push(Math.sign(m)); }
    else if (Math.abs(ma) >= 5 && cons >= 0.7) notes.push(`Vertical saccades: slight veer to the ${side(m)} (${t}) – below the threshold for lateropulsion.`);
    else summary.push({ level: 'good', text: `Vertical saccades straight (mean horizontal veer ${sgn1(m)}${U}, ${vs.length} saccades).` });
    tables.push({ title: 'Vertical saccades', cols: ['Direction', 'n', `Mean horizontal veer ${U} (+ = right)`, 'Mean angle from vertical °', 'Gain'],
      rows: [[-1, 1].map(sy => { const g = vs.filter(o => Math.sign(o.step) === sy); return [sy < 0 ? 'up' : 'down', g.length, sgn1(mean(g.map(o => o.p.dx))), sgn1(mean(g.map(o => Math.atan2(o.p.dx, Math.abs(o.p.dy)) * 180 / Math.PI))), f1(mean(g.map(o => o.p.dy / o.step)), 2)]; })].flat() });
  } else if (vSeg) notes.push('Vertical saccades: too few saccades detected to judge their direction.');
  const hs = primOf(hSeg);
  if (hs.length >= 4) {
    const gR = median(hs.filter(o => o.step > 0).map(o => o.p.dx / o.step)), gL = median(hs.filter(o => o.step < 0).map(o => o.p.dx / o.step));
    if (fin(gR) && fin(gL)) {
      const s = gR > gL ? 1 : -1, hi = Math.max(gR, gL), lo = Math.min(gR, gL);
      if (hi >= 1.1 && lo <= 0.9) { summary.push({ level: 'warning', text: `Horizontal saccades overshoot toward the <b>${side(s)}</b> (gain ${f1(hi, 2)}) and undershoot toward the ${side(-s)} (gain ${f1(lo, 2)}) – saccadic pulsion toward the ${side(s)}.` }); votes.push(s); }
      else notes.push(`Horizontal saccade gain: rightward ${f1(gR, 2)}, leftward ${f1(gL, 2)}.`);
      tables.push({ title: 'Horizontal saccades', cols: ['Direction', 'n', 'Median gain'], rows: [['rightward', hs.filter(o => o.step > 0).length, f1(gR, 2)], ['leftward', hs.filter(o => o.step < 0).length, f1(gL, 2)]] });
    }
  }
  // combined
  if (votes.length) {
    const s = Math.sign(votes.reduce((a, v) => a + v, 0));
    const agree = votes.filter(v => v === s).length;
    if (s && agree >= 2) { summary.unshift({ level: 'critical', text: `<b>Lateropulsion toward the ${side(s)}</b> (${agree} of ${votes.length} measures agree).` }); notes.unshift(PULSION_LOC(side(s))); }
    else if (s) notes.unshift(PULSION_LOC(side(s)));
    else notes.unshift('The measures point to different sides – no consistent lateropulsion.');
  }
  tables.unshift({ title: 'Eyes closed → reopened', cols: ['Trial', 'Eyes closed', 'Opened after s', `Eye position on opening ${U} (+ = right)`, `Vertical ${U} (+ = down)`, 'Corrective saccades', `Corrective amplitude ${U}`, `Position at 2–3 s ${U}`, 'Head sideways cm (+ = right)', 'Head tilt change °'], rows });
  notes.push(`Eye position on opening = mean of the first ~120 ms after the lids opened, relative to the position while fixating with the eyes open. Normal subjects drift a little with the eyes closed in random directions; ocular lateropulsion is a consistent drift to one side (usually several degrees), corrected by saccades on opening. ${res.calibrated ? '' : 'Uncalibrated: degrees are anatomical estimates. '}The webcam cannot see the eyes behind closed lids, so only the end position is measured.`);
  // figure: horizontal eye position across the eyes-closed trials
  const lp = segs.filter(s => s.kind === 'lp');
  if (lp.length) {
    const ta = lp[0].t0, tb = lp[lp.length - 1].t1 ?? lp[lp.length - 1].t0;
    const [i0, i1] = indexRange(D, ta, tb);
    const tt = [], xx = [];
    for (let i = i0; i < i1; i++) { tt.push(D.t[i]); xx.push(D.valid[i] ? D.x[i] : NaN); }
    figures.push({ kind: 'series', title: `Horizontal eye position (${U}, + = right) – eyes-closed periods shaded`, file: 'lateropulsion', t0: ta, t1: tb, yLabel: U,
      shades: lp.filter(s => s.meta.phase === 'closed').map(s => ({ a: s.t0, b: s.t1, color: '--series-2' })),
      lines: [{ label: 'Eye (horizontal)', color: '--series-1', t: tt, y: xx }] });
  }
  return { summary, notes, tables, figures, plots: [], lateropulsion: { votes } };
}

// ======================================================================== head impulse test
export const HIT_GAIN_LOW = 0.7, HIT_GAIN_BORDER = 0.8;
export function analyseHIT(res) {
  const summary = [], notes = [], tables = [], figures = [];
  const sg = res.segments.find(s => s.kind === 'hit');
  const deg = degFn(res);
  if (!sg) return { summary: [{ level: 'warning', text: 'No data.' }], notes, tables, figures, plots: [] };
  const S = res.samples.filter(s => s.t >= sg.t0 && s.t <= (sg.t1 ?? Infinity) && s.face && fin(s.yaw));
  if (S.length < 30) return { summary: [{ level: 'warning', text: 'Head impulse test: too few frames with the face detected.' }], notes, tables, figures, plots: [], hit: { ok: false } };
  const t = S.map(s => s.t);
  let yaw = S.map(s => s.yaw);
  const c = corr(yaw, S.map(s => s.hx));
  if (fin(c) && c < -0.3) yaw = yaw.map(v => -v);
  const H0 = median(S.filter(s => !s.blink).map(s => s.H));
  const eye = S.map(s => (s.blink || !fin(s.H) ? NaN : deg('H', s.H - H0)));
  const hv = yaw.map((v, i) => { if (!i || i === yaw.length - 1) return NaN; const dt = t[i + 1] - t[i - 1]; return dt > 0 && dt < 0.2 ? (yaw[i + 1] - yaw[i - 1]) / dt : NaN; });
  const eyeAt = (i) => { const v = []; for (let j = Math.max(0, i - 1); j <= Math.min(S.length - 1, i + 1); j++) if (Math.abs(t[j] - t[i]) <= 0.05) v.push(eye[j]); return median(v); };
  // detect impulses: head velocity peaks ≥ 60°/s, a quick (≤ 0.5 s) turn of ≥ 5°
  const imp = [];
  let i = 1;
  while (i < S.length - 1) {
    if (!(Math.abs(hv[i]) >= 60)) { i++; continue; }
    let p = i; while (p + 1 < S.length - 1 && Math.sign(hv[p + 1]) === Math.sign(hv[i]) && Math.abs(hv[p + 1]) >= Math.abs(hv[p])) p++;
    const pk = Math.abs(hv[p]), dir = Math.sign(hv[p]), thr = Math.max(15, 0.15 * pk);
    let a = p; while (a > 0 && Math.sign(hv[a - 1]) === dir && Math.abs(hv[a - 1]) > thr && t[p] - t[a - 1] < 0.4) a--;
    a = Math.max(0, a - 1);
    let b = p; while (b < S.length - 2 && Math.sign(hv[b + 1]) === dir && Math.abs(hv[b + 1]) > thr && t[b + 1] - t[p] < 0.4) b++;
    b = Math.min(S.length - 1, b + 1);
    const A = yaw[b] - yaw[a];
    if (Math.abs(A) >= 5 && t[b] - t[a] <= 0.5) {
      const E = eyeAt(b) - eyeAt(a);
      const it = { n: imp.length + 1, t: t[p], ta: t[a], tb: t[b], dir: Math.sign(A), amp: Math.abs(A), peak: pk, E, gain: fin(E) ? -E / A : NaN, gazeErr: fin(E) ? A + E : NaN };
      // overt catch-up saccade: eye jump back toward the target (opposite to the head turn) 0–450 ms after the head stops
      for (let j = b + 1; j < S.length && t[j] <= t[b] + 0.45; j++) {
        if (!fin(eye[j]) || !fin(eye[j - 1]) || t[j] - t[j - 1] > 0.1) continue;
        const dE = eye[j] - eye[j - 1];
        if (Math.sign(dE) === -it.dir && Math.abs(dE) >= Math.max(1.5, 0.12 * it.amp)) { it.catchUp = { lat: t[j - 1] - t[b], size: Math.abs(dE) }; break; }
      }
      // head must stay still after the impulse for the catch-up window to be meaningful
      it.headStill = !hv.slice(b + 1).some((v, k) => t[b + 1 + k] <= t[b] + 0.3 && Math.abs(v) > 40);
      it.ok = fin(it.gain);
      imp.push(it);
      i = Math.max(b + 1, i + 1);
      // skip the slow return movement
      while (i < S.length - 1 && t[i] < t[b] + 0.35) i++;
    } else i = p + 1;
  }
  const bySide = {};
  for (const sdn of ['R', 'L']) {
    const L = imp.filter(x => x.ok && x.dir === (sdn === 'R' ? 1 : -1));
    const g = median(L.map(x => x.gain)), cu = L.length ? L.filter(x => x.catchUp).length / L.length : NaN;
    let status = 'insufficient';
    if (L.length >= 3) status = g < HIT_GAIN_LOW || cu >= 0.5 ? 'abnormal' : g < HIT_GAIN_BORDER || cu >= 0.3 ? 'borderline' : 'normal';
    bySide[sdn] = { n: L.length, gain: g, catchFrac: cu, peak: median(L.map(x => x.peak)), amp: median(L.map(x => x.amp)), status };
  }
  const nm = { R: 'right', L: 'left' };
  for (const sdn of ['R', 'L']) {
    const b = bySide[sdn];
    if (b.status === 'insufficient') { summary.push({ level: 'warning', text: `Impulses to the ${nm[sdn]}: only ${b.n} usable – at least 3 needed.` }); continue; }
    const txt = `Impulses to the <b>${nm[sdn]}</b> (${nm[sdn]} horizontal canal): gain ${f1(b.gain, 2)}, catch-up saccades in ${pct(b.catchFrac)} (${b.n} impulses, ${f1(b.amp, 0)}°, ${f1(b.peak, 0)}°/s)`;
    summary.push(b.status === 'abnormal' ? { level: 'critical', text: `${txt} – <b>abnormal</b> (deficient VOR).` }
      : b.status === 'borderline' ? { level: 'warning', text: `${txt} – borderline.` } : { level: 'good', text: `${txt} – normal.` });
  }
  const R = bySide.R, L = bySide.L;
  let pattern = 'incomplete';
  if (R.status !== 'insufficient' && L.status !== 'insufficient') {
    const ab = (b) => b.status === 'abnormal';
    if (ab(R) && !ab(L)) pattern = 'right';
    else if (ab(L) && !ab(R)) pattern = 'left';
    else if (ab(R) && ab(L)) pattern = 'bilateral';
    else if (R.status === 'normal' && L.status === 'normal') pattern = 'normal';
    else pattern = 'borderline';
    if (pattern === 'right' || pattern === 'left') summary.unshift({ level: 'critical', text: `<b>Positive head impulse test to the ${pattern}</b> – ${pattern} peripheral vestibular hypofunction (e.g. vestibular neuritis); in an acute vestibular syndrome this supports a <b>peripheral</b> cause when the other HINTS signs are also peripheral.` });
    else if (pattern === 'bilateral') summary.unshift({ level: 'warning', text: 'Head impulse test abnormal to <b>both</b> sides – bilateral vestibular hypofunction (e.g. ototoxicity), or the subject did not keep looking at the dot / impulses were too predictable.' });
    else if (pattern === 'normal') summary.unshift({ level: 'good', text: 'Head impulse test <b>normal</b> to both sides. In an <b>acute vestibular syndrome</b> with spontaneous nystagmus, a normal head impulse test is a <b>warning sign of a central (stroke) cause</b>.' });
    const asym = fin(R.gain) && fin(L.gain) ? (R.gain - L.gain) / (R.gain + L.gain) : NaN;
    if (fin(asym) && Math.abs(asym) >= 0.2 && pattern !== 'right' && pattern !== 'left') notes.push(`Gain asymmetry ${pct(Math.abs(asym))} (lower to the ${asym < 0 ? 'right' : 'left'}).`);
  }
  if ([R, L].some(b => b.n && b.peak < 100)) notes.push('Some impulses were slow (< 100°/s peak head velocity) – slow head turns can be compensated by pursuit, so a deficit may be missed. Make the impulses faster and smaller.');
  if (!imp.length) notes.push(res.mode === 'sim' ? 'Mouse simulation: no head movement – use a camera.' : 'No head impulses detected. The head must turn by ≥ 5° within 0.5 s (≥ 60°/s).');
  notes.push('Gain = eye rotation ÷ head rotation from the start to the end of the impulse (1 = perfect compensation). At webcam frame rates (≈ 30 fps) only <b>overt</b> catch-up saccades (after the head stops) can be seen; covert saccades during the impulse are missed, and fast impulses blur the image. Abnormal: gain < 0.7 or catch-up saccades in ≥ 50% of impulses. A normal result does not exclude a deficit.');
  tables.push({ title: 'Head impulse test – by side', cols: ['Side', 'Impulses', 'Median gain', 'Catch-up saccades', 'Median amplitude °', 'Median peak velocity °/s', 'Result'],
    rows: ['R', 'L'].map(s => { const b = bySide[s]; return [nm[s], b.n, f1(b.gain, 2), pct(b.catchFrac), f1(b.amp, 0), f1(b.peak, 0), b.status]; }) });
  tables.push({ title: 'Individual impulses', cols: ['#', 'Direction', 'Amplitude °', 'Peak velocity °/s', 'Eye °', 'Gain', 'Gaze error at stop °', 'Catch-up saccade'],
    rows: imp.map(x => [x.n, x.dir > 0 ? 'right' : 'left', f1(x.amp), f1(x.peak, 0), sgn1(x.E), f1(x.gain, 2), sgn1(x.gazeErr), x.catchUp ? `${f1(x.catchUp.size)}° at ${f1(x.catchUp.lat * 1000, 0)} ms` : (x.headStill ? 'none' : 'head moving')]) });
  figures.push({ kind: 'series', title: 'Head (yaw) and eye-in-head (inverted) position, ° (+ = right) – impulses shaded', file: 'head_impulse', t0: t[0], t1: t[t.length - 1], yLabel: '°',
    shades: imp.map(x => ({ a: x.ta, b: x.tb, color: x.catchUp ? '--critical' : '--series-2' })),
    lines: [{ label: 'Head', color: '--series-1', t, y: yaw.map(v => v - median(yaw)) }, { label: 'Eye (inverted)', color: '--series-3', t, y: eye.map(v => -v) }] });
  return { summary, notes, tables, figures, plots: [], hit: { ok: pattern !== 'incomplete', pattern, R, L, n: imp.length } };
}

// ======================================================================== cover test (test of skew)
export function analyseCover(res) {
  const summary = [], notes = [], tables = [];
  const reps = [...new Set(res.segments.filter(s => s.kind === 'cover').map(s => s.meta.rep))];
  const segIdx = new Map(res.segments.map((s, i) => [i, s]));
  const per = [];
  for (const r of reps) {
    const SG = res.segments.map((s, i) => [s, i]).filter(([s]) => s.kind === 'cover' && s.meta.rep === r);
    const phases = SG.map(([s]) => ({ name: s.meta.phase, t0: s.t0, t1: s.t1, dur: s.t1 - s.t0 }));
    const idx = new Set(SG.map(([, i]) => i));
    const samples = res.samples.filter(s => idx.has(s.seg) && s.face).map(s => ({ ...s, ph: segIdx.get(s.seg).meta.phase, b: s.blink }));
    const ct = coverTest({ eye: { phases, samples }, rawK: res.rawK });
    if (ct?.ok) per.push(ct);
  }
  const baseS = res.samples.filter(s => s.face && res.segments[s.seg]?.meta?.phase === 'base');
  const vm = verticalMisalignment(baseS);
  if (!per.length) {
    summary.push({ level: 'warning', text: 'Test of skew: the uncovered eye could not be tracked well enough (face lost while covering?) – repeat with the hand held a little away from the nose, face well lit.' });
    return { summary, notes, tables, plots: [], cover: { ok: false } };
  }
  const hyp = mean(per.map(p => p.hyperR)), eso = mean(per.map(p => p.eso));
  const cons = per.length > 1 ? per.filter(p => Math.sign(p.hyperR) === Math.sign(hyp) && Math.abs(p.hyperR) >= 1).length / per.length : 1;
  let status = 'normal';
  if (Math.abs(hyp) >= COVER_V && cons >= 0.5) {
    status = 'skew';
    summary.push({ level: 'critical', text: `<b>Test of skew positive: vertical refixation on cover test – ${hyp > 0 ? 'right' : 'left'} eye ≈ ${f1(Math.abs(hyp))}° (${f1(Math.abs(PD(hyp)), 0)} PD) higher</b>${per.length > 1 ? ` (${per.length} rounds)` : ''}. A new vertical misalignment (skew deviation) in an acute vestibular syndrome is a <b>central</b> sign (brainstem / cerebellum). A IV-nerve palsy is the main alternative (tilt / skew module, three-step test).` });
  } else if (Math.abs(hyp) >= 1) {
    status = 'possible';
    summary.push({ level: 'warning', text: `Test of skew: possible small vertical refixation (${f1(Math.abs(hyp))}°, ${hyp > 0 ? 'right' : 'left'} eye higher) – below the reliable webcam threshold (${COVER_V}°); check with a clinical alternate cover test.` });
  } else summary.push({ level: 'good', text: `Test of skew negative: no vertical refixation on cover test (${f1(Math.abs(hyp))}°).` });
  if (Math.abs(eso) >= COVER_H) summary.push({ level: 'warning', text: `Horizontal refixation of ${f1(Math.abs(eso))}° (≈ ${f1(Math.abs(PD(eso)), 0)} PD) – ${eso > 0 ? 'esotropia' : 'exotropia'}.` });
  if (vm) { const t = vmisText(vm, 'while both eyes fixated'); if (t && status === 'normal') notes.push(t.replace(' – confirm with the cover test in the <i>head tilt / skew</i> module', ' – but no refixation on the cover test, so more likely facial asymmetry / a phoria')); }
  tables.push({ title: 'Cover test (movement of the uncovered eye, °; vertical + = down, horizontal + = out)', cols: ['Round', 'Left covered: right eye vertical', 'horizontal', 'Right covered: left eye vertical', 'horizontal', 'Estimated hypertropia (+ = right eye higher)'],
    rows: per.map((p, k) => [k + 1, sgn1(p.R?.y), sgn1(p.R?.x), sgn1(p.L?.y), sgn1(p.L ? -p.L.x : NaN), sgn1(p.hyperR)]) });
  notes.push(`The webcam detects refixations of about ${COVER_V}° (≈ 3 PD) or more. The clinical test of skew is an alternate cover test – small skews need an examiner.`);
  return { summary, notes, tables, plots: [], cover: { ok: true, status, hyperR: hyp, eso, n: per.length, vm: vm?.deg } };
}

// ======================================================================== HINTS
// Head Impulse, Nystagmus, Test of Skew (Kattah 2009). Central ('INFARCT'): Impulse Normal, Fast-phase Alternating,
// Refixation on Cover Test. HINTS-plus: new hearing loss also suggests a central (AICA) cause.
export function analyseHINTS(res) {
  const h = res.hints || {};
  const summary = [], notes = [], rows = [];
  const central = [], peripheral = [], missing = [];
  // head impulse
  const hit = h.hit;
  if (!hit || !hit.ok) { missing.push('head impulse'); rows.push(['Head impulse', hit ? 'not enough impulses' : 'not tested', '–']); }
  else if (hit.pattern === 'normal') { central.push('head impulse <b>normal</b> on both sides'); rows.push(['Head impulse', `normal (gain R ${f1(hit.R.gain, 2)} / L ${f1(hit.L.gain, 2)})`, 'central (if acute vestibular syndrome)']); }
  else if (hit.pattern === 'right' || hit.pattern === 'left') { peripheral.push(`head impulse abnormal to the ${hit.pattern}`); rows.push(['Head impulse', `abnormal to the ${hit.pattern} (gain R ${f1(hit.R.gain, 2)} / L ${f1(hit.L.gain, 2)})`, 'peripheral']); }
  else { rows.push(['Head impulse', `${hit.pattern} (gain R ${f1(hit.R.gain, 2)} / L ${f1(hit.L.gain, 2)})`, 'indeterminate']); missing.push('a clear head-impulse result'); }
  // nystagmus
  const ny = h.nys;
  let nysDir = 0;
  if (!ny) { missing.push('nystagmus'); rows.push(['Nystagmus', 'not tested', '–']); }
  else if (!ny.present) { rows.push(['Nystagmus', 'none detected', '–']); notes.push('No nystagmus was detected. HINTS applies to an <b>acute vestibular syndrome</b> (continuous vertigo with spontaneous or gaze-evoked nystagmus); without nystagmus its interpretation is uncertain – webcam tracking also misses small (< 1°) and torsional nystagmus.'); }
  else if (ny.dirChanging) { central.push('<b>direction-changing</b> nystagmus on lateral gaze'); rows.push(['Nystagmus', 'direction-changing (beats toward the side of gaze)', 'central']); }
  else if (ny.vertical) { central.push(`<b>vertical</b> (${ny.vertical}) nystagmus`); rows.push(['Nystagmus', `${ny.vertical} nystagmus`, 'central']); }
  else if (/dissociated|see-saw|pendular|periodic/i.test(ny.type || '')) { central.push(`<b>${ny.type.toLowerCase()}</b>`); rows.push(['Nystagmus', ny.type, 'central']); }
  else if (/infantile/i.test(ny.type || '')) { rows.push(['Nystagmus', `${ny.type} – probably long-standing, not informative for HINTS`, 'indeterminate']); missing.push('an acquired nystagmus'); }
  else if (ny.dom) { nysDir = ny.dom; peripheral.push(`unidirectional ${side(ny.dom)}-beating nystagmus`); rows.push(['Nystagmus', `unidirectional, ${side(ny.dom)}-beating${ny.fixSupp ? ', stronger without fixation' : ''}`, 'peripheral']); }
  else { rows.push(['Nystagmus', ny.type || 'present, unclassified', 'indeterminate']); missing.push('a classifiable nystagmus'); }
  // skew
  const sk = h.skew;
  if (!sk || !sk.ok) { missing.push('test of skew'); rows.push(['Test of skew', sk ? 'not measurable' : 'not tested', '–']); }
  else if (sk.status === 'skew') { central.push(`<b>skew deviation</b> (${sk.hyperR > 0 ? 'right' : 'left'} eye ${f1(Math.abs(sk.hyperR))}° higher)`); rows.push(['Test of skew', `vertical refixation ${f1(Math.abs(sk.hyperR))}° (${sk.hyperR > 0 ? 'right' : 'left'} eye higher)`, 'central']); }
  else { if (sk.status === 'normal') peripheral.push('no skew'); rows.push(['Test of skew', sk.status === 'possible' ? `possible small skew (${f1(Math.abs(sk.hyperR))}°)` : 'no vertical refixation', sk.status === 'possible' ? 'indeterminate' : 'peripheral']); }
  // hearing (HINTS plus)
  if (h.hearing === 'Y') { central.push('<b>new hearing loss</b> (HINTS plus)'); rows.push(['New hearing loss', 'yes', 'central (AICA stroke) – or labyrinthitis']); }
  else if (h.hearing === 'N') rows.push(['New hearing loss', 'no', '–']);
  else if (h.hearing === 'U') rows.push(['New hearing loss', 'not sure', '–']);

  // consistency: in a peripheral lesion the nystagmus beats away from the side of the abnormal head impulse
  let inconsistent = false;
  if (hit && (hit.pattern === 'right' || hit.pattern === 'left') && nysDir) {
    const lesion = hit.pattern === 'right' ? 1 : -1;
    inconsistent = nysDir === lesion;
    if (!inconsistent) notes.push(`Consistent peripheral pattern: abnormal head impulse to the ${hit.pattern}, nystagmus beating away from it (${side(nysDir)}-beating).`);
  }
  if (central.length) summary.push({ level: 'critical', text: `<b>HINTS: central pattern</b> – ${central.join('; ')}. One central sign is enough ("INFARCT": Impulse Normal, Fast-phase Alternating, Refixation on Cover Test). <b>Possible posterior-circulation stroke</b> – needs urgent neurological assessment and imaging; an early MRI (< 48 h) can miss a small infarct.` });
  else if (inconsistent) summary.push({ level: 'critical', text: `<b>HINTS: indeterminate</b> – the nystagmus beats <b>toward</b> the side of the abnormal head impulse (${hit.pattern}). In vestibular neuritis it beats away from the affected ear; this mismatch does not fit a simple peripheral lesion – treat as possibly central and assess urgently.` });
  else if (!missing.length && peripheral.length >= 3) summary.push({ level: 'warning', text: `<b>HINTS: peripheral pattern</b> – ${peripheral.join('; ')}. Consistent with a peripheral cause (e.g. vestibular neuritis), <i>provided</i> this is an acute vestibular syndrome and the findings are confirmed clinically.` });
  else summary.push({ level: 'warning', text: `<b>HINTS incomplete</b>${missing.length ? ` – missing: ${missing.join(', ')}` : ''}. ${peripheral.length ? `Peripheral signs so far: ${peripheral.join('; ')}.` : ''} No central sign was found in the parts measured.` });
  notes.push('HINTS is validated only in patients with an <b>acute, continuous vestibular syndrome</b> (vertigo for hours–days, nausea, gait unsteadiness, nystagmus), examined by trained clinicians; in that setting it is more sensitive for stroke than early MRI. This webcam version is a screening aid: its resolution is limited (≈ 1–2°, 30 fps), and it must <b>not</b> be used to rule out a stroke. Check gait / truncal ataxia and other neurological signs as well.');
  if (h.aborted) notes.push('The battery was stopped early – some parts are missing or incomplete.');
  if (h.ids) notes.push(`Based on the results recorded in this battery (${new Date(res.created).toLocaleString()}).`);
  return { summary, notes, plots: [], tables: [{ title: 'HINTS components', cols: ['Component', 'Finding', 'Points to'], rows }] };
}
