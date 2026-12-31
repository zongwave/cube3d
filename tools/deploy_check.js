'use strict';
// Release check for the GitHub Pages deployment chain (cube3d).
//
// Deploy topology (verified 2026-12-31):
//   * https://zongwave.github.io/cube3d/ is served by the PROJECT site
//     zongwave/cube3d  (Pages: legacy build from the main branch root).
//   * zongwave/zongwave.github.io keeps a mirror copy in cube3d/index.html
//     (the project site shadows it on the web, the file is kept in sync so
//     the user-site repository is never stale).
//
// Usage (after `git push origin main` in cube3d):
//   node tools/deploy_check.js                 # verify project site + mirror
//   node tools/deploy_check.js --no-mirror     # only the project site
//   GITHUB_TOKEN=... node tools/deploy_check.js
//
// Exit code 0 = every check passed, 1 = something is stale / mismatched.
// The script waits (up to --wait seconds, default 150) for the Pages build of
// the current HEAD commit to finish and for the live bytes to match.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
const PROJECT_REPO = 'zongwave/cube3d';
const SITE_URL = 'https://zongwave.github.io/cube3d/';
const MIRROR_REPO = 'zongwave/zongwave.github.io';
const MIRROR_BRANCH = 'main';
const MIRROR_PATH = 'cube3d/index.html';

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

// Deterministic build stamp from index.html (<meta name="cube3d-build" ...>).
function extractBuildStamp(html) {
  const m = /<meta name="cube3d-build" content="([0-9a-f]{12})">/.exec(html);
  return m ? m[1] : null;
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch (e) {
    return null;
  }
}

function argValue(name, argv) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null;
}

function parseArgs(argv) {
  return {
    noMirror: argv.indexOf('--no-mirror') >= 0,
    wait: Number(argValue('--wait', argv) || 150),
    token: argValue('--token', argv) || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || ''
  };
}

function apiHeaders(token) {
  const h = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'cube3d-deploy-check' };
  if (token) h.Authorization = 'Bearer ' + token;
  return h;
}

async function getJson(url, token) {
  const res = await fetch(url, { headers: apiHeaders(token) });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  return res.json();
}

