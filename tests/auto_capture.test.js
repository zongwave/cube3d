'use strict';
// Issue #7: auto framing & quality-gated capture.
//
// Everything here is verified with SYNTHETIC frames and a simulated video
// element / fake canvas 2D context (no real camera exists on this box).  It
// proves the state machine, quality gates, burst selection, coordinate
// agreement and diagnostics logic; it is NOT a real phone camera acceptance
// test (see README for the real-device acceptance checklist).
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeApp } = require('../src/app.js');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const { RandomState } = require('../src/scramble.js');

function mockEl() {
  const set = new Set();
  return {
    textContent: '', innerHTML: '', disabled: false, hidden: false, style: {},
    classList: {
      add(c) { set.add(c); }, remove(c) { set.delete(c); },
      toggle(c, force) {
        if (force === undefined) { if (set.has(c)) set.delete(c); else set.add(c); }
        else if (force) set.add(c); else set.delete(c);
        return set.has(c);
      },
      contains(c) { return set.has(c); }
    },
    querySelectorAll() { return []; },
    addEventListener() {}
  };
}

function makeApp() {
  const app = Object.create(CubeApp.prototype);
  app.el = {};
  for (const id of ['cameraModal', 'cameraStatus', 'cameraGuide', 'cameraFaces', 'cameraGrid',
    'cameraWarnings', 'cameraErrors', 'btnCameraShot', 'cameraVideo', 'cameraGuideBox', 'toast',
    'cameraUploads', 'cameraUploadList', 'btnCameraAcceptAll', 'cameraFlash', 'btnCameraSound',
    'btnCameraAutoRotate', 'btnCameraAuto', 'cameraLiveStatus', 'cameraSchemeInfo',
    'cameraSchemeFront', 'cameraSchemeUp', 'btnCameraAssemble']) {
    app.el[id] = mockEl();
  }
  app.el.cameraModal.classList.add('hidden');
  app.el.cameraUploads.classList.add('hidden');
  app.cube = new CubeModel();
  app.animation = null;
  app.queue = [];
  app.undoStack = [];
  app.redoStack = [];
  app.moveLog = [];
  app.timer = { running: false, start: 0, elapsed: 0 };
  app.scrambleSeq = [];
  app.scrambleWCA = false;
  app.solveMoveCount = 0;
  app.mode = 'solved';
  app.selectedFace = null;
  app.confetti = [];
  app.soundOn = false;
  app.auto = { steps: [], index: 0, playing: false, paused: false, speed: 1, single: false, stepping: false };
  app.lesson = null;
  app._lessonSeq = 0;
  app._lessonSig = '';
  app.lastSolve = null;
  app.camera = {
    open: true, stream: { getTracks() { return [{ stop() {} }]; } },
    facing: 'environment', activeFace: 'U',
    faces: { U: null, D: null, F: null, B: null, L: null, R: null },
    uploads: [], _uploadSeq: 0,
    scheme: { front: 'F', up: 'U' }, schemeConfirm: null,
    whiteBalance: null, status: '', errors: [], source: null,
    sound: false, feedbackLog: []
  };
  app.toast = function (m) { app.lastToast = m; };
  app.updateHUD = function () {};
  return app;
}

function makeVideo(frame) {
  return {
    srcObject: null,
    videoWidth: frame ? frame.width : 240,
    videoHeight: frame ? frame.height : 180,
    _frame: frame || null,
    play() { return Promise.resolve(); },
    pause() {},
    addEventListener() {}
  };
}

function makeFakeCanvasDocument(state) {
  return {
    createElement(tag) {
      if (tag !== 'canvas') return { width: 0, height: 0 };
      const canvas = {
        width: 0, height: 0,
        getContext(kind) {
          if (kind !== '2d') return null;
          const ctx = {
            _img: null,
            drawImage(src, dx, dy, dw, dh) {
              const f = src && src._frame;
              if (!f) throw new Error('no frame');
              const out = new Uint8ClampedArray(dw * dh * 4);
              for (let y = 0; y < dh; y++) {
                const sy = Math.min(f.height - 1, Math.floor(((y + 0.5) * f.height) / dh));
                for (let x = 0; x < dw; x++) {
                  const sx = Math.min(f.width - 1, Math.floor(((x + 0.5) * f.width) / dw));
                  const so = (sy * f.width + sx) * 4;
                  const d = (y * dw + x) * 4;
                  out[d] = f.rgba[so]; out[d + 1] = f.rgba[so + 1]; out[d + 2] = f.rgba[so + 2]; out[d + 3] = 255;
                }
              }
              ctx._img = { data: out, width: dw, height: dh };
            },
            getImageData() {
              if (state && state.throwPixels) throw new Error('tainted canvas');
              return { data: ctx._img ? ctx._img.data : new Uint8ClampedArray(4) };
            }
          };
          return ctx;
        }
      };
      return canvas;
    }
  };
}

