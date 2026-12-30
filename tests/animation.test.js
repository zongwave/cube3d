'use strict';
// Per-layer animation consistency.
//
// Contract:
//   * turning a move into an animation uses the same rotation the cube model
//     applies: at angle === target the animated cubies equal CubeModel.applyMove;
//   * while an animation is in flight only cubies of the target layer move;
//   * when the animation completes, the discrete state equals the solver state
//     for that move (the app applies the move to the model, not just colours);
//   * the auto-solve display (stage / formula) is synchronised step by step
//     with the move being animated.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeRenderer } = require('../src/render.js');
const { CubeApp } = require('../src/app.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const { RandomState } = require('../src/scramble.js');

const FACES = ['U', 'D', 'L', 'R', 'F', 'B'];
const SUFFIXES = ['', '2', "'"];
const ALL_MOVES = [];
for (const f of FACES) for (const s of SUFFIXES) ALL_MOVES.push(f + s);

const EPS = 1e-9;
function numEq(a, b) { return Math.abs(a - b) < EPS; }
function posEq(a, b) { return a.every((v, i) => numEq(v, b[i])); }
function rotEq(a, b) { return a.every((v, i) => numEq(v, b[i])); }

function scrambledCube(seed) {
  const rng = RandomState.mulberry32(seed);
  const draw = RandomState.scramble({ rng });
  const c = new CubeModel();
  c.applySequence(draw.moves);
  return c;
}

test('animation: at target angle every move equals the discrete CubeModel.applyMove', () => {
  const states = [new CubeModel(), scrambledCube(1), scrambledCube(2), scrambledCube(3)];
  for (const base of states) {
    for (const mv of ALL_MOVES) {
      const anim = CubeRenderer.animationForMove(mv);
      assert.ok(anim, 'no animation for ' + mv);
      const animated = CubeRenderer.animatedCubies(base, { axis: anim.axis, layer: anim.layer, angle: anim.target });
      const ref = base.clone();
      ref.applyMove(mv);
      const rc = ref.getCubies();
      assert.equal(animated.length, rc.length);
      for (let i = 0; i < rc.length; i++) {
        assert.ok(posEq(animated[i].pos, rc[i].pos), mv + ': cubie ' + i + ' pos ' + animated[i].pos + ' != ' + rc[i].pos);
        assert.ok(rotEq(animated[i].rot, rc[i].rot), mv + ': cubie ' + i + ' rot mismatch');
      }
    }
  }
});

test('animation: during a turn only the target layer moves; non-layer cubies are untouched', () => {
  const base = scrambledCube(20261229);
  for (const mv of ALL_MOVES) {
    const anim = CubeRenderer.animationForMove(mv);
    const axisIndex = anim.axis === 'x' ? 0 : (anim.axis === 'y' ? 1 : 2);
    // mid-turn (half the target angle)
    const mid = CubeRenderer.animatedCubies(base, { axis: anim.axis, layer: anim.layer, angle: anim.target * 0.5 });
    const cubies = base.getCubies();
    let movingCount = 0, offAxisMoved = 0, axisCentre = 0;
    for (let i = 0; i < cubies.length; i++) {
      const cu = cubies[i];
      const inLayer = cu.pos[axisIndex] === anim.layer;
      if (inLayer) {
        movingCount++;
        // "on axis" = the single centre cubie of the layer: its position is
        // unchanged by the rotation, but its orientation must still spin.
        const onAxis = (axisIndex === 0)
          ? (cu.pos[1] === 0 && cu.pos[2] === 0)
          : ((axisIndex === 1) ? (cu.pos[0] === 0 && cu.pos[2] === 0) : (cu.pos[0] === 0 && cu.pos[1] === 0));
        if (onAxis) {
          axisCentre++;
          assert.ok(posEq(mid[i].pos, cu.pos), mv + ': axis centre ' + i + ' must keep position');
          assert.ok(!rotEq(mid[i].rot, cu.rot), mv + ': axis centre ' + i + ' must spin at mid-angle');
        } else {
          // every other target-layer cubie (4 corners + 4 edges) must actually
          // move (position or orientation) at a non-multiple-of-90 mid angle.
          const moved = !posEq(mid[i].pos, cu.pos) || !rotEq(mid[i].rot, cu.rot);
          assert.ok(moved, mv + ': target-layer cubie ' + i + ' at ' + cu.pos + ' did not move at mid-angle');
          offAxisMoved++;
        }
        continue;
      }
      assert.ok(posEq(mid[i].pos, cu.pos), mv + ': non-layer cubie ' + i + ' moved');
      assert.ok(rotEq(mid[i].rot, cu.rot), mv + ': non-layer cubie ' + i + ' rotated');
    }
    assert.equal(movingCount, 9, mv + ': a layer must contain 9 cubies');
    assert.equal(offAxisMoved, 8, mv + ': 4 corners + 4 edges of the target layer must move at mid-angle');
    assert.equal(axisCentre, 1, mv + ': exactly one centre sits on the rotation axis');
    // at angle 0 nothing moves at all
    const zero = CubeRenderer.animatedCubies(base, { axis: anim.axis, layer: anim.layer, angle: 0 });
    for (let j = 0; j < cubies.length; j++) {
      assert.ok(posEq(zero[j].pos, cubies[j].pos) && rotEq(zero[j].rot, cubies[j].rot), mv + ': angle 0 must be identity');
    }
    // without an animation the state is returned verbatim
    const none = CubeRenderer.animatedCubies(base, null);
    for (let k = 0; k < cubies.length; k++) {
      assert.ok(posEq(none[k].pos, cubies[k].pos) && rotEq(none[k].rot, cubies[k].rot));
    }
  }
});

// Minimal 2D context mock: records nothing, just satisfies the draw calls.
function mockContext() {
  const grad = { addColorStop() {} };
  const fn = () => {};
  return {
    setTransform: fn, clearRect: fn, fillRect: fn, save: fn, restore: fn,
    beginPath: fn, moveTo: fn, lineTo: fn, closePath: fn, fill: fn, stroke: fn,
    arc: fn, translate: fn, rotate: fn, scale: fn, fillText: fn,
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    fillStyle: '', strokeStyle: '', lineWidth: 1, shadowColor: '', shadowBlur: 0,
    globalAlpha: 1, textAlign: '', textBaseline: '', font: '', lineCap: ''
  };
}
function makeRenderer() {
  const ctx = mockContext();
  const canvas = {
    width: 0, height: 0,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ width: 800, height: 600 })
  };
  return new CubeRenderer(canvas);
}

