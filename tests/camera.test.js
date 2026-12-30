'use strict';
// Browser-side physical cube scanning (Issue #4): colour classification,
// 3x3 frame sampling, photo -> model orientation mapping, six-face assembly
// and the full 3x3 legality gate.  All tests use synthetic RGBA frames (no
// DOM / no real camera) so they run under Node; the real getUserMedia path
// is exercised in the browser UI.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const { CubeLesson } = require('../src/lesson.js');
const { RandomState } = require('../src/scramble.js');

// ---------------------------------------------------------------------------
// Synthetic "camera frame" renderer (pure JS RGBA buffer):
//   background + plastic face body + 3x3 stickers inside a (optionally
//   rotated) quad, horizontal lighting gradient, colour cast, gloss
//   highlight, finger occlusion, box blur and additive noise.
// ---------------------------------------------------------------------------
const STICKER_RGB = { U: [245, 245, 245], D: [250, 215, 0], F: [0, 165, 80], B: [0, 80, 190], L: [255, 120, 0], R: [205, 25, 35] };

function bil(q, u, v) {
  const tx = q[0][0] + (q[1][0] - q[0][0]) * u, ty = q[0][1] + (q[1][1] - q[0][1]) * u;
  const bx = q[3][0] + (q[2][0] - q[3][0]) * u, by = q[3][1] + (q[2][1] - q[3][1]) * u;
  return [tx + (bx - tx) * v, ty + (by - ty) * v];
}
function inQuad(px, py, q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    const cr = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
    if (Math.abs(cr) < 1e-9) continue;
    const s = cr > 0 ? 1 : -1;
    if (!sign) sign = s; else if (s !== sign) return false;
  }
  return true;
}
function fillQuad(buf, w, h, q, rgb) {
  const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(w - 1, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(h - 1, Math.ceil(Math.max(...ys)));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!inQuad(x + 0.5, y + 0.5, q)) continue;
      const o = (y * w + x) * 3;
      buf[o] = rgb[0]; buf[o + 1] = rgb[1]; buf[o + 2] = rgb[2];
    }
  }
}
function boxBlur(buf, w, h, r) {
  if (r <= 0) return;
  const tmp = new Float32Array(buf.length);
  for (let pass = 0; pass < 2; pass++) {
    const src = pass === 0 ? buf : tmp, dst = pass === 0 ? tmp : buf;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sr = 0, sg = 0, sb = 0, n = 0;
        for (let d = -r; d <= r; d++) {
          const xx = pass === 0 ? Math.min(w - 1, Math.max(0, x + d)) : x;
          const yy = pass === 0 ? y : Math.min(h - 1, Math.max(0, y + d));
          const o = (yy * w + xx) * 3;
          sr += src[o]; sg += src[o + 1]; sb += src[o + 2]; n++;
        }
        const o = (y * w + x) * 3;
        dst[o] = sr / n; dst[o + 1] = sg / n; dst[o + 2] = sb / n;
      }
    }
  }
}
function rotQuad(cx, cy, half, deg) {
  const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return [[-half, -half], [half, -half], [half, half], [-half, half]]
    .map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}
function makeFrame(opts) {
  const w = opts.width || 240, h = opts.height || 180;
  const buf = new Float32Array(w * h * 3);
  const bg = opts.bg || [38, 44, 56];
  for (let i = 0; i < w * h; i++) { buf[i * 3] = bg[0]; buf[i * 3 + 1] = bg[1]; buf[i * 3 + 2] = bg[2]; }
  const q = opts.quad || [[60, 30], [180, 30], [180, 150], [60, 150]];
  fillQuad(buf, w, h, q, [28, 28, 32]);
  const push = 0.085;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const u0 = j / 3 + push / 3, u1 = (j + 1) / 3 - push / 3;
      const v0 = i / 3 + push / 3, v1 = (i + 1) / 3 - push / 3;
      const cq = [bil(q, u0, v0), bil(q, u1, v0), bil(q, u1, v1), bil(q, u0, v1)];
      const tok = opts.tokens[i * 3 + j];
      fillQuad(buf, w, h, cq, Array.isArray(tok) ? tok : (STICKER_RGB[tok] || [128, 128, 128]));
    }
  }
  const l0 = opts.light0 == null ? 0.8 : opts.light0, l1 = opts.light1 == null ? 1.08 : opts.light1;
  const cast = opts.cast || [1, 1, 1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = l0 + (l1 - l0) * (x / w);
      const o = (y * w + x) * 3;
      buf[o] = Math.min(255, buf[o] * l * cast[0]);
      buf[o + 1] = Math.min(255, buf[o + 1] * l * cast[1]);
      buf[o + 2] = Math.min(255, buf[o + 2] * l * cast[2]);
    }
  }
  if (opts.gloss) {
    const g = opts.gloss;
    const sig = Math.max(1, g.r * 0.5);
    for (let y = Math.max(0, g.y - g.r); y < Math.min(h, g.y + g.r); y++) {
      for (let x = Math.max(0, g.x - g.r); x < Math.min(w, g.x + g.r); x++) {
        const d2 = (x - g.x) * (x - g.x) + (y - g.y) * (y - g.y);
        const a = g.k * Math.exp(-d2 / (2 * sig * sig));
        const o = (y * w + x) * 3;
        buf[o] = Math.min(255, buf[o] + a);
        buf[o + 1] = Math.min(255, buf[o + 1] + a);
        buf[o + 2] = Math.min(255, buf[o + 2] + a);
      }
    }
  }
  if (opts.finger) {
    const fg = opts.finger;
    const col = fg.color || [205, 150, 120];
    for (let y = Math.max(0, fg.y - fg.ry); y < Math.min(h, fg.y + fg.ry); y++) {
      for (let x = Math.max(0, fg.x - fg.rx); x < Math.min(w, fg.x + fg.rx); x++) {
        const dx = (x - fg.x) / fg.rx, dy = (y - fg.y) / fg.ry;
        if (dx * dx + dy * dy > 1) continue;
        const o = (y * w + x) * 3;
        buf[o] = col[0]; buf[o + 1] = col[1]; buf[o + 2] = col[2];
      }
    }
  }
  if (opts.blur) boxBlur(buf, w, h, opts.blur);
  if (opts.noise) {
    let s = opts.seed || 1;
    const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s / 0x7fffffff) * 2 - 1; };
    for (let i = 0; i < w * h * 3; i++) buf[i] = Math.max(0, Math.min(255, buf[i] + rnd() * opts.noise));
  }
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = buf[i * 3]; rgba[i * 4 + 1] = buf[i * 3 + 1]; rgba[i * 4 + 2] = buf[i * 3 + 2]; rgba[i * 4 + 3] = 255;
  }
  return { rgba, width: w, height: h };
}

function scrambleCube(seed, nth) {
  const rng = RandomState.mulberry32(seed);
  let draw = null;
  for (let i = 0; i <= (nth || 0); i++) draw = RandomState.scramble({ rng });
  const c = new CubeModel();
  c.applySequence(draw.moves);
  return { cube: c, moves: draw.moves };
}
function flatFacelets(cube) {
  const fl = cube.getFacelets();
  const out = {};
  for (const f of CubeCamera.FACE_ORDER) out[f] = fl[f][0].concat(fl[f][1], fl[f][2]);
  return out;
}
function modelFacesFromPhoto(photo, upHints) {
  const out = {};
  for (const f of CubeCamera.FACE_ORDER) {
    out[f] = CubeCamera.photoToModelGrid(f, photo[f], (upHints && upHints[f]) || CubeCamera.GUIDE_UP[f]);
  }
  return out;
}
function scaleRgb(rgb, scale, cast) {
  return {
    r: Math.round(Math.min(255, rgb[0] * scale * cast[0])),
    g: Math.round(Math.min(255, rgb[1] * scale * cast[1])),
    b: Math.round(Math.min(255, rgb[2] * scale * cast[2]))
  };
}
function gridFor(face, putCenter) {
  const others = CubeCamera.FACE_ORDER.filter((f) => f !== (putCenter || face));
  const grid = [];
  for (let i = 0; i < 9; i++) {
    if (i === 4) grid.push(putCenter || face);
    else grid.push(others[(i + (i > 4 ? -1 : 0)) % others.length]);
  }
  return grid;
}


