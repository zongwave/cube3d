'use strict';
// Targeted reproduction of the user's upload workflow:
// five faces are in the prescribed model orientation; the sixth photo is
// rotated 90 degrees, its sticker grid is manually filled in photo order,
// then the app must be able to infer and correct that face before assembly.
// This is synthetic state simulation, not a real-phone image-recognition test.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { CubeApp } = require('../src/app.js');
const { RandomState } = require('../src/scramble.js');

const FACES = CubeCamera.FACE_ORDER;
const flat = (fl, f) => fl[f][0].concat(fl[f][1], fl[f][2]);

function randomCube(seed) {
  const rng = RandomState.mulberry32(seed);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  return cube.getFacelets();
}

function mockEl() {
  const classes = new Set();
  return {
    textContent: '', innerHTML: '', disabled: false, hidden: false, style: {},
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      toggle(c, force) {
        if (force === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); }
        else if (force) classes.add(c); else classes.delete(c);
        return classes.has(c);
      },
      contains(c) { return classes.has(c); }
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
    'btnCameraAutoRotate']) app.el[id] = mockEl();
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
    open: true, stream: null, facing: 'environment', activeFace: 'F',
    faces: { U: null, D: null, F: null, B: null, L: null, R: null },
    uploads: [], _uploadSeq: 0, whiteBalance: null, status: '', errors: [],
    source: null, sound: false, feedbackLog: [], scheme: { front: 'F', up: 'U' }
  };
  app.toast = function (message) { app.lastToast = message; };
  app.updateHUD = function () {};
  return app;
}

function entry(face, modelColors, photoColors, userEdited) {
  return {
    colors: modelColors.slice(),
    photoColors: photoColors.slice(),
    ok: true, status: 'ok', needsConfirm: false, lowConfidence: [],
    centerOk: modelColors[4] === face, centerFixed: true, blurred: false,
    warnings: [], confidences: new Array(9).fill(1),
    uncertain: new Array(9).fill(false), userEdited: !!userEdited, source: 'upload'
  };
}

test('five correctly oriented uploaded faces + one manually filled 90-degree-rotated photo: one click on the rebuild entry auto-infers the unique orientation (Issue #4 P0)', () => {
  const truth = randomCube(20261231);
  const target = 'F';
  const app = makeApp();

  // Five faces are already in model order and correct.
  for (const face of FACES) {
    if (face === target) continue;
    const model = flat(truth, face);
    const photo = CubeCamera.modelToPhotoGrid(face, truth[face], CubeCamera.GUIDE_UP[face]);
    app.camera.faces[face] = entry(face, model, photo, false);
  }

  // Simulate a phone photo rotated 90 degrees clockwise. The user fills the
  // visible 3x3 cells in that rotated photo order. The app's normal guide map
  // then places those cells into the wrong in-plane model orientation.
  const correctPhoto = CubeCamera.modelToPhotoGrid(target, truth[target], CubeCamera.GUIDE_UP[target]);
  const rotatedPhoto = CubeCamera.rotateGrid(correctPhoto, 1);
  const wrongModelOrder = CubeCamera.photoToModelGrid(target, rotatedPhoto, CubeCamera.GUIDE_UP[target]);
  app.camera.faces[target] = entry(target, wrongModelOrder, rotatedPhoto, true);

  // Issue #4 P0 contract (cc491d4): the rebuild entry itself infers the
  // in-plane orientation - the user does NOT click the auto-rotate control.
  // One click on assembleCameraCube() restores the rotated sixth face and
  // loads the exact truth state.
  assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('; '));
  assert.equal(app.lastOrientation.status, 'unique');
  assert.equal(app.lastOrientation.autoApplied, true);
  assert.deepEqual(app.lastOrientation.rotatedFaces, [target]);
  assert.equal(app.lastOrientation.turns[target], 3, '90 deg CW photo -> 270 deg CW correction');
  assert.deepEqual(app.cube.getFacelets(), truth, 'assembled cube exactly matches the generated legal state');

  // Atomic / idempotent rebuild (Issue #4 05:33Z): a repeated click after
  // success is a silent no-op - no second rotation / load / error.
  const faceletHash = CubeCamera.faceletString(app.cube.getFacelets());
  assert.equal(app.assembleCameraCube(), false, 'duplicate click after success is blocked');
  assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), faceletHash);
  assert.deepEqual(app.camera.errors, []);

  // The explicit auto-rotate control is still available as a diagnostic /
  // manual override entry (covered on a separate app instance).
  {
    const app2 = makeApp();
    for (const face of FACES) {
      if (face === target) continue;
      const model = flat(truth, face);
      const photo = CubeCamera.modelToPhotoGrid(face, truth[face], CubeCamera.GUIDE_UP[face]);
      app2.camera.faces[face] = entry(face, model, photo, false);
    }
    app2.camera.faces[target] = entry(target, wrongModelOrder, rotatedPhoto, true);
    assert.equal(app2.cameraAutoRotateFace(target), true, app2.camera.errors.join('; '));
    assert.equal(app2.camera.faces[target].colors.join(''), flat(truth, target).join(''));
    assert.equal(app2.camera.faces[target].photoColors.join(''),
      CubeCamera.modelToPhotoGrid(target, truth[target], CubeCamera.GUIDE_UP[target]).join(''));
    assert.equal(app2.assembleCameraCube(), true, app2.camera.errors.join('; '));
    assert.equal(app2.lastOrientation.status, 'as-is');
    assert.deepEqual(app2.cube.getFacelets(), truth, 'assembled cube exactly matches the generated legal state');
  }
});
