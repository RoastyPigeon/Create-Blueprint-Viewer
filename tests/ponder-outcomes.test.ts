import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectGoal, objective, builtAs, isolatesLayer, walkFloorProgress } from '../src/ponder/outcomes.ts';
import { catalog, volumes } from '../src/ponder/catalog.ts';
import { tasks } from '../src/ponder/tasks.ts';
import { example } from '../src/ponder/scenes.ts';
import { redstoneGraph } from '../src/redstone-graph.ts';
import { simulateTriggers } from '../src/redstone-triggers.ts';
import { placedBlock } from '../src/placed-state.ts';
import type { Block } from '../src/blueprint.ts';

test('漫游须单独放一格并在一次框选中留下至少两格。撤销、重做和删除按当前结果计分', () => {
  const floor = example('walk', 3955);
  const zero = [0, 0, 0] as const;
  const put = (x: number) => {
    const pos: Block['pos'] = [x, 1, 4];
    return { pos, after: { pos, state: floor.palette[0] } };
  };

  const region = { input: 'walk-region' as const, changes: [put(5), put(6)] };
  const first = { input: 'walk-single' as const, changes: [put(3)] };
  const both = [first, region];
  const grade = (steps: Parameters<typeof walkFloorProgress>[2]) => walkFloorProgress(floor, zero, steps);
  assert.deepEqual(grade([]), { single: false, batch: false });
  assert.deepEqual(grade([first, { ...first, changes: [put(4)] }]), { single: true, batch: false });
  assert.deepEqual(
    grade([
      { ...region, changes: [put(5)] },
      { ...region, changes: [put(6)] },
    ]),
    { single: false, batch: false }
  );
  assert.deepEqual(grade(both), { single: true, batch: true });
  assert.deepEqual(grade(both.slice(0, 1)), { single: true, batch: false });
  const removal = { changes: [{ pos: put(5).pos, before: put(5).after }] };
  assert.deepEqual(grade([...both, removal]), { single: true, batch: false });
  assert.deepEqual(grade([...both, removal, { changes: [put(5)] }]), { single: true, batch: false });
  assert.deepEqual(grade(both), { single: true, batch: true });
});

test('漫游挑战忽略外部补放、移出地板的方块和已被替换的方块，负方向扩建不丢失坐标', () => {
  const floor = example('walk', 3465),
    shift = [2, 3, 4] as const;
  const moved = {
    ...floor,
    blocks: floor.blocks.map((b) => ({ ...b, pos: b.pos.map((v, i) => v + shift[i]) as Block['pos'] })),
  };
  const pos: Block['pos'] = [3, 1, 3],
    far: Block['pos'] = [14, 1, 0];
  const state = floor.palette[0];
  const place = { pos, after: { pos, state } };
  const good = { input: 'walk-single' as const, changes: [place] };
  const bad = { ...good, changes: [{ pos: far, after: { pos: far, state } }] };
  const replace = {
    changes: [
      { pos, before: place.after, after: { pos, state: { name: 'minecraft:dirt', properties: {} } } },
    ],
  };
  assert.equal(walkFloorProgress(moved, shift, [bad, { changes: [place] }]).single, false);
  assert.equal(walkFloorProgress(moved, shift, [good]).single, true);
  assert.equal(walkFloorProgress(moved, shift, [good, replace]).single, false);
  const missing = { ...moved, blocks: moved.blocks.filter((b) => b.pos.join() !== '5,3,7') };
  assert.equal(walkFloorProgress(missing, shift, [good]).single, false);
});

