'use strict';
// Issue #4 follow-up B: automatic in-plane orientation inference of one face
// while the other five faces are fixed.
//   * CubeCamera.resolveFaceRotation() tries 0/90/180/270 degrees clockwise
//     through the full assembleCube legality gate (colour counts, centres,
//     corner/edge identity + uniqueness, twist/flip sums, parity and Cubie
//     rebuild readback).  Unique legal -> selected; zero -> none; several ->
//     ambiguous (never pick one arbitrarily).
//   * CubeApp.cameraAutoRotateFace() adopts a unique rotation, rotates the
//     model/photo grids and confidence flags together, and reports zero /
//     ambiguous / incomplete cases explicitly without touching the faces.
// All cubes are synthetic/scrambled states; no real camera is involved.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { CubeApp } = require('../src/app.js');
const { RandomState } = require('../src/scramble.js');

const FACE_ORDER = CubeCamera.FACE_ORDER; // U D F B L R
const flat = (fl, f) => fl[f][0].concat(fl[f][1], fl[f][2]);

function randomCube(seed) {
  const rng = RandomState.mulberry32(seed);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  return cube.getFacelets();
}

function facesFromFacelets(fl) {
  const out = {};
  for (const f of FACE_ORDER) out[f] = flat(fl, f);
  return out;
}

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
  app.soundOn = true;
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
    sound: true, feedbackLog: []
  };
  app.toast = function (m) { app.lastToast = m; };
  app.updateHUD = function () {};
  return app;
}

function fillFaces(app, fl) {
  for (const f of FACE_ORDER) {
    app.camera.faces[f] = {
      colors: flat(fl, f).slice(),
      photoColors: CubeCamera.modelToPhotoGrid(f, fl[f], CubeCamera.GUIDE_UP[f]),
      ok: true, status: 'ok', needsConfirm: false, lowConfidence: [],
      centerOk: true, blurred: false, warnings: [],
      confidences: [1, 1, 1, 1, 1, 1, 1, 1, 1],
      uncertain: [false, false, false, false, false, false, false, false, false],
      centerFixed: true, source: 'camera'
    };
  }
}

function rotateStoredFace(app, face, k) {
  const e = app.camera.faces[face];
  e.colors = CubeCamera.rotateGrid(e.colors, k);
  const pmap = CubeCamera.photoToModelIndex(face, CubeCamera.GUIDE_UP[face]);
  e.photoColors = pmap.map((mi) => e.colors[mi]);
  const conf = [0.91, 0.92, 0.93, 0.94, 0.95, 0.96, 0.97, 0.98, 0.99];
  e.confidences = CubeCamera.rotateGrid(conf, k);
  e.uncertain = new Array(9).fill(false);
  e.ok = false;
  e.status = 'review';
  e.needsConfirm = true;
  return conf;
}

function withFakeAudio(fn) {
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const calls = [];
  function FakeAudio(src) {
    this.src = src;
    this.volume = 1;
    this.play = function () { calls.push(src); return Promise.resolve(); };
  }
  Object.defineProperty(globalThis, 'window', { value: { Audio: FakeAudio }, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'Audio', { value: FakeAudio, configurable: true, writable: true });
  const restore = () => {
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin); else delete globalThis.window;
    if (prevAudio) Object.defineProperty(globalThis, 'Audio', prevAudio); else delete globalThis.Audio;
  };
  try { return fn(calls); } catch (e) { restore(); throw e; } finally { restore(); }
}

