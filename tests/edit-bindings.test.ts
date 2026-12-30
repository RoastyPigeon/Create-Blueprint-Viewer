import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { zipSync, strToU8 } from 'fflate';
import { Resources } from '../src/resources.ts';
import { parseBlueprint, type State } from '../src/blueprint.ts';
import { plain, type Tag } from '../src/nbt.ts';
import { Neighborhood } from '../src/neighborhood.ts';
import { savedPosition } from '../src/saved-position.ts';
import { networkUUID } from '../src/storage-networks.ts';
import { chainSpan, portAnchor } from '../src/chain-geometry.ts';
import { isolatedPreview } from '../src/edit/preview-models.ts';
import { frogFrame, frogTarget } from '../src/frogport.ts';
import { builtInBindings as rules, bindingTable, validBindings } from '../src/session/binding-manifest.ts';
import { readCatalog } from '../src/session/catalog-manifest.ts';
import {
  bindingTool,
  targetAt,
  selectBinding,
  bindingIntent,
  type BindingPoint,
  type BindingTool,
} from '../src/edit/binding-targets.ts';
import { placedBinding, placementProblem, previewBinding } from '../src/edit/binding-data.ts';
import { chainProblem } from '../src/edit/chain-bindings.ts';
import { EditHistory, type Step } from '../src/edit/history.ts';
import { compound, int } from '../src/edit/tags.ts';
import { blankBlueprint } from '../src/edit/blank.ts';
import { exportBlueprint } from '../src/edit/export.ts';
import { copyArea, transform, planPaste } from '../src/edit/clipboard.ts';
import type { Vec } from '../src/edit/region.ts';

const s = (name: string, properties: Record<string, string> = {}): State => ({ name, properties });
const at = (pos: Vec, nbt?: Tag) => ({ pos, state: 0, nbt });
const apply = (h: EditHistory, st: Step | number) => h.run(st, async () => {});
const read = (h: EditHistory) => parseBlueprint(exportBlueprint(h.current(), h.frame.shift), 'linked');
const wheel = s('create:chain_conveyor');
const target = (tool: BindingTool, state: State, pos: Vec = [0, 0, 0], above?: State) =>
  targetAt(rules, tool, at(pos), state, () => above);

test('An exported registry can remove, add and specialize targets. Plain JARs use the measured base game list', () => {
  const block = 'opaque:screen',
    id = 'other:instrument',
    arm = 'misc:turntable';
  const bindings = {
    ...rules,
    devices: { [id]: { tool: 'display', entity: 'other:controller' } },
    display: [block],
    storage: [],
    chain: {},
    station: [],
    tunnels: [],
    tracks: {},
    pointTypes: [{ type: 'different:input', first: 'TAKE', alternate: 'DEPOSIT' }],
    arm: { [arm]: { 'side=east,open=false': 0, 'side=east,open=true': 1 } },
  };
  const defaults = new Map([block, id, arm].map((k) => [k, {}]));
  const data = { language: 'zh_cn', names: {}, structures: {}, blockItems: {}, bindings };
  const catalog = readCatalog(new TextEncoder().encode(JSON.stringify(data)), defaults);
  const table = bindingTable(catalog);
  assert.ok(table);
  assert.equal(bindingTool(id, table), 'display');
  assert.equal(bindingTool('create:display_link', table), undefined);
  assert.equal(bindingTool('minecraft:chain', table), undefined);
  assert.equal(bindingTool('create:display_link', bindingTable({ bindings: null })), undefined);
  assert.equal(bindingTool('create:display_link', bindingTable()), 'display');
  assert.equal(
    bindingTable(undefined, (id) => id.startsWith('minecraft:')),
    null
  );
  const base = bindingTable(undefined, (id) => !id.startsWith('create_connected:'));
  assert.ok(base);
  assert.ok(!base.display.includes('create_connected:dashboard'));
  assert.equal(base.arm['create_connected:kinetic_battery'], undefined);
  assert.equal(
    bindingTable({ bindings: table }, () => false),
    table
  );
  const query = (kind: BindingTool, state: State) =>
    targetAt(table, kind, at([4, 4, 4]), state, () => undefined);
  assert.equal(query('display', s('minecraft:lectern')), undefined);
  const picked = query('display', s(block))!;
  assert.equal(picked.kind, 'display');
  assert.equal(plain(placedBinding(id, [1, 1, 1], [picked], table, false)).id, 'other:controller');
  assert.equal(query('arm', s(arm, { side: 'east', open: 'false' })), undefined);
  const custom = query('arm', s(arm, { side: 'east', open: 'true' }));
  assert.ok(custom?.kind === 'arm');
  assert.equal(custom.rule.type, 'different:input');
  assert.equal(validBindings({ ...bindings, arm: { [arm]: 2 } }, defaults), false);
  assert.equal(validBindings({ ...bindings, display: ['unknown:missing'] }, defaults), false);
  assert.equal(validBindings({ ...bindings, limits: { mechanicalArmRange: -1 } }, defaults), false);
  assert.equal(validBindings({ ...bindings, tracks: { [arm]: { bogus: 1 } } }, defaults), false);
});