test('每篇课程都能从专题中到达，且只出现一次', () => {
  assert.deepEqual(volumes.flatMap((v) => v.pages).sort(), catalog.map((c) => c.id).sort());
});
test('挑战按同时成立的结果验收，关闭压力板会撤销强度条件', () => {
  const bp = example('redstone', 3955),
    plate = bp.blocks[6],
    graph = redstoneGraph(bp);
  let enabled = true,
    selected = false;
  const goal = objective(
    '压力板和灯',
    [
      [
        '输出11',
        () =>
          simulateTriggers(bp, graph, new Map([[plate, { strength: 11, enabled }]])).outputs.get(plate) ===
          11,
        '检查开关',
      ],
      ['选灯', () => selected],
    ],
    '选灯'
  );
  assert.deepEqual(inspectGoal(goal).flags, [true, false]);
  enabled = false;
  selected = true;
  assert.deepEqual(inspectGoal(goal), { flags: [false, true], pass: false, help: '检查开关' });
  enabled = true;
  assert.equal(inspectGoal(goal).pass, true);
});
test('剖到边界时半边剖切与单层等效，中间层不等效', () => {
  for (let y = 0; y <= 2; y++) {
    assert.equal(isolatesLayer('single', y, 2), true);
    assert.equal(isolatesLayer('above', y, 2), y === 2);
    assert.equal(isolatesLayer('below', y, 2), y === 0);
    assert.equal(isolatesLayer('all', y, 2), false);
  }
});
test('查看挑战要求完整的底层和指定石头，侧切、半透明、隐藏或选错同类方块都不能过关', () => {
  const blueprint = example('view', 3955);
  const viewer = {
    blueprint,
    selectedBlock: undefined as Block | undefined,
    blockAt: (p: number[]) => blueprint.blocks.find((b) => b.pos.join() === p.join()),
    slice: { axis: 1, mode: 'single', layer: 0 },
    ghostLayers: false,
    visibility: { hidden: new Set<Block>() },
  };
  const goal = tasks(
    'view',
    viewer as unknown as Parameters<typeof tasks>[1],
    { work: { frameShift: [0, 0, 0] } } as never
  );
  assert.deepEqual(inspectGoal(goal).flags, [true, true, true, false]);
  viewer.selectedBlock = viewer.blockAt([1, 0, 1]);
  assert.equal(inspectGoal(goal).pass, false);
  assert.match(inspectGoal(goal).help, /2,0,1/);
  viewer.selectedBlock = viewer.blockAt([2, 0, 1]);
  assert.ok(inspectGoal(goal).pass);
  viewer.slice.mode = 'above';
  assert.equal(inspectGoal(goal).pass, false);
  viewer.slice.mode = 'below';
  assert.ok(inspectGoal(goal).pass);
  for (const axis of [0, 2]) {
    viewer.slice.axis = axis;
    assert.equal(inspectGoal(goal).pass, false);
  }
  viewer.slice.axis = 1;
  viewer.slice.mode = 'all';
  assert.equal(inspectGoal(goal).pass, false);
  viewer.slice.mode = 'single';
  viewer.slice.layer = 1;
  assert.equal(inspectGoal(goal).pass, false);
  viewer.slice.layer = 0;
  viewer.ghostLayers = true;
  assert.equal(inspectGoal(goal).pass, false);
  viewer.ghostLayers = false;
  viewer.visibility.hidden.add(viewer.blockAt([1, 0, 0])!);
  assert.equal(inspectGoal(goal).pass, false);
  assert.match(inspectGoal(goal).help, /恢复全部显示/);
  viewer.visibility.hidden.clear();
  assert.ok(inspectGoal(goal).pass);
  blueprint.blocks.splice(0, 1);
  assert.equal(inspectGoal(goal).pass, false);
});
test('薄片堆叠核对原件、位置、轴向，数量相同的错误粘贴不通过', () => {
  const bp = example('copy', 3955);
  assert.ok(builtAs(bp, 'original'));
  const original = bp.blocks.filter((b) => !b.pos[0]);
  for (let i = 1; i <= 3; i++)
    for (const b of original) bp.blocks.push({ ...b, pos: [0, b.pos[1] + 2 * i, b.pos[2]] });
  assert.ok(builtAs(bp, 'copy'));
  const top = bp.blocks.at(-1)!;
  top.pos[0] = 1;
  assert.ok(!builtAs(bp, 'copy'));
  top.pos[0] = 0;
  bp.palette[top.state].properties.axis = 'x';
  assert.ok(!builtAs(bp, 'copy'));
});
test('手搭预览排除货物、保留过滤和原数据，不清空创造储罐的配置', () => {
  const b: Block = {
    pos: [0, 0, 0],
    state: 0,
    nbt: {
      type: 10,
      value: {
        Filter: { type: 10, value: { Items: { type: 8, value: 'keep' } } },
        Items: { type: 8, value: 'remove' },
        TankContent: { type: 8, value: 'remove' },
      },
    },
  };
  const copy = structuredClone(b),
    shown = placedBlock({ name: 'create:basin', properties: {} }, b);
  assert.deepEqual(b, copy);
  assert.deepEqual(Object.keys(shown.nbt!.value), ['Filter']);
  assert.equal(placedBlock({ name: 'create:creative_fluid_tank', properties: {} }, b), b);
});
for (const version of [3465, 3955])
  test('两条支路以实际强度点灯 · ' + version, () => {
    const bp = example('dust', version),
      at = (x: number, z: number) => bp.blocks.find((b) => b.pos.join() === [x, 1, z].join())!;
    const out = simulateTriggers(
      bp,
      redstoneGraph(bp),
      new Map([0, 2].map((z) => [at(0, z), { enabled: true, strength: 3 }]))
    );
    for (const z of [0, 2]) {
      assert.equal(out.levels.get(at(4, z)), z ? 15 : 0);
      assert.equal(out.simulatedPower.get(at(5, z)), z === 2);
    }
  });
