import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Block, Blueprint } from '../src/blueprint.ts';
import type { Tag } from '../src/nbt.ts';
import { Neighborhood } from '../src/neighborhood.ts';
import { postalEndpoints } from '../src/postal-links.ts';
import { postalReports } from '../src/postal-report.ts';
import { acceptsPackage } from '../src/postal-filters.ts';
import { readFilter } from '../src/machine-config.ts';
import { LinkOverlay } from '../src/link-overlay.ts';
import { transportRoutes } from '../src/transport-routes.ts';
import { transportSegment } from '../src/transport-geometry.ts';
import { linksForSelection } from '../src/saved-links.ts';

function tag(value: any): Tag {
  if (value instanceof Int32Array) return { type: 11, value };
  if (Array.isArray(value))
    return { type: 9, listType: typeof value[0] === 'number' ? 3 : 10, value: value.map(tag) };
  if (typeof value === 'object')
    return { type: 10, value: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, tag(v)])) };
  return { type: typeof value === 'number' ? 3 : 8, value };
}
function scene(version = 3955) {
  const bp: Blueprint = {
    name: '包裹分流',
    size: [12, 8, 10],
    palette: [],
    blocks: [],
    entities: 0,
    warnings: [],
    dataVersion: version,
  };
  const add = (pos: Block['pos'], type: string, properties: Record<string, string> = {}, nbt?: object) => {
    const b: Block = {
      pos,
      state: bp.palette.push({ name: type.includes(':') ? type : 'create:' + type, properties }) - 1,
    };
    if (nbt) b.nbt = tag(nbt);
    bp.blocks.push(b);
    return b;
  };
  const filter = (address: string) => ({
    id: 'create:package_filter',
    ...(version === 3465
      ? { Count: 1, tag: { Address: address } }
      : { count: 1, components: { 'create:package_address': address } }),
  });
  const line = (z = 3, rpm: number | undefined = -32) =>
    Array.from({ length: 5 }, (_, i) =>
      add(
        [i + 1, 1, z],
        'belt',
        { part: !i ? 'start' : i === 4 ? 'end' : 'middle', slope: 'horizontal', facing: 'east' },
        rpm ? { Speed: rpm } : {}
      )
    );
  const tunnel = (z: number, gates: [number, string][], sides = [2, 3, 4, 5]) =>
    add(
      [3, 2, z],
      'brass_tunnel',
      { axis: 'x', shape: 'cross' },
      {
        Sides: sides,
        Flaps: [4, 5],
        Filters: gates.map(([Side, address]) => ({ Side, Filter: filter(address) })),
      }
    );
  const port = (x: number, accept: number, addr: string, linked = true) =>
    add(
      [x, 2, 1],
      'package_frogport',
      { facing: 'north' },
      {
        AcceptsPackages: accept,
        AddressFilter: addr,
        ...(linked
          ? { Target: { Type: 'ChainConveyor', RelativePos: Int32Array.of(3 - x, 1, 1), ChainPos: 0 } }
          : {}),
      }
    );
  const report = (graph = transportRoutes(bp)) =>
    postalReports(new Neighborhood(bp), postalEndpoints(bp), graph);
  return { bp, filter, add, report, line, tunnel, port };
}
function beltRoute(address: string, version = 3955, rpm = -32) {
  const s = scene(version);
  const origin = s.add([0, 2, 3], 'packager', { facing: 'up' }, { SignAddress: address });
  s.add([0, 1, 3], 'minecraft:barrel', { facing: 'up' });
  const input = s.add([1, 2, 3], 'andesite_belt_funnel', { facing: 'east', shape: 'pushing' });
  const line = s.line(3, rpm);
  const take = s.add([5, 2, 3], 'brass_belt_funnel', { facing: 'west', shape: 'pulling', powered: 'false' });
  const unpack = s.add([6, 2, 3], 'packager', { facing: 'up' }, { SignAddress: '' });
  const goods = s.add([6, 1, 3], 'minecraft:barrel', { facing: 'up' });
  return { ...s, origin, input, lineBlocks: line, take, unpack, goods };
}
test('无地址的传送带打包、拆包只保留物流，不连空地址或通配邮箱', () => {
  const s = beltRoute('');
  const port = s.port(9, 1, '', false),
    wild = s.port(10, 1, '*', false);
  const graph = transportRoutes(s.bp);
  assert.equal(graph.byBlock.get(s.origin), graph.byBlock.get(s.unpack));
  const read = s.report(graph);
  for (const b of [s.origin, s.unpack, port, wild]) assert.equal(read(b).links.length, 0);
  assert.equal(read(s.origin).local, true);
  assert.equal(read(s.unpack).local, true);
});
for (const version of [3465, 3955]) {
  test(version + ' 有地址的包裹通过带上隧道分流，正确筛选出口、入面和不匹配的直行线路', () => {
    for (const [address, expected] of [
      ['南厂1', 'south'],
      ['北厂', 'north'],
      ['西厂', 'straight'],
      ['未分配', 'skip'],
    ] as const) {
      const s = beltRoute(address, version);
      const gate = s.tunnel(3, [
        [2, '北*'],
        [3, '南厂?'],
        [4, '{南厂1,北厂,西厂}'],
      ]);
      const south = s.add([3, 1, 4], 'depot'),
        north = s.add([3, 1, 2], 'depot');
      const read = s.report();
      const r = read(s.origin);
      if (expected === 'skip') {
        assert.equal(r.links.length, 0);
        continue;
      }
      const target = expected === 'straight' ? s.unpack : expected === 'north' ? north : south;
      assert.deepEqual(
        r.links.map((l) => l.to.pos),
        [target.pos],
        address
      );
      const [l] = r.links;
      assert.equal(l.kind, 'route');
      assert.ok(l.owners.includes(gate));
      assert.ok(!l.owners.includes(s.goods));
      assert.equal(read(target).links[0].from.block, s.origin);
      const both = read(gate).links;
      assert.equal(linksForSelection(both, gate, 'postal_send')[0].to.block, target);
      assert.equal(linksForSelection(both, gate, 'postal_receive')[0].from.block, s.origin);
      if (target !== s.unpack) {
        const exit = r.paths.get(l)!.at(-1)!;
        const [a, b] = transportSegment(exit.edge!);
        assert.equal(a.y, 1.5);
        assert.equal(b.y, 1.5);
      }
    }
  });
  test(version + ' 黄铜漏斗和智能溜槽的包裹过滤器按地址检查，双向读到的是同一条路径', () => {
    for (const address of ['q', '北厂']) {
      const s = beltRoute(address, version);
      s.take.nbt = tag({ Filter: s.filter('*q') });
      const read = s.report();
      assert.equal(read(s.origin).links.length, address === 'q' ? 1 : 0);
      assert.equal(read(s.unpack).links.length, address === 'q' ? 1 : 0);
      assert.equal(read(s.take).links.length, address === 'q' ? 2 : 0);
      const other = scene(version);
      const above = other.add([2, 3, 1], 'packager', { facing: 'east' }, { SignAddress: address });
      other.add(
        [2, 2, 1],
        'smart_chute',
        { facing: 'down', powered: 'false' },
        { Filter: other.filter('*q') }
      );
      const below = other.add([2, 1, 1], 'packager', { facing: 'east' });
      assert.deepEqual(
        other
          .report()(above)
          .links.map((l) => l.to.pos),
        address === 'q' ? [below.pos] : []
      );
    }
  });
}
test('相邻黄铜隧道共享筛选出口，匹配另一条带子时跳过两个默认出口', () => {
  const s = beltRoute('南仓');
  s.tunnel(3, [], [4, 5]);
  s.line(4);
  const far = s.tunnel(4, [[3, '南*']], [3, 4, 5]),
    destination = s.add([3, 1, 5], 'depot');
  const r = s.report()(s.origin);
  assert.deepEqual(
    r.links.map((l) => l.to.pos),
    [destination.pos]
  );
  assert.ok(r.links[0].owners.includes(far));
});
test('空地址包裹必须能送上同一段链，才会匹配启用接收的空地址蛙港', () => {
  const s = scene();
  const origin = s.add([1, 1, 1], 'packager', { facing: 'north' }, { SignAddress: '' });
  const launch = s.port(1, 0, ''),
    receiver = s.port(5, 1, ''),
    disabled = s.port(6, 0, ''),
    wrong = s.port(4, 1, '西厂'),
    far = s.port(7, 1, '', false);
  s.add([3, 3, 2], 'chain_conveyor');
  const read = s.report();
  assert.ok(read(origin).links.some((l) => l.to.block === receiver));
  assert.ok(read(launch).links.some((l) => l.to.block === receiver));
  const pickup = read(launch).links.find((l) => l.postalHandoff);
  assert.equal(pickup?.from.block, origin);
  assert.equal(linksForSelection(read(launch).links, launch, 'postal_receive').length, 0);
  assert.equal(read(receiver).links[0].from.block, origin);
  for (const b of [disabled, wrong, far]) assert.equal(read(b).links.length, 0);
});
test('当前转速与红石锁影响路线，隐藏与剖切按每一段生效，切换方向不重算物流', () => {
  const s = beltRoute('南仓');
  s.tunnel(3, [[5, '南*']], [4, 5]);
  const speeds = (rpm: number) => new Map(s.lineBlocks.map((b) => [b, rpm]));
  const normal = transportRoutes(s.bp, speeds(-128));
  let graph = normal;
  const layer = new LinkOverlay(),
    all = { axis: 1, layer: 1, mode: 'all' } as const;
  layer.load(s.bp, new Neighborhood(s.bp), () => graph);
  layer.mode = 'postal_send';
  layer.update(s.origin, all, new Set());
  const good = layer.report,
    lines = layer.lineCount;
  assert.equal(good?.links[0]?.to.block, s.unpack);
  assert.ok(lines > 0);
  layer.update(s.origin, all, new Set([s.lineBlocks[2]]));
  assert.equal(layer.report, good);
  assert.ok(layer.lineCount < lines && layer.lineCount > 0);
  layer.update(s.origin, { axis: 0, layer: 2, mode: 'single' }, new Set());
  assert.equal(layer.lineCount, 0);
  layer.update(s.origin, all, new Set());
  assert.equal(layer.lineCount, lines);
  layer.mode = 'postal_receive';
  layer.update(s.origin, all, new Set());
  assert.equal(layer.lineCount, 0);
  assert.equal(layer.report, good);
  layer.mode = 'postal_send';
  for (graph of [
    transportRoutes(s.bp, speeds(0)),
    transportRoutes(s.bp, speeds(32)),
    transportRoutes(s.bp, speeds(-32), new Set(), new Map([[s.take, true]])),
  ]) {
    layer.update(s.origin, all, new Set());
    assert.ok(!layer.report?.links.some((l) => l.to.block === s.unpack));
  }
  graph = normal;
  layer.update(s.origin, all, new Set());
  assert.equal(layer.lineCount, lines);
  layer.dispose();
});
test('列表嵌套与黑名单过滤器保留否定条件，不知道物品种类时不伪造肯定结果', () => {
  const { filter } = scene();
  const list = (black: boolean, item: unknown) => ({
    id: 'create:filter',
    count: 1,
    components: { 'create:filter_items': [{ item }], 'create:filter_items_blacklist': black },
  });
  assert.equal(acceptsPackage(readFilter(list(true, filter('A*'))), 'A1'), 'no');
  assert.equal(acceptsPackage(readFilter(list(false, list(true, filter('A*')))), 'B1'), 'yes');
  assert.equal(
    acceptsPackage(
      readFilter(list(false, { id: 'extra:crate', count: 1 })),
      'A1',
      (id) => id === 'extra:crate'
    ),
    'unknown'
  );
});

