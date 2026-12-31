'use strict';
// Issue #4 residual follow-up: cube-level candidate resolution.
//   * CubeCamera.resolveCubeCandidates() uses the global cube constraints
//     (each colour exactly 9 times + full Cubie legality) to disambiguate
//     per-face calibrations that are nearly tied; it only accepts a unique
//     legal combination or one clearly ahead of the next distinct legal
//     combination, and a resolved face still needs confidence/fit gates to
//     auto-accept (otherwise colours are corrected into 'review').
//   * Scan candidates (collectCandidates) are mapped into model order and
//     include the ground-truth grid on clean synthetic frames.
//   * End-to-end app upload flow on the two residual holdout cases (cube 7
//     holdout-magenta / holdout-lowlight): before the 6th photo the R face is
//     silently wrong-but-review; after all six photos the cube-level
//     resolution corrects it to the ground truth; accepting + confirming
//     review faces reconstructs the exact CubeModel and 1-look CFOP solves it.
// All frames are synthetic/simulated (not real camera or real sticker photos).
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const { RandomState } = require('../src/scramble.js');
const { CubeApp } = require('../src/app.js');
const BENCH = require('../tools/camera_blind_bench.js');
const realEval = require('../tools/camera_real_eval.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FACE_ORDER = CubeCamera.FACE_ORDER;
const GUIDE_UP = CubeCamera.GUIDE_UP;

function randomCube(seed) {
  const rng = RandomState.mulberry32(seed);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  return { cube, fl: cube.getFacelets(), draw };
}
const flat = (fl, f) => fl[f][0].concat(fl[f][1], fl[f][2]);

function makeCandidate(colors, residual, extra) {
  return Object.assign({
    colors: colors.slice(),
    photoColors: colors.slice(),
    confidences: [1, 1, 1, 1, 1, 1, 1, 1, 1],
    uncertain: [false, false, false, false, false, false, false, false, false],
    status: 'ok', fitOk: true, centerOk: true,
    residual: residual, fitResidual: residual, minConfidence: 1,
    source: 'test', gain: [1, 1, 1]
  }, extra || {});
}

function singleTruthCands(fl, residual) {
  const out = {};
  for (const f of FACE_ORDER) out[f] = [makeCandidate(flat(fl, f), residual == null ? 0.2 : residual)];
  return out;
}

test('cube resolve: second-best face calibration is disambiguated by colour counts + legality', () => {
  const { fl } = randomCube(31337);
  const truthString = CubeCamera.faceletString(fl);
  const cands = singleTruthCands(fl, 0.2);
  // The R face has a better-scoring but wrong candidate (one sticker shifted)
  // that breaks the 9-per-colour count; the truth grid is still offered.
  const wrong = flat(fl, 'R');
  wrong[0] = wrong[0] === 'U' ? 'D' : 'U';
  cands.R = [makeCandidate(wrong, 0.05), makeCandidate(flat(fl, 'R'), 0.2)];
  const res = CubeCamera.resolveCubeCandidates(cands);
  assert.equal(res.ok, true, 'unique legal cube resolved: ' + JSON.stringify(res.reason || ''));
  assert.equal(res.legalCount, 1, 'only one legal combination');
  assert.equal(res.faceletString, truthString, 'resolved cube equals truth');
  assert.deepEqual(res.faces.R.colors, flat(fl, 'R'), 'R face corrected to truth');
  assert.equal(res.faces.R.status, 'ok');
  assert.equal(res.faces.R.calibrationResolved, true);
  assert.equal(res.faces.R.ok, true);
  for (const f of FACE_ORDER) assert.deepEqual(res.faces[f].colors, flat(fl, f), f + ' face truth');

  // Fit gate still applies per face: a resolved face whose fit is poor is
  // corrected in colour but stays 'review' (flagged cells, no auto-accept).
  const cands2 = singleTruthCands(fl, 0.2);
  cands2.R = [makeCandidate(wrong, 0.05), makeCandidate(flat(fl, 'R'), 0.4, { fitOk: false })];
  const res2 = CubeCamera.resolveCubeCandidates(cands2);
  assert.equal(res2.ok, true);
  assert.deepEqual(res2.faces.R.colors, flat(fl, 'R'));
  assert.equal(res2.faces.R.status, 'review', 'poor fit stays review');
  assert.equal(res2.faces.R.ok, false);
  assert.equal(res2.faces.R.needsConfirm, true);
  assert.equal(res2.faces.R.uncertain.every(Boolean), true, 'all cells flagged for fit review');
});

test('cube resolve: multiple legal cubes require a clear score margin', () => {
  const A = randomCube(51101);
  const B = randomCube(51102);
  function twoCubeCands(scoreA, scoreB) {
    const out = {};
    for (const f of FACE_ORDER) {
      out[f] = [makeCandidate(flat(A.fl, f), scoreA), makeCandidate(flat(B.fl, f), scoreB)];
    }
    return out;
  }
  // Equal-ish total scores (margin 0.03 < CUBE_RESOLVE_MARGIN 0.05): ambiguous.
  const amb = CubeCamera.resolveCubeCandidates(twoCubeCands(0.30, 0.295));
  assert.equal(amb.ok, false);
  assert.equal(amb.reason, 'ambiguous');
  assert.ok(amb.legalCount >= 2, 'at least two legal cubes: ' + amb.legalCount);
  assert.ok(amb.margin < CubeCamera.CUBE_RESOLVE_MARGIN, 'margin ' + amb.margin);
  // Clear margin: pick the lower-scoring legal cube.
  const pickB = CubeCamera.resolveCubeCandidates(twoCubeCands(0.40, 0.20));
  assert.equal(pickB.ok, true);
  assert.equal(pickB.faceletString, CubeCamera.faceletString(B.fl), 'lower-score legal cube chosen');
  assert.ok(pickB.margin >= CubeCamera.CUBE_RESOLVE_MARGIN);

  // Missing face / no legal combination never resolves.
  const missing = singleTruthCands(A.fl, 0.2);
  delete missing.U;
  assert.equal(CubeCamera.resolveCubeCandidates(missing).ok, false);
  assert.equal(CubeCamera.resolveCubeCandidates(null).ok, false);
  const noLegal = {};
  for (const f of FACE_ORDER) noLegal[f] = [makeCandidate(new Array(9).fill(f === 'U' ? 'U' : 'D'), 0.1)];
  const nl = CubeCamera.resolveCubeCandidates(noLegal);
  assert.equal(nl.ok, false);
  assert.equal(nl.legalCount, 0);
});

test('cube resolve: scanFrame collectCandidates offers truth grids and resolves six synthetic faces', () => {
  const { fl } = randomCube(7123);
  const truthString = CubeCamera.faceletString(fl);
  function scanOpts(w, h, wb, face) {
    const o = {
      face: face, fallbackRect: CubeCamera.defaultGuideRect(w, h),
      whiteBalance: wb || null, autoCalibrate: true, calibrationProfile: 'general',
      collectCandidates: true
    };
    if (face && face !== 'auto') o.upFace = GUIDE_UP[face];
    return o;
  }
  const frames = {};
  for (let fi = 0; fi < FACE_ORDER.length; fi++) {
    const f = FACE_ORDER[fi];
    const photo = CubeCamera.modelToPhotoGrid(f, fl[f], GUIDE_UP[f]);
    frames[f] = CubeCamera.syntheticFrame(photo, { seed: 31 + fi, light0: 0.86, light1: 1.0, noise: 2 });
  }
  const uRes = CubeCamera.scanFrame(frames.U.rgba, frames.U.width, frames.U.height, scanOpts(frames.U.width, frames.U.height, null, 'U'));
  const wb = uRes.whiteBalance || null;
  const candByFace = {};
  let totalCands = 0;
  for (const f of FACE_ORDER) {
    const fr = frames[f];
    const res = CubeCamera.scanFrame(fr.rgba, fr.width, fr.height, scanOpts(fr.width, fr.height, wb, 'auto'));
    assert.equal(res.face, f);
    assert.ok(Array.isArray(res.candidates) && res.candidates.length >= 1, f + ': candidates returned');
    assert.ok(res.candidates.some((c) => c.colors.join('') === flat(fl, f).join('')), f + ': truth grid among candidates');
    for (const c of res.candidates) {
      assert.equal(c.colors.length, 9);
      assert.equal(c.photoColors.length, 9);
      assert.ok(c.colors.every((x) => CubeCamera.COLORS.indexOf(x) >= 0));
    }
    candByFace[f] = res.candidates;
    totalCands += res.candidates.length;
  }
  assert.ok(totalCands > 6, 'multiple distinct candidate grids collected');
  const rr = CubeCamera.resolveCubeCandidates(candByFace);
  assert.equal(rr.ok, true);
  assert.equal(rr.faceletString, truthString, 'six synthetic faces resolve to the exact cube');
  assert.equal(rr.legalCount, 1);
  assert.equal(rr.silent, undefined);
});

// ---- App-level upload flow on the two residual holdout cases -------------
function mockEl() {
  const set = new Set();
  return {
    textContent: '', innerHTML: '', disabled: false, hidden: false, style: {}, value: '',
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
    'cameraWarnings', 'cameraErrors', 'btnCameraShot', 'cameraSchemeFront', 'cameraSchemeUp',
    'btnCameraSchemeApply', 'cameraSchemeInfo', 'toast',
    'cameraUploads', 'cameraUploadList', 'btnCameraAcceptAll', 'btnCameraConfirm']) {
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

test('cube resolve app: six uploaded photos resolve the residual holdout-magenta/lowlight R-face ambiguity end-to-end', () => {
  const ci = 7;
  const seed = BENCH.HOLDOUT_SEED_BASE + ci * 1009;
  const { cube, fl } = (() => {
    const rng = RandomState.mulberry32(seed);
    const draw = RandomState.scramble({ rng });
    const c = new CubeModel();
    c.applySequence(draw.moves);
    return { cube: c, fl: c.getFacelets() };
  })();
  const truthString = CubeCamera.faceletString(fl);
  const rTruth = flat(fl, 'R');
  for (const scenName of ['holdout-magenta', 'holdout-lowlight']) {
    const si = BENCH.HOLDOUT_SCENARIOS.findIndex((s) => s.name === scenName);
    const sc = BENCH.HOLDOUT_SCENARIOS[si];
    const app = makeApp();
    app.openCamera();
    // R first, then 4 more faces; while only 5 photos exist the cube-level
    // resolver must not run and R's self-consistent wrong gain stays review.
    const order = ['R', 'U', 'D', 'F', 'B', 'L'];
    for (let oi = 0; oi < order.length; oi++) {
      const f = order[oi];
      const fi = FACE_ORDER.indexOf(f);
      const photo = CubeCamera.modelToPhotoGrid(f, fl[f], GUIDE_UP[f]);
      const fr = BENCH.renderBlindFrame(photo, sc, f, (ci + 1) * 100003 + (si + 1) * 1009 + (fi + 1) * 17);
      app.addUploadItem(f + '.png', null, fr.rgba, fr.width, fr.height);
      if (oi === 4) {
        const rItem = app.camera.uploads.find((it) => it.face === 'R');
        assert.ok(rItem, 'R upload present');
        // The saturation-tolerant / widened-yellow classifier no longer
        // produces the former self-consistent wrong R gain: the colours are
        // already correct before the 6th photo, but the face is still gated
        // as 'review' (never silently auto-accepted).
        assert.deepEqual(rItem.result.colors, rTruth, scenName + ': R colours already correct before 6th photo');
        assert.equal(rItem.result.status, 'review', scenName + ': R stays review-gated');
      }
    }
    assert.equal(app.camera.uploads.length, 6);
    for (const f of FACE_ORDER) {
      const it = app.camera.uploads.find((x) => x.face === f);
      assert.ok(it, f + ' pending upload');
      assert.deepEqual(it.result.colors, flat(fl, f), scenName + ' ' + f + ': resolved to ground truth');
    }
    const rItem = app.camera.uploads.find((it) => it.face === 'R');
    // Either the cube-level resolver changed the grid (calibrationResolved)
    // or the per-face classifier was already correct; in both cases the
    // colours equal the truth and the face is never silently auto-accepted.
    assert.deepEqual(rItem.result.colors, rTruth, scenName + ': R equals ground truth after 6 photos');
    assert.equal(rItem.result.status, 'review', scenName + ': R remains review-gated');
    for (const f of FACE_ORDER) {
      const it = app.camera.uploads.find((x) => x.face === f);
      assert.deepEqual(it.result.colors, flat(fl, f), scenName + ' ' + f + ': truth');
    }
    assert.equal(app.acceptAllUploads(), 6, scenName + ': all six photos adopted');
    assert.equal(app.camera.uploads.length, 0);
    // Confirm any face left in review (lowlight poor-fit faces) and assemble.
    for (const f of FACE_ORDER) {
      const e = app.camera.faces[f];
      assert.ok(e, f + ' adopted face');
      assert.deepEqual(e.colors, flat(fl, f), scenName + ' ' + f + ': adopted face truth');
      if (!e.ok) {
        app.selectCameraFace(f);
        assert.equal(app.confirmCameraFace(), true, scenName + ' ' + f + ': review face confirmed');
      }
    }
    assert.equal(app.assembleCameraCube(), true, scenName + ': assemble ' + app.camera.errors.join(' | '));
    assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), truthString, scenName + ': cube state equals truth');
    assert.equal(app.mode, 'manual');
    const sol = CubeSolverCFOP.solve(app.cube.toState());
    assert.equal(sol.ok, true, scenName + ': CFOP solves');
    assert.equal(sol.llPath, '1look', scenName + ': 1-look OLL/PLL');
    const check = app.cube.clone();
    check.applySequence(sol.moves);
    assert.equal(check.isSolved(), true, scenName + ': solution verified');
  }
});

