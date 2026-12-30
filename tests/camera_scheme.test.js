'use strict';
// Issue #5: Front/Up centre-colour scheme, viewer-slot -> face mapping,
// guide-up orientation and known/fixed centre cells.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { RandomState } = require('../src/scramble.js');

const FACE_ORDER = CubeCamera.FACE_ORDER; // U D F B L R

function randomCube(seed) {
  const rng = RandomState.mulberry32(seed);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  return cube.getFacelets();
}

test('camera scheme: Front/Up adjacent validation, centre-token derivation and guide-up', () => {
  const { isAdjacentCenters, schemeCenterTokens, schemeGuideUp, schemeFacePlan, OPPOSITE, GUIDE_UP } = CubeCamera;
  assert.equal(isAdjacentCenters('U', 'F'), true);
  assert.equal(isAdjacentCenters('F', 'R'), true);
  assert.equal(isAdjacentCenters('U', 'D'), false, 'opposite centres rejected');
  assert.equal(isAdjacentCenters('U', 'U'), false, 'same colour rejected');
  assert.equal(isAdjacentCenters('X', 'F'), false, 'unknown colour rejected');
  assert.deepEqual(OPPOSITE, { U: 'D', D: 'U', F: 'B', B: 'F', L: 'R', R: 'L' });
  // Default WCA orientation Front=green / Up=white is the identity mapping.
  assert.deepEqual(schemeCenterTokens('F', 'U'), { U: 'U', D: 'D', F: 'F', B: 'B', L: 'L', R: 'R' });
  // Front=red / Up=white: red at front, white up, blue at right, green at left.
  assert.deepEqual(schemeCenterTokens('R', 'U'), { U: 'U', D: 'D', F: 'R', B: 'L', L: 'F', R: 'B' });
  // Front=white / Up=green.
  assert.deepEqual(schemeCenterTokens('U', 'F'), { U: 'F', D: 'B', F: 'U', B: 'D', L: 'R', R: 'L' });
  assert.equal(schemeCenterTokens('U', 'D'), null, 'opposite Front/Up rejected');
  assert.equal(schemeCenterTokens('F', 'F'), null, 'same Front/Up rejected');
  assert.deepEqual(schemeFacePlan('U', 'D'), null);
  // The default scheme must reproduce the legacy GUIDE_UP exactly.
  for (const f of FACE_ORDER) {
    assert.equal(schemeGuideUp(f, 'F', 'U'), GUIDE_UP[f], f + ': default guide-up matches GUIDE_UP');
  }
  // All 24 adjacent (front, up) orientations produce a bijection of the six
  // centres, with F/U slots equal to the chosen anchors and correct opposites.
  const pairs = [];
  for (const f of FACE_ORDER) for (const u of FACE_ORDER) if (isAdjacentCenters(f, u)) pairs.push([f, u]);
  assert.equal(pairs.length, 24);
  for (const [front, up] of pairs) {
    const centers = schemeCenterTokens(front, up);
    const plan = schemeFacePlan(front, up);
    assert.ok(centers && plan && plan.length === 6, front + '/' + up + ': plan');
    const toks = Object.values(centers).slice().sort().join('');
    assert.equal(toks, 'BDFLRU', front + '/' + up + ': all six colours once');
    assert.equal(centers.U, up, 'viewer Up slot centre = chosen Up');
    assert.equal(centers.F, front, 'viewer Front slot centre = chosen Front');
    assert.equal(centers.D, OPPOSITE[up], 'viewer Down slot is opposite Up');
    assert.equal(centers.B, OPPOSITE[front], 'viewer Back slot is opposite Front');
    assert.equal(centers.R, OPPOSITE[centers.L], 'viewer Left/Right are opposite');
    assert.deepEqual(plan.map((e) => e.slot), ['U', 'D', 'F', 'B', 'L', 'R'], 'slot order U D F B L R');
    for (const e of plan) {
      assert.equal(e.face, centers[e.slot], e.slot + ': face follows centre');
      assert.ok(isAdjacentCenters(e.guideUp, e.face), front + '/' + up + ' ' + e.face + ': guide-up adjacent');
      assert.equal(e.guideUp, schemeGuideUp(e.face, front, up));
    }
  }
});

