'use strict';
// Real camera photo fixtures (Issue #4 follow-up; two photo sets since
// 2026-12-31).
//
//   tests/samples/set1/cube-*.jpg : six REAL phone-camera photos of a
//     physical cube (all 1536x864 baseline JPEG, shot in the standard guide
//     orientation, in-plane rotation 0 deg).  The cube sits on the left third
//     of a wooden desk with a mouse on the right - NOT centred and NOT on a
//     plain background, so the detector has to locate the face itself.
//   tests/samples/set2/cube-*.jpg : a second real photo set of a different
//     cube state (all 960x720, 4:3).  In several photos the cube's dark
//     plastic frame touches the mouse (the dark connected component merges
//     with it -> the enclosed-sticker "hole" fallback in detectFaceRect is
//     needed), the sticker print is a lemon yellow (hue ~60-95 deg, light
//     saturation) instead of the saturated nominal yellow, and the U / D
//     photos were shot rotated relative to the guide orientation (the
//     manifest records rotations U=1, D=1 clockwise quarter turns).
//
// Ground-truth facelets below were labelled BY HAND from the photos (model
// chart order U,D,F,B,L,R, row-major).  The tests assert the recogniser
// reproduces that fixed ground truth; nothing is derived from the recogniser
// output.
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

const PHOTO_FILES = {
  U: 'cube-white.jpg', D: 'cube-yellow.jpg', F: 'cube-green.jpg',
  B: 'cube-blue.jpg', L: 'cube-orange.jpg', R: 'cube-red.jpg'
};

const SETS = [
  {
    id: 'set1',
    dir: path.join(__dirname, 'samples', 'set1'),
    manifest: path.join(__dirname, 'samples', 'set1', 'real-cube-1.manifest.json'),
    width: 1536, height: 864,
    truth: {
      U: 'DBDUURBLR', D: 'LLRLDFUDB', F: 'BUFUFDRRU',
      B: 'FDRDBRFBU', L: 'DFLBLRFUB', R: 'LFUFRBLLD'
    },
    rotations: { U: 0, D: 0, F: 0, B: 0, L: 0, R: 0 },
    leftLimit: 0.6,
    expectOk: 5, expectReview: 1,
    expectHoles: 0
  },
  {
    id: 'set2',
    dir: path.join(__dirname, 'samples', 'set2'),
    manifest: path.join(__dirname, 'samples', 'set2', 'real-cube-2.manifest.json'),
    width: 960, height: 720,
    truth: {
      U: 'RRUUUBFRB', D: 'UFUUDBBFL', F: 'DBBUFRRLD',
      B: 'RDLRBDLDR', L: 'DLFLLBFFD', R: 'LLUFRUBDF'
    },
    rotations: { U: 1, D: 1, F: 0, B: 0, L: 0, R: 0 },
    leftLimit: 0.65,
    expectOk: 4, expectReview: 2,
    expectHoles: 4
  }
];

function truthFaces(set) {
  const o = {};
  for (const f of CubeCamera.FACE_ORDER) o[f] = set.truth[f].split('');
  return o;
}
function truthString(set) {
  return CubeCamera.FACE_ORDER.map((f) => set.truth[f]).join('');
}

