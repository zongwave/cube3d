'use strict';
// Keyboard dispatch (Space: pause/resume vs single-step) on CubeApp.
//
// Contract:
//   * auto demo playing (continuous)  -> Space pauses (togglePause)
//   * auto demo paused via a single step / step-back / jump (stepping=true)
//     -> Space advances one step (singleStep)
//   * auto demo paused via Space (stepping=false) -> Space resumes (togglePause)
//   * at the end of the step list / with no demo loaded -> togglePause
//   * ArrowRight = singleStep, ArrowLeft = autoStepBack
//   * Space is ignored while the help or camera modal is open (Escape closes)
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeApp } = require('../src/app.js');
const { CubeModel } = require('../src/model.js');
const { CubeSolverCFOP } = require('../src/solver_cfop.js');
const { RandomState } = require('../src/scramble.js');

function keyEvent(key, code, extra) {
  return Object.assign({
    key: key,
    code: code || '',
    target: { tagName: 'BODY' },
    ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
    prevented: false,
    preventDefault() { this.prevented = true; }
  }, extra || {});
}

function makeKeyApp(over) {
  const app = Object.create(CubeApp.prototype);
  app.el = {};
  app.auto = { steps: [], index: 0, playing: false, paused: false, speed: 1, single: false, stepping: false };
  app.mode = 'solved';
  app.selectedFace = null;
  app.calls = [];
  app.toast = function (m) { app.calls.push(['toast', m]); };
  app.updateHUD = function () {};
  app.togglePause = function () { app.calls.push(['togglePause']); };
  app.singleStep = function () { app.calls.push(['singleStep']); };
  app.autoStepBack = function () { app.calls.push(['autoStepBack']); };
  app.scramble = function () { app.calls.push(['scramble']); };
  app.showHelp = function (s) { app.calls.push(['showHelp', s]); };
  app.closeCamera = function () { app.calls.push(['closeCamera']); };
  app.manualMove = function (m) { app.calls.push(['manualMove', m]); };
  app.camera = { open: false };
  if (over) Object.assign(app, over);
  return app;
}
function lastCall(app) { return app.calls.length ? app.calls[app.calls.length - 1][0] : null; }
function steps(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ move: 'U', stage: 'Cross', formula: '' });
  return out;
}

test('keys: Space dispatches togglePause during continuous auto play and resumes', () => {
  const app = makeKeyApp();
  app.auto.steps = steps(6);
  app.auto.playing = true;
  app.auto.paused = false;
  app.mode = 'auto';
  const ev = keyEvent(' ', 'Space');
  app.keydown(ev);
  assert.equal(lastCall(app), 'togglePause', 'continuous play -> Space pauses');
  assert.equal(ev.prevented, true, 'Space prevents default scrolling');
  // paused by Space (stepping=false) -> Space resumes via togglePause
  app.calls = [];
  app.auto.playing = false;
  app.auto.paused = true;
  app.auto.stepping = false;
  app.mode = 'paused';
  app.keydown(keyEvent(' ', 'Space'));
  assert.equal(lastCall(app), 'togglePause', 'paused continuous demo -> Space resumes');
});

test('keys: Space advances one step in single-step mode (paused + stepping)', () => {
  for (const how of ['singleStep', 'autoStepBack', 'jumpToStep']) {
    const app = makeKeyApp();
    app.auto.steps = steps(6);
    app.auto.index = how === 'singleStep' ? 2 : 3;
    app.auto.playing = false;
    app.auto.paused = true;
    app.auto.stepping = true;
    app.mode = 'paused';
    const ev = keyEvent(' ', 'Space');
    app.keydown(ev);
    assert.equal(lastCall(app), 'singleStep', how + ': single-step mode -> Space steps');
    assert.equal(ev.prevented, true);
    assert.ok(!app.calls.some((c) => c[0] === 'togglePause'), how + ': must not resume');
  }
  // at the end of the step list Space falls back to togglePause (finish)
  {
    const app = makeKeyApp();
    app.auto.steps = steps(3);
    app.auto.index = 3;
    app.auto.paused = true;
    app.auto.stepping = true;
    app.mode = 'paused';
    app.keydown(keyEvent(' ', 'Space'));
    assert.equal(lastCall(app), 'togglePause', 'index at end -> togglePause');
  }
  // no demo loaded: Space still goes through togglePause (which toasts)
  {
    const app = makeKeyApp();
    app.keydown(keyEvent(' ', 'Space'));
    assert.equal(lastCall(app), 'togglePause');
  }
});

test('keys: ArrowRight / ArrowLeft / letter shortcuts still dispatch', () => {
  const app = makeKeyApp();
  let ev = keyEvent('ArrowRight', 'ArrowRight');
  app.keydown(ev);
  assert.equal(lastCall(app), 'singleStep');
  assert.equal(ev.prevented, true);
  ev = keyEvent('ArrowLeft', 'ArrowLeft');
  app.keydown(ev);
  assert.equal(lastCall(app), 'autoStepBack');
  assert.equal(ev.prevented, true);
  ev = keyEvent('r', 'KeyR', { shiftKey: true });
  app.keydown(ev);
  assert.deepEqual(app.calls[app.calls.length - 1], ['manualMove', "R'"]);
  ev = keyEvent('s', 'KeyS');
  app.keydown(ev);
  assert.equal(lastCall(app), 'scramble');
  // typing in an input is ignored
  app.calls = [];
  app.keydown(keyEvent(' ', 'Space', { target: { tagName: 'INPUT' } }));
  assert.equal(app.calls.length, 0, 'input target is ignored');
});

