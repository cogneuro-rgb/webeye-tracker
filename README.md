# WebEye — webcam eye tracker & nystagmus screen

A browser-only eye tracker built with HTML + JavaScript. It uses a webcam (or a phone's front camera) and
[MediaPipe Face Landmarker](https://developers.google.com/mediapipe/solutions/vision/face_landmarker) iris landmarks.
Nothing is uploaded: video is processed in the browser, and results are stored locally (IndexedDB) and downloaded as files.

**▶ Live app:** https://cogneuro-rgb.github.io/webeye-tracker/ (GitHub Pages, served over https so the camera works)

> ⚠️ Research / educational tool, **not a medical device**. Webcam tracking runs at 30–60 fps with ~1–2° accuracy, so it
> misses low-amplitude or torsional nystagmus and under-estimates saccade velocity. Confirm findings clinically (VNG/VOG).

## Features

| Tab | What it does |
|---|---|
| **1 · Camera & setup** | Choose camera (webcam, phone front/rear, virtual phone-webcam apps, or *mouse simulation* to try it without a camera). Live iris overlay, frame rate, blink detection, head pose and camera-estimated viewing distance. Optional screen geometry: match a bank card (85.6 mm) to get true px/mm, and set the viewing distance, so everything is reported in degrees. |
| **2 · Calibrate** | 5 / 9 / 13-point full-screen gaze calibration (quadratic ridge regression of iris position → screen), automatic 5-point validation with accuracy and precision in degrees, and a live gaze-check screen. Optional: without calibration an anatomical approximation is used. |
| **3 · Eye-movement tests** | **Fixation / gaze holding** at centre, left, right, up, down, return to centre (rebound) and blank screen (fixation removed). **Smooth pursuit** (sinusoidal, configurable Hz/amplitude, horizontal and vertical). **Saccades** (random-amplitude steps, optional gap paradigm). **OKN** (moving stripes, left/right and optionally up/down). **Full battery**, and **video analysis** of an uploaded face recording (e.g. phone video). Optional eye-video recording during tests and drift correction before each test. |
| **4 · Heatmap viewer** | Upload a picture or enter an image / web-page URL, view it full screen while gaze is recorded, then see the heatmap (all samples or fixation-weighted), numbered scan-path and fixation statistics. Save **picture + heatmap PNG**, heatmap layer PNG, gaze + fixation CSV, a **session JSON** (with the picture embedded, re-openable later) and an animated **replay video (WebM)** of the gaze building up the heatmap. For web pages, the tab can be screen-captured at the end so the heatmap can be saved over the page. |
| **5 · Results & data** | Automatic interpretation for every test, metrics tables, interactive eye-position traces (both eyes + each eye, target, detected fast phases), CSV/JSON export, eye-video download, print/PDF report. |

### What the analysis reports

* **Nystagmus (fixation tests & videos)** — velocity-threshold fast-phase detection (Engbert & Kliegl), beat direction and
  frequency, slow-phase velocity (SPV), direction consistency, pendular oscillation (spectral peak 1–8 Hz), square-wave
  jerks, fixation stability (BCEA). Pattern notes: gaze-evoked (direction-changing) nystagmus, unidirectional nystagmus
  obeying Alexander's law (peripheral vestibular pattern), down-/up-beat, increase with fixation removed, rebound.
* **Pursuit** — desaccaded velocity gain, peak-velocity gain, gain per direction (asymmetry), lag, catch-up saccade rate,
  saccadic fraction.
* **Saccades** — latency, gain (hypo-/hypermetria), final position error, peak velocity, adduction/abduction velocity ratio
  between the eyes (INO screen; needs ≥ 60 fps to be meaningful).
* **OKN** — beat rate, slow-phase velocity and gain per stimulus direction, left/right and up/down asymmetry.

## Using it

1. Open the GitHub Pages URL in Chrome / Edge / Firefox / Safari (desktop or phone). Allow camera access.
2. **Camera & setup** → *Start camera*. Sit 50–70 cm away, face evenly lit, head still (a chin rest helps).
3. (Optional) match the bank-card box and set viewing distance.
4. **Calibrate** → *Start calibration* and look at each dot. Aim for validation accuracy < 2°.
5. **Eye-movement tests** → run tests (Space / tap starts; Esc or the ✕ Stop button stops). Or **Heatmap viewer** for pictures / pages.
6. **Results & data** → review and download.

Top bar: **◎ Gaze pointer** shows / hides a live gaze dot on the page (shortcut **G** toggles, **Esc** hides);
**☀ / ☾** switches light and dark theme (remembered per browser).

Phone as the camera: open the app on the phone itself (front camera), or use a phone-webcam app (Camo, DroidCam,
Continuity Camera, Windows Phone Link) so the phone appears as a webcam in the *Source* list. Slow-motion phone videos of
the face can be analysed with *Analyse a video*.

## Run locally

Any static web server works (the camera needs `https://` or `localhost`):

```bash
python -m http.server 8765
# open http://localhost:8765
```

## Deploy on GitHub Pages

Push this folder to a GitHub repository, then *Settings → Pages → Deploy from a branch → `main` / root*.

## Files

```
index.html        UI
css/style.css     styles (incl. print report)
js/tracker.js     camera + MediaPipe iris features, blink, head pose, distance
js/gaze.js        screen geometry, calibration regression, One-Euro filter
js/stage.js       full-screen stimulus stage
js/tests.js       stimulus definitions, recording runner, video analysis
js/analysis.js    saccade / nystagmus / pursuit / OKN analysis
js/plots.js       trace plots
js/heatmap.js     heatmap density, fixations, scan-path, replay video
js/store.js       IndexedDB persistence
js/app.js         wiring
```

## Data formats

* **Samples CSV** — per frame: time, segment, blink/validity, raw iris features (`H`,`V` = iris offset in eye-widths, per
  eye), gaze px, target px, gaze/target in degrees (binocular and per eye), head yaw/pitch.
* **Result JSON** — the raw samples, segment timing and the analysis output; can be re-loaded in *Results*.
* **Heatmap session JSON** — gaze samples normalised to the stimulus (0–1), stimulus rectangle, px/degree, picture as data URL.

Sign conventions: + horizontal = subject's right, + vertical = down.

## Credits

Face/iris landmarks: Google MediaPipe Tasks Vision (Apache-2.0), loaded from jsDelivr / Google Storage.

MIT licence.
