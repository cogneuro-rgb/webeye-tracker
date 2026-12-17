// Clinical eye-examination modules: stimulus builders (run by runTest) and the interactive red-cyan diplopia chart.
import { targetSize, place, uid } from './tests.js';
import { say, beep, unlockAudio } from './audio.js';
import { GAZE9 } from './analysis2.js';

const ORDER9 = ['C', 'R', 'UR', 'U', 'UL', 'L', 'DL', 'D', 'DR'];

export function text(st, str, x, y, { size = 28, color = null, align = 'center', alpha = 1 } = {}) {
  const c = st.ctx;
  c.save();
  c.globalAlpha = alpha;
  c.font = `600 ${size}px system-ui, sans-serif`;
  c.textAlign = align; c.textBaseline = 'middle';
  c.fillStyle = color || (st.isDark() ? '#eee' : '#111');
  for (const [i, line] of String(str).split('\n').entries()) c.fillText(line, x, y + i * size * 1.3);
  c.restore();
}

// ---------------------------------------------------------------- 1. nine diagnostic positions of gaze
const SAY9 = { C: 'Look straight into the camera', R: 'Look to your right', UR: 'Look up and to your right', U: 'Look up', UL: 'Look up and to your left',
  L: 'Look to your left', DL: 'Look down and to your left', D: 'Look down', DR: 'Look down and to your right' };