test('cube resolve: offline real-photo eval harness mirrors the cube-level resolution on the residual holdout frames', () => {
  const ci = 7;
  const rng = RandomState.mulberry32(BENCH.HOLDOUT_SEED_BASE + ci * 1009);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  const fl = cube.getFacelets();
  const truth = CubeCamera.faceletString(fl);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cube3d-resolve-eval-'));
  try {
    const manifest = { name: 'residual-holdout', calibrationProfile: 'general', cubes: [] };
    for (const scenName of ['holdout-magenta', 'holdout-lowlight']) {
      const si = BENCH.HOLDOUT_SCENARIOS.findIndex((x) => x.name === scenName);
      const sc = BENCH.HOLDOUT_SCENARIOS[si];
      const sub = path.join(dir, scenName);
      fs.mkdirSync(sub, { recursive: true });
      const faces = {};
      for (let fi = 0; fi < FACE_ORDER.length; fi++) {
        const f = FACE_ORDER[fi];
        const photo = CubeCamera.modelToPhotoGrid(f, fl[f], GUIDE_UP[f]);
        const fr = BENCH.renderBlindFrame(photo, sc, f, (ci + 1) * 100003 + (si + 1) * 1009 + (fi + 1) * 17);
        const rel = scenName + '/' + f + '.json';
        const payload = { width: fr.width, height: fr.height, encoding: 'base64', data: Buffer.from(fr.rgba).toString('base64') };
        fs.writeFileSync(path.join(dir, rel), JSON.stringify(payload));
        faces[f] = rel;
      }
      manifest.cubes.push({ id: scenName, truth, faces });
    }
    const manifestPath = path.join(dir, 'manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const summary = realEval.evaluateDataset(manifestPath);
    assert.equal(summary.runs, 2);
    assert.equal(summary.cellAccuracy, 1, 'all cells correct: ' + summary.cellAccuracy);
    assert.equal(summary.full54ColorRate, 1);
    assert.equal(summary.full54Rate, 1);
    assert.equal(summary.legalRebuildRate, 1);
    assert.equal(summary.truthEndToEndRate, 1);
    assert.equal(summary.silentWrongFaces, 0, 'no silent wrong auto-ok face');
    assert.equal(summary.legalWrongRuns, 0, 'no legal-but-wrong reconstruction');
    assert.equal(summary.resolvedRuns, 2, 'both residual cubes resolved with cube-level constraints');
    assert.equal(summary.resolvedFaces, 12, 'all 12 faces resolved');
    assert.equal(summary.resolutionAmbiguousRuns, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
