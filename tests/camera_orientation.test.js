'use strict';
// Issue #4 P0/P1/P2: joint six-face in-plane orientation inference.
//
//   * CubeCamera.resolveCubeOrientation(): enumerates 0/90/180/270 for a set
//     of unknown faces (default all six, max 4^6 = 4096) with edge/corner
//     topology pruning and runs every survivor through the full assembleCube
//     legality gate.  Unique -> selected; zero -> none; several distinct legal
//     states -> ambiguous (never pick one); search budget hit -> incomplete
//     (never claim unique).  Orientation inference cannot fix colour errors.
//   * CubeApp.assembleCameraCube(): orientation inference is a black-box step
//     of the rebuild entry (no explicit auto-rotate click needed); as-is legal
//     states are accepted unchanged, otherwise only a unique inferred state is
//     adopted, everything else fails closed.
// All cubes here are deterministic synthetic WCA Random States (no camera).
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { CubeApp } = require('../src/app.js');
const { RandomState } = require('../src/scramble.js');

const FACE_ORDER = CubeCamera.FACE_ORDER; // U D F B L R

function randomCubeModel(seed) {
  const rng = RandomState.mulberry32(seed);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  return cube;
}
function facesFromModel(model) {
  const fl = model.getFacelets();
  const out = {};
  for (const f of FACE_ORDER) out[f] = fl[f][0].concat(fl[f][1], fl[f][2]);
  return out;
}
function rotateFaces(faces, picks) {
  const out = {};
  for (const f of FACE_ORDER) out[f] = faces[f].slice();
  for (const f of Object.keys(picks)) out[f] = CubeCamera.rotateGrid(out[f], picks[f]);
  return out;
}
function shuffledFaces(rng, k) {
  const arr = FACE_ORDER.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr.slice(0, k);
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
    'btnCameraAutoRotate', 'btnCameraAssemble', 'btnCameraConfirmAsIs']) {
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
    whiteBalance: null, status: '', errors: [], source: null,
    sound: false, feedbackLog: []
  };
  app.toast = function (m) { app.lastToast = m; };
  app.updateHUD = function () {};
  return app;
}

function fillFacesFromModel(app, model, rotatedPicks) {
  const fl = model.getFacelets();
  for (const f of FACE_ORDER) {
    const colors = fl[f][0].concat(fl[f][1], fl[f][2]);
    const k = (rotatedPicks && rotatedPicks[f]) || 0;
    const grid = k ? CubeCamera.rotateGrid(colors, k) : colors;
    app.camera.faces[f] = {
      colors: grid,
      photoColors: CubeCamera.modelToPhotoGrid(f, grid, CubeCamera.GUIDE_UP[f]),
      ok: true, status: 'ok', needsConfirm: false, lowConfidence: [],
      centerOk: true, blurred: false, warnings: [],
      confidences: new Array(9).fill(1), uncertain: new Array(9).fill(false),
      centerFixed: true, source: 'camera'
    };
  }
}

