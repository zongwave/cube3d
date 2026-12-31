'use strict';
// Real camera photo fixture (Issue #4 follow-up).
//
// tests/samples/cube-*.jpg are six REAL phone-camera photos of a physical
// cube (all 1536x864 baseline JPEG, shot in the standard guide orientation,
// in-plane rotation 0 deg).  The cube sits on the left third of a wooden
// desk with a mouse on the right - i.e. NOT centred and NOT on a plain
// background, so the fixed guide rectangle cannot be used and the detector
// has to locate the face itself.
//
// Ground-truth facelets below were labelled BY HAND from the photos (model
// chart order U,D,F,B,L,R, row-major).  The tests assert the recogniser
// reproduces that fixed ground truth; nothing is derived from the
// recogniser output.
//
// Scope: real static camera photos evaluated offline and through the browser
// upload pipeline (max side 360 px).  This is still NOT a live getUserMedia
// real-device acceptance (there is no camera on the dev box / CI) and does
// not generalise to arbitrary lighting, devices or viewfinder alignment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { CubeApp } = require('../src/app.js');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const jpegDecode = require('../tools/jpeg_decode.js');
const realEval = require('../tools/camera_real_eval.js');

const SAMPLE_DIR = path.join(__dirname, 'samples');
const MANIFEST = path.join(SAMPLE_DIR, 'real-cube-1.manifest.json');
const PHOTO_FILES = {
  U: 'cube-white.jpg', D: 'cube-yellow.jpg', F: 'cube-green.jpg',
  B: 'cube-blue.jpg', L: 'cube-orange.jpg', R: 'cube-red.jpg'
};
const TRUTH = {
  U: 'DBDUURBLR', D: 'LLRLDFUDB', F: 'BUFUFDRRU',
  B: 'FDRDBRFBU', L: 'DFLBLRFUB', R: 'LFUFRBLLD'
};
const TRUTH_STRING = CubeCamera.FACE_ORDER.map((f) => TRUTH[f]).join('');
function truthFaces() {
  const o = {};
  for (const f of CubeCamera.FACE_ORDER) o[f] = TRUTH[f].split('');
  return o;
}

let cachedFull = null;
function loadFull() {
  if (cachedFull) return cachedFull;
  cachedFull = {};
  for (const f of CubeCamera.FACE_ORDER) {
    const buf = fs.readFileSync(path.join(SAMPLE_DIR, PHOTO_FILES[f]));
    cachedFull[f] = jpegDecode.decodeJpeg(buf);
  }
  return cachedFull;
}
function resizedFrames(maxSide) {
  const full = loadFull();
  const out = {};
  for (const f of CubeCamera.FACE_ORDER) {
    const fr = full[f];
    out[f] = jpegDecode.resizeRgbaBilinear(fr.rgba, fr.width, fr.height, maxSide);
  }
  return out;
}

let cached360 = null;
function base360Frames() {
  if (!cached360) cached360 = resizedFrames(360);
  return cached360;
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
    'cameraUploads', 'cameraUploadList', 'btnCameraAcceptAll', 'btnCameraAssemble']) {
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
    open: true, stream: null, facing: 'environment', activeFace: 'U',
    faces: { U: null, D: null, F: null, B: null, L: null, R: null },
    uploads: [], _uploadSeq: 0,
    whiteBalance: null, status: '', errors: [], source: null
  };
  app.toast = function (m) { app.lastToast = m; };
  app.updateHUD = function () {};
  return app;
}

