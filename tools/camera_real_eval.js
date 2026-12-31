'use strict';
// Offline real-photo evaluation harness for Issue #4.
//
// The blind/holdout benchmarks in tools/camera_blind_bench.js use synthetic
// frames.  This tool is the hand-off path for a REAL photo blind set:
//   * six photos per cube (any of PNG / BMP / PPM / raw RGBA JSON),
//   * an manually labelled ground-truth 54-facelet string per cube,
//   * the same upload scan pipeline as the web app (auto face identity,
//     per-photo autoCalibrate + global U white balance, cube-level candidate
//     resolution across the six photos, three-state gate, strict
//     CubeCamera.assembleCube legality gate, CFOP solve check),
//   * the same metric definitions as camera_blind_bench: per-cell accuracy,
//     54-cell colour/pipeline rate, face identity, legal rebuild, legal-but-
//     wrong, solve-on-legal and truth end-to-end.
//
// It does NOT create photos and does not substitute for real-camera testing:
// collect photos on real phones, label the ground truth by hand, then run:
//
//   node tools/camera_real_eval.js --manifest path/to/manifest.json
//   node tools/camera_real_eval.js --manifest path/to/manifest.json --json --out result.json
//   node tools/camera_real_eval.js --manifest path/to/manifest.json --strict   # exit 1 on silent/legal wrong
//
// Manifest (paths relative to the manifest file):
// {
//   "name": "real-photo-set-1",
//   "calibrationProfile": "general",
//   "cubes": [
//     {
//       "id": "cube-01",
//       "truth": "UUUUUUUUUDDDDDDDDDFFFFFFFFFBBBBBBBBBLLLLLLLLLRRRRRRRRR",  // U,D,F,B,L,R each 9, row-major model chart
//       // or "truthFaces": { "U": "UUUUUUUUU", "D": "...", "F": "...", "B": "...", "L": "...", "R": "..." },
//       "faces": { "U": "cube-01/U.png", "D": "cube-01/D.png", "F": "cube-01/F.png", "B": "cube-01/B.png", "L": "cube-01/L.png", "R": "cube-01/R.png" },
//       "rotations": { "U": 0, "D": 0, "F": 0, "B": 0, "L": 0, "R": 1 }  // optional: clockwise 90-degree turns before scanning
//     }
//   ]
// }
//
// Photo orientation convention (same as the web upload guide): U/D with the
// green (F) centre at the top; F/B/L/R with the white (U) centre at the top.
// If a photo was taken rotated, either rotate it in an image editor before
// saving or list the number of clockwise 90-degree turns in "rotations".
//
// Supported image formats (no external libraries):
//   JPEG baseline (SOF0, 8-bit, Huffman, no restart interval; 1/3 components,
//        4:4:4 / 4:2:2 / 4:2:0) via tools/jpeg_decode.js - covers the real
//        camera photos in tests/samples/set1/ or tests/samples/set2/
//   PNG  8-bit gray / gray+alpha / RGB / RGBA, non-interlaced
//   BMP  24/32-bit uncompressed (BI_RGB), bottom-up or top-down
//   PPM  P6 binary RGB (P3 ASCII RGB also accepted)
//   JSON { "width": W, "height": H, "data": [r,g,b,a,...] } (or base64)
//
// HEIC / progressive JPEG still need conversion to PNG/PPM first.
// Set "uploadMaxSide": 360 (manifest level or per cube) to mirror the web
// upload path, which downscales every picked photo to max side 360 px before
// analysis.  Omit / 0 to scan the full-resolution photo.

var fs = require('fs');
var path = require('path');
var zlib = require('zlib');

var jpegDecode = require(path.join(__dirname, 'jpeg_decode.js'));
var CubeModel = require(path.join(__dirname, '..', 'src', 'model.js')).CubeModel;
var CubeCamera = require(path.join(__dirname, '..', 'src', 'camera.js')).CubeCamera;
var CubeSolverCFOP = require(path.join(__dirname, '..', 'src', 'solver_cfop.js')).CubeSolverCFOP;

var FACE_ORDER = CubeCamera.FACE_ORDER; // ['U','D','F','B','L','R']

function fail(msg) { throw new Error(msg); }

