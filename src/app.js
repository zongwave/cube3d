(function (root) {
  'use strict';
  var CM = root.CubeModel;
  var SOLVER = root.CubeSolver;
  var CFOP = root.CubeSolverCFOP;
  var RENDER = root.CubeRenderer;
  var LESSON = root.CubeLesson;
  /* NODE_ONLY_START */
  if (!CM) CM = require('./model.js').CubeModel;
  if (!SOLVER) SOLVER = require('./solver.js').CubeSolver;
  if (!CFOP) CFOP = require('./solver_cfop.js').CubeSolverCFOP;
  if (!RENDER) RENDER = require('./render.js').CubeRenderer;
  if (!LESSON) LESSON = require('./lesson.js').CubeLesson;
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
    this.auto = { steps:[], index:0, playing:false, paused:false, speed:1, single:false };
    this.bestTime = parseInt(readStore('cube3d.bestTime', '0'), 10) || 0;
    this.bestMoves = parseInt(readStore('cube3d.bestMoves', '0'), 10) || 0;
    this.solverMethod = readStore('cube3d.solverMethod', 'CFOP') === 'LBL' ? 'LBL' : 'CFOP';
    this.lastSolve = null;
    this.lesson = null;
    this._lessonSeq = 0;
    this._lessonSig = '';
    this.el = {};
    var ids = ['status','timer','moveCount','bestTime','bestMoves','recentMoves','scrambleText',
      'stageNow','formulaNow','progressBar','progressText','stageBadge','hud','btnScramble','btnSolve',
      'btnUndo','btnRedo','btnReset','btnHelp','btnSound','btnPause','btnStep','btnSkip','btnCopyScramble',
      'hudToggle','speedSelect','helpModal','btnCloseHelp','toast',
      'solverSelect','solveInfo','solveWarn',
      'lessonPanel','lessonHead','lessonProgress','lessonPhases','lessonTitle','lessonDesc',
      'lessonTarget','lessonFormula','lessonGroups','lessonSteps','btnPrevStep'];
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
      this.mode = 'paused';
      this.toast('已暂停');
    } else if (this.auto.paused) {
      this.auto.paused = false;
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
    if (k === 'h') { this.showHelp(true); e.preventDefault(); return; }
    if (k === 'escape') { this.selectedFace = null; this.updateHUD(); return; }
    if (k === 's' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.scramble();
      e.preventDefault();
      return;
    }
    if (e.code === 'Space' || k === ' ') {
      this.togglePause();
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
    function fallback() { window.prompt('复制打乱分享链接：', url); }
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
