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
    'cameraWarnings', 'cameraErrors', 'btnCameraShot', 'cameraVideo', 'cameraGuideBox', 'toast']) {
    app.el[id] = mockEl();
  }
  app.el.cameraModal.classList.add('hidden');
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
  return {
    srcObject: null, videoWidth: 320, videoHeight: 240, played: false, paused: false,
    play() { this.played = true; return Promise.resolve(); },
    pause() { this.paused = true; }
  };
}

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
  // the centre starts as the face colour (F) and cycles through the palette
  assert.equal(e2.colors[4], 'F');
  assert.equal(app.cameraCellClick(4), 'B', 'centre cycles F -> B');
  assert.equal(e2.centerOk, false, 'centre no longer matches the face');
  assert.equal(e2.colors[4], 'B', 'model centre updated');
  // cycle back to F: B -> L -> R -> null -> U -> D -> F
  for (let i = 0; i < 6; i++) app.cameraCellClick(4);
  assert.equal(e2.colors[4], 'F');
  assert.equal(e2.centerOk, true);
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

test('camera UI: low-confidence faces stop for confirmation and block assembly until confirmed (P1)', () => {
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
  //    assembly is blocked, grid flags the mapped photo cell, confirm -> ok.
  {
    const app = makeApp();
    app.openCamera();
    assert.equal(app.loadCameraDemo(), true);
    const u = app.camera.faces.U;
    const mi = CubeCamera.photoToModelIndex('U', CubeCamera.GUIDE_UP.U)[0]; // 2 (mirrored)
    assert.equal(mi, 2);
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
    const before = JSON.stringify(app.cube.getFacelets());
    assert.equal(app.assembleCameraCube(), false, 'unconfirmed face blocks assembly');
    assert.ok(app.camera.errors.some((x) => /尚未确认/.test(x) && /U 面/.test(x) && /置信度不足/.test(x)), app.camera.errors.join('|'));
    assert.equal(JSON.stringify(app.cube.getFacelets()), before, 'cube untouched');
    assert.equal(app.camera.open, true);
    // confirm -> accepted, and the (valid) demo state assembles
    assert.equal(app.confirmCameraFace(), true);
    assert.equal(u.ok, true);
    assert.equal(u.status, 'ok');
    assert.deepEqual(u.lowConfidence, []);
    assert.ok(/已确认|已采集并确认/.test(app.camera.status), app.camera.status);
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join(' | '));
    assert.equal(app.mode, 'manual');
    assert.equal(app.camera.open, false);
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
