'use strict';
// CFOP teaching layer:
//   * CubeLesson: groups (Cross / F2L pairs / OLL / PLL), target pieces and
//     slots, descriptions, formula token positions and the pure view state;
//   * CubeApp teaching controls: forward play, step back (autoStepBack),
//     jump to step / group (jumpToStep), highlight sync;
//   * CubeRenderer highlight pass (glow on target pieces / slots) without
//     changing the picked geometry.
// The solve result itself (moves / steps / 1-look) is never modified.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const { CubeSolver } = require('../src/solver.js');
const { CubeLesson } = require('../src/lesson.js');
const { CubeRenderer } = require('../src/render.js');
const { CubeApp } = require('../src/app.js');
const { RandomState } = require('../src/scramble.js');

const N = { U:[0,1,0], D:[0,-1,0], R:[1,0,0], L:[-1,0,0], F:[0,0,1], B:[0,0,-1] };
const SLOTS = [
  { name:'URF', cornerColors:['U','R','F'], edgeColors:['R','F'] },
  { name:'UFL', cornerColors:['U','F','L'], edgeColors:['F','L'] },
  { name:'UBL', cornerColors:['U','L','B'], edgeColors:['L','B'] },
  { name:'UBR', cornerColors:['U','B','R'], edgeColors:['B','R'] }
];
const CROSS_COLORS = [['U','R'], ['U','F'], ['U','L'], ['U','B']];

function scrambleCube(seed, nth) {
  const rng = RandomState.mulberry32(seed);
  let draw = null;
  for (let i = 0; i <= (nth || 0); i++) draw = RandomState.scramble({ rng });
  const c = new CubeModel();
  c.applySequence(draw.moves);
  return { cube: c, moves: draw.moves };
}
function faceOfNormal(n) {
  if (n[1] >= 0.5) return 'U';
  if (n[1] <= -0.5) return 'D';
  if (n[0] >= 0.5) return 'R';
  if (n[0] <= -0.5) return 'L';
  if (n[2] >= 0.5) return 'F';
  if (n[2] <= -0.5) return 'B';
  return null;
}
function isPlaced(cu) {
  for (const st of cu.stickers) {
    if (faceOfNormal(CubeModel.mulVec(cu.rot, st.local)) !== st.color) return false;
  }
  return true;
}
function findLessonWithRealPll() {
  const rng = RandomState.mulberry32(20261229);
  for (let i = 0; i < 40; i++) {
    const draw = RandomState.scramble({ rng });
    const cube = new CubeModel();
    cube.applySequence(draw.moves);
    const res = CubeSolverCFOP.solve(cube.toState());
    const lesson = CubeLesson.build(cube, res);
    const f2l = lesson ? lesson.groups.filter((g) => g.phase === 'f2l') : [];
    const pll = lesson && lesson.groups.find((g) => g.phase === 'pll' && !/skip/i.test(g.caseName));
    if (pll && f2l.length === 4 && lesson.groups.length === 7) return { cube, res, lesson, draw };
  }
  throw new Error('no scramble with a non-skip PLL found');
}

function prefixStates(cube, lesson) {
  const states = [cube.clone()];
  for (let i = 0; i < lesson.sequence.length; i++) {
    const c = states[i].clone();
    c.applyMove(lesson.sequence[i].move);
    states.push(c);
  }
  return states;
}
function cubeAt(cube, lesson, k) { return prefixStates(cube, lesson)[k]; }

test('lesson: CFOP solve groups Cross -> 4 F2L pairs -> OLL -> PLL on the raw stage boundaries', () => {
  const { cube, res, lesson } = findLessonWithRealPll();
  assert.equal(lesson.method, 'CFOP');
  assert.equal(lesson.source, 'raw');
  assert.equal(lesson.totalSteps, res.rawSteps.length);
  assert.equal(lesson.totalSteps, lesson.moves.length);
  const phases = lesson.groups.map((g) => g.phase);
  assert.equal(phases[0], 'cross');
  assert.deepEqual(phases.slice(1, 5), ['f2l', 'f2l', 'f2l', 'f2l']);
  assert.equal(phases[5], 'oll');
  assert.equal(phases[6], 'pll');
  assert.equal(lesson.groups.length, 7);
  assert.equal(lesson.groups[0].title, 'Cross 白十字');
  for (let k = 1; k <= 4; k++) assert.equal(lesson.groups[k].title, 'F2L pair ' + k);
  assert.equal(lesson.groups[5].title, 'OLL 顶层朝向');
  assert.equal(lesson.groups[6].title, 'PLL 顶层排列');
  // groups partition [0, rawSteps.length) and replay the raw solver steps
  assert.equal(lesson.groups[0].from, 0);
  for (let i = 1; i < lesson.groups.length; i++) {
    assert.equal(lesson.groups[i].from, lesson.groups[i - 1].to);
  }
  assert.equal(lesson.groups[lesson.groups.length - 1].to, res.rawSteps.length);
  const flat = [].concat(...lesson.groups.map((g) => g.moves));
  assert.deepEqual(flat, res.rawSteps.map((s) => s.move), 'lesson groups must replay the raw solver steps');
  assert.equal(lesson.steps.length, res.rawSteps.length);
  for (let i = 0; i < res.rawSteps.length; i++) {
    assert.equal(lesson.steps[i].move, res.rawSteps[i].move);
    assert.equal(lesson.steps[i].stage, res.rawSteps[i].stage);
    assert.equal(lesson.steps[i].formula, res.rawSteps[i].formula);
  }
  for (const g of lesson.groups) {
    assert.equal(g.moves.length, g.stepIndexes.length);
    assert.equal(g.to - g.from, g.moves.length);
    assert.ok(g.completion && g.completion.kind, g.title + ' must declare its completion condition');
  }
  // the raw teaching sequence and the official (simplified) solution both solve
  const rawRun = cube.clone();
  rawRun.applySequence(flat);
  assert.equal(rawRun.isSolved(), true, 'raw teaching sequence must solve the cube');
  assert.deepEqual(lesson.simplifiedMoves, res.moves);
  const simpleRun = cube.clone();
  simpleRun.applySequence(res.moves);
  assert.equal(simpleRun.isSolved(), true, 'simplified solver moves must still solve the cube');
  // phases summary
  const ph = {};
  for (const p of lesson.phases) ph[p.phase] = p;
  assert.deepEqual(Object.keys(ph), ['cross', 'f2l', 'oll', 'pll']);
  for (const p of lesson.phases) assert.equal(p.present, true, p.phase + ' must be present');
  assert.equal(ph.cross.steps + ph.f2l.steps + ph.oll.steps + ph.pll.steps, res.rawSteps.length);
  // F2L pairs: slot attribution is a permutation of the 4 slots and the text
  // names the corner + edge + slot (e.g. "白红绿角 + 红绿棱 → URF 槽位").
  const slotNames = lesson.groups.filter((g) => g.phase === 'f2l').map((g) => g.slot);
  assert.deepEqual(slotNames.slice().sort(), ['UBL', 'UBR', 'UFL', 'URF']);
  for (const g of lesson.groups.filter((x) => x.phase === 'f2l')) {
    assert.match(g.desc, /角 \+ .+棱 → U[A-Z]{2} 槽位/);
    assert.ok(g.targets && g.targets.cubies.length === 2, 'F2L targets = corner + edge');
    assert.ok(g.targets.cubies.some((k) => k.length === 3), 'corner key');
    assert.ok(g.targets.cubies.some((k) => k.length === 2), 'edge key');
    assert.equal(g.targets.slots.length, 2);
    assert.deepEqual(g.completion, { kind: 'slot', slot: g.slot });
  }
  // OLL / PLL targets are last-layer (D yellow) pieces
  for (const g of lesson.groups.filter((x) => x.phase === 'oll' || x.phase === 'pll')) {
    assert.ok(g.targets.cubies.length > 0);
    for (const k of g.targets.cubies) assert.ok(k.indexOf('D') >= 0, g.title + ' target ' + k + ' must be a last-layer piece');
    assert.ok(g.desc.indexOf(g.caseName) >= 0, 'description names the case: ' + g.desc);
  }
});