test('orientation matrix (P0/P1/P2): 1..6 unknown faces are inferred uniquely to the truth state', () => {
  const rng = RandomState.mulberry32(2026123101);
  const plan = [
    { k: 1, trials: 8 }, { k: 2, trials: 6 }, { k: 3, trials: 5 },
    { k: 4, trials: 3 }, { k: 5, trials: 2 }, { k: 6, trials: 2 }
  ];
  let uniqueTotal = 0, trialsTotal = 0;
  for (const step of plan) {
    for (let t = 0; t < step.trials; t++) {
      trialsTotal++;
      const model = randomCubeModel(0x5eed0000 + step.k * 1000 + t);
      const truthFaces = facesFromModel(model);
      const truthString = CubeCamera.faceletString(truthFaces);
      const pick = shuffledFaces(rng, step.k);
      const picks = {};
      for (const f of pick) picks[f] = 1 + Math.floor(rng() * 3); // 1..3 quarter turns
      const rotated = rotateFaces(truthFaces, picks);
      // Precondition: the rotated scan is not already legal (except impossible accident)
      assert.equal(CubeCamera.assembleCube(rotated).ok, false,
        'k=' + step.k + ': rotated faces are not legal as-is');
      const r = CubeCamera.resolveCubeOrientation(rotated, { unknownFaces: pick });
      assert.equal(r.complete, true, 'k=' + step.k + ': search completed');
      assert.equal(r.totalCombos, Math.pow(4, step.k), 'k=' + step.k + ': search space 4^k');
      if (r.status === 'unique') {
        uniqueTotal++;
        assert.equal(r.distinctStates, 1);
        assert.equal(r.ok, true);
        assert.ok(r.selected, 'k=' + step.k + ': selected');
        for (const f of pick) {
          assert.equal(r.selected.turns[f], (4 - picks[f]) % 4,
            'k=' + step.k + ' ' + f + ': inferred correction turn');
          assert.equal(r.selected.degrees[f], ((4 - picks[f]) % 4) * 90);
        }
        for (const f of FACE_ORDER) {
          if (!pick.includes(f)) assert.equal(r.selected.turns[f], 0, f + ': known face stays at 0 deg');
          assert.deepEqual(r.selected.faces[f], truthFaces[f], f + ': 9 cells equal truth');
        }
        assert.equal(r.selected.faceletString, truthString, 'k=' + step.k + ': 54 facelets equal truth');
        assert.deepEqual(r.selected.model.getFacelets(), model.getFacelets(),
          'k=' + step.k + ': Cubie rebuild readback equals truth');
      } else {
        // Rare symmetric states may have several distinct legal orientations;
        // the contract is fail closed: nothing selected, truth is legal.
        assert.equal(r.status, 'ambiguous');
        assert.equal(r.ok, false);
        assert.equal(r.selected, null, 'ambiguous -> never pick one');
        assert.ok(r.legal.some((l) => l.faceletString === truthString),
          'truth orientation must be among the legal candidates');
      }
    }
  }
  assert.equal(uniqueTotal, trialsTotal, 'all matrix states resolved uniquely');
});

test('full six-face search: correctly oriented random states are unique with topology pruning', () => {
  for (let t = 0; t < 8; t++) {
    const model = randomCubeModel(0xabc000 + t);
    const truthFaces = facesFromModel(model);
    const r = CubeCamera.resolveCubeOrientation(truthFaces); // all six unknown
    assert.equal(r.status, 'unique', 'trial ' + t);
    assert.equal(r.complete, true);
    assert.equal(r.totalCombos, 4096);
    assert.equal(r.distinctStates, 1);
    for (const f of FACE_ORDER) assert.equal(r.selected.turns[f], 0, 'as-is orientation kept');
    assert.equal(r.selected.faceletString, CubeCamera.faceletString(truthFaces));
    // Topology pruning skips most of the 4^6 space (naive = 4096 leaves / 1365 internal nodes).
    assert.ok(r.searchedCombos < 4096, 'pruned leaves: ' + r.searchedCombos);
    assert.ok(r.nodes < 1365, 'pruned nodes: ' + r.nodes);
  }
  // Random subset of rotated faces, all six treated as unknown: still unique.
  const rng = RandomState.mulberry32(0xabc999);
  for (let t = 0; t < 4; t++) {
    const model = randomCubeModel(0xabc100 + t);
    const truthFaces = facesFromModel(model);
    const pick = shuffledFaces(rng, 2 + (t % 3));
    const picks = {};
    for (const f of pick) picks[f] = 1 + Math.floor(rng() * 3);
    const r = CubeCamera.resolveCubeOrientation(rotateFaces(truthFaces, picks));
    assert.equal(r.status, 'unique', 'subset trial ' + t);
    assert.equal(r.selected.faceletString, CubeCamera.faceletString(truthFaces));
    for (const f of pick) assert.equal(r.selected.turns[f], (4 - picks[f]) % 4);
  }
});

test('orientation: a solved cube has 4096 legal turn combos but one distinct state -> unique', () => {
  const solved = new CubeModel();
  const r = CubeCamera.resolveCubeOrientation(facesFromModel(solved));
  assert.equal(r.status, 'unique');
  assert.equal(r.distinctStates, 1, 'all rotations give the same 54 facelets');
  assert.equal(r.legalCount, 4096);
  assert.equal(r.searchedCombos, 4096, 'no pruning possible on a solved cube');
  assert.equal(r.complete, true);
  for (const f of FACE_ORDER) assert.equal(r.selected.turns[f], 0, 'representative keeps 0 deg');
  assert.equal(r.selected.autoRotated, false);
  assert.equal(r.selected.faceletString, CubeCamera.faceletString(facesFromModel(solved)));
});

