'use strict';
// Camera UI glue on CubeApp tested headlessly (Issue #4): getUserMedia
// success/error handling with a fake navigator, graceful degradation to
// upload / built-in sample, synthetic frames through applyCapturedFrame,
// manual colour correction and six-face assembly into the 3D cube.
// All frames are synthetic (no real camera is available in CI / on this box).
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

function makeApp() {
  const app = Object.create(CubeApp.prototype);
  app.el = {};
  for (const id of ['cameraModal', 'cameraStatus', 'cameraGuide', 'cameraFaces', 'cameraGrid',
    'cameraWarnings', 'cameraErrors', 'btnCameraShot', 'cameraVideo', 'cameraGuideBox', 'toast',
    'cameraUploads', 'cameraUploadList', 'btnCameraAcceptAll']) {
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
    open: false, stream: null, facing: 'environment', activeFace: 'U',
    faces: { U: null, D: null, F: null, B: null, L: null, R: null },
    uploads: [], _uploadSeq: 0,
    whiteBalance: null, status: '', errors: [], source: null
  };
  app.toast = function (m) { app.lastToast = m; };
  app.updateHUD = function () {};
  return app;
}

function withNavigator(value, fn) {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: value, configurable: true, writable: true });
  const restore = () => {
    if (desc) Object.defineProperty(globalThis, 'navigator', desc);
    else delete globalThis.navigator;
  };
  let out;
  try { out = fn(); } catch (e) { restore(); throw e; }
  if (out && typeof out.then === 'function') {
    return out.then((v) => { restore(); return v; }, (e) => { restore(); throw e; });
  }
  restore();
  return out;
}
function flush() { return new Promise((r) => setImmediate(r)); }
function makeStream() {
  const track = { stopped: false, stop() { this.stopped = true; } };
  return { track: track, getTracks() { return [track]; } };
}
function makeVideo() {
  const handlers = {};
  return {
    srcObject: null, videoWidth: 320, videoHeight: 240, played: false, paused: false,
    _handlers: handlers,
    addEventListener(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
    fire(ev) { for (const fn of (handlers[ev] || [])) fn({ type: ev }); },
    play() { this.played = true; return Promise.resolve(); },
    pause() { this.paused = true; }
  };
}

// Fake canvas 2D context that copies the video's synthetic frame (with
// nearest-neighbour scaling) into getImageData().
function makeFakeCanvasDocument() {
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
              if (src_throw) throw new Error('tainted canvas');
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
let src_throw = false;

test('camera UI: openCamera degrades cleanly without getUserMedia and handles permission / device errors', async () => {
  // 1) no navigator.mediaDevices (e.g. file:// or unsupported browser)
  {
    const app = makeApp();
    withNavigator({}, () => app.openCamera());
    assert.equal(app.camera.open, true);
    assert.equal(app.el.cameraModal.classList.contains('hidden'), false, 'modal stays open for the fallbacks');
    assert.ok(/上传 6 张照片/.test(app.camera.status), app.camera.status);
    assert.ok(/内置模拟样例/.test(app.camera.status), app.camera.status);
    assert.ok(/getUserMedia/.test(app.camera.status), app.camera.status);
    assert.equal(app.el.btnCameraShot.disabled, true);
    app.closeCamera();
    assert.equal(app.camera.open, false);
    assert.equal(app.el.cameraModal.classList.contains('hidden'), true);
  }
  // 2) permission denied / no device / busy camera give specific hints
  {
    const cases = [
      ['NotAllowedError', /权限被拒绝/],
      ['NotFoundError', /未检测到摄像头/],
      ['NotReadableError', /占用/],
      ['SecurityError', /安全上下文/]
    ];
    for (const [name, re] of cases) {
      const app = makeApp();
      withNavigator({ mediaDevices: { getUserMedia: () => Promise.reject({ name: name }) } }, () => app.openCamera());
      await flush();
      assert.ok(re.test(app.camera.status), name + ': ' + app.camera.status);
      assert.ok(/上传 6 张照片/.test(app.camera.status), name + ' offers upload fallback');
      assert.ok(/内置模拟样例/.test(app.camera.status), name + ' offers demo fallback');
      assert.equal(app.camera.stream, null);
      assert.equal(app.el.btnCameraShot.disabled, true);
    }
  }
  // 3) OverconstrainedError retries with default constraints
  {
    const app = makeApp();
    const calls = [];
    const stream = makeStream();
    const md = {
      getUserMedia(c) {
        calls.push(c);
        return calls.length === 1 ? Promise.reject({ name: 'OverconstrainedError' }) : Promise.resolve(stream);
      }
    };
    app.el.cameraVideo = Object.assign(mockEl(), makeVideo());
    await withNavigator({ mediaDevices: md }, async () => { app.openCamera(); await flush(); await flush(); });
    assert.equal(calls.length, 2, 'retried once');
    assert.ok(calls[0].video.facingMode, 'first attempt prefers a facing mode');
    assert.deepEqual(calls[1], { audio: false, video: true }, 'retry falls back to default video');
    assert.equal(app.camera.stream, stream);
    assert.equal(app.el.cameraVideo.srcObject, stream);
    assert.equal(app.el.cameraVideo.played, true);
    assert.equal(app.el.btnCameraShot.disabled, false);
    app.closeCamera();
    assert.equal(stream.track.stopped, true, 'closing stops the camera track');
    assert.equal(app.el.cameraVideo.srcObject, null);
    assert.equal(app.camera.stream, null);
  }
  // 4) switchCamera toggles facing and re-requests the stream
  {
    const app = makeApp();
    const seen = [];
    const md = { getUserMedia(c) { seen.push(c.video.facingMode.ideal); return Promise.resolve(makeStream()); } };
    app.el.cameraVideo = Object.assign(mockEl(), makeVideo());
    await withNavigator({ mediaDevices: md }, async () => {
      app.openCamera();
      await flush();
      app.switchCamera();
      await flush();
    });
    assert.deepEqual(seen, ['environment', 'user'], 'environment -> user');
    assert.equal(app.camera.facing, 'user');
    app.closeCamera();
  }
});

test('camera UI: guide box aligns with the sampled region for 16:9 and 4:3 streams', () => {
  const app = makeApp();
  const box = app.el.cameraGuideBox;
  for (const [vw, vh] of [[1280, 720], [640, 480], [720, 1280]]) {
    app.camera.stream = makeStream();
    app.el.cameraVideo = Object.assign(mockEl(), makeVideo(), { videoWidth: vw, videoHeight: vh });
    app.updateCameraGuideBox();
    const w = parseFloat(box.style.width), h = parseFloat(box.style.height);
    assert.ok(w > 0 && h > 0, vw + 'x' + vh + ': guide box sized');
    // stage is 4:3 -> a square in pixels means w% of width == h% of 0.75*width
    assert.ok(Math.abs(w - h * 0.75) < 0.05, vw + 'x' + vh + ': square guide ' + w + ' x ' + h);
    // 62% of the video's shorter displayed side
    const a = vw / vh, stageAR = 4 / 3;
    const fw = a >= stageAR ? 1 : a / stageAR;
    const fh = a >= stageAR ? stageAR / a : 1;
    const expect = 0.62 * Math.min(fw, fh * 0.75) * 100;
    assert.ok(Math.abs(w - expect) < 0.05, vw + 'x' + vh + ': 62% of shorter video side ' + w + ' vs ' + expect);
  }
  // no stream: guide box is left untouched
  app.camera.stream = null;
  const before = box.style.width;
  app.updateCameraGuideBox();
  assert.equal(box.style.width, before);
});

test('camera UI: built-in synthetic sample loads six faces, assembles into the cube and solves', () => {
  const app = makeApp();
  app.openCamera();
  assert.equal(app.loadCameraDemo(), true, 'demo scan passes for all six faces');
  for (const f of CubeCamera.FACE_ORDER) {
    const e = app.camera.faces[f];
    assert.ok(e && e.ok === true, f + ' face ok');
    assert.equal(e.colors.length, 9);
    assert.equal(e.colors[4], f, f + ' centre');
    assert.equal(e.source, 'demo');
  }
  const before = JSON.stringify(app.cube.getFacelets());
  app.resetCameraFaces();
  assert.equal(app.assembleCameraCube(), false, 'missing faces are rejected');
  assert.ok(app.camera.errors.some((x) => /还缺少/.test(x)), app.camera.errors.join('|'));
  assert.equal(JSON.stringify(app.cube.getFacelets()), before, 'cube untouched on failure');
  assert.equal(app.camera.open, true, 'modal stays open on failure');

  // load the demo again and assemble
  assert.equal(app.loadCameraDemo(), true);
  const scannedFaces = {};
  for (const f of CubeCamera.FACE_ORDER) scannedFaces[f] = app.camera.faces[f].colors.slice();
  const expectAssembled = CubeCamera.assembleCube(scannedFaces);
  assert.equal(expectAssembled.ok, true);
  const ok = app.assembleCameraCube();
  assert.equal(ok, true, app.camera.errors.join(' | '));
  assert.equal(app.camera.open, false, 'modal closed after success');
  assert.equal(app.el.cameraModal.classList.contains('hidden'), true);
  assert.equal(app.mode, 'manual');
  assert.equal(app.timer.running, true, 'timer starts on a scrambled scanned cube');
  assert.equal(app.lastSolve, null);
  assert.equal(app.cube.isSolved(), false);
  assert.equal(CubeCamera.faceletString(CubeCamera.assembleCube(
    (() => { const o = {}; const fl = app.cube.getFacelets(); for (const f of CubeCamera.FACE_ORDER) o[f] = fl[f][0].concat(fl[f][1], fl[f][2]); return o; })()
  ).faces), CubeCamera.faceletString(expectAssembled.faces), 'cube state equals the scanned state');
  // the scanned state is directly solvable by the existing CFOP solver
  const res = CubeSolverCFOP.solve(app.cube.toState());
  assert.equal(res.ok, true);
  assert.equal(res.llPath, '1look');
  const solved = app.cube.clone();
  solved.applySequence(res.moves);
  assert.equal(solved.isSolved(), true, 'CFOP solves the scanned cube');
  assert.equal(app.scrambleSeq.length, 0, 'no scramble is stored or inverted for the solve');
  // the demo works without a camera stream at all
  assert.equal(app.camera.stream, null);
});

test('camera UI: illegal scans are rejected with actionable errors and manual edits repair them', () => {
  const app = makeApp();
  app.openCamera();
  assert.equal(app.loadCameraDemo(), true);
  // break one sticker: colour counts + piece identity become invalid
  app.camera.activeFace = 'U';
  const orig = app.camera.faces.U.colors[0];
  app.camera.faces.U.colors[0] = orig === 'D' ? 'F' : 'D';
  const before = JSON.stringify(app.cube.getFacelets());
  assert.equal(app.assembleCameraCube(), false, 'illegal state rejected');
  assert.ok(app.camera.errors.length > 0, 'errors reported');
  assert.ok(app.camera.errors.some((e) => /颜色|非法角块|非法棱块|缺少|重复/.test(e)), app.camera.errors.join('|'));
  assert.equal(JSON.stringify(app.cube.getFacelets()), before, 'cube untouched');
  assert.equal(app.camera.open, true);
  // restore the sticker -> accepted again
  app.camera.faces.U.colors[0] = orig;
  assert.equal(app.assembleCameraCube(), true, app.camera.errors.join(' | '));
  assert.equal(app.mode, 'manual');
});

test('camera UI: clicking grid cells cycles colours in photo order and syncs model order', () => {
  const app = makeApp();
  app.openCamera();
  assert.equal(app.loadCameraDemo(), true);
  app.selectCameraFace('U');
  const entry = app.camera.faces.U;
  const origPhoto = entry.photoColors.slice();
  const origColors = entry.colors.slice();
  const map = CubeCamera.photoToModelIndex('U', CubeCamera.GUIDE_UP.U);
  assert.notDeepEqual(map, [0, 1, 2, 3, 4, 5, 6, 7, 8], 'U face photo grid is mirrored');
  const first = app.cameraCellClick(0);
  assert.equal(first, CubeCamera.cycleColor(origPhoto[0]), 'cycleColor applied');
  assert.equal(entry.photoColors[0], first);
  assert.equal(entry.colors[map[0]], first, 'model-order cell updated through the orientation map');
  assert.equal(entry.colors[4], 'U', 'centre untouched');
  // clicking through the 7-state cycle returns to the original sticker
  for (let i = 0; i < 6; i++) app.cameraCellClick(0);
  assert.equal(entry.photoColors[0], origPhoto[0]);
  assert.deepEqual(entry.colors, origColors, 'model grid restored after a full cycle');
  // editing a face with no scan yet creates a blank grid with the centre set
  app.resetCameraFaces();
  app.selectCameraFace('F');
  assert.equal(app.camera.faces.F, null);
  assert.equal(app.cameraCellClick(2), 'U', 'null -> U');
  const e2 = app.camera.faces.F;
  assert.equal(e2.colors[4], 'F', 'centre defaults to the face colour');
  assert.equal(e2.photoColors[2], 'U');
  assert.equal(e2.colors[2], 'U');
  assert.equal(e2.ok, false, 'incomplete manual grid is not auto-accepted');
  // Issue #5: the centre cell is fixed by the Front/Up colour scheme and is
  // not an editable ordinary sticker (blank manual grids included).
  assert.equal(e2.colors[4], 'F');
  assert.equal(e2.centerFixed, true, 'centre marked fixed/known');
  assert.equal(app.cameraCellClick(4), false, 'fixed centre cannot be cycled');
  assert.equal(e2.colors[4], 'F', 'centre unchanged');
  assert.equal(e2.photoColors[4], 'F', 'photo-order centre stays fixed');
  assert.equal(e2.centerOk, true);
  assert.ok(/配色方案/.test(app.camera.status), app.camera.status);
  // fill the remaining 7 cells so the manual grid becomes complete
  for (const idx of [0, 1, 3, 5, 6, 7, 8]) {
    while (!e2.photoColors[idx]) app.cameraCellClick(idx);
  }
  assert.equal(e2.ok, true, 'complete manual grid with matching centre is accepted');
});

test('camera UI: applyCapturedFrame scans synthetic frames, auto-advances and flags wrong faces', () => {
  const app = makeApp();
  const rng = RandomState.mulberry32(7777);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  const fl = cube.getFacelets();
  const photo = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
  const fr = CubeCamera.syntheticFrame(photo, { noise: 4, seed: 9 });
  assert.equal(app.applyCapturedFrame('F', fr.rgba, fr.width, fr.height, 'camera', { detect: false }), true);
  const e = app.camera.faces.F;
  assert.equal(e.ok, true, e.warnings.join('|'));
  assert.equal(e.source, 'camera');
  assert.deepEqual(e.colors, fl.F[0].concat(fl.F[1], fl.F[2]), 'model-order facelet grid');
  assert.deepEqual(e.photoColors, photo, 'photo-order grid for the UI');
  assert.equal(app.camera.activeFace, 'B', 'auto-advances to the next uncaptured face in U,D,F,B,L,R order');

  // a green face shown while the UI expects U is not auto-accepted
  const wrong = CubeCamera.syntheticFrame(['F', 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F'], { seed: 3 });
  app.selectCameraFace('U');
  app.applyCapturedFrame('U', wrong.rgba, wrong.width, wrong.height, 'camera', { detect: false });
  const ue = app.camera.faces.U;
  assert.equal(ue.ok, false, 'wrong centre is rejected');
  assert.equal(ue.centerOk, false);
  assert.ok(/未通过自动校验/.test(app.camera.status), app.camera.status);
  assert.equal(app.camera.activeFace, 'U', 'stays on the failed face');
  assert.ok(ue.warnings.some((w) => /中心块/.test(w)), ue.warnings.join('|'));

  // retake clears only the current face; reset clears everything
  app.retakeCameraFace();
  assert.equal(app.camera.faces.U, null);
  assert.ok(app.camera.faces.F, 'other faces are kept');
  app.resetCameraFaces();
  for (const f of CubeCamera.FACE_ORDER) assert.equal(app.camera.faces[f], null);
  assert.equal(app.camera.whiteBalance, null);
});

test('camera UI: upload fallback explains missing browser APIs instead of throwing', () => {
  const app = makeApp();
  app.openCamera();
  app.cameraFilesSelected([{ name: 'a.jpg' }]);
  assert.ok(/不支持本地图片读取|正在读取/.test(app.camera.status), app.camera.status);
  // no files is a no-op
  const prev = app.camera.status;
  app.cameraFilesSelected([]);
  assert.equal(app.camera.status, prev);
  // error mapping covers the standard DOMException names
  assert.ok(/权限被拒绝/.test(app.cameraErrorMessage({ name: 'NotAllowedError' })));
  assert.ok(/未检测到摄像头/.test(app.cameraErrorMessage({ name: 'NotFoundError' })));
  assert.ok(/占用/.test(app.cameraErrorMessage({ name: 'NotReadableError' })));
  assert.ok(/分辨率/.test(app.cameraErrorMessage({ name: 'OverconstrainedError' })));
  assert.ok(/安全上下文/.test(app.cameraErrorMessage({ name: 'SecurityError' })));
  assert.ok(/无法打开摄像头/.test(app.cameraErrorMessage({})));
});

test('camera UI: low-confidence faces are flagged, confirm still works, and review no longer blocks the whole-cube rebuild (Issue #4)', () => {
  // 1) real scan pipeline: all nine cells get a colour, one is below the
  //    confidence threshold -> 'review', no auto-advance, cell highlighted.
  {
    const app = makeApp();
    app.openCamera();
    app.selectCameraFace('F');
    const fr = CubeCamera.syntheticFrame([[186, 140, 140], 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F'], { light0: 1, light1: 1 });
    assert.equal(app.applyCapturedFrame('F', fr.rgba, fr.width, fr.height, 'camera', { detect: false }), true);
    const e = app.camera.faces.F;
    assert.ok(e.photoColors.every(Boolean), 'all nine cells classified');
    assert.equal(e.ok, false, 'low-confidence face must not auto-pass');
    assert.equal(e.status, 'review');
    assert.equal(e.needsConfirm, true);
    assert.deepEqual(e.lowConfidence, [0]);
    assert.ok(e.confidences[0] < CubeCamera.CONFIDENCE_MIN);
    assert.equal(app.camera.activeFace, 'F', 'review state does not auto-advance');
    assert.ok(/置信度不足/.test(app.camera.status), app.camera.status);
    assert.ok(/确认本面无误/.test(app.camera.status), app.camera.status);
    const grid = app.el.cameraGrid.innerHTML;
    assert.equal((grid.match(/uncertain/g) || []).length, 1, 'exactly the low-confidence cell is red-flagged');
    assert.ok(/class="cam-cell uncertain"[^>]*data-cam-cell="0"/.test(grid), 'cell 0 flagged: ' + grid.slice(0, 160));
    // explicit confirmation accepts the face and moves on
    assert.equal(app.confirmCameraFace(), true);
    assert.equal(e.ok, true);
    assert.equal(e.status, 'ok');
    assert.equal(e.needsConfirm, false);
    assert.deepEqual(e.lowConfidence, []);
  }

  // 2) demo (valid state) with a simulated low-confidence cell on U:
  //    the grid still flags the mapped photo cell, but a low-confidence face
  //    is MARKED, not an error (Issue #4 2026-12-31 05:58Z): the whole-cube
  //    legality gate decides, so one click on 「校验并载入 3D」 loads the
  //    unique legal state and records the review face + low-confidence cells.
  {
    const app = makeApp();
    app.openCamera();
    assert.equal(app.loadCameraDemo(), true);
    const u = app.camera.faces.U;
    const mi = CubeCamera.photoToModelIndex('U', CubeCamera.GUIDE_UP.U)[0]; // 2 (mirrored)
    assert.equal(mi, 2);
    const expectFaces = {};
    for (const f of CubeCamera.FACE_ORDER) expectFaces[f] = app.camera.faces[f].colors.slice();
    const expectState = CubeCamera.faceletString(expectFaces);
    u.confidences[mi] = 0.38;
    u.uncertain[mi] = true;
    u.lowConfidence = [mi];
    u.ok = false;
    u.status = 'review';
    u.needsConfirm = true;
    app.selectCameraFace('U');
    app.renderCameraUI();
    const grid = app.el.cameraGrid.innerHTML;
    assert.equal((grid.match(/uncertain/g) || []).length, 1, 'one flagged cell');
    assert.ok(/class="cam-cell uncertain"[^>]*data-cam-cell="0"/.test(grid), 'photo cell 0 maps to model cell 2 and is flagged');
    // No confirmation click: one click on the rebuild entry succeeds.
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join(' | '));
    assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), expectState, 'loaded state equals the scanned state');
    assert.equal(app.camera.lastAssembly.ok, true);
    assert.deepEqual(app.camera.lastAssembly.reviewFaces, ['U'], 'review face recorded (not silently dropped)');
    assert.deepEqual(app.camera.lastAssembly.lowConfidenceCells, [{ face: 'U', cell: mi }]);
    assert.ok(/低置信度/.test(app.lastToast || ''), app.lastToast);
    assert.equal(app.mode, 'manual');
    assert.equal(app.camera.open, false);
  }

  // 2b) the explicit 「确认本面无误」 flow still works for users who want it.
  {
    const app = makeApp();
    app.openCamera();
    assert.equal(app.loadCameraDemo(), true);
    const u = app.camera.faces.U;
    const mi = CubeCamera.photoToModelIndex('U', CubeCamera.GUIDE_UP.U)[0];
    u.confidences[mi] = 0.38;
    u.uncertain[mi] = true;
    u.lowConfidence = [mi];
    u.ok = false;
    u.status = 'review';
    u.needsConfirm = true;
    app.selectCameraFace('U');
    assert.equal(app.confirmCameraFace(), true);
    assert.equal(u.ok, true);
    assert.equal(u.status, 'ok');
    assert.deepEqual(u.lowConfidence, []);
    assert.ok(/已确认|已采集并确认/.test(app.camera.status), app.camera.status);
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join(' | '));
    assert.deepEqual(app.camera.lastAssembly.reviewFaces, [], 'confirmed face is not flagged as review');
    assert.equal(app.mode, 'manual');
    assert.equal(app.camera.open, false);
  }

  // 2c) low confidence never overrides legality: a review face whose colours
  //     do not form a legal cube is still refused, leaving state untouched.
  {
    const app = makeApp();
    app.openCamera();
    assert.equal(app.loadCameraDemo(), true);
    const f = app.camera.faces.F;
    const mi = CubeCamera.photoToModelIndex('F', CubeCamera.GUIDE_UP.F)[0];
    f.colors[mi] = f.colors[mi] === 'U' ? 'D' : 'U';
    f.confidences[mi] = 0.3;
    f.uncertain[mi] = true;
    f.lowConfidence = [mi];
    f.ok = false;
    f.status = 'review';
    f.needsConfirm = true;
    const before = JSON.stringify(app.cube.getFacelets());
    const beforeFaces = JSON.stringify(app.camera.faces);
    assert.equal(app.assembleCameraCube(), false, 'illegal state still rejected');
    assert.ok(app.camera.errors.length > 0);
    assert.equal(app.camera.lastAssembly.ok, false);
    assert.equal(JSON.stringify(app.cube.getFacelets()), before, 'cube untouched');
    assert.equal(JSON.stringify(app.camera.faces), beforeFaces, 'scanned faces untouched');
  }

  // 3) a manual cell edit counts as confirmation of that cell
  {
    const app = makeApp();
    app.openCamera();
    assert.equal(app.loadCameraDemo(), true);
    const u = app.camera.faces.U;
    const mi = CubeCamera.photoToModelIndex('U', CubeCamera.GUIDE_UP.U)[0];
    const photo0 = u.photoColors[0];
    u.confidences[mi] = 0.3;
    u.uncertain[mi] = true;
    u.lowConfidence = [mi];
    u.ok = false;
    u.status = 'review';
    u.needsConfirm = true;
    app.selectCameraFace('U');
    const next = app.cameraCellClick(0);
    assert.equal(next, CubeCamera.cycleColor(photo0), 'colour cycles');
    assert.equal(u.confidences[mi], 1, 'edited cell is confirmed');
    assert.equal(u.uncertain[mi], false);
    assert.deepEqual(u.lowConfidence, []);
    assert.equal(u.ok, true, 'face accepted once every cell is confident/confirmed');
    assert.equal(u.status, 'ok');
  }

  // 4) blurred / incomplete / wrong-centre faces cannot be confirmed
  {
    const app = makeApp();
    app.openCamera();
    assert.equal(app.loadCameraDemo(), true);
    const f = app.camera.faces.F;
    f.blurred = true;
    f.ok = false;
    f.status = 'fail';
    app.selectCameraFace('F');
    assert.equal(app.confirmCameraFace(), false, 'blur cannot be confirmed away');
    assert.ok(/模糊/.test(app.camera.status), app.camera.status);
    assert.equal(f.ok, false);
    assert.equal(app.assembleCameraCube(), false);
    assert.ok(app.camera.errors.some((x) => /F 面画面模糊/.test(x)), app.camera.errors.join('|'));
    // an incomplete manual face cannot be confirmed either
    app.resetCameraFaces();
    app.selectCameraFace('D');
    assert.equal(app.confirmCameraFace(), false, 'no scan yet');
    app.cameraCellClick(0);
    assert.equal(app.confirmCameraFace(), false, 'incomplete grid cannot be confirmed');
    assert.equal(app.camera.faces.D.ok, false);
  }
});

test('camera UI: uploaded photos detect face identity, preview rotation and need confirmation before assignment (P2)', () => {
  const rng = RandomState.mulberry32(20261231);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  const fl = cube.getFacelets();
  const flat = (face) => fl[face][0].concat(fl[face][1], fl[face][2]);
  const photoFor = (face) => {
    const photo = CubeCamera.modelToPhotoGrid(face, fl[face], CubeCamera.GUIDE_UP[face]);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 11, noise: 3 });
    return { photo, fr };
  };

  // 1) add an R photo: centre colour detects the face; nothing is assigned yet
  {
    const app = makeApp();
    app.openCamera();
    const { photo, fr } = photoFor('R');
    const item = app.addUploadItem('r.png', 'data:image/png;base64,AAAA', fr.rgba, fr.width, fr.height);
    assert.equal(item.detectedFace, 'R', 'face detected from centre colour');
    assert.equal(item.face, 'R', 'suggested face');
    assert.equal(item.rotation, 0);
    assert.equal(item.faceMismatch, false);
    assert.equal(item.result.status, 'ok', item.result.warnings.join('|'));
    assert.deepEqual(item.result.photoColors, photo);
    assert.deepEqual(item.result.colors, flat('R'), 'model-order grid for R');
    assert.equal(app.camera.faces.R, null, 'not assigned until adopted');
    assert.equal(app.camera.uploads.length, 1);
    assert.equal(app.el.cameraUploads.classList.contains('hidden'), false, 'upload tray visible');
    const html = app.el.cameraUploadList.innerHTML;
    assert.ok(html.includes('r.png'), 'file name shown');
    assert.ok(html.includes('data-upload-face="R"'), 'face selector rendered');
    assert.ok(html.includes('旋转 90°') && html.includes('采用此照片') && html.includes('丢弃'), 'actions rendered');
    assert.ok(html.includes('rotate(0deg)'), 'thumbnail rotation state');
    assert.ok(/status-ok/.test(html), 'status class');
    assert.ok(html.includes('data:image/png;base64,AAAA'), 'preview image');
    // rotate 90°: the sampled grid rotates clockwise, thumbnail rotates
    assert.equal(app.rotateUploadItem(0), 1);
    assert.deepEqual(item.result.photoColors, CubeCamera.rotateGrid(photo, 1), 'preview grid follows rotation');
    assert.notDeepEqual(item.result.photoColors, photo);
    assert.ok(app.el.cameraUploadList.innerHTML.includes('rotate(90deg)'));
    assert.ok(/90°/.test(app.camera.status), app.camera.status);
    // three more turns restore the guided orientation
    app.rotateUploadItem(0); app.rotateUploadItem(0); app.rotateUploadItem(0);
    assert.equal(item.rotation, 0);
    assert.deepEqual(item.result.photoColors, photo);
    assert.equal(item.result.status, 'ok');
    // adopt: writes the face slot through the usual three-state entry
    assert.equal(app.acceptUploadItem(0), true);
    assert.equal(app.camera.uploads.length, 0);
    assert.equal(app.el.cameraUploads.classList.contains('hidden'), true, 'tray hides when empty');
    const e = app.camera.faces.R;
    assert.ok(e && e.ok === true && e.status === 'ok');
    assert.equal(e.source, 'upload');
    assert.deepEqual(e.colors, flat('R'));
    assert.equal(app.camera.activeFace, 'U', 'auto-advances to the next uncollected face');
  }

  // 2) a photo that was taken rotated is sampled wrong until rotated back
  {
    const app = makeApp();
    app.openCamera();
    const { photo, fr } = photoFor('F');
    const rot = CubeCamera.rotateRgba(fr.rgba, fr.width, fr.height, 1);
    const item = app.addUploadItem('f-rot.png', null, rot.rgba, rot.width, rot.height);
    assert.equal(item.detectedFace, 'F', 'face still detected on the rotated photo');
    assert.notDeepEqual(item.result.photoColors, photo, 'rotated photo does not match the guided orientation yet');
    app.rotateUploadItem(0); app.rotateUploadItem(0); app.rotateUploadItem(0); // 1 -> 0
    assert.deepEqual(item.result.photoColors, photo, 'after rotating back the grid matches truth');
    assert.equal(app.acceptUploadItem(0), true);
    assert.deepEqual(app.camera.faces.F.colors, flat('F'));
  }

  // 3) face re-assignment: a mismatching centre is flagged and fails the scan
  {
    const app = makeApp();
    app.openCamera();
    const { fr } = photoFor('R');
    const item = app.addUploadItem('r.png', null, fr.rgba, fr.width, fr.height);
    assert.equal(app.setUploadFace(0, 'F'), true);
    assert.equal(item.face, 'F');
    assert.equal(item.detectedFace, 'R');
    assert.equal(item.faceMismatch, true, 'mismatch flagged');
    assert.equal(item.result.status, 'fail');
    assert.equal(item.result.centerOk, false);
    assert.ok(item.result.warnings.some((w) => /中心块/.test(w)), item.result.warnings.join('|'));
    assert.ok(/不一致/.test(app.camera.status), app.camera.status);
    assert.ok(/status-fail/.test(app.el.cameraUploadList.innerHTML));
    assert.ok(/不一致/.test(app.el.cameraUploadList.innerHTML));
    app.setUploadFace(0, 'R');
    assert.equal(item.faceMismatch, false);
    assert.equal(item.result.status, 'ok');
  }

  // 4) unreadable centre: no suggestion; adopt is blocked until a face is chosen
  {
    const app = makeApp();
    app.openCamera();
    const purple = [150, 0, 150]; // not a sticker colour -> centre cannot be classified
    const fr = CubeCamera.syntheticFrame([purple, purple, purple, purple, purple, purple, purple, purple, purple], { light0: 1, light1: 1 });
    const item = app.addUploadItem('dark.png', null, fr.rgba, fr.width, fr.height);
    assert.equal(item.detectedFace, null, 'no centre colour -> no detected face');
    assert.equal(item.face, null);
    assert.equal(app.el.cameraUploadList.innerHTML.includes('请选择面'), true, 'UI asks the user to pick a face');
    assert.equal(app.acceptUploadItem(0), false, 'cannot adopt without a face');
    assert.ok(app.camera.errors.some((x) => /无法识别中心块/.test(x) && /指定面身份/.test(x)), app.camera.errors.join('|'));
    assert.equal(app.camera.uploads.length, 1, 'item stays pending');
    // choose a face -> the grid becomes available but the centre still fails
    app.setUploadFace(0, 'R');
    assert.equal(item.face, 'R');
    assert.equal(item.result.centerOk, false);
    assert.equal(item.result.status, 'fail');
    // adopting is allowed (the user can fix the centre cell in the main grid)
    assert.equal(app.acceptUploadItem(0), true);
    assert.equal(app.camera.faces.R.ok, false);
    assert.equal(app.camera.faces.R.status, 'fail');
    assert.equal(app.camera.activeFace, 'R', 'stays on the face that needs fixing');
  }

  // 5) bulk adopt (all detected faces) + drop
  {
    const app = makeApp();
    app.openCamera();
    const u = photoFor('U'), d = photoFor('D');
    app.addUploadItem('u.png', null, u.fr.rgba, u.fr.width, u.fr.height);
    app.addUploadItem('d.png', null, d.fr.rgba, d.fr.width, d.fr.height);
    assert.equal(app.camera.faces.U, null);
    assert.equal(app.camera.faces.D, null);
    assert.equal(app.acceptAllUploads(), 2);
    assert.equal(app.camera.uploads.length, 0);
    assert.deepEqual(app.camera.faces.U.colors, flat('U'));
    assert.deepEqual(app.camera.faces.D.colors, flat('D'));
    assert.equal(app.camera.faces.U.source, 'upload');
    assert.equal(app.camera.faces.D.source, 'upload');
    // drop
    app.addUploadItem('tmp.png', null, u.fr.rgba, u.fr.width, u.fr.height);
    assert.equal(app.camera.uploads.length, 1);
    assert.equal(app.dropUploadItem(0), true);
    assert.equal(app.camera.uploads.length, 0);
    assert.equal(app.el.cameraUploads.classList.contains('hidden'), true);
    assert.equal(app.acceptAllUploads(), 0, 'nothing pending');
  }

  // 6) adopt-all keeps photos whose centre could not be identified
  {
    const app = makeApp();
    app.openCamera();
    const purple = [150, 0, 150];
    const bad = CubeCamera.syntheticFrame([purple, purple, purple, purple, purple, purple, purple, purple, purple], { light0: 1, light1: 1 });
    const r = photoFor('R');
    app.addUploadItem('bad.png', null, bad.rgba, bad.width, bad.height);
    app.addUploadItem('r.png', null, r.fr.rgba, r.fr.width, r.fr.height);
    assert.equal(app.acceptAllUploads(), 1, 'only the photo with a detected face is adopted');
    assert.equal(app.camera.uploads.length, 1, 'unidentified photo stays pending');
    assert.ok(app.camera.uploads[0].name === 'bad.png');
    assert.ok(/仍有 1 张/.test(app.camera.status), app.camera.status);
    assert.equal(app.camera.faces.R.ok, true);
  }

  // 7) reset clears pending uploads too
  {
    const app = makeApp();
    app.openCamera();
    const u = photoFor('U');
    app.addUploadItem('u.png', null, u.fr.rgba, u.fr.width, u.fr.height);
    assert.equal(app.camera.uploads.length, 1);
    app.resetCameraFaces();
    assert.equal(app.camera.uploads.length, 0);
    assert.equal(app.el.cameraUploads.classList.contains('hidden'), true);
  }
});

