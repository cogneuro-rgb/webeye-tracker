// WebEye – application wiring.
import { Tracker } from './tracker.js';
import { Geometry, GazeModel, OneEuro, approxDeg, approxRaw, median } from './gaze.js';
import { Stage } from './stage.js';
import { buildFixation, buildPursuit, buildSaccade, buildOKN, runTest, analyseVideoFile } from './tests.js';
import { analyse, prepare } from './analysis.js';
import { makePlot, drawCalPlot } from './plots.js';
import { renderHeatmap, recordReplay, detectFixations, baseSize, radiusPx } from './heatmap.js';
import * as db from './store.js';
import { runSVV, runOTR } from './tilt.js';
import { buildGaze9, buildPLR, buildPtosis, buildVOR, buildConvergence, buildAntisaccade, buildBlink, buildMOT, runDiplopia, askChoice } from './clinical.js';
import { buildLateropulsion, buildHIT, buildCoverTest } from './clinical2.js';
import { renderFigure, LIGHT } from './charts.js';
import { metricsCSV, exportPDF } from './report.js';
import { EyeVideoRecorder } from './eyecrop.js';
import { unlockAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------------------ core objects
const tracker = new Tracker($('video'), $('overlay'));
const geom = new Geometry();
const model = new GazeModel();
model.restore();
const stage = new Stage();
const results = [];

const app = {
  tracker, geom, model, stage,
  settings: {},
  subject: () => ({ id: $('subjId').value.trim(), age: $('subjAge').value, notes: $('subjNotes').value.trim() }),
  gazeOf(s, W = innerWidth, H = innerHeight) {
    if (!s || !s.face) return null;
    if (model.calibrated) {
      const g = model.predict(s), r = model.predictEye(s, 'R'), l = model.predictEye(s, 'L');
      return { x: g.x, y: g.y, xR: r.x, yR: r.y, xL: l.x, yL: l.y };
    }
    const z = tracker.mode === 'sim' ? null : app.rawZero;
    const a = (k) => approxDeg(s[k] - (z ? z[k] : 0));
    return {
      x: geom.pxX(a('H'), W), y: geom.pxY(a('V'), H),
      xR: geom.pxX(a('HR'), W), yR: geom.pxY(a('VR'), H),
      xL: geom.pxX(a('HL'), W), yL: geom.pxY(a('VL'), H),
    };
  },
  // approximate gaze in degrees (for the live trace in eye videos)
  eyeDeg(s) {
    const g = app.gazeOf(s, innerWidth, innerHeight);
    return g ? { x: geom.degX(g.x, innerWidth), y: geom.degY(g.y, innerHeight) } : { x: NaN, y: NaN };
  },
  moveStageGaze(s, W, H) {
    const g = smoothGaze(s, W, H);
    if (g) { stage.showGaze(true); stage.moveGaze(g.x, g.y); }
  },
  toast,
};
window.webeye = app; // handy for debugging in the console

tracker.simMap = (x, y) => ({ H: approxRaw(geom.degX(x, innerWidth)), V: approxRaw(geom.degY(y, innerHeight)) });
// In simulation mode a calibration maps the mouse exactly; keep the anatomical fallback otherwise.

const fx = new OneEuro(0.8, 0.015), fy = new OneEuro(0.8, 0.015);
function smoothGaze(s, W, H) {
  const g = app.gazeOf(s, W, H);
  if (!g || !s.valid) return null;
  return { x: fx.filter(g.x, s.t), y: fy.filter(g.y, s.t) };
}

function toast(msg, ms = 4000) {
  const t = $('toast');
  t.innerHTML = msg; t.classList.add('show');
  clearTimeout(toast._h); toast._h = setTimeout(() => t.classList.remove('show'), ms);
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const slug = (s) => String(s || '').replace(/[^\w-]+/g, '_').slice(0, 40);
const subjTag = () => slug(app.subject().id) || 'anon';

// ------------------------------------------------------------------ tabs
document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
function showTab(name) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === `tab-${name}`));
  if (name === 'heatmap') redrawHeatmap();
}

// ------------------------------------------------------------------ settings
function readSettings() {
  app.settings = {
    bg: $('stageBg').value, showGaze: $('chkShowGazeStage').checked, drift: $('chkDrift').checked, eyeVideo: $('selEyeVideo').value,
  };
}
['stageBg', 'chkShowGazeStage', 'chkDrift', 'selEyeVideo'].forEach(id => $(id).addEventListener('change', readSettings));
// remember the options of every test card between visits
document.querySelectorAll('#tab-tests input, #tab-tests select').forEach(el => {
  if (!el.id || el.type === 'file') return;
  const k = 'webeye.opt.' + el.id, v = localStorage.getItem(k);
  if (v != null) { if (el.type === 'checkbox') el.checked = v === '1'; else el.value = v; }
  el.addEventListener('change', () => localStorage.setItem(k, el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value));
});
readSettings();
for (const id of ['subjId', 'subjAge', 'subjNotes']) {
  $(id).value = localStorage.getItem('webeye.' + id) || '';
  $(id).addEventListener('input', () => localStorage.setItem('webeye.' + id, $(id).value));
}

// ------------------------------------------------------------------ camera
async function refreshCameraList() {
  const cams = await Tracker.listCameras();
  const sel = $('camSelect'), keep = sel.value;
  [...sel.querySelectorAll('option[data-dev]')].forEach(o => o.remove());
  cams.forEach((c, i) => {
    if (!c.deviceId) return;
    const o = document.createElement('option');
    o.value = c.deviceId; o.dataset.dev = '1'; o.textContent = c.label || `Camera ${i + 1}`;
    sel.insertBefore(o, sel.querySelector('option[value=sim]'));
  });
  if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
}

$('btnCam').addEventListener('click', async () => {
  if (tracker.mode !== 'off') {
    tracker.stop(); setGazePointer(false, { quiet: true }); $('btnCam').textContent = 'Start camera'; $('videoHint').hidden = false; updateStatus(); return;
  }
  const btn = $('btnCam'); btn.disabled = true;
  try {
    tracker.mirrored = $('chkMirrorCam').checked;
    await tracker.start($('camSelect').value, $('camRes').value, (m) => { $('videoHint').textContent = m; });
    $('videoHint').hidden = tracker.mode === 'camera';
    if (tracker.mode === 'sim') $('videoHint').innerHTML = 'Mouse simulation: the mouse pointer acts as your gaze.<br>Use it to try calibration, tests and heatmaps without a camera.';
    btn.textContent = 'Stop camera';
    if (tracker.mode === 'camera') refreshCameraList();
  } catch (e) {
    console.error(e);
    $('videoHint').hidden = false;
    $('videoHint').textContent = `Could not start: ${e.message || e.name}`;
    toast(`Camera error: ${esc(e.message || e.name)}`);
  } finally { btn.disabled = false; updateStatus(); }
});
$('chkMirrorCam').addEventListener('change', () => { tracker.mirrored = $('chkMirrorCam').checked; });
navigator.mediaDevices?.addEventListener?.('devicechange', refreshCameraList);

