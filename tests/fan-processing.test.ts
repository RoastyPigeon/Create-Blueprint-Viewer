import test from 'node:test';
import assert from 'node:assert/strict';
import type { Block, State } from '../src/blueprint.ts';
import { fanAirflow } from '../src/fan-airflow.ts';
import type { Box } from '../src/collision-boxes.ts';
import { fanTicks, fanTiers, indexFanSites } from '../src/efficiency/fan-processing.ts';

type Pos = Block['pos'];
function scene() {
  const cells = new Map<string, State>();
  const at = (p: Pos) => cells.get(p.join()) ?? { name: 'minecraft:air', properties: {} };
  function put(p: Pos, name: string, properties: Record<string, string> = {}) {
    cells.set(p.join(), { name, properties });
  }
  function boxes(s: State): Box[] | undefined {
    if (s.name === 'test:stand') return [[0.3, 0, 0.3, 0.7, 0.875, 0.7]];
    if (s.name === 'test:short') return [[0.3, 0, 0.3, 0.7, 0.75, 0.7]];
  }
  function flow(pos: Pos, facing: string, rpm = 64) {
    const block = { pos, state: 0 };
    const air = fanAirflow(block, { name: 'create:encased_fan', properties: { facing } }, rpm, at, boxes)!;
    return { block, air };
  }
  function index(...currents: ReturnType<typeof flow>[]) {
    const sites = indexFanSites(currents, at, boxes).get(currents[0].block) ?? [];
    return sites.find((s) => s.pos.join() === '3,1,3');
  }
  return { put, flow, index };
}

test('fresh stack counts include first contact and completion, rounded only after stacking', () => {
  assert.deepEqual(
    fanTiers(1, 'drop').map((x) => x.ticks),
    [151, 301, 451, 601]
  );
  assert.deepEqual(
    fanTiers(1, 'handler').map((x) => x.ticks),
    [153, 303, 453, 603]
  );
  assert.deepEqual(
    fanTiers(8, 'drop').map((x) => x.ticks),
    [19, 38, 57, 76]
  );
  assert.equal(fanTicks(16, 4, 'handler'), 39);
  assert.equal(fanTicks(17, 4, 'drop'), 76);
});

test('crossing push and pull currents count once per fan, never across different positions or media', () => {
  const { put, flow, index } = scene();
  put([1, 1, 3], 'minecraft:water');
  const a = flow([0, 1, 3], 'east');
  const other = () => flow([3, 1, 0], 'south', -128);
  put([3, 1, 1], 'minecraft:water');
  assert.equal(index(a, a, other())?.fans.length, 1);
  put([3, 1, 4], 'minecraft:water');
  assert.equal(index(a, a, other())?.fans.length, 2);
  put([3, 1, 4], 'minecraft:soul_fire');
  assert.equal(index(a, other())?.mixed, true);
  assert.equal(index(a, other())?.fans.length, 1);
  put([3, 1, 2], 'minecraft:stone');
  assert.equal(index(a, other())?.mixed, false);
  assert.equal(index(a, other())?.fans.length, 1);
});

test('a single drop must actually extend into both layers, with room above', () => {
  const { put, flow, index } = scene();
  for (const y of [1, 2]) for (const x of [1, 5]) put([x, y, 3], 'minecraft:water');
  const site = () => index(...[1, 2].flatMap((y) => [flow([0, y, 3], 'east'), flow([6, y, 3], 'west', -64)]));
  assert.equal(site()?.fans.length, 2);
  put([3, 1, 3], 'test:short');
  assert.equal(site()?.fans.length, 2);
  put([3, 1, 3], 'test:stand');
  assert.equal(site()?.fans.length, 4);
  assert.equal(site()?.straddles, true);
  put([3, 2, 3], 'test:stand');
  assert.equal(site(), undefined);
});

test('a transported stack is reached from a horizontal fan one level up but not a vertical fan stopping above', () => {
  const { put, flow, index } = scene();
  put([1, 2, 3], 'minecraft:water');
  put([3, 2, 1], 'minecraft:water');
  put([3, 3, 3], 'minecraft:water');
  for (const slope of ['vertical', 'sideways']) {
    put([3, 1, 3], 'create:belt', { slope });
    assert.equal(index(flow([0, 2, 3], 'east')), undefined);
  }
  for (const name of ['create:depot', 'create:belt', 'create:weighted_ejector']) {
    put([3, 1, 3], name);
    const site = index(flow([0, 2, 3], 'east'), flow([3, 2, 0], 'south'), flow([3, 4, 3], 'down', -128));
    assert.equal(site?.kind, 'handler');
    assert.equal(site?.fans.length, 2);
  }
});
