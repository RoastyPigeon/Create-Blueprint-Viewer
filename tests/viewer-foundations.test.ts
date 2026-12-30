import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Blueprint } from '../src/blueprint.ts';
import {
  changeRecipe,
  changeHeat,
  drawOriginal,
  invalidateStructure,
  sessionOf,
  previewStates,
  blueprintItems,
} from '../src/session/blueprint-session.ts';
import { NetworkAnalysis } from '../src/debug/network-analysis.ts';
import { SceneVariants } from '../src/scene/variants.ts';
import { Neighborhood } from '../src/neighborhood.ts';
import { IconCache } from '../src/ui/icon-cache.ts';
import { PointerIntent } from '../src/ui/pointer-intent.ts';
import { DragSamples } from '../src/ui/drag-diagnostics.ts';
import { visibleRange } from '../src/ui/item-picker.ts';
const scene = (): Blueprint => ({
  name: 'test',
  size: [3, 1, 1],
  entities: 0,
  warnings: [],
  palette: [
    { name: 'create:blaze_burner', properties: { blaze: 'none' } },
    { name: 'create:shaft', properties: { axis: 'x' } },
    { name: 'minecraft:lever', properties: { face: 'floor', facing: 'north', powered: 'false' } },
  ],
  blocks: [0, 1, 2].map((i) => ({ pos: [i, 0, 0], state: i })),
});
test('重载资源时只绘制原始状态，加载失败也保留当前预览和配方', async () => {
  const bp = scene(),
    [b, m] = bp.blocks;
  await drawOriginal(bp, async () => {});
  changeRecipe(bp, [m], 'test:recipe');
  assert.equal(changeHeat(bp, b, 'kindled'), true);
  const edited = b.state;
  assert.notEqual(edited, 0);
  await assert.rejects(
    drawOriginal(bp, async () => {
      assert.equal(b.state, 0);
      throw Error('fixture');
    }),
    /fixture/
  );
  assert.equal(b.state, edited);
  assert.equal(await drawOriginal(bp, async () => b.state), 0);
  assert.equal(b.state, edited);
  assert.equal(previewStates(bp).get(b)?.properties.blaze, 'kindled');
  assert.equal(sessionOf(bp).picks?.get(m), 'test:recipe');
  assert.equal(changeHeat(bp, m, 'kindled'), false);
  changeHeat(bp, b);
  changeRecipe(bp, [m]);
  assert.equal(b.state, 0);
  assert.equal(previewStates(bp).size, 0);
  assert.equal(sessionOf(bp).picks?.size, 0);
});
test('信号切换复用红石接线并保留马达，换结构清掉旧网络、坐标与索引', () => {
  const bp = scene(),
    a = new NetworkAnalysis(),
    [, shaft, lever] = bp.blocks;
  a.ensureTransport(bp);
  const routes = a.transport,
    wires = a.ensureRedstone(bp);
  a.simulation = { source: shaft, face: 'east', rpm: 32 };
  a.setSignal(lever, { enabled: true, strength: 15 });
  assert.equal(a.transport, undefined);
  assert.equal(a.ensureRedstone(bp), wires);
  a.ensureTransport(bp);
  assert.notEqual(a.transport, routes);
  assert.equal(a.simulation?.source, shaft);
  a.setSignal(lever);
  assert.equal(a.signalOverrides.size, 0);
  const items = blueprintItems(bp);
  a.stateAt(bp);
  bp.blocks.pop();
  invalidateStructure(bp);
  assert.equal(a.stateAt(bp)(lever.pos)?.name, 'minecraft:air');
  assert.notEqual(blueprintItems(bp), items);
  assert.notEqual(a.ensureRedstone(bp), wires);
  assert.equal(a.simulation, undefined);
  const other = scene();
  assert.equal(a.stateAt(other)(lever.pos)?.name, 'minecraft:lever');
});
test('同一剖切下切换预览复用邻域，取消过期模型，清除后不能回写', () => {
  const bp = scene(),
    world = new Neighborhood(bp),
    [b] = bp.blocks,
    versions = new SceneVariants();
  const plan = () =>
    versions.plan(
      bp,
      world,
      new Map([[b, world.signature(b.pos)]]),
      { axis: 0, mode: 'single', layer: 0 },
      new Set()
    );
  const first = plan();
  assert.ok(first.next.has(b));
  const swap = new Map([[b, bp.palette[1]]]);
  assert.equal(versions.preview(swap), true);
  assert.equal(first.stale(), true);
  const second = plan();
  assert.equal(second.shown, first.shown);
  assert.equal(second.stateOf.size, 1);
  assert.equal(versions.preview(new Map(swap)), false);
  assert.equal(second.stale(), false);
  versions.cut(() => assert.fail('clear cancels the deferred slice'));
  assert.equal(second.stale(), true);
  const third = plan();
  assert.notEqual(third.shown, second.shown);
  versions.clear();
  assert.ok(third.stale());
  assert.equal(plan().stateOf.size, 0);
});
test('按下、拖回原点、取消、多指、非同键释放均不会误选', () => {
  const intent = new PointerIntent(),
    p = { pointerId: 1, clientX: 30, clientY: 15, button: 0 };
  intent.start(p);
  assert.ok(intent.release({ ...p, clientX: 34 }));
  assert.ok(!intent.release(p));
  intent.start(p);
  intent.move({ ...p, clientY: 25 });
  assert.ok(!intent.release(p));
  intent.start(p);
  intent.cancel();
  assert.ok(!intent.release(p));
  intent.start(p);
  intent.start({ ...p, pointerId: 2 });
  assert.ok(!intent.release(p));
  intent.start(p);
  assert.ok(!intent.release({ ...p, button: 2 }));
});
test('诊断只汇总最近六秒，失焦与刷新分开记录', () => {
  const samples = new DragSamples();
  samples.add(0, 'moves');
  samples.add(210, 'changes');
  samples.add(350, 'draws');
  samples.add(450, 'status', '失焦');
  assert.match(samples.text(6000), /失焦.*拖动 0.*变化 1.*绘制 1/);
  assert.match(samples.text(6600), /等待.*绘制 0/);
});
test('图标重复请求合并，空值和异常可重试，旧请求不能淘汰新版', async () => {
  const cache = new IconCache(2);
  const fail = async () => {
    throw Error('missing');
  };
  const old = cache.get('a', fail);
  assert.equal(cache.get('a', fail), old);
  cache.clear();
  const fresh = cache.get('a', async () => 'ready');
  assert.equal(await old, undefined);
  assert.equal(cache.get('a', fail), fresh);
  assert.equal(await cache.get('b', fail), undefined);
  assert.equal(await cache.get('b', async () => undefined), undefined);
  assert.equal(await cache.get('b', async () => 'retried'), 'retried');
});
test('选择列表只取可见窗口与缓冲行，缩短结果不越界', () => {
  assert.deepEqual(visibleRange(200000, 3800, 380, 38), [95, 115]);
  assert.deepEqual(visibleRange(2, 0, 380, 38), [0, 2]);
  assert.deepEqual(visibleRange(0, 10000, 380, 38), [0, 0]);
});