function withDocument(doc, fn) {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
  try {
    return fn();
  } finally {
    if (desc) Object.defineProperty(globalThis, 'document', desc);
    else delete globalThis.document;
  }
}

function randomCube(seed) {
  const rng = RandomState.mulberry32(seed);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  return { cube, fl: cube.getFacelets() };
}

// Synthetic frames for each face of a solved / random cube in guide order.
function faceFrames(fl, opts) {
  const out = {};
  for (const f of ['U', 'D', 'F', 'B', 'L', 'R']) {
    const photo = CubeCamera.modelToPhotoGrid(f, fl[f], CubeCamera.GUIDE_UP[f]);
    out[f] = CubeCamera.syntheticFrame(photo, Object.assign({ width: 240, height: 180, seed: 31, noise: 2, light0: 0.9, light1: 1.0 }, opts || {}));
  }
  return out;
}

function tick(app, n) {
  let last = null;
  for (let i = 0; i < (n || 1); i++) last = app.cameraAutoTick();
  return last;
}

function serve(app, frame) {
  app.el.cameraVideo._frame = frame;
  app.el.cameraVideo.videoWidth = frame.width;
  app.el.cameraVideo.videoHeight = frame.height;
}

async function flush() { await new Promise((r) => setImmediate(r)); }

// ---------------------------------------------------------------------------
// 1) liveFrameReport: per-frame geometry / quality gate (synthetic frames)
// ---------------------------------------------------------------------------
const GRID = ['U', 'D', 'F', 'B', 'L', 'R', 'U', 'D', 'F'];

test('liveFrameReport: a centered, sharp, well-exposed face is ready; every quality gate reports its own status', () => {
  const base = CubeCamera.syntheticFrame(GRID, { width: 240, height: 180, seed: 1, noise: 2, light0: 0.9, light1: 1.0 });
  const ready = CubeCamera.liveFrameReport(base.rgba, base.width, base.height, { face: 'L' });
  assert.equal(ready.status, 'ready');
  assert.equal(ready.ready, true);
  assert.equal(ready.found, true);
  assert.equal(ready.unknownCells, 0);
  assert.ok(Math.abs(ready.sizeRatio - 1) < 0.12, 'sizeRatio ' + ready.sizeRatio);
  assert.ok(Math.abs(ready.offset.x) < 0.05 && Math.abs(ready.offset.y) < 0.05, JSON.stringify(ready.offset));
  assert.deepEqual(ready.colors, GRID);
  assert.equal(ready.centreColor, 'L', 'visual centre is still read (for wrong-face detection)');

  // no cube in frame -> searching
  const blank = { rgba: new Uint8ClampedArray(240 * 180 * 4).fill(0), width: 240, height: 180 };
  for (let i = 0; i < blank.rgba.length; i += 4) { blank.rgba[i] = 38; blank.rgba[i + 1] = 44; blank.rgba[i + 2] = 56; blank.rgba[i + 3] = 255; }
  const searching = CubeCamera.liveFrameReport(blank.rgba, 240, 180, {});
  assert.equal(searching.status, 'searching');
  assert.equal(searching.ready, false);

  // heavy defocus -> blur
  const blur = CubeCamera.syntheticFrame(GRID, { width: 240, height: 180, seed: 1, noise: 2, blur: 6 });
  const rBlur = CubeCamera.liveFrameReport(blur.rgba, blur.width, blur.height, {});
  assert.equal(rBlur.status, 'blur');
  assert.equal(rBlur.blurred, true);

  // too dark -> dark
  const dark = CubeCamera.syntheticFrame(GRID, { width: 240, height: 180, seed: 1, noise: 2, light0: 0.25, light1: 0.25 });
  assert.equal(CubeCamera.liveFrameReport(dark.rgba, dark.width, dark.height, {}).status, 'dark');

  // blown-out / channel-clipped frame -> bright (classification is not trustworthy)
  const blown = CubeCamera.syntheticFrame(GRID, { width: 240, height: 180, seed: 1, noise: 2, light0: 3, light1: 3 });
  const rBright = CubeCamera.liveFrameReport(blown.rgba, blown.width, blown.height, {});
  assert.equal(rBright.status, 'bright');
  assert.ok(rBright.overexposed >= 0.25, 'overexposed ratio ' + rBright.overexposed);

  // an all-white face in normal light is NOT rejected as overexposed
  const white = CubeCamera.syntheticFrame(['U', 'U', 'U', 'U', 'U', 'U', 'U', 'U', 'U'], { width: 240, height: 180, seed: 1, noise: 2 });
  assert.equal(CubeCamera.liveFrameReport(white.rgba, white.width, white.height, { face: 'U' }).status, 'ready');

  // occluded cell (dark finger / missing sticker) -> occluded
  const occl = CubeCamera.syntheticFrame(['U', 'D', [25, 25, 25], 'B', 'L', 'R', 'U', 'D', 'F'], { width: 240, height: 180, seed: 1, noise: 2 });
  const rOccl = CubeCamera.liveFrameReport(occl.rgba, occl.width, occl.height, {});
  assert.equal(rOccl.status, 'occluded');
  assert.ok(rOccl.unknownCells >= 1, 'unknown cells ' + rOccl.unknownCells);

  // strong specular highlight -> glare (not silently accepted)
  const gloss = CubeCamera.syntheticFrame(GRID, { width: 240, height: 180, seed: 1, noise: 2, gloss: { x: 120, y: 90, r: 10, k: 255 } });
  const rGloss = CubeCamera.liveFrameReport(gloss.rgba, gloss.width, gloss.height, {});
  assert.equal(rGloss.status, 'glare');
  assert.ok(rGloss.glareCells >= 1, 'glare cells ' + rGloss.glareCells);
});

