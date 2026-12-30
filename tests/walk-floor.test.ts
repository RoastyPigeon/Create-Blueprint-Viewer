import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene } from 'three';
import type { Viewer } from '../src/renderer.ts';
import type { Blueprint } from '../src/blueprint.ts';
import { walkFloor } from '../src/edit/walk-floor.ts';

test('漫游地板按最低实体对齐，落脚点、支撑范围和退场一致，不修改蓝图', (t) => {
  const dom = { document: { createElement: () => ({ remove() {} }) }, cancelAnimationFrame() {} };
  for (const name of Object.keys(dom)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, name, saved);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  Object.assign(globalThis, dom);
  const blueprint: Blueprint = {
    name: 'floor',
    size: [3, 5, 3],
    entities: 0,
    warnings: [],
    palette: [
      { name: 'minecraft:air', properties: {} },
      { name: 'minecraft:stone', properties: {} },
    ],
    blocks: [
      { pos: [1, 0, 1], state: 0 },
      { pos: [1, 2, 1], state: 1 },
    ],
  };
  const initial = structuredClone(blueprint);
  const scene = new Scene(),
    camera = new PerspectiveCamera(50, 4 / 3, 0.01, 100);
  camera.position.set(1.5, 8, 1.5);
  camera.up.set(0, 0, -1);
  camera.lookAt(1.5, 2, 1.5);
  camera.updateMatrixWorld();
  const floor = walkFloor({
    scene,
    camera,
    blueprint,
    controls: new EventTarget(),
    requestDraw() {},
    renderer: {
      domElement: {
        parentElement: { append() {} },
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }),
      },
    },
  } as unknown as Viewer);
  assert.equal(floor.hit(200, 150), undefined);
  floor.update();
  assert.deepEqual(floor.hit(200, 150), [1, 1, 1]);
  assert.ok(floor.solid(1, 1, 1));
  assert.ok(floor.solid(-8, 1, 10));
  assert.ok(!floor.solid(-9, 1, 10));
  assert.ok(!floor.solid(10, 1, 11));
  assert.ok(!floor.solid(1, 0, 1));
  assert.ok(!floor.solid(1, 2, 1));
  floor.hide();
  assert.equal(floor.hit(200, 150), undefined);
  assert.ok(!floor.solid(1, 1, 1));
  assert.deepEqual(blueprint, initial);

  blueprint.fromScratch = true;
  floor.update();
  assert.deepEqual(floor.hit(200, 150), [1, -1, 1]);
  delete blueprint.fromScratch;
  blueprint.blocks.length = 0;
  floor.update();
  assert.ok(floor.solid(0, -1, 0));
  floor.dispose();
  assert.equal(scene.children.length, 0);
});
