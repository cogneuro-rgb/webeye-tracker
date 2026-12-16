// Clinical modules, part 2: lateropulsion, head impulse test and cover test (test of skew), used alone or in the HINTS battery.
import { targetSize, place, buildSaccade } from './tests.js';
import { say, beep } from './audio.js';
import { text } from './clinical.js';

const fin = Number.isFinite;
const GREY = '#9a9a9a';   // light grey background: lights the face for the camera

// ---------------------------------------------------------------- lateropulsion
// Ocular lateropulsion (e.g. lateral medullary / Wallenberg syndrome): with the eyes closed the eyes drift toward one side;
// on opening they are found deviated and make corrective saccades back to the target. Saccadic lateropulsion: vertical
// saccades veer to one side, horizontal saccades overshoot toward that side and undershoot away from it.
export function buildLateropulsion(geom, W, H, o) {
  const sz = targetSize(geom) * 1.2;
  const c = place(geom, W, H, 0, 0);
  const head = (tRel, g, s) => ({ fx: fin(s.fx) ? +s.fx.toFixed(4) : null, dist: fin(s.distCm) ? +s.distCm.toFixed(1) : null });
  const segs = [];
  for (let i = 1; i <= o.n; i++) {
    segs.push({ name: `Eyes open ${i}`, kind: 'lp', dur: 3, meta: { phase: 'open', trial: i }, extra: head,
      onStart: () => (o.voice ? say(i === 1 ? 'Look at the dot' : 'Look at the dot', { freq: 880 }) : beep(880, 0.12)),
      draw: (st) => st.target(c.x, c.y, sz), target: () => c });
    segs.push({ name: `Eyes closed ${i}`, kind: 'lp', dur: o.closed, meta: { phase: 'closed', trial: i }, extra: head,
      onStart: () => (o.voice ? say('Close your eyes', { freq: 440 }) : beep(440, 0.3)),
      draw: (st, t) => { st.target(c.x, c.y, sz); text(st, `Close your eyes – keep them closed until the beep\n${Math.ceil(o.closed - t)}`, W / 2, H * 0.25, { size: 22, alpha: 0.6 }); },
      target: () => c });
    segs.push({ name: `Eyes reopened ${i}`, kind: 'lp', dur: 3, meta: { phase: 'reopen', trial: i }, extra: head,
      onStart: () => { beep(988, 0.12); if (o.voice) setTimeout(() => say('Open your eyes, look at the dot', { freq: 988 }), 150); },
      draw: (st) => st.target(c.x, c.y, sz), target: () => c });
  }
  if (o.sacc) {
    for (const axis of ['v', 'h']) {
      const s = buildSaccade(geom, W, H, { n: o.saccN, amps: [o.amp], axis, gap: false }).segs[0];
      segs.push({ name: 'Rest', kind: 'rest', dur: 2, meta: {}, draw: (st) => { st.target(c.x, c.y, sz); text(st, axis === 'v' ? 'Now look at the dot as it jumps UP and DOWN' : 'Now look at the dot as it jumps LEFT and RIGHT', W / 2, H * 0.25, { size: 22, alpha: 0.6 }); }, target: () => c });
      segs.push({ ...s, name: axis === 'v' ? 'Vertical saccades' : 'Horizontal saccades', kind: 'lpsac', meta: { ...s.meta, axis } });
    }
  }
  return { type: 'lateropulsion', label: 'Lateropulsion (eyes closed / reopened, saccades)', segs, opts: o,
    intro: `Sit upright, centred in front of the camera, without leaning on anything. Keep your head still.<br>
      <b>Part 1</b> (${o.n} times): look at the dot; when you hear <i>“close your eyes”</i> close them and keep them closed for ${o.closed} s
      – do not try to look anywhere; at the beep open your eyes and look straight at the dot.${o.sacc ? `<br><b>Part 2</b>: look at the dot as quickly and accurately as possible when it jumps up / down and then left / right.` : ''}` };
}