test('lesson: every group ends exactly at its stage boundary (no tolerance window)', () => {
  let checked = 0;
  for (let nth = 0; nth < 12; nth++) {
    const { cube } = scrambleCube(20261230, nth);
    const res = CubeSolverCFOP.solve(cube.toState());
    assert.equal(res.ok, true);
    const lesson = CubeLesson.build(cube, res);
    assert.ok(lesson && lesson.groups.length);
    assert.equal(lesson.source, 'raw');
    assert.equal(lesson.totalSteps, res.rawSteps.length);
    assert.equal(lesson.mapping.valid, true, 'raw <-> simplified mapping must cover every raw step exactly once');
    const states = prefixStates(cube, lesson);
    const total = lesson.totalSteps;
    assert.equal(states[total].isSolved(), true, 'teaching replay must end solved');

    // Cross: targets are exactly the white edges not placed at the start; the
    // cross is complete at the end of the Cross group itself.
    const cross = lesson.groups[0];
    assert.equal(cross.phase, 'cross');
    assert.equal(cross.from, 0);
    assert.equal(cross.completion.kind, 'cross');
    const unplacedWhite = CROSS_COLORS.filter((cols) => {
      const cu = states[0].findCubieByColors(cols);
      return cu && !isPlaced(cu);
    }).map((cols) => cols.slice().sort().join(''));
    assert.deepEqual(cross.targets.cubies, unplacedWhite);
    for (const k of cross.targets.cubies) assert.ok(k.indexOf('U') >= 0, 'cross targets are white edges');
    for (const sl of cross.targets.slots) {
      assert.equal(sl[1], 1, 'cross slots live on the U layer');
      assert.equal(sl.filter((v) => v !== 0).length, 2, 'cross slot = U-layer edge position');
    }
    for (const cols of CROSS_COLORS) {
      const cu = states[cross.to].findCubieByColors(cols);
      assert.ok(cu && isPlaced(cu), 'cross edge ' + cols.join('') + ' must be placed exactly at the cross group end');
    }

    // F2L: each group starts with its slot unsolved and ends with its slot
    // solved; every previously solved slot is still solved at that boundary.
    const f2lGroups = lesson.groups.filter((g) => g.phase === 'f2l');
    assert.ok(f2lGroups.length >= 3);
    const slotsSeen = [];
    for (const g of f2lGroups) {
      assert.ok(g.slot, g.title + ' must carry a slot');
      assert.ok(SLOTS.some((s) => s.name === g.slot), 'unknown slot ' + g.slot);
      slotsSeen.push(g.slot);
      const slot = SLOTS.find((s) => s.name === g.slot);
      assert.deepEqual(g.completion, { kind: 'slot', slot: g.slot });
      assert.equal(g.targets.cubies[0], slot.cornerColors.slice().sort().join(''));
      assert.equal(g.targets.cubies[1], slot.edgeColors.slice().sort().join(''));
      assert.ok(g.desc.indexOf(slot.name) >= 0, g.desc + ' must name slot ' + slot.name);
      for (const si of g.stepIndexes) assert.equal(res.rawSteps[si].slot, g.slot);
      assert.equal(isSlotSolved(states[g.from], slot), false, g.title + ': slot ' + g.slot + ' must be unsolved at group start');
      assert.equal(isSlotSolved(states[g.to], slot), true, g.title + ': slot ' + g.slot + ' must be solved exactly at group end');
      for (const prev of f2lGroups) {
        if (prev === g || prev.to > g.to) continue;
        const ps = SLOTS.find((s) => s.name === prev.slot);
        assert.ok(isSlotSolved(states[g.to], ps), g.title + ': previously solved slot ' + prev.slot + ' must stay solved');
      }
    }
    assert.equal(new Set(slotsSeen).size, slotsSeen.length, 'each F2L pair works on a distinct slot');
    // Slots solved right after the cross are XCross slots: no F2L group, and
    // reported explicitly in lesson.xcross / lesson.skipped.
    for (const xs of lesson.xcross) {
      assert.ok(!slotsSeen.includes(xs), 'XCross slot ' + xs + ' must not get an F2L group');
      const sl = SLOTS.find((s) => s.name === xs);
      assert.ok(isSlotSolved(states[cross.to], sl), 'XCross slot ' + xs + ' must be solved at the cross end');
      assert.equal(isSlotSolved(states[0], sl), false, 'XCross slot ' + xs + ' must be unsolved at the start');
      assert.ok(lesson.skipped.some((x) => x.phase === 'f2l' && x.slot === xs && x.reason === 'xcross'));
    }

    // OLL: exists only when the last layer is not oriented; targets are the
    // misoriented last-layer (yellow) pieces by identity; orientation is done
    // exactly at the OLL group end.
    const oll = lesson.groups.find((g) => g.phase === 'oll');
    if (oll) {
      assert.equal(oll.completion.kind, 'oll');
      const llAtOllStart = llByIdentity(states[oll.from]);
      assert.equal(llAtOllStart.length, 8);
      const misoriented = llAtOllStart.filter((cu) => !isOrientedOnD(states[oll.from], cu));
      assert.ok(misoriented.length > 0, 'an OLL group must start with misoriented last-layer pieces');
      const wantKeys = (misoriented.length ? misoriented : llAtOllStart).map((cu) => cu.stickers.map((s) => s.color).sort().join('')).sort();
      assert.deepEqual(oll.targets.cubies.slice().sort(), wantKeys);
      for (const k of oll.targets.cubies) assert.ok(k.indexOf('D') >= 0, 'OLL target ' + k + ' must be a last-layer piece');
      for (const cu of llByIdentity(states[oll.to])) {
        assert.ok(isOrientedOnD(states[oll.to], cu), 'OLL must orient every last-layer piece exactly at the OLL group end');
      }
    }

    // PLL: targets are the misplaced last-layer pieces by identity at the PLL
    // start; the last layer is fully placed exactly at the PLL group end.
    const pll = lesson.groups.find((g) => g.phase === 'pll');
    if (pll) {
      assert.equal(pll.completion.kind, 'pll');
      const llAtPllStart = llByIdentity(states[pll.from]);
      const misplaced = llAtPllStart.filter((cu) => !isPlaced(cu));
      const wantPll = (misplaced.length ? misplaced : llAtPllStart).map((cu) => cu.stickers.map((s) => s.color).sort().join('')).sort();
      assert.deepEqual(pll.targets.cubies.slice().sort(), wantPll);
      for (const cu of llByIdentity(states[pll.to])) {
        assert.ok(isPlaced(cu), 'PLL must place every last-layer piece exactly at the PLL group end');
      }
    } else {
      assert.ok(lesson.skipped.some((x) => x.phase === 'pll' && x.reason === 'skip'),
        'a missing PLL group must be reported as skipped');
    }
    assert.equal(states[total].isSolved(), true, 'lesson replay must end solved');
    checked++;
  }
  assert.equal(checked, 12);
});

