(function (root) {
  'use strict';

  // ---------------------------------------------------------------------
  // CubeCamera: pure browser-side helpers for physical cube input.
  //
  //   * colour space helpers + centre-calibrated sticker classification
  //     (HSV thresholds, white balance / brightness from the centre sticker);
  //   * 3x3 grid sampling from an RGBA frame (axis aligned rect or rotated
  //     quad) with a lightweight pure-JS face detector;
  //   * photo orientation -> model facelet chart mapping (WCA white-top /
  //     green-front, matching CubeModel.getFacelets());
  //   * six-face assembly with the full 3x3 legality gate (colour counts,
  //     centres, corner/edge piece identity + uniqueness, corner twist sum,
  //     edge flip sum, permutation parity) -> CubeModel cubie state.
  //
  // Everything here is DOM-free so it can be unit-tested under Node with
  // synthetic frames.  The UI glue lives in app.js.
  // ---------------------------------------------------------------------

  var CM = root.CubeModel;
  /* NODE_ONLY_START */
  if (!CM) {
    CM = require('./model.js').CubeModel;
    root.CubeModel = CM;
  }
  /* NODE_ONLY_END */
  if (!CM) throw new Error('CubeModel is required before CubeCamera');

  var COLORS = ['U', 'D', 'F', 'B', 'L', 'R'];
  var FACE_ORDER = ['U', 'D', 'F', 'B', 'L', 'R'];
  var COLOR_ZH = { U: '白', D: '黄', F: '绿', B: '蓝', L: '橙', R: '红' };
  var COLOR_HEX = { U: '#f4f4f4', D: '#ffd500', F: '#00a651', B: '#0057b8', L: '#ff8c1a', R: '#d81e2c' };
  var N = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };
  // Nominal HSV "value" of each sticker colour, used by the centre brightness
  // calibration (multiplicative light changes V but preserves H and S).
  var NOMINAL_V = { U: 0.96, D: 0.98, F: 0.65, B: 0.75, L: 1.0, R: 0.80 };
  var NOMINAL_MAX = { U: 245, D: 250, F: 165, B: 190, L: 255, R: 205 };
  // Nominal RGB print colours (same palette as the synthetic renderer).  Used
  // only by the optional per-photo upload calibration to score how well a
  // candidate gain explains all nine stickers on a face.
  var NOMINAL_RGB = { U: [245, 245, 245], D: [250, 215, 0], F: [0, 165, 80], B: [0, 80, 190], L: [255, 120, 0], R: [205, 25, 35] };
  // Minimum per-sticker confidence for an automatic whole-face pass.  A cell
  // that has a colour but scores below this threshold puts the face into
  // the 'review' state (needs explicit user confirmation / correction).
  var CONF_MIN = 0.45;

  // Capture guidance: which face sits on TOP of the photo for each face, so
  // that the captured grid can be mapped into the model facelet chart.
  //   U/D : white / yellow towards the camera, green (F) at the top;
  //   F/B/L/R : X towards the camera, white (U) at the top.
  var GUIDE_UP = { U: 'F', D: 'F', F: 'U', B: 'U', L: 'U', R: 'U' };
  var GUIDE_TEXT = {
    U: '白色面朝向摄像头，绿色（F）朝上',
    D: '黄色面朝向摄像头，绿色（F）朝上',
    F: '绿色面朝向摄像头，白色（U）朝上',
    B: '蓝色面朝向摄像头，白色（U）朝上',
    L: '橙色面朝向摄像头，白色（U）朝上',
    R: '红色面朝向摄像头，白色（U）朝上'
  };

  // ---------------------------------------------------------------------
  // Small vector / matrix helpers
  // ---------------------------------------------------------------------
  function cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // ---------------------------------------------------------------------
  // Colour space + classification
  // ---------------------------------------------------------------------
  // RGB (0..255) -> HSV with h in [0, 360), s and v in [0, 1].
  function rgbToHsv(r, g, b) {
    r = clamp(+r || 0, 0, 255) / 255;
    g = clamp(+g || 0, 0, 255) / 255;
    b = clamp(+b || 0, 0, 255) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    var h = 0;
    if (d > 1e-9) {
      if (mx === r) h = ((g - b) / d) % 6;
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return { h: h, s: mx > 0 ? d / mx : 0, v: mx };
  }

  // The 6 sticker colours as (hue band, minimum saturation, confidence centre).
  // Bands wrap around 360 degrees for red.
  var HUE_BANDS = {
    R: { lo: 338, hi: 16, minS: 0.50, center: 357, half: 19 },
    L: { lo: 16, hi: 40, minS: 0.52, center: 28, half: 12 },
    D: { lo: 40, hi: 72, minS: 0.50, center: 54, half: 18 },
    F: { lo: 72, hi: 170, minS: 0.32, center: 140, half: 55 },
    B: { lo: 170, hi: 265, minS: 0.32, center: 215, half: 55 }
  };
  function inBand(h, lo, hi) {
    if (lo <= hi) return h >= lo && h < hi;
    return h >= lo || h < hi;
  }
  function hueDistance(h, center) {
    var d = Math.abs(h - center);
    return d > 180 ? 360 - d : d;
  }

  // Classify a single HSV triple -> { color: 'U'|'D'|'F'|'B'|'L'|'R'|null, confidence: 0..1 }.
  // White is low saturation + high value; the saturated hues use fixed bands.
  function classifyHsv(hsv) {
    if (!hsv) return { color: null, confidence: 0 };
    var h = hsv.h, s = hsv.s, v = hsv.v;
    if (v < 0.10) return { color: null, confidence: 0 };          // too dark
    if (s <= 0.26) {
      if (v >= 0.72) {
        var wc = clamp(1 - s / 0.26, 0, 1) * 0.6 + clamp((v - 0.72) / 0.26, 0, 1) * 0.4;
        return { color: 'U', confidence: clamp(0.35 + 0.65 * wc, 0, 1) };
      }
      return { color: null, confidence: 0 };                       // grey / dim neutral
    }
    if (s < 0.30) return { color: null, confidence: 0 };           // washed out grey-ish
    for (var k in HUE_BANDS) {
      if (!Object.prototype.hasOwnProperty.call(HUE_BANDS, k)) continue;
      var b = HUE_BANDS[k];
      if (!inBand(h, b.lo, b.hi)) continue;
      if (s < b.minS) return { color: null, confidence: clamp(s / b.minS * 0.4, 0, 0.35) };
      var hd = hueDistance(h, b.center);
      var hc = clamp(1 - hd / b.half, 0, 1);
      var sc = clamp((s - b.minS) / Math.max(0.05, 1 - b.minS), 0, 1);
      return { color: k, confidence: clamp(0.45 + 0.35 * hc + 0.2 * sc, 0, 1) };
    }
    return { color: null, confidence: 0 };                        // purple / cyan / unknown
  }

  // Centre calibration: the face centre is a known sticker colour (the UI
  // tells the user which face to show, or the face is inferred from the
  // centre).  A white-ish centre is used as a white patch (per-channel gains
  // remove colour casts); a coloured centre calibrates brightness only.
  function calibrateCenter(centerRgb, expectedFace) {
    var c = centerRgb || { r: 0, g: 0, b: 0 };
    var hsv = rgbToHsv(c.r, c.g, c.b);
    var gain = [1, 1, 1];
    var whiteBalance = null;
    // Only a genuinely low-saturation, not-too-dark centre is used as a white
    // patch; a coloured centre (even when the wrong face was shown) must not
    // be whitened.  A white sticker under a strong warm/cool cast can reach
    // s ~ 0.50-0.60 (e.g. [1.4, 1.0, 0.65] -> s ~ 0.54), while the six
    // saturated sticker colours sit at s >= ~0.80 in practice; 0.62 keeps
    // coloured centres out and still recovers the white balance under strong
    // casts.
    var whiteLike = hsv.s <= 0.62 && hsv.v > 0.25;
    if (whiteLike) {
      var target = 245;
      gain = [
        target / Math.max(c.r, 12),
        target / Math.max(c.g, 12),
        target / Math.max(c.b, 12)
      ];
      for (var i = 0; i < 3; i++) gain[i] = clamp(gain[i], 0.25, 8);
      whiteBalance = gain.slice();
    } else {
      var nom = (expectedFace && NOMINAL_V[expectedFace]) ? NOMINAL_V[expectedFace] : 0.9;
      var k = clamp(nom / Math.max(hsv.v, 0.06), 0.3, 4);
      gain = [k, k, k];
    }
    return { gain: gain, whiteBalance: whiteBalance, centerHsv: hsv, expected: expectedFace || null };
  }

  function applyGain(rgb, gain) {
    return {
      r: clamp(Math.round(rgb.r * gain[0]), 0, 255),
      g: clamp(Math.round(rgb.g * gain[1]), 0, 255),
      b: clamp(Math.round(rgb.b * gain[2]), 0, 255)
    };
  }

  // Classify one RGB sample with an explicit gain ([gr,gg,gb]).
  function classifyRgb(rgb, gain) {
    var g = (gain && gain.length === 3) ? gain : [1, 1, 1];
    var adj = applyGain(rgb, g);
    return classifyHsv(rgbToHsv(adj.r, adj.g, adj.b));
  }

  function normalizeSamples(samples) {
    var list = [];
    if (!samples) return list;
    var arr = samples;
    if (arr.length === 3 && Array.isArray(arr[0])) {
      arr = arr[0].concat(arr[1], arr[2]);
    }
    for (var i = 0; i < 9; i++) {
      var s = arr[i];
      if (!s) { list.push({ r: 0, g: 0, b: 0, n: 0, spread: 0 }); continue; }
      if (typeof s === 'string') {
        var c = COLOR_HEX[s] || '#808080';
        list.push({
          r: parseInt(c.slice(1, 3), 16), g: parseInt(c.slice(3, 5), 16), b: parseInt(c.slice(5, 7), 16),
          n: 1, spread: 0
        });
        continue;
      }
      list.push({
        r: +s.r || 0, g: +s.g || 0, b: +s.b || 0,
        n: s.n == null ? 1 : s.n,
        spread: s.spread == null ? 0 : s.spread
      });
    }
    return list;
  }

  // Classify a full 3x3 face grid (9 samples in capture order; index 4 is the
  // centre).  opts.whiteBalance = [gr,gg,gb] from a white centre (global cast
  // correction) is applied on top of the per-face brightness calibration.
  function classifyFace(samples, faceName, opts) {
    opts = opts || {};
    var list = normalizeSamples(samples);
    var center = list[4];
    var cal = calibrateCenter(center, faceName || null);
    var gain = cal.gain.slice();
    if (opts.whiteBalance && opts.whiteBalance.length === 3) {
      // A white-centre white balance already carries both the colour cast and
      // the brightness scale of the capture; only re-normalise the brightness
      // to this face's own centre so a different exposure per face is tolerated.
      gain = [opts.whiteBalance[0], opts.whiteBalance[1], opts.whiteBalance[2]];
      if (faceName && NOMINAL_MAX[faceName]) {
        var cAdj = applyGain(center, gain);
        var obsMax = Math.max(cAdj.r, cAdj.g, cAdj.b);
        var s = obsMax > 1 ? clamp(NOMINAL_MAX[faceName] / obsMax, 0.3, 4) : 1;
        gain = [gain[0] * s, gain[1] * s, gain[2] * s];
      }
      for (var gi = 0; gi < 3; gi++) gain[gi] = clamp(gain[gi], 0.15, 12);
    }
    var colors = [], confs = [], hsvs = [], uncertain = [];
    for (var i = 0; i < 9; i++) {
      var s = list[i];
      if (!s || s.n === 0 || (s.r === 0 && s.g === 0 && s.b === 0)) {
        colors.push(null); confs.push(0); hsvs.push(null); uncertain.push(true);
        continue;
      }
      var adj = applyGain(s, gain);
      var hsv = rgbToHsv(adj.r, adj.g, adj.b);
      var res = classifyHsv(hsv);
      hsvs.push(hsv);
      var conf = res.confidence;
      var un = false;
      // Mixed / occluded cells (high per-cell spread, e.g. a finger edge or a
      // strong gradient across the cell) lose confidence and blank out when
      // the evidence is weak.
      if (s.spread > 26) {
        conf *= 0.35;
        un = true;
        if (conf < CONF_MIN) res = { color: null, confidence: conf };
      }
      colors.push(res.color || null);
      confs.push(res.color ? conf : 0);
      uncertain.push(un || !res.color || conf < CONF_MIN);
    }
    var centerColor = colors[4] || null;
    var centerOk = faceName ? centerColor === faceName : !!centerColor;
    return {
      colors: colors,
      confidences: confs,
      hsv: hsvs,
      uncertain: uncertain,
      gain: gain,
      centerColor: centerColor,
      centerOk: centerOk,
      whiteBalance: cal.whiteBalance ? cal.whiteBalance.slice() : null,
      expected: faceName || null
    };
  }

  // ---------------------------------------------------------------------
  // Per-photo calibration candidate search (Issue #4 P1 follow-up)
  // ---------------------------------------------------------------------
  // A still photo has no shared lighting guarantee with the other five
  // photos: a warm/cool cast can differ per capture.  Upload analysis therefore
  // evaluates a small deterministic set of colour-balance candidates per photo:
  //   * the global white balance from the U-face white centre (when known);
  //   * the local centre calibration used by regular camera scans;
  //   * a coarse grid of chromatic gains that neutralises warm/cool casts.
  // Candidates are scored by face-centre match, three-state status, how well
  // the adjusted stickers fit the nominal print palette, and min confidence.
  // The best candidate is then passed to scanFrame() as whiteBalance so the
  // normal mapping / warnings / confidence pipeline still produces the result.
  // Nothing here runs for camera captures or the synthetic accuracy benchmark
  // unless opts.autoCalibrate is set.
  var CALIB_AXIS = [0.70, 0.84, 1.0, 1.19, 1.42];
  var CALIB_GRID = [];
  (function () {
    for (var ri = 0; ri < CALIB_AXIS.length; ri++) {
      for (var bi = 0; bi < CALIB_AXIS.length; bi++) {
        CALIB_GRID.push([CALIB_AXIS[ri], 1, CALIB_AXIS[bi]]);
      }
    }
  })();

  function classificationStatus(cls) {
    if (!cls || !cls.centerOk) return 'fail';
    var i;
    for (i = 0; i < 9; i++) if (!cls.colors[i]) return 'fail';
    for (i = 0; i < 9; i++) {
      if (!cls.confidences || cls.confidences[i] < CONF_MIN) return 'review';
      if (cls.uncertain && cls.uncertain[i]) return 'review';
    }
    return 'ok';
  }

  // Mean normalised RGB distance between each adjusted sticker and the
  // nominal print colour it was classified as.  Brightness is removed per
  // cell (max-channel normalisation) so exposure gradients do not dominate;
  // the remaining error measures colour-cast / hue fit.  Lower is better.
  function faceResidual(samples, cls) {
    var list = normalizeSamples(samples);
    var gain = (cls && cls.gain) ? cls.gain : [1, 1, 1];
    var sum = 0;
    for (var i = 0; i < 9; i++) {
      var col = cls && cls.colors ? cls.colors[i] : null;
      var nom = col ? NOMINAL_RGB[col] : null;
      var s = list[i];
      if (!nom || !s || s.n === 0) { sum += 1; continue; }
      var adj = applyGain(s, gain);
      var am = Math.max(adj.r, adj.g, adj.b) || 1;
      var nm = Math.max(nom[0], nom[1], nom[2]) || 1;
      var dr = adj.r / am - nom[0] / nm;
      var dg = adj.g / am - nom[1] / nm;
      var db = adj.b / am - nom[2] / nm;
      sum += Math.sqrt((dr * dr + dg * dg + db * db) / 3);
    }
    return sum / 9;
  }

  function scoreClassification(samples, cls) {
    var st = classificationStatus(cls);
    var minConf = 1;
    for (var i = 0; i < 9; i++) {
      var c = (cls.confidences && cls.confidences[i]) || 0;
      if (c < minConf) minConf = c;
    }
    return {
      status: st,
      rank: st === 'ok' ? 2 : (st === 'review' ? 1 : 0),
      centerOk: cls.centerOk ? 1 : 0,
      residual: faceResidual(samples, cls),
      minConfidence: minConf
    };
  }

  function betterClassification(a, b) {
    if (a.rank !== b.rank) return a.rank > b.rank;
    if (a.centerOk !== b.centerOk) return a.centerOk > b.centerOk;
    if (Math.abs(a.residual - b.residual) > 1e-6) return a.residual < b.residual;
    if (a.minConfidence !== b.minConfidence) return a.minConfidence > b.minConfidence;
    return false;
  }

  function calibrationCandidates(opts) {
    var list = [];
    if (opts && opts.whiteBalance && opts.whiteBalance.length === 3) {
      list.push({ gain: opts.whiteBalance.slice(), source: 'whiteBalance' });
    }
    list.push({ gain: null, source: 'center' });
    var grid = (opts && opts.calibGrid) ? opts.calibGrid : CALIB_GRID;
    for (var i = 0; i < grid.length; i++) {
      list.push({ gain: grid[i], source: 'grid' });
    }
    return list;
  }

  function classifyFaceBest(samples, faceName, opts) {
    opts = opts || {};
    var cands = calibrationCandidates(opts);
    var best = null;
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      var cls = classifyFace(samples, faceName, c.gain ? { whiteBalance: c.gain } : {});
      var q = scoreClassification(samples, cls);
      if (!best || betterClassification(q, best.quality)) {
        best = {
          face: faceName || null,
          source: c.source,
          whiteBalance: c.gain ? c.gain.slice() : null,
          cls: cls,
          quality: q
        };
      }
    }
    return best;
  }

  // Detect the face identity from the centre by trying all six hypotheses with
  // the same candidate search.  Only hypotheses whose centre truly classifies
  // as that face are eligible, so an unreadable centre still yields null
  // instead of a guess.
  function detectFaceBest(samples, opts) {
    var best = null;
    for (var f = 0; f < COLORS.length; f++) {
      var pick = classifyFaceBest(samples, COLORS[f], opts);
      if (!pick || !pick.cls.centerOk) continue;
      if (!best || betterClassification(pick.quality, best.quality)) best = pick;
    }
    return best;
  }

  // ---------------------------------------------------------------------
  // Facelet geometry (model chart, WCA white-top / green-front)
  // ---------------------------------------------------------------------
  // Model facelet (r, c) for a 3D position p on `face` — identical to
  // CubeModel.getFacelets().
  function faceletRC(face, p) {
    var x = p[0], y = p[1], z = p[2];
    if (face === 'U') return [1 - z, x + 1];
    if (face === 'D') return [z + 1, x + 1];
    if (face === 'F') return [1 - y, x + 1];
    if (face === 'B') return [1 - y, 1 - x];
    if (face === 'R') return [1 - y, 1 - z];
    if (face === 'L') return [1 - y, z + 1];
    return null;
  }

  // Mapping table: photo cell k (row-major i*3+j in capture orientation, with
  // `upFace` at the top of the photo) -> model facelet linear index r*3+c.
  // Derived from p = n + up*(1-i) + right*(j-1), right = cross(-n, up).
  function photoToModelIndex(face, upFace) {
    var n = N[face], up = N[upFace || GUIDE_UP[face]];
    var right = cross([-n[0], -n[1], -n[2]], up);
    var map = [];
    for (var i = 0; i < 3; i++) {
      for (var j = 0; j < 3; j++) {
        var p = [
          n[0] + up[0] * (1 - i) + right[0] * (j - 1),
          n[1] + up[1] * (1 - i) + right[1] * (j - 1),
          n[2] + up[2] * (1 - i) + right[2] * (j - 1)
        ];
        var rc = faceletRC(face, p);
        map.push(rc[0] * 3 + rc[1]);
      }
    }
    return map;
  }

  function flattenFace(v) {
    if (!v) return null;
    if (Array.isArray(v)) {
      if (v.length === 9 && !Array.isArray(v[0])) return v.slice();
      if (v.length === 3 && Array.isArray(v[0]) && Array.isArray(v[1]) && Array.isArray(v[2]) &&
          v[0].length === 3 && v[1].length === 3 && v[2].length === 3) {
        return v[0].concat(v[1], v[2]);
      }
    }
    return null;
  }

  // photo grid (9 cells in capture order) -> model facelet grid (3x3 nested).
  function photoToModelGrid(face, photoCells, upFace) {
    var flat = flattenFace(photoCells);
    if (!flat) return null;
    var map = photoToModelIndex(face, upFace);
    var out = [[null, null, null], [null, null, null], [null, null, null]];
    for (var k = 0; k < 9; k++) {
      var idx = map[k];
      out[(idx / 3) | 0][idx % 3] = flat[k];
    }
    return out;
  }

  // model facelet grid -> photo grid (inverse of photoToModelGrid).
  function modelToPhotoGrid(face, modelCells, upFace) {
    var flat = flattenFace(modelCells);
    if (!flat) return null;
    var map = photoToModelIndex(face, upFace);
    var out = new Array(9);
    for (var k = 0; k < 9; k++) out[k] = flat[map[k]];
    return out;
  }

  function rotateGrid90(grid) {
    var f = flattenFace(grid);
    if (!f) return null;
    var out = new Array(9);
    for (var i = 0; i < 3; i++) {
      for (var j = 0; j < 3; j++) out[i * 3 + j] = f[(2 - j) * 3 + i];
    }
    return out;
  }
  function rotateGrid(grid, turns) {
    var f = flattenFace(grid);
    if (!f) return null;
    var t = ((Number(turns) | 0) % 4 + 4) % 4;
    for (var k = 0; k < t; k++) f = rotateGrid90(f);
    return f;
  }
  function cycleColor(color) {
    var order = [null].concat(COLORS);
    var idx = order.indexOf(color == null ? null : color);
    if (idx < 0) idx = 0;
    return order[(idx + 1) % order.length];
  }

  // Rotate an RGBA frame clockwise by `turns` quarter turns (0..3).  Used by
  // the upload flow to correct a photo that was taken rotated relative to the
  // guided orientation.  Returns { rgba, width, height } (turns % 4 === 0
  // returns the input buffer unchanged).
  function rotateRgba(rgba, width, height, turns) {
    turns = ((Number(turns) | 0) % 4 + 4) % 4;
    if (!turns) return { rgba: rgba, width: width, height: height };
    var src = rgba, w = width, h = height;
    for (var t = 0; t < turns; t++) {
      var dst = new Uint8ClampedArray(w * h * 4);
      var nw = h, nh = w;
      for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
          var so = (y * w + x) * 4;
          var d = ((x) * nw + (h - 1 - y)) * 4;   // clockwise: (x, y) -> (h-1-y, x)
          dst[d] = src[so]; dst[d + 1] = src[so + 1]; dst[d + 2] = src[so + 2]; dst[d + 3] = src[so + 3];
        }
      }
      src = dst; w = nw; h = nh;
    }
    return { rgba: src, width: w, height: h };
  }

  // ---------------------------------------------------------------------
  // Frame sampling
  // ---------------------------------------------------------------------
  function bilerp(quad, u, v, axis) {
    var tl = quad[0], tr = quad[1], br = quad[2], bl = quad[3];
    var top = tl[axis] + (tr[axis] - tl[axis]) * u;
    var bot = bl[axis] + (br[axis] - bl[axis]) * u;
    return top + (bot - top) * v;
  }
  function quadFromRect(rect) {
    var x = rect.x, y = rect.y, w = rect.w, h = rect.h;
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  }
  function bboxOfQuad(quad) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < quad.length; i++) {
      minX = Math.min(minX, quad[i][0]); maxX = Math.max(maxX, quad[i][0]);
      minY = Math.min(minY, quad[i][1]); maxY = Math.max(maxY, quad[i][1]);
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  function defaultGuideRect(width, height) {
    var size = Math.min(width, height) * 0.62;
    return { x: (width - size) / 2, y: (height - size) / 2, w: size, h: size };
  }

  // Average the inner 44% of each of the 9 cells of a (possibly rotated)
  // quad [TL, TR, BR, BL] in pixel coordinates.  Returns 9 samples
  // { r, g, b, n, spread } where spread is the max per-channel std-dev.
  function sampleFaceQuad(rgba, width, height, quad) {
    var out = [];
    var GRID = 7;
    for (var i = 0; i < 3; i++) {
      for (var j = 0; j < 3; j++) {
        var u0 = (j + 0.28) / 3, u1 = (j + 0.72) / 3;
        var v0 = (i + 0.28) / 3, v1 = (i + 0.72) / 3;
        var sr = 0, sg = 0, sb = 0, srr = 0, sgg = 0, sbb = 0, n = 0;
        for (var sv = 0; sv < GRID; sv++) {
          for (var su = 0; su < GRID; su++) {
            var u = u0 + (u1 - u0) * (su + 0.5) / GRID;
            var v = v0 + (v1 - v0) * (sv + 0.5) / GRID;
            var ix = Math.round(bilerp(quad, u, v, 0));
            var iy = Math.round(bilerp(quad, u, v, 1));
            if (ix < 0 || iy < 0 || ix >= width || iy >= height) continue;
            var o = (iy * width + ix) * 4;
            if (rgba[o + 3] < 128) continue;
            var r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
            sr += r; sg += g; sb += b;
            srr += r * r; sgg += g * g; sbb += b * b;
            n++;
          }
        }
        if (!n) { out.push({ r: 0, g: 0, b: 0, n: 0, spread: 0 }); continue; }
        var mr = sr / n, mg = sg / n, mb = sb / n;
        var vr = Math.max(0, srr / n - mr * mr);
        var vg = Math.max(0, sgg / n - mg * mg);
        var vb = Math.max(0, sbb / n - mb * mb);
        out.push({
          r: Math.round(mr), g: Math.round(mg), b: Math.round(mb), n: n,
          spread: Math.round(Math.sqrt(Math.max(vr, vg, vb)))
        });
      }
    }
    return out;
  }

  // Axis-aligned rect variant: rect = { x, y, w, h } in pixels.
  function sampleFaceGrid(rgba, width, height, rect) {
    return sampleFaceQuad(rgba, width, height, quadFromRect(rect));
  }

  // ---------------------------------------------------------------------
  // Lightweight pure-JS face detector: background from the frame border,
  // foreground mask, convex hull, minimum-area rotated rectangle.
  // ---------------------------------------------------------------------
  function median(arr) {
    if (!arr.length) return 0;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    return a[a.length >> 1];
  }
  function convexHull(points) {
    var pts = points.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    if (pts.length < 3) return pts;
    function cr(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    var lower = [];
    for (var i = 0; i < pts.length; i++) {
      while (lower.length >= 2 && cr(lower[lower.length - 2], lower[lower.length - 1], pts[i]) <= 0) lower.pop();
      lower.push(pts[i]);
    }
    var upper = [];
    for (var j = pts.length - 1; j >= 0; j--) {
      while (upper.length >= 2 && cr(upper[upper.length - 2], upper[upper.length - 1], pts[j]) <= 0) upper.pop();
      upper.push(pts[j]);
    }
    lower.pop(); upper.pop();
    return lower.concat(upper);
  }
  function minAreaRect(hull) {
    if (!hull || hull.length < 3) return null;
    var best = null;
    for (var i = 0; i < hull.length; i++) {
      var a = hull[i], b = hull[(i + 1) % hull.length];
      var ex = b[0] - a[0], ey = b[1] - a[1];
      var len = Math.sqrt(ex * ex + ey * ey);
      if (len < 1e-9) continue;
      var ux = ex / len, uy = ey / len;
      var vx = -uy, vy = ux;
      var minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (var j = 0; j < hull.length; j++) {
        var p = hull[j];
        var pu = p[0] * ux + p[1] * uy;
        var pv = p[0] * vx + p[1] * vy;
        if (pu < minU) minU = pu;
        if (pu > maxU) maxU = pu;
        if (pv < minV) minV = pv;
        if (pv > maxV) maxV = pv;
      }
      var w = maxU - minU, h = maxV - minV;
      if (!best || w * h < best.area) {
        var cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
        best = {
          area: w * h, hw: w / 2, hh: h / 2,
          ux: ux, uy: uy, vx: vx, vy: vy,
          cx: cu * ux + cv * vx, cy: cu * uy + cv * vy
        };
      }
    }
    if (best) {
      // Keep the rect axes aligned with the photo: u points right (columns),
      // v points down (rows).  First make u the more horizontal axis, then fix
      // the signs so a rotated face is sampled in the photo's own orientation.
      if (Math.abs(best.uy) > Math.abs(best.ux)) {
        var t = best.ux; best.ux = best.vx; best.vx = t;
        t = best.uy; best.uy = best.vy; best.vy = t;
        t = best.hw; best.hw = best.hh; best.hh = t;
      }
      if (best.ux < 0) { best.ux = -best.ux; best.uy = -best.uy; }
      if (best.vy < 0) { best.vx = -best.vx; best.vy = -best.vy; }
    }
    return best;
  }

  // Locate the cube face in an RGBA frame.  Returns { found, quad, rect,
  // coverage, angle, aspect } — quad = [TL, TR, BR, BL] in pixel coords.
  function detectFaceRect(rgba, width, height, opts) {
    opts = opts || {};
    if (!rgba || width < 16 || height < 16) return { found: false, quad: null, rect: null, reason: 'bad image' };
    var maxDim = opts.maxDim || 120;
    var step = Math.max(1, Math.floor(Math.max(width, height) / maxDim));
    var gw = Math.floor(width / step), gh = Math.floor(height / step);
    var br = [], bg = [], bb = [];
    for (var y = 0; y < gh; y++) {
      for (var x = 0; x < gw; x++) {
        if (x > 1 && y > 1 && x < gw - 2 && y < gh - 2) continue;
        var o = ((y * step) * width + (x * step)) * 4;
        if (rgba[o + 3] < 128) continue;
        br.push(rgba[o]); bg.push(rgba[o + 1]); bb.push(rgba[o + 2]);
      }
    }
    var bgr = median(br), bgg = median(bg), bgb = median(bb);
    var pts = [];
    for (var gy = 0; gy < gh; gy++) {
      for (var gx = 0; gx < gw; gx++) {
        var oo = ((gy * step) * width + (gx * step)) * 4;
        if (rgba[oo + 3] < 128) continue;
        var r = rgba[oo], g = rgba[oo + 1], b = rgba[oo + 2];
        var dr = r - bgr, dg = g - bgg, db = b - bgb;
        var dist = Math.sqrt(dr * dr + dg * dg + db * db);
        if (dist < 56 || Math.max(r, g, b) < 24) continue;
        pts.push([gx, gy]);
      }
    }
    var total = gw * gh;
    if (pts.length < 0.02 * total) return { found: false, quad: null, rect: null, reason: 'too small' };
    var hull = convexHull(pts);
    var rect = minAreaRect(hull);
    if (!rect || rect.area < 0.03 * total) return { found: false, quad: null, rect: null, reason: 'shape' };
    var fill = pts.length / Math.max(1, rect.area);
    var aspect = Math.max(rect.hw, rect.hh) / Math.max(1e-6, Math.min(rect.hw, rect.hh));
    if (fill < 0.5 || aspect > 1.8) return { found: false, quad: null, rect: null, reason: 'shape', coverage: fill, aspect: aspect };
    var cx = (rect.cx + 0.5) * step, cy = (rect.cy + 0.5) * step;
    var ax = rect.ux * rect.hw * step, ay = rect.uy * rect.hw * step;
    var bx = rect.vx * rect.hh * step, by = rect.vy * rect.hh * step;
    var quad = [
      [cx - ax - bx, cy - ay - by],
      [cx + ax - bx, cy + ay - by],
      [cx + ax + bx, cy + ay + by],
      [cx - ax + bx, cy - ay + by]
    ];
    return {
      found: true, quad: quad, rect: bboxOfQuad(quad),
      coverage: fill, aspect: aspect, angle: Math.atan2(rect.uy, rect.ux)
    };
  }

  // Focus / blur metric inside a quad: after a 3x3 luminance box filter, the
  // ratio of the 99th percentile of adjacent-pixel steps to the overall
  // luminance range (p97 - p3).  A sharp sticker edge gives one full step
  // (smoothed to ~1/3 of the range) -> ratio ~0.3 regardless of face contrast;
  // blurring spreads the transition over many pixels (box r=3 -> ~0.15,
  // r=6 -> ~0.085), so a threshold of 0.10 rejects heavy blur while tolerating
  // mild defocus and sensor noise.  A uniform face has a small range and is
  // never reported as blurred.
  function frameSharpness(rgba, width, height, quad) {
    var bb = bboxOfQuad(quad);
    var x0 = Math.max(0, Math.floor(bb.x)) + 2, y0 = Math.max(1, Math.floor(bb.y)) + 2;
    var x1 = Math.min(width - 2, Math.ceil(bb.x + bb.w)) - 2, y1 = Math.min(height - 2, Math.ceil(bb.y + bb.h)) - 2;
    if (x1 - x0 < 6 || y1 - y0 < 6) return { edge: 0, range: 0, ratio: 1 };
    function lum(o) { return 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]; }
    // 3x3 box filter over the region (with a one-pixel border) before measuring
    // the step, so pixel noise does not masquerade as edge energy.
    var rw = x1 - x0 + 3, rh = y1 - y0 + 3;
    var buf = new Float32Array(rw * rh);
    var alpha = new Uint8Array(rw * rh);
    for (var ry = 0; ry < rh; ry++) {
      var py = y0 - 1 + ry;
      for (var rx = 0; rx < rw; rx++) {
        var px = x0 - 1 + rx;
        var oo = (py * width + px) * 4;
        buf[ry * rw + rx] = lum(oo);
        alpha[ry * rw + rx] = rgba[oo + 3] >= 128 ? 1 : 0;
      }
    }
    function smooth(rx, ry) {
      var sum = 0;
      for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) sum += buf[(ry + dy) * rw + (rx + dx)];
      }
      return sum / 9;
    }
    var steps = [], lumas = [];
    for (var gy = 1; gy < rh - 1; gy += 2) {
      for (var gx = 1; gx < rw - 2; gx++) {
        if (!alpha[gy * rw + gx] || !alpha[gy * rw + gx + 1]) continue;
        var a = smooth(gx, gy), b = smooth(gx + 1, gy);
        steps.push(Math.abs(b - a));
        lumas.push(a);
      }
    }
    if (!steps.length) return { edge: 0, range: 0, ratio: 1 };
    function pct(arr, p) {
      var copy = arr.slice().sort(function (u, v) { return u - v; });
      return copy[Math.min(copy.length - 1, Math.floor(copy.length * p))];
    }
    var edge = pct(steps, 0.99);
    var range = pct(lumas, 0.97) - pct(lumas, 0.03);
    return { edge: edge, range: range, ratio: edge / Math.max(1, range) };
  }

  // Full scan pipeline: locate the face (or use opts.rect / opts.quad),
  // sample the 3x3 grid, classify with centre calibration, map the captured
  // grid into the model chart and collect actionable warnings.
  function scanFrame(rgba, width, height, opts) {
    opts = opts || {};
    var quad = opts.quad || null;
    var detected = false;
    if (!quad) {
      if (opts.rect) {
        quad = quadFromRect(opts.rect);
      } else {
        var det = detectFaceRect(rgba, width, height, opts);
        if (det.found) { quad = det.quad; detected = true; }
        else quad = quadFromRect(opts.fallbackRect || defaultGuideRect(width, height));
      }
    }
    var samples = sampleFaceQuad(rgba, width, height, quad);
    var wantFace = (opts.face && opts.face !== 'auto') ? opts.face : null;
    var first, cls, faceName, calSource = 'center', wbUsed = null;
    if (opts.autoCalibrate) {
      if (wantFace) {
        var pick = classifyFaceBest(samples, wantFace, opts);
        first = cls = pick.cls;
        faceName = wantFace;
        calSource = pick.source;
        wbUsed = pick.whiteBalance;
      } else {
        var autoPick = detectFaceBest(samples, opts);
        if (autoPick) {
          first = cls = autoPick.cls;
          faceName = autoPick.face;
          calSource = autoPick.source;
          wbUsed = autoPick.whiteBalance;
        } else {
          first = cls = classifyFace(samples, null, opts);
          faceName = null;
        }
      }
    } else {
      first = classifyFace(samples, wantFace, opts);
      faceName = wantFace || first.centerColor || null;
      cls = first;
      if (!wantFace && faceName) cls = classifyFace(samples, faceName, opts);
      if (opts.whiteBalance && opts.whiteBalance.length === 3) calSource = 'whiteBalance';
    }
    var warnings = [];
    if (!wantFace && !faceName) {
      warnings.push('无法识别中心块颜色：请把魔方放进取景框并保证光线充足');
    }
    if (wantFace && cls.centerColor !== wantFace) {
      warnings.push('中心块识别为 ' + (cls.centerColor ? cls.centerColor + '（' + COLOR_ZH[cls.centerColor] + '）' : '未知') +
        '，与当前要采集的 ' + wantFace + ' 面（' + COLOR_ZH[wantFace] + '）不符，请确认展示的面或手动改色');
    }
    var map = faceName ? photoToModelIndex(faceName, opts.upFace) : [0, 1, 2, 3, 4, 5, 6, 7, 8];
    var colors = new Array(9), confidences = new Array(9), modelSamples = new Array(9), uncertain = new Array(9);
    for (var k = 0; k < 9; k++) {
      var idx = map[k];
      colors[idx] = cls.colors[k] || null;
      confidences[idx] = cls.confidences[k] || 0;
      modelSamples[idx] = samples[k];
      uncertain[idx] = !!cls.uncertain[k];
    }
    var unknown = 0;
    var low = [];
    for (var c = 0; c < 9; c++) {
      if (!colors[c]) {
        unknown++;
        if (unknown <= 4) {
          var upk = map.indexOf(c);
          if (upk < 0) upk = c;
          warnings.push('第 ' + (((upk / 3) | 0) + 1) + ' 行第 ' + ((upk % 3) + 1) + ' 列无法识别（可能被手指遮挡或反光），请重拍或点击该格手动改色');
        }
      } else if (confidences[c] < CONF_MIN || uncertain[c]) {
        // Classified, but not confident enough to accept automatically.
        low.push(c);
        if (low.length <= 4) {
          var lpk = map.indexOf(c);
          if (lpk < 0) lpk = c;
          warnings.push('第 ' + (((lpk / 3) | 0) + 1) + ' 行第 ' + ((lpk % 3) + 1) + ' 列置信度不足（' +
            Math.round(confidences[c] * 100) + '% < ' + Math.round(CONF_MIN * 100) + '%），请确认颜色或点击该格改色');
        }
      }
    }
    if (unknown > 4) warnings.push('共有 ' + unknown + ' 格未识别：请把魔方完整放入取景框内再拍');
    if (low.length) {
      warnings.push('共有 ' + low.length + ' 格置信度不足：本面不会自动通过，请确认无误或点击红框格改色');
    }
    var focus = frameSharpness(rgba, width, height, quad);
    var blurred = focus.range > 30 && focus.ratio < 0.10;
    if (blurred) warnings.push('画面较模糊：请靠近并对焦后重拍');
    if (!detected && !opts.rect && !opts.quad) {
      warnings.push('未检测到完整的魔方面，已按取景框中央区域采样（请把魔方放进取景框内）');
    }
    // Three-state decision (Issue #4 review P1):
    //   'ok'     auto-accepted: face identified, centre matches, not blurred,
    //            all nine cells classified with confidence >= CONF_MIN;
    //   'review' all nine cells have a colour, but at least one is below the
    //            confidence threshold -> needs explicit confirmation / fix;
    //   'fail'   unclassified cell(s), heavy blur, or centre/geometry failure.
    var geometryOk = !!faceName && !!cls.centerOk;
    var status = 'ok';
    if (!geometryOk || blurred || unknown > 0) status = 'fail';
    else if (low.length > 0) status = 'review';
    var ok = status === 'ok';
    var minConf = 1;
    for (c = 0; c < 9; c++) { if (confidences[c] < minConf) minConf = confidences[c]; }
    return {
      ok: ok,
      status: status,
      needsConfirm: status === 'review',
      lowConfidence: low,
      minConfidence: Math.round(minConf * 100) / 100,
      confidenceThreshold: CONF_MIN,
      face: faceName,
      detected: detected,
      quad: quad,
      rect: bboxOfQuad(quad),
      colors: colors,
      photoColors: cls.colors.slice(),
      confidences: confidences,
      samples: modelSamples,
      uncertain: uncertain,
      centerColor: cls.centerColor,
      centerOk: cls.centerOk,
      whiteBalance: cls.whiteBalance,
      gain: cls.gain ? cls.gain.slice() : [1, 1, 1],
      calibration: calSource,
      whiteBalanceUsed: wbUsed ? wbUsed.slice() : null,
      sharpness: Math.round(focus.ratio * 100) / 100,
      focus: { edge: Math.round(focus.edge * 10) / 10, range: Math.round(focus.range * 10) / 10 },
      blurred: blurred,
      warnings: warnings
    };
  }

  // ---------------------------------------------------------------------
  // Piece tables (model chart) — verified in tests against CubeModel moves.
  // Corners: faces in a fixed cyclic order with identical handedness for all
  // 8 corners so corner twist (index of the U/D colour) sums to 0 mod 3.
  // Edges: faces[0] is the position's primary face (U/D face for U/D-layer
  // positions, F/B face for middle-layer positions) so edge flip sums to 0 mod 2.
  // ---------------------------------------------------------------------
  var CORNERS = [
    { name: 'DLB', pos: [-1, -1, -1], faces: ['D', 'L', 'B'], rc: [[0, 0], [2, 0], [2, 2]] },
    { name: 'DLF', pos: [-1, -1, 1], faces: ['D', 'F', 'L'], rc: [[2, 0], [2, 0], [2, 2]] },
    { name: 'ULB', pos: [-1, 1, -1], faces: ['U', 'B', 'L'], rc: [[2, 0], [0, 2], [0, 0]] },
    { name: 'ULF', pos: [-1, 1, 1], faces: ['U', 'L', 'F'], rc: [[0, 0], [0, 2], [0, 0]] },
    { name: 'DRB', pos: [1, -1, -1], faces: ['D', 'B', 'R'], rc: [[0, 2], [2, 0], [2, 2]] },
    { name: 'DRF', pos: [1, -1, 1], faces: ['D', 'R', 'F'], rc: [[2, 2], [2, 0], [2, 2]] },
    { name: 'URB', pos: [1, 1, -1], faces: ['U', 'R', 'B'], rc: [[2, 2], [0, 2], [0, 0]] },
    { name: 'URF', pos: [1, 1, 1], faces: ['U', 'F', 'R'], rc: [[0, 2], [0, 2], [0, 0]] }
  ];
  var EDGES = [
    { name: 'DL', pos: [-1, -1, 0], faces: ['D', 'L'], rc: [[1, 0], [2, 1]] },
    { name: 'LB', pos: [-1, 0, -1], faces: ['B', 'L'], rc: [[1, 2], [1, 0]] },
    { name: 'LF', pos: [-1, 0, 1], faces: ['F', 'L'], rc: [[1, 0], [1, 2]] },
    { name: 'UL', pos: [-1, 1, 0], faces: ['U', 'L'], rc: [[1, 0], [0, 1]] },
    { name: 'DB', pos: [0, -1, -1], faces: ['D', 'B'], rc: [[0, 1], [2, 1]] },
    { name: 'DF', pos: [0, -1, 1], faces: ['D', 'F'], rc: [[2, 1], [2, 1]] },
    { name: 'UB', pos: [0, 1, -1], faces: ['U', 'B'], rc: [[2, 1], [0, 1]] },
    { name: 'UF', pos: [0, 1, 1], faces: ['U', 'F'], rc: [[0, 1], [0, 1]] },
    { name: 'DR', pos: [1, -1, 0], faces: ['D', 'R'], rc: [[1, 2], [2, 1]] },
    { name: 'RB', pos: [1, 0, -1], faces: ['B', 'R'], rc: [[1, 0], [1, 2]] },
    { name: 'RF', pos: [1, 0, 1], faces: ['F', 'R'], rc: [[1, 2], [1, 0]] },
    { name: 'UR', pos: [1, 1, 0], faces: ['U', 'R'], rc: [[1, 2], [0, 1]] }
  ];
  var CORNER_HOME = {};
  var EDGE_HOME = {};
  (function () {
    for (var i = 0; i < CORNERS.length; i++) CORNER_HOME[CORNERS[i].faces.slice().sort().join('')] = i;
    for (var j = 0; j < EDGES.length; j++) EDGE_HOME[EDGES[j].faces.slice().sort().join('')] = j;
  })();

  function permParity(perm) {
    var inv = 0;
    for (var i = 0; i < perm.length; i++) {
      if (perm[i] < 0) return null;
      for (var j = i + 1; j < perm.length; j++) {
        if (perm[j] < 0) return null;
        if (perm[i] > perm[j]) inv++;
      }
    }
    return inv % 2;
  }
  function cellOf(flatFace, rc) { return flatFace[rc[0] * 3 + rc[1]]; }

  // Build a CubeModel cubie state from six validated model facelet grids.
  // For each piece the rotation maps its home sticker directions to the
  // current face normals: R = w1*a1^T + w2*a2^T + w3*a3^T (a3 = a1 x a2).
  function faceletsToState(faces) {
    var cubies = [];
    function makePiece(type, pos, facesList, rcs) {
      var cols = [];
      for (var k = 0; k < facesList.length; k++) {
        cols.push({ face: facesList[k], color: cellOf(faces[facesList[k]], rcs[k]) });
      }
      var a1 = N[cols[0].color], a2 = N[cols[1].color];
      var w1 = N[cols[0].face], w2 = N[cols[1].face];
      var a3 = cross(a1, a2), w3 = cross(w1, w2);
      var R = new Array(9);
      for (var r = 0; r < 3; r++) {
        for (var c = 0; c < 3; c++) {
          R[r * 3 + c] = w1[r] * a1[c] + w2[r] * a2[c] + w3[r] * a3[c];
        }
      }
      var stickers = [];
      for (var s = 0; s < cols.length; s++) {
        stickers.push({ local: N[cols[s].color].slice(), color: cols[s].color });
      }
      return { type: type, pos: pos.slice(), rot: R, stickers: stickers };
    }
    for (var i = 0; i < CORNERS.length; i++) {
      cubies.push(makePiece('corner', CORNERS[i].pos, CORNERS[i].faces, CORNERS[i].rc));
    }
    for (var j = 0; j < EDGES.length; j++) {
      cubies.push(makePiece('edge', EDGES[j].pos, EDGES[j].faces, EDGES[j].rc));
    }
    for (var f = 0; f < FACE_ORDER.length; f++) {
      var face = FACE_ORDER[f];
      cubies.push({
        type: 'center',
        pos: N[face].slice(),
        rot: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        stickers: [{ local: N[face].slice(), color: faces[face][4] }]
      });
    }
    return { cubies: cubies };
  }

  function faceletString(faces) {
    return FACE_ORDER.map(function (f) {
      var flat = flattenFace(faces[f]) || [];
      return flat.join('');
    }).join('');
  }

  // Strict 3x3 legality gate.  `faces` = { U, D, F, B, L, R } in model chart,
  // each either a 9-array (row-major) or 3x3 nested array of colour tokens.
  // Returns { ok, errors, warnings, state, faceletString, faces }.
  function assembleCube(faces) {
    var errors = [], warnings = [];
    var flat = {};
    for (var i = 0; i < FACE_ORDER.length; i++) {
      var f = FACE_ORDER[i];
      var arr = flattenFace(faces && faces[f]);
      if (!arr) {
        errors.push('缺少 ' + f + ' 面（' + COLOR_ZH[f] + '）的 9 格数据');
        continue;
      }
      var bad = 0;
      var cells = new Array(9);
      for (var k = 0; k < 9; k++) {
        var c = arr[k];
        if (COLORS.indexOf(c) < 0) { bad++; cells[k] = null; } else cells[k] = c;
      }
      if (bad) errors.push(f + ' 面有 ' + bad + ' 格未识别或颜色非法（应为 U/D/F/B/L/R）');
      flat[f] = cells;
    }
    if (errors.length) return { ok: false, errors: errors, warnings: warnings, faces: flat };

    // 1) centres must match their face letters (WCA white-top / green-front)
    for (i = 0; i < FACE_ORDER.length; i++) {
      var f2 = FACE_ORDER[i];
      if (flat[f2][4] !== f2) {
        errors.push('中心块颜色与面不符：' + f2 + ' 面中心识别为 ' + flat[f2][4] + '（' + COLOR_ZH[flat[f2][4]] +
          '），应为 ' + f2 + '（' + COLOR_ZH[f2] + '）——请检查展示的面或旋转网格');
      }
    }
    // 2) each colour must appear exactly 9 times
    var counts = {};
    for (i = 0; i < COLORS.length; i++) counts[COLORS[i]] = 0;
    for (i = 0; i < FACE_ORDER.length; i++) {
      for (k = 0; k < 9; k++) counts[flat[FACE_ORDER[i]][k]]++;
    }
    for (i = 0; i < COLORS.length; i++) {
      var col = COLORS[i];
      if (counts[col] !== 9) {
        errors.push('颜色 ' + col + '（' + COLOR_ZH[col] + '）出现 ' + counts[col] + ' 次（应为 9 次）');
      }
    }
    if (errors.length) return { ok: false, errors: errors, warnings: warnings, faces: flat };

    // 3) corner / edge piece identity, uniqueness, orientation and parity
    var cornerSeen = {}, edgeSeen = {};
    var cornerPerm = [], edgePerm = [];
    var cornerOri = 0, edgeFlip = 0;
    for (i = 0; i < CORNERS.length; i++) {
      var ct = CORNERS[i];
      var cc = [cellOf(flat[ct.faces[0]], ct.rc[0]), cellOf(flat[ct.faces[1]], ct.rc[1]), cellOf(flat[ct.faces[2]], ct.rc[2])];
      var ckey = cc.slice().sort().join('');
      var chome = CORNER_HOME[ckey];
      if (chome === undefined) {
        errors.push('非法角块：位置 ' + ct.name + ' 的颜色为 ' + cc.join('、') + '（不存在这种角块）');
        cornerPerm.push(-1);
        continue;
      }
      if (cornerSeen[ckey]) errors.push('角块重复：' + ckey + ' 出现了不止一次（位置 ' + ct.name + '）');
      cornerSeen[ckey] = true;
      cornerPerm.push(chome);
      for (k = 0; k < 3; k++) {
        if (cc[k] === 'U' || cc[k] === 'D') { cornerOri += k; break; }
      }
    }
    for (i = 0; i < EDGES.length; i++) {
      var et = EDGES[i];
      var ec = [cellOf(flat[et.faces[0]], et.rc[0]), cellOf(flat[et.faces[1]], et.rc[1])];
      var ekey = ec.slice().sort().join('');
      var ehome = EDGE_HOME[ekey];
      if (ehome === undefined) {
        errors.push('非法棱块：位置 ' + et.name + ' 的颜色为 ' + ec.join('、') + '（不存在这种棱块）');
        edgePerm.push(-1);
        continue;
      }
      if (edgeSeen[ekey]) errors.push('棱块重复：' + ekey + ' 出现了不止一次（位置 ' + et.name + '）');
      edgeSeen[ekey] = true;
      edgePerm.push(ehome);
      var udColor = (ec[0] === 'U' || ec[0] === 'D') ? ec[0] : ((ec[1] === 'U' || ec[1] === 'D') ? ec[1] : null);
      var primary = udColor || ((ec[0] === 'F' || ec[0] === 'B') ? ec[0] : ec[1]);
      // ec is ordered [colour on the position's primary face, colour on the other face]
      edgeFlip += (ec[0] === primary) ? 0 : 1;
    }
    for (i = 0; i < CORNERS.length; i++) {
      var ck = CORNERS[i].faces.slice().sort().join('');
      if (!cornerSeen[ck]) errors.push('缺少角块：' + ck);
    }
    for (i = 0; i < EDGES.length; i++) {
      var ek = EDGES[i].faces.slice().sort().join('');
      if (!edgeSeen[ek]) errors.push('缺少棱块：' + ek);
    }
    if (errors.length) return { ok: false, errors: errors, warnings: warnings, faces: flat };
    if (cornerOri % 3 !== 0) {
      errors.push('角块朝向和不为 3 的倍数（总扭转 = ' + (cornerOri % 3) + '）——可能有角块被扭转，请检查相关贴纸');
    }
    if (edgeFlip % 2 !== 0) {
      errors.push('棱块翻转和不为偶数（翻转数 = ' + (edgeFlip % 2) + '）——可能有棱块被翻转，请检查相关贴纸');
    }
    var cp = permParity(cornerPerm), ep = permParity(edgePerm);
    if (cp !== null && ep !== null && cp !== ep) {
      errors.push('角块与棱块排列奇偶性不一致（角 parity=' + cp + '，棱 parity=' + ep + '）——通常是有两个贴纸/块被交换');
    }
    if (errors.length) return { ok: false, errors: errors, warnings: warnings, faces: flat };

    var state = faceletsToState(flat);
    var model = CM.fromState(state);
    var check = model.getFacelets();
    for (i = 0; i < FACE_ORDER.length; i++) {
      var fn = FACE_ORDER[i];
      for (var r = 0; r < 3; r++) {
        for (var c2 = 0; c2 < 3; c2++) {
          if (check[fn][r][c2] !== flat[fn][r * 3 + c2]) {
            errors.push('内部错误：重建的魔方状态与识别结果不一致（' + fn + ' 面）');
            r = 3; break;
          }
        }
      }
    }
    if (errors.length) return { ok: false, errors: errors, warnings: warnings, faces: flat };
    return {
      ok: true,
      errors: [],
      warnings: warnings,
      faces: flat,
      faceletString: faceletString(flat),
      state: state,
      model: model
    };
  }

  // Separable box blur on an RGB float buffer (synthetic defocus).
  function boxBlurRgb(buf, w, h, r) {
    if (!r || r < 1) return;
    var tmp = new Float32Array(buf.length);
    for (var pass = 0; pass < 2; pass++) {
      var src = pass === 0 ? buf : tmp, dst = pass === 0 ? tmp : buf;
      for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
          var sr = 0, sg = 0, sb = 0, n = 0;
          for (var d = -r; d <= r; d++) {
            var xx = pass === 0 ? clamp(x + d, 0, w - 1) : x;
            var yy = pass === 0 ? y : clamp(y + d, 0, h - 1);
            var o = (yy * w + xx) * 3;
            sr += src[o]; sg += src[o + 1]; sb += src[o + 2]; n++;
          }
          var oo = (y * w + x) * 3;
          dst[oo] = sr / n; dst[oo + 1] = sg / n; dst[oo + 2] = sb / n;
        }
      }
    }
  }

  // Offline synthetic frame renderer for the built-in demo sample (no
  // camera available) and tests: draws 9 colour tokens into a centred 3x3
  // face with a plastic border, a horizontal light gradient, optional colour
  // cast, specular gloss, box blur and additive noise.  opts.palette maps
  // colour tokens to custom [r,g,b] values (different sticker prints /
  // materials).  Returns { rgba, width, height, quad, rect }.
  var SYNTH_RGB = NOMINAL_RGB;
  function syntheticFrame(tokens, opts) {
    opts = opts || {};
    var w = opts.width || 240, h = opts.height || 180;
    var size = Math.round(Math.min(w, h) * 0.62);
    var x0 = Math.round((w - size) / 2), y0 = Math.round((h - size) / 2);
    var quad = [[x0, y0], [x0 + size, y0], [x0 + size, y0 + size], [x0, y0 + size]];
    var buf = new Float32Array(w * h * 3);
    var i, x, y;
    for (i = 0; i < w * h; i++) { buf[i * 3] = 38; buf[i * 3 + 1] = 44; buf[i * 3 + 2] = 56; }
    for (y = y0; y < y0 + size; y++) {
      for (x = x0; x < x0 + size; x++) {
        var o = (y * w + x) * 3;
        buf[o] = 28; buf[o + 1] = 28; buf[o + 2] = 32;
      }
    }
    var gap = Math.max(1, Math.round(size * 0.028));
    var cell = size / 3;
    for (var r = 0; r < 3; r++) {
      for (var c = 0; c < 3; c++) {
        var tok = tokens[r * 3 + c];
        var rgb = Array.isArray(tok) ? tok
          : ((opts.palette && opts.palette[tok]) || SYNTH_RGB[tok] || [128, 128, 128]);
        var cx0 = Math.round(x0 + c * cell) + gap, cx1 = Math.round(x0 + (c + 1) * cell) - gap;
        var cy0 = Math.round(y0 + r * cell) + gap, cy1 = Math.round(y0 + (r + 1) * cell) - gap;
        for (y = cy0; y < cy1; y++) {
          if (y < 0 || y >= h) continue;
          for (x = cx0; x < cx1; x++) {
            if (x < 0 || x >= w) continue;
            var o2 = (y * w + x) * 3;
            buf[o2] = rgb[0]; buf[o2 + 1] = rgb[1]; buf[o2 + 2] = rgb[2];
          }
        }
      }
    }
    var l0 = opts.light0 == null ? 0.8 : opts.light0, l1 = opts.light1 == null ? 1.06 : opts.light1;
    var cast = opts.cast || [1, 1, 1];
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        var o3 = (y * w + x) * 3;
        var l = l0 + (l1 - l0) * (x / w);
        buf[o3] = clamp(buf[o3] * l * cast[0], 0, 255);
        buf[o3 + 1] = clamp(buf[o3 + 1] * l * cast[1], 0, 255);
        buf[o3 + 2] = clamp(buf[o3 + 2] * l * cast[2], 0, 255);
      }
    }
    if (opts.gloss) {
      var gl = opts.gloss;
      var gsig = Math.max(1, gl.r * 0.5);
      var gy0 = Math.max(0, gl.y - gl.r), gy1 = Math.min(h, gl.y + gl.r);
      var gx0 = Math.max(0, gl.x - gl.r), gx1 = Math.min(w, gl.x + gl.r);
      for (y = gy0; y < gy1; y++) {
        for (x = gx0; x < gx1; x++) {
          var d2 = (x - gl.x) * (x - gl.x) + (y - gl.y) * (y - gl.y);
          var add = gl.k * Math.exp(-d2 / (2 * gsig * gsig));
          var og = (y * w + x) * 3;
          buf[og] = Math.min(255, buf[og] + add);
          buf[og + 1] = Math.min(255, buf[og + 1] + add);
          buf[og + 2] = Math.min(255, buf[og + 2] + add);
        }
      }
    }
    if (opts.blur) boxBlurRgb(buf, w, h, opts.blur);
    if (opts.noise) {
      var seed = (opts.seed || 1) >>> 0;
      function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed / 0x7fffffff) * 2 - 1; }
      for (var ni = 0; ni < w * h * 3; ni++) buf[ni] = clamp(buf[ni] + rnd() * opts.noise, 0, 255);
    }
    var rgba = new Uint8ClampedArray(w * h * 4);
    for (i = 0; i < w * h; i++) {
      rgba[i * 4] = buf[i * 3]; rgba[i * 4 + 1] = buf[i * 3 + 1]; rgba[i * 4 + 2] = buf[i * 3 + 2]; rgba[i * 4 + 3] = 255;
    }
    return { rgba: rgba, width: w, height: h, quad: quad, rect: bboxOfQuad(quad) };
  }

  var CubeCamera = {
    COLORS: COLORS,
    FACE_ORDER: FACE_ORDER,
    COLOR_ZH: COLOR_ZH,
    COLOR_HEX: COLOR_HEX,
    GUIDE_UP: GUIDE_UP,
    GUIDE_TEXT: GUIDE_TEXT,
    NOMINAL_V: NOMINAL_V,
    NOMINAL_RGB: NOMINAL_RGB,
    CONFIDENCE_MIN: CONF_MIN,
    rgbToHsv: rgbToHsv,
    classifyHsv: classifyHsv,
    calibrateCenter: calibrateCenter,
    applyGain: applyGain,
    classifyRgb: classifyRgb,
    classifyFace: classifyFace,
    classificationStatus: classificationStatus,
    faceResidual: faceResidual,
    classifyFaceBest: classifyFaceBest,
    detectFaceBest: detectFaceBest,
    CALIB_GRID: CALIB_GRID,
    faceletRC: faceletRC,
    photoToModelIndex: photoToModelIndex,
    photoToModelGrid: photoToModelGrid,
    modelToPhotoGrid: modelToPhotoGrid,
    rotateGrid: rotateGrid,
    rotateGrid90: rotateGrid90,
    rotateRgba: rotateRgba,
    cycleColor: cycleColor,
    flattenFace: flattenFace,
    quadFromRect: quadFromRect,
    bboxOfQuad: bboxOfQuad,
    defaultGuideRect: defaultGuideRect,
    sampleFaceQuad: sampleFaceQuad,
    sampleFaceGrid: sampleFaceGrid,
    detectFaceRect: detectFaceRect,
    frameSharpness: frameSharpness,
    scanFrame: scanFrame,
    syntheticFrame: syntheticFrame,
    assembleCube: assembleCube,
    faceletsToState: faceletsToState,
    faceletString: faceletString,
    path: {
      CORNERS: CORNERS,
      EDGES: EDGES,
      CORNER_HOME: CORNER_HOME,
      EDGE_HOME: EDGE_HOME
    }
  };

  root.CubeCamera = CubeCamera;
  /* NODE_ONLY_START */
  if (typeof module !== 'undefined') module.exports = { CubeCamera: CubeCamera };
  /* NODE_ONLY_END */
})(typeof globalThis !== 'undefined' ? globalThis : this);