test('camera UI: upload list click delegation dispatches rotate / face / accept / drop', () => {
  const app = makeApp();
  app.openCamera();
  const rng = RandomState.mulberry32(55);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  const fl = cube.getFacelets();
  const photo = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
  const fr = CubeCamera.syntheticFrame(photo, { seed: 3 });
  app.addUploadItem('f.png', null, fr.rgba, fr.width, fr.height);
  const mkNode = (attrs, parent) => ({
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    parentNode: parent || app.el.cameraUploadList
  });
  // click on a child <span> inside the rotate button
  const span = { getAttribute: () => null, parentNode: mkNode({ 'data-upload-rot': '0' }) };
  app.onUploadListClick({ target: span, preventDefault() {} });
  assert.equal(app.camera.uploads[0].rotation, 1, 'rotate delegated from nested child');
  // face chip
  app.onUploadListClick({ target: mkNode({ 'data-upload-face': 'F', 'data-upload-item': '0' }), preventDefault() {} });
  assert.equal(app.camera.uploads[0].face, 'F');
  // accept
  app.onUploadListClick({ target: mkNode({ 'data-upload-accept': '0' }), preventDefault() {} });
  assert.equal(app.camera.uploads.length, 0);
  assert.ok(app.camera.faces.F, 'face stored after delegated accept');
  // drop
  app.addUploadItem('f2.png', null, fr.rgba, fr.width, fr.height);
  app.onUploadListClick({ target: mkNode({ 'data-upload-drop': '0' }), preventDefault() {} });
  assert.equal(app.camera.uploads.length, 0);
  // clicks on the list background are ignored
  app.addUploadItem('f3.png', null, fr.rgba, fr.width, fr.height);
  app.onUploadListClick({ target: app.el.cameraUploadList, preventDefault() {} });
  assert.equal(app.camera.uploads.length, 1);
});