test('lesson: raw <-> simplified boundary mapping is explicit and traceable', () => {
  let checked = 0, sawJoint = 0, sawCancel = 0, sawMerge = 0;
  for (let nth = 0; nth < 12; nth++) {
    const { cube } = scrambleCube(20261230, nth);
    const res = CubeSolverCFOP.solve(cube.toState());
    const lesson = CubeLesson.build(cube, res);
    const m = lesson.mapping;
    assert.ok(m && m.valid, 'mapping must exist and cover every raw step');
    assert.equal(m.rawCount, res.rawSteps.length);
    assert.equal(m.simplifiedCount, res.moves.length);
    assert.equal(m.steps.length, res.steps.length);
    // every raw step is covered exactly once (folded into a simplified step or cancelled)
    const cover = new Array(res.rawSteps.length).fill(0);
    for (const x of m.steps) for (const ri of x.rawIndexes) cover[ri]++;
    for (const x of m.cancelled) for (const ri of x.rawIndexes) cover[ri]++;
    assert.deepEqual(cover, new Array(res.rawSteps.length).fill(1));
    const states = prefixStates(cube, lesson);
    for (let k = 0; k < m.steps.length; k++) {
      const x = m.steps[k];
      assert.equal(x.move, res.moves[k], 'simplified move order must match res.moves');
      assert.equal(x.index, k);
      assert.ok(x.rawIndexes.length >= 1);
      assert.equal(x.sources.length, x.rawIndexes.length);
      assert.equal(x.merged, x.rawIndexes.length > 1);
      for (const src of x.sources) {
        assert.equal(src.move, res.rawSteps[src.rawIndex].move);
        assert.equal(src.stage, res.rawSteps[src.rawIndex].stage);
        assert.ok(src.groupIndex >= 0 && src.groupIndex < lesson.groups.length);
        assert.ok(src.tokenIndex >= 0 && src.tokenExact, 'source must carry its formula token');
        assert.equal(lesson.groups[src.groupIndex].formulaMoves[src.tokenIndex], src.move);
        assert.equal(lesson.steps[src.rawIndex].simplifiedIndex, k);
      }
      const grpSet = [...new Set(x.sources.map((s) => s.groupIndex))];
      assert.equal(x.crossGroup, grpSet.length > 1);
      // the raw source moves compose to the same transformation as the simplified move
      const from = states[x.rawIndexes[0]];
      const probe = from.clone();
      for (const ri of x.rawIndexes) probe.applyMove(res.rawSteps[ri].move);
      const ref = from.clone();
      ref.applyMove(x.move);
      assert.equal(JSON.stringify(probe.getFacelets()), JSON.stringify(ref.getFacelets()),
        'raw sources ' + x.rawIndexes + ' must compose to ' + x.move);
      const rawStages = [...new Set(x.rawIndexes.map((ri) => res.rawSteps[ri].stage))];
      assert.deepEqual(x.stages.slice().sort(), rawStages.slice().sort());
      if (x.merged) sawMerge++;
      if (x.crossGroup) sawJoint++;
    }
    for (const c of m.cancelled) {
      assert.equal(c.kind, 'cancel');
      assert.equal(c.move, null);
      assert.ok(c.rawIndexes.length >= 2);
      const from = states[c.rawIndexes[0]];
      const probe = from.clone();
      for (const ri of c.rawIndexes) probe.applyMove(res.rawSteps[ri].move);
      assert.equal(JSON.stringify(probe.getFacelets()), JSON.stringify(from.getFacelets()),
        'cancelled raw steps ' + c.rawIndexes + ' must be the identity');
      for (const ri of c.rawIndexes) assert.equal(lesson.steps[ri].simplifiedOp, 'cancelled');
      sawCancel++;
    }
    // jointSteps = exactly the cross-group mapping entries (merged or cancelled)
    const wantJoint = m.steps.filter((x) => x.crossGroup).length + m.cancelled.filter((x) => x.crossGroup).length;
    assert.equal(lesson.jointSteps.length, wantJoint);
    checked++;
  }
  assert.equal(checked, 12);
  assert.ok(sawMerge > 0, 'sample must exercise a merge');
  assert.ok(sawCancel > 0, 'sample must exercise a cancellation');
  assert.ok(sawJoint > 0, 'sample must exercise a cross-group joint step');
});

