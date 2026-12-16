// Subjective visual vertical (SVV) and the ocular tilt reaction (OTR: head tilt + skew deviation + ocular torsion).
// Both are interactive (the subject adjusts lines); the webcam, when running, measures the head tilt during each setting.
import { uid, place } from './tests.js';
import { beep, unlockAudio, say } from './audio.js';

const fin = Number.isFinite;
const median = (a) => { const f = a.filter(fin).sort((x, y) => x - y); return f.length ? f[f.length >> 1] : NaN; };
const r2 = (v) => (fin(v) ? +v.toFixed(2) : null);
const r4 = (v) => (fin(v) ? +v.toFixed(4) : null);
const wrap90 = (a) => ((((a + 90) % 180) + 180) % 180) - 90;      // a line at a and a+180° is the same line
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const headTilt = (tracker) => { const s = tracker.latest; return s && s.face && fin(s.tilt) ? s.tilt : NaN; };

function txt(c, str, x, y, { size = 18, color = '#888', align = 'center' } = {}) {
  c.save(); c.font = `600 ${size}px system-ui, sans-serif`; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = color;
  String(str).split('\n').forEach((l, i) => c.fillText(l, x, y + i * size * 1.3)); c.restore();
}

// Interactive adjustment loop shared by the SVV and the alignment settings.
//   o.action(k, big)   k: left/right/up/down/rotL/rotR (keys, wheel, on-screen buttons)
//   o.pointer(phase, p, prev)  phase 'hover' (mouse without button) or 'drag'
//   o.paint()          draws a frame
//   o.btns             on-screen buttons for touch screens [{k, label}] ('ok' confirms)
// Resolves {ok:true[, missing]} | 'back' | 'abort'. Mouse click without dragging, Enter or Space confirm.
function adjust(stage, o) {
  return new Promise((resolve) => {
    const W = stage.W, H = stage.H, c = stage.ctx;
    const touch = matchMedia('(pointer: coarse)').matches;
    const R = Math.max(26, Math.min(40, W * 0.035));
    const B = touch ? o.btns.map((b, i) => ({ ...b, r: R, x: W / 2 + (i - (o.btns.length - 1) / 2) * R * 2.6, y: H - R - 18 })) : [];
    let done = false, raf = 0, hold = null, drag = null;
    const end = (v) => {
      if (done) return; done = true; cancelAnimationFrame(raf);
      removeEventListener('keydown', onKey, true);
      stage.el.removeEventListener('pointerdown', onDown); stage.el.removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp); stage.el.removeEventListener('wheel', onWheel);
      resolve(v);
    };
    const frame = () => {
      if (done) return;
      if (stage.aborted) return end('abort');
      const now = performance.now();
      if (hold && now - hold.t0 > 350 && now - hold.last > 60) { o.action(hold.k, false); hold.last = now; }
      o.paint();
      for (const b of B) {
        c.fillStyle = hold?.k === b.k ? '#333' : '#1b1b1b'; c.strokeStyle = '#3a3a3a'; c.lineWidth = 2;
        c.beginPath(); c.arc(b.x, b.y, b.r, 0, Math.PI * 2); c.fill(); c.stroke();
        txt(c, b.label, b.x, b.y, { size: R * 0.8, color: '#777' });
      }
      raf = requestAnimationFrame(frame);
    };
    const local = (e) => { const r = stage.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const onDown = (e) => {
      if (e.target.id === 'stageClose') return;
      const p = local(e), b = B.find(q => Math.hypot(p.x - q.x, p.y - q.y) <= q.r);
      if (b) { if (b.k === 'ok') return end({ ok: true }); o.action(b.k, false); hold = { k: b.k, t0: performance.now(), last: performance.now() }; return; }
      drag = { ...p, moved: 0, type: e.pointerType };
    };
    const onMove = (e) => {
      const p = local(e);
      if (drag) { drag.moved += Math.abs(p.x - drag.x) + Math.abs(p.y - drag.y); o.pointer?.('drag', p, drag); drag.x = p.x; drag.y = p.y; }
      else if (e.pointerType === 'mouse') o.pointer?.('hover', p);
    };
    const onUp = () => {
      if (hold) { hold = null; return; }
      if (drag) { const d = drag; drag = null; if (d.type === 'mouse' && d.moved < 5) end({ ok: true }); }
    };
    const onWheel = (e) => { e.preventDefault(); o.action(e.deltaY > 0 ? 'rotR' : 'rotL', false); };
    const onKey = (e) => {
      const k = e.key;
      const map = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', '[': 'rotL', ']': 'rotR' };
      if (map[k]) o.action(map[k], e.shiftKey);
      else if (k === 'Enter' || k === ' ') end({ ok: true });
      else if (k === 'Backspace') end('back');
      else if (k === 'x' || k === 'X') end({ ok: true, missing: true });
      else if (k === 'Escape') { stage.abort(); end('abort'); }
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    addEventListener('keydown', onKey, true);
    stage.el.addEventListener('pointerdown', onDown);
    stage.el.addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    stage.el.addEventListener('wheel', onWheel, { passive: false });
    frame();
  });
}

// ---------------------------------------------------------------- SVV settings
// A single luminous line in the dark, starting tilted (balanced clockwise / counter-clockwise, 8–22°); the subject
// rotates it until it looks vertical. Setting + = clockwise as seen by the subject (top of the line toward their right).
async function svvTrials(app, n, cond, label) {
  const { stage, tracker, geom } = app;
  const W = stage.W, H = stage.H, ppd = geom.pxPerDeg();
  const len = Math.min(H * 0.62, Math.max(140, 20 * ppd)), wid = Math.max(3, 0.12 * ppd);
  const starts = shuffle(Array.from({ length: n }, (_, i) => (i % 2 ? 1 : -1) * (8 + Math.random() * 14)));
  const out = [];
  for (let i = 0; i < n; i++) {
    await stage.run(0.7, () => stage.clear('#000'));              // blank between settings (no afterimage)
    if (stage.aborted) return 'abort';
    const st = { a: starts[i] }, tilts = [], t0 = performance.now();
    const r = await adjust(stage, {
      btns: [{ k: 'rotL', label: '⟲' }, { k: 'ok', label: '✓' }, { k: 'rotR', label: '⟳' }],
      action: (k, big) => { const d = big ? 2 : 0.5; if (k === 'left' || k === 'rotL') st.a -= d; else if (k === 'right' || k === 'rotR') st.a += d; },
      pointer: (ph, p, prev) => { if (ph === 'drag') st.a += (p.x - prev.x) * 0.15; },
      paint: () => {
        stage.clear('#000');
        const c = stage.ctx;
        c.save(); c.translate(W / 2, H / 2); c.rotate(st.a * Math.PI / 180);
        c.fillStyle = '#a8a8a8'; c.fillRect(-wid / 2, -len / 2, wid, len); c.restore();
        const ht = headTilt(tracker); if (fin(ht)) tilts.push(ht);
        txt(c, `${label} · ${i + 1}/${n}`, 14, H - 14, { size: 12, color: '#2a2a2a', align: 'left' });
      },
    });
    if (r === 'abort') return 'abort';
    if (r === 'back') { if (out.length) { out.pop(); i -= 2; } else i -= 1; continue; }
    out.push({ part: 'svv', cond, trial: out.length + 1, start: r2(starts[i]), setting: r2(wrap90(st.a)), rt: r2((performance.now() - t0) / 1000), headTilt: r2(median(tilts)) });
    beep(990, 0.04);
  }
  return out;
}

const SVV_COND = {
  both: ['both', 'Both eyes open'],
  R: ['R', 'RIGHT eye only – cover your LEFT eye'],
  L: ['L', 'LEFT eye only – cover your RIGHT eye'],
};

function baseResult(app, type, label, o) {
  const { stage, geom, tracker, model } = app;
  return { id: uid(), type, label, created: new Date().toISOString(), subject: app.subject(), W: stage.W, H: stage.H,
    geom: geom.snapshot(), calibrated: model.calibrated, mode: tracker.mode, fps: Math.round(tracker.fps),
    segments: [], samples: [], opts: o, noSamples: true, camera: tracker.mode === 'camera' };
}

export async function runSVV(app, o) {
  const { stage, tracker } = app;
  await stage.open({ bg: '#000000', sim: tracker.mode === 'sim' });
  const ok = await stage.waitStart(`<b>Subjective visual vertical</b><br>Make the room <b>as dark as possible</b> (no visible door frames or edges) and keep your <b>head upright</b> and still.<br>A single line appears, tilted. Turn it until it looks <b>exactly vertical</b> (straight up and down), then confirm.<br><small>Keys: ← → rotate (Shift = faster), Enter / Space = done, Backspace = redo the previous one. Mouse: drag sideways to rotate, click to confirm. Touch: ⟲ ⟳ buttons, ✓ to confirm.</small>`);
  if (!ok) { stage.close(); return null; }
  unlockAudio();
  const conds = o.eyes === 'each' ? ['both', 'R', 'L'] : ['both'];
  const trials = [];
  let aborted = false;
  for (const k of conds) {
    const [cond, label] = SVV_COND[k];
    if (k !== 'both') {
      stage.clear('#000');
      say(k === 'R' ? 'Cover your left eye' : 'Cover your right eye');
      const go = await stage.waitStart(`<b>${label}</b>`);
      if (!go) { aborted = true; break; }
    }
    const r = await svvTrials(app, o.n, cond, label);
    if (r === 'abort') { aborted = true; break; }
    trials.push(...r);
  }
  stage.close();
  if (!trials.length) return null;
  return { ...baseResult(app, 'svv', 'Subjective visual vertical (SVV)', o), trials, aborted };
}

// ---------------------------------------------------------------- ocular tilt reaction
// Step 1: habitual head posture and eye alignment (webcam). Step 2: cover test (webcam). The SVV comes from the separate
// SVV test (attached by the app). Step 3: with red-cyan glasses (red = LEFT eye, cyan = RIGHT eye)
// the subject lines up a cyan half-line (right eye) with a red half-line (left eye) so that they form one straight line:
// the vertical offset = vertical deviation (skew / hypertropia; + = right eye higher), the relative rotation =
// cyclodeviation (+ = excyclo). Done straight ahead, in right and left gaze and with the head tilted to each
// shoulder: the Parks–Bielschowsky three-step test.
const ALIGN = [
  { key: 'C', name: 'Straight ahead, head upright', gx: 0, tilt: 0 },
  { key: 'GR', name: 'Look to the RIGHT, head upright', gx: 1, tilt: 0 },
  { key: 'GL', name: 'Look to the LEFT, head upright', gx: -1, tilt: 0 },
  { key: 'TR', name: 'Head tilted to the RIGHT shoulder', gx: 0, tilt: 1 },
  { key: 'TL', name: 'Head tilted to the LEFT shoulder', gx: 0, tilt: -1 },
];

export async function runOTR(app, o) {
  const { stage, tracker, geom } = app;
  await stage.open({ bg: '#000000', sim: tracker.mode === 'sim' });
  const W = stage.W, H = stage.H, ppd = geom.pxPerDeg();
  const cam = tracker.mode !== 'off';
  const res = baseResult(app, 'otr', 'Head tilt, skew deviation & ocular tilt reaction', o);
  const trials = [];
  let aborted = false;
  const ok = await stage.waitStart(`<b>Head tilt, skew deviation &amp; ocular tilt reaction</b><br>Three steps (≈ 3 min): (1) natural head posture and eye alignment, (2) a <b>cover test</b> – you cover one eye, then the other, with your hand when asked, (3) lining up a red and a cyan line with <b>red-cyan glasses – RED lens over the LEFT eye</b> (keep the glasses ready).<br>Sit centred, ${Math.round(geom.distMm / 10)} cm from the screen, facing the camera, face evenly lit.<br><small>The vertical-line (SVV) result is taken from the separate <b>SVV test</b> – run it first for a complete assessment.</small>`);
  if (!ok) { stage.close(); return null; }
  unlockAudio();
  const BG = '#9a9a9a';                 // light background: lights the face for the camera steps
  const dot = (c) => { c.fillStyle = '#000'; c.beginPath(); c.arc(W / 2, H / 2, Math.max(6, 0.3 * ppd), 0, Math.PI * 2); c.fill(); c.fillStyle = BG; c.beginPath(); c.arc(W / 2, H / 2, 2, 0, Math.PI * 2); c.fill(); };
  // eye samples (eye-in-head, raw iris features) for the objective vertical alignment and the cover test
  const eye = { phases: [], samples: [] };
  let phase = null;
  const t0 = performance.now() / 1000;
  const off = cam ? tracker.on((s) => {
    if (!phase || !s.face) return;
    eye.samples.push({ t: +(s.t - t0).toFixed(3), ph: phase, b: s.blink ? 1 : 0, bR: r2(s.bR), bL: r2(s.bL), HR: r4(s.HR), HL: r4(s.HL), VR: r4(s.VR), VL: r4(s.VL), tilt: r2(s.tilt) });
  }) : () => {};
  const runPhase = async (name, dur, draw, cue) => {
    phase = name; eye.phases.push({ name, t0: performance.now() / 1000 - t0, dur });
    if (cue) say(cue);
    const r = await stage.run(dur, (t) => { stage.clear(BG); dot(stage.ctx); draw?.(t); });
    eye.phases[eye.phases.length - 1].t1 = performance.now() / 1000 - t0;
    phase = null;
    return r.aborted;
  };

  // step 1: habitual head posture + eye alignment while fixating
  if (cam && o.posture > 0) {
    const tilts = [];
    aborted = await runPhase('posture', o.posture, (t) => {
      txt(stage.ctx, 'Step 1 – sit naturally and look at the dot.\nDo not straighten or correct your head.', W / 2, H * 0.28, { size: 20, color: '#222' });
      txt(stage.ctx, `${Math.ceil(o.posture - t)} s`, W / 2, H * 0.7, { size: 16, color: '#444' });
      if (t > 1) { const ht = headTilt(tracker); if (fin(ht)) tilts.push(ht); }
    });
    if (!aborted) trials.push({ part: 'posture', cond: 'natural', headTilt: r2(median(tilts)), n: tilts.length, sd: r2(sd(tilts)) });
  }

  // step 2: cover test – the eye that stays uncovered must take up fixation; a vertical refixation movement of that
  // eye means it was higher / lower than the other (hypertropia / skew), a horizontal one eso / exo
  if (cam && o.cover && !aborted) {
    stage.clear(BG);
    const go = await stage.waitStart('<b>Step 2 – cover test</b><br>Keep looking at the dot all the time. When asked, <b>cover one eye with the palm of your hand</b> (do not press on the eye, do not move your head), then uncover it. The camera watches the other eye.');
    if (!go) aborted = true;
    const P = [
      ['base', 3, null, 'Keep looking at the dot'],
      ['coverL', 4, 'Cover your LEFT eye with your hand', 'Cover your left eye'],
      ['open1', 3, 'Uncover – look at the dot', 'Uncover'],
      ['coverR', 4, 'Cover your RIGHT eye with your hand', 'Cover your right eye'],
      ['open2', 3, 'Uncover – look at the dot', 'Uncover'],
    ];
    for (const [name, dur, label, cue] of aborted ? [] : P) {
      aborted = await runPhase(name, dur, (t) => label && txt(stage.ctx, label, W / 2, H * 0.28, { size: 26, color: '#111' }), cue);
      if (aborted) break;
    }
  }
  off();
  res.eye = eye;

  // step 3: dissociated alignment in 5 conditions
  if (!aborted && o.align) {
    stage.clear('#000');
    const go = await stage.waitStart(`<b>Step 3 – put on the red-cyan glasses (RED over the LEFT eye)</b><br>You will see a <b style="color:#ff5050">red</b> line on the left and a <b style="color:#00e5e5">cyan</b> line on the right. Move and turn the cyan line until the two look like <b>one straight, continuous line</b>, then confirm.<br><small>Keys: ↑ ↓ move, ← → turn (Shift = bigger steps), Enter = done, X = cannot see both · mouse: move up/down, wheel turns, click = done · touch: buttons.</small>`);
    if (!go) aborted = true;
    for (const C of aborted ? [] : ALIGN) {
      const gx = C.gx ? place(geom, W, H, C.gx * o.ecc, 0, 0.18) : { x: W / 2, dx: 0 };
      let frame = 0;
      if (C.tilt) {
        say(C.tilt > 0 ? 'Tilt your head towards your right shoulder and keep it there' : 'Tilt your head towards your left shoulder and keep it there');
        const tilts = [];
        const r = await stage.run(cam ? 4 : 2.5, (t) => {
          stage.clear('#000');
          const ht = headTilt(tracker);
          if (t > 2 && fin(ht)) tilts.push(ht);
          txt(stage.ctx, `${C.tilt > 0 ? 'Tilt your head to your RIGHT shoulder' : 'Tilt your head to your LEFT shoulder'} (about 30°)\nand keep it there`, W / 2, H * 0.4, { size: 26, color: '#bbb' });
          if (fin(ht)) txt(stage.ctx, `head tilt ${Math.abs(ht).toFixed(0)}° ${ht > 0.5 ? 'right' : ht < -0.5 ? 'left' : ''}`, W / 2, H * 0.6, { size: 18, color: Math.sign(ht) === C.tilt && Math.abs(ht) > 15 ? '#5c5' : '#c90' });
        });
        if (r.aborted) { aborted = true; break; }
        // lines follow the head's horizontal axis (so horizontal deviations do not leak into the vertical reading)
        frame = fin(median(tilts)) && Math.sign(median(tilts)) === C.tilt ? median(tilts) : C.tilt * 25;
      } else if (trials.some(t => t.part === 'align' && t.cond.startsWith('T'))) say('Head upright again');
      if (C.gx) say(C.gx > 0 ? 'Look to the right' : 'Look to the left');
      const r = await alignOne(C, gx.x, frame);
      if (r === 'abort') { aborted = true; break; }
      trials.push(r);
      beep(990, 0.04);
    }
  }
  stage.close();
  if (!trials.length && !res.eye?.samples.length) return null;
  return { ...res, trials, aborted };

  function alignOne(C, x0, frame) {
    const y0 = H / 2, gap = Math.max(10, 0.8 * ppd), L = Math.min(W * 0.2, Math.max(80, 6 * ppd)), th = Math.max(3, 0.12 * ppd);
    const fr = frame * Math.PI / 180, cosF = Math.cos(fr), sinF = Math.sin(fr);
    const sgn = () => (Math.random() < 0.5 ? -1 : 1);
    const st = { off: sgn() * (1.5 + Math.random() * 2) * ppd, rot: sgn() * (3 + Math.random() * 4) };
    const tilts = [], t0 = performance.now();
    return adjust(stage, {
      btns: [{ k: 'up', label: '▲' }, { k: 'down', label: '▼' }, { k: 'ok', label: '✓' }, { k: 'rotL', label: '⟲' }, { k: 'rotR', label: '⟳' }],
      action: (k, big) => {
        const dm = (big ? 1 : 0.2) * ppd, dr = big ? 2 : 0.5;
        if (k === 'up') st.off -= dm; else if (k === 'down') st.off += dm;
        else if (k === 'left' || k === 'rotL') st.rot -= dr; else if (k === 'right' || k === 'rotR') st.rot += dr;
      },
      pointer: (ph, p, prev) => {
        if (ph === 'hover') st.off = -(p.x - x0) * sinF + (p.y - y0) * cosF;
        else if (ph === 'drag') st.off += -(p.x - prev.x) * sinF + (p.y - prev.y) * cosF;
      },
      paint: () => {
        stage.clear('#000');
        const c = stage.ctx;
        c.save(); c.translate(x0, y0); c.rotate(fr);
        c.fillStyle = '#ff0000'; c.fillRect(-gap / 2 - L, -th / 2, L, th);
        c.translate(gap / 2, st.off); c.rotate(st.rot * Math.PI / 180);
        c.fillStyle = '#00ffff'; c.fillRect(0, -th / 2, L, th);
        c.restore();
        const ht = headTilt(tracker); if (fin(ht)) tilts.push(ht);
        txt(c, C.name, W / 2, 34, { size: 18, color: '#666' });
      },
    }).then((r) => {
      if (r === 'abort') return 'abort';
      if (r === 'back') return alignOne(C, x0, frame);
      return { part: 'align', cond: C.key, name: C.name, gaze: r2(C.gx ? geom.degX(x0, W) : 0), frame: r2(frame),
        // perpendicular offset (head frame), + = cyan below red; vertical deviation + = right eye higher
        offDeg: r.missing ? null : r2(st.off / ppd), vdev: r.missing ? null : r2(-st.off / ppd), cyclo: r.missing ? null : r2(st.rot),
        missing: !!r.missing, headTilt: r2(median(tilts)), rt: r2((performance.now() - t0) / 1000) };
    });
  }
}

function sd(a) { const f = a.filter(fin); if (f.length < 2) return NaN; const m = f.reduce((s, x) => s + x, 0) / f.length; return Math.sqrt(f.reduce((s, x) => s + (x - m) ** 2, 0) / (f.length - 1)); }
