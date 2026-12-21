/*!
 * scramble.js - WCA-style "Random State" scrambles for the 3x3x3 cube (rule 4b3).
 *
 * The legacy CubeModel#scramble() is Random Moves: it draws 20..25 random face
 * turns.  That is *not* uniform over cube states.  This module implements the
 * WCA flavour instead: draw one state uniformly from the 4.3e19 legal states
 * (corner/edge permutation + orientation with matching parity), then produce a
 * turning sequence that reaches it from solved.
 *
 * The sequence comes from a Kociemba two-phase solver:
 *   phase 1: corner orientation (2187) / edge orientation (2048) / UD-slice (495)
 *   phase 2: corner perm (40320) / UD-edge perm (40320) / slice perm (24)
 * IDA* with pruning tables, lazily built once and cached in typed arrays.
 *
 * All move/orientation tables are *derived from CubeModel itself* (apply the
 * move to a real CubeModel and read the cubies back), so the solver, the model
 * and the renderer can never disagree about a convention.
 *
 * Usage (browser: load model.js first, then this file):
 *   RandomState.scramble()              -> { moves: ['R','U',...], state, length }
 *   RandomState.scramble({ rng })       -> deterministic with a seeded rng
 *   RandomState.randomState()           -> a state CubeModel.fromState() accepts
 */
