'use strict';
// Offline real-photo evaluation harness (Issue #4 backlog):
//   * decoder round-trips (PNG / BMP / PPM / raw RGBA JSON),
//   * end-to-end synthetic "photo set" written to disk with mixed formats,
//     ground-truth facelets and a rotated photo, evaluated through the same
//     upload scan pipeline and metric definitions as camera_blind_bench,
//   * manifest validation (illegal ground truth, missing photos),
//   * CLI invocation (--json / --out / --strict).
// This validates the hand-off path only; it is NOT real-camera acceptance.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { RandomState } = require('../src/scramble.js');
const realEval = require('../tools/camera_real_eval.js');

// ---------------------------------------------------------------------------
// Test-side image encoders (pure Node) to exercise every decoder.
// ---------------------------------------------------------------------------
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePng(rgba, w, h, filters) {
  const stride = w * 4;
  const raw = Buffer.alloc(h * (stride + 1));
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = filters ? filters[y % filters.length] : 0;
    const row = Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) row[x] = rgba[y * stride + x];
    raw[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? row[x - 4] : 0;
      const up = prev[x];
      let val = row[x];
      if (f === 1) val = (val - left) & 255;
      else if (f === 2) val = (val - up) & 255;
      else if (f === 3) val = (val - ((left + up) >> 1)) & 255;
      else if (f === 4) {
        const ul = x >= 4 ? prev[x - 4] : 0;
        const p = left + up - ul;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - ul);
        const pr = (pa <= pb && pa <= pc) ? left : (pb <= pc ? up : ul);
        val = (val - pr) & 255;
      }
      raw[y * (stride + 1) + 1 + x] = val;
    }
    prev = row;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}
function encodeBmp(rgba, w, h) {
  const rowSize = Math.floor((w * 3 + 3) / 4) * 4;
  const pixelBytes = rowSize * h;
  const buf = Buffer.alloc(54 + pixelBytes);
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(54 + pixelBytes, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(w, 18); buf.writeInt32LE(h, 22);
  buf.writeUInt16LE(1, 26); buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(0, 30); buf.writeUInt32LE(pixelBytes, 34);
  for (let y = 0; y < h; y++) {
    const dstY = h - 1 - y; // bottom-up
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const p = 54 + dstY * rowSize + x * 3;
      buf[p] = rgba[o + 2]; buf[p + 1] = rgba[o + 1]; buf[p + 2] = rgba[o];
    }
  }
  return buf;
}
function encodePpm(rgba, w, h) {
  const header = Buffer.from('P6\n' + w + ' ' + h + '\n255\n', 'ascii');
  const body = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    body[i * 3] = rgba[i * 4]; body[i * 3 + 1] = rgba[i * 4 + 1]; body[i * 3 + 2] = rgba[i * 4 + 2];
  }
  return Buffer.concat([header, body]);
}
function sampleRgba(w, h) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = (i * 7 + 3) & 255;
    rgba[i * 4 + 1] = (i * 13 + 11) & 255;
    rgba[i * 4 + 2] = (i * 29 + 5) & 255;
    rgba[i * 4 + 3] = (i % 5 === 0) ? 128 : 255;
  }
  return rgba;
}
function sameRgb(a, b, note) {
  assert.equal(a.length, b.length, note + ': length');
  for (let i = 0; i < a.length; i++) {
    if (i % 4 === 3) continue; // decoders normalise alpha to 255
    assert.equal(a[i], b[i], note + ': byte ' + i);
  }
}