test('camera UI: captureFace() grabs a video frame, scales it and scans it into the face slot', () => {
  const rng = RandomState.mulberry32(31337);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  const fl = cube.getFacelets();
  const flat = (face) => fl[face][0].concat(fl[face][1], fl[face][2]);

  const runCapture = (reqW, reqH, setup) => {
    const app = makeApp();
    app.openCamera();
    app.selectCameraFace('F');
    const photo = CubeCamera.modelToPhotoGrid('F', fl.F, CubeCamera.GUIDE_UP.F);
    const fr = CubeCamera.syntheticFrame(photo, { width: reqW, height: reqH, seed: 17, noise: 3 });
    const video = Object.assign(makeVideo(), { videoWidth: reqW, videoHeight: reqH, _frame: { rgba: fr.rgba, width: fr.width, height: fr.height } });
    app.el.cameraVideo = video;
    app.camera.stream = makeStream();
    if (setup) setup(app, video);
    const savedDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', { value: makeFakeCanvasDocument(), configurable: true, writable: true });
    try {
      return { app, video, result: app.captureFace(), fr };
    } finally {
      if (savedDoc) Object.defineProperty(globalThis, 'document', savedDoc);
      else delete globalThis.document;
      src_throw = false;
    }
  };

  // 240x180 video: canvas is 1:1 (max side <= 360)
  {
    const { app, result } = runCapture(240, 180);
    assert.equal(result, true, app.camera.status);
    const e = app.camera.faces.F;
    assert.ok(e, 'F face scanned from the captured frame');
    assert.equal(e.ok, true, e.warnings.join('|'));
    assert.equal(e.source, 'camera');
    assert.deepEqual(e.colors, flat('F'), 'model-order facelets equal the cube truth');
    assert.equal(app.camera.activeFace, 'B', 'auto-advances to the next uncaptured face');
    assert.equal(app.camera.status.indexOf('F 面已采集'), 0, app.camera.status);
  }
  // 1280x720 video: canvas is downscaled to 360x203 and still scans cleanly
  {
    const { app, result } = runCapture(1280, 720);
    assert.equal(result, true, app.camera.status);
    assert.equal(app.camera.faces.F.ok, true, app.camera.faces.F.warnings.join('|'));
    assert.deepEqual(app.camera.faces.F.colors, flat('F'));
  }
  // video not ready -> explicit message, nothing scanned
  {
    const app = makeApp();
    app.openCamera();
    app.el.cameraVideo = Object.assign(makeVideo(), { videoWidth: 0, videoHeight: 0 });
    app.camera.stream = makeStream();
    assert.equal(app.captureFace(), false);
    assert.ok(/尚未就绪/.test(app.camera.status), app.camera.status);
    assert.equal(app.camera.faces.U, null);
  }
  // tainted canvas (getImageData throws) -> handled with a clear message
  {
    const { app, result } = runCapture(240, 180, () => { src_throw = true; });
    assert.equal(result, false);
    assert.ok(/无法读取视频像素/.test(app.camera.status), app.camera.status);
    assert.equal(app.camera.faces.F, null);
  }
});