// ---------------------------------------------------------------- head impulse test (video-HIT style, webcam)
// The examiner (or the subject) turns the head quickly by 10–20° to one side and stops, while the subject keeps looking at
// the dot. A normal VOR keeps the eyes on the dot; a deficient one lets the eyes move with the head, followed by a catch-up
// saccade back to the dot. Impulses are detected automatically from the head yaw velocity.
export function buildHIT(geom, W, H, o) {
  const sz = targetSize(geom) * 1.2;
  const c = place(geom, W, H, 0, 0);
  const self = o.mode === 'self';
  const seg = { name: 'Head impulses', kind: 'hit', dur: o.dur, meta: { mode: o.mode, n: o.n }, target: () => c,
    extra: (tRel, g, s) => ({ fx: fin(s.fx) ? +s.fx.toFixed(4) : null }),
    exec: ({ app, stage }) => new Promise((resolve) => {
      const trk = app.tracker;
      // live impulse counter: head yaw velocity, oriented by the landmark cue hx (> 0 = nose toward the subject's right)
      const hist = []; const count = { R: 0, L: 0 }; let last = null, cur = null, tLast = -9;
      const off = trk.on((s) => {
        if (!s.face || !fin(s.yaw)) return;
        hist.push({ t: s.t, yaw: s.yaw, hx: s.hx });
        if (hist.length > 90) hist.shift();
        if (hist.length < 3) return;
        const a = hist[hist.length - 2], b = hist[hist.length - 1];
        const dt = b.t - a.t; if (!(dt > 0 && dt < 0.15)) return;
        const v = Math.abs(b.yaw - a.yaw) / dt;
        if (!cur && v > 70 && s.t - tLast > 0.5) cur = { t0: a.t, yaw0: a.yaw, hx0: a.hx, peak: v };
        else if (cur) {
          cur.peak = Math.max(cur.peak, v);
          if (v < 25 || s.t - cur.t0 > 0.5) {
            const amp = Math.abs(b.yaw - cur.yaw0);
            if (amp >= 5 && s.t - cur.t0 <= 0.5) {
              const side = (b.hx - cur.hx0) > 0 ? 'R' : 'L';
              count[side]++; last = { side, peak: cur.peak, amp }; tLast = s.t;
            }
            cur = null;
          }
        }
      });
      // self-administered: random side cues
      const order = []; for (let i = 0; i < o.n; i++) order.push('R', 'L');
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      let cueAt = 2.5, cueIdx = 0, cueTxt = '', cueT = -9;
      const t0 = performance.now() / 1000;
      const loop = () => {
        const t = performance.now() / 1000 - t0;
        if (stage.aborted || t >= o.dur || (count.R >= o.n && count.L >= o.n)) { off(); return resolve({ aborted: stage.aborted }); }
        stage.clear();
        stage.target(c.x, c.y, sz);
        if (self && cueIdx < order.length && t >= cueAt) {
          const sd = order[cueIdx++]; cueTxt = sd === 'R' ? 'RIGHT' : 'LEFT'; cueT = t;
          if (o.voice) say(sd === 'R' ? 'Right' : 'Left', { freq: 700 }); else beep(sd === 'R' ? 990 : 550, 0.08);
          cueAt = t + 3 + Math.random() * 1.5;
        }
        if (self && t - cueT < 0.8) text(stage, cueTxt, W / 2, H * 0.3, { size: 30, alpha: 0.7 });
        const msg = `Impulses to the right: ${count.R}/${o.n} · to the left: ${count.L}/${o.n} · ${Math.ceil(o.dur - t)} s`;
        text(stage, msg, W / 2, H - 50, { size: 16, alpha: 0.55 });
        if (last) text(stage, `last: ${last.side === 'R' ? 'right' : 'left'}, ${Math.round(last.amp)}°, ${Math.round(last.peak)}°/s${last.peak < 100 ? ' – faster, please' : ''}`, W / 2, H - 26, { size: 14, alpha: 0.45 });
        if (trk.mode === 'sim') text(stage, '(mouse simulation: head movement is not simulated)', W / 2, 30, { size: 14, alpha: 0.5 });
        requestAnimationFrame(loop);
      };
      loop();
    }) };
  return { type: 'hit', label: 'Head impulse test', segs: [seg], opts: o, noDrift: true,
    intro: self
      ? `Keep looking at the dot all the time. When you hear <b>“right”</b> or <b>“left”</b>, turn your head <b>quickly</b> about 15° to that side and <b>stop</b> – keep your eyes on the dot – then turn back slowly to the centre.<br>Self-made impulses are less sensitive than impulses made by an examiner.`
      : `<b>Examiner:</b> stand behind the subject and hold the head on both sides (above the ears – do not cover the eyes or cheeks).<br>The subject keeps looking at the dot. Turn the head <b>quickly and unpredictably</b> by 10–20° to the right or left, <b>stop abruptly</b>, then return slowly to the centre. About ${o.n} impulses to each side; the counters at the bottom show the impulses detected.`,
  };
}

// ---------------------------------------------------------------- cover test (test of skew)
const COVER_PHASES = [
  ['base', 3, null, 'Look at the dot'],
  ['coverL', 4, 'Cover your LEFT eye with your hand', 'Cover your left eye'],
  ['open1', 3, 'Uncover – look at the dot', 'Uncover'],
  ['coverR', 4, 'Cover your RIGHT eye with your hand', 'Cover your right eye'],
  ['open2', 3, 'Uncover – look at the dot', 'Uncover'],
];
export function buildCoverTest(geom, W, H, o) {
  const sz = Math.max(12, targetSize(geom));
  const c = place(geom, W, H, 0, 0);
  const segs = [];
  for (let r = 1; r <= o.reps; r++) for (const [phase, dur, label, cue] of COVER_PHASES) {
    segs.push({ name: `${label || 'Look at the dot'}${o.reps > 1 ? ` (${r})` : ''}`, kind: 'cover', dur, meta: { phase, rep: r },
      extra: (tRel, g, s) => ({ bR: fin(s.bR) ? +s.bR.toFixed(2) : null, bL: fin(s.bL) ? +s.bL.toFixed(2) : null }),
      onStart: () => (o.voice ? say(cue, { freq: 700 }) : beep(700, 0.1)),
      draw: (st) => {
        st.clear(GREY);
        const x = st.ctx; x.fillStyle = '#000'; x.beginPath(); x.arc(c.x, c.y, sz / 2, 0, Math.PI * 2); x.fill();
        if (label) text(st, label, W / 2, H * 0.28, { size: 26, color: '#111' });
      }, target: () => c });
  }
  return { type: 'cover', label: 'Cover test (test of skew)', segs, opts: o, noDrift: true,
    intro: 'Keep looking at the dot all the time and keep your head still. When asked, <b>cover one eye with the palm of your hand</b> (do not press on the eye, keep the hand a little away from the nose), then uncover it. The camera watches the other eye: a vertical refixation movement shows a vertical misalignment (<b>skew deviation</b>).' };
}
