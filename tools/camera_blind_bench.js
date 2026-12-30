'use strict';
// Independent synthetic/simulated blind benchmark for CubeCamera colour
// calibration (Issue #4 review 2026-12-30 follow-up).
//
// NOT real-camera validation.  It renders six frames per cube with an
// independent blind scenario matrix (casts, mixed light, glare, print
// variations, simulated camera pipelines/resolutions), then runs the exact
// upload scan path for several calibration profiles:
//   * global-wb : U-face white balance only (pre-autoCalibrate baseline)
//   * legacy    : b4815ad upload calibration (25 R/B gains + RGB residual)
//   * general   : 3-channel log-gain grid + white-point estimators + Lab/HSV
//                 residual + local refinement + fit safety gate, plus
//                 cube-level candidate resolution across the six photos
//                 (colour counts x 9 + Cubie legality; Issue #4 follow-up)
// Metrics are always compared against the ground-truth sticker state; a legal
// Cubie reconstruction is reported separately and never equated with truth.
//
// CLI:
//   node tools/camera_blind_bench.js [--cubes 8] [--json] [--out file.json]
// Module:
//   require('./tools/camera_blind_bench.js') -> SCENARIOS, runBlindBenchmark, ...

var path = require('path');
var fs = require('fs');
var os = require('os');

var CubeModel = require(path.join(__dirname, '..', 'src', 'model.js')).CubeModel;
var CubeCamera = require(path.join(__dirname, '..', 'src', 'camera.js')).CubeCamera;
var RandomState = require(path.join(__dirname, '..', 'src', 'scramble.js')).RandomState;
var CubeSolverCFOP = require(path.join(__dirname, '..', 'src', 'solver_cfop.js')).CubeSolverCFOP;

var FACE_ORDER = CubeCamera.FACE_ORDER;
var GUIDE_UP = CubeCamera.GUIDE_UP;
// Reference sticker palette for blind scene synthesis (kept local so the
// blind data generator does not import calibration reference data).
var BLIND_STICKER_RGB = {
  U: [245, 245, 245], D: [250, 215, 0], F: [0, 165, 80],
  B: [0, 80, 190], L: [255, 120, 0], R: [205, 25, 35]
};
var BLIND_SEED_BASE = 20270101;

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function luma(c) { return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; }

function mulberry32(seed) {
  var a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministic sticker print / material variation (independent of calibration
// parameters): saturation compression towards luma, per-channel print jitter
// and channel shift factors.
function makeBlindPalette(spec) {
  spec = spec || {};
  var seed = (spec.seed || 1) >>> 0;
  var rnd = mulberry32(seed);
  var sat = spec.sat == null ? 1 : spec.sat;
  var jitter = spec.jitter || 0;
  var shift = spec.shift || [1, 1, 1];
  var out = {};
  for (var fi = 0; fi < FACE_ORDER.length; fi++) {
    var f = FACE_ORDER[fi];
    var c = BLIND_STICKER_RGB[f].slice();
    var L = luma(c);
    c = c.map(function (v) { return L + (v - L) * sat; });
    if (jitter) c = c.map(function (v) { return v * (1 + (rnd() * 2 - 1) * jitter); });
    c = c.map(function (v, i) { return Math.max(0, Math.min(255, Math.round(v * shift[i]))); });
    out[f] = c;
  }
  return out;
}

// Simulated camera / ISP pipelines.  A 3x3 channel mixing matrix models sensor
// crosstalk / ISP colour processing that a pure diagonal gain cannot invert.
var DEVICE_PROFILES = {
  standard: { gamma: 1.0, contrast: 1.0, sat: 1.0, matrix: null, noise: 0, res: [240, 180] },
  compact: {
    gamma: 1.06, contrast: 0.96, sat: 0.93, matrix: null, noise: 2, res: [240, 180]
  },
  lowend: {
    gamma: 1.18, contrast: 0.90, sat: 0.84,
    matrix: [[0.94, 0.06, 0.00], [0.04, 0.92, 0.04], [0.00, 0.05, 0.95]],
    noise: 6, res: [160, 120]
  },
  hdr: {
    gamma: 0.90, contrast: 1.12, sat: 1.12, matrix: null, noise: 1, res: [320, 240]
  }
};

function applyCastField(rgba, w, h, castA, castB, axis) {
  var out = new Uint8ClampedArray(rgba.length);
  var hasB = !!castB;
  var A = castA || [1, 1, 1], B = castB || A;
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var i = (y * w + x) * 4;
      var t = 0;
      if (hasB) {
        if (axis === 'y') t = y / Math.max(1, h - 1);
        else if (axis === 'diag') t = (x + y) / Math.max(1, w + h - 2);
        else t = x / Math.max(1, w - 1);
      }
      var cr = A[0] * (1 - t) + B[0] * t;
      var cg = A[1] * (1 - t) + B[1] * t;
      var cb = A[2] * (1 - t) + B[2] * t;
      out[i] = clamp(Math.round(rgba[i] * cr), 0, 255);
      out[i + 1] = clamp(Math.round(rgba[i + 1] * cg), 0, 255);
      out[i + 2] = clamp(Math.round(rgba[i + 2] * cb), 0, 255);
      out[i + 3] = rgba[i + 3];
    }
  }
  return out;
}

