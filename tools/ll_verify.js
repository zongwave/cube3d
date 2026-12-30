'use strict';
// Strict validation helpers for the one-look OLL / PLL tables.
//
// Used by tools/gen_ll_tables.js (fail-fast while generating) and by
// tests/ll_tables.test.js (CI check of the shipped tables).
//
// What "F2L preserved" means here, exactly:
//   * an LL algorithm is a fixed permutation+orientation of the 26 cubies;
//   * it is F2L-preserving iff, applied to any state, every one of the 12
//     non-U non-centre pieces (4 F2L corners, 4 F2L edges, 4 cross edges)
//     and every centre keeps its identity, position and orientation.
//   * we verify that directly (per-cubie identity via sticker colours,
//     position vector and 3x3 orientation matrix) both on the canonical
//     state cube and on arbitrary legal states.
var path = require('path');
var CM = require(path.join(__dirname, '..', 'src', 'model.js')).CubeModel;

var NN = { U: [0,1,0], D: [0,-1,0], R: [1,0,0], L: [-1,0,0], F: [0,0,1], B: [0,0,-1] };
var C_POS = [[1,1,1], [-1,1,1], [-1,1,-1], [1,1,-1]];
var E_POS = [[0,1,1], [1,1,0], [0,1,-1], [-1,1,0]];
var C_SIDES = [[NN.R, NN.F], [NN.L, NN.F], [NN.L, NN.B], [NN.R, NN.B]];
var C_SETS = [['U','R','F'], ['U','F','L'], ['U','L','B'], ['U','B','R']];
var E_SETS = [['U','F'], ['U','R'], ['U','B'], ['U','L']];
var IDENTITY = [1,0,0, 0,1,0, 0,0,1];

function samePos(a, b) { return a[0]===b[0] && a[1]===b[1] && a[2]===b[2]; }
function sameNormal(a, b) { return a[0]===b[0] && a[1]===b[1] && a[2]===b[2]; }
function cubieAt(cube, p) {
  var arr = cube.getCubies();
  for (var i = 0; i < arr.length; i++) if (samePos(arr[i].pos, p)) return arr[i];
  return null;
}
function facesAt(pos) {
  var out = [];
  if (pos[0]) out.push(pos[0] > 0 ? NN.R : NN.L);
  if (pos[1]) out.push(pos[1] > 0 ? NN.U : NN.D);
  if (pos[2]) out.push(pos[2] > 0 ? NN.F : NN.B);
  return out;
}
function rots24() {
  var set = {}, out = [], q = [[1,0,0,0,1,0,0,0,1]];
  set[q[0].join(',')] = 1;
  var gens = [CM.rotation.xPos, CM.rotation.yPos];
  while (q.length) {
    var m = q.shift(); out.push(m);
    for (var i = 0; i < gens.length; i++) {
      var t = CM.mul3(gens[i], m), k = t.join(',');
      if (!set[k]) { set[k] = 1; q.push(t); }
    }
  }
  return out;
}
var ROTS = rots24();
function legalRots(cu) {
  var faces = facesAt(cu.pos), out = [];
  for (var i = 0; i < ROTS.length; i++) {
    var R = ROTS[i], ok = true, hit = 0;
    for (var s = 0; s < cu.stickers.length; s++) {
      var n = CM.mulVec(R, cu.stickers[s].local), found = false;
      for (var j = 0; j < faces.length; j++) if (sameNormal(faces[j], n)) found = true;
      if (!found) { ok = false; break; }
      hit++;
    }
    if (ok && hit === faces.length) out.push(R);
  }
  return out;
}
function cornerChar(cube, cu, idx) {
  if (cube.colorAt(cu, NN.U) === 'U') return '0';
  if (cube.colorAt(cu, C_SIDES[idx][0]) === 'U') return '1';
  if (cube.colorAt(cu, C_SIDES[idx][1]) === 'U') return '2';
  return null;
}
function edgeFlip(cube, cu) { return cube.colorAt(cu, NN.U) === 'U' ? 0 : 1; }
function placeCorner(cube, colors, idx, char) {
  var cu = cube.findCubieByColors(colors);
  cu.pos = C_POS[idx].slice();
  var cands = legalRots(cu);
  for (var i = 0; i < cands.length; i++) {
    cu.rot = cands[i].slice();
    if (cornerChar(cube, cu, idx) === char) return cu;
  }
  throw new Error('placeCorner failed ' + colors + ' ' + idx + ' ' + char);
}
function placeEdge(cube, colors, idx, flip) {
  var cu = cube.findCubieByColors(colors);
  cu.pos = E_POS[idx].slice();
  var cands = legalRots(cu);
  for (var i = 0; i < cands.length; i++) {
    cu.rot = cands[i].slice();
    if (edgeFlip(cube, cu) === flip) return cu;
  }
  throw new Error('placeEdge failed ' + colors + ' ' + idx + ' ' + flip);
}
function edgeMaskKey(cube) {
  var s = '';
  for (var i = 0; i < 4; i++) {
    var cu = cubieAt(cube, E_POS[i]);
    s += (cu && cube.colorAt(cu, NN.U) === 'U') ? '1' : '0';
  }
  return s;
}
function cornerKey(cube) {
  var out = '';
  for (var i = 0; i < 4; i++) {
    var cu = cubieAt(cube, C_POS[i]);
    if (!cu) return null;
    var ch = cornerChar(cube, cu, i);
    if (ch === null) return null;
    out += ch;
  }
  return out;
}
function setIndex(cu, sets) {
  var got = cu.stickers.map(function (s) { return s.color; }).sort().join('');
  for (var i = 0; i < sets.length; i++) if (sets[i].slice().sort().join('') === got) return i;
  return -1;
}
function cornerPerm(cube) {
  var out = '';
  for (var i = 0; i < 4; i++) {
    var cu = cubieAt(cube, C_POS[i]);
    var idx = cu ? setIndex(cu, C_SETS) : -1;
    if (idx < 0) return null;
    out += idx;
  }
  return out;
}
function edgePerm(cube) {
  var out = '';
  for (var i = 0; i < 4; i++) {
    var cu = cubieAt(cube, E_POS[i]);
    var idx = cu ? setIndex(cu, E_SETS) : -1;
    if (idx < 0) return null;
    out += idx;
  }
  return out;
}
function oriKey(cube) { return edgeMaskKey(cube) + cornerKey(cube); }
function pllKey(cube) { return cornerPerm(cube) + edgePerm(cube); }