test('real photo fixture: six 1536x864 baseline JPEGs and a hand-labelled legal ground truth', () => {
  const full = loadFull();
  for (const f of CubeCamera.FACE_ORDER) {
    const fr = full[f];
    assert.equal(fr.width, 1536, f + ': fixture width (all six photos are 1536x864)');
    assert.equal(fr.height, 864, f + ': fixture height');
    // JPEG SOF0 (baseline) - the offline decoder does not accept progressive.
    const buf = fs.readFileSync(path.join(SAMPLE_DIR, PHOTO_FILES[f]));
    assert.ok(buf[0] === 0xFF && buf[1] === 0xD8, f + ': JPEG SOI');
  }
  const manifest = realEval.loadManifest(MANIFEST);
  assert.equal(manifest.cubes.length, 1);
  const cube = manifest.cubes[0];
  assert.equal(cube.truthString, TRUTH_STRING, 'manifest truth matches the hand-labelled fixture');
  for (const f of CubeCamera.FACE_ORDER) assert.equal(cube.rotations[f], 0, f + ': real photos are 0 deg (guide orientation)');
  const out = CubeCamera.assembleCube(truthFaces());
  assert.equal(out.ok, true, 'hand-labelled ground truth must be a legal cube: ' + (out.errors || []).join('; '));
  assert.equal(out.faceletString, TRUTH_STRING);
});

test('real photo detection: off-centre cube on a wooden desk found by the sticker-grid fallback', () => {
  const full = loadFull();
  for (const f of CubeCamera.FACE_ORDER) {
    const fr = full[f];
    const det = CubeCamera.detectFaceRect(fr.rgba, fr.width, fr.height, {});
    assert.equal(det.found, true, f + ': cube face detected');
    assert.ok(det.rect, f + ': rect present');
    const r = det.rect;
    // The cube is on the left third, ~440-530 px wide in a 1536 px photo;
    // the mouse on the right must not be included and the whole frame must
    // not be returned.
    assert.ok(r.w > 0.2 * fr.width && r.w < 0.45 * fr.width, f + ': face width ratio ' + (r.w / fr.width).toFixed(2));
    assert.ok(r.h > 0.35 * fr.height && r.h < 0.7 * fr.height, f + ': face height ratio ' + (r.h / fr.height).toFixed(2));
    assert.ok(r.x >= 0 && r.x + r.w < 0.6 * fr.width, f + ': detected region stays on the left side');
    assert.ok(r.y >= 0 && r.y + r.h <= fr.height, f + ': inside frame');
    assert.equal(det.source, 'sticker-grid', f + ': centre-crop hull fails on the busy desk, sticker grid fallback is used');
  }
});

test('real photo recognition (full 1536x864): 54/54 cells match the hand-labelled truth', () => {
  const full = loadFull();
  const u = full.U;
  const uRes = CubeCamera.scanFrame(u.rgba, u.width, u.height, {
    face: 'U', fallbackRect: CubeCamera.defaultGuideRect(u.width, u.height), autoCalibrate: true
  });
  assert.ok(Array.isArray(uRes.whiteBalance) && uRes.whiteBalance.length === 3, 'U face yields a white balance');
  assert.equal(uRes.colors.join(''), TRUTH.U, 'U: 9/9 cells');
  assert.notEqual(uRes.status, 'fail');
  for (const f of ['D', 'F', 'B', 'L', 'R']) {
    const fr = full[f];
    const res = CubeCamera.scanFrame(fr.rgba, fr.width, fr.height, {
      face: 'auto', fallbackRect: CubeCamera.defaultGuideRect(fr.width, fr.height),
      whiteBalance: uRes.whiteBalance, autoCalibrate: true, collectCandidates: true
    });
    assert.equal(res.face, f, f + ': centre colour identifies the face automatically');
    assert.equal(res.colors.join(''), TRUTH[f], f + ': 9/9 cells match hand-labelled truth');
    assert.notEqual(res.status, 'fail', f + ': never fails (ok or review only)');
    if (res.status === 'ok') {
      assert.equal((res.lowConfidence || []).length, 0, f + ': ok face has no low-confidence cells');
      assert.ok(res.minConfidence >= CubeCamera.CONFIDENCE_MIN, f + ': ok face confidence above threshold');
    } else {
      assert.equal(res.status, 'review', f + ': uncertain cells keep the face in review');
      assert.ok((res.lowConfidence || []).length > 0, f + ': review lists the low-confidence cells');
    }
  }
  // All six recognitions assemble into the exact hand-labelled legal cube and
  // solve with the 1-look CFOP contract.
  const out = CubeCamera.assembleCube(truthFaces());
  assert.equal(out.ok, true);
  assert.equal(CubeCamera.faceletString(out.model.getFacelets()), TRUTH_STRING);
  const solvedModel = out.model.clone();
  const solve = CubeSolverCFOP.solve(solvedModel);
  assert.equal(solve.ok, true, 'CFOP solves the reconstructed real state');
  assert.equal(solve.llPath, '1look', '1-look OLL/PLL contract');
  solvedModel.applySequence(solve.moves);
  assert.equal(solvedModel.isSolved(), true, 'solution solves the cube');
});