test('camera UI: resolution changes re-align the guide box; camera switching stops the old stream and handles failures', async () => {
  // 1) loadedmetadata resolution change updates the guide box (bound once)
  {
    const app = makeApp();
    const video = Object.assign(mockEl(), makeVideo(), { videoWidth: 640, videoHeight: 480 });
    app.el.cameraVideo = video;
    const md = { getUserMedia: () => Promise.resolve(makeStream()) };
    await withNavigator({ mediaDevices: md }, async () => { app.openCamera(); await flush(); });
    const box = app.el.cameraGuideBox;
    const w43 = parseFloat(box.style.width), h43 = parseFloat(box.style.height);
    assert.ok(Math.abs(w43 - 46.5) < 0.2 && Math.abs(h43 - 62) < 0.2,
      '4:3 stream -> 62% of the stage height square: ' + w43 + ' x ' + h43);
    assert.equal((video._handlers.loadedmetadata || []).length, 1, 'one metadata listener bound');
    // stream resolution changes to 1280x720 -> metadata event re-aligns the box
    video.videoWidth = 1280; video.videoHeight = 720;
    video.fire('loadedmetadata');
    const w169 = parseFloat(box.style.width);
    assert.ok(Math.abs(w169 - 34.88) < 0.2, '16:9 stream -> 34.88% wide square: ' + w169);
    assert.ok(Math.abs(parseFloat(box.style.height) - 46.5) < 0.3, '16:9 stream -> 46.5% tall square');
    // portrait 720x1280
    video.videoWidth = 720; video.videoHeight = 1280;
    video.fire('loadedmetadata');
    assert.ok(parseFloat(box.style.width) < parseFloat(box.style.height), 'portrait box stays square in pixels');
    app.closeCamera();
  }
  // 2) facing switch: environment -> user, status names the camera and notes
  //    that the preview is not mirrored; old stream tracks are stopped first.
  {
    const app = makeApp();
    const video = Object.assign(mockEl(), makeVideo());
    app.el.cameraVideo = video;
    const calls = [];
    const streams = [];
    const md = {
      getUserMedia(c) {
        const s = makeStream();
        calls.push({ facing: c.video && c.video.facingMode ? c.video.facingMode.ideal : null, stream: s, prevStopped: streams.length ? streams[streams.length - 1].track.stopped : null });
        streams.push(s);
        return Promise.resolve(s);
      }
    };
    await withNavigator({ mediaDevices: md }, async () => {
      app.openCamera();
      await flush();
      assert.ok(/后置/.test(app.camera.status), 'rear camera status: ' + app.camera.status);
      app.switchCamera();
      await flush();
      assert.ok(/前置/.test(app.camera.status), 'front camera status: ' + app.camera.status);
      assert.ok(/未镜像/.test(app.camera.status), 'front preview is not mirrored: ' + app.camera.status);
    });
    assert.deepEqual(calls.map((c) => c.facing), ['environment', 'user'], 'facingMode requested per switch');
    assert.equal(calls[1].prevStopped, true, 'previous stream stopped before requesting the new one');
    assert.equal(app.camera.stream, streams[1]);
    assert.equal(app.camera.facing, 'user');
    app.closeCamera();
    assert.equal(streams[1].track.stopped, true, 'close stops the active stream');
    assert.equal(video.srcObject, null);
  }
  // 3) switching when the new camera fails: no leaked stream, shot disabled,
  //    explicit error message (old stream already stopped).
  {
    const app = makeApp();
    const video = Object.assign(mockEl(), makeVideo());
    app.el.cameraVideo = video;
    let first = null, n = 0;
    const md = {
      getUserMedia() {
        n++;
        if (n === 1) { first = makeStream(); return Promise.resolve(first); }
        return Promise.reject({ name: 'NotReadableError' });
      }
    };
    await withNavigator({ mediaDevices: md }, async () => {
      app.openCamera();
      await flush();
      assert.equal(app.el.btnCameraShot.disabled, false);
      app.switchCamera();
      await flush();
      assert.equal(app.camera.stream, null, 'no stale stream after a failed switch');
      assert.equal(app.el.btnCameraShot.disabled, true, 'shot disabled without a stream');
      assert.ok(/占用/.test(app.camera.status), app.camera.status);
      assert.equal(first.track.stopped, true, 'old stream was stopped');
      assert.equal(video.srcObject, null);
    });
  }
  // 4) re-opening the camera does not leak the previous stream; closing does
  //    not touch the cube state.
  {
    const app = makeApp();
    app.cube.applySequence(RandomState.scramble({ rng: RandomState.mulberry32(5) }).moves);
    const before = JSON.stringify(app.cube.getFacelets());
    const video = Object.assign(mockEl(), makeVideo());
    app.el.cameraVideo = video;
    const streams = [];
    const md = { getUserMedia() { const s = makeStream(); streams.push(s); return Promise.resolve(s); } };
    await withNavigator({ mediaDevices: md }, async () => {
      app.openCamera();
      await flush();
      app.openCamera(); // called again while open with an active stream
      await flush();
    });
    assert.equal(streams.length, 2);
    assert.equal(streams[0].track.stopped, true, 'first stream stopped when re-opening');
    assert.equal(app.camera.stream, streams[1]);
    app.closeCamera();
    assert.equal(streams[1].track.stopped, true);
    assert.equal(app.camera.stream, null);
    assert.equal(JSON.stringify(app.cube.getFacelets()), before, 'closing the camera never mutates the cube');
  }
});