// ---------------------------------------------------------------------------
// 1) Colour space + centre-calibrated classification
// ---------------------------------------------------------------------------
test('camera: HSV conversion, saturation rules and reference colours', () => {
  const { rgbToHsv, classifyRgb, classifyHsv } = CubeCamera;
  const red = rgbToHsv(255, 0, 0);
  assert.equal(Math.round(red.h), 0); assert.equal(red.s, 1); assert.equal(red.v, 1);
  assert.equal(Math.round(rgbToHsv(0, 255, 0).h), 120);
  assert.equal(Math.round(rgbToHsv(0, 0, 255).h), 240);
  const white = rgbToHsv(255, 255, 255);
  assert.equal(white.s, 0); assert.equal(white.v, 1);
  const yellow = rgbToHsv(250, 215, 0);
  assert.ok(yellow.h > 45 && yellow.h < 60, 'yellow hue ' + yellow.h);
  const black = rgbToHsv(0, 0, 0);
  assert.equal(black.v, 0); assert.equal(black.s, 0);
  // non sticker colours -> null
  assert.equal(classifyHsv(rgbToHsv(150, 150, 150)).color, null, 'grey');
  assert.equal(classifyHsv(rgbToHsv(120, 120, 120)).color, null, 'dark grey');
  assert.equal(classifyHsv(rgbToHsv(30, 30, 30)).color, null, 'near black');
  assert.equal(classifyHsv(rgbToHsv(255, 0, 255)).color, null, 'magenta');
  assert.equal(classifyHsv(rgbToHsv(160, 0, 255)).color, null, 'purple');
  // the 6 sticker references classify with good confidence
  for (const tok of CubeCamera.COLORS) {
    const c = STICKER_RGB[tok];
    const res = classifyRgb({ r: c[0], g: c[1], b: c[2] }, [1, 1, 1]);
    assert.equal(res.color, tok, 'reference ' + tok);
    assert.ok(res.confidence > 0.5, tok + ' confidence ' + res.confidence);
  }
  // white balance gain maps a cast white to white
  const castWhite = { r: 255, g: 220, b: 170 };
  const gain = CubeCamera.calibrateCenter(castWhite, 'U').whiteBalance;
  assert.ok(gain && gain.length === 3);
  const adj = CubeCamera.applyGain(castWhite, gain);
  assert.ok(Math.abs(adj.r - adj.g) <= 2 && Math.abs(adj.g - adj.b) <= 2, 'white balanced: ' + [adj.r, adj.g, adj.b]);
});

test('camera: centre calibration handles brightness, cast and global white balance', () => {
  const { classifyFace, calibrateCenter, FACE_ORDER } = CubeCamera;
  // multiplicative brightness: calibration normalises value and keeps hue/sat
  for (const face of FACE_ORDER) {
    const grid = gridFor(face);
    for (const scale of [0.45, 0.65, 1.0, 1.25]) {
      const samples = grid.map((tok) => scaleRgb(STICKER_RGB[tok], scale, [1, 1, 1]));
      const res = classifyFace(samples, face);
      assert.deepEqual(res.colors, grid, face + ' @ brightness x' + scale);
      assert.equal(res.centerOk, true);
      assert.ok(res.confidences.every((c) => c > 0.4));
    }
  }
  // mild cast: per-face calibration is enough
  {
    const cast = [1.15, 1.0, 0.88];
    for (const face of FACE_ORDER) {
      const grid = gridFor(face);
      const samples = grid.map((tok) => scaleRgb(STICKER_RGB[tok], 0.65, cast));
      assert.deepEqual(classifyFace(samples, face).colors, grid, face + ' mild cast');
    }
  }
  // strong cast: the white centre of the U face supplies a global white balance
  {
    const cast = [1.3, 1.0, 0.75];
    const uGrid = gridFor('U');
    const uRes = classifyFace(uGrid.map((tok) => scaleRgb(STICKER_RGB[tok], 0.6, cast)), 'U');
    assert.deepEqual(uRes.colors, uGrid, 'U face with strong cast');
    assert.ok(uRes.whiteBalance, 'white centre must produce a white balance gain');
    for (const face of FACE_ORDER) {
      const grid = gridFor(face);
      const samples = grid.map((tok) => scaleRgb(STICKER_RGB[tok], 0.6, cast));
      const res = classifyFace(samples, face, { whiteBalance: uRes.whiteBalance });
      assert.deepEqual(res.colors, grid, face + ' strong cast + white balance');
    }
  }
  // centre must match the expected face
  {
    const grid = gridFor('F');
    const res = classifyFace(grid.map((tok) => scaleRgb(STICKER_RGB[tok], 1, [1, 1, 1])), 'U');
    assert.equal(res.centerOk, false, 'F face centre is not U');
    assert.equal(res.centerColor, 'F');
  }
  // white-like centre is detected without a face hint; coloured centre only scales brightness
  const wb = calibrateCenter({ r: 200, g: 205, b: 210 }, 'F');
  assert.ok(wb.whiteBalance, 'white-like centre treated as a white patch');
  const cb = calibrateCenter({ r: 0, g: 120, b: 60 }, 'F');
  assert.equal(cb.whiteBalance, null, 'coloured centre must not be used as a white patch');
  assert.ok(cb.gain[0] === cb.gain[1] && cb.gain[1] === cb.gain[2], 'coloured centre brightness gain is uniform');
  // low confidence / mixed cells are blanked out
  const mixed = gridFor('F').map((tok) => scaleRgb(STICKER_RGB[tok], 1, [1, 1, 1]));
  mixed[0].spread = 60;
  const mres = classifyFace(mixed, 'F');
  assert.equal(mres.colors[0], null, 'high-spread cell must be dropped');
  assert.equal(mres.uncertain[0], true);
});

// ---------------------------------------------------------------------------
// 2) 3x3 grid sampling + photo -> model orientation mapping
// ---------------------------------------------------------------------------
test('camera: sampleFaceGrid / sampleFaceQuad average the inner cell area', () => {
  const { sampleFaceGrid, sampleFaceQuad, quadFromRect } = CubeCamera;
  const W = 300, H = 300;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { rgba[i * 4] = 40; rgba[i * 4 + 1] = 40; rgba[i * 4 + 2] = 40; rgba[i * 4 + 3] = 255; }
  const blocks = [
    [250, 0, 0], [0, 250, 0], [0, 0, 250],
    [250, 250, 0], [250, 250, 250], [0, 250, 250],
    [250, 0, 250], [120, 120, 120], [10, 10, 10]
  ];
  const rect = { x: 60, y: 30, w: 180, h: 180 };
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const c = blocks[i * 3 + j];
      const x0 = Math.floor(rect.x + j * 60), y0 = Math.floor(rect.y + i * 60);
      for (let y = y0; y < y0 + 60; y++) {
        for (let x = x0; x < x0 + 60; x++) {
          const o = (y * W + x) * 4;
          rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2];
        }
      }
    }
  }
  const samples = sampleFaceGrid(rgba, W, H, rect);
  assert.equal(samples.length, 9);
  for (let k = 0; k < 9; k++) {
    assert.ok(Math.abs(samples[k].r - blocks[k][0]) <= 1, 'cell ' + k + ' r');
    assert.ok(Math.abs(samples[k].g - blocks[k][1]) <= 1, 'cell ' + k + ' g');
    assert.ok(Math.abs(samples[k].b - blocks[k][2]) <= 1, 'cell ' + k + ' b');
    assert.equal(samples[k].spread, 0, 'uniform block has no spread');
    assert.equal(samples[k].n, 49, '7x7 samples per cell');
  }
  // non-square rect and offset still sample the right cells
  const rect2 = { x: 40, y: 20, w: 160, h: 120 };
  const rgba2 = new Uint8ClampedArray(240 * 180 * 4);
  for (let i = 0; i < 240 * 180; i++) rgba2[i * 4 + 3] = 255;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const c = blocks[(i * 3 + j + 3) % 9];
      for (let y = Math.floor(rect2.y + i * 40); y < Math.floor(rect2.y + (i + 1) * 40); y++) {
        for (let x = Math.floor(rect2.x + j * (160 / 3)); x < Math.floor(rect2.x + (j + 1) * (160 / 3)); x++) {
          const o = (y * 240 + x) * 4;
          rgba2[o] = c[0]; rgba2[o + 1] = c[1]; rgba2[o + 2] = c[2];
        }
      }
    }
  }
  const s2 = sampleFaceGrid(rgba2, 240, 180, rect2);
  for (let k = 0; k < 9; k++) {
    const want = blocks[(k + 3) % 9];
    assert.ok(Math.abs(s2[k].r - want[0]) <= 3, 'rect2 cell ' + k + ' r=' + s2[k].r + ' want ' + want[0]);
    assert.ok(Math.abs(s2[k].b - want[2]) <= 3, 'rect2 cell ' + k + ' b=' + s2[k].b + ' want ' + want[2]);
  }
  // transparent pixels are skipped; missing coverage yields n = 0
  const rgba3 = new Uint8ClampedArray(120 * 120 * 4);
  const s3 = sampleFaceQuad(rgba3, 120, 120, quadFromRect({ x: 0, y: 0, w: 120, h: 120 }));
  assert.equal(s3[0].n, 0, 'fully transparent frame gives empty samples');
  // rotated quad sampling matches the same blocks
  const rq = rotQuad(150, 120, 90, 15);
  const rotated = makeFrame({ width: 300, height: 240, tokens: blocks.map((c) => 'U'), quad: rq });
  const s4 = sampleFaceQuad(rotated.rgba, 300, 240, rq);
  assert.ok(s4.every((s) => s.n > 0 && s.spread < 4), 'rotated quad samples are uniform');
});

