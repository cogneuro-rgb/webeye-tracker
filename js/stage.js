// Full-screen stimulus stage shared by calibration, tests and heatmap viewing.
import { unlockAudio } from './audio.js';

const wait = (ms) => new Promise(r => setTimeout(r, ms));
// true = landscape, from the device orientation (not the window shape, which the on-screen keyboard and browser bars change)
const deviceLandscape = () => {
  const t = screen.orientation?.type;
  if (t) return t.startsWith('landscape');
  if (typeof window.orientation === 'number') return Math.abs(window.orientation) === 90;
  return null;
};

export class Stage {
  constructor() {
    this.el = document.getElementById('stage');
    this.canvas = document.getElementById('stageCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.msg = document.getElementById('stageMsg');
    this.frame = document.getElementById('stageFrame');
    this.gaze = document.getElementById('stageGaze');
    this.isOpen = false;
    this.aborted = false;
    this.bg = '#c8c8c8';
    this.dpr = 1;
    this._onKey = (e) => {
      if (e.key === 'Escape') { this.abort(); }
      if ((e.key === ' ' || e.key === 'Enter') && this._startResolve) { e.preventDefault(); this._startResolve(); }
    };
    // tap to start; audio is unlocked inside the tap itself (iOS allows sound only from a user gesture)
    this._onClick = (e) => {
      if (e?.target?.closest?.('#stageClose')) return;
      if (this._startResolve) { unlockAudio(); this._startResolve(); }
    };
    this._onFs = () => { if (this.isOpen && this.wasFullscreen && !document.fullscreenElement) this.abort(); };
    // a test is laid out for the screen it started on: rotating the phone mid-test stops it
    const onTurn = () => {
      if (!this.isOpen) return;
      const now = deviceLandscape();
      if (this.openLandscape != null && now != null && now !== this.openLandscape && !this.aborted) {
        this.rotated = true; this.abort(); dispatchEvent(new Event('stage-rotated'));
      }
      this.resize();
    };
    addEventListener('resize', onTurn);
    screen.orientation?.addEventListener?.('change', onTurn);
    addEventListener('orientationchange', onTurn);
    // visible Stop button – the only way out on touch screens without an Esc key
    const btn = document.getElementById('stageClose');
    if (btn) {
      btn.addEventListener('pointerdown', (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => { e.stopPropagation(); this.abort(); });
    }
  }

  get W() { return this.canvas.clientWidth || innerWidth; }
  get H() { return this.canvas.clientHeight || innerHeight; }

  async open({ bg = '#c8c8c8', fullscreen = true, sim = false } = {}) {
    this.aborted = false;
    this.rotated = false;
    this.bg = bg;
    this.el.style.background = bg;
    this.el.classList.toggle('sim', sim);
    // a focused number field keeps the phone keyboard up, which resizes the page while the test starts
    try { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); } catch { /* ignore */ }
    this.el.hidden = false;
    this.isOpen = true;
    this.wasFullscreen = false;
    // listen for the start tap before anything that might be slow, so a tap is never lost
    addEventListener('keydown', this._onKey);
    this.el.addEventListener('pointerdown', this._onClick);
    if (!window.PointerEvent) this.el.addEventListener('touchstart', this._onClick, { passive: true }); // old iOS
    document.addEventListener('fullscreenchange', this._onFs);
    this.resize();
    this.clear();
    if (fullscreen && this.el.requestFullscreen && !document.fullscreenElement) {
      // some in-app browsers (links opened from mail / chat apps) never settle this promise: wait at most 1.5 s
      const ok = await Promise.race([
        this.el.requestFullscreen({ navigationUI: 'hide' }).then(() => true, () => false),
        wait(1500).then(() => false)]);
      if (ok && document.fullscreenElement) { this.wasFullscreen = true; await wait(350); } // let the layout settle
    } else if (document.fullscreenElement) this.wasFullscreen = true;
    if (!this.isOpen) return;
    // keep the orientation (Android, in full screen) and the screen awake – best effort, never waited for
    try { if (this.wasFullscreen && screen.orientation?.lock) screen.orientation.lock(screen.orientation.type).catch(() => {}); } catch { /* not supported */ }
    try {
      navigator.wakeLock?.request('screen').then((w) => { if (this.isOpen) this.wake = w; else w.release().catch(() => {}); }).catch(() => {});
    } catch { /* not supported */ }
    this.resize();
    this.openLandscape = deviceLandscape();
    this.clear();
  }

  close() {
    this.isOpen = false;
    this.el.hidden = true;
    this.frame.hidden = true;
    this.frame.src = 'about:blank';
    this.gaze.hidden = true;
    this.hideMsg();
    removeEventListener('keydown', this._onKey);
    this.el.removeEventListener('pointerdown', this._onClick);
    this.el.removeEventListener('touchstart', this._onClick);
    document.removeEventListener('fullscreenchange', this._onFs);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    try { screen.orientation?.unlock?.(); } catch { /* not supported */ }
    this.wake?.release?.().catch(() => {}); this.wake = null;
    this.openLandscape = null;
    this._startResolve = null;
  }

  abort() {
    this.aborted = true;
    if (this._startResolve) this._startResolve();
  }

  resize() {
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    const w = this.W, h = this.H;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  clear(color = this.bg) {
    const c = this.ctx;
    c.fillStyle = color;
    c.fillRect(0, 0, this.W, this.H);
  }

  message(html) { this.msg.innerHTML = html; this.msg.classList.add('show'); }
  hideMsg() { this.msg.classList.remove('show'); }

  // Shows a message and resolves when the user presses Space/Enter or taps. Returns false if aborted.
  waitStart(html) {
    this.message(html + '<small>Press <b>Space</b> or tap to start · <b>Esc</b> or <b>✕ Stop</b> to cancel</small>');
    return new Promise(res => {
      this._startResolve = () => { this._startResolve = null; this.hideMsg(); res(!this.aborted); };
    });
  }

  // Calls frameFn(tSec) every animation frame for `dur` seconds. Resolves {aborted, t}.
  run(dur, frameFn) {
    return new Promise(res => {
      const t0 = performance.now();
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        if (this.aborted) return res({ aborted: true, t });
        if (t >= dur) return res({ aborted: false, t });
        frameFn(t);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  sleep(sec, frameFn = null) { return this.run(sec, frameFn || (() => {})); }

  // Fixation target: filled disc + cross-hair (Thaler et al. 2013 "ABC" target).
  target(x, y, sizePx = 14, color = null) {
    const c = this.ctx;
    const dark = this.isDark();
    const fg = color || (dark ? '#ffffff' : '#000000');
    const bgc = this.bg;
    const r = sizePx / 2;
    c.fillStyle = fg;
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = bgc; c.lineWidth = Math.max(1.5, r / 4);
    c.beginPath(); c.moveTo(x - r, y); c.lineTo(x + r, y); c.moveTo(x, y - r); c.lineTo(x, y + r); c.stroke();
    c.fillStyle = fg;
    c.beginPath(); c.arc(x, y, Math.max(1.5, r / 5), 0, Math.PI * 2); c.fill();
  }

  isDark() {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(this.bg);
    if (!m) return false;
    return (parseInt(m[1], 16) + parseInt(m[2], 16) + parseInt(m[3], 16)) / 3 < 110;
  }

  showGaze(on) { this.gaze.hidden = !on; }
  moveGaze(x, y) { this.gaze.style.transform = `translate(${x}px, ${y}px)`; }
}