async function getBytes(url) {
  // cache-buster + no-cache so the CDN (max-age=600) never serves an old copy
  const bust = (url.indexOf('?') >= 0 ? '&' : '?') + 'cb=' + Date.now();
  const res = await fetch(url + bust, { headers: { 'User-Agent': 'cube3d-deploy-check', 'Cache-Control': 'no-cache' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const out = [];
  let ok = true;
  function log(s) { out.push(s); console.log(s); }
  function fail(s) { ok = false; log('FAIL ' + s); }
  function pass(s) { log('PASS ' + s); }

  const local = fs.readFileSync(INDEX);
  const localSha = sha256(local);
  const localStamp = extractBuildStamp(local.toString('utf8'));
  const head = git(['rev-parse', 'HEAD']);
  const originMain = git(['rev-parse', 'origin/main']);
  if (!localStamp) { fail('index.html has no cube3d-build stamp (run python tools/build.py)'); }
  else pass('local index.html: ' + local.length + ' bytes, sha256 ' + localSha.slice(0, 16) + '..., cube3d-build ' + localStamp);
  if (head && originMain && head === originMain) pass('local HEAD == origin/main == ' + head.slice(0, 8));
  else fail('local HEAD (' + String(head).slice(0, 8) + ') != origin/main (' + String(originMain).slice(0, 8) + ') - push first');
  if (local.indexOf('\r\n') >= 0) fail('index.html contains CRLF (expected LF)');
  else pass('index.html uses LF newlines');

  // 1) project site: latest Pages build must belong to HEAD, live bytes == local
  const deadline = Date.now() + Math.max(1, opts.wait) * 1000;
  let buildOk = false;
  while (true) {
    try {
      const builds = await getJson('https://api.github.com/repos/' + PROJECT_REPO + '/pages/builds?per_page=1', opts.token);
      const b = builds && builds[0];
      if (b && b.commit === head && b.status === 'built') {
        buildOk = true;
        pass('project Pages build: built at ' + b.updated_at + ' for commit ' + b.commit.slice(0, 8));
        break;
      }
      log('... project Pages build: ' + (b ? b.status + ' for ' + String(b.commit).slice(0, 8) : 'none') + ' (waiting for ' + String(head).slice(0, 8) + ')');
    } catch (e) {
      log('... project Pages builds API: ' + e.message);
    }
    if (Date.now() > deadline) break;
    await new Promise((r) => setTimeout(r, 10000));
  }
  if (!buildOk) fail('project Pages build for ' + String(head).slice(0, 8) + ' not observed within ' + opts.wait + 's');

  let liveOk = false;
  while (true) {
    try {
      const live = await getBytes(SITE_URL);
      const liveSha = sha256(live);
      const liveStamp = extractBuildStamp(live.toString('utf8'));
      if (liveSha === localSha && liveStamp === localStamp) {
        liveOk = true;
        pass('live ' + SITE_URL + ': ' + live.length + ' bytes, sha256 ' + liveSha.slice(0, 16) + '..., cube3d-build ' + liveStamp + ' (identical to local)');
        break;
      }
      log('... live ' + SITE_URL + ': ' + live.length + ' bytes, stamp ' + liveStamp + ' (local stamp ' + localStamp + ', still stale)');
    } catch (e) {
      log('... live ' + SITE_URL + ': ' + e.message);
    }
    if (Date.now() > deadline) break;
    await new Promise((r) => setTimeout(r, 10000));
  }
  if (!liveOk) fail('live ' + SITE_URL + ' does not match local index.html within ' + opts.wait + 's');

  // 2) mirror copy on the user site repository.  raw.githubusercontent.com
  //    sits behind a CDN that can lag a few minutes after a push, so the
  //    authoritative check is the GitHub contents API (fresh); raw is only
  //    used as a fallback when the API is unavailable.
  if (!opts.noMirror) {
    try {
      let mirror = null;
      let via = '';
      try {
        const rec = await getJson('https://api.github.com/repos/' + MIRROR_REPO + '/contents/' + MIRROR_PATH + '?ref=' + MIRROR_BRANCH, opts.token);
        if (rec && rec.content) {
          mirror = Buffer.from(rec.content, 'base64');
          via = 'contents API';
        }
      } catch (eApi) {
        log('... mirror contents API: ' + eApi.message);
      }
      if (!mirror) {
        mirror = await getBytes('https://raw.githubusercontent.com/' + MIRROR_REPO + '/' + MIRROR_BRANCH + '/' + MIRROR_PATH);
        via = 'raw';
      }
      const mirrorSha = sha256(mirror);
      const mirrorStamp = extractBuildStamp(mirror.toString('utf8'));
      if (mirrorSha === localSha && mirrorStamp === localStamp) {
        pass('mirror ' + MIRROR_REPO + ':' + MIRROR_PATH + ' (' + via + '): ' + mirror.length + ' bytes, stamp ' + mirrorStamp + ' (identical to local)');
      } else {
        fail('mirror ' + MIRROR_REPO + ':' + MIRROR_PATH + ' (' + via + ') differs (' + mirror.length + ' bytes, stamp ' + mirrorStamp + ') - copy index.html and push to ' + MIRROR_REPO + ' main');
      }
    } catch (e) {
      fail('mirror ' + MIRROR_REPO + ':' + MIRROR_PATH + ': ' + e.message);
    }
  }

  log(ok ? 'DEPLOY CHECK: ALL PASS' : 'DEPLOY CHECK: FAILED');
  return ok ? 0 : 1;
}

module.exports = { extractBuildStamp, sha256 };

if (require.main === module) {
  main().then((code) => { process.exitCode = code; }, (err) => { console.error('deploy_check error:', err && err.stack || err); process.exitCode = 1; });
}