test('real photo offline harness: browser upload scale (360) and full resolution both reach truth end-to-end', () => {
  // 360 px max side mirrors the web upload path.
  const r360 = realEval.evaluateDataset(MANIFEST, { solve: true });
  assert.equal(r360.runs, 1);
  assert.equal(r360.cells, 54);
  assert.equal(r360.cellAccuracy, 1, '360 upload path: 54/54 cells');
  assert.equal(r360.faceDetectAccuracy, 1, '360 upload path: 6/6 face identities');
  assert.equal(r360.faceAllCorrectRate, 1, '360 upload path: 6/6 faces have all 9 cells correct');
  assert.equal(r360.faceOkRate, 0.5, '360 upload path: 3/6 faces auto-ok (U,B,L)');
  assert.equal(r360.faceReviewRate, 0.5, '360 upload path: 3/6 faces in review (D,F,R) - not an error rate');
  assert.equal(r360.faceFailRate, 0, '360 upload path: 0 fail faces');
  assert.equal(r360.full54ColorRate, 1);
  assert.equal(r360.full54Rate, 1);
  assert.equal(r360.legalRebuildRate, 1, 'legal Cubie rebuild equals the hand-labelled truth');
  assert.equal(r360.legalWrongRuns, 0, 'never a legal-but-wrong rebuild');
  assert.equal(r360.silentWrongFaces, 0, 'never an auto-ok face with wrong cells');
  assert.equal(r360.solveOkOnLegalRate, 1, 'CFOP solves it');
  assert.equal(r360.truthEndToEndRate, 1);
  assert.equal(r360.statusCounts.fail, 0, 'no face fails');
  assert.ok(r360.statusCounts.review >= 2, 'low-confidence faces stay in review instead of auto-accepting');
  assert.ok(r360.statusCounts.ok >= 2, 'most faces auto-accept');

  // Full 1536x864 photographs (no upload downscale).
  const rFull = realEval.evaluateDataset(MANIFEST, { uploadMaxSide: 0, solve: true });
  assert.equal(rFull.cellAccuracy, 1, 'full resolution: 54/54 cells');
  assert.equal(rFull.faceDetectAccuracy, 1);
  assert.equal(rFull.faceAllCorrectRate, 1, 'full resolution: 6/6 faces all 9 cells correct');
  assert.equal(rFull.faceOkRate, Math.round((4 / 6) * 10000) / 10000, 'full resolution: 4/6 faces auto-ok');
  assert.equal(rFull.faceReviewRate, Math.round((2 / 6) * 10000) / 10000, 'full resolution: 2/6 faces in review (D,R)');
  assert.equal(rFull.faceFailRate, 0);
  assert.equal(rFull.full54Rate, 1);
  assert.equal(rFull.legalRebuildRate, 1);
  assert.equal(rFull.legalWrongRuns, 0);
  assert.equal(rFull.silentWrongFaces, 0);
  assert.equal(rFull.truthEndToEndRate, 1);
  assert.equal(rFull.statusCounts.fail, 0);
});

