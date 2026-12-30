'use strict';
// Issue #5: Front/Up centre-colour scheme UI/state.
//   * Front/Up must be different adjacent centres; invalid/opposite pairs are
//     rejected without touching existing data.
//   * the UI shows the derived six-slot <-> centre-colour mapping with colour
//     swatches; scan grids always render the centre cell filled and fixed.
//   * the fixed centre cannot be cycled/edited as an ordinary sticker, does
//     not participate in confidence/uncertainty statistics, and recovers an
//     unreadable (e.g. glare/purple) visual centre.
//   * changing Front/Up with scan data present warns first and only resets
//     the stale data on explicit confirmation (never silently remaps).
//   * all six faces scanned under non-default schemes (synthetic frames)
//     reconstruct the exact Cubie state and solve with 1-look CFOP.
// All frames are synthetic; no real camera is involved.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeApp } = require('../src/app.js');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const { RandomState } = require('../src/scramble.js');

const FACE_ORDER = CubeCamera.FACE_ORDER;

function mockEl() {
  const set = new Set();
  return {
    textContent: '', innerHTML: '', disabled: false, hidden: false, style: {}, value: '',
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
    'cameraWarnings', 'cameraErrors', 'btnCameraShot', 'cameraSchemeFront', 'cameraSchemeUp',
    'btnCameraSchemeApply', 'cameraSchemeInfo', 'toast',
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
    scheme: { front: 'F', up: 'U' }, schemeConfirm: null,
    whiteBalance: null, status: '', errors: [], source: null
  };
  app.toast = function (m) { app.lastToast = m; };
  app.updateHUD = function () {};
  return app;
}

function randomFacelets(seed) {
  const rng = RandomState.mulberry32(seed);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  return cube.getFacelets();
}
const flat = (fl, face) => fl[face][0].concat(fl[face][1], fl[face][2]);

function captureFace(app, fl, token, seed) {
  const guideUp = app.cameraGuideUp(token);
  const photo = CubeCamera.modelToPhotoGrid(token, fl[token], guideUp);
  const fr = CubeCamera.syntheticFrame(photo, { seed: seed || 21, noise: 3, light0: 0.8, light1: 1.04 });
  assert.equal(app.applyCapturedFrame(token, fr.rgba, fr.width, fr.height, 'camera', { detect: false }), true);
  return { photo, fr, entry: app.camera.faces[token] };
}

