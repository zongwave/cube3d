'use strict';
// Offline generator for one-look OLL / PLL tables.
// Builds a graph over legal LL orientation (216) and permutation (288) states,
// with edges = verified LL "atoms" (short algs / 2-look table algs / curated
// speedcubing algs + inverses + U-conjugates).  Dijkstra then yields the
// shortest atom closure sequence per state.  Output is injected into
// src/solver_cfop.js between the LL1 markers.
var fs = require('fs');
var path = require('path');
var CM = require('../src/model.js').CubeModel;

var NN = { U: [0,1,0], D: [0,-1,0], R: [1,0,0], L: [-1,0,0], F: [0,0,1], B: [0,0,-1] };
var C_POS = [[1,1,1], [-1,1,1], [-1,1,-1], [1,1,-1]];
var E_POS = [[0,1,1], [1,1,0], [0,1,-1], [-1,1,0]];
var C_SIDES = [[NN.R, NN.F], [NN.L, NN.F], [NN.L, NN.B], [NN.R, NN.B]];
var C_SETS = [['U','R','F'], ['U','F','L'], ['U','L','B'], ['U','B','R']];
var E_SETS = [['U','F'], ['U','R'], ['U','B'], ['U','L']];

function samePos(a,b){ return a[0]===b[0] && a[1]===b[1] && a[2]===b[2]; }
function sameNormal(a,b){ return a[0]===b[0] && a[1]===b[1] && a[2]===b[2]; }
function cubieAt(cube,p){
  var arr=cube.getCubies();
  for(var i=0;i<arr.length;i++) if(samePos(arr[i].pos,p)) return arr[i];
  return null;
}
function facesAt(pos){
  var out=[];
  if(pos[0]) out.push(pos[0]>0?NN.R:NN.L);
  if(pos[1]) out.push(pos[1]>0?NN.U:NN.D);
  if(pos[2]) out.push(pos[2]>0?NN.F:NN.B);
  return out;
}
function rots24(){
  var set={}, out=[], q=[[1,0,0,0,1,0,0,0,1]];
  set[q[0].join(',')]=1;
  var gens=[CM.rotation.xPos, CM.rotation.yPos];
  while(q.length){
    var m=q.shift(); out.push(m);
    for(var i=0;i<gens.length;i++){
      var t=CM.mul3(gens[i],m), k=t.join(',');
      if(!set[k]){ set[k]=1; q.push(t); }
    }
  }
  return out;
}
var ROTS = rots24();

// which placements are geometrically legal at cu.pos
function legalRots(cu){
  var faces=facesAt(cu.pos), out=[];
  for(var i=0;i<ROTS.length;i++){
    var R=ROTS[i], ok=true, hit=0;
    for(var s=0;s<cu.stickers.length;s++){
      var n=CM.mulVec(R,cu.stickers[s].local), found=false;
      for(var j=0;j<faces.length;j++) if(sameNormal(faces[j],n)) found=true;
      if(!found){ ok=false; break; }
      hit++;
    }
    if(ok && hit===faces.length) out.push(R);
  }
  return out;
}
function cornerChar(cube,cu,idx){
  if(cube.colorAt(cu,NN.U)==='U') return '0';
  if(cube.colorAt(cu,C_SIDES[idx][0])==='U') return '1';
  if(cube.colorAt(cu,C_SIDES[idx][1])==='U') return '2';
  return null;
}
function edgeFlip(cube,cu){
  return cube.colorAt(cu,NN.U)==='U' ? 0 : 1;
}
function placeCorner(cube,colors,idx,char){
  var cu=cube.findCubieByColors(colors);
  cu.pos=C_POS[idx].slice();
  var cands=legalRots(cu);
  for(var i=0;i<cands.length;i++){
    cu.rot=cands[i].slice();
    if(cornerChar(cube,cu,idx)===char) return cu;
  }
  throw new Error('placeCorner failed '+colors+' '+idx+' '+char);
}
function placeEdge(cube,colors,idx,flip){
  var cu=cube.findCubieByColors(colors);
  cu.pos=E_POS[idx].slice();
  var cands=legalRots(cu);
  for(var i=0;i<cands.length;i++){
    cu.rot=cands[i].slice();
    if(edgeFlip(cube,cu)===flip) return cu;
  }
  throw new Error('placeEdge failed '+colors+' '+idx+' '+flip);
}