test('animation: renderer.draw consumes the animation state (mid-turn differs from static draw)', () => {
  const base = scrambledCube(7);
  const renderer = makeRenderer();
  renderer.draw(base, { view: CubeRenderer.defaultView });
  const staticFaces = JSON.stringify(renderer.pickFaces.map((f) => f.pts.map((p) => [Math.round(p.x), Math.round(p.y)])));
  assert.ok(renderer.pickFaces.length > 0);

  const anim = CubeRenderer.animationForMove('R');
  renderer.draw(base, { view: CubeRenderer.defaultView, animation: { axis: anim.axis, layer: anim.layer, angle: anim.target * 0.5 } });
  const midFaces = JSON.stringify(renderer.pickFaces.map((f) => f.pts.map((p) => [Math.round(p.x), Math.round(p.y)])));
  assert.notEqual(midFaces, staticFaces, 'animation must change the rendered geometry');

  // at target angle the rendered geometry equals the discrete post-move state
  renderer.draw(base, { view: CubeRenderer.defaultView, animation: { axis: anim.axis, layer: anim.layer, angle: anim.target } });
  const animEnd = JSON.stringify(renderer.pickFaces.map((f) => f.pts.map((p) => [Math.round(p.x), Math.round(p.y)])));
  const after = base.clone(); after.applyMove('R');
  renderer.draw(after, { view: CubeRenderer.defaultView });
  const discrete = JSON.stringify(renderer.pickFaces.map((f) => f.pts.map((p) => [Math.round(p.x), Math.round(p.y)])));
  assert.equal(animEnd, discrete, 'end-of-animation frame must match the discrete state');
});

