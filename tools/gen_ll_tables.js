'use strict';
// Offline generator for one-look OLL / PLL tables (see tools/README-ll.md).
var fs = require('fs');
var path = require('path');
var CM = require('../src/model.js').CubeModel;
var LV = require('./ll_verify.js');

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
function edgeFlip(cube,cu){ return cube.colorAt(cu,NN.U)==='U' ? 0 : 1; }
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
// An LL algorithm must leave every F2L / cross piece and every centre exactly
// where it was: same identity, same position vector, identity orientation.
// (Checking only the rotation matrix is not enough: a piece could have been
// permuted to another slot while keeping an identity matrix.)
function isLLOnly(moves){
  var c=new CM();
  c.applySequence(moves);
  var arr=c.getCubies();
  for(var i=0;i<arr.length;i++){
    var cu=arr[i];
    if(cu.type!=='center' && cu.pos[1]===1) continue;   // U-layer pieces are free
    var home=LV.homePosOf(cu);
    if(!(cu.pos[0]===home[0] && cu.pos[1]===home[1] && cu.pos[2]===home[2])) return false;
    if(cu.type==='center'){
      // centres may spin about their own axis (U turns do that); only the
      // outward sticker direction matters.
      var n=CM.mulVec(cu.rot, cu.stickers[0].local);
      if(!(n[0]===home[0] && n[1]===home[1] && n[2]===home[2])) return false;
      continue;
    }
    if(!LV.rotIsIdentity(cu.rot)) return false;
  }
  return true;
}
function preservesOrientation(moves){
  var c=new CM();
  c.applySequence(moves);
  return oriKey(c)==='11110000';
}

// ---------------- atom pool ----------------
var atoms=[], seenAtom={};
function addAtom(moves){
  if(!moves || !moves.length) return false;
  var norm=CM.parseSequence(moves);
  if(!norm.length) return false;
  var k=norm.join(' ');
  if(seenAtom[k]) return true;
  if(!isLLOnly(norm)) return false;
  seenAtom[k]=1;
  atoms.push(norm);
  return true;
}
function addAtomFamily(moves){
  var base=CM.parseSequence(moves);
  if(!base.length) return;
  var inv=CM.invertSequence(base);
  addAtom(base);
  addAtom(inv);
  for(var k=1;k<4;k++){
    var pre=[], post=[];
    for(var a=0;a<k;a++) pre.push('U');
    for(var a=0;a<(4-k)%4;a++) post.push('U');
    addAtom(pre.concat(base,post));
    addAtom(pre.concat(inv,post));
  }
}