// live stats + status (4 Hz)
const distHist = [];
function updateStatus() {
  const s = tracker.latest;
  const camOn = tracker.mode !== 'off';
  $('stCam').textContent = tracker.mode === 'sim' ? 'mouse simulation' : camOn ? `camera ${Math.round(tracker.fps)} fps` : 'camera off';
  $('stCam').className = 'pill ' + (camOn ? (tracker.mode === 'sim' || tracker.fps >= 24 ? 'ok' : 'warn') : '');
  const face = camOn && s && s.face && performance.now() / 1000 - (tracker.mode === 'sim' ? s.t : performance.now() / 1000) < 1;
  $('stFace').textContent = !camOn ? 'no face' : !s?.face ? 'face not found' : s.blink ? 'blink / eyes closed' : 'face tracked';
  $('stFace').className = 'pill ' + (!camOn ? '' : !s?.face ? 'bad' : s.blink ? 'warn' : 'ok');
  const cal = model.calibrated;
  $('stCal').textContent = cal ? `calibrated${model.m.meta?.accDeg ? ` (±${model.m.meta.accDeg.toFixed(1)}°)` : ''}` : 'not calibrated';
  $('stCal').className = 'pill ' + (cal ? 'ok' : 'warn');
  if (camOn && s) {
    if (s.distCm) { distHist.push(s.distCm); if (distHist.length > 40) distHist.shift(); }
    const base = model.m?.meta?.pose;
    let move = '';
    if (base && s.face && tracker.mode === 'camera') {
      const dy = Math.abs(s.yaw - base.yaw), dp = Math.abs(s.pitch - base.pitch);
      const dpos = Math.hypot(s.fx - base.fx, s.fy - base.fy) * 100;
      move = `<div>Head vs calibration <b style="color:var(${dy > 5 || dp > 5 || dpos > 6 ? '--warning' : '--good'})">${dy.toFixed(1)}° yaw · ${dp.toFixed(1)}° pitch · ${dpos.toFixed(0)}% shift</b></div>`;
    }
    const f = (v, d = 3) => Number.isFinite(v) ? v.toFixed(d) : '–';
    $('liveStats').innerHTML = `
      <div>Frame rate <b>${Math.round(tracker.fps)} fps</b></div>
      <div>Face <b>${s.face ? 'yes' : 'no'}</b></div>
      <div>Eye opening <b>${f(s.open, 2)}</b>${s.blink ? ' <b style="color:var(--warning)">blink</b>' : ''}</div>
      <div>Iris H / V <b>${f(s.H)} / ${f(s.V)}</b></div>
      <div>≈ gaze <b>${f(approxDeg(s.H), 1)}° / ${f(approxDeg(s.V), 1)}°</b></div>
      <div>Head yaw / pitch <b>${f(s.yaw, 1)}° / ${f(s.pitch, 1)}°</b></div>
      <div>Distance ≈ <b>${distHist.length ? median(distHist).toFixed(0) + ' cm' : '–'}</b></div>
      ${move}`;
    $('estDist').textContent = distHist.length && tracker.mode === 'camera' ? `camera estimate ≈ ${median(distHist).toFixed(0)} cm` : '';
  }
}
setInterval(updateStatus, 250);

// page gaze cursor – switchable from the top bar, the Setup checkbox, G (toggle) and Esc (hide)
let gazePtrOn = false;
function setGazePointer(on, { quiet = false } = {}) {
  if (on && tracker.mode === 'off') { on = false; if (!quiet) toast('Start the camera first – the gaze pointer needs live tracking.'); }
  gazePtrOn = on;
  $('chkShowGaze').checked = on;
  const b = $('btnGazePtr');
  b.setAttribute('aria-pressed', String(on));
  b.textContent = on ? '◎ Gaze pointer: on' : '◎ Gaze pointer: off';
  if (!on) $('pageGaze').hidden = true;
  else if (!quiet) toast('Gaze pointer on – press <kbd>G</kbd> or <kbd>Esc</kbd>, or click the button at the top, to hide it.');
}
$('btnGazePtr').addEventListener('click', () => setGazePointer(!gazePtrOn));
$('chkShowGaze').addEventListener('change', () => setGazePointer($('chkShowGaze').checked));
addEventListener('keydown', (e) => {
  if (stage.isOpen || e.ctrlKey || e.metaKey || e.altKey) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !/^(checkbox|radio|range|button)$/.test(e.target.type || '');
  if (e.key === 'Escape' && gazePtrOn) setGazePointer(false, { quiet: true });
  else if ((e.key === 'g' || e.key === 'G') && !typing) setGazePointer(!gazePtrOn);
});
tracker.on((s) => {
  if (!gazePtrOn || stage.isOpen) { $('pageGaze').hidden = true; return; }
  const g = smoothGaze(s, innerWidth, innerHeight);
  if (!g) { if (!s.face) $('pageGaze').hidden = true; return; } // keep position through blinks, hide when the face is lost
  $('pageGaze').hidden = false;
  $('pageGaze').style.transform = `translate(${g.x}px, ${g.y}px)`;
});

// ------------------------------------------------------------------ theme
let lastCalPlot = null;
function applyTheme(t, persist = true) {
  document.documentElement.dataset.theme = t;
  if (persist) try { localStorage.setItem('webeye.theme', t); } catch (e) { /* private mode */ }
  $('btnTheme').textContent = t === 'light' ? '☾ Dark mode' : '☀ Light mode';
  renderResults();
  if (lastCalPlot) drawCalPlot($('calPlot'), ...lastCalPlot);
}
$('btnTheme').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'));
$('btnTheme').textContent = document.documentElement.dataset.theme === 'light' ? '☾ Dark mode' : '☀ Light mode';

// ------------------------------------------------------------------ phone mode
// Phones: touch screen and a small screen. CSS px per mm is ~6 on phones (vs the 96-dpi nominal 3.8), and the
// viewing distance is shorter, so use phone defaults until the card / distance steps are done.
const PHONE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
if (PHONE) {
  document.documentElement.classList.add('phone');
  if (!localStorage.getItem('webeye.geom')) { geom.pxPerMm = 6.2; geom.distMm = 350; geom.save(); }
}
// tests whose targets lie well to the side: suggest landscape on a phone held in portrait
const WIDE = new Set(['fixation', 'saccade', 'pursuit', 'okn', 'antisaccade', 'mot', 'hintsnys', 'lateropulsion', 'diplopia', 'gaze9', 'otr']);
function phoneHint(kinds) {
  if (!PHONE || innerWidth >= innerHeight) return;
  if (!kinds.some(k => WIDE.has(k) && !(k === 'gaze9' && $('g9Mode').value === 'camera'))) return;
  const half = Math.atan(innerWidth / 2 / geom.pxPerMm / geom.distMm) * 180 / Math.PI;
  toast(`Phone in portrait: targets reach only ±${half.toFixed(0)}° sideways. For wider targets stop now (✕), turn the phone to landscape and start again.`, 7000);
}
addEventListener('stage-rotated', () => toast('The screen was rotated, so the test stopped (the data so far are kept). Turn the phone the way you want it before you start a test.', 8000));

// ------------------------------------------------------------------ screen geometry
// The card's long edge (85.6 mm) does not fit across a phone held upright – use the short edge (54 mm) there.
const cardMM = () => (innerWidth < geom.pxPerMm * 85.6 + 40 ? 53.98 : 85.6);
function updateGeomUI() {
  const mm = cardMM();
  const px = geom.pxPerMm * mm;
  $('cardSlider').value = Math.round(px);
  $('cardBox').style.width = `${px}px`;
  $('cardLabel').textContent = mm < 60 ? 'card – short edge (54 mm)' : '85.6 mm card';
  $('cardHint').textContent = mm < 60 ? 'Hold a standard bank / ID card upright against the screen and drag the slider until the box matches its SHORT edge (54 mm).'
    : 'Hold a standard bank / ID card (85.6 mm wide) against the screen and drag the slider until the box matches its width.';
  $('viewDist').value = Math.round(geom.distMm / 10);
  const wcm = screen.width / geom.pxPerMm / 10, hcm = screen.height / geom.pxPerMm / 10;
  const half = Math.atan(screen.width / 2 / geom.pxPerMm / geom.distMm) * 180 / Math.PI;
  $('geomInfo').innerHTML = `Screen ≈ ${wcm.toFixed(1)} × ${hcm.toFixed(1)} cm ${geom.cardDone ? '' : '<i>(nominal – card not matched)</i>'} · visual field ±${half.toFixed(0)}° horizontally · 1° ≈ ${geom.pxPerDeg().toFixed(0)} px`;
}
$('cardSlider').addEventListener('input', () => { geom.pxPerMm = $('cardSlider').value / cardMM(); geom.cardDone = true; geom.save(); updateGeomUI(); });
addEventListener('resize', () => updateGeomUI());
$('viewDist').addEventListener('change', () => { geom.distMm = Math.max(150, Number($('viewDist').value) * 10 || 550); geom.save(); updateGeomUI(); });
$('btnUseEstDist').addEventListener('click', () => {
  if (!distHist.length || tracker.mode !== 'camera') return toast('Start the camera first so the distance can be estimated from iris size.');
  geom.distMm = median(distHist) * 10; geom.save(); updateGeomUI();
  toast('Viewing distance set from the camera estimate (assumes ~60° webcam field of view; check with a tape measure if possible).');
});
updateGeomUI();

// ------------------------------------------------------------------ calibration
function requireTracking() {
  if (tracker.mode === 'off') { toast('Start the camera (or mouse simulation) on the <b>Camera &amp; setup</b> tab first.'); showTab('setup'); return false; }
  return true;
}

