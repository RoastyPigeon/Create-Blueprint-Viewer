import test from 'node:test';
import assert from 'node:assert/strict';
import { introduction } from '../src/ponder/opening.ts';
import { line } from '../src/ponder/lesson.ts';
import { catalog } from '../src/ponder/catalog.ts';
import { example } from '../src/ponder/scenes.ts';
import { exportBlueprint } from '../src/edit/export.ts';
import { redstoneGraph } from '../src/redstone-graph.ts';
import { previewStates } from '../src/session/blueprint-session.ts';
import { simulateTriggers } from '../src/redstone-triggers.ts';
import { localTransportRoute, transportRoutes } from '../src/transport-routes.ts';
import { kineticNetworks } from '../src/kinetic-networks.ts';
import { dynamicStructures } from '../src/dynamic-structures.ts';
import { structureActors } from '../src/structure-actors.ts';
import { plain } from '../src/nbt.ts';
import { targetReader } from '../src/machine-targets.ts';
import { storageNetworks } from '../src/storage-networks.ts';
import { openPipe } from '../src/pipe-parts.ts';
import { sides, Neighborhood, directions, opposite, offset } from '../src/neighborhood.ts';
import createDefaults from '../src/create-defaults.json' with { type: 'json' };

test('专项开场先交代问题和目标，首课续播只提示所在章节', () => {
  const questions = new Set<string>();
  for (const { id, name } of catalog) {
    const intro = introduction(id);
    assert.equal(intro.name, name);
    assert.match(intro.title, /？$/);
    assert.ok(intro.summary.length > 10 && intro.summary.length <= 55, id);
    questions.add(intro.title);
  }
  assert.equal(questions.size, catalog.length);
  assert.match(introduction('redstone').summary, /漏斗.*压力板/);
  assert.match(introduction().title, /冲压/);
  assert.equal(introduction(undefined, 4).summary, line[4].title);
});

