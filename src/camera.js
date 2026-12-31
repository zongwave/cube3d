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
  // Front/Up centre-colour scheme (Issue #5)
  // ---------------------------------------------------------------------
  // A cube's colour scheme is the standard opposite pairs U-D, F-B, L-R with
  // canonical handedness (U up, F front -> R right).  The user picks which
  // colour is Front and which is Up for this scan; all six viewer positions
  // and their guide-up orientations follow from that pair.
  var OPPOSITE = { U: 'D', D: 'U', F: 'B', B: 'F', L: 'R', R: 'L' };
  function isAdjacentCenters(a, b) {
    return COLORS.indexOf(a) >= 0 && COLORS.indexOf(b) >= 0 && a !== b && OPPOSITE[a] !== b;
  }
  // Viewer slot (U/D/F/B/L/R position relative to the camera) -> centre
  // colour token.  For the default Front=green/Up=white this is the identity
  // mapping.  Derived from a proper cube rotation that sends token upColor to
  // viewer +y and token frontColor to viewer +z; the viewer right token is
  // cross(up, front) in the canonical token frame.
  function schemeCenterTokens(frontColor, upColor) {
    if (!isAdjacentCenters(frontColor, upColor)) return null;
    var c = cross(N[upColor], N[frontColor]);
    var right = null;
    for (var i = 0; i < COLORS.length; i++) {
      var t = COLORS[i];
      if (N[t][0] === c[0] && N[t][1] === c[1] && N[t][2] === c[2]) { right = t; break; }
    }
    if (!right) return null;
    return {
      U: upColor, D: OPPOSITE[upColor],
      F: frontColor, B: OPPOSITE[frontColor],
      R: right, L: OPPOSITE[right]
    };
  }
  // Which adjacent centre colour sits at the top of the photo when capturing
  // the face whose centre colour is `token`: the chosen Up colour for the four
  // side faces, the chosen Front colour for the Up/Down faces.  For the
  // default scheme this equals GUIDE_UP exactly.
  function schemeGuideUp(token, frontColor, upColor) {
    if (token === upColor || token === OPPOSITE[upColor]) return frontColor;
    return upColor;
  }
  // Ordered scan plan in viewer slot order U, D, F, B, L, R.
  function schemeFacePlan(frontColor, upColor) {
    var centers = schemeCenterTokens(frontColor, upColor);
    if (!centers) return null;
    var slots = ['U', 'D', 'F', 'B', 'L', 'R'];
    var out = [];
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      var face = centers[slot];
      out.push({ slot: slot, face: face, center: face, guideUp: schemeGuideUp(face, frontColor, upColor) });
    }
    return out;
  }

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
  // Hue bands.  D (yellow) extends to 110 deg and accepts low-saturation
  // pale yellows: real sticker prints include light "lemon" yellow whose
  // photographed hue sits at ~60-95 deg (s 0.20-0.75) with green stickers at
  // ~140-155 deg, so a boundary at 72 deg splits the yellow stickers
  // themselves.  The green band starts at 110 deg (still far from both the
  // synthetic nominal green 149 deg and real green prints 140-155 deg).
  var HUE_BANDS = {
    R: { lo: 338, hi: 6, minS: 0.50, center: 354, half: 20 },
    L: { lo: 6, hi: 40, minS: 0.34, center: 24, half: 16 },
    D: { lo: 40, hi: 110, minS: 0.18, center: 66, half: 44 },
    F: { lo: 110, hi: 170, minS: 0.32, center: 148, half: 40 },
    B: { lo: 170, hi: 265, minS: 0.32, center: 215, half: 55 }
  };
  var PALE_YELLOW_MIN_S = 0.16;
  var WHITE_MIN_V = 0.62;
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
      // A pale lemon-yellow sticker can have s down to ~0.20 with a clear
      // yellow hue; keep it for the yellow band below instead of calling it
      // white.  Neutral / cool-tinted whites (s <= 0.26, not yellow-hued)
      // stay white when bright enough (shadowed white stickers can sit at
      // v ~ 0.7).
      var paleYellow = s >= PALE_YELLOW_MIN_S && h >= 40 && h < 110;
      if (!paleYellow) {
        if (v >= WHITE_MIN_V) {
          var wc = clamp(1 - s / 0.26, 0, 1) * 0.5 + clamp((v - WHITE_MIN_V) / 0.20, 0, 1) * 0.5;
          // A low-saturation neutral or cool-blue tint is the usual white
          // sticker under indoor LED light; a warm / pink tint at low
          // saturation is ambiguous (washed-out colour, skin/finger), so it
          // keeps a low confidence instead of auto-passing.
          var coolTint = (h >= 170 && h < 280) || s <= 0.12;
          if (!coolTint) wc *= 0.40;
          return { color: 'U', confidence: clamp(0.35 + 0.65 * wc, 0, 1) };
        }
        return { color: null, confidence: 0 };                     // grey / dim neutral
      }
    }
    if (s < PALE_YELLOW_MIN_S) return { color: null, confidence: 0 }; // washed out grey-ish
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
    if (opts.forceGain && opts.forceGain.length === 3) {
      // Used when a scheme-fixed centre is present but its visual sample is
      // unreadable: calibrating on that garbage sample would corrupt the other
      // eight stickers (e.g. clipping orange into yellow), so use a gain
      // estimated from the non-centre cells instead.
      gain = [
        clamp(opts.forceGain[0], 0.15, 12),
        clamp(opts.forceGain[1], 0.15, 12),
        clamp(opts.forceGain[2], 0.15, 12)
      ];
      cal.whiteBalance = null;
    } else if (opts.whiteBalance && opts.whiteBalance.length === 3) {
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
  // Per-photo colour calibration (Issue #4 review 2026-12-30 follow-up)
  // ---------------------------------------------------------------------
  // A still photo has no shared lighting guarantee with the other five
  // photos: colour cast can differ per capture.  Upload analysis evaluates a
  // deterministic model-based candidate set per photo:
  //   * the global white balance from the U-face white centre (when known);
  //   * the local centre calibration used by regular camera scans;
  //   * per-photo white-point estimators (gray-world, bright neutral patch);
  //   * a symmetric 3-channel log-gain lattice (all three RGB gains vary;
  //     overall scale is normalised, geometric mean = 1) covering warm/cool,
  //     red/blue, green/magenta and mixed chroma casts;
  //   * local pattern-search refinement in log-gain space around the best
  //     candidate.
  // Candidates are ranked by face-centre match, three-state status, a perceptual
  // fit residual (CIELAB dE76 + HSV hue/saturation residual after brightness
  // normalisation) and minimum confidence.  A face whose best fit residual is
  // still poor has its cells flagged uncertain so it cannot auto-pass - this
  // guards against a high-confidence misclassification being "optimised" into
  // a plausible-looking result.
  //
  // `calibrationProfile: 'legacy'` reproduces the previous b4815ad model
  // (5x5 R/B gain grid + max-normalised RGB residual, no refinement/safety
  // gate) purely for the blind ablation benchmark; the default is 'general'.
  // Nothing here runs for camera captures or the legacy synthetic accuracy
  // benchmark unless opts.autoCalibrate is set.

  // --- CIELAB (sRGB D65) helpers -----------------------------------------
  function srgbToLinearChannel(v) {
    v = clamp(+v || 0, 0, 255) / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  function rgbLabF(t) {
    return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  }
  function rgbToLab(r, g, b) {
    var R = srgbToLinearChannel(r), G = srgbToLinearChannel(g), B = srgbToLinearChannel(b);
    var X = 0.4124564 * R + 0.3575761 * G + 0.1804375 * B;
    var Y = 0.2126729 * R + 0.7151522 * G + 0.0721750 * B;
    var Z = 0.0193339 * R + 0.1191920 * G + 0.9503041 * B;
    var fx = rgbLabF(X / 0.95047), fy = rgbLabF(Y / 1.0), fz = rgbLabF(Z / 1.08883);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  function deltaE76(a, b) {
    var d0 = a[0] - b[0], d1 = a[1] - b[1], d2 = a[2] - b[2];
    return Math.sqrt(d0 * d0 + d1 * d1 + d2 * d2);
  }
  var NOMINAL_LAB = {};
  var NOMINAL_HSV = {};
  (function () {
    for (var k in NOMINAL_RGB) {
      if (!Object.prototype.hasOwnProperty.call(NOMINAL_RGB, k)) continue;
      var c = NOMINAL_RGB[k];
      var mx = Math.max(c[0], c[1], c[2]) || 1;
      var nr = c[0] / mx * 255, ng = c[1] / mx * 255, nb = c[2] / mx * 255;
      NOMINAL_LAB[k] = rgbToLab(nr, ng, nb);
      NOMINAL_HSV[k] = rgbToHsv(nr, ng, nb);
    }
  })();

  // Legacy R/B gain grid, kept only for the blind ablation profile.
  var CALIB_AXIS_LEGACY = [0.70, 0.84, 1.0, 1.19, 1.42];
  var CALIB_GRID_LEGACY = [];
  (function () {
    for (var ri = 0; ri < CALIB_AXIS_LEGACY.length; ri++) {
      for (var bi = 0; bi < CALIB_AXIS_LEGACY.length; bi++) {
        CALIB_GRID_LEGACY.push([CALIB_AXIS_LEGACY[ri], 1, CALIB_AXIS_LEGACY[bi]]);
      }
    }
  })();

  // Symmetric 3-channel log-gain lattice.  Each channel takes one of five
  // log levels, then the mean log is subtracted so the geometric mean is 1
  // (overall brightness is normalised separately by classifyFace).  Duplicate
  // vectors are removed, leaving 61 distinct 3-channel candidates; this spans
  // warm/cool (R vs B), green/magenta (G vs R,B) and combined casts.
  var CALIB_LOG_LEVELS = [-0.44, -0.22, 0, 0.22, 0.44];
  var CALIB_GRID = [];
  (function () {
    var seen = {};
    for (var ri = 0; ri < CALIB_LOG_LEVELS.length; ri++) {
      for (var gi = 0; gi < CALIB_LOG_LEVELS.length; gi++) {
        for (var bi = 0; bi < CALIB_LOG_LEVELS.length; bi++) {
          var la = CALIB_LOG_LEVELS[ri], lb = CALIB_LOG_LEVELS[gi], lc = CALIB_LOG_LEVELS[bi];
          var m = (la + lb + lc) / 3;
          la -= m; lb -= m; lc -= m;
          var key = Math.round(la * 1e6) + ',' + Math.round(lb * 1e6) + ',' + Math.round(lc * 1e6);
          if (seen[key]) continue;
          seen[key] = 1;
          CALIB_GRID.push([Math.exp(la), Math.exp(lb), Math.exp(lc)]);
        }
      }
    }
  })();

  // Safety thresholds on the pure palette fit residual (see faceResidual /
  // cellFitCost): face-level poor fit promotes an otherwise high-confidence
  // face to review; cell-level poor fit marks that cell uncertain.  In the
  // synthetic/simulated blind matrix, clean/device/print/low-light fits stay
  // below ~0.40 and cell costs below ~0.80, while the strong-glare failures
  // produce high-cost/unclassified cells (>0.95).  The gates therefore refuse
  // risky glare-like faces without turning every low-light photo into review.
  var CALIB_FIT_MAX = 0.30;
  // Session white-balance guard: when the white balance measured from the
  // white U-face centre of the same capture session already explains a face
  // completely and confidently (fit residual within CALIB_WB_LOCK_FIT_MAX),
  // a different gain is only allowed to win when its fit is clearly better
  // (more than CALIB_WB_LOCK_MARGIN).  Real sticker prints can have hues
  // shifted from the nominal palette (e.g. a lemon-yellow), which lets a
  // slightly wrong gain fit the nominal swatches marginally better; the
  // measured session white balance is the physical anchor.
  var CALIB_WB_LOCK_FIT_MAX = 0.35;
  var CALIB_WB_LOCK_MARGIN = 0.15;
  var CALIB_CELL_MAX = 0.95;
  // Weight of the illumination-anchor prior in candidate ranking.  Any
  // chromatic gain can shift one sticker colour into a neighbouring nominal
  // bin, so palette fit alone is under-determined; a mild prior towards
  // physical white-balance estimates (global U WB, bright neutral patch,
  // gray-world) prevents the dense gain lattice from selecting a
  // colour-shifting gain that merely looks plausible.
  var CALIB_PRIOR_WEIGHT = 0.5;
  // If the best calibration beats a calibration that produces a different
  // 9-cell colour grid by less than this score margin, the photo is
  // ambiguous.  The differing cells become uncertain so the face goes to
  // 'review' instead of being auto-accepted; this guards against a "wrong
  // but self-consistent" gain winning by a hair (the reviewer's warning about
  // candidate search optimising a high-confidence misclassification).
  var CALIB_AMBIG_MARGIN = 0.04;
  // Adjacent-hue confusion (red/orange/yellow) is much easier to trigger with
  // lighting/cast/white-balance shifts than other label changes, so a
  // candidate that differs from the best grid only in those colours needs a
  // larger residual margin before it may auto-accept.  Real sticker orange
  // under cool light sits at hue ~8-20 degrees (between nominal red and
  // nominal orange), so this keeps the original safety invariant for
  // self-consistent-but-wrong gains in magenta/lowlight captures.
  var CALIB_AMBIG_MARGIN_ADJACENT = 0.08;
  // A face hypothesis whose best palette fit is this poor is not trusted as
  // an automatic face identity (e.g. a uniform purple/gray non-sticker
  // colour must stay "unreadable" rather than being gain-mapped to a face).
  var CALIB_DETECT_MAX = 0.50;
  // Cube-level ambiguity resolution (Issue #4 residual follow-up): the upload
  // pipeline sees six photos of the same cube, so across all 54 stickers each
  // colour must appear exactly 9 times and the stickers must form a legal
  // Cubie state.  When a face has several calibrations that explain it almost
  // equally well, those global constraints can disambiguate them.  A resolved
  // cube is only applied when the candidate combination is the unique legal
  // combination, or when it beats the next distinct legal combination by at
  // least CUBE_RESOLVE_MARGIN.  Per-face confidence/fit gates still decide
  // whether a resolved face auto-accepts; otherwise it only corrects the
  // displayed colours into 'review'.
  var CUBE_RESOLVE_MARGIN = 0.05;
  var CUBE_CANDIDATE_MAX = 32;
  var CUBE_RESOLVE_NODE_MAX = 200000;

  function normalizeGain3(g) {
    var a = clamp(+g[0] || 1, 0.10, 10);
    var b = clamp(+g[1] || 1, 0.10, 10);
    var c = clamp(+g[2] || 1, 0.10, 10);
    var gm = Math.cbrt(a * b * c) || 1;
    return [a / gm, b / gm, c / gm];
  }
  function logGainNormalized(gain) {
    var l = [
      Math.log(Math.max(gain[0], 1e-3)),
      Math.log(Math.max(gain[1], 1e-3)),
      Math.log(Math.max(gain[2], 1e-3))
    ];
    var m = (l[0] + l[1] + l[2]) / 3;
    return [l[0] - m, l[1] - m, l[2] - m];
  }
  function gainFromLog(log) {
    var m = (log[0] + log[1] + log[2]) / 3;
    var a = clamp(log[0] - m, -1.0, 1.0);
    var b = clamp(log[1] - m, -1.0, 1.0);
    var c = clamp(log[2] - m, -1.0, 1.0);
    return normalizeGain3([Math.exp(a), Math.exp(b), Math.exp(c)]);
  }

  // Estimate a 3-channel gain from the average colour of the nine stickers
  // (gray-world hypothesis).  It is only one candidate; ranking decides.
  function grayWorldGain(samples) {
    var list = normalizeSamples(samples);
    var sr = 0, sg = 0, sb = 0, n = 0;
    for (var i = 0; i < 9; i++) {
      var s = list[i];
      if (!s || s.n === 0) continue;
      sr += s.r; sg += s.g; sb += s.b; n++;
    }
    if (!n) return null;
    sr /= n; sg /= n; sb /= n;
    var gm = Math.cbrt(Math.max(sr, 6) * Math.max(sg, 6) * Math.max(sb, 6));
    return normalizeGain3([gm / Math.max(sr, 6), gm / Math.max(sg, 6), gm / Math.max(sb, 6)]);
  }

  // Bright neutral-patch estimate: use the sticker with the highest minimum
  // channel (likely a white sticker) as a white reference.  Requires a
  // reasonably neutral bright sample (min channel >= 35) so a saturated
  // centre does not produce an extreme candidate.
  function whitePatchGain(samples) {
    var list = normalizeSamples(samples);
    var best = null, bestMin = -1;
    for (var i = 0; i < 9; i++) {
      var s = list[i];
      if (!s || s.n === 0) continue;
      var mn = Math.min(s.r, s.g, s.b);
      if (mn > bestMin) { bestMin = mn; best = s; }
    }
    if (!best || bestMin < 35) return null;
    var gm = Math.cbrt(Math.max(best.r, 6) * Math.max(best.g, 6) * Math.max(best.b, 6));
    return normalizeGain3([gm / Math.max(best.r, 6), gm / Math.max(best.g, 6), gm / Math.max(best.b, 6)]);
  }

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

  // Normalise the adjusted sticker to max channel 255 before perceptual
  // comparison so exposure gradients do not dominate colour-cast fit.
  function sameGain3(a, b) {
    if (!a || !b || a.length !== 3 || b.length !== 3) return false;
    var la = logGainNormalized(a), lb = logGainNormalized(b);
    return Math.abs(la[0] - lb[0]) < 1e-3 && Math.abs(la[1] - lb[1]) < 1e-3 && Math.abs(la[2] - lb[2]) < 1e-3;
  }

  function normalizedAdjustedRgb(sample, gain) {
    var adj = applyGain(sample, gain);
    var mx = Math.max(adj.r, adj.g, adj.b) || 1;
    return [adj.r / mx * 255, adj.g / mx * 255, adj.b / mx * 255];
  }

  function hueDistanceDeg(a, b) {
    var d = Math.abs(a - b);
    return d > 180 ? 360 - d : d;
  }

  // Per-cell perceptual fit cost (lower is better):
  //   60% CIELAB dE76 (clamped at 80, divided by 40) + 40% HSV residual
  //   (circular hue distance / saturation mismatch for saturated colours;
  //    saturation excess for white).
  function cellFitCost(sample, gain, color) {
    if (!color) return 1.2;
    var rgb = normalizedAdjustedRgb(sample, gain);
    var lab = rgbToLab(rgb[0], rgb[1], rgb[2]);
    var nomLab = NOMINAL_LAB[color];
    var de;
    if (color === 'U') {
      de = deltaE76(lab, nomLab);
    } else {
      // Saturation-tolerant perceptual fit: real sticker prints include
      // pastel / light colours (e.g. a lemon-yellow whose photographed Lab
      // chroma is much lower than the saturated nominal swatch) that still
      // have the right hue.  Scale the nominal chroma down to the sample's
      // chroma level (never up) so a desaturated print with the correct hue
      // is not penalised as if it were a different colour, while a hue shift
      // and lightness error still cost a full dE.
      var sc = Math.sqrt(lab[1] * lab[1] + lab[2] * lab[2]);
      var nc = Math.sqrt(nomLab[1] * nomLab[1] + nomLab[2] * nomLab[2]);
      var k = nc > 1e-6 ? Math.min(1, sc / nc) : 1;
      de = deltaE76(lab, [nomLab[0], nomLab[1] * k, nomLab[2] * k]);
    }
    var hsv = rgbToHsv(rgb[0], rgb[1], rgb[2]);
    var nh = NOMINAL_HSV[color];
    var hsvPart;
    if (color === 'U') {
      hsvPart = Math.min(1, hsv.s * 1.2 + Math.max(0, 0.75 - hsv.v));
    } else {
      var dh = hueDistanceDeg(hsv.h, nh.h) / 180;
      var ds = Math.abs(hsv.s - nh.s);
      var dv = Math.abs(hsv.v - nh.v);
      hsvPart = 0.65 * dh + 0.25 * ds + 0.10 * dv;
    }
    return 0.6 * Math.min(de, 80) / 40 + 0.4 * hsvPart;
  }

  // Mean perceptual fit residual for a classified face (lower is better).
  function faceResidual(samples, cls) {
    var list = normalizeSamples(samples);
    var gain = (cls && cls.gain) ? cls.gain : [1, 1, 1];
    var sum = 0;
    for (var i = 0; i < 9; i++) {
      var col = cls && cls.colors ? cls.colors[i] : null;
      var s = list[i];
      if (!col || !s || s.n === 0) { sum += 1.2; continue; }
      sum += cellFitCost(s, gain, col);
    }
    return sum / 9;
  }

  // Previous b4815ad residual (max-normalised RGB distance) for ablation only.
  function faceResidualLegacy(samples, cls) {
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

  function gainLogDistance(a, b) {
    var la = logGainNormalized(a), lb = logGainNormalized(b);
    var s = 0;
    for (var i = 0; i < 3; i++) {
      var d = la[i] - lb[i];
      s += d * d;
    }
    return Math.sqrt(s / 3);
  }
  function logGainNorm(a) {
    var l = logGainNormalized(a);
    return Math.sqrt((l[0] * l[0] + l[1] * l[1] + l[2] * l[2]) / 3);
  }
  // Illumination anchors for the gain prior: neutral, global U white balance
  // (same capture session) and a valid bright neutral patch on this photo.
  // Neutral is always included so a per-photo cast opposite to the U capture
  // is not dragged back towards the U white balance.  Gray-world is kept as a
  // candidate but not as an anchor (a cube face's sticker mix is rarely gray).
  function calibrationPriorContext(samples, opts) {
    opts = opts || {};
    var anchors = [[0, 0, 0]];
    if (opts.whiteBalance && opts.whiteBalance.length === 3) {
      anchors.push(logGainNormalized(opts.whiteBalance));
    }
    var wp = whitePatchGain(samples);
    if (wp) anchors.push(logGainNormalized(wp));
    return { anchors: anchors };
  }
  function gainPriorCost(gain, ctx) {
    var lg = logGainNormalized(gain);
    if (!ctx || !ctx.anchors.length) {
      return Math.sqrt((lg[0] * lg[0] + lg[1] * lg[1] + lg[2] * lg[2]) / 3);
    }
    var best = Infinity;
    for (var i = 0; i < ctx.anchors.length; i++) {
      var la = ctx.anchors[i];
      var s = 0;
      for (var k = 0; k < 3; k++) {
        var d = lg[k] - la[k];
        s += d * d;
      }
      var dist = Math.sqrt(s / 3);
      if (dist < best) best = dist;
    }
    return best;
  }

  function scoreClassification(samples, cls, profile, priorCtx) {
    var st = classificationStatus(cls);
    var minConf = 1;
    for (var i = 0; i < 9; i++) {
      var c = (cls.confidences && cls.confidences[i]) || 0;
      if (c < minConf) minConf = c;
    }
    var fit = profile === 'legacy' ? faceResidualLegacy(samples, cls) : faceResidual(samples, cls);
    var residual = fit;
    if (profile !== 'legacy') residual += CALIB_PRIOR_WEIGHT * gainPriorCost(cls.gain, priorCtx);
    return {
      status: st,
      rank: st === 'ok' ? 2 : (st === 'review' ? 1 : 0),
      centerOk: cls.centerOk ? 1 : 0,
      residual: residual,
      fitResidual: fit,
      minConfidence: minConf
    };
  }

  function confusableWarmPair(a, b) {
    if (!a || !b || a === b) return false;
    var warm = { R: 1, L: 1, D: 1 };
    return !!(warm[a] && warm[b]);
  }

  function betterClassification(a, b) {
    if (a.rank !== b.rank) return a.rank > b.rank;
    if (a.centerOk !== b.centerOk) return a.centerOk > b.centerOk;
    if (Math.abs(a.residual - b.residual) > 1e-6) return a.residual < b.residual;
    if (a.minConfidence !== b.minConfidence) return a.minConfidence > b.minConfidence;
    return false;
  }

  function calibrationCandidates(samples, opts) {
    opts = opts || {};
    var profile = opts.calibrationProfile || 'general';
    var list = [];
    if (opts.whiteBalance && opts.whiteBalance.length === 3) {
      list.push({ gain: opts.whiteBalance.slice(), source: 'whiteBalance' });
    }
    list.push({ gain: null, source: 'center' });
    if (profile === 'legacy') {
      var legacyGrid = opts.calibGrid ? opts.calibGrid : CALIB_GRID_LEGACY;
      for (var li = 0; li < legacyGrid.length; li++) {
        list.push({ gain: legacyGrid[li], source: 'grid' });
      }
      return list;
    }
    var gw = grayWorldGain(samples);
    if (gw) list.push({ gain: gw, source: 'grayWorld' });
    var wp = whitePatchGain(samples);
    if (wp) list.push({ gain: wp, source: 'whitePatch' });
    var grid = opts.calibGrid ? opts.calibGrid : CALIB_GRID;
    for (var gi = 0; gi < grid.length; gi++) {
      list.push({ gain: grid[gi], source: 'grid' });
    }
    return list;
  }

  // Continuous local pattern search in normalised log-gain space around the
  // best coarse candidate (two passes, up to six neighbours each).
  function refineCalibration(samples, faceName, start, profile, priorCtx) {
    var best = start;
    var log = logGainNormalized(start.cls.gain);
    var step = 0.11;
    for (var round = 0; round < 2; round++) {
      var improved = false;
      for (var ch = 0; ch < 3; ch++) {
        for (var si = 0; si < 2; si++) {
          var sign = si === 0 ? 1 : -1;
          var trialLog = log.slice();
          trialLog[ch] += sign * step;
          var g = gainFromLog(trialLog);
          var cls = classifyFace(samples, faceName, { whiteBalance: g });
          var q = scoreClassification(samples, cls, profile, priorCtx);
          if (betterClassification(q, best.quality)) {
            best = {
              face: faceName || null,
              source: start.source + '+refine',
              whiteBalance: g.slice(),
              cls: cls,
              quality: q
            };
            log = logGainNormalized(g);
            improved = true;
          }
        }
      }
      if (!improved) step *= 0.5;
    }
    return best;
  }

  // Fit-gate safety applied after candidate selection (general profile only):
  // cells with poor individual perceptual fit, or every cell of a face whose
  // mean fit is poor, become uncertain so scanFrame marks the face 'review'
  // instead of auto-accepting a plausible but mis-calibrated classification.
  function applyCalibrationSafety(samples, pick, opts) {
    if (!pick || !pick.cls) return pick;
    var cls = pick.cls;
    var list = normalizeSamples(samples);
    var uncertain = cls.uncertain ? cls.uncertain.slice() : [];
    var lowFit = false;
    for (var i = 0; i < 9; i++) {
      var col = cls.colors[i];
      if (!col) continue;
      var cost = cellFitCost(list[i], cls.gain, col);
      if (cost > CALIB_CELL_MAX) { uncertain[i] = true; lowFit = true; }
    }
    if ((pick.quality.fitResidual != null ? pick.quality.fitResidual : pick.quality.residual) > CALIB_FIT_MAX) {
      lowFit = true;
      for (var j = 0; j < 9; j++) if (cls.colors[j]) uncertain[j] = true;
    }
    var ambiguous = false;
    // Without a global white-balance anchor, adjacent warm-hue confusions
    // (red/orange/yellow) are much more likely to come from a self-consistent
    // wrong gain; require a wider residual margin before auto-accepting.
    var hasGlobalWb = !!(opts && opts.whiteBalance && opts.whiteBalance.length === 3);
    var ambigMargin = (pick.altConfusable && !hasGlobalWb) ? Math.max(CALIB_AMBIG_MARGIN, CALIB_AMBIG_MARGIN_ADJACENT) : CALIB_AMBIG_MARGIN;
    if (pick.margin != null && isFinite(pick.margin) && pick.margin > -ambigMargin && pick.altColors) {
      for (var a = 0; a < 9; a++) {
        if (cls.colors[a] && pick.altColors[a] !== cls.colors[a]) uncertain[a] = true;
      }
      ambiguous = true;
    }
    cls.uncertain = uncertain;
    cls.calibrationResidual = Math.round((pick.quality.fitResidual != null ? pick.quality.fitResidual : pick.quality.residual) * 1000) / 1000;
    cls.calibrationFit = lowFit ? 'low' : 'ok';
    cls.calibrationAmbiguous = ambiguous;
    return pick;
  }

  // Whether a candidate's palette fit passes the same per-face / per-cell
  // safety limits used by applyCalibrationSafety.
  function candidateFitOk(samples, cls) {
    var list = normalizeSamples(samples);
    var fitRes = faceResidual(samples, cls);
    if (fitRes > CALIB_FIT_MAX) return { ok: false, fitRes: fitRes };
    for (var i = 0; i < 9; i++) {
      var col = cls.colors[i];
      if (!col || !list[i] || !list[i].n) return { ok: false, fitRes: fitRes };
      if (cellFitCost(list[i], cls.gain, col) > CALIB_CELL_MAX) return { ok: false, fitRes: fitRes };
    }
    return { ok: true, fitRes: fitRes };
  }

  function candidateRecordFromCls(samples, cls, quality, source) {
    var keyParts = [];
    for (var k = 0; k < 9; k++) {
      if (!cls.colors[k]) return null;
      keyParts.push(cls.colors[k]);
    }
    var fitInfo = candidateFitOk(samples, cls);
    return {
      key: keyParts.join(''),
      photoColors: cls.colors.slice(),
      confidences: cls.confidences.slice(),
      uncertain: cls.uncertain ? cls.uncertain.slice() : [false, false, false, false, false, false, false, false, false],
      centerOk: !!cls.centerOk,
      status: classificationStatus(cls),
      residual: quality.residual,
      fitResidual: quality.fitResidual,
      minConfidence: quality.minConfidence,
      fitOk: fitInfo.ok,
      source: source || null,
      gain: cls.gain ? cls.gain.slice() : [1, 1, 1]
    };
  }

  // Distinct fully-classified candidate grids collected from the coarse
  // lattice / white-balance candidates plus the refined winner and its local
  // neighbours.  Sorted by the same residual used for candidate ranking.
  function collectFaceCandidates(samples, evaluated, best, priorCtx) {
    var map = {};
    function add(cls, quality, source) {
      if (!cls) return;
      var rec = candidateRecordFromCls(samples, cls, quality, source);
      if (!rec) return;
      var prev = map[rec.key];
      if (!prev || rec.residual < prev.residual - 1e-9 ||
          (Math.abs(rec.residual - prev.residual) <= 1e-9 &&
           (quality.rank > prev.rank || (quality.rank === prev.rank && rec.minConfidence > prev.minConfidence)))) {
        rec.rank = quality.rank;
        map[rec.key] = rec;
      }
    }
    for (var i = 0; i < evaluated.length; i++) {
      var ev = evaluated[i];
      if (ev.cls) add(ev.cls, ev.quality, ev.source);
    }
    if (best && best.cls) {
      add(best.cls, best.quality, best.source);
      var baseLog = logGainNormalized(best.cls.gain);
      for (var ch = 0; ch < 3; ch++) {
        for (var si = 0; si < 2; si++) {
          var tlog = baseLog.slice();
          tlog[ch] += (si === 0 ? 1 : -1) * 0.11;
          var tg = gainFromLog(tlog);
          var tcls = classifyFace(samples, best.face, { whiteBalance: tg });
          add(tcls, scoreClassification(samples, tcls, 'general', priorCtx), best.source + '+neighbour');
        }
      }
    }
    var out = [];
    for (var k in map) if (Object.prototype.hasOwnProperty.call(map, k)) out.push(map[k]);
    out.sort(function (a, b) {
      if (a.residual !== b.residual) return a.residual - b.residual;
      if (a.fitResidual !== b.fitResidual) return a.fitResidual - b.fitResidual;
      return b.minConfidence - a.minConfidence;
    });
    for (var j = 0; j < out.length; j++) delete out[j].rank;
    if (out.length > CUBE_CANDIDATE_MAX) out = out.slice(0, CUBE_CANDIDATE_MAX);
    return out;
  }

  function classifyFaceBest(samples, faceName, opts) {
    opts = opts || {};
    var profile = opts.calibrationProfile || 'general';
    var priorCtx = profile === 'legacy' ? null : calibrationPriorContext(samples, opts);
    var cands = calibrationCandidates(samples, opts);
    var best = null;
    var evaluated = [];
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      var cls = classifyFace(samples, faceName, c.gain ? { whiteBalance: c.gain } : {});
      var q = scoreClassification(samples, cls, profile, priorCtx);
      evaluated.push({ source: c.source, colors: cls.colors.slice(), quality: q, cls: opts.collectCandidates ? cls : null });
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
    if (profile !== 'legacy' && opts.refine !== false) {
      best = refineCalibration(samples, faceName, best, profile, priorCtx);
    }
    // Session white-balance guard (see CALIB_WB_LOCK_FIT_MAX above).
    if (profile !== 'legacy' && opts.whiteBalance && opts.whiteBalance.length === 3 && best) {
      var wbCls = classifyFace(samples, faceName, { whiteBalance: opts.whiteBalance });
      var wbQ = scoreClassification(samples, wbCls, profile, priorCtx);
      var wbComplete = true, wbMinC = 1, wbList = normalizeSamples(samples), wbCellOk = true;
      for (var wgi = 0; wgi < 9; wgi++) {
        if (!wbCls.colors[wgi]) { wbComplete = false; continue; }
        var wcf = (wbCls.confidences && wbCls.confidences[wgi]) || 0;
        if (wcf < wbMinC) wbMinC = wcf;
        if (cellFitCost(wbList[wgi], wbCls.gain, wbCls.colors[wgi]) > CALIB_CELL_MAX) wbCellOk = false;
      }
      var wbIsBest = best.cls && best.cls.gain && sameGain3(best.cls.gain, opts.whiteBalance);
      var wbDiffers = false;
      if (best.cls && best.cls.colors) {
        for (var wdj = 0; wdj < 9; wdj++) if (best.cls.colors[wdj] !== wbCls.colors[wdj]) { wbDiffers = true; break; }
      }
      // Only a clean (auto-ok) white-balance classification is allowed to
      // override a different, marginally better-fitting candidate.
      if (wbDiffers && !wbIsBest && wbComplete && wbMinC >= CONF_MIN && wbCls.centerOk && wbQ.status === 'ok' && wbCellOk &&
          wbQ.fitResidual <= CALIB_WB_LOCK_FIT_MAX &&
          wbQ.fitResidual - best.quality.fitResidual <= CALIB_WB_LOCK_MARGIN) {
        best = {
          face: faceName || null, source: 'whiteBalance',
          whiteBalance: opts.whiteBalance.slice(), cls: wbCls, quality: wbQ
        };
      }
    }
    if (opts.collectCandidates && best && best.cls && profile !== 'legacy') {
      evaluated.push({ source: best.source, colors: best.cls.colors.slice(), quality: best.quality, cls: best.cls });
    }
    // How close is the best calibration to an alternative calibration that
    // would produce a different 9-cell colour grid?  A small margin means the
    // photo is explained almost equally well by two calibrations that
    // disagree on stickers; the safety gate can refuse to auto-accept.
    if (profile !== 'legacy' && best && best.cls) {
      var alt = null;
      for (var ei = 0; ei < evaluated.length; ei++) {
        var ev = evaluated[ei];
        var same = true;
        for (var ci2 = 0; ci2 < 9; ci2++) {
          if (ev.colors[ci2] !== best.cls.colors[ci2]) { same = false; break; }
        }
        if (same) continue;
        if (!alt || betterClassification(ev.quality, alt.quality)) alt = ev;
      }
      if (alt) {
        best.margin = best.quality.residual - alt.quality.residual;
        best.altColors = alt.colors;
        best.altResidual = alt.quality.residual;
        var confusable = false;
        for (var ca = 0; ca < 9; ca++) {
          if (best.cls.colors[ca] !== alt.colors[ca] && confusableWarmPair(best.cls.colors[ca], alt.colors[ca])) {
            confusable = true;
            break;
          }
        }
        best.altConfusable = confusable;
      } else {
        best.margin = Infinity;
      }
    }
    if (profile !== 'legacy') applyCalibrationSafety(samples, best, opts);
    if (opts.collectCandidates && best && profile !== 'legacy') {
      best.candidates = collectFaceCandidates(samples, evaluated, best, priorCtx);
      if (best.cls) best.cls.candidates = best.candidates;
    }
    return best;
  }

  // Detect the face identity from the centre by trying all six hypotheses with
  // the same candidate search.  Only hypotheses whose centre truly classifies
  // as that face are eligible, so an unreadable centre still yields null
  // instead of a guess.  Refinement/safety runs once on the winning face.
  function detectFaceBest(samples, opts) {
    opts = opts || {};
    var profile = opts.calibrationProfile || 'general';
    // With a session white balance (measured from the white U-face centre of
    // the same capture session), identify the face from the centre sticker
    // under that balance first: this stops the per-face gain search from
    // pushing an orange centre into the red band (or similar) and calling a
    // face by its neighbour's name.  Falls back to the six-hypothesis screen
    // when the centre is unreadable / low confidence under the session WB.
    if (profile !== 'legacy' && opts.refine !== false &&
        opts.whiteBalance && opts.whiteBalance.length === 3) {
      var wbScreenCls = classifyFace(samples, null, { whiteBalance: opts.whiteBalance });
      var wbCenter = wbScreenCls ? wbScreenCls.colors[4] : null;
      var wbCenterConf = (wbScreenCls && wbScreenCls.confidences) ? wbScreenCls.confidences[4] : 0;
      var wbCenterUnc = !!(wbScreenCls && wbScreenCls.uncertain && wbScreenCls.uncertain[4]);
      if (wbCenter && COLORS.indexOf(wbCenter) >= 0 && wbCenterConf >= CONF_MIN && !wbCenterUnc) {
        var wbPick = classifyFaceBest(samples, wbCenter, opts);
        if (wbPick && wbPick.cls && wbPick.cls.centerOk) return wbPick;
      }
    }
    // Centre-sticker anchor screen (no session white balance yet): the face
    // identity is a physical property of the centre sticker.  Before the free
    // per-face gain search may choose the identity, classify the centre under
    // physical anchors: a brightness-only (hue-preserving) neutral gain and,
    // when the photo actually contains a neutral bright sticker (low
    // saturation), the white-patch gain measured from it.  A strongly
    // chromatic gain from the lattice can turn an orange centre into red (or
    // red into orange) while fitting the saturated palette marginally better;
    // trusting the centre under a physical anchor stops that drift.  When
    // neither anchor yields a confident centre the six-hypothesis residual
    // screen below decides as before.
    if (profile !== 'legacy' && opts.refine !== false &&
        !(opts.whiteBalance && opts.whiteBalance.length === 3)) {
      function anchorCentre(gainOpts) {
        var aCls = classifyFace(samples, null, gainOpts);
        var aCol = aCls ? aCls.colors[4] : null;
        var aConf = (aCls && aCls.confidences) ? aCls.confidences[4] : 0;
        var aUnc = !!(aCls && aCls.uncertain && aCls.uncertain[4]);
        if (!aCol || COLORS.indexOf(aCol) < 0 || aConf < CONF_MIN || aUnc) return null;
        return aCol;
      }
      var anchorCol = null;
      var wpGain = whitePatchGain(samples);
      if (wpGain) {
        // Only trust the bright patch as a white reference when it is
        // actually close to neutral; on faces without a white sticker the
        // brightest cell can be a bright yellow/green sticker, and using it
        // would inject a strong false cast.
        var wpList = normalizeSamples(samples);
        var wpBest = null, wpMin = -1;
        for (var wpi = 0; wpi < 9; wpi++) {
          var wps = wpList[wpi];
          if (!wps || wps.n === 0) continue;
          var wpm = Math.min(wps.r, wps.g, wps.b);
          if (wpm > wpMin) { wpMin = wpm; wpBest = wps; }
        }
        var wpSat = wpBest ? rgbToHsv(wpBest.r, wpBest.g, wpBest.b).s : 1;
        if (wpBest && wpMin >= 35 && wpSat <= 0.30) anchorCol = anchorCentre({ whiteBalance: wpGain });
      }
      if (!anchorCol) anchorCol = anchorCentre({});
      if (anchorCol) {
        var anchorBest = classifyFaceBest(samples, anchorCol, opts);
        if (anchorBest && anchorBest.cls && anchorBest.cls.centerOk) return anchorBest;
      }
    }
    var screenOpts = {};
    for (var k in opts) {
      if (Object.prototype.hasOwnProperty.call(opts, k)) screenOpts[k] = opts[k];
    }
    screenOpts.refine = false;
    screenOpts.collectCandidates = false;
    screenOpts.calibrationProfile = profile;
    // Face identity screening uses the same candidate set plus the
    // illumination-anchor prior; the winning face is then recalibrated with
    // the full lattice + refinement + fit safety gate.
    var best = null;
    for (var f = 0; f < COLORS.length; f++) {
      var pick = classifyFaceBest(samples, COLORS[f], screenOpts);
      if (!pick || !pick.cls.centerOk) continue;
      if (!best || betterClassification(pick.quality, best.quality)) best = pick;
    }
    if (!best) return null;
    var resolved = best;
    if (profile !== 'legacy' && opts.refine !== false) {
      var full = classifyFaceBest(samples, best.face, opts);
      if (full) resolved = full;
    } else if (profile !== 'legacy') {
      applyCalibrationSafety(samples, resolved);
    }
    var detFit = resolved.quality ? (resolved.quality.fitResidual != null ? resolved.quality.fitResidual : resolved.quality.residual) : 0;
    if (profile !== 'legacy' && resolved.quality && detFit > CALIB_DETECT_MAX) {
      return null;
    }
    return resolved;
  }

  // ---------------------------------------------------------------------
  // Cube-level ambiguity resolution (Issue #4 residual follow-up)
  // ---------------------------------------------------------------------
  // candidatesByFace: { U/D/F/B/L/R: [candidate, ...] }.  Each candidate is
  // the model-order shape produced by scanFrame({collectCandidates:true})
  // (colors / photoColors / confidences / uncertain / status / residual /
  // fitOk ...).  Enumerates one candidate per face with colour-count pruning
  // (each colour at most 9) and checks full Cubie legality with assembleCube.
  // Returns {ok:true, faces:{...}, faceletString, state, model, legalCount,
  // margin, score} only when the best legal combination is unique or beats
  // the next distinct legal combination by >= margin; otherwise ok:false.
  function resolveCubeCandidates(candidatesByFace, opts) {
    opts = opts || {};
    var marginNeed = opts.margin == null ? CUBE_RESOLVE_MARGIN : opts.margin;
    var nodeMax = opts.nodeMax == null ? CUBE_RESOLVE_NODE_MAX : opts.nodeMax;
    if (!candidatesByFace) return { ok: false, reason: 'missing', legalCount: 0 };
    var lists = {};
    var f, i;
    for (i = 0; i < FACE_ORDER.length; i++) {
      f = FACE_ORDER[i];
      var arr = candidatesByFace[f];
      if (arr && !Array.isArray(arr) && arr.candidates) arr = arr.candidates;
      if (!Array.isArray(arr) || !arr.length) return { ok: false, reason: 'missing-face', face: f, legalCount: 0 };
      var clean = [], seen = {};
      for (var ai = 0; ai < arr.length; ai++) {
        var cd = arr[ai];
        if (!cd || !cd.colors || cd.colors.length !== 9) continue;
        var okColors = true, keyParts = [];
        for (var ci = 0; ci < 9; ci++) {
          if (COLORS.indexOf(cd.colors[ci]) < 0) { okColors = false; break; }
          keyParts.push(cd.colors[ci]);
        }
        if (!okColors) continue;
        var key = keyParts.join('');
        if (seen[key]) continue;
        seen[key] = 1;
        clean.push(cd);
      }
      if (!clean.length) return { ok: false, reason: 'no-candidates', face: f, legalCount: 0 };
      clean.sort(function (a, b) {
        var sa = typeof a.residual === 'number' ? a.residual : (typeof a.score === 'number' ? a.score : 0);
        var sb = typeof b.residual === 'number' ? b.residual : (typeof b.score === 'number' ? b.score : 0);
        return sa - sb;
      });
      lists[f] = clean;
    }
    var counts = {};
    for (i = 0; i < COLORS.length; i++) counts[COLORS[i]] = 0;
    var chosen = new Array(6);
    var legal = [];
    var nodes = 0;
    function recordSolution(score) {
      var modelFaces = {};
      for (var q = 0; q < FACE_ORDER.length; q++) modelFaces[FACE_ORDER[q]] = chosen[q].colors.slice();
      var out = assembleCube(modelFaces);
      if (!out.ok) return;
      var rec = {
        score: score, faces: modelFaces, chosen: chosen.slice(),
        faceletString: out.faceletString, state: out.state, model: out.model
      };
      for (var j = 0; j < legal.length; j++) {
        if (legal[j].faceletString === rec.faceletString) {
          if (score < legal[j].score) legal[j] = rec;
          legal.sort(function (a, b) { return a.score - b.score; });
          return;
        }
      }
      legal.push(rec);
      legal.sort(function (a, b) { return a.score - b.score; });
      if (legal.length > 3) legal.length = 3;
    }
    function dfs(faceIdx, score) {
      if (nodes > nodeMax) return;
      nodes++;
      if (legal.length >= 2 && score > legal[1].score) return;
      if (faceIdx === 6) {
        for (var c0 = 0; c0 < COLORS.length; c0++) if (counts[COLORS[c0]] !== 9) return;
        recordSolution(score);
        return;
      }
      var list = lists[FACE_ORDER[faceIdx]];
      for (var k = 0; k < list.length; k++) {
        var cand = list[k];
        var ok = true, inc = 0;
        for (var q2 = 0; q2 < 9; q2++) {
          var col = cand.colors[q2];
          if (counts[col] >= 9) { ok = false; break; }
          counts[col]++; inc++;
        }
        if (ok) {
          chosen[faceIdx] = cand;
          var cScore = typeof cand.residual === 'number' ? cand.residual : (typeof cand.score === 'number' ? cand.score : 0);
          dfs(faceIdx + 1, score + cScore);
        }
        for (var q3 = 0; q3 < inc; q3++) counts[cand.colors[q3]]--;
      }
    }
    dfs(0, 0);
    if (!legal.length) return { ok: false, reason: 'no-legal', legalCount: 0, nodes: nodes };
    var best = legal[0];
    var margin = legal.length > 1 ? legal[1].score - best.score : Infinity;
    if (legal.length > 1 && margin < marginNeed) {
      return { ok: false, reason: 'ambiguous', legalCount: legal.length, margin: margin, score: best.score, nodes: nodes };
    }
    var facesOut = {};
    for (i = 0; i < FACE_ORDER.length; i++) {
      f = FACE_ORDER[i];
      var cand2 = best.chosen[i];
      var fitOk = cand2.fitOk !== false;
      var centerOk = cand2.centerOk !== false;
      var st = (!centerOk) ? 'fail' : ((cand2.status === 'ok' && fitOk) ? 'ok' : 'review');
      var confs = cand2.confidences ? cand2.confidences.slice() : [1, 1, 1, 1, 1, 1, 1, 1, 1];
      var unc = cand2.uncertain ? cand2.uncertain.slice() : [false, false, false, false, false, false, false, false, false];
      if (st !== 'ok' && !fitOk) for (var ui = 0; ui < 9; ui++) unc[ui] = true;
      if (st === 'ok') unc = [false, false, false, false, false, false, false, false, false];
      var low = [];
      for (var li = 0; li < 9; li++) if (unc[li] || confs[li] < CONF_MIN) low.push(li);
      if (st === 'review' && !low.length) {
        for (var ll = 0; ll < 9; ll++) { unc[ll] = true; low.push(ll); }
      }
      var warn = ['整魔方颜色约束已从候选校准中确定本面颜色（6 色各 9 格 + Cubie 合法性；' +
        (legal.length === 1 ? '唯一合法组合' : '最优合法组合，与次优分差 ' + Math.round(margin * 1000) / 1000) + '）'];
      if (!fitOk) warn.push('候选校准拟合度不足（' + Math.round((cand2.fitResidual || 0) * 1000) / 1000 + '），本面仍需逐格确认');
      facesOut[f] = {
        colors: cand2.colors.slice(),
        photoColors: cand2.photoColors ? cand2.photoColors.slice() : cand2.colors.slice(),
        confidences: confs,
        uncertain: unc,
        centerOk: centerOk,
        centerFixed: !!cand2.centerFixed,
        blurred: false,
        status: st,
        ok: st === 'ok',
        needsConfirm: st === 'review',
        lowConfidence: low,
        warnings: warn,
        calibrationResolved: true,
        resolveScore: cand2.residual,
        resolveMargin: margin,
        resolveLegalCount: legal.length,
        source: cand2.source || null,
        gain: cand2.gain ? cand2.gain.slice() : null,
        fitResidual: cand2.fitResidual
      };
    }
    return {
      ok: true, legalCount: legal.length, margin: margin, score: best.score,
      faces: facesOut, faceletString: best.faceletString, state: best.state, model: best.model, nodes: nodes
    };
  }

  // ---------------------------------------------------------------------
  // Golden Reference: centre-anchored colour profiles (Issue #4 06:08Z)
  // ---------------------------------------------------------------------
  // P0/P1 (SHADOW MODE): the six centre stickers are known-label samples
  // (one per colour, identified by the face identity / centre detection).
  // From their CALIBRATED samples (after the existing white balance / gain
  // calibration; raw samples are kept for diagnostics) we build a labelled
  // prototype per colour - CIELAB, HSV, RGB, sample count, cell spread and a
  // 0..1 quality weight - and score every non-centre sticker against those
  // six prototypes.  This is an extra evidence channel recorded in parallel
  // with the existing HSV/Lab classifier: it does NOT alter white balance,
  // the classifier, the three-state gate or candidate resolution until a
  // real-photo holdout shows a gain without raising wrong auto-accepts.
  //
  // Regularisation: a single centre patch cannot give a reliable covariance,
  // so the distance uses diagonal floors (GOLDEN_LAB_SIGMA / HUE / SAT) that
  // widen when the centre sample quality is low (noisy / occluded / tiny).
  var GOLDEN_LAB_SIGMA = 9;
  var GOLDEN_HUE_SIGMA = 14;
  var GOLDEN_SAT_SIGMA = 0.20;
  var GOLDEN_TEMP = 1.0;
  var GOLDEN_SAMPLE_PIXELS = 40; // ~7x7 inner patch samples

  function goldenCentreSample(sample, gain) {
    if (!sample || !sample.n) return null;
    var adj = applyGain(sample, gain || [1, 1, 1]);
    var hsv = rgbToHsv(adj.r, adj.g, adj.b);
    var lab = rgbToLab(adj.r, adj.g, adj.b);
    var n = sample.n || 0;
    var spread = sample.spread || 0;
    var q = 0.5 * clamp(n / GOLDEN_SAMPLE_PIXELS, 0, 1) + 0.5 * clamp(1 - spread / 40, 0, 1);
    return {
      rgb: [adj.r, adj.g, adj.b],
      raw: [sample.r, sample.g, sample.b],
      lab: [Math.round(lab[0] * 100) / 100, Math.round(lab[1] * 100) / 100, Math.round(lab[2] * 100) / 100],
      hsv: [Math.round(hsv.h * 10) / 10, Math.round(hsv.s * 1000) / 1000, Math.round(hsv.v * 1000) / 1000],
      n: n,
      spread: spread,
      quality: Math.round(clamp(0.15 + 0.85 * q, 0.05, 1) * 1000) / 1000
    };
  }

  // centres: { U: { sample, gain }, ... } or [{ color, sample, gain }, ...]
  function goldenBuildProfile(centres) {
    var list = [];
    var i;
    if (centres && !Array.isArray(centres)) {
      for (var k in centres) {
        if (Object.prototype.hasOwnProperty.call(centres, k)) {
          list.push({ color: k, sample: centres[k] && centres[k].sample, gain: centres[k] && centres[k].gain });
        }
      }
    } else if (centres) {
      list = centres.slice();
    }
    var colours = {};
    var total = 0, weightSum = 0, minQ = 1;
    for (i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || COLORS.indexOf(c.color) < 0 || colours[c.color]) continue;
      var cs = goldenCentreSample(c.sample, c.gain);
      if (!cs) continue;
      colours[c.color] = cs;
      total++;
      weightSum += cs.quality;
      if (cs.quality < minQ) minQ = cs.quality;
    }
    if (total < 2) return null;
    return {
      colours: colours,
      count: total,
      quality: { mean: Math.round((weightSum / total) * 1000) / 1000, min: minQ },
      sigma: { lab: GOLDEN_LAB_SIGMA, hue: GOLDEN_HUE_SIGMA, sat: GOLDEN_SAT_SIGMA }
    };
  }

  // Score one calibrated sample against the golden prototypes.
  // Returns { top, second, confidence, margin, scores, ranked } or null.
  function goldenScoreSample(sample, gain, profile) {
    if (!profile || !profile.colours || !sample || !sample.n) return null;
    var cs = goldenCentreSample(sample, gain);
    if (!cs) return null;
    var names = [], ds = [];
    for (var i = 0; i < COLORS.length; i++) {
      var c = COLORS[i];
      var proto = profile.colours[c];
      if (!proto) continue;
      var dLab = deltaE76(cs.lab, proto.lab);
      var dHue = (cs.hsv[1] > 0.25 && proto.hsv[1] > 0.25) ? hueDistance(cs.hsv[0], proto.hsv[0]) : 0;
      var dSat = Math.abs(cs.hsv[1] - proto.hsv[1]);
      var dVal = Math.abs(cs.hsv[2] - proto.hsv[2]) * 0.5;
      var labSig = profile.sigma.lab * (2 - proto.quality);
      var d2 = Math.pow(dLab / labSig, 2) + Math.pow(dHue / profile.sigma.hue, 2) +
        Math.pow(dSat / profile.sigma.sat, 2) + Math.pow(dVal / profile.sigma.sat, 2);
      names.push(c); ds.push(d2);
    }
    if (ds.length < 2) return null;
    var best = Infinity;
    for (i = 0; i < ds.length; i++) if (ds[i] < best) best = ds[i];
    var ws = [], sum = 0;
    for (i = 0; i < ds.length; i++) {
      var w = Math.exp(-(ds[i] - best) / (2 * GOLDEN_TEMP));
      ws.push(w); sum += w;
    }
    var ranked = [];
    for (i = 0; i < names.length; i++) {
      ranked.push({ color: names[i], score: Math.round((ws[i] / sum) * 10000) / 10000, distance: Math.round(Math.sqrt(ds[i]) * 100) / 100 });
    }
    ranked.sort(function (a, b) { return b.score - a.score || a.color.localeCompare(b.color); });
    var scores = {};
    for (i = 0; i < ranked.length; i++) scores[ranked[i].color] = ranked[i].score;
    return {
      top: ranked[0].color,
      second: ranked[1].color,
      confidence: ranked[0].score,
      margin: Math.round((ranked[0].score - ranked[1].score) * 10000) / 10000,
      scores: scores,
      ranked: ranked
    };
  }

  // Shadow-mode helper over the six scanned faces: build the golden profile
  // from the six centres (labelled by the recognised / fixed centre colour)
  // and score every non-centre cell.  Pure diagnostics; nothing is modified.
  function goldenShadowScores(faceResults) {
    var centres = {};
    var i, k, f, res;
    for (i = 0; i < FACE_ORDER.length; i++) {
      f = FACE_ORDER[i];
      res = faceResults && faceResults[f];
      if (!res || !res.samples || !res.gain) continue;
      var label = res.centerColor || (res.colors ? res.colors[4] : null);
      if (!label || COLORS.indexOf(label) < 0 || centres[label]) continue;
      centres[label] = { sample: res.samples[4], gain: res.gain };
    }
    var profile = goldenBuildProfile(centres);
    if (!profile) return { profile: null, faces: null };
    var faces = {};
    for (i = 0; i < FACE_ORDER.length; i++) {
      f = FACE_ORDER[i];
      res = faceResults[f];
      if (!res || !res.samples || !res.gain) { faces[f] = null; continue; }
      var cells = new Array(9);
      for (k = 0; k < 9; k++) {
        cells[k] = (k === 4) ? null : goldenScoreSample(res.samples[k], res.gain, profile);
      }
      faces[f] = cells;
    }
    return { profile: profile, faces: faces };
  }

  // ---------------------------------------------------------------------
  // Single-face orientation inference (Issue #4 follow-up B)
  // ---------------------------------------------------------------------
  // Five faces are fixed and one face is tried in all four in-plane
  // rotations (0/90/180/270 degrees clockwise).  Every candidate is run
  // through the full assembleCube legality gate (colour counts, centres,
  // corner/edge identity + uniqueness, twist/flip sums, parity and Cubie
  // rebuild readback).  Exactly one legal candidate -> selected; zero ->
  // none; two or more -> ambiguous (never pick one arbitrarily: a legal
  // candidate is not necessarily the uniquely correct orientation).
  function resolveFaceRotation(faces, face, opts) {
    opts = opts || {};
    if (COLORS.indexOf(face) < 0) {
      return { ok: false, face: face, status: 'invalid', candidates: [], legal: [], selected: null, errors: ['无效的面：' + face] };
    }
    var base = {};
    for (var i = 0; i < FACE_ORDER.length; i++) {
      var f = FACE_ORDER[i];
      var arr = flattenFace(faces && faces[f]);
      if (!arr || arr.length !== 9) {
        return { ok: false, face: face, status: 'incomplete', candidates: [], legal: [], selected: null, errors: ['六面未齐或 ' + f + ' 面格数不是 9'] };
      }
      base[f] = arr.slice();
    }
    var candidates = [], legal = [];
    for (var turns = 0; turns < 4; turns++) {
      var candFaces = {};
      for (var fi = 0; fi < FACE_ORDER.length; fi++) {
        var ff = FACE_ORDER[fi];
        candFaces[ff] = ff === face ? (turns === 0 ? base[ff].slice() : rotateGrid(base[ff], turns)) : base[ff].slice();
      }
      var out = assembleCube(candFaces);
      var rec = { turns: turns, degrees: turns * 90, ok: !!out.ok, errors: out.ok ? [] : out.errors.slice(0, 4) };
      if (out.ok) {
        rec.faces = out.faces;
        rec.faceletString = out.faceletString;
        rec.state = out.state;
        rec.model = out.model;
        legal.push(rec);
      }
      candidates.push(rec);
    }
    var status = legal.length === 1 ? 'unique' : (legal.length === 0 ? 'none' : 'ambiguous');
    var legalSummary = [];
    for (var li = 0; li < legal.length; li++) legalSummary.push({ turns: legal[li].turns, degrees: legal[li].degrees, faceletString: legal[li].faceletString });
    return {
      ok: status === 'unique',
      face: face,
      status: status,
      candidates: candidates,
      legal: legalSummary,
      selected: status === 'unique' ? legal[0] : null,
      errors: status === 'none'
        ? ['0°/90°/180°/270° 四种面内旋转均无法构成合法魔方']
        : (status === 'ambiguous' ? ['0°/90°/180°/270° 中有 ' + legal.length + ' 种旋转都合法，无法唯一确定方向'] : [])
    };
  }

  // ---------------------------------------------------------------------
  // Six-face joint orientation inference (Issue #4 P0/P1/P2)
  // ---------------------------------------------------------------------
  // Each face grid may have been scanned in any of four in-plane rotations
  // (0/90/180/270 degrees clockwise).  resolveCubeOrientation() enumerates
  // the orientation combinations over a set of "unknown" faces (default:
  // all six -> at most 4^6 = 4096) with edge/corner topology pruning, and
  // runs every surviving combination through the same full assembleCube
  // legality gate (colour counts, centres, piece identity + uniqueness,
  // twist/flip sums, parity and Cubie rebuild readback).
  //
  // Decision contract (fail closed):
  //   * exactly one distinct legal cube state -> 'unique' (selected)
  //   * zero legal states                     -> 'none'
  //   * two or more distinct legal states     -> 'ambiguous' (never pick one)
  //   * budget (maxCombos / maxNodes) hit before the search finished
  //                                            -> 'incomplete' (never claim unique)
  //   * missing / malformed face grids        -> 'incomplete'
  // Turn combinations that rebuild the same 54-facelet state (uniform or
  // symmetric faces) count as ONE state; the representative with the fewest
  // turns (DFS order 0,1,2,3) is kept.
  //
  // Orientation inference is orthogonal to colour calibration: it can only
  // relabel the nine stickers within each face.  A misclassified sticker
  // colour cannot be repaired by rotating faces and ends up 'none' /
  // 'ambiguous' rather than a legal-but-wrong orientation.
  function resolveCubeOrientation(faces, opts) {
    opts = opts || {};
    var i, k, f;
    var base = {};
    for (i = 0; i < FACE_ORDER.length; i++) {
      f = FACE_ORDER[i];
      var arr = flattenFace(faces && faces[f]);
      if (!arr || arr.length !== 9) {
        return {
          ok: false, status: 'incomplete', selected: null, legal: [], legalCount: 0,
          distinctStates: 0, searchedCombos: 0, totalCombos: 0, nodes: 0, complete: false,
          unknownFaces: [], maxCombos: 0, maxNodes: 0,
          errors: ['六面未齐或 ' + f + ' 面格数不是 9，无法推断面内方向']
        };
      }
      base[f] = arr.slice();
    }
    // Which faces may be rotated?  Default: all six (4^6 = 4096 combos).
    var unknown = [];
    var allowed = (opts.unknownFaces && opts.unknownFaces.length) ? opts.unknownFaces : FACE_ORDER;
    for (i = 0; i < allowed.length; i++) {
      if (FACE_ORDER.indexOf(allowed[i]) >= 0 && unknown.indexOf(allowed[i]) < 0) unknown.push(allowed[i]);
    }
    if (!unknown.length) unknown = FACE_ORDER.slice();
    var unknownSet = {};
    for (i = 0; i < unknown.length; i++) unknownSet[unknown[i]] = true;
    var fixedTurns = {};
    for (i = 0; i < FACE_ORDER.length; i++) {
      f = FACE_ORDER[i];
      var ft = (opts.fixedTurns && opts.fixedTurns[f] != null) ? Number(opts.fixedTurns[f]) : 0;
      if (!isFinite(ft) || ft % 1 !== 0) ft = 0;
      fixedTurns[f] = ((ft % 4) + 4) % 4;
    }
    var maxCombos = (opts.maxCombos != null) ? Number(opts.maxCombos) : 4096;
    if (!isFinite(maxCombos) || maxCombos < 1) maxCombos = 4096;
    var maxNodes = (opts.maxNodes != null) ? Number(opts.maxNodes) : 200000;
    if (!isFinite(maxNodes) || maxNodes < 1) maxNodes = 200000;
    var maxLegal = (opts.maxLegal != null) ? Number(opts.maxLegal) : 16;
    if (!isFinite(maxLegal) || maxLegal < 1) maxLegal = 16;

    // Rotation-invariant pre-checks: centres stay in the centre cell and the
    // global colour histogram does not change under in-plane rotations.
    var centreErr = [];
    for (i = 0; i < FACE_ORDER.length; i++) {
      f = FACE_ORDER[i];
      if (base[f][4] !== f) centreErr.push('中心块颜色与面不符：' + f + ' 面中心为 ' + base[f][4] + '，应为 ' + f);
    }
    var counts = {};
    for (i = 0; i < COLORS.length; i++) counts[COLORS[i]] = 0;
    var badCells = 0;
    for (i = 0; i < FACE_ORDER.length; i++) {
      for (k = 0; k < 9; k++) {
        var c = base[FACE_ORDER[i]][k];
        if (counts.hasOwnProperty(c)) counts[c]++;
        else badCells++;
      }
    }
    var countErr = [];
    if (badCells) countErr.push('有 ' + badCells + ' 格颜色未识别或非法');
    for (i = 0; i < COLORS.length; i++) {
      if (counts[COLORS[i]] !== 9) countErr.push('颜色 ' + COLORS[i] + ' 出现 ' + counts[COLORS[i]] + ' 次（应为 9 次）');
    }
    if (centreErr.length || countErr.length) {
      return {
        ok: false, status: 'none', selected: null, legal: [], legalCount: 0,
        distinctStates: 0, searchedCombos: 0, totalCombos: 0, nodes: 0, complete: true,
        unknownFaces: unknown.slice(), maxCombos: maxCombos, maxNodes: maxNodes,
        errors: centreErr.concat(countErr),
        reason: centreErr.length ? 'centre' : 'colour-count'
      };
    }

    var rot = {};
    for (i = 0; i < FACE_ORDER.length; i++) {
      f = FACE_ORDER[i];
      rot[f] = [
        base[f].slice(),
        rotateGrid(base[f], 1),
        rotateGrid(base[f], 2),
        rotateGrid(base[f], 3)
      ];
    }
    var FACE_INDEX = {};
    for (i = 0; i < FACE_ORDER.length; i++) FACE_INDEX[FACE_ORDER[i]] = i;

    // Topology pruning: a piece (edge / corner) can only be evaluated once
    // all faces it touches have been assigned.  A piece whose colour set is
    // not one of the 12 edges / 8 corners - or that repeats a piece already
    // placed - prunes the whole subtree.
    var readyAt = [];
    for (i = 0; i <= FACE_ORDER.length; i++) readyAt.push([]);
    for (i = 0; i < EDGES.length; i++) {
      var ed = EDGES[i];
      var edmax = 0;
      for (k = 0; k < ed.faces.length; k++) edmax = Math.max(edmax, FACE_INDEX[ed.faces[k]]);
      readyAt[edmax].push({ kind: 'edge', name: ed.name, faces: ed.faces, rcs: ed.rc, home: EDGE_HOME });
    }
    for (i = 0; i < CORNERS.length; i++) {
      var cn = CORNERS[i];
      var cnmax = 0;
      for (k = 0; k < cn.faces.length; k++) cnmax = Math.max(cnmax, FACE_INDEX[cn.faces[k]]);
      readyAt[cnmax].push({ kind: 'corner', name: cn.name, faces: cn.faces, rcs: cn.rc, home: CORNER_HOME });
    }

    var totalCombos = 1;
    for (i = 0; i < FACE_ORDER.length; i++) if (unknownSet[FACE_ORDER[i]]) totalCombos *= 4;

    var nodes = 0, searchedCombos = 0, complete = true;
    var seenEdges = {}, seenCorners = {};
    var distinct = {}, distinctCount = 0, legalCount = 0, legalList = [];
    var curTurns = [0, 0, 0, 0, 0, 0];
    var curGrids = [null, null, null, null, null, null];

    function checkReady(depth, addedE, addedC) {
      var rp = readyAt[depth];
      for (var pi = 0; pi < rp.length; pi++) {
        var pc = rp[pi];
        var cols = [];
        for (var ci = 0; ci < pc.faces.length; ci++) {
          var fi2 = FACE_INDEX[pc.faces[ci]];
          var grid = curGrids[fi2];
          cols.push(grid[pc.rcs[ci][0] * 3 + pc.rcs[ci][1]]);
        }
        cols.sort();
        var key = cols.join('');
        if (pc.home[key] === undefined) return false;
        if (pc.kind === 'edge') {
          if (seenEdges[key]) return false;
          seenEdges[key] = true; addedE.push(key);
        } else {
          if (seenCorners[key]) return false;
          seenCorners[key] = true; addedC.push(key);
        }
      }
      return true;
    }

    function dfs(depth) {
      if (!complete) return;
      if (depth === FACE_ORDER.length) {
        if (searchedCombos >= maxCombos) { complete = false; return; }
        searchedCombos++;
        var cand = {};
        var q;
        for (q = 0; q < FACE_ORDER.length; q++) cand[FACE_ORDER[q]] = curGrids[q];
        var out = assembleCube(cand);
        if (out.ok) {
          legalCount++;
          if (!distinct[out.faceletString]) {
            var rec = {
              turns: {}, degrees: {},
              faces: out.faces, faceletString: out.faceletString,
              state: out.state, model: out.model
            };
            var nonzero = 0;
            for (q = 0; q < FACE_ORDER.length; q++) {
              var t = curTurns[q];
              rec.turns[FACE_ORDER[q]] = t;
              rec.degrees[FACE_ORDER[q]] = t * 90;
              if (t) nonzero++;
            }
            rec.rotatedFaceCount = nonzero;
            distinct[out.faceletString] = rec;
            distinctCount++;
            if (legalList.length < maxLegal) {
              legalList.push({
                turns: rec.turns, degrees: rec.degrees,
                faceletString: rec.faceletString, rotatedFaceCount: nonzero
              });
            }
          }
        }
        return;
      }
      nodes++;
      if (nodes > maxNodes) { complete = false; return; }
      var ff = FACE_ORDER[depth];
      var tlist = unknownSet[ff] ? [0, 1, 2, 3] : [fixedTurns[ff]];
      for (var ti = 0; ti < tlist.length; ti++) {
        var t2 = tlist[ti];
        curTurns[depth] = t2;
        curGrids[depth] = rot[ff][t2];
        var addedE = [], addedC = [];
        var okd = checkReady(depth, addedE, addedC);
        if (okd) dfs(depth + 1);
        for (var ei = 0; ei < addedE.length; ei++) delete seenEdges[addedE[ei]];
        for (var ci2 = 0; ci2 < addedC.length; ci2++) delete seenCorners[addedC[ci2]];
        if (!complete) break;
      }
    }
    dfs(0);

    var status;
    var errors = [];
    if (!complete) {
      status = 'incomplete';
      errors.push('方向联合推断未完成（达到搜索资源上限：nodes=' + nodes + '/' + maxNodes +
        '，combos=' + searchedCombos + '/' + maxCombos + '），无法证明唯一合法解，已拒绝载入。');
    } else if (distinctCount === 1) {
      status = 'unique';
    } else if (distinctCount === 0) {
      status = 'none';
      errors.push('0°/90°/180°/270° 面内方向联合搜索（' + searchedCombos + ' 个组合）没有任何合法魔方：请检查颜色录入、面身份或重拍。');
    } else {
      status = 'ambiguous';
      errors.push('方向联合推断存在歧义：' + distinctCount + ' 个不同的合法魔方状态（共 ' + legalCount +
        ' 个合法旋转组合），无法唯一确定六面面内方向（合法 ≠ 唯一正确），系统不会任选其一。');
    }
    var selected = null;
    if (status === 'unique') {
      for (var key2 in distinct) {
        if (Object.prototype.hasOwnProperty.call(distinct, key2)) { selected = distinct[key2]; break; }
      }
      if (selected) {
        selected.ok = true;
        selected.autoRotated = selected.rotatedFaceCount > 0;
        selected.rotatedFaces = [];
        for (i = 0; i < FACE_ORDER.length; i++) {
          if (selected.turns[FACE_ORDER[i]]) selected.rotatedFaces.push(FACE_ORDER[i]);
        }
      }
    }
    return {
      ok: status === 'unique',
      status: status,
      unknownFaces: unknown.slice(),
      totalCombos: totalCombos,
      searchedCombos: searchedCombos,
      nodes: nodes,
      complete: complete,
      maxCombos: maxCombos,
      maxNodes: maxNodes,
      legalCount: legalCount,
      distinctStates: distinctCount,
      legal: legalList,
      selected: selected,
      errors: errors
    };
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
  // Per-cell statistics over a list of [r,g,b,luma] pixel samples.
  function pixelStats(pix) {
    var n = pix.length;
    if (!n) return { r: 0, g: 0, b: 0, n: 0, spread: 0 };
    var sr = 0, sg = 0, sb = 0, srr = 0, sgg = 0, sbb = 0;
    for (var i = 0; i < n; i++) {
      var p = pix[i];
      sr += p[0]; sg += p[1]; sb += p[2];
      srr += p[0] * p[0]; sgg += p[1] * p[1]; sbb += p[2] * p[2];
    }
    var mr = sr / n, mg = sg / n, mb = sb / n;
    var vr = Math.max(0, srr / n - mr * mr);
    var vg = Math.max(0, sgg / n - mg * mg);
    var vb = Math.max(0, sbb / n - mb * mb);
    return {
      r: Math.round(mr), g: Math.round(mg), b: Math.round(mb), n: n,
      spread: Math.round(Math.sqrt(Math.max(vr, vg, vb)))
    };
  }
  function avgMinChannel(pix) {
    if (!pix.length) return 0;
    var s = 0;
    for (var i = 0; i < pix.length; i++) {
      var p = pix[i];
      s += Math.min(p[0], Math.min(p[1], p[2]));
    }
    return s / pix.length;
  }

  // Robust per-cell sample: specular gloss (a bright additive highlight) is
  // whitening — it raises the minimum channel and luma together, and creates
  // a bright tail inside an otherwise uniform sticker cell.  For such a cell
  // the mean is pulled toward pale white and its spread can exceed the
  // mixed-cell gate (dropping the centre of a strong-glare frame).  When the
  // cell has a high spread AND the bright tail is measurably whiter (higher
  // minimum channel) than the darker 72%, the estimate is taken from the
  // darker 72% only.  Uniform cells, ordinary lighting gradients and
  // non-whitening occluders keep the plain mean; a strong coloured occluder
  // therefore still trips the spread gate instead of being trimmed away.
  var HIGHLIGHT_SPREAD_MIN = 24;
  var HIGHLIGHT_KEEP = 0.72;
  var HIGHLIGHT_MIN_DELTA = 22;
  function sampleFaceQuad(rgba, width, height, quad) {
    var out = [];
    var GRID = 7;
    for (var i = 0; i < 3; i++) {
      for (var j = 0; j < 3; j++) {
        var u0 = (j + 0.28) / 3, u1 = (j + 0.72) / 3;
        var v0 = (i + 0.28) / 3, v1 = (i + 0.72) / 3;
        var pix = [];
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
            pix.push([r, g, b, 0.299 * r + 0.587 * g + 0.114 * b]);
          }
        }
        if (!pix.length) { out.push({ r: 0, g: 0, b: 0, n: 0, spread: 0 }); continue; }
        var full = pixelStats(pix);
        if (full.spread >= HIGHLIGHT_SPREAD_MIN && pix.length >= 8) {
          var sorted = pix.slice().sort(function (a, b) { return a[3] - b[3]; });
          var keep = Math.max(3, Math.ceil(pix.length * HIGHLIGHT_KEEP));
          var dark = sorted.slice(0, keep);
          var bright = sorted.slice(keep);
          if (bright.length) {
            var dm = avgMinChannel(dark);
            var bm = avgMinChannel(bright);
            if (bm > dm + HIGHLIGHT_MIN_DELTA && bm > dm * 1.12 + 6) {
              var trimmed = pixelStats(dark);
              trimmed.n = full.n;
              out.push(trimmed);
              continue;
            }
          }
        }
        out.push(full);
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
  function detectFaceRectHull(rgba, width, height, opts) {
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
    // Adaptive foreground threshold from the border noise/lighting spread:
    // a dark low-light frame has a much smaller foreground/background colour
    // distance than a bright frame, so a fixed 56 would drop dark green/blue
    // stickers and shrink the detected hull to part of the face.  The 95th
    // percentile of border distances captures background gradient + sensor
    // noise; the threshold stays bounded in [24, 56].
    var borderDists = [];
    for (var bi = 0; bi < br.length; bi++) {
      var bdr = br[bi] - bgr, bdg = bg[bi] - bgg, bdb = bb[bi] - bgb;
      borderDists.push(Math.sqrt(bdr * bdr + bdg * bdg + bdb * bdb));
    }
    borderDists.sort(function (a, b) { return a - b; });
    var borderP95 = borderDists.length ? borderDists[Math.min(borderDists.length - 1, Math.floor(borderDists.length * 0.95))] : 0;
    var fgThreshold = clamp(2.2 * borderP95 + 10, 24, 56);
    var pts = [];
    for (var gy = 0; gy < gh; gy++) {
      for (var gx = 0; gx < gw; gx++) {
        var oo = ((gy * step) * width + (gx * step)) * 4;
        if (rgba[oo + 3] < 128) continue;
        var r = rgba[oo], g = rgba[oo + 1], b = rgba[oo + 2];
        var dr = r - bgr, dg = g - bgg, db = b - bgb;
        var dist = Math.sqrt(dr * dr + dg * dg + db * db);
        if (dist < fgThreshold || Math.max(r, g, b) < 24) continue;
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

  // Fallback detector for full-frame photos with a busy background / other
  // objects (e.g. a wooden desk and a mouse): the hull detector above can
  // fail or return a near-whole-frame rectangle when foreground pixels span
  // the scene.  A real cube face has a compact, roughly square dark plastic
  // frame with 3x3 bright/vivid stickers inside.  Find connected components
  // of dark pixels, keep square-ish components with plausible size/fill, and
  // verify that their 3x3 cell centres look like stickers (bright, saturated
  // or near-white, with at least two distinct hue/white bins).  Pure JS,
  // works on the down-sampled grid; this never replaces a plausible hull
  // detection (see detectFaceRect below).

  // Fallback #2 for busy photos where the cube's dark plastic frame touches
  // another dark object (e.g. a mouse right next to the cube): the dark
  // connected component merges with that object and the frame-based detector
  // above rejects it (non-square aspect).  A cube face is still a 3x3 lattice
  // of bright stickers ENCLOSED by dark plastic, so flood-fill the non-dark
  // area from the image border: any non-dark region that cannot be reached
  // from the border is a sticker cell (a hole in the dark mask).  Nine
  // similar-sized hole blobs forming a 3x3 lattice define the face quad; the
  // cell pitch comes from the lattice spacing so the quad aligns with the cell
  // boundaries (not just the sticker edges).  Purely geometric, no colour
  // assumptions beyond the same "sticker-like" check used above.
  function latticeFromHoleBlobs(blobs) {
    if (blobs.length < 9) return null;
    var maxCount = blobs[0].count;
    var cand = [];
    for (var i = 0; i < blobs.length; i++) {
      if (blobs[i].count < maxCount * 0.30) break;
      cand.push(blobs[i]);
    }
    if (cand.length < 9) return null;
    function verify(list) {
      var byY = list.slice().sort(function (a, b) { return a.cy - b.cy; });
      var gaps = [];
      for (var k = 0; k < byY.length - 1; k++) gaps.push({ i: k, g: byY[k + 1].cy - byY[k].cy });
      gaps.sort(function (a, b) { return b.g - a.g; });
      if (gaps.length < 2 || gaps[0].g <= 0 || gaps[1].g <= 0) return null;
      var cut = [Math.min(gaps[0].i, gaps[1].i), Math.max(gaps[0].i, gaps[1].i)].sort(function (a, b) { return a - b; });
      var rows = [byY.slice(0, cut[0] + 1), byY.slice(cut[0] + 1, cut[1] + 1), byY.slice(cut[1] + 1)];
      if (rows[0].length !== 3 || rows[1].length !== 3 || rows[2].length !== 3) return null;
      var cols = rows.map(function (r) { return r.slice().sort(function (a, b) { return a.cx - b.cx; }); });
      var colX = [], rowY = [];
      for (var c = 0; c < 3; c++) colX.push((cols[0][c].cx + cols[1][c].cx + cols[2][c].cx) / 3);
      for (var r2 = 0; r2 < 3; r2++) rowY.push((cols[r2][0].cy + cols[r2][1].cy + cols[r2][2].cy) / 3);
      var pitchX = (colX[2] - colX[0]) / 2, pitchY = (rowY[2] - rowY[0]) / 2;
      if (!(pitchX > 0) || !(pitchY > 0)) return null;
      var asp = Math.max(pitchX, pitchY) / Math.min(pitchX, pitchY);
      if (asp > 1.38) return null;
      for (var rr = 0; rr < 3; rr++) {
        for (var cc = 0; cc < 3; cc++) {
          if (Math.abs(cols[rr][cc].cx - colX[cc]) > pitchX * 0.32) return null;
          if (Math.abs(cols[rr][cc].cy - rowY[rr]) > pitchY * 0.32) return null;
        }
      }
      return { grid: cols, colX: colX, rowY: rowY, pitchX: pitchX, pitchY: pitchY, aspect: asp };
    }
    var top = verify(cand.slice(0, 9));
    if (top) return top;
    for (var a = 0; a < cand.length; a++) {
      var ac = cand[a].count;
      var sub = [];
      for (var b = 0; b < cand.length; b++) {
        if (cand[b].count >= ac * 0.55 && cand[b].count <= ac * 1.8) sub.push(cand[b]);
      }
      if (sub.length < 9) continue;
      sub.sort(function (x, y) { return Math.abs(y.count - ac) - Math.abs(x.count - ac); });
      var r = verify(sub.slice(0, 9));
      if (r) return r;
    }
    return null;
  }

  function detectStickerCellsByHoles(rgba, width, height, opts) {
    opts = opts || {};
    if (!rgba || width < 16 || height < 16) return null;
    var maxDim = opts.stickerMaxDim || 160;
    var step = Math.max(1, Math.floor(Math.max(width, height) / maxDim));
    var gw = Math.max(1, Math.floor(width / step));
    var gh = Math.max(1, Math.floor(height / step));
    var darkT = opts.darkThreshold || 65;
    var n = gw * gh;
    var dark = new Uint8Array(n);
    var gy, gx, dy, dx;
    for (gy = 0; gy < gh; gy++) {
      for (gx = 0; gx < gw; gx++) {
        var mnMax = 255;
        for (dy = 0; dy < step; dy++) {
          var py = Math.min(height - 1, gy * step + dy);
          for (dx = 0; dx < step; dx++) {
            var px = Math.min(width - 1, gx * step + dx);
            var o = (py * width + px) * 4;
            var m = Math.max(rgba[o], rgba[o + 1], rgba[o + 2]);
            if (m < mnMax) mnMax = m;
          }
        }
        if (mnMax < darkT) dark[gy * gw + gx] = 1;
      }
    }
    // 1-cell dilation closes thin anti-aliased gaps in the plastic grid.
    var dil = new Uint8Array(n);
    for (gy = 0; gy < gh; gy++) {
      for (gx = 0; gx < gw; gx++) {
        var i = gy * gw + gx;
        if (dark[i] || (gx > 0 && dark[i - 1]) || (gx < gw - 1 && dark[i + 1]) ||
            (gy > 0 && dark[i - gw]) || (gy < gh - 1 && dark[i + gw])) dil[i] = 1;
      }
    }
    dark = dil;
    // Flood-fill non-dark pixels from the image border.
    var outside = new Uint8Array(n);
    var stack = new Int32Array(n);
    var sp = 0;
    function push(idx) { if (idx >= 0 && idx < n && !dark[idx] && !outside[idx]) { outside[idx] = 1; stack[sp++] = idx; } }
    for (gx = 0; gx < gw; gx++) { push(gx); push((gh - 1) * gw + gx); }
    for (gy = 0; gy < gh; gy++) { push(gy * gw); push(gy * gw + gw - 1); }
    while (sp) {
      var q = stack[--sp];
      var qx = q % gw, qy = (q / gw) | 0;
      if (qx > 0) push(q - 1);
      if (qx < gw - 1) push(q + 1);
      if (qy > 0) push(q - gw);
      if (qy < gh - 1) push(q + gw);
    }
    // Connected components of enclosed non-dark regions (sticker holes).
    var seen = new Uint8Array(n);
    var blobs = [];
    for (var s = 0; s < n; s++) {
      if (dark[s] || outside[s] || seen[s]) continue;
      var sp2 = 0;
      stack[sp2++] = s; seen[s] = 1;
      var count = 0, x0 = gw, x1 = -1, y0 = gh, y1 = -1;
      while (sp2) {
        var t = stack[--sp2];
        var tx = t % gw, ty = (t / gw) | 0;
        count++;
        if (tx < x0) x0 = tx;
        if (tx > x1) x1 = tx;
        if (ty < y0) y0 = ty;
        if (ty > y1) y1 = ty;
        if (tx > 0 && !dark[t - 1] && !outside[t - 1] && !seen[t - 1]) { seen[t - 1] = 1; stack[sp2++] = t - 1; }
        if (tx < gw - 1 && !dark[t + 1] && !outside[t + 1] && !seen[t + 1]) { seen[t + 1] = 1; stack[sp2++] = t + 1; }
        if (ty > 0 && !dark[t - gw] && !outside[t - gw] && !seen[t - gw]) { seen[t - gw] = 1; stack[sp2++] = t - gw; }
        if (ty < gh - 1 && !dark[t + gw] && !outside[t + gw] && !seen[t + gw]) { seen[t + gw] = 1; stack[sp2++] = t + gw; }
      }
      if (count < 6) continue;
      var bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      var aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
      var fill = count / Math.max(1, bw * bh);
      if (aspect > 1.7 || fill < 0.45) continue;
      blobs.push({
        count: count, x0: x0, y0: y0, x1: x1, y1: y1,
        cx: (x0 + x1 + 1) / 2, cy: (y0 + y1 + 1) / 2, w: bw, h: bh
      });
    }
    blobs.sort(function (a, b) { return b.count - a.count; });
    var lat = latticeFromHoleBlobs(blobs);
    if (!lat) return null;
    var pitchXp = lat.pitchX * step, pitchYp = lat.pitchY * step;
    if (pitchXp < 4 || pitchYp < 4) return null;
    // Verify the 9 lattice cells look like stickers (same criterion as the
    // frame-based detector): bright + saturated or near-white, at least two
    // distinct hue/white bins.
    var okCount = 0, bins = {}, binCount = 0;
    for (var rr = 0; rr < 3; rr++) {
      for (var cc = 0; cc < 3; cc++) {
        var bl = lat.grid[rr][cc];
        var ccx = bl.cx * step + (step >> 1), ccy = bl.cy * step + (step >> 1);
        var ax0 = Math.max(0, Math.round(ccx - 0.16 * pitchXp)), ax1 = Math.min(width - 1, Math.round(ccx + 0.16 * pitchXp));
        var ay0 = Math.max(0, Math.round(ccy - 0.16 * pitchYp)), ay1 = Math.min(height - 1, Math.round(ccy + 0.16 * pitchYp));
        var sr = 0, sg = 0, sb = 0, cnt = 0;
        for (var yy = ay0; yy <= ay1; yy++) {
          for (var xx = ax0; xx <= ax1; xx++) {
            var oo = (yy * width + xx) * 4;
            sr += rgba[oo]; sg += rgba[oo + 1]; sb += rgba[oo + 2]; cnt++;
          }
        }
        if (!cnt) continue;
        var mr = sr / cnt, mg = sg / cnt, mb = sb / cnt;
        var mx = Math.max(mr, mg, mb), mn = Math.min(mr, mg, mb);
        var sat = mx > 0 ? (mx - mn) / mx : 0;
        if (!(mx >= 95 && (sat >= 0.24 || mn >= 105))) continue;
        okCount++;
        var bin;
        if (sat < 0.20) bin = 'W';
        else {
          var hv;
          if (mx === mr) hv = ((mg - mb) / Math.max(1e-6, mx - mn)) % 6;
          else if (mx === mg) hv = (mb - mr) / Math.max(1e-6, mx - mn) + 2;
          else hv = (mr - mg) / Math.max(1e-6, mx - mn) + 4;
          hv = ((hv * 60) + 360) % 360;
          bin = Math.floor(hv / 40);
        }
        if (!bins[bin]) { bins[bin] = 1; binCount++; }
      }
    }
    if (okCount < 7 || binCount < 2) return null;
    var cxPix = lat.colX[1] * step + (step >> 1), cyPix = lat.rowY[1] * step + (step >> 1);
    var hx = 1.5 * pitchXp, hy = 1.5 * pitchYp;
    var quad = [
      [cxPix - hx, cyPix - hy], [cxPix + hx, cyPix - hy],
      [cxPix + hx, cyPix + hy], [cxPix - hx, cyPix + hy]
    ];
    return {
      found: true,
      quad: quad,
      rect: bboxOfQuad(quad),
      coverage: 0.9,
      aspect: lat.aspect,
      angle: 0,
      source: 'sticker-holes',
      score: okCount * 10 + binCount,
      okCount: okCount,
      bins: binCount
    };
  }

  function detectStickerGridRect(rgba, width, height, opts) {
    opts = opts || {};
    if (!rgba || width < 16 || height < 16) return { found: false, quad: null, rect: null, reason: 'bad image' };
    var maxDim = opts.stickerMaxDim || 160;
    var step = Math.max(1, Math.floor(Math.max(width, height) / maxDim));
    var gw = Math.max(1, Math.floor(width / step));
    var gh = Math.max(1, Math.floor(height / step));
    var darkT = opts.darkThreshold || 65;
    var dark = new Uint8Array(gw * gh);
    for (var gy = 0; gy < gh; gy++) {
      for (var gx = 0; gx < gw; gx++) {
        var sx = Math.min(width - 1, gx * step + (step >> 1));
        var sy = Math.min(height - 1, gy * step + (step >> 1));
        var so = (sy * width + sx) * 4;
        var dmx = Math.max(rgba[so], rgba[so + 1], rgba[so + 2]);
        if (dmx < darkT) dark[gy * gw + gx] = 1;
      }
    }
    var seen = new Uint8Array(gw * gh);
    var stack = new Int32Array(gw * gh);
    var minCount = Math.max(16, Math.round(0.002 * gw * gh));
    var best = null;
    for (var start = 0; start < gw * gh; start++) {
      if (!dark[start] || seen[start]) continue;
      var sp = 0;
      stack[sp++] = start;
      seen[start] = 1;
      var count = 0, x0 = gw, x1 = -1, y0 = gh, y1 = -1;
      while (sp) {
        var idx = stack[--sp];
        var cy = (idx / gw) | 0, cx = idx % gw;
        count++;
        if (cx < x0) x0 = cx;
        if (cx > x1) x1 = cx;
        if (cy < y0) y0 = cy;
        if (cy > y1) y1 = cy;
        if (cx > 0 && dark[idx - 1] && !seen[idx - 1]) { seen[idx - 1] = 1; stack[sp++] = idx - 1; }
        if (cx < gw - 1 && dark[idx + 1] && !seen[idx + 1]) { seen[idx + 1] = 1; stack[sp++] = idx + 1; }
        if (cy > 0 && dark[idx - gw] && !seen[idx - gw]) { seen[idx - gw] = 1; stack[sp++] = idx - gw; }
        if (cy < gh - 1 && dark[idx + gw] && !seen[idx + gw]) { seen[idx + gw] = 1; stack[sp++] = idx + gw; }
      }
      if (count < minCount) continue;
      var bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      var aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
      var bpx = (x1 - x0) * step + 1, bpy = (y1 - y0) * step + 1;
      var areaFrac = (bpx * bpy) / (width * height);
      var fill = count / (bw * bh);
      if (aspect < 0.72 || aspect > 1.38) continue;
      if (areaFrac < 0.02 || areaFrac > 0.70) continue;
      if (fill < 0.12 || fill > 0.80) continue;
      var px0 = Math.max(0, x0 * step + (step >> 1));
      var py0 = Math.max(0, y0 * step + (step >> 1));
      var px1 = Math.min(width - 1, x1 * step + (step >> 1));
      var py1 = Math.min(height - 1, y1 * step + (step >> 1));
      var rw = px1 - px0, rh = py1 - py0;
      if (rw < 12 || rh < 12) continue;
      var cw = rw / 3, ch = rh / 3;
      var okCount = 0;
      var bins = {};
      var binCount = 0;
      for (var r = 0; r < 3; r++) {
        for (var c = 0; c < 3; c++) {
          var ccx = px0 + (c + 0.5) * cw;
          var ccy = py0 + (r + 0.5) * ch;
          var ax0 = Math.max(0, Math.round(ccx - 0.16 * cw));
          var ax1 = Math.min(width - 1, Math.round(ccx + 0.16 * cw));
          var ay0 = Math.max(0, Math.round(ccy - 0.16 * ch));
          var ay1 = Math.min(height - 1, Math.round(ccy + 0.16 * ch));
          var sr = 0, sg = 0, sb = 0, n = 0;
          for (var yy = ay0; yy <= ay1; yy++) {
            for (var xx = ax0; xx <= ax1; xx++) {
              var oo = (yy * width + xx) * 4;
              sr += rgba[oo]; sg += rgba[oo + 1]; sb += rgba[oo + 2]; n++;
            }
          }
          if (!n) continue;
          var mr = sr / n, mg = sg / n, mb = sb / n;
          var mx = Math.max(mr, mg, mb), mn = Math.min(mr, mg, mb);
          var sat = mx > 0 ? (mx - mn) / mx : 0;
          var stickerLike = mx >= 95 && (sat >= 0.24 || mn >= 105);
          if (!stickerLike) continue;
          okCount++;
          var bin;
          if (sat < 0.20) bin = 'W';
          else {
            var hv;
            if (mx === mr) hv = ((mg - mb) / (mx - mn)) % 6;
            else if (mx === mg) hv = (mb - mr) / (mx - mn) + 2;
            else hv = (mr - mg) / (mx - mn) + 4;
            hv = ((hv * 60) + 360) % 360;
            bin = Math.floor(hv / 40);
          }
          if (!bins[bin]) { bins[bin] = 1; binCount++; }
        }
      }
      if (okCount < 7 || binCount < 2) continue;
      var score = okCount * 10 + binCount;
      if (!best || score > best.score) {
        best = {
          found: true,
          quad: [[px0, py0], [px1, py0], [px1, py1], [px0, py1]],
          rect: { x: px0, y: py0, w: rw, h: rh },
          coverage: fill,
          aspect: aspect,
          angle: 0,
          source: 'sticker-grid',
          score: score,
          okCount: okCount,
          bins: binCount
        };
      }
    }
    if (best) return best;
    var hole = detectStickerCellsByHoles(rgba, width, height, opts);
    if (hole) return hole;
    return { found: false, quad: null, rect: null, reason: 'no-sticker-grid' };
  }

  // Detector entry point: try the existing hull/min-area-rect detector first
  // (it is precise for clean / centered / rotated faces and all synthetic
  // benchmarks), and fall back to the sticker-grid detector only when the
  // hull fails or returns an almost-whole-frame rectangle (busy background,
  // multiple foreground objects).  A failed sticker-grid fallback on an
  // almost-whole-frame hull is reported as not found so scanFrame uses its
  // explicit centered fallback/warnings instead of sampling the whole photo.
  function detectFaceRect(rgba, width, height, opts) {
    var primary = detectFaceRectHull(rgba, width, height, opts);
    var almostWhole = !!(primary.found && primary.rect &&
      primary.rect.w > 0.9 * width && primary.rect.h > 0.9 * height);
    if (primary.found && !almostWhole) return primary;
    var alt = detectStickerGridRect(rgba, width, height, opts);
    if (alt && alt.found) return alt;
    if (almostWhole) return { found: false, quad: null, rect: null, reason: primary.reason || 'shape', coverage: primary.coverage, aspect: primary.aspect };
    return primary;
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

  // Issue #5: when a scheme-fixed centre is present but the visual centre is
  // unreadable (glare/occlusion/foreign colour), estimate a neutral gain from
  // the eight non-centre cells (optionally composed with the global white
  // balance) so the centre sample does not corrupt the rest of the face.
  function fallbackCenterGain(samples, whiteBalance) {
    var list = normalizeSamples(samples);
    var wb = (whiteBalance && whiteBalance.length === 3) ? whiteBalance : null;
    var vals = [];
    for (var i = 0; i < 9; i++) {
      if (i === 4) continue;
      var s = list[i];
      if (!s || !s.n) continue;
      var r = s.r * (wb ? wb[0] : 1), g = s.g * (wb ? wb[1] : 1), b = s.b * (wb ? wb[2] : 1);
      vals.push(Math.max(r, g, b));
    }
    if (!vals.length) return wb ? wb.slice() : [1, 1, 1];
    vals.sort(function (a, b2) { return a - b2; });
    var ref = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.75))];
    var k = ref > 1 ? clamp(220 / ref, 0.35, 3) : 1;
    if (wb) return [wb[0] * k, wb[1] * k, wb[2] * k];
    return [k, k, k];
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
    var knownCenter = (opts.knownCenter && COLORS.indexOf(opts.knownCenter) >= 0) ? opts.knownCenter : null;
    var wantFace = knownCenter || ((opts.face && opts.face !== 'auto') ? opts.face : null);
    var first, cls, faceName, calSource = 'center', wbUsed = null, calResidual = null, autoPickActiveMargin = null;
    if (opts.autoCalibrate) {
      if (wantFace) {
        var pick = classifyFaceBest(samples, wantFace, opts);
        first = cls = pick.cls;
        faceName = wantFace;
        calSource = pick.source;
        wbUsed = pick.whiteBalance;
        calResidual = pick.quality ? pick.quality.residual : null;
        autoPickActiveMargin = pick.margin == null ? null : Math.round(pick.margin * 1000) / 1000;
      } else {
        var autoPick = detectFaceBest(samples, opts);
        if (autoPick) {
          first = cls = autoPick.cls;
          faceName = autoPick.face;
          calSource = autoPick.source;
          wbUsed = autoPick.whiteBalance;
          calResidual = autoPick.quality ? autoPick.quality.residual : null;
          autoPickActiveMargin = autoPick.margin == null ? null : Math.round(autoPick.margin * 1000) / 1000;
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
    // Issue #5: a centre fixed by the confirmed Front/Up colour scheme is
    // known a priori.  It is not classified, does not carry confidence, is
    // never marked uncertain and cannot be changed as an ordinary sticker.
    // The raw visual centre reading is kept only as an optional sanity signal
    // (app layer) so a clearly different physical centre can flag a wrong face.
    var visualCenter = cls ? (cls.centerColor || null) : null;
    var visualCenterConfidence = (cls && cls.confidences) ? (cls.confidences[4] || 0) : 0;
    var visualCenterUncertain = cls ? !!(cls.uncertain && cls.uncertain[4]) : true;
    if (knownCenter && cls && !opts.autoCalibrate &&
        (!visualCenter || visualCenterConfidence < CONF_MIN || visualCenterUncertain)) {
      // The visual centre is unreadable: re-classify the eight other cells
      // with a gain estimated from themselves instead of the bad centre.
      var fbOpts = {};
      for (var fbk in opts) if (Object.prototype.hasOwnProperty.call(opts, fbk)) fbOpts[fbk] = opts[fbk];
      fbOpts.forceGain = fallbackCenterGain(samples, opts.whiteBalance);
      fbOpts.whiteBalance = null;
      var clsFb = classifyFace(samples, wantFace, fbOpts);
      clsFb.whiteBalance = null;
      cls = clsFb;
      first = clsFb;
    }
    if (knownCenter && cls) {
      cls.colors[4] = knownCenter;
      cls.confidences[4] = 1;
      cls.uncertain[4] = false;
      cls.centerColor = knownCenter;
      cls.centerOk = true;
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
    var mappedCandidates = null;
    if (opts.collectCandidates && cls && cls.candidates && cls.candidates.length) {
      mappedCandidates = [];
      for (var mci = 0; mci < cls.candidates.length; mci++) {
        var mcd = cls.candidates[mci];
        var mcCol = new Array(9), mcConf = new Array(9), mcUnc = new Array(9);
        var mcOk = true;
        for (var mck = 0; mck < 9; mck++) {
          var mci2 = map[mck];
          mcCol[mci2] = mcd.photoColors[mck];
          mcConf[mci2] = mcd.confidences[mck];
          mcUnc[mci2] = mcd.uncertain[mck];
          if (!mcCol[mci2]) mcOk = false;
        }
        if (!mcOk) continue;
        mappedCandidates.push({
          colors: mcCol,
          photoColors: mcd.photoColors.slice(),
          confidences: mcConf,
          uncertain: mcUnc,
          centerOk: !!mcd.centerOk,
          centerFixed: !!knownCenter,
          status: mcd.status,
          residual: mcd.residual,
          fitResidual: mcd.fitResidual,
          minConfidence: mcd.minConfidence,
          fitOk: !!mcd.fitOk,
          source: mcd.source,
          gain: mcd.gain ? mcd.gain.slice() : [1, 1, 1]
        });
      }
      if (!mappedCandidates.length) mappedCandidates = null;
    }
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
          if (confidences[c] < CONF_MIN) {
            warnings.push('第 ' + (((lpk / 3) | 0) + 1) + ' 行第 ' + ((lpk % 3) + 1) + ' 列置信度不足（' +
              Math.round(confidences[c] * 100) + '% < ' + Math.round(CONF_MIN * 100) + '%），请确认颜色或点击该格改色');
          } else {
            warnings.push('第 ' + (((lpk / 3) | 0) + 1) + ' 行第 ' + ((lpk % 3) + 1) + ' 列被安全门标记为需确认（置信度 ' +
              Math.round(confidences[c] * 100) + '%，可能反光/混合边缘或校准歧义），请逐格核对或点击该格改色');
          }
        }
      }
    }
    if (unknown > 4) warnings.push('共有 ' + unknown + ' 格未识别：请把魔方完整放入取景框内再拍');
    if (low.length) {
      warnings.push('共有 ' + low.length + ' 格需人工确认：本面不会自动通过，请确认无误或点击红框格改色');
    }
    if (opts.autoCalibrate && cls && cls.calibrationFit === 'low') {
      warnings.push('颜色校准与标准色拟合度不足：本面不会自动通过，请逐格核对或重拍');
    }
    if (opts.autoCalibrate && cls && cls.calibrationAmbiguous) {
      warnings.push('颜色校准存在多个相近候选且贴纸颜色不一致：本面不会自动通过，请逐格核对或重拍');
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
      centerFixed: !!knownCenter,
      candidates: mappedCandidates,
      visualCenter: visualCenter,
      visualCenterConfidence: Math.round(visualCenterConfidence * 100) / 100,
      visualCenterUncertain: visualCenterUncertain,
      whiteBalance: cls.whiteBalance,
      gain: cls.gain ? cls.gain.slice() : [1, 1, 1],
      calibration: calSource,
      calibrationProfile: opts.autoCalibrate ? (opts.calibrationProfile || 'general') : 'default',
      calibrationResidual: calResidual == null ? null : Math.round(calResidual * 1000) / 1000,
      calibrationFit: cls.calibrationFit || null,
      calibrationAmbiguous: !!cls.calibrationAmbiguous,
      calibrationMargin: (autoPickActiveMargin != null ? autoPickActiveMargin : null),
      whiteBalanceUsed: wbUsed ? wbUsed.slice() : null,
      sharpness: Math.round(focus.ratio * 100) / 100,
      focus: { edge: Math.round(focus.edge * 10) / 10, range: Math.round(focus.range * 10) / 10 },
      blurred: blurred,
      warnings: warnings
    };
  }

  // ---------------------------------------------------------------------
  // Live auto-capture quality report (Issue #7)
  // ---------------------------------------------------------------------
  // Lightweight per-frame analysis of a preview/capture frame: locate the
  // cube face, check its geometry against the SAME guide rectangle used for
  // capture (defaultGuideRect in source-pixel space) and judge sharpness /
  // exposure / glare / occlusion.  All geometry is computed in normalised
  // frame coordinates, so a downscaled preview analysis copy (derived from
  // videoWidth/videoHeight) and the full-resolution capture frame give the
  // same verdict.
  // status: searching | clipped | move-closer | move-back | center |
  //         perspective | blur | dark | bright | occluded | glare | ready
  var LIVE_LUMA_DARK = 55;
  var LIVE_LUMA_BRIGHT = 235;
  var LIVE_OVEREXPOSED = 0.25;
  function liveFrameReport(rgba, width, height, opts) {
    opts = opts || {};
    var out = {
      found: false, quad: null, rect: null, source: null, status: 'searching', ready: false, reason: 'no-face',
      guide: null, sizeRatio: 0, offset: { x: 0, y: 0 }, aspect: 0, clipped: false,
      sharpness: { edge: 0, range: 0, ratio: 0 }, blurred: false,
      meanLuma: 0, overexposed: 0, unknownCells: 0, mixedCells: 0, glareCells: 0,
      centreColor: null, centreConfidence: 0, score: 0, samples: null, colors: null
    };
    if (!rgba || width < 16 || height < 16) { out.reason = 'bad-image'; return out; }
    var guide = opts.guideRect || defaultGuideRect(width, height);
    out.guide = guide;
    var det = opts.rect ? { found: true, quad: quadFromRect(opts.rect), rect: opts.rect, source: 'given' }
      : detectFaceRect(rgba, width, height, opts);
    if (!det.found || !det.quad || !det.rect) { out.reason = 'no-face'; return out; }
    out.found = true;
    out.quad = det.quad;
    out.rect = det.rect;
    out.source = det.source || null;
    var w = det.rect.w, h = det.rect.h;
    var faceSide = (w + h) / 2;
    var guideSide = (guide.w + guide.h) / 2;
    out.sizeRatio = Math.round((faceSide / Math.max(1, guideSide)) * 1000) / 1000;
    var cx = det.rect.x + w / 2, cy = det.rect.y + h / 2;
    var gx = guide.x + guide.w / 2, gy = guide.y + guide.h / 2;
    out.offset = {
      x: Math.round(((cx - gx) / Math.max(1, guide.w)) * 1000) / 1000,
      y: Math.round(((cy - gy) / Math.max(1, guide.h)) * 1000) / 1000
    };
    out.aspect = Math.round((Math.max(w, h) / Math.max(1, Math.min(w, h))) * 1000) / 1000;
    out.clipped = det.rect.x <= 1 || det.rect.y <= 1 ||
      det.rect.x + det.rect.w >= width - 1 || det.rect.y + det.rect.h >= height - 1;
    var samples = sampleFaceQuad(rgba, width, height, det.quad);
    out.samples = samples;
    var focus = frameSharpness(rgba, width, height, det.quad);
    out.sharpness = {
      edge: Math.round(focus.edge * 10) / 10,
      range: Math.round(focus.range * 10) / 10,
      ratio: Math.round(focus.ratio * 100) / 100
    };
    out.blurred = focus.range > 30 && focus.ratio < 0.10;
    var wantFace = (opts.face && COLORS.indexOf(opts.face) >= 0) ? opts.face : null;
    var cls = classifyFace(samples, wantFace, { whiteBalance: opts.whiteBalance || null });
    out.colors = cls.colors ? cls.colors.slice() : null;
    out.centreColor = cls.centerColor || null;
    out.centreConfidence = cls.confidences ? Math.round((cls.confidences[4] || 0) * 100) / 100 : 0;
    var lumaSum = 0, unknown = 0, mixed = 0, glare = 0, i;
    for (i = 0; i < 9; i++) {
      var sp = samples[i] || { r: 0, g: 0, b: 0, n: 0, spread: 0 };
      lumaSum += 0.299 * sp.r + 0.587 * sp.g + 0.114 * sp.b;
      if (sp.spread > 26) mixed++;
      if (sp.spread >= 20 && Math.max(sp.r, sp.g, sp.b) >= 245) glare++;
      if (!cls.colors[i]) unknown++;
    }
    out.meanLuma = Math.round(lumaSum / 9);
    out.unknownCells = unknown;
    out.mixedCells = mixed;
    out.glareCells = glare;
    // Over-exposure: fraction of the face interior whose pixel has at least
    // two channels pinned near 255 (channel clipping).  A normally lit face
    // (even an all-white one) sits at 0; blown-out frames where colour
    // classification is no longer trustworthy cross LIVE_OVEREXPOSED.
    var satN = 0, satC = 0;
    for (var ov = 0.08; ov < 0.92; ov += 0.04) {
      for (var ou = 0.08; ou < 0.92; ou += 0.04) {
        var ox = Math.round(bilerp(det.quad, ou, ov, 0));
        var oy = Math.round(bilerp(det.quad, ou, ov, 1));
        if (ox < 0 || oy < 0 || ox >= width || oy >= height) continue;
        var oo = (oy * width + ox) * 4;
        if (rgba[oo + 3] < 128) continue;
        var satCh = (rgba[oo] >= 250 ? 1 : 0) + (rgba[oo + 1] >= 250 ? 1 : 0) + (rgba[oo + 2] >= 250 ? 1 : 0);
        satN++;
        if (satCh >= 2) satC++;
      }
    }
    out.overexposed = satN ? Math.round((satC / satN) * 1000) / 1000 : 0;
    var sizeMin = opts.sizeMin != null ? opts.sizeMin : 0.62;
    var sizeMax = opts.sizeMax != null ? opts.sizeMax : 1.55;
    var offMax = opts.offsetMax != null ? opts.offsetMax : 0.16;
    var aspectMax = opts.aspectMax != null ? opts.aspectMax : 1.32;
    var status;
    if (out.clipped) status = 'clipped';
    else if (out.sizeRatio < sizeMin) status = 'move-closer';
    else if (out.sizeRatio > sizeMax) status = 'move-back';
    else if (Math.abs(out.offset.x) > offMax || Math.abs(out.offset.y) > offMax) status = 'center';
    else if (out.aspect > aspectMax) status = 'perspective';
    else if (out.blurred) status = 'blur';
    else if (out.meanLuma < LIVE_LUMA_DARK) status = 'dark';
    else if (out.meanLuma > LIVE_LUMA_BRIGHT || out.overexposed >= LIVE_OVEREXPOSED) status = 'bright';
    else if (out.glareCells >= 2 || (out.glareCells >= 1 && out.unknownCells + out.mixedCells <= 2)) status = 'glare';
    else if (out.unknownCells >= 1 || out.mixedCells >= 2) status = 'occluded';
    else status = 'ready';
    out.status = status;
    out.ready = status === 'ready';
    out.reason = status;
    // Quality score for burst frame selection (higher is better).
    out.score = Math.round(((out.ready ? 1000 : 0) + focus.ratio * 240 -
      Math.abs(out.offset.x) * 200 - Math.abs(out.offset.y) * 200 -
      Math.abs(out.sizeRatio - 1) * 150 - mixed * 40 - glare * 60 - unknown * 80) * 10) / 10;
    return out;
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
    OPPOSITE: OPPOSITE,
    isAdjacentCenters: isAdjacentCenters,
    schemeCenterTokens: schemeCenterTokens,
    schemeGuideUp: schemeGuideUp,
    schemeFacePlan: schemeFacePlan,
    NOMINAL_V: NOMINAL_V,
    NOMINAL_RGB: NOMINAL_RGB,
    NOMINAL_LAB: NOMINAL_LAB,
    CONFIDENCE_MIN: CONF_MIN,
    CALIB_FIT_MAX: CALIB_FIT_MAX,
    CALIB_CELL_MAX: CALIB_CELL_MAX,
    CALIB_DETECT_MAX: CALIB_DETECT_MAX,
    CALIB_AMBIG_MARGIN: CALIB_AMBIG_MARGIN,
    rgbToHsv: rgbToHsv,
    rgbToLab: rgbToLab,
    deltaE76: deltaE76,
    classifyHsv: classifyHsv,
    calibrateCenter: calibrateCenter,
    applyGain: applyGain,
    classifyRgb: classifyRgb,
    classifyFace: classifyFace,
    classificationStatus: classificationStatus,
    faceResidual: faceResidual,
    faceResidualLegacy: faceResidualLegacy,
    cellFitCost: cellFitCost,
    classifyFaceBest: classifyFaceBest,
    detectFaceBest: detectFaceBest,
    resolveCubeCandidates: resolveCubeCandidates,
    goldenBuildProfile: goldenBuildProfile,
    goldenScoreSample: goldenScoreSample,
    goldenShadowScores: goldenShadowScores,
    resolveFaceRotation: resolveFaceRotation,
    resolveCubeOrientation: resolveCubeOrientation,
    CUBE_RESOLVE_MARGIN: CUBE_RESOLVE_MARGIN,
    CALIB_GRID: CALIB_GRID,
    CALIB_GRID_LEGACY: CALIB_GRID_LEGACY,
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
    detectStickerGridRect: detectStickerGridRect,
    liveFrameReport: liveFrameReport,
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