function applyDevice(rgba, w, h, dev, seed) {
  if (!dev) return rgba;
  var out = new Uint8ClampedArray(rgba.length);
  var rnd = mulberry32((seed || 1) >>> 0);
  var gamma = dev.gamma == null ? 1 : dev.gamma;
  var contrast = dev.contrast == null ? 1 : dev.contrast;
  var sat = dev.sat == null ? 1 : dev.sat;
  var matrix = dev.matrix || null;
  var noise = dev.noise || 0;
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var i = (y * w + x) * 4;
      var r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      if (gamma !== 1) {
        r = 255 * Math.pow(clamp(r, 0, 255) / 255, gamma);
        g = 255 * Math.pow(clamp(g, 0, 255) / 255, gamma);
        b = 255 * Math.pow(clamp(b, 0, 255) / 255, gamma);
      }
      if (matrix) {
        var nr = matrix[0][0] * r + matrix[0][1] * g + matrix[0][2] * b;
        var ng = matrix[1][0] * r + matrix[1][1] * g + matrix[1][2] * b;
        var nb = matrix[2][0] * r + matrix[2][1] * g + matrix[2][2] * b;
        r = nr; g = ng; b = nb;
      }
      if (sat !== 1) {
        var L = 0.299 * r + 0.587 * g + 0.114 * b;
        r = L + (r - L) * sat; g = L + (g - L) * sat; b = L + (b - L) * sat;
      }
      if (contrast !== 1) {
        r = (r - 128) * contrast + 128;
        g = (g - 128) * contrast + 128;
        b = (b - 128) * contrast + 128;
      }
      if (noise) {
        var n0 = (rnd() * 2 - 1) * noise;
        var n1 = (rnd() * 2 - 1) * noise;
        var n2 = (rnd() * 2 - 1) * noise;
        r += n0; g += n1; b += n2;
      }
      out[i] = clamp(Math.round(r), 0, 255);
      out[i + 1] = clamp(Math.round(g), 0, 255);
      out[i + 2] = clamp(Math.round(b), 0, 255);
      out[i + 3] = rgba[i + 3];
    }
  }
  return out;
}

