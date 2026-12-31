'use strict';
// Golden Reference centre-anchored colour profiles (Issue #4 2026-12-31 06:08Z).
//   P0: centre profile statistics (calibrated + raw diagnostics, quality
//       weight, regularised sigma floors) - built offline, no behaviour change.
//   P1: shadow scoring of the 48 non-centre stickers, recorded NEXT TO the
//       existing white-balance + HSV/Lab classifier without modifying
//       scanFrame output, thresholds, the three-state gate or candidate
//       resolution.
//   A/B evaluation on the real camera fixture (tests/samples/set1, set2) and on
//   controlled brightness / colour-temperature perturbations of those real
//   photo pixels (supplementary only - NOT new real photos, and NOT a
//   substitute for a real-photo holdout before enabling any fusion weight).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { RandomState } = require('../src/scramble.js');
const golden = require('../tools/golden_shadow_eval.js');

const FACE_ORDER = CubeCamera.FACE_ORDER;
const flat = (fl, f) => fl[f][0].concat(fl[f][1], fl[f][2]);

function nominalCentreSamples(spread, n) {
  const out = {};
  for (const c of CubeCamera.COLORS) {
    const rgb = CubeCamera.NOMINAL_RGB[c];
    out[c] = { sample: { r: rgb[0], g: rgb[1], b: rgb[2], n: n || 49, spread: spread || 3 }, gain: [1, 1, 1] };
  }
  return out;
}

test('golden reference P0: centre profiles keep calibrated + raw stats, quality weights and regularised sigma floors', () => {
  const profile = CubeCamera.goldenBuildProfile(nominalCentreSamples(3, 49));
  assert.ok(profile);
  assert.equal(profile.count, 6);
  assert.deepEqual(Object.keys(profile.colours).sort(), ['B', 'D', 'F', 'L', 'R', 'U']);
  for (const c of CubeCamera.COLORS) {
    const p = profile.colours[c];
    assert.equal(p.lab.length, 3, c + ': CIELAB stats');
    assert.equal(p.hsv.length, 3, c + ': HSV stats');
    assert.equal(p.raw.length, 3, c + ': raw RGB kept for diagnostics');
    assert.equal(p.rgb.length, 3, c + ': calibrated RGB');
    assert.ok(p.quality > 0.9, c + ': clean centre has high quality (' + p.quality + ')');
    assert.equal(p.n, 49);
    assert.equal(p.spread, 3);
  }
  assert.ok(profile.quality.mean > 0.9 && profile.quality.min > 0.9);
  assert.ok(profile.sigma.lab > 0 && profile.sigma.hue > 0 && profile.sigma.sat > 0, 'regularisation floors present');
  // Low-quality centre (few pixels, noisy / occluded) is down-weighted, not
  // treated as a hard label.
  const mixed = nominalCentreSamples(3, 49);
  mixed.F.sample = { r: 20, g: 120, b: 90, n: 6, spread: 38 };
  const noisy = CubeCamera.goldenBuildProfile(mixed);
  assert.ok(noisy.colours.F.quality < profile.colours.F.quality);
  assert.ok(noisy.quality.min < 0.5);
  // Fewer than two usable centres -> no profile.
  assert.equal(CubeCamera.goldenBuildProfile({ U: mixed.U }), null);
  assert.equal(CubeCamera.goldenBuildProfile({}), null);
});

test('golden reference P1: shadow score picks the matching centre prototype and keeps soft Top-K scores', () => {
  const profile = CubeCamera.goldenBuildProfile(nominalCentreSamples(3, 49));
  for (const c of CubeCamera.COLORS) {
    const rgb = CubeCamera.NOMINAL_RGB[c];
    const s = CubeCamera.goldenScoreSample({ r: rgb[0], g: rgb[1], b: rgb[2], n: 40, spread: 4 }, [1, 1, 1], profile);
    assert.ok(s, c);
    assert.equal(s.top, c, c + ': nominal sticker top-1');
    assert.ok(s.confidence > 0.7, c + ': confidence ' + s.confidence);
    assert.ok(s.margin > 0, c + ': margin ' + s.margin);
    assert.equal(Object.keys(s.scores).length, 6, c + ': six-class soft scores kept');
    assert.equal(s.ranked.length, 6, c + ': Top-K ranking kept');
    assert.equal(s.scores[c], Math.max(...Object.values(s.scores)));
  }
  // Orange-vs-red boundary keeps a soft distribution with a smaller margin
  // than a clean green sticker -> usable evidence for global disambiguation.
  const orange = CubeCamera.goldenScoreSample({ r: 240, g: 105, b: 10, n: 40, spread: 4 }, [1, 1, 1], profile);
  const green = CubeCamera.goldenScoreSample({ r: 0, g: 165, b: 80, n: 40, spread: 4 }, [1, 1, 1], profile);
  assert.equal(orange.top, 'L');
  assert.equal(green.top, 'F');
  assert.ok(orange.margin < green.margin, 'orange/red boundary margin ' + orange.margin + ' < green margin ' + green.margin);
  assert.ok(orange.scores.R > 0, 'competing colour keeps a non-zero soft score');
  // Degenerate inputs never throw.
  assert.equal(CubeCamera.goldenScoreSample({ r: 0, g: 0, b: 0, n: 0, spread: 0 }, [1, 1, 1], profile), null);
  assert.equal(CubeCamera.goldenScoreSample({ r: 10, g: 10, b: 10, n: 40, spread: 4 }, [1, 1, 1], null), null);
});