function arrow(c, x0, y0, x1, y1, w, col) {
  const a = Math.atan2(y1 - y0, x1 - x0), hl = w * 3.2;
  c.save(); c.strokeStyle = col; c.fillStyle = col; c.lineWidth = w; c.lineCap = 'round';
  c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1 - Math.cos(a) * hl * 0.8, y1 - Math.sin(a) * hl * 0.8); c.stroke();
  c.beginPath(); c.moveTo(x1, y1); c.lineTo(x1 - hl * Math.cos(a - 0.45), y1 - hl * Math.sin(a - 0.45)); c.lineTo(x1 - hl * Math.cos(a + 0.45), y1 - hl * Math.sin(a + 0.45)); c.closePath(); c.fill();
  c.restore();
}
function cameraIcon(c, x, y, s, col) {
  c.save(); c.fillStyle = col; c.strokeStyle = col; c.lineWidth = 2;
  c.beginPath(); c.roundRect ? c.roundRect(x - s, y - s * 0.6, s * 2, s * 1.2, s * 0.25) : c.rect(x - s, y - s * 0.6, s * 2, s * 1.2); c.fill();
  c.fillStyle = '#222'; c.beginPath(); c.arc(x, y, s * 0.42, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#6cf'; c.beginPath(); c.arc(x, y, s * 0.2, 0, Math.PI * 2); c.fill();
  c.restore();
}

export function buildGaze9(geom, W, H, o) {
  if (o.mode === 'camera') return buildGaze9Camera(geom, W, H, o);
  const sz = targetSize(geom);
  const segs = ORDER9.map((key) => {
    const p = GAZE9[key];
    const t = place(geom, W, H, p.sx * o.ecc, p.sy * o.ecc);
    return {
      name: p.name, kind: 'gaze9', dur: o.dur, meta: { pos: key, tdeg: { x: t.dx, y: t.dy } },
      photo: o.photos ? { key, from: Math.min(1.2, o.dur * 0.4) } : null,
      draw: (st) => st.target(t.x, t.y, sz * 1.15), target: () => t,
    };
  });
  return { type: 'gaze9', label: 'Nine positions of gaze', segs, opts: o,
    intro: 'Follow the dot with your <b>eyes only</b> – keep your head still and facing the screen.<br>It stops at the centre and 8 positions (right, up-right, up, …). Keep your eyes wide open.' };
}

// Camera-referenced version: no moving target. Text, a large arrow from the camera position and a spoken cue tell the
// subject where to look (as far as comfortable, head still); the camera is the primary-position reference.
function buildGaze9Camera(geom, W, H, o) {
  const camX = W / 2, camY = Math.max(26, H * 0.04);     // webcams usually sit at the top centre of the screen
  const settle = 1.4;
  const segs = [];
  ORDER9.forEach((key, i) => {
    const p = GAZE9[key];
    const drawIt = (st, t, dur, ready) => {
      const c = st.ctx, fg = st.isDark() ? '#fff' : '#111';
      cameraIcon(c, camX, camY, 16, fg);
      if (key === 'C') {
        arrow(c, W / 2, H * 0.5, camX, camY + 30, 8, '#e0402a');
        text(st, 'Look straight into the CAMERA', W / 2, H * 0.62, { size: 40 });
      } else {
        const L = Math.min(W, H) * 0.36, n = Math.hypot(p.sx, p.sy);
        const x0 = W / 2, y0 = H * 0.5;
        arrow(c, x0, y0, x0 + p.sx / n * L, y0 + p.sy / n * L, 12, '#e0402a');
        const words = { R: 'RIGHT', UR: 'UP and RIGHT', U: 'UP', UL: 'UP and LEFT', L: 'LEFT', DL: 'DOWN and LEFT', D: 'DOWN', DR: 'DOWN and RIGHT' }[key];
        text(st, `Look ${words}`, W / 2 - p.sx * W * 0.18, H * 0.5 - (p.sy || 1) * H * 0.2 + (p.sy ? 0 : H * 0.05), { size: 40 });
        text(st, 'as far as you comfortably can – keep your head still', W / 2, H - 70, { size: 20, alpha: 0.7 });
      }
      text(st, `${i + 1} / 9 · ${ready ? 'hold' : 'move your eyes'} · ${Math.max(0, Math.ceil(dur - t))} s`, W / 2, H - 34, { size: 16, alpha: 0.5 });
    };
    segs.push({
      name: p.name, kind: 'gaze9', dur: o.dur, meta: { pos: key, tdeg: null, settle, ref: 'camera' },
      photo: o.photos ? { key, from: settle } : null,
      onStart: () => { if (o.voice) say(SAY9[key]); else beep(key === 'C' ? 660 : 880, 0.12); },
      draw: (st, t) => drawIt(st, t, o.dur, t >= settle), target: () => null,
    });
  });
  return { type: 'gaze9', label: 'Nine positions of gaze (camera-referenced)', segs, opts: o, noDrift: true,
    intro: `No moving dot in this version: the <b>camera</b> is the reference.<br>Each position starts with an arrow, written instructions${o.voice ? ' and a spoken cue' : ' and a beep'}: look straight into the camera, then right, up-right, up, … – <b>as far as you comfortably can, with your eyes only</b> – and hold until the next cue (${o.dur} s each).<br>Keep your head still and facing the camera; keep the eyes wide open.` };
}

// ---------------------------------------------------------------- 2. pupillary light reflex
// Live view of both eyes with the detected pupil drawn on it, so the examiner can fix the lighting before the test.
// Resolves when Space / Enter / a tap is pressed (or the stage is closed).
export function pupilCheckSeg(bgCol, { title = 'Pupil check', minRate = 0.5 } = {}) {
  return { name: title, kind: 'rest', dur: 0, meta: {}, target: () => null,
    exec: ({ app, stage, W, H }) => new Promise((resolve) => {
      const trk = app.tracker, hist = [];
      const off = trk.on((s) => {
        hist.push({ t: s.t, ok: s.face && !s.blink, R: Number.isFinite(s.pR), L: Number.isFinite(s.pL), pR: s.pR, pL: s.pL });
        while (hist.length && hist[0].t < s.t - 2) hist.shift();
      });
      const rate = (e) => { const h = hist.filter(x => x.ok); return h.length >= 5 ? h.filter(x => x[e]).length / h.length : NaN; };
      let done = false;
      const finish = () => {
        if (done) return; done = true;
        off(); removeEventListener('keydown', onKey, true); stage.el.removeEventListener('pointerup', onUp);
        const rR = rate('R'), rL = rate('L');
        app.pupilCheck = { R: rR, L: rL, t: Date.now() };
        resolve({ aborted: stage.aborted });
      };
      const onKey = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(); } };
      const onUp = (e) => { if (e.target.id !== 'stageClose') finish(); };
      addEventListener('keydown', onKey, true);
      setTimeout(() => stage.el.addEventListener('pointerup', onUp), 400);
      const c = stage.ctx;
      const box = Math.min(W * 0.34, H * 0.42);
      const loop = () => {
        if (done) return;
        if (stage.aborted) return finish();
        stage.clear(bgCol);
        const s = trk.latest;
        const lm = s?._lm, v = trk.video;
        const rR = rate('R'), rL = rate('L');
        ['R', 'L'].forEach((e, k) => {
          const x0 = W / 2 + (k ? 0.08 * box : -1.08 * box), y0 = H * 0.2;
          c.fillStyle = '#000'; c.fillRect(x0, y0, box, box);
          if (lm && v && v.videoWidth && trk.mode === 'camera') {
            // iris centres 468 / 473; the subject's right eye is on the image LEFT unless the camera image is mirrored
            const ir = [468, 473].map(i => ({ x: lm[i].x * v.videoWidth, y: lm[i].y * v.videoHeight, i }));
            ir.sort((a, b) => a.x - b.x);
            const eye = (e === 'R') !== !!trk.mirrored ? ir[0] : ir[1];
            const ring = eye.i === 468 ? [469, 471] : [474, 476];
            const rad = Math.hypot((lm[ring[0]].x - lm[ring[1]].x) * v.videoWidth, (lm[ring[0]].y - lm[ring[1]].y) * v.videoHeight) / 2;
            const side = rad * 5, sc = box / side;
            c.save(); c.beginPath(); c.rect(x0, y0, box, box); c.clip();
            if (trk.mirrored) { c.translate(x0 + box, y0); c.scale(-1, 1); } else c.translate(x0, y0);
            c.drawImage(v, eye.x - side / 2, eye.y - side / 2, side, side, 0, 0, box, box);
            c.restore();
            const cx = x0 + box / 2, cy = y0 + box / 2;
            c.lineWidth = 2; c.strokeStyle = 'rgba(0,220,255,.8)'; c.beginPath(); c.arc(cx, cy, rad * sc, 0, Math.PI * 2); c.stroke();
            const p = s['p' + e];
            if (Number.isFinite(p)) { c.strokeStyle = '#3f3'; c.beginPath(); c.arc(cx, cy, p * rad * sc, 0, Math.PI * 2); c.stroke(); }
          } else {
            text(stage, trk.mode === 'sim' ? '(simulation)' : 'face not found', x0 + box / 2, y0 + box / 2, { size: 16, color: '#aaa' });
          }
          const r = e === 'R' ? rR : rL;
          const good = r >= 0.8, okish = r >= minRate;
          const col = !Number.isFinite(r) ? '#aaa' : good ? '#3f3' : okish ? '#fc3' : '#f55';
          text(stage, `${e === 'R' ? 'Right' : 'Left'} eye: ${Number.isFinite(r) ? (good ? '✓ pupil tracked' : okish ? '~ pupil tracked part of the time' : '✗ pupil NOT tracked') : '…'}${Number.isFinite(r) ? ` (${Math.round(r * 100)}%)` : ''}`,
            x0 + box / 2, y0 + box + 24, { size: 17, color: col });
        });
        const worst = Math.min(Number.isFinite(rR) ? rR : 0, Number.isFinite(rL) ? rL : 0);
        text(stage, 'Pupil check – green ring = detected pupil, blue ring = iris', W / 2, H * 0.08, { size: 20, color: '#ddd' });
        // live pupil sizes (≈ mm, 11.7-mm iris) and the difference measured in the same frames
        const both = hist.filter(x => x.ok && Number.isFinite(x.pR) && Number.isFinite(x.pL));
        if (both.length >= 10) {
          const med = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
          const mR = med(both.map(x => x.pR)) * 11.7, mL = med(both.map(x => x.pL)) * 11.7, d = med(both.map(x => (x.pR - x.pL) * 11.7));
          text(stage, `Right ≈ ${mR.toFixed(1)} mm · Left ≈ ${mL.toFixed(1)} mm · difference ${d >= 0 ? '+' : ''}${d.toFixed(1)} mm${Math.abs(d) >= 0.4 ? ` (${d > 0 ? 'right' : 'left'} larger)` : ''}`, W / 2, H * 0.14, { size: 17, color: Math.abs(d) >= 0.4 ? '#fc3' : '#aaa' });
        }
        if (hist.length > 20 && worst < minRate)
          text(stage, '⚠ The pupil cannot be tracked reliably.\nTry: a lamp in front of the face (not behind), move closer (30–40 cm), remove glasses, open the eyes wide.\nDark-brown irises often cannot be measured with a normal webcam – an infrared (night-vision) camera works best.',
            W / 2, y0Txt(), { size: 16, color: '#f77' });
        text(stage, 'Press Space / tap to continue' + (worst < minRate ? ' anyway' : ''), W / 2, H - 40, { size: 18, color: '#ccc' });
        requestAnimationFrame(loop);
      };
      const y0Txt = () => H * 0.2 + box + 70;
      loop();
    }) };
}

