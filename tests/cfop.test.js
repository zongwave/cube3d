'use strict';
// CFOP 回归与「1-look 末层」契约。
//
//   1) 1-look 契约：每局都必须走 1-look OLL/PLL 表（求解器返回 llPath），
//      一旦表 miss 落回两段式立刻红 —— 防止"退回旧算法也能过测"。
//   2) WCA Random State 主回归（依赖 tools/cfop_bench.js）：
//      默认 40 seed × 250 局 = 10,000 局，多线程跑；
//      每局独立回放打乱+解法校验复原、校验只含面转（STM == HTM）、
//      llPath === '1look'、阶段合法，统计 HTM/STM/QTM 分布、分阶段步数与失败样例。
//      CFOP_QUICK=1 缩为 4 seed × 25 局；可用 CFOP_SEEDS / CFOP_SEED_BASE /
//      CFOP_SEED_COUNT / CFOP_ROUNDS / CFOP_WORKERS 覆盖；
//      CFOP_BENCH_OUT=<file.jsonl> 可把逐局可复现数据落盘。
//   3) 步数只作回归指标（avg/p95/p99/max 都有硬上限）。
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const { RandomState } = require('../src/scramble.js');
const bench = require('../tools/cfop_bench.js');

const STAGES = new Set([
  '\u5341\u5b57(\u767d)', 'F2L-1', 'F2L-2', 'F2L-3', 'F2L-4',
  'OLL-\u68f1\u671d\u5411', 'OLL-\u89d2\u671d\u5411', 'PLL-\u89d2\u6392\u5217', 'PLL-\u68f1\u6392\u5217'
]);

const OLL_CASE = /^OLL (?:[1-9]|[1-4][0-9]|5[0-7])$/;
const PLL_CASE = /^PLL (?:skip|Aa|Ab|E|F|G[abcd]|H|J[ab]|N[ab]|R[ab]|T|U[ab]|V|Y|Z)$/;

const QUICK = process.env.CFOP_QUICK === '1';
const NN = (n) => (QUICK ? Math.max(20, Math.round(n / 8)) : n);
const ROUNDS_1L = NN(200);

// Multi-seed WCA Random State regression corpus (see tools/cfop_bench.js):
// seed s, round i === i-th RandomState.scramble() from mulberry32(s).
function benchSeeds() {
  if (process.env.CFOP_SEEDS) {
    const list = String(process.env.CFOP_SEEDS).split(',').map(Number).filter((x) => Number.isFinite(x));
    if (list.length) return list;
  }
  const base = Number(process.env.CFOP_SEED_BASE || 20261222);
  const count = Number(process.env.CFOP_SEED_COUNT || (QUICK ? 4 : 40));
  return Array.from({ length: count }, (_, i) => base + i);
}
const BENCH_SEEDS = benchSeeds();
const BENCH_ROUNDS = Number(process.env.CFOP_ROUNDS || (QUICK ? 25 : 250));
const BENCH_WORKERS = process.env.CFOP_WORKERS ? Number(process.env.CFOP_WORKERS) : undefined;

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