test('lesson: deterministic boundary regressions (cross-boundary merge/cancel, XCross, PLL skip, AUF)', () => {
  function solveScramble(str) {
    const cube = new CubeModel();
    cube.applySequence(str);
    const res = CubeSolverCFOP.solve(cube.toState());
    assert.equal(res.ok, true, 'solve failed for ' + str);
    const lesson = CubeLesson.build(cube, res);
    assert.equal(lesson.source, 'raw');
    assert.equal(lesson.mapping.valid, true);
    // exact one-to-one formula tokens in every group of every sample
    for (const g of lesson.groups) {
      assert.equal(g.formulaExact, true, g.title + ' formula tokens must be exact');
      assert.equal(g.formulaMoves.length, g.moves.length);
      for (let k = g.from; k < g.to; k++) {
        const st = lesson.steps[k];
        assert.equal(st.tokenExact, true);
        assert.equal(g.formulaMoves[st.tokenIndex], st.move);
        assert.equal(st.stepInGroup, k - g.from);
      }
    }
    return { cube, res, lesson };
  }

  // 1) Cross -> F2L-1 inverse cancellation: the cross group's last raw move
  //    (R') and the first raw move of F2L-1 (R) cancel in the simplified
  //    solution; the teaching sequence keeps both so the Cross boundary is exact.
  {
    const { cube, res, lesson } = solveScramble("B2 D2 F2 L2 U R2 U' B2 U' R2 B2 R2 F R' B2 L2 U' R' B R2 U L B'");
    const cross = lesson.groups[0], f2l1 = lesson.groups[1];
    assert.equal(cross.phase, 'cross');
    assert.equal(f2l1.phase, 'f2l');
    const c = lesson.cancelled.find((x) => x.rawIndexes.includes(cross.to - 1) && x.rawIndexes.includes(cross.to));
    assert.ok(c, 'expected a cancelled pair across the Cross / F2L boundary');
    assert.equal(c.kind, 'cancel');
    assert.equal(c.crossGroup, true);
    assert.deepEqual(c.sources.map((s) => s.move), ["R'", 'R']);
    assert.deepEqual(c.stages, ['十字(白)', 'F2L-1']);
    assert.deepEqual(c.groups, [0, 1]);
    assert.ok(lesson.jointSteps.includes(c), 'cross-group cancellation must be a joint step');
    assert.equal(cross.mergedWithNext.kind, 'cancel');
    assert.deepEqual(cross.mergedWithNext.rawMoves, ["R'", 'R']);
    assert.match(cross.desc, /抵消/);
    assert.equal(res.rawSteps.length, res.moves.length + 2, 'the cancelled pair shortens the simplified solution by 2');
    // the Cross group still completes the cross exactly at its own end
    const st = cubeAt(cube, lesson, cross.to);
    for (const cols of CROSS_COLORS) {
      const cu = st.findCubieByColors(cols);
      assert.ok(cu && isPlaced(cu), 'cross must be complete at the Cross group end');
    }
  }

  // 2) F2L-4 -> OLL same-face merge (R' R' -> R2): the two raw moves are in
  //    different groups; the simplified step is flagged crossGroup / joint.
  {
    const { lesson } = solveScramble("L2 B2 R2 D F2 D U R2 D L2 B2 F2 L2 U R' D' F' L F U L B' R2 B");
    const f2l4 = lesson.groups.filter((g) => g.phase === 'f2l').pop();
    const oll = lesson.groups.find((g) => g.phase === 'oll');
    const m = lesson.mapping.steps.find((x) => x.move === 'R2' && x.crossGroup &&
      x.rawIndexes.includes(f2l4.to - 1) && x.rawIndexes.includes(f2l4.to));
    assert.ok(m, 'expected a merged joint step across the F2L-4 / OLL boundary');
    assert.equal(m.kind, 'merge');
    assert.equal(m.merged, true);
    assert.equal(m.crossStage, true);
    assert.deepEqual(m.sources.map((s) => s.move), ["R'", "R'"]);
    assert.deepEqual(m.groups, [f2l4.index, oll.index]);
    assert.ok(lesson.jointSteps.includes(m));
    assert.equal(f2l4.mergedWithNext.kind, 'merge');
    assert.equal(f2l4.mergedWithNext.move, 'R2');
    assert.deepEqual(f2l4.mergedWithNext.rawMoves, ["R'", "R'"]);
    assert.match(f2l4.desc, /合并为 R2/);
  }

  // 3) OLL -> PLL boundary carries both a merge (D2 D' -> D) and a cancellation
  //    (B' B) between the same two groups; nested raw indexes are traced.
  {
    const { lesson } = solveScramble("R2 F2 U' B2 U B2 R2 U2 R2 D' L2 D2 F2 D2 F R B2 L2 F2 D' U2 F' L'");
    const oll = lesson.groups.find((g) => g.phase === 'oll');
    const pll = lesson.groups.find((g) => g.phase === 'pll');
    const merged = lesson.mapping.steps.find((x) => x.crossGroup && x.groups.includes(oll.index) && x.groups.includes(pll.index));
    assert.ok(merged, 'expected a cross-group merge at the OLL / PLL boundary');
    assert.equal(merged.move, 'D');
    assert.equal(merged.kind, 'merge');
    assert.deepEqual(merged.sources.map((s) => s.move), ['D2', "D'"]);
    const cancelled = lesson.cancelled.find((x) => x.crossGroup && x.groups.includes(oll.index) && x.groups.includes(pll.index));
    assert.ok(cancelled, 'expected a cross-group cancellation at the OLL / PLL boundary');
    assert.deepEqual(cancelled.sources.map((s) => s.move), ["B'", 'B']);
    assert.ok(lesson.jointSteps.includes(merged) && lesson.jointSteps.includes(cancelled));
  }

  // 4) PLL skip: no PLL group at all; the last group end is already solved and
  //    the phase is reported as skipped.
  {
    const { cube, lesson } = solveScramble("R2 U' F2 U' F2 L2 R2 U L2 B2 R2 B2 U' L2 R B D' B2 L U' F' D' L' R");
    assert.equal(lesson.groups.some((g) => g.phase === 'pll'), false, 'no PLL group when PLL is skipped');
    assert.equal(lesson.phases.find((p) => p.phase === 'pll').present, false);
    assert.ok(lesson.skipped.some((x) => x.phase === 'pll' && x.reason === 'skip'));
    const last = lesson.groups[lesson.groups.length - 1];
    assert.equal(last.phase, 'oll');
    assert.equal(cubeAt(cube, lesson, last.to).isSolved(), true, 'cube is solved right after the OLL group');
  }

  // 5) PLL skip with AUF only (one D turn) + a multi-run F2L group (eject run
  //    followed by the insertion run): each run has exact 1:1 tokens.
  {
    const { lesson } = solveScramble("D' F2 D F2 D2 R2 D' L2 U' F2 U R2 B2 U2 B U2 R F U B2 R2 B L2");
    const pll = lesson.groups.find((g) => g.phase === 'pll');
    assert.ok(pll, 'this scramble ends with an AUF-only PLL group');
    assert.match(pll.caseName, /skip/i);
    assert.ok(pll.moves.every((m) => m.charAt(0) === 'D'));
    assert.match(pll.desc, /AUF/);
    const multi = lesson.groups.find((g) => g.phase === 'f2l' && g.formulaRuns.length === 2);
    assert.ok(multi, 'expected an F2L group with an eject run + insertion run');
    assert.equal(multi.formulaRuns[0].exact, true);
    assert.equal(multi.formulaRuns[1].exact, true);
    assert.equal(multi.formulaRuns[0].moves.length + multi.formulaRuns[1].moves.length, multi.moves.length);
    assert.match(multi.formulaRuns[0].formula, /取出/);
    assert.equal(multi.formulaRuns[0].formulaMoves.length, multi.formulaRuns[0].moves.length);
    assert.equal(multi.formulaRuns[1].formulaMoves.length, multi.formulaRuns[1].moves.length);
  }

  // 6) XCross: the UBL slot is already solved right after the cross, so there
  //    is no F2L-1 group; pair numbers follow the stages (F2L pair 2..4) and
  //    the pre-solved slot is reported explicitly instead of mis-attributed.
  {
    const { cube, lesson } = solveScramble("B2 R2 D' L2 U' L2 F2 D2 B2 D' L2 U' B2 R F U' R U2 L R' B' D' L2");
    assert.deepEqual(lesson.xcross, ['UBL']);
    const f2l = lesson.groups.filter((g) => g.phase === 'f2l');
    assert.equal(f2l.length, 3);
    assert.deepEqual(f2l.map((g) => g.title), ['F2L pair 2', 'F2L pair 3', 'F2L pair 4']);
    assert.ok(!f2l.some((g) => g.slot === 'UBL'), 'the XCross slot must not be attributed to a group');
    assert.ok(lesson.skipped.some((x) => x.phase === 'f2l' && x.stage === 'F2L-1' && x.slot === 'UBL' && x.reason === 'xcross'));
    const cross = lesson.groups[0];
    assert.equal(isSlotSolved(cubeAt(cube, lesson, cross.to), SLOTS.find((s) => s.name === 'UBL')), true);
  }
});

