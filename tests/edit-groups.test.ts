import test from 'node:test';
import assert from 'node:assert/strict';
import type { Block, State } from '../src/blueprint.ts';
import { gridKey, Neighborhood } from '../src/neighborhood.ts';
import { EditGroups } from '../src/scene/edit-groups.ts';

const state = (name: string): State => ({ name, properties: {} });
const stone = state('minecraft:stone'),
  glass = state('minecraft:glass'),
  chain = state('create:chain_conveyor');
const cell = (x: number, index = 0): Block => ({ state: index, pos: [x, 0, 0] });
function fixture() {
  const cache = new EditGroups<{ material: string }>(),
    released: string[] = [],
    visited: number[] = [];
  const update = (blocks: Block[], palette = [stone, glass, chain], width = 50) => {
    visited.length = 0;
    const world = new Neighborhood({
      blocks,
      palette,
      size: [width, 1, 1],
      name: 'test',
      entities: 0,
      warnings: [],
    });
    return cache.update(
      world,
      (s, b) => {
        visited.push(b.pos[0]);
        const connected = s === glass ? world.signature(b.pos) : undefined;
        return { key: b.state + ':' + (connected ?? ''), connected, global: s.name === 'create:item_vault' };
      },
      async (s) => {
        if (s.name === 'fail') throw Error('test failure');
        return [{ material: s.name }];
      },
      (p) => released.push(p.material)
    );
  };
  return { update, released, visited };
}
test('局部编辑只重算附近模型键，复用原模型并更新拾取对象', async () => {
  const { update, visited } = fixture();
  const first = await update([cell(0), cell(40)]);
  const next = cell(40);
  const second = await update([cell(0), next, cell(1)]);
  assert.deepEqual(visited, [0, 1]);
  assert.equal(second.built, 0);
  assert.equal(second.groups.get('0:')!.parts, first.groups.get('0:')!.parts);
  assert.equal(second.groups.get('0:')!.blocks[1], next);
  assert.deepEqual([...second.dirty], [stone.name]);
  const same = await update([cell(0), cell(40), cell(1)]);
  assert.equal(same.dirty.size, 0);
  assert.deepEqual(visited, []);
});
test('拆除和撤销相邻方块会更新连接纹理，释放被移除的材质组', async () => {
  const { update, released } = fixture();
  const b = cell(0, 1),
    before = await update([b, cell(1)]);
  const after = await update([b]);
  assert.notEqual(after.connected.get(b), before.connected.get(b));
  assert.deepEqual(new Set(released), new Set([glass.name, stone.name]));
  assert.deepEqual(after.dirty, new Set(released));
  const restored = cell(0, 1);
  const undo = await update([restored, cell(1)]);
  assert.equal(undo.connected.get(restored), before.connected.get(b));
  assert(!undo.connected.has(b));
});
test('相同编号换成另一种材质，邻格编号未变也须重建纹理', async () => {
  const { update } = fixture();
  await update([cell(0, 1), cell(1)]);
  const changed = await update([cell(0, 1), cell(1)], [state('minecraft:oak_planks'), glass]);
  assert.equal(changed.built, 2);
  assert.deepEqual(changed.dirty, new Set([glass.name, stone.name, 'minecraft:oak_planks']));
});
test('远处多方块、墙和锁链连接仍然刷新，扩建重查边界', async () => {
  const { update, visited } = fixture(),
    palette = [stone, glass, chain, state('create:item_vault'), state('minecraft:brick_wall')];
  const blocks = [cell(0, 2), cell(13, 3), cell(20, 4), cell(25), cell(40, 2)];
  await update(blocks, palette);
  const result = await update(blocks.slice(1), palette);
  assert.deepEqual(visited, [13, 20]);
  assert(result.dirty.has(chain.name));
  await update(blocks.slice(1), palette, 55);
  assert.deepEqual(visited, [13, 20, 25, 40]);
});
test('方块实体的配置变化会重查附近模型，建立模型失败后仍能复用上一版', async () => {
  const { update, visited } = fixture();
  const changed = { ...cell(0), nbt: { type: 10, value: {} } };
  await update([cell(0), cell(2), cell(6)]);
  await update([changed, cell(2), cell(6)]);
  assert.deepEqual(visited, [0, 2]);
  await assert.rejects(update([cell(1)], [state('fail')]), /test failure/);
  const restored = await update([changed, cell(2), cell(6)]);
  assert.equal(restored.built, 0);
  assert.equal(restored.dirty.size, 0);
});
test('位置索引区分负坐标、超出编码范围的坐标和实体小数坐标', () => {
  const points = [
    [0, 0, 0],
    [-1, 0, 0],
    [16383, 0, -1],
    [0, 0, -1],
    [0, -1, 16384],
    [0, 0, 0.5],
    [-8192, -8192, -8192],
    [8191, 8191, 8191],
    [8192, 8191, 8190],
  ];
  assert.equal(new Set(points.map(gridKey)).size, points.length);
});
