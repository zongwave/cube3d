'use strict';
// Golden Reference shadow-mode evaluator (Issue #4 2026-12-31 06:08Z P0/P1).
//
// Builds centre-anchored colour profiles from the six centre stickers of a
// cube (calibrated space; raw samples kept for diagnostics) and scores every
// non-centre sticker against the six prototypes - recorded in SHADOW MODE
// next to the existing white-balance + HSV/Lab classifier, without changing
// the baseline output.
//
// Reports the A/B comparison required by the review:
//   A  baseline: current white balance + current classifier (per-face scan,
//      same pipeline as tools/camera_real_eval.js, including cube-level
//      candidate resolution when the general profile is used);
//   B  golden shadow: A plus Golden Reference top-1 score for the 48
//      non-centre cells (NO global cube constraint - ablation C);
// Metrics (per condition and overall):
//   * 48 non-centre per-sticker accuracy (A / B) + agreement
//   * 54-sticker all-correct exact-state rate (A / B)
//   * auto-accept rate (faces/status ok) and WRONG auto-accept rate
//   * review / fail face rate
//   * legal rebuild rate and ground-truth exact reconstruction rate
//   * golden high-confidence subset (confidence >= 0.8) coverage / accuracy / wrong
//
// Usage:
//   node tools/golden_shadow_eval.js --manifest tests/samples/set1/real-cube-1.manifest.json
//   node tools/golden_shadow_eval.js --manifest ... --json [--out result.json]
//   node tools/golden_shadow_eval.js --manifest ... --perturb   # + controlled
//       brightness / colour-temperature perturbations of the real photos
//       (supplementary ONLY - not a substitute for more real photos)
//
// Boundary: shadow mode only.  Nothing here changes scanFrame() output,
// white balance, thresholds, the three-state gate or candidate resolution.
var fs = require('fs');
var path = require('path');
var CubeCamera = require(path.join(__dirname, '..', 'src', 'camera.js')).CubeCamera;
var realEval = require(path.join(__dirname, 'camera_real_eval.js'));
var jpegDecode = require(path.join(__dirname, 'jpeg_decode.js'));

var FACE_ORDER = CubeCamera.FACE_ORDER;

// Controlled perturbations applied to the REAL photo pixels (supplementary).
var PERTURBATIONS = [
  { name: 'clean', gain: [1, 1, 1], brightness: 1 },
  { name: 'warm-14', gain: [1.14, 1.0, 0.86], brightness: 1 },
  { name: 'cool-14', gain: [0.86, 1.0, 1.14], brightness: 1 },
  { name: 'dim-25', gain: [1, 1, 1], brightness: 0.75 },
  { name: 'bright-20', gain: [1, 1, 1], brightness: 1.20 }
];

function perturbRgba(rgba, p) {
  var out = new Uint8ClampedArray(rgba.length);
  var g = p.gain, b = p.brightness;
  for (var i = 0; i < rgba.length; i += 4) {
    out[i] = Math.max(0, Math.min(255, Math.round(rgba[i] * g[0] * b)));
    out[i + 1] = Math.max(0, Math.min(255, Math.round(rgba[i + 1] * g[1] * b)));
    out[i + 2] = Math.max(0, Math.min(255, Math.round(rgba[i + 2] * g[2] * b)));
    out[i + 3] = rgba[i + 3];
  }
  return out;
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
  if (face === 'auto') {
    // no upFace for auto detection
    delete o.upFace;
  }
  return o;
}