var solSrc=fs.readFileSync(path.join(__dirname,'..','src','solver_cfop.js'),'utf8');
function grab(name){
  var re=new RegExp('var '+name+' = (\\{[^\n]*\\});');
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

// ---------------- standard OLL/PLL alg translator ----------------
// Translate speedcubing notation (rotations, wide, slice moves) into pure
// face-turn sequences (U D L R F B only), preserving the F2L and centers.
var TL_FACE_ROT = {
  U: CM.rotation.yNeg, D: CM.rotation.yPos,
  R: CM.rotation.xNeg, L: CM.rotation.xPos,
  F: CM.rotation.zNeg, B: CM.rotation.zPos
};
var TL_ROT = { x: CM.rotation.xNeg, y: CM.rotation.yNeg, z: CM.rotation.zNeg };
function tlPow(rot, amt) { var r = rot; for (var i = 1; i < amt; i++) r = CM.mul3(rot, r); return r; }
function tlAmt(s) { if (s === "'") return 3; if (s === '2' || s === "2'") return 2; return 1; }
function tlName(face, amt) { amt %= 4; if (!amt) return null; return face + (amt === 1 ? '' : (amt === 2 ? '2' : "'")); }
function tlInv(m) { return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]; }
function tlApply(cube, tok) {
  var m = tok.match(/^([A-Za-z])(2'?|')?$/);
  if (!m) throw new Error('bad token ' + tok);
  var L = m[1], amt = tlAmt(m[2]), rot, pred;
  if ('UDLRFB'.indexOf(L) >= 0) {
    rot = TL_FACE_ROT[L];
    var axis = (L === 'U' || L === 'D') ? 1 : ((L === 'R' || L === 'L') ? 0 : 2);
    var layer = (L === 'U' || L === 'R' || L === 'F') ? 1 : -1;
    pred = function (p) { return p[axis] === layer; };
  } else if ('xyz'.indexOf(L) >= 0) { rot = TL_ROT[L]; pred = function () { return true; }; }
  else if ('rludfb'.indexOf(L) >= 0) {
    var b = L.toUpperCase(); rot = TL_FACE_ROT[b];
    if (b === 'R') pred = function (p) { return p[0] >= 0; };
    else if (b === 'L') pred = function (p) { return p[0] <= 0; };
    else if (b === 'U') pred = function (p) { return p[1] >= 0; };
    else if (b === 'D') pred = function (p) { return p[1] <= 0; };
    else if (b === 'F') pred = function (p) { return p[2] >= 0; };
    else if (b === 'B') pred = function (p) { return p[2] <= 0; };
  } else if ('MES'.indexOf(L) >= 0) {
    if (L === 'M') { rot = TL_FACE_ROT.L; pred = function (p) { return p[0] === 0; }; }
    else if (L === 'E') { rot = TL_FACE_ROT.D; pred = function (p) { return p[1] === 0; }; }
    else { rot = TL_FACE_ROT.F; pred = function (p) { return p[2] === 0; }; }
  } else throw new Error('unknown token ' + tok);
  var R = tlPow(rot, amt);
  var arr = cube.getCubies();
  for (var i = 0; i < arr.length; i++) {
    var cu = arr[i];
    if (!pred(cu.pos)) continue;
    cu.pos = CM.mulVec(R, cu.pos);
    cu.rot = CM.mul3(R, cu.rot);
  }
}
function tlCubeKey(cube) {
  return cube.getCubies().map(function (c) {
    return c.stickers.map(function (s) { return s.color; }).sort().join('') + '|' + c.pos.join(',') + '|' + c.rot.join(',');
  }).sort().join(';');
}
function tlRots24() {
  var set = {}, out = [], q = [CM.identity.slice()];
  set[q[0].join(',')] = 1;
  var gens = [CM.rotation.xNeg, CM.rotation.yNeg, CM.rotation.zNeg];
  while (q.length) {
    var m = q.shift(); out.push(m);
    for (var i = 0; i < gens.length; i++) { var t = CM.mul3(gens[i], m), k = t.join(','); if (!set[k]) { set[k] = 1; q.push(t); } }
  }
  return out;
}
var TL_ROTS = tlRots24();
var TL_FACE_TOKENS = [];
['U', 'D', 'L', 'R', 'F', 'B'].forEach(function (f) { ['', '2', "'"].forEach(function (s) { TL_FACE_TOKENS.push(f + s); }); });
function tlRotWhole(cube, M) {
  var arr = cube.getCubies();
  for (var i = 0; i < arr.length; i++) { arr[i].pos = CM.mulVec(M, arr[i].pos); arr[i].rot = CM.mul3(M, arr[i].rot); }
}
function tlFindDecomp(wtok) {
  var target = new CM(); tlApply(target, wtok);
  var tk = tlCubeKey(target);
  for (var r = 0; r < TL_ROTS.length; r++) {
    var c1 = new CM(); tlRotWhole(c1, TL_ROTS[r]);
    for (var i = 0; i < TL_FACE_TOKENS.length; i++) {
      var c2 = c1.clone(); c2.applyMove(TL_FACE_TOKENS[i]);
      if (tlCubeKey(c2) === tk) return { R: TL_ROTS[r], faces: [TL_FACE_TOKENS[i]] };
      for (var j = 0; j < TL_FACE_TOKENS.length; j++) {
        var c3 = c2.clone(); c3.applyMove(TL_FACE_TOKENS[j]);
        if (tlCubeKey(c3) === tk) return { R: TL_ROTS[r], faces: [TL_FACE_TOKENS[i], TL_FACE_TOKENS[j]] };
      }
    }
  }
  throw new Error('no decomposition for ' + wtok);
}
var TL_DEC = {};
['r', 'l', 'u', 'd', 'f', 'b', 'M', 'E', 'S'].forEach(function (w) { TL_DEC[w] = tlFindDecomp(w); });
function tlTranslate(alg) {
  var toks = alg.replace(/[()]/g, ' ').trim().split(/\s+/).filter(Boolean);
  var G = CM.identity.slice(), out = [];
  toks.forEach(function (raw) {
    var m = raw.match(/^([A-Za-z])(2'?|')?$/);
    if (!m) throw new Error('bad token ' + raw);
    var L = m[1], amt = tlAmt(m[2]);
    if ('xyz'.indexOf(L) >= 0) { G = CM.mul3(tlPow(TL_ROT[L], amt), G); return; }
    if ('UDLRFB'.indexOf(L) >= 0) { out.push(CM.rotateMoveName(tlName(L, amt), tlInv(G))); return; }
    var d = TL_DEC[L];
    if (!d) throw new Error('no decomp for ' + L);
    d.faces.forEach(function (f) {
      var fm = f.match(/^([UDLRFB])(2|')?$/);
      var fa = (tlAmt(fm[2]) * amt) % 4;
      if (!fa) return;
      out.push(CM.rotateMoveName(tlName(fm[1], fa), tlInv(G)));
    });
    G = CM.mul3(tlPow(d.R, amt), G);
  });
  return simplifyMoves(out);
}
// mirror an alg across the x=0 plane (R<->L, directions flipped)
function tlMirror(seq) {
  var map = { U: "U'", D: "D'", R: "L'", L: "R'", F: "F'", B: "B'" };
  var map2 = { U: 'U', D: 'D', R: 'L', L: 'R', F: 'F', B: 'B' };
  return seq.map(function (mv) {
    var p = CM.parseMove(mv);
    if (p.amount === 2) return map2[p.face] + '2';
    return p.amount === 1 ? map[p.face] : map2[p.face];
  });
}
var tlSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'solver_cfop.js'), 'utf8');
var tlMetaMatch = tlSrc.match(/var LL_META = (\{.*?\});/);
if (!tlMetaMatch) throw new Error('cannot extract LL_META');
var TL_META = JSON.parse(tlMetaMatch[1]);
var TL_STD = [];
TL_META.ollCases.forEach(function (c) { TL_STD.push(tlTranslate(c.alg)); });
Object.keys(TL_META.pllCases).forEach(function (k) { TL_STD.push(tlTranslate(TL_META.pllCases[k].alg)); });
console.log('translated standard algs: ' + TL_STD.length + ' avg=' + (TL_STD.reduce(function (a, b) { return a + b.length; }, 0) / TL_STD.length).toFixed(2));


