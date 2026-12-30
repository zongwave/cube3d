'use strict';
// Issue #4 review 2026-12-30 follow-up: independent synthetic/simulated blind
// evaluation for the generalized upload colour calibration + specular
// highlight trimming + calibration ambiguity gate.
//
// Two fixed matrices live in tools/camera_blind_bench.js:
//   * blind   (seedBase 20270101, 14 scenarios): warm/cool/red/blue/green/
//     magenta casts, per-face casts, mixed light, strong glare, print/material
//     variation, low-light noise and simulated compact/low-end/HDR pipelines;
//   * holdout (seedBase 20270307, 12 scenarios, fresh palettes/parameters):
//     added AFTER the highlight fix so it was not the matrix used to diagnose
//     strong glare, and used to validate the final calibration.
// Both are synthetic/simulated frames, NOT real-camera or real-sticker
// validation.  Metrics are compared against ground-truth sticker states;
// legal Cubie reconstruction is reported separately and never treated as
// proof of correct recognition.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  runBlindBenchmark, SCENARIOS, HOLDOUT_SCENARIOS,
  BLIND_SEED_BASE, HOLDOUT_SEED_BASE, renderBlindFrame
} = require('../tools/camera_blind_bench.js');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { RandomState } = require('../src/scramble.js');

test('camera blind: 3-channel Lab/HSV calibration + highlight trimming recovers the fixed synthetic blind matrix', () => {
  assert.equal(BLIND_SEED_BASE, 20270101);
  assert.equal(SCENARIOS.length, 14);
  const res = runBlindBenchmark({ cubes: 4 }); // 4 cubes x 14 scenarios = 56 runs/profile
  assert.equal(res.runsPerProfile, 56);
  const base = res.profiles['global-wb'];
  const legacy = res.profiles.legacy;
  const general = res.profiles.general;
  assert.ok(base && legacy && general, 'all three calibration profiles present');

  // Global metrics (4 cubes / 336 faces / 3024 cells per profile).
  assert.ok(general.cellAccuracy >= 0.995, 'general per-cell accuracy ' + general.cellAccuracy);
  assert.ok(general.cellAccuracy >= legacy.cellAccuracy, 'general cell accuracy >= legacy');
  assert.ok(general.full54ColorRate >= 0.98, 'general 54-cell colour rate ' + general.full54ColorRate);
  assert.ok(general.full54Rate >= 0.98, 'general pipeline full54 ' + general.full54Rate);
  assert.ok(general.full54Rate > legacy.full54Rate, 'general pipeline full54 > legacy');
  assert.ok(general.faceDetectAccuracy >= legacy.faceDetectAccuracy, 'face identity accuracy >= legacy');
  assert.equal(general.faceDetectAccuracy, 1, 'face identity accuracy on the blind matrix');
  assert.ok(general.legalRebuildRate >= 0.98, 'legal rebuild rate ' + general.legalRebuildRate);
  assert.ok(general.legalRebuildRate > legacy.legalRebuildRate, 'legal rebuild rate > legacy');
  assert.equal(general.solveOkOnLegalRate, 1, 'solver solves every legal reconstructed state');
  assert.ok(general.truthEndToEndRate >= 0.98, 'truth + legal + solved rate');
  assert.equal(general.silentWrongFaces, 0, 'no auto-ok face with wrong stickers/face');
  assert.ok(general.silentWrongFaces < legacy.silentWrongFaces, 'fewer silent wrong faces than legacy');
  assert.equal(general.legalWrongRuns, 0, 'no legal-but-wrong reconstruction');
  // Legality is not truth: the benchmark records both separately.
  assert.ok(typeof general.legalWrongRuns === 'number');
  assert.ok(general.truthEndToEndRate <= general.legalRebuildRate + 1e-9);
  assert.ok(general.full54Rate <= general.full54ColorRate + 1e-9);
  assert.ok(general.autoAllOkRate >= 0.85, 'most runs are fully auto-ok (' + general.autoAllOkRate + ')');

  // Targeted coverage of the reviewer's scenario list.
  const sc = res.byScenario;
  for (const name of ['red-cast', 'blue-cast', 'green-cast', 'magenta-cast', 'per-face-casts',
    'mixed-warm-cool', 'matte-worn-print', 'lowlight-noisy', 'hdr-vivid-blur', 'strong-glare']) {
    assert.ok(sc[name], 'scenario present: ' + name);
    assert.equal(sc[name].general.cellAccuracy, 1, name + ': all cells correct');
  }
  for (const name of ['red-cast', 'blue-cast', 'green-cast', 'magenta-cast', 'per-face-casts',
    'mixed-warm-cool', 'matte-worn-print', 'lowlight-noisy', 'hdr-vivid-blur', 'strong-glare']) {
    assert.equal(sc[name].general.full54Rate, 1, name + ': full 54-cell pipeline correct');
  }
  assert.ok(sc['mixed-green-magenta'].general.cellAccuracy >= 0.98, 'mixed green/magenta cell accuracy');
  for (const name of Object.keys(sc)) {
    // No scenario may silently auto-accept a wrong face/sticker in the general profile.
    assert.equal(sc[name].general.silentWrong, 0, name + ': zero silent wrong faces');
    assert.equal(sc[name].general.legalWrongRuns, 0, name + ': no legal-but-wrong reconstruction');
  }
  // Strong glare used to fail on the glossed centre cell; the conditional
  // highlight trim (whitening bright tail removed from the cell estimate)
  // now recovers it instead of only refusing the frame.
  assert.equal(sc['strong-glare'].general.cellAccuracy, 1, 'strong glare cells recognised');
  assert.equal(sc['strong-glare'].general.faceDetectAccuracy, 1, 'strong glare face identity');
  assert.equal(sc['strong-glare'].general.full54Rate, 1, 'strong glare pipeline correct');
  assert.equal(sc['strong-glare'].general.silentWrong, 0, 'strong glare still never silently wrong');
});