test('liveFrameReport: geometry gates (clipped / too small / too large / off-center / perspective) never report ready', () => {
  const base = CubeCamera.syntheticFrame(GRID, { width: 240, height: 180, seed: 1, noise: 2, light0: 0.9, light1: 1.0 });
  const guide = CubeCamera.defaultGuideRect(240, 180);
  const cases = [
    ['clipped', { x: 0, y: 30, w: 112, h: 112 }],
    ['move-closer', { x: 90, y: 60, w: 60, h: 60 }],
    ['move-back', { x: 10, y: 3, w: 220, h: 174 }],
    ['center', { x: 100, y: 30, w: 112, h: 112 }],
    ['perspective', { x: 56, y: 45, w: 140, h: 90 }]
  ];
  for (const [want, rect] of cases) {
    const r = CubeCamera.liveFrameReport(base.rgba, base.width, base.height, { rect });
    assert.equal(r.status, want, want + ' -> ' + r.status + ' ' + JSON.stringify({ size: r.sizeRatio, off: r.offset, asp: r.aspect, clip: r.clipped }));
    assert.equal(r.ready, false, want + ' must not be ready');
    assert.deepEqual(r.guide, guide, 'guide rect is the same defaultGuideRect used for capture');
  }
  // the gate is evaluated against the guide rect in normalized coordinates:
  // a frame at 360x270 (capture size) with the same scene layout is ready
  const big = CubeCamera.syntheticFrame(GRID, { width: 360, height: 270, seed: 1, noise: 2, light0: 0.9, light1: 1.0 });
  const rBig = CubeCamera.liveFrameReport(big.rgba, big.width, big.height, { face: 'L' });
  const rSmall = CubeCamera.liveFrameReport(base.rgba, base.width, base.height, { face: 'L' });
  assert.equal(rBig.status, 'ready');
  assert.equal(rSmall.status, 'ready');
  assert.ok(Math.abs(rBig.sizeRatio - rSmall.sizeRatio) < 0.05, 'scale independent sizeRatio');
  assert.ok(Math.abs(rBig.offset.x - rSmall.offset.x) < 0.05, 'scale independent offset');
});

// ---------------------------------------------------------------------------
// 2) Auto capture state machine on a simulated video stream
// ---------------------------------------------------------------------------
test('auto capture: requires stableNeed consecutive ready frames; non-ready frames reset stability and never trigger', () => {
  const { fl } = randomCube(9101);
  const frames = faceFrames(fl);
  withDocument(makeFakeCanvasDocument(), () => {
    const app = makeApp();
    app.el.cameraVideo = makeVideo(frames.U);
    app.camera.autoCapture = { enabled: true, stableNeed: 4, burstDelayMs: 0 };
    serve(app, frames.U);
    for (let i = 1; i <= 3; i++) {
      const r = tick(app);
      assert.equal(r.triggered, false, 'tick ' + i + ' must not trigger yet');
      assert.equal(r.code, 'ready');
      assert.equal(r.stableCount, i);
      assert.equal(app.camera.faces.U, null);
      assert.ok(/可拍摄/.test(app.el.cameraLiveStatus.textContent), app.el.cameraLiveStatus.textContent);
    }
    // a blurry frame resets the stable counter
    serve(app, frames.U); // (same size)
    const blur = CubeCamera.syntheticFrame(CubeCamera.modelToPhotoGrid('U', fl.U, CubeCamera.GUIDE_UP.U), { width: 240, height: 180, seed: 31, noise: 2, blur: 6 });
    serve(app, blur);
    const rb = tick(app);
    assert.equal(rb.triggered, false);
    assert.equal(rb.code, 'blur');
    assert.equal(app.camera.autoCapture.stableCount, 0);
    assert.ok(/模糊/.test(app.el.cameraLiveStatus.textContent), app.el.cameraLiveStatus.textContent);
    assert.equal(app.el.cameraGuideBox.classList.contains('live-warn'), true, 'guide box warns on blur');
    // 10 more blurry ticks never trigger and write nothing
    for (let i = 0; i < 10; i++) tick(app);
    assert.equal(app.camera.faces.U, null);
    assert.equal(app.camera.feedbackLog.length, 0);
    // 3 ready frames still not enough (counter was reset), the 4th triggers
    serve(app, frames.U);
    for (let i = 1; i <= 3; i++) assert.equal(tick(app).triggered, false, 'after reset tick ' + i);
    const trig = tick(app);
    assert.equal(trig.triggered, true);
    assert.equal(trig.stored, true);
    assert.equal(trig.ok, true);
    assert.equal(app.camera.faces.U.ok, true);
    assert.equal(app.camera.activeFace, 'D', 'auto-advances to the next face');
    const fb = app.camera.feedbackLog[app.camera.feedbackLog.length - 1];
    assert.equal(fb.kind, 'ok');
    assert.equal(fb.face, 'U');
    assert.equal(app.el.cameraGuideBox.classList.contains('live-ready'), true);
  });
});

