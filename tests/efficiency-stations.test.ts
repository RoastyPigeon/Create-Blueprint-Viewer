import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Block, Blueprint, State } from '../src/blueprint.ts';
import { KineticOverlay } from '../src/kinetic-overlay.ts';
import { stationIndex, matchingStations } from '../src/efficiency/stations.ts';
import { leaderLayout } from '../src/efficiency/placement.ts';
import { NetworkAnalysis } from '../src/debug/network-analysis.ts';
import { drawEfficiency, efficiencyHighlight } from '../src/efficiency/analysis.ts';
import { groupRates, type Rate } from '../src/kinetic-efficiency-view.ts';
type Entry = [Block['pos'], string, Record<string, string>];
function scene(...entries: Entry[]): Blueprint {
  return {
    name: '成组点选测试',
    size: [40, 20, 20],
    entities: 0,
    warnings: [],
    palette: entries.map(
      ([, id, properties]): State => ({ name: id.includes(':') ? id : 'create:' + id, properties })
    ),
    blocks: entries.map(([pos], state) => ({ pos, state })),
  } as Blueprint;
}
const slice = { axis: 1, mode: 'all' as const, layer: 0 };
const saw = (x: number, z = 0): Entry => [
  [x, 0, z],
  'mechanical_saw',
  { facing: 'up', axis_along_first: 'false' },
];

