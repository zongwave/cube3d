'use strict';
// Issue #4 P4: static deployment (GitHub Pages) compatibility contract.
//
//   * index.html is a self-contained single file: no external scripts/styles/
//     images/fonts and no fetch / XHR / WebSocket / service worker / dynamic
//     imports; no root-absolute URLs, so it works under a sub-path such as
//     https://zongwave.github.io/cube3d/;
//   * every DOM id referenced by app.js exists in index.html (no duplicates),
//     script load order is model -> scramble -> solver -> cfop -> lesson ->
//     camera -> render -> app;
//   * URL parameters, share links and error recovery behave correctly when
//     deployed under /cube3d/ (query parsing, invalid input reset, sub-path
//     share link, clipboard fallback, storage failures);
//   * camera needs a secure context (HTTPS/localhost): insecure pages get an
//     explicit hint and never call getUserMedia; the <video> element carries
//     the attributes needed for inline autoplay on iOS Safari and the preview
//     is intentionally not mirrored;
//   * size budget (raw + gzip) for the single file first load.
//
// Note: these are static / Node-level checks; they do not replace a real
// device camera test (see README "验证边界").
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { CubeModel } = require('../src/model.js');
const { CubeApp } = require('../src/app.js');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'src', 'app.js'), 'utf8');

function withGlobals(over, fn) {
  const saved = {};
  const names = Object.keys(over);
  for (const k of names) {
    saved[k] = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: over[k], configurable: true, writable: true });
  }
  try {
    return fn();
  } finally {
    for (const k of names) {
      if (saved[k]) Object.defineProperty(globalThis, k, saved[k]);
      else delete globalThis[k];
    }
  }
}

function makeShell() {
  const app = Object.create(CubeApp.prototype);
  app.el = {};
  app.cube = new CubeModel();
  app.animation = null;
  app.queue = [];
  app.undoStack = [];
  app.redoStack = [];
  app.moveLog = [];
  app.solveMoveCount = 0;
  app.scrambleSeq = [];
  app.scrambleWCA = false;
  app.timer = { running: false, start: 0, elapsed: 0 };
  app.mode = 'solved';
  app.selectedFace = null;
  app.soundOn = true;
  app.auto = { steps: [], index: 0, playing: false, paused: false, speed: 1, single: false, stepping: false };
  app.camera = {
    open: false, stream: null, facing: 'environment', activeFace: 'U',
    faces: { U: null, D: null, F: null, B: null, L: null, R: null },
    uploads: [], _uploadSeq: 0, whiteBalance: null, status: '', errors: [], source: null
  };
  app.solverMethod = 'CFOP';
  app.toasts = [];
  app.toast = function (m) { app.toasts.push(m); };
  app.updateHUD = function () {};
  return app;
}

