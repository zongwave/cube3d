'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');

const STAGES = new Set([
  '十字(白)', 'F2L-1', 'F2L-2', 'F2L-3', 'F2L-4',
  'OLL-棱朝向', 'OLL-角朝向', 'PLL-角排列', 'PLL-棱排列'
]);

test('CFOP API surface and malformed input', () => {
  assert.equal(CubeSolverCFOP.METHOD, 'CFOP');
  assert.equal(typeof CubeSolverCFOP.solve, 'function');
  assert.equal(typeof CubeSolverCFOP.isSolved, 'function');
  const r = CubeSolverCFOP.solve({ cubies: [] });
  assert.equal(r.ok, false);
  assert.equal(typeof r.reason, 'string');
  assert.ok(r.reason.length > 0);
  assert.deepEqual(r.moves, []);
});

test('CFOP returns no moves on a solved cube', () => {
  const r = CubeSolverCFOP.solve(new CubeModel());
  assert.equal(r.ok, true);
  assert.equal(r.moves.length, 0);
  assert.equal(r.solvedAlready, true);
  assert.equal(CubeSolverCFOP.isSolved(new CubeModel().toState()), true);
});

test('CFOP solves 500 random 25-move scrambles with 2-look LL', () => {
  const ROUNDS = 500;
  let passed = 0;
  let totalMoves = 0;
  let maxMoves = 0;
  let maxMs = 0;
  let totalMs = 0;
  const stageSeen = new Set();
  for (let i = 0; i < ROUNDS; i++) {
    const cube = new CubeModel();
    cube.scramble(25, 25);
    const start = performance.now();
    const res = CubeSolverCFOP.solve(cube.toState());
    const ms = performance.now() - start;
    totalMs += ms;
    if (ms > maxMs) maxMs = ms;

    assert.equal(res.ok, true, 'case ' + i + ' failed: ' + res.reason);
    assert.ok(Array.isArray(res.moves) && res.moves.length > 0, 'case ' + i + ' has no moves');
    assert.equal(res.steps.length, res.moves.length, 'case ' + i + ' steps/moves mismatch');
    assert.ok(res.moves.length <= 110, 'case ' + i + ' too many moves: ' + res.moves.length);
    for (let k = 0; k < res.steps.length; k++) {
      const st = res.steps[k];
      assert.ok(STAGES.has(st.stage), 'case ' + i + ' bad stage: ' + st.stage);
      assert.ok(typeof st.formula === 'string' && st.formula.length > 0, 'case ' + i + ' empty formula');
      assert.equal(st.move, res.moves[k], 'case ' + i + ' move ordering mismatch');
    }
    for (const stage of res.stages) {
      assert.ok(STAGES.has(stage.name), 'case ' + i + ' bad stage name: ' + stage.name);
      assert.ok(stage.moves.length > 0);
      stageSeen.add(stage.name);
    }
    const solved = cube.clone();
    solved.applySequence(res.moves);
    assert.equal(solved.isSolved(), true, 'case ' + i + ' sequence did not solve');
    passed++;
    totalMoves += res.moves.length;
    if (res.moves.length > maxMoves) maxMoves = res.moves.length;
  }
  const avgMoves = totalMoves / passed;
  const avgMs = totalMs / passed;
  console.log('CFOP 500:', JSON.stringify({
    passed,
    rounds: ROUNDS,
    avgMoves: +avgMoves.toFixed(2),
    maxMoves,
    avgMs: +avgMs.toFixed(2),
    maxMs: +maxMs.toFixed(1),
    stages: [...stageSeen].sort()
  }));
  assert.equal(passed, ROUNDS);
  assert.ok(avgMoves <= 75, 'average moves should be <= 75, got ' + avgMoves);
  assert.ok(maxMoves <= 110, 'max moves should be <= 110, got ' + maxMoves);
  assert.ok(maxMs < 150, 'single solve (including first table build) should be < 150ms, got ' + maxMs);
  assert.equal(stageSeen.has('十字(白)'), true);
  assert.equal(stageSeen.has('F2L-1'), true);
  assert.equal(stageSeen.has('F2L-4'), true);
  assert.equal(stageSeen.has('OLL-棱朝向'), true);
  assert.equal(stageSeen.has('OLL-角朝向'), true);
  assert.equal(stageSeen.has('PLL-角排列'), true);
  assert.equal(stageSeen.has('PLL-棱排列'), true);
});

test('CFOP anti-cheat: rebuilt state (toState/fromState) solves 200/200', () => {
  const ROUNDS = 200;
  let passed = 0;
  for (let i = 0; i < ROUNDS; i++) {
    const walk = new CubeModel();
    walk.scramble(25, 25);
    const rebuilt = CubeModel.fromState(walk.toState());
    const res = CubeSolverCFOP.solve(rebuilt);
    assert.equal(res.ok, true, 'anti-cheat case ' + i + ' failed: ' + res.reason);
    const check = CubeModel.fromState(rebuilt.toState());
    check.applySequence(res.moves);
    assert.equal(check.isSolved(), true, 'anti-cheat case ' + i + ' did not solve');
    passed++;
  }
  console.log('CFOP anti-cheat 200:', JSON.stringify({ passed, rounds: ROUNDS }));
  assert.equal(passed, ROUNDS);
});
