(function (root) {
  'use strict';
  var CM = root.CubeModel;
  /* NODE_ONLY_START */
  if (!CM) {
    CM = require('./model.js').CubeModel;
    root.CubeModel = CM;
  }
  /* NODE_ONLY_END */
  if (!CM) throw new Error('CubeModel is required before CubeRenderer');

  var COLORS = {
    U: '#f5f6f8', D: '#ffd93b', R: '#e74c3c',
    L: '#f39c12', F: '#27ae60', B: '#2f80ed'
  };
  var FACE_OF_NORMAL = {
    '0,1,0':'U', '0,-1,0':'D', '1,0,0':'R',
    '-1,0,0':'L', '0,0,1':'F', '0,0,-1':'B'
  };
  var NORMAL_OF_FACE = {
    U:[0,1,0], D:[0,-1,0], R:[1,0,0], L:[-1,0,0], F:[0,0,1], B:[0,0,-1]
  };
  var NORMALS = [[0,1,0],[0,-1,0],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1]];

  function hexToRgb(hex) {
    return [parseInt(hex.slice(1,3),16), parseInt(hex.slice(3,5),16), parseInt(hex.slice(5,7),16)];
  }
  function shade(hex, f) {
    var c = hexToRgb(hex);
    return 'rgb(' + Math.max(0, Math.min(255, Math.round(c[0]*f))) + ',' +
      Math.max(0, Math.min(255, Math.round(c[1]*f))) + ',' +
      Math.max(0, Math.min(255, Math.round(c[2]*f))) + ')';
  }
  function dot(a,b) { return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]; }
  function norm(v) {
    var l = Math.sqrt(v[0]*v[0]+v[1]*v[1]+v[2]*v[2]) || 1;
    return [v[0]/l,v[1]/l,v[2]/l];
  }
  function axisRotation(axis, angle) {
    var c = Math.cos(angle), s = Math.sin(angle);
    if (axis === 'x') return [1,0,0, 0,c,-s, 0,s,c];
    if (axis === 'y') return [c,0,s, 0,1,0, -s,0,c];
    return [c,-s,0, s,c,0, 0,0,1];
  }

  // Turn a Singmaster move into the rigid layer animation that renders it:
  // axis ('x'|'y'|'z'), layer coordinate (+1 / -1) and the signed target angle
  // (quarter turn: -90deg for U/R/F, +90deg for D/L/B, double = 180deg).
  // At angle === target the animated transform is EXACTLY CubeModel.applyMove.
  function animationForMove(move) {
    var p = CM.parseMove(move);
    if (!p) return null;
    var base = (p.face === 'U' || p.face === 'R' || p.face === 'F') ? -Math.PI / 2 : Math.PI / 2;
    var target = p.amount === 1 ? base : (p.amount === 3 ? -base : base * 2);
    var def = CM.moveDefs[p.face];
    return { move: p.name, face: p.face, axis: def.axis, layer: def.layer, target: target };
  }

  // Pure per-cubie render state for a (possibly in-flight) layer animation.
  // Only cubies whose coordinate along the animation axis equals the layer
  // are rotated by axisRotation(axis, angle); everything else is untouched.
  function animatedCubies(cube, anim) {
    var cubies = cube.getCubies();
    var out = new Array(cubies.length);
    if (!anim) {
      for (var i = 0; i < cubies.length; i++) out[i] = { pos: cubies[i].pos, rot: cubies[i].rot };
      return out;
    }
    var axisIndex = anim.axis === 'x' ? 0 : (anim.axis === 'y' ? 1 : 2);
    var mat = axisRotation(anim.axis, anim.angle);
    for (var j = 0; j < cubies.length; j++) {
      var cu = cubies[j];
      if (cu.pos[axisIndex] === anim.layer) {
        out[j] = { pos: CM.mulVec(mat, cu.pos), rot: CM.mul3(mat, cu.rot) };
      } else {
        out[j] = { pos: cu.pos, rot: cu.rot };
      }
    }
    return out;
  }
  function viewNormal(n, view) {
    var cy = Math.cos(view.yaw), sy = Math.sin(view.yaw);
    var x1 = n[0]*cy + n[2]*sy;
    var z1 = -n[0]*sy + n[2]*cy;
    var cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
    var y2 = n[1]*cp - z1*sp;
    var z2 = n[1]*sp + z1*cp;
    return [x1,y2,z2];
  }
  function projectPoint(p, view, w, h) {
    var cy = Math.cos(view.yaw), sy = Math.sin(view.yaw);
    var x1 = p[0]*cy + p[2]*sy;
    var z1 = -p[0]*sy + p[2]*cy;
    var cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
    var y2 = p[1]*cp - z1*sp;
    var z2 = p[1]*sp + z1*cp;
    var cam = view.distance - z2;
    if (cam < 0.75) cam = 0.75;
    var scale = view.focal / cam;
    return {
      x: w * 0.5 + x1 * scale,
      y: h * 0.5 - y2 * scale,
      z: z2,
      scale: scale
    };
  }
  function pointInPoly(pt, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i].x, yi = poly[i].y;
      var xj = poly[j].x, yj = poly[j].y;
      if (((yi > pt.y) !== (yj > pt.y)) &&
          (pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  // WCA 4d1：模型、打乱、键盘和三维呈现统一使用白上、绿前。
  // CFOP/LBL 内部会临时旋转到白底坐标计算，输出再映射回本视图。
  function isLogoFacelet(faceName, pos) {
    return faceName === 'U' && pos[0] === 0 && pos[1] === 1 && pos[2] === 0;
  }

  // 白面（U）中心上的 "zongwave" 标记。WCA 3l1：logo 只允许在中心块上。
  // 这是纯绘制层，贴纸的 color 字段（颜色身份）不参与、也不会被改写。
  var LOGO_TEXT = 'zongwave';
  function drawLogo(ctx, pts) {
    // 贴纸四角顺序: p1=+u+v, p2=-u+v, p3=-u-v, p4=+u-v ⇒ p3=(0,0)、p4=(1,0)、p2=(0,1)
    var ox = pts[2].x, oy = pts[2].y;
    var ux = pts[3].x - ox, uy = pts[3].y - oy;
    var vx = pts[1].x - ox, vy = pts[1].y - oy;
    var su = Math.sqrt(ux * ux + uy * uy);
    var sv = Math.sqrt(vx * vx + vy * vy);
    if (su < 9 || sv < 9) return;                 // 太小时不画，避免糊成一团
    var cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4;
    var cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;
    var px = Math.max(6, Math.min(su, sv) * 0.155);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(uy, ux));
    ctx.scale(1, sv / su);                        // 透视压缩（一阶近似）
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 ' + px.toFixed(1) + 'px "Segoe UI", "Microsoft YaHei", Arial, sans-serif';
    ctx.fillStyle = 'rgba(22,44,86,0.78)';
    ctx.fillText(LOGO_TEXT, 0, 0);
    ctx.restore();
  }

  function tangentBasis(n) {
    if (Math.abs(n[0]) > 0.5) return [[0,0,1],[0,1,0]];
    if (Math.abs(n[1]) > 0.5) return [[1,0,0],[0,0,1]];
    return [[1,0,0],[0,1,0]];
  }
  // Sorted sticker colours = cubie identity (same key the lesson targets use).
  function cubieColorKey(cu) {
    var out = [];
    for (var i = 0; i < cu.stickers.length; i++) out.push(cu.stickers[i].color);
    return out.sort().join('');
  }
  function stickerColor(cube, cu, rot, normal) {
    for (var i = 0; i < cu.stickers.length; i++) {
      var wn = CM.mulVec(rot, cu.stickers[i].local);
      if (Math.abs(wn[0]-normal[0]) < 0.01 && Math.abs(wn[1]-normal[1]) < 0.01 && Math.abs(wn[2]-normal[2]) < 0.01) {
        return cu.stickers[i].color;
      }
    }
    return null;
  }

  function CubeRenderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.pickFaces = [];
    this.buttons = [];
    this.resize();
  }

  CubeRenderer.prototype.resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(rect.width));
    var h = Math.max(1, Math.round(rect.height));
    this.dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    this.width = w;
    this.height = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  };

  CubeRenderer.prototype.draw = function (cube, opts) {
    opts = opts || {};
    var ctx = this.ctx;
    var w = this.width, h = this.height;
    var view = opts.view || { yaw:-0.6, pitch:0.42, distance:7.2 };
    if (!view.focal) view.focal = Math.min(w, h) * 1.15;
    this.pickFaces = [];
    this.buttons = [];
    this.highlighted = [];
    this.lastView = view;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // subtle background and solved glow
    var bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0d1524');
    bg.addColorStop(0.55, '#0a101b');
    bg.addColorStop(1, '#060a11');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    var solved = opts.solved || cube.isSolved();
    if (solved) {
      var pulse = 0.5 + 0.5 * Math.sin((opts.now || Date.now()) / 420);
      var g = ctx.createRadialGradient(w*0.5, h*0.48, 10, w*0.5, h*0.48, Math.min(w,h)*0.52);
      g.addColorStop(0, 'rgba(255,215,64,' + (0.16 + pulse*0.14).toFixed(3) + ')');
      g.addColorStop(0.55, 'rgba(64,196,255,0.08)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.shadowColor = '#ffd94a';
      ctx.shadowBlur = 28 + pulse * 22;
      ctx.strokeStyle = 'rgba(255,219,74,' + (0.25 + pulse*0.25).toFixed(3) + ')';
      ctx.lineWidth = 2;
      var cy = h * 0.5, rad = Math.min(w,h) * 0.30;
      ctx.beginPath();
      ctx.arc(w*0.5, cy, rad, 0, Math.PI*2);
      ctx.stroke();
      ctx.restore();
    }

    var anim = opts.animation || null;
    var half = 0.455;
    var faces = [];
    var cubies = cube.getCubies();
    var animStates = animatedCubies(cube, anim);

    // Lesson highlight: cubies are matched by identity (sticker colour set)
    // so the glow follows the target piece while it is being animated; slots
    // are matched by the discrete home position of the cubie.
    var hl = opts.highlight || null;
    var hlPieces = {}, hlSlots = {};
    if (hl) {
      var hc = hl.cubies || [];
      for (var hi = 0; hi < hc.length; hi++) hlPieces[hc[hi]] = 1;
      var hsp = hl.slots || [];
      for (var hj = 0; hj < hsp.length; hj++) hlSlots[hsp[hj][0] + ',' + hsp[hj][1] + ',' + hsp[hj][2]] = 1;
    }

    for (var ci = 0; ci < cubies.length; ci++) {
      var cu = cubies[ci];
      var pos = animStates[ci].pos;
      var rot = animStates[ci].rot;
      for (var sj = 0; sj < cu.stickers.length; sj++) {
        var st = cu.stickers[sj];
        var n = CM.mulVec(rot, st.local);
        var vn = viewNormal(n, view);
        if (vn[2] <= 0.015) continue;
        var center = [pos[0], pos[1], pos[2]];
        var fc = [center[0] + n[0]*half, center[1] + n[1]*half, center[2] + n[2]*half];
        var tb = tangentBasis(n);
        var u = tb[0], v = tb[1];
        var p1 = projectPoint([fc[0]+u[0]*half+v[0]*half, fc[1]+u[1]*half+v[1]*half, fc[2]+u[2]*half+v[2]*half], view, w, h);
        var p2 = projectPoint([fc[0]-u[0]*half+v[0]*half, fc[1]-u[1]*half+v[1]*half, fc[2]-u[2]*half+v[2]*half], view, w, h);
        var p3 = projectPoint([fc[0]-u[0]*half-v[0]*half, fc[1]-u[1]*half-v[1]*half, fc[2]-u[2]*half-v[2]*half], view, w, h);
        var p4 = projectPoint([fc[0]+u[0]*half-v[0]*half, fc[1]+u[1]*half-v[1]*half, fc[2]+u[2]*half-v[2]*half], view, w, h);
        var faceName = FACE_OF_NORMAL[Math.round(n[0])+','+Math.round(n[1])+','+Math.round(n[2])];
        var light = norm([-0.45, 0.8, 0.55]);
        var intensity = 0.62 + 0.38 * Math.max(0, dot(n, light));
        faces.push({
          pts:[p1,p2,p3,p4],
          depth:(p1.z+p2.z+p3.z+p4.z)*0.25,
          color:st.color,
          fill:shade(COLORS[st.color] || '#666666', intensity),
          face:faceName,
          pos:cu.pos.slice(),
          normal:n.slice(),
          ckey:cubieColorKey(cu),
          hlPiece:!!hlPieces[cubieColorKey(cu)],
          hlSlot:!!hlSlots[cu.pos[0] + ',' + cu.pos[1] + ',' + cu.pos[2]],
          // logo 只贴一块：白中心 = model 的 D 中心（pos 恒为 [0,-1,0]）
          logo: isLogoFacelet(faceName, cu.pos)
        });
      }
    }

    faces.sort(function (a,b) { return a.depth - b.depth; });
    for (var fi = 0; fi < faces.length; fi++) {
      var fa = faces[fi];
      var pts = fa.pts;
      var cx = (pts[0].x+pts[1].x+pts[2].x+pts[3].x)/4;
      var cy = (pts[0].y+pts[1].y+pts[2].y+pts[3].y)/4;
      var inset = 0.86;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
      ctx.lineTo(pts[2].x, pts[2].y);
      ctx.lineTo(pts[3].x, pts[3].y);
      ctx.closePath();
      ctx.fillStyle = '#05080c';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.beginPath();
      var ip = [];
      for (var k = 0; k < 4; k++) {
        var ix = cx + (pts[k].x - cx) * inset;
        var iy = cy + (pts[k].y - cy) * inset;
        ip.push({ x: ix, y: iy });
        if (k === 0) ctx.moveTo(ix, iy); else ctx.lineTo(ix, iy);
      }
      ctx.closePath();
      ctx.fillStyle = fa.fill;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (fa.logo) drawLogo(ctx, ip);     // 白中心上的 "zongwave" 标记（WCA 3l1：只在中心块）
      ctx.restore();
      if (fa.hlPiece || fa.hlSlot) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ip[0].x, ip[0].y);
        for (var hq = 1; hq < 4; hq++) ctx.lineTo(ip[hq].x, ip[hq].y);
        ctx.closePath();
        ctx.shadowColor = fa.hlPiece ? '#ffd94a' : '#48c6ef';
        ctx.shadowBlur = fa.hlPiece ? 18 : 10;
        ctx.strokeStyle = fa.hlPiece ? 'rgba(255,225,98,0.95)' : 'rgba(96,203,255,0.82)';
        ctx.lineWidth = fa.hlPiece ? 2.6 : 1.8;
        ctx.stroke();
        ctx.restore();
        this.highlighted.push({ ckey: fa.ckey, pos: fa.pos, kind: fa.hlPiece ? 'piece' : 'slot' });
      }
      this.pickFaces.push({
        pts:pts, depth:fa.depth, face:fa.face, pos:fa.pos, normal:fa.normal
      });
    }

    this.drawSelection(cube, opts, view, w, h);

    if (opts.confetti && opts.confetti.length) {
      this.drawConfetti(opts.confetti);
    }
  };

  CubeRenderer.prototype.drawSelection = function (cube, opts, view, w, h) {
    var face = opts.selectedFace;
    if (!face || !NORMAL_OF_FACE[face]) return;
    var ctx = this.ctx;
    var n = NORMAL_OF_FACE[face];
    var tb = tangentBasis(n);
    var plane = 1.50;
    var span = 1.46;
    var c = [n[0]*plane, n[1]*plane, n[2]*plane];
    var u = tb[0], v = tb[1];
    var pts = [];
    var signs = [[1,1],[-1,1],[-1,-1],[1,-1]];
    for (var i = 0; i < 4; i++) {
      var p = [
        c[0] + u[0]*span*signs[i][0] + v[0]*span*signs[i][1],
        c[1] + u[1]*span*signs[i][0] + v[1]*span*signs[i][1],
        c[2] + u[2]*span*signs[i][0] + v[2]*span*signs[i][1]
      ];
      pts.push(projectPoint(p, view, w, h));
    }
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var j = 1; j < 4; j++) ctx.lineTo(pts[j].x, pts[j].y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,218,74,0.075)';
    ctx.fill();
    ctx.shadowColor = '#ffd94a';
    ctx.shadowBlur = 18;
    ctx.strokeStyle = 'rgba(255,225,98,0.92)';
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.restore();

    var center = projectPoint([n[0]*1.56, n[1]*1.56, n[2]*1.56], view, w, h);
    var t2 = projectPoint([n[0]*1.56 + u[0]*0.7, n[1]*1.56 + u[1]*0.7, n[2]*1.56 + u[2]*0.7], view, w, h);
    var dx = t2.x - center.x, dy = t2.y - center.y;
    var len = Math.sqrt(dx*dx + dy*dy);
    if (len < 0.01) { dx = 1; dy = 0; } else { dx /= len; dy /= len; }
    var out = projectPoint([n[0]*2.1, n[1]*2.1, n[2]*2.1], view, w, h);
    var ox = out.x - center.x, oy = out.y - center.y;
    var olen = Math.sqrt(ox*ox + oy*oy);
    if (olen > 0.01) { ox = ox / olen * 8; oy = oy / olen * 8; } else { ox = 0; oy = 0; }
    var r = Math.max(17, Math.min(w, h) * 0.033);
    var gap = r * 2.35;
    var positions = [
      { x: center.x + dx*gap + ox, y: center.y + dy*gap + oy, dir:'cw' },
      { x: center.x - dx*gap + ox, y: center.y - dy*gap + oy, dir:'ccw' }
    ];
    for (var bi = 0; bi < positions.length; bi++) {
      var b = positions[bi];
      this.drawArrowButton(b.x, b.y, r, b.dir, face);
      this.buttons.push({ x:b.x, y:b.y, r:r, face:face, dir:b.dir, type:'button' });
    }
  };

  CubeRenderer.prototype.drawArrowButton = function (x, y, r, dir, face) {
    var ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI*2);
    ctx.fillStyle = 'rgba(9,15,26,0.95)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,222,96,0.88)';
    ctx.lineWidth = 2;
    ctx.stroke();
    var a0, a1, arrowA;
    if (dir === 'cw') { a0 = -2.35; a1 = 0.55; arrowA = a1; }
    else { a0 = 2.35; a1 = -0.55; arrowA = a1; }
    ctx.beginPath();
    if (dir === 'cw') ctx.arc(x, y, r*0.62, a0, a1, false);
    else ctx.arc(x, y, r*0.62, a0, a1, true);
    ctx.strokeStyle = '#ffd94a';
    ctx.lineWidth = Math.max(2.2, r*0.14);
    ctx.lineCap = 'round';
    ctx.stroke();
    var tipX = x + Math.cos(arrowA) * r*0.62;
    var tipY = y + Math.sin(arrowA) * r*0.62;
    var tang = dir === 'cw' ? arrowA + Math.PI/2 : arrowA - Math.PI/2;
    var ah = r * 0.34;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX + Math.cos(tang + 0.55)*ah, tipY + Math.sin(tang + 0.55)*ah);
    ctx.lineTo(tipX + Math.cos(tang - 0.55)*ah, tipY + Math.sin(tang - 0.55)*ah);
    ctx.closePath();
    ctx.fillStyle = '#ffd94a';
    ctx.fill();
    ctx.restore();
  };

  CubeRenderer.prototype.drawConfetti = function (list) {
    var ctx = this.ctx;
    ctx.save();
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p.life <= 0) continue;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size * 0.62);
    }
    ctx.restore();
  };

  CubeRenderer.prototype.hitTest = function (x, y) {
    for (var i = 0; i < this.buttons.length; i++) {
      var b = this.buttons[i];
      var dx = x - b.x, dy = y - b.y;
      if (dx*dx + dy*dy <= (b.r + 4) * (b.r + 4)) {
        return { type:'button', face:b.face, dir:b.dir };
      }
    }
    var list = this.pickFaces.slice().sort(function (a,b) { return b.depth - a.depth; });
    for (var j = 0; j < list.length; j++) {
      if (pointInPoly({x:x,y:y}, list[j].pts)) {
        return { type:'face', face:list[j].face, pos:list[j].pos, normal:list[j].normal };
      }
    }
    return null;
  };

  CubeRenderer.prototype.project = function (p, view) {
    return projectPoint(p, view || this.lastView || {yaw:-0.6,pitch:0.42,distance:7.2,focal:Math.min(this.width,this.height)*1.15}, this.width, this.height);
  };

  CubeRenderer.colors = COLORS;
  CubeRenderer.faceNormals = NORMAL_OF_FACE;
  CubeRenderer.defaultView = { yaw:-0.62, pitch:0.42, distance:7.2 };
  CubeRenderer.logoFace = 'U';
  CubeRenderer.logoText = LOGO_TEXT;
  CubeRenderer.viewNormal = viewNormal;
  CubeRenderer.isLogoFacelet = isLogoFacelet;
  CubeRenderer.animationForMove = animationForMove;
  CubeRenderer.animatedCubies = animatedCubies;
  CubeRenderer.axisRotation = axisRotation;
  CubeRenderer.cubieColorKey = cubieColorKey;
  root.CubeRenderer = CubeRenderer;
  /* NODE_ONLY_START */
  if (typeof module !== 'undefined') module.exports = { CubeRenderer: CubeRenderer };
  /* NODE_ONLY_END */
})(typeof globalThis !== 'undefined' ? globalThis : this);
