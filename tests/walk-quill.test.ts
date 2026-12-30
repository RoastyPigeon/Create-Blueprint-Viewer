import { PerspectiveCamera, Vector3 } from 'three';
import { pasteFraming } from '../src/edit/region-overlay.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cornerBox, changeStorageAxis, profileFor, type Region, type Shape } from '../src/edit/region.ts';

test('quill counts both corners, including a single cell or a negative selection', () => {
  const free = { shape: 'free' as const };
  assert.deepEqual(cornerBox([5, -2, 7], [5, -2, 7], free), { min: [5, -2, 7], size: [1, 1, 1] });
  assert.deepEqual(cornerBox([1, 2, 3], [-2, 5, 0], free), { min: [-2, 2, 0], size: [4, 4, 4] });
  assert.deepEqual(cornerBox([-2, 5, 0], [1, 2, 3], free), { min: [-2, 2, 0], size: [4, 4, 4] });
});
test('quill and desktop share the same storage profiles and axis changes', () => {
  const s: { shape: Shape; box: Region; profile: ReturnType<typeof profileFor> } = {
    shape: 'vaultX',
    profile: profileFor('create:item_vault'),
    box: { min: [0, 0, 0], size: [1, 1, 1] },
  };
  s.box = cornerBox([10, 2, 4], [-5, 2, 3], s);
  assert.deepEqual(s.box, { min: [5, 2, 3], size: [6, 2, 2] });
  changeStorageAxis(s, 'vaultZ');
  assert.deepEqual(s.box.size, [2, 2, 6]);
  changeStorageAxis(s, 'vaultX');
  assert.deepEqual(s.box.size, [6, 2, 2]);
  const tank = cornerBox([0, 2, 0], [0, -20, 8], { shape: 'tank', profile: { y: [2, 5, 7] } });
  assert.deepEqual(tank, { min: [0, -4, 0], size: [3, 7, 3] });
});

test('offscreen paste fits all corners, changing count does not drift and cancellation restores view', () => {
  const camera = new PerspectiveCamera(55, 1.4, 0.05, 1000);
  camera.position.set(3, 4, 5);
  camera.lookAt(0, 0, 0);
  const origin = camera.position.clone(),
    rotation = camera.quaternion.clone();
  const frame = pasteFraming({ camera, requestDraw() {} });
  const area: Region = { min: [-50, 0, 0], size: [50, 22, 4] };
  frame(area);
  const pos = camera.position.clone();
  for (const x of [-50, 0])
    for (const y of [0, 22])
      for (const z of [0, 4]) {
        const p = new Vector3(x, y, z).project(camera);
        assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1);
      }
  frame(area);
  assert.deepEqual(camera.position, pos);
  frame();
  assert.deepEqual(camera.position, origin);
  assert.deepEqual(camera.quaternion.toArray(), rotation.toArray());
  assert.equal(camera.far, 1000);
});