const PLR_BG = { black: ['#000000', 0], dim: ['#1c1c1c', 0.06], grey: ['#3a3a3a', 0.15] };
export function buildPLR(geom, W, H, o) {
  const sz = Math.max(6, targetSize(geom) * 0.5);
  const [bgCol, bgLum] = PLR_BG[o.bg] || PLR_BG.dim;
  let trk = null;
  const grab = (app) => { trk = app.tracker; };
  const dot = (st, col) => { const c = st.ctx; c.fillStyle = col; c.beginPath(); c.arc(W / 2, H / 2, sz / 2, 0, Math.PI * 2); c.fill(); };
  // live flag in a corner: is the pupil being tracked right now? (rolling 2-s window)
  const win = [];
  const flag = (st, onWhite) => {
    const s = trk?.latest; if (!s) return;
    win.push({ t: s.t, ok: s.face && !s.blink, R: Number.isFinite(s.pR), L: Number.isFinite(s.pL) });
    while (win.length && win[0].t < s.t - 2) win.shift();
    const h = win.filter(x => x.ok); if (h.length < 5) return;
    const r = (e) => h.filter(x => x[e]).length / h.length;
    const bad = ['R', 'L'].filter(e => r(e) < 0.4);
    if (bad.length) text(st, `⚠ pupil not tracked: ${bad.map(e => (e === 'R' ? 'right' : 'left')).join(' + ')} eye`, 16, H - 18, { size: 13, align: 'left', color: onWhite ? '#b00' : '#f66', alpha: 0.8 });
  };
  const segs = [];
  if (o.check) segs.push(pupilCheckSeg(bgCol));
  segs.push({ name: 'Dark adaptation', kind: 'plr', dur: o.adapt, meta: { phase: 'adapt' }, onStart: grab,
    draw: (st, t) => { st.clear(bgCol); dot(st, '#701010'); flag(st); if (t < 4) text(st, 'Keep looking at the red dot', W / 2, H / 2 - 40, { size: 16, color: '#666' }); },
    target: () => ({ x: W / 2, y: H / 2 }), lum: () => bgLum });
  for (let i = 0; i < o.n; i++) {
    segs.push({
      name: `Flash ${i + 1}`, kind: 'plr', dur: o.flash + o.interval, meta: { phase: 'flash', trial: i + 1, flash: [0, o.flash] }, onStart: grab,
      draw: (st, t) => { if (t < o.flash) { st.clear('#ffffff'); dot(st, '#bbbbbb'); flag(st, true); } else { st.clear(bgCol); dot(st, '#701010'); flag(st); } },
      target: () => ({ x: W / 2, y: H / 2 }), lum: (t) => (t < o.flash ? 1 : bgLum),
    });
  }
  if (o.light > 0) {
    segs.push({ name: 'Steady light', kind: 'plr', dur: o.light, meta: { phase: 'light' }, onStart: grab,
      draw: (st) => { st.clear('#ffffff'); dot(st, '#bbbbbb'); flag(st, true); }, target: () => ({ x: W / 2, y: H / 2 }), lum: () => 1 });
    segs.push({ name: 'Dark again', kind: 'plr', dur: Math.min(8, o.adapt), meta: { phase: 'dark2' }, onStart: grab,
      draw: (st) => { st.clear(bgCol); dot(st, '#701010'); flag(st); }, target: () => ({ x: W / 2, y: H / 2 }), lum: () => bgLum });
  }
  if (o.aniso) return { type: 'plr', label: 'Pupil size & anisocoria (dark / light)', segs, pupil: true, noDrift: true, opts: o, bg: bgCol,
    intro: `<b>Before you start:</b> turn the <b>screen brightness to maximum</b>, dim the room lights but keep a lamp lighting the face from the front, and sit about <b>30–40 cm</b> from the screen.<br>Keep looking at the small dot: ${o.adapt} s dark, ${o.light} s white, then dark again. Pupil sizes are compared in dark and light.` };
  return { type: 'plr', label: 'Pupillary light reflex', segs, pupil: true, noDrift: true, opts: o, bg: bgCol,
    intro: `<b>Before you start:</b> turn the <b>screen brightness to maximum</b>, dim the room lights but keep a lamp lighting the face from the front, and sit about <b>30–40 cm</b> from the screen (closer = brighter flash).<br>Keep looking at the small dot. After ${o.adapt} s in the dark the screen flashes <b>white ${o.n} times</b> (${o.flash}-s flashes)${o.light > 0 ? `, then stays white for ${o.light} s and dark again (pupil size in light vs dark)` : ''}.<br><small style="color:#f7b955">⚠ Do not take this test if you have photosensitive epilepsy.</small>` };
}

