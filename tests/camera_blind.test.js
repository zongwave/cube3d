'use strict';
// Issue #4 review 2026-12-30 follow-up: independent synthetic/simulated blind
// evaluation for the generalized upload colour calibration.
//
// The fixed blind matrix lives in tools/camera_blind_bench.js (seedBase
// 20270101, 14 scenarios: warm/cool/red/blue/green/magenta casts, per-face
// casts, mixed light, strong glare, print/material variation, low-light noise
// and simulated compact/low-end/HDR camera pipelines).  It is NOT real-camera
// or real-sticker validation.  Metrics are compared against ground-truth
// sticker states; legal Cubie reconstruction is reported separately and never
// treated as proof of correct recognition.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runBlindBenchmark, BLIND_SEED_BASE } = require('../tools/camera_blind_bench.js');

test('camera blind: 3-channel Lab/HSV calibration improves a fixed synthetic blind matrix', () => {
  assert.equal(BLIND_SEED_BASE, 20270101);
  const res = runBlindBenchmark({ cubes: 4 }); // 4 cubes x 14 scenarios = 56 runs/profile
  assert.equal(res.runsPerProfile, 56);
  const base = res.profiles['global-wb'];
  const legacy = res.profiles.legacy;
  const general = res.profiles.general;
  assert.ok(base && legacy && general, 'all three calibration profiles present');

  // Global metrics (4 cubes / 336 faces / 3024 cells per profile).
  assert.ok(general.cellAccuracy >= 0.99, 'general per-cell accuracy ' + general.cellAccuracy);
  assert.ok(general.cellAccuracy >= legacy.cellAccuracy, 'general cell accuracy >= legacy');
  assert.ok(general.full54ColorRate >= 0.92, 'general 54-cell colour rate ' + general.full54ColorRate);
  assert.ok(general.full54Rate >= 0.90, 'general pipeline full54 ' + general.full54Rate);
  assert.ok(general.full54Rate > legacy.full54Rate, 'general pipeline full54 > legacy');
  assert.ok(general.faceDetectAccuracy >= legacy.faceDetectAccuracy, 'face identity accuracy >= legacy');
  assert.ok(general.legalRebuildRate >= 0.90, 'legal rebuild rate ' + general.legalRebuildRate);
  assert.ok(general.legalRebuildRate > legacy.legalRebuildRate, 'legal rebuild rate > legacy');
  assert.equal(general.solveOkOnLegalRate, 1, 'solver solves every legal reconstructed state');
  assert.ok(general.truthEndToEndRate >= 0.90, 'truth + legal + solved rate');
  assert.ok(general.silentWrongFaces < legacy.silentWrongFaces, 'fewer silent wrong faces than legacy');
  assert.equal(general.silentWrongFaces, 0, 'no auto-ok face with wrong stickers/face');
  // Legality is not truth: the benchmark records both separately.
  assert.ok(typeof general.legalWrongRuns === 'number');
  assert.ok(general.truthEndToEndRate <= general.legalRebuildRate + 1e-9);
  assert.ok(general.full54Rate <= general.full54ColorRate + 1e-9);

  // Targeted coverage of the reviewer's scenario list.
  const sc = res.byScenario;
  for (const name of ['red-cast', 'blue-cast', 'green-cast', 'magenta-cast', 'per-face-casts',
    'mixed-warm-cool', 'matte-worn-print', 'lowlight-noisy', 'hdr-vivid-blur']) {
    assert.ok(sc[name], 'scenario present: ' + name);
    assert.equal(sc[name].general.cellAccuracy, 1, name + ': all cells correct');
  }
  for (const name of ['red-cast', 'blue-cast', 'green-cast', 'magenta-cast', 'per-face-casts',
    'mixed-warm-cool', 'matte-worn-print', 'lowlight-noisy', 'hdr-vivid-blur']) {
    assert.equal(sc[name].general.full54Rate, 1, name + ': full 54-cell pipeline correct');
  }
  assert.ok(sc['mixed-green-magenta'].general.cellAccuracy >= 0.98, 'mixed green/magenta cell accuracy');
  for (const name of Object.keys(sc)) {
    // No scenario may silently auto-accept a wrong face/sticker in the general profile.
    assert.equal(sc[name].general.silentWrong, 0, name + ': zero silent wrong faces');
    assert.equal(sc[name].general.legalWrongRuns, 0, name + ': no legal-but-wrong reconstruction');
  }
  // Strong glare is allowed to be refused (review/fail), never auto-accepted wrong.
  assert.ok(sc['strong-glare'].general.cellAccuracy >= 0.90, 'strong glare cells still mostly recognised');
  assert.ok(sc['strong-glare'].general.full54Rate === 0, 'strong-glare frames are not falsely accepted');
});
