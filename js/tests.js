// Stimulus definitions and the generic recording runner.
import { median } from './gaze.js';

const uid = () => Math.random().toString(36).slice(2, 9);

function targetSize(geom) { return Math.max(10, Math.min(28, 0.6 * geom.pxPerDeg())); }

// Clamp a target given in degrees to the visible screen; returns px and the actual degrees.
function place(geom, W, H, dx, dy, marginFrac = 0.04) {
  const mx = W * marginFrac + 12, my = H * marginFrac + 12;
  const x = Math.min(W - mx, Math.max(mx, geom.pxX(dx, W)));
  const y = Math.min(H - my, Math.max(my, geom.pxY(dy, H)));
  return { x, y, dx: geom.degX(x, W), dy: geom.degY(y, H) };
}

// ---------------------------------------------------------------- test builders
export function buildFixation(geom, W, H, o) {
  const segs = [];
  const ecc = o.ecc;
  const map = {
    centre: [0, 0, 'Centre'], centre2: [0, 0, 'Centre (after eccentric)'], left: [-ecc, 0, 'Left gaze'], right: [ecc, 0, 'Right gaze'],
    up: [0, -ecc, 'Up gaze'], down: [0, ecc, 'Down gaze'],
  };
  const order = ['centre', 'left', 'right', 'up', 'down', 'centre2', 'blank'].filter(p => o.positions.includes(p));
  const sz = targetSize(geom);
  for (const p of order) {
    if (p === 'blank') {
      segs.push({ name: 'Blank screen (no fixation target)', kind: 'fix', dur: o.dur, meta: { pos: 'blank', tdeg: null },
        draw: () => {}, target: () => null });
      continue;
    }
    const [dx, dy, name] = map[p];
    const t = place(geom, W, H, dx, dy);
    segs.push({ name, kind: 'fix', dur: o.dur, meta: { pos: p, tdeg: { x: t.dx, y: t.dy } },
      draw: (st) => st.target(t.x, t.y, sz), target: () => t });
  }
  return { type: 'fixation', label: 'Fixation & gaze holding', segs,
    intro: 'Look at the centre of the dot and keep your eyes on it.<br>The dot will move to different positions – follow it and hold your gaze steady. Keep your head still.' };
}

export function buildPursuit(geom, W, H, o) {
  const segs = [];
  const sz = targetSize(geom);
  const axes = o.axis === 'hv' ? ['h', 'v'] : [o.axis];
  const lead = 1.0;
  for (const ax of axes) for (const f of o.freqs) {
    const lim = ax === 'h' ? geom.degX(W * 0.94, W) : geom.degY(H * 0.92, H);
    const amp = Math.min(o.amp, Math.abs(lim));
    const pos = (t) => {
      const a = t < lead ? 0 : amp * Math.sin(2 * Math.PI * f * (t - lead));
      return ax === 'h' ? { x: geom.pxX(a, W), y: H / 2, dx: a, dy: 0 } : { x: W / 2, y: geom.pxY(a, H), dx: 0, dy: a };
    };
    segs.push({ name: `${ax === 'h' ? 'Horizontal' : 'Vertical'} pursuit ${f} Hz, ±${amp.toFixed(1)}°`, kind: 'pursuit',
      dur: lead + o.cycles / f, meta: { axis: ax, freq: f, amp, lead },
      draw: (st, t) => { const p = pos(t); st.target(p.x, p.y, sz); }, target: pos });
  }
  return { type: 'pursuit', label: 'Smooth pursuit', segs,
    intro: 'Follow the dot smoothly with your eyes only – do not move your head.' };
}

export function buildSaccade(geom, W, H, o) {
  const sz = targetSize(geom);
  const axes = o.axis === 'hv' ? ['h', 'v'] : [o.axis];
  const timeline = []; // {t, x,y px, dx,dy deg, visible}
  const events = [];
  let t = 0;
  const centre = place(geom, W, H, 0, 0);
  for (let i = 0; i < o.n; i++) {
    const ax = axes[i % axes.length];
    const amp = o.amps[Math.floor(Math.random() * o.amps.length)];
    const sgn = Math.random() < 0.5 ? -1 : 1;
    const p = ax === 'h' ? place(geom, W, H, sgn * amp, 0) : place(geom, W, H, 0, sgn * Math.min(amp, 15));
    const hold = 1.0 + Math.random() * 0.8;
    timeline.push({ t, ...centre, visible: true });
    t += hold;
    if (o.gap) { timeline.push({ t: t - 0.2, ...centre, visible: false }); }
    timeline.push({ t, ...p, visible: true });
    events.push({ t, type: 'jump', from: { x: centre.dx, y: centre.dy }, to: { x: p.dx, y: p.dy }, axis: ax, dir: 'out' });
    t += 1.2;
    events.push({ t, type: 'jump', from: { x: p.dx, y: p.dy }, to: { x: centre.dx, y: centre.dy }, axis: ax, dir: 'back' });
  }
  timeline.push({ t, ...centre, visible: true });
  const dur = t + 1.0;
  const at = (tt) => { let cur = timeline[0]; for (const k of timeline) { if (k.t <= tt) cur = k; else break; } return cur; };
  const seg = { name: `Saccades (${o.n} trials, ${o.amps.join('/')}°${o.gap ? ', gap' : ''})`, kind: 'saccade', dur,
    meta: { events, amps: o.amps, gap: o.gap },
    draw: (st, tt) => { const k = at(tt); if (k.visible) st.target(k.x, k.y, sz); },
    target: (tt) => { const k = at(tt); return k; } };
  return { type: 'saccade', label: 'Saccades', segs: [seg],
    intro: 'When the dot jumps, look at it <b>as quickly and accurately as possible</b>.<br>Keep your head still.' };
}

