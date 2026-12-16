// Eye-region crops from the camera frame: 9-gaze photographs, zoomed "nystagmus" video, simulation drawings.
// Crops are shown in the examiner's view (as a camera facing the subject sees them: subject's right eye on the left).

// Rectangle around both eyes (incl. brows / lids), de-rotated for head roll. All values in video px.
export function eyeRegion(lm, W, H) {
  const a = lm[33], b = lm[263];
  const ax = a.x * W, ay = a.y * H, bx = b.x * W, by = b.y * H;
  const d = Math.hypot(bx - ax, by - ay);
  const ang = Math.atan2(by - ay, bx - ax);
  const w = d * 1.6, h = w * 0.42;
  // centre slightly above the canthal line so that brows and upper lids are included
  const up = 0.05 * d;
  return { cx: (ax + bx) / 2 + Math.sin(ang) * up, cy: (ay + by) / 2 - Math.cos(ang) * up, w, h, ang };
}

// Smooth a region over frames (keeps the head-stabilised crop steady without hiding eye movements).
export function smoothRegion(prev, cur, k = 0.25) {
  if (!prev) return { ...cur };
  const o = {};
  for (const key of ['cx', 'cy', 'w', 'h', 'ang']) o[key] = prev[key] + (cur[key] - prev[key]) * k;
  return o;
}

// Draw the region of `src` (video/canvas) into ctx rect (dx,dy,dw,dh). `mirrored` = source image is already mirrored.
export function drawRegion(ctx, src, box, dx, dy, dw, dh, mirrored = false) {
  ctx.save();
  ctx.beginPath(); ctx.rect(dx, dy, dw, dh); ctx.clip();
  ctx.translate(dx + dw / 2, dy + dh / 2);
  const s = Math.max(dw / box.w, dh / box.h);
  ctx.scale(mirrored ? -s : s, s);
  ctx.rotate(-box.ang);
  ctx.translate(-box.cx, -box.cy);
  ctx.drawImage(src, 0, 0);
  ctx.restore();
}

export function cropEyes(src, lm, W, H, mirrored, outW = 520, outH = 218) {
  const c = document.createElement('canvas');
  c.width = outW; c.height = outH;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, outW, outH);
  drawRegion(g, src, eyeRegion(lm, W, H), 0, 0, outW, outH, mirrored);
  return c;
}