test('face rotation: random legal cube + random rotation of any face is restored exactly by a unique legal candidate', () => {
  let unique = 0, ambiguous = 0;
  for (let ci = 0; ci < 20; ci++) {
    const fl = randomCube(9000 + ci);
    const truthStr = CubeCamera.faceletString(fl);
    for (let fi = 0; fi < FACE_ORDER.length; fi++) {
      const face = FACE_ORDER[fi];
      const k = (ci * 2 + fi + 1) % 4;
      const faces = facesFromFacelets(fl);
      faces[face] = CubeCamera.rotateGrid(faces[face], k);
      const r = CubeCamera.resolveFaceRotation(faces, face);
      if (r.status === 'unique') {
        unique++;
        assert.equal(r.ok, true);
        assert.equal(r.candidates.length, 4, 'all four in-plane rotations evaluated');
        assert.equal(r.legal.length, 1, 'exactly one legal candidate');
        assert.equal(r.selected.turns, (4 - k) % 4, 'clockwise compensation turns');
        assert.equal(r.selected.degrees, ((4 - k) % 4) * 90);
        assert.deepEqual(r.selected.faces[face], flat(fl, face), 'rotated face restored to truth');
        assert.equal(r.selected.faceletString, truthStr, 'full facelet string matches truth');
        assert.deepEqual(CubeModel.fromState(r.selected.state).getFacelets(), fl,
          'rebuilt Cubie state reads back to the exact truth facelets');
      } else {
        // A legal candidate is not necessarily unique; when several rotations
        // are legal the solver must report ambiguity and never pick one.
        assert.equal(r.status, 'ambiguous', ci + '/' + face + ': unexpected status ' + r.status);
        ambiguous++;
        assert.equal(r.selected, null, 'ambiguous: never selects arbitrarily');
        assert.ok(r.legal.length >= 2, 'ambiguous: at least two legal candidates');
        assert.ok(r.legal.some((l) => l.turns === (4 - k) % 4), 'truth rotation is among the legal candidates');
        assert.ok(r.errors.some((x) => /\u65e0\u6cd5\u552f\u4e00\u786e\u5b9a\u65b9\u5411/.test(x)), r.errors.join('|'));
      }
    }
  }
  assert.ok(unique >= 100, 'most random states are uniquely resolvable: unique=' + unique + ' ambiguous=' + ambiguous);
});

test('face rotation: zero legal candidates and incomplete/invalid inputs never select a rotation', () => {
  const fl = randomCube(12121);
  const truthStr = CubeCamera.faceletString(fl);

  // solid colour on one face breaks colour counts for every rotation
  {
    const faces = facesFromFacelets(fl);
    faces.U = new Array(9).fill('U');
    const r = CubeCamera.resolveFaceRotation(faces, 'U');
    assert.equal(r.status, 'none');
    assert.equal(r.ok, false);
    assert.equal(r.selected, null);
    assert.equal(r.legal.length, 0);
    assert.equal(r.candidates.length, 4);
    assert.ok(r.candidates.every((c) => c.ok === false && c.errors.length > 0));
    assert.ok(r.errors[0].indexOf('0\u00b0/90\u00b0/180\u00b0/270\u00b0') >= 0, r.errors.join('|'));
  }

  // wrong centre colour on the target face is rejected by every rotation
  {
    const faces = facesFromFacelets(fl);
    faces.F = CubeCamera.rotateGrid(faces.F, 1);
    faces.F[4] = faces.F[4] === 'D' ? 'U' : 'D';
    const r = CubeCamera.resolveFaceRotation(faces, 'F');
    assert.equal(r.status, 'none');
    assert.equal(r.selected, null);
    assert.equal(r.legal.length, 0);
  }

  // missing face / wrong cell count -> incomplete
  {
    const faces = facesFromFacelets(fl);
    delete faces.R;
    const r1 = CubeCamera.resolveFaceRotation(faces, 'U');
    assert.equal(r1.status, 'incomplete');
    assert.equal(r1.selected, null);
    assert.equal(r1.ok, false);
    const faces2 = facesFromFacelets(fl);
    faces2.B = faces2.B.slice(0, 8);
    const r2 = CubeCamera.resolveFaceRotation(faces2, 'U');
    assert.equal(r2.status, 'incomplete');
    assert.equal(r2.selected, null);
  }

  // invalid face token
  {
    const r = CubeCamera.resolveFaceRotation(facesFromFacelets(fl), 'X');
    assert.equal(r.status, 'invalid');
    assert.equal(r.selected, null);
    assert.equal(r.ok, false);
  }

  // sanity: the same cube without corruption resolves to the truth at 0 degrees
  {
    const r = CubeCamera.resolveFaceRotation(facesFromFacelets(fl), 'U');
    assert.equal(r.status, 'unique');
    assert.equal(r.selected.turns, 0);
    assert.equal(r.selected.faceletString, truthStr);
  }
});

