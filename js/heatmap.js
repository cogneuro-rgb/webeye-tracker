// Gaze heatmap: density estimation, colourisation, fixation detection, scan-path and replay video.

// Sequential ramp (light → dark, yellow → red), alpha grows with density.
const STOPS = [[0, [255, 230, 120]], [0.35, [242, 166, 0]], [0.6, [244, 114, 48]], [0.82, [236, 70, 71]], [1, [150, 0, 30]]];
const LUT = (() => {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let k = 0; while (k < STOPS.length - 2 && v > STOPS[k + 1][0]) k++;
    const [a, ca] = STOPS[k], [b, cb] = STOPS[k + 1];
    const w = Math.min(1, Math.max(0, (v - a) / (b - a)));
    for (let c = 0; c < 3; c++) lut[i * 4 + c] = ca[c] + (cb[c] - ca[c]) * w;
    lut[i * 4 + 3] = v < 0.04 ? 0 : Math.min(255, 60 + v * 260);
  }
  return lut;
})();

// Density grid accumulating Gaussian kernels; can be extended incrementally (replay).
export class Density {
  constructor(w, h, radiusPx) {
    this.scale = Math.min(1, 480 / Math.max(w, h));
    this.gw = Math.max(1, Math.round(w * this.scale)); this.gh = Math.max(1, Math.round(h * this.scale));
    this.grid = new Float32Array(this.gw * this.gh);
    this.sigma = Math.max(1, radiusPx * this.scale / 2);
    const r = Math.ceil(this.sigma * 3);
    this.r = r;
    this.kernel = new Float32Array((2 * r + 1) ** 2);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) this.kernel[(y + r) * (2 * r + 1) + (x + r)] = Math.exp(-(x * x + y * y) / (2 * this.sigma ** 2));
    this.max = 0;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.gw; this.canvas.height = this.gh;
  }
  add(x, y, w = 1) {
    const cx = Math.round(x * this.scale), cy = Math.round(y * this.scale), r = this.r, K = 2 * r + 1;
    if (cx < -r || cy < -r || cx >= this.gw + r || cy >= this.gh + r) return;
    for (let dy = -r; dy <= r; dy++) {
      const yy = cy + dy; if (yy < 0 || yy >= this.gh) continue;
      for (let dx = -r; dx <= r; dx++) {
        const xx = cx + dx; if (xx < 0 || xx >= this.gw) continue;
        const idx = yy * this.gw + xx;
        const v = this.grid[idx] + w * this.kernel[(dy + r) * K + dx + r];
        this.grid[idx] = v;
        if (v > this.max) this.max = v;
      }
    }
  }
  colorize() {
    const ctx = this.canvas.getContext('2d');
    const img = ctx.createImageData(this.gw, this.gh);
    const m = this.max || 1;
    for (let i = 0; i < this.grid.length; i++) {
      const k = Math.min(255, Math.round(this.grid[i] / m * 255)) * 4;
      img.data[i * 4] = LUT[k]; img.data[i * 4 + 1] = LUT[k + 1]; img.data[i * 4 + 2] = LUT[k + 2]; img.data[i * 4 + 3] = LUT[k + 3];
    }
    ctx.putImageData(img, 0, 0);
    return this.canvas;
  }
}

// I-DT fixation detection on normalised coordinates. dispersion in px of the base image.
export function detectFixations(samples, bw, bh, dispPx, minDur = 0.1) {
  const pts = samples.filter(s => s.valid && Number.isFinite(s.u));
  const fix = [];
  let i = 0;
  while (i < pts.length) {
    let j = i;
    while (j < pts.length && pts[j].t - pts[i].t < minDur) j++;
    if (j >= pts.length) break;
    const disp = (a, b) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let k = a; k <= b; k++) { const x = pts[k].u * bw, y = pts[k].v * bh; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      return (x1 - x0) + (y1 - y0);
    };
    if (disp(i, j) <= dispPx) {
      while (j + 1 < pts.length && disp(i, j + 1) <= dispPx && pts[j + 1].t - pts[j].t < 0.15) j++;
      let su = 0, sv = 0;
      for (let k = i; k <= j; k++) { su += pts[k].u; sv += pts[k].v; }
      fix.push({ u: su / (j - i + 1), v: sv / (j - i + 1), t0: pts[i].t, t1: pts[j].t, dur: pts[j].t - pts[i].t, n: j - i + 1 });
      i = j + 1;
    } else i++;
  }
  return fix;
}

export function baseSize(session, img) {
  if (img) return { w: img.naturalWidth || img.width, h: img.naturalHeight || img.height };
  return { w: Math.round(session.rect.w), h: Math.round(session.rect.h) };
}