// ---------------------------------------------------------------------------
// Image decoders -> { rgba: Uint8ClampedArray, width, height }
// ---------------------------------------------------------------------------
function decodePpm(buf) {
  // Parse P6 (binary) or P3 (ASCII) PPM.
  var pos = 0;
  function nextToken() {
    while (pos < buf.length) {
      var c = buf[pos];
      if (c === 35) { // '#'
        while (pos < buf.length && buf[pos] !== 10 && buf[pos] !== 13) pos++;
        continue;
      }
      if (c === 32 || c === 9 || c === 10 || c === 13) { pos++; continue; }
      break;
    }
    var start = pos;
    while (pos < buf.length) {
      var d = buf[pos];
      if (d === 32 || d === 9 || d === 10 || d === 13 || d === 35) break;
      pos++;
    }
    return buf.slice(start, pos).toString('ascii');
  }
  var magic = nextToken();
  if (magic !== 'P6' && magic !== 'P3') fail('PPM: unsupported magic ' + magic);
  var w = parseInt(nextToken(), 10);
  var h = parseInt(nextToken(), 10);
  var maxv = parseInt(nextToken(), 10);
  if (!(w > 0) || !(h > 0) || !(maxv > 0 && maxv <= 65535)) fail('PPM: invalid header');
  var rgba = new Uint8ClampedArray(w * h * 4);
  if (magic === 'P6') {
    // After maxval there is exactly one whitespace byte before raster data.
    if (pos < buf.length && (buf[pos] === 13 || buf[pos] === 10 || buf[pos] === 32 || buf[pos] === 9)) pos++;
    if (buf[pos] === 13 && buf[pos + 1] === 10) pos++;
    var bytes = maxv > 255 ? 2 : 1;
    if (buf.length - pos < w * h * 3 * bytes) fail('PPM: truncated raster data');
    var scale = 255 / maxv;
    for (var i = 0; i < w * h; i++) {
      var r, g, b;
      if (bytes === 1) {
        r = buf[pos]; g = buf[pos + 1]; b = buf[pos + 2]; pos += 3;
      } else {
        r = buf.readUInt16BE(pos); g = buf.readUInt16BE(pos + 2); b = buf.readUInt16BE(pos + 4); pos += 6;
      }
      var o = i * 4;
      rgba[o] = Math.round(r * scale); rgba[o + 1] = Math.round(g * scale); rgba[o + 2] = Math.round(b * scale); rgba[o + 3] = 255;
    }
  } else {
    var scaleA = 255 / maxv;
    for (var p = 0; p < w * h; p++) {
      var rr = parseInt(nextToken(), 10), gg = parseInt(nextToken(), 10), bb = parseInt(nextToken(), 10);
      var oo = p * 4;
      rgba[oo] = Math.round(rr * scaleA); rgba[oo + 1] = Math.round(gg * scaleA); rgba[oo + 2] = Math.round(bb * scaleA); rgba[oo + 3] = 255;
    }
  }
  return { rgba: rgba, width: w, height: h };
}

function decodeBmp(buf) {
  if (buf.length < 54 || buf.toString('ascii', 0, 2) !== 'BM') fail('BMP: bad signature');
  var dataOffset = buf.readUInt32LE(10);
  var dibSize = buf.readUInt32LE(14);
  var w = buf.readInt32LE(18);
  var h = buf.readInt32LE(22);
  var bpp = buf.readUInt16LE(28);
  var compression = buf.readUInt32LE(30);
  if (dibSize < 40) fail('BMP: unsupported DIB header size ' + dibSize);
  if (compression !== 0) fail('BMP: compressed BMP not supported (compression=' + compression + ')');
  if (w <= 0 || h === 0) fail('BMP: invalid dimensions');
  if (bpp !== 24 && bpp !== 32) fail('BMP: only 24/32-bit supported (bpp=' + bpp + ')');
  var topDown = h < 0;
  var height = Math.abs(h);
  var bytesPerPixel = bpp / 8;
  var rowSize = Math.floor((w * bytesPerPixel + 3) / 4) * 4;
  if (dataOffset + rowSize * height > buf.length) fail('BMP: truncated pixel data');
  var rgba = new Uint8ClampedArray(w * height * 4);
  for (var y = 0; y < height; y++) {
    var srcY = topDown ? y : (height - 1 - y);
    var row = dataOffset + srcY * rowSize;
    for (var x = 0; x < w; x++) {
      var p = row + x * bytesPerPixel;
      var o = (y * w + x) * 4;
      rgba[o] = buf[p + 2];       // B,G,R -> R,G,B
      rgba[o + 1] = buf[p + 1];
      rgba[o + 2] = buf[p];
      rgba[o + 3] = 255;
    }
  }
  return { rgba: rgba, width: w, height: height };
}