test('face rotation: a solved cube has four legal rotations for every face -> ambiguous, nothing selected', () => {
  const fl = new CubeModel().getFacelets();
  for (const face of FACE_ORDER) {
    const r = CubeCamera.resolveFaceRotation(facesFromFacelets(fl), face);
    assert.equal(r.status, 'ambiguous', face);
    assert.equal(r.ok, false);
    assert.equal(r.selected, null, face + ': never picks one arbitrarily');
    assert.equal(r.legal.length, 4, face + ': 0/90/180/270 all legal');
    assert.deepEqual(r.legal.map((l) => l.degrees), [0, 90, 180, 270]);
    assert.ok(r.errors.some((x) => /\u65e0\u6cd5\u552f\u4e00\u786e\u5b9a\u65b9\u5411/.test(x)), r.errors.join('|'));
  }
});

test('camera app: auto-rotate restores a mis-rotated face and updates model/photo/confidence grids', () => {
  const fl = randomCube(13131);
  withFakeAudio((calls) => {
    for (const [face, k] of [['F', 1], ['U', 2], ['R', 3]]) {
      const app = makeApp();
      fillFaces(app, fl);
      const truthConf = rotateStoredFace(app, face, k);
      app.selectCameraFace(face);
      const ok = app.cameraAutoRotateFace();
      assert.equal(ok, true, face + ': ' + app.camera.errors.join('|'));
      const e = app.camera.faces[face];
      assert.deepEqual(e.colors, flat(fl, face), face + ': colours restored');
      assert.deepEqual(e.photoColors, CubeCamera.modelToPhotoGrid(face, fl[face], CubeCamera.GUIDE_UP[face]),
        face + ': photo grid matches restored colours');
      // confidences were rotated with the face, so they return to the truth array
      assert.deepEqual(e.confidences, truthConf, face + ': confidence grid rotates with the face');
      assert.equal(e.ok, true, face + ': back to ok');
      assert.equal(e.status, 'ok');
      assert.equal(e.needsConfirm, false);
      assert.equal(e.autoRotated, true);
      assert.equal(e.rotationTurns, (4 - k) % 4);
      assert.equal(e.rotationDegrees, ((4 - k) % 4) * 90);
      assert.ok(e.warnings.some((w) => /\u5df2\u81ea\u52a8\u6821\u6b63/.test(w)), e.warnings.join('|'));
      assert.ok(/\u5df2\u81ea\u52a8\u6821\u6b63\u65b9\u5411/.test(app.camera.status), app.camera.status);
      assert.deepEqual(app.camera.errors, []);
      assert.equal(calls.length, 0, face + ': auto-rotate is not a capture, no shutter sound');
      // the restored six faces assemble to the exact truth cube
      assert.equal(app.assembleCameraCube(), true, face + ': ' + app.camera.errors.join('|'));
      assert.deepEqual(app.cube.getFacelets(), fl, face + ': assembled cube equals truth');
    }
  });
});

test('camera app: ambiguous rotation is refused with an explicit prompt and faces stay untouched', () => {
  const fl = new CubeModel().getFacelets(); // solved cube: all four rotations legal
  withFakeAudio((calls) => {
    const app = makeApp();
    fillFaces(app, fl);
    const before = JSON.stringify(app.camera.faces.U.colors);
    app.selectCameraFace('U');
    assert.equal(app.cameraAutoRotateFace(), false);
    assert.equal(app.camera.faces.U.autoRotated, undefined);
    assert.equal(JSON.stringify(app.camera.faces.U.colors), before);
    assert.ok(app.camera.errors.some((x) => /\u6b67\u4e49/.test(x) && /\u65e0\u6cd5\u552f\u4e00\u786e\u5b9a/.test(x) && /4 \u79cd\u65cb\u8f6c/.test(x)),
      app.camera.errors.join('|'));
    assert.ok(/\u591a\u4e2a\u65cb\u8f6c\u5019\u9009\u90fd\u5408\u6cd5|\u6b67\u4e49|\u624b\u52a8\u786e\u8ba4/.test(app.camera.status), app.camera.status);
    assert.equal(calls.length, 0);
  });
});