test('CFOP 回归：' + BENCH_SEEDS.length + ' seed × ' + BENCH_ROUNDS + ' = ' +
  (BENCH_SEEDS.length * BENCH_ROUNDS) + ' 局 WCA Random State 端到端', async () => {
  const agg = await bench.runParallel({
    seeds: BENCH_SEEDS,
    roundsPerSeed: BENCH_ROUNDS,
    workers: BENCH_WORKERS,
    outFile: process.env.CFOP_BENCH_OUT || null
  });
  const s = bench.summarize(agg);
  const expected = BENCH_SEEDS.length * BENCH_ROUNDS;
  const stats = {
    seeds: BENCH_SEEDS.length, seedBase: BENCH_SEEDS[0], roundsPerSeed: BENCH_ROUNDS,
    rounds: s.rounds, solved: s.solved, failed: s.failed, solveRate: s.solveRate,
    htm: s.htm, stm: s.stm, qtm: s.qtm, ms: s.ms, stageAvg: s.stageAvg, llPath: s.llPath
  };
  console.log('CFOP 回归:', JSON.stringify(stats));
  if (s.failures.length) console.log('CFOP 失败样例（前 5）:', JSON.stringify(s.failures.slice(0, 5)));
  assert.equal(s.rounds, expected);
  assert.equal(s.failed, 0, '有 ' + s.failed + ' 局失败（见上方失败样例）');
  assert.equal(s.solved, expected, '复原率不是 100%: ' + s.solved + '/' + expected);
  assert.equal(s.solveRate, 1);
  assert.equal(s.llPath.oneLook, s.solved, '末层没有全部走 1-look: ' + JSON.stringify(s.llPath));
  assert.equal(s.llPath.twoLook, 0, '出现了 2-look 回退');
  assert.deepEqual(s.stm, s.htm, '输出只含面转，STM 必须等于 HTM');
  assert.ok(s.htm.avg <= 43, 'avg HTM 回归: ' + s.htm.avg + ' > 43');
  assert.ok(s.htm.p95 <= 50, 'p95 HTM 回归: ' + s.htm.p95 + ' > 50');
  assert.ok(s.htm.p99 <= 56, 'p99 HTM 回归: ' + s.htm.p99 + ' > 56');
  assert.ok(s.htm.max <= 64, 'max HTM 回归: ' + s.htm.max + ' > 64');
  assert.ok(s.ms.avg < 1500, '单局平均耗时过长: ' + s.ms.avg + ' ms');
  assert.ok(s.stageAvg.cross > 0 && s.stageAvg.f2l > 0 && s.stageAvg.oll > 0 && s.stageAvg.pll > 0,
    '分阶段步数异常: ' + JSON.stringify(s.stageAvg));
  const seen = s.stageNames || {};
  for (const name of STAGES) {
    // OLL 一步法在棱朝向提前复原时会把后半段标成「OLL-角朝向」，两者至少出现其一。
    if (name === 'OLL-棱朝向' && !seen[name] && !seen['OLL-角朝向']) continue;
    assert.ok(seen[name] > 0, '阶段从未出现: ' + name);
  }
});

test('CFOP 搜索预算参数化：minimal/fast/default/deep 均可切换并给出合法 1-look 解', () => {
  const presets = CubeSolverCFOP._budgets;
  assert.deepEqual(Object.keys(presets).sort(), ['deep', 'default', 'fast', 'minimal']);
  const initial = CubeSolverCFOP._getBudget();
  assert.deepEqual(initial, presets.default, '默认预算应等于 default 预设');
  const rng = RandomState.mulberry32(777);
  const scrambles = Array.from({ length: 3 }, () => RandomState.scramble({ rng }).moves);
  try {
    for (const name of ['minimal', 'fast', 'deep', 'default']) {
      const b = CubeSolverCFOP._setBudget(name);
      assert.deepEqual(b, presets[name], name + ' 预设未生效');
      for (let i = 0; i < scrambles.length; i++) {
        const cube = new CubeModel();
        cube.applySequence(scrambles[i]);
        const res = CubeSolverCFOP.solve(cube.toState());
        assert.equal(res.ok, true, name + ' 预算求解失败: ' + res.reason);
        assert.equal(res.llPath, '1look', name + ' 预算下末层不是 1-look');
        assert.ok(res.moves.every((m) => /^[UDLRFB](2|')?$/.test(m)), name + ' 预算出现非面转');
        const check = cube.clone();
        check.applySequence(res.moves);
        assert.equal(check.isSolved(), true, name + ' 预算下解法未复原');
      }
    }
  } finally {
    CubeSolverCFOP._setBudget(initial);
  }
  assert.deepEqual(CubeSolverCFOP._getBudget(), initial);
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