function calTargets(n) {
  const a = 0.08, b = 0.92, m = 0.5;
  const nine = [[m, m], [a, a], [m, a], [b, a], [a, m], [b, m], [a, b], [m, b], [b, b]];
  if (n === 5) return [[m, m], [a, a], [b, a], [a, b], [b, b]];
  if (n === 13) return [...nine, [0.29, 0.29], [0.71, 0.29], [0.29, 0.71], [0.71, 0.71]];
  return nine;
}

async function collectAt(points, dwell, { predict = false } = {}) {
  const W = stage.W, H = stage.H;
  const out = [];
  let prev = { x: W / 2, y: H / 2 };
  const sz = Math.max(16, 0.8 * geom.pxPerDeg());
  for (const [u, v] of points) {
    const p = { x: u * W, y: v * H };
    // glide to the next point (helps the eyes land), then shrink while recording
    const r1 = await stage.run(0.45, (t) => {
      const k = t / 0.45, e = k * k * (3 - 2 * k);
      stage.clear(); stage.target(prev.x + (p.x - prev.x) * e, prev.y + (p.y - prev.y) * e, sz * 1.6);
    });
    if (r1.aborted) return null;
    const buf = [];
    const t0 = performance.now() / 1000;
    const off = tracker.on((s) => { if (s.valid && s.t - t0 > 0.45) buf.push(s); });
    const r2 = await stage.run(dwell, (t) => { stage.clear(); stage.target(p.x, p.y, sz * (1.6 - 0.9 * t / dwell)); });
    off();
    if (r2.aborted) return null;
    const pick = (k) => median(buf.map(s => s[k]));
    const rec = { x: p.x, y: p.y, n: buf.length, H: pick('H'), V: pick('V'), HR: pick('HR'), HL: pick('HL'), VR: pick('VR'), VL: pick('VL'),
      yaw: pick('yaw'), pitch: pick('pitch'), fx: pick('fx'), fy: pick('fy') };
    if (predict && buf.length) {
      const gs = buf.map(s => app.gazeOf(s, W, H));
      rec.gx = median(gs.map(g => g.x)); rec.gy = median(gs.map(g => g.y));
      rec.sd = Math.sqrt(median(gs.map(g => (g.x - rec.gx) ** 2 + (g.y - rec.gy) ** 2)));
    }
    out.push(rec);
    prev = p;
  }
  return out;
}

async function calibrate() {
  if (!requireTracking()) return;
  const n = Number($('calPoints').value), dwell = Number($('calDwell').value) || 1.6;
  readSettings();
  await stage.open({ bg: app.settings.bg, sim: tracker.mode === 'sim' });
  const ok = await stage.waitStart('<b>Calibration</b><br>Look at the centre of each dot until it shrinks and moves on.<br>Keep your head still.');
  if (!ok) return stage.close();
  const pts = await collectAt(calTargets(n), dwell);
  if (!pts) { stage.close(); return toast('Calibration cancelled.'); }
  const good = pts.filter(p => p.n >= 4 && Number.isFinite(p.H));
  if (good.length < 5) { stage.close(); return toast('Calibration failed: eyes were not tracked at enough points (check light / face visibility).'); }
  const W = stage.W, H = stage.H;
  const fit = model.fit(good, { W, H, n: good.length, when: new Date().toISOString(),
    pose: { yaw: median(good.map(p => p.yaw)), pitch: median(good.map(p => p.pitch)), fx: median(good.map(p => p.fx)), fy: median(good.map(p => p.fy)) } });
  model.save();
  // quick validation on new points
  const val = await validate(true);
  stage.close();
  showCalResult(fit, val, good.length, pts.length);
}

async function validate(alreadyOpen = false) {
  if (!alreadyOpen) {
    if (!requireTracking()) return;
    if (!model.calibrated) return toast('Calibrate first.');
    readSettings();
    await stage.open({ bg: app.settings.bg, sim: tracker.mode === 'sim' });
    const ok = await stage.waitStart('<b>Validation</b><br>Look at each dot again.');
    if (!ok) return stage.close();
  } else {
    stage.message('Validation – keep looking at the dots'); await stage.sleep(0.9); stage.hideMsg();
  }
  const pts = await collectAt([[0.3, 0.3], [0.7, 0.3], [0.5, 0.5], [0.3, 0.7], [0.7, 0.7]], 1.3, { predict: true });
  if (!alreadyOpen) stage.close();
  if (!pts) return null;
  const ppd = geom.pxPerDeg();
  const errs = pts.filter(p => Number.isFinite(p.gx)).map(p => Math.hypot(p.gx - p.x, p.gy - p.y));
  const val = { pts, W: stage.W, H: stage.H, accPx: errs.reduce((a, b) => a + b, 0) / errs.length, precPx: median(pts.map(p => p.sd).filter(Number.isFinite)) };
  val.accDeg = val.accPx / ppd; val.precDeg = val.precPx / ppd;
  if (model.m) { model.m.meta.accDeg = val.accDeg; model.save(); }
  if (!alreadyOpen) showCalResult(null, val);
  return val;
}

function showCalResult(fit, val, nGood, nAll) {
  const lines = [];
  if (fit) lines.push(`<div class="verdict good"><span class="ic">✓</span><div>Calibrated with ${nGood}/${nAll} points · fit residual ${fit.residualPx.toFixed(0)} px.</div></div>`);
  if (val) {
    const lvl = val.accDeg < 2 ? 'good' : val.accDeg < 4 ? 'warning' : 'critical';
    const ic = { good: '✓', warning: '▲', critical: '✕' }[lvl];
    lines.push(`<div class="verdict ${lvl}"><span class="ic">${ic}</span><div>Validation accuracy <b>${val.accDeg.toFixed(1)}°</b> (${val.accPx.toFixed(0)} px), precision ${val.precDeg.toFixed(2)}°.
      ${lvl === 'good' ? 'Good for webcam tracking.' : lvl === 'warning' ? 'Usable; heatmaps will be blurry. Improve lighting / head stability and re-calibrate for better results.' : 'Poor – re-calibrate (check lighting, distance, head still).'}</div></div>`);
    lastCalPlot = [val.pts, val.W, val.H];
    requestAnimationFrame(() => drawCalPlot($('calPlot'), val.pts, val.W, val.H));
  }
  $('calResult').innerHTML = lines.join('');
  updateStatus();
}

$('btnCalibrate').addEventListener('click', calibrate);
$('btnValidate').addEventListener('click', () => validate(false));
$('btnClearCal').addEventListener('click', () => { model.reset(); model.save(); $('calResult').innerHTML = ''; updateStatus(); toast('Calibration cleared – using anatomical approximation.'); });

$('btnGazeCheck').addEventListener('click', async () => {
  if (!requireTracking()) return;
  readSettings();
  await stage.open({ bg: app.settings.bg, sim: tracker.mode === 'sim' });
  const ok = await stage.waitStart('<b>Gaze check</b><br>Look at the targets – the pink ring shows the estimated gaze.<br>Lasts 60 s.');
  if (!ok) return stage.close();
  const W = stage.W, H = stage.H, sz = Math.max(14, 0.6 * geom.pxPerDeg());
  const T = [[0.5, 0.5], [0.08, 0.08], [0.92, 0.08], [0.08, 0.92], [0.92, 0.92], [0.5, 0.08], [0.5, 0.92], [0.08, 0.5], [0.92, 0.5]];
  await stage.run(60, () => {
    stage.clear();
    for (const [u, v] of T) stage.target(u * W, v * H, sz);
    if (tracker.latest) app.moveStageGaze(tracker.latest, W, H);
  });
  stage.close();
});

