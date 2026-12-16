// Figures for the clinical modules: 9-gaze photo grid, eye-position map, Hess/Lancaster diplopia chart, time series.
// Every figure can be drawn with the page theme (on screen) or a fixed light palette (PNG / PDF export).
import { GAZE9, diplopiaCharts } from './analysis2.js';
import { drawSVV } from './analysis3.js';

export const LIGHT = {
  '--surface-1': '#ffffff', '--surface-2': '#eceef1', '--border': '#d2d6dc', '--text-primary': '#191919', '--text-secondary': '#5c6168',
  '--series-1': '#257de0', '--series-2': '#f47230', '--series-3': '#00b894', '--series-4': '#6a4ce2',
  '--good': '#008a17', '--warning': '#a86f00', '--critical': '#dc3c3d',
};
const themePal = () => { const cs = getComputedStyle(document.documentElement); return new Proxy({}, { get: (_, k) => cs.getPropertyValue(k).trim() || LIGHT[k] }); };
const fin = Number.isFinite;
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

function setup(canvas, w, h, dpr) {
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return g;
}
function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, x)))); const m = x / p; return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p; }
const fmt = (v) => (Math.abs(v) < 1e-9 ? '0' : Math.abs(v) >= 10 || Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1));
const alpha = (hex, a) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex + Math.round(a * 255).toString(16).padStart(2, '0') : hex);

// Renders a figure into `canvas`. opts: {pal, width, dpr}. Returns a promise (photos load asynchronously).
export async function renderFigure(canvas, res, fig, opts = {}) {
  const pal = opts.pal || themePal();
  const dpr = opts.dpr || Math.min(2, devicePixelRatio || 1);
  if (fig.kind === 'series') return drawSeries(canvas, fig, pal, opts.width || Math.max(300, canvas.parentElement?.clientWidth || 900), dpr);
  if (fig.kind === 'gaze9') return drawGaze9(canvas, res, pal, dpr);
  if (fig.kind === 'gaze9map') return drawGaze9Map(canvas, fig, pal, dpr);
  if (fig.kind === 'hess') return drawHess(canvas, res, pal, dpr);
  if (fig.kind === 'svv') { const g = setup(canvas, 520, 420, dpr); return drawSVV(g, fig, pal, 520, 420); }
}

// ---------------------------------------------------------------- time series
function drawSeries(canvas, fig, pal, w, dpr) {
  const h = 270;
  const g = setup(canvas, w, h, dpr);
  g.fillStyle = pal['--surface-1']; g.fillRect(0, 0, w, h);
  const L = 50, R = 12, T = 28, B = 26;
  const t0 = fig.t0, t1 = fig.t1 > fig.t0 ? fig.t1 : fig.t0 + 1;
  const X = (t) => L + (t - t0) / (t1 - t0) * (w - L - R);
  const vals = [];
  for (const ln of fig.lines) for (let i = 0; i < ln.t.length; i++) if (ln.t[i] >= t0 && ln.t[i] <= t1 && fin(ln.y[i])) vals.push(ln.y[i]);
  vals.sort((a, b) => a - b);
  let lo = vals.length ? vals[Math.floor(vals.length * 0.005)] : 0, hi = vals.length ? vals[Math.ceil(vals.length * 0.995) - 1] : 1;
  const span0 = Math.max(hi - lo, fig.minSpan || 0.5);
  const mid = (lo + hi) / 2; lo = mid - span0 * 0.6; hi = mid + span0 * 0.6;
  const Y = (v) => T + (hi - v) / (hi - lo) * (h - T - B);
  g.font = '11px system-ui, sans-serif';
  for (const s of fig.shades || []) {
    if (s.b < t0 || s.a > t1) continue;
    g.fillStyle = alpha(pal[s.color || '--series-2'], 0.18);
    g.fillRect(X(Math.max(t0, s.a)), T, Math.max(1.5, X(Math.min(t1, s.b)) - X(Math.max(t0, s.a))), h - T - B);
  }
  const step = niceStep((hi - lo) / 4);
  g.strokeStyle = pal['--border']; g.fillStyle = pal['--text-secondary']; g.textAlign = 'right'; g.textBaseline = 'middle'; g.lineWidth = 1;
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    g.globalAlpha = 0.5; g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(w - R, Y(v)); g.stroke(); g.globalAlpha = 1;
    g.fillText(fmt(v), L - 6, Y(v));
  }
  g.save(); g.translate(12, T + (h - T - B) / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText(fig.yLabel || '', 0, 0); g.restore();
  const tstep = niceStep((t1 - t0) / 8);
  g.textAlign = 'center'; g.textBaseline = 'top';
  const base = fig.relTime ? 0 : t0;
  for (let s = Math.ceil((t0 - base) / tstep) * tstep; base + s <= t1 + 1e-9; s += tstep) g.fillText(`${fmt(s)} s`, X(base + s), h - B + 7);
  g.save(); g.beginPath(); g.rect(L, T, w - L - R, h - T - B); g.clip();
  for (const ln of fig.lines) {
    g.strokeStyle = pal[ln.color] || ln.color; g.lineWidth = ln.width || 1.6; g.lineJoin = 'round';
    g.beginPath(); let pen = false, lastT = -Infinity;
    for (let i = 0; i < ln.t.length; i++) {
      const v = ln.y[i], tt = ln.t[i];
      if (!fin(v) || tt < t0 || tt > t1 || tt - lastT > 0.35) pen = false;
      if (!fin(v) || tt < t0 || tt > t1) continue;
      if (pen) g.lineTo(X(tt), Y(v)); else { g.moveTo(X(tt), Y(v)); pen = true; }
      lastT = tt;
    }
    g.stroke();
  }
  for (const m of fig.marks || []) {
    g.strokeStyle = pal[m.color] || pal['--critical']; g.setLineDash([4, 3]); g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(X(m.t), T); g.lineTo(X(m.t), h - B); g.stroke(); g.setLineDash([]);
    g.fillStyle = g.strokeStyle; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(m.label, X(m.t) + 3, T + 2);
  }
  g.restore();
  // legend
  let lx = L; g.textAlign = 'left'; g.textBaseline = 'middle';
  for (const ln of fig.lines) {
    g.fillStyle = pal[ln.color] || ln.color; g.fillRect(lx, 11, 14, 3);
    g.fillStyle = pal['--text-secondary']; g.fillText(ln.label, lx + 18, 12);
    lx += 26 + g.measureText(ln.label).width;
  }
}