var CURATED = [
  "R U R' U' R' F R2 U' R' U' R U R' F'",                 // T
  "R U R' F' R U R' U' R' F R2 U' R'",                    // Jb
  "R' U L' U2 R U' R' U2 R L",                            // Ja
  "R U' R U R U R U' R' U' R2",                           // Ua
  "R2 U R U R' U' R' U' R' U R'",                         // Ub
  "R2 U2 R U2 R2 U2 R2 U2 R U2 R2",                       // H
  "R' U' R U' R U R U' R' U R U R2",                      // Z
  "R' F R' B2 R F' R' B2 R2",                             // Aa
  "R2 B2 R F R' B2 R F' R",                               // Ab
  "R U' R' U' R U R D R' U' R D' R' U2 R'",               // Ra
  "R' U2 R U2 R' F R U R' U' R' F' R2",                   // Rb
  "R2 U R' U R' U' R U' R2 U' D R' U R D'",               // Ga
  "R' U' R U D' R2 U R' U R U' R U' R2 D",                 // Gb
  "R2 U' R U' R U R' U R2 U D' R U' R' D",                 // Gc
  "R U R' U' D R2 U' R U' R' U R' U R2 D'",                // Gd
  "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R",       // F
  "F R U' R' U' R U R' F' R U R' U' R' F R F'",           // Y
  "R' U R' U' R D' R' D R' U D' R2 U' R2 D R2",           // V
  "R U' R' D R U R' D' R U R' D R U' R' D'",              // E
  "R' U R U' R' F' U' F R U R' F R' F' R U' R",           // Nb
  "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'",// Na
  "R U2 R2 R' U2 R U2 R U2 R' U2 R2 U2 R'",               // alt
  "R2 U R U R' U' R' U' R' U R'",                          // Ub short
  "R U R' U' R' F R F'",                                   // sledge T (not LL)
  "R U R' U R U2 R'",                                      // Sune (not LL-only? filtered)
  "F R U R' U' F'",                                        // OLL edge (filtered)
  "R U2 R' U' R U' R'",                                    // antisune-ish
  "R2 D R' U2 R D' R' U2 R'",                              // OLL 7
  "R2 D' R U2 R' D R U2 R",                                // OLL 8
  "R U R' U R U' R' U R U2 R'",                            // OLL 21
  "R U2 R' U' R U R' U' R U' R'",                          // OLL 22
  "R' U' R U' R' U R U' R' U2 R",                          // OLL 23
  "F R U R' U' R U R' U' F'",                              // OLL 43/44
  "R' F R U R' U' F' U R",                                 // OLL 32
  "F R' F' R U R U' R'",                                   // OLL 39
  "R U2 R2 U' R U' R' U2 F R F'",                          // OLL 33
  "R U2 R2 F R F' U2 R' F R F'",                           // OLL dot
  "R U2 R2 U' R2 U' R2 U2 R",                              // OLL 5/6
  "R' U2 R2 U R2 U R2 U2 R'",                              // OLL 57
  "R U2 R' U' R U' R2 U2 R U R' U R",                      // OLL 27
  "R2 U2 R' U' R U' R' U2 R' U2 R2 U R2",                  // OLL 20
  "R U R' U R U2 R' U' R U R' U R U2 R'",                  // OLL 28-ish
  "R' F R F' U R U' R' F' U' F R",                         // OLL 31
  "R U B' U' R' U R B R'",                                 // OLL 25
  "F' L F R' F' L' F R",                                   // OLL bowtie
  "R' F' L F R F' L' F",                                   // OLL bowtie mirror
  "R U R' U' R U' R' U2 R U' R' U2 R U R'",                // OLL 24-ish
  "R2 U R' U R' U' R U' R U2 R' U' R2",                    // OLL 30-ish
  "F R U R' U' R U R' U' R U R' U' F'",                    // OLL 41-ish
  "R U R' U R U' B U' B' R'",                              // OLL 54-ish
  "R' U' F U R U' R' F' R",                                // OLL 40
  "L F R' F' L' F R F'",                                    // OLL corner 3-cycle
  "R' F R' B2 R F' R' B2 R2"                                // dup Aa
];
CURATED.forEach(addAtomFamily);
// Standard OLL/PLL algorithms from LL_META, translated to pure face turns
// (no wide/slice/rotation notation) and mirrored, then closed under U/inverse.
TL_STD.forEach(function (m) { addAtomFamily(m); addAtomFamily(tlMirror(m)); });
console.log('atoms: '+atoms.length);