// Blind scenarios: every entry is fixed once with its own palette seed; none
// of these seeds/scenarios were used to tune the calibration grid or weights.
var SCENARIOS = [
  {
    name: 'neutral-clean', cat: 'neutral', device: 'standard',
    cast: [1.01, 1.0, 0.99], palette: makeBlindPalette({ sat: 0.98, jitter: 0.02, seed: 8101 })
  },
  {
    name: 'warm-cast', cat: 'cast', device: 'compact',
    cast: [1.30, 1.0, 0.74], palette: makeBlindPalette({ sat: 0.94, jitter: 0.04, seed: 8102 })
  },
  {
    name: 'cool-cast', cat: 'cast', device: 'standard',
    cast: [0.76, 1.0, 1.30], palette: makeBlindPalette({ sat: 0.93, jitter: 0.04, seed: 8103 })
  },
  {
    name: 'red-cast', cat: 'cast', device: 'standard',
    cast: [1.36, 0.90, 0.82], palette: makeBlindPalette({ sat: 0.91, jitter: 0.05, seed: 8104 })
  },
  {
    name: 'blue-cast', cat: 'cast', device: 'hdr',
    cast: [0.80, 0.95, 1.36], palette: makeBlindPalette({ sat: 0.90, jitter: 0.05, seed: 8105 })
  },
  {
    name: 'green-cast', cat: 'cast', device: 'compact',
    cast: [0.80, 1.32, 0.84], palette: makeBlindPalette({ sat: 0.89, jitter: 0.05, seed: 8106 })
  },
  {
    name: 'magenta-cast', cat: 'cast', device: 'lowend',
    cast: [1.25, 0.78, 1.26], palette: makeBlindPalette({ sat: 0.88, jitter: 0.06, seed: 8107 })
  },
  {
    name: 'per-face-casts', cat: 'cast', device: 'standard',
    perFaceCast: {
      U: [1.25, 1.0, 0.80], D: [0.82, 1.0, 1.20], F: [0.82, 1.30, 0.86],
      B: [1.25, 0.80, 1.25], L: [1.10, 1.0, 0.90], R: [0.90, 1.0, 1.10]
    },
    palette: makeBlindPalette({ sat: 0.92, jitter: 0.04, seed: 8108 })
  },
  {
    name: 'mixed-warm-cool', cat: 'mixed', device: 'compact',
    cast: [1.28, 1.0, 0.76], cast2: [0.78, 1.0, 1.28], mixAxis: 'x',
    palette: makeBlindPalette({ sat: 0.93, jitter: 0.04, seed: 8109 })
  },
  {
    name: 'mixed-green-magenta', cat: 'mixed', device: 'lowend',
    cast: [0.82, 1.30, 0.88], cast2: [1.18, 0.86, 1.12], mixAxis: 'y',
    palette: makeBlindPalette({ sat: 0.90, jitter: 0.05, seed: 8110 })
  },
  {
    name: 'strong-glare', cat: 'glare', device: 'standard',
    cast: [1.12, 1.0, 0.88], gloss: { fx: 0.50, fy: 0.43, fr: 0.11, k: 125 },
    palette: makeBlindPalette({ sat: 0.88, jitter: 0.05, seed: 8111 })
  },
  {
    name: 'matte-worn-print', cat: 'print', device: 'hdr',
    cast: [1.06, 1.0, 0.94], blur: 1,
    palette: makeBlindPalette({ sat: 0.82, jitter: 0.08, shift: [1.01, 0.99, 0.97], seed: 8112 })
  },
  {
    name: 'lowlight-noisy', cat: 'lowlight', device: 'lowend',
    light0: 0.50, light1: 0.65, cast: [1.16, 1.0, 0.86],
    palette: makeBlindPalette({ sat: 0.90, jitter: 0.05, seed: 8113 })
  },
  {
    name: 'hdr-vivid-blur', cat: 'device', device: 'hdr',
    cast: [0.90, 1.04, 1.14], blur: 1,
    palette: makeBlindPalette({ sat: 1.05, jitter: 0.04, seed: 8114 })
  }
];

// Second independent holdout matrix (fresh seed base, fresh palettes and
// parameters; defined AFTER the conditional-highlight sampling change so it
// is not the matrix used to diagnose/fix strong glare).  Still synthetic /
// simulated, not real-camera validation.
var HOLDOUT_SEED_BASE = 20270307;
var HOLDOUT_SCENARIOS = [
  {
    name: 'holdout-neutral', cat: 'neutral', device: 'standard',
    cast: [1.02, 1.0, 0.97], palette: makeBlindPalette({ sat: 0.95, jitter: 0.03, seed: 9101 })
  },
  {
    name: 'holdout-warm', cat: 'cast', device: 'compact',
    cast: [1.34, 1.0, 0.70], palette: makeBlindPalette({ sat: 0.92, jitter: 0.05, seed: 9102 })
  },
  {
    name: 'holdout-cool', cat: 'cast', device: 'hdr',
    cast: [0.72, 1.0, 1.34], palette: makeBlindPalette({ sat: 0.91, jitter: 0.05, seed: 9103 })
  },
  {
    name: 'holdout-green', cat: 'cast', device: 'standard',
    cast: [0.78, 1.34, 0.82], palette: makeBlindPalette({ sat: 0.90, jitter: 0.05, seed: 9104 })
  },
  {
    name: 'holdout-magenta', cat: 'cast', device: 'lowend',
    cast: [1.32, 0.86, 1.14], palette: makeBlindPalette({ sat: 0.89, jitter: 0.06, seed: 9105 })
  },
  {
    name: 'holdout-per-face', cat: 'cast', device: 'standard',
    perFaceCast: {
      U: [0.84, 1.0, 1.22], D: [1.24, 0.98, 0.78], F: [1.20, 0.82, 1.18],
      B: [0.84, 1.28, 0.88], L: [0.94, 1.0, 1.08], R: [1.08, 1.0, 0.92]
    },
    palette: makeBlindPalette({ sat: 0.93, jitter: 0.04, seed: 9106 })
  },
  {
    name: 'holdout-mixed-diag', cat: 'mixed', device: 'compact',
    cast: [1.24, 1.0, 0.80], cast2: [0.82, 0.92, 1.26], mixAxis: 'diag',
    palette: makeBlindPalette({ sat: 0.92, jitter: 0.04, seed: 9107 })
  },
  {
    name: 'holdout-glare-low', cat: 'glare', device: 'standard',
    cast: [1.04, 1.0, 0.96], gloss: { fx: 0.44, fy: 0.56, fr: 0.12, k: 130 },
    palette: makeBlindPalette({ sat: 0.90, jitter: 0.04, seed: 9108 })
  },
  {
    name: 'holdout-glare-blur', cat: 'glare', device: 'hdr',
    cast: [0.94, 1.0, 1.08], gloss: { fx: 0.57, fy: 0.47, fr: 0.10, k: 115 }, blur: 1,
    palette: makeBlindPalette({ sat: 0.91, jitter: 0.05, seed: 9109 })
  },
  {
    name: 'holdout-print', cat: 'print', device: 'hdr',
    cast: [1.02, 1.0, 0.98], blur: 2,
    palette: makeBlindPalette({ sat: 0.80, jitter: 0.09, shift: [0.98, 1.01, 0.96], seed: 9110 })
  },
  {
    name: 'holdout-lowlight', cat: 'lowlight', device: 'lowend',
    light0: 0.42, light1: 0.56, cast: [1.10, 1.0, 0.92],
    palette: makeBlindPalette({ sat: 0.88, jitter: 0.06, seed: 9111 })
  },
  {
    name: 'holdout-vivid', cat: 'device', device: 'hdr',
    cast: [0.92, 1.05, 1.12], blur: 1,
    palette: makeBlindPalette({ sat: 1.08, jitter: 0.05, seed: 9112 })
  }
];

