import test from 'node:test';
import assert from 'node:assert/strict';
import { kineticNetworks } from '../src/kinetic-networks.ts';
import { simulateSpeeds } from '../src/kinetic-speeds.ts';
import { previewStates } from '../src/session/blueprint-session.ts';
import { NetworkAnalysis } from '../src/debug/network-analysis.ts';
import { directions, offset } from '../src/neighborhood.ts';
import type { Block, Blueprint } from '../src/blueprint.ts';

type Part = [Block['pos'], string, Record<string, string>];
function scene(...parts: Part[]): Blueprint {
  return {
    name: 'gantry',
    size: [10, 10, 10],
    entities: 0,
    warnings: [],
    palette: parts.map(([, name, properties]) => ({ name, properties })),
    blocks: parts.map(([pos], state) => ({ state, pos })),
  };
}
const rod = (x: number, facing = 'east', powered = false): Part => [
  [x, 2, 2],
  'create:gantry_shaft',
  { facing, powered: String(powered) },
];
const carriage = (x: number): Part => [
  [x, 3, 2],
  'create:gantry_carriage',
  { facing: 'up', axis_along_first: 'true' },
];
const lever = (x: number, on = false): Part => [
  [x, 2, 1],
  'minecraft:lever',
  { face: 'wall', facing: 'north', powered: String(on) },
];
test('either lever drives the entire gantry section, last release removes the pinion but not axial transmission', () => {
  for (const saved of [false, true]) {
    const bp = scene(
      rod(2, 'east', saved),
      rod(1, 'east', saved),
      rod(3, 'east', saved),
      carriage(3),
      lever(1, saved),
      lever(2, saved)
    );
    const [mid, left, right, cart, a, b] = bp.blocks,
      analysis = new NetworkAnalysis();
    const mode = (on: boolean) => {
      const signals = analysis.ensureNetworks(bp);
      const preview = previewStates(bp, signals);
      for (const b of [mid, left, right])
        assert.equal((preview.get(b) ?? bp.palette[b.state]).properties.powered, String(on));
      assert.ok(!signals?.simulatedPower.has(right));
      const map = analysis.data!.byBlock;
      assert.equal(map.get(left) === map.get(right), true);
      assert.equal(map.get(mid) === map.get(cart), on);
      assert.equal(map.get(right)!.nodes.find((n) => n.block === right)!.ports.poweredGantry, on);
    };
    const set = (l: Block, enabled: boolean) => analysis.setSignal(l, { enabled, strength: 15 });
    mode(saved);
    set(a, !saved);
    mode(true);
    set(b, false);
    mode(!saved);
    set(a, false);
    mode(false);
    set(b, true);
    mode(true);
    analysis.setSignal();
    mode(saved);
    assert.equal(bp.palette[0].properties.powered, String(saved));
  }
});
test('opposite facing rods, removed rods and gaps interrupt only the appropriate section', () => {
  const bp = scene(rod(2), rod(1), rod(3, 'west'), rod(5), carriage(1), carriage(3), carriage(5));
  const [mid, left, reverse, , a, b, c] = bp.blocks;
  const power = new Map([[mid, true]]);
  const { byBlock: g } = kineticNetworks(bp, undefined, power);
  assert.equal(g.get(a) === g.get(mid), true);
  assert.equal(g.get(reverse) === g.get(mid), true);
  assert.notEqual(g.get(b), g.get(reverse));
  assert.equal(g.get(c)?.nodes.length, 1);
  assert.equal(kineticNetworks(bp, new Set([mid]), power).byBlock.get(left)?.nodes.length, 1);
});
test('both directions use the signed 1:1 pinion ratio and require the carriage back on a side', () => {
  for (const [facing, side, sign] of [
    ['east', 'down', -1],
    ['west', 'up', -1],
    ['north', 'up', 1],
    ['south', 'east', 1],
    ['up', 'north', -1],
    ['down', 'east', 1],
    ['east', 'east', 0],
  ] as const) {
    const bp = scene(rod(2, facing, true), [
      offset([2, 2, 2], directions[side]),
      'create:gantry_carriage',
      { facing: side, axis_along_first: 'true' },
    ]);
    const { groups } = kineticNetworks(bp);
    assert.equal(groups.length, sign ? 1 : 2);
    if (sign)
      for (const src of bp.blocks) {
        const result = simulateSpeeds(bp, groups[0], src, 32)!;
        assert.equal(result.speeds.get(groups[0].nodes.find((n) => n.block !== src)!), sign * 32);
      }
  }
});

test('a test motor can be added and cleared after cutting the pinion', () => {
  const bp = scene(rod(1), rod(2), carriage(2), lever(1));
  const [left, , slider, switchBlock] = bp.blocks;
  const a = new NetworkAnalysis();
  a.setSignal(switchBlock, { enabled: false, strength: 15 });
  assert.equal(a.networkSpeeds(bp)(slider), undefined);
  a.simulation = { source: left, rpm: 64, face: 'west' };
  assert.equal(a.networkSpeeds(bp)(slider), 0);
  assert.equal(a.networkSpeeds(bp)(left), 64);
  a.setSignal(switchBlock, { enabled: true, strength: 15 });
  assert.equal(a.networkSpeeds(bp)(slider), 64);
  a.setSignal(switchBlock, { enabled: false, strength: 15 });
  assert.equal(a.networkSpeeds(bp)(slider), 0);
  a.simulation = undefined;
  assert.equal(a.networkSpeeds(bp)(slider), undefined);
});