test('golden reference P1: shadow scoring is read-only and never changes the scanFrame baseline output', () => {
  const rng = RandomState.mulberry32(0x6060);
  const draw = RandomState.scramble({ rng });
  const model = new CubeModel();
  model.applySequence(draw.moves);
  const fl = model.getFacelets();
  const results = {};
  for (const f of FACE_ORDER) {
    const photo = CubeCamera.modelToPhotoGrid(f, fl[f], CubeCamera.GUIDE_UP[f]);
    const fr = CubeCamera.syntheticFrame(photo, { seed: 11 + f.charCodeAt(0), light0: 0.85, light1: 1.0, noise: 2 });
    results[f] = CubeCamera.scanFrame(fr.rgba, fr.width, fr.height, {
      face: f, upFace: CubeCamera.GUIDE_UP[f], fallbackRect: CubeCamera.defaultGuideRect(fr.width, fr.height), autoCalibrate: true
    });
  }
  const snapshot = () => JSON.stringify(FACE_ORDER.map((f) => ({ c: results[f].colors, s: results[f].status, cf: results[f].confidences })));
  const before = snapshot();
  const shadow = CubeCamera.goldenShadowScores(results);
  assert.ok(shadow.profile && shadow.profile.count === 6);
  const truth = {};
  for (const f of FACE_ORDER) truth[f] = flat(fl, f);
  for (const f of FACE_ORDER) {
    assert.equal(shadow.faces[f].length, 9);
    assert.equal(shadow.faces[f][4], null, 'centre is the anchor, not scored');
    for (let k = 0; k < 9; k++) {
      if (k === 4) continue;
      const g = shadow.faces[f][k];
      assert.ok(g && g.top, f + '[' + k + ']: shadow score present');
      assert.equal(g.top, truth[f][k], f + '[' + k + ']: golden top matches truth on clean synthetic frames');
    }
  }
  assert.equal(snapshot(), before, 'shadow scoring did not modify the baseline scan results');
  assert.equal(results.U.golden, undefined, 'scanFrame result shape unchanged (no golden field injected)');
  assert.equal(CubeCamera.goldenShadowScores({}).profile, null, 'empty input -> no profile');
});

test('golden reference A/B on the real camera fixture: baseline and shadow both 48/48, zero wrong auto-accept', () => {
  const manifestPath = path.join(__dirname, 'samples', 'set1', 'real-cube-1.manifest.json');
  const res = golden.evaluateManifest(manifestPath, { perturb: false });
  const o = res.overall;
  assert.equal(o.runs, 1);
  assert.equal(o.nonCentreTotal, 48);
  assert.equal(o.baseCorrect, 48, 'A baseline: 48/48 non-centre stickers');
  assert.equal(o.goldenCorrect, 48, 'B golden shadow: 48/48 non-centre stickers');
  assert.equal(o.agree, 48, 'A and B agree on every non-centre sticker');
  assert.equal(o.goldenHighConfTotal, 48, 'golden confidence >= 0.8 on all non-centre cells');
  assert.equal(o.goldenHighConfCorrect, 48);
  assert.equal(o.goldenHighConfWrong, 0);
  assert.equal(o.autoFacesWrong, 0, 'wrong auto-accept faces = 0');
  assert.equal(o.base54Correct, 1);
  assert.equal(o.golden54Correct, 1);
  assert.equal(o.baseLegalExact, 1, 'baseline legal rebuild == ground truth');
  assert.equal(o.goldenLegalExact, 1);
  const c = res.cubes[0];
  assert.deepEqual(c.profileColours, ['B', 'D', 'F', 'L', 'R', 'U']);
  assert.ok(c.profileQuality.mean > 0.9, 'centre profile quality mean ' + c.profileQuality.mean);
});

test('golden reference A/B with controlled perturbations of the real photos (supplementary, not new real photos)', () => {
  const manifestPath = path.join(__dirname, 'samples', 'set1', 'real-cube-1.manifest.json');
  const res = golden.evaluateManifest(manifestPath, { perturb: true });
  const o = res.overall;
  assert.equal(o.runs, 5);
  assert.equal(o.nonCentreTotal, 240);
  assert.equal(o.autoFacesWrong, 0, 'no wrong auto-accept face under any perturbation');
  assert.equal(o.goldenHighConfWrong, 0, 'no wrong golden high-confidence cell under any perturbation');
  assert.ok(o.goldenCorrect >= o.baseCorrect, 'golden shadow at least as accurate as baseline under perturbations');
  for (const c of res.byCondition) {
    assert.equal(c.autoFacesWrong, 0, c.condition + ': zero wrong auto-accept');
    assert.equal(c.goldenHighConfWrong, 0, c.condition + ': zero wrong golden high-confidence cell');
  }
  // dim-25 is where the baseline loses real-photo cells while the
  // centre-anchored golden shadow keeps (almost) all of them - the signal
  // that motivates a small-weight fusion P2 after a real-photo holdout.
  // (After the widened yellow band + saturation-tolerant fit + session-WB
  // guard, the baseline loses 4 cells on dim-25 and the golden shadow 1.)
  const dim = res.byCondition.find((x) => x.condition === 'dim-25');
  assert.ok(dim && dim.baseCorrect < 48, 'baseline loses cells on dim-25: ' + (dim && dim.baseCorrect));
  assert.ok(dim.goldenCorrect >= 47, 'golden shadow keeps >= 47/48 non-centre cells on dim-25: ' + dim.goldenCorrect);
  assert.ok(dim.goldenCorrect > dim.baseCorrect + 2, 'golden shadow clearly ahead of baseline on dim-25');
});