function renderBlindFrame(photo, scenario, face, seed) {
  var devName = scenario.device || 'standard';
  var dev = DEVICE_PROFILES[devName] || DEVICE_PROFILES.standard;
  var res = scenario.res || dev.res || [240, 180];
  var w = res[0], h = res[1];
  var opts = {
    width: w, height: h,
    light0: scenario.light0 == null ? 0.78 : scenario.light0,
    light1: scenario.light1 == null ? 1.04 : scenario.light1,
    palette: scenario.palette,
    noise: 0
  };
  if (scenario.blur) opts.blur = scenario.blur;
  if (scenario.gloss) {
    var g = scenario.gloss;
    opts.gloss = {
      x: Math.round(g.fx * w), y: Math.round(g.fy * h),
      r: Math.max(2, Math.round(g.fr * Math.min(w, h))), k: g.k
    };
  }
  var fr = CubeCamera.syntheticFrame(photo, opts);
  var castA = null, castB = null;
  if (scenario.perFaceCast) {
    castA = scenario.perFaceCast[face] || [1, 1, 1];
  } else {
    castA = scenario.cast || [1, 1, 1];
    castB = scenario.cast2 || null;
  }
  var rgba = fr.rgba;
  if (castA || castB) rgba = applyCastField(rgba, w, h, castA || [1, 1, 1], castB, scenario.mixAxis || 'x');
  if (devName !== 'standard') rgba = applyDevice(rgba, w, h, dev, seed);
  return { rgba: rgba, width: w, height: h, rect: fr.rect, quad: fr.quad };
}

function profileScanOpts(profile, width, height, whiteBalance, face) {
  var o = {
    face: face,
    fallbackRect: CubeCamera.defaultGuideRect(width, height),
    whiteBalance: whiteBalance || null
  };
  if (face && face !== 'auto') o.upFace = GUIDE_UP[face];
  if (profile === 'legacy') {
    o.autoCalibrate = true;
    o.calibrationProfile = 'legacy';
  } else if (profile === 'general') {
    o.autoCalibrate = true;
    o.calibrationProfile = 'general';
    o.collectCandidates = true;
  }
  return o;
}

function emptyStats() {
  return {
    runs: 0, faces: 0, cells: 0, cellsCorrect: 0,
    faceDetectCorrect: 0, full54: 0, full54Color: 0, silentWrong: 0,
    legalRebuild: 0, legalWrong: 0,
    solveOkOnLegal: 0, truthEndToEnd: 0,
    autoAllOk: 0, resolvedRuns: 0, resolvedFaceChanges: 0, resolutionAmbiguous: 0,
    byScenario: {}, byCat: {}
  };
}

