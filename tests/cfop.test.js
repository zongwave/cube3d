'use strict';
// CFOP 回归与「1-look 末层」契约（2026-12-22 加强）
//
// 补三件以前"能过但证明力不够"的东西：
//   1) 1-look 契约：每局都必须走 1-look OLL/PLL 表（求解器返回 llPath），
//      一旦表 miss 落回两段式立刻红 —— 防止"退回旧算法也能过测试"。
//   2) 真 WCA Random State 主测试集：默认 800 局（CFOP_ROUNDS 可调），
//      用 RandomState.scramble() 生成状态，统计分布并记录失败局与打乱串。
//   3) 步数只作回归指标（avg/p90/p99/max 都有硬上限）。
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const { RandomState } = require('../src/scramble.js');

const STAGES = new Set([
  '\u5341\u5b57(\u767d)', 'F2L-1', 'F2L-2', 'F2L-3', 'F2L-4',
  'OLL-\u68f1\u671d\u5411', 'OLL-\u89d2\u671d\u5411', 'PLL-\u89d2\u6392\u5217', 'PLL-\u68f1\u6392\u5217'
]);

const OLL_CASE = /^OLL (?:[1-9]|[1-4][0-9]|5[0-7])$/;
const PLL_CASE = /^PLL (?:skip|Aa|Ab|E|F|G[abcd]|H|J[ab]|N[ab]|R[ab]|T|U[ab]|V|Y|Z)$/;

const QUICK = process.env.CFOP_QUICK === '1';
const NN = (n) => (QUICK ? Math.max(20, Math.round(n / 8)) : n);
const ROUNDS_1L = NN(200);
const ROUNDS_REG = Number(process.env.CFOP_ROUNDS || (QUICK ? 100 : 800));