test('orientation fail closed: multiple distinct legal states are ambiguous, none are picked', () => {
  // A single-move state (R) has more than one distinct legal orientation.
  const rState = new CubeModel();
  rState.applySequence(['R']);
  const r = CubeCamera.resolveCubeOrientation(facesFromModel(rState));
  assert.equal(r.status, 'ambiguous');
  assert.equal(r.ok, false);
  assert.equal(r.selected, null, 'never pick the first/best legal orientation');
  assert.ok(r.distinctStates >= 2, 'distinct legal states: ' + r.distinctStates);
  assert.ok(r.legalCount >= r.distinctStates);
  assert.ok(r.errors.some((e) => /歧义/.test(e) && /合法.*唯一正确/.test(e)), r.errors.join('|'));
  assert.equal(r.complete, true);

  const r2 = new CubeModel();
  r2.applySequence(['R', 'L']);
  const r2res = CubeCamera.resolveCubeOrientation(facesFromModel(r2));
  assert.equal(r2res.status, 'ambiguous');
  assert.equal(r2res.selected, null);
  assert.ok(r2res.distinctStates >= 4, 'RL state distinct: ' + r2res.distinctStates);
});

test('orientation fail closed: colour counts / centre / misclassified stickers cannot be fixed by rotation', () => {
  const model = randomCubeModel(0x101010);
  const base = facesFromModel(model);

  // 1) colour histogram error (rotation invariant)
  const badCount = rotateFaces(base, {});
  badCount.U[0] = badCount.U[0] === 'D' ? 'F' : 'D';
  const r1 = CubeCamera.resolveCubeOrientation(badCount);
  assert.equal(r1.status, 'none');
  assert.equal(r1.reason, 'colour-count');
  assert.equal(r1.selected, null);
  assert.ok(r1.errors.some((e) => /颜色 .* 出现 .* 次/.test(e)), r1.errors.join('|'));

  // 2) centre does not match the face identity
  const badCentre = rotateFaces(base, {});
  badCentre.U[4] = 'D';
  const r2 = CubeCamera.resolveCubeOrientation(badCentre);
  assert.equal(r2.status, 'none');
  assert.equal(r2.reason, 'centre');
  assert.equal(r2.selected, null);

  // 3) two stickers swapped inside one face (counts stay 9/9, piece identity
  //    breaks): orientation search must NOT "repair" a colour classification
  //    error by rotating faces.
  const swapped = rotateFaces(base, {});
  let a = -1, b = -1;
  for (let i = 0; i < 9 && a < 0; i++) {
    if (i === 4) continue;
    for (let j = i + 1; j < 9; j++) {
      if (j === 4) continue;
      if (swapped.F[i] !== swapped.F[j]) { a = i; b = j; break; }
    }
  }
  assert.ok(a >= 0 && b >= 0, 'found two different colours on F');
  const tmp = swapped.F[a]; swapped.F[a] = swapped.F[b]; swapped.F[b] = tmp;
  const counts = {};
  for (const f of FACE_ORDER) for (const c of swapped[f]) counts[c] = (counts[c] || 0) + 1;
  for (const c of ['U', 'D', 'F', 'B', 'L', 'R']) assert.equal(counts[c], 9, c + ': counts still 9');
  assert.equal(CubeCamera.assembleCube(swapped).ok, false, 'as-is illegal');
  const r3 = CubeCamera.resolveCubeOrientation(swapped);
  assert.equal(r3.status, 'none', 'a misclassified colour is not an orientation problem');
  assert.equal(r3.selected, null);
  assert.equal(r3.distinctStates, 0);
});

test('orientation resource limits: budget hit before proving uniqueness -> incomplete (fail closed)', () => {
  const solvedFaces = facesFromModel(new CubeModel());
  // Solved cube: the very first leaf (0 deg) is legal, but with maxCombos=1
  // the search cannot finish -> must NOT claim unique.
  const r1 = CubeCamera.resolveCubeOrientation(solvedFaces, { maxCombos: 1 });
  assert.equal(r1.status, 'incomplete');
  assert.equal(r1.complete, false);
  assert.equal(r1.selected, null, 'found a legal candidate but could not prove uniqueness');
  assert.equal(r1.ok, false);
  assert.ok(r1.errors.some((e) => /未完成|上限/.test(e)), r1.errors.join('|'));
  assert.ok(r1.searchedCombos <= 1);

  const r2 = CubeCamera.resolveCubeOrientation(solvedFaces, { maxCombos: 100 });
  assert.equal(r2.status, 'incomplete');
  assert.equal(r2.selected, null);
  assert.equal(r2.searchedCombos, 100);

  const model = randomCubeModel(0x202020);
  const r3 = CubeCamera.resolveCubeOrientation(facesFromModel(model), { maxNodes: 5 });
  assert.equal(r3.status, 'incomplete');
  assert.equal(r3.selected, null);
  assert.equal(r3.complete, false);
  assert.ok(r3.nodes >= 5);

  // Default budget is enough for the full 4^6 space.
  const r4 = CubeCamera.resolveCubeOrientation(facesFromModel(model));
  assert.equal(r4.status, 'unique');
  assert.equal(r4.complete, true);
  assert.equal(r4.maxCombos, 4096);
});

