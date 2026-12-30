import test from 'node:test';
import assert from 'node:assert/strict';
import {clampSideWidth} from '../src/side-resize.ts';

test('sidebar width: at least 200 px, leaves the 3D view 320 px, at most 1000 px', () => {
  assert.equal(clampSideWidth(120, 1600), 200);
  assert.equal(clampSideWidth(640.4, 1600), 640);
  assert.equal(clampSideWidth(1400, 1600), 1000);
  assert.equal(clampSideWidth(900, 1000), 680);
});
