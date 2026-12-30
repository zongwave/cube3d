(function (root) {
  'use strict';
  var CM = root.CubeModel;
  /* NODE_ONLY_START */
  if (!CM) {
    CM = require('./model.js').CubeModel;
    root.CubeModel = CM;
  }
  /* NODE_ONLY_END */
  if (!CM) throw new Error('CubeModel is required before CubeLesson');

  // ---------------------------------------------------------------------
  // CubeLesson: turn a CFOP / LBL solve result into a step-by-step lesson.
  //
  // Everything here works in the public WCA frame (white on U, green on F),
  // which is exactly the frame of the solver output and of the 3D view:
  //   * Cross  : white cross on the U layer;
  //   * F2L    : four slots = U-layer corner + the middle-layer edge under it;
  //   * OLL/PLL: the last layer is the D layer (yellow).
  //
  // The lesson never changes the solve result: it only adds teaching data
  // (groups, target pieces / slots, descriptions, formula token positions).
  // ---------------------------------------------------------------------

  var N = { U:[0,1,0], D:[0,-1,0], R:[1,0,0], L:[-1,0,0], F:[0,0,1], B:[0,0,-1] };
  var COLOR_ORDER = ['U','D','R','L','F','B'];
  var COLOR_ZH = { U:'白', D:'黄', R:'红', L:'橙', F:'绿', B:'蓝' };
  var PHASES = ['cross', 'f2l', 'oll', 'pll'];
  var PHASE_LABEL = { cross:'Cross', f2l:'F2L', oll:'OLL', pll:'PLL' };
  var MOVE_RE = /^[UDLRFB](2|')?$/;

  // F2L slots in the public frame: the corner home is on the white (U) layer
  // and the matching middle-layer edge home sits directly below it.
  var SLOTS = [
    { name:'URF', cornerHome:[1,1,1],  edgeHome:[1,0,1],  cornerColors:['U','R','F'], edgeColors:['R','F'] },
    { name:'UFL', cornerHome:[-1,1,1], edgeHome:[-1,0,1], cornerColors:['U','F','L'], edgeColors:['F','L'] },
    { name:'UBL', cornerHome:[-1,1,-1], edgeHome:[-1,0,-1], cornerColors:['U','L','B'], edgeColors:['L','B'] },
    { name:'UBR', cornerHome:[1,1,-1], edgeHome:[1,0,-1], cornerColors:['U','B','R'], edgeColors:['B','R'] }
  ];
  var CROSS_EDGES = [
    { name:'UR', home:[1,1,0],  colors:['U','R'] },
    { name:'UF', home:[0,1,1],  colors:['U','F'] },
    { name:'UL', home:[-1,1,0], colors:['U','L'] },
    { name:'UB', home:[0,1,-1], colors:['U','B'] }
  ];

  function colorsKey(colors) { return colors.slice().sort().join(''); }
  function colorsOf(cu) {
    var out = [];
    for (var i = 0; i < cu.stickers.length; i++) out.push(cu.stickers[i].color);
    return out;
  }
  function pieceKey(cu) { return colorsOf(cu).sort().join(''); }
  function faceOfNormal(n) {
    if (n[1] >= 0.5) return 'U';
    if (n[1] <= -0.5) return 'D';
    if (n[0] >= 0.5) return 'R';
    if (n[0] <= -0.5) return 'L';
    if (n[2] >= 0.5) return 'F';
    if (n[2] <= -0.5) return 'B';
    return null;
  }
  // A piece is placed iff every sticker faces the face whose letter equals
  // the sticker colour (the colour set is the piece identity).
  function isPlaced(cu) {
    for (var i = 0; i < cu.stickers.length; i++) {
      var st = cu.stickers[i];
      if (faceOfNormal(CM.mulVec(cu.rot, st.local)) !== st.color) return false;
    }
    return true;
  }
  function homeOf(cu) {
    var p = [0, 0, 0];
    for (var i = 0; i < cu.stickers.length; i++) {
      var d = N[cu.stickers[i].color];
      if (!d) continue;
      p[0] += d[0]; p[1] += d[1]; p[2] += d[2];
    }
    return p;
  }
  function pieceName(colors, type) {
    var arr = colors.slice().sort(function (a, b) {
      return COLOR_ORDER.indexOf(a) - COLOR_ORDER.indexOf(b);
    });
    var s = '';
    for (var i = 0; i < arr.length; i++) s += (COLOR_ZH[arr[i]] || arr[i]);
    return s + (type === 'corner' ? '角' : '棱');
  }
  function slotSolved(cube, slot) {
    var corner = cube.findCubieByColors(slot.cornerColors);
    if (!corner || !isPlaced(corner)) return false;
    var edge = cube.findCubieByColors(slot.edgeColors);
    if (!edge || !isPlaced(edge)) return false;
    return true;
  }
  // Last-layer pieces by identity: the 4 corners + 4 edges that carry the
  // D (yellow) sticker.  Identity-based so a boundary merge that temporarily
  // displaces one of them is still described correctly.
  function llPieces(cube) {
    var out = [];
    var arr = cube.getCubies();
    for (var i = 0; i < arr.length; i++) {
      var cu = arr[i];
      if (cu.type === 'center') continue;
      if (colorsOf(cu).indexOf('D') >= 0) out.push(cu);
    }
    return out;
  }
  function llOriented(cube, cu) {
    return cu.pos[1] === -1 && cube.colorAt(cu, N.D) === 'D';
  }
  function misorientedLL(cube) {
    var out = [];
    var list = llPieces(cube);
    for (var i = 0; i < list.length; i++) if (!llOriented(cube, list[i])) out.push(list[i]);
    return out;
  }
  function misplacedLL(cube) {
    var out = [];
    var list = llPieces(cube);
    for (var i = 0; i < list.length; i++) if (!isPlaced(list[i])) out.push(list[i]);
    return out;
  }
  function toCube(state) {
    if (!state) return null;
    try {
      if (typeof state.clone === 'function' && typeof state.getCubies === 'function') return state.clone();
      if (state && Array.isArray(state.cubies)) return CM.fromState(state);
    } catch (e) { return null; }
    return null;
  }
  function classifyStage(name) {
    var s = String(name || '');
    if (s.indexOf('F2L') >= 0) return 'f2l';
    if (s.indexOf('第一层') >= 0) return 'f2l';
    if (s.indexOf('中棱') >= 0) return 'f2l';
    if (s.indexOf('OLL') >= 0 || s.indexOf('顶面') >= 0) return 'oll';
    if (s.indexOf('PLL') >= 0 || s.indexOf('顶层排列') >= 0) return 'pll';
    if (s.indexOf('十字') >= 0) return 'cross';
    return 'other';
  }
  function parseFormulaMoves(formula) {
    var out = [];
    var text = String(formula || '').replace(/[()]/g, ' ').replace(/·/g, ' ');
    var parts = text.split(/\s+/);
    for (var i = 0; i < parts.length; i++) if (MOVE_RE.test(parts[i])) out.push(parts[i]);
    return out;
  }
  // Move tokens of one formula invocation.  When the formula has a "·"
  // separator the algorithm is the part after it (the header may contain a
  // case name such as "PLL F" that looks like a face move); otherwise the
  // whole formula is scanned.
  function algTokens(formula) {
    var text = String(formula || '');
    var sep = text.indexOf('·');
    if (sep >= 0) text = text.slice(sep + 1);
    return parseFormulaMoves(text);
  }
  function onlyLastLayerTurns(moves) {
    if (!moves.length) return false;
    for (var i = 0; i < moves.length; i++) if (moves[i].charAt(0) !== 'D') return false;
    return true;
  }
  function isSkipCase(caseName, moves) {
    return /skip/i.test(String(caseName || '')) || onlyLastLayerTurns(moves);
  }

  function uniquePush(list, value) {
    if (list.indexOf(value) < 0) list.push(value);
  }

  function build(cubeState, solveResult, options) {
    options = options || {};
    var cube = toCube(cubeState);
    if (!cube || !solveResult || solveResult.ok === false) return null;
    var simplifiedSteps = solveResult.steps || [];
    var rawSteps = (solveResult.rawSteps && solveResult.rawSteps.length) ? solveResult.rawSteps : null;
    var srcSteps = rawSteps || simplifiedSteps;
    if (!srcSteps.length) return null;
    var sourceKind = rawSteps ? 'raw' : 'simplified';
    var method = options.method || solveResult.method || 'CFOP';
    var i, g, m, s, mv, parsed;

    // 1) Group consecutive steps into teaching groups.
    //    With the solver's raw steps (CFOP, Issue #3 boundary contract) every
    //    group is an exact stage slice: the solver only appends a step once it
    //    has verified the stage, so each group end state strictly satisfies
    //    the group's completion condition (cross done / slot solved / LL
    //    oriented / LL placed).  F2L keeps one group per stage (F2L-1..4);
    //    OLL/PLL sub-stages (edges / corners) are merged into a single
    //    one-look group because the algorithm is one look.
    var rawGroups = [];
    var cur = null;
    for (i = 0; i < srcSteps.length; i++) {
      s = srcSteps[i];
      var phase = classifyStage(s.stage);
      var stageName = s.stage || '';
      var mergeStages = phase === 'oll' || phase === 'pll' || phase === 'cross';
      if (!cur || cur.phase !== phase || (!mergeStages && cur.lastStage !== stageName)) {
        cur = { phase: phase, lastStage: stageName, stageNames: [], from: i, to: i, moves: [], stepIndexes: [] };
        rawGroups.push(cur);
      }
      parsed = CM.parseMove(s.move);
      mv = parsed ? parsed.name : s.move;
      cur.to = i + 1;
      cur.lastStage = stageName;
      if (cur.stageNames.indexOf(stageName) < 0) cur.stageNames.push(stageName);
      cur.moves.push(mv);
      cur.stepIndexes.push(i);
    }
    var normMoves = [];
    for (i = 0; i < srcSteps.length; i++) {
      parsed = CM.parseMove(srcSteps[i].move);
      normMoves.push(parsed ? parsed.name : srcSteps[i].move);
    }

    // 2) Replay the lesson sequence on a private clone: every group gets the
    //    exact cube state before / after its own moves.
    var work = cube.clone();
    var states = [];
    for (g = 0; g < rawGroups.length; g++) {
      var startCube = work.clone();
      for (m = 0; m < rawGroups[g].moves.length; m++) work.applyMove(rawGroups[g].moves[m]);
      states.push({ startCube: startCube, endCube: work.clone() });
    }

    var lesson = {
      method: method,
      totalSteps: srcSteps.length,
      source: sourceKind,
      sequence: srcSteps,
      moves: normMoves,
      simplifiedMoves: simplifiedSteps.map(function (x) { return x.move; }),
      phases: [],
      groups: [],
      steps: [],
      mapping: null,
      jointSteps: [],
      cancelled: [],
      xcross: [],
      skipped: []
    };

    // 3) Group shells.
    for (g = 0; g < rawGroups.length; g++) {
      var rg = rawGroups[g];
      var first = srcSteps[rg.stepIndexes[0]];
      lesson.groups.push({
        index: g,
        phase: rg.phase,
        phaseLabel: PHASE_LABEL[rg.phase] || rg.phase,
        stageNames: rg.stageNames.slice(),
        from: rg.from,
        to: rg.to,
        moves: rg.moves.slice(),
        stepIndexes: rg.stepIndexes.slice(),
        caseName: first.case || '',
        formula: first.formula || '',
        formulaMoves: [],
        formulaRuns: [],
        formulaExact: false,
        completion: null,
        title: rg.lastStage || '步骤',
        desc: '',
        targets: null,
        slot: null,
        mergedWithNext: null,
        mergeNote: ''
      });
    }

    // 4) Formula runs + token positions + per-step views.
    //    Consecutive steps sharing one formula string form a run (an F2L pair
    //    can have an eject run followed by its insertion run).  Inside a run
    //    the moves and formula tokens must correspond one-to-one: for the
    //    solver's raw steps every token matches its move exactly (tokenExact).
    //    A label-only formula (Cross) uses its moves as tokens; foreign
    //    results without an exact match fall back to greedy matching.
    for (g = 0; g < lesson.groups.length; g++) {
      var grp2 = lesson.groups[g];
      var runs = [];
      var nSteps = grp2.stepIndexes.length;
      var k0 = 0;
      while (k0 < nSteps) {
        var si0 = grp2.stepIndexes[k0];
        var s0 = srcSteps[si0];
        var f0 = s0.formula || '';
        var toks0 = algTokens(f0);
        var runLen = 0;
        var exact0 = false;
        if (toks0.length && k0 + toks0.length <= nSteps) {
          // One full formula invocation: its tokens must equal the moves at k0.
          exact0 = true;
          for (var q = 0; q < toks0.length; q++) if (toks0[q] !== grp2.moves[k0 + q]) { exact0 = false; break; }
          if (exact0) runLen = toks0.length;
        }
        if (!runLen) {
          // Label-only formula (e.g. Cross): consecutive steps sharing it form
          // one run and their moves are the tokens; otherwise keep the
          // consecutive same-formula steps as an inexact (greedy) run.
          runLen = 1;
          while (k0 + runLen < nSteps && (srcSteps[grp2.stepIndexes[k0 + runLen]].formula || '') === f0) runLen++;
          exact0 = !toks0.length;
        }
        var run = { index: runs.length, formula: f0, caseName: s0.case || '', stepIndexes: [], moves: [], startInGroup: k0, tokenOffset: 0 };
        for (var rk = 0; rk < runLen; rk++) {
          run.stepIndexes.push(grp2.stepIndexes[k0 + rk]);
          run.moves.push(grp2.moves[k0 + rk]);
        }
        var runToks = exact0 ? run.moves.slice() : toks0;
        run.formulaMoves = runToks;
        run.exact = exact0;
        runs.push(run);
        k0 += runLen;
      }
      var flat = [];
      var allExact = true;
      for (var r = 0; r < runs.length; r++) {
        var rn = runs[r];
        var toks = rn.formulaMoves;
        var exact = rn.exact;
        if (!exact) allExact = false;
        rn.tokenBase = flat.length;
        var cursor = 0;
        for (var k1 = 0; k1 < rn.moves.length; k1++) {
          var tok = -1;
          var tokExact = false;
          if (exact) {
            tok = rn.tokenBase + k1;
            tokExact = true;
          } else {
            var local = -1;
            for (var t = cursor; t < toks.length; t++) {
              if (toks[t] === rn.moves[k1]) { local = t; cursor = t + 1; break; }
            }
            if (local < 0 && cursor < toks.length) { local = cursor; cursor++; }
            if (local >= 0) tok = rn.tokenBase + local;
          }
          var si1 = rn.stepIndexes[k1];
          var sv = srcSteps[si1];
          lesson.steps[si1] = {
            index: si1,
            move: rn.moves[k1],
            stage: sv.stage || '',
            formula: sv.formula || '',
            caseName: sv.case || '',
            slot: sv.slot || '',
            groupIndex: g,
            phase: grp2.phase,
            phaseLabel: grp2.phaseLabel,
            stepInGroup: rn.startInGroup + k1,
            groupSteps: grp2.stepIndexes.length,
            runIndex: r,
            stepInRun: k1,
            tokenIndex: tok,
            tokenExact: tokExact,
            simplifiedIndex: null,
            simplifiedMove: null,
            simplifiedOp: null
          };
        }
        for (var t2 = 0; t2 < toks.length; t2++) flat.push(toks[t2]);
      }
      grp2.formulaRuns = runs;
      grp2.formulaMoves = flat;
      grp2.formulaExact = allExact;
      grp2.formula = runs.length === 1 ? runs[0].formula
        : runs.map(function (x) { return x.formula; }).join(' ; ');
    }

    // 5) Explicit raw <-> simplified mapping (Issue #3).  Every raw step is
    //    either folded into exactly one simplified step or part of a cancelled
    //    (net identity) group.  A simplified step whose raw sources span more
    //    than one teaching group is marked crossGroup and listed in
    //    lesson.jointSteps instead of being silently attributed to one group.
    if (sourceKind === 'raw' && solveResult.stepMap && solveResult.stepMap.length === simplifiedSteps.length) {
      var rawGroupOf = [];
      for (g = 0; g < lesson.groups.length; g++) {
        for (i = lesson.groups[g].from; i < lesson.groups[g].to; i++) rawGroupOf[i] = g;
      }
      function sourcesOf(indexes) {
        var list = [];
        for (var q = 0; q < indexes.length; q++) {
          var ri = indexes[q];
          var sv2 = lesson.steps[ri];
          list.push({
            rawIndex: ri,
            move: normMoves[ri],
            stage: srcSteps[ri].stage || '',
            groupIndex: rawGroupOf[ri],
            formula: srcSteps[ri].formula || '',
            caseName: srcSteps[ri].case || '',
            tokenIndex: sv2 ? sv2.tokenIndex : -1,
            tokenExact: !!(sv2 && sv2.tokenExact)
          });
        }
        return list;
      }
      var coverage = new Array(srcSteps.length);
      for (i = 0; i < coverage.length; i++) coverage[i] = 0;
      var mapSteps = [];
      for (var k = 0; k < solveResult.stepMap.length; k++) {
        var mm = solveResult.stepMap[k];
        var grps = [];
        for (i = 0; i < mm.rawIndexes.length; i++) {
          var ri2 = mm.rawIndexes[i];
          uniquePush(grps, rawGroupOf[ri2]);
          if (coverage[ri2] !== undefined) coverage[ri2]++;
          var svs = lesson.steps[ri2];
          if (svs) {
            svs.simplifiedIndex = k;
            svs.simplifiedMove = mm.move;
            svs.simplifiedOp = mm.merged ? 'merge' : 'single';
          }
        }
        mapSteps.push({
          index: k,
          move: mm.move,
          kind: mm.kind || (mm.merged ? 'merge' : 'single'),
          merged: !!mm.merged,
          rawIndexes: mm.rawIndexes.slice(),
          groups: grps,
          crossGroup: grps.length > 1,
          stages: (mm.stages || []).slice(),
          crossStage: !!mm.crossStage,
          sources: sourcesOf(mm.rawIndexes)
        });
      }
      var mapCancelled = [];
      var rawCancelled = solveResult.cancelled || [];
      for (var ci = 0; ci < rawCancelled.length; ci++) {
        var cc = rawCancelled[ci];
        var cgrps = [];
        for (i = 0; i < cc.rawIndexes.length; i++) {
          var ri3 = cc.rawIndexes[i];
          uniquePush(cgrps, rawGroupOf[ri3]);
          if (coverage[ri3] !== undefined) coverage[ri3]++;
          var cvs = lesson.steps[ri3];
          if (cvs) {
            cvs.simplifiedIndex = null;
            cvs.simplifiedMove = null;
            cvs.simplifiedOp = 'cancelled';
          }
        }
        mapCancelled.push({
          index: ci,
          kind: 'cancel',
          move: null,
          rawIndexes: cc.rawIndexes.slice(),
          groups: cgrps,
          crossGroup: cgrps.length > 1,
          stages: (cc.stages || []).slice(),
          crossStage: !!cc.crossStage,
          sources: sourcesOf(cc.rawIndexes)
        });
      }
      var covered = true;
      for (i = 0; i < coverage.length; i++) if (coverage[i] !== 1) covered = false;
      lesson.mapping = {
        valid: covered,
        rawCount: srcSteps.length,
        simplifiedCount: simplifiedSteps.length,
        steps: mapSteps,
        cancelled: mapCancelled
      };
      lesson.cancelled = mapCancelled;
      for (var mj = 0; mj < mapSteps.length; mj++) if (mapSteps[mj].crossGroup) lesson.jointSteps.push(mapSteps[mj]);
      for (var cj = 0; cj < mapCancelled.length; cj++) if (mapCancelled[cj].crossGroup) lesson.jointSteps.push(mapCancelled[cj]);
      // Boundary notes: the group's last raw move shares a simplified step
      // (or a cancellation) with the next group's first raw move.
      for (g = 0; g + 1 < lesson.groups.length; g++) {
        var Gb = lesson.groups[g];
        var lastRaw = Gb.to - 1;
        var nextRaw = Gb.to;
        var hit = null;
        for (var qm = 0; qm < mapSteps.length && !hit; qm++) {
          if (mapSteps[qm].rawIndexes.indexOf(lastRaw) >= 0 && mapSteps[qm].rawIndexes.indexOf(nextRaw) >= 0) hit = mapSteps[qm];
        }
        for (var qc = 0; qc < mapCancelled.length && !hit; qc++) {
          if (mapCancelled[qc].rawIndexes.indexOf(lastRaw) >= 0 && mapCancelled[qc].rawIndexes.indexOf(nextRaw) >= 0) hit = mapCancelled[qc];
        }
        if (hit) {
          Gb.mergedWithNext = {
            kind: hit.kind,
            simplifiedIndex: hit.move ? hit.index : null,
            move: hit.move,
            rawMoves: hit.sources.map(function (x) { return x.move; })
          };
          Gb.mergeNote = hit.kind === 'cancel'
            ? '（简化解法中与下一组抵消）'
            : '（简化解法中与下一组合并为 ' + hit.move + '）';
        }
      }
    }

    // 6) CFOP F2L: attribute the slot each pair works on.
    //    The solver tags every F2L step with its target slot (already in the
    //    public frame, e.g. 'UFL'); use the majority tag of the group.  The
    //    state-based fallback is only for foreign results without tags.
    if (method === 'CFOP') {
      var attributed = {};
      for (g = 0; g < lesson.groups.length; g++) {
        var G = lesson.groups[g];
        if (G.phase !== 'f2l') continue;
        var tagCounts = {}, bestTag = null, bestN = 0;
        for (i = 0; i < G.stepIndexes.length; i++) {
          var tag = srcSteps[G.stepIndexes[i]].slot;
          if (!tag) continue;
          tagCounts[tag] = (tagCounts[tag] || 0) + 1;
          if (tagCounts[tag] > bestN) { bestN = tagCounts[tag]; bestTag = tag; }
        }
        if (bestTag) { G.slot = bestTag; attributed[bestTag] = true; }
      }
      var pending = [];
      var carry = [];
      function assignSlot(grp, slot) {
        if (!grp || grp.slot || !slot || attributed[slot.name]) return false;
        grp.slot = slot.name;
        attributed[slot.name] = true;
        return true;
      }
      for (g = 0; g < lesson.groups.length; g++) {
        var G3 = lesson.groups[g];
        if (G3.phase !== 'f2l' || G3.slot) continue;
        if (carry.length) assignSlot(G3, carry.shift());
        var st0 = states[g].startCube, st1 = states[g].endCube;
        for (i = 0; i < SLOTS.length; i++) {
          if (attributed[SLOTS[i].name]) continue;
          if (!slotSolved(st0, SLOTS[i]) && slotSolved(st1, SLOTS[i])) {
            if (!G3.slot && pending.length === 0) assignSlot(G3, SLOTS[i]);
            else if (pending.length) assignSlot(pending.shift(), SLOTS[i]);
            else carry.push(SLOTS[i]);
          }
        }
        if (!G3.slot) pending.push(G3);
      }
      for (g = 0; g < lesson.groups.length; g++) {
        var G4 = lesson.groups[g];
        if (G4.phase !== 'f2l' || G4.slot) continue;
        var stStart = states[g].startCube;
        for (i = 0; i < SLOTS.length; i++) {
          if (!attributed[SLOTS[i].name] && !slotSolved(stStart, SLOTS[i])) { assignSlot(G4, SLOTS[i]); break; }
        }
        if (!G4.slot) {
          for (i = 0; i < SLOTS.length; i++) {
            if (!attributed[SLOTS[i].name]) { assignSlot(G4, SLOTS[i]); break; }
          }
        }
      }
    }

    // 7) Teaching metadata (title / description / target pieces + slots) and
    //    the explicit completion condition of every group.
    var f2lCount = 0;
    for (g = 0; g < lesson.groups.length; g++) {
      var grp = lesson.groups[g];
      var stt = states[g];
      var caseName = grp.caseName;
      if (grp.phase === 'cross') {
        grp.completion = { kind: 'cross', pieces: CROSS_EDGES.map(function (e) { return colorsKey(e.colors); }) };
        var miss = [];
        for (i = 0; i < CROSS_EDGES.length; i++) {
          var ce = CROSS_EDGES[i];
          var wcu = stt.startCube.findCubieByColors(ce.colors);
          if (wcu && !isPlaced(wcu)) miss.push(ce);
        }
        if (!miss.length) miss = CROSS_EDGES.slice();
        grp.title = 'Cross 白十字';
        grp.desc = '白十字：把 4 个白色棱块归位到顶层十字';
        grp.targets = {
          cubies: miss.map(function (e) { return colorsKey(e.colors); }),
          slots: miss.map(function (e) { return e.home.slice(); }),
          label: miss.map(function (e) { return pieceName(e.colors, 'edge'); }).join(' / ')
        };
      } else if (grp.phase === 'f2l') {
        f2lCount++;
        grp.completion = { kind: 'slot', slot: grp.slot || null };
        if (method === 'CFOP') {
          var nm = /F2L-(\d+)/.exec(grp.stageNames[grp.stageNames.length - 1] || '');
          var pairNo = nm ? Number(nm[1]) : f2lCount;
          grp.title = 'F2L pair ' + pairNo;
          var slot = null;
          for (i = 0; i < SLOTS.length; i++) if (SLOTS[i].name === grp.slot) slot = SLOTS[i];
          if (slot) {
            grp.desc = pieceName(slot.cornerColors, 'corner') + ' + ' + pieceName(slot.edgeColors, 'edge') + ' → ' + slot.name + ' 槽位';
            grp.targets = {
              cubies: [colorsKey(slot.cornerColors), colorsKey(slot.edgeColors)],
              slots: [slot.cornerHome.slice(), slot.edgeHome.slice()],
              label: pieceName(slot.cornerColors, 'corner') + ' + ' + pieceName(slot.edgeColors, 'edge') + ' → ' + slot.name
            };
          } else {
            grp.desc = '把一组 F2L 角块 + 棱块插入槽位';
          }
        } else if ((grp.stageNames[0] || '').indexOf('中棱') >= 0 || (grp.stageNames[0] || '').indexOf('F2L') >= 0) {
          var mid = [];
          var arrM = stt.startCube.getCubies();
          for (i = 0; i < arrM.length; i++) {
            var mc = arrM[i];
            if (mc.type !== 'edge') continue;
            var mcols = colorsOf(mc);
            if (mcols.indexOf('U') >= 0 || mcols.indexOf('D') >= 0) continue;
            if (!isPlaced(mc)) mid.push(mc);
          }
          grp.title = '中棱（中间层棱块）';
          grp.desc = '中棱：把中间层棱块插入对应的 F2L 槽位';
          if (mid.length) {
            grp.targets = {
              cubies: mid.map(pieceKey),
              slots: mid.map(homeOf),
              label: mid.map(function (c) { return pieceName(colorsOf(c), 'edge'); }).join(' / ')
            };
          }
        } else {
          var wc = [];
          var arrC = stt.startCube.getCubies();
          for (i = 0; i < arrC.length; i++) {
            var wco = arrC[i];
            if (wco.type !== 'corner') continue;
            if (colorsOf(wco).indexOf('U') < 0) continue;
            if (!isPlaced(wco)) wc.push(wco);
          }
          grp.title = '第一层角（白色角块）';
          grp.desc = '第一层角：把白色角块归位到顶层角位置';
          if (wc.length) {
            grp.targets = {
              cubies: wc.map(pieceKey),
              slots: wc.map(homeOf),
              label: wc.map(function (c) { return pieceName(colorsOf(c), 'corner'); }).join(' / ')
            };
          }
        }
      } else if (grp.phase === 'oll') {
        grp.completion = { kind: 'oll' };
        grp.title = 'OLL 顶层朝向';
        if (isSkipCase(caseName, grp.moves)) {
          grp.desc = (caseName || 'OLL') + '：顶层朝向已正确，只需调整最后一层（AUF）';
          grp.targets = { cubies: llPieces(stt.startCube).map(pieceKey), slots: [], label: '最后一层（AUF 对齐）' };
        } else {
          var bad = misorientedLL(stt.startCube);
          if (!bad.length) bad = llPieces(stt.startCube);
          grp.desc = (caseName ? caseName + '：' : '') + '把最后一层（黄色面）朝向翻正' +
            (bad.length ? '（' + bad.length + ' 个顶层块朝向错误）' : '');
          grp.targets = {
            cubies: bad.map(pieceKey),
            slots: [],
            label: bad.map(function (c) { return pieceName(colorsOf(c), c.type); }).join(' / ')
          };
        }
      } else if (grp.phase === 'pll') {
        grp.completion = { kind: 'pll' };
        grp.title = 'PLL 顶层排列';
        if (isSkipCase(caseName, grp.moves)) {
          grp.desc = (caseName || 'PLL') + '：顶层已排好，只需调整最后一层（AUF）对齐';
          grp.targets = { cubies: llPieces(stt.startCube).map(pieceKey), slots: [], label: '最后一层（AUF 对齐）' };
        } else {
          var mis = misplacedLL(stt.startCube);
          if (!mis.length) mis = llPieces(stt.startCube);
          grp.desc = (caseName ? caseName + '：' : '') + '把最后一层的块交换到正确位置' +
            (mis.length ? '（' + mis.length + ' 个块不在原位）' : '');
          grp.targets = {
            cubies: mis.map(pieceKey),
            slots: mis.map(homeOf),
            label: mis.map(function (c) { return pieceName(colorsOf(c), c.type); }).join(' / ')
          };
        }
      } else {
        grp.completion = { kind: 'other' };
        grp.title = grp.stageNames[0] || '步骤';
        grp.desc = grp.title;
      }
      if (grp.mergeNote) grp.desc += grp.mergeNote;
    }

    // 7b) Empty / skipped stages (XCross, slots solved at start, skipped
    //     phases) are reported explicitly instead of fabricating empty groups.
    if (method === 'CFOP') {
      var crossEnd = cube;
      for (g = 0; g < lesson.groups.length; g++) if (lesson.groups[g].phase === 'cross') crossEnd = states[g].endCube;
      var attributedSlots = {};
      var f2lStagesSeen = {};
      for (g = 0; g < lesson.groups.length; g++) {
        var Gf = lesson.groups[g];
        if (Gf.phase !== 'f2l') continue;
        if (Gf.slot) attributedSlots[Gf.slot] = true;
        for (i = 0; i < Gf.stageNames.length; i++) f2lStagesSeen[Gf.stageNames[i]] = true;
      }
      var missingSlots = [];
      for (i = 0; i < SLOTS.length; i++) {
        var sl = SLOTS[i];
        if (attributedSlots[sl.name]) continue;
        if (slotSolved(crossEnd, sl)) {
          if (slotSolved(cube, sl)) {
            lesson.skipped.push({ phase: 'f2l', stage: null, slot: sl.name, reason: 'solved-at-start' });
          } else {
            lesson.xcross.push(sl.name);
            missingSlots.push({ slot: sl.name, reason: 'xcross' });
          }
        }
      }
      for (var fk = 1; fk <= 4; fk++) {
        var stn = 'F2L-' + fk;
        if (f2lStagesSeen[stn]) continue;
        var ms = missingSlots.length ? missingSlots.shift() : null;
        lesson.skipped.push({
          phase: 'f2l',
          stage: stn,
          slot: ms ? ms.slot : null,
          reason: ms ? ms.reason : 'empty'
        });
      }
    }

    // 8) Phase chips (Cross / F2L / OLL / PLL; missing phases are reported as
    //    "skip" instead of being hidden, e.g. a PLL skip).
    var agg = {};
    for (g = 0; g < lesson.groups.length; g++) {
      var GP = lesson.groups[g];
      if (!agg[GP.phase]) agg[GP.phase] = { from: GP.from, to: GP.to, groups: 0 };
      agg[GP.phase].to = GP.to;
      agg[GP.phase].groups++;
    }
    lesson.phases = PHASES.map(function (ph) {
      var a = agg[ph];
      if (!a) return { phase: ph, label: PHASE_LABEL[ph], from: 0, to: 0, steps: 0, groups: 0, present: false };
      return { phase: ph, label: PHASE_LABEL[ph], from: a.from, to: a.to, steps: a.to - a.from, groups: a.groups, present: true };
    });
    for (i = 0; i < lesson.phases.length; i++) {
      if (!lesson.phases[i].present) lesson.skipped.push({ phase: lesson.phases[i].phase, stage: null, slot: null, reason: 'skip' });
    }

    return lesson;
  }

  // Pure view state for a given executed-step count (auto.index).
  function viewAt(lesson, stepIndex) {
    if (!lesson) return null;
    var total = lesson.totalSteps;
    var idx = Number(stepIndex);
    if (!isFinite(idx)) idx = 0;
    idx = Math.max(0, Math.min(total, Math.round(idx)));
    var group = null;
    if (lesson.groups.length) {
      if (idx >= total) group = lesson.groups[lesson.groups.length - 1];
      else {
        for (var g = 0; g < lesson.groups.length; g++) {
          if (idx >= lesson.groups[g].from && idx < lesson.groups[g].to) { group = lesson.groups[g]; break; }
        }
      }
    }
    var step = idx < total ? (lesson.steps[idx] || null) : null;
    var phases = [];
    for (var i = 0; i < lesson.phases.length; i++) {
      var p = lesson.phases[i];
      var state = 'todo';
      if (!p.present) state = 'skip';
      else if (idx >= p.to) state = 'done';
      else if (idx >= p.from) state = 'active';
      phases.push({
        phase: p.phase, label: p.label, from: p.from, to: p.to, steps: p.steps, present: p.present,
        state: state,
        doneSteps: p.present ? Math.max(0, Math.min(p.steps, idx - p.from)) : 0
      });
    }
    var highlight = null;
    if (idx < total && group && group.targets) {
      highlight = {
        cubies: group.targets.cubies.slice(),
        slots: group.targets.slots.map(function (sp) { return sp.slice(); })
      };
    }
    return {
      stepIndex: idx, total: total, finished: idx >= total,
      group: group, step: step, phases: phases, highlight: highlight
    };
  }

  var CubeLesson = {
    build: build,
    viewAt: viewAt,
    classifyStage: classifyStage,
    pieceName: pieceName,
    parseFormulaMoves: parseFormulaMoves,
    SLOTS: SLOTS,
    CROSS_EDGES: CROSS_EDGES,
    PHASES: PHASES
  };
  root.CubeLesson = CubeLesson;
  /* NODE_ONLY_START */
  if (typeof module !== 'undefined') module.exports = { CubeLesson: CubeLesson };
  /* NODE_ONLY_END */
})(typeof globalThis !== 'undefined' ? globalThis : this);