function decodePng(buf) {
  var sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (buf.length < 8) fail('PNG: too short');
  for (var s = 0; s < 8; s++) if (buf[s] !== sig[s]) fail('PNG: bad signature');
  var pos = 8;
  var width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  var idat = [];
  var seenIhdr = false;
  while (pos + 8 <= buf.length) {
    var len = buf.readUInt32BE(pos);
    var type = buf.toString('ascii', pos + 4, pos + 8);
    var dataStart = pos + 8;
    if (dataStart + len + 4 > buf.length) fail('PNG: truncated chunk ' + type);
    var data = buf.slice(dataStart, dataStart + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
      seenIhdr = true;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos = dataStart + len + 4;
  }
  if (!seenIhdr) fail('PNG: missing IHDR');
  if (bitDepth !== 8) fail('PNG: only 8-bit supported (bitDepth=' + bitDepth + ')');
  if (interlace !== 0) fail('PNG: interlaced PNG not supported');
  var channels;
  if (colorType === 0) channels = 1;
  else if (colorType === 2) channels = 3;
  else if (colorType === 4) channels = 2;
  else if (colorType === 6) channels = 4;
  else fail('PNG: unsupported color type ' + colorType);
  var raw;
  try { raw = zlib.inflateSync(Buffer.concat(idat)); }
  catch (e) { fail('PNG: zlib inflate failed: ' + e.message); }
  var stride = width * channels;
  var expected = height * (stride + 1);
  if (raw.length < expected) fail('PNG: truncated image data');
  var prev = new Uint8Array(stride);
  var cur = new Uint8Array(stride);
  var rgba = new Uint8ClampedArray(width * height * 4);
  function paeth(a, b, c) {
    var p = a + b - c;
    var pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  }
  for (var y = 0; y < height; y++) {
    var rowStart = y * (stride + 1);
    var filter = raw[rowStart];
    for (var x = 0; x < stride; x++) {
      var val = raw[rowStart + 1 + x];
      var left = x >= channels ? cur[x - channels] : 0;
      var up = prev[x];
      var upLeft = x >= channels ? prev[x - channels] : 0;
      var recon;
      if (filter === 0) recon = val;
      else if (filter === 1) recon = (val + left) & 255;
      else if (filter === 2) recon = (val + up) & 255;
      else if (filter === 3) recon = (val + ((left + up) >> 1)) & 255;
      else if (filter === 4) recon = (val + paeth(left, up, upLeft)) & 255;
      else fail('PNG: unknown filter ' + filter);
      cur[x] = recon;
    }
    for (var px = 0; px < width; px++) {
      var o = (y * width + px) * 4;
      var q = px * channels;
      if (channels === 1) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = cur[q]; rgba[o + 3] = 255;
      } else if (channels === 2) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = cur[q]; rgba[o + 3] = cur[q + 1];
      } else if (channels === 3) {
        rgba[o] = cur[q]; rgba[o + 1] = cur[q + 1]; rgba[o + 2] = cur[q + 2]; rgba[o + 3] = 255;
      } else {
        rgba[o] = cur[q]; rgba[o + 1] = cur[q + 1]; rgba[o + 2] = cur[q + 2]; rgba[o + 3] = cur[q + 3];
      }
    }
    var tmp = prev; prev = cur; cur = tmp;
  }
  return { rgba: rgba, width: width, height: height };
}

function decodeRawJson(buf) {
  var obj;
  try { obj = JSON.parse(buf.toString('utf8')); }
  catch (e) { fail('RGBA JSON: invalid JSON: ' + e.message); }
  var w = Number(obj.width), h = Number(obj.height);
  if (!(w > 0) || !(h > 0)) fail('RGBA JSON: width/height required');
  var arr;
  if (typeof obj.data === 'string') {
    arr = Buffer.from(obj.data, obj.encoding === 'base64' || !obj.encoding ? 'base64' : obj.encoding);
  } else if (Array.isArray(obj.data)) {
    arr = obj.data;
  } else {
    fail('RGBA JSON: data must be an array or base64 string');
  }
  if (arr.length !== w * h * 4) fail('RGBA JSON: expected ' + (w * h * 4) + ' bytes, got ' + arr.length);
  return { rgba: Uint8ClampedArray.from(arr), width: w, height: h };
}

function loadFrame(filePath) {
  if (!fs.existsSync(filePath)) fail('photo not found: ' + filePath);
  var buf = fs.readFileSync(filePath);
  var ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return jpegDecode.decodeJpeg(buf);
  if (ext === '.png') return decodePng(buf);
  if (ext === '.bmp') return decodeBmp(buf);
  if (ext === '.ppm' || ext === '.pnm') return decodePpm(buf);
  if (ext === '.json') return decodeRawJson(buf);
  // Sniff magic bytes when the extension is unusual.
  if (buf.length > 2 && buf[0] === 0xFF && buf[1] === 0xD8) return jpegDecode.decodeJpeg(buf);
  if (buf.length > 8 && buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71) return decodePng(buf);
  if (buf.length > 2 && buf.toString('ascii', 0, 2) === 'BM') return decodeBmp(buf);
  if (buf.length > 2 && buf.toString('ascii', 0, 2) === 'P6') return decodePpm(buf);
  fail('unsupported image format for ' + filePath + ' (use JPEG, PNG, BMP, PPM or RGBA JSON)');
}