// ---------------------------------------------------------------- 3. fatigable ptosis (sustained up-gaze)
export function buildPtosis(geom, W, H, o) {
  const sz = targetSize(geom) * 1.2;
  const c = place(geom, W, H, 0, 0);
  const up = place(geom, W, H, 0, -o.up, 0.02);
  const reach = -up.dy; // how far above centre the screen lets the dot go
  // a phone screen reaches only ~8–10° up: then the subject looks at a spot above the screen instead
  const above = o.mode === 'above' || (o.mode !== 'screen' && reach < o.up - 5);
  const upSeg = above
    ? { name: `Sustained up-gaze ${o.dur} s (spot above the screen)`, kind: 'ptosis', dur: o.dur,
      meta: { phase: 'up', above: true, tdeg: { x: 0, y: -o.up }, reach, want: o.up },
      onStart: () => { beep(880, 0.25); say('Look up at your spot. Keep looking until the beep.', { freq: 880 }); },
      draw: (st, t) => {
        const ah = Math.min(90, H * 0.12), x = W / 2, y = Math.max(24, H * 0.06);
        const k = st.ctx; k.fillStyle = st.isDark() ? '#fff' : '#000';
        k.beginPath(); k.moveTo(x, y); k.lineTo(x - ah * 0.5, y + ah * 0.6); k.lineTo(x + ah * 0.5, y + ah * 0.6); k.fill();
        k.fillRect(x - ah * 0.14, y + ah * 0.55, ah * 0.28, ah * 0.7);
        text(st, 'LOOK UP at your spot\nabove the screen\nuntil the beep', W / 2, H * 0.42, { size: 26 });
        text(st, `${Math.max(0, Math.ceil(o.dur - t))} s`, W / 2, H - 30, { size: 16, alpha: 0.45 });
      }, target: () => null }
    : { name: `Sustained up-gaze ${o.dur} s`, kind: 'ptosis', dur: o.dur, meta: { phase: 'up', tdeg: { x: up.dx, y: up.dy }, reach, want: o.up },
      onStart: () => beep(880, 0.12),
      draw: (st, t) => {
        st.target(up.x, up.y, sz);
        text(st, `keep looking up · ${Math.max(0, Math.ceil(o.dur - t))} s`, W / 2, H - 30, { size: 16, alpha: 0.45 });
      }, target: () => up };
  const intro = above
    ? `<b>Before you start:</b> pick a spot on the wall in front of you, <b>about ${o.up}° above the screen</b> (high on the wall, e.g. near the ceiling line), that you can look at <b>with your eyes only</b>.<br>
       Look at the dot. At the <b>beep</b> (and an arrow ↑) look up at your spot and <b>keep looking at it for ${o.dur} s</b> – the screen is too small for the dot to go high enough.
       At the second beep look back at the dot.<br>Keep your head level – do not tilt your head back or raise your eyebrows. The phone must stay still.`
    : `Look at the dot. It will move to the top of the screen: <b>keep looking up at it for ${o.dur} s</b> without blinking more than you need to.<br>Keep your head level – do not tilt your head back or raise your eyebrows. Then look back to the centre.`;
  return {
    type: 'ptosis', label: 'Fatigable ptosis (sustained up-gaze)', opts: { ...o, above, reach: +reach.toFixed(1) },
    segs: [
      { name: 'Primary gaze (baseline)', kind: 'ptosis', dur: o.base, meta: { phase: 'base' }, draw: (st) => st.target(c.x, c.y, sz), target: () => c },
      upSeg,
      { name: 'Back to primary gaze (lid twitch)', kind: 'ptosis', dur: o.ret, meta: { phase: 'return' },
        onStart: () => { beep(660, 0.25); if (above) say('Look back at the dot.', { freq: 660 }); },
        draw: (st) => st.target(c.x, c.y, sz), target: () => c },
    ],
    intro };
}

// ---------------------------------------------------------------- 4. vestibulo-ocular reflex (head movement with fixation)
export function buildVOR(geom, W, H, o) {
  const sz = targetSize(geom) * 1.2;
  const c = place(geom, W, H, 0, 0);
  const axes = o.axis === 'hv' ? ['h', 'v'] : [o.axis];
  const segs = [];
  for (const ax of axes) {
    const what = ax === 'h' ? 'Turn your head LEFT and RIGHT' : 'Nod your head UP and DOWN';
    segs.push({ name: 'Get ready', kind: 'rest', dur: 3.5, meta: {}, onStart: (app) => o.voice && say(ax === 'h' ? 'Turn your head left and right with the beeps. Keep looking at the dot.' : 'Now nod your head up and down with the beeps. Keep looking at the dot.'),
      draw: (st, t) => { st.target(c.x, c.y, sz); text(st, `${what}\nwith the beeps (≈15–20° each way)\nkeep your eyes on the dot\n${Math.ceil(3.5 - t)}`, W / 2, H * 0.22, { size: 24 }); },
      target: () => c });
    let last = -1;
    segs.push({
      name: `${ax === 'h' ? 'Horizontal' : 'Vertical'} head movement ${o.freq} Hz`, kind: 'vor', dur: o.dur, meta: { axis: ax, freq: o.freq },
      draw: (st, t) => {
        st.target(c.x, c.y, sz);
        const k = Math.floor(t * o.freq * 2);
        if (k !== last) { last = k; if (o.sound) beep(k % 2 ? 520 : 780, 0.07); }
        if (t < 3) text(st, what, W / 2, 40, { size: 18, alpha: 0.6 });
      },
      target: () => c,
    });
  }
  return { type: 'vor', label: 'Vestibulo-ocular reflex (head movement)', segs, opts: o,
    intro: 'Keep your eyes on the dot while you move your head, in time with the beeps.<br>Small, smooth movements (about 15–20° each way). Stay facing the camera and keep both eyes visible.' };
}