test('camera app: zero legal candidates / incomplete / invalid face are refused with clear errors', () => {
  const fl = randomCube(14141);
  withFakeAudio((calls) => {
    // 0 legal rotations: corrupt one face so no orientation is legal
    {
      const app = makeApp();
      fillFaces(app, fl);
      app.camera.faces.F.colors = new Array(9).fill('F');
      const before = JSON.stringify(app.camera.faces.F.colors);
      app.selectCameraFace('F');
      assert.equal(app.cameraAutoRotateFace(), false);
      assert.equal(JSON.stringify(app.camera.faces.F.colors), before, 'face not modified');
      assert.equal(app.camera.faces.F.autoRotated, undefined);
      assert.ok(app.camera.errors.some((x) => /F \u9762\u81ea\u52a8\u6821\u6b63\u65b9\u5411\u5931\u8d25/.test(x) && /0\u00b0\/90\u00b0\/180\u00b0\/270\u00b0/.test(x)),
        app.camera.errors.join('|'));
      assert.ok(/\u81ea\u52a8\u6821\u6b63\u65b9\u5411\u5931\u8d25/.test(app.camera.status), app.camera.status);
      assert.equal(calls.length, 0);
    }
    // missing face: must collect all six first
    {
      const app = makeApp();
      fillFaces(app, fl);
      app.camera.faces.B = null;
      app.selectCameraFace('F');
      assert.equal(app.cameraAutoRotateFace(), false);
      assert.ok(app.camera.errors.some((x) => /\u8fd8\u7f3a\u5c11 B/.test(x) || /\u516d\u9762\u672a\u9f50/.test(x)),
        app.camera.errors.join('|'));
      assert.ok(/\u516d\u9762\u672a\u9f50/.test(app.camera.status), app.camera.status);
    }
    // invalid face token
    {
      const app = makeApp();
      fillFaces(app, fl);
      assert.equal(app.cameraAutoRotateFace('X'), false);
      assert.ok(app.camera.errors.some((x) => /\u65e0\u6548\u7684\u9762/.test(x)), app.camera.errors.join('|'));
    }
  });
});
test('camera app: 3x3 nested grids are accepted as 9-cell face colors (Issue #6) and assembly auto-infers the unique orientation (Issue #4 P0)', () => {
  const truth = randomCube(20261231);
  const target = 'F';
  const app = makeApp();
  for (const face of FACE_ORDER) {
    if (face === target) continue;
    app.camera.faces[face] = {
      colors: flat(truth, face).slice(),
      photoColors: CubeCamera.modelToPhotoGrid(face, truth[face], CubeCamera.GUIDE_UP[face]),
      ok: true, status: 'ok', needsConfirm: false, lowConfidence: [],
      centerOk: true, blurred: false, warnings: [],
      confidences: new Array(9).fill(1), uncertain: new Array(9).fill(false),
      centerFixed: true, source: 'upload'
    };
  }
  const correctPhoto = CubeCamera.modelToPhotoGrid(target, truth[target], CubeCamera.GUIDE_UP[target]);
  const rotatedPhoto = CubeCamera.rotateGrid(correctPhoto, 1);
  // Nested 3x3 model grid (same shape as CubeCamera.photoToModelGrid /
  // getFacelets()) used directly as entry.colors, as an external harness might:
  // the app must flatten it instead of treating the face as missing.
  const nestedWrong = CubeCamera.photoToModelGrid(target, rotatedPhoto, CubeCamera.GUIDE_UP[target]);
  assert.equal(nestedWrong.length, 3, 'harness supplied a 3x3 nested grid');
  assert.equal(CubeCamera.flattenFace(nestedWrong).length, 9);
  app.camera.faces[target] = {
    colors: nestedWrong,
    photoColors: rotatedPhoto.slice(),
    ok: true, status: 'ok', needsConfirm: false, lowConfidence: [],
    centerOk: true, blurred: false, warnings: [],
    confidences: new Array(9).fill(1), uncertain: new Array(9).fill(false),
    centerFixed: true, source: 'upload', userEdited: true
  };

  // 1) Issue #4 P0: one click on the rebuild entry (assembleCameraCube) infers
  //    the unique in-plane orientation as a black-box step - the user does
  //    NOT have to press the explicit auto-rotate control.  The nested F grid
  //    is flattened (never reported as missing) and the rotated F face is
  //    restored, so the loaded cube equals the truth state.
  assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
  assert.ok(app.lastOrientation, 'orientation inference summary recorded');
  assert.equal(app.lastOrientation.status, 'unique');
  assert.equal(app.lastOrientation.autoApplied, true, 'auto-inferred, not as-is');
  assert.equal(app.lastOrientation.autoRotated, true);
  assert.deepEqual(app.lastOrientation.rotatedFaces, [target]);
  assert.equal(app.lastOrientation.turns[target], 3, '90 deg CW photo -> 270 deg CW correction');
  assert.deepEqual(app.cube.getFacelets(), truth, 'assembled cube equals truth');
  assert.ok(/自动推断/.test(app.lastToast || ''), app.lastToast);

  // 2) the explicit auto-rotate control remains as a diagnostic / manual
  //    override entry: it restores the grid immediately and the same cube
  //    then assembles as-is.
  {
    const appB = makeApp();
    for (const face of FACE_ORDER) {
      if (face === target) continue;
      appB.camera.faces[face] = {
        colors: flat(truth, face).slice(),
        photoColors: CubeCamera.modelToPhotoGrid(face, truth[face], CubeCamera.GUIDE_UP[face]),
        ok: true, status: 'ok', needsConfirm: false, lowConfidence: [],
        centerOk: true, blurred: false, warnings: [],
        confidences: new Array(9).fill(1), uncertain: new Array(9).fill(false),
        centerFixed: true, source: 'upload'
      };
    }
    appB.camera.faces[target] = {
      colors: CubeCamera.photoToModelGrid(target, rotatedPhoto, CubeCamera.GUIDE_UP[target]),
      photoColors: rotatedPhoto.slice(),
      ok: true, status: 'ok', needsConfirm: false, lowConfidence: [],
      centerOk: true, blurred: false, warnings: [],
      confidences: new Array(9).fill(1), uncertain: new Array(9).fill(false),
      centerFixed: true, source: 'upload', userEdited: true
    };
    assert.equal(appB.cameraAutoRotateFace(target), true, appB.camera.errors.join('; '));
    const e = appB.camera.faces[target];
    assert.equal(e.colors.length, 9, 'colors normalised to flat 9');
    assert.deepEqual(e.colors, flat(truth, target));
    assert.deepEqual(e.photoColors, correctPhoto);
    assert.equal(appB.assembleCameraCube(), true, appB.camera.errors.join('; '));
    // Upload-sourced faces are orientation-untrusted: even though the state is
    // now legal as-is, the rebuild entry runs the joint orientation search
    // (Issue #4 P0: legal as-is != uniquely determined) and accepts the unique
    // state with zero turns.
    assert.equal(appB.lastOrientation.status, 'unique', 'orientation search confirms the as-is state');
    assert.equal(appB.lastOrientation.autoApplied, false, 'no rotation needed');
    for (const f of FACE_ORDER) assert.equal(appB.lastOrientation.turns[f], 0, f + ': zero turns');
    assert.deepEqual(appB.cube.getFacelets(), truth, 'assembled cube equals truth');
  }

  // 3) cameraStoreFace normalises nested colors / photoColors from external entries
  const app2 = makeApp();
  app2.camera.activeFace = 'U';
  const truthPhotoU = CubeCamera.modelToPhotoGrid('U', truth.U, CubeCamera.GUIDE_UP.U);
  app2.cameraStoreFace('U', {
    colors: CubeCamera.photoToModelGrid('U', truthPhotoU, CubeCamera.GUIDE_UP.U),
    photoColors: truthPhotoU,
    ok: true, status: 'ok', needsConfirm: false, lowConfidence: [],
    centerOk: true, blurred: false, warnings: [],
    confidences: new Array(9).fill(1), uncertain: new Array(9).fill(false),
    centerFixed: true, source: 'upload'
  }, null);
  assert.equal(app2.camera.faces.U.colors.length, 9);
  assert.deepEqual(app2.camera.faces.U.colors, flat(truth, 'U'));

  // 4) manual cell edit and explicit confirm also accept a nested grid
  const app3 = makeApp();
  app3.camera.activeFace = 'U';
  app3.camera.faces.U = {
    colors: CubeCamera.photoToModelGrid('U', truthPhotoU, CubeCamera.GUIDE_UP.U),
    photoColors: truthPhotoU.slice(),
    ok: false, status: 'review', needsConfirm: true, lowConfidence: [],
    centerOk: true, blurred: false, warnings: [], centerFixed: true, source: 'upload',
    confidences: new Array(9).fill(0.9), uncertain: new Array(9).fill(false)
  };
  assert.equal(app3.confirmCameraFace(), true);
  assert.equal(app3.camera.faces.U.colors.length, 9);
  assert.deepEqual(app3.camera.faces.U.colors, flat(truth, 'U'));
});
