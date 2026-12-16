// Lightweight canvas trace plots with a hover crosshair read-out.
import { indexRange } from './analysis.js';

let PAL = null;   // fixed palette while rendering an export image
const css = (v) => (PAL && PAL[v]) || getComputedStyle(document.documentElement).getPropertyValue(v).trim();

// Off-screen copy of a trace plot (light palette) for PNG / PDF export.
export function plotImage(D, spec, unit, pal, w = 1000, h = 300) {
  const c = document.createElement('canvas');
  PAL = pal;
  try { render(c, null, D, spec, unit, spec.kind !== 'fix' && spec.kind !== 'okn', null, w, h, 2); } finally { PAL = null; }
  return c;
}

export function makePlot(container, D, spec, unit) {
  const box = document.createElement('div');
  box.className = 'plotbox';
  const showT = spec.kind !== 'fix' && spec.kind !== 'okn';
  box.innerHTML = `<h4>${spec.title}</h4>
    <div class="legend">
      <span><i style="background:${css('--series-1')}"></i>Both eyes</span>
      <span><i style="background:${css('--series-3')}"></i>Right eye</span>
      <span><i style="background:${css('--series-4')}"></i>Left eye</span>
      ${showT ? `<span><i style="background:${css('--series-2')}"></i>Target</span>` : ''}
      <span><i class="shade" style="background:${css('--critical')}"></i>Detected saccade / fast phase</span>
    </div>`;
  const c = document.createElement('canvas');
  c.className = 'plot';
  c.style.height = '300px';
  const tip = document.createElement('div');
  tip.className = 'plotTip';
  box.append(c, tip);
  container.append(box);
  const draw = (hoverX = null) => render(c, tip, D, spec, unit, showT, hoverX);
  requestAnimationFrame(() => draw());
  c.addEventListener('mousemove', (e) => { const r = c.getBoundingClientRect(); draw(e.clientX - r.left); });
  c.addEventListener('mouseleave', () => { tip.style.display = 'none'; draw(); });
  new ResizeObserver(() => draw()).observe(c);
  return c;
}