// ---------------- graphs ----------------
var ORI_ALL=[];
for(var mk=0;mk<16;mk++){
  var bits=mk.toString(2).padStart(4,'0');
  for(var ck=0;ck<81;ck++){
    var s=ck.toString(3).padStart(4,'0');
    ORI_ALL.push(bits+s);
  }
}
var oriCubes={};
ORI_ALL.forEach(function(k){
  oriCubes[k]=makeOriCube(k.slice(0,4),k.slice(4));
});
var PLL_ALL=[];
(function(){
  var perms=[];
  (function gen(cur,left){
    if(!left.length){ perms.push(cur.join('')); return; }
    for(var i=0;i<left.length;i++){
      var rest=left.slice(); var x=rest.splice(i,1)[0];
      gen(cur.concat([x]),rest);
    }
  })([],[0,1,2,3]);
  function par(p){ var inv=0; for(var i=0;i<4;i++) for(var j=i+1;j<4;j++) if(Number(p[i])>Number(p[j])) inv++; return inv%2; }
  for(var i=0;i<perms.length;i++) for(var j=0;j<perms.length;j++)
    if(par(perms[i])===par(perms[j])) PLL_ALL.push(perms[i]+perms[j]);
})();
var pllCubes={};
PLL_ALL.forEach(function(k){ pllCubes[k]=makePllCube(k.slice(0,4),k.slice(4)); });