function edgeMaskKey(cube){
  var s='';
  for(var i=0;i<4;i++){
    var cu=cubieAt(cube,E_POS[i]);
    s+=(cu && cube.colorAt(cu,NN.U)==='U')?'1':'0';
  }
  return s;
}
function cornerKey(cube){
  var out='';
  for(var i=0;i<4;i++){
    var cu=cubieAt(cube,C_POS[i]);
    if(!cu) return null;
    var ch=cornerChar(cube,cu,i);
    if(ch===null) return null;
    out+=ch;
  }
  return out;
}
function setIndex(cu,sets){
  var got=cu.stickers.map(function(s){return s.color;}).sort().join('');
  for(var i=0;i<sets.length;i++) if(sets[i].slice().sort().join('')===got) return i;
  return -1;
}
function cornerPerm(cube){
  var out='';
  for(var i=0;i<4;i++){
    var cu=cubieAt(cube,C_POS[i]);
    var idx=cu?setIndex(cu,C_SETS):-1;
    if(idx<0) return null;
    out+=idx;
  }
  return out;
}
function edgePerm(cube){
  var out='';
  for(var i=0;i<4;i++){
    var cu=cubieAt(cube,E_POS[i]);
    var idx=cu?setIndex(cu,E_SETS):-1;
    if(idx<0) return null;
    out+=idx;
  }
  return out;
}
function oriKey(cube){ return edgeMaskKey(cube)+cornerKey(cube); }
function pllKey(cube){ return cornerPerm(cube)+edgePerm(cube); }

function makeOriCube(ek,ck){
  var cube=new CM();
  for(var i=0;i<4;i++) placeCorner(cube,C_SETS[i],i,ck[i]);
  for(var j=0;j<4;j++) placeEdge(cube,E_SETS[j],j,(ek[j]==='1')?0:1);
  return cube;
}
function makePllCube(cp,ep){
  var cube=new CM();
  for(var i=0;i<4;i++) placeCorner(cube,C_SETS[Number(cp[i])],i,'0');
  for(var j=0;j<4;j++) placeEdge(cube,E_SETS[Number(ep[j])],j,0);
  return cube;
}

// ---------- helpers on move sequences ----------
function simplifyMoves(list){
  var out=[];
  for(var i=0;i<list.length;i++){
    var p=CM.parseMove(list[i]);
    if(out.length){
      var q=CM.parseMove(out[out.length-1]);
      if(p.face===q.face){
        var amt=(q.amount+p.amount)%4;
        if(amt===0){ out.pop(); continue; }
        out[out.length-1]=p.face+(amt===1?'':(amt===2?'2':"'"));
        continue;
      }
    }
    out.push(p.name);
  }
  return out;
}

// ---------- atom pool ----------
var atoms=[], seenAtom={};
function addAtom(moves){
  if(!moves || !moves.length) return;
  var norm=CM.parseSequence(moves);
  if(!norm.length) return;
  var k=norm.join(' ');
  if(seenAtom[k]) return;
  if(!isLLOnly(norm)) return;
  seenAtom[k]=1;
  atoms.push(norm);
}
function addAtomFamily(moves){
  var base=CM.parseSequence(moves);
  if(!base.length) return;
  addAtom(base);
  addAtom(CM.invertSequence(base));
  var inv=CM.invertSequence(base);
  for(var k=1;k<4;k++){
    var pre=[]; for(var a=0;a<k;a++) pre.push('U');
    var post=[]; for(var a=0;a<(4-k)%4;a++) post.push('U');
    addAtom(pre.concat(base,post));
    addAtom(pre.concat(inv,post));
  }
}

// pull the existing 2-look tables out of the solver source
var solSrc=fs.readFileSync(path.join(__dirname,'..','src','solver_cfop.js'),'utf8');
function grab(name){
  var re=new RegExp('var '+name+' = (\\{[^\\n]*\\});');
  var m=solSrc.match(re);
  if(!m) throw new Error('cannot extract '+name);
  return JSON.parse(m[1]);
}
var TABLES=grab('TABLES'), EP_GRIP=grab('EP_GRIP');