export function buildOKN(geom, W, H, o) {
  const segs = [];
  const ppd = geom.pxPerDeg();
  const period = o.period * ppd, speed = o.speed * ppd;
  const dirs = ['L', 'R'].concat(o.vert ? ['U', 'D'] : []);
  const names = { L: 'leftward', R: 'rightward', U: 'upward', D: 'downward' };
  const sz = targetSize(geom);
  for (const d of dirs) {
    segs.push({ name: 'Rest', kind: 'rest', dur: 2.5, meta: {}, draw: (st) => st.target(W / 2, H / 2, sz), target: () => ({ x: W / 2, y: H / 2, dx: 0, dy: 0 }) });
    const horiz = d === 'L' || d === 'R';
    const sgn = d === 'R' || d === 'D' ? 1 : -1;
    segs.push({ name: `OKN stripes moving ${names[d]} ${o.speed}°/s`, kind: 'okn', dur: o.dur,
      meta: { dir: d, speed: o.speed, period: o.period, horiz, sgn },
      draw: (st, t) => {
        const c = st.ctx; c.fillStyle = '#f2f2f2'; c.fillRect(0, 0, W, H);
        c.fillStyle = '#111';
        const off = ((sgn * speed * t) % period + period) % period;
        const len = horiz ? W : H;
        for (let p = -period + off; p < len + period; p += period) {
          if (horiz) c.fillRect(p, 0, period / 2, H); else c.fillRect(0, p, W, period / 2);
        }
      },
      target: () => null });
  }
  return { type: 'okn', label: 'Optokinetic nystagmus', segs,
    intro: 'Stripes will move across the screen. <b>Look at the stripes as they pass</b> (look at the centre of the screen, let your eyes follow naturally). Keep your head still.' };
}