// ------------------------------------------------------------------ tests
const numList = (s) => String(s).split(/[,; ]+/).map(Number).filter(x => x > 0);
function buildDef(kind, W, H) {
  if (kind === 'fixation') {
    const positions = [...document.querySelectorAll('#fixPositions input:checked')].map(i => i.value);
    if (!positions.length) positions.push('centre');
    return buildFixation(geom, W, H, { positions, dur: Number($('fixDur').value) || 12, ecc: Number($('fixEcc').value) || 20 });
  }
  if (kind === 'pursuit') return buildPursuit(geom, W, H, { freqs: numList($('purFreq').value).slice(0, 4) || [0.2], amp: Number($('purAmp').value) || 15, cycles: Number($('purCycles').value) || 4, axis: $('purAxis').value });
  if (kind === 'saccade') return buildSaccade(geom, W, H, { n: Number($('sacN').value) || 24, amps: numList($('sacAmp').value).length ? numList($('sacAmp').value) : [10], axis: $('sacAxis').value, gap: $('sacGap').checked });
  if (kind === 'okn') return buildOKN(geom, W, H, { speed: Number($('oknSpeed').value) || 20, period: Number($('oknPeriod').value) || 6, dur: Number($('oknDur').value) || 15, vert: $('oknVert').checked });
  const n = (id, d) => { const v = Number($(id).value); return Number.isFinite(v) && v > 0 ? v : d; };
  if (kind === 'gaze9') { const cam = $('g9Mode').value === 'camera'; return buildGaze9(geom, W, H, { mode: cam ? 'camera' : 'target', dur: Math.max(cam ? 3.5 : 2, n('g9Dur', 3)), ecc: n('g9Ecc', 20), photos: $('g9Photo').checked, voice: $('g9Voice').checked }); }
  if (kind === 'plr') {
    const aniso = $('plrMode').value === 'aniso';
    return buildPLR(geom, W, H, { n: aniso ? 0 : Math.round(n('plrN', 4)), flash: n('plrFlash', 1), interval: n('plrInt', 6), adapt: aniso ? Math.max(10, n('plrAdapt', 10)) : n('plrAdapt', 10),
      light: aniso ? Math.max(10, Number($('plrLight').value) || 0) : Number($('plrLight').value) || 0, bg: $('plrBg').value, check: $('plrCheck').checked && tracker.mode === 'camera', aniso });
  }
  if (kind === 'lateropulsion') return buildLateropulsion(geom, W, H, { n: Math.round(n('lpN', 5)), closed: n('lpClosed', 6), sacc: $('lpSacc').checked, saccN: 8, amp: n('lpAmp', 10), voice: $('lpVoice').checked });
  if (kind === 'hit') return buildHIT(geom, W, H, { mode: $('hitMode').value, n: Math.round(n('hitN', 8)), dur: n('hitDur', 60), voice: $('hintsVoice').checked });
  if (kind === 'cover') return buildCoverTest(geom, W, H, { reps: Math.round(n('coverReps', 2)), voice: $('hintsVoice').checked });
  if (kind === 'hintsnys') {
    const d = buildFixation(geom, W, H, { positions: ['centre', 'right', 'left', 'blank'], dur: n('hintsNysDur', 10), ecc: n('hintsEcc', 20) });
    return { ...d, label: 'Nystagmus (HINTS): centre, right, left, no target', intro: 'Look at the dot and keep your eyes on it; it moves to the right and to the left. Then the screen goes blank – keep looking straight ahead at the same place. Keep your head still.' };
  }
  if (kind === 'ptosis') return buildPtosis(geom, W, H, { dur: Math.max(10, n('ptDur', 60)), up: Math.min(40, Math.max(5, n('ptUp', 25))), mode: $('ptMode').value, base: 8, ret: 8 });
  if (kind === 'vor') return buildVOR(geom, W, H, { axis: $('vorAxis').value, freq: n('vorFreq', 1), dur: n('vorDur', 20), sound: $('vorSound').checked, voice: $('vorVoice').checked });
  if (kind === 'convergence') {
    const def = buildConvergence(geom, W, H, { cycles: Math.round(n('cvCycles', 3)), dur: n('cvDur', 4), near: $('cvNear').value, voice: $('cvVoice').checked });
    const f0 = def.finish;
    // light reflex of the same subject (latest PLR result) for the light–near comparison
    def.finish = (res) => {
      f0?.(res);
      const sid = res.subject?.id || '';
      const p = results.find(r => r.type === 'plr' && (r.subject?.id || '') === sid && r.analysis?.plr && (Number.isFinite(r.analysis.plr.relR) || Number.isFinite(r.analysis.plr.relL)));
      if (p) res.lightReflex = { ...p.analysis.plr, id: p.id, created: p.created };
    };
    return def;
  }
  if (kind === 'antisaccade') return buildAntisaccade(geom, W, H, { n: Math.round(n('asN', 20)), amp: n('asAmp', 10), gap: $('asGap').checked, practice: $('asPractice').checked ? 2 : 0 });
  if (kind === 'blink') return buildBlink(geom, W, H, { dur: n('blDur', 60), cond: $('blCond').value });
  if (kind === 'mot') return buildMOT(geom, W, H, { n: Math.round(n('motN', 6)), speed: n('motSpeed', 8), trials: Math.round(n('motTrials', 5)), dur: n('motDur', 8) });
}

async function runKinds(kinds, { after } = {}) {
  if (!requireTracking()) return [];
  phoneHint(kinds);
  readSettings();
  await stage.open({ bg: app.settings.bg, sim: tracker.mode === 'sim' });
  if (model.calibrated && model.m.meta?.W && (Math.abs(model.m.meta.W - stage.W) > 30 || Math.abs(model.m.meta.H - stage.H) > 30))
    toast('Screen size differs from calibration – re-calibrate for accurate results.', 6000);
  if (!model.calibrated) toast('Not calibrated – using an anatomical approximation (amplitudes are estimates).', 5000);
  if (kinds.some(k => ['vor', 'convergence', 'plr', 'ptosis', 'gaze9', 'blink', 'hit', 'lateropulsion', 'cover'].includes(k)) && tracker.mode === 'sim')
    toast('Mouse simulation: head movement, vergence and real eye photos are not simulated – use a camera for these tests.', 6000);
  const done = [];
  for (let i = 0; i < kinds.length; i++) {
    const def = buildDef(kinds[i], stage.W, stage.H);
    const res = await runTest(app, def, { keepOpen: i < kinds.length - 1 || !!after, alreadyOpen: true });
    if (!res) break;
    if (res.samples.length > 5) { await addResult(res); done.push(res); }
    if (res.aborted) { done.aborted = true; break; }
  }
  if (after && !done.aborted && !stage.aborted) { try { done.extra = await after(stage); } catch (e) { console.warn(e); } }
  stage.close();
  if (done.length) { showTab('results'); document.getElementById(`res-${done[0].id}`)?.scrollIntoView({ behavior: 'smooth' }); }
  return done;
}

// HINTS battery: head impulse, nystagmus, test of skew (+ hearing question), combined into one result
$('btnHINTS').addEventListener('click', async () => {
  const kinds = [['hints_hit', 'hit'], ['hints_nys', 'hintsnys'], ['hints_skew', 'cover']].filter(([id]) => $(id).checked).map(([, k]) => k);
  const hear = $('hints_hear').checked;
  if (!kinds.length && !hear) return toast('Tick at least one HINTS part.');
  if (kinds.includes('hit') && tracker.mode === 'off') return toast('The head impulse test needs the camera – start it in Camera & setup.', 6000);
  const done = await runKinds(kinds, { after: hear ? (st) => askChoice(st, 'HINTS plus: has the patient noticed <b>new hearing loss</b> (one ear) since the vertigo started?', [['Y', 'Yes'], ['N', 'No'], ['U', 'Not sure']]) : null });
  if (!done || (!done.length && !done.extra)) return;
  const pick = (type) => done.find(r => r.type === type);
  const hit = pick('hit'), nys = pick('fixation'), cov = pick('cover');
  const res = { id: Math.random().toString(36).slice(2, 9), type: 'hints', label: 'HINTS (head impulse, nystagmus, test of skew)', created: new Date().toISOString(), subject: app.subject(),
    W: innerWidth, H: innerHeight, geom: null, calibrated: model.calibrated, mode: tracker.mode, segments: [], samples: [], noSamples: true,
    hints: { hit: hit?.analysis.hit || null, nys: nys?.analysis.nys || null, skew: cov?.analysis.cover || null, hearing: done.extra || null,
      ids: done.map(r => r.id), parts: kinds, aborted: !!done.aborted } };
  await addResult(res);
  showTab('results'); document.getElementById(`res-${res.id}`)?.scrollIntoView({ behavior: 'smooth' });
});
document.querySelectorAll('[data-run]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.run;
  if (k !== 'battery') return runKinds([k]);
  const kinds = [...document.querySelectorAll('.batteryList input:checked')].map(i => i.value);
  if (!kinds.length) return toast('Tick at least one test for the battery.');
  runKinds(kinds);
}));

