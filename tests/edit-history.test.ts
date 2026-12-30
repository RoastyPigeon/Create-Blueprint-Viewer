import test from 'node:test';
import assert from 'node:assert/strict';
import { EditHistory, type Request, type Operation } from '../src/edit/history.ts';
import { against, rotateState } from '../src/edit/placement.ts';
import type { Blueprint, State } from '../src/blueprint.ts';
import type { Resources } from '../src/resources.ts';
import type { BlockOption } from '../src/edit/block-catalog.ts';
import type { Vec } from '../src/edit/region.ts';

const stone: State = { name: 'minecraft:stone', properties: {} };
const funnel: State = { name: 'create:brass_funnel', properties: { facing: 'north', extracting: 'true' } };
function sample(): Blueprint {
  return {
    name: 'fixture',
    size: [3, 3, 3],
    warnings: [],
    entities: 2,
    glue: [{ min: [0, 0, 0], max: [2, 2, 2], entityIndex: 0 }],
    minecarts: [{ pos: [0.5, 1, 0.5], pitch: 0, yaw: 1 }],
    palette: [
      funnel,
      stone,
      { name: 'other:unknown', properties: {} },
      { name: 'minecraft:air', properties: {} },
    ],
    blocks: [
      {
        pos: [1, 1, 1],
        state: 0,
        nbt: {
          type: 10,
          value: { Filter: { type: 8, value: 'minecraft:gold_ingot' }, Count: { type: 4, value: 2n } },
        },
      },
      { pos: [2, 1, 1], state: 1 },
      { pos: [2, 2, 2], state: 2 },
      { pos: [0, 0, 1], state: 3 },
    ],
  };
}
function request(
  operation: Operation,
  min: Vec = [0, 0, 0],
  size: Vec = [3, 3, 3],
  material = stone
): Request {
  return { title: operation, operation, box: { min, size }, material };
}
function fixture() {
  let current = sample(),
    offset: Vec = [0, 0, 0];
  const initial = current,
    history = new EditHistory(initial);
  async function apply(req: number | Request) {
    return history.run(typeof req === 'number' ? req : history.plan(req), async (bp, shift) => {
      current = bp;
      offset = shift;
    });
  }
  return {
    initial,
    history,
    apply,
    get current() {
      return current;
    },
    get offset() {
      return offset;
    },
  };
}
test('changing facing keeps exact filter, replacing or deleting clears it and undo restores even long tags', async () => {
  const f = fixture(),
    before = structuredClone(f.initial);
  const rotated = { ...funnel, properties: { ...funnel.properties, facing: 'east' } };
  await f.apply(request('fill', [1, 1, 1], [1, 1, 1], rotated));
  assert.deepEqual(f.current.blocks[0].nbt, before.blocks[0].nbt);
  const replacement = { ...request('replace'), match: funnel.name };
  assert.equal(f.history.plan(replacement).lost, 1);
  await f.apply(replacement);
  assert.equal(f.current.blocks[0].nbt, undefined);
  await f.apply(1);
  assert.equal(f.current.palette[f.current.blocks[0].state].properties.facing, 'east');
  assert.deepEqual(f.current.blocks[0].nbt, before.blocks[0].nbt);
  await f.apply(0);
  assert.deepEqual(f.current.blocks, before.blocks);
  assert.deepEqual(f.initial, before);
  await f.apply(request('clear'));
  assert.equal(f.current.blocks.length, 1);
  assert.equal(f.history.entries.length, 1);
  await f.apply(0);
  assert.deepEqual(f.current.blocks, before.blocks);
});
test('bulk counts only changes including explicit air, with one undo, unknown blocks occupied, shell interior intact', async () => {
  const f = fixture();
  assert.equal(f.history.plan(request('empty')).changes.length, 24);
  assert.equal(f.history.plan(request('fill')).changes.length, 26);
  const shell = request('shell');
  assert.equal(f.history.plan(shell).changes.length, 25);
  assert.equal(f.history.plan(shell).lost, 0);
  await f.apply(shell);
  assert.equal(f.current.blocks.length, 27);
  assert.ok(f.current.blocks[0].nbt);
  await f.apply(0);
  assert.equal(f.current.blocks.length, 4);
  assert.equal(await f.apply(request('empty', [2, 2, 2], [1, 1, 1])), false);
  assert.equal(f.history.entries.length, 1);
  await f.apply(1);
  assert.equal(f.current.blocks.length, 27);
});
test('expansion across all faces is relative to original and shifts fractional entities, glue and camera delta', async () => {
  const f = fixture();
  await f.apply(request('fill', [-2, -1, -4], [1, 1, 1]));
  assert.deepEqual(f.current.size, [5, 4, 7]);
  assert.deepEqual(f.offset, [2, 1, 4]);
  assert.deepEqual(f.current.blocks[0].pos, [3, 2, 5]);
  assert.deepEqual(f.current.minecarts![0].pos, [2.5, 2, 4.5]);
  assert.deepEqual(f.current.glue![0].max, [4, 3, 6]);
  await f.apply(request('fill', [7, 5, 8], [1, 1, 1]));
  assert.deepEqual(f.current.size, [8, 6, 9]);
  await f.apply(request('fill', [-1, -1, -1], [1, 1, 1]));
  const end = structuredClone(f.current);
  await f.apply(0);
  assert.deepEqual(f.offset, [-3, -2, -5]);
  assert.deepEqual(f.current.size, [3, 3, 3]);
  assert.deepEqual(f.current.glue, f.initial.glue);
  await f.apply(3);
  assert.deepEqual(f.current, end);
  await f.apply(1);
  await f.apply(request('clear', [0, 0, 0], [1, 1, 1]));
  assert.equal(f.history.entries.length, 2);
  assert.equal(f.current.blocks.length, 4);
  assert.deepEqual(f.current.size, [5, 4, 7]);
});
test('huge sparse clear scans cells only, impossible fill and dimension overflow fail without changing history', () => {
  const { history } = fixture();
  assert.throws(() => history.plan(request('fill', [0, 0, 0], [4096, 4096, 4096])), /20 万/);
  assert.throws(() => history.plan(request('empty', [4096, 0, 0], [1, 1, 1])), /4096/);
  assert.equal(history.plan(request('clear', [0, 0, 0], [4096, 4096, 4096])).changes.length, 3);
  assert.equal(history.index, 0);
});
test('render failure preserves undo and redo and does not corrupt the next plan', async () => {
  const f = fixture();
  await f.apply(request('fill'));
  await f.apply(0);
  await assert.rejects(
    f.history.run(f.history.plan(request('clear')), async () => {
      throw Error('draw failed');
    }),
    /draw failed/
  );
  assert.equal(f.history.index, 0);
  assert.equal(f.history.plan(request('clear')).changes.length, 3);
  await f.apply(1);
  assert.equal(f.current.blocks.length, 27);
});
test('wall forms, reversible rotation and untouched unrelated properties', () => {
  const res = {
    json: () => undefined,
    displayState: (s: State) => ({ ...s, properties: { facing: 'north', ...s.properties } }),
  } as unknown as Resources;
  assert.deepEqual(
    against(res, { blockId: 'minecraft:oak_sign', forms: ['minecraft:oak_wall_sign'] } as BlockOption, 1),
    { name: 'minecraft:oak_wall_sign', properties: { facing: 'east' } }
  );
  const next = rotateState(res, funnel, false)!;
  assert.equal(next.properties.facing, 'east');
  assert.deepEqual(rotateState(res, next, true), funnel);
});