// ---------------------------------------------------------------- 5. convergence and the near reflex (dot ↔ near target)
// Near target: nose tip (convergence only), a finger at 10 cm, or small print held at 20–25 cm (an accommodative target:
// convergence + accommodation + pupil constriction = the near triad).
const NEAR = {
  nose: { show: 'Look at the TIP of your NOSE', say: 'Look at your nose', intro: 'the <b>tip of your nose</b>' },
  finger: { show: 'Look at your FINGER\n(held 10 cm in front of your nose)', say: 'Look at your finger', intro: 'your <b>finger</b> held 10 cm in front of your nose' },
  card: { show: 'READ the small print\non your card / phone (20–25 cm)', say: 'Read the small print', intro: '<b>small print</b> (a printed page or your phone with small text) held <b>20–25 cm</b> in front of your nose, slightly below eye level so the camera still sees your eyes – read it, keeping it sharp' },
};
export function buildConvergence(geom, W, H, o) {
  const sz = targetSize(geom) * 1.3;
  const c = place(geom, W, H, 0, 0);
  const N = NEAR[o.near] || NEAR.nose;
  const far = (i) => ({ name: i ? `Dot (far) ${i}` : 'Dot (far)', kind: 'verg', dur: o.dur, meta: { phase: 'far', cycle: i },
    onStart: () => (o.voice ? say('Look at the dot', { freq: 880 }) : beep(880, 0.15)),
    draw: (st) => st.target(c.x, c.y, sz), target: () => c });
  const near = (i) => ({ name: `Near ${i}`, kind: 'verg', dur: o.dur, meta: { phase: 'near', cycle: i, target: o.near },
    onStart: () => (o.voice ? say(N.say, { freq: 440 }) : beep(440, 0.25)),
    draw: (st) => text(st, N.show + '\n↓', W / 2, H * 0.4, { size: 34 }), target: () => null });
  const segs = [far(0)];
  for (let i = 1; i <= o.cycles; i++) segs.push(near(i), far(i));
  const meta = { answer: null };
  if (o.near === 'card') segs.push({ name: 'Was the print clear?', kind: 'rest', dur: 0, meta: {}, target: () => null,
    exec: ({ stage }) => askChoice(stage, 'Could you read the small print <b>clearly</b> (sharp, not blurred)?',
      [['Y', 'Yes – sharp'], ['B', 'Blurred'], ['N', 'Could not read it']]).then((v) => { meta.answer = v; return { aborted: stage.aborted }; }) });
  return { type: 'convergence', label: o.near === 'card' ? 'Near reflex (convergence, accommodation, pupils)' : 'Convergence (near / far)', segs, pupil: true, opts: o,
    finish: (res) => { res.accommodation = meta.answer; },
    intro: `Alternate between the <b>dot</b> on the screen and ${N.intro} when you hear the cue (voice or beep).<br>${o.cycles} cycles, ${o.dur} s each. Keep your head still and facing the camera.` };
}

// Simple multiple-choice prompt on the stage (keys = first letter, or click / tap a button).
export function askChoice(stage, html, options) {
  return new Promise((resolve) => {
    stage.clear();
    stage.message(`${html}<div class="row" style="justify-content:center;margin-top:.8rem">${options.map(([k, l]) => `<button data-k="${k}" class="primary">${l} <kbd>${k}</kbd></button>`).join(' ')}</div>`);
    let done = false;
    const end = (v) => { if (done) return; done = true; removeEventListener('keydown', onKey, true); stage.msg.removeEventListener('click', onClick); clearInterval(poll); stage.hideMsg(); resolve(v); };
    const onKey = (e) => { const k = e.key.toUpperCase(); if (options.some(o => o[0] === k)) { e.preventDefault(); e.stopPropagation(); end(k); } else if (e.key === 'Escape') end(null); };
    const onClick = (e) => { const b = e.target.closest('button[data-k]'); if (b) { e.stopPropagation(); end(b.dataset.k); } };
    addEventListener('keydown', onKey, true);
    stage.msg.addEventListener('click', onClick);
    const poll = setInterval(() => { if (stage.aborted) end(null); }, 100);
  });
}