['U','U2',"U'"].forEach(function(m){ addAtom([m]); });
Object.keys(TABLES.EO).forEach(function(k){ addAtomFamily(TABLES.EO[k].moves); });
Object.keys(TABLES.CO).forEach(function(k){ addAtomFamily(TABLES.CO[k].moves); });
Object.keys(TABLES.CP).forEach(function(k){ addAtomFamily(TABLES.CP[k].moves); });
Object.keys(EP_GRIP).forEach(function(k){ addAtomFamily(EP_GRIP[k].moves); });

// curated speedcubing algs (verified below by construction: every legal move
// sequence is usable; ones that are mis-remembered simply land on another case)
[
  "R U R' U'",                          // sexy
  "R' F R F'",                          // sledge
  "R U R' U' R' F R F'",                // OLL 45 / T
  "R U R' U R U2 R'",                   // Sune
  "R U2 R' U' R U' R'",                 // Anti-sune
  "F R U R' U' F'",                     // OLL edge line
  "F U R U' R' F'",                     // OLL edge L
  "R U2 R2 F R F' U2 R' F R F'",        // OLL dot
  "R U2 R2 U' R2 U' R2 U2 R",           // OLL 5/6 style
  "R2 D R' U2 R D' R' U2 R'",           // OLL 7 / P
  "R2 D' R U2 R' D R U2 R",             // OLL 8
  "R U R' U R U' R' U R U2 R'",         // OLL 21
  "R U2 R' U' R U R' U' R U' R'",       // OLL 22
  "R' U' R U' R' U R U' R' U2 R",       // OLL 23 mirror
  "R U2 R2 U' R U' R' U2 F R F'",       // OLL 33
  "F R U R' U' R U R' U' F'",           // OLL 43/44
  "R' F R U R' U' F' U R",              // OLL 32-ish
  "F R' F' R U R U' R'",                // OLL 39
  "R U R' U' R' F R2 U' R' U' R U R' F'", // T perm
  "R U R' F' R U R' U' R' F R2 U' R'",  // Jb perm
  "R' U L' U2 R U' R' U2 R L",          // Ja perm
  "R U' R U R U R U' R' U' R2",         // Ua
  "R2 U R U R' U' R' U' R' U R'",       // Ub
  "R2 U2 R U2 R2 U2 R2 U2 R U2 R2",     // H
  "R' U' R U' R U R U' R' U R U R2",    // Z
  "R' F R' B2 R F' R' B2 R2",           // Aa
  "R2 B2 R F R' B2 R F' R",             // Ab
  "R U' R' U' R U R D R' U' R D' R' U2 R'", // Ra
  "R' U2 R U2 R' F R U R' U' R' F' R2", // Rb
  "R2 U R' U R' U' R U' R2 U' D R' U R D'",   // Ga
  "R' U' R U D' R2 U R' U R U' R U' R2 D",     // Gb
  "R2 U' R U' R U R' U R2 U D' R U' R' D",     // Gc
  "R U R' U' D R2 U' R U' R' U R' U R2 D'",    // Gd
  "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R", // F perm
  "F R U' R' U' R U R' F' R U R' U' R' F R F'",     // Y perm
  "R' U R' U' R D' R' D R' U D' R2 U' R2 D R2",     // V-ish
  "R U' R' D R U R' D' R U R' D R U' R' D'",        // E-ish (D-conjugated)
  "R' U R U' R' F' U' F R U R' F R' F' R U' R",     // Nb-ish
  "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'", // Na-ish
  "R U R' U' R' F R2 U' R' U' R U R' F' U",          // T + AUF
  "R U2 R2 F R F' R U2 R'",                          // OLL 46-ish
  "R' U' R' F R F' U R",                              // OLL 38
  "R U R' U' R' F R F' U R U R' U' R' F R F'",        // OLL 44-ish
  "F R U R' U' R U R' U' F' U2 F R U R' U' F'",       // OLL dot variant
  "R U2 R' U' R U' R2 U2 R U R' U R",                  // OLL 27-ish
  "R2 U2 R' U' R U' R' U2 R' U2 R2 U R2",              // OLL 20-ish
  "R U R' U R U2 R2 U' R U' R' U2 R",                  // OLL 21/22 long
  "R' U2 R2 U R2 U R2 U2 R'",                          // OLL 57-ish
  "R U' R' U2 R U' R' U2 R U R'",                      // OLL 36-ish
  "R2 D' R U R' D R2 U' R' U R U' R'",                 // OLL 42-ish
  "R' U' R U' R' U2 R U' R U R' U R U2 R'",            // long corner alg
  "R U R' U' R' F R F' R U R' U' R' F R F'",           // OLL 47-ish
  "F U R U' R2 F' R U R U' R'",                        // OLL 33/45 hack
  "R' F R F' R U R' U' R U R' U' R U R' U' F' R F"     // long
].forEach(addAtomFamily);

