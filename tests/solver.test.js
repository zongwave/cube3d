'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeSolver } = require('../src/solver.js');

test('solver rejects malformed input fail-loudly', () => {
  const r = CubeSolver.solve({ cubies: [] });
  assert.equal(r.ok, false);
  assert.equal(typeof r.reason, 'string');
  assert.deepEqual(r.moves, []);
});

test('solver returns no moves on a solved cube', () => {
  const r = CubeSolver.solve(new CubeModel());
  assert.equal(r.ok, true);
  assert.equal(r.moves.length, 0);
  assert.equal(r.solvedAlready, true);
});

test('200 random 25-move scrambles are all solved with correct stages', () => {
  const rounds = 200;
  let passed = 0;
  let totalMoves = 0;
  let maxMoves = 0;
  let totalMs = 0;
  let maxMs = 0;
  const stageNames = new Set();
  for (let i = 0; i < rounds; i++) {
    const scrambleCube = new CubeModel();
    scrambleCube.scramble(25, 25);
    const start = Date.now();
    const result = CubeSolver.solve(scrambleCube.toState());
    const elapsed = Date.now() - start;
    totalMs += elapsed;
    if (elapsed > maxMs) maxMs = elapsed;
    assert.equal(result.ok, true, 'case ' + i + ' failed: ' + result.reason);
    assert.ok(Array.isArray(result.moves) && result.moves.length > 0);
    assert.ok(result.moves.length <= 200, 'case ' + i + ' too many moves: ' + result.moves.length);
    assert.ok(result.steps.every(s => s.move && s.stage && s.formula));
    const solved = scrambleCube.clone();
    solved.applySequence(result.moves);
    assert.equal(solved.isSolved(), true, 'case ' + i + ' sequence did not solve');
    for (const st of result.stages) stageNames.add(st.name);
    passed++;
    totalMoves += result.moves.length;
    if (result.moves.length > maxMoves) maxMoves = result.moves.length;
  }
  const avgMoves = totalMoves / passed;
  const avgMs = totalMs / passed;
  console.log('solver smoke:', JSON.stringify({
    passed,
    rounds,
    avgMoves: +avgMoves.toFixed(2),
    maxMoves,
    avgMs: +avgMs.toFixed(2),
    maxMs,
    stages: [...stageNames]
  }));
  assert.equal(passed, rounds);
  assert.ok(avgMoves < 160, 'average moves should be LBL-normal, got ' + avgMoves);
  assert.ok(avgMs < 500, 'average solve time should be under 500ms, got ' + avgMs);
});
