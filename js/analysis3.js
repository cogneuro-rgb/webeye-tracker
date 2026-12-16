// Analysis of the subjective visual vertical (SVV) and the ocular tilt reaction (OTR) modules.
const fin = Number.isFinite;
const median = (a) => { const f = a.filter(fin).sort((x, y) => x - y); if (!f.length) return NaN; const m = f.length >> 1; return f.length % 2 ? f[m] : (f[m - 1] + f[m]) / 2; };
const mean = (a) => { const f = a.filter(fin); return f.length ? f.reduce((s, x) => s + x, 0) / f.length : NaN; };
const sd = (a) => { const f = a.filter(fin); if (f.length < 2) return NaN; const m = mean(f); return Math.sqrt(f.reduce((s, x) => s + (x - m) ** 2, 0) / (f.length - 1)); };
const f1 = (x, d = 1) => (fin(x) ? (+x).toFixed(d) : '–');
const sgn1 = (x, d = 1) => (fin(x) ? `${x > 0 ? '+' : ''}${(+x).toFixed(d)}` : '–');
const PD = (deg) => 100 * Math.tan(deg * Math.PI / 180);
const side = (x) => (x > 0 ? 'right' : 'left');
const cw = (x) => (x > 0 ? 'clockwise (top toward the subject\'s right)' : 'counter-clockwise (top toward the subject\'s left)');

export const SVV_NORMAL = 2.5;          // |mean SVV| upper limit of normal (static, upright, in darkness), degrees
export const TILT_ABN = 5;              // habitual head tilt flagged at ≥ 5° (webcam estimate)

function svvStats(trials) {
  const s = trials.map(t => t.setting);
  return { n: s.filter(fin).length, mean: mean(s), sd: sd(s), head: median(trials.map(t => t.headTilt)) };
}

function svvFindings(st, label, summary, notes) {
  if (!st.n) return;
  const abn = Math.abs(st.mean) > SVV_NORMAL;
  summary.push({ level: !abn ? 'good' : Math.abs(st.mean) > 6 ? 'critical' : 'warning',
    text: `SVV (${label}): <b>${sgn1(st.mean)}°</b> ± ${f1(st.sd)}° over ${st.n} settings – ${abn ? `tilted ${cw(st.mean)}, beyond the normal ±${SVV_NORMAL}°.` : `within normal limits (±${SVV_NORMAL}°).`}` });
  if (st.sd > 3) notes.push(`SVV (${label}): settings were variable (SD ${f1(st.sd)}°) – check attention, darkness and head position.`);
  if (fin(st.head) && Math.abs(st.head) >= 3) notes.push(`SVV (${label}): the head was tilted ${f1(Math.abs(st.head))}° to the ${side(st.head)} during the settings (webcam) – head tilt itself biases the SVV.`);
}

const SVV_LOC = 'An SVV tilt toward one side is typical of an acute vestibular lesion on that side when it is peripheral (labyrinth, vestibular nerve) or in the lower brainstem (medulla, caudal pons), and of a lesion on the opposite side when it is in the upper brainstem (rostral pons, midbrain – MLF, interstitial nucleus of Cajal). Cortical / thalamic lesions can tilt it either way. Chronic or compensated lesions often show normal values.';

function svvFigure(trials, title) {
  return { kind: 'svv', title, file: 'svv', trials: trials.map(t => ({ cond: t.cond, a: t.setting })) };
}