test('orientation app P0: single-click "校验并载入 3D" infers one rotated face without the auto-rotate button', () => {
  let checked = 0;
  for (let t = 0; t < 6; t++) {
    const model = randomCubeModel(0x303000 + t);
    const face = FACE_ORDER[t % FACE_ORDER.length];
    for (const k of [1, 2, 3]) {
      const app = makeApp();
      fillFacesFromModel(app, model, { [face]: k });
      // Precondition: not legal as-is.
      assert.equal(CubeCamera.assembleCube(
        Object.fromEntries(FACE_ORDER.map((f) => [f, app.camera.faces[f].colors]))).ok, false);
      // Single click on the rebuild entry only - cameraAutoRotateFace() is NOT called.
      const ok = app.assembleCameraCube();
      assert.equal(ok, true, 'trial ' + t + ' ' + face + ' x' + k + ': ' + app.camera.errors.join('|'));
      assert.equal(app.lastOrientation.status, 'unique');
      assert.equal(app.lastOrientation.autoApplied, true, 'inferred inside assembleCameraCube');
      assert.equal(app.lastOrientation.autoRotated, true);
      assert.deepEqual(app.lastOrientation.rotatedFaces, [face]);
      assert.equal(app.lastOrientation.turns[face], (4 - k) % 4, 'inferred correction turn');
      assert.deepEqual(app.cube.getFacelets(), model.getFacelets(), 'loaded 3D cube equals truth');
      assert.ok(/\u81ea\u52a8\u63a8\u65ad/.test(app.lastToast || ''), 'toast mentions auto-inferred orientation: ' + app.lastToast);
      assert.deepEqual(app.camera.errors, []);
      checked++;
    }
  }
  assert.equal(checked, 18);
});

test('orientation app P1/P2: 4+2 and 3+3 rotated faces are inferred by the same single-click entry', () => {
  const plan = [
    { seed: 0x404001, picks: { F: 1, R: 2 } },
    { seed: 0x404002, picks: { U: 3, B: 2 } },
    { seed: 0x404003, picks: { L: 1, D: 1 } },
    { seed: 0x404004, picks: { U: 1, F: 2, R: 3 } },
    { seed: 0x404005, picks: { D: 2, B: 1, L: 2 } }
  ];
  for (const step of plan) {
    const model = randomCubeModel(step.seed);
    const app = makeApp();
    fillFacesFromModel(app, model, step.picks);
    const ok = app.assembleCameraCube();
    assert.equal(ok, true, JSON.stringify(step.picks) + ': ' + app.camera.errors.join('|'));
    assert.equal(app.lastOrientation.status, 'unique');
    assert.equal(app.lastOrientation.autoApplied, true);
    assert.equal(app.lastOrientation.totalCombos, 4096, 'app searches all six faces as unknown');
    assert.equal(app.lastOrientation.distinctStates, 1);
    for (const f of Object.keys(step.picks)) {
      assert.equal(app.lastOrientation.turns[f], (4 - step.picks[f]) % 4, f + ': inferred turn');
    }
    assert.deepEqual(app.lastOrientation.rotatedFaces.slice().sort(), Object.keys(step.picks).sort());
    assert.deepEqual(app.cube.getFacelets(), model.getFacelets(), 'loaded cube equals truth');
  }
});