(function (root) {
  'use strict';

  var CubeModel = root && root.CubeModel;
  /* NODE_ONLY_START */
  if (!CubeModel && typeof require === 'function') {
    CubeModel = require('./model.js').CubeModel;
    root.CubeModel = CubeModel;
  }
  /* NODE_ONLY_END */
  if (!CubeModel) throw new Error('scramble.js: CubeModel not found (load model.js first)');

  /* ------------------------------------------------------------------ *
   * Piece tables.  Order follows the usual Kociemba numbering.
   * ------------------------------------------------------------------ */
  var CORNER_POS = [
    [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],
    [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1]
  ];
  var CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
  var EDGE_POS = [
    [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],
    [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],
    [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1]
  ];
  var EDGE_NAMES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
  var FACE_LETTERS = ['U', 'R', 'F', 'D', 'L', 'B'];

  var MOVE_NAMES = [];
  for (var mf = 0; mf < 6; mf++) {
    MOVE_NAMES.push(FACE_LETTERS[mf], FACE_LETTERS[mf] + '2', FACE_LETTERS[mf] + "'");
  }
  // Faces U/U2/U' D/D2/D' R2 F2 L2 B2 keep the cube inside the phase-2 subgroup.
  var P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];

  var UD_COLOR = { U: true, D: true };
  var FB_COLOR = { F: true, B: true };

  var P1_MAX = 12;   // max phase-1 length (the whole group is <= 12)
  var P2_MAX = 18;   // max phase-2 length
  var DEFAULT_MAX = 24;
  var DEFAULT_NODE_LIMIT = 2500000;

  /* ------------------------------------------------------------------ *
   * Small vector / matrix helpers (integer only).
   * ------------------------------------------------------------------ */
  function eq(a, b) { return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]; }
  function neg(a) { return [-a[0], -a[1], -a[2]]; }
  function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function mulVec(m, v) {
    return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
      m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
      m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  }
  // R = T * L^T  =>  R * L[i] === T[i].  Both frames are right handed triples.
  function matFromFrames(L, T) {
    var out = new Array(9);
    for (var r = 0; r < 3; r++) {
      for (var c = 0; c < 3; c++) {
        out[r * 3 + c] = T[0][r] * L[0][c] + T[1][r] * L[1][c] + T[2][r] * L[2][c];
      }
    }
    return out;
  }

  // Canonical right handed frame of a *corner slot*: [U/D normal, side1, side2]
  // with u x s1 = s2.  Orientation o means "the U/D sticker sits on face o".
  function cornerFrame(pos) {
    var u = [0, pos[1], 0];
    var a = [pos[0], 0, 0];
    var b = [0, 0, pos[2]];
    if (eq(cross(a, b), u)) return [u, a, b];
    return [u, b, a];
  }
  // Frame of an *edge slot*: [primary, secondary, primary x secondary].
  //   U/D edge : primary = U/D normal   -> o = 0 when U/D sticker is on U/D
  //   middle   : primary = F/B normal   -> o = 0 when F/B sticker is on F/B
  function edgeFrame(pos) {
    if (pos[1] !== 0) {
      var u = [0, pos[1], 0];
      var s = pos[0] !== 0 ? [pos[0], 0, 0] : [0, 0, pos[2]];
      return [u, s, cross(u, s)];
    }
    var pz = [0, 0, pos[2]];
    var px = [pos[0], 0, 0];
    return [pz, px, cross(pz, px)];
  }

  /* ------------------------------------------------------------------ *
   * Read the solved cube once: piece stickers + canonical local frames.
   * ------------------------------------------------------------------ */
  function cubieAt(cube, pos) {
    var cs = cube.cubies;
    for (var i = 0; i < cs.length; i++) if (eq(cs[i].pos, pos)) return cs[i];
    return null;
  }
  function colorKey(cu) {
    return cu.stickers.map(function (s) { return s.color; }).sort().join('|');
  }
  function stickerOf(cu, test) {
    for (var i = 0; i < cu.stickers.length; i++) if (test(cu.stickers[i].color)) return cu.stickers[i];
    return null;
  }
  function worldNormal(cu, st) { return mulVec(cu.rot, st.local); }

  var HOME = (function () {
    var cube = new CubeModel();
    var corners = [], edges = [];
    var i, j;
    for (i = 0; i < 8; i++) {
      var cu = cubieAt(cube, CORNER_POS[i]);
      var stickers = cu.stickers.map(function (s) { return { local: s.local.slice(), color: s.color }; });
      var ud = stickerOf(cu, function (c) { return UD_COLOR[c] === true; });
      if (!ud) throw new Error('scramble.js: corner without U/D sticker');
      var lu = ud.local.slice();
      var rest = stickers.filter(function (s) { return s.color !== ud.color; });
      var la = rest[0].local.slice();
      var lb = rest[1].local.slice();
      if (!eq(cross(lu, la), lb)) { var tmp = la; la = lb; lb = tmp; }
      corners.push({ stickers: stickers, frame: [lu, la, lb], key: colorKey(cu) });
    }
    for (j = 0; j < 12; j++) {
      var ce = cubieAt(cube, EDGE_POS[j]);
      var st = ce.stickers.map(function (s) { return { local: s.local.slice(), color: s.color }; });
      var isUd = EDGE_POS[j][1] !== 0;
      var prim = stickerOf(ce, isUd
        ? function (c) { return UD_COLOR[c] === true; }
        : function (c) { return FB_COLOR[c] === true; });
      if (!prim) throw new Error('scramble.js: edge without primary sticker');
      var p = prim.local.slice();
      var q = st.filter(function (s) { return s.color !== prim.color; })[0].local.slice();
      var third = cross(p, q);
      if (!eq(cross(p, q), third)) throw new Error('scramble.js: bad edge frame');
      edges.push({ stickers: st, frame: [p, q, third], key: colorKey(ce) });
    }
    var centers = [];
    for (i = 0; i < cube.cubies.length; i++) {
      var cc = cube.cubies[i];
      if (cc.type !== 'center') continue;
      centers.push({ pos: cc.pos.slice(), local: cc.stickers[0].local.slice(), color: cc.stickers[0].color });
    }
    return { corners: corners, edges: edges, centers: centers };
  })();

  var CORNER_KEY_TO_INDEX = {};
  var EDGE_KEY_TO_INDEX = {};
  (function () {
    for (var i = 0; i < 8; i++) CORNER_KEY_TO_INDEX[HOME.corners[i].key] = i;
    for (var j = 0; j < 12; j++) EDGE_KEY_TO_INDEX[HOME.edges[j].key] = j;
  })();

  /* ------------------------------------------------------------------ *
   * Orientation readback (used only to derive move tables from CubeModel).
   * ------------------------------------------------------------------ */
  function cornerOriAt(cu, d) {
    var f = cornerFrame(CORNER_POS[d]);
    var ud = stickerOf(cu, function (c) { return UD_COLOR[c] === true; });
    var n = worldNormal(cu, ud);
    if (eq(n, f[0])) return 0;
    if (eq(n, f[1])) return 1;
    if (eq(n, f[2])) return 2;
    throw new Error('scramble.js: bad corner orientation at ' + CORNER_NAMES[d]);
  }
  function edgeOriAt(cu, d) {
    // Standard reference-pair rule: an edge is unflipped iff the sticker that
    // carries the piece's *primary* colour class (U/D for UD edges, F/B for
    // middle edges) sits on the slot's primary face (U/D for UD slots, F/B for
    // middle slots).  The assignment is then unique for either flip value.
    var f = edgeFrame(EDGE_POS[d]);
    var prim = stickerOf(cu, function (c) { return UD_COLOR[c] === true; });
    if (!prim) prim = stickerOf(cu, function (c) { return FB_COLOR[c] === true; });
    if (!prim) throw new Error('scramble.js: edge without primary colour at ' + EDGE_NAMES[d]);
    return eq(worldNormal(cu, prim), f[0]) ? 0 : 1;
  }

  var P_MOVE = [];        // [m][dest] = source corner slot
  var P_MOVE_EDGE = [];   // [m][dest] = source edge slot
  var C_DELTA = [];       // [m][source] = twist added to that corner
  var E_DELTA = [];       // [m][source] = flip added to that edge
  var CUBIE_READY = false;

  function buildCubieTables() {
    if (CUBIE_READY) return;
    for (var m = 0; m < 18; m++) {
      var cube = new CubeModel().applySequence([MOVE_NAMES[m]]);
      var pc = new Int8Array(8), cd = new Int8Array(8);
      var pe = new Int8Array(12), ed = new Int8Array(12);
      for (var d = 0; d < 8; d++) {
        var cu = cubieAt(cube, CORNER_POS[d]);
        var j = CORNER_KEY_TO_INDEX[colorKey(cu)];
        pc[d] = j;
        cd[j] = cornerOriAt(cu, d);
      }
      for (var e = 0; e < 12; e++) {
        var ce = cubieAt(cube, EDGE_POS[e]);
        var k = EDGE_KEY_TO_INDEX[colorKey(ce)];
        pe[e] = k;
        ed[k] = edgeOriAt(ce, e);
      }
      P_MOVE.push(pc);
      P_MOVE_EDGE.push(pe);
      C_DELTA.push(cd);
      E_DELTA.push(ed);
    }
    CUBIE_READY = true;
  }

  function applyCubieMove(cp, ep, m) {
    var pc = P_MOVE[m], pe = P_MOVE_EDGE[m], i;
    for (i = 0; i < 8; i++) TMP_CP[i] = cp[pc[i]];
    for (i = 0; i < 8; i++) cp[i] = TMP_CP[i];
    for (i = 0; i < 12; i++) TMP_EP[i] = ep[pe[i]];
    for (i = 0; i < 12; i++) ep[i] = TMP_EP[i];
  }
  var TMP_CP = new Int8Array(8);
  var TMP_EP = new Int8Array(12);

  /* ------------------------------------------------------------------ *
   * Permutation ranking (Lehmer code, n <= 8).
   * ------------------------------------------------------------------ */
  var FACT = [1, 1, 2, 6, 24, 120, 720, 5040];

  function rankPerm(p, n) {
    var rank = 0, used = 0, i, j, c, v;
    for (i = 0; i < n; i++) {
      v = p[i];
      c = 0;
      for (j = 0; j < v; j++) if (!(used & (1 << j))) c++;
      rank = rank * (n - i) + c;
      used |= 1 << v;
    }
    return rank;
  }
  function unrankPerm(rank, n, out) {
    var used = 0, i, j, c, k;
    for (i = 0; i < n; i++) {
      var f = FACT[n - 1 - i];
      c = (rank / f) | 0;
      rank -= c * f;
      k = 0;
      for (j = 0; j < n; j++) {
        if (used & (1 << j)) continue;
        if (k === c) { out[i] = j; used |= 1 << j; break; }
        k++;
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * Coordinate + pruning tables (built once, ~6 MB of typed arrays).
   * ------------------------------------------------------------------ */
  var TB = null;
  var TB_STATS = { built: false, buildMs: 0, bytes: 0 };

  function bfsPrune(n1, n2, mv1, mv2, moveCount) {
    var N = n1 * n2;
    var dist = new Uint8Array(N);
    dist.fill(255);
    var queue = new Int32Array(N);
    var head = 0, tail = 0;
    dist[0] = 0;
    queue[tail++] = 0;
    while (head < tail) {
      var idx = queue[head++];
      var a = (idx / n2) | 0;
      var b = idx - a * n2;
      var nd = dist[idx] + 1;
      var base1 = a * moveCount;
      var base2 = b * moveCount;
      for (var m = 0; m < moveCount; m++) {
        var ni = mv1[base1 + m] * n2 + mv2[base2 + m];
        if (dist[ni] === 255) {
          dist[ni] = nd;
          queue[tail++] = ni;
        }
      }
    }
    return dist;
  }

  function ensureTables() {
    if (TB) return TB;
    var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    buildCubieTables();

    var M = 18;
    var i, m, d, t;

    // --- corner orientation (2187) ---
    var twistMove = new Uint16Array(2187 * M);
    var co = new Int8Array(8);
    for (t = 0; t < 2187; t++) {
      var x = t, sum = 0;
      for (i = 0; i < 7; i++) { co[i] = x % 3; x = (x / 3) | 0; sum += co[i]; }
      co[7] = (3 - (sum % 3)) % 3;
      for (m = 0; m < M; m++) {
        var pc = P_MOVE[m], cd = C_DELTA[m], n = 0;
        for (d = 6; d >= 0; d--) {
          var src = pc[d];
          n = n * 3 + ((co[src] + cd[src]) % 3);
        }
        twistMove[t * M + m] = n;
      }
    }

    // --- edge orientation (2048) ---
    var flipMove = new Uint16Array(2048 * M);
    var eo = new Int8Array(12);
    for (t = 0; t < 2048; t++) {
      var y = t, s2 = 0;
      for (i = 0; i < 11; i++) { eo[i] = y & 1; y >>= 1; s2 += eo[i]; }
      eo[11] = s2 & 1;
      for (m = 0; m < M; m++) {
        var pe = P_MOVE_EDGE[m], ed = E_DELTA[m], k = 0;
        for (d = 10; d >= 0; d--) {
          var srce = pe[d];
          k = k * 2 + ((eo[srce] + ed[srce]) & 1);
        }
        flipMove[t * M + m] = k;
      }
    }

    // --- UD slice combination (495) ---
    var SLICE_MASK = new Int32Array(495);
    var SLICE_INDEX = new Int16Array(4096);
    SLICE_INDEX.fill(-1);
    (function () {
      var idx = 0;
      for (var a = 0; a < 9; a++) {
        for (var b = a + 1; b < 10; b++) {
          for (var c = b + 1; c < 11; c++) {
            for (var e = c + 1; e < 12; e++) {
              var mask = (1 << a) | (1 << b) | (1 << c) | (1 << e);
              // Index 0 must be the solved slice (positions 8..11), i.e. the
              // lexicographically last combination, so mirror the enumeration.
              SLICE_MASK[494 - idx] = mask;
              SLICE_INDEX[mask] = 494 - idx;
              idx++;
            }
          }
        }
      }
    })();
    var sliceMove = new Uint16Array(495 * M);
    for (t = 0; t < 495; t++) {
      var srcMask = SLICE_MASK[t];
      for (m = 0; m < M; m++) {
        var pem = P_MOVE_EDGE[m], mask2 = 0;
        for (d = 0; d < 12; d++) if ((srcMask >> pem[d]) & 1) mask2 |= 1 << d;
        sliceMove[t * M + m] = SLICE_INDEX[mask2];
      }
    }

    // --- phase 2 coordinates ---
    var cpMove2 = new Uint16Array(40320 * 10);
    var epMove2 = new Uint16Array(40320 * 10);
    var spMove2 = new Uint8Array(24 * 10);
    var perm = new Int8Array(8);
    var tmp = new Int8Array(8);
    var tmp4 = new Int8Array(4);
    for (var r = 0; r < 40320; r++) {
      unrankPerm(r, 8, perm);
      for (i = 0; i < 10; i++) {
        var mv = P2_MOVES[i];
        var pcc = P_MOVE[mv];
        for (d = 0; d < 8; d++) tmp[d] = perm[pcc[d]];
        cpMove2[r * 10 + i] = rankPerm(tmp, 8);
        var pee = P_MOVE_EDGE[mv];
        for (d = 0; d < 8; d++) tmp[d] = perm[pee[d]];
        epMove2[r * 10 + i] = rankPerm(tmp, 8);
      }
    }
    for (r = 0; r < 24; r++) {
      unrankPerm(r, 4, tmp4);
      for (i = 0; i < 10; i++) {
        var pe4 = P_MOVE_EDGE[P2_MOVES[i]];
        for (d = 0; d < 4; d++) perm[d] = tmp4[pe4[d + 8] - 8];
        spMove2[r * 10 + i] = rankPerm(perm, 4);
      }
    }

    // --- pruning tables ---
    var prTS = bfsPrune(495, 2187, sliceMove, twistMove, 18);
    var prFS = bfsPrune(495, 2048, sliceMove, flipMove, 18);
    var prCP = bfsPrune(40320, 24, cpMove2, spMove2, 10);
    var prEP = bfsPrune(40320, 24, epMove2, spMove2, 10);

    var bytes = twistMove.byteLength + flipMove.byteLength + sliceMove.byteLength +
      cpMove2.byteLength + epMove2.byteLength + spMove2.byteLength +
      prTS.byteLength + prFS.byteLength + prCP.byteLength + prEP.byteLength;

    TB = {
      twistMove: twistMove,
      flipMove: flipMove,
      sliceMove: sliceMove,
      sliceIndex: SLICE_INDEX,
      cpMove2: cpMove2,
      epMove2: epMove2,
      spMove2: spMove2,
      prTS: prTS,
      prFS: prFS,
      prCP: prCP,
      prEP: prEP
    };
    var t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    TB_STATS.built = true;
    TB_STATS.buildMs = +(t1 - t0).toFixed(1);
    TB_STATS.bytes = bytes;
    return TB;
  }

  /* ------------------------------------------------------------------ *
   * Two-phase search.
   * ------------------------------------------------------------------ */
  var SCP0 = new Int8Array(8);
  var SEP0 = new Int8Array(12);
  var scratchCp = new Int8Array(8);
  var scratchEp = new Int8Array(12);
  var p1Path = new Int32Array(16);
  var p2Path = new Int32Array(P2_MAX + 2);
  var p2Depth = 0;
  var p2FoundDepth = 0;

  var S = {
    total: 0,
    l1max: 0,
    p1len: 0,
    p2len: 0,
    nodes: 0,
    limit: 0,
    aborted: false,
    order18: new Int32Array(18),
    order10: new Int32Array(10)
  };

  function shuffleOrder(arr, n, rng) {
    var i;
    for (i = 0; i < n; i++) arr[i] = i;
    for (i = n - 1; i > 0; i--) {
      var j = (rng() * (i + 1)) | 0;
      if (j > i) j = i;
      var t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
  }

  function tryPhase2(budget, lastFace) {
    var lim = budget < P2_MAX ? budget : P2_MAX;
    if (lim < 0) return false;
    var i;
    for (i = 0; i < 8; i++) scratchCp[i] = SCP0[i];
    for (i = 0; i < 12; i++) scratchEp[i] = SEP0[i];
    for (i = 0; i < S.p1len; i++) applyCubieMove(scratchCp, scratchEp, p1Path[i]);

    var cpRank = rankPerm(scratchCp, 8);
    var epRank = rankPerm(scratchEp, 8);
    var spArr = [scratchEp[8] - 8, scratchEp[9] - 8, scratchEp[10] - 8, scratchEp[11] - 8];
    var spRank = rankPerm(spArr, 4);

    var lb = Math.max(TB.prCP[cpRank * 24 + spRank], TB.prEP[epRank * 24 + spRank]);
    for (var d = lb; d <= lim; d++) {
      p2Depth = 0;
      p2FoundDepth = -1;
      if (p2Search(cpRank, epRank, spRank, d, lastFace)) {
        S.p2len = p2FoundDepth;
        return true;
      }
      if (S.aborted) return false;
    }
    return false;
  }

  function p2Search(cpRank, epRank, spRank, left, lastFace) {
    if (cpRank === 0 && epRank === 0 && spRank === 0) {
      p2FoundDepth = p2Depth;
      return true;
    }
    if (left === 0) return false;
    var h = Math.max(TB.prCP[cpRank * 24 + spRank], TB.prEP[epRank * 24 + spRank]);
    if (h > left) return false;
    if (++S.nodes > S.limit) { S.aborted = true; return false; }
    for (var i = 0; i < 10; i++) {
      var idx = S.order10[i];
      var mv = P2_MOVES[idx];
      var f = (mv / 3) | 0;
      if (f === lastFace) continue;
      if (lastFace >= 3 && f === lastFace - 3) continue;
      p2Path[p2Depth++] = idx;
      var ok = p2Search(
        TB.cpMove2[cpRank * 10 + idx],
        TB.epMove2[epRank * 10 + idx],
        TB.spMove2[spRank * 10 + idx],
        left - 1, f);
      p2Depth--;
      if (ok) return true;
      if (S.aborted) return false;
    }
    return false;
  }

  function search1(tw, fl, sl, used, lastFace) {
    if (tw === 0 && fl === 0 && sl === 0) {
      S.p1len = used; S.p1sols = (S.p1sols | 0) + 1;
      return tryPhase2(S.total - used, lastFace);
    }
    if (used >= S.l1max) return false;
    var h = Math.max(TB.prTS[sl * 2187 + tw], TB.prFS[sl * 2048 + fl]);
    if (h > S.l1max - used) return false;
    if (++S.nodes > S.limit) { S.aborted = true; return false; }
    for (var i = 0; i < 18; i++) {
      var mv = S.order18[i];
      var f = (mv / 3) | 0;
      if (f === lastFace) continue;
      if (lastFace >= 3 && f === lastFace - 3) continue;
      p1Path[used] = mv;
      if (search1(
        TB.twistMove[tw * 18 + mv],
        TB.flipMove[fl * 18 + mv],
        TB.sliceMove[sl * 18 + mv],
        used + 1, f)) return true;
      if (S.aborted) return false;
    }
    return false;
  }

  // Returns an array of move names that solves (cp,co,ep,eo), or null.
  function solveCubies(cp0, co0, ep0, eo0, rng, maxLen, nodeLimit) {
    ensureTables();
    var i;
    for (i = 0; i < 8; i++) SCP0[i] = cp0[i];
    for (i = 0; i < 12; i++) SEP0[i] = ep0[i];

    var tw = 0, fl = 0;
    for (i = 6; i >= 0; i--) tw = tw * 3 + co0[i];
    for (i = 10; i >= 0; i--) fl = fl * 2 + eo0[i];
    var mask = 0;
    for (i = 0; i < 12; i++) if (ep0[i] >= 8) mask |= 1 << i;
    var sl = TB.sliceIndex[mask];

    var lb = Math.max(TB.prTS[sl * 2187 + tw], TB.prFS[sl * 2048 + fl]);

    shuffleOrder(S.order18, 18, rng);
    shuffleOrder(S.order10, 10, rng);
    S.nodes = 0;
    S.limit = nodeLimit || DEFAULT_NODE_LIMIT;
    S.aborted = false;

    // Grow the phase-1 depth instead of re-deriving it for every total length:
    // each phase-1 depth is explored exactly once and every phase-1 solution is
    // completed by a phase-2 IDA* inside the remaining budget.  The first hit
    // is returned (short solutions come out first because l1 grows from lb).
    for (var l1 = lb; l1 <= P1_MAX && l1 <= maxLen; l1++) {
      S.l1max = l1;
      S.total = Math.min(maxLen, l1 + P2_MAX);
      if (search1(tw, fl, sl, 0, -1)) {
        var out = [];
        for (i = 0; i < S.p1len; i++) out.push(MOVE_NAMES[p1Path[i]]);
        for (i = 0; i < S.p2len; i++) out.push(MOVE_NAMES[P2_MOVES[p2Path[i]]]);
        return out;
      }
      if (S.aborted) return null;
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Sequence hygiene: same-face merge, a b a -> b for opposite faces.
   * ------------------------------------------------------------------ */
  function parseName(name) {
    var f = FACE_LETTERS.indexOf(name[0]);
    var a = name.length === 1 ? 1 : (name.charAt(1) === '2' ? 2 : 3);
    return { f: f, a: a };
  }
  function nameOf(p) {
    return FACE_LETTERS[p.f] + (p.a === 1 ? '' : (p.a === 2 ? '2' : "'"));
  }
  function normalizeNames(names) {
    var seq = [];
    for (var n = 0; n < names.length; n++) seq.push(parseName(names[n]));
    var changed = true;
    while (changed) {
      changed = false;
      var out = [];
      for (var i = 0; i < seq.length; i++) {
        var cur = seq[i];
        if (out.length && out[out.length - 1].f === cur.f) {
          var prev = out.pop();
          var a = (prev.a + cur.a) & 3;
          if (a) out.push({ f: prev.f, a: a });
          changed = true;
          continue;
        }
        out.push(cur);
      }
      seq = out;
      for (var j = 0; j + 2 < seq.length; j++) {
        var A = seq[j], B = seq[j + 1], C = seq[j + 2];
        if (A.f === C.f && A.a === C.a && Math.abs(A.f - B.f) === 3) {
          seq.splice(j, 3, B);
          changed = true;
          j--;
        }
      }
    }
    return seq.map(nameOf);
  }
  function invertNames(names) {
    var out = [];
    for (var i = names.length - 1; i >= 0; i--) {
      var p = parseName(names[i]);
      out.push(FACE_LETTERS[p.f] + (p.a === 1 ? "'" : (p.a === 2 ? '2' : '')));
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Build a CubeModel state from a cubie state (no search involved).
   * ------------------------------------------------------------------ */
  function buildState(cp, co, ep, eo) {
    var cubies = [];
    var i, d, j;
    for (d = 0; d < 8; d++) {
      j = cp[d];
      var hc = HOME.corners[j];
      var tf = cornerFrame(CORNER_POS[d]);
      var o = co[d];
      var target = [tf[o], tf[(o + 1) % 3], tf[(o + 2) % 3]];
      cubies.push({
        type: 'corner',
        pos: CORNER_POS[d].slice(),
        rot: matFromFrames(hc.frame, target),
        stickers: hc.stickers.map(function (s) { return { local: s.local.slice(), color: s.color }; })
      });
    }
    for (d = 0; d < 12; d++) {
      j = ep[d];
      var he = HOME.edges[j];
      var ef = edgeFrame(EDGE_POS[d]);
      var target2 = eo[d] === 0
        ? [ef[0], ef[1], ef[2]]
        : [ef[1], ef[0], neg(ef[2])];
      cubies.push({
        type: 'edge',
        pos: EDGE_POS[d].slice(),
        rot: matFromFrames(he.frame, target2),
        stickers: he.stickers.map(function (s) { return { local: s.local.slice(), color: s.color }; })
      });
    }
    for (i = 0; i < HOME.centers.length; i++) {
      var c = HOME.centers[i];
      cubies.push({
        type: 'center',
        pos: c.pos.slice(),
        rot: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        stickers: [{ local: c.local.slice(), color: c.color }]
      });
    }
    return { cubies: cubies };
  }

  /* ------------------------------------------------------------------ *
   * Uniform random cubie state (parity + orientation sums enforced).
   * ------------------------------------------------------------------ */
  var scratchCubies = {
    cp: new Int8Array(8),
    co: new Int8Array(8),
    ep: new Int8Array(12),
    eo: new Int8Array(12)
  };

  function permParity(p, n) {
    var par = 0;
    for (var i = 0; i < n; i++) {
      for (var j = i + 1; j < n; j++) if (p[i] > p[j]) par ^= 1;
    }
    return par;
  }

  function randomCubies(rng, out) {
    var i, j, t;
    for (i = 0; i < 8; i++) out.cp[i] = i;
    for (i = 7; i > 0; i--) {
      j = (rng() * (i + 1)) | 0;
      if (j > i) j = i;
      t = out.cp[i]; out.cp[i] = out.cp[j]; out.cp[j] = t;
    }
    for (i = 0; i < 12; i++) out.ep[i] = i;
    for (i = 11; i > 0; i--) {
      j = (rng() * (i + 1)) | 0;
      if (j > i) j = i;
      t = out.ep[i]; out.ep[i] = out.ep[j]; out.ep[j] = t;
    }
    var sum3 = 0;
    for (i = 0; i < 7; i++) {
      out.co[i] = (rng() * 3) | 0;
      if (out.co[i] > 2) out.co[i] = 2;
      sum3 += out.co[i];
    }
    out.co[7] = (3 - (sum3 % 3)) % 3;
    var sum2 = 0;
    for (i = 0; i < 11; i++) {
      out.eo[i] = rng() < 0.5 ? 0 : 1;
      sum2 += out.eo[i];
    }
    out.eo[11] = sum2 & 1;
    if (permParity(out.cp, 8) !== permParity(out.ep, 12)) {
      t = out.ep[10]; out.ep[10] = out.ep[11]; out.ep[11] = t;
    }
  }

  function isSolvedCoords(cp, co, ep, eo) {
    var i;
    for (i = 0; i < 8; i++) if (cp[i] !== i || co[i] !== 0) return false;
    for (i = 0; i < 12; i++) if (ep[i] !== i || eo[i] !== 0) return false;
    return true;
  }

  var TMP_CP2 = new Int8Array(8);
  var TMP_CO2 = new Int8Array(8);
  var TMP_EP2 = new Int8Array(12);
  var TMP_EO2 = new Int8Array(12);

  function coordsAfter(cp, co, ep, eo, m, ocp, oco, oep, oeo) {
    var pc = P_MOVE[m], cd = C_DELTA[m], pe = P_MOVE_EDGE[m], ed = E_DELTA[m];
    var d, s;
    for (d = 0; d < 8; d++) {
      s = pc[d];
      ocp[d] = cp[s];
      oco[d] = (co[s] + cd[s]) % 3;
    }
    for (d = 0; d < 12; d++) {
      s = pe[d];
      oep[d] = ep[s];
      oeo[d] = (eo[s] + ed[s]) & 1;
    }
  }

  function oneMoveFromSolved(cub) {
    buildCubieTables();
    for (var m = 0; m < 18; m++) {
      coordsAfter(cub.cp, cub.co, cub.ep, cub.eo, m, TMP_CP2, TMP_CO2, TMP_EP2, TMP_EO2);
      if (isSolvedCoords(TMP_CP2, TMP_CO2, TMP_EP2, TMP_EO2)) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ *
   * RNG plumbing.
   * ------------------------------------------------------------------ */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function defaultRng() {
    if (typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function') {
      var buf = new Uint32Array(1);
      return function () {
        crypto.getRandomValues(buf);
        return buf[0] / 4294967296;
      };
    }
    return Math.random;
  }

  function makeRng(arg) {
    if (typeof arg === 'function') return arg;
    if (typeof arg === 'number') return mulberry32(arg);
    if (arg && typeof arg.rng === 'function') return arg.rng;
    if (arg && typeof arg.seed === 'number') return mulberry32(arg.seed);
    return defaultRng();
  }

  /* ------------------------------------------------------------------ *
   * Public API.
   * ------------------------------------------------------------------ */
  var RandomState = {};

  RandomState.METHOD = 'RandomState (Kociemba two-phase)';
  RandomState.WCA_RULE = '4b3';

  RandomState.randomState = function (rngOrOptions) {
    var rng = makeRng(rngOrOptions);
    ensureTables();
    for (var a = 0; a < 64; a++) {
      randomCubies(rng, scratchCubies);
      if (isSolvedCoords(scratchCubies.cp, scratchCubies.co, scratchCubies.ep, scratchCubies.eo)) continue;
      if (oneMoveFromSolved(scratchCubies)) continue;
      return buildState(scratchCubies.cp, scratchCubies.co, scratchCubies.ep, scratchCubies.eo);
    }
    throw new Error('RandomState.randomState: could not draw a state >= 2 moves from solved');
  };

  RandomState.scramble = function (options) {
    var opts = options || {};
    var rng = makeRng(opts.rng !== undefined ? opts.rng : opts);
    var maxMoves = opts.maxMoves || DEFAULT_MAX;
    var attempts = opts.attempts || 80;
    var nodeLimit = opts.nodeLimit || DEFAULT_NODE_LIMIT;
    ensureTables();
    for (var a = 0; a < attempts; a++) {
      randomCubies(rng, scratchCubies);
      if (isSolvedCoords(scratchCubies.cp, scratchCubies.co, scratchCubies.ep, scratchCubies.eo)) continue;
      var sol = solveCubies(scratchCubies.cp, scratchCubies.co, scratchCubies.ep, scratchCubies.eo, rng, maxMoves, nodeLimit);
      if (!sol) continue; // solver gave up inside the budget: redraw
      var moves = normalizeNames(invertNames(normalizeNames(sol)));
      if (moves.length < 2 || moves.length > maxMoves) continue;
      return {
        moves: moves,
        state: buildState(scratchCubies.cp, scratchCubies.co, scratchCubies.ep, scratchCubies.eo),
        length: moves.length
      };
    }
    throw new Error('RandomState.scramble: failed to produce a scramble within the budget');
  };

  RandomState.scrambleMoves = function (options) {
    return RandomState.scramble(options).moves;
  };

  RandomState.stats = function () {
    return { built: TB_STATS.built, buildMs: TB_STATS.buildMs, bytes: TB_STATS.bytes };
  };

  // Read the four cubie coordinates straight out of a CubeModel state.
  function extractCoords(stateOrCube) {
    var cube = stateOrCube && stateOrCube.cubies ? CubeModel.fromState(stateOrCube) : stateOrCube;
    var out = {
      cp: new Int8Array(8), co: new Int8Array(8),
      ep: new Int8Array(12), eo: new Int8Array(12)
    };
    for (var d = 0; d < 8; d++) {
      var cu = cubieAt(cube, CORNER_POS[d]);
      out.cp[d] = CORNER_KEY_TO_INDEX[colorKey(cu)];
      out.co[d] = cornerOriAt(cu, d);
    }
    for (var e = 0; e < 12; e++) {
      var ce = cubieAt(cube, EDGE_POS[e]);
      out.ep[e] = EDGE_KEY_TO_INDEX[colorKey(ce)];
      out.eo[e] = edgeOriAt(ce, e);
    }
    return out;
  }

  RandomState._debug = {
    extractCoords: extractCoords,
    solveCubies: solveCubies,
    buildState: buildState,
    applyCubieMove: applyCubieMove,
    moveTables: function () { buildCubieTables(); return { P_MOVE: P_MOVE, P_MOVE_EDGE: P_MOVE_EDGE, C_DELTA: C_DELTA, E_DELTA: E_DELTA }; },
    tables: function () { ensureTables(); return TB; },
    searchState: S
  };

  RandomState.ensureTables = ensureTables;
  RandomState.mulberry32 = mulberry32;
  RandomState.cornerNames = CORNER_NAMES.slice();
  RandomState.edgeNames = EDGE_NAMES.slice();

  root.RandomState = RandomState;

  /* NODE_ONLY_START */
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { RandomState: RandomState };
    if (typeof require !== 'undefined' && require.main === module) {
      var n = parseInt(process.argv[2], 10);
      if (!isFinite(n) || n <= 0) n = 10;
      var rng0 = defaultRng();
      var lens = [];
      var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      for (var k = 0; k < n; k++) {
        var res = RandomState.scramble({ rng: rng0 });
        lens.push(res.length);
        console.log((k + 1) + '. [' + res.length + '] ' + res.moves.join(' '));
      }
      var t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      var mn = Math.min.apply(null, lens), mx = Math.max.apply(null, lens);
      var avg = lens.reduce(function (a, b) { return a + b; }, 0) / lens.length;
      var st = RandomState.stats();
      console.log('length: min=' + mn + ' avg=' + avg.toFixed(2) + ' max=' + mx);
      console.log('tables: buildMs=' + st.buildMs + ' bytes=' + st.bytes);
      console.log('time: total=' + (t1 - t0).toFixed(0) + 'ms avg=' + ((t1 - t0) / n).toFixed(1) + 'ms/state');
    }
  }
  /* NODE_ONLY_END */
})(typeof globalThis !== 'undefined' ? globalThis : this);