function makeOriCube(oriKeyIn) {
  var ek = oriKeyIn.slice(0, 4), ck = oriKeyIn.slice(4);
  var cube = new CM();
  for (var i = 0; i < 4; i++) placeCorner(cube, C_SETS[i], i, ck[i]);
  for (var j = 0; j < 4; j++) placeEdge(cube, E_SETS[j], j, (ek[j] === '1') ? 0 : 1);
  return cube;
}
function makePllCube(pllKeyIn) {
  var cp = pllKeyIn.slice(0, 4), ep = pllKeyIn.slice(4);
  var cube = new CM();
  for (var i = 0; i < 4; i++) placeCorner(cube, C_SETS[Number(cp[i])], i, '0');
  for (var j = 0; j < 4; j++) placeEdge(cube, E_SETS[Number(ep[j])], j, 0);
  return cube;
}

function colorKey(cu) {
  return cu.stickers.map(function (s) { return s.color; }).sort().join('');
}
function homePosOf(cu) {
  var p = [0, 0, 0];
  for (var i = 0; i < cu.stickers.length; i++) {
    var d = NN[cu.stickers[i].color];
    p[0] += d[0]; p[1] += d[1]; p[2] += d[2];
  }
  return p;
}
function rotIsIdentity(r) {
  for (var i = 0; i < 9; i++) if (r[i] !== IDENTITY[i]) return false;
  return true;
}