test('camera scheme: all 24 Front/Up orientations scan canonical facelets with fixed centres', () => {
  const fl = randomCube(8888);
  const pairs = [];
  for (const f of FACE_ORDER) for (const u of FACE_ORDER) if (CubeCamera.isAdjacentCenters(f, u)) pairs.push([f, u]);
  let checked = 0;
  for (const [front, up] of pairs) {
    const plan = CubeCamera.schemeFacePlan(front, up);
    for (const e of plan) {
      const truth = fl[e.face][0].concat(fl[e.face][1], fl[e.face][2]);
      // Photo taken in the scheme's guided orientation for this face.
      const photo = CubeCamera.modelToPhotoGrid(e.face, fl[e.face], e.guideUp);
      const fr = CubeCamera.syntheticFrame(photo, { width: 160, height: 120, seed: 3, light0: 0.78, light1: 1.02, noise: 2 });
      const res = CubeCamera.scanFrame(fr.rgba, fr.width, fr.height, {
        face: e.face, upFace: e.guideUp, rect: fr.rect, knownCenter: e.face
      });
      assert.equal(res.face, e.face, front + '/' + up + ' ' + e.slot + ': face');
      assert.equal(res.status, 'ok', front + '/' + up + ' ' + e.face + ': status ' + JSON.stringify(res.warnings));
      assert.deepEqual(res.colors, truth, front + '/' + up + ' ' + e.face + ': canonical facelets');
      assert.equal(res.centerColor, e.face, 'centre fixed to scheme colour');
      assert.equal(res.centerFixed, true, 'centreFixed flag');
      assert.equal(res.confidences[4], 1, 'fixed centre confidence = 1');
      assert.equal(res.uncertain[4], false, 'fixed centre never uncertain');
      assert.equal(res.photoColors[4], e.face, 'photo grid centre auto-filled');
      checked++;
    }
  }
  assert.equal(checked, 24 * 6);
});

test('camera scheme: knownCentre overrides an unreadable visual centre and ignores it for confidence', () => {
  const fl = randomCube(4242);
  const face = 'F';
  const photo = CubeCamera.modelToPhotoGrid(face, fl[face], CubeCamera.GUIDE_UP[face]);
  const fr = CubeCamera.syntheticFrame(photo, { width: 240, height: 180, seed: 7, light0: 0.8, light1: 1.02 });
  // Paint the physical centre sticker an unreadable purple (and later a wrong
  // sticker colour); the confirmed scheme centre must still be used.
  const x0 = fr.rect.x, y0 = fr.rect.y, cell = fr.rect.w / 3;
  const cx = x0 + cell * 1.5, cy = y0 + cell * 1.5;
  function paintCenter(colour) {
    const rgba = new Uint8ClampedArray(fr.rgba);
    const r = Math.round(cell * 0.22);
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const o = (y * fr.width + x) * 4;
        rgba[o] = colour[0]; rgba[o + 1] = colour[1]; rgba[o + 2] = colour[2]; rgba[o + 3] = 255;
      }
    }
    return rgba;
  }
  const truth = fl[face][0].concat(fl[face][1], fl[face][2]);
  // Without a known centre, a purple centre is unreadable -> fail.
  const purple = paintCenter([150, 0, 150]);
  const plain = CubeCamera.scanFrame(purple, fr.width, fr.height, { face, upFace: CubeCamera.GUIDE_UP[face], rect: fr.rect });
  assert.equal(plain.status, 'fail', 'purple centre without knownCentre fails');
  assert.equal(plain.centerColor, null);
  // With the confirmed scheme centre, the same frame is ok and every sticker
  // except the auto-filled centre matches the truth.
  const fixed = CubeCamera.scanFrame(purple, fr.width, fr.height, {
    face, upFace: CubeCamera.GUIDE_UP[face], rect: fr.rect, knownCenter: face
  });
  assert.equal(fixed.status, 'ok', 'knownCentre recovers the face: ' + JSON.stringify(fixed.warnings));
  assert.equal(fixed.centerColor, face);
  assert.equal(fixed.centerOk, true);
  assert.equal(fixed.centerFixed, true);
  assert.equal(fixed.colors[4], face);
  assert.equal(fixed.photoColors[4], face);
  assert.equal(fixed.confidences[4], 1);
  assert.equal(fixed.uncertain[4], false);
  assert.deepEqual(fixed.colors, truth, 'all 54 facelets correct with fixed centre');
  assert.ok(!fixed.warnings.some((w) => w.indexOf('中心块') >= 0), 'no centre mismatch warning: ' + fixed.warnings.join('|'));
  // Even when the visual centre is a different saturated sticker colour, the
  // confirmed scheme centre wins (and no mismatch warning is emitted).
  const wrongColour = paintCenter([0, 80, 190]); // blue instead of green
  const fixed2 = CubeCamera.scanFrame(wrongColour, fr.width, fr.height, {
    face, upFace: CubeCamera.GUIDE_UP[face], rect: fr.rect, knownCenter: face
  });
  assert.equal(fixed2.colors[4], face, 'scheme centre overrides a wrong-looking visual centre');
  assert.deepEqual(fixed2.colors, truth);
  assert.equal(fixed2.status, 'ok');
});
