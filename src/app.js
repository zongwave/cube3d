(function (root) {
  'use strict';
  var CM = root.CubeModel;
  var SOLVER = root.CubeSolver;
  var CFOP = root.CubeSolverCFOP;
  var RENDER = root.CubeRenderer;
  var LESSON = root.CubeLesson;
  var CAMERA = root.CubeCamera;
  /* NODE_ONLY_START */
  if (!CM) CM = require('./model.js').CubeModel;
  if (!SOLVER) SOLVER = require('./solver.js').CubeSolver;
  if (!CFOP) CFOP = require('./solver_cfop.js').CubeSolverCFOP;
  if (!RENDER) RENDER = require('./render.js').CubeRenderer;
  if (!LESSON) LESSON = require('./lesson.js').CubeLesson;
  if (!CAMERA) CAMERA = require('./camera.js').CubeCamera;
  /* NODE_ONLY_END */

  function fmtTime(ms) {
    if (ms == null || ms < 0) return '--:--';
    var total = Math.floor(ms / 1000);
    var m = Math.floor(total / 60);
    var s = total % 60;
    var tenth = Math.floor((ms % 1000) / 100);
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s + '.' + tenth;
  }
  function readStore(k, d) {
    try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; }
  }
  function writeStore(k, v) {
    try { localStorage.setItem(k, String(v)); } catch (e) {}
  }

  function CubeApp() {
    this.canvas = document.getElementById('cubeCanvas');
    this.renderer = new RENDER(this.canvas);
    this.cube = new CM();
    this.view = { yaw:-0.62, pitch:0.42, distance:7.2 };
    this.animation = null;
    this.queue = [];
    this.undoStack = [];
    this.redoStack = [];
    this.moveLog = [];
    this.timer = { running:false, start:0, elapsed:0 };
    this.scrambleSeq = [];
    this.scrambleWCA = false;
    this.solveMoveCount = 0;
    this.mode = 'solved';
    this.selectedFace = null;
    this.confetti = [];
    this.celebrateUntil = 0;
    this.soundOn = true;
    this.audioCtx = null;
    this.drag = null;
    this.lastHud = 0;
    this.skipScramble = false;
    this.auto = { steps:[], index:0, playing:false, paused:false, speed:1, single:false, stepping:false };
    this.bestTime = parseInt(readStore('cube3d.bestTime', '0'), 10) || 0;
    this.bestMoves = parseInt(readStore('cube3d.bestMoves', '0'), 10) || 0;
    this.solverMethod = readStore('cube3d.solverMethod', 'CFOP') === 'LBL' ? 'LBL' : 'CFOP';
    this.lastSolve = null;
    this.lesson = null;
    this.camera = {
      open: false, stream: null, facing: 'environment', activeFace: 'U',
      faces: { U: null, D: null, F: null, B: null, L: null, R: null },
      uploads: [], _uploadSeq: 0,
      scheme: { front: 'F', up: 'U' }, schemeConfirm: null,
      whiteBalance: null, status: '', errors: [], source: null,
      sound: true, feedbackLog: [],
      autoCapture: {
        enabled: true, state: 'idle', stableCount: 0, stableNeed: 6,
        tickMs: 120, previewSide: 240, captureSide: 360, burst: 3, burstDelayMs: 0,
        cooldownTicks: 8, cooldown: 0, unlockAfter: 4, awayTicks: 0,
        lockedFace: null, stableCentre: null, triggerCount: 0, skipped: 0,
        lastStatus: null, lastReport: null, lastCaptureAt: 0, history: []
      },
      capabilities: null, lastDiagnostics: null
    };
    this._lessonSeq = 0;
    this._lessonSig = '';
    this.el = {};
    var ids = ['status','timer','moveCount','bestTime','bestMoves','recentMoves','scrambleText',
      'stageNow','formulaNow','progressBar','progressText','stageBadge','hud','btnScramble','btnSolve',
      'btnUndo','btnRedo','btnReset','btnHelp','btnSound','btnPause','btnStep','btnSkip','btnCopyScramble',
      'hudToggle','speedSelect','helpModal','btnCloseHelp','toast',
      'solverSelect','solveInfo','solveWarn',
      'lessonPanel','lessonHead','lessonProgress','lessonPhases','lessonTitle','lessonDesc',
      'lessonTarget','lessonFormula','lessonGroups','lessonSteps','btnPrevStep',
      'btnCamera','cameraModal','btnCameraClose','cameraStatus','cameraVideo','cameraGuide',
      'cameraFaces','cameraGrid','cameraWarnings','cameraErrors','btnCameraShot','btnCameraRetake','cameraGuideBox',
      'cameraFlash','btnCameraSound','btnCameraAutoRotate',
      'btnCameraSwitch','btnCameraUpload','btnCameraDemo','btnCameraAssemble','btnCameraConfirmAsIs','btnCameraReset','btnCameraConfirm','cameraFile',
      'cameraUploads','cameraUploadList','btnCameraAcceptAll',
      'cameraSchemeFront','cameraSchemeUp','btnCameraSchemeApply','cameraSchemeInfo',
      'btnCameraAuto','cameraLiveStatus'];
    for (var i = 0; i < ids.length; i++) this.el[ids[i]] = document.getElementById(ids[i]);
    this.bind();
    if (typeof window !== 'undefined' && window.innerWidth < 780 && this.el.hud) this.el.hud.classList.add('collapsed');
    this.applyUrlParams();
    this.setSolverMethod(this.solverMethod, false);
    this.updateHUD();
    this.lastFrame = performance.now();
    var self = this;
    requestAnimationFrame(function (t) { self.tick(t); });
    setTimeout(function () {
      if (readStore('cube3d.helpSeen', '0') !== '1') {
        self.showHelp(true);
        writeStore('cube3d.helpSeen', '1');
      }
    }, 700);
  }

  CubeApp.prototype.bind = function () {
    var self = this;
    function on(id, fn) {
      var n = self.el[id];
      if (n) n.addEventListener('click', function (e) { e.preventDefault(); fn.call(self, e); });
    }
    on('btnScramble', function () { this.scramble(); });
    on('btnSolve', function () { this.startAutoSolve(); });
    on('btnUndo', function () { this.undo(); });
    on('btnRedo', function () { this.redo(); });
    on('btnReset', function () { this.reset(); });
    on('btnHelp', function () { this.showHelp(true); });
    on('btnCloseHelp', function () { this.showHelp(false); });
    on('btnSound', function () { this.toggleSound(); });
    on('btnPause', function () { this.togglePause(); });
    on('btnStep', function () { this.singleStep(); });
    on('btnPrevStep', function () { this.autoStepBack(); });
    on('btnSkip', function () { this.skipCurrentAnimation(); });
    on('btnCopyScramble', function () { this.copyScramble(); });
    on('hudToggle', function () { this.el.hud.classList.toggle('collapsed'); });
    on('btnCamera', function () { this.openCamera(); });
    on('btnCameraClose', function () { this.closeCamera(); });
    on('btnCameraShot', function () { this.captureFace(); });
    on('btnCameraAuto', function () { this.toggleCameraAuto(); });
    on('btnCameraRetake', function () { this.retakeCameraFace(); });
    on('btnCameraSwitch', function () { this.switchCamera(); });
    on('btnCameraUpload', function () { if (this.el.cameraFile) this.el.cameraFile.click(); });
    on('btnCameraDemo', function () { this.loadCameraDemo(); });
    on('btnCameraConfirm', function () { this.confirmCameraFace(); });
    on('btnCameraSound', function () { this.toggleCameraSound(); });
    on('btnCameraAutoRotate', function () { this.cameraAutoRotateFace(); });
    on('btnCameraAcceptAll', function () { this.acceptAllUploads(); });
    on('btnCameraSchemeApply', function () { this.applyCameraSchemeFromUI(); });
    if (this.el.cameraUploadList) this.el.cameraUploadList.addEventListener('click', function (ev) {
      self.onUploadListClick(ev);
    });
    on('btnCameraAssemble', function () { this.assembleCameraCube(); });
    on('btnCameraConfirmAsIs', function () { this.confirmCameraAsIsOrientation(); });
    on('btnCameraReset', function () { this.resetCameraFaces(); });
    if (this.el.cameraFile) this.el.cameraFile.addEventListener('change', function () {
      self.cameraFilesSelected(this.files);
      try { this.value = ''; } catch (e0) {}
    });
    if (this.el.speedSelect) this.el.speedSelect.addEventListener('change', function () {
      self.auto.speed = parseFloat(this.value) || 1;
    });
    if (this.el.solverSelect) this.el.solverSelect.addEventListener('change', function () {
      self.setSolverMethod(this.value, true);
    });

    window.addEventListener('resize', function () { self.renderer.resize(); });
    window.addEventListener('keydown', function (e) { self.keydown(e); });
    this.canvas.addEventListener('pointerdown', function (e) { self.pointerDown(e); });
    this.canvas.addEventListener('pointermove', function (e) { self.pointerMove(e); });
    this.canvas.addEventListener('pointerup', function (e) { self.pointerUp(e); });
    this.canvas.addEventListener('pointercancel', function (e) { self.pointerUp(e); });
    this.canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      self.view.distance += e.deltaY * 0.0018;
      if (self.view.distance < 4.4) self.view.distance = 4.4;
      if (self.view.distance > 13) self.view.distance = 13;
    }, { passive:false });
    this.canvas.addEventListener('dblclick', function (e) {
      e.preventDefault();
      self.view = { yaw:-0.62, pitch:0.42, distance:7.2 };
      self.selectedFace = null;
    });
    this.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  };

  CubeApp.prototype.easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };

  CubeApp.prototype.startMove = function (move, options) {
    options = options || {};
    var anim = RENDER.animationForMove(move);
    if (!anim) return false;
    var p = CM.parseMove(move);
    this.animation = {
      move:anim.move, p:p, axis:anim.axis, layer:anim.layer,
      target:anim.target, angle:0, start:performance.now(),
      duration: options.duration == null ? 140 : options.duration,
      options: options
    };
    this.playClick(p.face);
    return true;
  };

  CubeApp.prototype.requestMove = function (move, options) {
    options = options || {};
    if (this.animation) {
      if (options.source === 'manual' && this.queue.length >= 1) return false;
      this.queue.push({ move:move, options:options });
      return true;
    }
    return this.startMove(move, options);
  };

  CubeApp.prototype.startNextQueued = function () {
    if (this.animation || !this.queue.length) return;
    var item = this.queue.shift();
    this.startMove(item.move, item.options);
  };

  CubeApp.prototype.finishAnimation = function () {
    var a = this.animation;
    if (!a) return;
    this.animation = null;
    this.cube.applyMove(a.move);
    this.afterMove(a.move, a.options || {});
    if (a.options && typeof a.options.onComplete === 'function') a.options.onComplete();
    this.checkSolved();
    if (!this.animation) this.startNextQueued();
    this.updateHUD();
  };

  CubeApp.prototype.afterMove = function (move, options) {
    if (options.record) {
      this.undoStack.push(move);
      this.redoStack.length = 0;
      this.solveMoveCount++;
      this.moveLog.push(move);
    } else if (options.source === 'undo') {
      if (this.moveLog.length) this.moveLog.pop();
      this.solveMoveCount = Math.max(0, this.solveMoveCount - 1);
    } else if (options.source === 'redo') {
      this.undoStack.push(move);
      this.moveLog.push(move);
      this.solveMoveCount++;
    } else if (options.source === 'auto-back') {
      if (this.undoStack.length) this.undoStack.pop();
      if (this.moveLog.length) this.moveLog.pop();
      this.solveMoveCount = Math.max(0, this.solveMoveCount - 1);
    } else if (options.log !== false) {
      this.moveLog.push(move);
    }
    if (this.moveLog.length > 60) this.moveLog.splice(0, this.moveLog.length - 60);
  };

  CubeApp.prototype.tick = function (now) {
    if (this.animation) {
      var a = this.animation;
      var t = a.duration <= 0 ? 1 : (now - a.start) / a.duration;
      if (t >= 1) {
        this.finishAnimation();
      } else {
        a.angle = a.target * this.easeOut(Math.max(0, t));
      }
    }
    this.updateConfetti();
    this.renderer.draw(this.cube, {
      view:this.view,
      selectedFace:this.selectedFace,
      solved:this.cube.isSolved() && this.mode !== 'scramble',
      animation:this.animation ? { axis:this.animation.axis, layer:this.animation.layer, angle:this.animation.angle } : null,
      highlight:this.lessonHighlight(),
      confetti:this.confetti,
      now:now
    });
    if (now - this.lastHud > 120) {
      this.updateHUD();
      this.lastHud = now;
    }
    var self = this;
    requestAnimationFrame(function (t2) { self.tick(t2); });
  };

  CubeApp.prototype.startTimer = function () {
    if (this.timer.running) return;
    this.timer.running = true;
    this.timer.start = performance.now();
    this.timer.elapsed = 0;
  };
  CubeApp.prototype.stopTimer = function () {
    if (!this.timer.running) return;
    this.timer.elapsed = performance.now() - this.timer.start;
    this.timer.running = false;
  };
  CubeApp.prototype.elapsedNow = function () {
    return this.timer.running ? performance.now() - this.timer.start : this.timer.elapsed;
  };

  CubeApp.prototype.saveBest = function () {
    var t = Math.round(this.elapsedNow());
    var changed = false;
    if (t > 0 && (!this.bestTime || t < this.bestTime)) {
      this.bestTime = t;
      writeStore('cube3d.bestTime', t);
      changed = true;
    }
    if (this.solveMoveCount > 0 && (!this.bestMoves || this.solveMoveCount < this.bestMoves)) {
      this.bestMoves = this.solveMoveCount;
      writeStore('cube3d.bestMoves', this.solveMoveCount);
      changed = true;
    }
    return changed;
  };

  CubeApp.prototype.checkSolved = function () {
    if (this.mode === 'scramble') return;
    if (this.cube.isSolved()) {
      var wasRunning = this.timer.running;
      this.stopTimer();
      if (wasRunning) this.saveBest();
      this.mode = 'solved';
      this.selectedFace = null;
      this.auto.playing = false;
      this.auto.paused = false;
      if (wasRunning || this.confetti.length === 0) this.spawnConfetti();
      this.updateHUD();
    } else if (this.mode === 'solved') {
      this.mode = 'manual';
      if (!this.timer.running) this.startTimer();
    }
  };

  CubeApp.prototype.spawnConfetti = function () {
    var colors = ['#ffd93b','#e74c3c','#27ae60','#2f80ed','#f39c12','#f5f6f8','#a55eea'];
    for (var i = 0; i < 70; i++) {
      this.confetti.push({
        x:this.renderer.width * (0.25 + Math.random()*0.5),
        y:this.renderer.height * (0.35 + Math.random()*0.2),
        vx:(Math.random()-0.5)*3.6,
        vy:-2 - Math.random()*4.2,
        g:0.11 + Math.random()*0.08,
        size:3 + Math.random()*6,
        life:1,
        color:colors[Math.floor(Math.random()*colors.length)]
      });
    }
  };

  CubeApp.prototype.updateConfetti = function () {
    for (var i = this.confetti.length - 1; i >= 0; i--) {
      var p = this.confetti[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.g;
      p.life -= 0.008;
      if (p.life <= 0 || p.y > this.renderer.height + 40) this.confetti.splice(i, 1);
    }
  };

  CubeApp.prototype.randomScramble = function () {
    // Prefer a WCA "Random State" scramble (rule 4b3): draw one state uniformly
    // from the legal states, then turn it into a sequence that reaches it.
    // src/scramble.js exposes RandomState; if it is missing or gives up we keep
    // the legacy Random Moves draw below (20..25 turns, no same face twice).
    var RS = root.RandomState ||
      (typeof RandomState !== 'undefined' ? RandomState : null) ||
      (typeof window !== 'undefined' ? window.RandomState : null);
    if (RS && typeof RS.scramble === 'function') {
      try {
        var res = RS.scramble();
        var raw = res && res.moves;
        if (raw && raw.length) {
          // parseSequence is the single source of truth for notation, so the
          // names we hand back are guaranteed to be playable by the model.
          var moves = CM.parseSequence(raw.slice());
          if (moves.length >= 2) {
            this._scrambleKind = 'random-state';
            return moves;
          }
        }
      } catch (err) { /* fall back to Random Moves */ }
    }
    this._scrambleKind = 'random-moves';
    var faces = ['U','D','L','R','F','B'];
    var suffixes = ['', "'", '2'];
    var len = 20 + Math.floor(Math.random() * 6);
    var out = [];
    var prev = '';
    for (var i = 0; i < len; i++) {
      var f;
      do { f = faces[Math.floor(Math.random() * faces.length)]; } while (f === prev);
      prev = f;
      out.push(f + suffixes[Math.floor(Math.random() * suffixes.length)]);
    }
    return out;
  };

  CubeApp.prototype.scramble = function (seq) {
    if (this.mode === 'scramble') return;
    this.stopAuto();
    this.lastSolve = null;
    this.animation = null;
    this.queue = [];
    this.cube = new CM();
    this.undoStack = [];
    this.redoStack = [];
    this.moveLog = [];
    this.solveMoveCount = 0;
    this.timer.running = false;
    this.timer.elapsed = 0;
    this.selectedFace = null;
    this.confetti = [];
    var moves = [];
    this.scrambleWCA = false;
    if (seq) {
      try { moves = CM.parseSequence(seq); } catch (e) { this.toast('打乱序列无效'); return; }
    } else {
      moves = this.randomScramble();
      this.scrambleWCA = this._scrambleKind === 'random-state';
    }
    if (!moves.length) return;
    this.scrambleSeq = moves.slice();
    this.mode = 'scramble';
    this.skipScramble = false;
    if (this.el.btnSkip) this.el.btnSkip.classList.remove('hidden');
    if (this.el.stageNow) this.el.stageNow.textContent = '打乱完成前不计时';
    if (this.el.formulaNow) this.el.formulaNow.textContent = '';
    this.updateHUD();
    for (var i = 0; i < moves.length; i++) {
      var isLast = i === moves.length - 1;
      this.queue.push({
        move:moves[i],
        options:{
          source:'scramble', record:false, log:true, duration:70,
          onComplete:isLast ? this.finishScramble.bind(this) : null
        }
      });
    }
    this.startNextQueued();
  };

  CubeApp.prototype.finishScramble = function () {
    if (this.mode !== 'scramble') return;
    this.mode = 'manual';
    if (this.el.btnSkip) this.el.btnSkip.classList.add('hidden');
    if (this.el.stageNow) this.el.stageNow.textContent = '';
    if (this.el.formulaNow) this.el.formulaNow.textContent = '';
    this.startTimer();
    this.toast(this.scrambleWCA
      ? 'WCA 随机状态打乱：' + this.scrambleSeq.length + ' 步 · 计时开始'
      : '打乱完成，计时开始');
    this.updateHUD();
  };

  CubeApp.prototype.skipCurrentAnimation = function () {
    if (this.mode !== 'scramble') return;
    if (this.animation) {
      var a = this.animation;
      this.animation = null;
      this.cube.applyMove(a.move);
      this.moveLog.push(a.move);
    }
    while (this.queue.length) {
      var item = this.queue.shift();
      this.cube.applyMove(item.move);
      this.moveLog.push(item.move);
    }
    this.finishScramble();
  };

  CubeApp.prototype.stopAuto = function () {
    this.auto.playing = false;
    this.auto.paused = false;
    this.auto.steps = [];
    this.auto.index = 0;
    this.auto.single = false;
    this.auto.stepping = false;
    this.auto.target = null;
    this.lesson = null;
    this._lessonSig = '';
  };

  CubeApp.prototype.setSolverMethod = function (method, announce) {
    method = method === 'LBL' ? 'LBL' : 'CFOP';
    this.solverMethod = method;
    writeStore('cube3d.solverMethod', method);
    if (this.el.solverSelect) this.el.solverSelect.value = method;
    if (announce) this.toast(method === 'CFOP' ? '解法：CFOP（速拧）' : '解法：LBL（分层法）');
    this.updateHUD();
  };

  CubeApp.prototype.solveInfoText = function (info) {
    if (!info) return '—';
    var label = info.method || info.requested || '';
    if (info.fallbackReason) label = 'CFOP→LBL(回落)';
    if (info.error) return label + ' · 求解失败：' + info.error;
    if (info.solvedAlready) return label + ' · 已复原（0 步）';
    var g = { Cross: 0, F2L: 0, OLL: 0, PLL: 0 };
    var stages = info.stages || [];
    for (var i = 0; i < stages.length; i++) {
      var n = stages[i].name || '';
      var m = (stages[i].moves && stages[i].moves.length) || 0;
      if (n.indexOf('十字(白)') >= 0 || (n.indexOf('十字') >= 0 && n.indexOf('顶面') < 0)) g.Cross += m;
      else if (n.indexOf('F2L') >= 0 || n.indexOf('第一层') >= 0 || n.indexOf('中棱') >= 0) g.F2L += m;
      else if (n.indexOf('OLL') >= 0 || n.indexOf('顶面') >= 0) g.OLL += m;
      else if (n.indexOf('PLL') >= 0 || n.indexOf('顶层排列') >= 0) g.PLL += m;
      else g.F2L += m;
    }
    var parts = [];
    if (g.Cross) parts.push('Cross ' + g.Cross);
    if (g.F2L) parts.push('F2L ' + g.F2L);
    if (g.OLL) parts.push('OLL ' + g.OLL);
    if (g.PLL) parts.push('PLL ' + g.PLL);
    var shown = (typeof info.demoMoves === 'number' && info.demoMoves > 0) ? info.demoMoves : info.moves;
    var lenText = shown + ' 步' + (info.moves && shown !== info.moves ? '（精简 ' + info.moves + ' 步）' : '');
    return label + ' · ' + lenText + ' · ' + (parts.join(' / ') || '—');
  };

  CubeApp.prototype.updateSolveInfo = function () {
    var info = this.lastSolve;
    if (this.el.solveInfo) {
      this.el.solveInfo.textContent = this.solveInfoText(info);
      this.el.solveInfo.classList.toggle('warn', !!(info && (info.fallbackReason || info.error)));
    }
    if (this.el.solveWarn) {
      if (info && info.fallbackReason) {
        this.el.solveWarn.textContent = 'CFOP 求解失败 → 已回落 LBL：' + info.fallbackReason;
        this.el.solveWarn.classList.remove('hidden');
      } else {
        this.el.solveWarn.textContent = '';
        this.el.solveWarn.classList.add('hidden');
      }
    }
  };

  CubeApp.prototype.prepareAuto = function () {
    var state = this.cube.toState();
    var want = this.solverMethod;
    var used = want;
    var fallbackReason = null;
    var res = null;
    var primary = want === 'CFOP' ? CFOP : SOLVER;
    if (!primary) {
      fallbackReason = 'CFOP 模块未加载';
    } else {
      try { res = primary.solve(state); } catch (e) { res = { ok:false, reason: e && e.message ? e.message : String(e) }; }
    }
    if (want === 'CFOP' && (!res || !res.ok)) {
      fallbackReason = (res && res.reason) || fallbackReason || 'CFOP 返回未知错误';
      used = 'LBL';
      try { res = SOLVER.solve(state); } catch (e) { res = { ok:false, reason: e && e.message ? e.message : String(e) }; }
      this.toast('CFOP 求解失败，已自动回落到 LBL：' + fallbackReason);
    }
    if (!res || !res.ok) {
      this.lastSolve = {
        method: used, requested: want, moves: 0, stages: [],
        fallbackReason: fallbackReason, error: (res && res.reason) || '未知原因'
      };
      this.toast('求解失败：' + ((res && res.reason) || '未知原因'));
      this.updateHUD();
      return false;
    }
    if (!res.steps.length) {
      this.lastSolve = {
        method: used, requested: want, moves: 0, stages: res.stages || [],
        fallbackReason: fallbackReason, solvedAlready: true
      };
      this.toast('当前已经是复原状态');
      this.updateHUD();
      return false;
    }
    this.auto.index = 0;
    this.auto.single = false;
    this.auto.stepping = false;
    this.auto.playing = true;
    this.auto.paused = false;
    this.auto.target = null;
    if (this.el.speedSelect) this.auto.speed = parseFloat(this.el.speedSelect.value) || 1;
    this.mode = 'auto';
    this.selectedFace = null;
    this.confetti = [];
    // Teaching layer: pure derivation from the solve result, never changes it.
    this.lesson = null;
    try { if (LESSON) this.lesson = LESSON.build(this.cube, res, { method: used }); } catch (e) { this.lesson = null; }
    this._lessonSeq = (this._lessonSeq || 0) + 1;
    this._lessonSig = '';
    this.auto.lesson = this.lesson;
    // Issue #3 boundary contract: the lesson groups are built on the solver's
    // raw steps so every group starts and ends exactly at its stage boundary
    // (Cross done, F2L slot solved, OLL oriented, PLL placed).  The demo plays
    // that raw sequence; the simplified solution stays in res.moves / res.steps.
    var teachSeq = (this.lesson && this.lesson.sequence && this.lesson.sequence.length)
      ? this.lesson.sequence : res.steps;
    this.auto.steps = teachSeq;
    var demoStages = (res.rawStages && teachSeq === res.rawSteps) ? res.rawStages : (res.stages || []);
    this.lastSolve = {
      method: used, requested: want, moves: res.moves.length,
      demoMoves: teachSeq.length,
      stages: demoStages, fallbackReason: fallbackReason, error: null
    };
    if (!this.timer.running) this.startTimer();
    this.updateProgress();
    this.updateHUD();
    return true;
  };

  CubeApp.prototype.startAutoSolve = function () {
    if (this.mode === 'scramble' || this.animation) {
      this.toast('请等待当前转动结束');
      return;
    }
    this.stopAuto();
    if (!this.prepareAuto()) return;
    this.playNextAuto(false);
  };

  CubeApp.prototype.playNextAuto = function (single) {
    if (!this.auto.playing && !single) return;
    if (this.auto.paused && !single) return;
    if (this.auto.index >= this.auto.steps.length) {
      this.finishAuto();
      return;
    }
    var step = this.auto.steps[this.auto.index];
    if (this.el.stageNow) this.el.stageNow.textContent = step.stage || '';
    if (this.el.formulaNow) this.el.formulaNow.textContent = (step.move ? step.move + ' · ' : '') + (step.formula || '');
    this.updateLessonUI();
    this.updateHUD();
    var speed = this.auto.speed || 1;
    var self = this;
    this.requestMove(step.move, {
      source:'auto', record:true, duration:Math.max(16, Math.round(140 / speed)),
      onComplete:function () {
        self.auto.index++;
        self.updateProgress();
        if (single) {
          self.auto.playing = false;
          self.auto.paused = true;
          self.auto.single = false;
          self.mode = 'paused';
        } else if (self.auto.playing && !self.auto.paused) {
          self.playNextAuto(false);
        }
      }
    });
  };

  CubeApp.prototype.togglePause = function () {
    if (!this.auto.steps.length) {
      this.toast('先点击自动复原');
      return;
    }
    if (this.auto.playing && !this.auto.paused) {
      this.auto.paused = true;
      this.auto.stepping = false;
      this.mode = 'paused';
      this.toast('已暂停');
    } else if (this.auto.paused) {
      this.auto.paused = false;
      this.auto.stepping = false;
      this.auto.playing = true;
      this.mode = 'auto';
      this.toast('继续播放');
      if (!this.animation) this.playNextAuto(false);
    }
    this.updateHUD();
  };

  CubeApp.prototype.singleStep = function () {
    if (this.mode === 'scramble' || this.animation) return;
    if (!this.auto.steps.length || this.auto.index >= this.auto.steps.length) {
      this.stopAuto();
      if (!this.prepareAuto()) return;
    }
    this.auto.target = null;
    this.auto.stepping = true;
    this.auto.playing = true;
    this.auto.paused = true;
    this.mode = 'auto';
    this.playNextAuto(true);
  };

  // Step back one move (undo the last executed solver step).  Used by the
  // teaching controls; leaves the demo paused so "继续" can resume.
  CubeApp.prototype.autoStepBack = function () {
    if (this.mode === 'scramble') return false;
    if (this.animation) { this.toast('请等待当前转动结束'); return false; }
    if (!this.auto.steps.length || this.auto.index <= 0) { this.toast('已在解法开头'); return false; }
    this.auto.target = null;
    this.auto.index--;
    var step = this.auto.steps[this.auto.index];
    this.auto.playing = false;
    this.auto.paused = true;
    this.auto.stepping = true;
    this.auto.single = false;
    this.mode = 'paused';
    var self = this;
    this.requestMove(CM.invertMove(step.move), {
      source: 'auto-back', record: false, log: false,
      duration: Math.max(16, Math.round(110 / (this.auto.speed || 1))),
      onComplete: function () { self.updateProgress(); self.updateHUD(); }
    });
    this.updateProgress();
    this.updateHUD();
    return true;
  };

  // Jump the demo to the state right before step `target` (0..steps.length).
  CubeApp.prototype.jumpToStep = function (target) {
    if (this.mode === 'scramble') { this.toast('打乱中，请稍候'); return false; }
    if (this.animation) { this.toast('请等待当前转动结束'); return false; }
    var steps = this.auto.steps;
    if (!steps.length || !this.lesson) return false;
    target = Math.max(0, Math.min(steps.length, Number(target) | 0));
    this.auto.playing = false;
    this.auto.paused = true;
    this.auto.stepping = true;
    this.auto.single = false;
    this.mode = 'paused';
    this.auto.target = target;
    if (this.auto.index !== target) this.stepJump();
    else this.auto.target = null;
    this.updateHUD();
    return true;
  };

  CubeApp.prototype.stepJump = function () {
    if (this.animation || this.auto.target == null) return;
    var steps = this.auto.steps;
    var target = this.auto.target;
    if (this.auto.index === target) { this.auto.target = null; this.updateHUD(); return; }
    var forward = this.auto.index < target;
    var idx = forward ? this.auto.index : this.auto.index - 1;
    if (idx < 0 || idx >= steps.length) { this.auto.target = null; this.updateHUD(); return; }
    var move = forward ? steps[idx].move : CM.invertMove(steps[idx].move);
    var self = this;
    var speed = this.auto.speed || 1;
    this.requestMove(move, {
      source: forward ? 'auto' : 'auto-back', record: forward, log: forward,
      duration: Math.max(16, Math.round(70 / speed)),
      onComplete: function () {
        if (forward) self.auto.index++; else self.auto.index--;
        self.updateProgress();
        self.updateHUD();
        if (self.auto.target != null && self.auto.index !== self.auto.target && !self.animation) self.stepJump();
        else if (self.auto.target != null && self.auto.index === self.auto.target) { self.auto.target = null; self.updateHUD(); }
      }
    });
  };

  CubeApp.prototype.lessonView = function () {
    if (!this.lesson || !LESSON) return null;
    return LESSON.viewAt(this.lesson, this.auto.index);
  };

  CubeApp.prototype.lessonHighlight = function () {
    if (!this.lesson) return null;
    if (this.mode !== 'auto' && this.mode !== 'paused') return null;
    var view = this.lessonView();
    return view && view.highlight ? view.highlight : null;
  };

  CubeApp.prototype.finishAuto = function () {
    this.auto.playing = false;
    this.auto.paused = false;
    this.auto.single = false;
    this.auto.stepping = false;
    if (this.el.stageNow) this.el.stageNow.textContent = '自动演示完成';
    if (this.el.formulaNow) this.el.formulaNow.textContent = '';
    this.updateLessonUI();
    this.checkSolved();
    if (!this.cube.isSolved()) this.toast('自动演示结束，但魔方未复原');
    this.updateHUD();
  };

  CubeApp.prototype.undo = function () {
    if (this.mode === 'scramble' || this.animation) return;
    if (this.auto.playing || this.auto.paused) { this.toast('自动演示中不可撤销'); return; }
    if (!this.undoStack.length) { this.toast('没有可撤销的转动'); return; }
    var move = this.undoStack.pop();
    this.redoStack.push(move);
    this.mode = 'manual';
    this.requestMove(CM.invertMove(move), { source:'undo', record:false, duration:100 });
    this.updateHUD();
  };

  CubeApp.prototype.redo = function () {
    if (this.mode === 'scramble' || this.animation) return;
    if (this.auto.playing || this.auto.paused) { this.toast('自动演示中不可重做'); return; }
    if (!this.redoStack.length) { this.toast('没有可重做的转动'); return; }
    var move = this.redoStack.pop();
    this.mode = 'manual';
    this.requestMove(move, { source:'redo', record:false, duration:100 });
    this.updateHUD();
  };

  CubeApp.prototype.reset = function () {
    if (!window.confirm('确定重置到已复原状态？当前进度会丢失。')) return;
    this.stopAuto();
    this.lastSolve = null;
    this.animation = null;
    this.queue = [];
    this.cube = new CM();
    this.undoStack = [];
    this.redoStack = [];
    this.moveLog = [];
    this.solveMoveCount = 0;
    this.scrambleSeq = [];
    this.timer.running = false;
    this.timer.elapsed = 0;
    this.mode = 'solved';
    this.selectedFace = null;
    this.confetti = [];
    this.view = { yaw:-0.62, pitch:0.42, distance:7.2 };
    if (this.el.btnSkip) this.el.btnSkip.classList.add('hidden');
    if (this.el.stageNow) this.el.stageNow.textContent = '';
    if (this.el.formulaNow) this.el.formulaNow.textContent = '';
    this.toast('已重置');
    this.updateHUD();
  };

  CubeApp.prototype.manualMove = function (move) {
    if (this.mode === 'scramble') { this.toast('打乱中，请稍候'); return; }
    if (this.auto.playing || this.auto.paused) { this.toast('自动演示中，先暂停或完成演示'); return; }
    // Manual turn after a finished demo leaves the lesson behind.
    if (this.lesson) { this.lesson = null; this._lessonSig = ''; }
    if (this.animation && this.queue.length >= 1) return;
    if (this.cube.isSolved() && !this.timer.running) this.startTimer();
    this.mode = 'manual';
    this.selectedFace = null;
    this.requestMove(move, { source:'manual', record:true, duration:140 });
    this.updateHUD();
  };

  CubeApp.prototype.moveFace = function (face, dir) {
    this.manualMove(face + (dir === 'ccw' ? "'" : ''));
  };

  CubeApp.prototype.updateProgress = function () {
    var total = this.auto.steps.length;
    var idx = Math.min(this.auto.index, total);
    var pct = total ? (idx / total) * 100 : 0;
    if (this.el.progressBar) this.el.progressBar.style.width = pct.toFixed(2) + '%';
    if (this.el.progressText) this.el.progressText.textContent = idx + ' / ' + total;
  };

  CubeApp.prototype.updateHUD = function () {
    var status = '已复原';
    if (this.mode === 'scramble') status = '打乱中';
    else if (this.mode === 'auto') status = '自动演示';
    else if (this.mode === 'paused') status = '已暂停';
    else if (this.mode === 'manual') status = '手动';
    else if (this.mode === 'solved') status = '已复原';
    if (this.el.status) this.el.status.textContent = status;
    if (this.el.timer) this.el.timer.textContent = fmtTime(this.elapsedNow());
    if (this.el.moveCount) this.el.moveCount.textContent = String(this.solveMoveCount);
    if (this.el.bestTime) this.el.bestTime.textContent = this.bestTime ? fmtTime(this.bestTime) : '--:--';
    if (this.el.bestMoves) this.el.bestMoves.textContent = this.bestMoves ? String(this.bestMoves) : '--';
    if (this.el.recentMoves) {
      var recent = this.moveLog.slice(-8);
      this.el.recentMoves.textContent = recent.length ? recent.join(' ') : '—';
    }
    if (this.el.scrambleText) this.el.scrambleText.textContent = this.scrambleSeq.length ? this.scrambleSeq.join(' ') : '—';
    if (this.el.btnPause) this.el.btnPause.textContent = this.auto.paused ? '继续' : '暂停';
    if (this.el.btnSound) this.el.btnSound.textContent = this.soundOn ? '音效：开' : '音效：关';
    if (this.el.btnUndo) this.el.btnUndo.disabled = this.undoStack.length === 0;
    if (this.el.btnRedo) this.el.btnRedo.disabled = this.redoStack.length === 0;
    if (this.el.btnPrevStep) {
      this.el.btnPrevStep.disabled = !(this.auto.steps.length > 0 && this.auto.index > 0) || !!this.animation || this.mode === 'scramble';
    }
    if (this.el.stageBadge) {
      var hasStage = !!(this.el.stageNow && this.el.stageNow.textContent);
      this.el.stageBadge.classList.toggle('hidden', !hasStage);
    }
    this.updateSolveInfo();
    this.updateProgress();
    this.updateLessonUI();
  };

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  CubeApp.prototype.lessonFormulaHtml = function (lesson, view) {
    var grp = view.group;
    if (!grp) return '';
    var fm = grp.formulaMoves || [];
    if (!fm.length) return escHtml(grp.formula || grp.moves.join(' '));
    var step = view.step;
    var inside = !!(step && step.groupIndex === grp.index);
    var cur = inside ? step.tokenIndex : -1;
    var out = [];
    for (var i = 0; i < fm.length; i++) {
      var cls = 'tok';
      if (inside) {
        if (i < cur) cls += ' done';
        else if (i === cur) cls += ' cur';
      } else if (view.stepIndex >= grp.to) cls += ' done';
      out.push('<span class="' + cls + '">' + escHtml(fm[i]) + '</span>');
    }
    return out.join(' ');
  };

  // Teaching panel: phase chips, current group (title / description / target
  // pieces / formula tokens), clickable group list and step list.  Pure DOM
  // rendering over CubeLesson.viewAt(); does nothing when the panel is absent.
  CubeApp.prototype.updateLessonUI = function () {
    var el = this.el || {};
    var panel = el.lessonPanel;
    if (!panel) return;
    var lesson = this.lesson;
    var show = !!(lesson && lesson.groups && lesson.groups.length);
    var sig = show ? [this._lessonSeq || 0, this.auto.index, this.mode].join('|') : 'none';
    if (sig === this._lessonSig) return;
    this._lessonSig = sig;
    if (panel.classList) panel.classList.toggle('hidden', !show);
    if (!show) return;
    var view = this.lessonView();
    if (!view) return;
    if (el.lessonHead) el.lessonHead.textContent = (lesson.method === 'LBL' ? 'LBL' : 'CFOP') + ' \u6559\u5b66';
    if (el.lessonProgress) el.lessonProgress.textContent = view.stepIndex + ' / ' + view.total;
    if (el.lessonPhases) {
      var ph = [];
      for (var i = 0; i < view.phases.length; i++) {
        var p = view.phases[i];
        var cnt = p.present ? (p.doneSteps + '/' + p.steps) : '\u8df3\u8fc7';
        ph.push('<span class="phase-chip ' + p.state + '" data-phase="' + p.phase + '"><b>' +
          escHtml(p.label) + '</b><i>' + cnt + '</i></span>');
      }
      el.lessonPhases.innerHTML = ph.join('');
    }
    var grp = view.group;
    if (el.lessonTitle) {
      var title = grp ? grp.title : '';
      if (grp && grp.caseName && title.indexOf(grp.caseName) < 0) title += ' · ' + grp.caseName;
      el.lessonTitle.textContent = title;
    }
    if (el.lessonDesc) el.lessonDesc.textContent = grp ? (grp.desc || '') : '';
    if (el.lessonTarget) {
      el.lessonTarget.textContent = (grp && grp.targets && grp.targets.label) ? ('\u76ee\u6807\u5757\uff1a' + grp.targets.label) : '';
    }
    if (el.lessonFormula) el.lessonFormula.innerHTML = this.lessonFormulaHtml(lesson, view);
    var self = this;
    if (el.lessonGroups) {
      var gh = [];
      for (var g = 0; g < lesson.groups.length; g++) {
        var G = lesson.groups[g];
        var st = view.stepIndex >= G.to ? 'done' : (view.stepIndex >= G.from ? 'active' : 'todo');
        gh.push('<button type="button" class="grp ' + st + '" data-from="' + G.from + '"><span class="grp-t">' +
          escHtml(G.title) + '</span><span class="grp-m">' + G.moves.length + ' \u6b65</span></button>');
      }
      el.lessonGroups.innerHTML = gh.join('');
      var gbtns = el.lessonGroups.querySelectorAll ? el.lessonGroups.querySelectorAll('button[data-from]') : [];
      for (var b = 0; b < gbtns.length; b++) {
        gbtns[b].addEventListener('click', function (ev) {
          ev.preventDefault();
          self.jumpToStep(Number(this.getAttribute('data-from')));
        });
      }
    }
    if (el.lessonSteps) {
      var sh = [];
      if (grp) {
        for (var k = 0; k < grp.stepIndexes.length; k++) {
          var si = grp.stepIndexes[k];
          var S = lesson.steps[si];
          var stc = si < view.stepIndex ? 'done' : (si === view.stepIndex ? 'active' : 'todo');
          sh.push('<button type="button" class="st ' + stc + '" data-step="' + si + '"><i>' + (k + 1) + '/' +
            grp.stepIndexes.length + '</i> ' + escHtml(S ? S.move : '') + '</button>');
        }
      }
      el.lessonSteps.innerHTML = sh.join('');
      var sbtns = el.lessonSteps.querySelectorAll ? el.lessonSteps.querySelectorAll('button[data-step]') : [];
      for (var q = 0; q < sbtns.length; q++) {
        sbtns[q].addEventListener('click', function (ev) {
          ev.preventDefault();
          self.jumpToStep(Number(this.getAttribute('data-step')));
        });
      }
    }
  };

  CubeApp.prototype.toast = function (msg) {
    var t = this.el.toast;
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    if (this._toastTimer) clearTimeout(this._toastTimer);
    var self = this;
    this._toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  };

  CubeApp.prototype.showHelp = function (show) {
    if (this.el.helpModal) this.el.helpModal.classList.toggle('hidden', !show);
  };

  CubeApp.prototype.ensureAudio = function () {
    if (this.audioCtx) return this.audioCtx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.audioCtx = new AC();
    } catch (e) { this.audioCtx = null; }
    return this.audioCtx;
  };

  CubeApp.prototype.playClick = function (face) {
    if (!this.soundOn) return;
    var ac = this.ensureAudio();
    if (!ac) return;
    try {
      if (ac.state === 'suspended') ac.resume();
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      var freq = { U:520, D:440, R:390, L:350, F:300, B:260 }[face] || 360;
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.08, ac.currentTime + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.07);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(ac.currentTime);
      osc.stop(ac.currentTime + 0.08);
    } catch (e) {}
  };

  CubeApp.prototype.toggleSound = function () {
    this.soundOn = !this.soundOn;
    if (this.soundOn) this.playClick('U');
    this.updateHUD();
  };

  // Issue #4 follow-up A: lightweight shutter sound for a successful capture.
  // Data URL (no network), toggleable, and silently degraded when Audio is
  // missing or blocked by the browser's autoplay policy - sound is never the
  // only feedback (visual feedback is always applied by cameraCaptureFeedback).
  var CAMERA_SHUTTER_SRC = 'data:audio/wav;base64,UklGRtwBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YbgBAADfdCHMz46dO6pXOalqkI9TWFFHfrJRhHyJWYdrhIt+dG2ffIJggGFqfnlnhG6CbpSMlHB3bXeLdHOPdIpxfHt7iH+Hf4eJfoaGe3h5fnmAhX+FgoJ9goR7hX17hIKDf3t+e317gHyDgX6DfH59f35/gYKAgX+BgIF+gH+BgH+BgH9+gIGBfn9+gICAf39/gH+AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIBGRrOTwJi8bpVls29dmmyIhmx0c2eTi4WVbGldWqKkipyCf39jkXeIk3SBhI6LeIBxf5KScYGEc493dICAiIp6hoGAgn58ioaEiIJ2eoZ8iIN9f3d/eHyHeoKCgoSFfn57gXx8hYGCgHyEgXuEf4B+f4J9fH6DfYCCgICAfn+CgYB/goKCgH9+foF+gYCBgIGAgYCAgX9+gIGBfoB/gH6Af4B/gYB/gH9/gIB/f4CAgH9/gH9/gH9/gH9/f4B/f4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';

  CubeApp.prototype.cameraSoundEnabled = function () {
    var cam = this.camera;
    if (!cam) return this.soundOn !== false;
    return cam.sound !== false && this.soundOn !== false;
  };

  CubeApp.prototype.toggleCameraSound = function () {
    var cam = this.camera;
    if (!cam) return false;
    cam.sound = cam.sound === false ? true : false;
    this.renderCameraUI();
    return cam.sound !== false;
  };

  CubeApp.prototype.playCameraShutter = function () {
    if (!this.cameraSoundEnabled()) return false;
    try {
      var A = (typeof window !== 'undefined' && window.Audio) ? window.Audio :
        (typeof Audio !== 'undefined' ? Audio : null);
      if (A) {
        var a = new A(CAMERA_SHUTTER_SRC);
        try { a.volume = 0.35; } catch (ev) {}
        var p = a.play ? a.play() : null;
        if (p && typeof p.catch === 'function') p.catch(function () {});
        return true;
      }
    } catch (e) {}
    try {
      var ac = this.ensureAudio && this.ensureAudio();
      if (!ac) return false;
      if (ac.state === 'suspended' && ac.resume) {
        var rp = ac.resume();
        if (rp && typeof rp.catch === 'function') rp.catch(function () {});
      }
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = 'square';
      if (osc.frequency && osc.frequency.setValueAtTime) osc.frequency.setValueAtTime(1200, ac.currentTime);
      else if (osc.frequency) osc.frequency.value = 1200;
      gain.gain.setValueAtTime(0.0001, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.05, ac.currentTime + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.05);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(ac.currentTime);
      osc.stop(ac.currentTime + 0.06);
      return true;
    } catch (e2) {}
    return false;
  };

  // Brief visual + optional sound feedback tied to a real capture/store event.
  // kind: 'ok' (auto-accepted), 'review' (needs explicit confirmation),
  // 'fail' (not stored as valid).  Only 'ok' plays the success shutter sound.
  CubeApp.prototype.cameraCaptureFeedback = function (face, kind, opts) {
    opts = opts || {};
    var cam = this.camera;
    if (!cam) return null;
    kind = kind === 'ok' ? 'ok' : (kind === 'review' ? 'review' : 'fail');
    var soundPlayed = false;
    if (kind === 'ok' && opts.sound !== false) soundPlayed = this.playCameraShutter();
    var rec = { face: face || '', kind: kind, covered: !!opts.covered, at: Date.now(), soundPlayed: soundPlayed };
    if (opts.reason) rec.reason = String(opts.reason);
    cam.lastFeedback = rec;
    if (!cam.feedbackLog) cam.feedbackLog = [];
    cam.feedbackLog.push(rec);
    if (cam.feedbackLog.length > 24) cam.feedbackLog.shift();
    var el = this.el || {};
    var cls = kind === 'ok' ? 'flash-ok' : (kind === 'review' ? 'flash-review' : 'flash-fail');
    var btnCls = kind === 'ok' ? 'shot-ok' : (kind === 'review' ? 'shot-review' : 'shot-fail');
    var btnText = kind === 'ok' ? (opts.covered ? '✓ 已更新' : '✓ 已采集') : (kind === 'review' ? '! 待确认' : '✗ 未通过');
    var flash = el.cameraFlash;
    if (flash && flash.classList) {
      flash.classList.remove('show', 'fail', 'warn');
      if (kind === 'review') flash.classList.add('warn');
      else if (kind === 'fail') flash.classList.add('fail');
      try { if (flash.offsetWidth) flash.offsetWidth; } catch (e0) {}
      flash.classList.add('show');
    }
    var box = el.cameraGuideBox;
    if (box && box.classList) {
      box.classList.remove('flash-ok', 'flash-review', 'flash-fail');
      box.classList.add(cls);
    }
    var btn = el.btnCameraShot;
    if (btn) {
      if (btn._cube3dBaseText == null) btn._cube3dBaseText = btn.textContent || '拍摄当前面';
      if (btn.classList) {
        btn.classList.remove('shot-ok', 'shot-review', 'shot-fail');
        btn.classList.add(btnCls);
      }
      btn.textContent = btnText;
    }
    if (this._camFeedbackTimer) clearTimeout(this._camFeedbackTimer);
    var self = this;
    this._camFeedbackTimer = setTimeout(function () {
      if (flash && flash.classList) flash.classList.remove('show', 'fail', 'warn');
      if (box && box.classList) box.classList.remove('flash-ok', 'flash-review', 'flash-fail');
      if (btn) {
        if (btn.classList) btn.classList.remove('shot-ok', 'shot-review', 'shot-fail');
        btn.textContent = btn._cube3dBaseText || '拍摄当前面';
      }
      self._camFeedbackTimer = null;
    }, 620);
    if (this._camFeedbackTimer && this._camFeedbackTimer.unref) this._camFeedbackTimer.unref();
    return rec;
  };

  CubeApp.prototype.pointerDown = function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.drag = {
      id:e.pointerId, sx:e.clientX, sy:e.clientY, x:e.clientX, y:e.clientY, moved:false
    };
    if (this.canvas.setPointerCapture) {
      try { this.canvas.setPointerCapture(e.pointerId); } catch (err) {}
    }
  };

  CubeApp.prototype.pointerMove = function (e) {
    if (!this.drag || this.drag.id !== e.pointerId) return;
    var dx = e.clientX - this.drag.x;
    var dy = e.clientY - this.drag.y;
    this.drag.x = e.clientX;
    this.drag.y = e.clientY;
    var tx = e.clientX - this.drag.sx, ty = e.clientY - this.drag.sy;
    if (tx*tx + ty*ty > 18) this.drag.moved = true;
    if (!this.drag.moved) return;
    this.view.yaw += dx * 0.0075;
    this.view.pitch += dy * 0.0075;
    if (this.view.pitch > 1.25) this.view.pitch = 1.25;
    if (this.view.pitch < -1.25) this.view.pitch = -1.25;
  };

  CubeApp.prototype.pointerUp = function (e) {
    if (!this.drag || this.drag.id !== e.pointerId) return;
    var drag = this.drag;
    this.drag = null;
    if (drag.moved || this.animation) return;
    var rect = this.canvas.getBoundingClientRect();
    var x = e.clientX - rect.left;
    var y = e.clientY - rect.top;
    var hit = this.renderer.hitTest(x, y);
    if (hit && hit.type === 'button') {
      this.selectedFace = hit.face;
      this.moveFace(hit.face, hit.dir);
      return;
    }
    if (hit && hit.type === 'face') {
      this.selectedFace = hit.face;
      this.updateHUD();
      return;
    }
    this.selectedFace = null;
    this.updateHUD();
  };

  // ---------------------------------------------------------------------
  // Physical cube camera input (Issue #4): getUserMedia preview, guided
  // six-face capture, 3x3 sticker recognition + manual correction, upload /
  // built-in synthetic fallback and six-face legality-checked assembly.
  // Every DOM access is defensive so the flow is unit-testable under Node.
  // ---------------------------------------------------------------------
  var CAMERA_FACES = ['U', 'D', 'F', 'B', 'L', 'R'];
  var CAMERA_DEMO_SEQ = ['D', 'F2', 'L2', 'D', 'B2', 'U', 'B2', 'R2', 'B2', 'D', 'R2', 'D',
    'R2', 'U2', 'B2', 'L', 'F', "D'", 'L2', 'R', 'B', 'R2', "U'", 'L2'];

  CubeApp.prototype.cameraSupported = function () {
    return !!(typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  };

  CubeApp.prototype.cameraSetStatus = function (msg) {
    this.camera.status = msg || '';
    if (this.el.cameraStatus) this.el.cameraStatus.textContent = this.camera.status;
  };

  CubeApp.prototype.cameraErrorMessage = function (err) {
    var name = (err && (err.name || err.code)) || '';
    var msg = (err && err.message) || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return '摄像头权限被拒绝：请在浏览器地址栏允许摄像头权限后重试，或改用「上传 6 张照片」/「内置模拟样例」。';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return '未检测到摄像头：请连接摄像头后重试，或改用「上传 6 张照片」/「内置模拟样例」。';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return '摄像头被其他程序占用或无法读取：请关闭占用摄像头的程序后重试，或改用「上传 6 张照片」/「内置模拟样例」。';
    }
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
      return '摄像头不支持请求的分辨率：请重试，或改用「上传 6 张照片」/「内置模拟样例」。';
    }
    if (name === 'SecurityError') {
      return '当前页面不是安全上下文（需要 HTTPS 或 localhost），无法使用摄像头：请改用「上传 6 张照片」/「内置模拟样例」。';
    }
    return '无法打开摄像头' + (name ? '（' + name + '）' : '') +
      '：请检查浏览器权限与设备，或改用「上传 6 张照片」/「内置模拟样例」。' + (msg ? ' ' + msg : '');
  };

  CubeApp.prototype.stopCameraStream = function () {
    var cam = this.camera;
    if (cam.stream && cam.stream.getTracks) {
      try {
        var tracks = cam.stream.getTracks();
        for (var i = 0; i < tracks.length; i++) tracks[i].stop();
      } catch (e) {}
    }
    cam.stream = null;
    this.cameraAutoStop();
    if (this.el.cameraVideo) {
      try { this.el.cameraVideo.pause(); } catch (e2) {}
      try { this.el.cameraVideo.srcObject = null; } catch (e3) {}
    }
  };

  CubeApp.prototype.openCamera = function () {
    if (this.mode === 'scramble' || this.animation) { this.toast('请等待当前转动结束'); return; }
    if (this.auto.playing || this.auto.paused) {
      this.stopAuto();
      this.mode = this.cube.isSolved() ? 'solved' : 'manual';
      this.updateHUD();
    }
    var cam = this.camera;
    cam.open = true;
    cam.errors = [];
    cam.justAssembled = false;
    cam.assembling = false;
    this.cameraAutoReset('open');
    if (this.el.cameraModal) this.el.cameraModal.classList.remove('hidden');
    if (this.el.btnCameraShot) this.el.btnCameraShot.disabled = true;
    this.renderCameraUI();
    // getUserMedia requires a secure context (HTTPS or localhost).  Prefer
    // window.isSecureContext; on older browsers that lack it fall back to the
    // protocol/host check.
    var secure = true;
    try {
      if (typeof window !== 'undefined') {
        if (window.isSecureContext === false) secure = false;
        else if (window.isSecureContext === undefined && window.location) {
          var proto = String(window.location.protocol || '');
          var host = String(window.location.hostname || '');
          var isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
          if (proto === 'http:' && !isLocal) secure = false;
        }
      }
    } catch (e) { secure = true; }
    if (!this.cameraSupported()) {
      this.cameraSetStatus('当前环境无法使用摄像头（需要 HTTPS/localhost 且浏览器支持 getUserMedia，通过 file:// 直接打开时通常不可用）。可改用「上传 6 张照片」或「内置模拟样例」。');
      this.renderCameraUI();
      return;
    }
    if (!secure) {
      this.cameraSetStatus('当前页面不是安全上下文（需要 HTTPS 或 localhost），无法使用摄像头。可改用「上传 6 张照片」或「内置模拟样例」。');
      this.renderCameraUI();
      return;
    }
    this.cameraSetStatus('正在请求摄像头权限…（如浏览器弹出提示请点击允许）');
    this.startCameraStream();
  };

  CubeApp.prototype.startCameraStream = function () {
    var self = this;
    var cam = this.camera;
    if (!this.cameraSupported()) return;
    this.stopCameraStream();
    if (this.el.btnCameraShot) this.el.btnCameraShot.disabled = true;
    var md = navigator.mediaDevices;
    function onStream(stream) {
      if (!self.camera.open) {
        try {
          var ts = stream.getTracks();
          for (var i = 0; i < ts.length; i++) ts[i].stop();
        } catch (e0) {}
        return;
      }
      cam.stream = stream;
      self.cameraAutoCapabilities(stream);
      var v = self.el.cameraVideo;
      if (v) {
        try {
          v.srcObject = stream;
          if (v.addEventListener && !v._cube3dGuideBound) {
            v._cube3dGuideBound = true;
            v.addEventListener('loadedmetadata', function () { self.updateCameraGuideBox(); });
          }
          var p = v.play && v.play();
          if (p && p.catch) p.catch(function () {});
        } catch (e1) {}
        self.updateCameraGuideBox();
      }
      if (self.el.btnCameraShot) self.el.btnCameraShot.disabled = false;
      self.cameraSetStatus('摄像头已开启（' + (cam.facing === 'user' ? '前置，预览未镜像（按引导摆正魔方即可）' : '后置') +
        '）：请按引导依次展示 6 个面；对准取景框并保持稳定会自动拍摄（也可点「拍摄当前面」手动拍摄）。可点「切换摄像头」切换前后镜头。');
      self.cameraAutoReset('stream');
      var ac0 = self.cameraAutoEnsure();
      ac0.burstDelayMs = 45;
      ac0.state = ac0.enabled ? 'armed' : 'idle';
      if (!ac0.enabled) self.cameraAutoSetLive('disabled', CAMERA_AUTO_LIVE_TEXT.disabled, 'info');
      else self.cameraAutoSetLive('searching', '自动拍摄已开启：' + CAMERA_AUTO_LIVE_TEXT.searching, 'info');
      self.cameraAutoStart();
      self.renderCameraUI();
    }
    function onError(err, tried) {
      var name = err && err.name;
      if (!tried && (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError')) {
        attempt({ audio: false, video: true }, true);
        return;
      }
      if (self.el.btnCameraShot) self.el.btnCameraShot.disabled = true;
      self.cameraSetStatus(self.cameraErrorMessage(err));
      self.renderCameraUI();
    }
    function attempt(constraints, tried) {
      var req;
      try { req = md.getUserMedia(constraints); } catch (e) { onError(e, tried); return; }
      if (!req || !req.then) { onError({ name: 'NotSupportedError' }, tried); return; }
      req.then(onStream, function (err) { onError(err, tried); });
    }
    attempt({
      audio: false,
      video: { facingMode: { ideal: cam.facing }, width: { ideal: 1280 }, height: { ideal: 720 } }
    }, false);
  };

  CubeApp.prototype.closeCamera = function () {
    this.camera.open = false;
    this.stopCameraStream();
    this.camera.lastDiagnostics = null;
    this.camera.asIsConfirm = null;
    if (this.el.btnCameraShot) this.el.btnCameraShot.disabled = true;
    if (this.el.btnCameraConfirmAsIs) this.el.btnCameraConfirmAsIs.hidden = true;
    if (this.el.cameraModal) this.el.cameraModal.classList.add('hidden');
  };

  // Align the CSS guide square with the region scanFrame samples: a centred
  // square of 62% of the video's shorter side (defaultGuideRect).  The stage
  // has a 4:3 aspect ratio and the video uses object-fit: contain, so the
  // displayed video rectangle is computed from the stream's aspect ratio.
  CubeApp.prototype.updateCameraGuideBox = function () {
    var el = this.el || {};
    var v = el.cameraVideo, box = el.cameraGuideBox;
    if (!v || !box || !box.style || !this.camera.stream) return;
    var vw = v.videoWidth || 0, vh = v.videoHeight || 0;
    if (!vw || !vh) return;
    var stageAR = 4 / 3;
    var a = vw / vh;
    var fw = 1, fh = 1;
    if (a >= stageAR) { fw = 1; fh = stageAR / a; }
    else { fh = 1; fw = a / stageAR; }
    var dispW = fw, dispH = fh * 0.75; // stage height = 0.75 * stage width
    var side = 0.62 * Math.min(dispW, dispH);
    box.style.width = (side * 100).toFixed(2) + '%';
    box.style.height = (side / 0.75 * 100).toFixed(2) + '%';
  };

  CubeApp.prototype.switchCamera = function () {
    this.camera.facing = this.camera.facing === 'environment' ? 'user' : 'environment';
    if (!this.cameraSupported()) {
      this.cameraSetStatus('当前环境无法使用摄像头。可改用「上传 6 张照片」或「内置模拟样例」。');
      return;
    }
    this.cameraSetStatus('正在切换摄像头（' + (this.camera.facing === 'environment' ? '后置' : '前置') + '）…');
    this.startCameraStream();
  };
﻿
  // ---------------------------------------------------------------------
  // Auto framing & quality-gated capture (Issue #7)
  // ---------------------------------------------------------------------
  // The live preview is analysed on every tick (CubeCamera.liveFrameReport):
  // face detection, alignment against the same guide rectangle used for
  // capture, perspective, sharpness, exposure, glare and occlusion.  Only a
  // sustained run of `ready` frames (stableNeed, default 6) triggers a short
  // burst (burst frames, best score selected - frames are never averaged),
  // which then goes through the existing scanFrame three-state gate.  A
  // software armed/triggered/cooldown/locked state machine prevents the same
  // face from being captured twice in a row; presenting the next face (or
  // moving the target away and back) re-arms.  Manual capture stays available
  // as the recovery entry point.  All of this is device-agnostic; it has only
  // been verified with synthetic frames / simulated video streams, not on a
  // real phone camera.
  var CAMERA_AUTO_LIVE_TEXT = {
    idle: '等待摄像头画面…',
    disabled: '自动拍摄已关闭：点击「自动拍摄：开」开启，或手动点「拍摄当前面」。',
    searching: '寻找魔方：请把要采集的一个面放入取景框',
    clipped: '魔方太靠边缘：请把整个面移到取景框内',
    'move-closer': '离远一点：请靠近一些，让魔方面占满取景框',
    'move-back': '太近了：请离远一些',
    center: '请把魔方面移到取景框中央',
    perspective: '角度太斜：请正对魔方面',
    blur: '画面模糊：请保持手机稳定并稍等对焦',
    dark: '光线太暗：请增加照明或换到明亮处',
    bright: '光线过亮/过曝：请避开强光或降低曝光',
    occluded: '有遮挡或反光：请移开手指/调整角度',
    glare: '反光过强：请调整角度避开反光',
    'wrong-face': '当前画面中心色与要采集的面不符：请确认展示的面（或调整 Front/Up 配色方案）',
    ready: '可拍摄：请保持稳定',
    capturing: '已就绪，正在自动拍摄…',
    captured: '已自动采集 ✓',
    review: '已采集但置信度不足：请在下方确认或重拍',
    locked: '本面已采集：请移开并展示下一面',
    cooldown: '已拍摄，请稍候…',
    done: '六面已采集完成 ✓：请点击「校验并载入 3D」',
    'no-frame': '无法读取预览帧：请检查摄像头画面，或手动点「拍摄当前面」'
  };
  var CAMERA_AUTO_LEVEL = {
    idle: 'info', disabled: 'info', searching: 'info', 'no-frame': 'warn',
    clipped: 'warn', 'move-closer': 'warn', 'move-back': 'warn', center: 'warn', perspective: 'warn',
    blur: 'warn', dark: 'warn', bright: 'warn', occluded: 'warn', glare: 'warn', 'wrong-face': 'bad',
    ready: 'ready', capturing: 'ready', captured: 'ready', review: 'warn', locked: 'ready',
    cooldown: 'info', done: 'ready', unstable: 'warn'
  };

  CubeApp.prototype.cameraAutoEnsure = function () {
    var cam = this.camera;
    if (!cam) return null;
    var ac = cam.autoCapture;
    if (!ac || typeof ac !== 'object') ac = cam.autoCapture = {};
    if (ac.enabled == null) ac.enabled = true;
    if (ac.state == null) ac.state = 'idle';
    if (ac.stableCount == null) ac.stableCount = 0;
    if (ac.stableNeed == null) ac.stableNeed = 6;
    if (ac.tickMs == null) ac.tickMs = 120;
    if (ac.previewSide == null) ac.previewSide = 240;
    if (ac.captureSide == null) ac.captureSide = 360;
    if (ac.burst == null) ac.burst = 3;
    if (ac.burstDelayMs == null) ac.burstDelayMs = 0;
    if (ac.cooldownTicks == null) ac.cooldownTicks = 8;
    if (ac.cooldown == null) ac.cooldown = 0;
    if (ac.unlockAfter == null) ac.unlockAfter = 4;
    if (ac.awayTicks == null) ac.awayTicks = 0;
    if (ac.lockedFace === undefined) ac.lockedFace = null;
    if (ac.stableCentre === undefined) ac.stableCentre = null;
    if (ac.triggerCount == null) ac.triggerCount = 0;
    if (ac.skipped == null) ac.skipped = 0;
    if (!ac.history) ac.history = [];
    return ac;
  };

  // Feature-detect camera track capabilities (never assume support): focus /
  // exposure / white-balance continuous modes are only requested when the
  // track reports them; failures (sync throw or rejected promise) are
  // swallowed and recorded in cam.capabilities.errors.
  CubeApp.prototype.cameraAutoCapabilities = function (stream) {
    var cam = this.camera;
    var out = {
      hasCapabilities: false, focusMode: null, exposureMode: null, whiteBalanceMode: null,
      zoom: null, wanted: {}, applied: [], errors: []
    };
    try {
      var tracks = stream && stream.getVideoTracks ? stream.getVideoTracks() : (stream && stream.getTracks ? stream.getTracks() : []);
      var track = tracks && tracks.length ? tracks[0] : null;
      if (track && typeof track.getCapabilities === 'function') {
        var caps = track.getCapabilities() || {};
        out.hasCapabilities = true;
        out.focusMode = caps.focusMode ? caps.focusMode.slice() : null;
        out.exposureMode = caps.exposureMode ? caps.exposureMode.slice() : null;
        out.whiteBalanceMode = caps.whiteBalanceMode ? caps.whiteBalanceMode.slice() : null;
        out.zoom = caps.zoom ? { min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step } : null;
        var want = {};
        if (out.focusMode && out.focusMode.indexOf('continuous') >= 0) want.focusMode = 'continuous';
        if (out.exposureMode && out.exposureMode.indexOf('continuous') >= 0) want.exposureMode = 'continuous';
        if (out.whiteBalanceMode && out.whiteBalanceMode.indexOf('continuous') >= 0) want.whiteBalanceMode = 'continuous';
        out.wanted = want;
        var keys = Object.keys(want);
        if (keys.length && typeof track.applyConstraints === 'function') {
          try {
            var p = track.applyConstraints({ advanced: [want] });
            if (p && typeof p.catch === 'function') {
              p.catch(function (e) { out.errors.push(String((e && e.name) || e)); });
            }
            out.applied = keys;
          } catch (e2) { out.errors.push(String((e2 && e2.name) || e2)); }
        }
      }
    } catch (e) { out.errors.push(String((e && e.name) || e)); }
    cam.capabilities = out;
    return out;
  };

  CubeApp.prototype.cameraAutoSetLive = function (code, text, level) {
    var ac = this.cameraAutoEnsure();
    if (!ac) return;
    ac.lastStatus = { code: code || '', text: text || '', level: level || 'info', at: Date.now() };
    var el = this.el || {};
    if (el.cameraLiveStatus) {
      if (el.cameraLiveStatus.textContent !== text) {
        try { el.cameraLiveStatus.textContent = text || ''; } catch (e) {}
      }
      if (el.cameraLiveStatus.classList) {
        var lv = ['live-ready', 'live-warn', 'live-bad', 'live-info'];
        for (var i = 0; i < lv.length; i++) el.cameraLiveStatus.classList.remove(lv[i]);
        el.cameraLiveStatus.classList.add('live-' + (level || 'info'));
      }
    }
    var box = el.cameraGuideBox;
    if (box && box.classList) {
      var bc = ['live-ready', 'live-warn', 'live-bad'];
      for (var j = 0; j < bc.length; j++) box.classList.remove(bc[j]);
      if (level === 'ready') box.classList.add('live-ready');
      else if (level === 'bad') box.classList.add('live-bad');
      else if (level === 'warn') box.classList.add('live-warn');
    }
  };

  CubeApp.prototype.cameraAutoReset = function (reason) {
    var ac = this.cameraAutoEnsure();
    if (!ac) return;
    ac.stableCount = 0;
    ac.stableCentre = null;
    ac.lockedFace = null;
    ac.awayTicks = 0;
    ac.cooldown = 0;
    ac.state = (this.camera && this.camera.stream && ac.enabled) ? 'armed' : 'idle';
    ac.lastResetReason = reason || '';
  };

  CubeApp.prototype.cameraAutoStart = function () {
    var self = this;
    var ac = this.cameraAutoEnsure();
    if (!ac || this._camAutoTimer) return;
    if (typeof setInterval !== 'function') return;
    var interval = ac.tickMs || 120;
    this._camAutoTimer = setInterval(function () {
      try { self.cameraAutoTick(); } catch (e) {}
    }, interval);
    if (this._camAutoTimer && this._camAutoTimer.unref) this._camAutoTimer.unref();
  };

  CubeApp.prototype.cameraAutoStop = function () {
    if (this._camAutoTimer) {
      try { clearInterval(this._camAutoTimer); } catch (e) {}
      this._camAutoTimer = null;
    }
    var ac = this.cameraAutoEnsure();
    if (!ac) return;
    ac.state = 'idle';
    ac.stableCount = 0;
    ac.stableCentre = null;
    ac.awayTicks = 0;
    ac.cooldown = 0;
    ac.lastReport = null;
    if (ac.enabled && ac.lastStatus) ac.lastStatus = null;
    var el = this.el || {};
    if (el.cameraGuideBox && el.cameraGuideBox.classList) {
      el.cameraGuideBox.classList.remove('live-ready', 'live-warn', 'live-bad');
    }
    if (el.cameraLiveStatus) {
      if (el.cameraLiveStatus.classList) {
        var lv = ['live-ready', 'live-warn', 'live-bad', 'live-info'];
        for (var i = 0; i < lv.length; i++) el.cameraLiveStatus.classList.remove(lv[i]);
      }
      if (!ac.enabled) el.cameraLiveStatus.textContent = CAMERA_AUTO_LIVE_TEXT.disabled;
      else el.cameraLiveStatus.textContent = '';
    }
  };

  CubeApp.prototype.toggleCameraAuto = function () {
    var ac = this.cameraAutoEnsure();
    if (!ac) return false;
    ac.enabled = !ac.enabled;
    ac.stableCount = 0;
    ac.stableCentre = null;
    ac.lockedFace = null;
    ac.awayTicks = 0;
    ac.cooldown = 0;
    ac.state = ac.enabled && this.camera.stream ? 'armed' : 'idle';
    if (!ac.enabled) this.cameraAutoSetLive('disabled', CAMERA_AUTO_LIVE_TEXT.disabled, 'info');
    else if (this.camera.stream) this.cameraAutoSetLive('searching', '自动拍摄已开启：' + CAMERA_AUTO_LIVE_TEXT.searching, 'info');
    else this.cameraAutoSetLive('idle', CAMERA_AUTO_LIVE_TEXT.idle, 'info');
    this.renderCameraUI();
    return ac.enabled;
  };

  // One preview analysis + state machine step.  Deterministic and synchronous
  // except for the optional burst delay (burstDelayMs > 0 in the browser).
  CubeApp.prototype.cameraAutoTick = function () {
    var cam = this.camera;
    if (!cam) return null;
    var ac = this.cameraAutoEnsure();
    if (!ac) return null;
    ac.ticks = (ac.ticks || 0) + 1;
    if (ac.cooldown > 0) ac.cooldown--;
    var v = this.el && this.el.cameraVideo;
    var hasStream = !!(cam.stream && v && v.videoWidth > 0 && v.videoHeight > 0);
    if (!ac.enabled) {
      ac.state = 'idle';
      ac.stableCount = 0;
      this.cameraAutoSetLive('disabled', CAMERA_AUTO_LIVE_TEXT.disabled, 'info');
      return { state: 'idle', report: null, triggered: false, stored: false, enabled: false };
    }
    if (!cam.open || !hasStream) {
      ac.state = 'idle';
      ac.stableCount = 0;
      this.cameraAutoSetLive('idle', CAMERA_AUTO_LIVE_TEXT.idle, 'info');
      return { state: 'idle', report: null, triggered: false, stored: false };
    }
    var face = cam.activeFace;
    var missing = [];
    for (var i = 0; i < CAMERA_FACES.length; i++) if (!cam.faces[CAMERA_FACES[i]]) missing.push(CAMERA_FACES[i]);
    if (!missing.length) {
      ac.state = 'locked';
      ac.stableCount = 0;
      this.cameraAutoSetLive('done', CAMERA_AUTO_LIVE_TEXT.done, 'ready');
      return { state: 'locked', report: null, triggered: false, stored: false, done: true };
    }
    if (ac.lockedFace && ac.lockedFace !== face) {
      ac.lockedFace = null;
      ac.awayTicks = 0;
      ac.stableCount = 0;
      ac.stableCentre = null;
    }
    if (ac.cooldown > 0) {
      ac.state = 'cooldown';
      this.cameraAutoSetLive('cooldown', CAMERA_AUTO_LIVE_TEXT.cooldown, 'info');
      return { state: 'cooldown', report: null, triggered: false, stored: false };
    }
    var frame = this.cameraGrabFrame(ac.previewSide);
    if (!frame.ok) {
      ac.state = 'idle';
      ac.stableCount = 0;
      this.cameraAutoSetLive('no-frame', CAMERA_AUTO_LIVE_TEXT['no-frame'], 'warn');
      return { state: 'idle', report: null, triggered: false, stored: false, error: frame.error };
    }
    if (!CAMERA || !CAMERA.liveFrameReport) return null;
    var report = CAMERA.liveFrameReport(frame.data, frame.width, frame.height, {
      face: face, whiteBalance: cam.whiteBalance || null
    });
    ac.lastReport = report;
    var wrongFace = !!(report.centreColor && report.centreColor !== face &&
      report.centreConfidence >= 0.6 && report.unknownCells === 0 && !report.blurred);
    if (ac.lockedFace === face) {
      if (!report.ready && !wrongFace) ac.awayTicks++; else ac.awayTicks = 0;
      if (ac.awayTicks >= ac.unlockAfter) {
        ac.lockedFace = null;
        ac.awayTicks = 0;
        ac.stableCount = 0;
        ac.stableCentre = null;
        ac.state = 'armed';
        return { state: 'armed', report: report, triggered: false, stored: false, unlocked: true };
      }
      ac.state = 'locked';
      var lentry = cam.faces[face];
      var isReview = !!(lentry && (lentry.status === 'review' || lentry.needsConfirm));
      var lcode = isReview ? 'review' : 'locked';
      this.cameraAutoSetLive(lcode, CAMERA_AUTO_LIVE_TEXT[lcode], isReview ? 'warn' : 'ready');
      return { state: 'locked', report: report, triggered: false, stored: false, code: lcode };
    }
    if (!report.ready || wrongFace) {
      var code = wrongFace ? 'wrong-face' : report.status;
      var level = CAMERA_AUTO_LEVEL[code] || 'info';
      var text = CAMERA_AUTO_LIVE_TEXT[code] || ('当前状态：' + code);
      if (code === 'wrong-face') {
        var zhW = (CAMERA && CAMERA.COLOR_ZH) ? CAMERA.COLOR_ZH : {};
        text = '当前画面中心色识别为 ' + report.centreColor + '（' + (zhW[report.centreColor] || '') +
          '），与要采集的 ' + face + ' 面（' + (zhW[face] || '') + '）不符：请换面或调整 Front/Up 配色方案';
      } else if (code === 'occluded') {
        text += '（未识别 ' + report.unknownCells + ' 格 / 混合 ' + report.mixedCells + ' 格）';
      } else if (code === 'glare') {
        text += '（反光 ' + report.glareCells + ' 格）';
      }
      ac.stableCount = 0;
      ac.stableCentre = null;
      ac.state = 'armed';
      this.cameraAutoSetLive(code, text, level);
      return { state: 'armed', report: report, triggered: false, stored: false, code: code, stableCount: 0 };
    }
    var ctr = report.centreColor || face;
    if (ac.stableCentre == null) ac.stableCentre = ctr;
    if (ac.stableCentre === ctr) ac.stableCount++;
    else { ac.stableCentre = ctr; ac.stableCount = 1; }
    ac.state = 'armed';
    var need = ac.stableNeed || 6;
    if (ac.stableCount < need) {
      this.cameraAutoSetLive('ready', '可拍摄：请保持稳定（' + ac.stableCount + '/' + need + '）…', 'ready');
      return { state: 'armed', report: report, triggered: false, stored: false, code: 'ready', stableCount: ac.stableCount };
    }
    ac.state = 'triggered';
    ac.stableCount = 0;
    this.cameraAutoSetLive('capturing', CAMERA_AUTO_LIVE_TEXT.capturing, 'ready');
    ac.lastTriggerResult = null;
    var res = this.cameraAutoCapture(face, report, frame);
    return res || { state: ac.state, report: report, triggered: true, stored: false, pending: ac.state === 'triggered' };
  };

  // Short burst around the trigger point: grab up to `burst` frames, analyse
  // each independently and keep the best-scoring READY frame (frames are never
  // averaged).  If none of the burst frames is ready the capture is aborted
  // (nothing is stored) and the loop cools down before re-arming.
  CubeApp.prototype.cameraAutoCapture = function (face, previewReport, previewFrame) {
    var self = this;
    var cam = this.camera;
    var ac = this.cameraAutoEnsure();
    ac.state = 'triggered';
    var burstN = Math.max(1, Math.min(5, ac.burst | 0 || 3));
    var frames = [];
    var attempts = 0;
    function step() {
      attempts++;
      var f = self.cameraGrabFrame(ac.captureSide || 360);
      if (f.ok) {
        var rep = (CAMERA && CAMERA.liveFrameReport)
          ? CAMERA.liveFrameReport(f.data, f.width, f.height, { face: face, whiteBalance: cam.whiteBalance || null }) : null;
        if (rep) frames.push({ frame: f, report: rep });
      }
      if (attempts < burstN) {
        if (ac.burstDelayMs > 0 && typeof setTimeout === 'function') {
          var t = setTimeout(step, ac.burstDelayMs);
          if (t && t.unref) t.unref();
          return;
        }
        step();
        return;
      }
      self.cameraAutoFinalize(face, previewReport, previewFrame, frames);
    }
    step();
    if (ac.lastTriggerResult) return ac.lastTriggerResult;
    return { state: ac.state, triggered: true, stored: false, pending: ac.state === 'triggered' };
  };

  CubeApp.prototype.cameraAutoFailureStage = function (report, scan, entry) {
    if (entry && entry.ok) return null;
    if (scan && (scan.status === 'review' || scan.needsConfirm)) return 'colour-confidence';
    if (!report) return 'frame';
    if (report.status === 'searching') return 'face-detect';
    if (report.status === 'clipped' || report.status === 'move-closer' || report.status === 'move-back' ||
        report.status === 'center' || report.status === 'perspective') return 'geometry';
    if (report.status === 'blur') return 'focus';
    if (report.status === 'dark' || report.status === 'bright') return 'exposure';
    if (report.status === 'occluded' || report.status === 'glare') return 'occlusion-glare';
    if (scan && scan.centerMismatch) return 'orientation-face-id';
    if (scan && scan.warnings && scan.warnings.length) return 'colour-classification';
    if (report.unknownCells > 0 || report.mixedCells > 0) return 'sampling';
    if (entry && !entry.centerOk) return 'orientation-face-id';
    return 'cubie-assembly';
  };

  CubeApp.prototype.cameraAutoRecordDiagnostics = function (diag, framesKeep) {
    var cam = this.camera;
    var ac = this.cameraAutoEnsure();
    cam.lastDiagnostics = {
      face: diag.face, at: diag.at, source: 'auto', burst: diag.burst,
      selectedIndex: diag.selectedIndex, preview: diag.preview, captured: diag.captured,
      scan: diag.scan || null, stored: diag.stored, failureStage: diag.failureStage,
      frames: framesKeep
    };
    var scores = [];
    for (var i = 0; i < diag.burst.length; i++) scores.push(diag.burst[i].score);
    ac.history.push({
      face: diag.face, at: diag.at, selectedIndex: diag.selectedIndex, burstScores: scores,
      previewStatus: diag.preview ? diag.preview.status : null,
      capturedStatus: diag.captured ? diag.captured.status : null,
      stored: diag.stored, failureStage: diag.failureStage
    });
    if (ac.history.length > 12) ac.history.shift();
  };

  CubeApp.prototype.cameraAutoFinalize = function (face, previewReport, previewFrame, frames) {
    var cam = this.camera;
    var ac = this.cameraAutoEnsure();
    var best = null, bestIdx = -1;
    var burstSummary = [];
    for (var b = 0; b < frames.length; b++) {
      var rp = frames[b].report;
      burstSummary.push({
        score: rp ? rp.score : null,
        status: rp ? rp.status : 'no-frame',
        ready: !!(rp && rp.ready),
        sharpness: rp ? rp.sharpness.ratio : null
      });
      if (!rp || !rp.ready) continue;
      if (!best || rp.score > best.report.score) { best = frames[b]; bestIdx = b; }
    }
    var diag = {
      face: face, at: Date.now(), source: 'auto', burst: burstSummary, selectedIndex: bestIdx,
      preview: previewReport ? {
        status: previewReport.status, score: previewReport.score, sizeRatio: previewReport.sizeRatio,
        offset: previewReport.offset, aspect: previewReport.aspect, sharpness: previewReport.sharpness,
        meanLuma: previewReport.meanLuma, overexposed: previewReport.overexposed,
        unknownCells: previewReport.unknownCells, mixedCells: previewReport.mixedCells,
        glareCells: previewReport.glareCells, centreColor: previewReport.centreColor,
        centreConfidence: previewReport.centreConfidence, colors: previewReport.colors,
        samples: previewReport.samples, quad: previewReport.quad, rect: previewReport.rect
      } : null,
      captured: null,
      scan: null,
      stored: null,
      failureStage: null
    };
    var framesKeep = {
      preview: previewFrame ? { width: previewFrame.width, height: previewFrame.height, bytes: previewFrame.data.length } : null,
      captured: best ? { width: best.frame.width, height: best.frame.height, bytes: best.frame.data.length } : null,
      previewData: previewFrame || null,
      capturedData: best ? best.frame : null
    };
    if (!best) {
      ac.state = 'cooldown';
      ac.cooldown = ac.cooldownTicks;
      ac.lockedFace = null;
      ac.stableCount = 0;
      ac.stableCentre = null;
      ac.skipped++;
      diag.failureStage = 'stability';
      diag.stored = { ok: false, status: 'aborted', reason: 'burst-no-ready' };
      this.cameraAutoRecordDiagnostics(diag, framesKeep);
      this.cameraAutoSetLive('cooldown', '自动拍摄已取消：触发瞬间画面变化或不够清晰，请保持稳定后重试。', 'warn');
      ac.lastTriggerResult = { state: ac.state, triggered: true, stored: false, reason: 'burst-no-ready', face: face, report: previewReport, diag: diag };
      return ac.lastTriggerResult;
    }
    diag.captured = {
      status: best.report.status, score: best.report.score, ready: best.report.ready,
      sizeRatio: best.report.sizeRatio, offset: best.report.offset, aspect: best.report.aspect,
      sharpness: best.report.sharpness, meanLuma: best.report.meanLuma, overexposed: best.report.overexposed,
      unknownCells: best.report.unknownCells, mixedCells: best.report.mixedCells, glareCells: best.report.glareCells,
      centreColor: best.report.centreColor, centreConfidence: best.report.centreConfidence,
      colors: best.report.colors, samples: best.report.samples, quad: best.report.quad, rect: best.report.rect
    };
    ac.triggerCount++;
    ac.lastCaptureAt = diag.at;
    cam.lastScanEntry = null;
    this.applyCapturedFrame(face, best.frame.data, best.frame.width, best.frame.height, 'camera', {
      quad: best.report.quad, auto: true, rejectFail: true
    });
    var entry = cam.faces[face] || null;
    var se = cam.lastScanEntry || null;
    diag.scan = se ? {
      ok: !!se.ok, status: se.status,
      colors: se.colors ? se.colors.slice() : null,
      confidences: se.confidences ? se.confidences.slice() : null,
      uncertain: se.uncertain ? se.uncertain.slice() : null,
      lowConfidence: (se.lowConfidence || []).slice(),
      centerMismatch: !!se.centerMismatch,
      warnings: (se.warnings || []).slice()
    } : null;
    diag.stored = entry ? { ok: !!entry.ok, status: entry.status, source: entry.source }
      : { ok: false, status: 'rejected', reason: cam.lastFeedback ? (cam.lastFeedback.reason || 'scan-fail') : 'scan-fail' };
    diag.failureStage = this.cameraAutoFailureStage(best.report, diag.scan, entry);
    ac.stableCount = 0;
    ac.stableCentre = null;
    ac.cooldown = ac.cooldownTicks;
    if (entry && entry.ok) {
      ac.state = cam.stream ? 'armed' : 'idle';
      ac.lockedFace = null;
      var nextFace = this.cameraNextFace(face);
      this.cameraAutoSetLive('captured', face + ' 面已自动采集 ✓ ' +
        (nextFace ? ('请展示下一面 ' + nextFace + '…') : '六面已齐：请点击「校验并载入 3D」'), 'ready');
      ac.lastTriggerResult = { state: ac.state, triggered: true, stored: true, ok: true, face: face, report: best.report, diag: diag };
    } else if (entry) {
      var isRev = entry.status === 'review' || !!entry.needsConfirm;
      ac.state = 'locked';
      ac.lockedFace = face;
      this.cameraAutoSetLive(isRev ? 'review' : 'locked', CAMERA_AUTO_LIVE_TEXT[isRev ? 'review' : 'locked'], isRev ? 'warn' : 'ready');
      ac.lastTriggerResult = { state: ac.state, triggered: true, stored: true, ok: false, review: isRev, face: face, report: best.report, diag: diag };
    } else {
      ac.state = 'cooldown';
      ac.lockedFace = null;
      ac.lastTriggerResult = { state: ac.state, triggered: true, stored: false, ok: false, face: face, report: best.report, diag: diag };
    }
    this.cameraAutoRecordDiagnostics(diag, framesKeep);
    return ac.lastTriggerResult;
  };

  // Read-only summary of the latest auto capture (per-stage diagnostics) and
  // the in-memory pipeline artifacts kept for the most recent capture
  // (preview frame, captured frame, samples, per-cell colours/confidence).
  CubeApp.prototype.cameraDiagnostics = function () {
    var cam = this.camera;
    var ac = this.cameraAutoEnsure();
    var d = cam.lastDiagnostics || null;
    var out = {
      auto: {
        enabled: ac.enabled, state: ac.state, stableCount: ac.stableCount, stableNeed: ac.stableNeed,
        triggerCount: ac.triggerCount, skipped: ac.skipped, cooldown: ac.cooldown,
        lockedFace: ac.lockedFace,
        lastStatus: ac.lastStatus ? { code: ac.lastStatus.code, text: ac.lastStatus.text } : null
      },
      capabilities: cam.capabilities || null,
      last: null,
      history: (ac.history || []).slice(-6)
    };
    if (d) {
      out.last = {
        face: d.face, at: d.at, source: d.source, burst: d.burst, selectedIndex: d.selectedIndex,
        preview: d.preview, captured: d.captured, scan: d.scan, stored: d.stored,
        failureStage: d.failureStage,
        frames: d.frames ? { preview: d.frames.preview, captured: d.frames.captured } : null
      };
    }
    return out;
  };

  // ---------------------------------------------------------------------
  // Front/Up centre-colour scheme (Issue #5).  cam.scheme = {front, up} is
  // the confirmed orientation of the physical cube: Front (green by default)
  // and Up (white by default) are colour tokens; the other four viewer-slot
  // centres are derived from the built-in standard WCA colour scheme
  // (opposite pairs U-D / F-B / L-R, right-handed).  Viewer slots are always
  // U, D, F, B, L, R (positions relative to the user); each slot's face
  // identity (centre-colour token) and guide-up direction follow the scheme.
  // ---------------------------------------------------------------------
  var CAMERA_SLOT_ZH = { U: '上', D: '下', F: '前', B: '后', L: '左', R: '右' };

  CubeApp.prototype.cameraSchemeState = function () {
    var s = (this.camera && this.camera.scheme) || {};
    var colors = (CAMERA && CAMERA.COLORS) ? CAMERA.COLORS : CAMERA_FACES;
    var front = colors.indexOf(s.front) >= 0 ? s.front : 'F';
    var up = colors.indexOf(s.up) >= 0 ? s.up : 'U';
    if (CAMERA && CAMERA.isAdjacentCenters && !CAMERA.isAdjacentCenters(front, up)) { front = 'F'; up = 'U'; }
    var centers = (CAMERA && CAMERA.schemeCenterTokens) ? CAMERA.schemeCenterTokens(front, up) : null;
    if (!centers) centers = { U: 'U', D: 'D', F: 'F', B: 'B', L: 'L', R: 'R' };
    var order = [centers.U, centers.D, centers.F, centers.B, centers.L, centers.R];
    return { front: front, up: up, centers: centers, order: order };
  };

  CubeApp.prototype.cameraGuideUp = function (face) {
    var st = this.cameraSchemeState();
    if (CAMERA && CAMERA.schemeGuideUp) return CAMERA.schemeGuideUp(face, st.front, st.up);
    return (CAMERA && CAMERA.GUIDE_UP && CAMERA.GUIDE_UP[face]) || 'U';
  };

  CubeApp.prototype.cameraGuideText = function (face) {
    var zh = (CAMERA && CAMERA.COLOR_ZH) ? CAMERA.COLOR_ZH : {};
    if (!CAMERA || !CAMERA.GUIDE_TEXT) return '';
    if (!CAMERA.schemeGuideUp) return CAMERA.GUIDE_TEXT[face] || '';
    var st = this.cameraSchemeState();
    var upTok = CAMERA.schemeGuideUp(face, st.front, st.up);
    return (zh[face] || face) + '色面朝向摄像头，' + (zh[upTok] || upTok) + '色（' + upTok + '）朝上';
  };

  CubeApp.prototype.cameraSlotOfToken = function (token) {
    var st = this.cameraSchemeState();
    for (var i = 0; i < CAMERA_FACES.length; i++) {
      if (st.centers[CAMERA_FACES[i]] === token) return CAMERA_FACES[i];
    }
    return token;
  };

  CubeApp.prototype.cameraHasScanData = function () {
    var cam = this.camera;
    if (!cam) return false;
    if (cam.uploads && cam.uploads.length) return true;
    if (cam.whiteBalance) return true;
    if (cam.faces) {
      for (var i = 0; i < CAMERA_FACES.length; i++) if (cam.faces[CAMERA_FACES[i]]) return true;
    }
    return false;
  };

  // Apply a Front/Up colour scheme.  Front and Up must be different and
  // adjacent centres (never opposite).  If scan data already exists the first
  // call only warns (schemeConfirm) - a second call with the same pair
  // explicitly resets the stale faces/uploads/white balance before applying,
  // so old data is never silently remapped to a different orientation.
  CubeApp.prototype.setCameraScheme = function (front, up, opts) {
    var cam = this.camera;
    var zh = (CAMERA && CAMERA.COLOR_ZH) ? CAMERA.COLOR_ZH : {};
    opts = opts || {};
    front = front ? String(front).toUpperCase() : front;
    up = up ? String(up).toUpperCase() : up;
    if (!CAMERA || !CAMERA.isAdjacentCenters || !CAMERA.isAdjacentCenters(front, up)) {
      cam.schemeConfirm = null;
      cam.errors = ['配色方案无效：Front（前）与 Up（上）必须是不同且相邻的中心颜色（不能互为相对面，如 U/D、F/B、L/R）；当前为 Front=' + front + ' / Up=' + up + '。'];
      this.cameraSetStatus('配色方案无效：Front 与 Up 必须是不同且相邻的中心颜色，请重新选择。');
      this.renderCameraUI();
      return false;
    }
    var cur = this.cameraSchemeState();
    if (cur.front === front && cur.up === up && !opts.force) {
      cam.scheme = { front: front, up: up };
      cam.schemeConfirm = null;
      cam.errors = [];
      this.cameraSetStatus('配色方案未变化：Front=' + front + '（' + (zh[front] || '') + '）、Up=' + up + '（' + (zh[up] || '') + '）。');
      this.renderCameraUI();
      return true;
    }
    var hasData = this.cameraHasScanData();
    var pending = cam.schemeConfirm;
    if (hasData && !opts.force && !(pending && pending.front === front && pending.up === up)) {
      cam.schemeConfirm = { front: front, up: up };
      cam.errors = ['已有扫描数据：切换配色方案（Front=' + front + ' / Up=' + up + '）会改变六面身份映射并清空已采集的六面结果与待确认照片。若确认重置并应用，请再次点击「应用方案」；或先点「清空」再切换。'];
      this.cameraSetStatus('已有扫描数据：再次点击「应用方案」将清空已采集结果并切换到 Front=' + front + ' / Up=' + up + '，不会静默重映射旧数据。');
      this.renderCameraUI();
      return false;
    }
    cam.scheme = { front: front, up: up };
    cam.schemeConfirm = null;
    cam.errors = [];
    if (hasData) {
      cam.faces = { U: null, D: null, F: null, B: null, L: null, R: null };
      cam.uploads = [];
      cam.whiteBalance = null;
    }
    var st = this.cameraSchemeState();
    cam.activeFace = st.centers.U;
    this.cameraAutoReset('scheme');
    var planText = [];
    for (var i = 0; i < CAMERA_FACES.length; i++) {
      var slot = CAMERA_FACES[i];
      planText.push((CAMERA_SLOT_ZH[slot] || slot) + ' ' + slot + '=' + st.centers[slot] + '（' + (zh[st.centers[slot]] || '') + '）');
    }
    this.cameraSetStatus('配色方案已应用（标准配色，Front=' + front + ' ' + (zh[front] || '') + '，Up=' + up + ' ' + (zh[up] || '') + '）：' +
      planText.join('、') + (hasData ? '。已重置此前采集的六面数据与待确认照片。' : '。六面中心格将由该方案自动填充并固定。'));
    this.renderCameraUI();
    return true;
  };

  CubeApp.prototype.applyCameraSchemeFromUI = function () {
    var st = this.cameraSchemeState();
    var fEl = this.el && this.el.cameraSchemeFront;
    var uEl = this.el && this.el.cameraSchemeUp;
    var front = (fEl && fEl.value) ? String(fEl.value).toUpperCase() : st.front;
    var up = (uEl && uEl.value) ? String(uEl.value).toUpperCase() : st.up;
    return this.setCameraScheme(front, up);
  };

  CubeApp.prototype.selectCameraFace = function (face) {
    if (CAMERA_FACES.indexOf(face) < 0) return;
    this.camera.activeFace = face;
    this.camera.errors = [];
    this.cameraAutoReset('face');
    // Selecting a face that already has a result starts locked (no accidental
    // overwrite); moving the target away re-arms it for an explicit re-capture.
    if (this.camera.faces[face]) this.cameraAutoEnsure().lockedFace = face;
    this.renderCameraUI();
  };

  CubeApp.prototype.cameraNextFace = function (afterFace) {
    var cam = this.camera;
    var order = this.cameraSchemeState().order;
    var start = order.indexOf(afterFace);
    for (var k = 1; k <= order.length; k++) {
      var f = order[(start + k) % order.length];
      if (f !== afterFace && !cam.faces[f]) return f;
    }
    return null;
  };

  // Read one frame from the live <video> into a canvas at `maxSide` (longest
  // side capped; the full frame aspect ratio is preserved, never the CSS
  // display size).  Shared by manual captureFace() and the Issue #7 auto
  // framing loop so preview analysis and capture agree on geometry.
  CubeApp.prototype.cameraGrabFrame = function (maxSide) {
    var cam = this.camera;
    var v = this.el && this.el.cameraVideo;
    if (!cam || !cam.stream || !v || !v.videoWidth || !v.videoHeight) return { ok: false, error: 'video-not-ready' };
    if (typeof document === 'undefined' || !document.createElement) return { ok: false, error: 'no-document' };
    var sw = v.videoWidth, sh = v.videoHeight;
    var scale = Math.min(1, (maxSide || 360) / Math.max(sw, sh));
    var w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
    var cv = document.createElement('canvas');
    if (!cv || !cv.getContext) return { ok: false, error: 'no-canvas' };
    cv.width = w; cv.height = h;
    var ctx = cv.getContext('2d');
    if (!ctx) return { ok: false, error: 'no-2d-context' };
    try { ctx.drawImage(v, 0, 0, w, h); } catch (e) { return { ok: false, error: 'draw-failed' }; }
    var img;
    try { img = ctx.getImageData(0, 0, w, h); } catch (e2) { return { ok: false, error: 'getimagedata-failed' }; }
    return { ok: true, data: img.data, width: w, height: h };
  };

  var CAMERA_FRAME_ERROR_TEXT = {
    'video-not-ready': '摄像头画面尚未就绪：请确认已授权并等待预览出现；也可改用「上传 6 张照片」或「内置模拟样例」。',
    'no-document': '当前环境无法读取视频帧，请改用「上传 6 张照片」。',
    'no-canvas': '当前浏览器无法读取视频帧，请改用「上传 6 张照片」。',
    'no-2d-context': '当前浏览器无法读取视频帧，请改用「上传 6 张照片」。',
    'draw-failed': '无法绘制视频帧，请改用「上传 6 张照片」。',
    'getimagedata-failed': '无法读取视频像素，请改用「上传 6 张照片」。'
  };

  CubeApp.prototype.captureFace = function () {
    var cam = this.camera;
    var face = cam.activeFace;
    var f = this.cameraGrabFrame(360);
    if (!f.ok) {
      this.cameraSetStatus(CAMERA_FRAME_ERROR_TEXT[f.error] || '无法读取视频帧，请改用「上传 6 张照片」。');
      this.cameraCaptureFeedback(face, 'fail', { reason: f.error });
      return false;
    }
    var ok = this.applyCapturedFrame(face, f.data, f.width, f.height, 'camera', { detect: false });
    var ac = this.cameraAutoEnsure();
    ac.stableCount = 0;
    ac.stableCentre = null;
    ac.cooldown = ac.cooldownTicks;
    var entry = cam.faces[face];
    ac.lockedFace = (entry && !entry.ok) ? face : null;
    ac.state = ac.enabled && cam.stream ? 'armed' : 'idle';
    return ok;
  };

  CubeApp.prototype.retakeCameraFace = function () {
    var cam = this.camera;
    cam.justAssembled = false;
    cam.asIsConfirm = null;
    var f = cam.activeFace;
    cam.faces[f] = null;
    cam.errors = [];
    this.cameraAutoReset('retake');
    var zh = (CAMERA && CAMERA.COLOR_ZH) ? CAMERA.COLOR_ZH : {};
    this.cameraSetStatus('已清除 ' + f + ' 面：请重新展示 ' + f + ' 面（' + (zh[f] || '') + '）并拍摄，或上传图片 / 使用模拟样例。');
    this.renderCameraUI();
  };

  CubeApp.prototype.resetCameraFaces = function () {
    var cam = this.camera;
    cam.justAssembled = false;
    cam.assembling = false;
    cam.asIsConfirm = null;
    cam.faces = { U: null, D: null, F: null, B: null, L: null, R: null };
    cam.uploads = [];
    cam.whiteBalance = null;
    cam.errors = [];
    cam.schemeConfirm = null;
    cam.activeFace = this.cameraSchemeState().centers.U;
    cam.lastDiagnostics = null;
    this.cameraAutoReset('reset');
    this.cameraSetStatus('已清空六面识别结果与待确认照片，请重新采集（当前配色方案保持不变）。');
    this.renderCameraUI();
  };

  // Issue #6 follow-up: every app path stores flat 9-cell arrays in
  // cam.faces[f].colors / photoColors / confidences / uncertain (scanFrame
  // returns flat model order; cameraCellClick writes flat indices).  Accept an
  // equivalent 3x3 nested grid too (CubeCamera.flattenFace) so externally
  // assembled face entries (repro harnesses / manual tooling) cannot trip the
  // length-9 guards in auto-rotate, confirm, edit and assemble.  Returns a
  // fresh flat array, or null when the input is not a 9-cell grid.
  CubeApp.prototype.cameraFlatGrid = function (v) {
    if (!v) return null;
    if (CAMERA && typeof CAMERA.flattenFace === 'function') {
      var f = CAMERA.flattenFace(v);
      if (f && f.length === 9) return f.slice();
    }
    if (Array.isArray(v) && v.length === 9 && !Array.isArray(v[0])) return v.slice();
    return null;
  };

  // Normalise one scanFrame() result into the per-face entry shape used by the
  // scan UI (shared by camera captures and accepted upload photos).
  CubeApp.prototype.cameraEntryFromScan = function (res, source) {
    return {
      colors: res.colors.slice(),
      photoColors: res.photoColors.slice(),
      ok: !!res.ok,
      status: res.status || (res.ok ? 'ok' : 'fail'),
      needsConfirm: !!res.needsConfirm,
      lowConfidence: (res.lowConfidence || []).slice(),
      centerOk: !!res.centerOk,
      blurred: !!res.blurred,
      warnings: (res.warnings || []).slice(),
      confidences: (res.confidences || []).slice(),
      uncertain: (res.uncertain || []).slice(),
      centerFixed: !!res.centerFixed,
      visualCenter: res.visualCenter || null,
      centerMismatch: !!res.centerMismatch,
      candidates: res.candidates || null,
      calibrationResolved: !!res.calibrationResolved,
      source: source || 'camera',
      // Orientation provenance (Issue #4 P0 2026-12-31 reviews, P1-A follow-up):
      //   The in-plane orientation (roll) of a scanned face is only verifiable
      //   when the capture path itself constrains it.  The on-screen guide
      //   (a square box + a text hint "green face up" etc.) is NOT an
      //   observable roll marker in the sampled 3x3 grid: a live camera photo
      //   of the F face taken with the cube rolled 90/180/270 deg still yields
      //   a perfectly legal 9-cell grid (centre colour + borders do not show
      //   the roll).  Therefore:
      //     * 'demo' (built-in synthetic sample, synthesized from the model in
      //       the guide orientation by construction) is orientation-trusted;
      //     * 'camera' (live capture) and 'upload' (arbitrary in-plane photo
      //       rotation), manual grids and unknown sources are NOT trusted ->
      //       the joint orientation search runs even when the as-is state is
      //       legal, and only a unique legal state may be auto-accepted;
      //     * an explicit unique-candidate 「自动校正方向」 correction sets
      //       orientationVerified on that face.
      orientationSource: source || 'camera',
      orientationTrusted: (source === 'demo'),
      orientationRollConstrained: (source === 'demo'),
      orientationVerified: false
    };
  };

  // Is this face's in-plane orientation trusted?  Only the built-in demo
  // sample (known orientation by construction) and faces explicitly verified
  // by the unique-candidate 「自动校正方向」 control qualify.  Live camera
  // captures and uploads are orientation-unknown: the guide provides no
  // observable roll marker.
  CubeApp.prototype.cameraFaceOrientationTrusted = function (entry) {
    if (!entry) return false;
    if (entry.orientationVerified) return true;
    var src = entry.orientationSource || entry.source || null;
    return src === 'demo';
  };

  // Store an entry into faces[face] and update the three-state status text
  // (auto-accepted -> advance; review -> ask to confirm; fail -> ask to fix).
  CubeApp.prototype.cameraStoreFace = function (face, entry, whiteBalance) {
    var cam = this.camera;
    cam.justAssembled = false;
    cam.asIsConfirm = null;
    var zh = (CAMERA && CAMERA.COLOR_ZH) ? CAMERA.COLOR_ZH : {};
    var wasCovered = false;
    if (cam.faces[face]) wasCovered = !!this.cameraFlatGrid(cam.faces[face].colors);
    if (entry) {
      var flatColors = this.cameraFlatGrid(entry.colors);
      if (flatColors) entry.colors = flatColors;
      var flatPhoto = this.cameraFlatGrid(entry.photoColors);
      if (flatPhoto) entry.photoColors = flatPhoto;
    }
    cam.faces[face] = entry;
    var wbChanged = false;
    if (face === 'U' && whiteBalance && whiteBalance.length === 3) {
      var oldWb = cam.whiteBalance;
      if (!oldWb || oldWb.length !== 3 || oldWb[0] !== whiteBalance[0] ||
          oldWb[1] !== whiteBalance[1] || oldWb[2] !== whiteBalance[2]) {
        cam.whiteBalance = whiteBalance.slice();
        wbChanged = true;
      }
    }
    // Issue #4 P1 follow-up: once the U-face white balance becomes available
    // (or changes), pending uploads and already-adopted upload faces must be
    // recomputed from their raw frames.  Otherwise their import-time result
    // (computed before U was adopted) would be stale.
    if (wbChanged) this.cameraResyncWhiteBalance(face);
    // Issue #4 residual follow-up: once all six upload faces have candidate
    // grids, resolve ambiguous per-face calibrations with the global cube
    // constraints (colour counts + Cubie legality).
    this.cameraApplyCubeResolution();
    if (cam.faces[face]) entry = cam.faces[face];
    cam.errors = [];
    if (!entry.ok && (entry.status === 'review' || entry.needsConfirm)) {
      // All nine cells have a colour, but at least one is below the
      // confidence threshold: never auto-accept / auto-advance.
      cam.activeFace = face;
      var nlow = (entry.lowConfidence || []).length || 1;
      this.cameraSetStatus(face + ' 面（' + (zh[face] || '') + '）有 ' + nlow + ' 格置信度不足（已用红框标出）：本面不会自动通过，' +
        '请点击「确认本面无误」或点击红框格改色后再继续。');
    } else if (!entry.ok) {
      cam.activeFace = face;
      this.cameraSetStatus(face + ' 面（' + (zh[face] || '') + '）未通过自动校验：' +
        ((entry.warnings && entry.warnings[0]) || '存在无法识别的格子') + '。可点击下方网格改色，或重拍该面。');
    } else {
      var next = this.cameraNextFace(face);
      if (next) {
        cam.activeFace = next;
        this.cameraSetStatus(face + (wasCovered ? ' 面已更新 ✓' : ' 面已采集 ✓') + '（' + (zh[face] || '') + '）。请继续拍摄 ' + next + ' 面：' +
          this.cameraGuideText(next));
      } else {
        this.cameraSetStatus('六面已采集完成 ✓' + (wasCovered ? '（' + face + ' 面已更新）' : '') + '：请点击「校验并载入 3D」检查合法性并载入魔方。');
      }
    }
    var fbKind = entry.ok ? 'ok' : ((entry.status === 'review' || entry.needsConfirm) ? 'review' : 'fail');
    if (entry.source === 'camera') this.cameraCaptureFeedback(face, fbKind, { covered: wasCovered });
    if (entry.source !== 'camera') {
      var acS = this.cameraAutoEnsure();
      if (acS) {
        acS.stableCount = 0;
        acS.stableCentre = null;
        if (entry.ok && acS.lockedFace === face) acS.lockedFace = null;
      }
    }
    this.renderCameraUI();
  };

  CubeApp.prototype.applyCapturedFrame = function (face, rgba, w, h, source, opts) {
    if (!CAMERA) { this.cameraSetStatus('扫描模块未加载，无法识别画面。'); this.cameraCaptureFeedback(face, 'fail', { reason: 'no-camera-module' }); return false; }
    opts = opts || {};
    var cam = this.camera;
    var guideUp = this.cameraGuideUp(face);
    var scanOpts = {
      face: face,
      upFace: guideUp,
      knownCenter: face,
      whiteBalance: cam.whiteBalance || null
    };
    if (opts.quad && opts.quad.length === 4) scanOpts.quad = opts.quad;
    else if (opts.detect) scanOpts.fallbackRect = CAMERA.defaultGuideRect(w, h);
    else scanOpts.rect = CAMERA.defaultGuideRect(w, h);
    var res;
    try {
      res = CAMERA.scanFrame(rgba, w, h, scanOpts);
    } catch (e) {
      this.cameraSetStatus('识别画面失败：' + ((e && e.message) || e));
      this.cameraCaptureFeedback(face, 'fail', { reason: 'scan-error' });
      return false;
    }
    var entry = this.cameraEntryFromScan(res, source || 'camera');
    cam.lastScanEntry = entry;
    // Issue #5: the scheme centre is fixed and never depends on visual
    // classification.  A clearly readable, different physical centre is
    // still a strong signal that the wrong face is on camera, so flag it
    // (fail, not auto-accepted) instead of stamping the scheme centre over a
    // wrong face.  An unreadable / low-confidence centre is fine - the fixed
    // scheme centre recovers it.
    var zh = (CAMERA && CAMERA.COLOR_ZH) ? CAMERA.COLOR_ZH : {};
    var vc = res.visualCenter || null;
    var vcf = res.visualCenterConfidence || 0;
    var confMin = (CAMERA && CAMERA.CONFIDENCE_MIN) || 0.45;
    if (entry.centerFixed && vc && vc !== face && vcf >= confMin && !res.visualCenterUncertain) {
      entry.centerOk = false;
      entry.centerMismatch = true;
      entry.visualCenter = vc;
      entry.ok = false;
      entry.status = 'fail';
      entry.needsConfirm = false;
      entry.warnings = ['中心块视觉识别为 ' + vc + '（' + (zh[vc] || '') + '），与配色方案指定的 ' +
        face + ' 面（' + (zh[face] || '') + '）不符：请确认展示的面或调整 Front/Up 配色方案（中心格仍按方案固定）'].concat(entry.warnings || []);
    }
    // Issue #7: automatic captures never write a failed recognition into the
    // formal six-face state; the live quality gate already rejects low-quality
    // frames, so a residual fail here (e.g. centre mismatch / occluded cell)
    // is reported as a readable retry reason instead of being stored.
    if (opts.rejectFail && entry.status === 'fail') {
      this.cameraSetStatus(face + ' 面（' + (zh[face] || '') + '）自动采集未通过识别校验：' +
        ((entry.warnings && entry.warnings[0]) || '画面质量不足') +
        '。本次结果不会写入六面状态，请调整后重试（或手动点「拍摄当前面」）。');
      this.cameraCaptureFeedback(face, 'fail', { reason: entry.centerMismatch ? 'center-mismatch' : 'scan-fail' });
      return false;
    }
    this.cameraStoreFace(face, entry, res.whiteBalance);
    return true;
  };

  CubeApp.prototype.cameraCellClick = function (idx) {
    if (!CAMERA) return false;
    idx = Number(idx) | 0;
    if (idx < 0 || idx > 8) return false;
    var cam = this.camera;
    cam.asIsConfirm = null;
    var f = cam.activeFace;
    var e = cam.faces[f];
    var CONF = (CAMERA && CAMERA.CONFIDENCE_MIN) || 0.45;
    // Issue #5: a centre cell fixed by the Front/Up scheme is not an ordinary
    // sticker: it cannot be cycled/recoloured from the grid (and clicking it
    // before any scan does not create a blank grid).
    if (idx === 4 && (!e || e.centerFixed !== false)) {
      var zhc = CAMERA.COLOR_ZH || {};
      this.cameraSetStatus(f + ' 面的中心格由配色方案固定为 ' + f + '（' + (zhc[f] || '') +
        '），不参与普通贴纸改色；如需更换中心颜色请更改 Front/Up 配色方案。');
      return false;
    }
    if (!e) {
      var blank = [null, null, null, null, f, null, null, null, null];
      e = cam.faces[f] = {
        colors: blank.slice(), photoColors: blank.slice(), ok: false, status: 'fail',
        needsConfirm: false, lowConfidence: [], centerOk: true,
        blurred: false, warnings: [], confidences: [0, 0, 0, 0, 1, 0, 0, 0, 0],
        uncertain: [true, true, true, true, false, true, true, true, true],
        centerFixed: true, source: 'manual'
      };
    }
    var flatCols = this.cameraFlatGrid(e.colors);
    if (flatCols) e.colors = flatCols;
    var flatPhoto = this.cameraFlatGrid(e.photoColors);
    if (flatPhoto) e.photoColors = flatPhoto;
    var flatConf = this.cameraFlatGrid(e.confidences);
    if (flatConf) e.confidences = flatConf;
    var flatUnc = this.cameraFlatGrid(e.uncertain);
    if (flatUnc) e.uncertain = flatUnc;
    if (!e.photoColors) e.photoColors = e.colors.slice();
    if (!e.colors) e.colors = e.photoColors.slice();
    if (!e.confidences || e.confidences.length !== 9) e.confidences = [1, 1, 1, 1, 1, 1, 1, 1, 1];
    if (!e.uncertain || e.uncertain.length !== 9) e.uncertain = [false, false, false, false, false, false, false, false, false];
    if (!e.lowConfidence) e.lowConfidence = [];
    var next = CAMERA.cycleColor(e.photoColors[idx]);
    e.userEdited = true;
    e.photoColors[idx] = next;
    var map = CAMERA.photoToModelIndex(f, this.cameraGuideUp(f));
    var mi = map[idx];
    e.colors[mi] = next;
    // A manual edit is an explicit user confirmation of this cell.
    e.confidences[mi] = next ? 1 : 0;
    e.uncertain[mi] = !next;
    e.lowConfidence = e.lowConfidence.filter(function (x) { return x !== mi; });
    var complete = true, allConf = true;
    for (var k = 0; k < 9; k++) {
      if (!e.colors[k]) complete = false;
      if (!e.confidences[k] || e.confidences[k] < CONF) allConf = false;
    }
    // A fixed scheme centre is always the face token; upload / visual-centre
    // grids keep checking the actual centre colour.
    if (e.centerFixed === true) {
      e.colors[4] = f;
      e.confidences[4] = 1;
      e.uncertain[4] = false;
    }
    e.centerOk = e.colors[4] === f;
    e.ok = complete && e.centerOk && !e.blurred && allConf;
    e.needsConfirm = !e.ok && complete && e.centerOk && !e.blurred;
    e.status = e.ok ? 'ok' : (e.needsConfirm ? 'review' : 'fail');
    if (e.ok) e.warnings = [];
    cam.errors = [];
    var zh = CAMERA.COLOR_ZH || {};
    this.cameraSetStatus(f + ' 面已手动修正：第 ' + (((idx / 3) | 0) + 1) + ' 行第 ' + ((idx % 3) + 1) + ' 列 → ' +
      (next ? next + '（' + (zh[next] || '') + '）' : '未识别'));
    this.renderCameraUI();
    return next;
  };
  // Read picked image files into pending upload items (Issue #4 P2: face
  // identity is detected from the centre sticker instead of trusting the file
  // order; each photo stays pending until the user confirms face + rotation).
  CubeApp.prototype.cameraFilesSelected = function (files) {
    var self = this;
    var list = [];
    if (files) for (var i = 0; i < files.length; i++) list.push(files[i]);
    if (!list.length) return;
    if (!CAMERA) { this.cameraSetStatus('扫描模块未加载，无法识别图片。'); return; }
    if (typeof FileReader === 'undefined' || typeof Image === 'undefined' || typeof document === 'undefined') {
      this.cameraSetStatus('当前环境不支持本地图片读取，请改用「内置模拟样例」。');
      return;
    }
    this.cameraSetStatus('正在读取 ' + list.length + ' 张图片…读取后会按中心块识别面身份，请逐张核对朝向并点「采用此照片」。');
    for (var k = 0; k < list.length; k++) {
      (function (file) {
        var reader = new FileReader();
        reader.onload = function () {
          var preview = typeof reader.result === 'string' ? reader.result : null;
          var img = new Image();
          img.onload = function () {
            var iw = img.naturalWidth || img.width || 1;
            var ih = img.naturalHeight || img.height || 1;
            var scale = Math.min(1, 360 / Math.max(iw, ih));
            var w = Math.max(1, Math.round(iw * scale)), h = Math.max(1, Math.round(ih * scale));
            var cv = document.createElement('canvas');
            cv.width = w; cv.height = h;
            var ctx = cv.getContext && cv.getContext('2d');
            if (!ctx) { self.cameraSetStatus('无法读取图片像素：请改用「内置模拟样例」。'); return; }
            try { ctx.drawImage(img, 0, 0, w, h); } catch (e) { self.cameraSetStatus('无法绘制图片：请更换图片后重试。'); return; }
            var data;
            try { data = ctx.getImageData(0, 0, w, h).data; } catch (e2) {
              self.cameraSetStatus('无法读取图片像素（可能跨域受限）：请改用「内置模拟样例」。'); return;
            }
            self.addUploadItem(file && file.name ? file.name : '', preview, data, w, h);
          };
          img.onerror = function () { self.cameraSetStatus('图片解码失败：请更换图片（JPG/PNG）后重试。'); };
          img.src = reader.result;
        };
        reader.onerror = function () { self.cameraSetStatus('读取图片失败：请重试。'); };
        reader.readAsDataURL(file);
      })(list[k]);
    }
  };

  // ---------------------------------------------------------------------
  // Upload review (Issue #4 P2): each uploaded photo is analysed with
  // centre-colour face detection and kept in a pending list with a preview
  // and a 3x3 grid.  The user can rotate the photo in 90° steps and
  // (re)assign the face before explicitly adopting it into that face slot.
  // Adopting reuses the same three-state entry / confirm / legality flow as
  // camera captures.
  // ---------------------------------------------------------------------
  CubeApp.prototype.addUploadItem = function (name, preview, rgba, width, height) {
    if (!CAMERA) return null;
    var cam = this.camera;
    cam.justAssembled = false;
    if (!cam.uploads) cam.uploads = [];
    var item = {
      id: (cam._uploadSeq = (cam._uploadSeq || 0) + 1),
      name: name || '',
      preview: preview || null,
      frame: { rgba: rgba, width: width, height: height },
      rotation: 0, face: null, detectedFace: null, centerColor: null,
      faceMismatch: false, confirmReplace: false, result: null
    };
    cam.uploads.push(item);
    this.analyzeUploadItem(item);
    this.cameraApplyCubeResolution();
    cam.errors = [];
    var zh = CAMERA.COLOR_ZH || {};
    this.cameraSetStatus('已读取照片' + (item.name ? '「' + item.name + '」' : '') + '：中心块识别为 ' +
      (item.detectedFace ? item.detectedFace + '（' + (zh[item.detectedFace] || '') + '）' : '未知') +
      (item.face ? ' → 建议作为 ' + item.face + ' 面' : ' → 请手动选择对应的面') +
      '。请核对预览朝向（必要时点「旋转 90°」），再点「采用此照片」。');
    this.renderCameraUI();
    return item;
  };

  // Rotate a stored upload frame, run auto face detection and (when a face is
  // assigned) a fixed-face scan.  autoCalibrate lets scanFrame pick the best
  // per-photo colour balance (global U white balance, local centre calibration
  // or a chromatic cast-neutralising gain grid) so photos with different
  // warm/cool casts stay correct regardless of adoption order.
  CubeApp.prototype.scanUploadPhoto = function (frame, rotation, face, whiteBalance) {
    if (!CAMERA || !frame) return null;
    var rot = ((rotation || 0) % 4 + 4) % 4;
    var fr = rot ? CAMERA.rotateRgba(frame.rgba, frame.width, frame.height, rot)
      : { rgba: frame.rgba, width: frame.width, height: frame.height };
    var rect = CAMERA.defaultGuideRect(fr.width, fr.height);
    var wb = (whiteBalance && whiteBalance.length === 3) ? whiteBalance.slice() : null;
    var auto = CAMERA.scanFrame(fr.rgba, fr.width, fr.height, {
      face: 'auto', fallbackRect: rect, whiteBalance: wb, autoCalibrate: true
    });
    var res = auto;
    if (face) {
      res = CAMERA.scanFrame(fr.rgba, fr.width, fr.height, {
        face: face,
        upFace: this.cameraGuideUp(face),
        fallbackRect: rect,
        whiteBalance: wb,
        autoCalibrate: true,
        collectCandidates: true
      });
    }
    return { auto: auto, res: res };
  };

  CubeApp.prototype.uploadEntryMeta = function (item) {
    return {
      name: item.name || '',
      preview: item.preview || null,
      frame: item.frame,
      rotation: ((item.rotation || 0) % 4 + 4) % 4,
      detectedFace: item.detectedFace || null
    };
  };

  // ---------------------------------------------------------------------
  // Cube-level ambiguity resolution (Issue #4 residual follow-up).
  // Upload photos are calibrated per face with autoCalibrate; when one face
  // has two nearly tied calibration candidates, the global cube constraints
  // (six colours x 9 stickers + Cubie legality across all six faces) can
  // disambiguate them.  Candidate grids are kept on pending upload results
  // and adopted upload entries; once all six faces have candidates we solve
  // the constrained choice in CubeCamera.resolveCubeCandidates() and update
  // the pending previews / adopted entries.  If several legal cubes remain
  // too close (or no legal cube exists), nothing is overwritten.
  // ---------------------------------------------------------------------
  CubeApp.prototype.cameraUploadCandidateSources = function () {
    var cam = this.camera;
    if (!cam || !CAMERA || !CAMERA.resolveCubeCandidates) return null;
    var pendingByFace = {};
    var i;
    if (cam.uploads) {
      for (i = 0; i < cam.uploads.length; i++) {
        var it = cam.uploads[i];
        if (!it || !it.face || it.faceMismatch) continue;
        if (!it.result || !it.result.candidates || !it.result.candidates.length) continue;
        if (pendingByFace[it.face]) return null; // duplicate pending face: user must resolve
        pendingByFace[it.face] = it;
      }
    }
    var faces = {}, refs = {};
    for (i = 0; i < CAMERA_FACES.length; i++) {
      var f = CAMERA_FACES[i];
      var e = cam.faces ? cam.faces[f] : null;
      var pi = pendingByFace[f];
      if (pi) {
        if (e && e.userEdited) return null; // never override a manually edited face
        faces[f] = pi.result.candidates;
        refs[f] = { kind: 'pending', item: pi };
      } else if (e && e.source === 'upload' && !e.userEdited && e.candidates && e.candidates.length) {
        faces[f] = e.candidates;
        refs[f] = { kind: 'face', face: f };
      } else {
        return null;
      }
    }
    return { faces: faces, refs: refs };
  };

  CubeApp.prototype.cameraApplyResolvedTarget = function (target, rf) {
    if (!target || !rf || !rf.colors) return false;
    var oldColors = (target.colors || []).join('');
    var newColors = rf.colors.join('');
    var oldStatus = target.status || (target.ok ? 'ok' : 'fail');
    if (oldColors === newColors && oldStatus === rf.status && !!target.ok === !!rf.ok) return false;
    target.colors = rf.colors.slice();
    target.photoColors = rf.photoColors.slice();
    target.confidences = rf.confidences.slice();
    target.uncertain = rf.uncertain.slice();
    target.lowConfidence = rf.lowConfidence.slice();
    target.centerOk = !!rf.centerOk;
    target.status = rf.status;
    target.ok = !!rf.ok;
    target.needsConfirm = !!rf.needsConfirm;
    target.warnings = rf.warnings.slice();
    target.calibrationResolved = true;
    target.resolveScore = rf.resolveScore;
    target.resolveMargin = rf.resolveMargin;
    target.resolveLegalCount = rf.resolveLegalCount;
    return true;
  };

  CubeApp.prototype.cameraApplyCubeResolution = function () {
    if (!CAMERA || !CAMERA.resolveCubeCandidates) return 0;
    var src = this.cameraUploadCandidateSources();
    if (!src) return 0;
    var res;
    try {
      res = CAMERA.resolveCubeCandidates(src.faces);
    } catch (e) { return 0; }
    if (!res || !res.ok || !res.faces) return 0;
    var changed = 0;
    for (var i = 0; i < CAMERA_FACES.length; i++) {
      var f = CAMERA_FACES[i];
      var rf = res.faces[f];
      if (!rf) continue;
      var ref = src.refs[f];
      var target = ref.kind === 'pending' ? ref.item.result : this.camera.faces[f];
      if (this.cameraApplyResolvedTarget(target, rf)) changed++;
    }
    if (changed) this.camera.resolveInfo = { legalCount: res.legalCount, margin: res.margin, changed: changed };
    return changed;
  };

  // Recompute pending uploads and already-adopted upload faces from their raw
  // frames with the latest cam.whiteBalance.  Manually edited / confirmed
  // faces are left untouched (userEdited).  Does not touch status/UI so the
  // caller (cameraStoreFace / acceptAllUploads) keeps control of messaging.
  CubeApp.prototype.cameraResyncWhiteBalance = function (skipFace) {
    var cam = this.camera;
    if (!CAMERA) return;
    var i, f;
    if (cam.uploads && cam.uploads.length) {
      for (i = 0; i < cam.uploads.length; i++) this.analyzeUploadItem(cam.uploads[i]);
    }
    for (i = 0; i < CAMERA_FACES.length; i++) {
      f = CAMERA_FACES[i];
      if (f === skipFace) continue;
      var e = cam.faces[f];
      if (!e || e.source !== 'upload' || !e.upload || e.userEdited) continue;
      var scanned = this.scanUploadPhoto(e.upload.frame, e.upload.rotation, f, cam.whiteBalance);
      if (!scanned || !scanned.res) continue;
      var next = this.cameraEntryFromScan(scanned.res, 'upload');
      next.upload = e.upload;
      cam.faces[f] = next;
    }
  };

  // Analyse a pending upload: rotate the stored pixels, detect the face from
  // the centre sticker (face: 'auto') and rescan with the assigned face.
  CubeApp.prototype.analyzeUploadItem = function (item) {
    if (!CAMERA || !item || !item.frame) return item;
    var cam = this.camera;
    var scan = this.scanUploadPhoto(item.frame, item.rotation, item.face, cam.whiteBalance);
    if (!scan) return item;
    var auto = scan.auto;
    var res = scan.res;
    item.detectedFace = auto.face || null;
    item.centerColor = auto.centerColor || null;
    var assignedNow = false;
    if (!item.face && item.detectedFace) { item.face = item.detectedFace; assignedNow = true; }
    if (assignedNow) {
      // Re-scan with the fixed face identity so the preview mapping uses the
      // current Front/Up scheme guide-up (not only the default WCA guide).
      var rescan = this.scanUploadPhoto(item.frame, item.rotation, item.face, cam.whiteBalance);
      if (rescan && rescan.res) res = rescan.res;
    }
    item.result = {
      colors: res.colors.slice(),
      photoColors: res.photoColors.slice(),
      ok: !!res.ok,
      status: res.status || (res.ok ? 'ok' : 'fail'),
      needsConfirm: !!res.needsConfirm,
      lowConfidence: (res.lowConfidence || []).slice(),
      centerOk: !!res.centerOk,
      blurred: !!res.blurred,
      warnings: (res.warnings || []).slice(),
      confidences: (res.confidences || []).slice(),
      uncertain: (res.uncertain || []).slice(),
      centerFixed: !!res.centerFixed,
      minConfidence: res.minConfidence,
      whiteBalance: (res.whiteBalance && res.whiteBalance.length === 3) ? res.whiteBalance.slice() : null,
      whiteBalanceUsed: (res.whiteBalanceUsed && res.whiteBalanceUsed.length === 3) ? res.whiteBalanceUsed.slice() : null,
      calibration: res.calibration || null,
      gain: res.gain ? res.gain.slice() : null,
      candidates: res.candidates || null
    };
    item.faceMismatch = !!(item.face && item.detectedFace && item.detectedFace !== item.face);
    return item;
  };

  // Rotate a pending photo 90° clockwise and re-scan it.
  CubeApp.prototype.rotateUploadItem = function (index) {
    index = Number(index) | 0;
    var cam = this.camera;
    cam.asIsConfirm = null;
    var item = cam.uploads && cam.uploads[index];
    if (!item || !CAMERA) return false;
    item.rotation = ((item.rotation || 0) + 1) % 4;
    item.confirmReplace = false;
    this.analyzeUploadItem(item);
    this.cameraApplyCubeResolution();
    var zh = CAMERA.COLOR_ZH || {};
    cam.errors = [];
    this.cameraSetStatus('照片' + (item.name ? '「' + item.name + '」' : '') + '已旋转 90°（当前 ' + (item.rotation * 90) + '°）：' +
      (item.face
        ? '按 ' + item.face + ' 面（' + (zh[item.face] || '') + '）采样，朝向要求：' + this.cameraGuideText(item.face)
        : '仍无法识别中心块，请手动选择对应的面') + '。');
    this.renderCameraUI();
    return item.rotation;
  };

  // Assign (or correct) the face identity of a pending photo and re-scan it.
  CubeApp.prototype.setUploadFace = function (index, face) {
    index = Number(index) | 0;
    if (CAMERA_FACES.indexOf(face) < 0) return false;
    var cam = this.camera;
    cam.asIsConfirm = null;
    var item = cam.uploads && cam.uploads[index];
    if (!item || !CAMERA) return false;
    item.face = face;
    item.confirmReplace = false;
    this.analyzeUploadItem(item);
    this.cameraApplyCubeResolution();
    cam.errors = [];
    var zh = CAMERA.COLOR_ZH || {};
    var res = item.result || {};
    var msg = '照片' + (item.name ? '「' + item.name + '」' : '') + '指定为 ' + face + ' 面（' + (zh[face] || '') + '）';
    if (item.faceMismatch) {
      msg += '：注意中心块识别为 ' + item.detectedFace + '（' + (zh[item.detectedFace] || '') + '），与所选面不一致，请核对或改选';
    } else if (res.status === 'ok') {
      msg += '：识别通过 ✓（' + this.cameraGuideText(face) + '）';
    } else if (res.status === 'review') {
      msg += '：有 ' + ((res.lowConfidence && res.lowConfidence.length) || 1) + ' 格置信度不足，采用后需确认本面';
    } else {
      msg += '：' + ((res.warnings && res.warnings[0]) || '未通过自动校验') + '，可旋转/改面，或采用后点击网格改色';
    }
    this.cameraSetStatus(msg + '。');
    this.renderCameraUI();
    return true;
  };

  CubeApp.prototype.dropUploadItem = function (index) {
    index = Number(index) | 0;
    var cam = this.camera;
    if (!cam.uploads || !cam.uploads[index]) return false;
    cam.uploads.splice(index, 1);
    this.cameraApplyCubeResolution();
    cam.errors = [];
    this.cameraSetStatus('已丢弃该照片。' + (cam.uploads.length ? '还有 ' + cam.uploads.length + ' 张待确认。' : '没有待确认的上传照片了。'));
    this.renderCameraUI();
    return true;
  };

  CubeApp.prototype.acceptUploadItem = function (index) {
    index = Number(index) | 0;
    var cam = this.camera;
    cam.asIsConfirm = null;
    var item = cam.uploads && cam.uploads[index];
    if (!item || !CAMERA) return false;
    if (!item.face) {
      cam.errors = ['照片' + (item.name ? '「' + item.name + '」' : '') +
        '无法识别中心块：请先点击对应面的按钮（U/D/F/B/L/R）指定面身份，再采用。'];
      this.cameraSetStatus('这张照片还没有指定对应的面：请先点击面按钮，再点「采用此照片」。');
      this.renderCameraUI();
      return false;
    }
    var occupied = !!cam.faces[item.face];
    if (occupied && !item.confirmReplace) {
      item.confirmReplace = true;
      cam.errors = [item.face + ' 面已有采集结果：再次点击「采用此照片」将替换该面原有结果；若不想替换，请点「丢弃」或切换面身份。'];
      this.cameraSetStatus(item.face + ' 面已有采集结果：再次点击「采用此照片」将显式替换原有结果。');
      this.renderCameraUI();
      return false;
    }
    // Never use the result cached when the photo was added: re-scan the original frame
    // with the latest U-face white balance (Issue #4 P1 follow-up).
    this.analyzeUploadItem(item);
    var entry = this.cameraEntryFromScan(item.result, 'upload');
    entry.upload = this.uploadEntryMeta(item);
    cam.uploads.splice(index, 1);
    this.cameraStoreFace(item.face, entry, item.result && item.result.whiteBalance);
    var notes = [];
    if (occupied) notes.push('已替换 ' + item.face + ' 面原有结果');
    if (item.faceMismatch) {
      notes.push('注意：照片中心块识别为 ' + item.detectedFace + '，与所选 ' + item.face + ' 面不一致，请核对或点击网格改色');
    }
    if (notes.length) {
      this.cameraSetStatus(this.camera.status + '（' + notes.join('；') + '）');
      if (this.el && this.el.cameraStatus) this.el.cameraStatus.textContent = this.camera.status;
    }
    return true;
  };

  CubeApp.prototype.acceptAllUploads = function () {
    var cam = this.camera;
    var pending = (cam.uploads || []).slice();
    if (!pending.length) { this.cameraSetStatus('没有待采用的上传照片。'); return 0; }
    if (!CAMERA) return 0;
    var remaining = pending.slice();
    var conflicts = [];
    var conflictSeen = {};
    var accepted = 0, mismatched = 0;
    var i, j;
    // First refresh every pending item against the latest white balance and
    // run auto face detection so counts below are current.
    for (i = 0; i < pending.length; i++) this.analyzeUploadItem(pending[i]);
    for (i = 0; i < pending.length; i++) {
      var item = pending[i];
      if (remaining.indexOf(item) < 0) continue;
      var face = item.face;
      if (!face) continue;
      // Count still-pending photos that point at this face (including ones
      // whose centre detection may have changed after a U-face resync).
      var same = 0;
      for (j = 0; j < pending.length; j++) {
        if (remaining.indexOf(pending[j]) >= 0 && pending[j].face === face) same++;
      }
      if (same > 1) {
        if (!conflictSeen[face]) {
          conflictSeen[face] = true;
          conflicts.push(face + ' 面：本批次有 ' + same + ' 张待采用照片都指向该面' +
            (cam.faces[face] ? '（且该面已有采集结果）' : '') +
            '，批量采用不会覆盖，请逐张核对后用「采用此照片」显式选择替换或丢弃');
        }
        continue;
      }
      if (cam.faces[face]) {
        if (!conflictSeen[face]) {
          conflictSeen[face] = true;
          conflicts.push(face + ' 面：已有采集结果，批量采用不会覆盖，请先清空/重拍该面或逐张点「采用此照片」显式替换');
        }
        continue;
      }
      // Re-scan with the latest white balance (U may have been adopted earlier
      // in this batch) and adopt.
      this.analyzeUploadItem(item);
      var entry = this.cameraEntryFromScan(item.result, 'upload');
      entry.upload = this.uploadEntryMeta(item);
      if (item.faceMismatch) mismatched++;
      this.cameraStoreFace(item.face, entry, item.result && item.result.whiteBalance);
      var pos = remaining.indexOf(item);
      if (pos >= 0) remaining.splice(pos, 1);
      accepted++;
    }
    cam.uploads = remaining;
    this.cameraApplyCubeResolution();
    cam.errors = conflicts.slice();
    var noFace = 0;
    for (i = 0; i < remaining.length; i++) if (!remaining[i].face) noFace++;
    if (accepted) {
      var msg = '已采用 ' + accepted + ' 张上传照片' +
        (mismatched ? '（其中 ' + mismatched + ' 张中心块与所选面不一致，请核对）' : '');
      if (conflicts.length) msg += '；已跳过 ' + conflicts.length + ' 个冲突面（' + conflicts.join('；') + '）';
      if (remaining.length) {
        msg += noFace
          ? '；仍有 ' + noFace + ' 张无法识别中心块，请手动选择对应的面。'
          : '；仍有 ' + remaining.length + ' 张照片未采用，请核对下方提示。';
      } else {
        msg += '。请检查六面状态（按提示确认/改色）后，再点「校验并载入 3D」。';
      }
      this.cameraSetStatus(msg);
    } else if (conflicts.length) {
      this.cameraSetStatus('没有可自动采用的照片：已跳过重复或已采集面的照片（' + conflicts.join('；') + '）。请核对后逐张点「采用此照片」显式替换或丢弃。');
    } else {
      this.cameraSetStatus('没有可自动采用的照片：' + remaining.length + ' 张无法识别中心块，请逐张点击对应面的按钮指定面身份后再采用。');
    }
    this.renderCameraUI();
    return accepted;
  };

  // Event delegation for the dynamically rendered upload cards.
  CubeApp.prototype.onUploadListClick = function (ev) {
    var node = ev && ev.target;
    var list = this.el && this.el.cameraUploadList;
    var hit = null;
    while (node && node !== list) {
      if (node.getAttribute) {
        if (node.getAttribute('data-upload-drop') != null) { hit = { act: 'drop', idx: node.getAttribute('data-upload-drop') }; break; }
        if (node.getAttribute('data-upload-rot') != null) { hit = { act: 'rot', idx: node.getAttribute('data-upload-rot') }; break; }
        if (node.getAttribute('data-upload-accept') != null) { hit = { act: 'accept', idx: node.getAttribute('data-upload-accept') }; break; }
        if (node.getAttribute('data-upload-face') != null) {
          hit = { act: 'face', face: node.getAttribute('data-upload-face'), idx: node.getAttribute('data-upload-item') };
          break;
        }
      }
      node = node.parentNode;
    }
    if (!hit) return;
    if (ev.preventDefault) ev.preventDefault();
    if (hit.act === 'drop') this.dropUploadItem(Number(hit.idx));
    else if (hit.act === 'rot') this.rotateUploadItem(Number(hit.idx));
    else if (hit.act === 'accept') this.acceptUploadItem(Number(hit.idx));
    else if (hit.act === 'face') this.setUploadFace(Number(hit.idx), hit.face);
  };

  // Built-in offline sample: renders six synthetic faces of a fixed scramble
  // through the real scan pipeline, so the whole flow can be tried without a
  // camera (or permission).  Nothing is written to the 3D cube until
  // assembleCameraCube() validates the six faces.
  CubeApp.prototype.loadCameraDemo = function () {
    if (!CAMERA) { this.cameraSetStatus('扫描模块未加载，无法载入模拟样例。'); return false; }
    var cam = this.camera;
    cam.asIsConfirm = null;
    var cube = new CM();
    var seq = CM.parseSequence(CAMERA_DEMO_SEQ.join(' '));
    for (var m = 0; m < seq.length; m++) cube.applyMove(seq[m]);
    var fl = cube.getFacelets();
    cam.faces = { U: null, D: null, F: null, B: null, L: null, R: null };
    cam.whiteBalance = null;
    cam.errors = [];
    cam.source = 'demo';
    var allOk = true;
    var stDemo = this.cameraSchemeState();
    for (var i = 0; i < stDemo.order.length; i++) {
      var f = stDemo.order[i];
      var guideUp = this.cameraGuideUp(f);
      var photo = CAMERA.modelToPhotoGrid(f, fl[f], guideUp);
      var fr = CAMERA.syntheticFrame(photo, { seed: 41 + i, light0: 0.78, light1: 1.05, noise: 4 });
      var res = CAMERA.scanFrame(fr.rgba, fr.width, fr.height, {
        face: f, upFace: guideUp, rect: fr.rect, knownCenter: f, whiteBalance: cam.whiteBalance || null
      });
      cam.faces[f] = this.cameraEntryFromScan(res, 'demo');
      if (f === 'U' && res.whiteBalance && res.whiteBalance.length === 3) cam.whiteBalance = res.whiteBalance.slice();
      if (!res.ok) allOk = false;
    }
    cam.activeFace = stDemo.centers.U;
    cam.lastDiagnostics = null;
    this.cameraAutoReset('demo');
    this.cameraSetStatus(allOk
      ? '已载入内置模拟样例（离线合成的六面 3×3 图像，用于无摄像头时体验完整流程）。点击「校验并载入 3D」写入魔方并可直接自动复原。'
      : '内置模拟样例识别存在告警：可点击网格手动改色，或重新载入。');
    this.renderCameraUI();
    return allOk;
  };

  // Explicitly confirm the current face when every cell has a colour but some
  // are below the confidence threshold (scan status 'review').  Blurred,
  // incomplete or centre-mismatched faces cannot be confirmed.
  CubeApp.prototype.confirmCameraFace = function () {
    var cam = this.camera;
    var f = cam.activeFace;
    var e = cam.faces[f];
    var zh = (CAMERA && CAMERA.COLOR_ZH) ? CAMERA.COLOR_ZH : {};
    var eCols = e ? this.cameraFlatGrid(e.colors) : null;
    if (!eCols) {
      this.cameraSetStatus('当前 ' + f + ' 面还没有识别结果：请先拍摄、上传图片或使用「内置模拟样例」。');
      return false;
    }
    e.colors = eCols;
    var complete = true;
    for (var k = 0; k < 9; k++) if (!eCols[k]) complete = false;
    e.centerOk = eCols[4] === f;
    if (!complete || !e.centerOk || e.blurred) {
      e.ok = false;
      e.needsConfirm = false;
      e.status = 'fail';
      var why = e.blurred ? '画面模糊，请重拍' : (!complete ? '仍有未识别的格子，请先点击红框格改色' : '中心块与面不符，请检查展示的面或改色');
      this.cameraSetStatus(f + ' 面（' + (zh[f] || '') + '）无法确认：' + why + '。');
      this.renderCameraUI();
      return false;
    }
    e.confidences = [1, 1, 1, 1, 1, 1, 1, 1, 1];
    e.uncertain = [false, false, false, false, false, false, false, false, false];
    e.lowConfidence = [];
    e.warnings = [];
    e.userEdited = true;
    e.ok = true;
    e.needsConfirm = false;
    e.status = 'ok';
    cam.errors = [];
    this.cameraAutoReset('confirm');
    var next = this.cameraNextFace(f);
    if (next) {
      cam.activeFace = next;
      this.cameraSetStatus(f + ' 面已确认 ✓（' + (zh[f] || '') + '）。请继续拍摄 ' + next + ' 面：' +
        this.cameraGuideText(next));
    } else {
      this.cameraSetStatus('六面已采集并确认 ✓：请点击「校验并载入 3D」检查合法性并载入魔方。');
    }
    this.renderCameraUI();
    return true;
  };

  // Build a NEW face entry with the model grid (and photo preview /
  // confidence / uncertainty grids) rotated by `turns` quarter turns
  // clockwise and the three-state flags recomputed.  PURE: the input entry is
  // never mutated, so assembleCameraCube() can plan every rotated face first
  // and commit them atomically only when the whole rebuild succeeds.
  CubeApp.prototype.cameraBuildRotatedFaceEntry = function (face, entry, turns, degrees, opts) {
    opts = opts || {};
    if (!entry || !CAMERA) return null;
    var e = {};
    for (var key in entry) {
      if (Object.prototype.hasOwnProperty.call(entry, key)) e[key] = entry[key];
    }
    turns = ((Number(turns) | 0) % 4 + 4) % 4;
    var eColorFlat = this.cameraFlatGrid(entry.colors);
    if (!eColorFlat) return null;
    var newColors;
    if (opts.modelGrid && opts.modelGrid.length === 9 && !Array.isArray(opts.modelGrid[0])) {
      newColors = opts.modelGrid.slice();
    } else {
      newColors = turns === 0 ? eColorFlat.slice() : CAMERA.rotateGrid(eColorFlat, turns);
    }
    e.colors = newColors;
    var pmap = (CAMERA.photoToModelIndex) ? CAMERA.photoToModelIndex(face, this.cameraGuideUp(face)) : [0, 1, 2, 3, 4, 5, 6, 7, 8];
    var newPhoto = new Array(9);
    for (var k = 0; k < 9; k++) newPhoto[k] = newColors[pmap[k]];
    e.photoColors = newPhoto;
    var eConfFlat = this.cameraFlatGrid(entry.confidences);
    e.confidences = eConfFlat ? (turns === 0 ? eConfFlat.slice() : CAMERA.rotateGrid(eConfFlat, turns)) : entry.confidences;
    var eUncFlat = this.cameraFlatGrid(entry.uncertain);
    e.uncertain = eUncFlat ? (turns === 0 ? eUncFlat.slice() : CAMERA.rotateGrid(eUncFlat, turns)) : entry.uncertain;
    var CONF = (CAMERA && CAMERA.CONFIDENCE_MIN) || 0.45;
    var complete = true, allConf = true, low = [];
    for (var c = 0; c < 9; c++) {
      if (!e.colors[c]) complete = false;
      var cf = (e.confidences && e.confidences[c]) || 0;
      if (!cf || cf < CONF || (e.uncertain && e.uncertain[c])) { allConf = false; if (e.colors[c]) low.push(c); }
    }
    e.centerOk = e.colors[4] === face;
    e.lowConfidence = low;
    e.ok = complete && e.centerOk && !e.blurred && allConf;
    e.needsConfirm = !e.ok && complete && e.centerOk && !e.blurred;
    e.status = e.ok ? 'ok' : (e.needsConfirm ? 'review' : 'fail');
    e.userEdited = true;
    e.autoRotated = true;
    e.rotationTurns = turns;
    e.rotationDegrees = degrees;
    e.warnings = [opts.warning || ('已自动校正 ' + face + ' 面面内方向（顺时针旋转 ' + degrees + '°），六面合法性校验通过' +
      (e.ok ? '' : '；本面仍需确认或改色'))];
    return e;
  };

  // Rotate the stored face entry in place (explicit "auto-rotate" diagnostic
  // control).  assembleCameraCube() uses the pure builder above and commits
  // all rotated entries atomically on success.
  CubeApp.prototype.cameraApplyFaceRotation = function (face, turns, degrees, opts) {
    var cam = this.camera;
    if (!cam || !cam.faces[face] || !CAMERA) return false;
    var next = this.cameraBuildRotatedFaceEntry(face, cam.faces[face], turns, degrees, opts);
    if (!next) return false;
    cam.faces[face] = next;
    return true;
  };

  // Issue #4 P1-B (2026-12-31 16:24Z review): explicit confirmation for the
  // "as-is is legal, but the orientation search found several distinct legal
  // states" case.  This is a dedicated action (its own button, shown only
  // while an ambiguity is pending) so a repeated click / double-click on
  // 「校验并载入 3D」 can never accidentally confirm.  The confirmation is bound
  // to the exact 54-facelet signature captured when the ambiguity was found;
  // any change to the scanned colours invalidates it.
  CubeApp.prototype.confirmCameraAsIsOrientation = function () {
    var cam = this.camera;
    if (!cam) return false;
    if (!cam.asIsConfirm) {
      cam.errors = ['当前没有待确认的方向歧义：请先点击「校验并载入 3D」查看方向校验结果。'];
      this.cameraSetStatus('当前没有待确认的方向歧义。');
      this.renderCameraUI();
      return false;
    }
    return this.assembleCameraCube({ confirmAsIs: true });
  };

  // Issue #4 follow-up B: infer the in-plane orientation of one face while the
  // other five faces stay fixed.  The face is tried at 0/90/180/270 degrees
  // through the full assembleCube legality gate (colour counts, centres,
  // corner/edge identity + uniqueness, twist/flip sums, parity and Cubie
  // rebuild readback).  A unique legal candidate is adopted automatically;
  // zero legal candidates or multiple legal candidates are reported
  // explicitly and nothing is changed (a legal candidate is not necessarily
  // the uniquely correct orientation).
  CubeApp.prototype.cameraAutoRotateFace = function (face) {
    if (!CAMERA || !CAMERA.resolveFaceRotation) {
      this.cameraSetStatus('扫描模块未加载，无法推断面内方向。');
      return false;
    }
    var cam = this.camera;
    var zh = (CAMERA && CAMERA.COLOR_ZH) ? CAMERA.COLOR_ZH : {};
    if (face == null) face = cam.activeFace;
    if (CAMERA_FACES.indexOf(face) < 0) {
      cam.errors = ['无效的面：' + face + '（应为 U/D/F/B/L/R 之一）。'];
      this.cameraSetStatus('自动校正方向失败：无效的面。');
      this.renderCameraUI();
      return false;
    }
    var missing = [];
    var facesByToken = {};
    for (var i = 0; i < CAMERA_FACES.length; i++) {
      var f = CAMERA_FACES[i];
      var fe = cam.faces[f];
      var fcol = fe ? this.cameraFlatGrid(fe.colors) : null;
      if (!fcol) missing.push(f);
      else facesByToken[f] = fcol.slice();
    }
    if (missing.length) {
      cam.errors = ['自动校正 ' + face + ' 面方向前需要先采齐六面：还缺少 ' + missing.join('、') + ' 面。'];
      this.cameraSetStatus(face + ' 面自动校正方向失败：六面未齐（缺少 ' + missing.join('、') + '），请先拍摄或上传全部六面。');
      this.renderCameraUI();
      return false;
    }
    var r;
    try {
      r = CAMERA.resolveFaceRotation(facesByToken, face);
    } catch (e) {
      cam.errors = ['自动校正 ' + face + ' 面方向时出现内部错误：' + ((e && e.message) || e)];
      this.cameraSetStatus(face + ' 面自动校正方向失败：内部错误。');
      this.renderCameraUI();
      return false;
    }
    if (!r || r.status !== 'unique' || !r.selected) {
      if (r && r.status === 'ambiguous') {
        var degs = (r.legal || []).map(function (l) { return l.degrees + '°'; }).join(' / ');
        cam.errors = [face + ' 面面内方向存在歧义：' + (r.legal || []).length + ' 种旋转（' + degs +
          '）都能构成合法魔方，无法唯一确定方向（合法 ≠ 唯一正确）。请手动旋转 / 逐格核对后确认，系统不会自动选择。'];
        this.cameraSetStatus(face + ' 面自动校正方向未执行：多个旋转候选都合法（' + degs + '），请手动确认方向。');
      } else if (r && (r.status === 'incomplete' || r.status === 'invalid')) {
        cam.errors = (r.errors && r.errors.length) ? r.errors.slice() : ['六面未齐或面数据无效，无法推断 ' + face + ' 面方向。'];
        this.cameraSetStatus(face + ' 面自动校正方向失败：' + cam.errors[0]);
      } else {
        var why = (r && r.errors && r.errors[0]) ? r.errors[0] :
          (face + ' 面 0°/90°/180°/270° 四种面内旋转均无法构成合法魔方');
        if (why.indexOf(face + ' 面 ') === 0) why = why.slice((face + ' 面 ').length);
        cam.errors = [face + ' 面自动校正方向失败：' + why +
          '。请检查是否有面颜色录错、放错面或中心块不符，改色后重试。'];
        this.cameraSetStatus(face + ' 面自动校正方向失败：0°/90°/180°/270° 均无法构成合法魔方，请检查颜色录入或重拍该面。');
      }
      this.renderCameraUI();
      return false;
    }
    var sel = r.selected;
    var e = cam.faces[face];
    var turns = sel.turns;
    var degrees = sel.degrees;
    if (!this.cameraApplyFaceRotation(face, turns, degrees, { modelGrid: sel.faces[face] })) {
      cam.errors = ['自动校正 ' + face + ' 面方向失败：无法写回旋转后的网格。'];
      this.cameraSetStatus(face + ' 面自动校正方向失败：无法写回旋转后的网格。');
      this.renderCameraUI();
      return false;
    }
    e = cam.faces[face];
    if (e) {
      // An explicit, unique-candidate single-face correction: this face's
      // orientation is now verified (trusted for the rebuild entry).
      e.orientationVerified = true;
      e.orientationSource = 'verified';
    }
    cam.asIsConfirm = null;
    cam.errors = [];
    cam.activeFace = face;
    this.cameraSetStatus(face + ' 面已自动校正方向 ✓（顺时针旋转 ' + degrees + '°）：六面合法性校验通过' +
      (e.ok ? '，可点击「校验并载入 3D」' : '；本面仍需确认或改色'));
    this.renderCameraUI();
    return true;
  };

  // Issue #4 (2026-12-31): assembly is an ATOMIC, IDEMPOTENT rebuild.
  //   * All validation, whole-cube candidate resolution and orientation
  //     inference run on local working copies; nothing in cam.faces or
  //     app.cube is modified until the whole plan succeeds.  Any failure
  //     (or internal exception) leaves the scanned face data and the current
  //     3D cube exactly as they were - no half-rotated / half-written state.
  //   * Low-confidence ('review') faces are visually marked but no longer
  //     block the rebuild: the whole-cube legality gate + candidate resolution
  //     + orientation inference decide.  They are recorded in
  //     app.camera.lastAssembly.reviewFaces / lowConfidenceCells and surfaced
  //     in the toast.  Only unusable faces (missing cells, blurred, centre
  //     mismatch, wrong centre mapping) block.
  //   * Pending upload photos are accepted as face sources directly: six
  //     detected photos + one click on 「校验并载入 3D」 works without an
  //     extra per-face confirm / adopt step.
  //   * A successful load clears the scan data, closes the scanner, disables
  //     the assemble button and sets cam.justAssembled so a repeated click is
  //     a silent no-op (no second rotation / load / error).  cam.assembling
  //     guards against re-entrant calls.
  CubeApp.prototype.assembleCameraCube = function (opts) {
    opts = opts || {};
    if (!CAMERA) { this.cameraSetStatus('扫描模块未加载，无法校验。'); return false; }
    var cam = this.camera;
    if (!cam) return false;
    if (cam.assembling) return false;       // re-entrancy guard
    if (cam.justAssembled) return false;    // dataset already loaded -> no-op
    cam.assembling = true;
    if (this.el && this.el.btnCameraAssemble) this.el.btnCameraAssemble.disabled = true;
    this.lastOrientation = null;
    cam.lastAssembly = null;
    try {
      var i, k, f;
      // ---- 1) working copies (cam.faces / cam.uploads / app.cube untouched) --
      var work = {};
      var rawEntries = {};
      var fromPending = {};
      var missing = [];
      var pendingByFace = {};
      var pendingConflict = [];
      var pendingList = (cam.uploads || []).slice();
      for (i = 0; i < pendingList.length; i++) {
        var pit = pendingList[i];
        if (!pit || !pit.face || !pit.result || pit.faceMismatch) continue;
        if (pendingByFace[pit.face]) { pendingConflict.push(pit.face); continue; }
        pendingByFace[pit.face] = pit;
      }
      // Pending uploads were analysed at import time, possibly before the
      // U-face white balance existed.  Assembling from pending photos is one
      // whole-cube operation, so re-scan them with the best available session
      // white balance (the adopted one, otherwise the pending U photo's own):
      // pure - item.result and cam.faces are not modified here.
      var pendingWb = (cam.whiteBalance && cam.whiteBalance.length === 3) ? cam.whiteBalance : null;
      if (!pendingWb && pendingByFace.U && pendingByFace.U.result &&
          pendingByFace.U.result.whiteBalance && pendingByFace.U.result.whiteBalance.length === 3) {
        pendingWb = pendingByFace.U.result.whiteBalance.slice();
      }
      var pendingRescan = {};
      if (pendingWb) {
        for (var pf in pendingByFace) {
          if (!Object.prototype.hasOwnProperty.call(pendingByFace, pf)) continue;
          var pit2 = pendingByFace[pf];
          var sc2 = null;
          try {
            sc2 = this.scanUploadPhoto(pit2.frame, pit2.rotation, pf, pendingWb);
          } catch (eSc) { sc2 = null; }
          if (sc2 && sc2.res && this.cameraFlatGrid(sc2.res.colors)) pendingRescan[pf] = sc2.res;
        }
      }
      for (i = 0; i < CAMERA_FACES.length; i++) {
        f = CAMERA_FACES[i];
        var e = cam.faces[f];
        var srcEntry = null;
        var eFlat = e ? this.cameraFlatGrid(e.colors) : null;
        if (e && eFlat) {
          srcEntry = e;
        } else if (pendingByFace[f]) {
          var pr = pendingRescan[f] || pendingByFace[f].result;
          var pFlat = pr ? this.cameraFlatGrid(pr.colors) : null;
          if (pFlat) {
            srcEntry = {
              colors: pFlat,
              photoColors: pr.photoColors,
              confidences: pr.confidences,
              uncertain: pr.uncertain,
              ok: !!pr.ok,
              status: pr.status || (pr.ok ? 'ok' : 'review'),
              needsConfirm: !!pr.needsConfirm,
              lowConfidence: pr.lowConfidence || [],
              centerOk: pr.centerOk !== false,
              blurred: !!pr.blurred,
              source: 'upload',
              userEdited: false
            };
            fromPending[f] = true;
          }
        }
        if (!srcEntry) { missing.push(f); continue; }
        rawEntries[f] = srcEntry;
        work[f] = {
          colors: this.cameraFlatGrid(srcEntry.colors).slice(),
          photoColors: this.cameraFlatGrid(srcEntry.photoColors),
          confidences: this.cameraFlatGrid(srcEntry.confidences),
          uncertain: this.cameraFlatGrid(srcEntry.uncertain),
          ok: !!srcEntry.ok,
          status: srcEntry.status || (srcEntry.ok ? 'ok' : 'fail'),
          needsConfirm: !!srcEntry.needsConfirm,
          lowConfidence: (srcEntry.lowConfidence || []).slice(),
          centerOk: srcEntry.centerOk,
          centerMismatch: !!srcEntry.centerMismatch,
          blurred: !!srcEntry.blurred,
          source: srcEntry.source || null,
          userEdited: !!srcEntry.userEdited
        };
      }
      if (pendingConflict.length) {
        var uniqConf = [];
        for (i = 0; i < pendingConflict.length; i++) if (uniqConf.indexOf(pendingConflict[i]) < 0) uniqConf.push(pendingConflict[i]);
        cam.errors = ['待采用照片中有多张指向同一面（' + uniqConf.join('、') + '）：请先逐张核对/采用或丢弃重复照片再校验。'];
        this.cameraSetStatus('待采用照片存在同面重复：请先处理重复照片，再点击「校验并载入 3D」。');
        this.renderCameraUI();
        return false;
      }
      if (missing.length) {
        cam.errors = ['还缺少 ' + missing.join('、') + ' 面：请先拍摄（或上传 / 使用内置模拟样例）再校验。'];
        this.renderCameraUI();
        return false;
      }
      // ---- 2) whole-cube colour candidate resolution (pure: on copies) -----
      var resolvedFaces = null;
      try {
        var srcCand = this.cameraUploadCandidateSources ? this.cameraUploadCandidateSources() : null;
        if (srcCand && CAMERA.resolveCubeCandidates) {
          var rr = CAMERA.resolveCubeCandidates(srcCand.faces);
          if (rr && rr.ok && rr.faces) resolvedFaces = rr.faces;
        }
      } catch (eRes) { resolvedFaces = null; }
      if (resolvedFaces) {
        for (i = 0; i < CAMERA_FACES.length; i++) {
          f = CAMERA_FACES[i];
          var rf = resolvedFaces[f];
          if (!rf || !rf.colors || rf.colors.length !== 9) continue;
          work[f].colors = rf.colors.slice();
          work[f].photoColors = (rf.photoColors || []).slice();
          work[f].confidences = (rf.confidences || []).slice();
          work[f].uncertain = (rf.uncertain || []).slice();
          work[f].lowConfidence = (rf.lowConfidence || []).slice();
          work[f].centerOk = rf.centerOk !== false;
          work[f].centerMismatch = !!rf.centerMismatch;
          work[f].status = rf.status || (rf.ok ? 'ok' : 'review');
          work[f].ok = !!rf.ok;
          work[f].needsConfirm = !!rf.needsConfirm;
        }
      }
      // ---- 3) centre mapping (Issue #5 scheme) -----------------------------
      var centerBad = [];
      for (i = 0; i < CAMERA_FACES.length; i++) {
        f = CAMERA_FACES[i];
        if (work[f].colors[4] !== f) {
          centerBad.push(f + ' 面中心格为 ' + (work[f].colors[4] || '空') + '，与配色方案中的面身份 ' + f + ' 不一致');
        }
      }
      if (centerBad.length) {
        cam.errors = ['中心格与配色方案不一致：' + centerBad.join('；') + '。请更改 Front/Up 配色方案或重拍/修正对应面。'];
        this.cameraSetStatus('六面中心格与配色方案不一致：请检查配色方案或重拍对应面。');
        this.renderCameraUI();
        return false;
      }
      // ---- 4) unusable faces block; review faces are marked, not blocking --
      var blocked = [];
      var reviewFaces = [];
      var lowCells = [];
      var CONF = (CAMERA && CAMERA.CONFIDENCE_MIN) || 0.45;
      for (i = 0; i < CAMERA_FACES.length; i++) {
        f = CAMERA_FACES[i];
        var w = work[f];
        var allCol = true;
        for (k = 0; k < 9; k++) if (!w.colors[k]) allCol = false;
        if (w.blurred) { blocked.push(f + ' 面画面模糊，请重拍'); continue; }
        if (w.centerMismatch) { blocked.push(f + ' 面中心块与面不符，请检查展示的面或改色'); continue; }
        if (!allCol) { blocked.push(f + ' 面有未识别的格子，请改色或重拍'); continue; }
        if (!w.ok) {
          reviewFaces.push(f);
          var cells = [];
          for (k = 0; k < 9; k++) {
            var cf = (w.confidences && w.confidences[k]);
            if ((w.uncertain && w.uncertain[k]) || cf == null || cf < CONF ||
                (w.lowConfidence && w.lowConfidence.indexOf(k) >= 0)) cells.push(k);
          }
          for (k = 0; k < cells.length; k++) lowCells.push({ face: f, cell: cells[k] });
        }
      }
      if (blocked.length) {
        cam.errors = ['以下面无法用于重建，请先修正：' + blocked.join('；') + '。'];
        cam.lastAssembly = { ok: false, reason: 'blocked', orientation: null, reviewFaces: reviewFaces.slice(), lowConfidenceCells: lowCells.slice() };
        this.cameraSetStatus('有面无法用于重建（模糊 / 未识别 / 中心不符）：请重拍或改色后再点击「校验并载入 3D」。');
        this.renderCameraUI();
        return false;
      }
      // ---- 5) whole-cube legality + orientation inference (pure plan) ------
      var modelFaces = {};
      for (i = 0; i < CAMERA_FACES.length; i++) modelFaces[CAMERA_FACES[i]] = work[CAMERA_FACES[i]].colors.slice();
      var out;
      try {
        out = CAMERA.assembleCube(modelFaces);
      } catch (err0) {
        cam.errors = ['校验过程出现内部错误：' + ((err0 && err0.message) || err0)];
        cam.lastAssembly = { ok: false, reason: 'exception', error: String((err0 && err0.message) || err0), orientation: null, reviewFaces: reviewFaces.slice(), lowConfidenceCells: lowCells.slice() };
        this.cameraSetStatus('校验过程出现内部错误，已保持输入数据与当前魔方不变。');
        this.renderCameraUI();
        return false;
      }
      // Issue #4 P0 (2026-12-31 review): "legal as-is" is NOT "orientation
      // uniquely determined".  A wrong in-plane rotation can still be a
      // different legal cube state (e.g. a single face-turn state has two
      // distinct legal orientation states), so the as-is fast path is only
      // allowed when every face's orientation is trusted:
      //   * trusted   = live camera capture with the Front/Up guide ('camera'),
      //                 the built-in demo sample ('demo'), or a face whose
      //                 orientation was explicitly verified by the unique
      //                 candidate 「自动校正方向」 control;
      //   * untrusted = uploaded photos ('upload', arbitrary in-plane photo
      //                 rotation), manual grids and unknown sources.
      // Untrusted faces always run the joint orientation search (even when
      // the as-is state is legal) and only a unique legal state is accepted.
      // If the as-is state is legal but several distinct legal states exist,
      // the rebuild fails closed; a second explicit click on 「校验并载入 3D」
      // for the exact same face grids confirms "load the current as-is
      // orientation" (status 'user-confirmed').
      var untrustedFaces = [];
      for (i = 0; i < CAMERA_FACES.length; i++) {
        f = CAMERA_FACES[i];
        if (!this.cameraFaceOrientationTrusted(rawEntries[f])) untrustedFaces.push(f);
      }
      var asIsSig = CAMERA.faceletString(modelFaces);
      // P1-B (2026-12-31 16:24Z review): an explicit confirmation is only valid
      // for the exact face grids that produced the ambiguity, and only when it
      // comes from the dedicated 「按当前方向确认载入」 action (opts.confirmAsIs)
      // - never from a repeated click on 「校验并载入 3D」 (double-click safe).
      if (cam.asIsConfirm && cam.asIsConfirm.sig !== asIsSig) cam.asIsConfirm = null;
      var asIsConfirmed = !!(opts.confirmAsIs && cam.asIsConfirm && cam.asIsConfirm.sig === asIsSig);
      var orientationInfo = null;
      var plannedEntries = {};
      if (out.ok && !untrustedFaces.length) {
        // Guide-aligned live capture / demo sample: orientation is trusted.
        cam.asIsConfirm = null;
        orientationInfo = {
          status: 'as-is', complete: true, distinctStates: 1, legalCount: 1,
          totalCombos: 0, searchedCombos: 0, nodes: 0,
          autoRotated: false, rotatedFaces: [], turns: null, autoApplied: false,
          unknownFaces: [], orientationTrusted: true
        };
      } else {
        var ori = null;
        try {
          if (CAMERA.resolveCubeOrientation) {
            ori = untrustedFaces.length
              ? CAMERA.resolveCubeOrientation(modelFaces, { unknownFaces: untrustedFaces })
              : CAMERA.resolveCubeOrientation(modelFaces);
          }
        } catch (err2) {
          cam.errors = ['方向自动推断出现内部错误：' + ((err2 && err2.message) || err2)];
          cam.lastAssembly = { ok: false, reason: 'exception', error: String((err2 && err2.message) || err2), orientation: null, reviewFaces: reviewFaces.slice(), lowConfidenceCells: lowCells.slice() };
          this.cameraSetStatus('方向自动推断出现内部错误，已保持输入数据与当前魔方不变。');
          this.renderCameraUI();
          return false;
        }
        orientationInfo = ori ? {
          status: ori.status,
          complete: !!ori.complete,
          distinctStates: ori.distinctStates || 0,
          legalCount: ori.legalCount || 0,
          totalCombos: ori.totalCombos || 0,
          searchedCombos: ori.searchedCombos || 0,
          nodes: ori.nodes || 0,
          turns: ori.selected ? ori.selected.turns : null,
          rotatedFaces: ori.selected ? ori.selected.rotatedFaces.slice() : [],
          autoRotated: !!(ori.selected && ori.selected.autoRotated),
          autoApplied: false,
          unknownFaces: untrustedFaces.slice(),
          orientationTrusted: false
        } : { status: 'unavailable', autoApplied: false };
        if (ori && ori.status === 'unique' && ori.selected) {
          var anyTurn = false;
          for (i = 0; i < CAMERA_FACES.length; i++) {
            f = CAMERA_FACES[i];
            var rturns = ori.selected.turns[f] || 0;
            if (!rturns) continue;
            anyTurn = true;
            var planned = this.cameraBuildRotatedFaceEntry(f, rawEntries[f], rturns, rturns * 90, {
              modelGrid: ori.selected.faces[f],
              warning: '已自动推断 ' + f + ' 面面内方向（顺时针旋转 ' + (rturns * 90) + '°），六面合法性校验通过'
            });
            if (!planned) {
              cam.errors = ['方向自动推断写回 ' + f + ' 面失败：已保持输入数据与当前魔方不变。'];
              cam.lastAssembly = { ok: false, reason: 'exception', orientation: orientationInfo, reviewFaces: reviewFaces.slice(), lowConfidenceCells: lowCells.slice() };
              this.renderCameraUI();
              return false;
            }
            plannedEntries[f] = planned;
          }
          out = {
            ok: true,
            errors: [],
            warnings: [],
            faces: ori.selected.faces,
            faceletString: ori.selected.faceletString,
            state: ori.selected.state,
            model: ori.selected.model
          };
          orientationInfo.autoApplied = anyTurn;
          cam.asIsConfirm = null;
        } else if (ori && ori.status === 'ambiguous' && out.ok) {
          // Legal as-is, but several distinct legal orientation states exist:
          // never auto-accept.  The first click fails closed and remembers
          // the exact face grids; a second explicit click on the same data
          // loads the current (as-is) orientation as 'user-confirmed'.
          if (asIsConfirmed) {
            orientationInfo.status = 'user-confirmed';
            orientationInfo.autoRotated = false;
            orientationInfo.rotatedFaces = [];
            orientationInfo.autoApplied = false;
            orientationInfo.confirmedAsIs = true;
            cam.asIsConfirm = null;
          } else {
            var asIsCandText = (ori.legal || []).map(function (l) {
              var parts = [];
              for (var ci4 = 0; ci4 < CAMERA_FACES.length; ci4++) {
                var cf4 = CAMERA_FACES[ci4];
                if (l.turns[cf4]) parts.push(cf4 + ' ' + l.degrees[cf4] + '°');
              }
              return parts.length ? parts.join(' / ') : '全部 0°';
            }).join('；');
            cam.asIsConfirm = {
              sig: asIsSig,
              distinctStates: ori.distinctStates,
              candidates: asIsCandText
            };
            this.lastOrientation = orientationInfo;
            cam.errors = ['方向存在歧义：联合搜索得到 ' + ori.distinctStates +
              ' 个不同的合法魔方状态（' + asIsCandText + '），当前方向（全部 0°）是其中之一，无法仅凭颜色唯一确定六面面内方向（合法 ≠ 唯一正确）。' +
              '系统不会自动选择：请手动旋转/核对对应面后重试；若确认当前方向就是对的，请点击「按当前方向确认载入」按钮（独立按钮，重复点击「校验并载入 3D」不会自动确认）。'];
            cam.lastAssembly = { ok: false, reason: 'ambiguous', ambiguousAsIs: true, orientation: orientationInfo, reviewFaces: reviewFaces.slice(), lowConfidenceCells: lowCells.slice() };
            this.cameraSetStatus('方向存在 ' + ori.distinctStates + ' 个合法候选（含当前方向）：不会自动选择；确认当前方向无误后请点击「按当前方向确认载入」。');
            this.renderCameraUI();
            return false;
          }
        } else {
          this.lastOrientation = orientationInfo;
          if (ori && ori.status === 'ambiguous') {
            var candText = (ori.legal || []).map(function (l) {
              var parts = [];
              for (var ci3 = 0; ci3 < CAMERA_FACES.length; ci3++) {
                var cf3 = CAMERA_FACES[ci3];
                if (l.turns[cf3]) parts.push(cf3 + ' ' + l.degrees[cf3] + '°');
              }
              return parts.length ? parts.join(' / ') : '全部 0°';
            }).join('；');
            cam.errors = ['方向自动推断存在歧义：联合搜索得到 ' + ori.distinctStates +
              ' 个不同的合法魔方状态（' + candText + '），无法唯一确定六面面内方向（合法 ≠ 唯一正确）。' +
              '系统不会任选其一：请手动旋转/核对对应面，或逐格确认后再试。'];
            cam.lastAssembly = { ok: false, reason: 'ambiguous', orientation: orientationInfo, reviewFaces: reviewFaces.slice(), lowConfidenceCells: lowCells.slice() };
            this.cameraSetStatus('方向自动推断未执行：存在 ' + ori.distinctStates +
              ' 个合法方向组合，请手动确认方向（系统不会自动选择）。');
          } else if (ori && ori.status === 'incomplete') {
            cam.errors = (ori.errors && ori.errors.length) ? ori.errors.slice()
              : ['方向自动推断未完成（达到搜索上限），已拒绝载入。'];
            cam.lastAssembly = { ok: false, reason: 'incomplete', orientation: orientationInfo, reviewFaces: reviewFaces.slice(), lowConfidenceCells: lowCells.slice() };
            this.cameraSetStatus('方向自动推断未完成（达到资源上限），无法证明唯一解，已拒绝载入（fail closed）。');
          } else {
            cam.errors = out.errors.slice();
            if (ori && ori.errors && ori.errors.length) cam.errors.push(ori.errors[0]);
            if (reviewFaces.length) {
              cam.errors.push('低置信度面：' + reviewFaces.join('、') + '（整魔方合法性校验未通过，不能仅凭低置信度通过）');
            }
            cam.lastAssembly = { ok: false, reason: 'none', orientation: orientationInfo, reviewFaces: reviewFaces.slice(), lowConfidenceCells: lowCells.slice() };
            this.cameraSetStatus('识别结果未通过合法性校验：0°/90°/180°/270° 面内方向联合推断也没有合法解；请根据下方错误提示点击对应面手动修正贴纸，或重拍该面。');
          }
          this.renderCameraUI();
          return false;
        }
      }
      // ---- 6) build the new model BEFORE committing anything ---------------
      var newCube = CM.fromState(out.state);
      var newMode = newCube.isSolved() ? 'solved' : 'manual';
      var toastMsg = newMode === 'solved' ? '识别成功：魔方已是复原状态' : '识别成功：已载入 3D 魔方，可点击「自动复原」';
      if (orientationInfo && orientationInfo.confirmedAsIs) {
        toastMsg = '识别成功：已按你显式确认的当前方向载入 3D 魔方' +
          (newMode === 'solved' ? '（魔方已是复原状态）' : '，可点击「自动复原」');
      }
      if (orientationInfo && orientationInfo.autoApplied && orientationInfo.rotatedFaces && orientationInfo.rotatedFaces.length) {
        var rotText = [];
        for (var rti = 0; rti < orientationInfo.rotatedFaces.length; rti++) {
          var rtf = orientationInfo.rotatedFaces[rti];
          rotText.push(rtf + ' ' + (orientationInfo.turns[rtf] * 90) + '°');
        }
        toastMsg = '识别成功：已自动推断 ' + rotText.join(' / ') + ' 面内方向并载入 3D 魔方' +
          (newMode === 'solved' ? '（魔方已是复原状态）' : '，可点击「自动复原」');
      }
      if (reviewFaces.length) {
        toastMsg += '（注意：' + reviewFaces.join('、') + ' 面含低置信度色块，已按整魔方合法性校验载入；如与实物不符请重新采集或改色）';
      }
      // ---- 7) commit phase: plain assignments, no fallible work between ----
      cam.asIsConfirm = null;
      this.lastOrientation = orientationInfo;
      for (i = 0; i < CAMERA_FACES.length; i++) {
        f = CAMERA_FACES[i];
        if (plannedEntries[f]) cam.faces[f] = plannedEntries[f];
      }
      this.cube = newCube;
      this.animation = null;
      this.queue = [];
      this.undoStack = [];
      this.redoStack = [];
      this.moveLog = [];
      this.solveMoveCount = 0;
      this.scrambleSeq = [];
      this.scrambleWCA = false;
      this.timer.running = false;
      this.timer.elapsed = 0;
      this.lastSolve = null;
      this.lesson = null;
      this._lessonSig = '';
      this._lessonSeq = (this._lessonSeq || 0) + 1;
      this.mode = newMode;
      cam.errors = [];
      cam.lastAssembly = {
        ok: true,
        orientation: orientationInfo,
        reviewFaces: reviewFaces.slice(),
        lowConfidenceCells: lowCells.slice(),
        faceletString: out.faceletString,
        mode: newMode,
        fromPendingFaces: Object.keys(fromPending)
      };
      cam.justAssembled = true;
      cam.faces = { U: null, D: null, F: null, B: null, L: null, R: null };
      cam.uploads = [];
      // UI side effects after the state is committed; never rolled back.
      try { this.stopAuto(); } catch (eU0) {}
      try { if (this.mode !== 'solved') this.startTimer(); } catch (eU1) {}
      try { this.closeCamera(); } catch (eU2) {}
      try { this.toast(toastMsg); } catch (eU3) {}
      try { this.updateHUD(); } catch (eU4) {}
      return true;
    } catch (errAll) {
      // Atomic: the commit phase is plain assignments, so an exception here
      // can only come from the planning phase (nothing was modified yet).
      cam.errors = ['校验过程出现内部错误：' + ((errAll && errAll.message) || errAll)];
      cam.lastAssembly = { ok: false, reason: 'exception', error: String((errAll && errAll.message) || errAll), orientation: null };
      this.cameraSetStatus('校验过程出现内部错误，已保持输入数据与当前魔方不变。');
      try { this.renderCameraUI(); } catch (eR) {}
      return false;
    } finally {
      cam.assembling = false;
      if (this.el && this.el.btnCameraAssemble) this.el.btnCameraAssemble.disabled = !!cam.justAssembled;
    }
  };

  CubeApp.prototype.renderCameraUI = function () {
    var el = this.el || {};
    var cam = this.camera;
    if (!cam) return;
    if (el.cameraModal) el.cameraModal.classList.toggle('hidden', !cam.open);
    if (el.cameraStatus) el.cameraStatus.textContent = cam.status || '';
    var f = cam.activeFace;
    var zh = (CAMERA && CAMERA.COLOR_ZH) ? CAMERA.COLOR_ZH : {};
    var stUI = this.cameraSchemeState();
    if (el.cameraSchemeFront) el.cameraSchemeFront.value = stUI.front;
    if (el.cameraSchemeUp) el.cameraSchemeUp.value = stUI.up;
    if (el.cameraSchemeInfo) {
      var sparts = [];
      for (var spi = 0; spi < CAMERA_FACES.length; spi++) {
        var pslot = CAMERA_FACES[spi];
        var ptok = stUI.centers[pslot];
        var phex = (CAMERA && CAMERA.COLOR_HEX && CAMERA.COLOR_HEX[ptok]) || '#888';
        sparts.push('<span class="scheme-item"><b>' + (CAMERA_SLOT_ZH[pslot] || pslot) + ' ' + pslot + '</b>' +
          '<i class="scheme-swatch" style="background:' + phex + '"></i>' + ptok + ' ' + (zh[ptok] || '') + '</span>');
      }
      var spend = cam.schemeConfirm
        ? '<span class="scheme-pending">待确认重置：Front=' + cam.schemeConfirm.front + ' / Up=' + cam.schemeConfirm.up + '（再次点「应用方案」清空旧数据并应用）</span>'
        : '';
      el.cameraSchemeInfo.innerHTML = '<span class="scheme-head">标准配色 U-D / F-B / L-R</span>' + sparts.join('') + spend;
    }
    if (el.cameraGuide) {
      var slotOf = this.cameraSlotOfToken(f);
      el.cameraGuide.textContent = '当前采集：' + (CAMERA_SLOT_ZH[slotOf] || slotOf) + ' 位 · ' + f + ' 面（' + (zh[f] || '') + '）· ' + this.cameraGuideText(f);
    }
    if (el.btnCameraShot) el.btnCameraShot.disabled = !cam.stream;
    if (el.btnCameraAssemble) el.btnCameraAssemble.disabled = !!(cam.assembling || cam.justAssembled);
    if (el.btnCameraConfirmAsIs) {
      var pendAsIs = !!cam.asIsConfirm;
      el.btnCameraConfirmAsIs.hidden = !pendAsIs;
      el.btnCameraConfirmAsIs.disabled = !!(cam.assembling || cam.justAssembled);
      if (pendAsIs) {
        el.btnCameraConfirmAsIs.textContent = '按当前方向确认载入（' + (cam.asIsConfirm.distinctStates || 2) + ' 个合法候选）';
      }
    }
    if (el.btnCameraSound) el.btnCameraSound.textContent = (cam.sound === false) ? '拍摄音：关' : '拍摄音：开';
    if (el.btnCameraAuto) {
      var acBtn = this.cameraAutoEnsure();
      el.btnCameraAuto.textContent = acBtn.enabled ? '自动拍摄：开' : '自动拍摄：关';
    }
    var self = this;
    if (el.cameraFaces) {
      var chips = [];
      for (var i = 0; i < CAMERA_FACES.length; i++) {
        var cslot = CAMERA_FACES[i];
        var cf = stUI.centers[cslot];
        var entry = cam.faces[cf];
        var cls = 'cam-chip' + (cf === f ? ' active' : '') + (entry ? (entry.ok ? ' done' : ' warn') : '');
        var mark = entry ? (entry.ok ? '✓' : '!') : '·';
        chips.push('<button type="button" class="' + cls + '" data-cam-face="' + cf + '" title="' +
          (CAMERA_SLOT_ZH[cslot] || cslot) + '位（' + cslot + '）：中心色 ' + cf + ' ' + (zh[cf] || '') + '">' +
          (CAMERA_SLOT_ZH[cslot] || cslot) + ' ' + cf + ' ' + (zh[cf] || '') + ' ' + mark + '</button>');
      }
      el.cameraFaces.innerHTML = chips.join('');
      var btns = el.cameraFaces.querySelectorAll ? el.cameraFaces.querySelectorAll('button[data-cam-face]') : [];
      for (var b = 0; b < btns.length; b++) {
        btns[b].addEventListener('click', function (ev) {
          ev.preventDefault();
          self.selectCameraFace(this.getAttribute('data-cam-face'));
        });
      }
    }
    if (el.cameraGrid) {
      var ent = cam.faces[f];
      var photo = ent ? (this.cameraFlatGrid(ent.photoColors) || ent.photoColors) : null;
      var entConf = ent ? this.cameraFlatGrid(ent.confidences) : null;
      var entUnc = ent ? this.cameraFlatGrid(ent.uncertain) : null;
      var pmap = (CAMERA && CAMERA.photoToModelIndex) ? CAMERA.photoToModelIndex(f, this.cameraGuideUp(f)) : [0, 1, 2, 3, 4, 5, 6, 7, 8];
      var cmin = (CAMERA && CAMERA.CONFIDENCE_MIN) || 0.45;
      var cells = [];
      for (var k = 0; k < 9; k++) {
        // Issue #5: the centre cell always shows the scheme centre colour
        // (even before any scan) and is fixed/known: no uncertainty flag,
        // no confidence participation and no click-to-recolour.  Upload
        // entries whose centre was visually classified keep the legacy
        // editable visual centre (centerFixed === false).
        var fixedCenter = (k === 4) && !(ent && ent.centerFixed === false);
        var tok = fixedCenter ? f : (photo ? photo[k] : null);
        var pm = pmap[k];
        var hex = (tok && CAMERA && CAMERA.COLOR_HEX[tok]) ? CAMERA.COLOR_HEX[tok] : '#2a3445';
        var lowCell = !fixedCenter && !!(tok && ent && ((entConf && entConf[pm] < cmin) || (entUnc && entUnc[pm])));
        var bad = !fixedCenter && photo && (!tok || lowCell);
        var ctitle = fixedCenter
          ? '中心格：由 Front/Up 配色方案固定为 ' + f + ' ' + (zh[f] || '') + '，不参与识别/置信度，不可改色'
          : (lowCell ? '置信度不足：点击改色或点「确认本面无误」' : '点击改色');
        cells.push('<button type="button" class="cam-cell' + (bad ? ' uncertain' : '') + (k === 4 ? ' centre' : '') +
          (fixedCenter ? ' fixed' : '') + '" data-cam-cell="' + k + '" style="background:' + hex + '" title="' +
          ctitle + '"><span>' +
          (tok ? tok + ' ' + (zh[tok] || '') : '?') + '</span></button>');
      }
      el.cameraGrid.innerHTML = cells.join('');
      var cbtns = el.cameraGrid.querySelectorAll ? el.cameraGrid.querySelectorAll('button[data-cam-cell]') : [];
      for (var c = 0; c < cbtns.length; c++) {
        cbtns[c].addEventListener('click', function (ev) {
          ev.preventDefault();
          self.cameraCellClick(Number(this.getAttribute('data-cam-cell')));
        });
      }
    }
    if (el.cameraUploads || el.cameraUploadList) {
      var uploads = cam.uploads || [];
      if (el.cameraUploads) el.cameraUploads.classList.toggle('hidden', !uploads.length);
      if (el.cameraUploadList) {
        var uh = [];
        var ucmin = (CAMERA && CAMERA.CONFIDENCE_MIN) || 0.45;
        var ucounts = {};
        for (var uci = 0; uci < uploads.length; uci++) {
          var ucf0 = uploads[uci].face;
          if (ucf0) ucounts[ucf0] = (ucounts[ucf0] || 0) + 1;
        }
        for (var u = 0; u < uploads.length; u++) {
          var it = uploads[u];
          var r = it.result || {};
          var uf = it.face;
          var ust = r.status || 'fail';
          var utitle = '照片 ' + (u + 1) + (it.name ? '（' + escHtml(it.name) + '）' : '') + ' · 中心块：' +
            (it.detectedFace ? it.detectedFace + '（' + (zh[it.detectedFace] || '') + '）' : '未识别') +
            (uf ? ' → 指定 <b>' + uf + ' 面</b>（' + (zh[uf] || '') + '）' : ' → <b>请选择面</b>');
          var ufaces = [];
          for (var ufi = 0; ufi < CAMERA_FACES.length; ufi++) {
            var ucf = CAMERA_FACES[ufi];
            ufaces.push('<button type="button" class="cam-chip' + (ucf === uf ? ' active' : '') +
              '" data-upload-face="' + ucf + '" data-upload-item="' + u + '">' + ucf + ' ' + (zh[ucf] || '') + '</button>');
          }
          var ucells = [];
          var upmap = (CAMERA && uf) ? CAMERA.photoToModelIndex(uf, this.cameraGuideUp(uf)) : [0, 1, 2, 3, 4, 5, 6, 7, 8];
          for (var uk2 = 0; uk2 < 9; uk2++) {
            var utok = r.photoColors ? r.photoColors[uk2] : null;
            var uhex = (utok && CAMERA && CAMERA.COLOR_HEX[utok]) ? CAMERA.COLOR_HEX[utok] : '#2a3445';
            var umi = upmap[uk2];
            var ulow = !!(utok && ((r.confidences && r.confidences[umi] < ucmin) || (r.uncertain && r.uncertain[umi])));
            ucells.push('<span class="mini-cell' + (!utok ? ' miss' : (ulow ? ' low' : '')) +
              '" style="background:' + uhex + '" title="' + (utok ? utok + ' ' + (zh[utok] || '') : '?') + '"></span>');
          }
          var uwl = (r.warnings || []).slice(0, 2).join('；');
          var unote = '';
          if (uf && ucounts[uf] > 1) {
            unote = ' ⚠ 本批次有 ' + ucounts[uf] + ' 张照片都指向 ' + uf + ' 面' +
              (cam.faces[uf] ? '（且该面已有采集结果）' : '') +
              '：批量采用会跳过，请逐张核对后用「采用此照片」明确选择';
          } else if (uf && cam.faces[uf]) {
            unote = ' ⚠ ' + uf + ' 面已有采集结果：批量采用不会覆盖，点「采用此照片」需再次确认替换';
          }
          var uhint = uf ? (this.cameraGuideText(uf) + (it.faceMismatch ? ' · ⚠ 中心块识别为 ' + it.detectedFace + '，与所选 ' + uf + ' 面不一致' : '') + unote) : '请先选择这张照片对应的面';
          uh.push('<div class="upload-item status-' + ust + '" data-upload-index="' + u + '">' +
            '<div class="upload-thumb-wrap">' +
            (it.preview ? '<img class="upload-thumb" src="' + escHtml(it.preview) + '" alt="" style="transform:rotate(' + ((it.rotation || 0) * 90) + 'deg)">' : '') +
            '</div><div class="upload-info">' +
            '<div class="upload-title">' + utitle + '</div>' +
            '<div class="upload-face-row">' + ufaces.join('') + '</div>' +
            '<div class="upload-grid">' + ucells.join('') + '</div>' +
            '<div class="upload-actions">' +
            '<button type="button" class="btn" data-upload-rot="' + u + '">旋转 90°</button>' +
            '<button type="button" class="btn primary" data-upload-accept="' + u + '">采用此照片</button>' +
            '<button type="button" class="btn ghost" data-upload-drop="' + u + '">丢弃</button>' +
            '</div>' +
            '<div class="upload-warn' + (ust === 'fail' ? ' err' : '') + '">' +
              escHtml(uhint) + (uwl ? ' · ' + escHtml(uwl) : '') +
            '</div></div></div>');
        }
        el.cameraUploadList.innerHTML = uh.join('');
      }
    }
    if (el.cameraWarnings) {
      var ent2 = cam.faces[f];
      var w = (ent2 && ent2.warnings && ent2.warnings.length) ? ent2.warnings : [];
      el.cameraWarnings.textContent = w.length ? '提示：' + w.join('；') : '';
      el.cameraWarnings.classList.toggle('hidden', !w.length);
    }
    if (el.cameraErrors) {
      var errs = cam.errors || [];
      var h = [];
      for (var q = 0; q < errs.length; q++) h.push('<div>• ' + escHtml(errs[q]) + '</div>');
      el.cameraErrors.innerHTML = h.join('');
      el.cameraErrors.classList.toggle('hidden', !errs.length);
    }
  };

  CubeApp.prototype.keydown = function (e) {
    var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    var k = (e.key || '').toLowerCase();
    var helpOpen = this.el.helpModal && !this.el.helpModal.classList.contains('hidden');
    if (helpOpen) {
      if (k === 'h' || k === 'escape') {
        this.showHelp(false);
        e.preventDefault();
      }
      return;
    }
    var camOpen = this.el.cameraModal && !this.el.cameraModal.classList.contains('hidden');
    if (camOpen) {
      if (k === 'escape') { this.closeCamera(); e.preventDefault(); }
      return;
    }
    if (k === 'h') { this.showHelp(true); e.preventDefault(); return; }
    if (k === 'escape') { this.selectedFace = null; this.updateHUD(); return; }
    if (k === 's' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.scramble();
      e.preventDefault();
      return;
    }
    if (e.code === 'Space' || k === ' ') {
      // Space pauses/resumes the continuous auto demo, and advances one step
      // while the demo is in single-step mode (singleStep / step-back / jump).
      var auto = this.auto || {};
      var stepping = !!(auto.steps && auto.steps.length && auto.paused && auto.stepping &&
        auto.index < auto.steps.length);
      if (stepping) this.singleStep();
      else this.togglePause();
      e.preventDefault();
      return;
    }
    if (e.key === 'Backspace') {
      this.undo();
      e.preventDefault();
      return;
    }
    if (k === 'arrowleft') {
      this.autoStepBack();
      e.preventDefault();
      return;
    }
    if (k === 'arrowright') {
      this.singleStep();
      e.preventDefault();
      return;
    }
    if (k === 'x') {
      this.view.pitch += 0.18;
      if (this.view.pitch > 1.25) this.view.pitch = 1.25;
      e.preventDefault();
      return;
    }
    if (k === 'y') { this.view.yaw += 0.25; e.preventDefault(); return; }
    if (k === 'z') { this.view.yaw -= 0.25; e.preventDefault(); return; }
    if ('udlrfb'.indexOf(k) >= 0) {
      var face = k.toUpperCase();
      // WCA white-top/green-front: U always turns the visually top layer.
      this.manualMove(face + (e.shiftKey ? "'" : ''));
      e.preventDefault();
    }
  };

  CubeApp.prototype.applyUrlParams = function () {
    var params;
    try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
    if (params.get('nosound') === '1') this.soundOn = false;
    var method = params.get('method');
    if (method === 'CFOP' || method === 'LBL') this.setSolverMethod(method, false);
    var scramble = params.get('scramble');
    var moves = params.get('moves');
    if (!scramble && !moves) return;
    this.cube = new CM();
    this.undoStack = [];
    this.redoStack = [];
    this.moveLog = [];
    this.solveMoveCount = 0;
    this.scrambleSeq = [];
    this.timer.running = false;
    this.timer.elapsed = 0;
    try {
      if (scramble) {
        var ss = CM.parseSequence(scramble);
        this.scrambleSeq = ss.slice();
        for (var i = 0; i < ss.length; i++) {
          this.cube.applyMove(ss[i]);
          this.moveLog.push(ss[i]);
        }
      }
      if (moves) {
        var mm = CM.parseSequence(moves);
        for (var j = 0; j < mm.length; j++) {
          this.cube.applyMove(mm[j]);
          this.moveLog.push(mm[j]);
        }
      }
    } catch (e) {
      this.toast('URL 中的走法序列无效');
      this.cube = new CM();
      this.scrambleSeq = [];
      this.moveLog = [];
      this.solveMoveCount = 0;
      this.mode = 'solved';
      this.timer.running = false;
      this.timer.elapsed = 0;
      this.updateHUD();
      return;
    }
    if (this.cube.isSolved()) {
      this.mode = 'solved';
    } else {
      this.mode = 'manual';
      this.startTimer();
    }
  };

  CubeApp.prototype.copyScramble = function () {
    if (!this.scrambleSeq.length) { this.toast('当前没有打乱序列'); return; }
    var base = window.location.href.split('?')[0];
    var url = base + '?scramble=' + encodeURIComponent(this.scrambleSeq.join(' '));
    var self = this;
    function fallback() {
      try {
        if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
          window.prompt('复制打乱分享链接：', url);
          return;
        }
      } catch (e) {}
      self.toast('分享链接：' + url);
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { self.toast('分享链接已复制'); }, fallback);
      } else fallback();
    } catch (e) { fallback(); }
  };

  root.CubeApp = CubeApp;
  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      if (!root.cubeApp) root.cubeApp = new CubeApp();
    });
  }
  /* NODE_ONLY_START */
  if (typeof module !== 'undefined') module.exports = { CubeApp: CubeApp };
  /* NODE_ONLY_END */
})(typeof globalThis !== 'undefined' ? globalThis : this);