function bucketStats(container, key) {
  if (!container[key]) {
    container[key] = { runs: 0, faces: 0, cells: 0, cellsCorrect: 0, faceDetectCorrect: 0, full54: 0, full54Color: 0, silentWrong: 0, legalRebuild: 0, legalWrong: 0, solveOkOnLegal: 0, truthEndToEnd: 0, resolvedRuns: 0, resolvedFaceChanges: 0, resolutionAmbiguous: 0 };
  }
  return container[key];
}

function addToBucket(container, key, rec) {
  var b = bucketStats(container, key);
  b.runs++; b.faces += 6; b.cells += 54; b.cellsCorrect += rec.cellsCorrect;
  b.faceDetectCorrect += rec.faceDetectCorrect;
  b.full54 += rec.full54 ? 1 : 0;
  b.full54Color += rec.full54Color ? 1 : 0;
  b.silentWrong += rec.silentWrong;
  b.legalRebuild += rec.legal ? 1 : 0;
  b.legalWrong += rec.legalWrong ? 1 : 0;
  b.solveOkOnLegal += rec.solveOk ? 1 : 0;
  b.truthEndToEnd += rec.truthEndToEnd ? 1 : 0;
}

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

function evalProfileRun(profile, frames, fl, truthString, solverCache, profileAgg, scenario) {
  var truthFaces = {};
  var i, f;
  for (i = 0; i < FACE_ORDER.length; i++) {
    f = FACE_ORDER[i];
    truthFaces[f] = fl[f][0].concat(fl[f][1], fl[f][2]);
  }
  // White balance from the U-face scan (same starting point as the upload flow).
  var uFr = frames.U;
  var uOpts = profileScanOpts(profile, uFr.width, uFr.height, null, 'U');
  var uRes = CubeCamera.scanFrame(uFr.rgba, uFr.width, uFr.height, uOpts);
  var wb = uRes.whiteBalance || null;

  var pipelineFaces = {};
  var duplicateFace = false;
  var cellsCorrect = 0;
  var faceDetectCorrect = 0;
  var silentWrong = 0;
  var allStatusOk = true;
  var wrongDetail = [];
  var autoResults = {};
  var fixedResults = {};

  // First pass: per-face auto scan (general collects candidate grids).
  for (i = 0; i < FACE_ORDER.length; i++) {
    f = FACE_ORDER[i];
    var fr0 = frames[f];
    var aRes = CubeCamera.scanFrame(fr0.rgba, fr0.width, fr0.height,
      profileScanOpts(profile, fr0.width, fr0.height, wb, 'auto'));
    autoResults[f] = aRes;
    fixedResults[f] = aRes;
    if (aRes.face !== f) {
      fixedResults[f] = CubeCamera.scanFrame(fr0.rgba, fr0.width, fr0.height,
        profileScanOpts(profile, fr0.width, fr0.height, wb, f));
    }
  }

  // Issue #4 residual follow-up: when six photos of the same cube are
  // available, general profile can resolve ambiguous per-face calibrations
  // with the global constraints (6 colours x 9 cells + Cubie legality).
  var resolvedFaces = null;
  var resolvedInfo = null;
  var resolutionAmbiguous = false;
  if (profile === 'general') {
    var candByFace = {};
    var haveAll = true;
    for (i = 0; i < FACE_ORDER.length; i++) {
      f = FACE_ORDER[i];
      var aForCand = autoResults[f];
      if (aForCand && aForCand.face === f && aForCand.candidates && aForCand.candidates.length) {
        candByFace[f] = aForCand.candidates;
      } else { haveAll = false; break; }
    }
    if (haveAll) {
      var rr = CubeCamera.resolveCubeCandidates(candByFace);
      if (rr && rr.ok) {
        resolvedFaces = rr.faces;
        resolvedInfo = { legalCount: rr.legalCount, margin: rr.margin, score: rr.score };
      } else if (rr && rr.reason === 'ambiguous') {
        resolutionAmbiguous = true;
      }
    }
  }

  for (i = 0; i < FACE_ORDER.length; i++) {
    f = FACE_ORDER[i];
    var autoRes = autoResults[f];
    var fixedRes = fixedResults[f];
    var effective = (resolvedFaces && resolvedFaces[f]) ? resolvedFaces[f] : fixedRes;
    var truth = truthFaces[f];
    var correct = 0;
    for (var k = 0; k < 9; k++) {
      if (effective.colors[k] === truth[k]) correct++;
      else if (wrongDetail.length < 6) {
        wrongDetail.push({ face: f, idx: k, got: effective.colors[k], want: truth[k], status: effective.status, res: effective.calibrationResidual });
      }
    }
    cellsCorrect += correct;
    if (autoRes.face === f) faceDetectCorrect++;
    var effAuto = (resolvedFaces && resolvedFaces[f]) ? resolvedFaces[f] : autoRes;
    if (effAuto.status !== 'ok') allStatusOk = false;
    if (effAuto.status === 'ok') {
      if (autoRes.face !== f) silentWrong++;
      else {
        var wrongOnAuto = false;
        for (var k2 = 0; k2 < 9; k2++) if (effAuto.colors[k2] !== truth[k2]) wrongOnAuto = true;
        if (wrongOnAuto) silentWrong++;
      }
    }
    // Upload pipeline: use the auto-detected face + its (possibly cube-level
    // resolved) scan result; a null or duplicate face leaves the set incomplete.
    if (autoRes.face && FACE_ORDER.indexOf(autoRes.face) >= 0) {
      if (pipelineFaces[autoRes.face]) duplicateFace = true;
      else pipelineFaces[autoRes.face] = effective.colors.slice();
    }
  }

  var full54Color = cellsCorrect === 54;
  var full54 = false;
  var legal = false, legalWrong = false, solveOk = false, truthEndToEnd = false;
  var complete = !duplicateFace && FACE_ORDER.every(function (x) { return !!pipelineFaces[x]; });
  if (complete) {
    var out = CubeCamera.assembleCube(pipelineFaces);
    legal = !!out.ok;
    var pipelineTruth = legal && out.faceletString === truthString;
    full54 = pipelineTruth;
    if (legal) {
      legalWrong = !pipelineTruth;
      solveOk = solveCached(out.model, solverCache);
      truthEndToEnd = pipelineTruth && solveOk;
    }
  }

  var resolvedChanged = 0;
  if (resolvedFaces) {
    for (var rci = 0; rci < FACE_ORDER.length; rci++) {
      var rcf = FACE_ORDER[rci];
      if (!resolvedFaces[rcf] || !fixedResults[rcf]) continue;
      var beforeCmp = fixedResults[rcf].face === rcf ? fixedResults[rcf].colors.join('') : '';
      if (resolvedFaces[rcf].colors.join('') !== beforeCmp) resolvedChanged++;
    }
  }
  var rec = {
    scenario: scenario.name, cat: scenario.cat, cube: null,
    cellsCorrect: cellsCorrect, full54: full54, full54Color: full54Color,
    faceDetectCorrect: faceDetectCorrect, silentWrong: silentWrong,
    legal: legal, legalWrong: legalWrong, solveOk: solveOk,
    truthEndToEnd: truthEndToEnd, allStatusOk: allStatusOk, wrongDetail: wrongDetail,
    resolved: !!resolvedFaces, resolvedChanged: resolvedChanged, resolutionAmbiguous: resolutionAmbiguous
  };
  profileAgg.runs++;
  profileAgg.faces += 6;
  profileAgg.cells += 54;
  profileAgg.cellsCorrect += cellsCorrect;
  profileAgg.faceDetectCorrect += faceDetectCorrect;
  profileAgg.full54 += full54 ? 1 : 0;
  profileAgg.full54Color += full54Color ? 1 : 0;
  profileAgg.silentWrong += silentWrong;
  profileAgg.legalRebuild += legal ? 1 : 0;
  profileAgg.legalWrong += legalWrong ? 1 : 0;
  profileAgg.solveOkOnLegal += solveOk ? 1 : 0;
  profileAgg.truthEndToEnd += truthEndToEnd ? 1 : 0;
  profileAgg.autoAllOk += allStatusOk ? 1 : 0;
  profileAgg.resolvedRuns += resolvedFaces ? 1 : 0;
  profileAgg.resolvedFaceChanges += resolvedChanged;
  profileAgg.resolutionAmbiguous += resolutionAmbiguous ? 1 : 0;
  addToBucket(profileAgg.byScenario, scenario.name, rec);
  addToBucket(profileAgg.byCat, scenario.cat, rec);
  return rec;
}