function render(c, tip, D, spec, unit, showT, hoverX, w0, h0, dpr0) {
  const dpr = dpr0 || Math.min(2, devicePixelRatio || 1);
  const Wc = w0 || c.clientWidth, Hc = h0 || c.clientHeight;
  if (!Wc) return;
  c.width = Wc * dpr; c.height = Hc * dpr;
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = css('--surface-1'); g.fillRect(0, 0, Wc, Hc);
  const [i0, i1] = indexRange(D, spec.t0, spec.t1);
  const L = 54, R = 12, T = 8, B = 26, gap = 18;
  const ph = (Hc - T - B - gap) / 2;
  const panels = [
    { key: 'x', tk: 'tx', r: 'xR', l: 'xL', top: T, label: `Horizontal ${unit}`, pos: 'R', neg: 'L' },
    { key: 'y', tk: 'ty', r: 'yR', l: 'yL', top: T + ph + gap, label: `Vertical ${unit}`, pos: 'D', neg: 'U' },
  ];
  const tx = (t) => L + (t - spec.t0) / (spec.t1 - spec.t0) * (Wc - L - R);
  const text2 = css('--text-secondary'), grid = css('--border');
  g.font = '11px system-ui, sans-serif';
  // saccade shading
  g.fillStyle = css('--critical') + '40';
  for (const [a, b] of spec.sacc || []) {
    if (b < spec.t0 || a > spec.t1) continue;
    const xa = tx(a), xb = Math.max(xa + 2, tx(b));
    for (const p of panels) g.fillRect(xa, p.top, xb - xa, ph);
  }
  for (const p of panels) {
    // robust range
    const vals = [];
    for (let i = i0; i < i1; i++) if (D.valid[i]) { vals.push(D[p.key][i]); if (showT && Number.isFinite(D[p.tk][i])) vals.push(D[p.tk][i]); }
    vals.sort((a, b) => a - b);
    let lo = vals.length ? vals[Math.floor(vals.length * 0.01)] : -5, hi = vals.length ? vals[Math.ceil(vals.length * 0.99) - 1] : 5;
    const mid = (lo + hi) / 2, span = Math.max(6, (hi - lo) * 1.15);
    lo = mid - span / 2; hi = mid + span / 2;
    p.lo = lo; p.hi = hi;
    // flip: positive (right / down) plotted upward for horizontal, downward for vertical (screen-like)
    const ty = p.key === 'x' ? (v) => p.top + (hi - v) / (hi - lo) * ph : (v) => p.top + (v - lo) / (hi - lo) * ph;
    p.ty = ty;
    // grid & ticks
    const step = niceStep(span / 4);
    g.strokeStyle = grid; g.lineWidth = 1; g.fillStyle = text2; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      const y = ty(v);
      g.globalAlpha = Math.abs(v) < 1e-9 ? 0.9 : 0.35;
      g.beginPath(); g.moveTo(L, y); g.lineTo(Wc - R, y); g.stroke();
      g.globalAlpha = 1;
      g.fillText(fmt(v), L - 6, y);
    }
    g.save(); g.translate(12, p.top + ph / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText(`${p.label}  (${p.neg}–${p.pos}+)`, 0, 0); g.restore();
    const line = (key, color, w, dash = []) => {
      g.strokeStyle = color; g.lineWidth = w; g.setLineDash(dash); g.lineJoin = 'round';
      g.beginPath(); let pen = false;
      for (let i = i0; i < i1; i++) {
        const v = D[key][i];
        const ok = key.startsWith('t') ? Number.isFinite(v) : (D.valid[i] && Number.isFinite(v));
        if (!ok) { pen = false; continue; }
        const X = tx(D.t[i]), Y = ty(v);
        if (pen) g.lineTo(X, Y); else { g.moveTo(X, Y); pen = true; }
      }
      g.stroke(); g.setLineDash([]);
    };
    g.save(); g.beginPath(); g.rect(L, p.top, Wc - L - R, ph); g.clip();
    line(p.r, css('--series-3'), 1, []);
    line(p.l, css('--series-4'), 1, []);
    if (showT) line(p.tk, css('--series-2'), 2, [6, 4]);
    line(p.key, css('--series-1'), 2);
    g.restore();
  }
  // time axis
  g.fillStyle = text2; g.textAlign = 'center'; g.textBaseline = 'top';
  const dur = spec.t1 - spec.t0, tstep = niceStep(dur / 8);
  for (let s = 0; s <= dur + 1e-9; s += tstep) g.fillText(`${fmt(s)} s`, tx(spec.t0 + s), Hc - B + 8);
  // hover
  if (tip && hoverX != null && hoverX > L && hoverX < Wc - R) {
    const t = spec.t0 + (hoverX - L) / (Wc - L - R) * (spec.t1 - spec.t0);
    let best = -1, bd = Infinity;
    for (let i = i0; i < i1; i++) { const d = Math.abs(D.t[i] - t); if (d < bd) { bd = d; best = i; } }
    if (best >= 0) {
      const X = tx(D.t[best]);
      g.strokeStyle = css('--text-secondary'); g.lineWidth = 1;
      g.beginPath(); g.moveTo(X, T); g.lineTo(X, Hc - B); g.stroke();
      for (const p of panels) if (D.valid[best]) {
        g.fillStyle = css('--series-1'); g.strokeStyle = css('--surface-1'); g.lineWidth = 2;
        g.beginPath(); g.arc(X, p.ty(D[p.key][best]), 4, 0, Math.PI * 2); g.fill(); g.stroke();
      }
      const v = (a) => Number.isFinite(a) ? a.toFixed(1) : '–';
      tip.innerHTML = `t = ${(D.t[best] - spec.t0).toFixed(2)} s<br>H ${v(D.x[best])}${unit} (R ${v(D.xR[best])}, L ${v(D.xL[best])})<br>V ${v(D.y[best])}${unit}` +
        (showT ? `<br>Target ${v(D.tx[best])}, ${v(D.ty[best])}` : '') + (D.valid[best] ? '' : '<br><i>blink / no face</i>');
      tip.style.display = 'block';
      tip.style.left = `${Math.min(X + 12, Wc - 190)}px`;
      tip.style.top = `${40}px`;
    }
  }
}

function niceStep(x) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, x))));
  const m = x / p;
  return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
}
const fmt = (v) => Math.abs(v) < 1e-9 ? '0' : (Math.abs(v) >= 10 || Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1));

// Calibration / validation scatter: targets (rings) and median gaze estimates (dots).
export function drawCalPlot(c, pts, W, H) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const Wc = c.clientWidth, Hc = c.clientHeight || 220;
  c.width = Wc * dpr; c.height = Hc * dpr;
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = css('--surface-2'); g.fillRect(0, 0, Wc, Hc);
  const s = Math.min(Wc / W, Hc / H) * 0.95, ox = (Wc - W * s) / 2, oy = (Hc - H * s) / 2;
  g.strokeStyle = css('--border'); g.strokeRect(ox, oy, W * s, H * s);
  for (const p of pts) {
    const X = ox + p.x * s, Y = oy + p.y * s;
    if (Number.isFinite(p.gx)) {
      g.strokeStyle = css('--text-secondary'); g.lineWidth = 1;
      g.beginPath(); g.moveTo(X, Y); g.lineTo(ox + p.gx * s, oy + p.gy * s); g.stroke();
      g.fillStyle = css('--series-1'); g.beginPath(); g.arc(ox + p.gx * s, oy + p.gy * s, 4, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = css('--series-2'); g.lineWidth = 2; g.beginPath(); g.arc(X, Y, 6, 0, Math.PI * 2); g.stroke();
  }
  g.fillStyle = css('--text-secondary'); g.font = '11px system-ui'; g.textAlign = 'left'; g.textBaseline = 'top';
  g.fillText('○ target   ● gaze estimate', 8, 6);
}
