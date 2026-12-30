import test from 'node:test';
import assert from 'node:assert/strict';
import type { Region } from '../src/edit/region.ts';
import { EditHistory } from '../src/edit/history.ts';
import type { Blueprint } from '../src/blueprint.ts';
import { singleWarning } from '../src/edit/edit-dialogs.ts';
import { compound, int } from '../src/edit/tags.ts';
import { readItemFrame } from '../src/item-frame-data.ts';

const sample = (): Blueprint => ({
  name: 'test',
  size: [2, 1, 1],
  entities: 0,
  warnings: [],
  palette: [
    { name: 'create:stockpile_switch', properties: { target: 'wall', facing: 'north' } },
    { name: 'minecraft:stone', properties: {} },
  ],
  blocks: [
    { pos: [0, 0, 0], state: 0, nbt: compound('create:stockpile_switch', { OnAboveAmount: int(9) }) },
    { pos: [1, 0, 0], state: 1 },
  ],
});

test('删除、替换有配置的元件都要确认，取消不写入，撤销后恢复原配置', async () => {
  const bp = sample(),
    history = new EditHistory(bp);
  const box: Region = { min: [0, 0, 0], size: [1, 1, 1] };
  const remove = history.plan({ title: '删除', box, operation: 'clear' });
  const replace = history.plan({ title: '替换', box, operation: 'fill', material: bp.palette[1] });
  for (const step of [remove, replace]) assert.match(singleWarning(step, bp), /清除 1 格/);
  assert.equal(history.index, 0);
  await history.run(remove, async () => {});
  assert.equal(history.current().blocks.length, 1);
  await history.run(0, async () => {});
  assert.deepEqual(history.current().blocks.find((b) => b.pos[0] === 0)?.nbt, bp.blocks[0].nbt);
});

test('普通方块可直接删除，支撑展示框时要确认', () => {
  const bp = sample(),
    history = new EditHistory(bp);
  const step = history.plan({ title: '删除', box: { min: [1, 0, 0], size: [1, 1, 1] }, operation: 'clear' });
  assert.equal(singleWarning(step, bp), '');
  bp.itemFrames = [readItemFrame([1.5, 1.03, 0.5], { Facing: 1 })];
  assert.match(singleWarning(step, bp), /展示框/);
});