test('camera real eval: PNG (filters 0-4) / BMP / PPM / raw JSON decoders round-trip', () => {
  const w = 7, h = 5;
  const rgba = sampleRgba(w, h);
  const png = encodePng(rgba, w, h, [0, 1, 2, 3, 4]);
  const decPng = realEval.decodePng(png);
  assert.equal(decPng.width, w); assert.equal(decPng.height, h);
  sameRgb(decPng.rgba, rgba, 'PNG');
  assert.ok(decPng.rgba[3] === 128 && decPng.rgba[4 * 5 + 3] === 128 && decPng.rgba[4 * 1 + 3] === 255, 'PNG alpha preserved');

  const bmp = encodeBmp(rgba, w, h);
  const decBmp = realEval.decodeBmp(bmp);
  sameRgb(decBmp.rgba, rgba, 'BMP');

  const ppm = encodePpm(rgba, w, h);
  const decPpm = realEval.decodePpm(ppm);
  sameRgb(decPpm.rgba, rgba, 'PPM P6');

  const p3 = Buffer.from('P3\n# comment\n2 2\n255\n255 0 0  0 255 0\n0 0 255  255 255 255\n', 'ascii');
  const decP3 = realEval.decodePpm(p3);
  assert.equal(decP3.width, 2); assert.equal(decP3.height, 2);
  assert.deepEqual(Array.from(decP3.rgba.slice(0, 4)), [255, 0, 0, 255]);
  assert.deepEqual(Array.from(decP3.rgba.slice(4, 8)), [0, 255, 0, 255]);
  assert.deepEqual(Array.from(decP3.rgba.slice(12, 16)), [255, 255, 255, 255]);

  const raw = realEval.decodeRawJson(Buffer.from(JSON.stringify({ width: 2, height: 1, data: [1, 2, 3, 255, 4, 5, 6, 255] })));
  assert.deepEqual(Array.from(raw.rgba), [1, 2, 3, 255, 4, 5, 6, 255]);
  const rawB64 = realEval.decodeRawJson(Buffer.from(JSON.stringify({ width: 1, height: 1, encoding: 'base64', data: Buffer.from([9, 8, 7, 255]).toString('base64') })));
  assert.deepEqual(Array.from(rawB64.rgba), [9, 8, 7, 255]);
});