export function analyseSVV(res) {
  const T = (res.trials || []).filter(t => t.part === 'svv');
  const summary = [], notes = [], rows = [];
  const conds = [...new Set(T.map(t => t.cond))];
  const name = { both: 'both eyes', R: 'right eye', L: 'left eye' };
  const stats = {};
  for (const c of conds) {
    const st = stats[c] = svvStats(T.filter(t => t.cond === c));
    svvFindings(st, name[c] || c, summary, notes);
    rows.push([name[c] || c, st.n, sgn1(st.mean), f1(st.sd), fin(st.head) ? `${sgn1(st.head)}` : '–']);
  }
  if (stats.R && stats.L && fin(stats.R.mean) && fin(stats.L.mean)) {
    const d = stats.R.mean - stats.L.mean;
    if (Math.abs(d) > 3) summary.push({ level: 'warning', text: `Monocular SVV differs between the eyes by ${f1(Math.abs(d))}° (right ${sgn1(stats.R.mean)}°, left ${sgn1(stats.L.mean)}°) – suggests a cyclotorsion difference between the eyes (e.g. superior oblique palsy: the affected eye's SVV is tilted).` });
    else notes.push(`Monocular SVV similar in the two eyes (difference ${f1(Math.abs(d))}°).`);
  }
  if (summary.some(v => v.level !== 'good')) notes.push(SVV_LOC);
  notes.push(`Sign: + = line set clockwise as seen by the subject (top toward their right). Normal static SVV in darkness ≈ 0 ± ${SVV_NORMAL}°. The screen edges and room can act as visual cues – the room should be dark. Visual cues can partly mask a mild tilt.`);
  if (!summary.length) summary.push({ level: 'warning', text: 'No settings recorded.' });
  return {
    summary, notes, plots: [],
    tables: [{ title: 'Subjective visual vertical', cols: ['Eyes', 'Settings', 'Mean °', 'SD °', 'Head tilt ° (webcam)'], rows },
      { title: 'Individual settings', cols: ['Eyes', '#', 'Start °', 'Setting °', 'Time s', 'Head tilt °'], rows: T.map(t => [name[t.cond] || t.cond, t.trial, sgn1(t.start), sgn1(t.setting), f1(t.rt), sgn1(t.headTilt)]) }],
    figures: [svvFigure(T, 'SVV settings (subject\'s view) – grey = true vertical')],
  };
}

// Parks–Bielschowsky three-step test: hyper eye; worse in right or left gaze; worse on right or left head tilt.
const THREE_STEP = {
  'R|L|R': ['R', 'superior oblique'], 'R|L|L': ['L', 'superior rectus'], 'R|R|R': ['L', 'inferior oblique'], 'R|R|L': ['R', 'inferior rectus'],
  'L|R|L': ['L', 'superior oblique'], 'L|R|R': ['R', 'superior rectus'], 'L|L|L': ['R', 'inferior oblique'], 'L|L|R': ['L', 'inferior rectus'],
};