test('camera scheme UI: Front/Up validation, mapping display and scheme switching protect existing data', () => {
  const app = makeApp();
  // 1) default scheme = legacy WCA white-top/green-front orientation
  let st = app.cameraSchemeState();
  assert.equal(st.front, 'F');
  assert.equal(st.up, 'U');
  assert.deepEqual(st.centers, { U: 'U', D: 'D', F: 'F', B: 'B', L: 'L', R: 'R' });
  assert.deepEqual(st.order, ['U', 'D', 'F', 'B', 'L', 'R']);
  for (const f of FACE_ORDER) {
    assert.equal(app.cameraGuideText(f), CubeCamera.GUIDE_TEXT[f], f + ': default guide text matches legacy GUIDE_TEXT');
  }
  app.openCamera();
  assert.ok(/标准配色/.test(app.el.cameraSchemeInfo.innerHTML), 'scheme info rendered');
  for (const f of FACE_ORDER) {
    assert.ok(app.el.cameraSchemeInfo.innerHTML.includes(CubeCamera.COLOR_HEX[f]), f + ': colour swatch');
  }
  assert.equal(app.el.cameraSchemeFront.value, 'F');
  assert.equal(app.el.cameraSchemeUp.value, 'U');

  // 2) invalid Front/Up pairs are rejected and leave the scheme untouched
  assert.equal(app.setCameraScheme('U', 'D'), false, 'opposite centres rejected');
  assert.ok(app.camera.errors.some((x) => /配色方案无效/.test(x)), app.camera.errors.join('|'));
  assert.equal(app.camera.scheme.front, 'F');
  assert.equal(app.camera.scheme.up, 'U');
  assert.equal(app.setCameraScheme('F', 'F'), false, 'same colour rejected');
  assert.equal(app.setCameraScheme('X', 'U'), false, 'unknown colour rejected');
  assert.equal(app.camera.scheme.front, 'F');

  // 3) apply Front=red / Up=white: derived mapping + guide + chips + fixed centre
  assert.equal(app.setCameraScheme('R', 'U'), true);
  st = app.cameraSchemeState();
  assert.deepEqual(st.centers, { U: 'U', D: 'D', F: 'R', B: 'L', L: 'F', R: 'B' });
  assert.deepEqual(st.order, ['U', 'D', 'R', 'L', 'F', 'B']);
  assert.equal(app.camera.activeFace, 'U');
  const info = app.el.cameraSchemeInfo.innerHTML;
  assert.ok(/前 F/.test(info) && /R 红/.test(info), 'slot F maps to red: ' + info);
  assert.ok(/右 R/.test(info) && /B 蓝/.test(info), 'slot R maps to blue');
  const chips = app.el.cameraFaces.innerHTML;
  assert.ok(chips.includes('data-cam-face="R"') && chips.includes('前 R 红'), 'chip for red face: ' + chips);
  assert.ok(chips.includes('data-cam-face="F"') && chips.includes('左 F 绿'), 'chip for green face');
  // guide infers the scheme orientation: U face is scanned with red on top
  assert.ok(/红色（R）朝上/.test(app.cameraGuideText('U')), app.cameraGuideText('U'));
  assert.ok(/白色（U）朝上/.test(app.cameraGuideText('R')), app.cameraGuideText('R'));
  assert.equal(app.cameraGuideUp('U'), 'R');
  assert.equal(app.cameraGuideUp('R'), 'U');

  // 4) the centre cell is rendered filled + fixed even before any scan and
  //    cannot be cycled/edited
  app.selectCameraFace('R');
  let grid = app.el.cameraGrid.innerHTML;
  assert.ok(/class="cam-cell centre fixed"[^>]*data-cam-cell="4"/.test(grid), 'centre rendered fixed: ' + grid.slice(0, 220));
  assert.ok(grid.includes('background:' + CubeCamera.COLOR_HEX.R), 'centre shows the scheme colour');
  assert.equal(app.cameraCellClick(4), false, 'clicking fixed centre does nothing');
  assert.equal(app.camera.faces.R, null, 'centre click does not create a blank grid');

  // 5) switching with scan data present: first attempt warns, no silent remap;
  //    second attempt with the same pair resets stale data and applies.
  app.resetCameraFaces();
  assert.equal(app.loadCameraDemo(), true, 'demo loads under the current scheme');
  for (const f of FACE_ORDER) assert.ok(app.camera.faces[f], f + ' scanned');
  const snapshot = JSON.stringify(app.camera.faces);
  assert.equal(app.setCameraScheme('U', 'F'), false, 'switch with data needs explicit confirmation');
  assert.ok(app.camera.errors.some((x) => /已有扫描数据/.test(x) && /清空/.test(x)), app.camera.errors.join('|'));
  assert.equal(app.camera.scheme.front, 'R');
  assert.equal(app.camera.scheme.up, 'U');
  assert.equal(JSON.stringify(app.camera.faces), snapshot, 'existing faces untouched on first confirm attempt');
  assert.ok(/待确认重置/.test(app.el.cameraSchemeInfo.innerHTML), 'pending reset shown');
  // changing the selection invalidates the pending confirmation
  assert.equal(app.setCameraScheme('D', 'R'), false);
  assert.equal(app.camera.scheme.front, 'R');
  assert.equal(app.camera.scheme.up, 'U');
  // confirmation with the same pair resets and applies
  assert.equal(app.setCameraScheme('D', 'R'), true);
  assert.equal(app.camera.scheme.front, 'D');
  assert.equal(app.camera.scheme.up, 'R');
  for (const f of FACE_ORDER) assert.equal(app.camera.faces[f], null, f + ' cleared after scheme switch');
  assert.equal(app.camera.uploads.length, 0);
  assert.equal(app.camera.whiteBalance, null);
  assert.ok(/已重置/.test(app.camera.status), app.camera.status);
  // reset keeps the chosen scheme
  app.resetCameraFaces();
  assert.equal(app.camera.scheme.front, 'D');
  assert.equal(app.camera.scheme.up, 'R');

  // 6) applyCameraSchemeFromUI reads the selects
  app.el.cameraSchemeFront.value = 'F';
  app.el.cameraSchemeUp.value = 'U';
  assert.equal(app.applyCameraSchemeFromUI(), true);
  assert.equal(app.camera.scheme.front, 'F');
  assert.equal(app.camera.scheme.up, 'U');
});