// Scan the six frames like the upload pipeline; returns per truth-face results.
function scanCubeFrames(frames, profile) {
  var u = frames.U;
  var uRes = CubeCamera.scanFrame(u.rgba, u.width, u.height, scanOpts(u.width, u.height, 'U', null, profile));
  var wb = uRes.whiteBalance || null;
  var results = { U: uRes };
  var fixed = {};
  for (var i = 0; i < FACE_ORDER.length; i++) {
    var f = FACE_ORDER[i];
    if (f === 'U') { fixed[f] = uRes; continue; }
    var fr = frames[f];
    var auto = CubeCamera.scanFrame(fr.rgba, fr.width, fr.height, scanOpts(fr.width, fr.height, 'auto', wb, profile));
    var eff = auto;
    if (auto.face !== f) eff = CubeCamera.scanFrame(fr.rgba, fr.width, fr.height, scanOpts(fr.width, fr.height, f, wb, profile));
    results[f] = auto;
    fixed[f] = eff;
  }
  // Cube-level candidate resolution (general profile), mirroring the app.
  var resolvedFaces = null;
  if ((profile || 'general') === 'general') {
    var cands = {}, haveAll = true;
    for (i = 0; i < FACE_ORDER.length; i++) {
      f = FACE_ORDER[i];
      var a = results[f];
      if (a && a.face === f && a.candidates && a.candidates.length) cands[f] = a.candidates;
      else { haveAll = false; break; }
    }
    if (haveAll) {
      var rr = CubeCamera.resolveCubeCandidates(cands);
      if (rr && rr.ok && rr.faces) resolvedFaces = rr.faces;
    }
  }
  var out = {};
  for (i = 0; i < FACE_ORDER.length; i++) {
    f = FACE_ORDER[i];
    if (resolvedFaces && resolvedFaces[f]) {
      var rf = resolvedFaces[f];
      out[f] = {
        face: f,
        colors: rf.colors.slice(),
        status: rf.status,
        ok: !!rf.ok,
        lowConfidence: (rf.lowConfidence || []).slice(),
        centerColor: rf.centerOk === false ? (rf.colors ? rf.colors[4] : null) : (results[f].centerColor || f),
        samples: fixed[f].samples,
        gain: fixed[f].gain,
        resolved: true
      };
    } else {
      var e = fixed[f];
      out[f] = {
        face: f,
        colors: e.colors.slice(),
        status: e.status,
        ok: !!e.ok,
        lowConfidence: (e.lowConfidence || []).slice(),
        centerColor: e.centerColor,
        samples: e.samples,
        gain: e.gain,
        resolved: false
      };
    }
  }
  return out;
}

function rate(n, d) { return d ? Math.round((n / d) * 10000) / 10000 : 0; }

// Evaluate one cube (six frames + truth faces) for one perturbation.
function evaluateCubeShadow(frames, truthFaces, profile) {
  var faces = scanCubeFrames(frames, profile);
  var shadow = CubeCamera.goldenShadowScores(faces);
  var r = {
    profileColours: shadow.profile ? Object.keys(shadow.profile.colours).sort() : [],
    profileQuality: shadow.profile ? shadow.profile.quality : null,
    nonCentreTotal: 0, baseCorrect: 0, goldenCorrect: 0, agree: 0,
    goldenHighConfTotal: 0, goldenHighConfCorrect: 0,
    autoFaces: 0, autoFacesWrong: 0, reviewFaces: 0, failFaces: 0,
    base54Correct: 0, golden54Correct: 0,
    baseLegalExact: null, goldenLegalExact: null,
    cellDetail: []
  };
  for (var fi = 0; fi < FACE_ORDER.length; fi++) {
    var f = FACE_ORDER[fi];
    var res = faces[f];
    var truth = truthFaces[f];
    if (res.status === 'ok') {
      r.autoFaces++;
      var faceWrong = false;
      for (var k0 = 0; k0 < 9; k0++) if (res.colors[k0] !== truth[k0]) faceWrong = true;
      if (faceWrong) r.autoFacesWrong++;
    } else if (res.status === 'review') r.reviewFaces++;
    else r.failFaces++;
    for (var k = 0; k < 9; k++) {
      if (k === 4) continue;
      r.nonCentreTotal++;
      var want = truth[k];
      var base = res.colors[k];
      var g = shadow.faces && shadow.faces[f] ? shadow.faces[f][k] : null;
      if (base === want) r.baseCorrect++;
      if (g && g.top === want) r.goldenCorrect++;
      if (g && base === g.top) r.agree++;
      if (g && g.confidence >= 0.8 && g.margin >= 0.3) {
        r.goldenHighConfTotal++;
        if (g.top === want) r.goldenHighConfCorrect++;
      }
      if (base !== want || (g && g.top !== want)) {
        r.cellDetail.push({ face: f, cell: k, want: want, base: base, golden: g ? g.top : null, conf: g ? g.confidence : null, margin: g ? g.margin : null });
      }
    }
  }
  // 54 all-correct colour exact rate (A: baseline colours; B: golden top-1 for
  // non-centre cells + baseline centres).
  var baseAll = true, goldenAll = true, baseFaces = {}, goldenFaces = {};
  for (fi = 0; fi < FACE_ORDER.length; fi++) {
    f = FACE_ORDER[fi];
    res = faces[f];
    var tr = truthFaces[f];
    baseFaces[f] = res.colors.slice();
    goldenFaces[f] = res.colors.slice();
    for (k = 0; k < 9; k++) {
      if (k === 4) continue;
      if (res.colors[k] !== tr[k]) baseAll = false;
      var gg = shadow.faces && shadow.faces[f] ? shadow.faces[f][k] : null;
      if (gg) goldenFaces[f][k] = gg.top;
      if (!gg || gg.top !== tr[k]) goldenAll = false;
    }
  }
  r.base54Correct = baseAll ? 1 : 0;
  r.golden54Correct = goldenAll ? 1 : 0;
  var baseAssembled = CubeCamera.assembleCube(baseFaces);
  var goldenAssembled = CubeCamera.assembleCube(goldenFaces);
  var truthString = CubeCamera.faceletString(truthFaces);
  r.baseLegalExact = baseAssembled.ok && baseAssembled.faceletString === truthString ? 1 : 0;
  r.goldenLegalExact = goldenAssembled.ok && goldenAssembled.faceletString === truthString ? 1 : 0;
  r.baseLegal = !!baseAssembled.ok;
  r.goldenLegal = !!goldenAssembled.ok;
  return r;
}