$('btnVid').addEventListener('click', async () => {
  const f = $('vidFile').files[0];
  if (!f) return toast('Choose a video file first.');
  $('btnVid').disabled = true;
  try {
    const res = await analyseVideoFile(app, f, $('vidLabel').value.trim(), Number($('vidRate').value), (m) => { $('vidProgress').textContent = m; });
    if (res.samples.filter(s => s.face).length < 20) toast('The face/eyes were not detected in this video. The whole face must be visible (MediaPipe needs a face, not an eye close-up).', 7000);
    await addResult(res);
    showTab('results');
  } catch (e) { console.error(e); toast(esc(e.message)); $('vidProgress').textContent = e.message; }
  finally { $('btnVid').disabled = false; }
});

async function runInteractive(fn, opts, post) {
  readSettings();
  if (fn === runOTR) phoneHint(['otr']);
  const res = await fn(app, opts);
  if (!res) return;
  post?.(res);
  await addResult(res);
  showTab('results');
  document.getElementById(`res-${res.id}`)?.scrollIntoView({ behavior: 'smooth' });
}
$('btnSVV').addEventListener('click', () => runInteractive(runSVV, { n: Math.max(2, Math.round(Number($('svvN').value) || 8)), eyes: $('svvEyes').value }));
$('btnOTR').addEventListener('click', () => {
  if (tracker.mode === 'off') toast('Camera is off – the head tilt will not be measured (start the camera in Camera & setup for the full test).', 6000);
  runInteractive(runOTR, { posture: Number($('otrPosture').value) || 0, cover: $('otrCover').checked, align: $('otrAlign').checked, ecc: Number($('otrEcc').value) || 15 }, (res) => {
    // the SVV is measured once, in the SVV test: use the subject's latest SVV result
    const sid = res.subject?.id || '';
    const v = results.find(r => r.type === 'svv' && (r.subject?.id || '') === sid && r.analysis?.svv);
    if (v) res.svvRef = { ...v.analysis.svv, id: v.id, created: v.created };
  });
});

$('btnDiplopia').addEventListener('click', async () => {
  readSettings();
  phoneHint(['diplopia']);
  const res = await runDiplopia(app, { redEye: 'L', ecc: Number($('dpEcc').value) || 15, lines: $('dpLines').checked });
  if (!res) return;
  await addResult(res);
  showTab('results');
  document.getElementById(`res-${res.id}`)?.scrollIntoView({ behavior: 'smooth' });
});

