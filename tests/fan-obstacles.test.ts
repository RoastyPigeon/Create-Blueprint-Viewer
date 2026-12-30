import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Blueprint, Block, State } from '../src/blueprint.ts';
import { fanAirflow } from '../src/fan-airflow.ts';
import { fanStateAt, fanCollisionBoxes } from '../src/fan-obstacles.ts';
import { Neighborhood } from '../src/neighborhood.ts';
import { KineticOverlay } from '../src/kinetic-overlay.ts';

function fixture() {
  const bp: Blueprint = {
    name: 'wind',
    entities: 0,
    warnings: [],
    size: [12, 12, 12],
    blocks: [],
    palette: [],
  };
  function add(pos: Block['pos'], name: string, properties: State['properties'] = {}, material?: string) {
    const b: Block = { pos, state: bp.palette.push({ name, properties }) - 1 };
    if (material)
      b.nbt = { type: 10, value: { Material: { type: 10, value: { Name: { type: 8, value: material } } } } };
    bp.blocks.push(b);
    return b;
  }
  const fan = add([1, 2, 3], 'create:encased_fan', { facing: 'east' });
  function wind(speed = 64) {
    // Deliberately misleading fallback, such as a custom model with a solid outer shell.
    return fanAirflow(fan, bp.palette[fan.state], speed, fanStateAt(new Neighborhood(bp)), () => [
      [0, 0, 0, 1, 1, 1],
    ])!;
  }
  return { bp, fan, wind, add };
}

test('pane collision follows actual arms, not decorative quads or stale saved arms', () => {
  for (const name of [
    'minecraft:glass_pane',
    'minecraft:lime_stained_glass_pane',
    'create:framed_glass_pane',
    'create:oak_window_pane',
  ]) {
    const { bp, add, wind } = fixture();
    const p = add([3, 2, 3], name, { north: 'true', south: 'true' });
    add([4, 2, 3], 'minecraft:water');
    add([6, 2, 3], 'minecraft:stone');
    const original = JSON.stringify(bp.palette[p.state]);
    assert.equal(wind().length, 4);
    assert.ok(wind().segments.some((s) => s.process === 'splashing'));
    add([3, 2, 2], name);
    assert.equal(wind().length, 4);
    add([3, 2, 4], name);
    assert.equal(wind().length, 1 + 7 / 16 + 1 / 32);
    assert.equal(wind(-64).length, wind().length);
    assert.ok(!wind().segments.some((s) => s.process));
    assert.equal(JSON.stringify(bp.palette[p.state]), original);
  }
});

test('copycat material bypass, side passage and both sides of the 3px plate', () => {
  for (const material of [
    undefined,
    'create:copycat_base',
    'minecraft:iron_bars',
    'minecraft:oak_leaves',
    'minecraft:stone',
    'minecraft:glass',
  ]) {
    const { add, wind } = fixture();
    add([2, 2, 3], 'create:copycat_panel', { facing: 'north' }, 'minecraft:stone');
    add([3, 2, 3], 'create:copycat_panel', { facing: 'east' }, material);
    add([5, 2, 3], 'create:copycat_panel', { facing: 'west' }, 'minecraft:stone');
    const solid = material === 'minecraft:stone' || material === 'minecraft:glass';
    assert.equal(wind().length, solid ? 1 + 1 / 32 : 3 + 13 / 16 + 1 / 32);
    assert.equal(wind().estimated, false);
  }
  assert.deepEqual(
    fanCollisionBoxes({ name: 'create:copycat_step', properties: { facing: 'south', half: 'top' } }),
    [[0, 0.5, 0.5, 1, 1, 1]]
  );
});

test('same panel state, different material per position, power and efficiency agree without models', () => {
  const { add, bp, fan } = fixture();
  const a = add([2, 2, 3], 'create:copycat_panel', { facing: 'up' }, 'minecraft:iron_bars');
  const b = add([2, 4, 3], 'create:copycat_panel', { facing: 'up' }, 'minecraft:stone');
  b.state = a.state;
  add([2, 3, 3], 'minecraft:water');
  add([2, 5, 3], 'minecraft:fire');
  fan.pos = [2, 1, 3];
  bp.palette[fan.state].properties.facing = 'up';
  const o = new KineticOverlay();
  o.simulation = { source: fan, face: 'down', rpm: 64 };
  const refresh = () => o.update(bp, true, undefined, { axis: 1, mode: 'all', layer: 0 }, new Set());
  o.mode = 'power';
  refresh();
  assert.equal(o.fans[0].air.length, 2 + 1 / 32);
  o.mode = 'efficiency';
  refresh();
  const r = o.efficiencyInfo.get(fan)![0].rate;
  assert.equal(r.airflow?.length, o.fans[0].air.length);
  assert.deepEqual(r.airflow?.media, ['splashing']);
  o.dispose();
});