function evaluateManifest(manifestPath, options) {
  options = options || {};
  var manifest = typeof manifestPath === 'string' ? realEval.loadManifest(manifestPath) : manifestPath;
  var profile = options.calibrationProfile || manifest.calibrationProfile || 'general';
  var perturbations = options.perturb ? PERTURBATIONS : [PERTURBATIONS[0]];
  var conditions = [];
  var overall = {
    cubes: 0, conditions: 0,
    nonCentreTotal: 0, baseCorrect: 0, goldenCorrect: 0, agree: 0,
    goldenHighConfTotal: 0, goldenHighConfCorrect: 0,
    autoFaces: 0, autoFacesWrong: 0, reviewFaces: 0, failFaces: 0,
    base54Correct: 0, golden54Correct: 0,
    baseLegalExact: 0, goldenLegalExact: 0, baseLegal: 0, goldenLegal: 0, runs: 0
  };
  for (var pi = 0; pi < perturbations.length; pi++) {
    var pert = perturbations[pi];
    var cond = {
      condition: pert.name, runs: 0,
      nonCentreTotal: 0, baseCorrect: 0, goldenCorrect: 0, agree: 0,
      goldenHighConfTotal: 0, goldenHighConfCorrect: 0,
      autoFaces: 0, autoFacesWrong: 0, reviewFaces: 0, failFaces: 0,
      base54Correct: 0, golden54Correct: 0,
      baseLegalExact: 0, goldenLegalExact: 0, baseLegal: 0, goldenLegal: 0
    };
    for (var ci = 0; ci < manifest.cubes.length; ci++) {
      var cube = manifest.cubes[ci];
      var frames = {};
      var f, fr;
      for (var fi = 0; fi < FACE_ORDER.length; fi++) {
        f = FACE_ORDER[fi];
        fr = realEval.loadFrame(cube.faces[f]);
        if (cube.uploadMaxSide) fr = jpegDecode.resizeRgbaBilinear(fr.rgba, fr.width, fr.height, cube.uploadMaxSide);
        if (cube.rotations[f]) fr = CubeCamera.rotateRgba(fr.rgba, fr.width, fr.height, cube.rotations[f]);
        frames[f] = { rgba: perturbRgba(fr.rgba, pert), width: fr.width, height: fr.height };
      }
      var rec = evaluateCubeShadow(frames, cube.truthFaces, profile);
      rec.condition = pert.name;
      rec.cube = cube.id;
      conditions.push(rec);
      var keys = ['nonCentreTotal', 'baseCorrect', 'goldenCorrect', 'agree', 'goldenHighConfTotal',
        'goldenHighConfCorrect', 'autoFaces', 'autoFacesWrong', 'reviewFaces', 'failFaces',
        'base54Correct', 'golden54Correct', 'baseLegalExact', 'goldenLegalExact', 'baseLegal', 'goldenLegal'];
      for (var ki = 0; ki < keys.length; ki++) {
        cond[keys[ki]] += rec[keys[ki]] || 0;
        overall[keys[ki]] += rec[keys[ki]] || 0;
      }
      cond.runs++;
      overall.runs++;
    }
    cond.baseCellAccuracy = rate(cond.baseCorrect, cond.nonCentreTotal);
    cond.goldenCellAccuracy = rate(cond.goldenCorrect, cond.nonCentreTotal);
    cond.goldenHighConfAccuracy = rate(cond.goldenHighConfCorrect, cond.goldenHighConfTotal);
    cond.goldenHighConfWrong = cond.goldenHighConfTotal - cond.goldenHighConfCorrect;
    cond.autoFaceAccuracy = rate(cond.autoFaces - cond.autoFacesWrong, cond.autoFaces);
    cond.base54Rate = rate(cond.base54Correct, cond.runs);
    cond.golden54Rate = rate(cond.golden54Correct, cond.runs);
    cond.baseExactRate = rate(cond.baseLegalExact, cond.runs);
    cond.goldenExactRate = rate(cond.goldenLegalExact, cond.runs);
    conditions.push(cond);
  }
  var conds = conditions.filter(function (x) { return !x.cube; });
  var perCube = conditions.filter(function (x) { return !!x.cube; });
  overall.baseCellAccuracy = rate(overall.baseCorrect, overall.nonCentreTotal);
  overall.goldenCellAccuracy = rate(overall.goldenCorrect, overall.nonCentreTotal);
  overall.agreementRate = rate(overall.agree, overall.nonCentreTotal);
  overall.goldenHighConfAccuracy = rate(overall.goldenHighConfCorrect, overall.goldenHighConfTotal);
  overall.goldenHighConfWrong = overall.goldenHighConfTotal - overall.goldenHighConfCorrect;
  overall.base54Rate = rate(overall.base54Correct, overall.runs);
  overall.golden54Rate = rate(overall.golden54Correct, overall.runs);
  overall.baseExactRate = rate(overall.baseLegalExact, overall.runs);
  overall.goldenExactRate = rate(overall.goldenLegalExact, overall.runs);
  overall.autoFaceRate = rate(overall.autoFaces, overall.runs * 6);
  overall.reviewFaceRate = rate(overall.reviewFaces, overall.runs * 6);
  overall.failFaceRate = rate(overall.failFaces, overall.runs * 6);
  overall.wrongAutoFaceRate = rate(overall.autoFacesWrong, overall.autoFaces);
  return {
    kind: 'golden-reference-shadow-eval',
    mode: 'shadow (does not change scanFrame / white balance / thresholds)',
    note: 'A = baseline (white balance + HSV/Lab classifier). B = Golden Reference top-1 on the 48 non-centre cells (no global cube constraint). Supplementary perturbations reuse the real photo pixels; they are NOT new real photos.',
    name: manifest.name,
    calibrationProfile: profile,
    perturbation: options.perturb ? 'controlled brightness/colour-temperature' : 'none',
    overall: overall,
    byCondition: conds,
    cubes: perCube
  };
}

