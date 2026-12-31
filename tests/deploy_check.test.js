'use strict';
// Release/deploy check helpers (tools/deploy_check.js): the pure parts are
// tested here; the network part runs after a push via `node tools/deploy_check.js`.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { extractBuildStamp, sha256 } = require('../tools/deploy_check.js');

test('deploy check: build stamp extraction + sha256 helpers work on the real index.html', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const stamp = extractBuildStamp(html);
  assert.ok(/^[0-9a-f]{12}$/.test(stamp), 'index.html carries a 12-hex cube3d-build stamp');
  assert.equal(extractBuildStamp('<meta name="cube3d-build" content="0123456789ab">'), '0123456789ab');
  assert.equal(extractBuildStamp('<html>no stamp</html>'), null);
  assert.equal(extractBuildStamp('<meta name="cube3d-build" content="XYZ">'), null);
  const buf = Buffer.from('cube3d');
  assert.equal(sha256(buf), crypto.createHash('sha256').update(buf).digest('hex'));
  // LF only: GitHub Pages serves LF, and the byte-identical check relies on it.
  assert.ok(html.indexOf('\r\n') < 0, 'index.html uses LF newlines');
});