// standalone nystagmus video: zoomed, head-stabilised eyes + trace; the samples are analysed like a fixation recording
const nys = { rec: null, samples: [], off: null, t0: 0, timer: 0 };
$('btnNysRec').addEventListener('click', async () => {
  const btn = $('btnNysRec');
  if (!nys.rec) {
    if (!requireTracking()) return;
    if (!EyeVideoRecorder.supported()) return toast('Video recording is not supported in this browser (try Chrome, Edge, Firefox or Safari 14.1+).');
    unlockAudio();
    nys.samples = []; nys.t0 = performance.now() / 1000;
    nys.rec = new EyeVideoRecorder(tracker, { label: $('nvLabel').value.trim() || 'nystagmus video', subject: app.subject().id, degOf: app.eyeDeg, preview: $('nvPreview') });
    nys.off = tracker.on((s) => nys.samples.push({ t: +(s.t - nys.t0).toFixed(4), seg: 0, face: s.face ? 1 : 0, blink: s.blink ? 1 : 0, H: s.H, V: s.V, HR: s.HR, HL: s.HL, VR: s.VR, VL: s.VL, yaw: s.yaw, pitch: s.pitch, op: s.open }));
    try { nys.rec.start(); } catch (e) { nys.off(); nys.rec = null; return toast('Could not start recording: ' + esc(e.message)); }
    $('nvPreview').hidden = false;
    btn.textContent = '■ Stop recording';
    nys.timer = setInterval(() => { $('nvStatus').textContent = `Recording… ${(performance.now() / 1000 - nys.t0).toFixed(0)} s`; }, 500);
    return;
  }
  clearInterval(nys.timer);
  nys.off();
  const blob = await nys.rec.stop();
  nys.rec = null;
  btn.textContent = '● Start recording';
  $('nvPreview').hidden = true;
  const label = $('nvLabel').value.trim() || 'nystagmus video';
  const S = nys.samples, dur = S.length ? S[S.length - 1].t : 0;
  $('nvStatus').textContent = `Recorded ${dur.toFixed(1)} s.`;
  if (blob) download(blob, `webeye_nystagmus_${subjTag()}_${slug(label)}_${stamp()}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
  if (S.length > 30) {
    const t0 = S.find(s => s.t >= 0)?.t ?? 0;
    await addResult({ id: Math.random().toString(36).slice(2, 9), type: 'nysvideo', label: `Nystagmus video: ${label}`, created: new Date().toISOString(), subject: app.subject(),
      W: innerWidth, H: innerHeight, geom: null, calibrated: false, fps: Math.round(tracker.fps), mode: tracker.mode,
      segments: [{ name: label, kind: 'fix', t0, t1: dur, meta: { pos: 'video', tdeg: null } }], samples: S, eyeVideoBlob: blob });
  }
});

// ------------------------------------------------------------------ results
async function addResult(res, { persist = true } = {}) {
  res.analysis = analyse(res);
  results.unshift(res);
  if (persist) { try { await db.put(res); } catch (e) { console.warn('IndexedDB save failed', e); } }
  renderResults();
}

const ICON = { good: '✓', warning: '▲', critical: '✕', info: 'i' };
function renderResults() {
  $('resultCount').textContent = results.length;
  const list = $('resultsList');
  list.innerHTML = results.length ? '' : '<p class="muted center">No tests run yet.</p>';
  for (const res of results) {
    const a = res.analysis;
    const el = document.createElement('article');
    el.className = 'result'; el.id = `res-${res.id}`;
    const subj = res.subject?.id ? ` · ${esc(res.subject.id)}` : '';
    el.innerHTML = `
      <header><h3>${esc(res.label)}</h3>
        <span class="muted">${new Date(res.created).toLocaleString()}${subj} · ${res.noSamples ? 'subjective test (no eye tracking)' : `${Math.round(a.fs)} fps · ${res.calibrated ? 'calibrated' : 'uncalibrated (≈ degrees)'} · valid ${Math.round(a.quality.validFrac * 100)}%${Number.isFinite(a.quality.blinkRate) ? ` · ${a.quality.blinkRate.toFixed(0)} blinks/min` : ''}`}${res.mode === 'sim' ? ' · <b>simulation</b>' : ''}${res.aborted ? ' · stopped early' : ''}</span></header>
      ${a.summary.map(v => `<div class="verdict ${v.level}"><span class="ic">${ICON[v.level] || ''}</span><div>${v.text}</div></div>`).join('')}
      ${a.notes?.length ? `<ul class="notes">${a.notes.map(n => `<li>${n}</li>`).join('')}</ul>` : ''}
      ${a.tables.map(t => `<h4>${esc(t.title)}</h4><div class="tablewrap"><table class="metrics"><thead><tr>${t.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>${t.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`).join('')}
      ${a.legend ? `<p class="hint">${a.legend}</p>` : ''}
      <div class="figlist"></div>
      ${a.plots.length ? `<details class="plots" open><summary>Eye-position traces (${a.plots.length})</summary><div class="plotlist"></div></details>` : ''}
      <div class="row noprint">
        <button data-act="metrics">Metrics (CSV)</button>
        ${res.trials ? '<button data-act="csv">Settings (CSV)</button>' : res.noSamples ? '<button data-act="csv">Chart points (CSV)</button>' : '<button data-act="csv">Samples (CSV)</button>'}
        <button data-act="json">Result (JSON)</button>
        ${res.eyeVideoBlob ? `<button data-act="vid">Eye video (${res.eyeVideoBlob.type.includes('mp4') ? 'MP4' : 'WebM'})</button>` : ''}
        <button data-act="del">Delete</button>
      </div>`;
    list.append(el);
    const D = prepare(res);
    const pl = el.querySelector('.plotlist');
    const details = el.querySelector('details.plots');
    if (pl) {
      const drawPlots = () => { if (pl.childElementCount) return; for (const p of a.plots) makePlot(pl, D, p, D.unit); };
      if (results.indexOf(res) < 3) drawPlots(); else { details.open = false; details.addEventListener('toggle', drawPlots, { once: true }); }
    }
    const fl = el.querySelector('.figlist');
    for (const fig of a.figures || []) {
      const box = document.createElement('div');
      box.className = 'figbox';
      box.innerHTML = `<div class="row between"><h4>${esc(fig.title)}</h4><button class="noprint small">Save PNG</button></div>`;
      const c = document.createElement('canvas');
      c.className = 'figure' + (fig.kind === 'series' ? ' wide' : '');
      box.append(c); fl.append(box);
      requestAnimationFrame(() => renderFigure(c, res, fig).catch(e => console.warn(e)));
      box.querySelector('button').onclick = async () => {
        const x = document.createElement('canvas');
        await renderFigure(x, res, fig, { pal: LIGHT, width: 1400, dpr: 2 });
        x.toBlob(b => download(b, `webeye_${fig.file || res.type}_${subjTag()}_${stamp()}.png`), 'image/png');
      };
    }
    el.querySelector('[data-act=metrics]').onclick = () => download(new Blob([metricsCSV([res])], { type: 'text/csv' }), `webeye_${res.type}_metrics_${subjTag()}_${stamp()}.csv`);
    el.querySelector('[data-act=csv]').onclick = () => download(new Blob([toCSV(res)], { type: 'text/csv' }), `webeye_${res.type}_${subjTag()}_${stamp()}.csv`);
    el.querySelector('[data-act=json]').onclick = () => download(new Blob([JSON.stringify(stripRes(res), null, 1)], { type: 'application/json' }), `webeye_${res.type}_${subjTag()}_${stamp()}.json`);
    const vb = el.querySelector('[data-act=vid]'); if (vb) vb.onclick = () => download(res.eyeVideoBlob, `webeye_eyes_${res.type}_${subjTag()}_${stamp()}.${res.eyeVideoBlob.type.includes('mp4') ? 'mp4' : 'webm'}`);
    el.querySelector('[data-act=del]').onclick = async () => { results.splice(results.indexOf(res), 1); await db.del(res.id).catch(() => {}); renderResults(); };
  }
  renderBatterySummary();
}

function renderBatterySummary() {
  const latest = {};
  for (const r of results) if (!latest[r.type]) latest[r.type] = r;
  const items = Object.values(latest);
  if (!items.length) { $('batterySummary').innerHTML = ''; return; }
  const s = app.subject();
  $('batterySummary').innerHTML = `
    <p class="muted">Subject: <b>${esc(s.id || '—')}</b>${s.age ? `, age ${esc(s.age)}` : ''}${s.notes ? ` · ${esc(s.notes)}` : ''} · Summary of the latest run of each test:</p>
    ${items.map(r => r.analysis.summary.filter(v => v.level !== 'good').map(v => `<div class="verdict ${v.level}"><span class="ic">${ICON[v.level]}</span><div><b>${esc(r.label)}:</b> ${v.text}</div></div>`).join('')
      || `<div class="verdict good"><span class="ic">✓</span><div><b>${esc(r.label)}:</b> no abnormality flagged.</div></div>`).join('')}
    <p class="disclaimer">Automated screening from webcam data – not diagnostic. Confirm abnormal findings clinically.</p>`;
}

function stripRes(res) {
  const { eyeVideoBlob, eyeVideoUrl, ...rest } = res;
  return rest;
}

function toCSV(res) {
  if (res.trials) {
    const cols = [...new Set(res.trials.flatMap(t => Object.keys(t)))];
    const q = (v) => (v == null ? '' : typeof v === 'number' ? (Number.isFinite(v) ? v : '') : `"${String(v).replace(/"/g, "'")}"`);
    return [cols.join(','), ...res.trials.map(t => cols.map(c => q(t[c])).join(','))].join('\n');
  }
  if (res.noSamples) {
    const f = (v) => (v == null || !Number.isFinite(v) ? '' : (+v).toFixed(3));
    return ['part,fixing_eye,chart_eye,position,target_x_deg,target_y_deg,cursor_x_deg,cursor_y_deg,dev_x_deg,dev_y_deg,line_tilt_deg,not_seen',
      ...(res.points || []).map(p => [p.part, p.fixEye, p.chartEye, p.pos, f(p.tx), f(p.ty), f(p.cx), f(p.cy), p.cx == null ? '' : f(p.cx - p.tx), p.cy == null ? '' : f(p.cy - p.ty), f(p.rot), p.missing ? 1 : 0].join(','))].join('\n');
  }
  const D = prepare(res);
  const cols = ['t', 'segment', 'face', 'blink', 'valid', 'H_raw', 'V_raw', 'HR_raw', 'HL_raw', 'VR_raw', 'VL_raw', 'gaze_x_px', 'gaze_y_px', 'target_x_px', 'target_y_px',
    'x_deg', 'y_deg', 'xR_deg', 'xL_deg', 'yR_deg', 'yL_deg', 'target_x_deg', 'target_y_deg', 'head_yaw', 'head_pitch',
    'lid_aperture_R', 'lid_aperture_L', 'MRD1_R_mm', 'MRD1_L_mm', 'pupil_R_mm', 'pupil_L_mm', 'target_dist_deg', 'nearest_object'];
  const f = (v, d = 4) => v == null || !Number.isFinite(v) ? '' : (+v).toFixed(d);
  const lines = [cols.join(',')];
  res.samples.forEach((s, i) => {
    const sn = res.segments[s.seg]?.name || '';
    lines.push([f(s.t), `"${sn.replace(/"/g, "'")}"`, s.face, s.blink, D.valid[i], f(s.H, 5), f(s.V, 5), f(s.HR, 5), f(s.HL, 5), f(s.VR, 5), f(s.VL, 5),
      f(s.gx, 1), f(s.gy, 1), f(s.tx, 1), f(s.ty, 1), f(D.x[i], 3), f(D.y[i], 3), f(D.xR[i], 3), f(D.xL[i], 3), f(D.yR[i], 3), f(D.yL[i], 3), f(D.tx[i], 3), f(D.ty[i], 3), f(s.yaw, 1), f(s.pitch, 1),
      f(s.opR, 3), f(s.opL, 3), f(s.mrdR * 11.7, 2), f(s.mrdL * 11.7, 2), f(s.pR * 11.7, 2), f(s.pL * 11.7, 2), f(s.od, 2), s.on ?? ''].join(','));
  });
  return lines.join('\n');
}

$('btnExportAll').addEventListener('click', () => {
  if (!results.length) return toast('No results yet.');
  download(new Blob([JSON.stringify({ app: 'WebEye', version: 1, exported: new Date().toISOString(), subject: app.subject(), results: results.map(stripRes) })], { type: 'application/json' }), `webeye_results_${subjTag()}_${stamp()}.json`);
});
$('resLoad').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    const arr = Array.isArray(j) ? j : j.results ? j.results : [j];
    let n = 0;
    for (const r of arr.reverse()) if (r.samples && r.segments) { if (!results.some(x => x.id === r.id)) { await addResult(r); n++; } }
    toast(`Loaded ${n} result(s).`);
  } catch (err) { toast('Could not read file: ' + esc(err.message)); }
  e.target.value = '';
});
$('btnCsvAll').addEventListener('click', () => {
  if (!results.length) return toast('No results yet.');
  download(new Blob([metricsCSV(results)], { type: 'text/csv' }), `webeye_metrics_${subjTag()}_${stamp()}.csv`);
});
// report branding: logo (downscaled PNG data URL) and heading, kept in localStorage.
// Stored logo '' = the default COPHE logo (img/logo.png), 'none' = no logo, otherwise a custom data URL.
const DEFAULT_LOGO = 'img/logo.png';
const BRAND = { stored: localStorage.getItem('webeye.logo') || '', logo: '', heading: localStorage.getItem('webeye.heading') || '' };
let defaultLogoURL = '';
async function loadDefaultLogo() {
  if (defaultLogoURL) return defaultLogoURL;
  try {
    const img = new Image();
    await new Promise((r, j) => { img.onload = r; img.onerror = j; img.src = DEFAULT_LOGO; });
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    defaultLogoURL = c.toDataURL('image/png');
  } catch { defaultLogoURL = ''; }
  return defaultLogoURL;
}
function showBrand() {
  const custom = BRAND.stored && BRAND.stored !== 'none';
  BRAND.logo = BRAND.stored === 'none' ? '' : custom ? BRAND.stored : defaultLogoURL;
  const src = BRAND.stored === 'none' ? '' : custom ? BRAND.stored : DEFAULT_LOGO;
  $('logoPreview').hidden = !src; $('logoClear').hidden = !src; $('logoDefault').hidden = !BRAND.stored;
  if (src) { $('logoPreview').src = src; $('printLogo').src = src; }
  $('printLogo').hidden = !src;
  $('printHeading').textContent = BRAND.heading;
  $('reportHeading').value = BRAND.heading;
}
function setLogo(v) {
  BRAND.stored = v;
  try { if (v) localStorage.setItem('webeye.logo', v); else localStorage.removeItem('webeye.logo'); }
  catch { toast('Logo too large to remember – it will be used until the page is reloaded.'); }
  showBrand();
}
showBrand();
loadDefaultLogo().then(showBrand);
$('logoFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const url = URL.createObjectURL(f);
    const img = new Image();
    await new Promise((r, j) => { img.onload = r; img.onerror = () => j(new Error('not an image')); img.src = url; });
    const k = Math.min(1, 600 / (img.naturalWidth || 600), 300 / (img.naturalHeight || 300));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((img.naturalWidth || 600) * k)); c.height = Math.max(1, Math.round((img.naturalHeight || 300) * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    setLogo(c.toDataURL('image/png'));
    toast('Logo added to the report.');
  } catch (err) { toast('Could not read that image: ' + esc(err.message)); }
});
$('logoClear').addEventListener('click', () => setLogo('none'));
$('logoDefault').addEventListener('click', () => setLogo(''));
$('reportHeading').addEventListener('input', (e) => { BRAND.heading = e.target.value.trim(); localStorage.setItem('webeye.heading', BRAND.heading); $('printHeading').textContent = BRAND.heading; });