function dijkstra(nodes, cubes, atomsIn, keyOf, startKey){
  var dist={}, parent={}, pAtom={}, visited={};
  for(var i=0;i<nodes.length;i++) dist[nodes[i]]=Infinity;
  dist[startKey]=0;
  for(;;){
    var best=null, bestD=Infinity;
    for(var i2=0;i2<nodes.length;i2++){
      var nd=nodes[i2];
      if(visited[nd]) continue;
      if(dist[nd]<bestD){ bestD=dist[nd]; best=nd; }
    }
    if(best===null) break;
    visited[best]=1;
    var base=cubes[best];
    for(var a=0;a<atomsIn.length;a++){
      var cc=base.clone();
      cc.applySequence(atomsIn[a]);
      var key=keyOf(cc);
      if(key===null||dist[key]===undefined) continue;
      var nd2=dist[best]+atomsIn[a].length;
      if(nd2<dist[key]){ dist[key]=nd2; parent[key]=best; pAtom[key]=a; }
    }
  }
  return { dist:dist, parent:parent, pAtom:pAtom, atoms:atomsIn };
}
function pathMoves(res,key){
  var out=[], cur=key, guard=0;
  while(res.parent[cur]!==undefined && guard++<400){
    out=out.concat(CM.invertSequence(res.atoms[res.pAtom[cur]]));
    cur=res.parent[cur];
  }
  return simplifyMoves(out);
}

var t0=Date.now();
var oriRes=dijkstra(ORI_ALL, oriCubes, atoms, oriKey, '11110000');
console.log('ori dijkstra '+((Date.now()-t0)/1000).toFixed(1)+'s');
var pllAtoms=atoms.filter(preservesOrientation);
console.log('orientation-preserving atoms: '+pllAtoms.length+' / '+atoms.length);
t0=Date.now();
var pllRes=dijkstra(PLL_ALL, pllCubes, pllAtoms, pllKey, '01230123');
console.log('pll dijkstra '+((Date.now()-t0)/1000).toFixed(1)+'s');

// ---------------- verify + emit ----------------
function verifyOri(k,moves){ var c=oriCubes[k].clone(); c.applySequence(moves); return c.isSolved()||oriKey(c)==='11110000'; }
// Strict: target key reached AND every non-U piece (identity/position/rotation)
// plus every centre is byte-identical before and after the algorithm.
function verifyOriStrict(k,moves){
  var c=oriCubes[k].clone();
  var before=LV.snapshotNonLL(c);
  c.applySequence(moves);
  if(oriKey(c)!=='11110000') return false;
  return LV.diffNonLL(before,c).ok;
}
function verifyPll(k,moves){
  var c=pllCubes[k].clone();
  var before=LV.snapshotNonLL(c);
  c.applySequence(moves);
  if(pllKey(c)!=='01230123' || oriKey(c)!=='11110000') return false;
  return LV.diffNonLL(before,c).ok;
}

// Exhaustive independence proof (no Math.random): all 288 parity-legal
// (corner perm, edge perm) pairs (12*12 + 12*12).  Failure is fatal (see below).
var ORI_INDEP_PAIRS = LV.allLegalPermPairs();
if (ORI_INDEP_PAIRS.length !== 288) throw new Error('expected 288 legal LL permutation pairs, got ' + ORI_INDEP_PAIRS.length);
function checkOriIndependence(k,moves){
  return LV.checkOriIndependence(k,moves,ORI_INDEP_PAIRS);
}