function summarizeProfile(agg) {
  function rate(n, d) { return d ? Math.round((n / d) * 10000) / 10000 : 0; }
  return {
    runs: agg.runs,
    faces: agg.faces,
    cells: agg.cells,
    cellAccuracy: rate(agg.cellsCorrect, agg.cells),
    faceDetectAccuracy: rate(agg.faceDetectCorrect, agg.faces),
    full54Rate: rate(agg.full54, agg.runs),
    full54ColorRate: rate(agg.full54Color, agg.runs),
    silentWrongFaces: agg.silentWrong,
    autoAllOkRate: rate(agg.autoAllOk, agg.runs),
    resolvedRuns: agg.resolvedRuns || 0,
    resolvedFaceChanges: agg.resolvedFaceChanges || 0,
    resolutionAmbiguousRuns: agg.resolutionAmbiguous || 0,
    legalRebuildRate: rate(agg.legalRebuild, agg.runs),
    legalWrongRuns: agg.legalWrong,
    solveOkOnLegalRate: rate(agg.solveOkOnLegal, agg.legalRebuild),
    truthEndToEndRate: rate(agg.truthEndToEnd, agg.runs),
    byScenario: agg.byScenario,
    byCat: agg.byCat
  };
}

function runBlindBenchmark(options) {
  options = options || {};
  var cubes = options.cubes == null ? 8 : (options.cubes | 0);
  var profiles = options.profiles || ['global-wb', 'legacy', 'general'];
  var scenarios = options.scenarios || SCENARIOS;
  var prevBudget = CubeSolverCFOP._getBudget();
  if (options.solveBudget) CubeSolverCFOP._setBudget(options.solveBudget);
  var aggs = {};
  var failures = [];
  for (var pi = 0; pi < profiles.length; pi++) aggs[profiles[pi]] = emptyStats();
  var solverCache = {};
  try {
    for (var ci = 0; ci < cubes; ci++) {
      var seed = (options.seedBase || BLIND_SEED_BASE) + ci * 1009;
      var rng = RandomState.mulberry32(seed);
      var draw = RandomState.scramble({ rng: rng });
      var cube = new CubeModel();
      cube.applySequence(draw.moves);
      var fl = cube.getFacelets();
      var truthString = CubeCamera.faceletString(fl);
      for (var si = 0; si < scenarios.length; si++) {
        var sc = scenarios[si];
        var frames = {};
        for (var fi = 0; fi < FACE_ORDER.length; fi++) {
          var f = FACE_ORDER[fi];
          var photo = CubeCamera.modelToPhotoGrid(f, fl[f], GUIDE_UP[f]);
          var frameSeed = (ci + 1) * 100003 + (si + 1) * 1009 + (fi + 1) * 17;
          frames[f] = renderBlindFrame(photo, sc, f, frameSeed);
        }
        for (var pj = 0; pj < profiles.length; pj++) {
          var rec = evalProfileRun(profiles[pj], frames, fl, truthString, solverCache, aggs[profiles[pj]], sc);
          rec.cube = ci;
          rec.scramble = draw.moves.join(' ');
          if (failures.length < 12 && (rec.silentWrong || rec.legalWrong)) {
            failures.push({
              profile: profiles[pj], cube: ci, scenario: sc.name,
              silentWrong: rec.silentWrong, legalWrong: rec.legalWrong,
              full54: rec.full54, cellsCorrect: rec.cellsCorrect, wrong: rec.wrongDetail.slice(0, 3)
            });
          }
        }
      }
    }
  } finally {
    CubeSolverCFOP._setBudget(prevBudget);
  }
  var summary = { cubes: cubes, scenarios: scenarios.length, runsPerProfile: cubes * scenarios.length, profiles: {}, failures: failures };
  for (var pk = 0; pk < profiles.length; pk++) summary.profiles[profiles[pk]] = summarizeProfile(aggs[profiles[pk]]);
  summary.byScenario = {};
  for (var pi2 = 0; pi2 < scenarios.length; pi2++) {
    var name = scenarios[pi2].name;
    summary.byScenario[name] = { cat: scenarios[pi2].cat, device: scenarios[pi2].device };
    for (var pk2 = 0; pk2 < profiles.length; pk2++) {
      var prof = profiles[pk2];
      var b = aggs[prof].byScenario[name];
      if (!b) continue;
      summary.byScenario[name][prof] = {
        runs: b.runs,
        cellAccuracy: b.cells ? Math.round((b.cellsCorrect / b.cells) * 10000) / 10000 : 0,
        full54Rate: b.runs ? Math.round((b.full54 / b.runs) * 1000) / 1000 : 0,
        full54ColorRate: b.runs ? Math.round((b.full54Color / b.runs) * 1000) / 1000 : 0,
        faceDetectAccuracy: b.faces ? Math.round((b.faceDetectCorrect / b.faces) * 1000) / 1000 : 0,
        legalRebuildRate: b.runs ? Math.round((b.legalRebuild / b.runs) * 1000) / 1000 : 0,
        legalWrongRuns: b.legalWrong,
        solveOkOnLegalRate: b.legalRebuild ? Math.round((b.solveOkOnLegal / b.legalRebuild) * 1000) / 1000 : 0,
        truthEndToEndRate: b.runs ? Math.round((b.truthEndToEnd / b.runs) * 1000) / 1000 : 0,
        silentWrong: b.silentWrong
      };
    }
  }
  return summary;
}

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
  var cubes = args.cubes != null ? Number(args.cubes) : 8;
  var set = args.set === 'holdout' ? 'holdout' : 'blind';
  var scenarios = set === 'holdout' ? HOLDOUT_SCENARIOS : SCENARIOS;
  var seedBase = set === 'holdout' ? HOLDOUT_SEED_BASE : BLIND_SEED_BASE;
  var summary = runBlindBenchmark({ cubes: cubes, scenarios: scenarios, seedBase: seedBase });
  summary.meta = {
    kind: 'synthetic-simulated-blind',
    set: set,
    seedBase: seedBase,
    node: process.version,
    platform: process.platform + ' ' + process.arch,
    date: new Date().toISOString(),
    note: 'Synthetic/simulated frames only; not real camera or real sticker validation.'
  };
  if (args.out) fs.writeFileSync(String(args.out), JSON.stringify(summary, null, 2) + '\n');
  if (args.json) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }
  function pct(v) { return (Math.round(v * 10000) / 100) + '%'; }
  console.log((set === 'holdout' ? 'HOLDOUT' : 'BLIND') + ' synthetic/simulated set: ' + cubes + ' cubes x ' + summary.scenarios + ' scenarios = ' +
    summary.runsPerProfile + ' runs/profile (' + (summary.runsPerProfile * 6) + ' faces, ' + (summary.runsPerProfile * 54) + ' cells)');
  console.log('Profiles: global-wb = U white balance only; legacy = b4815ad R/B grid + RGB residual; general = 3-channel Lab/HSV + refinement + fit gate');
  for (var pi = 0; pi < ['global-wb', 'legacy', 'general'].length; pi++) {
    var p = ['global-wb', 'legacy', 'general'][pi];
    var s = summary.profiles[p];
    if (!s) continue;
    console.log('[' + p + '] cellAcc=' + pct(s.cellAccuracy) + ' faceDetect=' + pct(s.faceDetectAccuracy) +
      ' full54=' + pct(s.full54Rate) + ' legal=' + pct(s.legalRebuildRate) +
      ' legalWrong=' + s.legalWrongRuns + ' silentWrongFaces=' + s.silentWrongFaces +
      ' solveOnLegal=' + pct(s.solveOkOnLegalRate) + ' truthE2E=' + pct(s.truthEndToEndRate));
  }
  console.log('Per-scenario (legacy -> general): cellAcc, full54Color / full54, faceDetect, legal, silentWrong:');
  var names = Object.keys(summary.byScenario);
  for (var ni = 0; ni < names.length; ni++) {
    var n = names[ni], row = summary.byScenario[n];
    var L = row.legacy || {}, G = row.general || {};
    console.log('  ' + n + ' [' + row.cat + '/' + row.device + '] cell ' + pct(L.cellAccuracy || 0) + ' -> ' + pct(G.cellAccuracy || 0) +
      ', full54 ' + pct(L.full54ColorRate || 0) + '/' + pct(L.full54Rate || 0) + ' -> ' + pct(G.full54ColorRate || 0) + '/' + pct(G.full54Rate || 0) +
      ', faceDetect ' + pct(L.faceDetectAccuracy || 0) + ' -> ' + pct(G.faceDetectAccuracy || 0) +
      ', legal ' + pct(L.legalRebuildRate || 0) + ' -> ' + pct(G.legalRebuildRate || 0) +
      ', silentWrong ' + (L.silentWrong || 0) + ' -> ' + (G.silentWrong || 0));
  }
  if (summary.failures.length) {
    console.log('Notable failures (max 12):');
    for (var fj = 0; fj < summary.failures.length; fj++) {
      var fl = summary.failures[fj];
      console.log('  ' + JSON.stringify(fl));
    }
  }
}

if (require.main === module) main();

module.exports = {
  SCENARIOS: SCENARIOS,
  HOLDOUT_SCENARIOS: HOLDOUT_SCENARIOS,
  HOLDOUT_SEED_BASE: HOLDOUT_SEED_BASE,
  DEVICE_PROFILES: DEVICE_PROFILES,
  BLIND_SEED_BASE: BLIND_SEED_BASE,
  makeBlindPalette: makeBlindPalette,
  renderBlindFrame: renderBlindFrame,
  runBlindBenchmark: runBlindBenchmark,
  summarizeProfile: summarizeProfile
};