test('camera scheme UI: all six faces scanned under non-default Front/Up schemes reconstruct and solve', () => {
  const pairs = [['R', 'U'], ['U', 'F'], ['D', 'R']];
  pairs.forEach(([front, up], pi) => {
    const fl = randomFacelets(9100 + pi);
    const app = makeApp();
    assert.equal(app.setCameraScheme(front, up), true, front + '/' + up + ' scheme applied');
    const st = app.cameraSchemeState();
    for (let i = 0; i < st.order.length; i++) {
      const token = st.order[i];
      // Unreadable visual centre (purple) on one face of each scheme: the
      // fixed scheme centre must recover it without any confidence penalty.
      let tokens = null;
      const guideUp = app.cameraGuideUp(token);
      const photo = CubeCamera.modelToPhotoGrid(token, fl[token], guideUp);
      let fr;
      if (i === 2) {
        tokens = photo.slice();
        tokens[4] = [150, 0, 150];
        fr = CubeCamera.syntheticFrame(tokens, { seed: 3 + i, noise: 1, light0: 0.9, light1: 1.0 });
      } else {
        fr = CubeCamera.syntheticFrame(photo, { seed: 3 + i, noise: 1, light0: 0.9, light1: 1.0 });
      }
      assert.equal(app.applyCapturedFrame(token, fr.rgba, fr.width, fr.height, 'camera', { detect: false }), true);
      const e = app.camera.faces[token];
      assert.equal(e.ok, true, front + '/' + up + ' ' + token + ': ' + JSON.stringify(e.warnings));
      assert.equal(e.status, 'ok');
      assert.equal(e.centerFixed, true, token + ': fixed centre');
      assert.deepEqual(e.colors, flat(fl, token), token + ': exact facelets');
      assert.equal(e.colors[4], token);
      assert.equal(e.confidences[4], 1, 'fixed centre confidence = 1');
      assert.equal(e.uncertain[4], false, 'fixed centre never uncertain');
      assert.ok(e.lowConfidence.indexOf(4) < 0, 'fixed centre not in lowConfidence');
      if (i === 0) assert.equal(app.camera.activeFace, st.order[1], 'auto-advances in scheme slot order');
      // the grid shows the fixed centre with its scheme colour
      app.selectCameraFace(token);
      const grid = app.el.cameraGrid.innerHTML;
      assert.ok(/class="cam-cell centre fixed"[^>]*data-cam-cell="4"/.test(grid), token + ': grid centre fixed');
    }
    assert.equal(app.assembleCameraCube(), true, front + '/' + up + ' assemble: ' + app.camera.errors.join(' | '));
    assert.equal(app.mode, 'manual');
    const got = app.cube.getFacelets();
    for (const f of FACE_ORDER) assert.deepEqual(got[f], fl[f], front + '/' + up + ' reconstructed ' + f + ' face');
    const res = CubeSolverCFOP.solve(app.cube.toState());
    assert.equal(res.ok, true, front + '/' + up + ' CFOP solves');
    assert.equal(res.llPath, '1look', '1-look OLL/PLL contract holds');
    const solved = app.cube.clone();
    solved.applySequence(res.moves);
    assert.equal(solved.isSolved(), true);
  });
});

test('camera scheme UI: a clearly different visual centre flags the wrong face instead of auto-passing', () => {
  const app = makeApp();
  const fl = randomFacelets(5150);
  // Show the green (F) face while the UI is capturing the U face.
  const photo = CubeCamera.modelToPhotoGrid('F', fl.F, app.cameraGuideUp('F'));
  const fr = CubeCamera.syntheticFrame(photo, { seed: 5, noise: 3 });
  app.selectCameraFace('U');
  assert.equal(app.applyCapturedFrame('U', fr.rgba, fr.width, fr.height, 'camera', { detect: false }), true);
  const e = app.camera.faces.U;
  assert.equal(e.ok, false, 'wrong face is not auto-accepted');
  assert.equal(e.status, 'fail');
  assert.equal(e.centerOk, false, 'visual centre mismatch flagged');
  assert.equal(e.centerMismatch, true);
  assert.equal(e.colors[4], 'U', 'centre cell still fixed to the scheme colour');
  assert.equal(e.centerFixed, true);
  assert.equal(e.confidences[4], 1, 'centre confidence unaffected');
  assert.ok(e.warnings.some((w) => /中心块/.test(w) && /配色方案/.test(w)), e.warnings.join('|'));
  assert.equal(app.camera.activeFace, 'U', 'stays on the failed face');
  assert.ok(/未通过自动校验/.test(app.camera.status), app.camera.status);
  // Showing the correct face then succeeds and auto-advances.
  const rightPhoto = CubeCamera.modelToPhotoGrid('U', fl.U, app.cameraGuideUp('U'));
  const rightFr = CubeCamera.syntheticFrame(rightPhoto, { seed: 6, noise: 3 });
  assert.equal(app.applyCapturedFrame('U', rightFr.rgba, rightFr.width, rightFr.height, 'camera', { detect: false }), true);
  const e2 = app.camera.faces.U;
  assert.equal(e2.ok, true, e2.warnings.join('|'));
  assert.equal(e2.centerOk, true);
  assert.deepEqual(e2.colors, flat(fl, 'U'));
});

