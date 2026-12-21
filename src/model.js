(function (root) {
  'use strict';

  // Coordinate convention: +x = R, -x = L, +y = U, -y = D, +z = F, -z = B.
  // WCA observation orientation: white on U/top, green on F/front.
  // Internal sticker identities remain the face letters U/D/R/L/F/B.
  var FACE_COLORS = {
    U: 'white', D: 'yellow', R: 'red', L: 'orange', F: 'green', B: 'blue'
  };
  var AXIS_FACE = {
    '0,1,0': 'U', '0,-1,0': 'D', '1,0,0': 'R', '-1,0,0': 'L', '0,0,1': 'F', '0,0,-1': 'B'
  };
  var FACE_NORMALS = {
    U: [0,1,0], D: [0,-1,0], R: [1,0,0],
    L: [-1,0,0], F: [0,0,1], B: [0,0,-1]
  };

  var IDENTITY = [1,0,0, 0,1,0, 0,0,1];

  // Right-handed rotations. Positive means +90 degrees around the named axis.
  var ROT_X_POS = [1,0,0, 0,0,-1, 0,1,0];
  var ROT_X_NEG = [1,0,0, 0,0,1, 0,-1,0];
  var ROT_Y_POS = [0,0,1, 0,1,0, -1,0,0];
  var ROT_Y_NEG = [0,0,-1, 0,1,0, 1,0,0];
  var ROT_Z_POS = [0,-1,0, 1,0,0, 0,0,1];
  var ROT_Z_NEG = [0,1,0, -1,0,0, 0,0,1];

  // Clockwise Singmaster turn as seen from outside the face.
  // For an outward normal, clockwise = -90 degrees around that normal.
  var MOVE_DEFS = {
    U: { axis: 'y', layer: 1, cw: ROT_Y_NEG },
    D: { axis: 'y', layer: -1, cw: ROT_Y_POS },
    R: { axis: 'x', layer: 1, cw: ROT_X_NEG },
    L: { axis: 'x', layer: -1, cw: ROT_X_POS },
    F: { axis: 'z', layer: 1, cw: ROT_Z_NEG },
    B: { axis: 'z', layer: -1, cw: ROT_Z_POS }
  };

  function cloneMatrix(m) { return m.slice(); }
  function mul3(a, b) {
    var out = new Array(9);
    for (var r = 0; r < 3; r++) {
      for (var c = 0; c < 3; c++) {
        out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
      }
    }
    return out;
  }
  function mulVec(m, v) {
    return [
      m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
      m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
      m[6] * v[0] + m[7] * v[1] + m[8] * v[2]
    ];
  }
  function keyVec(v) { return v[0] + ',' + v[1] + ',' + v[2]; }
  function faceFromNormal(n) { return AXIS_FACE[keyVec(n)] || null; }

  function invertMatrix(m) {
    // Rotation matrices are orthonormal: inverse == transpose.
    return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  }

  function makeCubie(type, pos, stickers) {
    return {
      type: type,
      pos: pos.slice(),
      rot: IDENTITY.slice(),
      stickers: stickers.map(function (s) { return { local: s.local.slice(), color: s.color }; })
    };
  }

  function buildSolvedCubies() {
    var list = [];
    for (var x = -1; x <= 1; x++) {
      for (var y = -1; y <= 1; y++) {
        for (var z = -1; z <= 1; z++) {
          if (x === 0 && y === 0 && z === 0) continue;
          var nonZero = (x !== 0 ? 1 : 0) + (y !== 0 ? 1 : 0) + (z !== 0 ? 1 : 0);
          var type = nonZero === 3 ? 'corner' : (nonZero === 2 ? 'edge' : 'center');
          var localDirs = [];
          if (x !== 0) localDirs.push([x, 0, 0]);
          if (y !== 0) localDirs.push([0, y, 0]);
          if (z !== 0) localDirs.push([0, 0, z]);
          var stickers = localDirs.map(function (d) { return { local: d, color: faceFromNormal(d) }; });
          list.push(makeCubie(type, [x, y, z], stickers));
        }
      }
    }
    return list;
  }

  function CubeModel() {
    this.cubies = buildSolvedCubies();
  }

  CubeModel.prototype.clone = function () {
    var c = Object.create(CubeModel.prototype);
    c.cubies = this.cubies.map(function (cu) {
      return {
        type: cu.type,
        pos: cu.pos.slice(),
        rot: cu.rot.slice(),
        stickers: cu.stickers.map(function (s) { return { local: s.local.slice(), color: s.color }; })
      };
    });
    return c;
  };

  // Apply a whole-cube rotation matrix to a state.  This is used by the
  // solvers to switch between the WCA white-top view and their internal
  // white-bottom CFOP/LBL coordinates without changing sticker colours.
  CubeModel.prototype.transform = function (matrix, rotateColors) {
    var c = Object.create(CubeModel.prototype);
    c.cubies = this.cubies.map(function (cu) {
      return {
        type: cu.type,
        pos: mulVec(matrix, cu.pos),
        rot: mul3(matrix, cu.rot),
        stickers: cu.stickers.map(function (s) {
          var color = s.color;
          if (rotateColors) {
            var n = mulVec(matrix, FACE_NORMALS[color]);
            color = faceFromNormal([Math.round(n[0]), Math.round(n[1]), Math.round(n[2])]);
          }
          return { local: s.local.slice(), color: color };
        })
      };
    });
    return c;
  };

  // Change coordinate/chart while keeping the puzzle legal: rotate piece
  // positions and orientations AND relabel sticker face tokens by the same
  // rotation.  This is what lets a white-top model feed a white-bottom solver
  // with the D centre still carrying the D token.
  CubeModel.prototype.reorient = function (matrix) { return this.transform(matrix, true); };

  CubeModel.prototype.toState = function () {
    return {
      cubies: this.cubies.map(function (cu) {
        return {
          type: cu.type,
          pos: cu.pos.slice(),
          rot: cu.rot.slice(),
          stickers: cu.stickers.map(function (s) { return { local: s.local.slice(), color: s.color }; })
        };
      })
    };
  };

  CubeModel.fromState = function (state) {
    var c = Object.create(CubeModel.prototype);
    if (!state || !Array.isArray(state.cubies) || state.cubies.length !== 26) {
      throw new Error('Invalid cube state');
    }
    c.cubies = state.cubies.map(function (cu) {
      return {
        type: cu.type,
        pos: cu.pos.slice(),
        rot: cu.rot.slice(),
        stickers: cu.stickers.map(function (s) { return { local: s.local.slice(), color: s.color }; })
      };
    });
    return c;
  };

  CubeModel.prototype.applyMove = function (move) {
    var parsed = CubeModel.parseMove(move);
    if (!parsed) throw new Error('Unknown move: ' + move);
    var def = MOVE_DEFS[parsed.face];
    var rot;
    if (parsed.amount === 1) rot = def.cw;
    else if (parsed.amount === 2) rot = mul3(def.cw, def.cw);
    else if (parsed.amount === 3) rot = mul3(def.cw, mul3(def.cw, def.cw));
    else throw new Error('Bad move amount');
    var axisIndex = def.axis === 'x' ? 0 : (def.axis === 'y' ? 1 : 2);
    for (var i = 0; i < this.cubies.length; i++) {
      var cu = this.cubies[i];
      if (cu.pos[axisIndex] !== def.layer) continue;
      cu.pos = mulVec(rot, cu.pos);
      cu.rot = mul3(rot, cu.rot);
    }
    return this;
  };

  CubeModel.prototype.applySequence = function (seq) {
    var moves = CubeModel.parseSequence(seq);
    for (var i = 0; i < moves.length; i++) this.applyMove(moves[i]);
    return this;
  };

  CubeModel.prototype.isSolved = function () {
    var faces = this.getFacelets();
    for (var k in faces) {
      if (!Object.prototype.hasOwnProperty.call(faces, k)) continue;
      var f = faces[k];
      var first = f[1][1];
      for (var r = 0; r < 3; r++) {
        for (var c = 0; c < 3; c++) {
          if (f[r][c] !== first) return false;
        }
      }
    }
    return true;
  };

  CubeModel.prototype.getFacelets = function () {
    var faces = {};
    var names = ['U','D','R','L','F','B'];
    for (var i = 0; i < names.length; i++) {
      faces[names[i]] = [[null,null,null],[null,null,null],[null,null,null]];
    }
    for (var j = 0; j < this.cubies.length; j++) {
      var cu = this.cubies[j];
      for (var k = 0; k < cu.stickers.length; k++) {
        var st = cu.stickers[k];
        var n = mulVec(cu.rot, st.local);
        var face = faceFromNormal(n);
        if (!face) continue;
        var r, c;
        if (face === 'U') { r = 1 - cu.pos[2]; c = cu.pos[0] + 1; }
        else if (face === 'D') { r = cu.pos[2] + 1; c = cu.pos[0] + 1; }
        else if (face === 'F') { r = 1 - cu.pos[1]; c = cu.pos[0] + 1; }
        else if (face === 'B') { r = 1 - cu.pos[1]; c = 1 - cu.pos[0]; }
        else if (face === 'R') { r = 1 - cu.pos[1]; c = 1 - cu.pos[2]; }
        else if (face === 'L') { r = 1 - cu.pos[1]; c = cu.pos[2] + 1; }
        faces[face][r][c] = st.color;
      }
    }
    return faces;
  };

  // Return the world-space color on a cubie in a given world-normal direction.
  CubeModel.prototype.colorAt = function (cu, worldNormal) {
    var inv = invertMatrix(cu.rot);
    var local = mulVec(inv, worldNormal);
    var key = keyVec(local);
    for (var i = 0; i < cu.stickers.length; i++) {
      if (keyVec(cu.stickers[i].local) === key) return cu.stickers[i].color;
    }
    return null;
  };

  CubeModel.prototype.getCubies = function () { return this.cubies; };

  CubeModel.prototype.findCubieByColors = function (colors) {
    var want = colors.slice().sort().join('');
    for (var i = 0; i < this.cubies.length; i++) {
      var c = this.cubies[i];
      var got = c.stickers.map(function (s) { return s.color; }).sort().join('');
      if (got === want) return c;
    }
    return null;
  };

  CubeModel.prototype.countUnsolvedFace = function (face) {
    var f = this.getFacelets()[face];
    var center = f[1][1];
    var n = 0;
    for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) if (f[r][c] !== center) n++;
    return n;
  };

  CubeModel.prototype.scramble = function (min, max) {
    min = min || 20;
    max = max || 25;
    var faces = ['U','D','L','R','F','B'];
    var suffixes = ['', "'", '2'];
    var len = min + Math.floor(Math.random() * (max - min + 1));
    var moves = [];
    var prev = null;
    for (var i = 0; i < len; i++) {
      var f;
      do { f = faces[Math.floor(Math.random() * faces.length)]; } while (f === prev);
      prev = f;
      moves.push(f + suffixes[Math.floor(Math.random() * suffixes.length)]);
    }
    this.applySequence(moves);
    return moves;
  };

  CubeModel.parseMove = function (move) {
    if (typeof move !== 'string') return null;
    var m = move.trim().toUpperCase();
    if (!/^[UDLRFB]('|2)?$/.test(m)) return null;
    var face = m[0];
    if (!MOVE_DEFS[face]) return null;
    var amount = 1;
    if (m.slice(1) === "'") amount = 3;
    else if (m.slice(1) === '2') amount = 2;
    else if (m.length !== 1) return null;
    return { face: face, amount: amount, name: face + (amount === 1 ? '' : (amount === 2 ? '2' : "'")), axis: MOVE_DEFS[face].axis, layer: MOVE_DEFS[face].layer };
  };

  CubeModel.parseSequence = function (seq) {
    if (Array.isArray(seq)) {
      var out = [];
      for (var i = 0; i < seq.length; i++) {
        var p = CubeModel.parseMove(String(seq[i]));
        if (!p) throw new Error('Unknown move: ' + seq[i]);
        out.push(p.name);
      }
      return out;
    }
    if (typeof seq !== 'string') return [];
    return seq.trim().split(/\s+/).filter(Boolean).map(function (m) {
      var p = CubeModel.parseMove(m);
      if (!p) throw new Error('Unknown move: ' + m);
      return p.name;
    });
  };

  CubeModel.invertMove = function (move) {
    var p = CubeModel.parseMove(move);
    if (!p) throw new Error('Unknown move: ' + move);
    return p.face + (p.amount === 1 ? "'" : (p.amount === 2 ? '2' : ''));
  };

  // Rewrite a move under a whole-cube rotation.  The amount is unchanged for
  // proper rotations; only the face letter changes.
  CubeModel.rotateMoveName = function (move, matrix) {
    var p = CubeModel.parseMove(move);
    if (!p) throw new Error('Unknown move: ' + move);
    var n = mulVec(matrix, FACE_NORMALS[p.face]);
    var face = faceFromNormal([Math.round(n[0]), Math.round(n[1]), Math.round(n[2])]);
    if (!face) throw new Error('Rotation does not map move to a face: ' + move);
    return face + (p.amount === 1 ? '' : (p.amount === 2 ? '2' : "'"));
  };

  CubeModel.rotateSequence = function (seq, matrix) {
    return CubeModel.parseSequence(seq).map(function (m) {
      return CubeModel.rotateMoveName(m, matrix);
    });
  };

  CubeModel.invertSequence = function (seq) {
    var moves = CubeModel.parseSequence(seq);
    var out = [];
    for (var i = moves.length - 1; i >= 0; i--) out.push(CubeModel.invertMove(moves[i]));
    return out;
  };

  CubeModel.faceColors = FACE_COLORS;
  CubeModel.faceNormals = FACE_NORMALS;
  CubeModel.ROT_Z_180 = mul3(ROT_Z_POS, ROT_Z_POS);
  CubeModel.moveDefs = MOVE_DEFS;
  CubeModel.identity = IDENTITY;
  CubeModel.rotation = {
    xPos: ROT_X_POS, xNeg: ROT_X_NEG,
    yPos: ROT_Y_POS, yNeg: ROT_Y_NEG,
    zPos: ROT_Z_POS, zNeg: ROT_Z_NEG
  };
  CubeModel.mul3 = mul3;
  CubeModel.mulVec = mulVec;
  CubeModel.faceFromNormal = faceFromNormal;

  root.CubeModel = CubeModel;
})(typeof globalThis !== 'undefined' ? globalThis : this);
if (typeof module !== 'undefined') module.exports = { CubeModel: (typeof globalThis !== 'undefined' ? globalThis : this).CubeModel };