test('camera: photo <-> model orientation mapping matches CubeModel facelets', () => {
  const { photoToModelIndex, photoToModelGrid, modelToPhotoGrid, GUIDE_UP, FACE_ORDER } = CubeCamera;
  // U and D charts are mirrored relative to a physical photo with the guided
  // up-face; the four side faces are identity.
  assert.deepEqual(photoToModelIndex('U'), [2, 1, 0, 5, 4, 3, 8, 7, 6]);
  assert.deepEqual(photoToModelIndex('D'), [6, 7, 8, 3, 4, 5, 0, 1, 2]);
  for (const f of ['F', 'B', 'L', 'R']) assert.deepEqual(photoToModelIndex(f), [0, 1, 2, 3, 4, 5, 6, 7, 8], f + ' identity');
  // centre always maps to centre
  for (const f of FACE_ORDER) assert.equal(photoToModelIndex(f)[4], 4);
  // round trip through the photo orientation for many scrambles
  const rng = RandomState.mulberry32(20261230);
  for (let i = 0; i < 12; i++) {
    const draw = RandomState.scramble({ rng });
    const cube = new CubeModel();
    cube.applySequence(draw.moves);
    const fl = cube.getFacelets();
    for (const face of FACE_ORDER) {
      const photo = modelToPhotoGrid(face, fl[face], GUIDE_UP[face]);
      assert.equal(photo.length, 9);
      assert.equal(photo[4], fl[face][1][1], 'centre preserved');
      const back = photoToModelGrid(face, photo, GUIDE_UP[face]);
      assert.deepEqual(back, fl[face], face + ' round trip');
    }
  }
  // rotateGrid / cycleColor helpers
  const g = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
  assert.deepEqual(CubeCamera.rotateGrid(g, 1), ['g', 'd', 'a', 'h', 'e', 'b', 'i', 'f', 'c']);
  assert.deepEqual(CubeCamera.rotateGrid(g, 4), g);
  assert.equal(CubeCamera.cycleColor(null), 'U');
  assert.equal(CubeCamera.cycleColor('U'), 'D');
  assert.equal(CubeCamera.cycleColor('R'), null);
});


// ---------------------------------------------------------------------------
// 3) Synthetic camera frames -> scan pipeline
// ---------------------------------------------------------------------------
test('camera: scanFrame recognises all six faces under light / cast / noise / rotation', () => {
  const { scanFrame, photoToModelGrid, GUIDE_UP, FACE_ORDER } = CubeCamera;
  const { cube } = scrambleCube(4242, 0);
  const fl = flatFacelets(cube);
  const rect = { x: 60, y: 30, w: 120, h: 120 };
  const quad = [[60, 30], [180, 30], [180, 150], [60, 150]];
  const variants = [
    ['clean', {}],
    ['dim', { light0: 0.4, light1: 0.55 }],
    ['bright', { light0: 1.1, light1: 1.3 }],
    ['warm cast', { cast: [1.3, 1.0, 0.75] }],
    ['cool cast', { cast: [0.82, 1.0, 1.25] }],
    ['noisy', { noise: 12, seed: 7 }],
    ['gloss', { gloss: { x: 120, y: 70, r: 30, k: 100 } }],
    ['dim+cast+noise', { light0: 0.5, light1: 0.62, cast: [1.25, 1.0, 0.82], noise: 8, seed: 3 }],
    ['mild blur', { blur: 3 }]
  ];
  let checked = 0;
  for (const face of FACE_ORDER) {
    const photo = CubeCamera.modelToPhotoGrid(face, fl[face], GUIDE_UP[face]);
    for (const [name, opts] of variants) {
      let wb = null;
      if (/cast/.test(name)) {
        // white balance from the U face's white centre (same lighting)
        const uPhoto = CubeCamera.modelToPhotoGrid('U', fl.U, GUIDE_UP.U);
        const uf = makeFrame(Object.assign({ tokens: uPhoto, quad }, opts));
        const ur = scanFrame(uf.rgba, uf.width, uf.height, { face: 'U', rect });
        assert.ok(ur.whiteBalance, 'U face provides a white balance');
        wb = ur.whiteBalance;
      }
      const fr = makeFrame(Object.assign({ tokens: photo, quad }, opts));
      const res = scanFrame(fr.rgba, fr.width, fr.height, { face, rect, whiteBalance: wb });
      assert.equal(res.ok, true, face + ' / ' + name + ' ok: ' + JSON.stringify(res.warnings));
      assert.equal(res.status, 'ok', face + ' / ' + name + ' status');
      assert.equal(res.needsConfirm, false, face + ' / ' + name + ' needsConfirm');
      assert.ok(res.lowConfidence.length === 0, face + ' / ' + name + ' no low-confidence cells');
      assert.ok(res.minConfidence >= CubeCamera.CONFIDENCE_MIN, face + ' / ' + name + ' minConfidence ' + res.minConfidence);
      assert.equal(res.face, face);
      assert.equal(res.centerOk, true, face + ' / ' + name + ' centre');
      assert.equal(res.detected, false, 'guided rect scan is not auto-detected');
      assert.deepEqual(res.photoColors, photo, face + ' / ' + name + ' photo grid');
      const model = photoToModelGrid(face, res.photoColors, GUIDE_UP[face]);
      assert.deepEqual(model.flat(), fl[face], face + ' / ' + name + ' model facelets');
      assert.equal(res.blurred, false, face + ' / ' + name + ' not blurred');
      assert.ok(res.warnings.length === 0, face + ' / ' + name + ' warnings: ' + res.warnings.join('|'));
      checked++;
    }
  }
  assert.equal(checked, 6 * variants.length);
  // blur and finger occlusion are flagged instead of being silently accepted
  {
    const photo = CubeCamera.modelToPhotoGrid('F', fl.F, GUIDE_UP.F);
    const blur = makeFrame({ tokens: photo, quad, blur: 6 });
    const bres = scanFrame(blur.rgba, blur.width, blur.height, { face: 'F', rect });
    assert.equal(bres.blurred, true, 'heavy blur must be flagged');
    assert.equal(bres.ok, false, 'blurred frame is not auto-accepted');
    assert.equal(bres.status, 'fail', 'blur is a recognition failure, not a review state');
    assert.ok(bres.warnings.some((w) => w.indexOf('模糊') >= 0), 'blur warning: ' + bres.warnings.join('|'));
    assert.deepEqual(bres.photoColors, photo, 'colours still readable to allow manual confirmation');

    const finger = makeFrame({ tokens: photo, quad, finger: { x: 160, y: 44, rx: 12, ry: 12 } });
    const fres = scanFrame(finger.rgba, finger.width, finger.height, { face: 'F', rect });
    const nulls = fres.photoColors.filter((c) => c === null).length;
    assert.equal(nulls, 1, 'the finger-covered cell is blank: ' + fres.photoColors.join(','));
    assert.equal(fres.ok, false, 'occluded frame is not auto-accepted');
    assert.equal(fres.status, 'fail', 'unclassified cell is a recognition failure');
    assert.ok(fres.warnings.some((w) => w.indexOf('遮挡') >= 0), 'occlusion warning: ' + fres.warnings.join('|'));
    // manual correction restores the exact face
    const fixed = fres.photoColors.slice();
    fixed[2] = photo[2];
    assert.deepEqual(fixed, photo, 'manual fix restores the ground truth grid');
    assert.equal(fres.blurred, false, 'occlusion must not be reported as blur');
  }
});