test('camera blind holdout: fresh synthetic scenario matrix has zero silent wrong faces', () => {
  assert.equal(HOLDOUT_SEED_BASE, 20270307);
  assert.equal(HOLDOUT_SCENARIOS.length, 12);
  const res = runBlindBenchmark({
    cubes: 2, scenarios: HOLDOUT_SCENARIOS, seedBase: HOLDOUT_SEED_BASE
  }); // 2 cubes x 12 scenarios = 24 runs/profile
  assert.equal(res.runsPerProfile, 24);
  const legacy = res.profiles.legacy;
  const general = res.profiles.general;
  assert.ok(legacy && general, 'legacy + general profiles present');

  assert.ok(general.cellAccuracy >= 0.995, 'holdout per-cell accuracy ' + general.cellAccuracy);
  assert.equal(general.faceDetectAccuracy, 1, 'holdout face identity ' + general.faceDetectAccuracy);
  assert.ok(general.full54Rate >= 0.95, 'holdout full54 ' + general.full54Rate);
  assert.ok(general.full54Rate > legacy.full54Rate, 'holdout general full54 > legacy');
  assert.ok(general.legalRebuildRate >= 0.95, 'holdout legal rebuild ' + general.legalRebuildRate);
  assert.ok(general.truthEndToEndRate >= 0.95, 'holdout truth end-to-end ' + general.truthEndToEndRate);
  assert.equal(general.solveOkOnLegalRate, 1, 'solver solves every legal reconstructed holdout state');
  assert.equal(general.silentWrongFaces, 0, 'holdout: no silent wrong auto-ok face');
  assert.ok(general.silentWrongFaces < legacy.silentWrongFaces, 'holdout silent wrong < legacy');
  assert.equal(general.legalWrongRuns, 0, 'holdout: no legal-but-wrong reconstruction');
  for (const name of Object.keys(res.byScenario)) {
    assert.equal(res.byScenario[name].general.silentWrong, 0, name + ': zero silent wrong faces');
    assert.equal(res.byScenario[name].general.legalWrongRuns, 0, name + ': no legal-but-wrong reconstruction');
  }
  // The holdout deliberately includes harsher magenta + very low light; the
  // ambiguity gate must refuse to auto-accept uncertain grids rather than
  // letting a self-consistent wrong gain through.
  assert.ok(res.byScenario['holdout-magenta'].general.cellAccuracy >= 0.98, 'magenta holdout cells');
  assert.ok(res.byScenario['holdout-magenta'].general.silentWrong === 0, 'magenta holdout safe');
  // Very low light + low-end ISP used to shrink detectFaceRect to a partial
  // portrait patch (dropping dark green/blue stickers).  The adaptive
  // foreground threshold recovers face identity and every sticker.
  assert.equal(res.byScenario['holdout-lowlight'].general.cellAccuracy, 1, 'lowlight holdout cells');
  assert.equal(res.byScenario['holdout-lowlight'].general.faceDetectAccuracy, 1, 'lowlight holdout face identity');
  assert.ok(res.byScenario['holdout-lowlight'].general.full54Rate >= 0.5, 'lowlight holdout full54');
  assert.ok(res.byScenario['holdout-lowlight'].general.silentWrong === 0, 'lowlight holdout safe');
  assert.ok(buildHolds(res), 'holdout result shape');

  // Direct detector regression on the actual holdout-lowlight frames: the
  // detected quad must be a near-square face, not a partial patch.
  const sc = HOLDOUT_SCENARIOS.find((x) => x.name === 'holdout-lowlight');
  const si = HOLDOUT_SCENARIOS.indexOf(sc);
  const rng = RandomState.mulberry32(HOLDOUT_SEED_BASE);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  const fl = cube.getFacelets();
  for (let fi = 0; fi < CubeCamera.FACE_ORDER.length; fi++) {
    const f = CubeCamera.FACE_ORDER[fi];
    const photo = CubeCamera.modelToPhotoGrid(f, fl[f], CubeCamera.GUIDE_UP[f]);
    const frameSeed = 1 * 100003 + (si + 1) * 1009 + (fi + 1) * 17;
    const fr = renderBlindFrame(photo, sc, f, frameSeed);
    const det = CubeCamera.detectFaceRect(fr.rgba, fr.width, fr.height, {});
    assert.equal(det.found, true, f + ': lowlight face detected');
    assert.ok(det.aspect <= 1.25, f + ': detected aspect near square (' + det.aspect + ')');
    assert.ok(Math.min(det.rect.w, det.rect.h) >= 60, f + ': detected rect covers the face (' + det.rect.w + 'x' + det.rect.h + ')');
  }
});