test('orientation app: as-is legal states load unchanged; ambiguous / colour errors fail closed', () => {
  // 1) correctly oriented state -> no rotation needed.  Live camera faces are
  //    orientation-untrusted (the guide box + "colour up" text is not an
  //    observable roll marker), so the joint orientation search runs and
  //    confirms the unique state at 0 deg (Issue #4 P1-A).
  {
    const model = randomCubeModel(0x505001);
    const app = makeApp();
    fillFacesFromModel(app, model, null);
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(app.lastOrientation.status, 'unique');
    assert.equal(app.lastOrientation.autoApplied, false);
    assert.equal(app.lastOrientation.totalCombos, 4096, 'joint search ran for untrusted camera faces');
    assert.deepEqual(app.cube.getFacelets(), model.getFacelets());
  }
  // 2) ambiguous orientation (single-move state with a rotated face) -> refuse
  {
    const model = new CubeModel();
    model.applySequence(['R']);
    const app = makeApp();
    fillFacesFromModel(app, model, { U: 1 });
    const before = JSON.stringify(app.cube.getFacelets());
    const beforeFace = JSON.stringify(app.camera.faces.U.colors);
    assert.equal(app.assembleCameraCube(), false, 'ambiguous orientation must not load');
    assert.equal(app.lastOrientation.status, 'ambiguous');
    assert.ok(app.lastOrientation.distinctStates >= 2);
    assert.ok(app.camera.errors.some((e) => /歧义/.test(e) && /无法唯一确定/.test(e)), app.camera.errors.join('|'));
    assert.equal(JSON.stringify(app.cube.getFacelets()), before, 'cube untouched');
    assert.equal(JSON.stringify(app.camera.faces.U.colors), beforeFace, 'faces untouched (no silent rotation)');
  }
  // 3) colour-count error -> none, concrete errors kept, cube untouched
  {
    const model = randomCubeModel(0x505002);
    const app = makeApp();
    fillFacesFromModel(app, model, { F: 1 });
    const orig = app.camera.faces.U.colors[0];
    app.camera.faces.U.colors[0] = orig === 'D' ? 'F' : 'D';
    const before = JSON.stringify(app.cube.getFacelets());
    assert.equal(app.assembleCameraCube(), false);
    assert.equal(app.lastOrientation.status, 'none');
    assert.ok(app.camera.errors.some((e) => /颜色 .* 出现|未识别/.test(e)), app.camera.errors.join('|'));
    assert.equal(JSON.stringify(app.cube.getFacelets()), before);
  }
});