const fullCache = new Map();
function loadFull(set) {
  if (fullCache.has(set.id)) return fullCache.get(set.id);
  const o = {};
  for (const f of CubeCamera.FACE_ORDER) {
    const buf = fs.readFileSync(path.join(set.dir, PHOTO_FILES[f]));
    o[f] = jpegDecode.decodeJpeg(buf);
  }
  fullCache.set(set.id, o);
  return o;
}
const sizeCache = new Map();
function resizedFrames(set, maxSide) {
  const key = set.id + '@' + maxSide;
  if (sizeCache.has(key)) return sizeCache.get(key);
  const full = loadFull(set);
  const o = {};
  for (const f of CubeCamera.FACE_ORDER) {
    const fr = full[f];
    o[f] = maxSide > 0
      ? jpegDecode.resizeRgbaBilinear(fr.rgba, fr.width, fr.height, maxSide)
      : { rgba: fr.rgba, width: fr.width, height: fr.height };
  }
  sizeCache.set(key, o);
  return o;
}
// Raw photos as taken (set2: U/D are rotated relative to the guide).
function base360Frames(set) { return resizedFrames(set, 360); }
// Photos in guide orientation: apply the manifest's pixel rotations.
const guideCache = new Map();
function guideFrames(set, maxSide) {
  const key = set.id + '@' + maxSide + '@guide';
  if (guideCache.has(key)) return guideCache.get(key);
  const base = resizedFrames(set, maxSide);
  const o = {};
  for (const f of CubeCamera.FACE_ORDER) {
    const fr = base[f];
    const rot = set.rotations[f] || 0;
    o[f] = rot ? CubeCamera.rotateRgba(fr.rgba, fr.width, fr.height, rot) : fr;
  }
  guideCache.set(key, o);
  return o;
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
    'cameraUploads', 'cameraUploadList', 'btnCameraAcceptAll', 'btnCameraAssemble',
    'cameraFlash', 'btnCameraSound', 'btnCameraConfirmAsIs']) {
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
  app.cameraCaptureFeedback = function () {};
  return app;
}

