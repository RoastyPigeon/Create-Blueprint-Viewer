import test from 'node:test';
import assert from 'node:assert/strict';
import { blankBlueprint, exportBounds } from '../src/edit/blank.ts';
import { EditHistory } from '../src/edit/history.ts';
import { exportBlueprint } from '../src/edit/export.ts';
import { parseBlueprint, type Blueprint, type Block } from '../src/blueprint.ts';
import { Neighborhood } from '../src/neighborhood.ts';
import { multiblockRoot } from '../src/multiblocks.ts';
import { NetworkAnalysis } from '../src/debug/network-analysis.ts';
import { LocalReads } from '../src/debug/local-reads.ts';
import { transportRoutes, type RouteDecision } from '../src/transport-routes.ts';
import { redstoneGraph, type WireDecision } from '../src/redstone-graph.ts';
import { dynamicStructures } from '../src/dynamic-structures.ts';
import { fluidRoutes, type PipeDecision } from '../src/fluid-routes.ts';

for (const version of [3465, 3955])
  test('a new draft exports only the build and glue, using its Minecraft version ' + version, async () => {
    const empty = blankBlueprint(' 驱动装置.nbt ', version);
    assert.equal(empty.name, '驱动装置.nbt');
    assert.throws(() => blankBlueprint('../x', version));
    assert.throws(() => exportBlueprint(empty, [0, 0, 0]), /放置/);
    const h = new EditHistory(empty);
    const blank = EditHistory.restore(structuredClone(h.snapshot()));
    assert.equal(blank.index, 0);
    assert.equal(blank.current().name, empty.name);
    assert.equal(blank.current().fromScratch, true);
    assert.equal(blank.current().blocks.length, 0);
    const box = { min: [4, 3, 5] as Block['pos'], size: [2, 3, 2] as Block['pos'] };
    const draw = async () => {};
    await h.run(
      h.plan({
        title: '储罐',
        operation: 'fill',
        material: { name: 'create:fluid_tank', properties: { shape: 'plain' } },
        box,
      }),
      draw
    );
    await h.run(h.glue(box, false), draw);
    await h.run(
      h.plan({
        title: '临时支撑',
        operation: 'fill',
        material: { name: 'minecraft:stone', properties: {} },
        box: { min: [-3, -1, -6], size: [1, 1, 1] },
      }),
      draw
    );
    const draft = EditHistory.restore(structuredClone(h.snapshot()));
    const read = () => parseBlueprint(exportBlueprint(draft.current(), draft.frame.shift, 1234), 'test');
    assert.deepEqual(read().size, [9, 7, 13]);
    await draft.run(2, draw);
    const bp = read(),
      w = new Neighborhood(bp);
    assert.equal(bp.dataVersion, version);
    assert.deepEqual(bp.size, box.size);
    assert.deepEqual(bp.glue?.[0].min, [0, 0, 0]);
    assert.deepEqual(bp.glue?.[0].max, bp.size);
    assert.equal(bp.blocks.length, 12);
    for (const b of bp.blocks) assert.equal(multiblockRoot(w, b), w.blockAt([0, 0, 0]));
    assert.equal(exportBounds(bp), bp);
    assert.deepEqual(draft.current().size, [6, 6, 7]);
    await draft.run(0, draw);
    assert.throws(read, /放置/);
    await draft.run(3, draw);
    assert.equal(read().blocks.length, 13);
  });

