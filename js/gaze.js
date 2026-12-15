// Screen geometry, gaze mapping model (polynomial ridge regression) and filters.

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Approximate eye rotation (deg) from iris offset expressed in eye-widths.
// Palpebral fissure ≈ 30 mm, eyeball radius ≈ 12 mm  ->  offset_mm = 12·sin(θ).
const EYE_WIDTH_OVER_RADIUS = 2.5;
export const approxDeg = (raw) => Math.asin(clamp(raw * EYE_WIDTH_OVER_RADIUS, -1, 1)) * R2D;
export const approxRaw = (deg) => Math.sin(deg * D2R) / EYE_WIDTH_OVER_RADIUS;

export class Geometry {
  constructor() {
    this.pxPerMm = 96 / 25.4;   // CSS px per mm (nominal until the card calibration is done)
    this.distMm = 550;
    this.cardDone = false;
    try { Object.assign(this, JSON.parse(localStorage.getItem('webeye.geom') || '{}')); } catch {}
  }
  save() { localStorage.setItem('webeye.geom', JSON.stringify({ pxPerMm: this.pxPerMm, distMm: this.distMm, cardDone: this.cardDone })); }
  // x,y are CSS px in a viewport of size W×H; the eye is assumed opposite the screen centre.
  degX(x, W) { return Math.atan((x - W / 2) / this.pxPerMm / this.distMm) * R2D; }
  degY(y, H) { return Math.atan((y - H / 2) / this.pxPerMm / this.distMm) * R2D; }
  pxX(deg, W) { return W / 2 + Math.tan(deg * D2R) * this.distMm * this.pxPerMm; }
  pxY(deg, H) { return H / 2 + Math.tan(deg * D2R) * this.distMm * this.pxPerMm; }
  pxPerDeg() { return Math.tan(D2R) * this.distMm * this.pxPerMm; }
  snapshot() { return { pxPerMm: this.pxPerMm, distMm: this.distMm, cardDone: this.cardDone }; }
}

// Solve (AᵀA + λI)β = Aᵀy for several right-hand sides.
function ridge(rows, ys, lambda = 1e-3) {
  const p = rows[0].length;
  const M = Array.from({ length: p }, () => new Float64Array(p));
  const B = ys.map(() => new Float64Array(p));
  rows.forEach((r, n) => {
    for (let i = 0; i < p; i++) {
      for (let j = 0; j < p; j++) M[i][j] += r[i] * r[j];
      ys.forEach((y, k) => { B[k][i] += r[i] * y[n]; });
    }
  });
  for (let i = 1; i < p; i++) M[i][i] += lambda * rows.length;
  return B.map(b => gaussSolve(M.map(r => Array.from(r)), Array.from(b)));
}
function gaussSolve(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]]; [b[c], b[piv]] = [b[piv], b[c]];
    const d = A[c][c] || 1e-12;
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = A[r][c] / d;
      if (!f) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  return b.map((v, i) => v / (A[i][i] || 1e-12));
}

const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))) || 1e-6; };
export const median = a => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export class GazeModel {
  constructor() { this.reset(); }
  reset() { this.m = null; this.offset = { x: 0, y: 0 }; }
  get calibrated() { return !!this.m; }

  // pts: [{H,V,HR,HL,VR,VL,x,y}] (one robust median per calibration target)
  fit(pts, meta = {}) {
    const H = pts.map(p => p.H), V = pts.map(p => p.V);
    const norm = { mh: mean(H), sh: sd(H), mv: mean(V), sv: sd(V) };
    const quad = pts.length >= 9;
    const feats = (h, v) => {
      const a = (h - norm.mh) / norm.sh, b = (v - norm.mv) / norm.sv;
      return quad ? [1, a, b, a * b, a * a, b * b] : [1, a, b];
    };
    const rows = pts.map(p => feats(p.H, p.V));
    const [cx, cy] = ridge(rows, [pts.map(p => p.x), pts.map(p => p.y)], quad ? 5e-3 : 1e-4);
    // per-eye linear maps (used for monocular traces)
    const eyeFit = (hk, vk) => {
      const hh = pts.map(p => p[hk]), vv = pts.map(p => p[vk]);
      const n = { mh: mean(hh), sh: sd(hh), mv: mean(vv), sv: sd(vv) };
      const r = pts.map(p => [1, (p[hk] - n.mh) / n.sh, (p[vk] - n.mv) / n.sv]);
      const [ex, ey] = ridge(r, [pts.map(p => p.x), pts.map(p => p.y)], 1e-4);
      return { n, ex, ey };
    };
    this.m = { norm, quad, cx, cy, R: eyeFit('HR', 'VR'), L: eyeFit('HL', 'VL'), meta };
    this.offset = { x: 0, y: 0 };
    this._feats = feats;
    // residuals
    const res = pts.map(p => { const g = this.predict(p); return Math.hypot(g.x - p.x, g.y - p.y); });
    return { residualPx: mean(res), maxPx: Math.max(...res) };
  }

  predict(s) {
    const m = this.m;
    const a = (s.H - m.norm.mh) / m.norm.sh, b = (s.V - m.norm.mv) / m.norm.sv;
    const f = m.quad ? [1, a, b, a * b, a * a, b * b] : [1, a, b];
    let x = 0, y = 0;
    for (let i = 0; i < f.length; i++) { x += m.cx[i] * f[i]; y += m.cy[i] * f[i]; }
    return { x: x - this.offset.x, y: y - this.offset.y };
  }
  predictEye(s, eye) {
    const e = this.m[eye], hk = eye === 'R' ? 'HR' : 'HL', vk = eye === 'R' ? 'VR' : 'VL';
    const f = [1, (s[hk] - e.n.mh) / e.n.sh, (s[vk] - e.n.mv) / e.n.sv];
    return { x: e.ex[0] + e.ex[1] * f[1] + e.ex[2] * f[2] - this.offset.x, y: e.ey[0] + e.ey[1] * f[1] + e.ey[2] * f[2] - this.offset.y };
  }
  toJSON() { return this.m ? { m: this.m, offset: this.offset } : null; }
  load(j) { if (j?.m) { this.m = j.m; this.offset = j.offset || { x: 0, y: 0 }; } }
  save() { localStorage.setItem('webeye.cal', JSON.stringify(this.toJSON())); }
  restore() { try { this.load(JSON.parse(localStorage.getItem('webeye.cal') || 'null')); } catch {} }
}

// One-Euro filter (Casiez et al. 2012) for a responsive yet smooth gaze cursor.
export class OneEuro {
  constructor(minCutoff = 1.0, beta = 0.02, dCutoff = 1.0) { Object.assign(this, { minCutoff, beta, dCutoff }); this.x = null; this.dx = 0; this.t = null; }
  alpha(cut, dt) { const tau = 1 / (2 * Math.PI * cut); return 1 / (1 + tau / dt); }
  filter(x, t) {
    if (this.x === null || !isFinite(this.x)) { this.x = x; this.t = t; return x; }
    const dt = Math.max(1e-3, t - this.t); this.t = t;
    const dx = (x - this.x) / dt;
    this.dx += this.alpha(this.dCutoff, dt) * (dx - this.dx);
    const cut = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += this.alpha(cut, dt) * (x - this.x);
    return this.x;
  }
  reset() { this.x = null; }
}
