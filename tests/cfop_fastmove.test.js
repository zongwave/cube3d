'use strict';
// Differential test: the CFOP solver's private fast move engine
// (CubeSolverCFOP._fast.applyMove) must be byte-identical to the authoritative
// CubeModel.applyMove for every move the solver can emit (U D L R F B and
// their inverse / double = 18 tokens; the cube model has no wide/slice moves,
// parseMove rejects them, and the solver output never contains them).
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const { RandomState } = require('../src/scramble.js');

const FAST = CubeSolverCFOP._fast;
const FACES = ['U', 'D', 'L', 'R', 'F', 'B'];
const SUFFIXES = ['', '2', "'"];
const ALL_MOVES = [];
for (const f of FACES) for (const s of SUFFIXES) ALL_MOVES.push(f + s);

// Normalise IEEE -0 to 0: matrix products produce -0 for some coordinates and
// both the model and the fast path agree on it, but -0 === 0 numerically.
function noNegZero(v) { return v === 0 ? 0 : v; }
// Full per-cubie snapshot: identity (sticker colours), type, position,
// 3x3 orientation matrix and every sticker (local direction + colour).
function cubieState(cube) {
  return cube.getCubies().map((cu) => ({
    identity: cu.stickers.map((s) => s.color).sort().join(''),
    type: cu.type,
    pos: cu.pos.map(noNegZero),
    rot: cu.rot.map(noNegZero),
    stickers: cu.stickers.map((s) => ({ local: s.local.map(noNegZero), color: s.color }))
  })).sort((a, b) => (a.identity < b.identity ? -1 : (a.identity > b.identity ? 1 : 0)));
}
function assertSameCube(actual, expected, label) {
  assert.deepEqual(cubieState(actual), cubieState(expected), label);
}

function randomStates(count, seed) {
  const rng = RandomState.mulberry32(seed);
  const out = [new CubeModel()];
  for (let i = 0; i < count; i++) {
    const len = 6 + Math.floor(rng() * 20);
    const seq = [];
    for (let j = 0; j < len; j++) {
      seq.push(FACES[Math.floor(rng() * 6)] + SUFFIXES[Math.floor(rng() * 3)]);
    }
    const c = new CubeModel();
    c.applySequence(seq);
    out.push(c);
  }
  return out;
}

test('fastApplyMove: all 18 face turns match CubeModel.applyMove on many random states', () => {
  assert.ok(FAST && typeof FAST.applyMove === 'function', 'missing _fast test hook');
  assert.equal(ALL_MOVES.length, 18);
  const states = randomStates(60, 20261229);
  let checked = 0;
  for (let si = 0; si < states.length; si++) {
    const st = states[si];
    for (const mv of ALL_MOVES) {
      const ref = st.clone();
      ref.applyMove(mv);
      const fast = FAST.ensureKeys(st.clone());
      FAST.applyMove(fast, mv);
      assertSameCube(fast, ref, 'move ' + mv + ' on state #' + si);
      // facelets must agree as well (renderer-level view of the same state)
      assert.deepEqual(fast.getFacelets(), ref.getFacelets(), 'facelets after ' + mv);
      checked++;
    }
  }
  assert.equal(checked, states.length * ALL_MOVES.length);
});

test('fastApplyMove: random sequences match the reference step by step and invert back', () => {
  const rng = RandomState.mulberry32(0xC0FFEE);
  let steps = 0;
  for (let trial = 0; trial < 40; trial++) {
    const len = 12 + Math.floor(rng() * 20);
    const seq = [];
    for (let j = 0; j < len; j++) seq.push(FACES[Math.floor(rng() * 6)] + SUFFIXES[Math.floor(rng() * 3)]);
    const initial = new CubeModel();
    initial.applySequence(seq.slice(0, Math.floor(len / 2))); // nontrivial starting state
    const ref = initial.clone();
    const fast = FAST.ensureKeys(initial.clone());
    for (const mv of seq) {
      ref.applyMove(mv);
      FAST.applyMove(fast, mv);
      assertSameCube(fast, ref, 'trial ' + trial + ' after ' + mv + ' in [' + seq.join(' ') + ']');
      steps++;
    }
    // inverse sequence must bring both back to the exact initial state
    const inv = CubeModel.invertSequence(seq);
    ref.applySequence(inv);
    FAST.applySeq(fast, inv);
    assertSameCube(fast, initial, 'trial ' + trial + ' inverse did not restore initial state');
    assertSameCube(ref, initial, 'trial ' + trial + ' reference inverse did not restore initial state');
  }
  assert.ok(steps > 500, 'expected a substantial number of differential steps, got ' + steps);
});

test('fastClone: deep-copies pos/rot, shares only immutable stickers, matches model clone', () => {
  const src = new CubeModel();
  src.applySequence("R U F' L2 D' B");
  const fast = FAST.ensureKeys(src.clone());
  const copy = FAST.clone(fast);
  assertSameCube(copy, src, 'fastClone must reproduce the state exactly');
  // pos/rot arrays are fresh arrays, cubie objects are distinct
  const a = fast.getCubies(), b = copy.getCubies();
  for (let i = 0; i < a.length; i++) {
    assert.notEqual(a[i], b[i]);
    assert.notEqual(a[i].pos, b[i].pos);
    assert.notEqual(a[i].rot, b[i].rot);
    // stickers are immutable during search and intentionally shared
    assert.equal(a[i].stickers, b[i].stickers);
  }
  // mutating the clone must not touch the source
  const beforeSrc = cubieState(fast);
  FAST.applyMove(copy, 'R');
  FAST.applyMove(copy, "U'");
  assert.deepEqual(cubieState(fast), beforeSrc, 'fastClone must not alias pos/rot with its source');
  // and the clone really moved
  assert.notDeepEqual(cubieState(copy), beforeSrc);
});

test('move alphabet: cube model/solver only use the 18 face turns (no wide/slice moves)', () => {
  // parseMove is case-insensitive: lowercase 'r' is the face turn R, not a wide turn.
  assert.equal(CubeModel.parseMove('r').name, 'R');
  // Wide / slice / rotation notation is NOT part of the cube model at all.
  for (const mv of ['M', 'E', 'S', 'x', 'y', 'z', 'Rw', 'Lw', 'Uw', 'Dw', 'Fw', 'Bw', '2R', 'r2w']) {
    assert.equal(CubeModel.parseMove(mv), null, 'CubeModel must reject non-face move ' + mv);
  }
  for (const mv of ALL_MOVES) assert.ok(CubeModel.parseMove(mv), 'face move must parse: ' + mv);
  // a real CFOP solution only ever contains those 18 tokens
  const rng = RandomState.mulberry32(4242);
  for (let i = 0; i < 5; i++) {
    const draw = RandomState.scramble({ rng });
    const c = new CubeModel();
    c.applySequence(draw.moves);
    const res = CubeSolverCFOP.solve(c.toState());
    assert.equal(res.ok, true);
    for (const mv of res.moves) assert.ok(ALL_MOVES.indexOf(mv) >= 0, 'non-face move in solution: ' + mv);
  }
});
