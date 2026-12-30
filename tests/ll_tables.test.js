'use strict';
// Strict contract for the one-look OLL / PLL tables shipped in src/solver_cfop.js.
//
// Every algorithm must, for any legal state:
//   * reach its LL target (orientation solved for OLL; orientation + permutation
//     solved for PLL);
//   * leave the 4 F2L corners, 4 F2L edges, 4 cross edges and the 6 centres
//     untouched: same piece identity, same position, same orientation matrix.
// OLL algorithms must additionally be orientation-independent: they must solve
// the orientation for EVERY legal permutation pair of the last-layer pieces.
// The 4 corners and 4 edges each have 24 permutations, equal parity leaves
// 12*12 + 12*12 = 288 pairs; all 288 are checked for every OLL key
// (215 x 288 = 61,920 checks, exhaustive, no sampling).
//
// the same checks (tools/ll_verify.js) run fail-fast inside tools/gen_ll_tables.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const { RandomState } = require('../src/scramble.js');
const LV = require('../tools/ll_verify.js');

const TABLES = CubeSolverCFOP._llTables;

test('LL tables: OLL 215 / PLL 287 entries, every key round-trips through its state cube', () => {
  assert.ok(TABLES && TABLES.oll && TABLES.pll, 'missing _llTables export');
  assert.equal(Object.keys(TABLES.oll).length, 215);
  assert.equal(Object.keys(TABLES.pll).length, 287);
  const c0 = LV.makeOriCube('11110000');
  assert.equal(LV.oriKey(c0), '11110000');
  const p0 = LV.makePllCube('01230123');
  assert.equal(LV.pllKey(p0), '01230123');
  for (const k of Object.keys(TABLES.oll)) {
    assert.match(k, /^[01]{4}[012]{4}$/, 'bad OLL key ' + k);
    assert.equal(LV.oriKey(LV.makeOriCube(k)), k, 'state cube does not reproduce OLL key ' + k);
  }
  for (const k of Object.keys(TABLES.pll)) {
    assert.match(k, /^[0-3]{8}$/, 'bad PLL key ' + k);
    const cube = LV.makePllCube(k);
    assert.equal(LV.pllKey(cube), k, 'state cube does not reproduce PLL key ' + k);
    assert.equal(LV.oriKey(cube), '11110000', 'PLL state cube must be oriented');
  }
});

test('LL tables: every OLL algorithm strictly preserves F2L + cross + centres', () => {
  const keys = Object.keys(TABLES.oll);
  let checked = 0;
  for (const k of keys) {
    const moves = TABLES.oll[k].split(' ');
    const r = LV.verifyOllEntry(k, moves);
    assert.ok(r.ok, 'OLL ' + k + ' failed strict F2L check: ' + r.reason + ' | alg: ' + TABLES.oll[k]);
    checked++;
  }
  assert.equal(checked, 215);
});

test('LL tables: every PLL algorithm strictly preserves F2L + cross + centres', () => {
  const keys = Object.keys(TABLES.pll);
  let checked = 0;
  for (const k of keys) {
    const moves = TABLES.pll[k].split(' ');
    const r = LV.verifyPllEntry(k, moves);
    assert.ok(r.ok, 'PLL ' + k + ' failed strict F2L check: ' + r.reason + ' | alg: ' + TABLES.pll[k]);
    checked++;
  }
  assert.equal(checked, 287);
});

test('LL tables: OLL algorithms are orientation-independent over ALL 288 legal LL permutation pairs', () => {
  const pairs = LV.allLegalPermPairs();
  assert.equal(pairs.length, 288, '4 corner perms x 4 edge perms with equal parity must give 288 pairs');
  const keys = Object.keys(TABLES.oll);
  let checks = 0;
  for (const k of keys) {
    const r = LV.checkOriIndependence(k, TABLES.oll[k].split(' '), pairs);
    assert.ok(r.ok, 'OLL ' + k + ' is not orientation-independent: ' + r.reason + ' | alg: ' + TABLES.oll[k]);
    checks += pairs.length;
  }
  assert.equal(keys.length, 215);
  assert.equal(checks, 61920, 'must be the full 215 x 288 product, not a sample');
  console.log('LL OLL independence: ' + keys.length + ' algs x ' + pairs.length + ' legal permutation pairs = ' + checks + ' checks');
});

test('LL tables: strict check rejects F2L-breaking / wrong-target algorithms (negative control)', () => {
  // 1) a single face turn moves F2L pieces: identity/position/orientation diff must fail
  const moved = new CubeModel();
  moved.applyMove('R');
  const d = LV.diffNonLL(LV.snapshotNonLL(new CubeModel()), moved);
  assert.equal(d.ok, false);
  assert.match(d.reason, /moved|orientation/);
  // 2) an algorithm that preserves F2L but does not reach the PLL target is rejected
  const wrongTarget = LV.verifyPllEntry('10230132', ['U']);
  assert.equal(wrongTarget.ok, false);
  assert.match(wrongTarget.reason, /target|orientation/);
  // 3) an F2L-breaking algorithm is rejected even if it happens to reach the LL key
  const bogus = "R' U' R U' R U R U' R' U R U R2".split(' ');
  const r = LV.verifyPllEntry('10230132', bogus);
  assert.equal(r.ok, false, 'bogus alg should be rejected');
  assert.match(r.reason, /moved|vanished|target|orientation/i);
  // 4) sanity: the real entry for the same key passes
  assert.equal(LV.verifyPllEntry('10230132', TABLES.pll['10230132'].split(' ')).ok, true);
});

test('LL tables: algs do not disturb non-U pieces on arbitrary legal states (16 states x 502 algs, full product)', () => {
  const rng = RandomState.mulberry32(20261229);
  const states = [];
  for (let i = 0; i < 16; i++) {
    const draw = RandomState.scramble({ rng });
    const c = new CubeModel();
    c.applySequence(draw.moves);
    states.push(c);
  }
  let checked = 0;
  for (const kind of ['oll', 'pll']) {
    const keys = Object.keys(TABLES[kind]);
    for (const k of keys) {
      const moves = TABLES[kind][k].split(' ');
      for (let si = 0; si < states.length; si++) {
        const r = LV.verifyOnAnyState(states[si], moves);
        assert.ok(r.ok, kind.toUpperCase() + ' ' + k + ' disturbed a non-U piece on random state ' + si + ': ' + r.reason);
        checked++;
      }
    }
  }
  assert.equal(checked, 16 * (215 + 287), 'must be the full 16 states x 502 algs = 8,032 product');
  console.log('LL arbitrary-state: 16 states x 502 algs = ' + checked + ' checks');
});