function isSlotSolved(cube, slot) {
  const corner = cube.findCubieByColors(slot.cornerColors);
  const edge = cube.findCubieByColors(slot.edgeColors);
  return !!(corner && isPlaced(corner) && edge && isPlaced(edge));
}
function llByIdentity(cube) {
  return cube.getCubies().filter((cu) => cu.type !== 'center' && cu.stickers.some((s) => s.color === 'D'));
}
function isOrientedOnD(cube, cu) {
  return cu.pos[1] === -1 && cube.colorAt(cu, N.D) === 'D';
}

test('lesson: formula tokens follow the steps and piece names are readable', () => {
  assert.equal(CubeLesson.pieceName(['U', 'R', 'F'], 'corner'), '白红绿角');
  assert.equal(CubeLesson.pieceName(['F', 'R'], 'edge'), '红绿棱');
  assert.equal(CubeLesson.pieceName(['D', 'B', 'L'], 'corner'), '黄橙蓝角');
  assert.deepEqual(CubeLesson.parseFormulaMoves('F2L-34 (D B D\' B\' L\' D\' L)'), ['D', 'B', "D'", "B'", "L'", "D'", 'L']);
  assert.deepEqual(CubeLesson.parseFormulaMoves('OLL-1look OLL 27 · D2 R\' D2 R D R\' D R'),
    ['D2', "R'", 'D2', 'R', 'D', "R'", 'D', 'R']);
  assert.deepEqual(CubeLesson.parseFormulaMoves('白十字 BFS候选 (7 步)'), []);

  const { cube } = scrambleCube(20261229, 0);
  const res = CubeSolverCFOP.solve(cube.toState());
  const lesson = CubeLesson.build(cube, res);
  for (const g of lesson.groups) {
    assert.ok(g.formulaMoves.length > 0, g.title + ' must expose formula tokens');
    assert.equal(g.formulaExact, true, g.title + ' formula tokens must match its moves exactly');
    assert.equal(g.formulaMoves.length, g.moves.length, g.title + ': one formula token per move');
    let prev = -1;
    for (let k = 0; k < g.stepIndexes.length; k++) {
      const st = lesson.steps[g.stepIndexes[k]];
      assert.ok(st, 'missing step view ' + g.stepIndexes[k]);
      assert.equal(st.groupIndex, g.index);
      assert.equal(st.stepInGroup, k);
      assert.equal(st.groupSteps, g.stepIndexes.length);
      assert.equal(st.move, g.moves[k]);
      assert.ok(st.tokenIndex >= 0 && st.tokenIndex < g.formulaMoves.length,
        g.title + ' step ' + k + ' token index out of range: ' + st.tokenIndex);
      assert.equal(st.tokenExact, true);
      assert.equal(g.formulaMoves[st.tokenIndex], st.move, g.title + ' token ' + st.tokenIndex + ' must be the move');
      assert.ok(st.tokenIndex > prev, 'token index must strictly increase inside a group');
      prev = st.tokenIndex;
    }
    // formula runs partition the group, each run is exact
    const runSteps = [].concat(...g.formulaRuns.map((r) => r.stepIndexes));
    assert.deepEqual(runSteps, g.stepIndexes);
    for (const r of g.formulaRuns) {
      assert.equal(r.exact, true, g.title + ' run must be exact: ' + r.formula);
      assert.equal(r.formulaMoves.length, r.moves.length);
    }
  }
  // cross formula falls back to the move list so it can be highlighted too
  const cross = lesson.groups[0];
  assert.deepEqual(cross.formulaMoves, cross.moves);
  // F2L formula token for the first step is the first move of the algorithm
  const f2l = lesson.groups.find((g) => g.phase === 'f2l');
  const s0 = lesson.steps[f2l.from];
  assert.equal(f2l.formulaMoves[s0.tokenIndex], s0.move);
});

test('lesson: viewAt walks phases, groups and highlight', () => {
  const { lesson } = findLessonWithRealPll();
  const total = lesson.totalSteps;
  const v0 = CubeLesson.viewAt(lesson, 0);
  assert.equal(v0.stepIndex, 0);
  assert.equal(v0.total, total);
  assert.equal(v0.finished, false);
  assert.equal(v0.group, lesson.groups[0]);
  assert.equal(v0.step, lesson.steps[0]);
  assert.deepEqual(v0.highlight, { cubies: lesson.groups[0].targets.cubies, slots: lesson.groups[0].targets.slots });
  assert.equal(v0.phases[0].state, 'active');
  assert.equal(v0.phases[1].state, 'todo');
  assert.equal(v0.phases[0].doneSteps, 0);

  for (const g of lesson.groups) {
    const vg = CubeLesson.viewAt(lesson, g.from);
    assert.equal(vg.group, g, 'group at from=' + g.from);
    if (g.targets) assert.deepEqual(vg.highlight, { cubies: g.targets.cubies, slots: g.targets.slots });
    const last = CubeLesson.viewAt(lesson, g.to - 1);
    assert.equal(last.group, g);
    assert.equal(last.step, lesson.steps[g.to - 1]);
    assert.equal(last.step.groupIndex, g.index);
  }
  // phase chips flip to done once the next phase starts
  const f2l = lesson.groups.find((g) => g.phase === 'f2l');
  const atF2l = CubeLesson.viewAt(lesson, f2l.from);
  assert.equal(atF2l.phases[0].state, 'done');
  assert.equal(atF2l.phases[0].doneSteps, atF2l.phases[0].steps);
  assert.equal(atF2l.phases[1].state, 'active');
  const atOll = CubeLesson.viewAt(lesson, lesson.groups.find((g) => g.phase === 'oll').from);
  assert.equal(atOll.phases[1].state, 'done');
  assert.equal(atOll.phases[2].state, 'active');
  const atPl = CubeLesson.viewAt(lesson, lesson.groups.find((g) => g.phase === 'pll').from);
  assert.equal(atPl.phases[2].state, 'done');
  assert.equal(atPl.phases[3].state, 'active');
  // end of lesson
  const end = CubeLesson.viewAt(lesson, total);
  assert.equal(end.finished, true);
  assert.equal(end.step, null);
  assert.equal(end.highlight, null);
  assert.equal(end.group, lesson.groups[lesson.groups.length - 1]);
  for (const p of end.phases) assert.equal(p.state, 'done');
  // clamping
  assert.equal(CubeLesson.viewAt(lesson, -5).stepIndex, 0);
  assert.equal(CubeLesson.viewAt(lesson, total + 99).stepIndex, total);
});