console.log('atoms: '+atoms.length);

// ---------- dijkstra over a small graph ----------
function buildGraph(nodes, keyOf, applyAtom){
  var idx={}; nodes.forEach(function(n,i){ idx[n]=i; });
  var n=atoms.length, adj=[];
  for(var i=0;i<n;i++) adj.push([]);
  // adjacency per node, computed lazily in dijkstra to keep peak memory low
  return { nodes: nodes, idx: idx, keyOf: keyOf, applyAtom: applyAtom };
}

function dijkstra(graph, startKey, cubeFor){
  var nodes=graph.nodes, idx=graph.idx;
  var dist={}, parent={}, pAtom={};
  nodes.forEach(function(n){ dist[n]=Infinity; });
  dist[startKey]=0;
  var visited={};
  var order=[];
  for(;;){
    var best=null, bestD=Infinity;
    for(var i=0;i<nodes.length;i++){
      var nd=nodes[i];
      if(visited[nd]) continue;
      if(dist[nd]<bestD){ bestD=dist[nd]; best=nd; }
    }
    if(best===null) break;
    visited[best]=1;
    var cubeBase=cubeFor(best);
    for(var a=0;a<atoms.length;a++){
      var cc=cubeBase.clone();
      cc.applySequence(atoms[a]);
      var key=graph.keyOf(cc);
      if(key===null || dist[key]===undefined) continue;
      var nd2=dist[best]+atoms[a].length;
      if(nd2<dist[key]){
        dist[key]=nd2; parent[key]=best; pAtom[key]=a;
      }
    }
  }
  return { dist: dist, parent: parent, pAtom: pAtom };
}

function pathMoves(res, key){
  var out=[], cur=key, guard=0;
  while(res.parent[cur]!==undefined && guard++<400){
    var a=atoms[res.pAtom[cur]];
    out=out.concat(CM.invertSequence(a));
    cur=res.parent[cur];
  }
  out=simplifyMoves(out);
  return out;
}

// ---------- orientation graph ----------
var ORI_NODES=[];
for(var m=0;m<16;m++){
  var bits=m.toString(2).padStart(4,'0'), ones=0;
  for(var i2=0;i2<4;i2++) if(bits[i2]==='1') ones++;
  if(ones%2) continue;
  for(var c=0;c<81;c++){
    var s=c.toString(3).padStart(4,'0'), sum=0;
    for(var i3=0;i3<4;i3++) sum+=Number(s[i3]);
    if(sum%3) continue;
    ORI_NODES.push(bits+s);
  }
}
console.log('ori nodes: '+ORI_NODES.length);
var oriCubes={};
ORI_NODES.forEach(function(k){
  oriCubes[k]=makeOriCube(k.slice(0,4),k.slice(4));
  var chk=oriKey(oriCubes[k]);
  if(chk!==k) throw new Error('ori construction mismatch '+k+' -> '+chk);
});
var oriGraph=buildGraph(ORI_NODES, oriKey, null);
var oriRes=dijkstra(oriGraph,'11110000',function(k){ return oriCubes[k]; });

