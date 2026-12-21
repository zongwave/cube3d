'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { RandomState } = require('../src/scramble.js');

// Physical signature of a cube: position -> sorted sticker colours.
// (RandomState's state arrays are ordered canonically, CubeModel keeps its own
// cubie order, so compare by position, never by array index.)
function positionMap(state) {
  const out = new Map();
  for (const cu of state.cubies) {
    out.set(cu.pos.join(','), cu.type + ':' + cu.stickers.map(s => s.color).sort().join(''));
  }
  return out;
}

function physicalEqual(a, b) {
  const ma = positionMap(a);
  const mb = positionMap(b);
  if (ma.size !== mb.size) return false;
  for (const [k, v] of ma) if (mb.get(k) !== v) return false;
  return true;
}

function scrub(str) { return String(str || '').replace(/\s+/g, ' ').trim(); }

test('scramble draws a result with moves/state/length', () => {
  const res = RandomState.scramble();
  assert.ok(Array.isArray(res.moves) && res.moves.length >= 2, 'needs at least two moves (WCA 4b3)');
  assert.equal(res.length, res.moves.length);
  assert.ok(res.state && Array.isArray(res.state.cubies));
  assert.equal(res.state.cubies.length, 26);
});

test('every scramble is a legal sequence that really reaches its state', () => {
  for (let i = 0; i < 12; i++) {
    const res = RandomState.scramble();
    const cube = new CubeModel();
    assert.equal(cube.isSolved(), true);
    // names parse through the model (single source of truth for notation)
    const names = CubeModel.parseSequence(res.moves);
    assert.deepEqual(names, res.moves.map(m => scrub(m)));
    cube.applySequence(names);
    assert.equal(physicalEqual(cube.toState(), res.state), true, 'applied moves must reach res.state');
    assert.equal(cube.isSolved(), false, 'scramble must not be solved');
    const back = CubeModel.fromState(cube.toState());
    back.applySequence(CubeModel.invertSequence(res.moves));
    assert.equal(back.isSolved(), true, 'inverse sequence must solve');
  }
});

test('states can be restored into a working model', () => {
  const res = RandomState.scramble();
  const cube = CubeModel.fromState(res.state);
  assert.equal(cube.isSolved(), false);
  cube.applySequence(CubeModel.invertSequence(res.moves));
  assert.equal(cube.isSolved(), true);
  // the state must survive a toState/fromState round trip byte-for-byte
  const again = CubeModel.fromState(cube.toState());
  assert.equal(JSON.stringify(again.toState()), JSON.stringify(cube.toState()));
});

test('lengths sit in the WCA-typical 20..25 HTM band', () => {
  const rng = RandomState.mulberry32(20261221);
  const lens = [];
  for (let i = 0; i < 20; i++) lens.push(RandomState.scramble({ rng }).length);
  const min = Math.min(...lens);
  const max = Math.max(...lens);
  assert.ok(min >= 18 && min <= 25, 'shortest scramble ' + min);
  assert.ok(max >= 20 && max <= 25, 'longest scramble ' + max);
  const avg = lens.reduce((a, b) => a + b, 0) / lens.length;
  assert.ok(avg >= 19 && avg <= 25, 'average length ' + avg.toFixed(2));
});

test('seeded rng is reproducible', () => {
  const a = RandomState.scramble({ rng: RandomState.mulberry32(7) }).moves.join(' ');
  const b = RandomState.scramble({ rng: RandomState.mulberry32(7) }).moves.join(' ');
  assert.equal(a, b);
  const c = RandomState.scramble({ rng: RandomState.mulberry32(8) }).moves.join(' ');
  assert.notEqual(a, c);
});

test('two consecutive scrambles never repeat a face, nor a mergeable A B A', () => {
  const rng = RandomState.mulberry32(424242);
  const OPPOSITE = { U: 'D', D: 'U', L: 'R', R: 'L', F: 'B', B: 'F' };
  for (let k = 0; k < 15; k++) {
    const moves = RandomState.scramble({ rng }).moves;
    for (let i = 1; i < moves.length; i++) {
      assert.notEqual(moves[i][0], moves[i - 1][0], 'same face twice: ' + moves.join(' '));
    }
    // WCA-style sequence hygiene: an A B A whose two A turns are identical and
    // whose B is the opposite face collapses to B A2, so it must already be
    // gone.  A B A' on opposite faces (e.g. L2 B2 L2 is fine anyway, and
    // U D U' keeps its own turn) is not this pattern and is left alone.
    for (let i = 2; i < moves.length; i++) {
      const first = moves[i - 2], mid = moves[i - 1], last = moves[i];
      const mergeable = first === last && OPPOSITE[first[0]] === mid[0];
      assert.equal(mergeable, false, 'redundant A B A: ' + moves.join(' '));
    }
  }
});

test('scrambles are not clustered on a few states', () => {
  const rng = RandomState.mulberry32(99);
  const seen = new Set();
  for (let i = 0; i < 20; i++) seen.add(RandomState.scramble({ rng }).moves.join(' '));
  assert.equal(seen.size, 20, 'all 20 scrambles should differ');
});

test('corner orientations come out uniformly (WCA 4b3 "all states equally likely")', () => {
  const rng = RandomState.mulberry32(2026);
  const bins = [0, 0, 0];
  const draws = 45;
  for (let i = 0; i < draws; i++) {
    const res = RandomState.scramble({ rng });
    const cube = new CubeModel();
    cube.applySequence(res.moves);
    const coords = RandomState._debug.extractCoords(cube);
    bins[coords.co[0]] += 1;
  }
  // 45 uniform draws over 3 bins: expected 15 each. P(min < 5) is ~1e-4.
  for (let k = 0; k < 3; k++) {
    assert.ok(bins[k] >= 5, 'orientation ' + k + ' under-sampled: ' + bins.join('/'));
  }
  const total = bins.reduce((a, b) => a + b, 0);
  assert.equal(total, draws);
});

test('randomState() hands back a fresh, well-formed, unsolved state', () => {
  const a = RandomState.randomState();
  const b = RandomState.randomState();
  assert.equal(a.cubies.length, 26);
  assert.notEqual(JSON.stringify(a), JSON.stringify(b), 'two random states must differ');
  const cube = CubeModel.fromState(a);
  assert.equal(cube.isSolved(), false);
  assert.equal(cube.getCubies().filter(c => c.type === 'corner').length, 8);
  assert.equal(cube.getCubies().filter(c => c.type === 'edge').length, 12);
  assert.equal(cube.getCubies().filter(c => c.type === 'center').length, 6);
  // every corner piece must carry three stickers on three distinct axes
  for (const cu of cube.getCubies()) {
    if (cu.type !== 'corner') continue;
    const axes = new Set(cu.stickers.map(st => st.local.findIndex(v => v !== 0)));
    assert.equal(axes.size, 3);
  }
});

test('random-state scrambles keep the WCA white-top green-front centres', () => {
  const rng = RandomState.mulberry32(20261222);
  for (let i = 0; i < 10; i++) {
    const res = RandomState.scramble({ rng });
    const cube = new CubeModel();
    cube.applySequence(res.moves);
    const f = cube.getFacelets();
    assert.equal(f.U[1][1], 'U');
    assert.equal(f.F[1][1], 'F');
    assert.equal(CubeModel.faceColors.U, 'white');
    assert.equal(CubeModel.faceColors.F, 'green');
    assert.ok(res.moves.every(m => /^[UDLRFB](2|')?$/.test(m)));
  }
});
