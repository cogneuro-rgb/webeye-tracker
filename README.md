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
| **3 · Eye-movement tests** | **Fixation / gaze holding** at centre, left, right, up, down, return to centre (rebound) and blank screen (fixation removed). **Smooth pursuit** (sinusoidal, configurable Hz/amplitude, horizontal and vertical). **Saccades** (random-amplitude steps, optional gap paradigm). **OKN** (moving stripes, left/right and optionally up/down). **video analysis** of an uploaded face recording (e.g. phone video). Optional eye-video recording during tests and drift correction before each test. |
| **3 · Clinical examination modules** (same tab) | Nine-position gaze with a labelled photo grid, pupillary light reflex and anisocoria, fatigable ptosis, lateropulsion, head impulse test, cover test (test of skew), HINTS battery, VOR, convergence and near reflex, red-cyan diplopia chart, head tilt / skew deviation / ocular tilt reaction, subjective visual vertical, antisaccades, blink rate, multiple-object tracking, a stand-alone nystagmus video recorder, and a configurable full battery. See below. |
| **4 · Heatmap viewer** | Upload a picture or enter an image / web-page URL, view it full screen while gaze is recorded, then see the heatmap (all samples or fixation-weighted), numbered scan-path and fixation statistics. Save **picture + heatmap PNG**, heatmap layer PNG, gaze + fixation CSV, a **session JSON** (with the picture embedded, re-openable later) and an animated **replay video (WebM)** of the gaze building up the heatmap. For web pages, the tab can be screen-captured at the end so the heatmap can be saved over the page. |
| **5 · Results & data** | Automatic interpretation for every test, metrics tables, interactive eye-position traces (both eyes + each eye, target, detected fast phases), figures (photo grid, Hess/Lancaster chart, pupil and lid traces) with *Save PNG*, CSV/JSON export, eye-video download. **All metrics (CSV)** exports every result in one long-format table; **PDF summary report** builds a multi-page PDF (cover summary + one page per test with verdicts, tables, figures and traces). |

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

### Clinical examination modules