test('lesson: PLL skip shown as a skip phase or an AUF-only group', () => {
  // nth 0: the last layer is completely solved after OLL -> PLL phase is "skip"
  const l0 = (() => {
    const { cube } = scrambleCube(20261229, 0);
    return CubeLesson.build(cube, CubeSolverCFOP.solve(cube.toState()));
  })();
  assert.equal(l0.groups.some((g) => g.phase === 'pll'), false, 'no PLL steps when the last layer is done');
  const pllPhase0 = l0.phases.find((p) => p.phase === 'pll');
  assert.equal(pllPhase0.present, false);
  assert.equal(CubeLesson.viewAt(l0, l0.totalSteps).phases.find((p) => p.phase === 'pll').state, 'skip');
  const oll0 = l0.groups.find((g) => g.phase === 'oll');
  assert.equal(oll0.caseName, 'OLL 27');
  assert.match(oll0.desc, /OLL 27/);

  // nth 1: PLL skip that only needs an AUF (D turn) -> described as AUF
  const { cube } = scrambleCube(20261229, 1);
  const l1 = CubeLesson.build(cube, CubeSolverCFOP.solve(cube.toState()));
  const pll = l1.groups.find((g) => g.phase === 'pll');
  assert.ok(pll, 'this scramble ends with an AUF-only PLL group');
  assert.match(pll.caseName, /skip/i);
  assert.ok(pll.moves.every((m) => m.charAt(0) === 'D'));
  assert.match(pll.desc, /AUF/);
  assert.equal(pll.targets.slots.length, 0, 'AUF group highlights the last-layer pieces only');
  assert.equal(pll.targets.cubies.length, 8);
});

test('lesson: LBL solve and edge cases', () => {
  const { cube } = scrambleCube(4242, 0);
  const res = CubeSolver.solve(cube.toState());
  assert.equal(res.ok, true);
  const lesson = CubeLesson.build(cube, res, { method: 'LBL' });
  assert.ok(lesson && lesson.groups.length >= 4);
  assert.equal(lesson.method, 'LBL');
  const flat = [].concat(...lesson.groups.map((g) => g.moves));
  assert.deepEqual(flat, res.moves);
  const titles = lesson.groups.map((g) => g.title);
  assert.ok(titles.some((t) => t.indexOf('第一层角') >= 0), 'LBL corners group: ' + titles.join('|'));
  assert.ok(titles.some((t) => t.indexOf('中棱') >= 0), 'LBL middle-edge group: ' + titles.join('|'));
  assert.ok(titles.some((t) => t.indexOf('OLL') >= 0), 'LBL top-cross/OLL group');
  assert.ok(titles.some((t) => t.indexOf('PLL') >= 0), 'LBL PLL group');
  for (const g of lesson.groups) assert.ok(g.formulaMoves.length > 0, 'LBL group formula tokens: ' + g.title);
  const view = CubeLesson.viewAt(lesson, lesson.totalSteps);
  assert.equal(view.finished, true);
  // edge cases
  assert.equal(CubeLesson.build(new CubeModel(), { ok: true, steps: [], moves: [] }), null);
  assert.equal(CubeLesson.build(cube, { ok: false, steps: [], moves: [] }), null);
  assert.equal(CubeLesson.build(null, res), null);
  assert.equal(CubeLesson.viewAt(null, 0), null);
  // unknown stage stays a generic group
  const weird = CubeLesson.build(cube, { ok: true, method: 'CFOP', steps: [
    { move: 'U', stage: '自定义阶段', formula: 'U', case: '' },
    { move: "U'", stage: '自定义阶段', formula: 'U', case: '' }
  ] });
  assert.equal(weird.groups.length, 1);
  assert.equal(weird.groups[0].phase, 'other');
  assert.equal(weird.groups[0].title, '自定义阶段');
  assert.equal(weird.groups[0].targets, null);
});

// ---------------------------------------------------------------------------
// CubeApp teaching controls (mocked DOM-agnostic app, like animation.test.js)
// ---------------------------------------------------------------------------
function makeTeachingApp(seed, nth) {
  const { cube } = scrambleCube(seed, nth);
  const res = CubeSolverCFOP.solve(cube.toState());
  assert.equal(res.ok, true);
  assert.equal(res.llPath, '1look');
  const lesson = CubeLesson.build(cube, res);
  assert.ok(lesson && lesson.sequence && lesson.sequence.length);
  const app = Object.create(CubeApp.prototype);
  app.cube = cube.clone();
  app.initialFacelets = JSON.stringify(cube.getFacelets());
  app.mode = 'auto';
  // mirrors CubeApp.prepareAuto(): the demo plays the lesson's exact stage
  // sequence (raw steps), not the simplified res.steps
  app.auto = { steps: lesson.sequence, index: 0, playing: true, paused: false, speed: 1, single: false, target: null };
  app.lesson = lesson;
  app.auto.lesson = app.lesson;
  app.undoStack = [];
  app.redoStack = [];
  app.moveLog = [];
  app.solveMoveCount = 0;
  app.animation = null;
  app.queue = [];
  app.el = { stageNow: { textContent: '' }, formulaNow: { textContent: '' } };
  app.updateHUD = function () {};
  app.updateProgress = function () {};
  app.checkSolved = function () {};
  app.toast = function (m) { app.lastToast = m; };
  app.finished = false;
  app.finishAuto = function () { app.finished = true; app.auto.playing = false; app.auto.paused = false; };
  app.requestMove = function (move, options) {
    app.cube.applyMove(move);
    app.afterMove(move, options || {});
    if (options && typeof options.onComplete === 'function') options.onComplete();
  };
  // expected facelets after k executed steps (of the teaching sequence)
  app.expectAt = (k) => {
    const c = cube.clone();
    for (let i = 0; i < k; i++) c.applyMove(app.auto.steps[i].move);
    return JSON.stringify(c.getFacelets());
  };
  return { app, res, lesson: app.lesson };
}