test('camera: auto face detection handles offset, rotated and small faces', () => {
  const { scanFrame, photoToModelGrid, GUIDE_UP } = CubeCamera;
  const { cube } = scrambleCube(777, 1);
  const fl = flatFacelets(cube);
  const face = 'R';
  const photo = CubeCamera.modelToPhotoGrid(face, fl[face], GUIDE_UP[face]);
  const quads = {
    centered: [[60, 30], [180, 30], [180, 150], [60, 150]],
    offset: [[40, 50], [150, 60], [140, 170], [30, 160]],
    rot12: rotQuad(120, 90, 60, 12),
    'rot-20': rotQuad(120, 90, 55, -20),
    small: [[90, 55], [160, 55], [160, 125], [90, 125]]
  };
  for (const [name, quad] of Object.entries(quads)) {
    const fr = makeFrame({ tokens: photo, quad });
    const res = scanFrame(fr.rgba, fr.width, fr.height, { face: 'auto', upFace: GUIDE_UP[face] });
    assert.equal(res.detected, true, name + ': face region detected');
    assert.equal(res.face, face, name + ': face inferred from centre colour');
    assert.equal(res.ok, true, name + ' ok: ' + JSON.stringify(res.warnings));
    assert.deepEqual(photoToModelGrid(face, res.photoColors, GUIDE_UP[face]).flat(), fl[face], name + ' facelets');
  }
  // a frame without a cube: detection fails, scan is rejected with a hint
  {
    const empty = makeFrame({ tokens: ['U','U','U','U','U','U','U','U','U'], quad: [[0, 0], [0, 0], [0, 0], [0, 0]] });
    for (let i = 0; i < empty.width * empty.height; i++) {
      empty.rgba[i * 4] = 30; empty.rgba[i * 4 + 1] = 34; empty.rgba[i * 4 + 2] = 42;
    }
    const det = CubeCamera.detectFaceRect(empty.rgba, empty.width, empty.height);
    assert.equal(det.found, false, 'uniform frame has no cube face');
    const res = scanFrame(empty.rgba, empty.width, empty.height, { face: 'U' });
    assert.equal(res.ok, false);
    assert.ok(res.warnings.length > 0);
  }
});

// ---------------------------------------------------------------------------
// 4) Six-face assembly, legality gate and CubeModel reconstruction
// ---------------------------------------------------------------------------
function solvedFaces() {
  const fl = flatFacelets(new CubeModel());
  return { U: fl.U.slice(), D: fl.D.slice(), F: fl.F.slice(), B: fl.B.slice(), L: fl.L.slice(), R: fl.R.slice() };
}
function cloneFaces(f) {
  const out = {};
  for (const k of CubeCamera.FACE_ORDER) out[k] = f[k].slice();
  return out;
}
test('camera: six-face assembly round-trip, solver and lesson integration', () => {
  const { assembleCube, modelToPhotoGrid, photoToModelGrid, GUIDE_UP, FACE_ORDER } = CubeCamera;
  for (let nth = 0; nth < 8; nth++) {
    const { cube } = scrambleCube(20261230, nth);
    const fl = cube.getFacelets();
    // simulate the UI: model facelets -> photo grids (guided) -> scan -> assemble
    const photo = {};
    for (const f of FACE_ORDER) photo[f] = modelToPhotoGrid(f, fl[f], GUIDE_UP[f]);
    const modelFaces = modelFacesFromPhoto(photo);
    const out = assembleCube(modelFaces);
    assert.equal(out.ok, true, 'scramble ' + nth + ': ' + out.errors.join(' | '));
    assert.equal(out.faceletString.length, 54);
    assert.equal(out.errors.length, 0);
    const rebuilt = CubeModel.fromState(out.state);
    const fl2 = rebuilt.getFacelets();
    for (const f of FACE_ORDER) {
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
        assert.equal(fl2[f][r][c], fl[f][r][c], 'rebuilt facelet ' + f + r + c);
      }
    }
    // the rebuilt state is solvable by the existing CFOP solver + lesson layer
    const res = CubeSolverCFOP.solve(out.state);
    assert.equal(res.ok, true, 'solver on rebuilt state');
    assert.equal(res.llPath, '1look');
    const solved = rebuilt.clone();
    solved.applySequence(res.moves);
    assert.equal(solved.isSolved(), true, 'solver moves solve the rebuilt state');
    const lesson = CubeLesson.build(rebuilt, res);
    assert.ok(lesson && lesson.source === 'raw' && lesson.mapping.valid, 'lesson builds on the rebuilt state');
  }
  // solved cube: accepted and reconstructed
  {
    const out = assembleCube(solvedFaces());
    assert.equal(out.ok, true);
    assert.equal(out.faceletString, 'UUUUUUUUUDDDDDDDDDFFFFFFFFFBBBBBBBBBLLLLLLLLLRRRRRRRRR');
    assert.equal(CubeModel.fromState(out.state).isSolved(), true);
  }
  // 3x3 nested input is accepted as well as flat arrays
  {
    const flat = solvedFaces();
    const nested = {};
    for (const f of FACE_ORDER) nested[f] = [flat[f].slice(0, 3), flat[f].slice(3, 6), flat[f].slice(6, 9)];
    assert.equal(assembleCube(nested).ok, true);
  }
});

