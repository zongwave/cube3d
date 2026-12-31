'use strict';
// Optional headless-browser smoke test for the single-file build (Issue #4 P4).
//
// Serves the repository at http://127.0.0.1:<port>/cube3d/ (the same sub-path
// layout as GitHub Pages) and drives the built index.html in a local
// Chrome / Edge / Chromium through the DevTools protocol (no npm packages).
//
//   node tools/e2e_smoke.js
//   CHROME_PATH=/path/to/chrome node tools/e2e_smoke.js
//
// It verifies, in a real browser engine:
//   * the page loads from a /cube3d/ sub-path with no network requests other
//     than the single HTML file and no console errors / exceptions;
//   * the 3D canvas renders; the camera modal opens without a camera device
//     and shows the explicit fallback hint + upload / demo entry points;
//   * Issue #5 Front/Up scheme controls apply a non-default orientation and
//     render the derived mapping, colour swatches and a fixed centre cell;
//   * the built-in synthetic demo (under that scheme) scans six faces,
//     assembles the cube and the CFOP teaching demo solves it end to end;
//   * ?scramble= / invalid ?scramble= URL parameters work and a reload recovers;
//   * with Chrome's fake media device: getUserMedia opens a real MediaStream,
//     the video gets frames, capture / switch camera / close work and the
//     stream is released on close;
//   * Issue #4 follow-up A: capture feedback with a fake Audio object -
//     failed/review frames show visual feedback without the success shutter,
//     a deterministic synthetic frame plays the shutter once, the camera
//     sound toggle mutes it and an autoplay-blocked play() rejects silently;
//   * Issue #4 follow-up B: auto-rotate button restores a mis-rotated demo
//     face via a unique legal candidate and assembles into the 3D cube.
//   * Issue #4 P0: a mis-rotated demo face is also recovered automatically by
//     the rebuild entry (校验并载入 3D) WITHOUT clicking the auto-rotate button.
//
// Exit code 0 = all checks passed, 1 = failure, 2 = no Chromium browser found
// (skipped).  This is NOT a substitute for a real-device camera test.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  const env = process.env.CHROME_PATH;
  const candidates = [];
  if (env) candidates.push(env);
  if (process.platform === 'win32') {
    candidates.push(
      path.join(process.env['ProgramFiles'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['ProgramFiles(x86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['LOCALAPPDATA'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['ProgramFiles'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium');
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
      '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge');
  }
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

function startServer() {
  const requests = [];
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg' };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    requests.push(url.pathname);
    let rel = url.pathname;
    if (rel === '/cube3d' || rel === '/cube3d/') rel = '/cube3d/index.html';
    if (rel === '/') rel = '/cube3d/index.html';
    if (!rel.startsWith('/cube3d/')) { res.writeHead(404); res.end('not found'); return; }
    const file = path.join(ROOT, decodeURIComponent(rel.slice('/cube3d/'.length)));
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, requests }));
  });
}

async function launchBrowser(browserPath, extraArgs) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cube3d-e2e-'));
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-sync',
    '--mute-audio', '--window-size=1280,800',
    '--user-data-dir=' + profile, '--remote-debugging-port=0'
  ].concat(extraArgs || []).concat(['about:blank']);
  const child = spawn(browserPath, args, { stdio: 'ignore' });
  let port = 0;
  for (let i = 0; i < 100; i++) {
    await sleep(150);
    const f = path.join(profile, 'DevToolsActivePort');
    if (fs.existsSync(f)) {
      port = Number(fs.readFileSync(f, 'utf8').split(/\r?\n/)[0]);
      if (port) break;
    }
    if (child.exitCode != null) break;
  }
  if (!port) {
    try { child.kill(); } catch (e) {}
    throw new Error('failed to start browser / DevTools port');
  }
  const list = await getJson('http://127.0.0.1:' + port + '/json/list');
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let nextId = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push('exception: ' + (msg.params.exceptionDetails.exception && msg.params.exceptionDetails.exception.description || msg.params.exceptionDetails.text));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push('console.error: ' + msg.params.args.map((a) => a.value || a.description || '').join(' '));
    }
  };
  const send = (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(method + ': ' + JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  async function evaluate(expression) {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    return r.result.value;
  }
  async function navigate(url) {
    await send('Page.navigate', { url: url });
    for (let i = 0; i < 150; i++) {
      await sleep(100);
      try {
        const state = await evaluate('document.readyState + "|" + (typeof window.cubeApp !== "undefined" && !!window.cubeApp)');
        if (state === 'complete|true') return;
      } catch (e) { /* navigation in progress */ }
    }
    throw new Error('page did not finish loading: ' + url);
  }
  async function waitFor(expression, timeoutMs, label) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      if (await evaluate(expression)) return true;
      await sleep(100);
    }
    throw new Error('timeout waiting for ' + (label || expression));
  }
  async function close() {
    try { ws.close(); } catch (e) {}
    try { child.kill(); } catch (e) {}
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }
  return { evaluate, navigate, waitFor, errors, close };
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