// ---------------------------------------------------------------- 9 gaze photographs
// Examiner's view: the subject's right gaze appears in the left column (as a camera facing the subject sees it).
export const GRID9 = [['UR', 'U', 'UL'], ['R', 'C', 'L'], ['DR', 'D', 'DL']];
async function drawGaze9(canvas, res, pal, dpr) {
  const cw = 520, ch = 218, pad = 8, head = 64, foot = 26;
  const w = 3 * cw + 4 * pad, h = head + 3 * ch + 4 * pad + foot;
  const g = setup(canvas, w, h, Math.min(dpr, 1.5));
  g.fillStyle = pal['--surface-1']; g.fillRect(0, 0, w, h);
  g.fillStyle = pal['--text-primary']; g.font = '600 22px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
  g.fillText('Nine diagnostic positions of gaze', pad + 4, 10);
  g.font = '14px system-ui, sans-serif'; g.fillStyle = pal['--text-secondary'];
  const sub = [res.subject?.id && `Subject ${res.subject.id}`, res.subject?.age && `age ${res.subject.age}`, new Date(res.created).toLocaleString()].filter(Boolean).join(' · ');
  g.fillText(`${sub} · examiner's view (subject's right eye on the left; right-gaze photos in the left column)`, pad + 4, 40);
  const imgs = {};
  await Promise.all(Object.entries(res.photos || {}).map(async ([k, src]) => { try { imgs[k] = await loadImg(src); } catch { /* skip */ } }));
  GRID9.forEach((row, r) => row.forEach((key, c) => {
    const x = pad + c * (cw + pad), y = head + pad + r * (ch + pad);
    g.fillStyle = '#222'; g.fillRect(x, y, cw, ch);
    if (imgs[key]) g.drawImage(imgs[key], x, y, cw, ch);
    else { g.fillStyle = '#888'; g.font = '16px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('no image', x + cw / 2, y + ch / 2); }
    const p = GAZE9[key];
    // label bar
    g.fillStyle = '#000000b0'; g.fillRect(x, y + ch - 44, cw, 44);
    g.fillStyle = '#fff'; g.font = '600 17px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillText(p.name, x + 10, y + ch - 24);
    g.font = '13px system-ui, sans-serif'; g.fillStyle = '#ddd';
    g.fillText(key === 'C' ? 'straight ahead' : p.yoke, x + 10, y + ch - 7);
    // gaze-direction arrow (examiner's view: subject's right points left)
    if (key !== 'C') {
      const ax = x + cw - 30, ay = y + 28, dx = -p.sx, dy = p.sy, n = Math.hypot(dx, dy);
      g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 3;
      g.beginPath(); g.arc(ax, ay, 20, 0, Math.PI * 2); g.fillStyle = '#00000080'; g.fill();
      const ex = ax + dx / n * 13, ey = ay + dy / n * 13, sx = ax - dx / n * 11, sy = ay - dy / n * 11;
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex, ey); g.stroke();
      const a = Math.atan2(ey - sy, ex - sx);
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex - 8 * Math.cos(a - 0.5), ey - 8 * Math.sin(a - 0.5)); g.lineTo(ex - 8 * Math.cos(a + 0.5), ey - 8 * Math.sin(a + 0.5)); g.fill();
    }
  }));
  g.fillStyle = pal['--text-secondary']; g.font = '12px system-ui'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText('WebEye webcam eye tracker – screening photographs, not a diagnostic record. R = right, L = left; SR/IR superior/inferior rectus, IO/SO inferior/superior oblique.', pad + 4, h - foot / 2);
}