// ---------------------------------------------------------------- 6. antisaccades
export function buildAntisaccade(geom, W, H, o) {
  const sz = targetSize(geom);
  const centre = place(geom, W, H, 0, 0);
  const timeline = [], events = [];
  let t = 0;
  const total = o.n + o.practice;
  for (let i = 0; i < total; i++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const cue = place(geom, W, H, side * o.amp, 0);
    const anti = place(geom, W, H, -side * o.amp, 0);
    const hold = 1.0 + Math.random() * 0.6;
    timeline.push({ t, ...centre, show: 'fix' });
    t += hold;
    if (o.gap) timeline.push({ t: t - 0.2, ...centre, show: 'none' });
    timeline.push({ t, ...cue, show: 'cue' });
    events.push({ t, side, amp: Math.abs(cue.dx), cue: { x: cue.dx, y: cue.dy }, anti: { x: anti.dx, y: anti.dy }, practice: i < o.practice });
    t += 1.1;
  }
  timeline.push({ t, ...centre, show: 'fix' });
  const dur = t + 0.8;
  const at = (tt) => { let k = timeline[0]; for (const e of timeline) { if (e.t <= tt) k = e; else break; } return k; };
  const seg = { name: `Antisaccades (${o.n} trials, ±${o.amp}°${o.gap ? ', gap' : ''})`, kind: 'antisaccade', dur,
    meta: { events, amp: o.amp, gap: o.gap },
    draw: (st, tt) => {
      const k = at(tt);
      if (k.show === 'fix') st.target(k.x, k.y, sz);
      else if (k.show === 'cue') {
        const c = st.ctx; c.strokeStyle = st.isDark() ? '#7cf29c' : '#0a7a25'; c.lineWidth = Math.max(3, sz / 5);
        c.beginPath(); c.arc(k.x, k.y, sz * 0.9, 0, Math.PI * 2); c.stroke();
      }
    },
    target: (tt) => { const k = at(tt); return k.show === 'none' ? null : k; } };
  return { type: 'antisaccade', label: 'Antisaccades', segs: [seg], opts: o,
    intro: `Look at the centre dot. When a <b style="color:#7cf29c">ring</b> appears on one side, look <b>immediately to the opposite side</b>, at the same distance from the centre (its mirror position).<br>Do not look at the ring. ${o.practice ? `The first ${o.practice} trials are practice.` : ''}` };
}

// ---------------------------------------------------------------- 7. spontaneous blink rate
export function buildBlink(geom, W, H, o) {
  const sz = targetSize(geom);
  const talk = o.cond === 'talk';
  return { type: 'blink', label: `Blink rate (${talk ? 'talking' : 'resting'})`, opts: o,
    segs: [{ name: `Spontaneous blinking ${o.dur} s`, kind: 'blink', dur: o.dur, meta: { cond: o.cond },
      draw: (st, t) => {
        if (!talk) st.target(W / 2, H / 2, sz * 0.8, st.isDark() ? '#888' : '#666');
        if (talk) text(st, 'Talk or count aloud slowly\nwhile looking at the screen', W / 2, H / 2, { size: 26, alpha: 0.7 });
        else if (t < 5) text(st, 'Relax and look at the screen – blink normally', W / 2, H * 0.3, { size: 22, alpha: 0.7 });
        text(st, `${Math.max(0, Math.ceil(o.dur - t))} s`, W - 50, H - 30, { size: 14, alpha: 0.35 });
      },
      target: () => null }],
    intro: talk ? `For ${o.dur} s, talk or count aloud slowly while facing the screen. Blink naturally – do not think about it.`
      : `For ${o.dur} s, relax and look at the screen. Blink naturally – do not think about it.` };
}