test('auto capture: wrong face on camera is rejected with a hint, and a captured face is locked (no silent re-capture)', () => {
  const { fl } = randomCube(9202);
  const frames = faceFrames(fl);
  withDocument(makeFakeCanvasDocument(), () => {
    const app = makeApp();
    app.el.cameraVideo = makeVideo(frames.U);
    app.camera.autoCapture = { enabled: true, stableNeed: 3, burstDelayMs: 0 };
    serve(app, frames.U);
    // still showing U while the active face is D -> wrong-face, no trigger
    app.camera.activeFace = 'D';
    const rw = tick(app);
    assert.equal(rw.triggered, false);
    assert.equal(rw.code, 'wrong-face');
    assert.ok(/中心色识别为 U/.test(app.el.cameraLiveStatus.textContent), app.el.cameraLiveStatus.textContent);
    assert.equal(app.el.cameraLiveStatus.classList.contains('live-bad'), true);
    for (let i = 0; i < 6; i++) tick(app);
    assert.equal(app.camera.faces.D, null, 'wrong face is never captured');
    assert.equal(app.camera.feedbackLog.length, 0);

    // present D: triggers after 3 stable frames
    serve(app, frames.D);
    assert.equal(tick(app).triggered, false);
    assert.equal(tick(app).triggered, false);
    const trig = tick(app);
    assert.equal(trig.triggered, true);
    assert.equal(app.camera.faces.D.ok, true);
    assert.equal(app.camera.activeFace, 'F');

    // selecting the already-captured D face again locks it (never overwrite)
    app.selectCameraFace('D');
    serve(app, frames.D);
    for (let i = 0; i < 12; i++) {
      const r = tick(app);
      assert.equal(r.triggered, false, 'locked face must not re-trigger (tick ' + i + ')');
      assert.equal(r.state, 'locked');
    }
    assert.equal(app.camera.feedbackLog.length, 1, 'no extra capture feedback while locked');

    // moving the target away (4 non-ready frames) re-arms; then it can trigger again
    const dark = CubeCamera.syntheticFrame(CubeCamera.modelToPhotoGrid('D', fl.D, CubeCamera.GUIDE_UP.D), { width: 240, height: 180, seed: 31, noise: 2, light0: 0.2, light1: 0.2 });
    serve(app, dark);
    let unlocked = false;
    for (let i = 0; i < 5; i++) { const r = tick(app); if (r.unlocked) unlocked = true; }
    assert.equal(unlocked, true, 'moving the target away re-arms the face');
    serve(app, frames.D);
    for (let i = 0; i < 2; i++) assert.equal(tick(app).triggered, false);
    const again = tick(app);
    assert.equal(again.triggered, true);
    assert.equal(again.stored, true);
    assert.equal(app.camera.faces.D.ok, true);
    const fb = app.camera.feedbackLog[app.camera.feedbackLog.length - 1];
    assert.equal(fb.covered, true, 'explicit re-capture is marked covered');
  });
});

