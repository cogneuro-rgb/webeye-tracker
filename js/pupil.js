// Pupil size from an ordinary (visible-light) webcam frame.
// MediaPipe gives the iris circle but not the pupil. The pupil edge is found on a radial brightness profile around the
// iris centre, using red-weighted grey levels (brown irises are brightest in red, which maximises pupil/iris contrast)
// and only the left/right wedges of the iris (lids and lashes cover the top and bottom; a low percentile per ring ignores the corneal reflex).
// Output: pupil diameter / iris diameter (x 11.7 mm ≈ mm). NaN when the contrast is too low (dark iris, poor light).

const N = 44;              // analysis patch size (px) per eye
const SPAN = 2.3;          // patch side in iris radii
let cv = null, cx = null;
export const pupilDebug = { R: null, L: null };   // last segmentation details (for troubleshooting)

const EYES = [
  { key: 'pR', c: 468, ring: [469, 470, 471, 472] },
  { key: 'pL', c: 473, ring: [474, 475, 476, 477] },
];

export function measurePupils(el, lm, W, H, mirrored = false) {
  if (!cv) {
    cv = document.createElement('canvas');
    cv.width = N * 2; cv.height = N;
    cx = cv.getContext('2d', { willReadFrequently: true });
  }
  const geo = EYES.map((e, k) => {
    const c = lm[e.c], r = e.ring.map(i => lm[i]);
    const rad = Math.max(Math.hypot((r[0].x - r[2].x) * W, (r[0].y - r[2].y) * H), Math.hypot((r[1].x - r[3].x) * W, (r[1].y - r[3].y) * H)) / 2;
    const side = rad * SPAN;
    cx.drawImage(el, c.x * W - side / 2, c.y * H - side / 2, side, side, k * N, 0, N, N);
    return { rad };
  });
  const img = cx.getImageData(0, 0, 2 * N, N).data;
  const out = {};
  EYES.forEach((e, k) => {
    const dbg = {};
    out[e.key] = geo[k].rad >= 3 ? segment(img, k * N, dbg) : NaN;
    dbg.radPx = geo[k].rad;
    pupilDebug[k ? 'L' : 'R'] = dbg;
  });
  if (mirrored) [out.pR, out.pL] = [out.pL, out.pR];
  out.pq = Number.isFinite(out.pR) || Number.isFinite(out.pL) ? 1 : 0;
  return out;
}

// Radial profile in the left/right wedges of the iris (the lids and lashes cover the top and bottom): grey level
// per 0.05-radius ring; the pupil edge is the steepest dark->bright step between 0.15 and 0.75 iris radii.
const RINGS = 19;
const ringVals = Array.from({ length: RINGS }, () => []);
function segment(img, x0, dbg = {}) {
  const rIris = N / SPAN, c = (N - 1) / 2, tan = Math.tan(40 * Math.PI / 180);
  for (const r of ringVals) r.length = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x - c, dy = y - c;
    if (Math.abs(dy) > Math.abs(dx) * tan) continue;
    const k = Math.floor(Math.hypot(dx, dy) / rIris / 0.05);
    if (k >= RINGS) continue;
    const i = (y * 2 * N + x0 + x) * 4;
    ringVals[k].push(0.6 * img[i] + 0.3 * img[i + 1] + 0.1 * img[i + 2]);
  }
  // 35th percentile per ring: ignores bright corneal reflections (incl. the screen's own reflection during a flash)
  const prof = ringVals.map(v => { if (!v.length) return NaN; v.sort((a, b) => a - b); return v[Math.floor(v.length * 0.35)]; });
  // fill the (pixel-less) centre rings from their neighbours, then smooth
  for (let k = 0; k < RINGS; k++) if (!Number.isFinite(prof[k])) prof[k] = prof.slice(k).find(Number.isFinite);
  const sm = prof.map((v, k) => (k && k < RINGS - 1 ? (prof[k - 1] + 2 * v + prof[k + 1]) / 4 : v));
  let best = -1, bestG = 0;
  for (let k = 3; k <= 15; k++) { const g = sm[k + 1] - sm[k - 1]; if (g > bestG) { bestG = g; best = k; } }
  const innerArr = sm.slice(0, Math.max(1, best));
  const inner = Math.min(...innerArr), kMin = innerArr.indexOf(inner);
  const body = sm.slice(Math.max(best + 1, 12), 17).sort((a, b) => a - b);
  const outer = body.length ? body[body.length >> 1] : NaN;        // iris body level (0.6–0.85 radii)
  Object.assign(dbg, { edgeRing: best, step: bestG, inner, outer, prof: sm.map(v => Math.round(v)) });
  if (best < 0 || !(outer - inner >= 12) || bestG < 0.3 * (outer - inner)) { dbg.reason = 'no clear pupil edge'; return NaN; }
  // the edge lies where the profile first crosses half-way between the pupil and iris levels, going outward
  const half = (inner + outer) / 2;
  let k = kMin; while (k < RINGS - 2 && sm[k + 1] < half) k++;
  const frac = sm[k + 1] !== sm[k] ? (half - sm[k]) / (sm[k + 1] - sm[k]) : 0.5;
  const ratio = (k + 0.5 + Math.max(0, Math.min(1, frac))) * 0.05;
  dbg.ratio = ratio;
  return ratio >= 0.15 && ratio <= 0.8 ? ratio : NaN;
}