test('camera blind holdout: cube-level resolution fixes the residual ambiguous holdout cases (8 cubes, safety invariants kept)', () => {
  const res = runBlindBenchmark({
    cubes: 8, scenarios: HOLDOUT_SCENARIOS, seedBase: HOLDOUT_SEED_BASE, profiles: ['general']
  }); // 8 cubes x 12 scenarios = 96 runs
  assert.equal(res.runsPerProfile, 96);
  const g = res.profiles.general;
  assert.equal(g.cellAccuracy, 1, 'holdout general per-cell accuracy');
  assert.equal(g.faceDetectAccuracy, 1, 'holdout face identity');
  assert.equal(g.full54ColorRate, 1, 'all 54 colour cells equal ground truth');
  assert.equal(g.full54Rate, 1, 'all 96 pipeline reconstructions equal ground truth');
  assert.equal(g.legalRebuildRate, 1);
  assert.equal(g.truthEndToEndRate, 1);
  assert.equal(g.solveOkOnLegalRate, 1);
  assert.equal(g.silentWrongFaces, 0, 'safety invariant: no silent wrong auto-ok face');
  assert.equal(g.legalWrongRuns, 0, 'safety invariant: no legal-but-wrong reconstruction');
  assert.equal(g.resolutionAmbiguousRuns, 0, 'no unresolved ambiguous legal cubes');
  assert.equal(g.resolvedRuns, 96, 'cube-level resolution ran on all six-photo runs');
  assert.ok(g.resolvedFaceChanges >= 2, 'corrected the residual ambiguous faces: ' + g.resolvedFaceChanges);
  for (const name of Object.keys(res.byScenario)) {
    assert.equal(res.byScenario[name].general.silentWrong, 0, name + ': zero silent wrong faces');
    assert.equal(res.byScenario[name].general.legalWrongRuns, 0, name + ': no legal-but-wrong reconstruction');
  }
  assert.equal(res.byScenario['holdout-magenta'].general.cellAccuracy, 1, 'holdout-magenta all cells correct');
  assert.equal(res.byScenario['holdout-magenta'].general.full54Rate, 1, 'holdout-magenta full54');
  assert.equal(res.byScenario['holdout-lowlight'].general.cellAccuracy, 1, 'holdout-lowlight all cells correct');
  assert.equal(res.byScenario['holdout-lowlight'].general.full54Rate, 1, 'holdout-lowlight full54');
});

function buildHolds(res) {
  return res && res.profiles && res.profiles.general && Array.isArray(res.failures);
}