export function analyseOTR(res) {
  const T = res.trials || [];
  const summary = [], notes = [], tables = [], figures = [];
  const EYE = { R: 'right', L: 'left' };
  // 1. habitual head tilt
  const post = T.find(t => t.part === 'posture');
  const headT = post?.headTilt;
  if (fin(headT)) {
    const abn = Math.abs(headT) >= TILT_ABN;
    summary.push({ level: abn ? 'warning' : 'good', text: `Habitual head posture: ${Math.abs(headT) < 1 ? 'upright' : `tilted <b>${f1(Math.abs(headT))}°</b> toward the ${side(headT)} shoulder`} (webcam)${abn ? ' – abnormal head tilt.' : '.'}` });
  } else notes.push('Head posture was not measured (no camera).');
  // 2. SVV
  const S = T.filter(t => t.part === 'svv');
  const svv = svvStats(S);
  svvFindings(svv, 'both eyes', summary, notes);
  if (S.length) figures.push(svvFigure(S, 'SVV settings (subject\'s view) – grey = true vertical'));
  // 3. alignment (three-step test, cyclodeviation)
  const A = {};
  for (const t of T.filter(t => t.part === 'align' && !t.missing)) A[t.cond] = t;
  const missing = T.filter(t => t.part === 'align' && t.missing).map(t => t.name);
  if (missing.length) notes.push(`Could not see both lines in: ${missing.join(', ')} (suppression or a very large deviation).`);
  const v = (k) => A[k]?.vdev, cyc = (k) => A[k]?.cyclo;
  const rows = ['C', 'GR', 'GL', 'TR', 'TL'].filter(k => A[k]).map(k => {
    const d = v(k);
    return [A[k].name, `${sgn1(d)}° (${sgn1(PD(d), 1)} PD)`, Math.abs(d) < 0.3 ? 'none' : `${d > 0 ? 'right' : 'left'} eye higher`, `${sgn1(cyc(k))}° ${Math.abs(cyc(k)) < 1 ? '' : cyc(k) > 0 ? 'excyclo' : 'incyclo'}`, sgn1(A[k].headTilt)];
  });
  if (rows.length) tables.push({ title: 'Dissociated alignment (red = left eye, cyan = right eye)', cols: ['Condition', 'Vertical deviation (+ = right eye higher)', 'Higher eye', 'Cyclodeviation (+ = excyclo)', 'Head tilt ° (webcam)'], rows });
  const vC = v('C');
  const VMIN = 0.6;                       // ≈ 1 PD
  let skewScore = 0, soScore = 0, threeStep = null;
  if (fin(vC)) {
    const hyper = vC > 0 ? 'R' : 'L';
    if (Math.abs(vC) < VMIN) notes.push(`No vertical deviation straight ahead (${sgn1(PD(vC))} PD).`);
    else {
      summary.push({ level: 'warning', text: `Vertical deviation straight ahead: <b>${f1(Math.abs(PD(vC)))} PD ${EYE[hyper]} hypertropia</b> (${f1(Math.abs(vC))}°).` });
      const s2 = fin(v('GR')) && fin(v('GL')) ? Math.abs(v('GL')) - Math.abs(v('GR')) : NaN;   // + = worse in left gaze
      const s3 = fin(v('TR')) && fin(v('TL')) ? Math.abs(v('TR')) - Math.abs(v('TL')) : NaN;   // + = worse on right tilt
      const steps = [];
      steps.push(`1) ${EYE[hyper]} eye higher`);
      if (fin(s2)) steps.push(`2) ${Math.abs(PD(Math.abs(v('GL')) - Math.abs(v('GR')))) < 1 ? 'no clear change with horizontal gaze' : `worse in ${s2 > 0 ? 'left' : 'right'} gaze`} (right ${f1(Math.abs(PD(v('GR'))))} / left ${f1(Math.abs(PD(v('GL'))))} PD)`);
      if (fin(s3)) steps.push(`3) ${Math.abs(PD(Math.abs(v('TR')) - Math.abs(v('TL')))) < 1 ? 'no clear change with head tilt' : `worse on ${s3 > 0 ? 'right' : 'left'} head tilt`} (right ${f1(Math.abs(PD(v('TR'))))} / left ${f1(Math.abs(PD(v('TL'))))} PD)`);
      const clear2 = fin(s2) && Math.abs(PD(Math.abs(v('GL')) - Math.abs(v('GR')))) >= 1, clear3 = fin(s3) && Math.abs(PD(Math.abs(v('TR')) - Math.abs(v('TL')))) >= 1;
      // the higher eye must stay the same in the conditions used
      const sameSide = ['GR', 'GL', 'TR', 'TL'].every(k => !fin(v(k)) || Math.abs(v(k)) < VMIN || Math.sign(v(k)) === Math.sign(vC));
      if (clear2 && clear3 && sameSide) {
        threeStep = THREE_STEP[`${hyper}|${s2 > 0 ? 'L' : 'R'}|${s3 > 0 ? 'R' : 'L'}`];
        summary.push({ level: 'critical', text: `Three-step test: ${steps.join('; ')} → pattern of a <b>${EYE[threeStep[0]]} ${threeStep[1]} palsy</b>${threeStep[1] === 'superior oblique' ? ' (IV nerve)' : ''}. Skew deviation can mimic this pattern – check the torsion and the other signs below.` });
        if (threeStep[1] === 'superior oblique') soScore++;
      } else {
        summary.push({ level: 'warning', text: `Three-step test: ${steps.join('; ')} → does <b>not</b> fit a single cyclovertical muscle palsy${!sameSide ? ' (the higher eye changes between conditions – alternating skew?)' : ''}. A vertical deviation that does not follow one muscle's pattern raises the possibility of a <b>skew deviation</b>.` });
        skewScore++;
      }
      const spread = Math.max(...['C', 'GR', 'GL', 'TR', 'TL'].map(v).filter(fin)) - Math.min(...['C', 'GR', 'GL', 'TR', 'TL'].map(v).filter(fin));
      if (fin(spread) && PD(spread) < 2) { notes.push(`The vertical deviation hardly changes with gaze and head tilt (range ${f1(PD(spread))} PD) – comitant; skew deviation is often comitant or only mildly incomitant.`); skewScore += 0.5; }
    }
  }
  const cC = cyc('C');
  if (fin(cC)) {
    if (cC >= 2) {
      summary.push({ level: 'warning', text: `Excyclodeviation of ${f1(cC)}° (lines straight ahead) – typical of superior oblique (IV nerve) palsy${cC >= 10 ? '; ≥ 10° suggests a bilateral palsy' : ''}.` });
      soScore++;
    } else if (cC <= -2) {
      summary.push({ level: 'warning', text: `Incyclodeviation of ${f1(-cC)}° – unusual for superior oblique palsy; seen with skew deviation (the higher eye intorts) or inferior oblique problems.` });
      if (fin(vC) && Math.abs(vC) >= VMIN) skewScore++;
    } else notes.push(`No relevant cyclodeviation between the eyes (${sgn1(cC)}°).`);
  }
  if (fin(vC) && Math.abs(vC) >= VMIN) {
    if (skewScore > soScore) summary.push({ level: 'critical', text: '<b>Skew deviation is favoured</b> over a superior oblique palsy (vertical misalignment of supranuclear / vestibular origin). Confirm with the upright–supine test (skew typically decreases ≥ 50 % lying down) and a neurological assessment – new skew is a brainstem / cerebellar sign.' });
    else if (soScore > skewScore) notes.push('Findings favour a superior oblique palsy over a skew deviation (three-step pattern and/or excyclodeviation).');
  }
  // OTR triad: head tilt + hypotropic eye + SVV/torsion all toward the same side (the side of the lower ear)
  const comp = [];
  if (fin(headT) && Math.abs(headT) >= TILT_ABN) comp.push({ what: `head tilt ${f1(Math.abs(headT))}° to the ${side(headT)}`, dir: Math.sign(headT) });
  if (fin(vC) && Math.abs(vC) >= VMIN) comp.push({ what: `${vC > 0 ? 'left' : 'right'} eye lower (skew)`, dir: vC > 0 ? -1 : 1 });
  if (fin(svv.mean) && Math.abs(svv.mean) > SVV_NORMAL) comp.push({ what: `SVV tilted ${f1(Math.abs(svv.mean))}° to the ${side(svv.mean)}`, dir: Math.sign(svv.mean) });
  if (comp.length >= 2) {
    const dir = Math.sign(comp.reduce((s, c) => s + c.dir, 0));
    const agree = comp.filter(c => c.dir === dir);
    if (dir && agree.length >= 2) {
      const full = agree.length === 3;
      summary.push({ level: 'critical', text: `<b>${full ? 'Ocular tilt reaction' : 'Partial ocular tilt reaction'} toward the ${side(dir)}</b> (${side(dir)} ear down): ${agree.map(c => c.what).join(', ')}. Localisation: a ${side(dir)}-sided peripheral vestibular / lower brainstem (medulla, caudal pons) lesion, or a ${side(-dir)}-sided upper brainstem (rostral pons, midbrain: MLF, interstitial nucleus of Cajal) lesion. Urgent neurological assessment if new.` });
    } else notes.push(`OTR components do not point to one side (${comp.map(c => c.what).join(', ')}).`);
  } else if (comp.length === 1) notes.push(`Only one ocular-tilt component present (${comp[0].what}) – no ocular tilt reaction.`);
  else if (fin(headT) || S.length || fin(vC)) summary.push({ level: 'good', text: 'No ocular tilt reaction: no abnormal head tilt, skew deviation or SVV tilt detected.' });
  if (S.length) tables.push({ title: 'SVV settings', cols: ['#', 'Start °', 'Setting °', 'Head tilt °'], rows: S.map(t => [t.trial, sgn1(t.start), sgn1(t.setting), sgn1(t.headTilt)]) });
  notes.push('Vertical deviation from the red-cyan alignment: where the right eye points relative to the left (Lancaster principle; needs normal retinal correspondence). Cyclodeviation is the total relative torsion between the eyes (as with a double Maddox rod); + = excyclo. Ocular torsion of both eyes in the same direction (as in an OTR) shows in the SVV rather than in this relative value.');
  notes.push('Not tested here: the upright–supine test, fundus torsion and the head-impulse test (HINTS) – do them clinically when skew deviation is suspected.');
  return { summary, notes, tables, figures, plots: [] };
}