// ---------------------------------------------------------------- 8. tracking one object among moving distractors
export function buildMOT(geom, W, H, o) {
  const ppd = geom.pxPerDeg();
  const R = Math.max(14, 0.9 * ppd);
  const speed = o.speed * ppd;
  const m = R + 8;
  const segs = [];
  const drawObj = (c, x, y, col, ring = 0) => {
    c.fillStyle = col; c.beginPath(); c.arc(x, y, R, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff';
    c.beginPath(); c.arc(x - R * 0.33, y - R * 0.18, R * 0.24, 0, Math.PI * 2); c.arc(x + R * 0.33, y - R * 0.18, R * 0.24, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#111';
    c.beginPath(); c.arc(x - R * 0.3, y - R * 0.15, R * 0.11, 0, Math.PI * 2); c.arc(x + R * 0.36, y - R * 0.15, R * 0.11, 0, Math.PI * 2); c.fill();
    if (ring) { c.strokeStyle = '#ff7a00'; c.lineWidth = 4; c.beginPath(); c.arc(x, y, R + 6 + ring, 0, Math.PI * 2); c.stroke(); }
  };
  const BODY = '#2f7de1';
  for (let k = 0; k < o.trials; k++) {
    const S = { objs: [], last: null };
    const init = () => {
      S.objs = []; S.last = null;
      for (let i = 0; i < o.n; i++) {
        let x, y, tries = 0;
        do { x = m + Math.random() * (W - 2 * m); y = m + Math.random() * (H - 2 * m); tries++; }
        while (tries < 200 && S.objs.some(p => Math.hypot(p.x - x, p.y - y) < 4 * R));
        const a = Math.random() * Math.PI * 2;
        S.objs.push({ x, y, a });
      }
    };
    const step = (t) => {
      const dt = S.last == null ? 0 : Math.min(0.05, t - S.last); S.last = t;
      for (const p of S.objs) {
        p.a += (Math.random() - 0.5) * 2.2 * dt;     // gentle wandering
        p.x += Math.cos(p.a) * speed * dt; p.y += Math.sin(p.a) * speed * dt;
        if (p.x < m) { p.x = m; p.a = Math.PI - p.a; } if (p.x > W - m) { p.x = W - m; p.a = Math.PI - p.a; }
        if (p.y < m) { p.y = m; p.a = -p.a; } if (p.y > H - m) { p.y = H - m; p.a = -p.a; }
      }
      for (let i = 0; i < S.objs.length; i++) for (let j = i + 1; j < S.objs.length; j++) {
        const a = S.objs[i], b = S.objs[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d < 2 * R + 6 && d > 0) {       // bounce apart: reflect headings about the line of centres
          const nA = Math.atan2(dy, dx);
          a.a = 2 * (nA + Math.PI / 2) - a.a; b.a = 2 * (nA + Math.PI / 2) - b.a;
          const push = (2 * R + 6 - d) / 2;
          a.x -= dx / d * push; a.y -= dy / d * push; b.x += dx / d * push; b.y += dy / d * push;
        }
      }
    };
    const meta = { trial: k + 1, n: o.n, speed: o.speed, rDeg: R / ppd, answer: null };
    segs.push({ name: `Trial ${k + 1}: remember the target`, kind: 'rest', dur: 2.2, meta: {}, onStart: init,
      draw: (st, t) => {
        const c = st.ctx;
        S.objs.forEach((p, i) => drawObj(c, p.x, p.y, i === 0 ? '#ff7a00' : BODY, i === 0 ? 3 + 3 * Math.sin(t * 10) : 0));
        text(st, `Trial ${k + 1}/${o.trials} – follow the orange one with your eyes`, W / 2, 30, { size: 18, alpha: 0.7 });
      }, target: () => null });
    segs.push({ name: `Trial ${k + 1}: tracking`, kind: 'mot', dur: o.dur, meta,
      draw: (st, t) => { step(t); const c = st.ctx; for (const p of S.objs) drawObj(c, p.x, p.y, BODY); },
      target: () => (S.objs[0] ? { x: S.objs[0].x, y: S.objs[0].y } : null),
      extra: (tRel, g) => {
        if (!g || !S.objs.length) return {};
        let near = 0, dn = Infinity, dd = Infinity;
        S.objs.forEach((p, i) => { const d = Math.hypot(g.x - p.x, g.y - p.y); if (d < dn) { dn = d; near = i; } if (i && d < dd) dd = d; });
        return { od: +(Math.hypot(g.x - S.objs[0].x, g.y - S.objs[0].y) / ppd).toFixed(2), on: near, dd: +(dd / ppd).toFixed(2) };
      } });
    segs.push({ name: `Trial ${k + 1}: answer`, kind: 'rest', dur: 0, meta: {}, target: () => null,
      exec: ({ stage }) => new Promise((resolve) => {
        const c = stage.ctx;
        const paint = (chosen = -1) => {
          stage.clear();
          S.objs.forEach((p, i) => drawObj(c, p.x, p.y, chosen < 0 ? BODY : i === 0 ? '#1fa64a' : i === chosen ? '#d33' : BODY, chosen >= 0 && i === 0 ? 3 : 0));
          if (chosen < 0) text(stage, 'Click or tap the one you followed  (Space = skip)', W / 2, 30, { size: 18 });
          else text(stage, chosen === 0 ? '✓ Correct!' : 'The target was the green one', W / 2, 30, { size: 22, color: chosen === 0 ? '#1fa64a' : '#d33' });
        };
        paint();
        stage.el.style.cursor = 'pointer';
        let done = false;
        const finish = (chosen) => {
          if (done) return; done = true;
          stage.el.removeEventListener('pointerdown', onDown); removeEventListener('keydown', onKey); clearTimeout(to);
          stage.el.style.cursor = '';
          meta.answer = chosen == null ? { chosen: null, correct: null } : { chosen, correct: chosen === 0 };
          if (chosen == null || stage.aborted) return resolve({ aborted: stage.aborted });
          paint(chosen);
          setTimeout(() => resolve({ aborted: stage.aborted }), 900);
        };
        const onDown = (e) => {
          const r = stage.canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
          let best = -1, bd = Infinity;
          S.objs.forEach((p, i) => { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = i; } });
          if (bd <= R * 2.2) finish(best);
        };
        const onKey = (e) => { if (e.key === ' ' || e.key === 'Escape') finish(null); };
        stage.el.addEventListener('pointerdown', onDown);
        addEventListener('keydown', onKey);
        const to = setTimeout(() => finish(null), 10000);
        const poll = setInterval(() => { if (stage.aborted) { clearInterval(poll); finish(null); } else if (done) clearInterval(poll); }, 100);
      }) });
  }
  return { type: 'mot', label: 'Object tracking among distractors', segs, opts: o,
    intro: `${o.n} identical creatures will move around. At the start <b style="color:#ff9a40">one turns orange</b> – follow it with your <b>eyes</b> while they all move, then click or tap it when they stop.<br>${o.trials} trials of ${o.dur} s. Keep your head still.` };
}

// ---------------------------------------------------------------- 9. diplopia chart with red-cyan glasses (Lancaster-type)
// Red target seen only by the eye behind the red lens; the other eye (cyan lens) sees only the cyan cursor, which the
// subject superimposes on the target. The cursor then marks where the cyan-lens eye is pointing while the red-lens eye
// fixates (and vice versa in part 2) – a Hess/Lancaster-style chart of each eye.
export async function runDiplopia(app, o) {
  const { stage, geom, tracker } = app;
  await stage.open({ bg: '#000000', sim: tracker.mode === 'sim' });
  const W = stage.W, H = stage.H, ppd = geom.pxPerDeg();
  const RED = '#ff0000', CYAN = '#00ffff';
  const other = (e) => (e === 'R' ? 'L' : 'R');
  const eyeName = { R: 'right', L: 'left' };
  const c = stage.ctx;
  const lineLen = Math.max(40, 3 * ppd), thick = Math.max(4, 0.18 * ppd), rDisc = Math.max(8, 0.45 * ppd);
  const drawMark = (x, y, col, rot = 0) => {
    c.save(); c.translate(x, y); c.rotate(rot * Math.PI / 180);
    c.fillStyle = col;
    if (o.lines) c.fillRect(-lineLen / 2, -thick / 2, lineLen, thick);
    else { c.beginPath(); c.arc(0, 0, rDisc, 0, Math.PI * 2); c.fill(); }
    c.restore();
  };
  // colour / filter check
  stage.clear('#000');
  drawMark(W * 0.33, H * 0.16, RED); drawMark(W * 0.67, H * 0.16, CYAN);
  const ok = await stage.waitStart(`<b>Diplopia chart (red-cyan glasses)</b><br>Wear the glasses with the <b style="color:#ff5050">RED lens over your ${eyeName[o.redEye].toUpperCase()} eye</b>. Sit centred at ${Math.round(geom.distMm / 10)} cm, head still.<br>Check: closing your ${eyeName[other(o.redEye)]} eye you should see only the red mark, closing the ${eyeName[o.redEye]} eye only the cyan one (turn the screen brightness down if the other colour shows through).<br><small>Move the cyan mark with the mouse / finger / arrow keys until it lies <b>exactly on top</b> of the red one, then click / lift your finger / press Enter. ${o.lines ? 'Mouse wheel or [ ] rotates the line. ' : ''}Backspace = redo previous, X = cannot see both.</small>`);
  if (!ok) { stage.close(); return null; }
  unlockAudio();
  const points = [];
  const positions = ORDER9.map(k => ({ key: k, ...place(geom, W, H, GAZE9[k].sx * o.ecc, GAZE9[k].sy * o.ecc, 0.06) }));
  const parts = [{ part: 1, targetCol: RED, cursorCol: CYAN, fixEye: o.redEye, chartEye: other(o.redEye) },
                 { part: 2, targetCol: CYAN, cursorCol: RED, fixEye: other(o.redEye), chartEye: o.redEye }];
  let aborted = false;
  for (const P of parts) {
    if (P.part === 2) {
      stage.clear('#000');
      const go = await stage.waitStart(`<b>Part 2</b><br>Now the target is <b style="color:${CYAN}">cyan</b> and you move the <b style="color:#ff5050">red</b> mark onto it.`);
      if (!go) { aborted = true; break; }
    }
    for (let i = 0; i < positions.length; i++) {
      const pos = positions[i];
      const r = await placeOne(pos, P, i);
      if (r === 'abort') { aborted = true; break; }
      if (r === 'back') {
        if (i > 0) { points.pop(); i -= 2; } else i -= 1;
        continue;
      }
      points.push({ part: P.part, fixEye: P.fixEye, chartEye: P.chartEye, pos: pos.key,
        tx: +pos.dx.toFixed(3), ty: +pos.dy.toFixed(3),
        cx: r.missing ? null : +geom.degX(r.x, W).toFixed(3), cy: r.missing ? null : +geom.degY(r.y, H).toFixed(3),
        rot: r.missing ? null : r.rot, missing: !!r.missing });
    }
    if (aborted) break;
  }
  stage.close();
  if (!points.length) return null;
  return {
    id: uid(), type: 'diplopia', label: 'Diplopia chart (red-cyan, Lancaster-type)', created: new Date().toISOString(),
    subject: app.subject(), W, H, geom: geom.snapshot(), calibrated: app.model.calibrated, mode: tracker.mode, fps: Math.round(tracker.fps),
    segments: [], samples: [], points, aborted, opts: o, noSamples: true,
  };

  function placeOne(pos, P, idx) {
    return new Promise((resolve) => {
      const jitter = () => (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 3) * ppd;
      const cur = { x: Math.min(W - 20, Math.max(20, pos.x + jitter())), y: Math.min(H - 20, Math.max(20, pos.y + jitter())), rot: o.lines ? Math.round((Math.random() - 0.5) * 16) : 0 };
      let done = false, raf = 0;
      const paint = () => {
        stage.clear('#000');
        drawMark(pos.x, pos.y, P.targetCol);
        drawMark(cur.x, cur.y, P.cursorCol, cur.rot);
        c.fillStyle = '#555'; c.font = '13px system-ui'; c.textAlign = 'left';
        c.fillText(`part ${P.part}/2 · ${idx + 1}/9`, 12, H - 14);
        if (!done) raf = requestAnimationFrame(paint);
        if (stage.aborted && !done) end('abort');
      };
      const end = (v) => {
        if (done) return; done = true; cancelAnimationFrame(raf);
        stage.el.removeEventListener('pointermove', onMove); stage.el.removeEventListener('pointerup', onUp);
        stage.el.removeEventListener('wheel', onWheel); removeEventListener('keydown', onKey, true);
        if (v !== 'abort' && v !== 'back') beep(990, 0.05);
        resolve(v);
      };
      const toLocal = (e) => { const r = stage.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top - (e.pointerType === 'touch' ? 70 : 0) }; };
      const onMove = (e) => { if (e.pointerType === 'mouse' || e.buttons || e.pointerType === 'touch') Object.assign(cur, toLocal(e)); };
      const onUp = (e) => { if (e.target.id === 'stageClose') return; Object.assign(cur, toLocal(e)); end({ ...cur }); };
      const onWheel = (e) => { if (!o.lines) return; e.preventDefault(); cur.rot += e.deltaY > 0 ? 0.5 : -0.5; };
      const onKey = (e) => {
        const st = (e.shiftKey ? 1 : 0.2) * ppd;
        const k = e.key;
        if (k === 'ArrowLeft') cur.x -= st; else if (k === 'ArrowRight') cur.x += st;
        else if (k === 'ArrowUp') cur.y -= st; else if (k === 'ArrowDown') cur.y += st;
        else if (k === '[' && o.lines) cur.rot -= 0.5; else if (k === ']' && o.lines) cur.rot += 0.5;
        else if (k === 'Enter' || k === ' ') end({ ...cur });
        else if (k === 'Backspace') end('back');
        else if (k === 'x' || k === 'X') end({ ...cur, missing: true });
        else if (k === 'Escape') { stage.abort(); end('abort'); }
        else return;
        e.preventDefault(); e.stopPropagation();
      };
      stage.el.addEventListener('pointermove', onMove);
      stage.el.addEventListener('pointerup', onUp);
      stage.el.addEventListener('wheel', onWheel, { passive: false });
      addEventListener('keydown', onKey, true);
      paint();
    });
  }
}