test('assembly is atomic + idempotent: failure leaves faces/cube untouched, fix+retry works, duplicate/re-entrant clicks ignored, button disabled', () => {
  // 1) failure (colour error) leaves every face array and the cube identical;
  //    fixing the sticker makes the very next click succeed (with auto orientation).
  {
    const model = randomCubeModel(0x606001);
    const app = makeApp();
    fillFacesFromModel(app, model, { F: 1 });
    const snap = () => JSON.stringify({
      cube: app.cube.getFacelets(),
      faces: FACE_ORDER.map((f) => {
        const e = app.camera.faces[f];
        return { c: e.colors, p: e.photoColors, cf: e.confidences, u: e.uncertain, ok: e.ok, st: e.status, lc: e.lowConfidence };
      })
    });
    const orig = app.camera.faces.F.colors[0];
    app.camera.faces.F.colors[0] = orig === 'U' ? 'D' : 'U';
    const badSnap = snap();
    assert.equal(app.assembleCameraCube(), false, 'illegal data fails');
    assert.equal(app.camera.lastAssembly.ok, false);
    assert.equal(snap(), badSnap, 'failure does not modify face data or the cube');
    assert.equal(app.el.btnCameraAssemble.disabled, false, 'button re-enabled after failure');
    app.camera.faces.F.colors[0] = orig;
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(app.lastOrientation.status, 'unique');
    assert.equal(app.lastOrientation.autoApplied, true);
    assert.deepEqual(app.cube.getFacelets(), model.getFacelets());
    // 2) after success: button disabled, duplicate click is a silent no-op.
    assert.equal(app.el.btnCameraAssemble.disabled, true, 'assemble button disabled after success');
    const hash = CubeCamera.faceletString(app.cube.getFacelets());
    assert.equal(app.assembleCameraCube(), false, 'duplicate click blocked');
    assert.equal(CubeCamera.faceletString(app.cube.getFacelets()), hash, 'no second rotation / load');
    assert.deepEqual(app.camera.errors, [], 'duplicate click emits no error');
    // Reopening the scanner resets the guard and re-enables the button.
    app.openCamera();
    assert.equal(app.camera.justAssembled, false);
    assert.equal(app.el.btnCameraAssemble.disabled, false);
  }
  // 3) re-entrancy: a call made while an assembly is running is ignored.
  {
    const model = randomCubeModel(0x606002);
    const app = makeApp();
    fillFacesFromModel(app, model, { U: 2 });
    const origAssemble = CubeCamera.assembleCube;
    let inner = null;
    try {
      CubeCamera.assembleCube = function (faces) {
        inner = app.assembleCameraCube();
        return origAssemble.call(CubeCamera, faces);
      };
      assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    } finally {
      CubeCamera.assembleCube = origAssemble;
    }
    assert.equal(inner, false, 're-entrant call ignored');
    assert.deepEqual(app.cube.getFacelets(), model.getFacelets());
  }
  // 4) an exception during the planning phase is caught, reported, leaves
  //    state untouched, and a retry succeeds.
  {
    const model = randomCubeModel(0x606003);
    const app = makeApp();
    fillFacesFromModel(app, model, { R: 1 });
    const before = JSON.stringify({ cube: app.cube.getFacelets(), faces: FACE_ORDER.map((f) => app.camera.faces[f].colors) });
    const origOri = CubeCamera.resolveCubeOrientation;
    try {
      CubeCamera.resolveCubeOrientation = function () { throw new Error('boom-orientation'); };
      assert.equal(app.assembleCameraCube(), false);
    } finally {
      CubeCamera.resolveCubeOrientation = origOri;
    }
    assert.ok(app.camera.errors.some((e) => /boom-orientation/.test(e)), app.camera.errors.join('|'));
    assert.equal(app.camera.lastAssembly.ok, false);
    assert.equal(app.camera.justAssembled, undefined);
    assert.equal(JSON.stringify({ cube: app.cube.getFacelets(), faces: FACE_ORDER.map((f) => app.camera.faces[f].colors) }), before,
      'state untouched after exception');
    assert.equal(app.el.btnCameraAssemble.disabled, false);
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.deepEqual(app.cube.getFacelets(), model.getFacelets());
  }
  // 6) nested 3x3 colours with a stale centerOk flag (shape artifact, no
  //    centerMismatch) are not blocked: the flattened centre cell is correct
  //    (the repro harness in PR #6 builds entries this way).
  {
    const model = randomCubeModel(0x606005);
    const app = makeApp();
    fillFacesFromModel(app, model, { F: 1 });
    const fl = model.getFacelets();
    const flatF = fl.F[0].concat(fl.F[1], fl.F[2]);
    const rotF = CubeCamera.rotateGrid(flatF, 1);
    app.camera.faces.F.colors = [rotF.slice(0, 3), rotF.slice(3, 6), rotF.slice(6, 9)];
    app.camera.faces.F.centerOk = false;
    assert.equal(app.camera.faces.F.centerOk, false);
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(app.lastOrientation.status, 'unique');
    assert.equal(app.lastOrientation.turns.F, 3);
    assert.deepEqual(app.cube.getFacelets(), model.getFacelets());
  }
  // 5) a review (low-confidence) face does not block: recorded in
  //    lastAssembly, toast mentions it, cube loads unchanged.
  {
    const model = randomCubeModel(0x606004);
    const app = makeApp();
    fillFacesFromModel(app, model, null);
    const e = app.camera.faces.D;
    e.confidences[1] = 0.3;
    e.uncertain[1] = true;
    e.lowConfidence = [1];
    e.ok = false;
    e.status = 'review';
    e.needsConfirm = true;
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.deepEqual(app.cube.getFacelets(), model.getFacelets());
    assert.equal(app.lastOrientation.status, 'unique');
    assert.equal(app.lastOrientation.autoApplied, false);
    assert.deepEqual(app.camera.lastAssembly.reviewFaces, ['D']);
    assert.deepEqual(app.camera.lastAssembly.lowConfidenceCells, [{ face: 'D', cell: 1 }]);
    assert.ok(/低置信度/.test(app.lastToast || ''), app.lastToast);
  }
});

