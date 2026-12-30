'use strict';
// Issue #4 P2: synthetic colour-classification generalisation benchmark.
//
// Builds a deterministic matrix of WCA Random State scrambles x lighting /
// cast / noise / defocus / gloss / sticker-material variants (all rendered by
// CubeCamera.syntheticFrame, no camera needed) and measures:
//   * per-cell colour accuracy (54 stickers per cube);
//   * full 54-cell accuracy per cube run (all six faces, every sticker right);
//   * auto-accept safety: a face that scanFrame() marks 'ok' must NEVER
//     contain a wrong sticker (it may only fail or go to 'review');
//   * three-state distribution (ok / review / fail) and failure examples.
//
// Everything here is synthetic: real-camera generalisation (real sticker
// materials, real lighting, lens blur, perspective) still needs real photos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeCamera } = require('../src/camera.js');
const { RandomState } = require('../src/scramble.js');

const STICKER_RGB = { U: [245, 245, 245], D: [250, 215, 0], F: [0, 165, 80], B: [0, 80, 190], L: [255, 120, 0], R: [205, 25, 35] };
const FACE_ORDER = CubeCamera.FACE_ORDER;

function luma(c) { return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; }

// Sticker print / material variation: saturation compression towards luma,
// per-channel gain jitter (different print batches) and an overall tint.
function makePalette(o) {
  o = o || {};
  const sat = o.sat == null ? 1 : o.sat;
  const jitter = o.jitter || 0;
  const shift = o.shift || [1, 1, 1];
  let seed = (o.seed || 1) >>> 0;
  function rnd() {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  }
  const out = {};
  for (const k of Object.keys(STICKER_RGB)) {
    let c = STICKER_RGB[k].slice();
    const L = luma(c);
    c = c.map((v) => L + (v - L) * sat);
    if (jitter) c = c.map((v) => v * (1 + (rnd() * 2 - 1) * jitter));
    c = c.map((v, i) => Math.max(0, Math.min(255, Math.round(v * shift[i]))));
    out[k] = c;
  }
  return out;
}

// Variant matrix: `strict` variants are expected to pass 100% (all six faces
// ok + every sticker correct); the remaining "stress" variants may refuse a
// face (review / fail) but must never auto-accept a wrong sticker.
const VARIANTS = [
  { name: 'clean', strict: true, opts: { light0: 0.80, light1: 1.05 } },
  { name: 'dim', strict: true, opts: { light0: 0.42, light1: 0.58 } },
  { name: 'bright', strict: true, opts: { light0: 1.05, light1: 1.25 } },
  { name: 'warm-cast', strict: true, opts: { light0: 0.70, light1: 1.00, cast: [1.25, 1.0, 0.80] } },
  { name: 'cool-cast', strict: true, opts: { light0: 0.70, light1: 1.00, cast: [0.82, 1.0, 1.20] } },
  { name: 'green-cast', strict: true, opts: { light0: 0.70, light1: 1.00, cast: [0.94, 1.08, 0.92] } },
  { name: 'noisy-10', strict: true, opts: { noise: 10, seed: 7 } },
  { name: 'blur-2', strict: true, opts: { blur: 2 } },
  { name: 'dim+cast+noise', strict: true, opts: { light0: 0.50, light1: 0.65, cast: [1.2, 1.0, 0.85], noise: 8, seed: 3 } },
  { name: 'print-jitter-7%', strict: true, opts: { palette: makePalette({ jitter: 0.07, seed: 11 }), cast: [1.03, 1.0, 0.97] } },
  { name: 'satin-sat-0.85', strict: true, opts: { palette: makePalette({ sat: 0.85 }) } },
  { name: 'worn-mix', strict: true, opts: { palette: makePalette({ sat: 0.9, jitter: 0.05, seed: 23 }), light0: 0.6, light1: 0.85, noise: 5, seed: 5 } },
  // stress cases
  { name: 'strong-warm-1.4/1.0/0.65', strict: true, opts: { light0: 0.65, light1: 0.95, cast: [1.40, 1.0, 0.65] } },
  { name: 'strong-cool-0.70/1.0/1.35', strict: true, opts: { light0: 0.65, light1: 0.95, cast: [0.70, 1.0, 1.35] } },
  { name: 'heavy-noise-16', strict: true, opts: { noise: 16, seed: 9 } },
  { name: 'washed-sat-0.70', strict: true, opts: { palette: makePalette({ sat: 0.70 }) } },
  { name: 'gloss-strong', strict: false, opts: { gloss: { x: 120, y: 78, r: 26, k: 130 } } },
  { name: 'gloss-on-cell', strict: false, opts: { gloss: { x: 120, y: 60, r: 18, k: 110 } } }
];

const SCRAMBLES = 6; // 6 scrambles x 18 variants = 108 cube runs (648 faces, 5832 cells)