// ---------------------------------------------------------------- figure: SVV settings as lines through a common centre
export function drawSVV(g, fig, pal, w, h) {
  g.fillStyle = pal['--surface-1']; g.fillRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2 + 6, R = Math.min(w, h) * 0.42;
  g.strokeStyle = pal['--border']; g.lineWidth = 1;
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
  g.font = '11px system-ui'; g.fillStyle = pal['--text-secondary']; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const a of [-20, -10, 10, 20]) {
    const r = a * Math.PI / 180;
    g.globalAlpha = 0.5; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.sin(r) * R, cy - Math.cos(r) * R); g.stroke(); g.globalAlpha = 1;
    g.fillText(`${a > 0 ? '+' : ''}${a}°`, cx + Math.sin(r) * (R + 14), cy - Math.cos(r) * (R + 14));
  }
  g.strokeStyle = pal['--text-secondary']; g.lineWidth = 3; g.globalAlpha = 0.5;
  g.beginPath(); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke(); g.globalAlpha = 1;
  const col = { both: '--series-1', R: '--series-3', L: '--series-4' };
  const by = {};
  for (const t of fig.trials) {
    if (!fin(t.a)) continue;
    (by[t.cond] ||= []).push(t.a);
    const r = t.a * Math.PI / 180;
    g.strokeStyle = pal[col[t.cond]] || pal['--series-1']; g.lineWidth = 1.6; g.globalAlpha = 0.75;
    g.beginPath(); g.moveTo(cx - Math.sin(r) * R * 0.9, cy + Math.cos(r) * R * 0.9); g.lineTo(cx + Math.sin(r) * R * 0.9, cy - Math.cos(r) * R * 0.9); g.stroke();
  }
  g.globalAlpha = 1;
  let ly = 16;
  g.textAlign = 'left'; g.font = '12px system-ui';
  for (const [k, arr] of Object.entries(by)) {
    const m = mean(arr), r = m * Math.PI / 180;
    g.strokeStyle = pal[col[k]] || pal['--series-1']; g.lineWidth = 4;
    g.beginPath(); g.moveTo(cx - Math.sin(r) * R, cy + Math.cos(r) * R); g.lineTo(cx + Math.sin(r) * R, cy - Math.cos(r) * R); g.stroke();
    g.fillStyle = pal[col[k]] || pal['--series-1']; g.fillRect(10, ly - 5, 14, 4);
    g.fillStyle = pal['--text-primary']; g.fillText(`${{ both: 'both eyes', R: 'right eye', L: 'left eye' }[k] || k}: mean ${sgn1(m)}°`, 30, ly - 3);
    ly += 18;
  }
  g.fillStyle = pal['--text-secondary']; g.textAlign = 'right';
  g.fillText('+ = clockwise (top to subject\'s right)', w - 10, h - 12);
}