test('a simulated burner and a recipe follow expansion without modifying the actual burner state', async () => {
  const { carryPreferences, picksOf, editsOf, sessionOf } = await import(
    '../src/session/blueprint-session.ts'
  );
  const bp = sample();
  bp.palette[0] = { name: 'create:blaze_burner', properties: { blaze: 'smouldering' } };
  const burner = bp.blocks[0];
  editsOf(bp).set(burner, { blaze: 'kindled' });
  picksOf(bp).set(burner, 'example:recipe');
  const h = new EditHistory(bp, (b) => editsOf(bp).savedState(b));
  await h.run(h.plan(request('fill', [-1, 0, 0], [1, 1, 1])), async (next, offset) => {
    carryPreferences(bp, next, offset);
    const b = next.blocks[0];
    assert.equal(next.palette[editsOf(next).savedState(b)].properties.blaze, 'smouldering');
    assert.equal(next.palette[b.state].properties.blaze, 'kindled');
    assert.equal(picksOf(next).get(b), 'example:recipe');
    assert.equal(sessionOf(next).key, undefined);
  });
});
test('rotation preserves unknown fields and does not turn a single belt segment', () => {
  const res = { json: () => undefined, displayState: (s: State) => s } as unknown as Resources;
  const pipe = {
    name: 'addon:pipe',
    properties: { north: 'true', south: 'false', east: 'false', west: 'true', custom: 'abc' },
  };
  const next = rotateState(res, pipe, false)!;
  assert.equal(next.properties.east, 'true');
  assert.deepEqual(rotateState(res, next, true), pipe);
  assert.equal(rotateState(res, { name: 'create:belt', properties: { facing: 'east' } }, false), undefined);
});