test('camera accuracy: 54-cell synthetic benchmark, zero silent mis-recognition', () => {
  const total = { runs: 0, faces: 0, cells: 0, correct: 0, ok: 0, review: 0, fail: 0, autoWrong: 0, full54: 0, autoAll54: 0 };
  const perVariant = {};
  const examples = [];

  for (let si = 0; si < SCRAMBLES; si++) {
    const rng = RandomState.mulberry32(4242 + si * 17);
    const draw = RandomState.scramble({ rng });
    const cube = new CubeModel();
    cube.applySequence(draw.moves);
    const fl = cube.getFacelets();
    for (const v of VARIANTS) {
      const bv = perVariant[v.name] || (perVariant[v.name] = { faces: 0, ok: 0, review: 0, fail: 0, cells: 0, correct: 0, wrongFaces: 0, strict: v.strict });
      total.runs++;
      let wb = null;
      let all54 = true;
      let autoAll = true;
      for (let fi = 0; fi < FACE_ORDER.length; fi++) {
        const face = FACE_ORDER[fi];
        const photo = CubeCamera.modelToPhotoGrid(face, fl[face], CubeCamera.GUIDE_UP[face]);
        const fr = CubeCamera.syntheticFrame(photo, Object.assign({ seed: 100 + si * 13 + fi }, v.opts));
        const res = CubeCamera.scanFrame(fr.rgba, fr.width, fr.height, { face: face, rect: fr.rect, whiteBalance: wb });
        if (face === 'U' && res.whiteBalance) wb = res.whiteBalance;
        const truth = fl[face][0].concat(fl[face][1], fl[face][2]);
        let wrong = 0;
        for (let k = 0; k < 9; k++) if (res.colors[k] !== truth[k]) wrong++;
        total.faces++; total.cells += 9; total.correct += 9 - wrong;
        bv.faces++; bv.cells += 9; bv.correct += 9 - wrong;
        total[res.status]++; bv[res.status]++;
        if (wrong) {
          all54 = false;
          bv.wrongFaces++;
          // Safety contract: an auto-accepted face must be 100% correct.
          if (res.status === 'ok') total.autoWrong++;
          if (examples.length < 10) {
            examples.push({
              variant: v.name, scramble: si, face: face, wrong: wrong, status: res.status,
              minConfidence: res.minConfidence, warning: (res.warnings || [])[0]
            });
          }
        }
        if (res.status !== 'ok') autoAll = false;
      }
      if (all54) total.full54++;
      if (all54 && autoAll) total.autoAll54++;
    }
  }

  const cellAccuracy = total.correct / total.cells;
  const full54Rate = total.full54 / total.runs;
  const autoAll54Rate = total.autoAll54 / total.runs;
  const summary = {
    scrambles: SCRAMBLES, variants: VARIANTS.length, runs: total.runs, faces: total.faces, cells: total.cells,
    cellAccuracy: Math.round(cellAccuracy * 10000) / 10000,
    full54Rate: Math.round(full54Rate * 1000) / 1000,
    autoAll54Rate: Math.round(autoAll54Rate * 1000) / 1000,
    ok: total.ok, review: total.review, fail: total.fail,
    autoWrong: total.autoWrong
  };
  console.log('CAMERA_ACCURACY ' + JSON.stringify(summary));

  // 1) Safety: nothing that was auto-accepted ('ok') may contain a wrong sticker.
  assert.equal(total.autoWrong, 0, 'auto-accepted faces with wrong stickers: ' + JSON.stringify(examples));

  // 2) Strict variants: every sticker correct and every face auto-accepted
  //    (includes the strong warm/cool cast cases that rely on white balance).
  for (const v of VARIANTS) {
    if (!v.strict) continue;
    const bv = perVariant[v.name];
    assert.equal(bv.correct, bv.cells, v.name + ': all cells correct (' + bv.correct + '/' + bv.cells + ')');
    assert.equal(bv.ok, bv.faces, v.name + ': all faces auto-accepted (' + bv.ok + '/' + bv.faces + ')');
  }

  // 3) Overall synthetic accuracy (gloss stress variants may refuse a face).
  assert.ok(cellAccuracy >= 0.998, 'cell accuracy ' + cellAccuracy);
  assert.ok(full54Rate >= 0.95, 'full 54-cell rate ' + full54Rate);
  assert.ok(autoAll54Rate >= 0.95, 'auto 54-cell rate ' + autoAll54Rate);
  // Every face with a wrong sticker must have been explicitly refused
  // (review or fail), never auto-accepted.
  for (const v of VARIANTS) {
    const bv = perVariant[v.name];
    const refused = bv.review + bv.fail;
    assert.ok(bv.wrongFaces <= refused,
      v.name + ': wrong faces must be review/fail (' + bv.wrongFaces + ' wrong, ' + refused + ' refused)');
  }
  // Example worst-case list for the report.
  if (examples.length) console.log('CAMERA_ACCURACY_FAILURES ' + JSON.stringify(examples.slice(0, 5)));
});