for (const set of SETS) {
  test(set.id + ': real photo fixture - six ' + set.width + 'x' + set.height + ' baseline JPEGs and a hand-labelled legal ground truth', () => {
    const full = loadFull(set);
    for (const f of CubeCamera.FACE_ORDER) {
      const fr = full[f];
      assert.equal(fr.width, set.width, f + ': fixture width (' + set.id + ' is ' + set.width + 'x' + set.height + ')');
      assert.equal(fr.height, set.height, f + ': fixture height');
      // JPEG SOF0 (baseline) - the offline decoder does not accept progressive.
      const buf = fs.readFileSync(path.join(set.dir, PHOTO_FILES[f]));
      assert.ok(buf[0] === 0xFF && buf[1] === 0xD8, f + ': JPEG SOI');
    }
    const manifest = realEval.loadManifest(set.manifest);
    assert.equal(manifest.cubes.length, 1);
    const cube = manifest.cubes[0];
    assert.equal(cube.truthString, truthString(set), 'manifest truth matches the hand-labelled fixture');
    for (const f of CubeCamera.FACE_ORDER) {
      assert.equal(cube.rotations[f], set.rotations[f], f + ': manifest rotation matches the photo orientation');
    }
    const out = CubeCamera.assembleCube(truthFaces(set));
    assert.equal(out.ok, true, 'hand-labelled ground truth must be a legal cube: ' + (out.errors || []).join('; '));
    assert.equal(out.faceletString, truthString(set));
  });

  test(set.id + ': real photo detection - off-centre cube on a wooden desk is located (sticker-grid / enclosed-sticker fallback)', () => {
    const full = loadFull(set);
    let holes = 0;
    for (const f of CubeCamera.FACE_ORDER) {
      const fr = full[f];
      const det = CubeCamera.detectFaceRect(fr.rgba, fr.width, fr.height, {});
      assert.equal(det.found, true, f + ': cube face detected');
      assert.ok(det.rect, f + ': rect present');
      assert.ok(det.source === 'sticker-grid' || det.source === 'sticker-holes', f + ': detection source ' + det.source);
      if (det.source === 'sticker-holes') holes++;
      const r = det.rect;
      // The cube is on the left side of the desk; the mouse on the right must
      // not be included and the whole frame must not be returned.
      assert.ok(r.w > 0.2 * fr.width && r.w < 0.5 * fr.width, f + ': face width ratio ' + (r.w / fr.width).toFixed(2));
      assert.ok(r.h > 0.35 * fr.height && r.h < 0.7 * fr.height, f + ': face height ratio ' + (r.h / fr.height).toFixed(2));
      assert.ok(r.x >= 0 && r.x + r.w < set.leftLimit * fr.width, f + ': detected region stays on the left side');
      assert.ok(r.y >= 0 && r.y + r.h <= fr.height, f + ': inside frame');
    }
    assert.equal(holes, set.expectHoles,
      set.id + ': faces whose dark frame merges with the mouse use the enclosed-sticker hole fallback');
  });

  test(set.id + ': real photo recognition (' + set.width + 'x' + set.height + ' guide frames) - 54/54 cells, 6/6 faces, legal rebuild, 1-look CFOP', () => {
    const full = guideFrames(set, 0);
    const u = full.U;
    const uRes = CubeCamera.scanFrame(u.rgba, u.width, u.height, {
      face: 'U', fallbackRect: CubeCamera.defaultGuideRect(u.width, u.height), autoCalibrate: true
    });
    assert.ok(Array.isArray(uRes.whiteBalance) && uRes.whiteBalance.length === 3, 'U face yields a white balance');
    assert.equal(uRes.colors.join(''), set.truth.U, 'U: 9/9 cells');
    assert.notEqual(uRes.status, 'fail');
    for (const f of ['D', 'F', 'B', 'L', 'R']) {
      const fr = full[f];
      const res = CubeCamera.scanFrame(fr.rgba, fr.width, fr.height, {
        face: 'auto', fallbackRect: CubeCamera.defaultGuideRect(fr.width, fr.height),
        whiteBalance: uRes.whiteBalance, autoCalibrate: true, collectCandidates: true
      });
      assert.equal(res.face, f, f + ': centre colour identifies the face automatically');
      assert.equal(res.colors.join(''), set.truth[f], f + ': 9/9 cells match hand-labelled truth');
      assert.notEqual(res.status, 'fail', f + ': never fails (ok or review only)');
      if (res.status === 'ok') {
        assert.equal((res.lowConfidence || []).length, 0, f + ': ok face has no low-confidence cells');
        assert.ok(res.minConfidence >= CubeCamera.CONFIDENCE_MIN, f + ': ok face confidence above threshold');
      } else {
        assert.equal(res.status, 'review', f + ': uncertain cells keep the face in review');
        assert.ok((res.lowConfidence || []).length > 0, f + ': review lists the low-confidence cells');
      }
    }
    // All six recognitions assemble into the exact hand-labelled legal cube
    // and solve with the 1-look CFOP contract.
    const out = CubeCamera.assembleCube(truthFaces(set));
    assert.equal(out.ok, true);
    assert.equal(CubeCamera.faceletString(out.model.getFacelets()), truthString(set));
    const solvedModel = out.model.clone();
    const solve = CubeSolverCFOP.solve(solvedModel);
    assert.equal(solve.ok, true, 'CFOP solves the reconstructed real state');
    assert.equal(solve.llPath, '1look', '1-look OLL/PLL contract');
    solvedModel.applySequence(solve.moves);
    assert.equal(solvedModel.isSolved(), true, 'solution solves the cube');
  });

  test(set.id + ': offline harness - browser upload scale (360) and full resolution both reach truth end-to-end', () => {
    const expectOkRate = Math.round((set.expectOk / 6) * 10000) / 10000;
    const expectReviewRate = Math.round((set.expectReview / 6) * 10000) / 10000;
    for (const [label, opts] of [['360 upload path', { solve: true }], ['full resolution', { uploadMaxSide: 0, solve: true }]]) {
      const r = realEval.evaluateDataset(set.manifest, opts);
      assert.equal(r.runs, 1, label);
      assert.equal(r.cells, 54, label);
      assert.equal(r.cellAccuracy, 1, label + ': 54/54 cells');
      assert.equal(r.faceDetectAccuracy, 1, label + ': 6/6 face identities');
      assert.equal(r.faceAllCorrectRate, 1, label + ': 6/6 faces have all 9 cells correct');
      assert.equal(r.faceOkRate, expectOkRate, label + ': ' + set.expectOk + '/6 faces auto-ok');
      assert.equal(r.faceReviewRate, expectReviewRate, label + ': ' + set.expectReview + '/6 faces in review (not an error rate)');
      assert.equal(r.faceFailRate, 0, label + ': 0 fail faces');
      assert.equal(r.full54ColorRate, 1, label);
      assert.equal(r.full54Rate, 1, label);
      assert.equal(r.legalRebuildRate, 1, label + ': legal Cubie rebuild equals the hand-labelled truth');
      assert.equal(r.legalWrongRuns, 0, label + ': never a legal-but-wrong rebuild');
      assert.equal(r.silentWrongFaces, 0, label + ': never an auto-ok face with wrong cells');
      assert.equal(r.solveOkOnLegalRate, 1, label + ': CFOP solves it');
      assert.equal(r.truthEndToEndRate, 1, label);
      assert.equal(r.statusCounts.fail, 0, label + ': no face fails');
      assert.equal(r.statusCounts.ok, set.expectOk, label + ': ok faces');
      assert.equal(r.statusCounts.review, set.expectReview, label + ': review faces');
    }
  });
}