const crafter = (x: number, y: number, pointing = 'up'): Entry => [
  [x, y, 0],
  'mechanical_crafter',
  { pointing, facing: 'south' },
];
test('动力合成器按出口分工位，方向回路和不同朝向不会错误成组', () => {
  const bp = scene(
    crafter(0, 0),
    crafter(0, 1),
    crafter(1, 0),
    crafter(1, 1),
    crafter(2, 0),
    crafter(2, 1, 'down')
  );
  const physical = stationIndex(bp);
  assert.deepEqual(
    physical.stations.map((s) => s.parts.length),
    [2, 2, 2]
  );
  assert.match(physical.stations[2].problem!, /回路/);
  const matches = matchingStations(
    bp,
    ['minecraft:crafting_table', 'create:mechanical_crafter'],
    'minecraft:crafting_shaped'
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].count, 2);
  assert.equal(matches[0].blocks.length, 4);
  const other = scene(crafter(0, 0), [[0, 1, 0], 'mechanical_crafter', { pointing: 'up', facing: 'north' }]);
  assert.equal(stationIndex(other).stations.length, 2);
});
test('合成器齿轮反向等速也能工作，剖切不改变实际传递节拍', () => {
  const bp = scene(crafter(0, 0), crafter(0, 1)),
    o = new KineticOverlay();
  o.mode = 'efficiency';
  o.efficiency.useNetwork = true;
  const speed = (b: Block) => (b.pos[1] ? -256 : 256);
  drawEfficiency(o, bp, undefined, slice, new Set(), speed);
  const rate = o.efficiencyInfo.get(bp.blocks[0])![0].rate;
  assert.ok(rate.perSecond! > 0);
  drawEfficiency(o, bp, undefined, slice, new Set([bp.blocks[1]]), speed);
  assert.equal(o.efficiencyInfo.get(bp.blocks[0])![0].rate.perSecond, rate.perSecond);
  assert.equal(o.efficiencyInfo.has(bp.blocks[1]), false);
  drawEfficiency(o, bp, undefined, slice, new Set(), (b) => (b.pos[1] ? 16 : 32));
  assert.equal(o.efficiencyInfo.get(bp.blocks[0])![0].rate.text, '?');
  o.dispose();
});
test('自动打包、搅拌和普通冲压分开计数，缺盆不记为可用工位', () => {
  const bp = scene(
    [[1, 2, 0], 'mechanical_press', {}],
    [[1, 0, 0], 'basin', {}],
    [[2, 2, 0], 'mechanical_press', {}],
    [[2, 0, 0], 'depot', {}],
    [[3, 2, 0], 'mechanical_mixer', {}],
    [[4, 2, 0], 'mechanical_mixer', {}],
    [[4, 0, 0], 'basin', {}]
  );
  const ids = ['create:mechanical_press', 'create:mechanical_mixer'];
  for (const [type, n] of [
    ['compacting', 0],
    ['pressing', 2],
    ['mixing', 5],
  ] as const) {
    const [m] = matchingStations(bp, ids, 'create:' + type);
    assert.equal(m.count, 1);
    assert.deepEqual(m.blocks, bp.blocks.slice(n, n + 2));
  }
});
test('粉碎轮有轮缝按实际控制器，无轮缝只推断空隙两侧同轴轮对', () => {
  const wheel = (z: number, axis = 'x'): Entry => [[0, 0, z], 'crushing_wheel', { axis }];
  const ids = ['create:crushing_wheel', 'create:crushing_wheel_controller'];
  const count = (bp: Blueprint) => matchingStations(bp, ids, 'create:crushing')[0]?.count ?? 0;
  const bp = scene(wheel(0), wheel(2));
  assert.equal(count(bp), 1);
  assert.equal(bp.blocks.length, 2);
  assert.equal(count(scene(wheel(0), wheel(2), [[0, 0, 1], 'crushing_wheel_controller', {}])), 1);
  assert.equal(count(scene(wheel(0), wheel(2), [[0, 0, 1], 'minecraft:stone', {}])), 0);
  assert.equal(count(scene(wheel(0), wheel(2, 'y'))), 0);
  assert.equal(count(scene(wheel(0, 'z'), wheel(2, 'z'))), 0);
  const o = new KineticOverlay();
  o.mode = 'efficiency';
  drawEfficiency(o, bp, undefined, slice, new Set(), () => 256);
  assert.match(o.efficiencyInfo.get(bp.blocks[0])![0].rate.detail, /同向/);
  drawEfficiency(o, bp, undefined, slice, new Set(), (b) => (b.pos[2] ? -256 : 256));
  assert.ok(o.efficiencyInfo.get(bp.blocks[1])![0].rate.perSecond! > 0);
  o.dispose();
});
test('只拆当前效率组，另一组及整组总量不变，重新合并和重置有效', () => {
  const bp = scene(saw(0), saw(1), saw(8), saw(9)),
    o = new KineticOverlay();
  o.mode = 'efficiency';
  const update = () => o.update(bp, true, undefined, slice, new Set());
  const info = (n: number) => o.efficiencyInfo.get(bp.blocks[n])![0];
  update();
  assert.equal(o.callouts.length, 2);
  const total = info(0).total;
  info(0).split!.toggle();
  update();
  assert.equal(o.callouts.length, 3);
  assert.equal(info(1).count, 1);
  assert.equal(info(1).split!.total, total);
  assert.equal(info(2).count, 2);
  info(1).split!.toggle();
  update();
  assert.equal(o.callouts.length, 2);
  info(2).split!.toggle();
  o.reset();
  assert.equal(o.splitStations.size, 0);
  o.dispose();
});
test('标注可翻页遍历，窄屏单列、宽屏双列且不压侧栏把手', () => {
  const points = Array.from({ length: 102 }, (_, i) => ({
    i,
    x: 150 + i,
    y: 150 + (i % 3),
    priority: i === 99 ? 1e6 : 0,
  }));
  for (const width of [356, 1220]) {
    const first = leaderLayout(points, width, 630, 0);
    assert.ok(first.rows.some((r) => r.i === 99));
    const found = new Set<number>();
    for (let page = 0; page < first.pages; page++) {
      const { rows, box } = leaderLayout(points, width, 630, page);
      for (const r of rows) {
        assert.ok(r.x0 >= 30 && r.x0 + box <= width);
        assert.ok(r.y0 >= 0 && r.y0 + 39 < 630);
        assert.ok(!rows.some((b) => b !== r && b.x0 === r.x0 && Math.abs(b.y0 - r.y0) < 39));
        found.add(r.i);
      }
    }
    assert.equal(found.size, points.length);
  }
});
test('效率标注避开展开的挑战清单和教学底栏，切页仍能找到所有机器', () => {
  const points = Array.from({ length: 36 }, (_, i) => ({ i, x: 578 + i, y: 188, priority: 0 }));
  for (const [width, height, left, bottom] of [
    [1155, 813, 833, 512],
    [995, 393, 673, 387],
    [560, 540, 238, 328],
  ]) {
    const area = { corner: { left, bottom } };
    const one = leaderLayout(points.slice(0, 1), width, height, 0, undefined, area);
    assert.ok(one.rows[0].left);
    const found = new Set();
    for (let page = 0; ; page++) {
      const out = leaderLayout(points, width, height, page, undefined, area);
      for (const r of out.rows) {
        assert.ok(r.x0 + out.box <= left - 8 || r.y0 >= bottom + 8);
        assert.ok(r.y0 + 39 <= height);
        assert.ok(!out.rows.some((b) => b !== r && b.x0 === r.x0 && Math.abs(b.y0 - r.y0) < 39));
        found.add(r.i);
      }
      if (page + 1 >= out.pages) break;
    }
    assert.equal(found.size, points.length);
    assert.ok(leaderLayout(points, width, height, 0, 35, area).indices.includes(35));
  }
  const out = leaderLayout(points, 900, 600, 0, undefined, { bottom: 360 });
  assert.ok(out.rows.every((r) => r.y0 + 39 <= 360));
});
test('效率点选只跳页，不把合并组插到首页，手动翻页可以离开选中项', () => {
  const bp = scene(
    ...Array.from({ length: 15 }, (_, i) => [saw(i * 2), saw(i * 2 + 1, 1)]).flat(),
    saw(37),
    saw(38)
  );
  const o = new KineticOverlay();
  o.mode = 'efficiency';
  const layout = (page: number, follow = false) =>
    leaderLayout(
      o.callouts.map(({ priority }, i) => ({ priority, i, x: 180, y: 180 })),
      360,
      480,
      page,
      follow ? o.callouts.findIndex((c) => c.selected) : undefined
    );
  o.update(bp, true, undefined, slice, new Set());
  const first = layout(0).indices.map((i) => o.callouts[i].anchor);
  const end = layout(-1);
  assert.ok(end.page > 0);
  const chosen = o.callouts[end.indices.at(-1)!].anchor;
  o.update(bp, true, chosen, slice, new Set());
  assert.equal(layout(0, true).page, end.page);
  assert.deepEqual(
    layout(0).indices.map((i) => o.callouts[i].anchor),
    first
  );
  assert.ok(!layout(0).indices.some((i) => o.callouts[i].members.includes(chosen)));
  assert.ok(layout(0, true).indices.some((i) => o.callouts[i].members.includes(chosen)));
  o.update(bp, true, bp.blocks.at(-1), slice, new Set());
  const merged = layout(end.page, true)
    .indices.map((i) => o.callouts[i])
    .find((c) => c.selected);
  assert.equal(merged?.members.length, 2);
  const page = layout(0).indices.map((i) => o.callouts[i]);
  const highlight = () => efficiencyHighlight(o, bp, slice, new Set(), page);
  assert.deepEqual(highlight(), new Set([...bp.blocks.slice(0, 6), ...bp.blocks.slice(-2)]));
  o.options.invertHighlight = true;
  assert.deepEqual(highlight(), new Set(bp.blocks.slice(6, -2)));
  o.options.highlight = false;
  assert.equal(highlight(), undefined);
  o.dispose();
});
test('没有控制器归属的相邻带不视为同一条带，独立分析可以清除暂存', () => {
  const bp = scene(saw(0), saw(1));
  const rate: Rate = { kind: 'logistics', noun: '堆', link: 'chain', detail: '', perSecond: 5 };
  assert.equal(groupRates(bp.blocks.map((block) => ({ block, name: 'create:belt', rate }))).length, 2);
  const analysis = new NetworkAnalysis();
  analysis.ensureTransport(bp);
  analysis.reset();
  assert.equal(analysis.data, undefined);
  assert.equal(analysis.transportSpeeds.size, 0);
});