var oll={}, pll={}, ollLens=[], pllLens=[], bad=[], indep=[];
ORI_ALL.forEach(function(k){
  if(k==='11110000') return;
  if(oriRes.dist[k]===Infinity) return;        // illegal orientation encoding: not a cube state
  var mv=pathMoves(oriRes,k);
  if(!mv.length||!verifyOriStrict(k,mv)){ bad.push(k); return; }
  var ind=checkOriIndependence(k,mv);
  if(!ind.ok){ indep.push(k+' ('+ind.reason+')'); return; }
  oll[k]=mv; ollLens.push(mv.length);
});
PLL_ALL.forEach(function(k){
  if(k==='01230123') return;
  if(pllRes.dist[k]===Infinity){ bad.push('P'+k); return; }
  var mv=pathMoves(pllRes,k);
  if(!mv.length||!verifyPll(k,mv)){ bad.push('P'+k); return; }
  pll[k]=mv; pllLens.push(mv.length);
});
function avg(a){ return a.length? a.reduce(function(x,y){return x+y;},0)/a.length : 0; }
console.log('OLL: '+Object.keys(oll).length+' reachable-total, avg='+avg(ollLens).toFixed(2)+' max='+(ollLens.length?Math.max.apply(null,ollLens):0)+' bad='+bad.length+' indepFail='+indep.length);
console.log('PLL: '+Object.keys(pll).length+'/'+(PLL_ALL.length-1)+', avg='+avg(pllLens).toFixed(2)+' max='+(pllLens.length?Math.max.apply(null,pllLens):0)+' miss='+(PLL_ALL.length-1-Object.keys(pll).length));

// ---- fail-fast: never emit a table that is not strictly verified ----
if(bad.length) throw new Error('LL table generation failed: '+bad.length+' entries failed strict verification: '+bad.slice(0,10).join(' '));
if(indep.length) throw new Error('OLL orientation-independence failed (algorithms do not solve orientation for every LL permutation): '+indep.slice(0,5).join('; '));
if(Object.keys(oll).length!==215) throw new Error('OLL table incomplete: '+Object.keys(oll).length+'/215');
if(Object.keys(pll).length!==287) throw new Error('PLL table incomplete: '+Object.keys(pll).length+'/287');
// Second pass over the exact emitted algorithms: F2L cubie identity/position/
// orientation preserved, plus the OLL permutation-independence property.
Object.keys(oll).forEach(function(k){
  if(!verifyOriStrict(k,oll[k])) throw new Error('emitted OLL alg fails strict F2L check: '+k);
  var ind=checkOriIndependence(k,oll[k]);
  if(!ind.ok) throw new Error('emitted OLL alg fails orientation independence: '+k+' ('+ind.reason+')');
});
Object.keys(pll).forEach(function(k){
  if(!verifyPll(k,pll[k])) throw new Error('emitted PLL alg fails strict F2L check: '+k);
});
console.log('strict verification passed: OLL '+Object.keys(oll).length+'/'+Object.keys(oll).length+
  ', PLL '+Object.keys(pll).length+'/'+Object.keys(pll).length+
  ' (12 non-U pieces + 6 centres unchanged; OLL orientation-independent exhaustively on all '+
  ORI_INDEP_PAIRS.length+' legal LL permutation pairs = '+(Object.keys(oll).length*ORI_INDEP_PAIRS.length)+' checks)');

// canonical artifact (readable diff) + direct injection into the solver
fs.writeFileSync(path.join(__dirname, '_ll_tables.json'), JSON.stringify({ oll: oll, pll: pll }, null, 0) + '\n');

function pack(tbl) {
  var out = {};
  Object.keys(tbl).sort().forEach(function (k) { out[k] = tbl[k].join(' '); });
  return out;
}
var ollPacked = pack(oll), pllPacked = pack(pll);
var block = [
  '  var LL1 = {',
  '    oll: ' + JSON.stringify(ollPacked) + ',',
  '    pll: ' + JSON.stringify(pllPacked),
  '  };'
].join('\n');
var solverPath = path.join(__dirname, '..', 'src', 'solver_cfop.js');
var solverSrc = fs.readFileSync(solverPath, 'utf8');
var A = '  // <<<LL1_START>>>', B = '  // <<<LL1_END>>>';
var ai = solverSrc.indexOf(A), bi = solverSrc.indexOf(B);
if (ai < 0 || bi < 0) throw new Error('LL1 markers missing in src/solver_cfop.js');
solverSrc = solverSrc.slice(0, ai + A.length) + '\n' + block + '\n' + solverSrc.slice(bi);
fs.writeFileSync(solverPath, solverSrc);
console.log('injected into src/solver_cfop.js (oll=' + Object.keys(ollPacked).length + ', pll=' + Object.keys(pllPacked).length + ')');