// ---------------------------------------------------------------------------
// Manifest loading / truth validation
// ---------------------------------------------------------------------------
function truthToFaces(truth, label) {
  if (typeof truth !== 'string') fail(label + ': "truth" must be a 54-character string');
  var s = truth.replace(/\s+/g, '').toUpperCase();
  if (s.length !== 54) fail(label + ': "truth" must have 54 facelets, got ' + s.length);
  if (!/^[UDFBLR]+$/.test(s)) fail(label + ': "truth" may only contain U D F B L R');
  var faces = {};
  for (var i = 0; i < 6; i++) {
    var f = FACE_ORDER[i];
    faces[f] = s.slice(i * 9, i * 9 + 9).split('');
  }
  return { string: s, faces: faces };
}

function normalizeTruthFaces(obj, label) {
  var faces = {};
  for (var i = 0; i < 6; i++) {
    var f = FACE_ORDER[i];
    var v = obj[f];
    if (Array.isArray(v) && v.length === 3 && Array.isArray(v[0])) v = v[0].concat(v[1], v[2]);
    if (Array.isArray(v)) v = v.join('');
    if (typeof v !== 'string') fail(label + ': truthFaces.' + f + ' must be a 9-character string or 3x3 grid');
    var t = v.replace(/\s+/g, '').toUpperCase();
    if (t.length !== 9 || !/^[UDFBLR]+$/.test(t)) fail(label + ': truthFaces.' + f + ' must be 9 valid facelets');
    faces[f] = t.split('');
  }
  var str = FACE_ORDER.map(function (f) { return faces[f].join(''); }).join('');
  return { string: str, faces: faces };
}

function loadManifest(manifestPath) {
  var abs = path.resolve(manifestPath);
  if (!fs.existsSync(abs)) fail('manifest not found: ' + abs);
  var obj;
  try { obj = JSON.parse(fs.readFileSync(abs, 'utf8')); }
  catch (e) { fail('manifest is not valid JSON: ' + e.message); }
  if (!obj || !Array.isArray(obj.cubes) || !obj.cubes.length) fail('manifest: "cubes" must be a non-empty array');
  var baseDir = path.dirname(abs);
  var manifestMaxSide = (obj.uploadMaxSide != null) ? Number(obj.uploadMaxSide) : 0;
  if (!isFinite(manifestMaxSide) || manifestMaxSide < 0) fail('manifest: "uploadMaxSide" must be a non-negative number');
  var cubes = [];
  for (var ci = 0; ci < obj.cubes.length; ci++) {
    var c = obj.cubes[ci];
    var id = c && c.id != null ? String(c.id) : ('cube-' + (ci + 1));
    var label = 'cube ' + id;
    if (!c || typeof c !== 'object') fail(label + ': invalid cube entry');
    var truth = null;
    if (c.truth != null) truth = truthToFaces(c.truth, label);
    if (c.truthFaces != null) {
      var tf = normalizeTruthFaces(c.truthFaces, label);
      if (truth && truth.string !== tf.string) fail(label + ': "truth" and "truthFaces" disagree');
      truth = tf;
    }
    if (!truth) fail(label + ': missing "truth" or "truthFaces"');
    var reg = CubeCamera.assembleCube(truth.faces);
    if (!reg.ok) fail(label + ': ground-truth facelets are not a legal cube: ' + reg.errors.join('; '));
    if (!c.faces || typeof c.faces !== 'object') fail(label + ': missing "faces" object');
    var faces = {};
    var rotations = {};
    for (var fi = 0; fi < FACE_ORDER.length; fi++) {
      var f = FACE_ORDER[fi];
      if (typeof c.faces[f] !== 'string' || !c.faces[f]) fail(label + ': faces.' + f + ' path missing');
      faces[f] = path.resolve(baseDir, c.faces[f]);
      var r = (c.rotations && c.rotations[f] != null) ? Number(c.rotations[f]) : 0;
      if (!isFinite(r) || r % 1 !== 0) fail(label + ': rotations.' + f + ' must be an integer 0..3');
      rotations[f] = ((r % 4) + 4) % 4;
    }
    var cubeMaxSide = (c.uploadMaxSide != null) ? Number(c.uploadMaxSide) : manifestMaxSide;
    if (!isFinite(cubeMaxSide) || cubeMaxSide < 0) fail(label + ': "uploadMaxSide" must be a non-negative number');
    cubes.push({ id: id, truthString: truth.string, truthFaces: truth.faces, faces: faces, rotations: rotations, uploadMaxSide: cubeMaxSide });
  }
  return {
    name: obj.name ? String(obj.name) : path.basename(abs, path.extname(abs)),
    calibrationProfile: obj.calibrationProfile || 'general',
    uploadMaxSide: manifestMaxSide,
    notes: obj.notes || '',
    baseDir: baseDir,
    manifestPath: abs,
    cubes: cubes
  };
}

