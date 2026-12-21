'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CubeModel } = require('../src/model.js');
const { CubeRenderer } = require('../src/render.js');

test('default 3D view shows the white U face from above', () => {
  assert.equal(CubeRenderer.colors.U, '#f5f6f8');
  assert.equal(CubeRenderer.colors.D, '#ffd93b');
  const up = CubeRenderer.viewNormal([0, 1, 0], CubeRenderer.defaultView);
  const front = CubeRenderer.viewNormal([0, 0, 1], CubeRenderer.defaultView);
  assert.ok(up[2] > 0.2, 'white top should face the camera, got z=' + up[2]);
  assert.ok(front[2] > 0.2, 'green front should face the camera, got z=' + front[2]);
});

test('zongwave logo is on the white centre only and never changes sticker identity', () => {
  const c = new CubeModel();
  assert.equal(CubeRenderer.logoFace, 'U');
  assert.equal(CubeRenderer.logoText, 'zongwave');
  assert.equal(CubeRenderer.isLogoFacelet('U', [0, 1, 0]), true);
  assert.equal(CubeRenderer.isLogoFacelet('D', [0, -1, 0]), false);
  assert.equal(CubeRenderer.isLogoFacelet('U', [1, 1, 0]), false);
  const before = JSON.stringify(c.toState());
  assert.equal(CubeRenderer.isLogoFacelet('U', [0, 1, 0]), true);
  assert.equal(JSON.stringify(c.toState()), before, 'logo drawing must not mutate state');
  assert.equal(c.getFacelets().U[1][1], 'U');
  assert.equal(CubeModel.faceColors.U, 'white');
});