test('real photo upload UI flow: shuffled import, review faces are marked but do not block, then legal 3D + 1-look solve', () => {
  const fr = resizedFrames(360);
  const truthModel = CubeCamera.assembleCube(truthFaces()).model;
  const truthFacelets = truthModel.getFacelets();
  const orders = [['B', 'U', 'R', 'D', 'L', 'F'], ['U', 'D', 'F', 'B', 'L', 'R']];
  for (const order of orders) {
    const app = makeApp();
    const items = {};
    for (const f of order) {
      const x = fr[f];
      items[f] = app.addUploadItem(PHOTO_FILES[f], null, x.rgba, x.width, x.height);
      assert.equal(items[f].detectedFace, f, f + ': face auto-identified from the centre sticker');
      assert.equal(items[f].face, f, f + ': suggested face');
    }
    assert.equal(items.U.result.colors.join(''), TRUTH.U, 'U pending preview 9/9 matches truth');
    // Other pending photos are re-analysed with the U white balance once U is
    // adopted / the batch runs; their import-time cache is not trusted.
    assert.equal(app.acceptAllUploads(), 6, 'all six photos adopted in one batch');
    assert.equal(app.camera.uploads.length, 0);
    let reviewFaces = 0;
    for (const f of CubeCamera.FACE_ORDER) {
      const e = app.camera.faces[f];
      assert.ok(e, f + ': face stored');
      assert.equal(e.colors.join(''), TRUTH[f], f + ': stored colour grid matches truth');
      assert.notEqual(e.status, 'fail');
      if (e.status === 'ok') {
        assert.deepEqual(e.lowConfidence, [], f + ': auto-ok has no low-confidence cells');
      } else {
        reviewFaces++;
        assert.equal(e.status, 'review');
        assert.ok(e.lowConfidence.length > 0);
      }
    }
    assert.ok(reviewFaces >= 2, 'low-confidence faces are marked as review (three-state contract intact)');
    // Issue #4 (2026-12-31 05:58Z): low-confidence cells are marked but do NOT
    // block - one click on the rebuild entry, no per-face confirmation click.
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(app.camera.lastAssembly.ok, true);
    assert.equal(app.camera.lastAssembly.reviewFaces.length, reviewFaces, 'review faces recorded');
    for (const f of app.camera.lastAssembly.reviewFaces) {
      assert.ok(app.camera.lastAssembly.lowConfidenceCells.some((c) => c.face === f), f + ': low-confidence cells recorded');
    }
    assert.ok(/低置信度/.test(app.lastToast || ''), 'toast surfaces review faces: ' + app.lastToast);
    assert.equal(app.lastOrientation.status, 'as-is', 'real photos are 0 deg: orientation inference keeps them unchanged');
    assert.equal(app.lastOrientation.autoApplied, false);
    assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), TRUTH_STRING, 'reconstructed 3D cube equals truth');
    assert.deepEqual(app.cube.getFacelets(), truthFacelets);
    const solve = CubeSolverCFOP.solve(app.cube);
    assert.equal(solve.ok, true);
    assert.equal(solve.llPath, '1look');
    const check = app.cube.clone();
    check.applySequence(solve.moves);
    assert.equal(check.isSolved(), true);
    assert.ok(Array.isArray(solve.moves) && solve.moves.length > 0);
  }
});

test('real photo scanned grid: single-face rotation inference restores a rotated face built from real recognition', () => {
  const full = loadFull();
  const faces = truthFaces();
  // Rotate the F face 90 degrees clockwise (as if the photo were taken sideways).
  faces.F = CubeCamera.rotateGrid(faces.F, 1);
  assert.notEqual(faces.F.join(''), TRUTH.F);
  const r = CubeCamera.resolveFaceRotation(faces, 'F');
  assert.equal(r.status, 'unique', 'exactly one rotation candidate is legal for this real state');
  assert.equal(r.selected.turns, 3, 'counter-rotation of 90 deg CW is 270 deg CW');
  assert.equal(r.selected.faces.F.join(''), TRUTH.F, 'restored face matches truth');
  // The assembled cube after correction is again the exact truth state.
  const out = CubeCamera.assembleCube(r.selected.faces);
  assert.equal(out.ok, true);
  assert.equal(CubeCamera.faceletString(out.model.getFacelets()), TRUTH_STRING);
  // Sanity: decoding full resolution stays 1536x864 regardless of the fixture
  // being re-encoded at another size in the future.
  assert.ok(full.U.width > 0 && full.U.height > 0);
});


function pixelRotatedFrames(face, turns) {
  const base = base360Frames();
  const out = {};
  for (const f of CubeCamera.FACE_ORDER) {
    const fr = base[f];
    out[f] = f === face ? CubeCamera.rotateRgba(fr.rgba, fr.width, fr.height, turns) : fr;
  }
  return out;
}

