// Clinical eye-examination modules: stimulus builders (run by runTest) and the interactive red-cyan diplopia chart.
import { targetSize, place, uid } from './tests.js';
import { say, beep, unlockAudio } from './audio.js';
import { GAZE9 } from './analysis2.js';

const ORDER9 = ['C', 'R', 'UR', 'U', 'UL', 'L', 'DL', 'D', 'DR'];

function text(st, str, x, y, { size = 28, color = null, align = 'center', alpha = 1 } = {}) {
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
export function buildGaze9(geom, W, H, o) {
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

// ---------------------------------------------------------------- 2. pupillary light reflex
export function buildPLR(geom, W, H, o) {
  const sz = Math.max(8, targetSize(geom) * 0.7);
  const dot = (st, col) => { const c = st.ctx; c.fillStyle = col; c.beginPath(); c.arc(W / 2, H / 2, sz / 2, 0, Math.PI * 2); c.fill(); };
  const segs = [{
    name: 'Dark adaptation', kind: 'plr', dur: o.adapt, meta: { phase: 'adapt' },
    draw: (st) => { st.clear('#000'); dot(st, '#701010'); }, target: () => ({ x: W / 2, y: H / 2 }), lum: () => 0,
  }];
  for (let i = 0; i < o.n; i++) {
    segs.push({
      name: `Flash ${i + 1}`, kind: 'plr', dur: o.flash + o.interval, meta: { phase: 'flash', trial: i + 1, flash: [0, o.flash] },
      draw: (st, t) => { if (t < o.flash) { st.clear('#fff'); dot(st, '#555'); } else { st.clear('#000'); dot(st, '#701010'); } },
      target: () => ({ x: W / 2, y: H / 2 }), lum: (t) => (t < o.flash ? 1 : 0),
    });
  }
  return { type: 'plr', label: 'Pupillary light reflex', segs, pupil: true, noDrift: true, opts: o,
    intro: `Dim the room lights and sit about 40 cm from the camera with your face evenly lit.<br>Keep looking at the small dot. The screen will flash <b>white ${o.n} times</b> (single ${o.flash}-s flashes).<br><small style="color:#f7b955">⚠ Do not take this test if you have photosensitive epilepsy.</small>` };
}

// ---------------------------------------------------------------- 3. fatigable ptosis (sustained up-gaze)
export function buildPtosis(geom, W, H, o) {
  const sz = targetSize(geom) * 1.2;
  const c = place(geom, W, H, 0, 0);
  const up = place(geom, W, H, 0, -o.up, 0.02);
  return {
    type: 'ptosis', label: 'Fatigable ptosis (sustained up-gaze)', opts: o,
    segs: [
      { name: 'Primary gaze (baseline)', kind: 'ptosis', dur: o.base, meta: { phase: 'base' }, draw: (st) => st.target(c.x, c.y, sz), target: () => c },
      { name: `Sustained up-gaze ${o.dur} s`, kind: 'ptosis', dur: o.dur, meta: { phase: 'up', tdeg: { x: up.dx, y: up.dy } },
        onStart: () => beep(880, 0.12),
        draw: (st, t) => {
          st.target(up.x, up.y, sz);
          text(st, `keep looking up · ${Math.max(0, Math.ceil(o.dur - t))} s`, W / 2, H - 30, { size: 16, alpha: 0.45 });
        }, target: () => up },
      { name: 'Back to primary gaze (lid twitch)', kind: 'ptosis', dur: o.ret, meta: { phase: 'return' }, onStart: () => beep(660, 0.12),
        draw: (st) => st.target(c.x, c.y, sz), target: () => c },
    ],
    intro: `Look at the dot. It will move to the top of the screen: <b>keep looking up at it for ${o.dur} s</b> without blinking more than you need to.<br>Keep your head level – do not tilt your head back or raise your eyebrows. Then look back to the centre.` };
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

// ---------------------------------------------------------------- 5. convergence (dot ↔ nose)
export function buildConvergence(geom, W, H, o) {
  const sz = targetSize(geom) * 1.3;
  const c = place(geom, W, H, 0, 0);
  const nearTxt = o.near === 'finger' ? 'Look at your FINGER\n(held 10 cm in front of your nose)' : 'Look at the TIP of your NOSE';
  const far = (i) => ({ name: i ? `Dot (far) ${i}` : 'Dot (far)', kind: 'verg', dur: o.dur, meta: { phase: 'far', cycle: i },
    onStart: () => (o.voice ? say('Look at the dot', { freq: 880 }) : beep(880, 0.15)),
    draw: (st) => st.target(c.x, c.y, sz), target: () => c });
  const near = (i) => ({ name: `Near ${i}`, kind: 'verg', dur: o.dur, meta: { phase: 'near', cycle: i },
    onStart: () => (o.voice ? say(o.near === 'finger' ? 'Look at your finger' : 'Look at your nose', { freq: 440 }) : beep(440, 0.25)),
    draw: (st) => text(st, nearTxt + '\n↓', W / 2, H * 0.4, { size: 34 }), target: () => null });
  const segs = [far(0)];
  for (let i = 1; i <= o.cycles; i++) segs.push(near(i), far(i));
  return { type: 'convergence', label: 'Convergence (near / far)', segs, pupil: true, opts: o,
    intro: `Alternate between the <b>dot</b> on the screen and ${o.near === 'finger' ? 'your <b>finger</b> held 10 cm in front of your nose' : 'the <b>tip of your nose</b>'} when you hear the cue (voice or beep).<br>${o.cycles} cycles, ${o.dur} s each. Keep your head still and facing the camera.` };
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
