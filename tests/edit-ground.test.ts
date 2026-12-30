import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBlueprint, type State } from '../src/blueprint.ts';
import { blankBlueprint } from '../src/edit/blank.ts';
import { EditHistory } from '../src/edit/history.ts';
import { exportBlueprint } from '../src/edit/export.ts';
import { placementIssue, type GroundSupport } from '../src/edit/placement-rules.ts';
import type { Vec } from '../src/edit/region.ts';

const block = (name: string, properties: State['properties'] = {}): State => ({ name, properties });
const sign = block('minecraft:acacia_sign', { rotation: '1', waterlogged: 'false' });
const empty = () => undefined;
const floor: GroundSupport = (x, y, z) => x >= -8 && z >= -8 && y === -1;
test('虚拟地板只支撑实际格线范围内的落地物，不充当墙面或装置', () => {
  const p: Vec = [-1, 0, 13];
  for (const state of [
    sign,
    block('minecraft:oak_sign'),
    block('minecraft:lantern', { hanging: 'false' }),
    block('minecraft:oak_button', { face: 'floor', facing: 'south' }),
    block('minecraft:lever', { face: 'floor', facing: 'east' }),
    ...[
      'rail',
      'powered_rail',
      'redstone_wire',
      'redstone_torch',
      'torch',
      'repeater',
      'comparator',
      'stone_pressure_plate',
    ].map((id) => block('minecraft:' + id)),
  ]) {
    assert.equal(placementIssue(state, p, empty, floor), undefined, state.name);
    assert.match(placementIssue(state, p, empty)!, /缺少支撑/, state.name);
    assert.match(placementIssue(state, [-9, 0, 13], empty, floor)!, /缺少支撑/, state.name);
    assert.match(placementIssue(state, [0, 1, 0], empty, floor)!, /缺少支撑/, state.name);
  }
  const wall = block('minecraft:oak_wall_sign', { facing: 'east' });
  for (const state of [
    wall,
    block('minecraft:oak_hanging_sign'),
    block('minecraft:lantern', { hanging: 'true' }),
    block('minecraft:lever', { face: 'wall', facing: 'west' }),
  ])
    assert.match(placementIssue(state, p, empty, () => true)!, /缺少支撑/);
  assert.equal(
    placementIssue(wall, p, ([x]) => (x === -2 ? block('minecraft:stone') : undefined), floor),
    undefined
  );
  assert.equal(
    placementIssue(sign, p, () => block('minecraft:air'), floor),
    undefined
  );
  assert.match(
    placementIssue(sign, p, () => block('minecraft:stone_slab', { type: 'bottom' }), floor)!,
    /半砖/
  );
  assert.match(placementIssue(block('create:brass_tunnel'), p, empty, floor)!, /水平传送带/);
  assert.match(
    placementIssue(block('create:steam_whistle', { wall: 'false' }), p, empty, floor)!,
    /流体储罐/
  );
  assert.match(placementIssue(block('create:nozzle', { facing: 'up' }), p, empty, floor)!, /鼓风机/);
});

test('向负坐标扩建后仍按当前地板判断支撑，批量放置、撤销和导出不产生地板', async () => {
  const history = new EditHistory(blankBlueprint('地板支撑', 3955));
  const draw = async () => {};
  const plan = (min: Vec, size: Vec = [1, 1, 1]) =>
    history.plan({ title: '放告示牌', operation: 'fill', material: sign, box: { min, size } });
  assert.throws(() => plan([-1, 0, 13]), /支撑/);
  history.ground = floor;
  await history.run(plan([-1, 0, 13]), draw);
  assert.deepEqual(history.frame.shift, [1, 0, 0]);
  await history.run(plan([-8, 0, 13], [2, 1, 1]), draw);
  assert.deepEqual(history.frame.shift, [9, 0, 0]);
  assert.throws(() => plan([-9, 0, 13]), /支撑/);
  assert.throws(() => plan([2, 1, 13]), /支撑/);
  const saved = EditHistory.restore(structuredClone(history.snapshot()));
  assert.equal(saved.ground, undefined);
  await saved.run(0, draw);
  assert.equal(saved.current().blocks.length, 0);
  await saved.run(2, draw);
  const parsed = parseBlueprint(exportBlueprint(saved.current(), saved.frame.shift), 'ground.nbt');
  assert.equal(parsed.blocks.length, 3);
  for (const b of parsed.blocks) {
    assert.equal(b.pos[1], 0);
    assert.deepEqual(parsed.palette[b.state], sign);
  }
});