for (const set of SETS) {
  test(set.id + ': real photo upload UI flow - shuffled import, review faces marked but not blocking, legal 3D + 1-look solve', () => {
    const fr = guideFrames(set, 360);
    const truthModel = CubeCamera.assembleCube(truthFaces(set)).model;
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
      assert.equal(items.U.result.colors.join(''), set.truth.U, 'U pending preview 9/9 matches truth');
      assert.equal(app.acceptAllUploads(), 6, 'all six photos adopted in one batch');
      assert.equal(app.camera.uploads.length, 0);
      let reviewFaces = [];
      for (const f of CubeCamera.FACE_ORDER) {
        const e = app.camera.faces[f];
        assert.ok(e, f + ': face stored');
        assert.equal(e.colors.join(''), set.truth[f], f + ': stored colour grid matches truth');
        assert.notEqual(e.status, 'fail');
        if (e.status === 'ok') {
          assert.deepEqual(e.lowConfidence, [], f + ': auto-ok has no low-confidence cells');
        } else {
          assert.equal(e.status, 'review');
          assert.ok(e.lowConfidence.length > 0);
          reviewFaces.push(f);
        }
      }
      assert.equal(reviewFaces.length, set.expectReview, 'review faces are marked as review (three-state contract intact)');
      // Low-confidence cells are marked but do NOT block - one click on the
      // rebuild entry, no per-face confirmation click.
      assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
      assert.equal(app.camera.lastAssembly.ok, true);
      assert.deepEqual(app.camera.lastAssembly.reviewFaces.slice().sort(), reviewFaces.slice().sort(), 'review faces recorded');
      for (const f of app.camera.lastAssembly.reviewFaces) {
        assert.ok(app.camera.lastAssembly.lowConfidenceCells.some((c) => c.face === f), f + ': low-confidence cells recorded');
      }
      if (reviewFaces.length) assert.ok(/低置信度/.test(app.lastToast || ''), 'toast surfaces review faces: ' + app.lastToast);
      // Upload photos are orientation-untrusted: the rebuild entry always runs
      // the joint orientation search (Issue #4 P0: legal as-is != unique); for
      // these guide-oriented sets the unique legal state needs zero turns.
      assert.equal(app.lastOrientation.status, 'unique', 'guide-oriented photos: unique orientation, no rotation');
      assert.equal(app.lastOrientation.autoApplied, false);
      assert.deepEqual(app.lastOrientation.rotatedFaces, []);
      assert.equal(app.lastOrientation.distinctStates, 1);
      assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), truthString(set), 'reconstructed 3D cube equals truth');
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

  test(set.id + ': scanned grid single-face rotation inference restores a rotated face built from real recognition', () => {
    const faces = truthFaces(set);
    faces.F = CubeCamera.rotateGrid(faces.F, 1);
    assert.notEqual(faces.F.join(''), set.truth.F);
    const r = CubeCamera.resolveFaceRotation(faces, 'F');
    assert.equal(r.status, 'unique', 'exactly one rotation candidate is legal for this real state');
    assert.equal(r.selected.turns, 3, 'counter-rotation of 90 deg CW is 270 deg CW');
    assert.equal(r.selected.faces.F.join(''), set.truth.F, 'restored face matches truth');
    const out = CubeCamera.assembleCube(r.selected.faces);
    assert.equal(out.ok, true);
    assert.equal(CubeCamera.faceletString(out.model.getFacelets()), truthString(set));
  });

  test(set.id + ': real JPEG pixels rotated 180/90/270 on every face - FIRST click loads the exact truth via auto orientation inference', () => {
    const truthModel = CubeCamera.assembleCube(truthFaces(set)).model;
    const truthFacelets = truthModel.getFacelets();
    const uploadOrder = ['B', 'U', 'R', 'D', 'L', 'F'];
    const cases = [];
    for (const face of CubeCamera.FACE_ORDER) cases.push({ face, turns: 2, deg: 180 });
    for (const face of CubeCamera.FACE_ORDER) {
      cases.push({ face, turns: 1, deg: 90 });
      cases.push({ face, turns: 3, deg: 270 });
    }
    const base = guideFrames(set, 360);
    let passed = 0;
    for (const c of cases) {
      const frames = {};
      for (const f of CubeCamera.FACE_ORDER) {
        const fr = base[f];
        frames[f] = f === c.face ? CubeCamera.rotateRgba(fr.rgba, fr.width, fr.height, c.turns) : fr;
      }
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
      assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), truthString(set), c.face + ' x' + c.deg + ': 54 facelets equal truth');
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
    assert.equal(passed, cases.length, set.id + ': all 18 pixel-rotation cases passed on the first click');
  });

  test(set.id + ': rebuild is atomic - illegal data leaves scanned faces + cube untouched, fix + retry succeeds, pending photos assemble in one click', () => {
    const truthModel = CubeCamera.assembleCube(truthFaces(set)).model;
    const truthFacelets = truthModel.getFacelets();

    // 1) Orange (L) photo pixels rotated 180 deg, then one recognised sticker
    //    corrupted -> first click fails atomically; fixing it and clicking
    //    again succeeds on that click.
    {
      const base = guideFrames(set, 360);
      const frames = {};
      for (const f of CubeCamera.FACE_ORDER) {
        const fr = base[f];
        frames[f] = f === 'L' ? CubeCamera.rotateRgba(fr.rgba, fr.width, fr.height, 2) : fr;
      }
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
      // Review faces are recorded exactly as stored (rotating one face can
      // leave another face conservatively in review until the whole-cube
      // constraint disambiguates it) and never block the load.  Capture the
      // stored status before the successful load clears the capture session.
      const storedReview = CubeCamera.FACE_ORDER.filter((f) => {
        const e = app.camera.faces[f];
        return e && e.status !== 'ok';
      });
      assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
      assert.equal(app.lastOrientation.status, 'unique');
      assert.equal(app.lastOrientation.autoApplied, true);
      assert.deepEqual(app.lastOrientation.rotatedFaces, ['L']);
      assert.deepEqual(app.cube.getFacelets(), truthFacelets);
      assert.deepEqual(app.camera.lastAssembly.reviewFaces.slice().sort(), storedReview.slice().sort(),
        set.id + ': every review face is recorded, not blocking');
      assert.ok(app.camera.lastAssembly.reviewFaces.length >= set.expectReview,
        set.id + ': at least the guide review faces are marked');
    }

    // 2) Six pending upload photos (no per-face 「采用」 / 「本面无误」) assemble
    //    directly on one click.
    {
      const base = guideFrames(set, 360);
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
      assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), truthString(set));
      assert.equal(app.camera.uploads.length, 0, 'pending list cleared after load');
      assert.equal(app.camera.open, false);
    }

    // 3) Pending photos with two photos pointing at the same face refuse to
    //    auto-assemble (no silent guessing of which one to use).
    {
      const base = guideFrames(set, 360);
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

  test(set.id + ': camera-source real pixels rotated 90/180/270 around the face normal stay orientation-untrusted and the rebuild entry auto-corrects them (Issue #4 P1-A)', () => {
    // Issue #4 P1-A (2026-12-31 16:24Z review): the on-screen guide (square box
    // + "colour up" text) is not an observable roll marker, so a live camera
    // frame of a face rolled 90/180/270 deg still looks like a perfectly valid
    // face.  Camera-sourced entries must therefore be orientation-untrusted
    // and the rebuild entry must run the joint orientation search on the real
    // JPEG pixels.
    const base = guideFrames(set, 360);
    const target = 'F'; // side face: model order == photo order, no mirroring
    for (const turns of [1, 2, 3]) {
      const app = makeApp();
      for (const f of CubeCamera.FACE_ORDER) {
        const fr = base[f];
        const rotated = f === target ? CubeCamera.rotateRgba(fr.rgba, fr.width, fr.height, turns) : null;
        const rgba = rotated ? rotated.rgba : fr.rgba;
        const w = rotated ? rotated.width : fr.width;
        const h = rotated ? rotated.height : fr.height;
        // Camera-source entry from the real JPEG pixels: the live capture
        // pipeline stores scanFrame() results as source 'camera'.
        const res = CubeCamera.scanFrame(rgba, w, h, {
          face: f, upFace: CubeCamera.GUIDE_UP[f], knownCenter: f,
          fallbackRect: CubeCamera.defaultGuideRect(w, h),
          whiteBalance: app.camera.whiteBalance || null, autoCalibrate: true
        });
        assert.notEqual(res.status, 'fail', f + ' x' + turns + ': scan ok (' + res.status + ')');
        const e = app.cameraEntryFromScan(res, 'camera');
        app.cameraStoreFace(f, e, res.whiteBalance);
        const st = app.camera.faces[f];
        assert.ok(st, f + ' x' + turns + ': face entry present');
        assert.equal(st.source, 'camera', f + ': source is camera');
        assert.equal(st.orientationSource, 'camera', f + ': orientation source camera');
        assert.equal(st.orientationTrusted, false, f + ': camera frames are not marked orientation-trusted');
        assert.equal(app.cameraFaceOrientationTrusted(st), false, f + ': trust helper agrees');
        const expectOdd = f === target ? set.truth[target] : set.truth[f];
        const expectCols = f === target ? CubeCamera.rotateGrid(expectOdd.split(''), turns).join('') : expectOdd;
        assert.equal(st.colors.join(''), expectCols, f + ' x' + turns + ': captured colours' + (f === target ? ' are the rolled grid' : ' match truth'));
      }
      // No fast path: the rebuild entry runs the full joint orientation search
      // (4096 combos) and adopts the unique legal state, rotating the rolled
      // face back to the hand-labelled truth.
      assert.equal(app.assembleCameraCube(), true, 'x' + turns + ': ' + app.camera.errors.join('|'));
      assert.equal(app.lastOrientation.status, 'unique', 'x' + turns + ': unique orientation state');
      assert.equal(app.lastOrientation.orientationTrusted, false, 'x' + turns + ': camera faces stay untrusted');
      assert.equal(app.lastOrientation.totalCombos, 4096, 'x' + turns + ': joint search ran although as-is was legal');
      assert.equal(app.lastOrientation.autoApplied, true, 'x' + turns + ': rolled face auto-rotated back');
      assert.deepEqual(app.lastOrientation.rotatedFaces, [target], 'x' + turns + ': only the rolled face rotated');
      assert.equal(app.lastOrientation.turns[target], (4 - turns) % 4, 'x' + turns + ': correction turn');
      assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), truthString(set), 'x' + turns + ': cube equals the hand-labelled truth');
    }
  });
}

test('set2: RAW photos (U/D rotated relative to the guide) rebuild through the one-click orientation inference and solve', () => {
  const set = SETS[1];
  const fr = base360Frames(set);
  const app = makeApp();
  for (const f of ['B', 'U', 'R', 'D', 'L', 'F']) {
    const x = fr[f];
    const item = app.addUploadItem(PHOTO_FILES[f], null, x.rgba, x.width, x.height);
    assert.equal(item.detectedFace, f, f + ': face identity from the centre sticker');
  }
  assert.equal(app.acceptAllUploads(), 6);
  assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
  assert.equal(app.lastOrientation.status, 'unique', 'unique legal orientation combination');
  assert.equal(app.lastOrientation.autoApplied, true, 'orientation auto-applied');
  assert.ok(app.lastOrientation.turns.U !== 0 && app.lastOrientation.turns.D !== 0,
    'U and D are rotated relative to the guide: ' + JSON.stringify(app.lastOrientation.turns));
  assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), truthString(set));
  const solve = CubeSolverCFOP.solve(app.cube);
  assert.equal(solve.ok, true);
  assert.equal(solve.llPath, '1look');
  const check = app.cube.clone();
  check.applySequence(solve.moves);
  assert.equal(check.isSolved(), true);
});