function pct(v) { return (Math.round((v || 0) * 10000) / 100) + '%'; }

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
    console.error('usage: node tools/golden_shadow_eval.js --manifest <manifest.json> [--json] [--out file.json] [--perturb]');
    process.exit(2);
  }
  var summary = evaluateManifest(String(args.manifest), { perturb: !!args.perturb, calibrationProfile: args.profile ? String(args.profile) : undefined });
  summary.meta = { node: process.version, platform: process.platform + ' ' + process.arch, date: new Date().toISOString() };
  if (args.out) fs.writeFileSync(String(args.out), JSON.stringify(summary, null, 2) + '\n');
  if (args.json) { console.log(JSON.stringify(summary, null, 2)); return; }
  var o = summary.overall;
  console.log('GOLDEN REFERENCE shadow evaluation: ' + summary.name + ' (profile=' + summary.calibrationProfile + ', perturb=' + summary.perturbation + ')');
  console.log('runs=' + o.runs + ' nonCentreCells=' + o.nonCentreTotal + ' profile=' + summary.calibrationProfile);
  console.log('A baseline: 48-cell acc=' + pct(o.baseCellAccuracy) + ' 54-exact=' + pct(o.base54Rate) + ' exactState=' + pct(o.baseExactRate));
  console.log('B golden  : 48-cell acc=' + pct(o.goldenCellAccuracy) + ' 54-exact=' + pct(o.golden54Rate) + ' exactState=' + pct(o.goldenExactRate) +
    ' agreeWithBaseline=' + pct(o.agreementRate));
  console.log('golden high-conf (conf>=0.8,margin>=0.3): coverage=' + o.goldenHighConfTotal + '/' + o.nonCentreTotal +
    ' acc=' + pct(o.goldenHighConfAccuracy) + ' wrong=' + o.goldenHighConfWrong);
  console.log('faces: auto=' + pct(o.autoFaceRate) + ' review=' + pct(o.reviewFaceRate) + ' fail=' + pct(o.failFaceRate) +
    ' wrongAutoFaces=' + o.autoFacesWrong);
  for (var ci = 0; ci < summary.byCondition.length; ci++) {
    var c = summary.byCondition[ci];
    console.log('  [' + c.condition + '] runs=' + c.runs + ' A=' + pct(c.baseCellAccuracy) + ' B=' + pct(c.goldenCellAccuracy) +
      ' A54=' + pct(c.base54Rate) + ' B54=' + pct(c.golden54Rate) +
      ' auto=' + c.autoFaces + '/' + (c.runs * 6) + ' wrongAuto=' + c.autoFacesWrong +
      ' goldenHighConf=' + c.goldenHighConfTotal + ' wrong=' + c.goldenHighConfWrong);
  }
}

if (require.main === module) main();

module.exports = {
  evaluateManifest: evaluateManifest,
  evaluateCubeShadow: evaluateCubeShadow,
  scanCubeFrames: scanCubeFrames,
  perturbRgba: perturbRgba,
  PERTURBATIONS: PERTURBATIONS
};
