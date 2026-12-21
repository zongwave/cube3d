'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');

test('solved cube has 26 cubies with correct type counts', () => {
  const c = new CubeModel();
  const cubies = c.getCubies();
  assert.equal(cubies.length, 26);
  assert.equal(cubies.filter(x => x.type === 'corner').length, 8);
  assert.equal(cubies.filter(x => x.type === 'edge').length, 12);
  assert.equal(cubies.filter(x => x.type === 'center').length, 6);
  assert.equal(c.isSolved(), true);
  const faces = c.getFacelets();
  assert.deepEqual(faces.U.flat(), Array(9).fill('U'));
  assert.deepEqual(faces.D.flat(), Array(9).fill('D'));
});

test('every face move and its inverse restore the cube', () => {
  for (const face of ['U','D','L','R','F','B']) {
    const c = new CubeModel();
    c.applyMove(face);
    assert.equal(c.isSolved(), false, face + ' should scramble');
    c.applyMove(face + "'");
    assert.equal(c.isSolved(), true, face + " inverse should solve");
    const d = new CubeModel();
    d.applyMove(face + '2');
    d.applyMove(face + '2');
    assert.equal(d.isSolved(), true, face + '2 twice should solve');
  }
});

test('sequence parsing and full inverse restore arbitrary sequence', () => {
  const seq = "R U R' U' F2 B' D L2";
  const c = new CubeModel();
  c.applySequence(seq);
  assert.equal(c.isSolved(), false);
  const inv = CubeModel.invertSequence(seq);
  c.applySequence(inv);
  assert.equal(c.isSolved(), true);
  assert.ok(CubeModel.parseSequence(" R   U R'  ").join(' ').startsWith('R U'));
});

test('clone and state round-trip preserve the exact puzzle', () => {
  const c = new CubeModel();
  c.applySequence("R U F' L2 D' B");
  const d = CubeModel.fromState(c.toState());
  assert.deepEqual(d.getFacelets(), c.getFacelets());
  d.applySequence("R");
  assert.notDeepEqual(d.getFacelets(), c.getFacelets());
});

test('scramble is 20-25 moves and never repeats the same face consecutively', () => {
  for (let i = 0; i < 40; i++) {
    const c = new CubeModel();
    const seq = c.scramble(20, 25);
    assert.ok(seq.length >= 20 && seq.length <= 25);
    for (let j = 1; j < seq.length; j++) {
      assert.notEqual(seq[j][0], seq[j - 1][0], 'same face twice: ' + seq.join(' '));
    }
    assert.equal(c.isSolved(), false);
  }
});

test('Singmaster R turns U face top row toward B', () => {
  const c = new CubeModel();
  c.applyMove('R');
  // R clockwise sends the UFR/UBR top-right stickers toward the back.
  const f = c.getFacelets();
  assert.equal(f.B[1][0], 'U');
  assert.equal(f.U[1][2], 'F');
});

test('solved cube uses WCA white-top green-front colours', () => {
  const c = new CubeModel();
  assert.equal(CubeModel.faceColors.U, 'white');
  assert.equal(CubeModel.faceColors.D, 'yellow');
  assert.equal(CubeModel.faceColors.F, 'green');
  assert.equal(CubeModel.faceColors.B, 'blue');
  const f = c.getFacelets();
  // Sticker identity is still the face token; only the colour map changed.
  assert.equal(f.U[1][1], 'U');
  assert.equal(f.F[1][1], 'F');
  assert.deepEqual(f.U.flat(), Array(9).fill('U'));
  assert.deepEqual(f.F.flat(), Array(9).fill('F'));
});

test('reorient adapts to the white-bottom solver frame and rotates moves', () => {
  const seq = "U R F' L2 D' B";
  assert.deepEqual(CubeModel.rotateSequence(seq, CubeModel.ROT_Z_180),
    ['D', 'L', "F'", 'R2', "U'", 'B']);
  const external = new CubeModel();
  external.applySequence(seq);
  const direct = external.reorient(CubeModel.ROT_Z_180);
  const viaMoves = new CubeModel().reorient(CubeModel.ROT_Z_180);
  viaMoves.applySequence(CubeModel.rotateSequence(seq, CubeModel.ROT_Z_180));
  assert.deepEqual(direct.getFacelets(), viaMoves.getFacelets());
  const roundTrip = direct.reorient(CubeModel.ROT_Z_180);
  assert.deepEqual(roundTrip.getFacelets(), external.getFacelets());
});
