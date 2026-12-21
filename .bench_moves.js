const { CubeModel } = require('./src/model.js');
const { CubeSolverCFOP } = require('./src/solver_cfop.js');
const N = Number(process.argv[2] || 1000);
let tot=0, mx=0, mn=999;
const stage={}; const lens=[]; const worst=[];
for(let i=0;i<N;i++){
  const c=new CubeModel(); c.scramble(25,25);
  const r=CubeSolverCFOP.solve(c.toState());
  if(!r.ok){ console.log('FAIL', r.reason); process.exit(1); }
  tot+=r.moves.length; mx=Math.max(mx,r.moves.length); mn=Math.min(mn,r.moves.length);
  lens.push(r.moves.length);
  for(const s of r.stages){ const k=s.name; stage[k]=stage[k]||{n:0,sum:0}; stage[k].n++; stage[k].sum+=s.moves.length; }
  worst.push({n:r.moves.length, br:r.stages.map(s=>s.name+':'+s.moves.length).join(' ')});
}
lens.sort((a,b)=>a-b);
const pct=p=>lens[Math.min(lens.length-1,Math.floor(p*lens.length))];
console.log('N='+N+'  avg='+(tot/N).toFixed(2)+'  min='+mn+'  max='+mx+'  p50='+pct(0.5)+'  p90='+pct(0.9)+'  p99='+pct(0.99));
const keys=Object.keys(stage).sort();
for(const k of keys) console.log('  '+k.padEnd(14)+' per-solve='+(stage[k].sum/N).toFixed(2)+'  (present '+(100*stage[k].n/N).toFixed(0)+'%)');
worst.sort((a,b)=>b.n-a.n);
console.log('worst:'); worst.slice(0,3).forEach(w=>console.log('  '+w.n+' '+w.br));