test('keys: Space is ignored while help or camera modal is open; Escape closes them', () => {
  const app = makeKeyApp();
  app.auto.steps = steps(4);
  app.auto.playing = false;
  app.auto.paused = true;
  app.auto.stepping = true;
  // help modal open
  const helpModal = { hidden: false, classList: { contains: (c) => c === 'hidden' ? false : false, toggle: () => {} } };
  app.el.helpModal = helpModal;
  app.keydown(keyEvent(' ', 'Space'));
  assert.equal(app.calls.length, 0, 'help open: Space does nothing');
  app.keydown(keyEvent('h', 'KeyH'));
  assert.deepEqual(app.calls[app.calls.length - 1], ['showHelp', false]);
  // camera modal open
  app.el.helpModal = null;
  const cameraModal = { hidden: false, classList: { contains: (c) => c === 'hidden' ? false : false } };
  app.el.cameraModal = cameraModal;
  app.calls = [];
  app.keydown(keyEvent(' ', 'Space'));
  assert.equal(app.calls.length, 0, 'camera open: Space does nothing');
  app.keydown(keyEvent('ArrowRight', 'ArrowRight'));
  assert.equal(app.calls.length, 0, 'camera open: arrows do nothing');
  const esc = keyEvent('Escape', 'Escape');
  app.keydown(esc);
  assert.equal(lastCall(app), 'closeCamera');
  assert.equal(esc.prevented, true);
});

test('keys: stepping state is set and cleared by the real singleStep / togglePause methods', () => {
  const app = Object.create(CubeApp.prototype);
  const rng = RandomState.mulberry32(20261230);
  const draw = RandomState.scramble({ rng });
  app.cube = new CubeModel();
  app.cube.applySequence(draw.moves);
  app.queue = [];
  app.animation = null;
  app.selectedFace = null;
  app.timer = { running: false, start: 0, elapsed: 0 };
  app.scrambleSeq = [];
  app.scrambleWCA = false;
  app.moveLog = [];
  app.undoStack = [];
  app.redoStack = [];
  app.solveMoveCount = 0;
  app.mode = 'manual';
  app.lesson = null;
  app._lessonSeq = 0;
  app._lessonSig = '';
  app.solverMethod = 'CFOP';
  app.lastSolve = null;
  app.confetti = [];
  app.soundOn = false;
  app.el = {};
  app.auto = { steps: [], index: 0, playing: false, paused: false, speed: 1, single: false, stepping: false };
  app.toast = function (m) { app.lastToast = m; };
  app.playClick = function () {};
  app.afterMove = function () {};
  app.checkSolved = function () {};
  app.finishAuto = function () {
    app.auto.playing = false;
    app.auto.paused = false;
    app.auto.stepping = false;
    app.finished = true;
  };
  app.requestMove = function (move, options) {
    app.cube.applyMove(move);
    if (options && typeof options.onComplete === 'function') options.onComplete();
  };

  // singleStep starts (prepares) the teaching demo and lands paused/stepping
  app.singleStep();
  assert.ok(app.auto.steps.length > 10, 'demo prepared');
  assert.equal(app.auto.index, 1, 'one move executed');
  assert.equal(app.auto.paused, true);
  assert.equal(app.auto.stepping, true, 'single step puts the demo into stepping mode');
  assert.equal(app.mode, 'paused');

  // Space advances exactly one more step (not a resume)
  app.keydown(keyEvent(' ', 'Space'));
  assert.equal(app.auto.index, 2, 'Space executed one more step');
  assert.equal(app.auto.stepping, true);
  assert.equal(app.finished, undefined, 'still paused');

  // the resume button (togglePause) leaves stepping mode and plays to the end
  app.togglePause();
  assert.equal(app.auto.stepping, false);
  assert.equal(app.finished, true, 'continuous play completed');
  assert.equal(app.cube.isSolved(), true, 'demo solved the cube');
  assert.ok(app.auto.index >= 2);

  // Space during continuous play pauses via togglePause with stepping=false
  app.auto.steps = steps(5);
  app.auto.index = 0;
  app.auto.playing = true;
  app.auto.paused = false;
  app.auto.stepping = false;
  app.mode = 'auto';
  app.cube = new CubeModel();
  app.cube.applySequence(draw.moves);
  app.requestMove = function (move, options) { /* keep the animation pending */ app.pending = options; };
  app.finished = false;
  app.keydown(keyEvent(' ', 'Space'));
  assert.equal(app.auto.paused, true, 'Space paused continuous play');
  assert.equal(app.auto.stepping, false, 'pausing via Space is not stepping mode');
  // once the paused move is idle again, the next Space resumes continuous play
  app.requestMove = function (move, options) {
    app.cube.applyMove(move);
    if (options && typeof options.onComplete === 'function') options.onComplete();
  };
  app.keydown(keyEvent(' ', 'Space'));
  assert.equal(app.auto.paused, false);
  assert.equal(app.finished, true, 'resumed and finished');
});
