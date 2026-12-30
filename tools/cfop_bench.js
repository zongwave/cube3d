'use strict';
// CFOP benchmark / regression harness (deterministic, shardable).
//
// Corpus definition: for seed s, round i is the i-th WCA Random State draw
// from RandomState.mulberry32(s).  Same (seed, i) => same scramble, always.
//
// Reported metrics:
//   HTM  half-turn metric: every face turn (incl. 180deg) = 1
//   STM  slice-turn metric: every single-slice turn = 1 (a wide turn = 2;
//        the solver emits pure face turns only, so STM == HTM and the
//        equality itself is asserted per round)
//   QTM  quarter-turn metric: 180deg turn = 2
// Per-stage move averages: Cross / F2L / OLL / PLL (with optional phase
// timings from the solver's _setProfile(true)).
//
// CLI:
//   node tools/cfop_bench.js --rounds-per-seed 250 --seed-base 20261222 --seed-count 40
//   node tools/cfop_bench.js --pareto --rounds-per-seed 150 --seed-count 2
// Module: require('./tools/cfop_bench.js') exposes runParallel / summarize / runSeedBatch.
var os = require('os');
var fs = require('fs');
var path = require('path');

var CubeModel = require(path.join(__dirname, '..', 'src', 'model.js')).CubeModel;
var CubeSolverCFOP = require(path.join(__dirname, '..', 'src', 'solver_cfop.js')).CubeSolverCFOP;
var RandomState = require(path.join(__dirname, '..', 'src', 'scramble.js')).RandomState;

var STAGES = CubeSolverCFOP._cases.stages; // [cross, f2l x4, oll x2, pll x2]
var STAGE_INDEX = {};
for (var si = 0; si < STAGES.length; si++) STAGE_INDEX[STAGES[si]] = si;
function stageGroup(idx) { return idx === 0 ? 'cross' : (idx <= 4 ? 'f2l' : (idx <= 6 ? 'oll' : 'pll')); }

function moveMetrics(moves) {
  var htm = 0, stm = 0, qtm = 0;
  for (var i = 0; i < moves.length; i++) {
    var mv = moves[i], face = mv[0];
    var amount = mv.indexOf('2') >= 0 ? 2 : 1;
    htm += 1;
    if (face === 'M' || face === 'E' || face === 'S') stm += 1;
    else stm += (face === face.toUpperCase()) ? 1 : 2; // wide turn = 2 slices
    qtm += amount;
  }
  return { htm: htm, stm: stm, qtm: qtm };
}

