const { CubeModel } = require('./src/model.js');
const { CubeSolverCFOP } = require('./src/solver_cfop.js');
const N = 200;
let tot = 0, mx = 0, mn = 999;
const stage = {};
for (let i = 0; i < N; i++) {
  const c = new CubeModel(); c.scramble(25, 25);
  const r = CubeSolverCFOP.solve(c.toState());
  if (!r.ok) { console.log('FAIL', r.reason); process.exit(1); }
  tot += r.moves.length; mx = Math.max(mx, r.moves.length); mn = Math.min(mn, r.moves.length);
  for (const s of r.stages) { stage[s.name] = stage[s.name] || { n: 0, sum: 0 }; stage[s.name].n++; stage[s.name].sum += s.moves.length; }
}
console.log('N=%d  avg=%.1f  min=%d  max=%d', N, tot / N, mn, mx);
for (const k of Object.keys(stage)) console.log('  %-14s avg=%.2f', k, stage[k].sum / stage[k].n);