// ---------- permutation graph ----------
function permParity(p){
  var inv=0;
  for(var i=0;i<4;i++) for(var j=i+1;j<4;j++) if(p[i]>p[j]) inv++;
  return inv%2;
}
var PLL_NODES=[];
(function(){
  var perms=[];
  (function gen(cur,left){
    if(!left.length){ perms.push(cur.join('')); return; }
    for(var i=0;i<left.length;i++){
      var rest=left.slice(); var x=rest.splice(i,1)[0];
      gen(cur.concat([x]),rest);
    }
  })([],[0,1,2,3]);
  for(var i=0;i<perms.length;i++) for(var j=0;j<perms.length;j++){
    if(permParity(perms[i].replace(/./g,function(ch){return String.fromCharCode(48+Number(ch));}))!==permParity(perms[j])) continue;
    PLL_NODES.push(perms[i]+perms[j]);
  }
})();
console.log('pll nodes: '+PLL_NODES.length);
var pllCubes={};
PLL_NODES.forEach(function(k){
  pllCubes[k]=makePllCube(k.slice(0,4),k.slice(4));
  var chk=pllKey(pllCubes[k]);
  if(chk!==k) throw new Error('pll construction mismatch '+k+' -> '+chk);
});

// orientation-preserving atoms only for the permutation graph
function preservesOrientation(a){
  var c=new CM();
  c.applySequence(a);
  return edgeMaskKey(c)==='1111' && cornerKey(c)==='0000';
}
var allAtoms=atoms;
var pllAtoms=allAtoms.filter(preservesOrientation);
console.log('orientation-preserving atoms: '+pllAtoms.length);

function dijkstraPll(){
  var nodes=PLL_NODES, dist={}, parent={}, pAtom={}, visited={};
  nodes.forEach(function(n){ dist[n]=Infinity; });
  dist['01230123']=0;
  for(;;){
    var best=null,bestD=Infinity;
    for(var i=0;i<nodes.length;i++){
      var nd=nodes[i];
      if(visited[nd]) continue;
      if(dist[nd]<bestD){ bestD=dist[nd]; best=nd; }
    }
    if(best===null) break;
    visited[best]=1;
    var base=pllCubes[best];
    for(var a=0;a<pllAtoms.length;a++){
      var cc=base.clone();
      cc.applySequence(pllAtoms[a]);
      var key=pllKey(cc);
      if(key===null||dist[key]===undefined) continue;
      var nd2=dist[best]+pllAtoms[a].length;
      if(nd2<dist[key]){ dist[key]=nd2; parent[key]=best; pAtom[key]=a; }
    }
  }
  return { dist: dist, parent: parent, pAtom: pAtom, atoms: pllAtoms };
}
var pllRes=dijkstraPll();
function pathMovesPll(res,key){
  var out=[], cur=key, guard=0;
  while(res.parent[cur]!==undefined && guard++<400){
    out=out.concat(CM.invertSequence(res.atoms[res.pAtom[cur]]));
    cur=res.parent[cur];
  }
  return simplifyMoves(out);
}

// ---------- verify + stats ----------
function verifyOri(k, moves){
  var c=oriCubes[k].clone();
  c.applySequence(moves);
  return oriKey(c)==='11110000';
}
function verifyPll(k, moves){
  var c=pllCubes[k].clone();
  c.applySequence(moves);
  return pllKey(c)==='01230123';
}
// permutation independence of the OLL effect
function checkOriIndependence(k, moves){
  var ek=k.slice(0,4), ck=k.slice(4);
  var bad=0;
  for(var t=0;t<6;t++){
    var cp=[0,1,2,3].sort(function(){ return Math.random()-0.5; }).join('');
    var epArr=[0,1,2,3].sort(function(){ return Math.random()-0.5; });
    if(permParity(cp)!==permParity(epArr)) epArr[0]=epArr[1];
    var c=new CM();
    for(var i=0;i<4;i++) placeCorner(c,C_SETS[Number(cp[i])],i,ck[i]);
    for(var j=0;j<4;j++) placeEdge(c,E_SETS[j],j,(ek[j]==='1')?0:1);
    c.applySequence(moves);
    if(oriKey(c)!=='11110000') bad++;
  }
  return bad===0;
}

