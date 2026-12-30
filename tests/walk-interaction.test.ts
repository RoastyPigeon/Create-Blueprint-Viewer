import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3, Scene, Mesh } from 'three';
import type { Block, Blueprint, State, Slice } from '../src/blueprint.ts';
import { WalkDoors, isWalkDoor, doorHint } from '../src/scene/walk-doors.ts';
import { walkPivot } from '../src/scene/walk-exit.ts';
import { Walker, walkShape } from '../src/walk-physics.ts';
import { walkFloor } from '../src/edit/walk-floor.ts';
import type { Viewer } from '../src/renderer.ts';

const door = (half = 'lower', name = 'oak_door'): State => ({
  name: 'minecraft:' + name,
  properties: { half, facing: 'north', open: 'false', hinge: 'left' },
});
const bottom: Block = { pos: [0, 0, 0], state: 0 },
  top: Block = { pos: [0, 1, 0], state: 1 },
  other: Block = { pos: [1, 0, 0], state: 0 };
const levels = [door(), door('upper')];
const palette = (b: Block) => levels[b.state];
const lookup = (p: Block['pos']) => [bottom, top, other].find((b) => b.pos.join() === p.join());
const clear = () => false;
test('漫游点击上半门只切换同一扇的两半，保留红石显示和原数据，不能把自己关进门里', () => {
  const d = new WalkDoors(),
    saved = JSON.stringify([levels, bottom, top, other]);
  const power = new Map([[other, door()]]);
  assert.ok(d.toggle(top, true, lookup, palette, clear));
  const shown = d.compose(power, lookup);
  for (const b of [top, bottom]) assert.equal(shown.get(b)?.properties.open, 'true');
  assert.equal(shown.get(other), power.get(other));
  assert.equal(power.size, 1);
  assert.equal(
    d.toggle(bottom, true, lookup, palette, () => true),
    false
  );
  assert.equal(d.current(bottom, palette(bottom)).properties.open, 'true');
  assert.ok(d.toggle(bottom, true, lookup, palette, clear));
  assert.equal(d.compose(power, lookup), power);
  assert.equal(JSON.stringify([levels, bottom, top, other]), saved);
});
test('铁门和铁活板门仅参观时允许临时开关，提示与 Shift 贴放一致', () => {
  const d = new WalkDoors();
  for (const id of ['iron_door', 'iron_trapdoor']) {
    const s = door('lower', id);
    assert.ok(isWalkDoor(s));
    assert.match(doorHint(s, false, false), /游戏中需要红石/);
    assert.match(doorHint(s, true, true), /贴面放置/);
    assert.equal(
      d.toggle(bottom, true, lookup, () => s, clear),
      false
    );
    assert.equal(
      d.toggle(bottom, false, lookup, () => s, clear),
      true
    );
    d.clear();
    assert.equal(d.current(bottom, s), s);
  }
  assert.equal(isWalkDoor({ name: 'minecraft:stone', properties: { open: 'false' } }), false);
});
test('编辑平移后只保留仍在原位置的门，清除替换项', () => {
  const d = new WalkDoors();
  d.toggle(top, false, lookup, palette, clear);
  const moved: Block = { ...bottom, pos: [4, 0, 0] };
  d.rebase([4, 0, 0], (p) => (p.join() === moved.pos.join() ? moved : undefined), palette);
  assert.equal(d.current(moved, palette(bottom)).properties.open, 'true');
  assert.equal(d.current(top, palette(top)), palette(top));
  d.rebase(
    [0, 0, 0],
    () => moved,
    () => door('lower', 'birch_door')
  );
  assert.equal(d.active, false);
});
test('闭门阻挡通行，开门或开栅栏门后可以穿过，活板门贴边或平放', () => {
  for (const id of ['oak_door', 'oak_fence_gate']) {
    const s = door('lower', id);
    const w = new Walker((x, y, z) =>
      y === -1 ? [[0, 0, 0, 1, 1, 1]] : x === 0 && z === 0 && (y === 0 || y === 1) ? walkShape(s) : []
    );
    w.feet.set(0.5, 0, 1.5);
    for (let i = 0; i < 70; i++) w.step(0, -0.025, 1 / 120);
    assert(w.feet.z > 0.5);
    s.properties.open = 'true';
    for (let i = 0; i < 70; i++) w.step(0, -0.025, 1 / 120);
    assert(w.feet.z < 0);
  }
  const hatch = door('top', 'oak_trapdoor');
  assert.deepEqual(walkShape(hatch), [[0, 0.8125, 0, 1, 1, 1]]);
  hatch.properties.open = 'true';
  assert.deepEqual(walkShape(hatch), [[0, 0, 0.8125, 1, 1, 1]]);
});
const bp: Blueprint = {
  size: [2, 2, 1],
  blocks: [bottom, top, other],
  palette: levels,
  name: 'door',
  entities: 0,
  warnings: [],
};
test('漫游退出按真实命中点、视野内结构或视野外回正分流，过滤隐藏和剖切', () => {
  const c = new PerspectiveCamera(65, 1, 0.05, 100);
  const all: Slice = { axis: 1, mode: 'all', layer: 0 };
  c.position.set(0.5, 0.5, 4);
  const eye = c.position.clone(),
    hit = new Vector3(0.5, 0.5, 3.8);
  assert.deepEqual(walkPivot(c, bp, all, new Set(), hit), { target: hit, turn: false });
  assert.equal(walkPivot(c, bp, all, new Set()).turn, false);
  c.lookAt(0.5, 0.5, 9);
  assert.equal(walkPivot(c, bp, all, new Set()).turn, true);
  const cut = { ...all, mode: 'single' as const };
  assert.deepEqual(walkPivot(c, bp, cut, new Set([bottom])).target.toArray(), [1.5, 0.5, 0.5]);
  assert.equal(walkPivot(c, bp, cut, new Set([bottom, other])).turn, false);
  assert.deepEqual(c.position, eye);
});
test('参考层不参与查看拾取，地板降到负高度后可站立，原点平移不会重复下降', () => {
  const scene = new Scene();
  const viewer = {
    scene,
    blueprint: bp,
    controls: { addEventListener() {}, removeEventListener() {} },
    requestDraw() {},
    renderer: { domElement: { parentElement: { append() {} } } },
  } as unknown as Viewer;
  const saved = JSON.stringify(bp);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ remove() {} }) },
  });
  try {
    const floor = walkFloor(viewer);
    floor.update('view');
    const grid = scene.children[0] as Mesh;
    assert.ok(grid.visible);
    assert.equal(floor.solid(0, -1, 0), false);
    floor.adjust('floor-toggle');
    assert.equal(grid.visible, false);
    for (let i = 0; i < 8; i++) floor.adjust('floor-down');
    floor.update('walk');
    assert.equal(floor.height, -8);
    assert.equal(floor.solid(0, -9, 0), true);
    const w = new Walker((x, y, z) => (floor.solid(x, y, z) ? [[0, 0, 0, 1, 1, 1]] : []));
    w.resetBelow = floor.height - 5;
    w.feet.set(0.5, -8, 0.5);
    w.step(0.01, 0, 1 / 120);
    assert.ok(Math.abs(w.feet.y + 8) < 1e-6 && w.grounded);
    floor.update('walk', floor.height + 8);
    assert.equal(floor.height, 0);
    floor.adjust('floor-down');
    floor.adjust('floor-reset');
    assert.equal(floor.height, 0);
    assert.equal(JSON.stringify(bp), saved);
    floor.dispose();
    assert.equal(scene.children.length, 0);
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