| Module | Procedure | Output |
|---|---|---|
| **9 positions of gaze** | Either follow a target at the centre and 8 positions, or (*camera method*) look into the camera and then as far as possible in each direction on an arrow, text and spoken cue. | **Labelled PNG photo grid** of the eyes in the 9 positions (examiner's view, yoke muscles per position), excursion map, horizontal/vertical excursion per eye and position, likely under-acting muscle(s), incomitance, lid aperture, nystagmus per position. |
| **Pupillary light reflex** | Live *pupil check* (shows whether each pupil can be tracked, and the live size of each pupil and their difference), dark adaptation, repeated full-screen **white flashes**, then steady light and dark again. Mode *Anisocoria only* skips the flashes (≈ 40 s: dark, white, dark). A warning appears on screen if a pupil is lost. Photosensitivity warning shown first. | **Anisocoria whenever it is measurable**: right − left diameter from frames in which both pupils were measured, with a 95% uncertainty, in dark and in light; reported when ≥ 0.4 mm and larger than its uncertainty, "uncertain" when the data are too noisy, "not assessable" when the pupils were not tracked. Pattern: larger in dark → sympathetic (Horner – flagged when the upper lid on the small-pupil side is also lower), larger in light → parasympathetic (III nerve – with ptosis on the same side – or Adie), equal → physiological. Plus constriction %, latency, max constriction velocity, 75 % recovery time, averaged response. |
| **Fatigable ptosis** | Sustained up-gaze (adjustable, default 60 s, target 25°) between baseline and recovery phases. Most screens (all phones, most laptops) cannot show a dot that high, so by default (*Auto*) the subject picks a spot on the wall above the screen and looks at it from the beep until the second beep; *Dot on the screen* keeps the old behaviour, and the report warns when the dot was much lower than asked. | MRD1-like lid height (≈ mm) per eye over time, **ptosis onset time** (drop ≥ 1.5 mm sustained, or ≥ 1 mm for 2 s), slope, Cogan lid-twitch on return to primary gaze, drift of gaze, blinks. |
| **VOR** | Fixate a target while turning the head side-to-side (or nodding) to a metronome; voice/beep cues. | Slow-phase VOR gain (eye vs head velocity) per direction, asymmetry, catch-up saccade rate. |
| **Convergence & near reflex** | Alternate between a far dot and a near target: nose tip, finger, or **small print at 20–25 cm** (accommodative target; the subject then says whether it was sharp). | Convergence amplitude per eye, asymmetry, how long convergence is held, near pupil constriction; with small print the **near triad** (convergence, accommodation, miosis) and **light–near dissociation** (compared with the subject's light-reflex result). |
| **Diplopia chart (red-cyan)** | Red-cyan glasses with the **red lens over the left eye**; the subject places a line seen by one eye over a line seen by the other in 9 positions (mouse/touch/keys, with tilt), for each eye. | Hess/Lancaster-style chart for each eye, deviation in degrees and prism dioptres, torsion, under-/over-acting muscles, chart-point CSV. |
| **Head tilt, skew deviation & ocular tilt reaction** | (1) Natural head posture and the **vertical alignment of the eyes during fixation**, measured by the webcam; (2) a webcam **cover test**: the subject covers one eye and then the other with a hand while the camera watches the uncovered eye; (3) with red-cyan glasses (red over the left eye) a red and a cyan half-line are lined up straight ahead, in right and left gaze and with the head tilted to each shoulder. The vertical-line (SVV) part of the triad is **not repeated** here: it is taken from the subject's latest *Subjective visual vertical* test. | Head tilt, vertical misalignment during fixation, **cover-test refixation** (vertical tropia = skew / hypertropia; eso / exo), vertical deviation and cyclodeviation in each glasses condition, **Parks–Bielschowsky three-step test**, skew deviation vs superior-oblique palsy, and the **ocular tilt reaction** (side and lesion localisation). |
| **Lateropulsion** | Fixate a dot, **close the eyes** for a few seconds, open them at a beep (repeated); then vertical and horizontal saccades. | **Ocular lateropulsion** (eyes found deviated to one side on opening, with corrective saccades), **saccadic lateropulsion** (vertical saccades veering to one side, horizontal saccades overshooting toward it), sideways head / trunk lean with the eyes closed; side and localisation (ipsipulsion in lateral medullary / Wallenberg syndrome, contrapulsion in superior cerebellar peduncle lesions). |
| **Head impulse test** | An examiner turns the subject's head quickly and unpredictably by 10–20° to each side while the subject looks at a dot (or the subject does it on voice cues); impulses are detected and counted live from the head yaw velocity. | VOR gain per impulse and side, overt catch-up saccades, gain asymmetry; positive test to one side = peripheral vestibular hypofunction. |
| **Cover test (test of skew)** | The subject covers one eye, then the other, with a hand on cues (1–4 rounds) while the camera watches the uncovered eye. | Vertical refixation (skew deviation / hypertropia) and horizontal refixation (eso / exo). |
| **Subjective visual vertical** | A single line in a dark room is turned until it looks vertical, from random starting tilts; optionally each eye alone. | Mean SVV tilt (normal ±2.5°) and SD, per eye, head tilt during the settings, interpretation. |
| **Antisaccades** | Look to the *opposite* side of a flashed cue (optional gap and practice trials). | Error rate (age-adjusted threshold), correct antisaccade latency, error correction rate. |
| **Blink rate** | Rest (look at the screen) and/or talking condition. | Blinks per minute vs norms, inter-blink interval, prolonged blinks/closures, incomplete closure per eye. |
| **Multiple-object tracking** | Several identical creatures move around; follow the one highlighted at the start, then click it. | Time gaze stayed on the target, distractor capture, answer accuracy per trial. |
| **Nystagmus video** | Record a zoomed, de-rotated video of both eyes with a live eye-position trace strip. | WebM/MP4 download, plus a result with nystagmus analysis. Any test can also record the zoomed eye video (*Eye video* setting). |

**Nystagmus classification.** Whenever nystagmus is found (fixation tests, videos, the 9-position test), it is classified by
waveform (jerk / pendular, linear / decreasing / increasing slow-phase velocity), plane and direction, gaze dependence
(Alexander's law and degree, direction-changing), the effect of removing fixation, conjugacy between the eyes and changes
over time. The most likely type is reported with its usual causes: peripheral vestibular, gaze-evoked, downbeat / upbeat,
pendular, infantile, dissociated (INO), see-saw, periodic alternating, or possible physiological end-point nystagmus.

**Full battery.** The *Full battery* section at the end of the tests page runs any ticked combination of the eye-movement
and clinical tests one after another.

**HINTS battery.** A separate section at the end of the tests page runs the **head impulse** test, **nystagmus** in the
centre, right and left gaze and with no target, and the **test of skew** (cover test), then asks about **new hearing loss**
(HINTS plus). Each part is saved as its own result, and a combined *HINTS* result reports a **central pattern** (any of:
normal head impulse, direction-changing / vertical / dissociated nystagmus, skew, new hearing loss – "INFARCT"), a
**peripheral pattern** (abnormal impulse on one side, unidirectional nystagmus beating away from it, no skew), or an
incomplete / indeterminate result. HINTS is only meaningful in an acute, continuous vestibular syndrome; this webcam version
is a screening aid and must not be used to rule out a stroke.

**Vertical alignment / skew.** Whenever the eyes fixate a central target (fixation test, primary position of the 9-gaze
test, the tilt / skew test) the vertical positions of the two irises are compared. A difference of 2° or more is reported as
a possible vertical misalignment such as a **skew deviation**, with a pointer to the cover test. In the 9-gaze test a
vertical deviation that reverses between right and left gaze is reported as alternating skew (abducting eye higher) or a
bilateral IV-nerve pattern (adducting eye higher). Facial asymmetry can mimic a small misalignment, so the cover test is the
stronger evidence.

**Logo.** The page, favicon and PDF report use the COPHE logo (`img/logo.png`) by default. On *Results & data*,
*Custom logo…* replaces it, *Remove logo* leaves it out and *Use COPHE logo* brings it back; *Report heading* adds a
clinic / lab name. These choices are stored only in this browser.

Notes and limits for these modules:

* Pupil size is measured from the visible-light camera image. Dark-brown irises often have too little pupil/iris contrast,
  so measurements may be missing (the result says how many frames were measurable). An infrared camera works best. RAPD
  (swinging flashlight) cannot be tested from a screen.
* Lid and pupil values in mm assume an 11.7 mm iris diameter; treat them as approximate and compare within a subject.
* The SVV test needs a dark room (screen edges are a visual cue); the tilt / skew test lights the face with a grey screen
  for the camera steps. The webcam cover test detects refixations of about 1.5° (≈ 3 PD) and more; smaller tropias and
  phorias need a clinical cover test. The red-cyan alignment measures where one
  eye points relative to the other (Lancaster principle) and needs normal retinal correspondence; the upright–supine test,
  fundus torsion and the head-impulse test still need to be done clinically.
* Nystagmus classification uses only horizontal and vertical eye traces: torsion and nystagmus smaller than ~1° are missed.
* The VOR test is a visually-enhanced VOR (the target stays visible), so a poor VOR is partly compensated by pursuit.
* The webcam head impulse test sees only **overt** catch-up saccades (after the head stops); covert saccades during the
  impulse are missed at ≈ 30 fps, and fast impulses blur the image. A normal result does not exclude a vestibular deficit,
  and the test must not be done in patients with neck injury or instability.
* Ocular lateropulsion is measured from the eye position right after the lids open – the camera cannot see the eyes
  behind closed lids. Lateral head position uses an assumed 60° camera field of view, so the cm values are approximate.
* *Mouse simulation* mode lets you try every module, but its numbers (and warnings) don't mean anything clinically.

## Using it

1. Open the GitHub Pages URL in Chrome / Edge / Firefox / Safari (desktop or phone). Allow camera access.
2. **Camera & setup** → *Start camera*. Sit 50–70 cm away, face evenly lit, head still (a chin rest helps).
3. (Optional) match the bank-card box and set viewing distance.
4. **Calibrate** → *Start calibration* and look at each dot. Aim for validation accuracy < 2°.
5. **Eye-movement tests** → run tests (Space / tap starts; Esc or the ✕ Stop button stops). Or **Heatmap viewer** for pictures / pages.
6. **Results & data** → review and download.

Top bar: **◎ Gaze pointer** shows / hides a live gaze dot on the page (shortcut **G** toggles, **Esc** hides);
**☀ / ☾** switches light and dark theme (remembered per browser).

### On a phone

The app runs in a phone browser (Chrome on Android, Safari on iPhone). On a small touch screen it switches to a compact
layout (scrolling tabs, larger buttons, a *Using a phone* card at the top of the setup tab):

* Put the phone on a **stand** at eye level, 30–40 cm away. A hand-held phone moves and spoils the measurements.
* Do the bank-card step once (on a narrow screen the card's **short edge**, 54 mm, is matched) and set the distance.
  Until then the app assumes a typical phone screen at 35 cm.
* The visual field is small: about ±5° across a portrait phone, ±11° in landscape. For tests with targets to the side
  (fixation, saccades, pursuit, 9 positions with targets, diplopia chart, HINTS nystagmus) the app suggests turning the
  phone to **landscape**. Rotating the phone *during* a test stops it (data so far are kept).
* If a test screen ever stays blank, the browser (often the built-in browser of a mail or chat app) refused full screen: the
  test now carries on without it after 1.5 s. Opening the link in Chrome or Safari works best.
* The screen is kept awake during a test where the browser allows it; on Android the orientation is locked while the test
  is full screen (iPhone Safari has no true full screen).
* Best suited to a phone: pupil reflex & anisocoria, ptosis, blink rate, cover test, lateropulsion, head impulse,
  9 positions in *camera* mode, nystagmus video. Frame rate on older phones may be 15–30 fps, which limits saccade
  measures.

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
js/clinical.js    clinical modules (9-gaze, PLR, ptosis, VOR, convergence, diplopia, antisaccade, blink, MOT)
js/tilt.js        subjective visual vertical and head tilt / skew / ocular tilt reaction
js/clinical2.js   lateropulsion, head impulse test, cover test (HINTS parts)
js/pupil.js       pupil size from the camera image
js/eyecrop.js     eye crops for the photo grid, zoomed eye-video recorder
js/audio.js       beeps and spoken cues
js/analysis.js    saccade / nystagmus / pursuit / OKN analysis
js/analysis2.js   analysis of the clinical modules
js/analysis3.js   analysis of the SVV and tilt / skew modules
js/analysis4.js   analysis of lateropulsion, head impulse, cover test and HINTS
js/nystagmus.js   nystagmus classification
js/charts.js      figures (photo grid, gaze map, Hess chart, series)
js/report.js      metrics CSV and PDF report
js/plots.js       trace plots
js/heatmap.js     heatmap density, fixations, scan-path, replay video
js/store.js       IndexedDB persistence
js/app.js         wiring
img/logo.png      default logo (page, report); img/favicon.png
```

## Data formats

* **Samples CSV** — per frame: time, segment, blink/validity, raw iris features (`H`,`V` = iris offset in eye-widths, per
  eye), gaze px, target px, gaze/target in degrees (binocular and per eye), head yaw/pitch, lid opening and MRD1 (≈ mm)
  per eye, pupil (≈ mm) when measured.
* **Metrics CSV** — one row per measure: test, type, date, subject id, age, section, item, measure, value.
* **Result JSON** — the raw samples, segment timing and the analysis output; can be re-loaded in *Results*.
* **Heatmap session JSON** — gaze samples normalised to the stimulus (0–1), stimulus rectangle, px/degree, picture as data URL.

Sign conventions: + horizontal = subject's right, + vertical = down.

## Credits

Face/iris landmarks: Google MediaPipe Tasks Vision (Apache-2.0), loaded from jsDelivr / Google Storage.
PDF export: [jsPDF](https://github.com/parallax/jsPDF) (MIT), loaded from jsDelivr when a PDF is first made.

MIT licence.