var ollOut={}, ollLens=[], ollBad=[], ollIndepFail=[];
ORI_NODES.forEach(function(k){
  if(k==='11110000') return;
  var mv=pathMoves(oriRes,k);
  if(!mv.length || !verifyOri(k,mv)){ ollBad.push(k); if(ollBad.length<=2){ var c2=oriCubes[k].clone(); c2.applySequence(mv); console.log('BAD '+k+' moves='+mv.join(' ')+' got='+oriKey(c2)+' dist='+oriRes.dist[k]); } return; }
  if(!checkOriIndependence(k,mv)) ollIndepFail.push(k);
  ollOut[k]=mv;
  ollLens.push(mv.length);
});
var pllOut={}, pllLens=[], pllMiss=[], pllBad=[];
PLL_NODES.forEach(function(k){
  if(k==='01230123') return;
  if(pllRes.dist[k]===Infinity){ pllMiss.push(k); return; }
  var mv=pathMovesPll(pllRes,k);
  if(!mv.length || !verifyPll(k,mv)){ pllBad.push(k); return; }
  pllOut[k]=mv;
  pllLens.push(mv.length);
});

function avg(a){ return a.length? a.reduce(function(x,y){return x+y;},0)/a.length : 0; }
console.log('OLL covered: '+Object.keys(ollOut).length+'/'+(ORI_NODES.length-1)+
            '  avg='+avg(ollLens).toFixed(2)+
            '  bad='+ollBad.length+'  indepFail='+ollIndepFail.length+
            '  max='+(ollLens.length?Math.max.apply(null,ollLens):0));
console.log('PLL covered: '+Object.keys(pllOut).length+'/'+(PLL_NODES.length-1)+
            '  avg='+avg(pllLens).toFixed(2)+
            '  miss='+pllMiss.length+'  bad='+pllBad.length+
            '  max='+(pllLens.length?Math.max.apply(null,pllLens):0));
if(ollBad.length) console.log('  ollBad sample: '+ollBad.slice(0,5).join(' '));
if(ollIndepFail.length) console.log('  indepFail sample: '+ollIndepFail.slice(0,5).join(' '));
if(pllMiss.length) console.log('  pllMiss sample: '+pllMiss.slice(0,8).join(' '));
if(pllBad.length) console.log('  pllBad sample: '+pllBad.slice(0,5).join(' '));

var out={
  oll: ollOut,
  pll: pllOut,
  stats: {
    ollAvg: +avg(ollLens).toFixed(3),
    pllAvg: +avg(pllLens).toFixed(3),
    ollCovered: Object.keys(ollOut).length,
    pllCovered: Object.keys(pllOut).length
  }
};
fs.writeFileSync(path.join(__dirname,'_ll_tables.json'), JSON.stringify(out));
console.log('wrote tools/_ll_tables.json');
// an atom must leave the first two layers untouched (a real last-layer alg)
function isLLOnly(moves){
  var c=new CM();
  c.applySequence(moves);
  var arr=c.getCubies();
  for(var i=0;i<arr.length;i++){
    var cu=arr[i];
    if(cu.pos[1]===1) continue;            // U layer may change
    // must be home with identity rotation
    if(!(cu.rot[0]===1&&cu.rot[1]===0&&cu.rot[2]===0&&cu.rot[3]===0&&cu.rot[4]===1&&cu.rot[5]===0&&cu.rot[6]===0&&cu.rot[7]===0&&cu.rot[8]===1)) return false;
  }
  return true;
}
if(process.env.LLDBG){
  var cnt={}, nulls=0;
  for(var di=0;di<atoms.length;di++){
    var dc=new CM(); dc.applySequence(atoms[di]);
    var dk=oriKey(dc);
    if(dk===null){ nulls++; continue; }
    cnt[dk]=(cnt[dk]||0)+1;
  }
  console.log('DBG patterns reachable in one atom from solved: '+Object.keys(cnt).length+' (null='+nulls+')');
  console.log('DBG keys: '+Object.keys(cnt).sort().join(' '));
  var nb={};
  for(var ni=0;ni<ORI_NODES.length;ni++){
    var base=oriCubes[ORI_NODES[ni]].clone();
    for(var ai=0;ai<atoms.length;ai++){
      var cc=base.clone(); cc.applySequence(atoms[ai]);
      var kk=oriKey(cc); nb[kk]=(nb[kk]||0)+1;
    }
  }
  console.log('DBG total distinct keys produced by all nodes: '+Object.keys(nb).length);
}