test('每课独立创建练习副本，不越界、不重叠、不共享可编辑数据', () => {
  assert.equal(new Set(catalog.map((c) => c.id)).size, catalog.length);
  for (const { id } of catalog) {
    const a = example(id, 3465),
      b = example(id, 3955);
    assert.equal(new Set(a.blocks.map((x) => x.pos.join())).size, a.blocks.length, id);
    assert.equal(a.dataVersion, 3465);
    assert.notEqual(a.blocks[0], b.blocks[0]);
    for (const { pos, state } of a.blocks) {
      assert.ok(a.palette[state], id);
      assert.ok(
        pos.every((v, i) => v >= 0 && v < a.size[i]),
        id
      );
    }
  }
});
test('每一课的示例都能写成两版 NBT 并通过回读校验，包括动态结构的胶区', () => {
  for (const { id } of catalog)
    for (const version of [3465, 3955]) {
      const bp = example(id, version);
      assert.doesNotThrow(() => exportBlueprint(bp, [0, 0, 0]), id + ' / ' + version);
    }
});
test('红石课的拉杆只切断向前的通路，压力板另控灯', () => {
  const bp = example('redstone', 3955),
    graph = redstoneGraph(bp);
  const [stone, lever, funnel, chest, hopper, lamp, plate] = bp.blocks;
  assert.ok(!graph.sources.has(stone));
  for (const enabled of [false, true, false]) {
    const signal = simulateTriggers(
      bp,
      graph,
      new Map([
        [lever, { strength: 15, enabled }],
        [plate, { strength: 11, enabled: true }],
      ])
    );
    assert.equal(signal.simulatedPower.get(lamp), true);
    const looks = previewStates(bp, signal);
    assert.equal(looks.get(lamp)?.properties.lit, 'true');
    assert.equal(looks.get(plate)?.properties.power, '11');
    assert.equal(looks.get(funnel)?.properties.powered, enabled ? 'true' : undefined);
    assert.equal(looks.get(lever)?.properties.powered, enabled ? 'true' : undefined);
    assert.ok(!looks.has(hopper) && !looks.has(stone));
    assert.equal(bp.palette[lamp.state].properties.lit, 'false');
    assert.equal(bp.palette[funnel.state].properties.powered, 'false');
    const edges = transportRoutes(bp, new Map(), new Set(), signal.simulatedPower).groups.flat();
    assert.equal(
      edges.some((e) => e.from === chest && e.to === funnel),
      !enabled
    );
    assert.ok(edges.some((e) => e.from === chest && e.to === hopper));
  }
});
test('装配课里的机械手能排出正反顺序，组装后共享一个箱子和一个接口', () => {
  const bp = example('dynamic', 3465),
    dyn = dynamicStructures(bp);
  assert.equal(dyn.structures.length, 1);
  const [s] = dyn.structures;
  const order = (motion: string) => structureActors(bp, s, dyn.byBlock, motion).map((a) => a.position[0]);
  assert.equal(order('east').length, 3);
  assert.deepEqual(order('east'), order('west').reverse());
  const [pool] = transportRoutes(bp, new Map(), new Set([s])).sharedInventories;
  assert.equal(pool.storage.length, 1);
  assert.equal(pool.ports.length, 1);
});
test('排障课默认只有带子通电，补马达后两组各有一台', () => {
  const bp = example('repair', 3955);
  const sizes = () =>
    kineticNetworks(bp)
      .groups.map((g) => g.nodes.length)
      .sort();
  assert.deepEqual(sizes(), [1, 8]);
  bp.blocks.push({ ...bp.blocks.at(-1)!, pos: [3, 2, 1] });
  assert.deepEqual(sizes(), [2, 8]);
});
test('两台仓储链接站接在同一个网络中，各自装在背靠箱子的打包机上', () => {
  const scene = example('links', 3955);
  const world = new Neighborhood(scene);
  const networks = storageNetworks(scene);
  assert.equal(networks.length, 1);
  assert.equal(networks[0].blocks.length, 2);
  for (const block of networks[0].blocks) {
    const state = scene.palette[block.state];
    assert.equal(state.name, 'create:stock_link');
    assert.equal(state.properties.face, 'floor');
    const below = offset(block.pos, directions.down);
    const packager = world.at(below);
    assert.equal(packager.name, 'create:packager');
    assert.equal(packager.properties.linked, 'true');
    const back = directions[opposite[packager.properties.facing]];
    assert.equal(world.at(offset(below, back)).name, 'minecraft:chest');
  }
});

test('物流课的两根直管补全默认状态后仍只沿泵轴开口', () => {
  const scene = example('transport', 3955);
  const pipes = scene.palette.filter((s) => s.name === 'create:fluid_pipe');
  assert.equal(pipes.length, 2);
  for (const pipe of pipes) {
    const displayed = { ...pipe, properties: { ...createDefaults.fluid_pipe, ...pipe.properties } };
    assert.deepEqual(sides.filter((side) => openPipe(displayed, side)).sort(), ['east', 'west']);
  }
});

test('机械臂的取放目标分别落在两个置物台上', () => {
  const bp = example('links', 3955);
  const b = bp.blocks.find((b) => bp.palette[b.state].name === 'create:mechanical_arm')!,
    s = bp.palette[b.state],
    n = plain(b.nbt);
  const points = targetReader(s, n)!(s, n);
  assert.deepEqual(
    points.map((p) => p.kind),
    ['take', 'deposit']
  );
  assert.deepEqual(
    points.map((p) => p.offset?.[0]),
    [-1, 1]
  );
});

test('物流课单线只到中转箱，完整线路要展示两个出口', () => {
  const bp = example('transport', 3955),
    graph = transportRoutes(bp);
  const [, first, middle, , end, funnel] = bp.blocks;
  const local = localTransportRoute(graph, first);
  assert.equal(local.edges.size, 2);
  assert.ok(local.members.has(middle));
  assert.ok(!local.members.has(end) && !local.members.has(funnel));
  const full = graph.groups[graph.byBlock.get(first)!];
  assert.ok(full.some((e) => e.to === funnel) && full.some((e) => e.to === end));
});