test('Issue #4 P0/P1: legal as-is is not unique; camera roll is unverified; ambiguous as-is needs the dedicated confirm button (double-click safe)', () => {
  // State "L": legal as-is AND a second distinct legal orientation state exists.
  const model = new CubeModel();
  model.applySequence(['L']);
  const truthFaces = facesFromModel(model);
  assert.equal(CubeCamera.assembleCube(truthFaces).ok, true, 'precondition: the as-is state is legal');
  const pre = CubeCamera.resolveCubeOrientation(truthFaces);
  assert.equal(pre.status, 'ambiguous', 'precondition: several distinct legal orientation states');
  assert.ok(pre.distinctStates >= 2);
  assert.equal(pre.complete, true);

  function fillSource(app, faces, source) {
    for (const f of FACE_ORDER) {
      app.camera.faces[f] = {
        colors: faces[f].slice(),
        photoColors: CubeCamera.modelToPhotoGrid(f, faces[f], CubeCamera.GUIDE_UP[f]),
        ok: true, status: 'ok', needsConfirm: false, lowConfidence: [],
        centerOk: true, blurred: false, warnings: [],
        confidences: new Array(9).fill(1), uncertain: new Array(9).fill(false),
        centerFixed: true, source
      };
    }
  }

  // 1) live camera capture ('camera') and uploads are orientation-untrusted:
  //    the guide box + "colour up" text is NOT an observable roll marker, so
  //    a legal-as-is ambiguous state must NOT auto-load (Issue #4 P1-A).
  for (const source of ['upload', 'camera']) {
    const app = makeApp();
    fillSource(app, truthFaces, source);
    assert.equal(app.cameraFaceOrientationTrusted(app.camera.faces.U), false, source + ': face is orientation-untrusted');
    const beforeCube = JSON.stringify(app.cube.getFacelets());
    const beforeFaces = JSON.stringify(FACE_ORDER.map((f) => app.camera.faces[f].colors));
    assert.equal(app.assembleCameraCube(), false, source + ': ambiguous as-is must not auto-load');
    assert.equal(app.lastOrientation.status, 'ambiguous', source);
    assert.ok(app.lastOrientation.distinctStates >= 2, source);
    assert.equal(app.lastOrientation.autoApplied, false, source);
    assert.equal(app.lastOrientation.orientationTrusted, false, source);
    assert.deepEqual(app.lastOrientation.unknownFaces, FACE_ORDER, source + ': every face is orientation-untrusted');
    assert.equal(app.lastOrientation.totalCombos, 4096, source + ': full joint search ran although as-is was legal');
    assert.equal(app.camera.lastAssembly.ok, false, source);
    assert.equal(app.camera.lastAssembly.reason, 'ambiguous', source);
    assert.equal(app.camera.lastAssembly.ambiguousAsIs, true, source);
    assert.ok(app.camera.errors.some((e) => /歧义/.test(e) && /当前方向/.test(e)), source + ': ' + app.camera.errors.join('|'));
    assert.equal(JSON.stringify(app.cube.getFacelets()), beforeCube, source + ': cube untouched');
    assert.equal(JSON.stringify(FACE_ORDER.map((f) => app.camera.faces[f].colors)), beforeFaces, source + ': faces untouched');
    // The dedicated confirmation button is revealed with an explicit label;
    // the normal assemble button stays the default entry.
    assert.equal(app.el.btnCameraConfirmAsIs.hidden, false, source + ': confirm button shown');
    assert.ok(/按当前方向确认载入/.test(app.el.btnCameraConfirmAsIs.textContent), source + ': ' + app.el.btnCameraConfirmAsIs.textContent);
    assert.ok(/2/.test(app.el.btnCameraConfirmAsIs.textContent), source + ': candidate count in label');

    // 2) a repeated click on 「校验并载入 3D」 (double-click / touch repeat)
    //    must NOT confirm: the bound handler is exactly assembleCameraCube(),
    //    so calling it again models a double click.
    assert.equal(app.assembleCameraCube(), false, source + ': second click does not confirm');
    assert.equal(app.assembleCameraCube(), false, source + ': third click does not confirm');
    assert.equal(JSON.stringify(app.cube.getFacelets()), beforeCube, source + ': cube still untouched');
    assert.ok(app.camera.asIsConfirm && app.camera.asIsConfirm.sig, source + ': pending confirm recorded');
    assert.equal(app.camera.asIsConfirm.distinctStates, 2, source);

    // 3) only the dedicated confirmation action loads the current (as-is)
    //    orientation.
    assert.equal(app.confirmCameraAsIsOrientation(), true, source + ': ' + app.camera.errors.join('|'));
    assert.equal(app.lastOrientation.status, 'user-confirmed', source);
    assert.equal(app.lastOrientation.confirmedAsIs, true, source);
    assert.equal(app.lastOrientation.autoApplied, false, source);
    assert.deepEqual(app.cube.getFacelets(), model.getFacelets(), source + ': loaded cube equals the as-is state');
    assert.ok(/显式确认/.test(app.lastToast || ''), source + ': ' + app.lastToast);
    assert.equal(app.camera.asIsConfirm, null, source + ': pending confirm cleared after load');
    assert.equal(app.el.btnCameraConfirmAsIs.hidden, true, source + ': confirm button hidden again');
  }

  // 4) the built-in demo sample is the only orientation-trusted capture path
  //    (synthesized in the guide orientation by construction) -> 'as-is'.
  {
    const app = makeApp();
    fillSource(app, truthFaces, 'demo');
    assert.equal(app.cameraFaceOrientationTrusted(app.camera.faces.U), true, 'demo sample is orientation-trusted');
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(app.lastOrientation.status, 'as-is', 'demo sample trusted fast path');
    assert.equal(app.lastOrientation.orientationTrusted, true);
    assert.deepEqual(app.cube.getFacelets(), model.getFacelets());
  }

  // 5) confirmCameraAsIsOrientation with nothing pending is refused.
  {
    const app = makeApp();
    fillSource(app, truthFaces, 'upload');
    assert.equal(app.confirmCameraAsIsOrientation(), false, 'no pending ambiguity -> refused');
    assert.ok(app.camera.errors.some((e) => /待确认/.test(e)), app.camera.errors.join('|'));
  }

  // 6) the pending confirmation is bound to the exact face grids: changing
  //    the scanned colours invalidates it and the stale confirmation is
  //    refused (a fresh ambiguity needs a fresh explicit confirm).
  {
    const app = makeApp();
    fillSource(app, truthFaces, 'upload');
    assert.equal(app.assembleCameraCube(), false);
    assert.equal(app.camera.lastAssembly.ambiguousAsIs, true);
    app.camera.faces.U.colors = CubeCamera.rotateGrid(app.camera.faces.U.colors, 1);
    const beforeCube = JSON.stringify(app.cube.getFacelets());
    assert.equal(app.confirmCameraAsIsOrientation(), false, 'stale confirmation (changed face data) is refused');
    assert.equal(app.assembleCameraCube(), false, 'changed face data is not confirmed');
    assert.equal(JSON.stringify(app.cube.getFacelets()), beforeCube, 'cube untouched');
  }

  // 7) mixed trust: 5 trusted demo faces + 1 untrusted upload face -> the
  //    search only varies the untrusted face (4 combos), unique state accepted.
  {
    const uniq = randomCubeModel(0x707001);
    const app = makeApp();
    for (const f of FACE_ORDER) {
      app.camera.faces[f] = {
        colors: facesFromModel(uniq)[f].slice(),
        photoColors: CubeCamera.modelToPhotoGrid(f, facesFromModel(uniq)[f], CubeCamera.GUIDE_UP[f]),
        ok: true, status: 'ok', needsConfirm: false, lowConfidence: [],
        centerOk: true, blurred: false, warnings: [],
        confidences: new Array(9).fill(1), uncertain: new Array(9).fill(false),
        centerFixed: true, source: f === 'F' ? 'upload' : 'demo'
      };
    }
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(app.lastOrientation.status, 'unique');
    assert.equal(app.lastOrientation.totalCombos, 4, 'only the untrusted face is searched');
    assert.deepEqual(app.lastOrientation.unknownFaces, ['F']);
    assert.equal(app.lastOrientation.autoApplied, false);
    assert.deepEqual(app.cube.getFacelets(), uniq.getFacelets());
  }

  // 8) untrusted, legal as-is, UNIQUE state: the search still runs (4096
  //    combos) and the unique as-is state is accepted with zero turns.
  {
    const uniq = randomCubeModel(0x707002);
    const faces = facesFromModel(uniq);
    assert.equal(CubeCamera.resolveCubeOrientation(faces).status, 'unique');
    const app = makeApp();
    fillSource(app, faces, 'camera');
    assert.equal(app.assembleCameraCube(), true, app.camera.errors.join('|'));
    assert.equal(app.lastOrientation.status, 'unique');
    assert.equal(app.lastOrientation.totalCombos, 4096, 'search ran although as-is was legal');
    assert.equal(app.lastOrientation.autoApplied, false);
    assert.deepEqual(app.lastOrientation.rotatedFaces, []);
    assert.deepEqual(app.cube.getFacelets(), uniq.getFacelets());
  }
});
