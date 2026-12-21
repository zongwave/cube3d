(function (root) {
  'use strict';
  var CM = root.CubeModel;
  /* NODE_ONLY_START */
  if (!CM) {
    CM = require('./model.js').CubeModel;
    root.CubeModel = CM;
  }
  /* NODE_ONLY_END */
  if (!CM) throw new Error('CubeModel is required before CubeSolver');

  var FACE_NAMES = ['U', 'D', 'R', 'L', 'F', 'B'];
  var NORMALS = [[0,1,0],[0,-1,0],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1]];
  var DIR = { U:[0,1,0], D:[0,-1,0], R:[1,0,0], L:[-1,0,0], F:[0,0,1], B:[0,0,-1] };
  var U_EDGE_POS = [[0,1,1],[1,1,0],[0,1,-1],[-1,1,0]];
  var U_CORNER_POS = [[1,1,1],[-1,1,1],[-1,1,-1],[1,1,-1]];
  var U_CORNER_SIDES = [
    [[1,0,0],[0,0,1]],
    [[-1,0,0],[0,0,1]],
    [[-1,0,0],[0,0,-1]],
    [[1,0,0],[0,0,-1]]
  ];
  var U_CORNER_SETS = [['U','R','F'],['U','F','L'],['U','L','B'],['U','B','R']];
  var U_EDGE_SETS = [['U','F'],['U','R'],['U','B'],['U','L']];

  function cubieAt(cube, pos) {
    var arr = cube.getCubies();
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i].pos;
      if (p[0] === pos[0] && p[1] === pos[1] && p[2] === pos[2]) return arr[i];
    }
    return null;
  }
  function keyOfPos(p) { return p[0] + ',' + p[1] + ',' + p[2]; }
  function hasColors(cu, colors) {
    var got = cu.stickers.map(function (s) { return s.color; }).sort().join('');
    var want = colors.slice().sort().join('');
    return got === want;
  }
  function findByColors(cube, colors) { return cube.findCubieByColors(colors); }
  function colorSetKey(cu) {
    var a = [];
    for (var i = 0; i < cu.stickers.length; i++) a.push(cu.stickers[i].color);
    a.sort();
    return a.join('');
  }
  function permIndex(cu, sets, fallback) {
    var k = colorSetKey(cu);
    for (var i = 0; i < sets.length; i++) {
      var b = sets[i].slice().sort().join('');
      if (b === k) return i;
    }
    return fallback;
  }
  function crossSolved(c) {
    var targets = [
      [['D','F'], [0,-1,1]],
      [['D','R'], [1,-1,0]],
      [['D','B'], [0,-1,-1]],
      [['D','L'], [-1,-1,0]]
    ];
    for (var i = 0; i < targets.length; i++) {
      var cu = findByColors(c, targets[i][0]);
      if (!cu || keyOfPos(cu.pos) !== keyOfPos(targets[i][1])) return false;
      if (c.colorAt(cu, DIR.D) !== 'D') return false;
    }
    return true;
  }
  function firstLayerSolved(c) {
    var f = c.getFacelets();
    for (var r = 0; r < 3; r++) for (var q = 0; q < 3; q++) if (f.D[r][q] !== 'D') return false;
    var sides = ['F','R','B','L'];
    for (var i = 0; i < sides.length; i++) {
      var face = sides[i], center = f[face][1][1];
      for (var q2 = 0; q2 < 3; q2++) if (f[face][2][q2] !== center) return false;
    }
    return true;
  }
  function f2lSolved(c) {
    var f = c.getFacelets();
    for (var r = 0; r < 3; r++) for (var q = 0; q < 3; q++) if (f.D[r][q] !== 'D') return false;
    var sides = ['F','R','B','L'];
    for (var i = 0; i < sides.length; i++) {
      var face = sides[i], center = f[face][1][1];
      for (var rr = 1; rr < 3; rr++) for (var cc = 0; cc < 3; cc++) {
        if (f[face][rr][cc] !== center) return false;
      }
    }
    return true;
  }

  // ---- white cross lookup table ----
  var SLOTS = [];
  for (var sx = -1; sx <= 1; sx++) for (var sy = -1; sy <= 1; sy++) for (var sz = -1; sz <= 1; sz++) {
    var nonz = (sx !== 0 ? 1 : 0) + (sy !== 0 ? 1 : 0) + (sz !== 0 ? 1 : 0);
    if (nonz === 2) SLOTS.push([sx, sy, sz]);
  }
  var SLOT_INDEX = {};
  for (var si0 = 0; si0 < SLOTS.length; si0++) SLOT_INDEX[keyOfPos(SLOTS[si0])] = si0;
  var NORMAL_INDEX = {};
  for (var ni0 = 0; ni0 < NORMALS.length; ni0++) NORMAL_INDEX[keyOfPos(NORMALS[ni0])] = ni0;
  var ALL_MOVES = [];
  for (var fi = 0; fi < FACE_NAMES.length; fi++) {
    for (var ai = 1; ai <= 3; ai++) {
      ALL_MOVES.push(CM.parseMove(FACE_NAMES[fi] + (ai === 1 ? '' : (ai === 2 ? '2' : "'"))));
    }
  }
  function rotationFor(p) {
    var def = CM.moveDefs[p.face];
    var R = def.cw;
    if (p.amount === 2) R = CM.mul3(R, R);
    if (p.amount === 3) R = CM.mul3(R, CM.mul3(R, R));
    return R;
  }
  var MOVE_INFO = ALL_MOVES.map(function (p) {
    var def = CM.moveDefs[p.face];
    var inv = CM.invertMove(p.name);
    var invIdx = -1;
    for (var i = 0; i < ALL_MOVES.length; i++) if (ALL_MOVES[i].name === inv) { invIdx = i; break; }
    return {
      p: p, R: rotationFor(p), invIdx: invIdx,
      axis: def.axis === 'x' ? 0 : (def.axis === 'y' ? 1 : 2),
      layer: def.layer
    };
  });
  function applyCrossState(state, m) {
    var out = state.slice();
    for (var i = 0; i < 4; i++) {
      var e = state[i], slot = e & 15, normal = e >> 4;
      var pos = SLOTS[slot];
      if (pos[m.axis] !== m.layer) continue;
      var np = CM.mulVec(m.R, pos);
      var nn = CM.mulVec(m.R, NORMALS[normal]);
      out[i] = SLOT_INDEX[keyOfPos(np)] | (NORMAL_INDEX[keyOfPos(nn)] << 4);
    }
    return out;
  }
  function crossKey(state) {
    return state[0] | (state[1] << 7) | (state[2] << 14) | (state[3] << 21);
  }
  function crossStateOf(cube) {
    var st = [];
    var colors = [['D','F'],['D','R'],['D','B'],['D','L']];
    for (var i = 0; i < colors.length; i++) {
      var cu = findByColors(cube, colors[i]);
      var si = SLOT_INDEX[keyOfPos(cu.pos)];
      var white = null;
      for (var j = 0; j < cu.stickers.length; j++) if (cu.stickers[j].color === 'D') white = cu.stickers[j];
      var n = CM.mulVec(cu.rot, white.local);
      st.push(si | (NORMAL_INDEX[keyOfPos(n)] << 4));
    }
    return st;
  }
  // Same BFS over the 190,080 white-cross states.  A perfect rank over
  // (ordered 4 slots, 4 orientation bits) gives a direct-address visited
  // table, which keeps the one-time build fast.
  function buildCrossTable() {
    var trans = new Uint8Array(MOVE_INFO.length * 96);
    for (var mi = 0; mi < MOVE_INFO.length; mi++) {
      var info = MOVE_INFO[mi];
      var base = mi * 96;
      for (var s = 0; s < 12; s++) {
        for (var o = 0; o < 6; o++) {
          var v = s | (o << 4);
          var pos = SLOTS[s];
          if (pos[info.axis] === info.layer) {
            var np = CM.mulVec(info.R, pos);
            var nn = CM.mulVec(info.R, NORMALS[o]);
            v = SLOT_INDEX[keyOfPos(np)] | (NORMAL_INDEX[keyOfPos(nn)] << 4);
          }
          trans[base + (s | (o << 4))] = v;
        }
      }
    }
    var obit = new Int8Array(96).fill(-1);
    for (var si = 0; si < 12; si++) {
      var sp = SLOTS[si];
      var ns = [];
      for (var a = 0; a < 3; a++) {
        if (sp[a] !== 0) {
          var un = [0, 0, 0];
          un[a] = sp[a];
          ns.push(NORMAL_INDEX[keyOfPos(un)]);
        }
      }
      ns.sort(function (x, y) { return x - y; });
      obit[si | (ns[0] << 4)] = 0;
      obit[si | (ns[1] << 4)] = 1;
    }
    var pop = new Uint8Array(4096);
    for (var pi = 1; pi < 4096; pi++) pop[pi] = pop[pi >> 1] + (pi & 1);
    var low = new Uint16Array(12);
    for (var li = 0; li < 12; li++) low[li] = (1 << li) - 1;
    function indexOfKey(k) {
      var v0 = k & 127, v1 = (k >> 7) & 127, v2 = (k >> 14) & 127, v3 = (k >> 21) & 127;
      var s0 = v0 & 15, s1 = v1 & 15, s2 = v2 & 15, s3 = v3 & 15;
      var used = 1 << s0;
      var r = s0 * 990;
      r += (s1 - pop[used & low[s1]]) * 90;
      used |= 1 << s1;
      r += (s2 - pop[used & low[s2]]) * 9;
      used |= 1 << s2;
      r += s3 - pop[used & low[s3]];
      return r * 16 + (obit[v0] | (obit[v1] << 1) | (obit[v2] << 2) | (obit[v3] << 3));
    }
    var visited = new Uint8Array(190080);
    var dist = new Uint8Array(190080);
    dist.fill(255);
    var parent = new Int32Array(190080);
    var moveIdx = new Uint8Array(190080);
    var queue = new Int32Array(190080 + 8);
    var qIndex = new Int32Array(190080 + 8);
    var targets = [[0,-1,1],[1,-1,0],[0,-1,-1],[-1,-1,0]];
    var start = 0;
    for (var ti = 0; ti < 4; ti++) {
      start |= (SLOT_INDEX[keyOfPos(targets[ti])] | (1 << 4)) << (7 * ti);
    }
    var count = 1;
    var startIdx = indexOfKey(start);
    queue[0] = start;
    qIndex[0] = startIdx;
    parent[startIdx] = -1;
    moveIdx[startIdx] = 255;
    visited[startIdx] = 1;
    dist[startIdx] = 0;
    for (var head = 0; head < count; head++) {
      var k = queue[head];
      var curIdx = qIndex[head];
      var a0 = k & 127, a1 = (k >> 7) & 127, a2 = (k >> 14) & 127, a3 = (k >> 21) & 127;
      for (var m = 0; m < MOVE_INFO.length; m++) {
        var tb = m * 96;
        var n0 = trans[tb + a0], n1 = trans[tb + a1], n2 = trans[tb + a2], n3 = trans[tb + a3];
        var b0 = n0 & 15, b1 = n1 & 15, b2 = n2 & 15, b3 = n3 & 15;
        var used2 = 1 << b0;
        var rr = b0 * 990;
        rr += (b1 - pop[used2 & low[b1]]) * 90;
        used2 |= 1 << b1;
        rr += (b2 - pop[used2 & low[b2]]) * 9;
        used2 |= 1 << b2;
        rr += b3 - pop[used2 & low[b3]];
        var ni = rr * 16 + (obit[n0] | (obit[n1] << 1) | (obit[n2] << 2) | (obit[n3] << 3));
        if (!visited[ni]) {
          visited[ni] = 1;
          dist[ni] = dist[curIdx] + 1;
          queue[count] = n0 | (n1 << 7) | (n2 << 14) | (n3 << 21);
          qIndex[count] = ni;
          parent[ni] = curIdx;
          moveIdx[ni] = m;
          count++;
        }
      }
    }
    var map = {
      size: count,
      get: function (key) {
        var idx = indexOfKey(key);
        return visited[idx] ? idx : undefined;
      }
    };
    return { map: map, parent: parent, moveIdx: moveIdx, dist: dist, count: count };
  }
  var CROSS_TABLE = null;
  function ensureCrossTable() {
    if (!CROSS_TABLE) CROSS_TABLE = buildCrossTable();
    return CROSS_TABLE;
  }
  function solveCross(cube) {
    var tbl = ensureCrossTable();
    var idx = tbl.map.get(crossKey(crossStateOf(cube)));
    if (idx === undefined) return null;
    var out = [];
    while (tbl.parent[idx] !== -1) {
      out.push(CM.invertMove(ALL_MOVES[tbl.moveIdx[idx]].name));
      idx = tbl.parent[idx];
    }
    return out;
  }

  // Enumerate cross solutions up to `extra` moves longer than optimal.
  // The distance field is exact, so this is still a real cross solve (no
  // heuristic claims); the caller only uses it to look for a better first
  // F2L pair / XCross-like setup.
  function crossCandidates(cube, extra, limit) {
    var tbl = ensureCrossTable();
    var startState = crossStateOf(cube);
    var startIdx = tbl.map.get(crossKey(startState));
    if (startIdx === undefined) return [];
    var solvedIdx = tbl.map.get(crossKey(crossStateOf(new CM())));
    if (solvedIdx === undefined) return [];
    var opt = tbl.dist[startIdx];
    if (opt === 255) return [];
    extra = Math.max(0, extra | 0);
    limit = Math.max(1, limit | 0);
    var maxDepth = opt + extra;
    var out = [], path = [];

    function dfs(state, idx, depth, lastFace, target) {
      if (out.length >= limit) return;
      if (idx === solvedIdx) {
        if (depth === target) out.push(path.slice());
        return;
      }
      if (depth >= target) return;
      if (tbl.dist[idx] > target - depth) return;
      for (var mi = 0; mi < MOVE_INFO.length; mi++) {
        var info = MOVE_INFO[mi];
        var f = FACE_NAMES.indexOf(info.p.face);
        if (f === lastFace) continue;
        if (lastFace >= 3 && f === lastFace - 3) continue;
        var ns = applyCrossState(state, info);
        var ni = tbl.map.get(crossKey(ns));
        if (ni === undefined || tbl.dist[ni] > target - depth - 1) continue;
        path.push(mi);
        dfs(ns, ni, depth + 1, f, target);
        path.pop();
        if (out.length >= limit) return;
      }
    }

    for (var target = opt; target <= maxDepth && out.length < limit; target++) {
      dfs(startState, startIdx, 0, -1, target);
    }
    out.sort(function (a, b) { return a.length - b.length; });
    return out.map(function (seq) {
      return seq.map(function (mi) { return ALL_MOVES[mi].name; });
    });
  }

  // ---- first layer corners ----
  var CORNERS = [
    { name:'DFR', colors:['D','R','F'], pos:[1,-1,1], up:[1,1,1], A:'R', B:'F', eject:["R","U'","R'"],
      algs:{ U:["R U2 R' U' R U R'","F' U2 F U F' U' F"], R:["R U R'"], F:["F' U' F"] } },
    { name:'DFL', colors:['D','F','L'], pos:[-1,-1,1], up:[-1,1,1], A:'L', B:'F', eject:["L'","U","L"],
      algs:{ U:["L' U2 L U L' U' L","F U2 F' U' F U F'"], L:["L' U' L"], F:["F U F'"] } },
    { name:'DBL', colors:['D','L','B'], pos:[-1,-1,-1], up:[-1,1,-1], A:'L', B:'B', eject:["L","U'","L'"],
      algs:{ U:["L U2 L' U' L U L'","B' U2 B U B' U' B"], L:["L U L'"], B:["B' U' B"] } },
    { name:'DBR', colors:['D','B','R'], pos:[1,-1,-1], up:[1,1,-1], A:'R', B:'B', eject:["R'","U","R"],
      algs:{ U:["R' U2 R U R' U' R","B U2 B' U' B U B'"], R:["R' U' R"], B:["B U B'"] } }
  ];
  function cornerSolved(c, t) {
    var cu = findByColors(c, t.colors);
    return !!cu && keyOfPos(cu.pos) === keyOfPos(t.pos) && c.colorAt(cu, DIR.D) === 'D';
  }
  function cornersKeep(c, idx) {
    if (!crossSolved(c)) return false;
    for (var i = 0; i < idx; i++) if (!cornerSolved(c, CORNERS[i])) return false;
    return true;
  }
  function applyAndRecord(cube, seq, stage, formula, steps) {
    cube.applySequence(seq);
    var moves = CM.parseSequence(seq);
    for (var i = 0; i < moves.length; i++) steps.push({ move: moves[i], stage: stage, formula: formula });
    return moves;
  }
  function solveCorners(cube, steps) {
    for (var idx = 0; idx < CORNERS.length; idx++) {
      var t = CORNERS[idx];
      if (cornerSolved(cube, t)) continue;
      var cu = findByColors(cube, t.colors);
      if (!cu) return false;
      if (cu.pos[1] === -1) {
        var slot = null;
        for (var i = 0; i < CORNERS.length; i++) {
          if (CORNERS[i].pos[0] === cu.pos[0] && CORNERS[i].pos[2] === cu.pos[2]) slot = CORNERS[i];
        }
        if (!slot) return false;
        var test = cube.clone();
        test.applySequence(slot.eject);
        if (!cornersKeep(test, idx)) return false;
        applyAndRecord(cube, slot.eject, '第一层角', '角块取出：' + CM.parseSequence(slot.eject).join(' '), steps);
        cu = findByColors(cube, t.colors);
      }
      if (cu.pos[1] !== 1) return false;
      var prefixes = ['', 'U', 'U2', "U'"];
      var aligned = false;
      for (var pi = 0; pi < prefixes.length; pi++) {
        var d = cube.clone();
        if (prefixes[pi]) d.applySequence(prefixes[pi]);
        var y = findByColors(d, t.colors);
        if (y && keyOfPos(y.pos) === keyOfPos(t.up)) {
          if (prefixes[pi]) applyAndRecord(cube, prefixes[pi], '第一层角', 'U 层调整', steps);
          aligned = true;
          break;
        }
      }
      if (!aligned) return false;
      cu = findByColors(cube, t.colors);
      var orient = null;
      if (cube.colorAt(cu, DIR.U) === 'D') orient = 'U';
      else if (cube.colorAt(cu, DIR[t.A]) === 'D') orient = t.A;
      else if (cube.colorAt(cu, DIR[t.B]) === 'D') orient = t.B;
      if (!orient) return false;
      var algList = t.algs[orient];
      var done = false;
      for (var ai = 0; ai < algList.length; ai++) {
        var alg = algList[ai];
        var trial = cube.clone();
        trial.applySequence(alg);
        if (cornerSolved(trial, t) && cornersKeep(trial, idx)) {
          applyAndRecord(cube, alg, '第一层角', '角块插入：' + alg, steps);
          done = true;
          break;
        }
      }
      if (!done) return false;
    }
    return firstLayerSolved(cube);
  }

  // ---- second layer edges ----
  var MIDS = [
    { name:'FR', colors:['F','R'], pos:[1,0,1], A:'R', B:'F', algs:[
      "U R U' R' U' F' U F", "U' F' U F U R U' R'", "U R U R' U' F' U' F",
      "U' F' U' F U R U R'", "R U' R' U' F' U F", "F' U F U R U' R'"] },
    { name:'FL', colors:['F','L'], pos:[-1,0,1], A:'L', B:'F', algs:[
      "U' L' U L U F U' F'", "U F U' F' U' L' U L", "U' L' U' L U F U F'",
      "U F U F' U' L' U' L", "L' U L U F U' F'", "F U' F' U' L' U L"] },
    { name:'BL', colors:['B','L'], pos:[-1,0,-1], A:'L', B:'B', algs:[
      "U L U' L' U' B' U B", "U' B' U B U L U' L'", "U L U L' U' B' U' B",
      "U' B' U' B U L U L'", "L U' L' U' B' U B", "B' U B U L U' L'"] },
    { name:'BR', colors:['B','R'], pos:[1,0,-1], A:'R', B:'B', algs:[
      "U' R' U R U B U' B'", "U B U' B' U' R' U R", "U' R' U' R U B U B'",
      "U B U B' U' R' U' R", "R' U R U B U' B'", "B U' B' U' R' U R"] }
  ];
  function midSolved(c, t) {
    var cu = findByColors(c, t.colors);
    if (!cu || keyOfPos(cu.pos) !== keyOfPos(t.pos)) return false;
    return c.colorAt(cu, DIR[t.A]) === t.A && c.colorAt(cu, DIR[t.B]) === t.B;
  }
  function midsKeep(c, idx) {
    if (!firstLayerSolved(c)) return false;
    for (var i = 0; i < idx; i++) if (!midSolved(c, MIDS[i])) return false;
    return true;
  }
  function solveMids(cube, steps) {
    for (var idx = 0; idx < MIDS.length; idx++) {
      var t = MIDS[idx];
      if (midSolved(cube, t)) continue;
      var cu = findByColors(cube, t.colors);
      if (!cu) return false;
      if (cu.pos[1] === 0) {
        var slot = null;
        for (var i = 0; i < MIDS.length; i++) {
          if (MIDS[i].pos[0] === cu.pos[0] && MIDS[i].pos[2] === cu.pos[2]) slot = MIDS[i];
        }
        if (!slot) return false;
        var ejected = false;
        for (var ei = 0; ei < slot.algs.length; ei++) {
          var et = cube.clone();
          et.applySequence(slot.algs[ei]);
          var eu = findByColors(et, t.colors);
          if (eu && eu.pos[1] === 1 && midsKeep(et, idx)) {
            applyAndRecord(cube, slot.algs[ei], '中棱(F2L)', '中棱取出：' + slot.algs[ei], steps);
            ejected = true;
            break;
          }
        }
        if (!ejected) return false;
        cu = findByColors(cube, t.colors);
      }
      if (cu.pos[1] !== 1) return false;
      var best = null;
      var prefixes = ['', 'U', 'U2', "U'"];
      for (var pi = 0; pi < prefixes.length; pi++) {
        for (var ai = 0; ai < t.algs.length; ai++) {
          var dt = cube.clone();
          if (prefixes[pi]) dt.applySequence(prefixes[pi]);
          dt.applySequence(t.algs[ai]);
          if (midSolved(dt, t) && midsKeep(dt, idx)) {
            var len = (prefixes[pi] ? 1 : 0) + CM.parseSequence(t.algs[ai]).length;
            if (!best || len < best.len) best = { pre: prefixes[pi], alg: t.algs[ai], len: len };
          }
        }
      }
      if (!best) return false;
      if (best.pre) applyAndRecord(cube, best.pre, '中棱(F2L)', 'U 层调整', steps);
      applyAndRecord(cube, best.alg, '中棱(F2L)', '中棱插入：' + best.alg, steps);
    }
    return f2lSolved(cube);
  }

  // ---- last layer ----
  function topEdgeKey(c) {
    var out = '';
    for (var i = 0; i < U_EDGE_POS.length; i++) {
      var cu = cubieAt(c, U_EDGE_POS[i]);
      out += (cu && c.colorAt(cu, DIR.U) === 'U') ? '1' : '0';
    }
    return out;
  }
  function topCornerKey(c) {
    var out = '';
    for (var i = 0; i < U_CORNER_POS.length; i++) {
      var cu = cubieAt(c, U_CORNER_POS[i]);
      if (!cu) return '????';
      if (c.colorAt(cu, DIR.U) === 'U') out += '0';
      else if (c.colorAt(cu, U_CORNER_SIDES[i][0]) === 'U') out += '1';
      else if (c.colorAt(cu, U_CORNER_SIDES[i][1]) === 'U') out += '2';
      else out += '?';
    }
    return out;
  }
  function pllKey(c) {
    var cp = '', ep = '';
    for (var i = 0; i < U_CORNER_POS.length; i++) {
      var cu = cubieAt(c, U_CORNER_POS[i]);
      if (!cu) return '????|????';
      cp += permIndex(cu, U_CORNER_SETS, '?');
    }
    for (var j = 0; j < U_EDGE_POS.length; j++) {
      var ce = cubieAt(c, U_EDGE_POS[j]);
      if (!ce) return '????|????';
      ep += permIndex(ce, U_EDGE_SETS, '?');
    }
    return cp + '|' + ep;
  }
  var CROSS_MACROS = [
    { name:'U 层调整', moves:["U"] },
    { name:'U 层调整', moves:["U'"] },
    { name:'U 层调整', moves:["U2"] },
    { name:"顶面十字公式 F R U R' U' F'", moves:["F","R","U","R'","U'","F'"] },
    { name:"顶面十字逆公式 F U R U' R' F'", moves:["F","U","R","U'","R'","F'"] }
  ];
  var OLL_MACROS = [
    { name:'U 层调整', moves:["U"] },
    { name:'U 层调整', moves:["U'"] },
    { name:'U 层调整', moves:["U2"] },
    { name:"Sune R U R' U R U2 R'", moves:["R","U","R'","U","R","U2","R'"] },
    { name:"Antisune R U2 R' U' R U' R'", moves:["R","U2","R'","U'","R","U'","R'"] },
    { name:"左 Sune L' U' L U' L' U2 L", moves:["L'","U'","L","U'","L'","U2","L"] },
    { name:"左 Antisune L U2 L' U L U' L'", moves:["L","U2","L'","U","L","U'","L'"] }
  ];
  var PLL_MACROS = [
    { name:'U 层调整', moves:["U"] },
    { name:'U 层调整', moves:["U'"] },
    { name:'U 层调整', moves:["U2"] },
    { name:"T 交换 R U R' U' R' F R2 U' R' U' R U R' F'", moves:["R","U","R'","U'","R'","F","R2","U'","R'","U'","R","U","R'","F'"] },
    { name:"U 棱三循环(顺) R U' R U R U R U' R' U' R2", moves:["R","U'","R","U","R","U","R","U'","R'","U'","R2"] },
    { name:"U 棱三循环(逆) R2 U R U R' U' R' U' R' U R'", moves:["R2","U","R","U","R'","U'","R'","U'","R'","U","R'"] },
    { name:"角三循环 U R U' L' U R' U' L", moves:["U","R","U'","L'","U","R'","U'","L"] }
  ];
  var MACRO_CACHE = { cross:new Map(), oll:new Map(), pll:new Map() };
  function searchMacros(start, keyFn, goalKey, macros, cache, maxNodes, checkFn) {
    var startKey = keyFn(start);
    if (cache.has(startKey)) return cache.get(startKey).slice();
    var nodes = [{ cube:start, key:startKey, cost:0, parent:-1, action:-1 }];
    var best = new Map();
    best.set(startKey, 0);
    var open = [0];
    var goal = -1;
    while (open.length && nodes.length < maxNodes) {
      var oi = 0;
      for (var i = 1; i < open.length; i++) if (nodes[open[i]].cost < nodes[open[oi]].cost) oi = i;
      var ni = open.splice(oi, 1)[0];
      var node = nodes[ni];
      if (node.key === goalKey) { goal = ni; break; }
      if (best.get(node.key) !== node.cost) continue;
      for (var ai = 0; ai < macros.length; ai++) {
        var d = node.cube.clone();
        d.applySequence(macros[ai].moves);
        if (!checkFn(d)) continue;
        var k = keyFn(d);
        if (k.indexOf('?') >= 0) continue;
        var nc = node.cost + macros[ai].moves.length;
        if (!best.has(k) || nc < best.get(k)) {
          best.set(k, nc);
          var idx = nodes.length;
          nodes.push({ cube:d, key:k, cost:nc, parent:ni, action:ai });
          open.push(idx);
        }
      }
    }
    if (goal < 0) return null;
    var acts = [];
    var x = goal;
    while (nodes[x].parent !== -1) {
      acts.push(nodes[x].action);
      x = nodes[x].parent;
    }
    acts.reverse();
    cache.set(startKey, acts);
    return acts.slice();
  }
  function applyMacroPath(cube, acts, macros, stage, steps) {
    for (var i = 0; i < acts.length; i++) {
      var m = macros[acts[i]];
      applyAndRecord(cube, m.moves, stage, m.name, steps);
    }
  }
  function solveLastLayer(cube, steps) {
    var acts = searchMacros(cube, topEdgeKey, '1111', CROSS_MACROS, MACRO_CACHE.cross, 2000,
      function (d) { return f2lSolved(d); });
    if (acts === null) return false;
    applyMacroPath(cube, acts, CROSS_MACROS, '顶面十字', steps);
    if (topEdgeKey(cube) !== '1111') return false;

    acts = searchMacros(cube, topCornerKey, '0000', OLL_MACROS, MACRO_CACHE.oll, 4000,
      function (d) { return f2lSolved(d) && topEdgeKey(d) === '1111'; });
    if (acts === null) return false;
    applyMacroPath(cube, acts, OLL_MACROS, '顶面朝向(OLL)', steps);
    if (topCornerKey(cube) !== '0000' || topEdgeKey(cube) !== '1111') return false;

    acts = searchMacros(cube, pllKey, '0123|0123', PLL_MACROS, MACRO_CACHE.pll, 5000,
      function (d) { return f2lSolved(d) && topEdgeKey(d) === '1111' && topCornerKey(d) === '0000'; });
    if (acts === null) return false;
    applyMacroPath(cube, acts, PLL_MACROS, '顶层排列(PLL)', steps);
    return cube.isSolved();
  }

  function groupStages(steps) {
    var stages = [];
    for (var i = 0; i < steps.length; i++) {
      var s = steps[i];
      var last = stages.length ? stages[stages.length - 1] : null;
      if (!last || last.name !== s.stage) {
        last = { name:s.stage, moves:[], steps:[] };
        stages.push(last);
      }
      last.moves.push(s.move);
      last.steps.push(s);
    }
    return stages;
  }

  function simplifySteps(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var cur = list[i];
      var cp = CM.parseMove(cur.move);
      if (out.length) {
        var prev = out[out.length - 1];
        var pp = CM.parseMove(prev.move);
        if (pp.face === cp.face) {
          var amount = (pp.amount + cp.amount) % 4;
          if (amount === 0) {
            out.pop();
            continue;
          }
          out[out.length - 1] = {
            move: pp.face + (amount === 1 ? '' : (amount === 2 ? '2' : "'")),
            stage: prev.stage,
            formula: prev.formula
          };
          continue;
        }
      }
      out.push({ move: cp.name, stage: cur.stage, formula: cur.formula });
    }
    return out;
  }

  function simplifyAndGroup(steps) {
    var stages = groupStages(steps);
    var flat = [];
    for (var i = 0; i < stages.length; i++) {
      var simple = simplifySteps(stages[i].steps);
      stages[i].steps = simple;
      stages[i].moves = simple.map(function (s) { return s.move; });
      for (var j = 0; j < simple.length; j++) flat.push(simple[j]);
    }
    return { stages: stages, steps: flat };
  }

  function fail(reason, stage) {
    return { ok:false, reason:reason, stage:stage || '', moves:[], steps:[], stages:[] };
  }

  function solveCanonical(cubeState) {
    var cube;
    try {
      if (cubeState && typeof cubeState.toState === 'function' && typeof cubeState.clone === 'function') {
        cube = cubeState.clone();
      } else if (typeof cubeState === 'string') {
        cube = new CM();
        cube.applySequence(cubeState);
      } else if (cubeState && Array.isArray(cubeState.cubies)) {
        cube = CM.fromState(cubeState);
      } else {
        return fail('无法识别的魔方状态输入');
      }
    } catch (e) {
      return fail('状态载入失败：' + (e && e.message ? e.message : e));
    }

    if (cube.isSolved()) {
      return { ok:true, moves:[], steps:[], stages:[], solvedAlready:true };
    }
    var original = cube.clone();

    var steps = [];
    var crossMoves = solveCross(cube);
    if (!crossMoves) return fail('白十字状态不在可达表中', '十字(白)');
    applyAndRecord(cube, crossMoves, '十字(白)', '白十字基础插入', steps);
    if (!crossSolved(cube)) return fail('白十字未完成', '十字(白)');

    if (!solveCorners(cube, steps)) return fail('第一层角块插入失败', '第一层角');
    if (!firstLayerSolved(cube)) return fail('第一层未完成', '第一层角');

    if (!solveMids(cube, steps)) return fail('中层棱块插入失败', '中棱(F2L)');
    if (!f2lSolved(cube)) return fail('前两层未完成', '中棱(F2L)');

    if (!solveLastLayer(cube, steps)) return fail('顶层搜索未找到解', '顶层排列(PLL)');
    if (!cube.isSolved()) return fail('求解完成后状态仍未复原', '顶层排列(PLL)');

    var simplified = simplifyAndGroup(steps);
    var check = original.clone();
    check.applySequence(simplified.steps.map(function (s) { return s.move; }));
    if (!check.isSolved()) {
      simplified = { steps: steps, stages: groupStages(steps) };
    }
    return {
      ok:true,
      moves: simplified.steps.map(function (s) { return s.move; }),
      steps: simplified.steps,
      stages: simplified.stages,
      solvedAlready:false
    };
  }

  // LBL works in the classic white-bottom frame.  Public input/output uses
  // the WCA white-top/green-front frame, so rotate by 180 deg around z on the
  // way in and rewrite U<->D, R<->L on the way out.  F/B and amounts stay put.
  function userFormula(text) {
    return String(text || '').replace(/(^|[^A-Za-z0-9'])([UDLRFB])(2|')?(?![A-Za-z0-9'])/g,
      function (all, pre, face, suffix) {
        return pre + CM.rotateMoveName(face + (suffix || ''), CM.ROT_Z_180);
      });
  }
  function mapResultToUser(res, external) {
    if (!res.ok || res.solvedAlready) return res;
    var steps = res.steps.map(function (st) {
      return {
        move: CM.rotateMoveName(st.move, CM.ROT_Z_180),
        stage: st.stage,
        formula: userFormula(st.formula)
      };
    });
    var moves = steps.map(function (st) { return st.move; });
    var check = external.clone();
    check.applySequence(moves);
    if (!check.isSolved()) return fail('朝向映射后的解法未复原', '顶层排列(PLL)');
    return {
      ok: true,
      moves: moves,
      steps: steps,
      stages: groupStages(steps),
      solvedAlready: false
    };
  }

  function solve(cubeState) {
    var external;
    try {
      if (cubeState && typeof cubeState.toState === 'function' && typeof cubeState.clone === 'function') {
        external = cubeState.clone();
      } else if (typeof cubeState === 'string') {
        external = new CM();
        external.applySequence(cubeState);
      } else if (cubeState && Array.isArray(cubeState.cubies)) {
        external = CM.fromState(cubeState);
      } else {
        return fail('无法识别的魔方状态输入');
      }
    } catch (e) {
      return fail('状态载入失败：' + (e && e.message ? e.message : e));
    }
    if (external.isSolved()) {
      return { ok:true, moves:[], steps:[], stages:[], solvedAlready:true };
    }
    var internal = external.reorient(CM.ROT_Z_180);
    var res = solveCanonical(internal);
    return mapResultToUser(res, external);
  }

  var CubeSolver = {
    solve: solve,
    isSolved: function (cubeState) {
      try {
        var c = cubeState && typeof cubeState.clone === 'function' ? cubeState : CM.fromState(cubeState);
        return c.isSolved();
      } catch (e) { return false; }
    },
    _crossTableStates: 190080,
    _solveCross: solveCross, // exported for CFOP; the BFS table is built lazily on first use
    _crossCandidates: crossCandidates,
    _clearCaches: function () { MACRO_CACHE.cross.clear(); MACRO_CACHE.oll.clear(); MACRO_CACHE.pll.clear(); }
  };

  root.CubeSolver = CubeSolver;
  /* NODE_ONLY_START */
  if (typeof module !== 'undefined') module.exports = { CubeSolver: CubeSolver };
  /* NODE_ONLY_END */
})(typeof globalThis !== 'undefined' ? globalThis : this);