var MOVE_RE = /^[UDLRFB](2|')?$/;

function evaluateRound(seed, index, scramble, res, ms) {
  var rec = {
    seed: seed, index: index, scramble: scramble.join(' '), moves: (res && res.moves) || [],
    htm: 0, stm: 0, qtm: 0, ms: +ms.toFixed(2),
    stages: { cross: 0, f2l: 0, oll: 0, pll: 0 },
    llPath: (res && res.llPath) || '', ok: false, errors: []
  };
  if (!res || !res.ok) { rec.errors.push('solve failed: ' + ((res && res.reason) || 'unknown')); return rec; }
  if (!res.moves.length) rec.errors.push('empty solution');
  if (!res.steps || res.steps.length !== res.moves.length) rec.errors.push('steps/moves mismatch');
  for (var i = 0; i < res.moves.length; i++) {
    if (!MOVE_RE.test(res.moves[i])) rec.errors.push('illegal move: ' + res.moves[i]);
  }
  if (res.llPath !== '1look') rec.errors.push('llPath=' + res.llPath);
  var seenNames = {};
  for (var j = 0; j < res.steps.length; j++) {
    var st = res.steps[j];
    var idx = STAGE_INDEX[st.stage];
    if (idx === undefined) { rec.errors.push('unknown stage: ' + st.stage); continue; }
    rec.stages[stageGroup(idx)]++;
    seenNames[st.stage] = 1;
  }
  rec.stageNames = Object.keys(seenNames);
  // independent legality check: replay scramble + solution from a fresh cube
  var check = new CubeModel();
  check.applySequence(scramble);
  check.applySequence(res.moves);
  if (!check.isSolved()) rec.errors.push('solution does not solve the scramble');
  // Issue #3 teaching boundary contract: every solve must expose the raw
  // (pre-simplification) steps plus the explicit raw -> simplified mapping.
  // Every raw step is covered exactly once (folded into a simplified step or
  // cancelled); the raw sequence must contain legal face turns and solve the
  // scramble on its own (it is the sequence the teaching demo replays).
  if (!res.rawSteps || !res.rawSteps.length || !res.stepMap || res.stepMap.length !== res.moves.length) {
    rec.errors.push('rawSteps/stepMap missing');
  } else {
    var cover = new Array(res.rawSteps.length);
    for (var c0 = 0; c0 < cover.length; c0++) cover[c0] = 0;
    for (var r0 = 0; r0 < res.rawSteps.length; r0++) {
      if (!MOVE_RE.test(res.rawSteps[r0].move)) rec.errors.push('illegal raw move: ' + res.rawSteps[r0].move);
    }
    for (var mk = 0; mk < res.stepMap.length; mk++) {
      var me = res.stepMap[mk];
      if (me.move !== res.moves[mk]) rec.errors.push('stepMap move mismatch at ' + mk);
      for (var mi = 0; mi < me.rawIndexes.length; mi++) {
        var ri = me.rawIndexes[mi];
        if (ri < 0 || ri >= cover.length) rec.errors.push('stepMap raw index out of range');
        else cover[ri]++;
      }
    }
    var cans = res.cancelled || [];
    for (var cj = 0; cj < cans.length; cj++) {
      for (var ci2 = 0; ci2 < cans[cj].rawIndexes.length; ci2++) {
        var rc = cans[cj].rawIndexes[ci2];
        if (rc < 0 || rc >= cover.length) rec.errors.push('cancelled raw index out of range');
        else cover[rc]++;
      }
    }
    for (var cv = 0; cv < cover.length; cv++) {
      if (cover[cv] !== 1) { rec.errors.push('raw step ' + cv + ' not covered exactly once'); break; }
    }
    var rawCheck = new CubeModel();
    rawCheck.applySequence(scramble);
    rawCheck.applySequence(res.rawSteps.map(function (st) { return st.move; }));
    if (!rawCheck.isSolved()) rec.errors.push('raw steps do not solve the scramble');
  }
  var m = moveMetrics(res.moves);
  rec.htm = m.htm; rec.stm = m.stm; rec.qtm = m.qtm;
  if (rec.stm !== rec.htm) rec.errors.push('STM != HTM for face-turn-only solution');
  if (res.timings) rec.timings = res.timings;
  rec.ok = rec.errors.length === 0;
  return rec;
}

function emptyAgg() {
  return {
    rounds: 0, solved: 0, failed: 0,
    htm: [], stm: [], qtm: [], ms: [],
    stageSums: { cross: 0, f2l: 0, oll: 0, pll: 0 },
    llPath: { oneLook: 0, twoLook: 0, none: 0 },
    timingSums: null, // { crossPlansMs, f2lMs, llMs, n }
    stageNames: {},   // exact stage label -> number of rounds that used it
    failures: [],
    worst: [],
    samples: []
  };
}

function addRecord(agg, rec) {
  if (!rec.ok) {
    agg.failed++;
    if (agg.failures.length < 10) agg.failures.push(rec);
    return;
  }
  agg.solved++;
  agg.htm.push(rec.htm); agg.stm.push(rec.stm); agg.qtm.push(rec.qtm); agg.ms.push(rec.ms);
  agg.stageSums.cross += rec.stages.cross;
  agg.stageSums.f2l += rec.stages.f2l;
  agg.stageSums.oll += rec.stages.oll;
  agg.stageSums.pll += rec.stages.pll;
  if (rec.llPath === '1look') agg.llPath.oneLook++;
  else if (rec.llPath === '2look') agg.llPath.twoLook++;
  else agg.llPath.none++;
  var sn = rec.stageNames || [];
  for (var k = 0; k < sn.length; k++) agg.stageNames[sn[k]] = (agg.stageNames[sn[k]] || 0) + 1;
  if (rec.timings) {
    if (!agg.timingSums) agg.timingSums = { crossPlansMs: 0, f2lMs: 0, llMs: 0, n: 0 };
    agg.timingSums.crossPlansMs += rec.timings.crossPlansMs || 0;
    agg.timingSums.f2lMs += rec.timings.f2lMs || 0;
    agg.timingSums.llMs += rec.timings.llMs || 0;
    agg.timingSums.n++;
  }
  if (agg.samples.length < 3) agg.samples.push({ seed: rec.seed, index: rec.index, htm: rec.htm, scramble: rec.scramble, moves: rec.moves.join(' ') });
  agg.worst.sort(function (a, b) { return b.htm - a.htm; });
  if (agg.worst.length < 3 || rec.htm > agg.worst[agg.worst.length - 1].htm) {
    agg.worst.push({ seed: rec.seed, index: rec.index, htm: rec.htm, scramble: rec.scramble, moves: rec.moves.join(' ') });
    agg.worst.sort(function (a, b) { return b.htm - a.htm; });
    if (agg.worst.length > 3) agg.worst.length = 3;
  }
}

function runSeedBatch(seeds, roundsPerSeed, options) {
  options = options || {};
  var agg = emptyAgg();
  if (options.profile) CubeSolverCFOP._setProfile(true);
  var lines = options.collect ? [] : null;
  try {
    for (var s = 0; s < seeds.length; s++) {
      var seed = seeds[s];
      var rng = RandomState.mulberry32(seed);
      for (var i = 0; i < roundsPerSeed; i++) {
        var draw = RandomState.scramble({ rng });
        var cube = new CubeModel();
        cube.applySequence(draw.moves);
        var t0 = performance.now();
        var res = CubeSolverCFOP.solve(cube.toState());
        var ms = performance.now() - t0;
        var rec = evaluateRound(seed, i, draw.moves, res, ms);
        agg.rounds++;
        addRecord(agg, rec);
        if (lines) {
          lines.push(JSON.stringify({
            seed: rec.seed, index: rec.index, scramble: rec.scramble,
            moves: rec.moves.join(' '), htm: rec.htm, stm: rec.stm, qtm: rec.qtm,
            ms: rec.ms, stages: rec.stages, llPath: rec.llPath, ok: rec.ok,
            errors: rec.errors.length ? rec.errors : undefined
          }));
        }
      }
    }
  } finally {
    if (options.profile) CubeSolverCFOP._setProfile(false);
  }
  if (lines && options.outFile) fs.writeFileSync(options.outFile, lines.join('\n') + (lines.length ? '\n' : ''));
  return agg;
}

function pct(sorted, q) {
  if (!sorted.length) return 0;
  var idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[idx];
}
function distStats(arr) {
  var s = arr.slice().sort(function (a, b) { return a - b; });
  var sum = 0;
  for (var i = 0; i < s.length; i++) sum += s[i];
  var avg = s.length ? sum / s.length : 0;
  return {
    avg: +avg.toFixed(2), min: s.length ? s[0] : 0,
    p50: pct(s, 0.5), p90: pct(s, 0.9), p95: pct(s, 0.95), p99: pct(s, 0.99),
    max: s.length ? s[s.length - 1] : 0
  };
}
function summarize(agg) {
  var n = Math.max(1, agg.solved);
  var out = {
    rounds: agg.rounds, solved: agg.solved, failed: agg.failed,
    solveRate: +(agg.solved / Math.max(1, agg.rounds)).toFixed(4),
    htm: distStats(agg.htm), stm: distStats(agg.stm), qtm: distStats(agg.qtm),
    ms: { avg: +(agg.ms.reduce(function (a, b) { return a + b; }, 0) / n).toFixed(1), max: agg.ms.length ? +Math.max.apply(null, agg.ms).toFixed(1) : 0 },
    stageAvg: {
      cross: +(agg.stageSums.cross / n).toFixed(2),
      f2l: +(agg.stageSums.f2l / n).toFixed(2),
      oll: +(agg.stageSums.oll / n).toFixed(2),
      pll: +(agg.stageSums.pll / n).toFixed(2)
    },
    llPath: agg.llPath,
    stageNames: agg.stageNames,
    samples: agg.samples,
    failures: agg.failures,
    worst: agg.worst
  };
  if (agg.timingSums && agg.timingSums.n) {
    var tn = agg.timingSums.n;
    out.phaseMsAvg = {
      crossPlansMs: +(agg.timingSums.crossPlansMs / tn).toFixed(2),
      f2lMs: +(agg.timingSums.f2lMs / tn).toFixed(2),
      llMs: +(agg.timingSums.llMs / tn).toFixed(2)
    };
  }
  return out;
}

function mergeAgg(target, part) {
  target.rounds += part.rounds;
  target.solved += part.solved;
  target.failed += part.failed;
  Array.prototype.push.apply(target.htm, part.htm);
  Array.prototype.push.apply(target.stm, part.stm);
  Array.prototype.push.apply(target.qtm, part.qtm);
  Array.prototype.push.apply(target.ms, part.ms);
  for (var k in target.stageSums) target.stageSums[k] += part.stageSums[k];
  target.llPath.oneLook += part.llPath.oneLook;
  target.llPath.twoLook += part.llPath.twoLook;
  target.llPath.none += part.llPath.none;
  for (var nm in part.stageNames) target.stageNames[nm] = (target.stageNames[nm] || 0) + part.stageNames[nm];
  if (part.timingSums) {
    if (!target.timingSums) target.timingSums = { crossPlansMs: 0, f2lMs: 0, llMs: 0, n: 0 };
    target.timingSums.crossPlansMs += part.timingSums.crossPlansMs;
    target.timingSums.f2lMs += part.timingSums.f2lMs;
    target.timingSums.llMs += part.timingSums.llMs;
    target.timingSums.n += part.timingSums.n;
  }
  for (var i = 0; i < part.failures.length && target.failures.length < 10; i++) target.failures.push(part.failures[i]);
  for (var j = 0; j < part.worst.length; j++) {
    target.worst.push(part.worst[j]);
    target.worst.sort(function (a, b) { return b.htm - a.htm; });
    if (target.worst.length > 3) target.worst.length = 3;
  }
  for (var s = 0; s < part.samples.length && target.samples.length < 3; s++) target.samples.push(part.samples[s]);
  return target;
}

function defaultWorkers() {
  var cpus = (typeof os.availableParallelism === 'function') ? os.availableParallelism() : os.cpus().length;
  return Math.max(1, Math.min(12, cpus - 4));
}

// Split seeds into shards (each shard keeps whole seeds so every (seed, i)
// draw stays reproducible).
function shardSeeds(seeds, workers) {
  var n = Math.max(1, Math.min(workers, seeds.length));
  var shards = [];
  for (var i = 0; i < n; i++) shards.push([]);
  for (var s = 0; s < seeds.length; s++) shards[s % n].push(seeds[s]);
  return shards.filter(function (x) { return x.length; });
}

function runParallel(options) {
  options = options || {};
  var seeds = options.seeds;
  if (!seeds || !seeds.length) throw new Error('runParallel: seeds required');
  var roundsPerSeed = options.roundsPerSeed | 0;
  if (roundsPerSeed < 1) throw new Error('runParallel: roundsPerSeed required');
  var prevBudget = CubeSolverCFOP._getBudget();
  if (options.budget) CubeSolverCFOP._setBudget(options.budget);
  var workers = options.workers == null ? defaultWorkers() : Math.max(1, options.workers | 0);
  var shards = shardSeeds(seeds, workers);
  var outFile = options.outFile || null;
  if (shards.length === 1) {
    var single = runSeedBatch(shards[0], roundsPerSeed, {
      profile: options.profile, collect: !!outFile, outFile: outFile
    });
    CubeSolverCFOP._setBudget(prevBudget);
    return Promise.resolve(single);
  }
  var Worker = require('node:worker_threads').Worker;
  var merged = emptyAgg();
  return new Promise(function (resolve, reject) {
    var pending = shards.length, failed = false;
    shards.forEach(function (seedShard, idx) {
      var partFile = outFile ? (outFile + '.part' + idx) : null;
      var w = new Worker(__filename, {
        workerData: {
          seeds: seedShard, roundsPerSeed: roundsPerSeed,
          profile: !!options.profile, outFile: partFile,
          budget: options.budget || null
        }
      });
      w.on('message', function (msg) {
        if (msg && msg.error) { failed = true; reject(new Error(msg.error)); return; }
        mergeAgg(merged, msg.agg);
        pending--;
        if (pending === 0 && !failed) {
          if (outFile) {
            var chunks = [];
            for (var i = 0; i < shards.length; i++) chunks.push(fs.readFileSync(outFile + '.part' + i, 'utf8'));
            fs.writeFileSync(outFile, chunks.join(''));
            for (var j = 0; j < shards.length; j++) {
              try { fs.unlinkSync(outFile + '.part' + j); } catch (e) {}
            }
          }
          CubeSolverCFOP._setBudget(prevBudget);
          resolve(merged);
        }
      });
      w.on('error', function (err) { failed = true; CubeSolverCFOP._setBudget(prevBudget); reject(err); });
    });
  });
}

// ---------------- worker entry ----------------
var isMain = true;
try { isMain = require('node:worker_threads').isMainThread; } catch (e) { isMain = true; }
if (!isMain) {
  var wd = require('node:worker_threads').workerData;
  var parentPort = require('node:worker_threads').parentPort;
  try {
    if (wd && wd.budget) CubeSolverCFOP._setBudget(wd.budget);
    var aggW = runSeedBatch(wd.seeds, wd.roundsPerSeed, { profile: wd.profile, collect: !!wd.outFile, outFile: wd.outFile });
    parentPort.postMessage({ agg: aggW });
  } catch (err) {
    parentPort.postMessage({ error: String((err && err.stack) || err) });
  }
}

// ---------------- CLI ----------------
function parseArgs(argv) {
  var o = { _: [] };
  for (var i = 0; i < argv.length; i++) {
    var a = argv[i];
    if (a.indexOf('--') !== 0) { o._.push(a); continue; }
    var key = a.slice(2), val = true;
    var eq = key.indexOf('=');
    if (eq >= 0) { val = key.slice(eq + 1); key = key.slice(0, eq); }
    else if (i + 1 < argv.length && argv[i + 1].indexOf('--') !== 0) { val = argv[++i]; }
    o[key] = val;
  }
  return o;
}

function seedsFromArgs(a) {
  if (a.seeds) return String(a.seeds).split(',').map(function (x) { return Number(x); }).filter(function (x) { return isFinite(x); });
  var base = a['seed-base'] != null ? Number(a['seed-base']) : 20261222;
  var count = a['seed-count'] != null ? Number(a['seed-count']) : 1;
  var out = [];
  for (var i = 0; i < count; i++) out.push(base + i);
  return out;
}

function main() {
  var a = parseArgs(process.argv.slice(2));
  var workers = a.workers != null ? Number(a.workers) : undefined;
  var budget = a.budget != null ? String(a.budget) : 'default';
  var profile = !!a.profile;
  if (a.pareto) {
    var names = a.budgets ? String(a.budgets).split(',') : ['minimal', 'fast', 'default', 'deep'];
    var seedsP = seedsFromArgs(a);
    var rps = a['rounds-per-seed'] != null ? Number(a['rounds-per-seed']) : 100;
    var rows = [];
    var chain = Promise.resolve();
    names.forEach(function (name) {
      chain = chain.then(function () {
        return runParallel({ seeds: seedsP, roundsPerSeed: rps, workers: workers, budget: name, profile: false })
          .then(function (agg) {
            var s = summarize(agg);
            rows.push({
              budget: name, settings: CubeSolverCFOP._budgets[name],
              rounds: s.rounds, htm: s.htm, stm: s.stm, qtm: s.qtm, ms: s.ms, stageAvg: s.stageAvg, solveRate: s.solveRate
            });
            console.log('pareto ' + name + ': rounds=' + s.rounds + ' avgHTM=' + s.htm.avg +
              ' p95=' + s.htm.p95 + ' max=' + s.htm.max + ' avgMs=' + s.ms.avg);
          });
      });
    });
    chain.then(function () {
      if (a.summary) fs.writeFileSync(String(a.summary), JSON.stringify({
        kind: 'pareto', seeds: seedsP, roundsPerSeed: rps,
        env: { node: process.version, cpus: os.cpus().length, platform: process.platform + ' ' + process.arch },
        rows: rows
      }, null, 2) + '\n');
    }).catch(function (e) { console.error(e); process.exitCode = 1; });
    return;
  }
  var seeds = seedsFromArgs(a);
  var roundsPerSeed = a['rounds-per-seed'] != null ? Number(a['rounds-per-seed']) : 250;
  CubeSolverCFOP._setBudget(budget);
  runParallel({
    seeds: seeds, roundsPerSeed: roundsPerSeed, workers: workers,
    budget: budget, profile: profile, outFile: a.out ? String(a.out) : null
  }).then(function (agg) {
    var s = summarize(agg);
    var report = {
      kind: 'regression', seeds: seeds, roundsPerSeed: roundsPerSeed,
      budget: budget, budgetSettings: CubeSolverCFOP._getBudget(),
      env: { node: process.version, cpus: os.cpus().length, platform: process.platform + ' ' + process.arch },
      summary: s
    };
    console.log(JSON.stringify({
      rounds: s.rounds, solved: s.solved, failed: s.failed, solveRate: s.solveRate,
      htm: s.htm, stm: s.stm, qtm: s.qtm, ms: s.ms, stageAvg: s.stageAvg,
      llPath: s.llPath, phaseMsAvg: s.phaseMsAvg
    }));
    if (s.failed) console.log('failures:', JSON.stringify(s.failures.slice(0, 3)));
    if (a.summary) fs.writeFileSync(String(a.summary), JSON.stringify(report, null, 2) + '\n');
  }).catch(function (e) { console.error(e); process.exitCode = 1; });
}

if (isMain && require.main === module) main();

module.exports = {
  runSeedBatch: runSeedBatch, runParallel: runParallel, summarize: summarize,
  evaluateRound: evaluateRound, moveMetrics: moveMetrics, defaultWorkers: defaultWorkers,
  shardSeeds: shardSeeds
};