// ---------------------------------------------------------------- runner
export async function runTest(app, def, { keepOpen = false, alreadyOpen = false } = {}) {
  const { stage, tracker, geom, model, settings } = app;
  if (!alreadyOpen) await stage.open({ bg: settings.bg, sim: tracker.mode === 'sim' });
  const W = stage.W, H = stage.H;
  const go = await stage.waitStart(`<b>${def.label}</b><br>${def.intro}`);
  if (!go) { stage.close(); return null; }

  if (settings.drift) await driftCorrect(app);

  const res = {
    id: uid(), type: def.type, label: def.label, created: new Date().toISOString(),
    subject: app.subject(), W, H, geom: geom.snapshot(), calibrated: model.calibrated,
    fps: Math.round(tracker.fps), mode: tracker.mode,
    segments: [], samples: [], aborted: false,
  };
  let rec = null, chunks = [];
  if (settings.recordEye && tracker.stream && window.MediaRecorder) {
    try {
      rec = new MediaRecorder(tracker.stream, { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm' });
      rec.ondataavailable = e => e.data.size && chunks.push(e.data);
      rec.start(1000);
    } catch (e) { console.warn(e); rec = null; }
  }

  const t0 = performance.now() / 1000;
  let cur = null, curStart = 0, segIdx = -1;
  const off = tracker.on(s => {
    if (!cur || cur.kind === 'rest') return;
    const tRel = s.t - curStart;
    const g = app.gazeOf(s, W, H);
    const tg = cur.target(Math.max(0, tRel));
    res.samples.push({
      t: +(s.t - t0).toFixed(4), seg: segIdx, face: s.face ? 1 : 0, blink: s.blink ? 1 : 0,
      H: s.H, V: s.V, HR: s.HR, HL: s.HL, VR: s.VR, VL: s.VL,
      gx: g?.x, gy: g?.y, gxR: g?.xR, gyR: g?.yR, gxL: g?.xL, gyL: g?.yL,
      tx: tg ? tg.x : null, ty: tg ? tg.y : null,
      yaw: s.yaw, pitch: s.pitch,
    });
  });

  for (let i = 0; i < def.segs.length; i++) {
    const sg = def.segs[i];
    cur = sg; segIdx = res.segments.length;
    curStart = performance.now() / 1000;
    const metaSeg = { name: sg.name, kind: sg.kind, t0: curStart - t0, t1: null, meta: sg.meta };
    if (sg.kind !== 'rest') res.segments.push(metaSeg); else segIdx = -1;
    const r = await stage.run(sg.dur, (t) => {
      stage.clear();
      sg.draw(stage, t);
      if (settings.showGaze && tracker.latest) app.moveStageGaze(tracker.latest, W, H);
    });
    metaSeg.t1 = performance.now() / 1000 - t0;
    if (r.aborted) { res.aborted = true; break; }
  }
  off();
  cur = null;
  if (rec) {
    await new Promise(r => { rec.onstop = r; rec.stop(); });
    res.eyeVideoBlob = new Blob(chunks, { type: 'video/webm' });
  }
  // for saccade test: shift event times to test time base
  for (const sg of res.segments) if (sg.meta?.events) sg.meta.events = sg.meta.events.map(e => ({ ...e, t: e.t + sg.t0 }));
  if (!keepOpen || res.aborted) stage.close();
  return res;
}

async function driftCorrect(app) {
  const { stage, tracker, model } = app;
  const W = stage.W, H = stage.H, cx = W / 2, cy = H / 2;
  const xs = [], ys = [], raw = [];
  const t0 = performance.now() / 1000;
  const off = tracker.on(s => {
    if (!s.valid || s.t - t0 < 0.6) return;
    raw.push(s);
    if (model.calibrated) { const g = model.predict(s); xs.push(g.x); ys.push(g.y); }
  });
  await stage.run(1.6, () => { stage.clear(); stage.target(cx, cy, targetSize(app.geom) * 1.2); });
  off();
  if (raw.length < 5) return;
  if (!model.calibrated) {
    // uncalibrated: define straight-ahead as the raw iris position while looking at the centre
    const z = {};
    for (const k of ['H', 'V', 'HR', 'HL', 'VR', 'VL']) z[k] = median(raw.map(s => s[k]));
    app.rawZero = z;
    return;
  }
  const dx = median(xs) - cx, dy = median(ys) - cy;
  if (Math.hypot(dx, dy) < Math.min(W, H) * 0.2) { model.offset.x += dx; model.offset.y += dy; }
  else app.toast('Drift correction skipped: gaze offset too large – consider re-calibrating.');
}

// ---------------------------------------------------------------- offline video analysis
export async function analyseVideoFile(app, file, label, rate, onProgress) {
  const { tracker } = app;
  await tracker.loadModel(onProgress);
  const v = document.getElementById('vidEl');
  v.hidden = false;
  v.src = URL.createObjectURL(file);
  v.muted = true;
  await new Promise((r, j) => { v.onloadedmetadata = r; v.onerror = () => j(new Error('Cannot decode this video format in the browser (try MP4/H.264 or WebM).')); });
  const res = {
    id: uid(), type: 'video', label: `Video: ${label || file.name}`, created: new Date().toISOString(),
    subject: app.subject(), W: v.videoWidth, H: v.videoHeight, geom: null, calibrated: false, mode: 'video',
    segments: [{ name: label || file.name, kind: 'fix', t0: 0, t1: v.duration, meta: { pos: 'video', tdeg: null } }],
    samples: [], fileName: file.name,
  };
  const wasPaused = tracker.paused;
  tracker.paused = true;
  v.playbackRate = rate;
  let lastT = -1;
  const handle = (mediaTime) => {
    if (mediaTime <= lastT) return;
    lastT = mediaTime;
    const s = tracker.detect(v, mediaTime);
    if (s) res.samples.push({ t: +mediaTime.toFixed(4), seg: 0, face: s.face ? 1 : 0, blink: s.blink ? 1 : 0,
      H: s.H, V: s.V, HR: s.HR, HL: s.HL, VR: s.VR, VL: s.VL });
    onProgress(`Analysing… ${(100 * mediaTime / v.duration).toFixed(0)}%  (${res.samples.length} frames)`);
  };
  await new Promise((resolve) => {
    v.onended = resolve;
    if (v.requestVideoFrameCallback) {
      const cb = (now, meta) => { handle(meta.mediaTime); if (!v.ended) v.requestVideoFrameCallback(cb); };
      v.requestVideoFrameCallback(cb);
    } else {
      const loop = () => { if (v.ended) return; handle(v.currentTime); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    v.play().catch(resolve);
  });
  tracker.paused = wasPaused;
  const dts = res.samples.slice(1).map((s, i) => s.t - res.samples[i].t).filter(d => d > 0);
  res.fps = Math.round(1 / median(dts));
  onProgress(`Done: ${res.samples.length} frames analysed (≈${res.fps} fps).`);
  return res;
}