test('camera UI: upload re-scans with the latest U white balance and is order-independent (P1)', () => {
  const rng = RandomState.mulberry32(20261233);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  const fl = cube.getFacelets();
  const truth = {};
  for (const f of CubeCamera.FACE_ORDER) truth[f] = fl[f][0].concat(fl[f][1], fl[f][2]);
  const expectedState = CubeCamera.faceletString(fl);
  // Distinct warm/cool casts per photo, including opposite directions between
  // U and other faces: applying U's white balance blindly would corrupt them.
  const casts = {
    U: [1.30, 1.0, 0.78], D: [0.82, 1.0, 1.20], F: [1.35, 1.0, 0.70],
    B: [0.90, 1.0, 1.10], L: [1.15, 1.0, 0.86], R: [0.92, 1.0, 1.08]
  };
  const frames = {};
  for (let i = 0; i < CubeCamera.FACE_ORDER.length; i++) {
    const f = CubeCamera.FACE_ORDER[i];
    const photo = CubeCamera.modelToPhotoGrid(f, fl[f], CubeCamera.GUIDE_UP[f]);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 221 + i, light0: 0.72, light1: 1.0, cast: casts[f], noise: 3 });
    frames[f] = { photo, fr };
  }
  const addAll = (app, order) => {
    const items = {};
    for (const f of order) {
      const fr = frames[f].fr;
      items[f] = app.addUploadItem(f.toLowerCase() + '.png', null, fr.rgba, fr.width, fr.height);
    }
    return items;
  };

  // A) out-of-order import; adopt U first (sets WB), then adopt the rest.
  {
    const app = makeApp();
    app.openCamera();
    const items = addAll(app, ['F', 'R', 'U', 'B', 'L', 'D']);
    assert.equal(app.camera.whiteBalance, null, 'no white balance before U is adopted');
    for (const f of CubeCamera.FACE_ORDER) {
      assert.equal(items[f].detectedFace, f, f + ': face detected from centre');
      assert.equal(items[f].face, f, f + ': suggested face');
    }
    const before = {};
    for (const f of CubeCamera.FACE_ORDER) before[f] = items[f].result;
    // Poison one cached pending result: adopting U must re-analyse all pending
    // photos from their raw frames instead of keeping the import-time cache.
    items.D.result.colors = new Array(9).fill(null);
    items.D.result.ok = false;
    items.D.result.status = 'fail';
    const uIdx = app.camera.uploads.indexOf(items.U);
    assert.equal(app.acceptUploadItem(uIdx), true);
    assert.ok(Array.isArray(app.camera.whiteBalance) && app.camera.whiteBalance.length === 3, 'U adoption updates white balance');
    assert.deepEqual(app.camera.faces.U.colors, truth.U);
    for (const f of ['F', 'R', 'B', 'L', 'D']) {
      assert.notStrictEqual(items[f].result, before[f], f + ': pending photo re-analysed after U adoption');
      assert.deepEqual(items[f].result.colors, truth[f], f + ': pending result matches truth after U adoption');
    }
    assert.equal(items.D.result.status, 'ok', 'poisoned stale cache repaired by re-analysis');
    for (const f of ['D', 'L', 'R', 'F', 'B']) {
      const idx = app.camera.uploads.indexOf(items[f]);
      assert.equal(app.acceptUploadItem(idx), true, f + ': adopted');
      assert.deepEqual(app.camera.faces[f].colors, truth[f], f + ': adopted face matches truth');
    }
    assert.equal(app.camera.uploads.length, 0);
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), expectedState, 'A: reconstructed cube matches truth');
    assert.deepEqual(app.cube.getFacelets(), fl);
  }

  // B) reverse adoption order (U last): previously adopted upload faces must
  //    be resynchronised from their raw frames once U sets the white balance.
  {
    const app = makeApp();
    app.openCamera();
    const items = addAll(app, ['D', 'L', 'R', 'F', 'B', 'U']);
    const entriesBefore = {};
    for (const f of ['D', 'L', 'R', 'F', 'B']) {
      const idx = app.camera.uploads.indexOf(items[f]);
      assert.equal(app.acceptUploadItem(idx), true);
      assert.equal(app.camera.whiteBalance, null, f + ': no WB before U');
      assert.deepEqual(app.camera.faces[f].colors, truth[f]);
      entriesBefore[f] = app.camera.faces[f];
    }
    app.camera.faces.D.colors = new Array(9).fill(null);
    app.camera.faces.D.ok = false;
    app.camera.faces.D.status = 'fail';
    const uIdx = app.camera.uploads.indexOf(items.U);
    assert.equal(app.acceptUploadItem(uIdx), true);
    assert.ok(Array.isArray(app.camera.whiteBalance) && app.camera.whiteBalance.length === 3, 'U last still sets white balance');
    for (const f of ['D', 'L', 'R', 'F', 'B']) {
      assert.notStrictEqual(app.camera.faces[f], entriesBefore[f], f + ': adopted upload face resynced after U WB');
      assert.equal(app.camera.faces[f].source, 'upload');
      assert.deepEqual(app.camera.faces[f].colors, truth[f], f + ': resynced face matches truth');
    }
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), expectedState, 'B: same correct state as order A');
  }

  // C) bulk adopt in another shuffled order (U in the middle) yields the same state.
  {
    const app = makeApp();
    app.openCamera();
    addAll(app, ['B', 'U', 'R', 'D', 'L', 'F']);
    assert.equal(app.acceptAllUploads(), 6);
    assert.equal(app.camera.uploads.length, 0);
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), expectedState, 'C: bulk adopt matches truth');
  }
});