test('过滤装在出口正对的黄铜漏斗上时，按过滤结果选择侧路或直行', () => {
  for (const addr of ['东厂1', '西厂']) {
    const s = beltRoute(addr);
    s.tunnel(3, [], [3, 4, 5]);
    s.add([3, 1, 4], 'depot');
    const take = s.add(
      [3, 2, 4],
      'brass_belt_funnel',
      { facing: 'north', shape: 'pulling', powered: 'false' },
      { Filter: s.filter('东厂*') }
    );
    const unpack = s.add([3, 2, 5], 'packager', { facing: 'up' });
    const read = s.report();
    const r = read(s.origin);
    assert.deepEqual(
      r.links.map((l) => l.to.pos),
      [addr === '西厂' ? s.unpack.pos : unpack.pos]
    );
    assert.equal(r.links[0].owners.includes(take), addr === '东厂1');
  }
});
test('仓储订单只从装有同网链接站的打包机出发，强度 15 锁定；方向与槽位独立', () => {
  const s = beltRoute('');
  const Freq = Int32Array.of(23, 45, 67, 89);
  const link = s.add([0, 3, 3], 'stock_link', { face: 'floor', facing: 'west' }, { Freq, Power: 0 });
  const request = s.add([7, 3, 1], 'redstone_requester', {}, { Freq, EncodedAddress: '南厂' });
  const other = s.add(
    [8, 3, 1],
    'redstone_requester',
    {},
    { Freq: Int32Array.of(0, 1, 0, 1), EncodedAddress: '南厂' }
  );
  const gauge = s.add(
    [9, 3, 1],
    'factory_gauge',
    {},
    { top_left: { Freq, RecipeAddress: '南厂' }, top_right: { Freq, RecipeAddress: '北厂' } }
  );
  s.tunnel(3, [[3, '南*']]);
  const box = s.add([3, 1, 4], 'depot');
  const world = new Neighborhood(s.bp),
    ends = postalEndpoints(s.bp),
    graph = transportRoutes(s.bp);
  const read = (power: number) => postalReports(world, ends, graph, undefined, new Map([[link, power]]));
  const enabled = read(14);
  const r = enabled(request),
    [path] = r.links;
  assert.deepEqual(path.to.pos, box.pos);
  assert.equal(path.kind, 'possible');
  assert.equal(r.paths.get(path)?.[0].from, s.origin);
  assert.deepEqual(enabled(other).links, []);
  assert.equal(enabled(gauge, 'top_left').links[0].to.block, box);
  assert.equal(enabled(gauge, 'top_right').links[0].to.block, s.unpack);
  assert.equal(enabled(box).links[0].from.block, s.origin);
  assert.equal(read(15)(request).links.length, 0);
  s.add([8, 3, 2], 'redstone_requester', {}, { Freq, EncodedAddress: '北仓' });
  const shared = s
    .report()(s.origin)
    .links.filter((l) => l.to.block === s.unpack);
  assert.ok(shared.some((l) => l.label.includes('北厂')));
  assert.ok(shared.some((l) => l.label.includes('北仓')));
});
test('同一个订单有实际发货路径时，收件方反查只保留供货路径，避免重复显示地址匹配', () => {
  const s = scene();
  const Freq = Int32Array.of(23, 45, 67, 89);
  const origin = s.add([1, 1, 1], 'packager', { facing: 'north' }, { SignAddress: '' });
  s.add([2, 1, 1], 'stock_link', { face: 'wall', facing: 'east' }, { Freq });
  const request = s.add([7, 3, 1], 'redstone_requester', {}, { Freq, EncodedAddress: '南厂' });
  s.port(1, 0, '');
  const receiver = s.port(5, 1, '南*');
  s.add([3, 3, 2], 'chain_conveyor');
  const read = s.report();
  assert.deepEqual(
    read(request).links.map((l) => [l.kind, l.to.pos]),
    [['possible', receiver.pos]]
  );
  assert.deepEqual(
    read(receiver).links.map((l) => [l.kind, l.from.pos]),
    [['possible', origin.pos]]
  );
});
test('有地址无运输时仅画地址匹配，直接给蛙港供货且链路连通时用一条实际通路替代', () => {
  const s = scene();
  const origin = s.add([1, 1, 1], 'packager', { facing: 'north' }, { SignAddress: '北仓' });
  const launch = s.port(1, 0, ''),
    receiver = s.port(5, 1, '北*');
  const before = s.report();
  assert.equal(before(origin).links.find((l) => l.to.block === receiver)?.kind, 'address');
  s.add([3, 3, 2], 'chain_conveyor');
  const read = s.report();
  assert.deepEqual(
    read(origin).links.map((l) => [l.kind, l.to.pos]),
    [['route', receiver.pos]]
  );
  assert.ok(read(origin).links[0].owners.includes(launch));
  const sent = linksForSelection(read(launch).links, launch, 'postal_send');
  assert.deepEqual(
    sent.map((l) => l.to.pos),
    [receiver.pos]
  );
  assert.deepEqual(
    read(receiver).links.map((l) => [l.kind, l.from.pos]),
    [['route', origin.pos]]
  );
});
test('告示牌提供目的地，理包机可透传或改写，重新打包不能借用上一个包裹的去向', () => {
  const s = scene();
  const sender = s.add([2, 5, 2], 'packager', { facing: 'east' }, { SignAddress: '' });
  s.add(
    [3, 5, 2],
    'minecraft:oak_wall_sign',
    { facing: 'east' },
    { front_text: { messages: ['"北厂"', '""', '""', '""'] } }
  );
  s.add([2, 4, 2], 'chute', { facing: 'down' });
  const repack = s.add([2, 3, 2], 'repackager', { facing: 'east' });
  s.add([2, 2, 2], 'smart_chute', { facing: 'down', powered: 'false' }, { Filter: s.filter('北*') });
  const unpack = s.add([2, 1, 2], 'packager', { facing: 'east' });
  const read = s.report();
  assert.equal(read(sender).own[0].send, '北厂');
  assert.equal(read(sender).links[0].to.block, unpack);
  assert.equal(read(repack).links.find((l) => l.from.block === repack)?.to.block, unpack);
  repack.nbt = tag({ SignAddress: '南厂' });
  const changed = s.report();
  assert.equal(changed(sender).links[0].to.block, repack);
  assert.ok(!changed(repack).links.some((l) => l.to.block === unpack));
});
test('传送带方向不明只报可能通路，拆包机后面的库存与流出散件不进入邮递', () => {
  const s = beltRoute('南厂', 3955, 0);
  const r = s.report()(s.origin);
  assert.equal(r.links.length, 1);
  assert.equal(r.links[0].kind, 'possible');
  assert.equal(r.links[0].to.block, s.unpack);
  assert.ok(!r.links[0].owners.includes(s.goods));
});
test('同一打包机输出分成普通拆包和邮递两支时，只为接入邮递的分支画线', () => {
  const s = beltRoute('');
  const dispatch = s.port(2, 0, '');
  // A side funnel takes boxes off the through belt and feeds a send-only port.
  s.add([2, 1, 1], 'minecraft:barrel', { facing: 'up' });
  s.add([2, 1, 2], 'minecraft:hopper', { facing: 'north', enabled: 'true' });
  s.add([2, 2, 2], 'minecraft:hopper', { facing: 'down', enabled: 'true' });
  const side = s.add([2, 2, 3], 'andesite_belt_funnel', { facing: 'south', shape: 'pulling' });
  const r = s.report()(s.origin);
  assert.ok(r.local);
  assert.deepEqual(
    r.links.map((l) => l.to.pos),
    [dispatch.pos]
  );
  assert.ok(r.links[0].owners.includes(side));
});