test('auto capture: review result is stored, locks the face, does not play the success shutter and needs confirmation', () => {
  const reviewFrame = CubeCamera.syntheticFrame([[186, 140, 140], 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F'], { light0: 1, light1: 1 });
  withDocument(makeFakeCanvasDocument(), () => {
    const app = makeApp();
    app.camera.activeFace = 'F';
    app.el.cameraVideo = makeVideo(reviewFrame);
    app.camera.autoCapture = { enabled: true, stableNeed: 2, burstDelayMs: 0 };
    serve(app, reviewFrame);
    assert.equal(tick(app).triggered, false);
    const trig = tick(app);
    assert.equal(trig.triggered, true);
    assert.equal(trig.stored, true);
    assert.equal(trig.ok, false);
    assert.equal(trig.review, true);
    const e = app.camera.faces.F;
    assert.equal(e.status, 'review');
    assert.equal(e.ok, false);
    const fb = app.camera.feedbackLog[app.camera.feedbackLog.length - 1];
    assert.equal(fb.kind, 'review');
    assert.equal(fb.soundPlayed, false, 'review never plays the success shutter');
    // locked: further ticks do not re-capture
    for (let i = 0; i < 8; i++) assert.equal(tick(app).triggered, false);
    assert.equal(app.camera.feedbackLog.length, 1);
    // confirming the face unlocks the next face
    assert.equal(app.confirmCameraFace(), true);
    assert.equal(app.camera.autoCapture.lockedFace, null);
    assert.equal(app.camera.activeFace, 'B', 'confirm advances to the next missing face');
  });
});

// ---------------------------------------------------------------------------
// 3) Burst selection & quality abort (frames are never averaged)
// ---------------------------------------------------------------------------
test('auto capture: burst keeps the best-scoring ready frame (no RGB averaging) and aborts when no burst frame is ready', () => {
  const { fl } = randomCube(9303);
  const photo = CubeCamera.modelToPhotoGrid('U', fl.U, CubeCamera.GUIDE_UP.U);
  const sharp = CubeCamera.syntheticFrame(photo, { width: 240, height: 180, seed: 31, noise: 2, light0: 0.9, light1: 1.0 });
  const softer = CubeCamera.syntheticFrame(photo, { width: 240, height: 180, seed: 31, noise: 2, light0: 0.9, light1: 1.0, blur: 4 });
  const blurred = CubeCamera.syntheticFrame(photo, { width: 240, height: 180, seed: 31, noise: 2, blur: 6 });

  withDocument(makeFakeCanvasDocument(), () => {
    const app = makeApp();
    // preview reads: 2x sharp (stableNeed 2), then the 3 burst reads:
    // softer (ready, lower score) -> blurred (not ready) -> sharp (best).
    const seq = [sharp, sharp, softer, blurred, sharp];
    let idx = 0;
    const v = makeVideo(sharp);
    Object.defineProperty(v, '_frame', {
      configurable: true,
      get() { const f = seq[Math.min(idx, seq.length - 1)]; idx++; return f; }
    });
    app.el.cameraVideo = v;
    app.camera.activeFace = 'U';
    app.camera.autoCapture = { enabled: true, stableNeed: 2, burst: 3, burstDelayMs: 0, cooldownTicks: 1 };
    assert.equal(tick(app).triggered, false);
    const trig = tick(app);
    assert.equal(trig.triggered, true);
    assert.equal(trig.stored, true);
    assert.equal(trig.ok, true, app.camera.faces.U && app.camera.faces.U.warnings.join('|'));
    const d = app.camera.lastDiagnostics;
    assert.equal(d.burst.length, 3, 'three burst frames analysed');
    assert.equal(d.burst[0].ready, true);
    assert.equal(d.burst[1].ready, false);
    assert.equal(d.burst[2].ready, true);
    assert.equal(d.selectedIndex, 2, 'highest scoring ready frame selected');
    assert.ok(d.burst[2].score > d.burst[0].score, JSON.stringify(d.burst.map((b) => b.score)));
    // the stored capture pixels are exactly the selected frame, not an average
    const cap = d.frames.capturedData;
    assert.equal(cap.width, 240);
    assert.equal(cap.height, 180);
    const px = (fr, x, y) => Array.from((fr.rgba || fr.data).slice((y * fr.width + x) * 4, (y * fr.width + x) * 4 + 3));
    const mean = (a, b, x, y) => {
      const pa = px(a, x, y), pb = px(b, x, y);
      return [Math.round((pa[0] + pb[0]) / 2), Math.round((pa[1] + pb[1]) / 2), Math.round((pa[2] + pb[2]) / 2)];
    };
    let same = 0, total = 0, meanDiff = 0;
    for (let i = 0; i < sharp.rgba.length; i += 4) {
      total++;
      if (cap.data[i] === sharp.rgba[i] && cap.data[i + 1] === sharp.rgba[i + 1] && cap.data[i + 2] === sharp.rgba[i + 2]) same++;
      const m0 = Math.round((sharp.rgba[i] + softer.rgba[i]) / 2);
      const m1 = Math.round((sharp.rgba[i + 1] + softer.rgba[i + 1]) / 2);
      const m2 = Math.round((sharp.rgba[i + 2] + softer.rgba[i + 2]) / 2);
      if (cap.data[i] !== m0 || cap.data[i + 1] !== m1 || cap.data[i + 2] !== m2) meanDiff++;
    }
    assert.equal(same, total, 'captured buffer is the selected frame verbatim');
    assert.ok(meanDiff > 100, 'captured buffer is NOT the average of burst frames (diff pixels ' + meanDiff + ')');
    assert.ok(px(cap, 120, 90).length === 3);
    assert.deepEqual(d.frames.preview.width, 240);
    assert.ok(d.frames.preview.bytes === 240 * 180 * 4);
    // the captured/preview reports are recorded for diagnostics
    assert.equal(d.preview.status, 'ready');
    assert.equal(d.captured.status, 'ready');
    assert.equal(d.scan.ok, true);
    assert.equal(d.failureStage, null);
    assert.equal(app.cameraDiagnostics().last.face, 'U');
  });

  // abort: preview ready but every burst frame is blurred -> nothing stored
  withDocument(makeFakeCanvasDocument(), () => {
    const app = makeApp();
    const seq = [sharp, sharp, blurred, blurred, blurred];
    let idx = 0;
    const v = makeVideo(sharp);
    Object.defineProperty(v, '_frame', {
      configurable: true,
      get() { const f = seq[Math.min(idx, seq.length - 1)]; idx++; return f; }
    });
    app.el.cameraVideo = v;
    app.camera.autoCapture = { enabled: true, stableNeed: 2, burst: 3, burstDelayMs: 0, cooldownTicks: 1 };
    assert.equal(tick(app).triggered, false);
    const trig = tick(app);
    assert.equal(trig.triggered, true);
    assert.equal(trig.stored, false);
    assert.equal(trig.reason, 'burst-no-ready');
    assert.equal(app.camera.faces.U, null, 'no failed/low-quality frame written to the six-face state');
    assert.equal(app.camera.feedbackLog.length, 0, 'no capture feedback without a stored capture');
    assert.equal(app.camera.autoCapture.state, 'cooldown');
    assert.equal(app.camera.lastDiagnostics.failureStage, 'stability');
    assert.equal(app.camera.autoCapture.skipped, 1);
  });
});

// ---------------------------------------------------------------------------
// 4) Camera capability feature detection (never assumed supported)
// ---------------------------------------------------------------------------
test('auto capture: track capabilities are feature-detected and optional continuous modes are requested only when supported', async () => {
  const app = makeApp();
  // 1) no getCapabilities at all
  let cap = app.cameraAutoCapabilities({ getTracks() { return [{ stop() {} }]; } });
  assert.equal(cap.hasCapabilities, false);
  assert.deepEqual(cap.applied, []);
  // 2) getCapabilities present, applyConstraints called with only supported modes
  const applied = [];
  const track = {
    getCapabilities() { return { focusMode: ['continuous', 'manual'], exposureMode: ['manual'], whiteBalanceMode: ['continuous', 'single-shot'], zoom: { min: 1, max: 4, step: 0.1 } }; },
    applyConstraints(c) { applied.push(c); return Promise.resolve(); }
  };
  cap = app.cameraAutoCapabilities({ getVideoTracks() { return [track]; } });
  assert.equal(cap.hasCapabilities, true);
  assert.deepEqual(cap.wanted, { focusMode: 'continuous', whiteBalanceMode: 'continuous' });
  assert.deepEqual(cap.applied, ['focusMode', 'whiteBalanceMode']);
  assert.equal(applied.length, 1);
  assert.deepEqual(applied[0], { advanced: [{ focusMode: 'continuous', whiteBalanceMode: 'continuous' }] });
  assert.deepEqual(cap.focusMode, ['continuous', 'manual']);
  assert.equal(app.camera.capabilities, cap);
  // 3) applyConstraints throws synchronously -> swallowed, recorded
  const track2 = {
    getCapabilities() { return { focusMode: ['continuous'] }; },
    applyConstraints() { throw Object.assign(new Error('nope'), { name: 'InvalidStateError' }); }
  };
  cap = app.cameraAutoCapabilities({ getVideoTracks() { return [track2]; } });
  assert.deepEqual(cap.applied, []);
  assert.ok(cap.errors.some((e) => /InvalidStateError/.test(e)), JSON.stringify(cap.errors));
  // 4) applyConstraints rejects asynchronously -> swallowed, recorded after a tick
  const track3 = {
    getCapabilities() { return { exposureMode: ['continuous'] }; },
    applyConstraints() { return Promise.reject(Object.assign(new Error('x'), { name: 'OverconstrainedError' })); }
  };
  cap = app.cameraAutoCapabilities({ getVideoTracks() { return [track3]; } });
  await flush();
  assert.ok(cap.errors.some((e) => /OverconstrainedError/.test(e)), JSON.stringify(cap.errors));
  // 5) getCapabilities throws -> tolerated
  const track4 = { getCapabilities() { throw new Error('boom'); } };
  cap = app.cameraAutoCapabilities({ getVideoTracks() { return [track4]; } });
  assert.equal(cap.hasCapabilities, false);
  assert.ok(cap.errors.length >= 1);
});

// ---------------------------------------------------------------------------
// 5) End-to-end: six faces auto-captured in sequence -> assemble -> CFOP
// ---------------------------------------------------------------------------
test('auto capture: six faces are captured in order with no manual clicks, then assemble into the 3D cube and CFOP 1-look solves', () => {
  const { fl } = randomCube(9404);
  const frames = faceFrames(fl);
  withDocument(makeFakeCanvasDocument(), () => {
    const app = makeApp();
    app.el.cameraVideo = makeVideo(frames.U);
    app.camera.autoCapture = { enabled: true, stableNeed: 3, burst: 3, burstDelayMs: 0, cooldownTicks: 1 };
    const order = ['U', 'D', 'F', 'B', 'L', 'R'];
    for (let i = 0; i < order.length; i++) {
      const f = order[i];
      assert.equal(app.camera.activeFace, f, 'active face advances to ' + f);
      serve(app, frames[f]);
      let r = null, n = 0;
      while (n++ < 8 && !(r && r.triggered)) r = tick(app);
      assert.ok(r && r.triggered && r.stored && r.ok, f + ' auto-captured: ' + JSON.stringify(r && { s: r.state, stored: r.stored, ok: r.ok }));
      assert.equal(app.camera.faces[f].ok, true, f + ': ' + (app.camera.faces[f].warnings || []).join('|'));
      assert.equal(app.camera.feedbackLog.length, i + 1, 'one feedback per captured face');
      assert.equal(app.camera.feedbackLog[i].kind, 'ok');
    }
    assert.equal(app.camera.activeFace, 'R', 'last captured face stays active until assemble');
    const done = tick(app);
    assert.equal(done.done, true);
    assert.equal(done.state, 'locked');
    assert.ok(/校验并载入 3D/.test(app.el.cameraLiveStatus.textContent), app.el.cameraLiveStatus.textContent);
    // no extra capture while all six are done
    for (let i = 0; i < 5; i++) assert.equal(tick(app).triggered, false);

    assert.equal(app.assembleCameraCube(), true, (app.camera.errors || []).join(' | '));
    assert.equal(app.camera.open, false, 'assemble closes the scanner');
    assert.equal(app._camAutoTimer || null, null, 'auto loop stopped with the camera');
    const got = app.cube.getFacelets();
    for (const f of order) {
      const gotStr = got[f][0].concat(got[f][1], got[f][2]).join('');
      const expStr = fl[f][0].concat(fl[f][1], fl[f][2]).join('');
      assert.equal(gotStr, expStr, f + ' facelet mismatch got=' + gotStr + ' exp=' + expStr);
    }
    const solve = CubeSolverCFOP.solve(app.cube);
    assert.equal(solve.ok, true);
    assert.equal(solve.llPath, '1look', '1-look OLL/PLL contract intact');
    assert.ok(solve.moves.length > 0);
  });
});

// ---------------------------------------------------------------------------
// 6) Manual capture recovery, toggle, retake and diagnostics / memory
// ---------------------------------------------------------------------------
test('auto capture: toggle off disables triggers, manual capture stays the recovery entry, retake re-arms', () => {
  const { fl } = randomCube(9505);
  const frames = faceFrames(fl);
  withDocument(makeFakeCanvasDocument(), () => {
    const app = makeApp();
    app.el.cameraVideo = makeVideo(frames.U);
    app.camera.autoCapture = { enabled: true, stableNeed: 2, burstDelayMs: 0, cooldownTicks: 1 };
    serve(app, frames.U);
    app.renderCameraUI();
    assert.equal(app.el.btnCameraAuto.textContent, '自动拍摄：开');
    assert.equal(app.toggleCameraAuto(), false);
    assert.equal(app.el.btnCameraAuto.textContent, '自动拍摄：关');
    assert.ok(/自动拍摄已关闭/.test(app.el.cameraLiveStatus.textContent), app.el.cameraLiveStatus.textContent);
    for (let i = 0; i < 10; i++) {
      const r = tick(app);
      assert.equal(r.triggered, false);
      assert.equal(r.enabled, false);
    }
    assert.equal(app.camera.faces.U, null);
    // manual capture still works while auto is off
    assert.equal(app.captureFace(), true);
    assert.equal(app.camera.faces.U.ok, true);
    assert.equal(app.camera.feedbackLog.length, 1);
    assert.equal(app.camera.activeFace, 'D');
    // re-enable: armed for the next face (D)
    assert.equal(app.toggleCameraAuto(), true);
    assert.equal(app.el.btnCameraAuto.textContent, '自动拍摄：开');
    assert.equal(app.camera.autoCapture.enabled, true);
    serve(app, frames.D);
    assert.equal(tick(app).triggered, false);
    const trig = tick(app);
    assert.equal(trig.triggered, true);
    assert.equal(app.camera.faces.D.ok, true);
    // retake a face clears its result/lock and lets auto capture it again
    app.selectCameraFace('U');
    app.retakeCameraFace();
    assert.equal(app.camera.faces.U, null);
    assert.equal(app.camera.autoCapture.lockedFace, null);
    serve(app, frames.U);
    assert.equal(tick(app).triggered, false);
    const again = tick(app);
    assert.equal(again.triggered, true);
    assert.equal(app.camera.faces.U.ok, true);
  });
});

test('auto capture: diagnostics summarise each stage and large frame buffers are bounded / released on close', () => {
  const { fl } = randomCube(9606);
  const frames = faceFrames(fl);
  withDocument(makeFakeCanvasDocument(), () => {
    const app = makeApp();
    app.el.cameraVideo = makeVideo(frames.U);
    app.camera.autoCapture = { enabled: true, stableNeed: 2, burst: 3, burstDelayMs: 0, cooldownTicks: 1 };
    serve(app, frames.U);
    tick(app); tick(app);
    let dx = app.cameraDiagnostics();
    assert.equal(dx.auto.triggerCount, 1);
    assert.equal(dx.last.face, 'U');
    assert.equal(dx.last.failureStage, null);
    assert.equal(dx.last.scan.colors.length, 9);
    assert.equal(dx.last.scan.confidences.length, 9);
    assert.equal(dx.last.frames.preview.width, 240);
    assert.ok(dx.last.captured.samples.length === 9);
    assert.equal(dx.history.length, 1);
    assert.equal(dx.auto.lastStatus.code, 'captured');
    assert.ok(/U 面已自动采集/.test(dx.auto.lastStatus.text), dx.auto.lastStatus.text);
    // fill remaining faces to grow history, bounded to 12
    for (const f of ['D', 'F', 'B', 'L', 'R']) {
      app.camera.autoCapture.cooldown = 0;
      serve(app, frames[f]);
      tick(app); tick(app);
    }
    dx = app.cameraDiagnostics();
    assert.ok(dx.history.length <= 12);
    assert.equal(dx.auto.triggerCount, 6);
    // closeCamera releases the big per-frame diagnostic buffers
    app.closeCamera();
    assert.equal(app.camera.lastDiagnostics, null);
    assert.equal(app.cameraDiagnostics().last, null);
    assert.equal(app.camera.autoCapture.state, 'idle');
  });
});

test('auto capture: startCameraStream detects capabilities, starts the loop, and closeCamera stops it', async () => {
  const app = makeApp();
  app.camera.open = false;
  app.camera.stream = null;
  app.camera.autoCapture = { enabled: true, tickMs: 5000, burstDelayMs: 0 };
  app.el.cameraVideo = Object.assign(mockEl(), makeVideo(null));
  const applied = [];
  const track = {
    stop() { this.stopped = true; },
    getCapabilities() { return { focusMode: ['continuous'] }; },
    applyConstraints(c) { applied.push(c); return Promise.resolve(); },
    getSettings() { return {}; }
  };
  const stream = { getTracks() { return [track]; }, getVideoTracks() { return [track]; } };
  const md = { getUserMedia() { return Promise.resolve(stream); } };
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: md }, configurable: true, writable: true });
  try {
    app.openCamera();
    await flush(); await flush();
    assert.equal(app.camera.stream, stream);
    assert.equal(app.camera.capabilities.hasCapabilities, true);
    assert.deepEqual(app.camera.capabilities.applied, ['focusMode']);
    assert.equal(applied.length, 1);
    assert.ok(app._camAutoTimer, 'auto loop timer started');
    assert.equal(app.camera.autoCapture.state, 'armed');
    assert.ok(/自动拍摄已开启/.test(app.el.cameraLiveStatus.textContent), app.el.cameraLiveStatus.textContent);
    app.closeCamera();
    assert.equal(app._camAutoTimer, null, 'timer cleared on close');
    assert.equal(track.stopped, true, 'camera track released');
    assert.equal(app.camera.autoCapture.state, 'idle');
    assert.equal(app.el.cameraLiveStatus.textContent, '');
  } finally {
    if (app._camAutoTimer) clearInterval(app._camAutoTimer);
    if (desc) Object.defineProperty(globalThis, 'navigator', desc);
    else delete globalThis.navigator;
  }
});