function solveOne(i, moves) {
  const cube = new CubeModel();
  cube.applySequence(moves);
  const t0 = performance.now();
  const res = CubeSolverCFOP.solve(cube.toState());
  const ms = performance.now() - t0;
  assert.equal(res.ok, true, 'case ' + i + ' 求解失败: ' + res.reason +
    ' scramble=' + moves.join(' '));
  assert.ok(res.moves.length > 0, 'case ' + i + ' 没有走法');
  assert.equal(res.steps.length, res.moves.length, 'case ' + i + ' steps/moves 不一致');
  assert.ok(res.moves.every((m) => /^[UDLRFB](2|')?$/.test(m)),
    'case ' + i + ' 出现非 HTM 走法: ' + res.moves.join(' '));
  for (let k = 0; k < res.steps.length; k++) {
    const st = res.steps[k];
    assert.ok(STAGES.has(st.stage), 'case ' + i + ' 阶段非法: ' + st.stage);
    assert.ok(typeof st.formula === 'string' && st.formula.length > 0, 'case ' + i + ' 公式为空');
    assert.equal(st.move, res.moves[k], 'case ' + i + ' 走法顺序不一致');
    if (st.stage.indexOf('OLL-') === 0) {
      assert.match(st.case, OLL_CASE, 'case ' + i + ' OLL 标准 case 缺失: ' + st.case);
      assert.ok(st.formula.indexOf(st.case) >= 0, 'case ' + i + ' OLL 公式未带标准 case: ' + st.formula);
    }
    if (st.stage.indexOf('PLL-') === 0) {
      assert.match(st.case, PLL_CASE, 'case ' + i + ' PLL 标准 case 缺失: ' + st.case);
      assert.ok(st.formula.indexOf(st.case) >= 0, 'case ' + i + ' PLL 公式未带标准 case: ' + st.formula);
    }
  }
  const check = cube.clone();
  check.applySequence(res.moves);
  assert.equal(check.isSolved(), true, 'case ' + i + ' 解法未复原: ' + moves.join(' '));
  return { res, ms, moves };
}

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

test('CFOP LL metadata covers standard OLL 1..57 / PLL Aa..Z', () => {
  const meta = CubeSolverCFOP._llMeta;
  assert.ok(meta && Array.isArray(meta.ollCases) && meta.pllCases, '缺少 LL_META');
  assert.equal(meta.ollCases.length, 57);
  assert.deepEqual(meta.ollCases.map((c) => c.no), Array.from({ length: 57 }, (_, i) => i + 1));
  for (const c of meta.ollCases) {
    assert.ok(c.group && c.alg, 'OLL ' + c.no + ' 元数据不完整');
  }
  const ollKeys = Object.keys(meta.ollKeyToNo);
  assert.equal(ollKeys.length, 215);
  assert.deepEqual(
    [...new Set(Object.values(meta.ollKeyToNo))].sort((a, b) => a - b),
    Array.from({ length: 57 }, (_, i) => i + 1)
  );
  for (const [key, no] of Object.entries(meta.ollKeyToNo)) {
    assert.match(key, /^[01]{4}[012]{4}$/, 'OLL key 格式错误: ' + key);
    assert.ok(Number.isInteger(no) && no >= 1 && no <= 57, 'OLL case 越界: ' + key + ' -> ' + no);
  }

  const pllNames = Object.keys(meta.pllCases);
  assert.equal(pllNames.length, 21);
  for (const name of pllNames) {
    assert.match(name, /^(?:[A-Z][a-z]?)$/, 'PLL case 名称错误: ' + name);
    assert.ok(meta.pllCases[name].group && meta.pllCases[name].alg, 'PLL ' + name + ' 元数据不完整');
  }
  const pllKeys = Object.keys(meta.pllKeyToName);
  assert.equal(pllKeys.length, 287);
  for (const [key, name] of Object.entries(meta.pllKeyToName)) {
    assert.match(key, /^[0-3]{8}$/, 'PLL key 格式错误: ' + key);
    assert.ok(name === 'Skip' || meta.pllCases[name], 'PLL case 未定义: ' + key + ' -> ' + name);
  }
  for (const name of pllNames) {
    assert.ok(Object.values(meta.pllKeyToName).includes(name), 'PLL case 没有对应状态: ' + name);
  }
});

test('CFOP returns no moves on a solved cube', () => {
  const r = CubeSolverCFOP.solve(new CubeModel());
  assert.equal(r.ok, true);
  assert.equal(r.moves.length, 0);
  assert.equal(r.solvedAlready, true);
  assert.equal(CubeSolverCFOP.isSolved(new CubeModel().toState()), true);
});

test('CFOP 末层必须走 1-look OLL/PLL 表（' + ROUNDS_1L + ' 局 WCA Random State）', () => {
  const rng = RandomState.mulberry32(20261223);
  let oneLook = 0, skipLL = 0, ollRan = 0, pllRan = 0, sawOll = 0, sawPll = 0;
  for (let i = 0; i < ROUNDS_1L; i++) {
    const draw = RandomState.scramble({ rng });
    const out = solveOne(i, draw.moves);
    const res = out.res;
    assert.ok(res.llPath === '1look',
      'case ' + i + ' 末层没走 1-look（llPath=' + res.llPath + '）scramble=' + draw.moves.join(' '));
    oneLook++;
    if (res.llMoves === 0) { skipLL++; continue; }
    const forms = res.steps.map((s) => s.formula).join(' | ');
    // 只有真的执行了某一段（OLL/PLL），才要求它带 1-look 标记；
    // 「本来就已定向/已排好」的段不产生走法，不能算覆盖率缺口。
    const ranOll = res.steps.some((x) => x.stage.indexOf('OLL-') === 0);
    const ranPll = res.steps.some((x) => x.stage.indexOf('PLL-') === 0);
    if (ranOll) {
      ollRan++;
      assert.ok(forms.indexOf('OLL-1look') >= 0,
        'case ' + i + ' 走了 OLL 却没有 1-look 标记（退回两段式？）scramble=' + draw.moves.join(' '));
      sawOll++;
    }
    if (ranPll) {
      pllRan++;
      assert.ok(forms.indexOf('PLL-1look') >= 0,
        'case ' + i + ' 走了 PLL 却没有 1-look 标记（退回两段式？）scramble=' + draw.moves.join(' '));
      sawPll++;
    }
  }
  assert.equal(oneLook, ROUNDS_1L);
  assert.equal(sawOll, ollRan, 'OLL 1-look 标记缺失 ' + (ollRan - sawOll) + ' 局');
  assert.equal(sawPll, pllRan, 'PLL 1-look 标记缺失 ' + (pllRan - sawPll) + ' 局');
  assert.ok(ollRan > ROUNDS_1L * 0.6, 'OLL 覆盖过低（太少局走到 OLL）: ' + ollRan + '/' + ROUNDS_1L);
  assert.ok(pllRan > ROUNDS_1L * 0.6, 'PLL 覆盖过低（太少局走到 PLL）: ' + pllRan + '/' + ROUNDS_1L);
  console.log('CFOP 1-look 契约:', JSON.stringify({
    rounds: ROUNDS_1L, oneLook, llSkip: skipLL, ollRan, pllRan, sawOll, sawPll
  }));
});

test('CFOP 回归：' + ROUNDS_REG + ' 局 WCA Random State 端到端', () => {
  const rng = RandomState.mulberry32(20261222);
  const lens = [];
  const failures = [];
  const stageSeen = new Set();
  let totalMs = 0, maxMs = 0;
  for (let i = 0; i < ROUNDS_REG; i++) {
    const draw = RandomState.scramble({ rng });
    let out;
    try {
      out = solveOne(i, draw.moves);
    } catch (e) {
      failures.push({ i, scramble: draw.moves.join(' '), err: String((e && e.message) || e) });
      continue;
    }
    totalMs += out.ms;
    if (out.ms > maxMs) maxMs = out.ms;
    lens.push(out.res.moves.length);
    for (const st of out.res.stages) stageSeen.add(st.name);
  }
  lens.sort((a, b) => a - b);
  const pct = (q) => lens[Math.min(lens.length - 1, Math.floor(q * lens.length))];
  const avg = lens.reduce((a, b) => a + b, 0) / Math.max(lens.length, 1);
  const stats = {
    rounds: ROUNDS_REG,
    solved: lens.length,
    failed: failures.length,
    avg: +avg.toFixed(2),
    p50: pct(0.5), p90: pct(0.9), p99: pct(0.99), max: lens[lens.length - 1],
    avgMs: +(totalMs / Math.max(lens.length, 1)).toFixed(1),
    maxMs: +maxMs.toFixed(1)
  };
  console.log('CFOP 回归:', JSON.stringify(stats));
  if (failures.length) console.log('CFOP 失败局（前 5）:', JSON.stringify(failures.slice(0, 5)));
  assert.equal(failures.length, 0, '有 ' + failures.length + ' 局失败（见上方失败清单）');
  assert.equal(lens.length, ROUNDS_REG);
  assert.ok(avg <= 46, 'avg 步数回归: ' + avg.toFixed(2) + ' > 46');
  assert.ok(pct(0.99) <= 56, 'p99 步数回归: ' + pct(0.99) + ' > 56');
  assert.ok(lens[lens.length - 1] <= 62, 'max 步数回归: ' + lens[lens.length - 1] + ' > 62');
  assert.ok(totalMs / Math.max(lens.length, 1) < 1500, '单局平均耗时过长');
  for (const s of STAGES) {
    if (s === 'OLL-\u68f1\u671d\u5411' && !stageSeen.has(s) && !stageSeen.has('OLL-\u89d2\u671d\u5411')) continue;
    assert.ok(stageSeen.has(s), '阶段从未出现: ' + s);
  }
});

test('CFOP anti-cheat: toState/fromState 重建后用 Random State 再解', () => {
  const rng = RandomState.mulberry32(4242);
  const ROUNDS = NN(100);
  let passed = 0;
  for (let i = 0; i < ROUNDS; i++) {
    const draw = RandomState.scramble({ rng });
    const walk = new CubeModel();
    walk.applySequence(draw.moves);
    const rebuilt = CubeModel.fromState(walk.toState());
    const res = CubeSolverCFOP.solve(rebuilt);
    assert.equal(res.ok, true, 'anti-cheat case ' + i + ' 失败: ' + res.reason);
    const check = CubeModel.fromState(rebuilt.toState());
    check.applySequence(res.moves);
    assert.equal(check.isSolved(), true, 'anti-cheat case ' + i + ' 未复原');
    passed++;
  }
  console.log('CFOP anti-cheat:', JSON.stringify({ passed, rounds: ROUNDS }));
  assert.equal(passed, ROUNDS);
});