// ---------------------------------------------------------------------------
// Evaluation (mirrors the web upload pipeline and camera_blind_bench metrics)
// ---------------------------------------------------------------------------
function solveCached(model, cache) {
  var key = CubeCamera.faceletString(model.getFacelets());
  if (Object.prototype.hasOwnProperty.call(cache, key)) return cache[key];
  var ok = false;
  try {
    var res = CubeSolverCFOP.solve(model);
    if (res && res.ok) {
      var check = model.clone();
      check.applySequence(res.moves);
      ok = check.isSolved();
    }
  } catch (e) { ok = false; }
  cache[key] = ok;
  return ok;
}

function scanOpts(width, height, face, whiteBalance, profile) {
  var o = {
    face: face,
    fallbackRect: CubeCamera.defaultGuideRect(width, height),
    whiteBalance: whiteBalance || null,
    autoCalibrate: true,
    calibrationProfile: profile || 'general'
  };
  if (face && face !== 'auto') o.upFace = CubeCamera.GUIDE_UP[face];
  if ((profile || 'general') === 'general') o.collectCandidates = true;
  return o;
}

function evaluateCube(cube, options, solverCache) {
  var profile = options.calibrationProfile || 'general';
  var maxSide = (options.uploadMaxSide != null) ? Number(options.uploadMaxSide)
    : (cube.uploadMaxSide != null ? Number(cube.uploadMaxSide) : 0);
  var frames = {};
  var f, k;
  for (var fi = 0; fi < FACE_ORDER.length; fi++) {
    f = FACE_ORDER[fi];
    var loaded = loadFrame(cube.faces[f]);
    // Mirror the web upload path: downscale the picked photo to max side
    // <= 360 px first, then apply the user's 90-degree rotation.
    if (maxSide > 0) {
      loaded = jpegDecode.resizeRgbaBilinear(loaded.rgba, loaded.width, loaded.height, maxSide);
    }
    var rot = cube.rotations[f] || 0;
    if (rot) loaded = CubeCamera.rotateRgba(loaded.rgba, loaded.width, loaded.height, rot);
    frames[f] = loaded;
  }
  // 1) Adopt-U white balance (same starting point as the upload flow).
  var uFr = frames.U;
  var uRes = CubeCamera.scanFrame(uFr.rgba, uFr.width, uFr.height, scanOpts(uFr.width, uFr.height, 'U', null, profile));
  var wb = uRes.whiteBalance || null;

  // 2) Auto-identify + scan every photo with the current white balance.
  var pipelineFaces = {};
  var duplicateFace = false;
  var faceRecords = [];
  var wrongDetail = [];
  var cellsCorrect = 0, faceDetectCorrect = 0, silentWrong = 0;
  var faceAllCorrect = 0, faceOk = 0, faceReview = 0, faceFail = 0;
  var statusCounts = { ok: 0, review: 0, fail: 0 };
  var allAutoOk = true;
  var autoResults = {}, fixedResults = {};
  for (fi = 0; fi < FACE_ORDER.length; fi++) {
    f = FACE_ORDER[fi];
    var fr0 = frames[f];
    var aRes = CubeCamera.scanFrame(fr0.rgba, fr0.width, fr0.height, scanOpts(fr0.width, fr0.height, 'auto', wb, profile));
    autoResults[f] = aRes;
    fixedResults[f] = aRes;
    if (aRes.face !== f) {
      fixedResults[f] = CubeCamera.scanFrame(fr0.rgba, fr0.width, fr0.height, scanOpts(fr0.width, fr0.height, f, wb, profile));
    }
  }
  // Cube-level candidate resolution (same as the web upload flow / blind
  // benchmark general profile): six photos of one cube -> colour counts +
  // Cubie legality can disambiguate nearly-tied per-face calibrations.
  var resolvedFaces = null;
  var resolutionAmbiguous = false;
  if ((profile || 'general') === 'general') {
    var candByFace = {}, haveAll = true;
    for (fi = 0; fi < FACE_ORDER.length; fi++) {
      f = FACE_ORDER[fi];
      var aForCand = autoResults[f];
      if (aForCand && aForCand.face === f && aForCand.candidates && aForCand.candidates.length) candByFace[f] = aForCand.candidates;
      else { haveAll = false; break; }
    }
    if (haveAll) {
      var rr = CubeCamera.resolveCubeCandidates(candByFace);
      if (rr && rr.ok) resolvedFaces = rr.faces;
      else if (rr && rr.reason === 'ambiguous') resolutionAmbiguous = true;
    }
  }
  var resolvedFaceCount = 0;
  for (fi = 0; fi < FACE_ORDER.length; fi++) {
    f = FACE_ORDER[fi];
    var autoRes = autoResults[f];
    var fixedRes = fixedResults[f];
    var isResolved = !!(resolvedFaces && resolvedFaces[f]);
    if (isResolved) resolvedFaceCount++;
    var effective = isResolved ? resolvedFaces[f] : fixedRes;
    var autoEff = isResolved ? resolvedFaces[f] : autoRes;
    var truth = cube.truthFaces[f];
    var wrong = 0;
    for (k = 0; k < 9; k++) {
      if (effective.colors[k] === truth[k]) cellsCorrect++;
      else {
        wrong++;
        if (wrongDetail.length < 24) {
          wrongDetail.push({ face: f, cell: k, got: effective.colors[k], want: truth[k], autoFace: autoRes.face, status: autoEff.status });
        }
      }
    }
    if (autoRes.face === f) faceDetectCorrect++;
    if (wrong === 0) faceAllCorrect++;
    if (autoEff.status === 'ok') faceOk++;
    else if (autoEff.status === 'review') faceReview++;
    else faceFail++;
    statusCounts[autoEff.status] = (statusCounts[autoEff.status] || 0) + 1;
    if (autoEff.status !== 'ok') allAutoOk = false;
    var autoWrong = 0;
    if (autoRes.face === f) {
      for (k = 0; k < 9; k++) if (autoEff.colors[k] !== truth[k]) autoWrong++;
    }
    if (autoEff.status === 'ok' && (autoRes.face !== f || autoWrong > 0)) silentWrong++;
    if (autoRes.face && FACE_ORDER.indexOf(autoRes.face) >= 0) {
      if (pipelineFaces[autoRes.face]) duplicateFace = true;
      else pipelineFaces[autoRes.face] = effective.colors.slice();
    }
    faceRecords.push({
      face: f,
      autoFace: autoRes.face,
      autoStatus: autoEff.status,
      autoOk: autoEff.ok,
      autoWrongCells: autoWrong,
      autoFaceCorrect: autoRes.face === f,
      cubeResolved: isResolved,
      colorWrongCells: wrong,
      detected: autoRes.detected,
      calibration: autoRes.calibration,
      calibrationAmbiguous: !!autoRes.calibrationAmbiguous,
      minConfidence: autoEff.minConfidence != null ? autoEff.minConfidence : autoRes.minConfidence,
      centerColor: autoRes.centerColor,
      colors: effective.colors.slice(),
      autoColors: autoEff.colors.slice(),
      truth: truth.slice(),
      warnings: autoEff.warnings.slice(0, 3)
    });
  }

  // 3) Legality gate + CFOP solve check.
  var complete = !duplicateFace && FACE_ORDER.every(function (x) { return !!pipelineFaces[x]; });
  var legal = false, legalWrong = false, solveOk = false, solveSkipped = false;
  var full54 = false, full54Color = (cellsCorrect === 54);
  if (complete) {
    var out = CubeCamera.assembleCube(pipelineFaces);
    legal = !!out.ok;
    var pipelineTruth = legal && out.faceletString === cube.truthString;
    full54 = pipelineTruth;
    legalWrong = legal && !pipelineTruth;
    if (legal) {
      if (options.solve === false) solveSkipped = true;
      else solveOk = solveCached(out.model, solverCache);
    }
  }
  var truthEndToEnd = full54 && legal && solveOk;

  return {
    cube: cube.id,
    faces: faceRecords,
    cellsCorrect: cellsCorrect,
    full54Color: full54Color,
    full54: full54,
    faceDetectCorrect: faceDetectCorrect,
    faceAllCorrect: faceAllCorrect,
    faceOk: faceOk,
    faceReview: faceReview,
    faceFail: faceFail,
    silentWrong: silentWrong,
    allAutoOk: allAutoOk,
    statusCounts: statusCounts,
    legal: legal,
    legalWrong: legalWrong,
    solveOk: solveOk,
    solveSkipped: solveSkipped,
    truthEndToEnd: truthEndToEnd,
    duplicateFace: duplicateFace,
    complete: complete,
    cubeResolvedFaces: resolvedFaceCount,
    cubeResolutionAmbiguous: resolutionAmbiguous,
    wrongDetail: wrongDetail
  };
}