async function main() {
  if (typeof WebSocket === 'undefined' || typeof fetch === 'undefined') {
    console.log('SKIP: Node >= 22 (global WebSocket/fetch) is required');
    process.exit(2);
  }
  const browser = findBrowser();
  if (!browser) {
    console.log('SKIP: no Chrome / Edge / Chromium found (set CHROME_PATH)');
    process.exit(2);
  }
  console.log('browser:', browser);
  const { server, port, requests } = await startServer();
  const base = 'http://127.0.0.1:' + port + '/cube3d/';
  const results = [];
  function check(name, ok, detail) {
    results.push({ name, ok: !!ok, detail: detail || '' });
    console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' - ' + detail : ''));
  }

  // ---------------- Session A: no camera device, sub-path deployment --------
  {
    const b = await launchBrowser(browser, []);
    try {
      await b.navigate(base);
      check('loads from /cube3d/ sub-path', (await b.evaluate('location.pathname')) === '/cube3d/', await b.evaluate('location.pathname'));
      check('single-file app booted (cubeApp)', await b.evaluate('!!window.cubeApp && !!window.CubeCamera && !!window.CubeSolverCFOP'));
      check('canvas sized and visible', await b.evaluate('(() => { const c = document.getElementById("cubeCanvas"); return c && c.width > 100 && c.height > 100; })()'));
      check('starts solved', await b.evaluate('cubeApp.cube.isSolved() === true'));

      // Camera modal without a camera device -> explicit fallback, modal open
      await b.evaluate('document.getElementById("btnCamera").click()');
      await sleep(1200);
      const camState = await b.evaluate(`(() => {
        const m = document.getElementById('cameraModal');
        return { open: !m.classList.contains('hidden'), status: document.getElementById('cameraStatus').textContent,
          uploadBtn: !!document.getElementById('btnCameraUpload'), demoBtn: !!document.getElementById('btnCameraDemo'),
          shotDisabled: document.getElementById('btnCameraShot').disabled };
      })()`);
      check('camera modal opens without a device and keeps fallbacks', camState.open && camState.uploadBtn && camState.demoBtn && camState.shotDisabled, camState.status);
      check('no-camera message mentions fallback', /上传|模拟样例|未检测到摄像头|无法打开摄像头|HTTPS/.test(camState.status), camState.status.slice(0, 80));

      // Issue #5: Front/Up scheme controls in the real DOM -> derived mapping,
      // colour swatches and a fixed centre cell rendered before any scan.
      const schemeUI = await b.evaluate(`(() => {
        document.getElementById('cameraSchemeFront').value = 'R';
        document.getElementById('cameraSchemeUp').value = 'U';
        document.getElementById('btnCameraSchemeApply').click();
        const info = document.getElementById('cameraSchemeInfo').textContent;
        const grid = document.getElementById('cameraGrid').innerHTML;
        const st = cubeApp.cameraSchemeState();
        return { front: st.front, up: st.up, centers: st.centers, order: st.order, info: info,
          fixedCentre: /class="cam-cell centre fixed"[^>]*data-cam-cell="4"/.test(grid),
          schemeHtml: document.getElementById('cameraSchemeInfo').innerHTML };
      })()`);
      check('Front/Up scheme applies: derived mapping + swatches + fixed centre rendered',
        schemeUI.front === 'R' && schemeUI.up === 'U' && schemeUI.centers.F === 'R' && schemeUI.centers.R === 'B' &&
        /前 F/.test(schemeUI.info) && /R 红/.test(schemeUI.info) && /scheme-swatch/.test(schemeUI.schemeHtml) && schemeUI.fixedCentre,
        JSON.stringify(schemeUI.centers) + ' | ' + schemeUI.info.slice(0, 70));

      // Built-in synthetic demo -> six faces -> assemble -> solve (under the
      // non-default Front=red/Up=white scheme applied above)
      await b.evaluate('document.getElementById("btnCameraDemo").click()');
      const demo = await b.evaluate(`(() => { const f = cubeApp.camera.faces; return Object.keys(f).map(k => k + ':' + (f[k] && f[k].ok)).join(','); })()`);
      check('built-in demo scans six faces ok', demo.split(',').every((x) => x.endsWith(':true')), demo);
      await b.evaluate('document.getElementById("btnCameraAssemble").click()');
      const afterAssemble = await b.evaluate(`({ mode: cubeApp.mode, solved: cubeApp.cube.isSolved(), modalHidden: document.getElementById('cameraModal').classList.contains('hidden'), camOpen: cubeApp.camera.open })`);
      check('assembled scan state loaded into the 3D cube', afterAssemble.mode === 'manual' && !afterAssemble.solved && afterAssemble.modalHidden && !afterAssemble.camOpen, JSON.stringify(afterAssemble));

      await b.evaluate(`(() => { const s = document.getElementById('speedSelect'); s.value = '4'; s.dispatchEvent(new Event('change')); document.getElementById('btnSolve').click(); })()`);
      await b.waitFor('cubeApp.cube.isSolved() && !cubeApp.auto.playing && !cubeApp.animation', 30000, 'auto solve');
      const solved = await b.evaluate(`({ solved: cubeApp.cube.isSolved(), status: document.getElementById('status').textContent, mode: cubeApp.mode, lesson: !!cubeApp.lesson })`);
      check('auto solve from scanned state reaches solved', solved.solved && /已复原/.test(solved.status), JSON.stringify(solved));

      // URL parameter under the sub-path + reload recovery + invalid input
      await b.navigate(base + '?scramble=' + encodeURIComponent("R U F' U2"));
      const urlScr = await b.evaluate(`({ seq: cubeApp.scrambleSeq.join(' '), solved: cubeApp.cube.isSolved(), path: location.pathname })`);
      check('?scramble= works under /cube3d/', urlScr.seq === "R U F' U2" && !urlScr.solved && urlScr.path === '/cube3d/', JSON.stringify(urlScr));
      await b.navigate(base + '?scramble=BAD%20MOVE');
      const bad = await b.evaluate(`({ solved: cubeApp.cube.isSolved(), toast: document.getElementById('toast').textContent })`);
      check('invalid ?scramble= recovers to a solved cube', bad.solved && /无效/.test(bad.toast), JSON.stringify(bad));
      await b.navigate(base);
      check('refresh / clean navigation recovers', await b.evaluate('cubeApp.cube.isSolved() === true && cubeApp.mode === "solved"'));
      check('no console errors / exceptions (session A)', b.errors.length === 0, b.errors.slice(0, 3).join(' | '));
    } finally {
      await b.close();
    }
    const external = requests.filter((p) => !p.startsWith('/cube3d/'));
    check('only same-origin /cube3d/ requests (single file)', external.length === 0, 'requests: ' + requests.join(', ') + (external.length ? ' external: ' + external.join(', ') : ''));
    check('no 404s / favicon request', !requests.some((p) => p === '/favicon.ico'), 'requests: ' + requests.length);
  }

  // ---------------- Session B: Chrome fake camera device --------------------
  {
    const b = await launchBrowser(browser, ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
    try {
      await b.navigate(base);
      // Issue #4 follow-up A: fake Audio so the shutter sound path is
      // observable in a real browser engine (autoplay-blocked path is toggled
      // via __shotReject).
      await b.evaluate(`(() => {
        window.__shotAudio = [];
        window.__shotReject = false;
        window.Audio = function (src) { this.src = src; this.volume = 1; };
        window.Audio.prototype.play = function () {
          window.__shotAudio.push({ src: this.src, volume: this.volume });
          if (window.__shotReject) return Promise.reject(new Error('NotAllowedError'));
          return Promise.resolve();
        };
      })()`);
      await b.evaluate('document.getElementById("btnCamera").click()');
      await b.waitFor('!!(cubeApp.camera.stream && cubeApp.camera.stream.getVideoTracks().length)', 8000, 'getUserMedia stream');
      await b.waitFor('document.getElementById("cameraVideo").videoWidth > 0', 8000, 'video frames');
      const opened = await b.evaluate(`(() => { const v = document.getElementById('cameraVideo'); return {
        facing: cubeApp.camera.facing, vw: v.videoWidth, vh: v.videoHeight, live: v.srcObject && v.srcObject.getVideoTracks()[0].readyState,
        shotDisabled: document.getElementById('btnCameraShot').disabled, status: document.getElementById('cameraStatus').textContent,
        boxW: document.getElementById('cameraGuideBox').style.width }; })()`);
      check('getUserMedia opens a live stream + video frames', opened.live === 'live' && opened.vw > 0 && opened.vh > 0, JSON.stringify({ vw: opened.vw, vh: opened.vh, live: opened.live }));
      check('rear camera default + guide box aligned', opened.facing === 'environment' && /后置/.test(opened.status) && parseFloat(opened.boxW) > 0, opened.status.slice(0, 70) + ' boxW=' + opened.boxW);
      // capture from the fake video (pattern is not a cube -> must not crash; a face entry / warning is produced)
      await b.evaluate('document.getElementById("btnCameraShot").click()');
      const cap = await b.evaluate(`(() => { const e = cubeApp.camera.faces.U; const log = cubeApp.camera.feedbackLog || []; const fb = log[log.length - 1] || null; return {
        stored: !!e, status: document.getElementById('cameraStatus').textContent, ok: !!(e && e.ok),
        kind: fb && fb.kind, soundPlayed: fb && fb.soundPlayed, audio: window.__shotAudio.length,
        flashShow: document.getElementById('cameraFlash').classList.contains('show'),
        flashFail: document.getElementById('cameraFlash').classList.contains('fail') || document.getElementById('cameraFlash').classList.contains('warn'),
        guideBad: document.getElementById('cameraGuideBox').classList.contains('flash-fail') || document.getElementById('cameraGuideBox').classList.contains('flash-review'),
        btnText: document.getElementById('btnCameraShot').textContent }; })()`);
      check('captureFace on a real video frame stores a scan result (fake pattern is refused)', cap.stored, cap.status.slice(0, 90));
      check('capture feedback: failed/review capture shows visual feedback but no success shutter',
        cap.kind && cap.kind !== 'ok' && cap.soundPlayed === false && cap.audio === 0 &&
        cap.flashShow && cap.flashFail && cap.guideBad && /未通过|待确认/.test(cap.btnText), JSON.stringify(cap));

      // Issue #4 follow-up A: deterministic synthetic U frame through a canvas
      // captureStream -> real video element -> captureFace() -> store -> feedback.
      const shotOk = await b.evaluate(`(async () => {
        const fl = new CubeModel().getFacelets();
        const photo = CubeCamera.modelToPhotoGrid('U', fl.U, CubeCamera.GUIDE_UP.U);
        const fr = CubeCamera.syntheticFrame(photo, { width: 240, height: 180, seed: 77, noise: 2, light0: 0.9, light1: 1.0 });
        const cv = document.createElement('canvas');
        cv.width = fr.width; cv.height = fr.height;
        const ctx = cv.getContext('2d');
        const img = ctx.createImageData(fr.width, fr.height);
        img.data.set(fr.rgba);
        ctx.putImageData(img, 0, 0);
        const stream = cv.captureStream(30);
        const v = document.getElementById('cameraVideo');
        cubeApp.stopCameraStream();
        cubeApp.camera.stream = stream;
        v.srcObject = stream;
        try { await v.play(); } catch (e) {}
        for (let i = 0; i < 80 && !(v.videoWidth > 0 && v.readyState >= 2); i++) {
          await new Promise((r) => setTimeout(r, 50));
        }
        cubeApp.updateCameraGuideBox();
        const before = window.__shotAudio.length;
        cubeApp.selectCameraFace('U');
        document.getElementById('btnCameraShot').click();
        const fb = cubeApp.camera.feedbackLog[cubeApp.camera.feedbackLog.length - 1];
        const e = cubeApp.camera.faces.U;
        const out = {
          vw: v.videoWidth, vh: v.videoHeight,
          ok: !!(e && e.ok), kind: fb.kind, covered: fb.covered, soundPlayed: fb.soundPlayed,
          audioBefore: before, audioAfter: window.__shotAudio.length,
          lastSrcPrefix: window.__shotAudio.length ? String(window.__shotAudio[window.__shotAudio.length - 1].src).slice(0, 22) : '',
          flashShow: document.getElementById('cameraFlash').classList.contains('show'),
          guideOk: document.getElementById('cameraGuideBox').classList.contains('flash-ok'),
          btnText: document.getElementById('btnCameraShot').textContent,
          status: document.getElementById('cameraStatus').textContent
        };
        // re-select U so the DOM grid shows the captured U face (auto-advance moved to D)
        cubeApp.selectCameraFace('U');
        const cb = document.querySelector('#cameraGrid button[data-cam-cell="4"]');
        const probe = document.createElement('div');
        probe.style.background = CubeCamera.COLOR_HEX.U;
        out.centerClass = cb ? cb.className : '';
        out.centerText = cb ? cb.textContent : '';
        out.centerBg = cb ? cb.style.background : '';
        out.expectedBg = probe.style.background;
        out.errors = cubeApp.camera.errors.slice();
        return out;
      })()`);
      check('deterministic synthetic U capture succeeds with shutter + visual feedback (fake Audio)',
        shotOk.ok && shotOk.kind === 'ok' && shotOk.soundPlayed === true &&
        shotOk.audioAfter === shotOk.audioBefore + 1 && shotOk.lastSrcPrefix.indexOf('data:audio/wav;base64,') === 0 &&
        shotOk.flashShow && shotOk.guideOk && /已采集|已更新/.test(shotOk.btnText) &&
        /^U 面已(采集|更新)/.test(shotOk.status),
        JSON.stringify({ ok: shotOk.ok, kind: shotOk.kind, audio: [shotOk.audioBefore, shotOk.audioAfter], status: shotOk.status.slice(0, 60), vw: shotOk.vw }));
      check('captured U face renders the fixed centre cell in the DOM grid',
        /fixed/.test(shotOk.centerClass) && /U 白/.test(shotOk.centerText) && shotOk.centerBg === shotOk.expectedBg,
        JSON.stringify({ cls: shotOk.centerClass, text: shotOk.centerText, bg: shotOk.centerBg, expected: shotOk.expectedBg }));

      // mute toggle: no shutter sound, visual feedback + status still updated
      const muted = await b.evaluate(`(() => {
        document.getElementById('btnCameraSound').click();
        const label = document.getElementById('btnCameraSound').textContent;
        const before = window.__shotAudio.length;
        cubeApp.selectCameraFace('U');
        document.getElementById('btnCameraShot').click();
        const fb = cubeApp.camera.feedbackLog[cubeApp.camera.feedbackLog.length - 1];
        return {
          label: label, audioBefore: before, audioAfter: window.__shotAudio.length,
          kind: fb.kind, soundPlayed: fb.soundPlayed, ok: !!cubeApp.camera.faces.U.ok,
          flashShow: document.getElementById('cameraFlash').classList.contains('show'),
          guideOk: document.getElementById('cameraGuideBox').classList.contains('flash-ok'),
          status: document.getElementById('cameraStatus').textContent
        };
      })()`);
      check('camera sound toggle mutes the shutter but keeps visual feedback',
        muted.label === '拍摄音：关' && muted.audioAfter === muted.audioBefore &&
        muted.kind === 'ok' && muted.soundPlayed === false && muted.ok && muted.flashShow && muted.guideOk &&
        /U 面已更新/.test(muted.status),
        JSON.stringify({ label: muted.label, audio: [muted.audioBefore, muted.audioAfter], status: muted.status.slice(0, 50) }));

      // autoplay-blocked playback: play() rejects -> swallowed, visuals unaffected
      const rejected = await b.evaluate(`(async () => {
        document.getElementById('btnCameraSound').click();
        const label = document.getElementById('btnCameraSound').textContent;
        window.__shotReject = true;
        window.__shotAudio.length = 0;
        cubeApp.selectCameraFace('U');
        document.getElementById('btnCameraShot').click();
        await new Promise((r) => setTimeout(r, 60));
        const fb = cubeApp.camera.feedbackLog[cubeApp.camera.feedbackLog.length - 1];
        window.__shotReject = false;
        return { label: label, audio: window.__shotAudio.length, kind: fb.kind, soundPlayed: fb.soundPlayed,
          ok: !!cubeApp.camera.faces.U.ok, flashShow: document.getElementById('cameraFlash').classList.contains('show') };
      })()`);
      check('autoplay-blocked play() rejects silently with visual feedback intact',
        rejected.label === '拍摄音：开' && rejected.audio === 1 && rejected.kind === 'ok' &&
        rejected.soundPlayed === true && rejected.ok && rejected.flashShow, JSON.stringify(rejected));
      // switch to the front camera
      await b.evaluate('document.getElementById("btnCameraSwitch").click()');
      await b.waitFor('cubeApp.camera.facing === "user" && !!(cubeApp.camera.stream && cubeApp.camera.stream.getVideoTracks().length)', 8000, 'switch camera');
      await sleep(300);
      const sw = await b.evaluate(`({ facing: cubeApp.camera.facing, status: document.getElementById('cameraStatus').textContent, live: cubeApp.camera.stream.getVideoTracks()[0].readyState })`);
      check('switchCamera -> front camera stream', sw.facing === 'user' && sw.live === 'live' && /前置/.test(sw.status), sw.status.slice(0, 80));
      const streamBefore = await b.evaluate('cubeApp.camera.stream.getVideoTracks()[0].readyState');
      await b.evaluate('document.getElementById("btnCameraClose").click()');
      await sleep(300);
      const closed = await b.evaluate(`({ stream: cubeApp.camera.stream, srcObject: document.getElementById('cameraVideo').srcObject, hidden: document.getElementById('cameraModal').classList.contains('hidden') })`);
      check('closeCamera releases the stream and closes the modal', closed.stream === null && closed.srcObject === null && closed.hidden, JSON.stringify({ stream: closed.stream, hidden: closed.hidden }));

      // Issue #4 P0: the rebuild entry ("校验并载入 3D") itself infers the
      // in-plane orientation - no click on the auto-rotate control.
      const autoInfer = await b.evaluate(`(() => {
        const demoOk = cubeApp.loadCameraDemo();
        const truth = {};
        for (const f of CubeCamera.FACE_ORDER) truth[f] = cubeApp.camera.faces[f].colors.slice();
        let target = null, turns = null;
        for (const f of CubeCamera.FACE_ORDER) {
          const tmp = {};
          for (const g of CubeCamera.FACE_ORDER) tmp[g] = cubeApp.camera.faces[g].colors.slice();
          tmp[f] = CubeCamera.rotateGrid(tmp[f], 1);
          const r = CubeCamera.resolveCubeOrientation(tmp);
          if (r.status === 'unique' && r.selected && r.selected.turns[f] === 3) { target = f; turns = 3; break; }
        }
        if (!target) return { demoOk: demoOk, target: null };
        const e = cubeApp.camera.faces[target];
        e.colors = CubeCamera.rotateGrid(truth[target], 1);
        const pmap = CubeCamera.photoToModelIndex(target, cubeApp.cameraGuideUp(target));
        e.photoColors = pmap.map((mi) => e.colors[mi]);
        e.ok = true; e.status = 'ok'; e.needsConfirm = false;
        document.getElementById('btnCameraAssemble').click();
        const fl = cubeApp.cube.getFacelets();
        let cubeOk = true;
        for (const f of CubeCamera.FACE_ORDER) {
          if (fl[f][0].concat(fl[f][1], fl[f][2]).join('') !== truth[f].join('')) cubeOk = false;
        }
        const o = cubeApp.lastOrientation || null;
        return {
          demoOk: demoOk, target: target, turns: turns,
          hidden: document.getElementById('cameraModal').classList.contains('hidden'),
          open: cubeApp.camera.open, mode: cubeApp.mode, solved: cubeApp.cube.isSolved(),
          cubeOk: cubeOk,
          orientStatus: o && o.status, autoApplied: !!(o && o.autoApplied),
          orientTurns: o && o.turns ? o.turns[target] : null,
          rotatedFaces: o ? o.rotatedFaces : null,
          errors: cubeApp.camera.errors.slice()
        };
      })()`);
      check('P0: 校验并载入 3D infers a rotated demo face automatically (no auto-rotate click)',
        autoInfer.demoOk && !!autoInfer.target && autoInfer.orientStatus === 'unique' && autoInfer.autoApplied === true &&
        autoInfer.orientTurns === autoInfer.turns && autoInfer.cubeOk && autoInfer.hidden && !autoInfer.open &&
        autoInfer.mode === 'manual' && !autoInfer.solved, JSON.stringify(autoInfer));

      // Issue #4 follow-up B: auto-rotating a mis-rotated face via the DOM button
      const autoRot = await b.evaluate(`(() => {
        const demoOk = cubeApp.loadCameraDemo();
        const truth = {};
        for (const f of CubeCamera.FACE_ORDER) {
          const e = cubeApp.camera.faces[f];
          truth[f] = { colors: e.colors.slice(), photo: e.photoColors.slice() };
        }
        let picked = null;
        for (const f of CubeCamera.FACE_ORDER) {
          const e = cubeApp.camera.faces[f];
          e.colors = CubeCamera.rotateGrid(truth[f].colors, 1);
          const pmap = CubeCamera.photoToModelIndex(f, cubeApp.cameraGuideUp(f));
          e.photoColors = pmap.map((mi) => e.colors[mi]);
          e.ok = false; e.status = 'review'; e.needsConfirm = true;
          const tmp = {};
          for (const g of CubeCamera.FACE_ORDER) tmp[g] = cubeApp.camera.faces[g].colors.slice();
          const r = CubeCamera.resolveFaceRotation(tmp, f);
          if (r.status === 'unique') { picked = { face: f, turns: r.selected.turns }; break; }
          e.colors = truth[f].colors.slice();
          e.photoColors = truth[f].photo.slice();
          e.ok = true; e.status = 'ok'; e.needsConfirm = false;
        }
        if (!picked) return { demoOk: demoOk, picked: null };
        const audioBefore = window.__shotAudio.length;
        cubeApp.selectCameraFace(picked.face);
        document.getElementById('btnCameraAutoRotate').click();
        const e = cubeApp.camera.faces[picked.face];
        return {
          demoOk: demoOk, picked: picked.face, turns: picked.turns,
          autoRotated: e.autoRotated === true, rotationTurns: e.rotationTurns,
          colorsOk: JSON.stringify(e.colors) === JSON.stringify(truth[picked.face].colors),
          photoOk: JSON.stringify(e.photoColors) === JSON.stringify(truth[picked.face].photo),
          ok: e.ok, status: cubeApp.camera.status, errors: cubeApp.camera.errors.slice(),
          audioUnchanged: window.__shotAudio.length === audioBefore
        };
      })()`);
      check('auto-rotate button restores a mis-rotated demo face (unique legal candidate) without shutter sound',
        autoRot.demoOk && !!autoRot.picked && autoRot.autoRotated && autoRot.rotationTurns === autoRot.turns &&
        autoRot.colorsOk && autoRot.photoOk && autoRot.ok && /已自动校正方向/.test(autoRot.status) &&
        autoRot.errors.length === 0 && autoRot.audioUnchanged, JSON.stringify(autoRot));
      const assembled = await b.evaluate(`(() => {
        document.getElementById('btnCameraAssemble').click();
        return { open: cubeApp.camera.open, hidden: document.getElementById('cameraModal').classList.contains('hidden'),
          mode: cubeApp.mode, solved: cubeApp.cube.isSolved() };
      })()`);
      check('auto-rotated demo faces assemble into the 3D cube',
        !assembled.open && assembled.hidden && assembled.mode === 'manual' && !assembled.solved, JSON.stringify(assembled));
      check('no console errors / exceptions (session B)', b.errors.length === 0, b.errors.slice(0, 3).join(' | '));
    } finally {
      await b.close();
    }
  }

  server.close();
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (failed.length ? 'FAILED ' + failed.length + ' / ' + results.length : 'ALL PASS ' + results.length + ' checks'));
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('E2E ERROR:', e && e.stack || e); process.exit(1); });