function writeSyntheticDataset(dir, opts) {
  const manifest = { name: 'synthetic-real-eval-test', cubes: [] };
  const cubes = 2;
  for (let ci = 0; ci < cubes; ci++) {
    const rng = RandomState.mulberry32(20271231 + ci * 101);
    const draw = RandomState.scramble({ rng });
    const cube = new CubeModel();
    cube.applySequence(draw.moves);
    const fl = cube.getFacelets();
    const truth = CubeCamera.faceletString(fl);
    const cubeDir = path.join(dir, 'cube-' + (ci + 1));
    fs.mkdirSync(cubeDir, { recursive: true });
    const faces = {};
    const rotations = {};
    const casts = {
      U: [1.12, 1.0, 0.88], D: [0.90, 1.0, 1.10], F: [1.08, 1.0, 0.93],
      B: [0.94, 1.02, 1.06], L: [1.05, 1.0, 0.95], R: [0.96, 1.0, 1.05]
    };
    CubeCamera.FACE_ORDER.forEach((f, fi) => {
      const photo = CubeCamera.modelToPhotoGrid(f, fl[f], CubeCamera.GUIDE_UP[f]);
      const fr = CubeCamera.syntheticFrame(photo, {
        width: 240, height: 180, seed: 31 + ci * 10 + fi,
        light0: 0.75, light1: 1.0, cast: casts[f], noise: 2
      });
      let rgba = fr.rgba, w = fr.width, h = fr.height;
      let rot = 0;
      // Rotate one photo clockwise (cube 2, R face) to exercise the
      // manifest "rotations" correction.
      if (ci === 1 && f === 'R') {
        // Photo was saved rotated 90° clockwise; the manifest lists the
        // clockwise turns to apply before scanning (3 more turns undo it).
        const r = CubeCamera.rotateRgba(rgba, w, h, 1);
        rgba = r.rgba; w = r.width; h = r.height; rot = 3;
      }
      let ext;
      if (ci === 0) {
        ext = f === 'D' || f === 'L' ? '.bmp' : (f === 'R' ? '.ppm' : '.png');
      } else {
        ext = '.png';
      }
      const rel = 'cube-' + (ci + 1) + '/' + f.toLowerCase() + ext;
      const abs = path.join(dir, rel);
      if (ext === '.png') fs.writeFileSync(abs, encodePng(rgba, w, h, [0, 1, 2, 3, 4]));
      else if (ext === '.bmp') fs.writeFileSync(abs, encodeBmp(rgba, w, h));
      else fs.writeFileSync(abs, encodePpm(rgba, w, h));
      faces[f] = rel;
      rotations[f] = rot;
    });
    manifest.cubes.push({ id: 'cube-' + (ci + 1), truth, faces, rotations });
  }
  const manifestPath = path.join(dir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return manifestPath;
}

test('camera real eval: synthetic photo-set end-to-end (mixed formats, rotated photo, CLI)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cube3d-real-eval-'));
  try {
    const manifestPath = writeSyntheticDataset(dir);
    const summary = realEval.evaluateDataset(manifestPath);
    assert.equal(summary.kind, 'real-photo-offline-eval');
    assert.equal(summary.runs, 2);
    assert.equal(summary.faces, 12);
    assert.equal(summary.cells, 108);
    assert.ok(summary.cellAccuracy >= 0.98, 'synthetic real-eval cell accuracy ' + summary.cellAccuracy);
    assert.equal(summary.faceDetectAccuracy, 1, 'face identity');
    assert.equal(summary.full54ColorRate, 1, '54-cell colour rate');
    assert.equal(summary.full54Rate, 1, 'auto pipeline full54');
    assert.equal(summary.legalRebuildRate, 1, 'legal rebuild');
    assert.equal(summary.silentWrongFaces, 0, 'no silent wrong faces');
    assert.equal(summary.legalWrongRuns, 0, 'no legal-but-wrong');
    assert.equal(summary.solveOkOnLegalRate, 1, 'solver solves every legal rebuilt state');
    assert.equal(summary.truthEndToEndRate, 1, 'truth + legal + solved');
    assert.equal(summary.statusCounts.review, 0, 'no review on this clean synthetic set');
    assert.equal(summary.cubes.length, 2);
    for (const c of summary.cubes) {
      assert.equal(c.legal, true, c.cube + ': legal');
      assert.equal(c.full54, true, c.cube + ': full54 truth');
      assert.equal(c.faceDetectCorrect, 6, c.cube + ': six faces identified');
      assert.equal(c.silentWrong, 0, c.cube + ': silent wrong 0');
    }
    // CLI: --json prints the summary; --out writes the same; --strict passes.
    const tool = path.join(__dirname, '..', 'tools', 'camera_real_eval.js');
    const outFile = path.join(dir, 'result.json');
    const stdout = execFileSync(process.execPath, [tool, '--manifest', manifestPath, '--json', '--out', outFile], { encoding: 'utf8' });
    const cli = JSON.parse(stdout);
    assert.equal(cli.runs, 2);
    assert.equal(cli.cellAccuracy, summary.cellAccuracy);
    assert.equal(cli.full54Rate, 1);
    assert.equal(cli.silentWrongFaces, 0);
    assert.ok(fs.existsSync(outFile), '--out result written');
    const written = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    assert.equal(written.cubes.length, 2);
    // --strict exits 0 when there are no silent/legal wrong runs.
    execFileSync(process.execPath, [tool, '--manifest', manifestPath, '--strict', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('camera real eval: rejects illegal ground truth and missing photos', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cube3d-real-eval-bad-'));
  try {
    const faces = {};
    const photo = CubeCamera.syntheticFrame(['U', 'U', 'U', 'U', 'U', 'U', 'U', 'U', 'U'], { width: 120, height: 90 });
    const img = path.join(dir, 'u.png');
    fs.writeFileSync(img, encodePng(photo.rgba, photo.width, photo.height));
    for (const f of CubeCamera.FACE_ORDER) faces[f] = 'u.png';
    const badTruth = path.join(dir, 'bad-truth.json');
    fs.writeFileSync(badTruth, JSON.stringify({
      cubes: [{ id: 'bad', truth: 'U'.repeat(54), faces }]
    }));
    assert.throws(() => realEval.loadManifest(badTruth), /not a legal cube/i);

    const legal = new CubeModel();
    const goodTruth = CubeCamera.faceletString(legal.getFacelets());
    const missing = path.join(dir, 'missing.json');
    fs.writeFileSync(missing, JSON.stringify({
      cubes: [{ id: 'missing', truth: goodTruth, faces: { U: 'u.png', D: 'nope.png', F: 'u.png', B: 'u.png', L: 'u.png', R: 'u.png' } }]
    }));
    const loaded = realEval.loadManifest(missing);
    assert.throws(() => realEval.evaluateDataset(loaded), /photo not found/i);
    // truthFaces form is accepted and must agree with truth string when both are present.
    const tf = path.join(dir, 'truthfaces.json');
    const solved = new CubeModel();
    const fl = solved.getFacelets();
    const truthFaces = {};
    for (const f of CubeCamera.FACE_ORDER) truthFaces[f] = fl[f][0].concat(fl[f][1], fl[f][2]).join('');
    fs.writeFileSync(tf, JSON.stringify({
      cubes: [{ id: 'tf', truthFaces, faces }]
    }));
    const m = realEval.loadManifest(tf);
    assert.equal(m.cubes[0].truthString, goodTruth);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
