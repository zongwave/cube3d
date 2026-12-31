'use strict';
// Issue #4 follow-up A: immediate capture feedback (shutter sound + visual
// feedback bound to a real capture/store success, with success/review/fail
// distinction and graceful degradation when sound is muted or blocked).
// All frames are synthetic and the audio objects are fakes - this is NOT a
// real camera / real audio acceptance test.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeApp } = require('../src/app.js');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { RandomState } = require('../src/scramble.js');

function mockEl() {
  const set = new Set();
  return {
    textContent: '', innerHTML: '', disabled: false, hidden: false, style: {},
    classList: {
      add(c) { set.add(c); },
      remove(c) { set.delete(c); },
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

function makeApp(opts) {
  opts = opts || {};
  const app = Object.create(CubeApp.prototype);
  app.el = {};
  for (const id of ['cameraModal', 'cameraStatus', 'cameraGuide', 'cameraFaces', 'cameraGrid',
    'cameraWarnings', 'cameraErrors', 'btnCameraShot', 'cameraVideo', 'cameraGuideBox', 'toast',
    'cameraUploads', 'cameraUploadList', 'btnCameraAcceptAll', 'cameraFlash', 'btnCameraSound',
    'btnCameraAutoRotate']) {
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
  app.soundOn = opts.soundOn !== false;
  app.auto = { steps: [], index: 0, playing: false, paused: false, speed: 1, single: false, stepping: false };
  app.lesson = null;
  app._lessonSeq = 0;
  app._lessonSig = '';
  app.lastSolve = null;
  app.camera = {
    open: true, stream: null, facing: 'environment', activeFace: 'U',
    faces: { U: null, D: null, F: null, B: null, L: null, R: null },
    uploads: [], _uploadSeq: 0,
    whiteBalance: null, status: '', errors: [], source: null,
    sound: opts.cameraSound !== false, feedbackLog: []
  };
  app.toast = function (m) { app.lastToast = m; };
  app.updateHUD = function () {};
  return app;
}

function randomCube(seed) {
  const rng = RandomState.mulberry32(seed);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  return { cube, fl: cube.getFacelets() };
}

function makeVideo(frame) {
  return {
    srcObject: null,
    videoWidth: frame ? frame.width : 320,
    videoHeight: frame ? frame.height : 240,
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
                  out[d] = f.rgba[so]; out[d + 1] = f.rgba[so + 1];
                  out[d + 2] = f.rgba[so + 2]; out[d + 3] = 255;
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

function captureFromVideo(app, face, frame, state) {
  app.el.cameraVideo = makeVideo(frame);
  app.camera.stream = { getTracks() { return [{ stop() {} }]; } };
  app.camera.activeFace = face;
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { value: makeFakeCanvasDocument(state), configurable: true, writable: true });
  try {
    return app.captureFace();
  } finally {
    if (desc) Object.defineProperty(globalThis, 'document', desc);
    else delete globalThis.document;
  }
}

function withFakeAudio(mode, fn) {
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const calls = [];
  function FakeAudio(src) {
    this.src = src;
    this.volume = 1;
    if (mode === 'ctor-throw') throw new Error('audio blocked');
    this.play = function () {
      calls.push({ src: src, volume: this.volume });
      if (mode === 'reject') return Promise.reject(new Error('NotAllowedError: autoplay blocked'));
      if (mode === 'throw') throw new Error('play blocked');
      return Promise.resolve();
    };
  }
  Object.defineProperty(globalThis, 'window', { value: { Audio: FakeAudio }, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'Audio', { value: FakeAudio, configurable: true, writable: true });
  const restore = () => {
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else delete globalThis.window;
    if (prevAudio) Object.defineProperty(globalThis, 'Audio', prevAudio);
    else delete globalThis.Audio;
  };
  let out;
  try { out = fn(calls); } catch (e) { restore(); throw e; }
  if (out && typeof out.then === 'function') {
    return out.then((v) => { restore(); return v; }, (e) => { restore(); throw e; });
  }
  restore();
  return out;
}

function withNoAudio(fn) {
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  delete globalThis.window;
  delete globalThis.Audio;
  const restore = () => {
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    if (prevAudio) Object.defineProperty(globalThis, 'Audio', prevAudio);
  };
  try { return fn(); } catch (e) { restore(); throw e; } finally { restore(); }
}

function flush() { return new Promise((r) => setImmediate(r)); }

test('camera feedback: six consecutive successful captures play shutter sound and show visual feedback', () => {
  const { fl } = randomCube(4242);
  const faces = ['U', 'D', 'F', 'B', 'L', 'R'];
  withFakeAudio('ok', (calls) => {
    const app = makeApp();
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      const photo = CubeCamera.modelToPhotoGrid(f, fl[f], CubeCamera.GUIDE_UP[f]);
      const fr = CubeCamera.syntheticFrame(photo, { seed: 11 + i, noise: 2, light0: 0.88, light1: 1.0 });
      assert.equal(app.applyCapturedFrame(f, fr.rgba, fr.width, fr.height, 'camera', { detect: false }), true, f);
      const e = app.camera.faces[f];
      assert.equal(e.ok, true, f + ': ' + e.warnings.join('|'));
      assert.equal(calls.length, i + 1, f + ': shutter played once per stored face');
      assert.equal(calls[i].volume, 0.35, 'shutter volume');
      assert.ok(/^data:audio\/wav;base64,/.test(calls[i].src), 'inline short WAV data URL (no network)');
      const fb = app.camera.feedbackLog[app.camera.feedbackLog.length - 1];
      assert.equal(fb.kind, 'ok', f + ': feedback kind');
      assert.equal(fb.face, f);
      assert.equal(fb.covered, false);
      assert.equal(fb.soundPlayed, true);
      assert.equal(app.el.cameraFlash.classList.contains('show'), true, 'white flash shown');
      assert.equal(app.el.cameraFlash.classList.contains('fail'), false);
      assert.equal(app.el.cameraGuideBox.classList.contains('flash-ok'), true, 'guide border flashes ok');
      assert.equal(app.el.btnCameraShot.classList.contains('shot-ok'), true, 'shot button state');
      assert.equal(app.el.btnCameraShot.textContent, '\u2713 \u5df2\u91c7\u96c6', 'shot button text');
      if (i < faces.length - 1) {
        assert.equal(app.camera.status.indexOf(f + ' \u9762\u5df2\u91c7\u96c6'), 0, app.camera.status);
      } else {
        assert.equal(app.camera.status.indexOf('\u516d\u9762\u5df2\u91c7\u96c6\u5b8c\u6210'), 0, app.camera.status);
      }
    }
    assert.equal(app.camera.feedbackLog.length, 6, 'one feedback record per capture');
    assert.equal(calls.length, 6);
    assert.ok(app.camera.status.indexOf('\u516d\u9762\u5df2\u91c7\u96c6\u5b8c\u6210') === 0, app.camera.status);
  });
});

test('camera feedback: repeated capture of a face reports the update and plays the shutter again', () => {
  const { fl } = randomCube(5150);
  withFakeAudio('ok', (calls) => {
    const app = makeApp();
    const photoF = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
    const frF = CubeCamera.syntheticFrame(photoF, { seed: 5, noise: 2 });

    assert.equal(app.applyCapturedFrame('F', frF.rgba, frF.width, frF.height, 'camera', { detect: false }), true);
    assert.equal(app.camera.status.indexOf('F \u9762\u5df2\u91c7\u96c6'), 0, app.camera.status);
    assert.equal(app.camera.feedbackLog[0].covered, false);
    assert.equal(calls.length, 1);

    // same face captured again while other faces are still missing
    app.selectCameraFace('F');
    assert.equal(app.applyCapturedFrame('F', frF.rgba, frF.width, frF.height, 'camera', { detect: false }), true);
    assert.equal(app.camera.status.indexOf('F \u9762\u5df2\u66f4\u65b0'), 0, app.camera.status);
    assert.equal(app.camera.feedbackLog[1].covered, true, 'overwrite is flagged');
    assert.equal(app.el.btnCameraShot.textContent, '\u2713 \u5df2\u66f4\u65b0', 'overwrite button text');
    assert.equal(app.camera.feedbackLog[1].kind, 'ok');
    assert.equal(app.camera.feedbackLog[1].soundPlayed, true);
    assert.equal(calls.length, 2);

    // fill the remaining faces, then overwrite F once more: complete-state message + update note
    for (const f of ['U', 'D', 'B', 'L', 'R']) {
      const photo = CubeCamera.modelToPhotoGrid(f, fl[f], CubeCamera.GUIDE_UP[f]);
      const fr = CubeCamera.syntheticFrame(photo, { seed: 20, noise: 2, light0: 0.88, light1: 1.0 });
      assert.equal(app.applyCapturedFrame(f, fr.rgba, fr.width, fr.height, 'camera', { detect: false }), true, f);
    }
    app.selectCameraFace('F');
    assert.equal(app.applyCapturedFrame('F', frF.rgba, frF.width, frF.height, 'camera', { detect: false }), true);
    assert.ok(/^\u516d\u9762\u5df2\u91c7\u96c6\u5b8c\u6210/.test(app.camera.status), app.camera.status);
    assert.ok(/F \u9762\u5df2\u66f4\u65b0/.test(app.camera.status), app.camera.status);
    const last = app.camera.feedbackLog[app.camera.feedbackLog.length - 1];
    assert.equal(last.covered, true);
    assert.equal(last.kind, 'ok');
    assert.equal(calls.length, 8, 'each stored capture played the shutter');
  });
});

test('camera feedback: failed captures do not play the shutter and explain the failure', () => {
  withFakeAudio('ok', (calls) => {
    const app = makeApp();
    app.camera.activeFace = 'F';
    app.el.cameraVideo = makeVideo(null);

    // no stream at all
    assert.equal(app.captureFace(), false);
    assert.ok(/\u5c1a\u672a\u5c31\u7eea/.test(app.camera.status), app.camera.status);
    assert.equal(calls.length, 0, 'no shutter on failure');
    let fb = app.camera.feedbackLog[app.camera.feedbackLog.length - 1];
    assert.equal(fb.kind, 'fail');
    assert.equal(fb.face, 'F');
    assert.equal(fb.soundPlayed, false);
    assert.equal(app.el.cameraFlash.classList.contains('show'), true);
    assert.equal(app.el.cameraFlash.classList.contains('fail'), true);
    assert.equal(app.el.cameraGuideBox.classList.contains('flash-fail'), true);
    assert.equal(app.el.btnCameraShot.textContent, '\u2717 \u672a\u901a\u8fc7');

    // stream exists but the video has no dimensions yet
    app.camera.stream = { getTracks() { return [{ stop() {} }]; } };
    app.el.cameraVideo = Object.assign(makeVideo(null), { videoWidth: 0, videoHeight: 0 });
    assert.equal(app.captureFace(), false);
    assert.ok(/\u5c1a\u672a\u5c31\u7eea/.test(app.camera.status), app.camera.status);
    assert.equal(calls.length, 0);

    // canvas pixels cannot be read (tainted)
    const { fl } = randomCube(6060);
    const photo = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 3, noise: 2 });
    assert.equal(captureFromVideo(app, 'F', fr, { throwPixels: true }), false);
    assert.ok(/\u65e0\u6cd5\u8bfb\u53d6\u89c6\u9891\u50cf\u7d20/.test(app.camera.status), app.camera.status);
    assert.equal(calls.length, 0, 'still no shutter sound');
    assert.equal(app.camera.faces.F, null, 'nothing stored');
    fb = app.camera.feedbackLog[app.camera.feedbackLog.length - 1];
    assert.equal(fb.kind, 'fail');
    assert.equal(fb.soundPlayed, false);
    assert.ok(app.camera.feedbackLog.every((r) => r.kind === 'fail' && !r.soundPlayed));
  });
});

test('camera feedback: low-confidence (review) capture needs confirmation and does not play the success shutter', () => {
  withFakeAudio('ok', (calls) => {
    const app = makeApp();
    app.selectCameraFace('F');
    const fr = CubeCamera.syntheticFrame([[186, 140, 140], 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F'], { light0: 1, light1: 1 });
    assert.equal(app.applyCapturedFrame('F', fr.rgba, fr.width, fr.height, 'camera', { detect: false }), true);
    const e = app.camera.faces.F;
    assert.equal(e.ok, false);
    assert.equal(e.status, 'review');
    assert.equal(calls.length, 0, 'review is not a success: no shutter sound');
    const fb = app.camera.feedbackLog[app.camera.feedbackLog.length - 1];
    assert.equal(fb.kind, 'review');
    assert.equal(fb.soundPlayed, false);
    assert.equal(app.el.cameraFlash.classList.contains('show'), true);
    assert.equal(app.el.cameraFlash.classList.contains('warn'), true);
    assert.equal(app.el.cameraGuideBox.classList.contains('flash-review'), true);
    assert.equal(app.el.btnCameraShot.classList.contains('shot-review'), true);
    assert.equal(app.el.btnCameraShot.textContent, '! \u5f85\u786e\u8ba4');
    assert.ok(/\u7f6e\u4fe1\u5ea6\u4e0d\u8db3/.test(app.camera.status), app.camera.status);
    assert.ok(/\u786e\u8ba4\u672c\u9762\u65e0\u8bef/.test(app.camera.status), app.camera.status);
    // confirming is not a capture: still no shutter sound
    assert.equal(app.confirmCameraFace(), true);
    assert.equal(calls.length, 0);
  });
});

test('camera feedback: captureFace() plays the shutter only after the frame is stored, and muted / blocked audio degrades silently', async () => {
  const { fl } = randomCube(7070);
  // successful captureFace() through the video -> canvas path
  withFakeAudio('ok', (calls) => {
    const app = makeApp();
    const photo = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 9, noise: 2 });
    assert.equal(captureFromVideo(app, 'F', fr), true);
    assert.equal(app.camera.faces.F.ok, true, app.camera.faces.F.warnings.join('|'));
    assert.equal(calls.length, 1, 'shutter after a real stored capture');
    assert.equal(app.camera.feedbackLog.length, 1);
    assert.equal(app.camera.feedbackLog[0].kind, 'ok');
    assert.equal(app.camera.feedbackLog[0].soundPlayed, true);
    assert.equal(app.camera.status.indexOf('F \u9762\u5df2\u91c7\u96c6'), 0, app.camera.status);
  });

  // 1) camera sound switched off: visual feedback still works, no sound
  withFakeAudio('ok', (calls) => {
    const app = makeApp({ cameraSound: false });
    assert.equal(app.cameraSoundEnabled(), false);
    const photo = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 9, noise: 2 });
    assert.equal(captureFromVideo(app, 'F', fr), true);
    assert.equal(calls.length, 0, 'muted: no shutter sound');
    assert.equal(app.camera.feedbackLog[0].kind, 'ok');
    assert.equal(app.camera.feedbackLog[0].soundPlayed, false);
    assert.equal(app.el.cameraFlash.classList.contains('show'), true, 'visual feedback still applied');
    assert.equal(app.el.cameraGuideBox.classList.contains('flash-ok'), true);
    assert.equal(app.el.btnCameraShot.textContent, '\u2713 \u5df2\u91c7\u96c6');
    // toggle button state + text
    assert.equal(app.toggleCameraSound(), true);
    assert.equal(app.el.btnCameraSound.textContent, '\u62cd\u6444\u97f3\uff1a\u5f00');
    assert.equal(app.toggleCameraSound(), false);
    assert.equal(app.el.btnCameraSound.textContent, '\u62cd\u6444\u97f3\uff1a\u5173');
  });

  // 2) global sound off also silences the shutter but keeps visual feedback
  withFakeAudio('ok', (calls) => {
    const app = makeApp({ soundOn: false });
    const photo = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 9, noise: 2 });
    assert.equal(captureFromVideo(app, 'F', fr), true);
    assert.equal(calls.length, 0);
    assert.equal(app.camera.feedbackLog[0].soundPlayed, false);
    assert.equal(app.el.cameraGuideBox.classList.contains('flash-ok'), true);
  });

  // 3) autoplay blocked (play() rejects): swallowed, capture + visuals unaffected
  await withFakeAudio('reject', async (calls) => {
    const app = makeApp();
    const photo = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 9, noise: 2 });
    assert.equal(captureFromVideo(app, 'F', fr), true);
    await flush();
    assert.equal(calls.length, 1, 'play() was attempted');
    assert.equal(app.camera.feedbackLog[0].kind, 'ok');
    assert.equal(app.camera.feedbackLog[0].soundPlayed, true);
    assert.equal(app.el.cameraFlash.classList.contains('show'), true);
    assert.equal(app.camera.faces.F.ok, true);
  });

  // 4) Audio constructor / play throws synchronously: still no throw, visuals remain
  withFakeAudio('throw', (calls) => {
    const app = makeApp();
    const photo = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 9, noise: 2 });
    assert.equal(captureFromVideo(app, 'F', fr), true);
    assert.equal(app.camera.feedbackLog[0].kind, 'ok');
    assert.equal(app.el.cameraGuideBox.classList.contains('flash-ok'), true);
  });
  withFakeAudio('ctor-throw', (calls) => {
    const app = makeApp();
    const photo = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 9, noise: 2 });
    assert.equal(captureFromVideo(app, 'F', fr), true);
    assert.equal(app.camera.feedbackLog[0].soundPlayed, false);
    assert.equal(app.el.cameraGuideBox.classList.contains('flash-ok'), true);
  });

  // 5) no window / Audio at all (e.g. restricted environment): silent fallback
  withNoAudio(() => {
    const app = makeApp();
    const photo = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 9, noise: 2 });
    assert.equal(captureFromVideo(app, 'F', fr), true);
    assert.equal(app.camera.feedbackLog[0].kind, 'ok');
    assert.equal(app.camera.feedbackLog[0].soundPlayed, false);
    assert.equal(app.el.cameraFlash.classList.contains('show'), true);
    assert.equal(app.camera.status.indexOf('F \u9762\u5df2\u91c7\u96c6'), 0, app.camera.status);
  });
});