// Every cubie an LL algorithm must leave untouched: the 12 non-U pieces
// (4 F2L corners, 4 F2L edges, 4 cross edges) and the 6 centres.
//
// Corners/edges must keep identity + position + full 3x3 orientation matrix.
// Centres must keep their position and their outward sticker direction; a
// centre spun about its own axis by a U turn is visually identical (its only
// sticker still faces the same way), so centre rot is not compared.
function centerNormal(cu) {
  return CM.mulVec(cu.rot, cu.stickers[0].local);
}
function snapshotNonLL(cube) {
  var out = [];
  var arr = cube.getCubies();
  for (var i = 0; i < arr.length; i++) {
    var cu = arr[i];
    if (cu.type !== 'center' && cu.pos[1] === 1) continue; // last-layer pieces may move
    if (cu.type === 'center') {
      out.push({ colors: colorKey(cu), type: 'center', pos: cu.pos.slice(), rot: null, normal: centerNormal(cu) });
    } else {
      out.push({ colors: colorKey(cu), type: cu.type, pos: cu.pos.slice(), rot: cu.rot.slice(), normal: null });
    }
  }
  return out;
}
function diffNonLL(before, cube) {
  var after = snapshotNonLL(cube), byColor = {};
  for (var i = 0; i < after.length; i++) byColor[after[i].colors] = after[i];
  for (var j = 0; j < before.length; j++) {
    var b = before[j], a = byColor[b.colors];
    if (!a) return { ok: false, reason: 'piece ' + b.colors + ' vanished' };
    if (!samePos(b.pos, a.pos)) {
      return { ok: false, reason: 'piece ' + b.colors + ' moved ' + b.pos.join(',') + ' -> ' + a.pos.join(',') };
    }
    if (b.type === 'center') {
      if (!sameNormal(b.normal, a.normal)) return { ok: false, reason: 'centre ' + b.colors + ' sticker changed face' };
    } else if (b.rot.join(',') !== a.rot.join(',')) {
      return { ok: false, reason: 'piece ' + b.colors + ' changed orientation' };
    }
  }
  return { ok: true };
}

// Pure check: applying `moves` to a cube built from an LL key solves that LL
// target and leaves every non-U piece (identity, position, orientation) and
// every centre exactly where it was.
function verifyOllEntry(key, moves) {
  var cube = makeOriCube(key);
  var before = snapshotNonLL(cube);
  cube.applySequence(moves);
  if (oriKey(cube) !== '11110000') return { ok: false, reason: 'OLL target not reached' };
  var d = diffNonLL(before, cube);
  if (!d.ok) return d;
  return { ok: true };
}
function verifyPllEntry(key, moves) {
  var cube = makePllCube(key);
  var before = snapshotNonLL(cube);
  cube.applySequence(moves);
  if (oriKey(cube) !== '11110000') return { ok: false, reason: 'PLL orientation broken' };
  if (pllKey(cube) !== '01230123') return { ok: false, reason: 'PLL target not reached' };
  var d = diffNonLL(before, cube);
  if (!d.ok) return d;
  return { ok: true };
}

