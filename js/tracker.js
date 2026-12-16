// Webcam iris tracker built on MediaPipe Face Landmarker (478 landmarks incl. iris).
// Produces per-frame "raw" eye features that are later mapped to screen gaze.
import { measurePupils } from './pupil.js';

const TV_VER = '0.10.14';
const TV_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TV_VER}`;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// Landmark indices. "Right eye" = subject's right eye (appears on the image LEFT in an un-mirrored frame).
const EYE_R = { a: 33, b: 133, iris: 468, up: 159, lo: 145, ring: [469, 470, 471, 472] };
const EYE_L = { a: 362, b: 263, iris: 473, up: 386, lo: 374, ring: [474, 475, 476, 477] };
const EYE_R_CONTOUR = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7];
const EYE_L_CONTOUR = [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382];
export const IRIS_MM = 11.7;      // average human iris diameter
export const CAM_HFOV_DEG = 60;   // typical webcam horizontal field of view (for distance estimate)

export class Tracker {
  constructor(video, overlay) {
    this.video = video;
    this.overlay = overlay;
    this.listeners = new Set();
    this.stream = null;
    this.landmarker = null;
    this.running = false;
    this.paused = false;
    this.mode = 'off';          // 'camera' | 'sim' | 'off'
    this.mirrored = false;      // set true when the camera delivers an already-mirrored image
    this.fps = 0;
    this.latest = null;
    this.lastTs = 0;
    this.simMap = null;         // (x,y) => {H,V}  provided by app for mouse simulation
    this.mouse = { x: innerWidth / 2, y: innerHeight / 2 };
    this._lastFrameT = 0;
    this.drawOverlay = true;
    this.measurePupil = false;  // per-frame pupil/iris ratio (pupil.js) – switched on by tests that need it
    this.simLum = 0.5;          // simulation only: screen luminance 0–1 (drives the simulated pupil)
    this.simState = null;
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(s) { this.latest = s; for (const fn of this.listeners) fn(s); }

  async loadModel(onStatus = () => {}) {
    if (this.landmarker) return this.landmarker;
    onStatus('Loading face/iris model…');
    const mod = await import(`${TV_URL}/vision_bundle.mjs`);
    const fileset = await mod.FilesetResolver.forVisionTasks(`${TV_URL}/wasm`);
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO', numFaces: 1,
      outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    });
    try {
      this.landmarker = await mod.FaceLandmarker.createFromOptions(fileset, opts('GPU'));
    } catch (e) {
      console.warn('GPU delegate failed, falling back to CPU', e);
      this.landmarker = await mod.FaceLandmarker.createFromOptions(fileset, opts('CPU'));
    }
    onStatus('Model ready');
    return this.landmarker;
  }

  static async listCameras() {
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      return devs.filter(d => d.kind === 'videoinput');
    } catch { return []; }
  }

  async start(source, res = '1280x720', onStatus = () => {}) {
    this.stop();
    if (source === 'sim') return this.startSim();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera API not available. Open the page over https:// (e.g. GitHub Pages) or localhost.');
    const [w, h] = res.split('x').map(Number);
    const video = { width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: 60 } };
    if (source === 'user' || source === 'environment') video.facingMode = source;
    else video.deviceId = { exact: source };
    onStatus('Requesting camera…');
    this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    this.video.srcObject = this.stream;
    await this.video.play();
    await this.loadModel(onStatus);
    this.mode = 'camera';
    this.running = true;
    this.loop();
  }

  startSim() {
    this.mode = 'sim';
    this.running = true;
    this._mm = (e) => {
      const p = e.touches ? e.touches[0] : e;
      if (p) { this.mouse.x = p.clientX; this.mouse.y = p.clientY; }
    };
    addEventListener('mousemove', this._mm, { passive: true });
    addEventListener('touchmove', this._mm, { passive: true });
    const st = this.simState = { lumHist: [], pupil: 0.5, upTime: 0, nextBlink: 2 + Math.random() * 3, blinkEnd: 0, lastT: performance.now() / 1000 };
    const tick = () => {
      if (!this.running || this.mode !== 'sim') return;
      const now = performance.now();
      if (!this.paused && this.simMap) {
        const t = now / 1000, dt = Math.min(0.1, t - st.lastT); st.lastT = t;
        const { H, V } = this.simMap(this.mouse.x, this.mouse.y);
        const n = (a = 0.004) => (Math.random() - 0.5) * a;
        // pupil: first-order response to screen luminance with ~220 ms latency (constriction faster than dilation)
        st.lumHist.push([t, this.simLum]);
        while (st.lumHist.length > 2 && st.lumHist[1][0] < t - 0.22) st.lumHist.shift();
        const lum = st.lumHist[0][1];
        const goal = 0.62 - 0.3 * lum, tau = goal < st.pupil ? 0.28 : 1.1;
        st.pupil += (goal - st.pupil) * (1 - Math.exp(-dt / tau));
        // spontaneous blinks (~15/min)
        if (t > st.nextBlink) { st.blinkEnd = t + 0.12 + Math.random() * 0.1; st.nextBlink = t + 1.5 + Math.random() * 5; }
        const blink = t < st.blinkEnd;
        // simulated fatigable ptosis of the right lid after ~20 s of sustained up-gaze (demo of the ptosis module)
        if (this.mouse.y < innerHeight * 0.3) st.upTime += dt; else st.upTime = Math.max(0, st.upTime - dt * 3);
        const droop = Math.max(0, st.upTime - 20) * 0.006;
        const mrdR = Math.max(0.03, 0.36 - droop), mrdL = 0.36;
        const openR = blink ? 0.05 : 0.3 * (0.55 + 0.45 * mrdR / 0.36), openL = blink ? 0.05 : 0.3;
        const s = {
          t, face: true, valid: !blink, blink,
          H: H + n(), V: V + n(), HR: H + n(), HL: H + n(), VR: V + n(), VL: V + n(),
          open: (openR + openL) / 2, openR, openL, mrdR: blink ? NaN : mrdR + n(0.01), mrdL: blink ? NaN : mrdL + n(0.01),
          bR: blink ? 0.9 : 0.05, bL: blink ? 0.9 : 0.05,
          pR: blink ? NaN : st.pupil + n(0.01), pL: blink ? NaN : st.pupil + n(0.01),
          yaw: 0, pitch: 0, roll: 0, tilt: (this.simTilt || 0) + n(0.5), hx: 0, hy: 0.5, distCm: null, fx: 0.5, fy: 0.5,
        };
        this.updateFps(now);
        this.emit(s);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    if (this._mm) { removeEventListener('mousemove', this._mm); removeEventListener('touchmove', this._mm); this._mm = null; }
    this.video.srcObject = null;
    this.mode = 'off';
    this.fps = 0;
    const ctx = this.overlay.getContext('2d');
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
  }

  updateFps(nowMs) {
    if (this._lastFrameT) {
      const dt = nowMs - this._lastFrameT;
      if (dt > 0 && dt < 1000) this.fps = this.fps ? this.fps * 0.9 + (1000 / dt) * 0.1 : 1000 / dt;
    }
    this._lastFrameT = nowMs;
  }

  loop() {
    const v = this.video;
    const step = (now, meta) => {
      if (!this.running || this.mode !== 'camera') return;
      if (!this.paused && v.readyState >= 2) {
        // captureTime (when available) removes camera pipeline latency from the time stamp
        const tMs = meta?.captureTime || meta?.expectedDisplayTime || performance.now();
        const s = this.detect(v, tMs / 1000);
        this.updateFps(performance.now());
        if (s) {
          this.emit(s);
          if (this.drawOverlay) this.draw(s);
        }
      }
      schedule();
    };
    let lastVT = -1;
    const schedule = () => {
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(step);
      else requestAnimationFrame((n) => { if (v.currentTime !== lastVT) { lastVT = v.currentTime; step(n); } else schedule(); });
    };
    schedule();
  }

  // Run the landmarker on the current frame of a <video> element. tSec = timestamp stored in the sample.
  detect(el, tSec) {
    if (!this.landmarker) return null;
    const ts = Math.max(performance.now(), this.lastTs + 1);
    this.lastTs = ts;
    let res;
    try { res = this.landmarker.detectForVideo(el, ts); } catch (e) { console.warn(e); return null; }
    const s = computeSample(res, el.videoWidth, el.videoHeight, tSec, this.mirrored);
    if (this.measurePupil && s.face) {
      try { Object.assign(s, measurePupils(el, s._lm, el.videoWidth, el.videoHeight, this.mirrored)); } catch (e) { console.warn(e); }
    }
    return s;
  }

  draw(s) {
    const c = this.overlay, v = this.video;
    if (c.width !== v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; }
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    if (!s.face || !s._lm) return;
    const lm = s._lm, W = c.width, H = c.height;
    ctx.lineWidth = Math.max(1.5, W / 640);
    for (const [contour, col] of [[EYE_R_CONTOUR, '#00a888'], [EYE_L_CONTOUR, '#9887ef']]) {
      ctx.strokeStyle = col;
      ctx.beginPath();
      contour.forEach((i, k) => { const p = lm[i]; k ? ctx.lineTo(p.x * W, p.y * H) : ctx.moveTo(p.x * W, p.y * H); });
      ctx.closePath(); ctx.stroke();
    }
    for (const e of [EYE_R, EYE_L]) {
      const c0 = lm[e.iris];
      const r = Math.hypot((lm[e.ring[0]].x - lm[e.ring[2]].x) * W, (lm[e.ring[0]].y - lm[e.ring[2]].y) * H) / 2;
      ctx.strokeStyle = s.blink ? '#eb6263' : '#ffd400';
      ctx.beginPath(); ctx.arc(c0.x * W, c0.y * H, r, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ff2e88';
      ctx.beginPath(); ctx.arc(c0.x * W, c0.y * H, Math.max(2, W / 400), 0, Math.PI * 2); ctx.fill();
    }
  }
}

function eyeFeat(lm, e, W, H) {
  const A = lm[e.a], B = lm[e.b], I = lm[e.iris], U = lm[e.up], L = lm[e.lo];
  const ax = A.x * W, ay = A.y * H, bx = B.x * W, by = B.y * H;
  const vx = bx - ax, vy = by - ay;
  const L2 = vx * vx + vy * vy, len = Math.sqrt(L2);
  const dx = I.x * W - ax, dy = I.y * H - ay;
  const h = (dx * vx + dy * vy) / L2;        // 0 = image-left corner, 1 = image-right corner
  const v = (vx * dy - vy * dx) / L2;        // perpendicular offset / eye width (+ = image-down)
  const open = Math.hypot((U.x - L.x) * W, (U.y - L.y) * H) / len;
  const r = e.ring.map(i => lm[i]);
  const irisPx = Math.max(Math.hypot((r[0].x - r[2].x) * W, (r[0].y - r[2].y) * H), Math.hypot((r[1].x - r[3].x) * W, (r[1].y - r[3].y) * H));
  // MRD1-like lid position: distance from iris centre up to the upper-lid margin, along the eye's vertical axis,
  // in iris diameters (x 11.7 mm = approx. mm). Falls when the upper lid droops (ptosis).
  const nx = -vy / len, ny = vx / len;      // unit normal pointing image-down
  const mrd = ((I.x - U.x) * W * nx + (I.y - U.y) * H * ny) / (irisPx || 1);
  return { h, v, open, irisPx, width: len, mrd };
}

export function computeSample(res, W, H, tSec, mirrored = false) {
  const lm = res?.faceLandmarks?.[0];
  if (!lm || lm.length < 478) return { t: tSec, face: false, valid: false };
  let r = eyeFeat(lm, EYE_R, W, H), l = eyeFeat(lm, EYE_L, W, H);
  // In a mirrored image the mesh's "right eye" landmarks sit on the subject's left eye.
  if (mirrored) [r, l] = [l, r];
  const sgn = mirrored ? -1 : 1;
  // + H = gaze to subject's right, + V = gaze down
  const HR = sgn * (0.5 - r.h), HL = sgn * (0.5 - l.h);
  const VR = r.v, VL = l.v;
  let blinkR = 0, blinkL = 0;
  const bs = res.faceBlendshapes?.[0]?.categories;
  if (bs) for (const c of bs) {
    if (c.categoryName === 'eyeBlinkRight') blinkR = c.score;
    else if (c.categoryName === 'eyeBlinkLeft') blinkL = c.score;
  }
  if (mirrored) [blinkR, blinkL] = [blinkL, blinkR];
  const open = (r.open + l.open) / 2;
  const blink = Math.max(blinkR, blinkL) > 0.55 || open < 0.11;
  let yaw = 0, pitch = 0, roll = 0;
  const m = res.facialTransformationMatrixes?.[0]?.data;
  if (m) {
    // column-major 4x4 rotation part
    const R02 = m[8], R12 = m[9], R22 = m[10], R10 = m[1], R11 = m[5];
    yaw = Math.atan2(R02, R22) * 180 / Math.PI * sgn;
    pitch = Math.atan2(-R12, Math.hypot(R02, R22)) * 180 / Math.PI;
    roll = Math.atan2(R10, R11) * 180 / Math.PI;
  }
  const f = W / (2 * Math.tan(CAM_HFOV_DEG * Math.PI / 360));
  const irisPx = (r.irisPx + l.irisPx) / 2;
  const distCm = irisPx > 0 ? f * IRIS_MM / irisPx / 10 : null;
  const nose = lm[1];
  // Landmark-based head-turn cues (used to check the sign of yaw/pitch from the transformation matrix):
  // hx > 0 when the nose tip swings toward the subject's right; hy grows when the chin goes down.
  const cR = lm[234], cL = lm[454], chin = lm[152];
  const faceW = Math.hypot((cL.x - cR.x) * W, (cL.y - cR.y) * H) || 1;
  const hx = sgn * ((cR.x + cL.x) / 2 - nose.x) * W / faceW;
  const eyeY = (lm[33].y + lm[263].y) / 2;
  // head tilt (roll) from the outer eye corners: + = head tilted toward the subject's RIGHT shoulder (right ear down)
  const cnR = mirrored ? lm[263] : lm[33], cnL = mirrored ? lm[33] : lm[263];
  const tilt = Math.atan2((cnR.y - cnL.y) * H, Math.abs(cnL.x - cnR.x) * W) * 180 / Math.PI;
  const hy = (nose.y - eyeY) / ((chin.y - eyeY) || 1);
  return {
    t: tSec, face: true, valid: !blink, blink,
    H: (HR + HL) / 2, V: (VR + VL) / 2, HR, HL, VR, VL,
    open, openR: r.open, openL: l.open, mrdR: r.mrd, mrdL: l.mrd, bR: blinkR, bL: blinkL,
    yaw, pitch, roll, tilt, hx, hy, distCm, fx: nose.x, fy: nose.y,
    _lm: lm,
  };
}