test('camera UI: duplicate / already-collected faces are never silently overwritten by uploads (P2)', () => {
  const rng = RandomState.mulberry32(20261234);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  const fl = cube.getFacelets();
  const frames = {};
  for (const f of ['F', 'R', 'D']) {
    const photo = CubeCamera.modelToPhotoGrid(f, fl[f], CubeCamera.GUIDE_UP[f]);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 331 + f.charCodeAt(0), light0: 0.78, light1: 1.05, noise: 2 });
    frames[f] = { fr, truth: fl[f][0].concat(fl[f][1], fl[f][2]) };
  }

  // 1) Batch with two photos for the same empty face: batch adopts neither;
  //    a single explicit adopt works; a second adopt into the now-occupied
  //    slot requires a second confirming click.
  {
    const app = makeApp();
    app.openCamera();
    const frF = frames.F.fr;
    const f1 = app.addUploadItem('f1.png', null, frF.rgba, frF.width, frF.height);
    const f2 = app.addUploadItem('f2.png', null, frF.rgba, frF.width, frF.height);
    assert.equal(f1.face, 'F');
    assert.equal(f2.face, 'F');
    assert.equal(app.acceptAllUploads(), 0, 'duplicate batch face not auto-adopted');
    assert.equal(app.camera.faces.F, null, 'no face slot written');
    assert.equal(app.camera.uploads.length, 2, 'both photos stay pending');
    assert.ok(app.camera.errors.some((x) => /F 面/.test(x) && /本批次有 2 张/.test(x) && /不会覆盖/.test(x)),
      app.camera.errors.join('|'));
    assert.ok(/重复|跳过/.test(app.camera.status), app.camera.status);
    assert.ok(/批量采用会跳过/.test(app.el.cameraUploadList.innerHTML), 'UI warns about duplicate face in batch');
    assert.equal(app.acceptUploadItem(0), true, 'single adopt into an empty slot needs no extra confirmation');
    assert.deepEqual(app.camera.faces.F.colors, frames.F.truth);
    assert.equal(app.camera.uploads.length, 1);
    const snapshot = JSON.stringify(app.camera.faces.F);
    const pending = app.camera.uploads[0];
    assert.equal(app.acceptUploadItem(0), false, 'occupied slot requires explicit replacement confirmation');
    assert.equal(JSON.stringify(app.camera.faces.F), snapshot, 'face slot unchanged on first occupied click');
    assert.equal(app.camera.uploads.length, 1, 'photo remains pending');
    assert.equal(pending.confirmReplace, true);
    assert.ok(app.camera.errors.some((x) => /F 面/.test(x) && /已有采集结果/.test(x) && /再次点击/.test(x)),
      app.camera.errors.join('|'));
    assert.ok(/已有采集结果/.test(app.el.cameraUploadList.innerHTML), 'UI warns occupied slot');
    assert.equal(app.acceptUploadItem(0), true, 'second explicit click replaces');
    assert.equal(app.camera.uploads.length, 0);
    assert.deepEqual(app.camera.faces.F.colors, frames.F.truth);
    assert.ok(/替换/.test(app.camera.status), app.camera.status);
  }

  // 2) Already-collected F + two new F photos + one D photo: bulk adopts only
  //    D; existing F is untouched; both new F photos stay pending with both
  //    duplicate-batch and already-collected reasons shown.
  {
    const app = makeApp();
    app.openCamera();
    const frF = frames.F.fr;
    const frD = frames.D.fr;
    app.addUploadItem('pre-f.png', null, frF.rgba, frF.width, frF.height);
    assert.equal(app.acceptUploadItem(0), true);
    const preEntry = app.camera.faces.F;
    const preJson = JSON.stringify(preEntry);
    const nf1 = app.addUploadItem('new-f1.png', null, frF.rgba, frF.width, frF.height);
    const nf2 = app.addUploadItem('new-f2.png', null, frF.rgba, frF.width, frF.height);
    app.addUploadItem('d.png', null, frD.rgba, frD.width, frD.height);
    assert.equal(app.acceptAllUploads(), 1, 'only the unambiguous D photo is adopted');
    assert.equal(app.camera.faces.F, preEntry, 'collected F entry not replaced');
    assert.equal(JSON.stringify(app.camera.faces.F), preJson, 'collected F content unchanged');
    assert.deepEqual(app.camera.faces.D.colors, frames.D.truth);
    assert.equal(app.camera.uploads.length, 2, 'both conflicting F photos stay pending');
    assert.ok(app.camera.uploads.includes(nf1) && app.camera.uploads.includes(nf2));
    assert.ok(app.camera.errors.some((x) => /F 面/.test(x) && /本批次有 2 张/.test(x) && /已有采集结果/.test(x)),
      app.camera.errors.join('|'));
    assert.ok(/已跳过/.test(app.camera.status), app.camera.status);
  }

  // 3) Already-collected F + a single new F photo: bulk refuses to overwrite.
  {
    const app = makeApp();
    app.openCamera();
    const frF = frames.F.fr;
    app.addUploadItem('pre-f.png', null, frF.rgba, frF.width, frF.height);
    assert.equal(app.acceptUploadItem(0), true);
    const preEntry = app.camera.faces.F;
    const preJson = JSON.stringify(preEntry);
    app.addUploadItem('new-f.png', null, frF.rgba, frF.width, frF.height);
    assert.equal(app.acceptAllUploads(), 0, 'occupied face is not overwritten by bulk adopt');
    assert.equal(app.camera.faces.F, preEntry);
    assert.equal(JSON.stringify(app.camera.faces.F), preJson);
    assert.equal(app.camera.uploads.length, 1);
    assert.ok(app.camera.errors.some((x) => /F 面：已有采集结果/.test(x) && /不会覆盖/.test(x)),
      app.camera.errors.join('|'));
    assert.ok(/已有采集结果/.test(app.el.cameraUploadList.innerHTML), 'UI warns about occupied face');
  }
});