$('btnPdf').addEventListener('click', async () => {
  if (!results.length) return toast('No results yet.');
  const b = $('btnPdf'); b.disabled = true;
  try {
    if (!BRAND.stored) { await loadDefaultLogo(); showBrand(); }
    const blob = await exportPDF(results, app.subject(), (m) => { b.textContent = m; }, { logo: BRAND.logo, heading: BRAND.heading });
    download(blob, `webeye_report_${subjTag()}_${stamp()}.pdf`);
  } catch (e) { console.error(e); toast('PDF export failed: ' + esc(e.message) + ' – using the print dialog instead.'); $('btnPrint').click(); }
  finally { b.disabled = false; b.textContent = 'PDF summary report'; }
});
$('btnPrint').addEventListener('click', () => { showTab('results'); document.querySelectorAll('#resultsList details').forEach(d => { d.open = true; d.dispatchEvent(new Event('toggle')); }); setTimeout(() => print(), 400); });
$('btnClearRes').addEventListener('click', async () => {
  if (!results.length || !confirm('Delete all stored results from this browser? (Download them first if needed.)')) return;
  results.length = 0; await db.clear().catch(() => {}); renderResults();
});

// ------------------------------------------------------------------ heatmap
const hm = { img: null, src: null, session: null, tainted: false };

function setStimulus(src, img = null, tainted = false) {
  hm.src = src; hm.img = img; hm.tainted = tainted; hm.session = null;
  $('btnHmStart').disabled = false;
  $('hmSrcInfo').innerHTML = src.kind === 'image'
    ? `Picture: <b>${esc(src.name)}</b> (${img.naturalWidth}×${img.naturalHeight})${tainted ? ' – loaded without CORS: heatmap can be viewed but the combined PNG may not be exportable.' : ''}`
    : `Web page: <b>${esc(src.url)}</b> – shown in a frame. If it stays blank the site forbids embedding: upload a screenshot instead. Scrolling inside the page is not tracked.`;
  redrawHeatmap();
}

$('hmFile').addEventListener('change', (e) => {
  const f = e.target.files[0]; if (!f) return;
  const img = new Image();
  img.onload = () => setStimulus({ kind: 'image', name: f.name }, img);
  img.onerror = () => toast('Could not open that image.');
  img.src = URL.createObjectURL(f);
  e.target.value = '';
});

function loadImg(url, cors) {
  return new Promise((res, rej) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    const to = setTimeout(() => rej(new Error('timeout')), 8000);
    img.onload = () => { clearTimeout(to); res(img); };
    img.onerror = () => { clearTimeout(to); rej(new Error('load error')); };
    img.src = url;
  });
}
$('btnHmUrl').addEventListener('click', async () => {
  let url = $('hmUrl').value.trim();
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const looksImg = /\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?|#|$)/i.test(url);
  try { const img = await loadImg(url, true); return setStimulus({ kind: 'image', name: url, url }, img); } catch {}
  if (looksImg) {
    try { const img = await loadImg(url, false); return setStimulus({ kind: 'image', name: url, url }, img, true); } catch {}
    return toast('Could not load that image URL.');
  }
  setStimulus({ kind: 'url', url, name: url });
});

async function grabTabFrame(stream) {
  const v = document.createElement('video');
  v.srcObject = stream; v.muted = true; await v.play();
  await new Promise(r => setTimeout(r, 400));
  const c = document.createElement('canvas');
  c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  const img = new Image();
  await new Promise(r => { img.onload = r; img.src = c.toDataURL('image/jpeg', 0.9); });
  return img;
}

$('btnHmStart').addEventListener('click', async () => {
  if (!hm.src || !requireTracking()) return;
  if (!model.calibrated) toast('Tip: calibrate first – uncalibrated heatmaps are only approximate.', 5000);
  readSettings();
  const isUrl = hm.src.kind === 'url';
  let capStream = null;
  if (isUrl && $('hmCapture').checked && navigator.mediaDevices?.getDisplayMedia) {
    try {
      capStream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' });
    } catch (e) { toast('Screen capture declined – the heatmap will be saved without the page image.'); }
  }
  await stage.open({ bg: '#000', sim: tracker.mode === 'sim' });
  const W = stage.W, H = stage.H;
  let rect;
  if (isUrl) {
    rect = { x: 0, y: 0, w: W, h: H };
    stage.frame.hidden = false; stage.frame.style.pointerEvents = 'none'; stage.frame.src = hm.src.url;
    stage.canvas.style.display = 'none';
  } else {
    const iw = hm.img.naturalWidth, ih = hm.img.naturalHeight, s = Math.min(W / iw, H / ih);
    rect = { x: (W - iw * s) / 2, y: (H - ih * s) / 2, w: iw * s, h: ih * s };
  }
  const drawImg = () => { if (!isUrl) { stage.clear('#000'); stage.ctx.drawImage(hm.img, rect.x, rect.y, rect.w, rect.h); } };
  drawImg();
  const ok = await stage.waitStart(`<b>Free viewing</b><br>Look at the ${isUrl ? 'page' : 'picture'} naturally for ${$('hmDur').value} s.`);
  if (!ok) { stage.canvas.style.display = ''; capStream?.getTracks().forEach(t => t.stop()); return stage.close(); }
  const session = { version: 1, kind: 'heatmap', created: new Date().toISOString(), subject: app.subject(), source: { ...hm.src }, stage: { W, H }, rect,
    pxPerDeg: geom.pxPerDeg(), calibrated: model.calibrated, mode: tracker.mode, samples: [] };
  const t0 = performance.now() / 1000;
  const off = tracker.on((s) => {
    const g = app.gazeOf(s, W, H);
    session.samples.push({ t: +(s.t - t0).toFixed(4), u: g ? +((g.x - rect.x) / rect.w).toFixed(5) : null, v: g ? +((g.y - rect.y) / rect.h).toFixed(5) : null, valid: s.valid && !!g ? 1 : 0 });
  });
  const live = $('hmLive').checked && !isUrl;
  let lastLive = 0;
  const liveCanvas = document.createElement('canvas');
  await stage.run(Number($('hmDur').value) || 15, (t) => {
    if (app.settings.showGaze && tracker.latest) app.moveStageGaze(tracker.latest, W, H);
    if (live && t - lastLive > 0.5) {
      lastLive = t;
      renderHeatmap(liveCanvas, session, hm.img, { radiusDeg: Number($('hmRadius').value), opacity: Number($('hmOpacity').value), mode: 'samples', transparent: true });
      drawImg(); stage.ctx.drawImage(liveCanvas, rect.x, rect.y, rect.w, rect.h);
    }
  });
  off();
  session.duration = session.samples.length ? session.samples[session.samples.length - 1].t : 0;
  if (capStream) {
    stage.showGaze(false); stage.hideMsg();
    try { hm.img = await grabTabFrame(capStream); hm.tainted = false; session.captured = true; } catch (e) { console.warn(e); }
    capStream.getTracks().forEach(t => t.stop());
  }
  stage.canvas.style.display = '';
  stage.close();
  hm.session = session;
  showTab('heatmap');
  redrawHeatmap();
  toast(`Recorded ${session.samples.length} gaze samples.`);
});