test('Changing the active instance replaces binding candidates and failed imports leave the previous ones intact', async () => {
  const res = new Resources();
  const pack = (files: Record<string, unknown>) =>
    zipSync(
      Object.fromEntries(Object.entries(files).map(([key, val]) => [key, strToU8(JSON.stringify(val))]))
    ).slice().buffer;
  const files = {
    'version.json': { id: '1.21.1', world_version: 3955 },
    'assets/minecraft/blockstates/lectern.json': {},
    'assets/minecraft/blockstates/barrel.json': {},
    'assets/create/blockstates/display_link.json': {},
  };
  await res.add(pack(files), 'manual.jar');
  assert.deepEqual(res.bindingTargets?.display, ['minecraft:lectern']);
  const snapshot = (screen?: string) =>
    pack({
      ...files,
      'blueprint-viewer/defaults.json': {
        'minecraft:lectern': {},
        'minecraft:barrel': {},
        'create:display_link': {},
      },
      'blueprint-viewer/catalog-v2.json': {
        language: 'zh_cn',
        names: {},
        structures: {},
        blockItems: {},
        bindings: screen
          ? {
              ...rules,
              devices: { 'create:display_link': rules.devices['create:display_link'] },
              display: [screen],
              arm: {},
              chain: {},
              tracks: {},
              station: [],
              tunnels: [],
              storage: [],
            }
          : null,
      },
    });
  await res.add(snapshot('minecraft:barrel'), 'extra.zip');
  await res.add(pack({ 'assets/create_connected/blockstates/dashboard.json': {} }), 'added.jar');
  assert.deepEqual(res.bindingTargets?.display, ['minecraft:barrel']);
  await assert.rejects(res.add(snapshot('unknown:missing'), 'bad.zip'));
  assert.deepEqual(res.bindingTargets?.display, ['minecraft:barrel']);
  await res.add(snapshot('minecraft:lectern'), 'normal.zip');
  assert.deepEqual(res.bindingTargets?.display, ['minecraft:lectern']);
  await res.add(snapshot(), 'no-create.zip');
  assert.equal(res.bindingTargets, null);
});

test('Only a target changes Shift + right click to forced adjacent placement', () => {
  for (const id of ['minecraft:lectern', 'create:display_board', 'minecraft:acacia_wall_hanging_sign']) {
    const hit = target('display', s(id));
    assert.equal(bindingIntent(hit, false), 'select', id);
    assert.equal(bindingIntent(hit, true), 'force', id);
  }
  for (const id of ['minecraft:stone', 'minecraft:barrel', 'create:stock_link']) {
    const hit = target('display', s(id));
    assert.equal(bindingIntent(hit, false), 'place');
    assert.equal(bindingIntent(hit, true), 'replace');
  }
  assert.equal(bindingIntent(target('storage', s('create:stock_link')), true), 'force');
  assert.equal(bindingIntent(target('postbox', s('create:track_station')), true), 'force');
  assert.equal(target('track', s('create:track', { shape: 'cr_o' })), undefined);
  assert.equal(target('track', s('create:track', { shape: 'pd' }))?.kind, 'track');
  assert.equal(target('frog', wheel)?.kind, 'frog');
  assert.equal(target('chain', s('minecraft:chain')), undefined);
});

test('The same arm candidate rules respect states, transport obstructions and one-way points', () => {
  const belt = s('create:belt', { slope: 'horizontal' });
  assert.ok(target('arm', belt));
  assert.equal(target('arm', belt, [0, 0, 0], s('create:brass_tunnel')), undefined);
  assert.equal(target('arm', s('create:belt', { slope: 'vertical' })), undefined);
  assert.equal(target('arm', s('create:brass_funnel', { extracting: 'true' })), undefined);
  assert.equal(target('arm', s('create:andesite_belt_funnel', { shape: 'pushing' })), undefined);
  assert.ok(target('arm', s('create:brass_funnel', { extracting: 'false' })));
  assert.ok(target('arm', s('create:basin')));
  assert.equal(target('arm', s('create:mechanical_saw', { facing: 'west' })), undefined);
  const fuel = target('arm', s('create:blaze_burner'))!;
  assert.deepEqual(selectBinding([fuel], fuel), [fuel]);
  assert.ok(fuel.kind === 'arm' && fuel.mode === 'DEPOSIT');
  const depot = target('arm', s('create:depot'), [2, 0, 0])!;
  const points = selectBinding(selectBinding([fuel], depot), depot);
  assert.equal(points.length, 2);
  assert.ok(points[1].kind === 'arm' && points[1].mode === 'DEPOSIT');
  assert.deepEqual(selectBinding(points, depot), [fuel, depot]);
});