test('camera: legality gate rejects colour-count, centre, piece, orientation and parity errors', () => {
  const { assembleCube, path } = CubeCamera;
  const base = solvedFaces();
  const hasErr = (out, re) => out.ok === false && out.errors.some((e) => re.test(e));
  // missing face / unfilled cells
  {
    const f = cloneFaces(base); delete f.U;
    assert.ok(hasErr(assembleCube(f), /缺少 U 面/));
    const g = cloneFaces(base); g.F[3] = null;
    assert.ok(hasErr(assembleCube(g), /F 面有 1 格未识别/));
  }
  // colour count
  {
    const f = cloneFaces(base); f.U[0] = 'D';
    assert.ok(hasErr(assembleCube(f), /颜色 U（白）出现 8 次/));
    assert.ok(hasErr(assembleCube(f), /颜色 D（黄）出现 10 次/));
  }
  // centre mismatch
  {
    const f = cloneFaces(base); f.U[4] = 'F'; f.F[4] = 'U';
    assert.ok(hasErr(assembleCube(f), /中心块颜色与面不符：U 面中心识别为 F/));
  }
  // twist one corner (cycle its 3 stickers): corner twist sum != 0 mod 3
  {
    const f = cloneFaces(base);
    const c = path.CORNERS.find((x) => x.name === 'URF');
    const idx = c.faces.map((fc, k) => fc + ':' + (c.rc[k][0] * 3 + c.rc[k][1]));
    const cells = c.faces.map((fc, k) => f[fc][c.rc[k][0] * 3 + c.rc[k][1]]);
    // rotate the sticker colours on the 3 faces of this corner
    f[c.faces[0]][c.rc[0][0] * 3 + c.rc[0][1]] = cells[1];
    f[c.faces[1]][c.rc[1][0] * 3 + c.rc[1][1]] = cells[2];
    f[c.faces[2]][c.rc[2][0] * 3 + c.rc[2][1]] = cells[0];
    const out = assembleCube(f);
    assert.equal(out.ok, false, 'twisted corner rejected: ' + idx.join(','));
    assert.ok(out.errors.some((e) => /角块朝向和不为 3 的倍数/.test(e)), out.errors.join(' | '));
    assert.ok(!out.errors.some((e) => /^颜色 .* 出现 .* 次/.test(e)), 'colour counts stay valid');
  }
  // flip one edge (swap its 2 stickers): edge flip sum != 0 mod 2
  {
    const f = cloneFaces(base);
    const e = path.EDGES.find((x) => x.name === 'UF');
    const rc0 = e.rc[0], rc1 = e.rc[1];
    const a = f[e.faces[0]][rc0[0] * 3 + rc0[1]];
    const b = f[e.faces[1]][rc1[0] * 3 + rc1[1]];
    f[e.faces[0]][rc0[0] * 3 + rc0[1]] = b;
    f[e.faces[1]][rc1[0] * 3 + rc1[1]] = a;
    const out = assembleCube(f);
    assert.equal(out.ok, false, 'flipped edge rejected');
    assert.ok(out.errors.some((e2) => /棱块翻转和不为偶数/.test(e2)), out.errors.join(' | '));
  }
  // swap two corners: parity mismatch (colour counts, pieces and twists stay valid)
  {
    const f = cloneFaces(base);
    const c1 = path.CORNERS.find((x) => x.name === 'URF');
    const c2 = path.CORNERS.find((x) => x.name === 'ULF');
    const vals = path.CORNERS.find((x) => x.name === 'URF').faces.map((fc, k) => f[fc][c1.rc[k][0] * 3 + c1.rc[k][1]]);
    const vals2 = path.CORNERS.find((x) => x.name === 'ULF').faces.map((fc, k) => f[fc][c2.rc[k][0] * 3 + c2.rc[k][1]]);
    c2.faces.forEach((fc, k) => { f[fc][c2.rc[k][0] * 3 + c2.rc[k][1]] = vals[k]; });
    c1.faces.forEach((fc, k) => { f[fc][c1.rc[k][0] * 3 + c1.rc[k][1]] = vals2[k]; });
    const out = assembleCube(f);
    assert.equal(out.ok, false, 'swapped corners rejected');
    assert.ok(out.errors.some((e) => /角块与棱块排列奇偶性不一致/.test(e)), out.errors.join(' | '));
  }
  // duplicate edge: UR's R sticker becomes F and RF's F sticker becomes R —
  // colour counts stay valid, UR duplicates the UF piece and RF becomes an
  // illegal (R,R) edge while UR / FR pieces go missing.
  {
    const f = cloneFaces(base);
    const eUF = path.EDGES.find((x) => x.name === 'UF');
    const eUR = path.EDGES.find((x) => x.name === 'UR');
    const eRF = path.EDGES.find((x) => x.name === 'RF');
    assert.ok(eUF && eUR && eRF);
    const urR = eUR.faces.indexOf('R');
    const rfF = eRF.faces.indexOf('F');
    assert.equal(f[eUR.faces[urR]][eUR.rc[urR][0] * 3 + eUR.rc[urR][1]], 'R');
    assert.equal(f[eRF.faces[rfF]][eRF.rc[rfF][0] * 3 + eRF.rc[rfF][1]], 'F');
    f[eUR.faces[urR]][eUR.rc[urR][0] * 3 + eUR.rc[urR][1]] = 'F';
    f[eRF.faces[rfF]][eRF.rc[rfF][0] * 3 + eRF.rc[rfF][1]] = 'R';
    const out = assembleCube(f);
    assert.equal(out.ok, false, 'duplicate edge rejected');
    assert.ok(out.errors.some((e) => /棱块重复/.test(e)), out.errors.join(' | '));
    assert.ok(out.errors.some((e) => /缺少棱块/.test(e)), out.errors.join(' | '));
    assert.ok(out.errors.some((e) => /非法棱块/.test(e)), out.errors.join(' | '));
    assert.ok(!out.errors.some((e) => /^颜色 .* 出现 .* 次/.test(e)), 'colour counts stay valid');
  }
  // illegal corner (swap a U sticker with an F sticker of another corner): invalid piece
  {
    const f = cloneFaces(base);
    const c1 = path.CORNERS.find((x) => x.name === 'URF');
    const c2 = path.CORNERS.find((x) => x.name === 'ULF');
    // URF's U-face sticker <-> ULF's F-face sticker (both corners keep 3 stickers, counts stay 9)
    const i1 = c1.rc[0][0] * 3 + c1.rc[0][1];
    const i2 = c2.rc[1][0] * 3 + c2.rc[1][1];
    const a = f[c1.faces[0]][i1], b = f[c2.faces[1]][i2];
    f[c1.faces[0]][i1] = b; f[c2.faces[1]][i2] = a;
    const out = assembleCube(f);
    assert.equal(out.ok, false);
    assert.ok(out.errors.some((e) => /非法角块/.test(e)), out.errors.join(' | '));
    assert.ok(!out.errors.some((e) => /^颜色 .* 出现 .* 次/.test(e)), 'colour counts stay valid');
  }
});

// ---------------------------------------------------------------------------
// 5) Offline synthetic frame renderer (used by the built-in demo sample)
// ---------------------------------------------------------------------------
test('camera: syntheticFrame renders all six faces through scanFrame with light / noise / cast', () => {
  const { syntheticFrame, scanFrame, modelToPhotoGrid, photoToModelGrid, GUIDE_UP, FACE_ORDER } = CubeCamera;
  const { cube } = scrambleCube(9001, 2);
  const fl = flatFacelets(cube);
  for (const [name, opts] of [
    ['clean', { seed: 41, light0: 0.78, light1: 1.05, noise: 4 }],
    ['cast', { seed: 42, light0: 0.7, light1: 1.0, noise: 3, cast: [1.05, 1.0, 0.9] }]
  ]) {
    let wb = null;
    for (const f of FACE_ORDER) {
      const photo = modelToPhotoGrid(f, fl[f], GUIDE_UP[f]);
      const fr = syntheticFrame(photo, opts);
      assert.equal(fr.rgba.length, fr.width * fr.height * 4);
      const res = scanFrame(fr.rgba, fr.width, fr.height, { face: f, rect: fr.rect, whiteBalance: wb });
      assert.equal(res.ok, true, name + ' / ' + f + ': ' + res.warnings.join('|'));
      assert.equal(res.detected, false, 'guided rect scan');
      assert.deepEqual(res.photoColors, photo, name + ' / ' + f + ' photo grid');
      assert.deepEqual(photoToModelGrid(f, res.photoColors, GUIDE_UP[f]).flat(), fl[f], name + ' / ' + f + ' facelets');
      if (f === 'U' && res.whiteBalance) wb = res.whiteBalance;
    }
  }
});