test('animation: CubeApp.startMove/finishAnimation drives the model state, not just colours', () => {
  const app = Object.create(CubeApp.prototype);
  app.cube = scrambledCube(11);
  app.queue = [];
  app.playClick = function () {};
  app.afterMove = function () {};
  app.checkSolved = function () {};
  app.updateHUD = function () {};
  app.startNextQueued = function () {};
  app.selectedFace = null;
  const before = app.cube.clone();
  const mv = "F2";
  assert.equal(app.startMove(mv), true);
  const expect = CubeRenderer.animationForMove(mv);
  assert.equal(app.animation.axis, expect.axis);
  assert.equal(app.animation.layer, expect.layer);
  assert.equal(app.animation.target, expect.target);
  assert.equal(app.animation.angle, 0);
  app.finishAnimation();
  assert.equal(app.animation, null, 'animation must end');
  const ref = before.clone();
  ref.applyMove(mv);
  const a = app.cube.getCubies(), b = ref.getCubies();
  for (let i = 0; i < a.length; i++) {
    assert.ok(posEq(a[i].pos, b[i].pos) && rotEq(a[i].rot, b[i].rot), 'cubie ' + i + ' mismatch after finishAnimation');
  }
  assert.equal(app.startMove('nope'), false, 'invalid move must not start an animation');
});

test('animation: auto-solve display is in lock-step with the animated moves and end state', () => {
  const scrambled = scrambledCube(20261229);
  const res = CubeSolverCFOP.solve(scrambled.toState());
  assert.equal(res.ok, true);
  assert.ok(res.steps.length > 5);

  const app = Object.create(CubeApp.prototype);
  app.cube = scrambled.clone();
  app.auto = { steps: res.steps, index: 0, playing: true, paused: false, speed: 1, single: false };
  app.el = { stageNow: { textContent: '' }, formulaNow: { textContent: '' } };
  app.updateHUD = function () {};
  app.updateProgress = function () {};
  app.checkSolved = function () {};
  app.toast = function () {};
  app.finished = false;
  app.finishAuto = function () { app.finished = true; app.auto.playing = false; };
  app.log = [];
  app.requestMove = function (move, options) {
    // read the display at the moment the animation is requested
    app.log.push({
      move: move,
      stage: app.el.stageNow.textContent,
      formula: app.el.formulaNow.textContent,
      duration: options && options.duration,
      stateAfter: null
    });
    app.cube.applyMove(move); // finishAnimation() applies the discrete move
    app.log[app.log.length - 1].stateAfter = JSON.stringify(app.cube.getFacelets());
    if (options && typeof options.onComplete === 'function') options.onComplete();
  };

  app.playNextAuto(false);

  assert.equal(app.finished, true, 'auto play must reach finishAuto');
  assert.equal(app.auto.index, res.steps.length);
  assert.equal(app.log.length, res.steps.length);
  assert.equal(app.cube.isSolved(), true, 'cube must be solved at the end of the animation run');

  const expectCube = scrambled.clone();
  for (let i = 0; i < res.steps.length; i++) {
    const st = res.steps[i];
    const seen = app.log[i];
    assert.equal(seen.move, st.move, 'step ' + i + ' animated move');
    assert.equal(seen.stage, st.stage, 'step ' + i + ' displayed stage');
    assert.ok(seen.formula.indexOf(st.move) >= 0, 'step ' + i + ' formula shows the move: ' + seen.formula);
    assert.ok(seen.formula.indexOf(st.formula) >= 0, 'step ' + i + ' formula shows the algorithm: ' + seen.formula);
    assert.equal(seen.duration, 140, 'step ' + i + ' default duration at 1x');
    expectCube.applyMove(st.move);
    assert.equal(seen.stateAfter, JSON.stringify(expectCube.getFacelets()),
      'step ' + i + ' discrete state after the animation must equal the solver state');
  }
});