test('Range and chain rules use the instance limits, including unsafe slopes and full wheels', () => {
  const from = { pos: [0, 0, 0] as Vec, state: wheel };
  const check = (pos: Vec) => chainProblem(from, { pos, state: wheel }, rules);
  assert.match(check([2, 0, 0])!, /太近/);
  assert.match(check([5, 4, 0])!, /太陡/);
  assert.match(check([32, 0, 0])!, /32/);
  assert.equal(check([4, 2, 2]), undefined);
  const limited = {
    ...rules,
    limits: { displayLinkRange: 2, mechanicalArmRange: 3, maxChainConveyorLength: 5, packagePortRange: 3 },
  };
  assert.match(chainProblem(from, { pos: [5, 0, 0], state: wheel }, limited)!, /5/);
  assert.match(placementProblem([{ kind: 'display', pos: [2, 0, 0] }], [0, 0, 0], limited)!, /2/);
  assert.match(placementProblem([target('arm', s('create:depot'))!], [0, 0, 3], limited)!, /3/);
  assert.match(placementProblem([target('frog', wheel)!], [0, 1, 0], limited)!, /下方/);
  assert.match(placementProblem([{ kind: 'postbox', pos: [0, 0, 0] }], [4, 0, 0], limited)!, /3/);
  assert.throws(
    () => placedBinding('create:display_link', [1, 2, 3], [target('arm', s('create:depot'))!], rules, false),
    /切换/
  );
});

test('A gauge preview has a single panel without network side effects and batch placement persists each panel', async () => {
  const h = new EditHistory(blankBlueprint('工厂仪表', 3955));
  const material = s('create:factory_gauge');
  const preview = previewBinding(rules.devices[material.name], [0, 0, 0]);
  assert.deepEqual(plain(preview).top_left, { FilterAmount: 1 });
  const step = h.plan({
    title: '批量放置',
    box: { min: [0, 0, 0], size: [2, 1, 1] },
    operation: 'fill',
    material,
  });
  await apply(h, step);
  const slots = read(h).blocks.map((b) => plain(b.nbt).top_left);
  assert.equal(slots.length, 2);
  for (const slot of slots) {
    assert.equal(slot.FilterAmount, 1);
    assert.equal(slot.Freq.length, 4);
  }
  assert.notDeepEqual(slots[0].Freq, slots[1].Freq);
  await apply(h, 0);
  assert.equal(h.current().blocks.length, 0);
  await apply(h, 1);
  assert.deepEqual(
    read(h).blocks.map((b) => plain(b.nbt).top_left),
    slots
  );
});

test('A storage pair shares one id in a single step, without touching unrelated configuration', async () => {
  const h = new EditHistory(blankBlueprint('仓储', 3955));
  await apply(
    h,
    h.planCells('source', [
      {
        pos: [0, 0, 0],
        state: s('create:stock_link'),
        nbt: compound('create:packager_link', { Extra: int(42) }),
      },
    ])
  );
  const source = target('storage', s('create:stock_link'))!;
  assert.throws(
    () => h.planBinding('same', [0, 0, 0], s('create:stock_ticker'), [source], false, true),
    /重合/
  );
  const step = h.planBinding('new', [2, 0, 0], s('create:stock_ticker'), [source], false);
  assert.equal(step.lost, 0);
  await apply(h, step);
  const get = (x: number) => new Neighborhood(read(h)).blockAt([x, 0, 0])!;
  const first = plain(get(0).nbt);
  assert.equal(first.Extra, 42);
  assert.equal(first.id, 'create:packager_link');
  assert.match(networkUUID(first.Freq)!, /^[\da-f-]{14}4[\da-f]{3}-[89ab]/);
  assert.deepEqual(plain(get(2).nbt).Freq, first.Freq);
  const ref = targetAt(rules, 'storage', get(2), s('create:stock_ticker'), () => undefined)!;
  const third = h.planBinding('panel', [3, 0, 0], s('create:factory_gauge'), [ref], false);
  assert.equal(third.changes.length, 1);
  await apply(h, third);
  assert.deepEqual(plain(get(3).nbt).top_left.Freq, first.Freq);
  await apply(h, 1);
  assert.equal(plain(get(0).nbt).Freq, undefined);
  assert.equal(get(2), undefined);
  await apply(h, 3);
  assert.deepEqual(plain(get(3).nbt).top_left.Freq, first.Freq);
});