test('teaching app: play forward, step back and jump keep the cube in lock-step', () => {
  const { app } = makeTeachingApp(20261229, 0);
  const n = app.auto.steps.length;
  app.playNextAuto(false);
  assert.equal(app.finished, true);
  assert.equal(app.auto.index, n);
  assert.equal(app.cube.isSolved(), true);
  assert.equal(app.lessonHighlight(), null, 'no highlight once finished');

  // one step back: cube = state after steps[0..n-2], paused, highlight returns
  assert.equal(app.autoStepBack(), true);
  assert.equal(app.auto.index, n - 1);
  assert.equal(app.mode, 'paused');
  assert.equal(app.auto.paused, true);
  assert.equal(app.auto.playing, false);
  assert.equal(JSON.stringify(app.cube.getFacelets()), app.expectAt(n - 1));
  assert.deepEqual(app.lessonHighlight(), CubeLesson.viewAt(app.lesson, n - 1).highlight);
  assert.equal(app.solveMoveCount, n - 1);

  // step back to the very beginning: exact initial scramble state
  while (app.auto.index > 0) assert.equal(app.autoStepBack(), true);
  assert.equal(app.auto.index, 0);
  assert.equal(JSON.stringify(app.cube.getFacelets()), app.initialFacelets);
  assert.equal(app.solveMoveCount, 0);
  assert.equal(app.autoStepBack(), false, 'cannot step back before the first step');
  assert.ok(app.lastToast && app.lastToast.length > 0);

  // jump forward to the start of a later group
  const target = app.lesson.groups[app.lesson.groups.length - 1].from;
  assert.equal(app.jumpToStep(target), true);
  assert.equal(app.auto.index, target);
  assert.equal(JSON.stringify(app.cube.getFacelets()), app.expectAt(target));
  assert.equal(app.mode, 'paused');
  assert.equal(app.lessonHighlight().cubies.length > 0, true);

  // jump back to 0, then to the end
  assert.equal(app.jumpToStep(0), true);
  assert.equal(app.auto.index, 0);
  assert.equal(JSON.stringify(app.cube.getFacelets()), app.initialFacelets);
  assert.equal(app.jumpToStep(n), true);
  assert.equal(app.auto.index, n);
  assert.equal(app.cube.isSolved(), true);
  assert.equal(app.lessonHighlight(), null);

  // highlight is only shown while a lesson is being demonstrated
  app.mode = 'manual';
  assert.equal(app.lessonHighlight(), null);
  app.mode = 'paused';
  app.jumpToStep(1);
  assert.ok(app.lessonHighlight());
  app.lesson = null;
  assert.equal(app.lessonHighlight(), null);
  assert.equal(app.autoStepBack(), true, 'stepping back only needs the solved steps');
});