test('real photo JPEG pixels rotated 180/90/270 on every face: FIRST click loads the exact truth via auto orientation inference (no auto-rotate button)', () => {
  const truthModel = CubeCamera.assembleCube(truthFaces()).model;
  const truthFacelets = truthModel.getFacelets();
  const uploadOrder = ['B', 'U', 'R', 'D', 'L', 'F'];
  const cases = [];
  for (const face of CubeCamera.FACE_ORDER) cases.push({ face, turns: 2, deg: 180 });
  for (const face of CubeCamera.FACE_ORDER) {
    cases.push({ face, turns: 1, deg: 90 });
    cases.push({ face, turns: 3, deg: 270 });
  }
  const base = base360Frames();
  let passed = 0;
  for (const c of cases) {
    const frames = pixelRotatedFrames(c.face, c.turns);
    // The pixels really changed: this is an image rotation, not a 9-cell
    // array rotation applied after recognition.
    const a = frames[c.face].rgba, b = base[c.face].rgba;
    let diff = 0;
    for (let i = 0; i < a.length; i += 4 * 97) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) diff++;
    assert.ok(diff > 20, c.face + ' x' + c.deg + ': rotated JPEG pixels differ from the baseline');

    const app = makeApp();
    for (const f of uploadOrder) {
      const x = frames[f];
      const item = app.addUploadItem(PHOTO_FILES[f], null, x.rgba, x.width, x.height);
      assert.equal(item.detectedFace, f, c.face + ' x' + c.deg + ' ' + f + ': face auto-detected');
    }
    assert.equal(app.acceptAllUploads(), 6, c.face + ' x' + c.deg + ': six photos adopted');
    // ONE click on the rebuild entry - no 「本面无误」, no 「自动校正方向」.
    const beforeHash = CubeCamera.faceletString(app.cube.getFacelets());
    const ok = app.assembleCameraCube();
    assert.equal(ok, true, c.face + ' x' + c.deg + ': ' + app.camera.errors.join('|'));
    passed++;
    assert.equal(app.camera.lastAssembly.ok, true);
    assert.equal(app.lastOrientation.status, 'unique', c.face + ' x' + c.deg + ': unique orientation');
    assert.equal(app.lastOrientation.autoApplied, true, c.face + ' x' + c.deg + ': auto-applied');
    assert.deepEqual(app.lastOrientation.rotatedFaces, [c.face]);
    assert.ok(app.lastOrientation.turns[c.face] !== 0, c.face + ' x' + c.deg + ': non-zero correction');
    assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), TRUTH_STRING, c.face + ' x' + c.deg + ': 54 facelets equal truth');
    assert.deepEqual(app.cube.getFacelets(), truthFacelets, c.face + ' x' + c.deg + ': CubeModel equals truth');
    // Repeat click after success: blocked silently, no re-rotation / reload / errors.
    assert.equal(app.el.btnCameraAssemble.disabled, true, c.face + ' x' + c.deg + ': assemble button disabled after success');
    const afterHash = CubeCamera.faceletString(app.cube.getFacelets());
    assert.equal(app.assembleCameraCube(), false, 'repeat click blocked');
    assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), afterHash, 'cube unchanged by repeat click');
    assert.deepEqual(app.camera.errors, [], 'repeat click adds no errors');
    assert.notEqual(beforeHash, afterHash);
    // CFOP solves the reconstructed state with the 1-look contract.
    const solve = CubeSolverCFOP.solve(app.cube);
    assert.equal(solve.ok, true, c.face + ' x' + c.deg + ': CFOP solves');
    assert.equal(solve.llPath, '1look');
    const check = app.cube.clone();
    check.applySequence(solve.moves);
    assert.equal(check.isSolved(), true, c.face + ' x' + c.deg + ': solution verifies');
  }
  assert.equal(passed, cases.length, 'all 18 pixel-rotation cases passed on the first click');
});