// OLL algorithms act on orientation only: they must solve the orientation for
// EVERY legal permutation pair of the last-layer pieces.  The 4 corners and
// the 4 edges each have 24 permutations; legality requires equal parity, so
// there are 12*12 + 12*12 = 288 legal (corner perm, edge perm) pairs.
// allLegalPermPairs() enumerates all 288 deterministically (no Math.random)
// and checkOriIndependence() verifies ALL of them by default
// (215 OLL algorithms x 288 pairs = 61,920 checks).
// deterministicPermPairs(seed, n) is kept as a reproducible sampling helper.
function mulberry32(seed) {
  var a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function parity(p) {
  var inv = 0;
  for (var a = 0; a < 4; a++) for (var b = a + 1; b < 4; b++) if (Number(p[a]) > Number(p[b])) inv++;
  return inv % 2;
}
function allPermutations4() {
  var out = [];
  (function gen(a, k) {
    if (k === 4) { out.push(a.slice()); return; }
    for (var i = k; i < 4; i++) {
      var t = a[k]; a[k] = a[i]; a[i] = t;
      gen(a, k + 1);
      t = a[k]; a[k] = a[i]; a[i] = t;
    }
  })([0, 1, 2, 3], 0);
  return out;
}
function allLegalPermPairs() {
  var perms = allPermutations4(), even = [], odd = [], out = [];
  for (var i = 0; i < perms.length; i++) (parity(perms[i]) === 0 ? even : odd).push(perms[i]);
  for (var a = 0; a < even.length; a++) for (var b = 0; b < even.length; b++) out.push({ cp: even[a].slice(), ep: even[b].slice() });
  for (var c = 0; c < odd.length; c++) for (var d = 0; d < odd.length; d++) out.push({ cp: odd[c].slice(), ep: odd[d].slice() });
  return out;
}

function deterministicPermPairs(seed, count) {
  var rnd = mulberry32(seed == null ? 0x5EED1234 : seed);
  var out = [], seen = {};
  while (out.length < (count == null ? 8 : count)) {
    var cp = [0, 1, 2, 3], ep = [0, 1, 2, 3];
    for (var i = 3; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = cp[i]; cp[i] = cp[j]; cp[j] = t; }
    for (var k = 3; k > 0; k--) { var m = Math.floor(rnd() * (k + 1)); var u = ep[k]; ep[k] = ep[m]; ep[m] = u; }
    if (parity(cp) !== parity(ep)) { var tmp = ep[0]; ep[0] = ep[1]; ep[1] = tmp; }
    var key = cp.join('') + ep.join('');
    if (seen[key]) continue;
    seen[key] = 1;
    out.push({ cp: cp, ep: ep });
  }
  return out;
}
function makeOriCubeWithPerm(oriKeyIn, cp, ep) {
  var ek = oriKeyIn.slice(0, 4), ck = oriKeyIn.slice(4);
  var cube = new CM();
  for (var i = 0; i < 4; i++) placeCorner(cube, C_SETS[Number(cp[i])], i, ck[i]);
  for (var j = 0; j < 4; j++) placeEdge(cube, E_SETS[Number(ep[j])], j, (ek[j] === '1') ? 0 : 1);
  return cube;
}
function checkOriIndependence(key, moves, pairs) {
  var list = pairs || allLegalPermPairs();
  for (var t = 0; t < list.length; t++) {
    var cube = makeOriCubeWithPerm(key, list[t].cp, list[t].ep);
    var before = snapshotNonLL(cube);
    cube.applySequence(moves);
    if (oriKey(cube) !== '11110000') return { ok: false, reason: 'orientation not solved for perm ' + list[t].cp.join('') + '/' + list[t].ep.join('') };
    var d = diffNonLL(before, cube);
    if (!d.ok) return d;
  }
  return { ok: true };
}

// Direct check on an arbitrary legal cube state: whatever pieces sit outside
// the U layer must stay exactly where they are (identity, position, orientation).
function verifyOnAnyState(stateCube, moves) {
  var before = [];
  var arr = stateCube.getCubies();
  for (var i = 0; i < arr.length; i++) {
    var cu = arr[i];
    if (cu.type !== 'center' && cu.pos[1] === 1) continue;
    before.push({
      colors: colorKey(cu), type: cu.type, pos: cu.pos.slice(),
      rot: cu.type === 'center' ? null : cu.rot.slice(),
      normal: cu.type === 'center' ? centerNormal(cu) : null
    });
  }
  var c = stateCube.clone();
  c.applySequence(moves);
  var after = c.getCubies(), byColor = {};
  for (var j = 0; j < after.length; j++) byColor[colorKey(after[j])] = after[j];
  for (var k = 0; k < before.length; k++) {
    var b = before[k], a = byColor[b.colors];
    if (!a) return { ok: false, reason: 'piece ' + b.colors + ' vanished' };
    if (!samePos(b.pos, a.pos)) return { ok: false, reason: 'piece ' + b.colors + ' moved' };
    if (b.type === 'center') {
      if (!sameNormal(b.normal, centerNormal(a))) return { ok: false, reason: 'centre ' + b.colors + ' sticker changed face' };
    } else if (b.rot.join(',') !== a.rot.join(',')) {
      return { ok: false, reason: 'piece ' + b.colors + ' rotated' };
    }
  }
  return { ok: true };
}

module.exports = {
  CM: CM,
  NN: NN, C_POS: C_POS, E_POS: E_POS, C_SETS: C_SETS, E_SETS: E_SETS,
  oriKey: oriKey, pllKey: pllKey,
  makeOriCube: makeOriCube, makePllCube: makePllCube,
  makeOriCubeWithPerm: makeOriCubeWithPerm,
  snapshotNonLL: snapshotNonLL, diffNonLL: diffNonLL,
  verifyOllEntry: verifyOllEntry, verifyPllEntry: verifyPllEntry,
  checkOriIndependence: checkOriIndependence,
  allLegalPermPairs: allLegalPermPairs,
  deterministicPermPairs: deterministicPermPairs,
  verifyOnAnyState: verifyOnAnyState,
  colorKey: colorKey, homePosOf: homePosOf, rotIsIdentity: rotIsIdentity
};