test('teaching app: updateLessonUI renders phase chips, groups, steps and formula tokens', () => {
  const { app } = makeTeachingApp(20261229, 0);
  const mk = () => ({
    textContent: '', innerHTML: '', hidden: false,
    classList: { toggle: function (n, on) { if (n === 'hidden') this.hidden = on; } },
    querySelectorAll: function () { return []; }
  });
  ['lessonPanel', 'lessonHead', 'lessonProgress', 'lessonPhases', 'lessonTitle', 'lessonDesc',
    'lessonTarget', 'lessonFormula', 'lessonGroups', 'lessonSteps'].forEach((id) => { app.el[id] = mk(); });

  app.updateLessonUI();
  assert.equal(app.el.lessonPanel.classList.hidden, false);
  assert.equal(app.el.lessonProgress.textContent, '0 / ' + app.auto.steps.length);
  assert.match(app.el.lessonHead.textContent, /教学$/);
  assert.match(app.el.lessonPhases.innerHTML, /phase-chip active.*Cross/);
  assert.equal(app.el.lessonTitle.textContent, 'Cross 白十字');
  assert.match(app.el.lessonDesc.textContent, /白十字/);
  assert.match(app.el.lessonTarget.textContent, /^目标块：/);
  assert.match(app.el.lessonFormula.innerHTML, /class="tok cur"/);
  assert.match(app.el.lessonGroups.innerHTML, /F2L pair 1/);
  assert.match(app.el.lessonGroups.innerHTML, /OLL 顶层朝向/);
  assert.match(app.el.lessonGroups.innerHTML, /class="grp active"/);
  assert.match(app.el.lessonSteps.innerHTML, /class="st active"/);
  assert.ok(app.el.lessonSteps.innerHTML.indexOf(app.auto.steps[0].move) >= 0);

  // move into the middle of an F2L group: panel follows the active step
  const f2l = app.lesson.groups.find((g) => g.phase === 'f2l');
  app.auto.index = f2l.from + 1;
  app.updateLessonUI();
  assert.match(app.el.lessonTitle.textContent, /^F2L pair 1 · F2L-\d+$/);
  assert.match(app.el.lessonDesc.textContent, /角 \+ .+棱 → U[A-Z]{2} 槽位/);
  assert.match(app.el.lessonTarget.textContent, /^目标块：.+角 \+ .+棱 → U/);
  assert.match(app.el.lessonFormula.innerHTML, /class="tok done"/);
  assert.match(app.el.lessonFormula.innerHTML, /class="tok cur"/);
  assert.match(app.el.lessonSteps.innerHTML, /class="st done"/);
  assert.equal((app.el.lessonSteps.innerHTML.match(/class="st /g) || []).length, f2l.stepIndexes.length);
  assert.match(app.el.lessonGroups.innerHTML, /class="grp done"/);
  assert.match(app.el.lessonPhases.innerHTML, /phase-chip done.*Cross/);
  assert.match(app.el.lessonPhases.innerHTML, /phase-chip active.*F2L/);

  // finished: every present phase is done, no current token, highlight null
  app.auto.index = app.auto.steps.length;
  app.updateLessonUI();
  assert.equal(app.lessonHighlight(), null);
  for (const p of app.lesson.phases) {
    if (p.present) assert.match(app.el.lessonPhases.innerHTML, new RegExp('phase-chip done" data-phase="' + p.phase));
    else assert.match(app.el.lessonPhases.innerHTML, new RegExp('phase-chip skip" data-phase="' + p.phase));
  }
  // escaping: formula text can never inject markup
  assert.equal(app.lessonFormulaHtml({ group: { formulaMoves: ['<b>x</b>'], moves: [], formula: '', index: 0 }, step: null, stepIndex: 0 },
    { group: { formulaMoves: ['<b>x</b>'], moves: [], formula: '', index: 0 }, step: null, stepIndex: 0 }),
    '<span class="tok">&lt;b&gt;x&lt;/b&gt;</span>');
});

test('teaching app: jumps, step-back and replay stay exact across group boundaries', () => {
  // 20261222 nth 2 merges F2L-4 into OLL, nth 4 cancels across Cross/F2L-1,
  // 20261229 nth 1 has an AUF-only PLL skip with a boundary merge.
  for (const [seed, nth] of [[20261222, 2], [20261222, 4], [20261229, 1]]) {
    const { app, res, lesson } = makeTeachingApp(seed, nth);
    const n = app.auto.steps.length;
    assert.equal(lesson.totalSteps, n);
    assert.equal(lesson.source, 'raw');
    assert.ok(lesson.mapping.valid);
    assert.ok(lesson.groups.some((g) => g.mergedWithNext), 'sample must exercise a boundary merge/cancel');
    // continuous jumps to every group boundary, a mid-group step, both ends
    const targets = [0];
    for (const g of lesson.groups) {
      targets.push(g.from, g.to);
      if (g.to - g.from > 1) targets.push(g.from + 1);
    }
    targets.push(n, 0, n);
    for (const t of targets) {
      assert.equal(app.jumpToStep(t), true, 'jump to ' + t);
      assert.equal(app.auto.index, t);
      assert.equal(JSON.stringify(app.cube.getFacelets()), app.expectAt(t), 'state after jump to ' + t);
      const view = CubeLesson.viewAt(lesson, t);
      assert.equal(app.lessonView().stepIndex, t);
      assert.deepEqual(app.lessonHighlight(), view.highlight, 'highlight after jump to ' + t);
      if (t < n) {
        assert.equal(app.lessonView().step.move, res.rawSteps[t].move);
        assert.equal(view.group, lesson.groups.find((g) => t >= g.from && t < g.to));
      } else {
        assert.equal(app.lessonHighlight(), null);
      }
    }
    // cross-boundary step back, then forward with singleStep
    const third = lesson.groups[2];
    const boundary = third.from;
    assert.equal(app.jumpToStep(boundary + 1), true);
    assert.equal(app.autoStepBack(), true);
    assert.equal(app.auto.index, boundary);
    assert.equal(JSON.stringify(app.cube.getFacelets()), app.expectAt(boundary));
    assert.equal(app.autoStepBack(), true);
    assert.equal(app.auto.index, boundary - 1);
    assert.equal(JSON.stringify(app.cube.getFacelets()), app.expectAt(boundary - 1));
    app.singleStep();
    assert.equal(app.auto.index, boundary);
    assert.equal(JSON.stringify(app.cube.getFacelets()), app.expectAt(boundary));
    app.singleStep();
    assert.equal(app.auto.index, boundary + 1);
    assert.equal(JSON.stringify(app.cube.getFacelets()), app.expectAt(boundary + 1));
    // token cursor and group membership follow the step exactly
    for (const g of lesson.groups) {
      for (let k = g.from; k < g.to; k++) {
        const view = CubeLesson.viewAt(lesson, k);
        assert.equal(view.group, g);
        assert.equal(view.step.groupIndex, g.index);
        assert.equal(view.step.tokenExact, true);
        assert.equal(g.formulaMoves[view.step.tokenIndex], view.step.move);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// Renderer highlight pass
// ---------------------------------------------------------------------------
function recordingContext() {
  const calls = { shadowBlur: [], strokeStyle: [] };
  const grad = { addColorStop() {} };
  const fn = () => {};
  const ctx = {
    calls,
    setTransform: fn, clearRect: fn, fillRect: fn, save: fn, restore: fn,
    beginPath: fn, moveTo: fn, lineTo: fn, closePath: fn, fill: fn, stroke: fn,
    arc: fn, translate: fn, rotate: fn, scale: fn, fillText: fn,
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    fillStyle: '', strokeStyle: '', lineWidth: 1, shadowColor: '',
    globalAlpha: 1, textAlign: '', textBaseline: '', font: '', lineCap: ''
  };
  let blur = 0;
  Object.defineProperty(ctx, 'shadowBlur', {
    get: function () { return blur; },
    set: function (v) { blur = v; calls.shadowBlur.push(v); }
  });
  return ctx;
}
function makeRenderer() {
  const ctx = recordingContext();
  const canvas = {
    width: 0, height: 0,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ width: 800, height: 600 })
  };
  const r = new CubeRenderer(canvas);
  r._ctx = ctx;
  return r;
}

test('renderer: highlight glows target pieces / slots and keeps the geometry identical', () => {
  const { cube } = scrambleCube(20261229, 0);
  const res = CubeSolverCFOP.solve(cube.toState());
  const lesson = CubeLesson.build(cube, res);
  const f2l = lesson.groups.find((g) => g.phase === 'f2l');
  const hl = CubeLesson.viewAt(lesson, f2l.from).highlight;
  assert.ok(hl.cubies.length === 2 && hl.slots.length === 2);

  const r1 = makeRenderer();
  r1.draw(cube, { view: CubeRenderer.defaultView });
  const plainFaces = JSON.stringify(r1.pickFaces.map((f) => f.pts.map((p) => [Math.round(p.x), Math.round(p.y)])));
  assert.equal(r1.highlighted.length, 0, 'no highlight entries without opts.highlight');
  assert.equal(r1._ctx.calls.shadowBlur.length, 0, 'no glow drawn without opts.highlight');

  const r2 = makeRenderer();
  r2.draw(cube, { view: CubeRenderer.defaultView, highlight: hl });
  const hlFaces = JSON.stringify(r2.pickFaces.map((f) => f.pts.map((p) => [Math.round(p.x), Math.round(p.y)])));
  assert.equal(hlFaces, plainFaces, 'highlight must not change the picked geometry');
  assert.ok(r2.highlighted.length > 0);
  const pieceKeys = new Set(r2.highlighted.filter((h) => h.kind === 'piece').map((h) => h.ckey));
  for (const k of hl.cubies) assert.ok(pieceKeys.has(k), 'target piece ' + k + ' must be highlighted (visible faces)');
  const slotHits = r2.highlighted.filter((h) => h.kind === 'slot');
  const wantSlots = new Set(hl.slots.map((s) => s.join(',')));
  assert.ok(slotHits.length > 0, 'slot faces must be highlighted');
  for (const h of slotHits) assert.ok(wantSlots.has(h.pos.join(',')), 'slot glow only on target slots');
  assert.ok(r2._ctx.calls.shadowBlur.some((v) => v === 18), 'piece glow uses shadowBlur 18');
  assert.ok(r2._ctx.calls.shadowBlur.some((v) => v === 10), 'slot glow uses shadowBlur 10');

  // cubies not in the highlight are never reported as highlighted pieces
  const others = r2.highlighted.filter((h) => h.kind === 'piece' && !hl.cubies.includes(h.ckey));
  assert.equal(others.length, 0);
});