for (const dv of [3465, 3955]) {
  const legacy = dv === 3465;
  const setup = async () => {
    const h = new EditHistory(blankBlueprint('连接', dv));
    await apply(
      h,
      h.planCells('wheels', [
        { pos: [0, 2, 0], state: wheel, nbt: compound(wheel.name, { Extra: int(7) }) },
        { pos: [6, 2, 0], state: wheel },
        { pos: [1, 0, 0], state: s('minecraft:stone') },
      ])
    );
    await apply(h, h.planChain([0, 2, 0], [6, 2, 0], legacy));
    return h;
  };
  test(
    dv + ' · bilateral chains survive export, a negative extension, undo and removing either wheel',
    async () => {
      const h = await setup();
      const data = (p: Vec) => plain(new Neighborhood(read(h)).blockAt(p)?.nbt);
      const list = data([0, 2, 0]).Connections;
      assert.equal(list[0] instanceof Int32Array, !legacy);
      assert.deepEqual(savedPosition(list[0]), [6, 0, 0]);
      assert.deepEqual(savedPosition(data([6, 2, 0]).Connections[0]), [-6, 0, 0]);
      assert.throws(() => h.planChain([0, 2, 0], [6, 2, 0], legacy), /已经连接/);
      h.bindings = { ...rules, limits: { maxChainConveyorConnections: 1 } };
      assert.throws(() => h.planChain([0, 2, 0], [6, 2, 0], legacy), /最多连接/);
      await apply(h, h.planCells('expand', [{ state: s('minecraft:stone'), pos: [-1, 0, 0] }]));
      await apply(h, h.planCells('remove', [{ state: s('minecraft:air'), pos: [7, 2, 0] }], true));
      assert.equal(data([1, 2, 0]).Connections.length, 0);
      assert.equal(data([1, 2, 0]).Extra, 7);
      await apply(h, 3);
      assert.deepEqual(savedPosition(data([1, 2, 0]).Connections[0]), [6, 0, 0]);
      await apply(h, 1);
      assert.equal(data([0, 2, 0]).Connections, undefined);
      await apply(h, 4);
      assert.equal(data([1, 2, 0]).Connections.length, 0);
    }
  );
  test(dv + ' · game tags, real strand snapping, mirror and rotation preserve device targets', async () => {
    const h = await setup();
    const before = new Neighborhood(h.current());
    const wheelA = before.blockAt([0, 2, 0])!;
    const span = chainSpan(wheelA.pos, [6, 0, 0], false);
    const anchor = portAnchor(wheelA, span.at(0.29, new Vector3()));
    assert.deepEqual(anchor.connection, [6, 0, 0]);
    const ring = portAnchor(wheelA, new Vector3(1.4, 2.375, 0.5));
    assert.equal(ring.progress, 90);
    const add = async (name: string, pos: Vec, targets: BindingPoint[]) =>
      apply(h, h.planBinding(name, pos, s(name), targets, legacy));
    await add('create:package_frogport', [2, 0, 2], [{ kind: 'frog', pos: wheelA.pos, anchor }]);
    await add('create:package_frogport', [0, 0, 2], [{ kind: 'frog', pos: wheelA.pos, anchor: ring }]);
    const lostPorts = (x: number) => h.plan({
      operation:'clear', title:'移除链轮', box:{min:[x,2,0],size:[1,1,1]},
    }).disconnectedPorts;
    assert.equal(lostPorts(6),1);
    assert.equal(lostPorts(0),2);
    assert.equal(lostPorts(4),undefined);
    await apply(
      h,
      h.planCells('equipment', [
        { pos: [3, 0, 3], state: s('create:depot') },
        { pos: [4, 0, 3], state: s('create:depot') },
        { pos: [2, 0, 4], state: s('minecraft:lectern') },
        { pos: [6, 0, 4], state: s('create:track', { shape: 'xo' }) },
      ])
    );
    const take = target('arm', s('create:depot'), [3, 0, 3])!,
      deposit = target('arm', s('create:depot'), [4, 0, 3])!;
    await add('create:mechanical_arm', [5, 0, 3], selectBinding([take, deposit], deposit));
    await add('create:display_link', [3, 0, 4], [{ kind: 'display', pos: [2, 0, 4] }]);
    await add(
      'create:track_station',
      [5, 0, 4],
      [{ kind: 'track', pos: [6, 0, 4], axis: [1, 0], positive: true }]
    );
    await add('create:blue_postbox', [4, 0, 4], [{ kind: 'postbox', pos: [5, 0, 4] }]);
    const bp = read(h),
      world = new Neighborhood(bp);
    const frog = (w: Neighborhood, p: Vec) => frogTarget(w.blockAt(p)!, w).point!;
    assert.ok(frog(world, [2, 0, 2]).distanceTo(anchor.point) < 1e-5);
    for (const [pos, selected] of [
      [[2, 0, 2], anchor],
      [[0, 0, 2], ring],
    ] as [Vec, typeof ring][]) {
      const id = 'create:package_frogport';
      const pose = previewBinding(rules.devices[id], pos, {
        kind: 'frog',
        pos: wheelA.pos,
        anchor: selected,
      });
      const preview = isolatedPreview(s(id), pose);
      const expected = frogFrame(world.blockAt(pos)!, world).elements;
      const actual = frogFrame(preview.block, preview.world).elements;
      assert.ok(actual.every((v, i) => Math.abs(v - expected[i]) < 1e-5));
      assert.equal(plain(pose).Target, undefined);
    }
    const addr = (w: Neighborhood, p: Vec) => plain(w.blockAt(p)?.nbt);
    const details = addr(world, [5, 0, 3]).InteractionPoints;
    assert.deepEqual(
      details.map((d: any) => d.Mode),
      ['TAKE', 'DEPOSIT']
    );
    assert.equal(details[0].Pos instanceof Int32Array, !legacy);
    assert.deepEqual(savedPosition(details[0].Pos), [-2, 0, 0]);
    assert.deepEqual(savedPosition(addr(world, [3, 0, 4]).TargetOffset), [-1, 0, 0]);
    assert.equal(
      addr(world, [4, 0, 4]).Target[legacy ? 'Type' : 'type'],
      legacy ? 'TrainStation' : 'create:train_station'
    );
    assert.deepEqual(savedPosition(addr(world, [5, 0, 4]).TargetTrack), [1, 0, 0]);
    const clip = copyArea(bp, { min: [0, 0, 0], size: [7, 3, 5] });
    const partial = copyArea(bp, { min: [0, 2, 0], size: [1, 1, 1] });
    assert.deepEqual(plain(partial.cells[0].nbt).Connections, []);
    assert.equal(addr(world, [0, 2, 0]).Connections.length, 1);
    for (const mirror of ['none', 'x', 'z'] as const)
      for (let turn = 0; turn < 4; turn++) {
        const copy = transform(clip, turn, mirror),
          pasted = new EditHistory(blankBlueprint('转向', dv));
        await apply(pasted, planPaste(pasted, copy, [0, 0, 0], 0, 1, false));
        const transformed = new Neighborhood(read(pasted));
        const move = ([x, y, z]: Vec, center = 1): Vec => {
          if (mirror === 'x') x = 7 - center - x;
          if (mirror === 'z') z = 5 - center - z;
          for (let j = 0; j < turn; j++) [x, z] = [(j % 2 ? 7 : 5) - center - z, x];
          return [x, y, z];
        };
        const coord = (p: Vec, q: Vec) => move(q).map((v, i) => v - move(p)[i]);
        for (const [pos, point] of [
          [[2, 0, 2], anchor.point],
          [[0, 0, 2], ring.point],
        ] as [Vec, Vector3][]) {
          const expected = new Vector3(...move(point.toArray(), 0));
          assert.ok(frog(transformed, move(pos)).distanceTo(expected) < 1e-4, mirror + ' ' + turn);
        }
        assert.deepEqual(
          savedPosition(addr(transformed, move([5, 0, 3])).InteractionPoints[0].Pos),
          coord([5, 0, 3], [3, 0, 3])
        );
        assert.deepEqual(
          savedPosition(addr(transformed, move([3, 0, 4])).TargetOffset),
          coord([3, 0, 4], [2, 0, 4])
        );
        assert.deepEqual(
          savedPosition(addr(transformed, move([4, 0, 4])).Target[legacy ? 'RelativePos' : 'relative_pos']),
          coord([4, 0, 4], [5, 0, 4])
        );
        assert.equal(transformed.at(move([6, 0, 4])).properties.shape, turn % 2 ? 'zo' : 'xo');
        assert.equal(
          addr(transformed, move([5, 0, 4])).TargetDirection,
          Number(turn < 2 !== (mirror === 'x'))
        );
      }
  });
}