test('real photo rebuild is atomic: illegal data leaves scanned faces + cube untouched, fix + retry succeeds, pending photos assemble in one click', () => {
  const truthModel = CubeCamera.assembleCube(truthFaces()).model;
  const truthFacelets = truthModel.getFacelets();

  // 1) Orange (L) photo pixels rotated 180 deg, then one recognised sticker
  //    corrupted -> first click fails atomically; fixing it and clicking again
  //    succeeds on that click.
  {
    const frames = pixelRotatedFrames('L', 2);
    const app = makeApp();
    for (const f of ['B', 'U', 'R', 'D', 'L', 'F']) {
      const x = frames[f];
      app.addUploadItem(PHOTO_FILES[f], null, x.rgba, x.width, x.height);
    }
    assert.equal(app.acceptAllUploads(), 6);
    const snapshot = () => JSON.stringify({
      cube: app.cube.getFacelets(),
      faces: CubeCamera.FACE_ORDER.map((f) => {
        const e = app.camera.faces[f];
        return { c: e.colors, p: e.photoColors, cf: e.confidences, u: e.uncertain, ok: e.ok, st: e.status, lc: e.lowConfidence };
      })
    });
    const lEntry = app.camera.faces.L;
    const orig = lEntry.colors[0];
    lEntry.colors[0] = orig === 'U' ? 'D' : 'U'; // breaks the colour histogram
    const badSnap = snapshot();
    assert.equal(app.assembleCameraCube(), false, 'illegal (corrupted) rebuild fails');
    assert.equal(app.camera.lastAssembly.ok, false);
    assert.ok(app.camera.errors.length > 0);
    assert.equal(snapshot(), badSnap, 'failed rebuild leaves faces (colors/photoColors/confidences/uncertain) and cube untouched');
    assert.ok(!app.camera.justAssembled, 'no success flag after failure');
    // Fix the sticker: the very next click succeeds (auto orientation too).
    app.camera.faces.L.colors[0] = orig;
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(app.lastOrientation.status, 'unique');
    assert.equal(app.lastOrientation.autoApplied, true);
    assert.deepEqual(app.lastOrientation.rotatedFaces, ['L']);
    assert.deepEqual(app.cube.getFacelets(), truthFacelets);
    assert.equal(app.camera.lastAssembly.reviewFaces.length, 3, 'review faces (D,F,R) recorded, not blocking');
  }

  // 2) Six pending upload photos (no per-face 「采用」 / 「本面无误」) assemble
  //    directly on one click.
  {
    const base = base360Frames();
    const app = makeApp();
    for (const f of ['B', 'U', 'R', 'D', 'L', 'F']) {
      const x = base[f];
      const item = app.addUploadItem(PHOTO_FILES[f], null, x.rgba, x.width, x.height);
      assert.equal(item.detectedFace, f);
    }
    for (const f of CubeCamera.FACE_ORDER) assert.equal(app.camera.faces[f], null, f + ': not adopted yet');
    assert.equal(app.camera.uploads.length, 6);
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(app.camera.lastAssembly.ok, true);
    assert.deepEqual(app.camera.lastAssembly.fromPendingFaces.slice().sort(), CubeCamera.FACE_ORDER.slice().sort(),
      'all six faces sourced from the pending photos');
    assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), TRUTH_STRING);
    assert.equal(app.camera.uploads.length, 0, 'pending list cleared after load');
    assert.equal(app.camera.open, false);
  }

  // 3) Pending photos with two photos pointing at the same face refuse to
  //    auto-assemble (no silent guessing of which one to use).
  {
    const base = base360Frames();
    const app = makeApp();
    for (const f of ['U', 'D', 'F', 'B', 'L', 'R', 'R']) {
      const x = base[f];
      app.addUploadItem(PHOTO_FILES[f], null, x.rgba, x.width, x.height);
    }
    assert.equal(app.camera.uploads.length, 7);
    const before = JSON.stringify(app.cube.getFacelets());
    assert.equal(app.assembleCameraCube(), false, 'duplicate pending face blocks direct assembly');
    assert.ok(app.camera.errors.some((e) => /同面重复|同一面/.test(e)), app.camera.errors.join('|'));
    assert.equal(JSON.stringify(app.cube.getFacelets()), before);
  }
});