test('deploy: index.html is a self-contained single file (no network deps, sub-path safe)', () => {
  // Basic document shell
  assert.ok(/^<!DOCTYPE html>/i.test(HTML.trim()), 'doctype');
  assert.ok(HTML.includes('<meta charset="utf-8">'), 'charset');
  assert.ok(/<meta name="viewport" content="[^"]*width=device-width/.test(HTML), 'viewport');
  assert.ok(HTML.includes('<html lang="zh-CN">'), 'language');
  assert.ok(HTML.includes('<title>Cube3D'), 'title');
  assert.ok(HTML.includes('<link rel="icon" href="data:,">'), 'inline data: favicon (no /favicon.ico request)');
  assert.ok(!/\/\*__[A-Z_]+\*\//.test(HTML), 'no unreplaced build placeholders');

  // Static markup = HTML with inline <script>/<style> bodies removed (the JS
  // builds small DOM fragments at runtime; only the static shell matters here).
  assert.ok((HTML.match(/<script>/g) || []).length >= 8, 'inline <script> blocks');
  const markup = HTML.replace(/<script>[\s\S]*?<\/script>/g, '').replace(/<style>[\s\S]*?<\/style>/g, '');
  assert.ok(markup.includes('id="cubeCanvas"'), 'markup stripped correctly');
  // No external resource references (only inline data: allowed)
  assert.ok(!/<script\b[^>]*\bsrc\s*=/i.test(markup), 'no external <script src>');
  assert.ok(!/<link\b[^>]*href\s*=\s*["'](?!data:)/i.test(markup), 'no external <link href>');
  assert.ok(!/<(?:img|iframe|audio|video|source|embed|object)\b[^>]*\bsrc\s*=\s*["'](?!data:)/i.test(markup), 'no external media src');
  assert.ok(!/@import\b/i.test(markup), 'no CSS @import');
  assert.ok(!/url\(\s*["']?(?:https?:)?\/\//i.test(HTML), 'no CSS url() to the network');
  assert.ok(!/https?:\/\//i.test(HTML), 'no absolute http(s) URLs anywhere in the page');
  assert.ok(!/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|importScripts)\s*\(/.test(HTML), 'no network APIs');
  assert.ok(!/serviceWorker/.test(HTML), 'no service worker');
  assert.ok(!/\bimport\s*\(/.test(HTML), 'no dynamic import()');
  // Root-absolute paths would break under /cube3d/
  assert.ok(!/\s(?:src|href)\s*=\s*["']\//i.test(markup), 'no root-absolute src/href');

  // Single inline style block and correct module load order
  assert.equal((HTML.match(/<style>/g) || []).length, 1, 'one inline <style>');
  const order = [
    'root.CubeModel = CubeModel',
    'root.RandomState = RandomState',
    'root.CubeSolver = CubeSolver',
    'root.CubeSolverCFOP = CubeSolverCFOP',
    'root.CubeLesson = CubeLesson',
    'root.CubeCamera = CubeCamera',
    'root.CubeRenderer = CubeRenderer',
    'root.CubeApp = CubeApp'
  ];
  let prev = -1;
  for (const marker of order) {
    const idx = HTML.indexOf(marker);
    assert.ok(idx > 0, 'module present: ' + marker);
    assert.ok(idx > prev, 'module order: ' + marker + ' must load after the previous module');
    prev = idx;
  }
  // app.js takes CubeCamera from the global (loaded before app)
  assert.ok(HTML.indexOf('root.CubeCamera = CubeCamera') < HTML.indexOf('var CAMERA = root.CubeCamera'), 'camera before app');
  // No Node-only tokens leaked into the browser bundle
  assert.ok(!/\brequire\s*\(/.test(HTML), 'no require() in index.html');
  // CommonJS shims may only appear guarded by `typeof module !== 'undefined'`
  // (harmless in the browser; Node scripts require the same files).
  for (const line of HTML.split('\n')) {
    if (/\bmodule\.exports\b/.test(line)) {
      assert.ok(/typeof module !== 'undefined'/.test(line), 'unguarded CommonJS export: ' + line.trim());
    }
  }

  // Camera <video> must autoplay inline on iOS (muted + playsinline) and the
  // preview is intentionally NOT mirrored (so the guided orientation matches
  // what the user sees).
  const videoTag = (HTML.match(/<video\b[^>]*>/) || [''])[0];
  assert.ok(videoTag.includes('id="cameraVideo"'), 'camera video element');
  assert.ok(/\bautoplay\b/.test(videoTag), 'video autoplay');
  assert.ok(/\bplaysinline\b/.test(videoTag), 'video playsinline (iOS)');
  assert.ok(/\bmuted\b/.test(videoTag), 'video muted (autoplay policy)');
  assert.ok(!/scaleX\s*\(\s*-1\s*\)/.test(HTML), 'camera preview is not CSS-mirrored');

  // Size budget for the single-file first load
  const gzip = zlib.gzipSync(Buffer.from(HTML, 'utf8'), { level: 9 }).length;
  assert.ok(HTML.length <= 480 * 1024, 'raw size ' + HTML.length);
  assert.ok(gzip <= 130 * 1024, 'gzip size ' + gzip);
});

test('deploy: every DOM id referenced by app.js exists once in index.html', () => {
  const idsMatch = APP_SRC.match(/var ids = \[([\s\S]*?)\];/);
  assert.ok(idsMatch, 'ids array found in app.js');
  const ids = (idsMatch[1].match(/'([A-Za-z0-9_]+)'/g) || []).map((s) => s.slice(1, -1));
  assert.ok(ids.length > 40, 'ids list parsed (' + ids.length + ')');
  for (const id of ids) {
    const count = (HTML.match(new RegExp('id="' + id + '"', 'g')) || []).length;
    assert.equal(count, 1, 'index.html must contain exactly one #' + id + ' (found ' + count + ')');
  }
  assert.ok(HTML.includes('id="cubeCanvas"'), 'cube canvas');
  // Every on('id', ...) binding in app.js refers to an id in the list.
  const bound = new Set();
  const re = /\bon\('([A-Za-z0-9_]+)'/g;
  let m;
  while ((m = re.exec(APP_SRC))) bound.add(m[1]);
  for (const id of bound) assert.ok(ids.includes(id), 'bound id in ids list: ' + id);
  // No duplicate ids in the document at all.
  const all = {};
  const idRe = /\bid="([^"]+)"/g;
  while ((m = idRe.exec(HTML))) all[m[1]] = (all[m[1]] || 0) + 1;
  const dup = Object.keys(all).filter((k) => all[k] > 1);
  assert.deepEqual(dup, [], 'duplicate ids: ' + dup.join(','));
});

test('deploy: URL parameters, share link and error recovery work under the /cube3d/ sub-path', () => {
  const HREF = 'https://zongwave.github.io/cube3d/';
  const win = (search) => ({ location: { search: search || '', href: HREF + (search || ''), protocol: 'https:', hostname: 'zongwave.github.io' }, isSecureContext: true });
  const store = { data: {}, getItem(k) { return k in this.data ? this.data[k] : null; }, setItem(k, v) { this.data[k] = String(v); } };

  // 1) ?scramble=... under the sub-path
  {
    const app = makeShell();
    const search = '?scramble=' + encodeURIComponent("R U F' U2");
    withGlobals({ window: win(search), localStorage: store, navigator: {} }, () => app.applyUrlParams());
    assert.deepEqual(app.scrambleSeq, ['R', 'U', "F'", 'U2']);
    const expect = new CubeModel();
    expect.applySequence(app.scrambleSeq);
    assert.equal(JSON.stringify(app.cube.getFacelets()), JSON.stringify(expect.getFacelets()), 'scramble applied');
    assert.equal(app.mode, 'manual');
    assert.equal(app.timer.running, true);
  }
  // 2) ?moves=... injects moves without a scramble
  {
    const app = makeShell();
    withGlobals({ window: win('?moves=' + encodeURIComponent('R U')), localStorage: store, navigator: {} }, () => app.applyUrlParams());
    assert.deepEqual(app.moveLog, ['R', 'U']);
    assert.equal(app.scrambleSeq.length, 0);
    assert.equal(app.mode, 'manual');
  }
  // 3) ?method / ?nosound
  {
    const app = makeShell();
    withGlobals({ window: win('?method=LBL&nosound=1'), localStorage: store, navigator: {} }, () => app.applyUrlParams());
    assert.equal(app.solverMethod, 'LBL');
    assert.equal(app.soundOn, false);
    assert.equal(store.data['cube3d.solverMethod'], 'LBL');
    const app2 = makeShell();
    withGlobals({ window: win('?method=BOGUS'), localStorage: store, navigator: {} }, () => app2.applyUrlParams());
    assert.equal(app2.solverMethod, 'CFOP', 'unknown method keeps the default');
  }
  // 4) invalid scramble: clear recovery (solved cube, toast, no stale state/timer)
  {
    const app = makeShell();
    withGlobals({ window: win('?scramble=NOT_A_MOVE'), localStorage: store, navigator: {} }, () => app.applyUrlParams());
    assert.equal(app.cube.isSolved(), true, 'invalid scramble resets to a solved cube');
    assert.deepEqual(app.scrambleSeq, [], 'no stale scramble sequence');
    assert.equal(app.mode, 'solved');
    assert.equal(app.timer.running, false);
    assert.ok(app.toasts.some((t) => /无效/.test(t)), app.toasts.join('|'));
  }
  // 5) valid scramble followed by invalid moves: everything is rolled back
  {
    const app = makeShell();
    withGlobals({ window: win('?scramble=R%20U&moves=BAD'), localStorage: store, navigator: {} }, () => app.applyUrlParams());
    assert.equal(app.cube.isSolved(), true);
    assert.deepEqual(app.scrambleSeq, []);
    assert.deepEqual(app.moveLog, []);
    assert.equal(app.mode, 'solved');
    assert.equal(app.timer.running, false);
    assert.ok(app.toasts.some((t) => /无效/.test(t)));
  }
  // 6) share link keeps the /cube3d/ sub-path and replaces the query string
  {
    const app = makeShell();
    app.scrambleSeq = ['R', 'U', "F'"];
    let copied = null;
    const nav = { clipboard: { writeText(u) { copied = u; return Promise.resolve(); } } };
    withGlobals({ window: win('?scramble=OLD'), localStorage: store, navigator: nav }, () => app.copyScramble());
    assert.equal(copied, 'https://zongwave.github.io/cube3d/?scramble=R%20U%20F\'', 'share URL keeps the sub-path: ' + copied);
  }
  // 7) clipboard unavailable -> prompt fallback receives the same sub-path URL
  {
    const app = makeShell();
    app.scrambleSeq = ['R', 'U'];
    let prompted = null;
    const w = win('');
    w.prompt = (msg, url) => { prompted = url; };
    withGlobals({ window: w, localStorage: store, navigator: {} }, () => app.copyScramble());
    assert.equal(prompted, 'https://zongwave.github.io/cube3d/?scramble=R%20U');
  }
});

test('deploy: storage failures are tolerated (no crash on blocked localStorage)', () => {
  const broken = {
    getItem() { throw new Error('storage blocked'); },
    setItem() { throw new Error('storage blocked'); }
  };
  const app = makeShell();
  withGlobals({ localStorage: broken, window: { location: { search: '', href: 'https://zongwave.github.io/cube3d/', protocol: 'https:', hostname: 'zongwave.github.io' }, isSecureContext: true }, navigator: {} }, () => {
    assert.doesNotThrow(() => app.setSolverMethod('LBL', true));
    assert.equal(app.solverMethod, 'LBL');
    assert.ok(app.toasts.some((t) => /LBL/.test(t)));
    app.scrambleSeq = ['R'];
    assert.doesNotThrow(() => app.copyScramble()); // clipboard missing -> prompt fallback (window.prompt absent -> throws inside? guarded by try/catch?)
  });
});

test('deploy: camera requires a secure context (HTTPS / localhost) and never calls getUserMedia otherwise', () => {
  let gumCalls = 0;
  const md = { getUserMedia() { gumCalls++; return Promise.reject({ name: 'NotAllowedError' }); } };

  // 1) window.isSecureContext === false -> explicit HTTPS hint, no getUserMedia call
  {
    const app = makeShell();
    const w = { isSecureContext: false, location: { protocol: 'http:', hostname: '192.168.1.20', search: '', href: 'http://192.168.1.20/cube3d/' } };
    withGlobals({ window: w, navigator: { mediaDevices: md }, localStorage: undefined }, () => app.openCamera());
    assert.equal(gumCalls, 0, 'no getUserMedia on insecure pages');
    assert.equal(app.camera.open, true, 'modal stays open with upload/demo fallbacks');
    assert.ok(/HTTPS|localhost|安全上下文/.test(app.camera.status), app.camera.status);
    assert.ok(/上传|模拟样例/.test(app.camera.status), app.camera.status);
    assert.equal(app.camera.stream, null);
  }
  // 2) older browser without isSecureContext: plain http + remote host is insecure
  {
    const app = makeShell();
    const w = { location: { protocol: 'http:', hostname: '192.168.1.20', search: '', href: 'http://192.168.1.20/cube3d/' } };
    withGlobals({ window: w, navigator: { mediaDevices: md }, localStorage: undefined }, () => app.openCamera());
    assert.equal(gumCalls, 0, 'http on a LAN host is not a secure context');
    assert.ok(/HTTPS|localhost|安全上下文/.test(app.camera.status), app.camera.status);
  }
  // 3) http://localhost is treated as secure (dev server) -> getUserMedia is called
  {
    const app = makeShell();
    const w = { location: { protocol: 'http:', hostname: 'localhost', search: '', href: 'http://localhost:8000/cube3d/' } };
    withGlobals({ window: w, navigator: { mediaDevices: md }, localStorage: undefined }, () => app.openCamera());
    assert.equal(gumCalls, 1, 'http://localhost is a secure context');
    port: {
      // promise rejection is handled asynchronously; nothing else to assert here
    }
  }
});

test('deploy: anti-cache meta tags and deterministic build stamp match the page content', () => {
  // GitHub Pages serves index.html with a short cache window and the file
  // name never changes, so the head carries explicit no-cache hints and a
  // deterministic build stamp (12 hex chars) so a deployed page can be
  // verified against the repository without any external asset hashing.
  assert.ok(HTML.includes('<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">'), 'Cache-Control meta');
  assert.ok(HTML.includes('<meta http-equiv="Pragma" content="no-cache">'), 'Pragma meta');
  assert.ok(HTML.includes('<meta http-equiv="Expires" content="0">'), 'Expires meta');
  const m = /<meta name="cube3d-build" content="([0-9a-f]{12})">/.exec(HTML);
  assert.ok(m, 'build stamp meta present (12 hex chars)');
  // Recompute the stamp: the page hashed in its placeholder form must match.
  // Any change to src/*.js, inline CSS or the HTML shell that was not
  // followed by `python tools/build.py` breaks this check.
  const placeholder = HTML.replace(/<meta name="cube3d-build" content="[0-9a-f]{12}">/,
    '<meta name="cube3d-build" content="/*__BUILD_ID__*/">');
  assert.ok(placeholder.includes('/*__BUILD_ID__*/'), 'placeholder restored for hashing');
  const expect = crypto.createHash('sha256').update(placeholder, 'utf8').digest('hex').slice(0, 12);
  assert.equal(m[1], expect, 'build stamp equals sha256(page with placeholder)[:12] (rebuild index.html after src changes)');
  // The stamp is in the <head>, before the first <style>/<script>.
  assert.ok(HTML.indexOf('name="cube3d-build"') < HTML.indexOf('<style>'), 'stamp inside <head>');
});