test('camera scheme UI: manual face edit locks the fixed centre and completes once the other 8 cells are set', () => {
  const app = makeApp();
  app.setCameraScheme('R', 'U');
  app.selectCameraFace('R'); // token R (shown in the '前 F' slot under Front=R/Up=U)
  assert.equal(app.camera.faces.R, null);
  assert.equal(app.cameraCellClick(4), false, 'fixed centre click is a no-op before the grid exists');
  assert.equal(app.camera.faces.R, null, 'no blank grid created by a centre click');
  assert.equal(app.cameraCellClick(0), 'U', 'non-centre cell cycles from empty to U');
  const e = app.camera.faces.R;
  assert.ok(e, 'blank grid created by a non-centre edit');
  assert.equal(e.centerFixed, true);
  assert.equal(e.colors[4], 'R', 'centre fixed to the face token');
  assert.equal(e.photoColors[4], 'R');
  assert.equal(e.centerOk, true);
  assert.equal(app.cameraCellClick(4), false, 'fixed centre cannot be recoloured');
  assert.equal(e.colors[4], 'R', 'centre unchanged');
  assert.equal(e.photoColors[4], 'R');
  // fill the remaining 7 non-centre cells -> completes and passes
  for (const idx of [1, 2, 3, 5, 6, 7, 8]) {
    while (!e.photoColors[idx]) app.cameraCellClick(idx);
  }
  assert.equal(e.ok, true, 'complete manual grid with fixed matching centre is accepted');
  assert.equal(e.centerOk, true);
});

test('camera scheme UI: uploads use the scheme guide-up, keep visual centre mismatch checks and assemble', () => {
  const fl = randomFacelets(7300);
  const app = makeApp();
  assert.equal(app.setCameraScheme('U', 'F'), true); // Front=white / Up=green (rotated orientation)
  const st = app.cameraSchemeState();
  assert.deepEqual(st.centers, { U: 'F', D: 'B', F: 'U', B: 'D', L: 'R', R: 'L' });
  // Add six synthetic upload photos in a shuffled order.
  const order = ['R', 'U', 'F', 'D', 'L', 'B'];
  for (const token of order) {
    const guideUp = app.cameraGuideUp(token);
    const photo = CubeCamera.modelToPhotoGrid(token, fl[token], guideUp);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 33, noise: 2, light0: 0.85, light1: 1.05 });
    const item = app.addUploadItem(token + '.png', null, fr.rgba, fr.width, fr.height);
    assert.equal(item.detectedFace, token, token + ': centre detects the face');
    assert.equal(item.face, token);
    assert.equal(item.faceMismatch, false);
    assert.equal(item.result.status, 'ok', JSON.stringify(item.result.warnings));
    assert.deepEqual(item.result.colors, flat(fl, token), token + ': preview mapped with scheme guide-up');
  }
  assert.equal(app.acceptAllUploads(), 6);
  assert.equal(app.assembleCameraCube(), true, app.camera.errors.join(' | '));
  const got = app.cube.getFacelets();
  for (const f of FACE_ORDER) assert.deepEqual(got[f], fl[f], 'upload reconstructed ' + f + ' face');

  // A mismatching face re-assignment is still flagged (upload centre is visual).
  const app2 = makeApp();
  app2.setCameraScheme('R', 'U');
  const photoF = CubeCamera.modelToPhotoGrid('F', fl.F, app2.cameraGuideUp('F'));
  const frF = CubeCamera.syntheticFrame(photoF, { seed: 44, noise: 2 });
  const it = app2.addUploadItem('f.png', null, frF.rgba, frF.width, frF.height);
  assert.equal(it.face, 'F');
  assert.equal(app2.setUploadFace(0, 'R'), true);
  assert.equal(it.faceMismatch, true);
  assert.equal(it.result.centerOk, false);
  assert.equal(it.result.status, 'fail');
});