// ---------------------------------------------------------------- 9-gaze eye-position map (subject's view)
function drawGaze9Map(canvas, fig, pal, dpr) {
  const w = 640, h = 440;
  const g = setup(canvas, w, h, dpr);
  g.fillStyle = pal['--surface-1']; g.fillRect(0, 0, w, h);
  const pts = fig.pts || [];
  let m = 5;
  for (const p of pts) for (const v of [p.tx, p.ty, p.R.x, p.R.y, p.L.x, p.L.y]) if (fin(v)) m = Math.max(m, Math.abs(v));
  m = Math.ceil((m * 1.15) / 5) * 5;
  const cx = w / 2, cy = h / 2 + 8, s = Math.min((w - 60) / 2, (h - 60) / 2) / m;
  g.strokeStyle = pal['--border']; g.lineWidth = 1; g.fillStyle = pal['--text-secondary']; g.font = '11px system-ui'; g.textAlign = 'center'; g.textBaseline = 'top';
  for (let v = -m; v <= m; v += 5) {
    g.globalAlpha = v === 0 ? 0.9 : 0.35;
    g.beginPath(); g.moveTo(cx + v * s, cy - m * s); g.lineTo(cx + v * s, cy + m * s); g.stroke();
    g.beginPath(); g.moveTo(cx - m * s, cy + v * s); g.lineTo(cx + m * s, cy + v * s); g.stroke();
    g.globalAlpha = 1;
    if (v) { g.fillText(`${v}°`, cx + v * s, cy + m * s + 4); }
  }
  g.textAlign = 'left'; g.fillText('subject\'s left', cx - m * s, 6); g.textAlign = 'right'; g.fillText('subject\'s right', cx + m * s, 6);
  g.textAlign = 'center'; g.fillText('up', cx, cy - m * s - 14);
  for (const p of pts) {
    if (![p.R.x, p.R.y, p.L.x, p.L.y].every(fin)) continue;
    const rx = cx + p.R.x * s, ry = cy + p.R.y * s, lx = cx + p.L.x * s, ly = cy + p.L.y * s;
    g.strokeStyle = pal['--text-secondary']; g.lineWidth = 1; g.setLineDash([3, 3]);
    if (fin(p.tx) && fin(p.ty)) {
      const tx = cx + p.tx * s, ty = cy + p.ty * s;
      g.beginPath(); g.moveTo(tx, ty); g.lineTo(rx, ry); g.moveTo(tx, ty); g.lineTo(lx, ly); g.stroke(); g.setLineDash([]);
      g.strokeStyle = pal['--text-primary']; g.lineWidth = 2;
      g.beginPath(); g.moveTo(tx - 7, ty); g.lineTo(tx + 7, ty); g.moveTo(tx, ty - 7); g.lineTo(tx, ty + 7); g.stroke();
    } else { g.beginPath(); g.moveTo(rx, ry); g.lineTo(lx, ly); g.stroke(); g.setLineDash([]); }
    g.fillStyle = pal['--series-3']; g.beginPath(); g.arc(rx, ry, 5.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = pal['--series-4']; g.fillRect(lx - 5, ly - 5, 10, 10);
  }
  g.font = '12px system-ui'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillStyle = pal['--text-primary']; g.fillText('+ target', 10, h - 14);
  g.fillStyle = pal['--series-3']; g.fillText('● right eye', 80, h - 14);
  g.fillStyle = pal['--series-4']; g.fillText('■ left eye', 170, h - 14);
  g.fillStyle = pal['--text-secondary']; g.fillText(`eye-in-head ${fig.unit || '°'} relative to primary`, 260, h - 14);
}

// ---------------------------------------------------------------- Hess / Lancaster chart (subject's view)
function drawHess(canvas, res, pal, dpr) {
  const charts = diplopiaCharts(res);
  const pw = 500, ph = 470, w = pw * 2 + 30, h = ph + 40;
  const g = setup(canvas, w, h, dpr);
  g.fillStyle = pal['--surface-1']; g.fillRect(0, 0, w, h);
  let m = 10;
  for (const p of res.points || []) m = Math.max(m, Math.abs(p.tx), Math.abs(p.ty), fin(p.cx) ? Math.abs(p.cx) : 0, fin(p.cy) ? Math.abs(p.cy) : 0);
  m = Math.ceil((m + 3) / 5) * 5;
  const order = ['R', 'UR', 'U', 'UL', 'L', 'DL', 'D', 'DR'];
  // Hess convention: left-eye chart on the left
  ['L', 'R'].forEach((eye, k) => {
    const ox = 10 + k * (pw + 10), oy = 30;
    const cx = ox + pw / 2, cy = oy + ph / 2 - 10, s = (Math.min(pw, ph) - 70) / 2 / m;
    const ch = charts[eye];
    const col = pal[eye === 'R' ? '--series-3' : '--series-4'];
    g.strokeStyle = pal['--border']; g.lineWidth = 1; g.fillStyle = pal['--text-secondary']; g.font = '10px system-ui'; g.textAlign = 'center'; g.textBaseline = 'top';
    for (let v = -m; v <= m; v += 5) {
      g.globalAlpha = v === 0 ? 0.9 : 0.4;
      g.beginPath(); g.moveTo(cx + v * s, cy - m * s); g.lineTo(cx + v * s, cy + m * s); g.stroke();
      g.beginPath(); g.moveTo(cx - m * s, cy + v * s); g.lineTo(cx + m * s, cy + v * s); g.stroke();
      g.globalAlpha = 1;
      if (v && v % 10 === 0) g.fillText(`${v}°`, cx + v * s, cy + m * s + 3);
    }
    g.font = '600 15px system-ui'; g.fillStyle = pal['--text-primary']; g.textBaseline = 'top';
    g.fillText(`${eye === 'R' ? 'Right' : 'Left'} eye${ch ? ` (${ch.fixEye === 'R' ? 'right' : 'left'} eye fixing)` : ' – not recorded'}`, cx, oy - 24);
    g.font = '600 13px system-ui'; g.fillStyle = pal['--text-secondary']; g.textBaseline = 'middle';
    const nasalRight = eye === 'L';
    g.fillText(nasalRight ? 'T' : 'N', cx - m * s - 12, cy); g.fillText(nasalRight ? 'N' : 'T', cx + m * s + 12, cy);
    if (!ch) return;
    const P = (k2) => ch.pts[k2];
    // expected (target) outline
    g.strokeStyle = pal['--text-secondary']; g.setLineDash([4, 4]); g.lineWidth = 1;
    g.beginPath(); order.forEach((k2, i) => { const p = P(k2); if (!p) return; const X = cx + p.tx * s, Y = cy + p.ty * s; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath(); g.stroke(); g.setLineDash([]);
    // plotted outline
    const pl = order.map(P).filter(p => p?.dev);
    if (pl.length >= 3) {
      g.strokeStyle = col; g.lineWidth = 2.5; g.fillStyle = alpha(col, 0.12);
      g.beginPath(); pl.forEach((p, i) => { const X = cx + p.cx * s, Y = cy + p.cy * s; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath(); g.fill(); g.stroke();
    }
    for (const p of Object.values(ch.pts)) {
      const X = cx + p.tx * s, Y = cy + p.ty * s;
      g.fillStyle = pal['--text-primary']; g.beginPath(); g.arc(X, Y, 3, 0, Math.PI * 2); g.fill();
      if (!p.dev) { g.strokeStyle = pal['--critical']; g.lineWidth = 2; g.beginPath(); g.moveTo(X - 6, Y - 6); g.lineTo(X + 6, Y + 6); g.moveTo(X + 6, Y - 6); g.lineTo(X - 6, Y + 6); g.stroke(); continue; }
      const PX = cx + p.cx * s, PY = cy + p.cy * s;
      g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath(); g.moveTo(X, Y); g.lineTo(PX, PY); g.stroke();
      g.fillStyle = col; g.beginPath(); g.arc(PX, PY, 5, 0, Math.PI * 2); g.fill();
      if (fin(p.rot) && Math.abs(p.rot) >= 1) {
        g.save(); g.translate(PX, PY); g.rotate(p.rot * Math.PI / 180); g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(-12, 0); g.lineTo(12, 0); g.stroke(); g.restore();
      }
    }
  });
  g.font = '11px system-ui'; g.fillStyle = pal['--text-secondary']; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText('● = where the eye points (cursor) · small black dots = targets · dashed = expected outline · N/T = nasal/temporal · subject\'s view', 12, h - 12);
}