// Schematic eyes for the mouse simulation (examiner's view). s: sample with H/V/openR/openL/pR/pL.
export function drawSchematicEyes(g, x, y, w, h, s) {
  g.save();
  g.fillStyle = '#d9b99b'; g.fillRect(x, y, w, h);
  const eyes = [{ cx: x + w * 0.27, H: s.HR ?? s.H, V: s.VR ?? s.V, open: s.openR ?? s.open, p: s.pR }, { cx: x + w * 0.73, H: s.HL ?? s.H, V: s.VL ?? s.V, open: s.openL ?? s.open, p: s.pL }];
  for (const e of eyes) {
    const ew = w * 0.32, eh = ew * 0.42 * Math.min(1.3, Math.max(0.05, (e.open || 0.3) / 0.3));
    const cy = y + h * 0.58;
    // brow
    g.strokeStyle = '#5b4030'; g.lineWidth = h * 0.05; g.lineCap = 'round';
    g.beginPath(); g.moveTo(e.cx - ew * 0.55, y + h * 0.2); g.quadraticCurveTo(e.cx, y + h * 0.08, e.cx + ew * 0.55, y + h * 0.2); g.stroke();
    g.save();
    g.beginPath(); g.ellipse(e.cx, cy, ew / 2, Math.max(1, eh / 2), 0, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#f8f6f2'; g.fillRect(e.cx - ew, cy - ew, ew * 2, ew * 2);
    // examiner's view: subject's right gaze moves the iris to image-left
    const ix = e.cx - (e.H || 0) * ew * 1.15, iy = cy + (e.V || 0) * ew * 1.15, ir = ew * 0.2;
    g.fillStyle = '#4f7a9a'; g.beginPath(); g.arc(ix, iy, ir, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#111'; g.beginPath(); g.arc(ix, iy, ir * Math.min(0.9, Math.max(0.15, Number.isFinite(e.p) ? e.p : 0.45)), 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(ix + ir * 0.35, iy - ir * 0.35, ir * 0.15, 0, Math.PI * 2); g.fill();
    g.restore();
    g.strokeStyle = '#6b4b3a'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(e.cx, cy, ew / 2, Math.max(1, eh / 2), 0, 0, Math.PI * 2); g.stroke();
  }
  g.restore();
}

export function schematicCanvas(s, outW = 520, outH = 218) {
  const c = document.createElement('canvas'); c.width = outW; c.height = outH;
  drawSchematicEyes(c.getContext('2d'), 0, 0, outW, outH, s);
  return c;
}

// ---------------------------------------------------------------- zoomed eye video (nystagmus recording)
// Records a head-stabilised close-up of both eyes with time, label and a scrolling horizontal/vertical trace.
export class EyeVideoRecorder {
  constructor(tracker, { label = '', subject = '', degOf = null, preview = null } = {}) {
    this.tracker = tracker; this.label = label; this.subject = subject; this.preview = preview;
    this.degOf = degOf || ((s) => ({ x: s.H * 60, y: s.V * 60 }));
    this.canvas = document.createElement('canvas');
    this.canvas.width = 960; this.canvas.height = 540;
    this.g = this.canvas.getContext('2d');
    this.box = null; this.trace = []; this.t0 = 0; this.rec = null; this.chunks = [];
  }
  static supported() { return !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream); }
  static mime() {
    for (const m of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']) if (MediaRecorder.isTypeSupported?.(m)) return m;
    return '';
  }
  start() {
    this.t0 = performance.now() / 1000;
    this.draw(this.tracker.latest);
    const stream = this.canvas.captureStream(30);
    const mimeType = EyeVideoRecorder.mime();
    this.rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 4e6 } : {});
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(1000);
    this.off = this.tracker.on((s) => this.draw(s));
  }
  async stop() {
    this.off?.();
    if (!this.rec) return null;
    await new Promise(r => { this.rec.onstop = r; this.rec.stop(); });
    const type = this.rec.mimeType || 'video/webm';
    this.rec = null;
    return new Blob(this.chunks, { type: type.split(';')[0] });
  }
  draw(s) {
    const g = this.g, W = 960, EH = 400;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, 540);
    const tr = this.tracker;
    if (s?.face) {
      if (tr.mode === 'camera' && s._lm && tr.video.videoWidth) {
        this.box = smoothRegion(this.box, eyeRegion(s._lm, tr.video.videoWidth, tr.video.videoHeight));
        drawRegion(g, tr.video, this.box, 0, 0, W, EH, tr.mirrored);
      } else drawSchematicEyes(g, 0, 0, W, EH, s);
      const d = this.degOf(s);
      this.trace.push({ t: performance.now() / 1000, x: s.valid ? d.x : NaN, y: s.valid ? d.y : NaN });
    } else {
      g.fillStyle = '#888'; g.font = '28px system-ui'; g.textAlign = 'center'; g.fillText('face not found', W / 2, EH / 2);
    }
    const now = performance.now() / 1000;
    while (this.trace.length && this.trace[0].t < now - 5) this.trace.shift();
    // trace strip
    const y0 = EH, h = 540 - EH;
    g.fillStyle = '#111'; g.fillRect(0, y0, W, h);
    g.strokeStyle = '#333'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y0 + h / 2); g.lineTo(W, y0 + h / 2); g.stroke();
    const line = (key, col) => {
      g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); let pen = false;
      for (const p of this.trace) {
        const v = p[key];
        if (!Number.isFinite(v)) { pen = false; continue; }
        const X = W - (now - p.t) / 5 * W, Y = y0 + h / 2 - Math.max(-h / 2 + 2, Math.min(h / 2 - 2, v * (h / 2) / 15));
        if (pen) g.lineTo(X, Y); else { g.moveTo(X, Y); pen = true; }
      }
      g.stroke();
    };
    line('x', '#4aa3ff'); line('y', '#ff8a3d');
    g.font = '15px system-ui'; g.textAlign = 'left'; g.fillStyle = '#4aa3ff'; g.fillText('horizontal (up = right)', 8, y0 + 18);
    g.fillStyle = '#ff8a3d'; g.fillText('vertical (up = down)', 200, y0 + 18);
    g.fillStyle = '#aaa'; g.textAlign = 'right'; g.fillText('±15° · last 5 s', W - 8, y0 + 18);
    // header
    g.fillStyle = '#0009'; g.fillRect(0, 0, W, 34);
    g.fillStyle = '#fff'; g.font = '18px system-ui'; g.textAlign = 'left';
    const el = (now - this.t0).toFixed(1).padStart(5, ' ');
    g.fillText(`${this.subject ? this.subject + ' · ' : ''}${this.label || 'eye video'}`, 10, 23);
    g.textAlign = 'right'; g.fillText(`${new Date().toLocaleTimeString()} · t = ${el} s · examiner's view (R eye on left)`, W - 10, 23);
    if (this.preview) {
      const p = this.preview, pg = p.getContext('2d');
      if (p.width !== W) { p.width = W; p.height = 540; }
      pg.drawImage(this.canvas, 0, 0);
    }
  }
}