function scene() {
  const bp = blankBlueprint('网络', 3955);
  bp.size = [25, 6, 5];
  const block = (name: string, properties: Record<string, string> = {}) =>
    bp.palette.push({ name, properties }) - 1;
  const wire = block('minecraft:redstone_wire', { east: 'side', west: 'side' }),
    pipe = block('create:glass_fluid_pipe', { axis: 'x' }),
    hopper = block('minecraft:hopper', { facing: 'east' }),
    anchor = block('create:mechanical_bearing', { facing: 'east' }),
    slime = block('minecraft:slime_block');
  for (const x of [0, 20])
    for (const i of [0, 1, 2]) {
      for (const [z, state] of [wire, pipe, hopper, i === 0 ? anchor : slime].entries())
        bp.blocks.push({ state, pos: [x + i, 1, z] });
    }
  return bp;
}
const revision = (bp: Blueprint, gap: boolean) => ({
  ...bp,
  blocks: bp.blocks.filter((b) => !gap || b.pos[0] !== 1).map((b) => ({ ...b })),
});
test('removing and filling gaps recomputes local ports and assemblies, rebinds far results to new blocks', () => {
  const base = scene(),
    wire = new LocalReads<WireDecision>(),
    pipe = new LocalReads<PipeDecision>(),
    item = new LocalReads<RouteDecision>(),
    anchor = new LocalReads<Block['pos']>();
  for (const [i, bp] of [base, revision(base, true), revision(base, false)].entries()) {
    const r = redstoneGraph(bp, undefined, wire),
      p = fluidRoutes(bp, undefined, undefined, pipe),
      t = transportRoutes(bp, undefined, undefined, undefined, undefined, undefined, item),
      d = dynamicStructures(bp, undefined, anchor);
    assert.deepEqual(r, redstoneGraph(bp));
    assert.deepEqual(p, fluidRoutes(bp));
    assert.deepEqual(t, transportRoutes(bp));
    assert.deepEqual(d, dynamicStructures(bp));
    if (i)
      for (const cache of [wire, pipe, item, anchor]) {
        assert.ok(cache.hits);
        assert.ok(cache.misses);
      }
    const live = new Set(bp.blocks);
    for (const b of [...r.byBlock.keys(), ...t.byBlock.keys(), ...p.byBlock.keys(), ...d.byBlock.keys()])
      assert.ok(live.has(b));
  }
});
test('transport decisions use the effective drive and locks even when no blocks move', () => {
  const bp = scene(),
    cache = new LocalReads<RouteDecision>();
  const hopper = new Neighborhood(bp).blockAt([1, 1, 2])!;
  for (const on of [true, false, true]) {
    const power = new Map([[hopper, on]]);
    assert.deepEqual(
      transportRoutes(bp, undefined, undefined, power, undefined, undefined, cache),
      transportRoutes(bp, undefined, undefined, power)
    );
    assert.ok(cache.misses);
  }
  bp.palette[2] = {
    name: 'create:belt',
    properties: { facing: 'east', slope: 'horizontal', part: 'middle' },
  };
  const world = new Neighborhood(bp),
    b = world.blockAt([1, 1, 2])!;
  for (const rpm of [32, -32, 0, undefined]) {
    const speeds = new Map<Block, number>();
    if (rpm !== undefined) speeds.set(b, rpm);
    assert.deepEqual(
      transportRoutes(bp, speeds, undefined, undefined, undefined, undefined, cache),
      transportRoutes(bp, speeds)
    );
    if (rpm !== 32) {
      assert.ok(cache.hits);
      assert.ok(cache.misses);
    }
  }
});
test('live diagnostics match clean rebuilds after an edit, undo and glue change', () => {
  const a = new NetworkAnalysis(),
    base = scene();
  function inspect(a: NetworkAnalysis, bp: Blueprint) {
    a.ensureNetworks(bp);
    return [a.ensureRedstone(bp), a.ensureTransport(bp), a.ensureFluids(bp), a.dynamic];
  }
  let previous = base;
  inspect(a, previous);
  const glued = revision(base, false);
  glued.glue = [{ min: [0, 0, 0], max: [3, 3, 4], entityIndex: 0 }];
  for (const bp of [revision(base, true), revision(base, false), glued]) {
    const restore = a.captureInputs(previous),
      world = new Neighborhood(bp);
    a.reset();
    restore(bp, (p) => world.blockAt(p), [0, 0, 0]);
    assert.deepEqual(inspect(a, bp), inspect(new NetworkAnalysis(), bp));
    previous = bp;
  }
});