// ---------------------------------------------------------------------------
// 6) Issue #4 review P1: three-state whole-face decision
//    ok     = nine classified cells with confidence >= CONF_MIN + centre +
//             sharpness all pass;
//    review = nine classified cells but at least one below the threshold
//             (must be confirmed / corrected, never auto-accepted);
//    fail   = unclassified cell(s), heavy blur or centre/geometry failure.
// ---------------------------------------------------------------------------
test('camera: scanFrame three-state confidence gate (low-confidence cell never auto-passes)', () => {
  const { scanFrame, syntheticFrame, CONFIDENCE_MIN } = CubeCamera;
  assert.equal(CONFIDENCE_MIN, 0.45);
  const rect = { x: 60, y: 30, w: 120, h: 120 };
  const quad = [[60, 30], [180, 30], [180, 150], [60, 150]];
  // Washed-out whitish sticker: classifies as U (white) but with confidence
  // below the 0.45 threshold - all nine cells still receive a colour.
  const LOW_RGB = [186, 140, 140];

  // -- F face (identity orientation map): low-confidence photo cell 0 ------
  {
    const tokens = [LOW_RGB, 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F'];
    const fr = makeFrame({ tokens, quad, light0: 1, light1: 1 });
    const res = scanFrame(fr.rgba, fr.width, fr.height, { face: 'F', rect });
    assert.deepEqual(res.photoColors, ['U', 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F'], 'all nine cells classified');
    assert.ok(res.photoColors.every(Boolean), 'no unclassified cell');
    assert.equal(res.colors[0], 'U');
    assert.equal(res.uncertain[0], true, 'low-confidence cell flagged uncertain');
    assert.ok(res.confidences[0] < CONFIDENCE_MIN, 'confidence ' + res.confidences[0]);
    assert.equal(res.centerOk, true, 'centre is fine');
    assert.equal(res.blurred, false, 'not blurred');
    assert.equal(res.ok, false, 'low-confidence face must NOT be auto-accepted');
    assert.equal(res.status, 'review');
    assert.equal(res.needsConfirm, true);
    assert.deepEqual(res.lowConfidence, [0]);
    assert.equal(res.minConfidence, Math.round(res.confidences[0] * 100) / 100);
    assert.ok(res.minConfidence < CONFIDENCE_MIN);
    assert.ok(res.warnings.some((w) => /置信度不足/.test(w)), res.warnings.join('|'));
    assert.ok(res.warnings.some((w) => /不会自动通过/.test(w)), res.warnings.join('|'));
  }

  // -- U face (mirrored photo -> model map): low photo cell 0 = model index 2
  {
    const tokens = [LOW_RGB, 'U', 'U', 'U', 'U', 'U', 'U', 'U', 'U'];
    const fr = makeFrame({ tokens, quad, light0: 1, light1: 1 });
    const res = scanFrame(fr.rgba, fr.width, fr.height, { face: 'U', rect });
    assert.ok(res.photoColors.every(Boolean), 'all nine photo cells classified');
    assert.equal(res.photoColors[0], 'U');
    assert.equal(res.status, 'review', 'mirrored face also stops for confirmation');
    assert.equal(res.ok, false);
    assert.deepEqual(res.lowConfidence, [2], 'low cell reported in model order (U photo 0 -> model 2)');
    assert.equal(res.colors[2], 'U');
    assert.equal(res.uncertain[2], true);
    assert.ok(/置信度不足/.test(res.warnings.join('|')));
  }

  // -- a slightly better sticker (same hue, higher confidence) passes ------
  {
    const tokens = [[200, 160, 160], 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F'];
    const fr = makeFrame({ tokens, quad, light0: 1, light1: 1 });
    const res = scanFrame(fr.rgba, fr.width, fr.height, { face: 'F', rect });
    assert.equal(res.status, 'ok', 'confident white cell passes: ' + res.minConfidence);
    assert.equal(res.ok, true);
    assert.equal(res.needsConfirm, false);
    assert.deepEqual(res.lowConfidence, []);
    assert.ok(res.warnings.length === 0, res.warnings.join('|'));
  }

  // -- fail states: unclassified cell, heavy blur, wrong centre -----------
  {
    const gap = [128, 128, 128]; // grey -> null
    const fr = makeFrame({ tokens: [gap, 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F'], quad, light0: 1, light1: 1 });
    const res = scanFrame(fr.rgba, fr.width, fr.height, { face: 'F', rect });
    assert.equal(res.status, 'fail');
    assert.equal(res.ok, false);
    assert.equal(res.photoColors[0], null);
    assert.deepEqual(res.lowConfidence, [], 'unclassified cells are not "review"');
  }
  {
    const tokens = [LOW_RGB, 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F'];
    const fr = makeFrame({ tokens, quad, light0: 1, light1: 1, blur: 6 });
    const res = scanFrame(fr.rgba, fr.width, fr.height, { face: 'F', rect });
    assert.equal(res.blurred, true);
    assert.equal(res.status, 'fail', 'blur dominates: fail, not review');
    assert.equal(res.ok, false);
  }
  {
    const tokens = [LOW_RGB, 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F'];
    const fr = makeFrame({ tokens, quad, light0: 1, light1: 1 });
    const res = scanFrame(fr.rgba, fr.width, fr.height, { face: 'U', rect }); // F centre, expected U
    assert.equal(res.centerOk, false);
    assert.equal(res.status, 'fail', 'centre mismatch dominates: fail, not review');
    assert.equal(res.ok, false);
  }

  // -- syntheticFrame accepts RGB array tokens too (used by UI tests) ------
  {
    const fr = syntheticFrame([LOW_RGB, 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F'], { light0: 1, light1: 1 });
    const res = scanFrame(fr.rgba, fr.width, fr.height, { face: 'F', rect: fr.rect });
    assert.equal(res.status, 'review', 'synthetic demo renderer reproduces the review state');
    assert.ok(res.photoColors.every(Boolean));
    assert.deepEqual(res.lowConfidence, [0]);
  }
});

// ---------------------------------------------------------------------------
// 7) Upload orientation correction helper: rotateRgba()
// ---------------------------------------------------------------------------
test('camera: rotateRgba rotates frames clockwise and restores after 4 turns', () => {
  const { rotateRgba, syntheticFrame, scanFrame, modelToPhotoGrid, photoToModelGrid, rotateGrid, GUIDE_UP, defaultGuideRect } = CubeCamera;
  // 2x2 pixel mapping: clockwise (x, y) -> (h-1-y, x)
  const rgba = new Uint8ClampedArray(2 * 2 * 4);
  [10, 20, 30, 40].forEach((v, i) => {
    rgba[i * 4] = v; rgba[i * 4 + 1] = v + 1; rgba[i * 4 + 2] = v + 2; rgba[i * 4 + 3] = 200 + v;
  }); // (0,0)=10 (1,0)=20 (0,1)=30 (1,1)=40
  const val = (buf, w, x, y) => buf[(y * w + x) * 4];
  const r1 = rotateRgba(rgba, 2, 2, 1);
  assert.equal(r1.width, 2); assert.equal(r1.height, 2);
  assert.deepEqual([val(r1.rgba, 2, 0, 0), val(r1.rgba, 2, 1, 0), val(r1.rgba, 2, 0, 1), val(r1.rgba, 2, 1, 1)],
    [30, 10, 40, 20], 'clockwise 2x2 rotation');
  assert.equal(r1.rgba[3], 230, 'alpha preserved with the pixel');
  // non-square frames swap dimensions
  const r2 = rotateRgba(new Uint8ClampedArray(2 * 3 * 4), 2, 3, 1);
  assert.equal(r2.width, 3); assert.equal(r2.height, 2);
  const r3 = rotateRgba(new Uint8ClampedArray(2 * 3 * 4), 2, 3, 3);
  assert.equal(r3.width, 3); assert.equal(r3.height, 2);
  // 4 turns = identity; 0 turns returns the input buffer unchanged
  assert.deepEqual(Array.from(rotateRgba(rgba, 2, 2, 4).rgba), Array.from(rgba));
  assert.equal(rotateRgba(rgba, 2, 2, 0).rgba, rgba);

  // integration: a photo taken rotated 90° is scanned back to the truth after
  // rotating the frame; the sampled photo grid rotates clockwise with it.
  const { cube } = scrambleCube(9002, 3);
  const fl = flatFacelets(cube);
  for (const face of ['U', 'F']) {
    const photo = modelToPhotoGrid(face, fl[face], GUIDE_UP[face]);
    const fr = syntheticFrame(photo, { seed: 21, noise: 3 });
    const base = scanFrame(fr.rgba, fr.width, fr.height, { face, rect: fr.rect });
    assert.equal(base.status, 'ok');
    const rot = rotateRgba(fr.rgba, fr.width, fr.height, 1);
    assert.equal(rot.width, fr.height); assert.equal(rot.height, fr.width);
    const rres = scanFrame(rot.rgba, rot.width, rot.height, { face, rect: defaultGuideRect(rot.width, rot.height) });
    assert.deepEqual(rres.photoColors, rotateGrid(photo, 1), 'sampled grid rotates clockwise with the frame');
    assert.notDeepEqual(rres.photoColors, photo, 'rotated photo no longer matches the guided orientation');
    // the centre stays in the centre, so auto detection still identifies the face
    const auto = scanFrame(rot.rgba, rot.width, rot.height, { face: 'auto', fallbackRect: defaultGuideRect(rot.width, rot.height) });
    assert.equal(auto.face, face, 'face identified from centre on rotated frame');
    // rotating 3 more quarter turns restores the guided orientation
    const back = rotateRgba(rot.rgba, rot.width, rot.height, 3);
    assert.equal(back.width, fr.width); assert.equal(back.height, fr.height);
    const bres = scanFrame(back.rgba, back.width, back.height, { face, rect: defaultGuideRect(back.width, back.height) });
    assert.equal(bres.status, 'ok');
    assert.deepEqual(bres.photoColors, photo);
    assert.deepEqual(photoToModelGrid(face, bres.photoColors, GUIDE_UP[face]).flat(), fl[face]);
  }
});

// ---------------------------------------------------------------------------
// 8) Auto-detection under rotation / mild perspective / resolution changes
// ---------------------------------------------------------------------------
test('camera: rotation, mild perspective and resolution variants still scan to the truth', () => {
  const { scanFrame, modelToPhotoGrid, photoToModelGrid, GUIDE_UP, quadFromRect, defaultGuideRect } = CubeCamera;
  const { cube } = scrambleCube(5151, 4);
  const fl = flatFacelets(cube);
  const face = 'R';
  const photo = modelToPhotoGrid(face, fl[face], GUIDE_UP[face]);
  const check = (res, label) => {
    assert.equal(res.ok, true, label + ': ' + JSON.stringify(res.warnings));
    assert.equal(res.status, 'ok', label + ' status');
    assert.deepEqual(photoToModelGrid(face, res.photoColors, GUIDE_UP[face]).flat(), fl[face], label + ' facelets');
  };
  // small tilts (±12°, ±20°): auto-detected quads keep the guided orientation
  for (const deg of [12, -12, 20, -20]) {
    const quad = rotQuad(120, 90, 52, deg);
    const fr = makeFrame({ tokens: photo, quad });
    const res = scanFrame(fr.rgba, fr.width, fr.height, { face: 'auto', upFace: GUIDE_UP[face] });
    assert.equal(res.detected, true, 'rot ' + deg + ': face detected');
    assert.equal(res.face, face, 'rot ' + deg + ': face from centre');
    check(res, 'rot ' + deg);
  }
  // larger tilts (30°, -30°, 45°): the face is still detected and every
  // sticker is right, but an auto-detected rotated rectangle has an inherent
  // 90° orientation ambiguity (its axes are canonicalised to horizontal), so
  // the sampled grid is a 90° rotation of the truth - never a colour error.
  // The user-facing flows avoid this: the camera guide is axis-aligned and
  // the upload preview offers a 90° rotate button.
  for (const deg of [30, -30, 45]) {
    const quad = rotQuad(120, 90, 52, deg);
    const fr = makeFrame({ tokens: photo, quad });
    const res = scanFrame(fr.rgba, fr.width, fr.height, { face: 'auto', upFace: GUIDE_UP[face] });
    assert.equal(res.detected, true, 'rot ' + deg + ': face detected');
    assert.equal(res.face, face, 'rot ' + deg + ': face from centre');
    assert.equal(res.ok, true, 'rot ' + deg + ' ok: ' + JSON.stringify(res.warnings));
    const variants = [0, 1, 2, 3].map((k) => CubeCamera.rotateGrid(photo, k).join(''));
    assert.ok(variants.includes(res.photoColors.join('')), 'rot ' + deg + ': sampled grid is a 90° rotation of the truth');
  }
  // mild perspective (trapezoid) with the quad given (e.g. manual corners)
  {
    const quad = [[70, 38], [170, 32], [182, 148], [58, 142]];
    const fr = makeFrame({ tokens: photo, quad });
    const res = scanFrame(fr.rgba, fr.width, fr.height, { face, quad });
    check(res, 'trapezoid');
  }
  // resolution changes: half-size and double-size frames (same face size ratio)
  for (const [w, h] of [[120, 90], [480, 360]]) {
    const size = Math.round(Math.min(w, h) * 0.62);
    const x0 = Math.round((w - size) / 2), y0 = Math.round((h - size) / 2);
    const quad = [[x0, y0], [x0 + size, y0], [x0 + size, y0 + size], [x0, y0 + size]];
    const fr = makeFrame({ width: w, height: h, tokens: photo, quad });
    // guided rect scan (the UI path) and auto scan
    check(scanFrame(fr.rgba, fr.width, fr.height, { face, rect: { x: x0, y: y0, w: size, h: size } }), w + 'x' + h + ' rect');
    const auto = scanFrame(fr.rgba, fr.width, fr.height, { face: 'auto', upFace: GUIDE_UP[face], fallbackRect: defaultGuideRect(w, h) });
    check(auto, w + 'x' + h + ' auto');
  }
});

test('camera: per-photo upload calibration handles mixed warm/cool casts without guessing unreadable centres', () => {
  const { scanFrame, syntheticFrame, modelToPhotoGrid, GUIDE_UP, FACE_ORDER, NOMINAL_RGB } = CubeCamera;
  assert.deepEqual(NOMINAL_RGB, STICKER_RGB, 'exported nominal palette matches the synthetic sticker RGB');
  const rng = RandomState.mulberry32(20261232);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  const fl = cube.getFacelets();
  // Distinct warm/cool casts per photo (the U cast and the D/F casts point in
  // opposite directions, so blindly applying the U white balance to every
  // photo would corrupt some faces).
  const casts = {
    U: [1.30, 1.0, 0.78], D: [0.82, 1.0, 1.20], F: [1.35, 1.0, 0.70],
    B: [0.90, 1.0, 1.10], L: [1.15, 1.0, 0.86], R: [0.92, 1.0, 1.08]
  };
  const frames = {};
  for (let i = 0; i < FACE_ORDER.length; i++) {
    const f = FACE_ORDER[i];
    const photo = modelToPhotoGrid(f, fl[f], GUIDE_UP[f]);
    const fr = syntheticFrame(photo, { seed: 121 + i, light0: 0.72, light1: 1.0, cast: casts[f], noise: 3 });
    frames[f] = { fr, truth: fl[f][0].concat(fl[f][1], fl[f][2]) };
  }
  // 1) Upload calibration (autoCalibrate) with no global WB yet: every face
  //    identity and every sticker is still recovered correctly.
  for (const f of FACE_ORDER) {
    const fr = frames[f].fr;
    const res = scanFrame(fr.rgba, fr.width, fr.height, {
      face: 'auto', fallbackRect: fr.rect, whiteBalance: null, autoCalibrate: true
    });
    assert.equal(res.face, f, f + ': face detected from centre under its own cast');
    assert.equal(res.status, 'ok', f + ': status ok (' + JSON.stringify(res.warnings) + ')');
    assert.deepEqual(res.colors, frames[f].truth, f + ': every cell matches truth');
    assert.ok(/^(whiteBalance|center|grayWorld|whitePatch|grid)(\+refine)?$/.test(res.calibration), f + ': calibration source reported');
    assert.ok(Array.isArray(res.gain) && res.gain.length === 3, f + ': gain reported');
  }
  // 2) Applying U's white balance (warm) to photos with cool/opposite casts
  //    must not break them: candidate scoring falls back to per-photo
  //    calibration when the global WB is the worse explanation.
  const uRes = scanFrame(frames.U.fr.rgba, frames.U.fr.width, frames.U.fr.height, {
    face: 'U', rect: frames.U.fr.rect, whiteBalance: null
  });
  assert.ok(uRes.whiteBalance && uRes.whiteBalance.length === 3, 'U white centre yields a white balance');
  for (const f of FACE_ORDER) {
    const fr = frames[f].fr;
    const fixed = scanFrame(fr.rgba, fr.width, fr.height, {
      face: f, upFace: GUIDE_UP[f], fallbackRect: fr.rect,
      whiteBalance: uRes.whiteBalance, autoCalibrate: true
    });
    assert.equal(fixed.status, 'ok', f + ': fixed-face status with global WB candidate');
    assert.deepEqual(fixed.colors, frames[f].truth, f + ': fixed-face colours with global WB candidate');
    const auto = scanFrame(fr.rgba, fr.width, fr.height, {
      face: 'auto', fallbackRect: fr.rect, whiteBalance: uRes.whiteBalance, autoCalibrate: true
    });
    assert.equal(auto.face, f, f + ': auto face identity with global WB candidate');
    assert.deepEqual(auto.colors, frames[f].truth, f + ': auto colours with global WB candidate');
  }
  // 3) An unreadable purple centre must stay unknown even with the gain grid;
  //    the calibration search must not "invent" a face from a uniform colour.
  const purple = [150, 0, 150];
  const bad = syntheticFrame([purple, purple, purple, purple, purple, purple, purple, purple, purple], { light0: 1, light1: 1 });
  const bres = scanFrame(bad.rgba, bad.width, bad.height, {
    face: 'auto', fallbackRect: bad.rect, autoCalibrate: true
  });
  assert.equal(bres.face, null, 'uniform purple frame has no detectable face');
  assert.equal(bres.status, 'fail');
});

test('camera: generalized 3-channel calibration model (CIELAB/HSV residual + symmetric log-gain lattice)', () => {
  const { CALIB_GRID, CALIB_GRID_LEGACY, rgbToLab, deltaE76, NOMINAL_LAB, faceResidual, faceResidualLegacy, classifyFaceBest, syntheticFrame, modelToPhotoGrid, GUIDE_UP } = CubeCamera;
  // CIELAB reference sanity: D65 white/black and a known large colour distance.
  const white = rgbToLab(255, 255, 255);
  const black = rgbToLab(0, 0, 0);
  assert.ok(Math.abs(white[0] - 100) < 0.1 && Math.abs(white[1]) < 0.05 && Math.abs(white[2]) < 0.05, 'white Lab: ' + white.join(','));
  assert.ok(Math.abs(black[0]) < 0.1 && Math.abs(black[1]) < 0.1 && Math.abs(black[2]) < 0.1, 'black Lab');
  assert.ok(deltaE76(rgbToLab(255, 0, 0), rgbToLab(0, 255, 0)) > 80, 'red vs green Lab distance');
  assert.ok(NOMINAL_LAB && NOMINAL_LAB.U && NOMINAL_LAB.R && NOMINAL_LAB.R[1] > NOMINAL_LAB.F[1], 'nominal Lab reference exported');
  // The old profile only varied R/B with G fixed at 1 (25 candidates); the
  // general lattice varies all three channel logs symmetrically (61 unique
  // normalised gains, geometric mean 1) and includes green/magenta casts.
  assert.equal(CALIB_GRID_LEGACY.length, 25);
  assert.ok(CALIB_GRID_LEGACY.every((g) => g[1] === 1 && g[0] > 0 && g[2] > 0), 'legacy R/B grid');
  assert.equal(CALIB_GRID.length, 61, '61 unique 3-channel log-gain vectors');
  assert.ok(CALIB_GRID.some((g) => Math.abs(g[1] - 1) > 0.05), 'general grid varies the green channel too');
  for (const g of CALIB_GRID) {
    assert.ok(g[0] > 0 && g[1] > 0 && g[2] > 0, 'positive gain');
    const gm = Math.cbrt(g[0] * g[1] * g[2]);
    assert.ok(Math.abs(gm - 1) < 1e-9, 'geometric mean normalised to 1: ' + g.join(','));
  }
  // A strong green cast (which the old limited profile did not tune as a
  // general model) must scan clean under the general search with the
  // perceptual residual, and the legacy/GI residual helpers are distinct.
  const cube = new CubeModel();
  const seq = CubeModel.parseSequence("R U F' U2 L D' B R2 F' U L' B2 D R' U2 F");
  cube.applySequence(seq);
  const fl = cube.getFacelets();
  const face = 'F';
  const photo = modelToPhotoGrid(face, fl[face], GUIDE_UP[face]);
  const fr = syntheticFrame(photo, { seed: 77, light0: 0.78, light1: 1.02, cast: [0.80, 1.32, 0.84], noise: 3 });
  const samples = CubeCamera.sampleFaceQuad(fr.rgba, fr.width, fr.height, CubeCamera.quadFromRect(fr.rect));
  const pick = classifyFaceBest(samples, face, { whiteBalance: null, calibrationProfile: 'general' });
  assert.equal(pick.cls.centerColor, face);
  assert.deepEqual(pick.cls.colors, photo, 'green cast corrected under general calibration');
  assert.ok(pick.quality.residual >= faceResidual(samples, pick.cls) - 1e-9, 'prior-augmented ranking residual');
  assert.ok(Math.abs(pick.quality.fitResidual - faceResidual(samples, pick.cls)) < 1e-9, 'fit residual recorded separately');
  assert.ok(typeof faceResidualLegacy(samples, pick.cls) === 'number');
});

test('camera: specular highlight trimming recovers glossy faces; coloured occluders are not auto-accepted', () => {
  const { scanFrame, syntheticFrame, modelToPhotoGrid, sampleFaceQuad, quadFromRect, GUIDE_UP, FACE_ORDER, CALIB_AMBIG_MARGIN } = CubeCamera;
  const rng = RandomState.mulberry32(20261240);
  const draw = RandomState.scramble({ rng });
  const cube = new CubeModel();
  cube.applySequence(draw.moves);
  const fl = cube.getFacelets();
  assert.ok(CALIB_AMBIG_MARGIN > 0 && CALIB_AMBIG_MARGIN < 0.1, 'ambiguity margin exported');
  // A strong central specular gloss (additive whitening) must not drop the
  // centre cell; the conditional highlight trim keeps the face auto-ok.
  for (const face of FACE_ORDER) {
    const photo = modelToPhotoGrid(face, fl[face], GUIDE_UP[face]);
    const fr = syntheticFrame(photo, {
      width: 240, height: 180, seed: 5, light0: 0.78, light1: 1.04,
      cast: [1.12, 1.0, 0.88], gloss: { x: 120, y: 77, r: 20, k: 125 }
    });
    const res = scanFrame(fr.rgba, fr.width, fr.height, {
      face: 'auto', rect: fr.rect, whiteBalance: null, autoCalibrate: true
    });
    assert.equal(res.face, face, face + ': glossy face identity');
    assert.equal(res.status, 'ok', face + ': glossy face status (' + res.warnings.join('|') + ')');
    assert.deepEqual(res.colors, fl[face][0].concat(fl[face][1], fl[face][2]), face + ': glossy face colours');
    const samples = sampleFaceQuad(fr.rgba, fr.width, fr.height, quadFromRect(fr.rect));
    assert.ok(samples[4].spread <= 23, face + ': glossed centre spread trimmed below mixed-cell gate (' + samples[4].spread + ')');
  }
  // A coloured (non-whitening) occluder patch must keep its high spread and
  // must never be silently auto-accepted.
  const face = 'R';
  const photo = modelToPhotoGrid(face, fl[face], GUIDE_UP[face]);
  const base = syntheticFrame(photo, { width: 240, height: 180, light0: 0.78, light1: 1.04 });
  const bq = quadFromRect(base.rect);
  const x0 = bq[0][0], y0 = bq[0][1], cw = (bq[1][0] - bq[0][0]) / 3, ch = (bq[3][1] - bq[0][1]) / 3;
  const cx = x0 + cw * 1.5, cy = y0 + ch * 0.5; // top-middle photo cell
  const rgba = new Uint8ClampedArray(base.rgba);
  for (let y = Math.floor(cy - 7); y <= cy + 7; y++) {
    for (let x = Math.floor(cx - 7); x <= cx + 7; x++) {
      const dx = (x - cx) / 7, dy = (y - cy) / 7;
      if (dx * dx + dy * dy > 1) continue;
      const o = (y * 240 + x) * 4;
      rgba[o] = 0; rgba[o + 1] = 190; rgba[o + 2] = 80; rgba[o + 3] = 255;
    }
  }
  const ores = scanFrame(rgba, 240, 180, { face, rect: base.rect, whiteBalance: null, autoCalibrate: true });
  assert.equal(ores.ok, false, 'coloured occluder must not auto-pass');
  assert.notEqual(ores.status, 'ok');
  const osamples = sampleFaceQuad(rgba, 240, 180, bq);
  assert.ok(osamples[1].spread >= 24, 'coloured occluder keeps high spread (not highlight-trimmed): ' + osamples[1].spread);
});