function hmOpts() {
  return { radiusDeg: Number($('hmRadius').value), opacity: Number($('hmOpacity').value), mode: $('hmMode').value, scan: $('hmScan').checked, hideImg: $('hmHideImg').checked };
}
function redrawHeatmap() {
  const c = $('hmCanvas');
  if (!hm.session) {
    if (hm.img) { c.width = Math.min(1600, hm.img.naturalWidth); c.height = Math.round(c.width * hm.img.naturalHeight / hm.img.naturalWidth); c.getContext('2d').drawImage(hm.img, 0, 0, c.width, c.height); }
    else { c.width = 800; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#9c9c9c'; g.font = '16px system-ui'; g.textAlign = 'center'; g.fillText(hm.src?.kind === 'url' ? 'Web page loaded – press Start viewing' : 'Load a picture or URL, then press Start viewing', 400, 100); }
    $('hmStats').textContent = '';
    return;
  }
  const S = hm.session;
  const r = renderHeatmap(c, S, hm.img, hmOpts());
  const valid = S.samples.filter(s => s.valid).length;
  const inside = S.samples.filter(s => s.valid && s.u >= 0 && s.u <= 1 && s.v >= 0 && s.v <= 1).length;
  const md = median(r.fix.map(f => f.dur));
  $('hmStats').innerHTML = `${esc(S.source.name || S.source.url)} · ${S.duration.toFixed(1)} s · ${S.samples.length} samples (${Math.round(100 * valid / (S.samples.length || 1))}% valid, ${Math.round(100 * inside / (valid || 1))}% on stimulus) · ${r.fix.length} fixations${r.fix.length ? `, median ${Math.round(md * 1000)} ms` : ''} · ${S.calibrated ? 'calibrated' : 'uncalibrated – approximate'}${S.source.kind === 'url' && !hm.img ? ' · no page screenshot' : ''}`;
}
['hmRadius', 'hmOpacity', 'hmMode', 'hmScan', 'hmHideImg'].forEach(id => $(id).addEventListener('input', redrawHeatmap));

const hmName = () => `webeye_heatmap_${subjTag()}_${slug((hm.session?.source.name || '').split('/').pop())}_${stamp()}`;
function needSession() { if (!hm.session) { toast('Record a viewing session first (or open a saved one).'); return false; } return true; }
$('btnHmPng').addEventListener('click', () => {
  if (!needSession()) return;
  redrawHeatmap();
  try { $('hmCanvas').toBlob(b => b ? download(b, hmName() + '.png') : toast('Export failed.'), 'image/png'); }
  catch (e) { toast('This picture was loaded from another site without CORS permission, so the browser blocks exporting it. Saving the heatmap layer only.'); $('btnHmPngOnly').click(); }
});
$('btnHmPngOnly').addEventListener('click', () => {
  if (!needSession()) return;
  const c = document.createElement('canvas');
  const { w, h } = baseSize(hm.session, hm.img);
  renderHeatmap(c, hm.session, { naturalWidth: w, naturalHeight: h, width: w, height: h }, { ...hmOpts(), transparent: true });
  c.toBlob(b => download(b, hmName() + '_layer.png'), 'image/png');
});
$('btnHmCsv').addEventListener('click', () => {
  if (!needSession()) return;
  const S = hm.session, { w, h } = baseSize(S, hm.img);
  const fix = detectFixations(S.samples, w, h, radiusPx(S, w, 1.5));
  const fixOf = (t) => fix.findIndex(f => t >= f.t0 && t <= f.t1);
  const lines = ['t,u,v,x_img_px,y_img_px,valid,fixation_id'];
  for (const s of S.samples) {
    const fi = s.valid ? fixOf(s.t) : -1;
    lines.push([s.t, s.u ?? '', s.v ?? '', Number.isFinite(s.u) ? (s.u * w).toFixed(1) : '', Number.isFinite(s.v) ? (s.v * h).toFixed(1) : '', s.valid, fi >= 0 ? fi + 1 : ''].join(','));
  }
  lines.push('', 'fixation_id,u,v,x_img_px,y_img_px,start_s,end_s,duration_ms');
  fix.forEach((f, i) => lines.push([i + 1, f.u.toFixed(5), f.v.toFixed(5), (f.u * w).toFixed(1), (f.v * h).toFixed(1), f.t0.toFixed(3), f.t1.toFixed(3), Math.round(f.dur * 1000)].join(',')));
  download(new Blob([lines.join('\n')], { type: 'text/csv' }), hmName() + '.csv');
});
$('btnHmJson').addEventListener('click', () => {
  if (!needSession()) return;
  const S = { ...hm.session };
  if (hm.img) {
    try {
      const c = document.createElement('canvas'), k = Math.min(1, 1600 / hm.img.naturalWidth);
      c.width = Math.round(hm.img.naturalWidth * k); c.height = Math.round(hm.img.naturalHeight * k);
      c.getContext('2d').drawImage(hm.img, 0, 0, c.width, c.height);
      S.imageDataUrl = c.toDataURL('image/jpeg', 0.88);
      S.imageSize = { w: hm.img.naturalWidth, h: hm.img.naturalHeight };
    } catch { /* tainted */ }
  }
  S.settings = hmOpts();
  download(new Blob([JSON.stringify(S)], { type: 'application/json' }), hmName() + '.json');
});
$('hmSession').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const S = JSON.parse(await f.text());
    if (S.kind !== 'heatmap') throw new Error('not a WebEye heatmap session');
    let img = null;
    if (S.imageDataUrl) {
      img = await loadImg(S.imageDataUrl, false);
      if (S.imageSize) { // restore original dimensions for consistent radii
        const c = document.createElement('canvas'); c.width = S.imageSize.w; c.height = S.imageSize.h;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        img = await loadImg(c.toDataURL('image/jpeg', 0.92), false);
      }
    }
    hm.src = S.source; hm.img = img; hm.session = S; hm.tainted = false;
    if (S.settings) { $('hmRadius').value = S.settings.radiusDeg; $('hmOpacity').value = S.settings.opacity; $('hmMode').value = S.settings.mode; $('hmScan').checked = S.settings.scan; }
    $('hmSrcInfo').innerHTML = `Opened saved session: <b>${esc(S.source?.name || S.source?.url)}</b> recorded ${new Date(S.created).toLocaleString()}${S.subject?.id ? ` (${esc(S.subject.id)})` : ''}.`;
    $('btnHmStart').disabled = !(S.source?.kind === 'url' || img);
    redrawHeatmap();
  } catch (err) { toast('Could not open session: ' + esc(err.message)); }
  e.target.value = '';
});
$('btnHmVideo').addEventListener('click', async () => {
  if (!needSession()) return;
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return toast('Video recording is not supported in this browser (try Chrome, Edge or Firefox).');
  const b = $('btnHmVideo'); b.disabled = true;
  try {
    const blob = await recordReplay($('hmCanvas'), hm.session, hm.tainted ? null : hm.img, hmOpts(), (p) => { b.textContent = `Recording… ${Math.round(p * 100)}%`; });
    download(blob, hmName() + (blob.type.includes('mp4') ? '.mp4' : '.webm'));
  } catch (e) { console.error(e); toast('Recording failed: ' + esc(e.message)); }
  finally { b.disabled = false; b.textContent = 'Record replay video (WebM)'; redrawHeatmap(); }
});

// ------------------------------------------------------------------ startup
(async () => {
  try {
    const stored = await db.all();
    stored.sort((a, b) => a.created.localeCompare(b.created));
    for (const r of stored) await addResult(r, { persist: false });
  } catch (e) { console.warn('No stored results', e); }
  renderResults();
  redrawHeatmap();
  if (model.calibrated) $('calResult').innerHTML = `<div class="verdict warning"><span class="ic">▲</span><div>A previous calibration (${new Date(model.m.meta?.when || Date.now()).toLocaleString()}) was restored. Re-calibrate if you moved, changed screens or lighting.</div></div>`;
  if (!window.isSecureContext) toast('Camera access needs https:// or localhost.', 8000);
})();