// radius in base-image px for a visual angle
export function radiusPx(session, bw, deg) {
  return deg * session.pxPerDeg * (bw / session.rect.w);
}

export function renderHeatmap(canvas, session, img, opt) {
  const { w: bw, h: bh } = baseSize(session, img);
  const maxW = 2400, k = Math.min(1, maxW / bw);
  canvas.width = Math.round(bw * k); canvas.height = Math.round(bh * k);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(k, 0, 0, k, 0, 0);
  if (!opt.transparent) {
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, bw, bh);
    if (img && !opt.hideImg) ctx.drawImage(img, 0, 0, bw, bh);
    if (opt.hideImg || !img) { ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, bw, bh); }
  }
  const rpx = radiusPx(session, bw, opt.radiusDeg);
  const dens = new Density(bw, bh, rpx);
  const fix = detectFixations(session.samples, bw, bh, radiusPx(session, bw, 1.5), 0.1);
  if (opt.mode === 'fix') for (const f of fix) dens.add(f.u * bw, f.v * bh, f.dur);
  else {
    const S = session.samples;
    for (let i = 0; i < S.length; i++) {
      const s = S[i]; if (!s.valid || !Number.isFinite(s.u)) continue;
      const dt = i ? Math.min(0.1, s.t - S[i - 1].t) : 0.033;
      dens.add(s.u * bw, s.v * bh, dt);
    }
  }
  ctx.globalAlpha = opt.opacity;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(dens.colorize(), 0, 0, bw, bh);
  ctx.globalAlpha = 1;
  if (opt.scan) drawScanpath(ctx, fix, bw, bh);
  return { fix };
}

export function drawScanpath(ctx, fix, bw, bh) {
  const u = Math.max(bw, bh) / 1000;
  ctx.lineWidth = 2 * u; ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  fix.forEach((f, i) => { const x = f.u * bw, y = f.v * bh; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.stroke();
  fix.forEach((f, i) => {
    const x = f.u * bw, y = f.v * bh, r = (6 + Math.sqrt(f.dur * 1000) * 0.9) * u;
    ctx.fillStyle = 'rgba(37,125,224,0.55)'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `600 ${Math.round(11 * u + 3)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), x, y);
  });
}

// Animated replay (cumulative heatmap + moving gaze point + trail) recorded to WebM.
export async function recordReplay(canvas, session, img, opt, onProgress) {
  const { w: bw, h: bh } = baseSize(session, img);
  const k = Math.min(1, 1280 / bw);
  canvas.width = Math.round(bw * k) & ~1; canvas.height = Math.round(bh * k) & ~1;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const dens = new Density(W, H, radiusPx(session, bw, opt.radiusDeg) * k);
  const S = session.samples.filter(s => Number.isFinite(s.u));
  const dur = S.length ? S[S.length - 1].t : 0;
  const speed = dur > 60 ? 2 : 1;
  const stream = canvas.captureStream(30);
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(m => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6e6 });
  const chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.start(500);
  let idx = 0;
  const t0 = performance.now();
  await new Promise(resolve => {
    const frame = () => {
      const t = (performance.now() - t0) / 1000 * speed;
      while (idx < S.length && S[idx].t <= t) {
        const s = S[idx];
        if (s.valid) dens.add(s.u * W, s.v * H, idx ? Math.min(0.1, s.t - S[idx - 1].t) : 0.033);
        idx++;
      }
      ctx.fillStyle = '#111'; ctx.fillRect(0, 0, W, H);
      if (img) ctx.drawImage(img, 0, 0, W, H);
      ctx.globalAlpha = opt.opacity; ctx.drawImage(dens.colorize(), 0, 0, W, H); ctx.globalAlpha = 1;
      // trail of the last 0.8 s
      ctx.strokeStyle = 'rgba(37,125,224,0.9)'; ctx.lineWidth = 3; ctx.beginPath();
      let pen = false;
      for (let j = idx - 1; j >= 0 && t - S[j].t < 0.8; j--) {
        if (!S[j].valid) { pen = false; continue; }
        const x = S[j].u * W, y = S[j].v * H; pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true;
      }
      ctx.stroke();
      const cur = S[Math.max(0, idx - 1)];
      if (cur?.valid) {
        ctx.fillStyle = 'rgba(255,46,136,0.9)'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cur.u * W, cur.v * H, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(8, H - 34, 150, 26);
      ctx.fillStyle = '#fff'; ctx.font = '15px system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(`t = ${Math.min(t, dur).toFixed(1)} s${speed > 1 ? ` (${speed}×)` : ''}`, 16, H - 21);
      onProgress?.(Math.min(1, t / dur));
      if (t > dur + 0.8) return resolve();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await new Promise(r => { rec.onstop = r; rec.stop(); });
  return new Blob(chunks, { type: mime.split(';')[0] });
}