function rate(n, d) { return d ? Math.round((n / d) * 10000) / 10000 : 0; }

function evaluateDataset(manifestPath, options) {
  options = options || {};
  var manifest = typeof manifestPath === 'string' ? loadManifest(manifestPath) : manifestPath;
  var profile = options.calibrationProfile || manifest.calibrationProfile || 'general';
  var cubes = manifest.cubes;
  var solverCache = {};
  var prevBudget = CubeSolverCFOP._getBudget();
  if (options.solveBudget) CubeSolverCFOP._setBudget(options.solveBudget);
  var records = [];
  var failures = [];
  var agg = {
    runs: 0, faces: 0, cells: 0, cellsCorrect: 0, faceDetectCorrect: 0,
    faceAllCorrect: 0, faceOk: 0, faceReview: 0, faceFail: 0,
    full54: 0, full54Color: 0, silentWrong: 0, allAutoOk: 0,
    legalRebuild: 0, legalWrong: 0, solveOkOnLegal: 0, truthEndToEnd: 0,
    ok: 0, review: 0, fail: 0,
    resolvedRuns: 0, resolvedFaces: 0, resolutionAmbiguousRuns: 0
  };
  try {
    for (var ci = 0; ci < cubes.length; ci++) {
      var rec;
      try {
        rec = evaluateCube(cubes[ci], {
          calibrationProfile: profile,
          solve: options.solve !== false,
          uploadMaxSide: options.uploadMaxSide
        }, solverCache);
      } catch (e) {
        failures.push({ cube: cubes[ci].id, error: e.message });
        throw new Error('cube ' + cubes[ci].id + ': ' + e.message);
      }
      records.push(rec);
      agg.runs++;
      agg.faces += 6;
      agg.cells += 54;
      agg.cellsCorrect += rec.cellsCorrect;
      agg.faceDetectCorrect += rec.faceDetectCorrect;
      agg.faceAllCorrect += rec.faceAllCorrect || 0;
      agg.faceOk += rec.faceOk || 0;
      agg.faceReview += rec.faceReview || 0;
      agg.faceFail += rec.faceFail || 0;
      agg.full54 += rec.full54 ? 1 : 0;
      agg.full54Color += rec.full54Color ? 1 : 0;
      agg.silentWrong += rec.silentWrong;
      if (rec.cubeResolvedFaces > 0) agg.resolvedRuns++;
      agg.resolvedFaces += rec.cubeResolvedFaces || 0;
      if (rec.cubeResolutionAmbiguous) agg.resolutionAmbiguousRuns++;
      agg.allAutoOk += rec.allAutoOk ? 1 : 0;
      agg.legalRebuild += rec.legal ? 1 : 0;
      agg.legalWrong += rec.legalWrong ? 1 : 0;
      agg.solveOkOnLegal += rec.solveOk ? 1 : 0;
      agg.truthEndToEnd += rec.truthEndToEnd ? 1 : 0;
      agg.ok += rec.statusCounts.ok || 0;
      agg.review += rec.statusCounts.review || 0;
      agg.fail += rec.statusCounts.fail || 0;
      if (rec.silentWrong || rec.legalWrong) {
        failures.push({
          cube: rec.cube, silentWrong: rec.silentWrong, legalWrong: rec.legalWrong,
          full54: rec.full54, cellsCorrect: rec.cellsCorrect, wrong: rec.wrongDetail.slice(0, 6)
        });
      }
    }
  } finally {
    CubeSolverCFOP._setBudget(prevBudget);
  }
  return {
    kind: 'real-photo-offline-eval',
    note: 'Offline evaluation of user-supplied real photos against hand-labelled ground-truth facelets.  This tool only measures; real-camera acceptance is still a separate human review.',
    name: manifest.name,
    calibrationProfile: profile,
    manifestPath: manifest.manifestPath || null,
    runs: agg.runs,
    faces: agg.faces,
    cells: agg.cells,
    cellAccuracy: rate(agg.cellsCorrect, agg.cells),
    faceDetectAccuracy: rate(agg.faceDetectCorrect, agg.faces),
    faceAllCorrectRate: rate(agg.faceAllCorrect, agg.faces),
    faceOkRate: rate(agg.faceOk, agg.faces),
    faceReviewRate: rate(agg.faceReview, agg.faces),
    faceFailRate: rate(agg.faceFail, agg.faces),
    full54ColorRate: rate(agg.full54Color, agg.runs),
    full54Rate: rate(agg.full54, agg.runs),
    silentWrongFaces: agg.silentWrong,
    autoAllOkRate: rate(agg.allAutoOk, agg.runs),
    resolvedRuns: agg.resolvedRuns || 0,
    resolvedFaces: agg.resolvedFaces || 0,
    resolutionAmbiguousRuns: agg.resolutionAmbiguousRuns || 0,
    legalRebuildRate: rate(agg.legalRebuild, agg.runs),
    legalWrongRuns: agg.legalWrong,
    solveOkOnLegalRate: rate(agg.solveOkOnLegal, agg.legalRebuild),
    truthEndToEndRate: rate(agg.truthEndToEnd, agg.runs),
    statusCounts: { ok: agg.ok, review: agg.review, fail: agg.fail },
    failures: failures,
    cubes: records
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
function pct(v) { return (Math.round(v * 10000) / 100) + '%'; }

function main() {
  var args = {};
  for (var i = 2; i < process.argv.length; i++) {
    var a = process.argv[i];
    if (a.slice(0, 2) === '--') {
      var k = a.slice(2);
      var v = (i + 1 < process.argv.length && process.argv[i + 1].slice(0, 2) !== '--') ? process.argv[++i] : true;
      args[k] = v;
    }
  }
  if (!args.manifest) {
    console.error('usage: node tools/camera_real_eval.js --manifest <manifest.json> [--json] [--out result.json] [--no-solve] [--strict]');
    process.exit(2);
  }
  var summary = evaluateDataset(String(args.manifest), {
    solve: args['no-solve'] ? false : true,
    calibrationProfile: args.profile ? String(args.profile) : undefined
  });
  summary.meta = {
    node: process.version,
    platform: process.platform + ' ' + process.arch,
    date: new Date().toISOString()
  };
  if (args.out) fs.writeFileSync(String(args.out), JSON.stringify(summary, null, 2) + '\n');
  if (args.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log('REAL PHOTO offline evaluation (ground-truth facelets): ' + summary.name);
    console.log('cubes=' + summary.runs + ' faces=' + summary.faces + ' cells=' + summary.cells +
      ' profile=' + summary.calibrationProfile);
    console.log('cellAccuracy=' + pct(summary.cellAccuracy) +
      ' faceDetect=' + pct(summary.faceDetectAccuracy) +
      ' faceAllCorrect=' + pct(summary.faceAllCorrectRate) +
      ' faceOk=' + pct(summary.faceOkRate) +
      ' faceReview=' + pct(summary.faceReviewRate) +
      ' faceFail=' + pct(summary.faceFailRate) +
      ' full54Color=' + pct(summary.full54ColorRate) +
      ' full54=' + pct(summary.full54Rate) +
      ' legalRebuild=' + pct(summary.legalRebuildRate) +
      ' legalWrong=' + summary.legalWrongRuns +
      ' silentWrongFaces=' + summary.silentWrongFaces +
      ' solveOnLegal=' + pct(summary.solveOkOnLegalRate) +
      ' truthE2E=' + pct(summary.truthEndToEndRate) +
      ' autoAllOk=' + pct(summary.autoAllOkRate));
    console.log('status: ok=' + summary.statusCounts.ok + ' review=' + summary.statusCounts.review + ' fail=' + summary.statusCounts.fail);
    for (var ci = 0; ci < summary.cubes.length; ci++) {
      var c = summary.cubes[ci];
      console.log('  cube ' + c.cube + ': cells ' + c.cellsCorrect + '/54' +
        ' full54Color=' + (c.full54Color ? 'Y' : 'N') +
        ' full54=' + (c.full54 ? 'Y' : 'N') +
        ' faceDetect=' + c.faceDetectCorrect + '/6' +
        ' legal=' + (c.legal ? 'Y' : 'N') +
        ' legalWrong=' + (c.legalWrong ? 'Y' : 'N') +
        ' solve=' + (c.solveOk ? 'Y' : 'N') +
        ' silentWrong=' + c.silentWrong);
      for (var wi = 0; wi < c.wrongDetail.length && wi < 4; wi++) {
        var w = c.wrongDetail[wi];
        console.log('    wrong ' + w.face + '[' + w.cell + '] got=' + w.got + ' want=' + w.want + ' autoFace=' + w.autoFace + ' status=' + w.status);
      }
    }
  }
  if (args.strict && (summary.silentWrongFaces > 0 || summary.legalWrongRuns > 0)) {
    process.exit(1);
  }
}

if (require.main === module) main();

module.exports = {
  loadFrame: loadFrame,
  loadManifest: loadManifest,
  evaluateDataset: evaluateDataset,
  evaluateCube: evaluateCube,
  decodePng: decodePng,
  decodeJpeg: jpegDecode.decodeJpeg,
  decodeBmp: decodeBmp,
  decodePpm: decodePpm,
  decodeRawJson: decodeRawJson
};
