import test from 'node:test';
import assert from 'node:assert/strict';
import { EditHistory, type Step } from '../src/edit/history.ts';
import { type Vec } from '../src/edit/region.ts';
import { transportRoutes, localTransportRoute } from '../src/transport-routes.ts';
import { faces, placementSite, orientationText } from '../src/edit/placement.ts';
import { machineBounds } from '../src/edit/blank.ts';
import { savedPosition } from '../src/saved-position.ts';
import { beltCells, beltLine, resizeBelt } from '../src/edit/belts.ts';
import {
  pasteBounds,
  stackAnchor,
  copyArea,
  pasteCells,
  transform,
  adjacentOrigin,
  planPaste,
} from '../src/edit/clipboard.ts';
import { encodeNBT, exportBlueprint } from '../src/edit/export.ts';
import { parseBlueprint, type Blueprint, type State } from '../src/blueprint.ts';
import { Neighborhood } from '../src/neighborhood.ts';
import { plain, readNBT, type Tag } from '../src/nbt.ts';
import { multiblockRoot, sameMultiblock } from '../src/multiblocks.ts';
import { kineticNetworks } from '../src/kinetic-networks.ts';
import { NetworkAnalysis } from '../src/debug/network-analysis.ts';
import { pipeFaces } from '../src/fluid-routes.ts';
import { Walker } from '../src/walk-physics.ts';
import { int, compound } from '../src/edit/tags.ts';

const zero: Vec = [0, 0, 0];
const state = (name: string, properties: Record<string, string> = {}): State => ({ name, properties });
const empty = (): Blueprint => ({
  name: 'Test',
  size: [1, 1, 1],
  blocks: [],
  palette: [],
  warnings: [],
  entities: 0,
});
const run = (h: EditHistory, step: Step | number) => h.run(step, async () => {});
const fill = (h: EditHistory, material: State, min: Vec, size: Vec = [1, 1, 1]) =>
  run(h, h.plan({ title: '填充', operation: 'fill', box: { min, size }, material }));
const remove = (h: EditHistory, min: Vec, size: Vec = [1, 1, 1]) =>
  h.plan({ title: '移除', operation: 'clear', box: { min, size } });
const tank = state('create:fluid_tank', { shape: 'window' });
const roundTrip = (h: EditHistory, v = 3955) =>
  parseBlueprint(exportBlueprint(h.current(), h.frame.shift, v), 'read');

test('new glue uses the bottom centre for Create and an integral blockPos across both formats', async () => {
  for (const version of [3465, 3955]) {
    const h = new EditHistory(empty());
    await fill(h, state('minecraft:stone'), zero, [6, 4, 6]);
    const min: Vec = [1, 1, 2];
    for (const size of [
      [3, 1, 2],
      [2, 3, 3],
      [1, 2, 1],
    ] as Vec[]) {
      await run(h, h.glue({ min, size }, false));
    }
    const bp = roundTrip(h, version);
    const entities = plain(bp.root!).entities;
    assert.equal(entities.length, 3);
    for (const [i, region] of bp.glue!.entries()) {
      const { pos, blockPos, nbt } = entities[i];
      const max = region.max;
      const origin = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
      assert.deepEqual(pos, origin);
      assert.deepEqual(blockPos, origin.map(Math.floor));
      assert.deepEqual(
        nbt.From,
        min.map((v, j) => v - origin[j])
      );
      assert.deepEqual(
        nbt.To,
        max.map((v, j) => v - origin[j])
      );
    }
    const reopened = new EditHistory(bp);
    await fill(reopened, state('minecraft:stone'), [-1, -2, -3]);
    const moved = roundTrip(reopened, version);
    assert.deepEqual(plain(moved.root!).entities[0].pos, [3.5, 3, 6]);
    assert.deepEqual(moved.glue![0].min, [2, 3, 5]);
  }
});

test('negative expansion joins and splits tanks, carries glue, and restores the redo cursor', async () => {
  const h = new EditHistory(empty());
  await fill(h, tank, [-2, -1, 0], [2, 3, 2]);
  const box = { min: zero, size: [2, 3, 2] as Vec };
  await run(h, h.glue(box, false));
  await run(h, remove(h, [0, 1, 0], [2, 1, 2]));
  const w = new Neighborhood(h.current());
  assert.equal(sameMultiblock(w, w.blockAt(zero)!, w.blockAt([0, 2, 0])), false);
  assert.equal(w.at([1, 0, 0]).properties.top, 'true');
  await run(h, 2);
  const copy = EditHistory.restore(structuredClone(h.snapshot()));
  assert.equal(copy.index, 2);
  for (const v of [3465, 3955]) {
    const bp = roundTrip(copy, v),
      world = new Neighborhood(bp),
      root = world.blockAt(zero)!;
    assert.equal(bp.dataVersion, v);
    assert.deepEqual(bp.glue?.[0].max, [2, 3, 2]);
    assert.equal(plain(root.nbt).Height, 3);
    assert.equal(plain(root.nbt).Size, 2);
    assert.equal(world.at([1, 2, 1]).properties.shape, 'window_se');
    for (const b of bp.blocks) assert.equal(multiblockRoot(world, b), root);
    assert.equal(ArrayBuffer.isView(plain(world.blockAt([1, 2, 1])!.nbt).Controller), v === 3955);
  }
  await run(copy, 3);
  assert.equal(copy.current().blocks.length, 8);
  await run(copy, copy.glue(box, true));
  assert.equal(roundTrip(copy).entities, 0);
  await run(copy, 0);
  assert.deepEqual(copy.current().size, [1, 1, 1]);
  assert.equal(copy.current().entities, 0);
});
test('storage dimensions, 3-wide windows and exported addon limits', async () => {
  for (const axis of ['x', 'z']) {
    const h = new EditHistory(empty());
    await fill(h, state('create:item_vault', { axis }), zero, axis === 'x' ? [6, 3, 3] : [3, 3, 6]);
    const bp = roundTrip(h),
      w = new Neighborhood(bp);
    assert.equal(plain(w.blockAt(zero)!.nbt).Length, 6);
    assert.equal(w.at(zero).properties.large, 'true');
    assert.ok(bp.blocks.every((b) => multiblockRoot(w, b) === w.blockAt(zero)));
  }
  const h = new EditHistory(empty());
  await fill(h, tank, zero, [3, 2, 3]);
  assert.equal(
    h.current().blocks.filter((b) => h.current().palette[b.state].properties.shape === 'window').length,
    8
  );
  const fermenter = state('createdieselgenerators:bulk_fermenter');
  const a = new EditHistory(empty());
  await fill(a, fermenter, zero, [2, 3, 2]);
  assert.equal(a.current().blocks[0].nbt, undefined);
  const b = new EditHistory(empty());
  b.profiles = { [fermenter.name]: { y: [1, 2, 3] } };
  await fill(b, fermenter, zero, [2, 3, 2]);
  assert.equal(plain(b.current().blocks[0].nbt).Height, 2);
});
test('pipe elbows, tee, straight and attachment detachment share undo step', async () => {
  const h = new EditHistory(empty()),
    pipe = state('create:fluid_pipe');
  const faces = () => pipeFaces(new Neighborhood(h.current()).at([1, 0, 1]))?.sort();
  await fill(h, pipe, [0, 0, 1], [2, 1, 1]);
  await fill(h, pipe, [1, 0, 2]);
  assert.deepEqual(faces(), ['south', 'west']);
  await fill(h, pipe, [2, 0, 1]);
  assert.deepEqual(faces(), ['east', 'south', 'west']);
  await run(h, remove(h, [1, 0, 2]));
  assert.deepEqual(faces(), ['east', 'west']);
  await fill(h, state('minecraft:stone'), [5, 0, 0]);
  await fill(h, state('minecraft:stone_button', { face: 'wall', facing: 'east' }), [6, 0, 0]);
  const step = remove(h, [5, 0, 0]);
  assert.equal(step.changes.length, 2);
  await run(h, step);
  assert.ok(!new Neighborhood(h.current()).blockAt([6, 0, 0]));
  await run(h, h.index - 1);
  assert.ok(new Neighborhood(h.current()).blockAt([6, 0, 0]));
});
test('belts: endpoints, overlap protection, transformations, no half-overwrites', async () => {
  for (const end of [
    [0, 3, 0],
    [3, 3, 0],
    [0, 0, 3],
  ] as Vec[]) {
    const h = new EditHistory(empty());
    await run(
      h,
      h.planCells(
        'belt',
        beltCells(h.current(), () => undefined, zero, end, zero)
      )
    );
    const bp = roundTrip(h, 3465),
      w = new Neighborhood(bp);
    assert.equal(beltLine(bp, bp.blocks[1], (p) => w.blockAt(p)).length, 4);
    assert.equal(kineticNetworks(bp).groups.length, 1);
    assert.throws(() => remove(h, end), /传送带/);
    assert.throws(() => copyArea(bp, { min: zero, size: [1, 1, 1] }), /传送带/);
    const copy = transform(copyArea(bp, { min: zero, size: bp.size }), 1, 'z');
    const cells = pasteCells(copy, [8, 0, 0], 0, 2, zero);
    await run(h, h.planCells('paste', cells));
    const out = roundTrip(h, 3465),
      map = new Neighborhood(out);
    // Adjacent shafts can share a drivetrain even while their belts are distinct.
    const heads = out.blocks.filter((b) => out.palette[b.state].properties.part === 'start');
    assert.equal(heads.length, 3);
    for (const head of heads) assert.equal(beltLine(out, head, (p) => map.blockAt(p)).length, 4);
    assert.throws(() => h.planCells('paste', cells), /已有方块/);
    await run(h, remove(h, zero, bp.size));
    assert.equal(h.current().blocks.length, 8);
  }
  assert.throws(() => beltCells(empty(), () => undefined, zero, [2, 3, 0], zero), /45/);
  const bp = empty();
  bp.palette.push(state('create:shaft', { axis: 'y' }));
  bp.blocks.push({ pos: zero, state: 0 });
  const path = beltCells(bp, (p) => new Neighborhood(bp).blockAt(p), zero, [2, 0, 0], zero);
  assert.equal(path[0].state.properties.slope, 'sideways');
});
test('turns, mirrors and attachment orientation', () => {
  const b = transform(
    {
      size: [3, 1, 2],
      glue: [],
      skipped: 0,
      cells: [
        {
          pos: [0, 0, 0],
          state: state('fixture:test', {
            facing: 'east',
            north: 'true',
            axis: 'z',
            hinge: 'right',
            rotation: '4',
          }),
        },
      ],
    },
    1,
    'x'
  );
  assert.deepEqual(b.size, [2, 1, 3]);
  assert.deepEqual(b.cells[0].pos, [1, 0, 2]);
  assert.deepEqual(b.cells[0].state.properties, {
    facing: 'north',
    east: 'true',
    axis: 'x',
    hinge: 'left',
    rotation: '0',
  });
});
test('all typed fields, opaque entities and configuration survive export without changing the original', async () => {
  const custom = compound('mod:箱子\u0000🛠', {
    bytes: { type: 7, value: new Int8Array([-2, 1]) },
    long: { type: 4, value: 9123456789012345678n },
    short: { type: 2, value: -122 },
    float: { type: 5, value: 3.5 },
    array: { type: 12, value: new BigInt64Array([-7n, 91n]) },
    pos: { type: 11, value: new Int32Array([0, -10, 3]) },
  });
  assert.deepEqual(plain(readNBT(encodeNBT(custom)).root), plain(custom));
  const vec = (type: number): Tag => ({
    type: 9,
    listType: type,
    value: [0, 0, 0].map((value) => ({ type, value })),
  });
  const base = empty();
  base.root = {
    type: 10,
    value: {
      other: int(17),
      entities: {
        type: 9,
        listType: 10,
        value: [{ type: 10, value: { pos: vec(6), blockPos: vec(3), nbt: custom } }],
      },
    },
  };
  base.entities = 1;
  base.blocks = [{ pos: zero, state: 0, nbt: custom }];
  base.palette = [state('mod:block')];
  const h = new EditHistory(base);
  await fill(h, tank, [-1, -3, -1]);
  const out = roundTrip(h);
  assert.deepEqual(plain(out.blocks[0].nbt), plain(custom));
  assert.equal(plain(out.root).other, 17);
  assert.deepEqual(plain(out.root).entities[0].blockPos, [1, 3, 1]);
  assert.deepEqual(plain(base.root).entities[0].pos, zero);
});
test('network inputs survive translation and local rebuild matches a full split and rejoin', async () => {
  const h = new EditHistory(empty()),
    shaft = state('create:shaft', { axis: 'x' });
  for (let i = 0; i < 5; i++) await fill(h, shaft, [0, 0, i * 3], [8, 1, 1]);
  const a = new NetworkAnalysis();
  let bp = h.current();
  a.ensureNetworks(bp);
  a.simulation = { source: bp.blocks[0], rpm: 32, face: 'west' };
  for (const step of [remove(h, [4, 0, 0]), 5, fillStep()]) {
    const restore = a.captureInputs(bp),
      previous = h.frame.shift;
    await run(h, step);
    bp = h.current();
    const world = new Neighborhood(bp);
    a.reset();
    restore(bp, (p) => world.blockAt(p), h.frame.shift.map((v, i) => v - previous[i]) as Vec);
    a.ensureNetworks(bp);
    assert.deepEqual(a.simulation?.source.pos, h.frame.shift);
    const sig = (data: ReturnType<typeof kineticNetworks>) =>
      data.groups.map((g) => g.nodes.map((n) => [n.block.pos, n.neighbors.map((m) => m.block.pos)]));
    assert.deepEqual(sig(a.data!), sig(kineticNetworks(bp)));
  }
  function fillStep() {
    return h.plan({
      title: 'expand',
      operation: 'fill',
      material: state('minecraft:stone'),
      box: { min: [-1, 0, 0], size: [1, 1, 1] },
    });
  }
});
test('spectator exit is blocked inside a solid', () => {
  const walker = new Walker((x, y, z) => (x === 0 && y === 0 && z === 0 ? [[0, 0, 0, 1, 1, 1]] : []));
  walker.feet.set(0.5, 0, 0.5);
  assert.ok(walker.insideSolid());
  walker.feet.y = 1;
  assert.ok(!walker.insideSolid());
});

test('changing the window updates the whole tank and does not hide real inventory warnings', async () => {
  const h = new EditHistory(empty());
  await fill(h, tank, zero, [2, 2, 2]);
  await fill(h, state(tank.name, { shape: 'plain' }), [1, 0, 1]);
  const bp = roundTrip(h);
  assert.ok(bp.blocks.every((b) => bp.palette[b.state].properties.shape === 'plain'));
  assert.equal(remove(h, zero).lost, 0);
  bp.blocks[0].nbt = compound(tank.name, { FluidName: { type: 8, value: 'minecraft:water' } });
  assert.equal(remove(new EditHistory(bp), zero).lost, 1);
});
test('discarding an imported glue box keeps other entities, undo puts it back once', async () => {
  const h = new EditHistory(empty());
  await fill(h, tank, zero, [2, 2, 2]);
  const box = { min: zero, size: [1, 1, 1] as Vec };
  await run(h, h.glue(box, false));
  await run(h, h.glue({ min: [1, 0, 0], size: [1, 1, 1] }, false));
  const reopened = new EditHistory(roundTrip(h));
  await run(reopened, reopened.glue(box, true));
  const bp = roundTrip(reopened);
  assert.equal(bp.entities, 1);
  assert.deepEqual(bp.glue?.[0].min, [1, 0, 0]);
  await run(reopened, 0);
  assert.equal(roundTrip(reopened).entities, 2);
});

const beltAt = (h: EditHistory, a: Vec, b: Vec) => {
  const bp = h.current(),
    w = new Neighborhood(bp);
  return h.planCells(
    '皮带',
    beltCells(bp, (p) => w.blockAt(p), a, b, h.frame.shift),
    true
  );
};
const resizeAt = (h: EditHistory, end: Vec, shorten: boolean) => {
  const bp = h.current(),
    w = new Neighborhood(bp);
  return h.planCells(
    '长度',
    resizeBelt(bp, (p) => w.blockAt(p), w.blockAt(end)!, shorten, h.frame.shift),
    true
  );
};
const basin = state('create:basin', { facing: 'down' });
const tunnel = state('create:brass_tunnel', { axis: 'z' });
const stone = state('minecraft:stone');
test('machine placement uses the top face and reserves the work plane', () => {
  for (const base of [
    basin,
    state('create:depot'),
    state('create:weighted_ejector'),
    state('create:belt', { slope: 'horizontal' }),
  ])
    for (const name of ['mechanical_mixer', 'mechanical_press', 'spout', 'deployer']) {
      const item = 'create:' + name;
      assert.deepEqual(placementSite(item, zero, 3, base), {
        pos: [0, 2, 0],
        face: name === 'deployer' ? 2 : 3,
        gap: [0, 1, 0],
      });
      assert.equal(placementSite(item, zero, 0, base).gap, undefined);
      assert.equal(placementSite(item, zero, 3, stone).gap, undefined);
    }
  assert.equal(
    placementSite('create:mechanical_mixer', zero, 3, state('create:belt', { slope: 'upward' })).gap,
    undefined
  );
});
test('basin outlets are resolved after the edit, in either order, and follow blockers, undo and export', async () => {
  for (const first of [false, true]) {
    const h = new EditHistory(empty());
    const pos: Vec = [0, 1, 0];
    const facing = () => new Neighborhood(h.current()).at(pos).properties.facing;
    if (first) await fill(h, basin, pos);
    await run(h, beltAt(h, [1, 0, 0], [3, 0, 0]));
    if (!first) await fill(h, basin, pos);
    assert.equal(facing(), 'east');
    await fill(h, stone, [1, 1, 0]);
    assert.equal(facing(), 'down');
    await run(h, remove(h, [1, 1, 0]));
    assert.equal(facing(), 'east');
    await run(h, 3);
    assert.equal(facing(), 'down');
    await run(h, 4);
    for (const v of [3465, 3955])
      assert.equal(new Neighborhood(roundTrip(h, v)).at(pos).properties.facing, 'east');
    await run(h, remove(h, [1, 0, 0], [3, 1, 1]));
    assert.equal(facing(), 'down');
  }
});
test('tunnels require horizontal belts, obtain axis and casing, and drop with support in one undo', async () => {
  const h = new EditHistory(empty()),
    pos: Vec = [1, 1, 0];
  await assert.rejects(async () => fill(h, tunnel, pos), /水平传送带/);
  await run(h, beltAt(h, zero, [2, 2, 0]));
  await assert.rejects(async () => fill(h, tunnel, [1, 2, 0]), /水平传送带/);
  await run(h, 0);
  await run(h, beltAt(h, zero, [3, 0, 0]));
  await fill(h, tunnel, pos);
  const w = new Neighborhood(h.current());
  assert.equal(w.at(pos).properties.axis, 'x');
  assert.equal(w.at([1, 0, 0]).properties.casing, 'true');
  assert.equal(plain(w.blockAt([1, 0, 0])!.nbt).Casing, 'BRASS');
  await run(h, remove(h, zero, [4, 1, 1]));
  assert.equal(h.current().blocks.length, 0);
  await run(h, 2);
  assert.equal(h.current().blocks.length, 5);
});
test('both ends can be resized, including slopes, after negative expansion and export', async () => {
  for (const dir of [
    [1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
    [1, 1, 0],
  ] as Vec[]) {
    const h = new EditHistory(empty()),
      p = (i: number) => dir.map((n) => n * i) as Vec;
    await run(h, beltAt(h, zero, p(2)));
    await run(h, resizeAt(h, zero, false));
    await run(h, resizeAt(h, p(3), false));
    await run(h, resizeAt(h, zero, true));
    await run(h, resizeAt(h, p(4), true));
    for (const v of [3465, 3955]) {
      const bp = roundTrip(h, v),
        w = new Neighborhood(bp);
      assert.equal(bp.blocks.length, 3);
      for (let i = 0; i < 3; i++) {
        const b = w.blockAt(p(i + 1))!;
        const data = plain(b.nbt);
        assert.equal(data.Index, i);
        assert.equal(data.Length, 3);
        assert.deepEqual(savedPosition(data.Controller), zero);
        assert.equal(beltLine(bp, b, (q) => w.blockAt(q)).length, 3);
      }
    }
    await fill(h, stone, p(4));
    assert.throws(() => resizeAt(h, p(3), false), /占用/);
    await run(h, resizeAt(h, p(3), true));
    assert.throws(() => resizeAt(h, p(2), true), /至少/);
  }
});
test('whole machine and slice copy keep complete glue, rotate ports and batch undo with negative repeats', async () => {
  const h = new EditHistory(empty());
  await run(h, beltAt(h, [1, 0, 0], [3, 0, 0]));
  await fill(h, basin, [0, 1, 0]);
  await fill(h, tunnel, [2, 1, 0]);
  const box = machineBounds(h.current());
  await run(h, h.glue(box, false));
  const bp = h.current();
  const clip = copyArea(bp, box);
  const slice = copyArea(bp, { min: [1, 0, 0], size: [3, 2, 1] });
  assert.equal(slice.skipped, 1);
  assert.equal(slice.glue.length, 0);
  const part = transform(clip, 1, 'x');
  const min = adjacentOrigin(box, part.size, 3);
  assert.deepEqual(min, [-1, 0, 0]);
  await run(h, planPaste(h, part, min, 3, 2, false));
  for (const v of [3465, 3955]) {
    const out = roundTrip(h, v),
      w = new Neighborhood(out);
    assert.equal(out.glue?.length, 3);
    assert.equal(out.blocks.length, 15);
    for (const x of [0, 1]) {
      assert.equal(w.at([x, 1, 3]).properties.facing, 'north');
      assert.equal(w.at([x, 1, 1]).properties.axis, 'z');
      assert.equal(beltLine(out, w.blockAt([x, 0, 1])!, (q) => w.blockAt(q)).length, 3);
      assert.ok(
        out.glue?.some((g) => g.min.join() === [x, 0, 0].join() && g.max.join() === [x + 1, 2, 4].join())
      );
    }
  }
  await run(h, 4);
  assert.deepEqual(
    roundTrip(h).glue?.map((g) => g.min),
    [zero]
  );
  assert.equal(h.current().blocks.length, 5);
  await run(h, 5);
  assert.equal(roundTrip(h).glue?.length, 3);
});

test('tunnel side ports, flaps, windows and neighboring belt funnel forms resolve together', async () => {
  const h = new EditHistory(empty());
  const w = () => new Neighborhood(h.current());
  const center: Vec = [2, 1, 1];
  await run(h, beltAt(h, [0, 0, 1], [4, 0, 1]));
  await fill(h, tunnel, [1, 1, 1], [3, 1, 1]);
  assert.equal(w().at(center).properties.shape, 'window');
  assert.deepEqual(plain(w().blockAt(center)!.nbt).Flaps, []);
  await fill(h, state('create:depot'), [2, 0, 2]);
  assert.equal(w().at(center).properties.shape, 't_left');
  assert.deepEqual(plain(w().blockAt(center)!.nbt).Flaps, [3]);
  await fill(h, state('create:mechanical_saw', { facing: 'up' }), [2, 0, 0]);
  assert.equal(w().at(center).properties.shape, 'cross');
  assert.deepEqual(plain(w().blockAt(center)!.nbt).Sides.sort(), [2, 3, 4, 5]);
  await run(h, remove(h, [2, 0, 0]));
  assert.equal(w().at(center).properties.shape, 't_left');
  await run(h, remove(h, [3, 1, 1]));
  assert.deepEqual(plain(w().blockAt(center)!.nbt).Flaps.sort(), [3, 5]);
  for (const type of ['andesite', 'brass']) {
    const pos: Vec = [0, 1, 1],
      id = 'create:' + type;
    await fill(h, state(id + '_funnel', { facing: 'south', extracting: 'true' }), pos);
    assert.equal(w().at(pos).name, id + '_belt_funnel');
    assert.equal(w().at(pos).properties.shape, 'pushing');
    const saved = h.index;
    await run(h, remove(h, [0, 0, 1], [5, 1, 1]));
    assert.equal(w().at(pos).name, id + '_funnel');
    assert.equal(w().at(pos).properties.extracting, 'true');
    await run(h, saved);
    await fill(h, state(id + '_funnel', { facing: 'east' }), pos);
    assert.equal(w().at(pos).properties.shape, 'retracted');
  }
});
test('an engine and a perpendicular shaft pair, unpair and undo, regardless of placement order', async () => {
  for (const engineFirst of [true, false]) {
    const h = new EditHistory(empty());
    const engine = state('create:steam_engine', { face: 'wall', facing: 'east' });
    const shaft = state('create:shaft', { axis: 'z' });
    const at = () => new Neighborhood(h.current());
    await assert.rejects(async () => fill(h, engine, [1, 0, 0]), /储罐/);
    await fill(h, tank, zero);
    if (engineFirst) await fill(h, engine, [1, 0, 0]);
    await fill(h, shaft, [3, 0, 0]);
    if (!engineFirst) await fill(h, engine, [1, 0, 0]);
    assert.equal(at().at([3, 0, 0]).name, 'create:powered_shaft');
    await run(h, remove(h, zero));
    assert.equal(at().at([3, 0, 0]).name, 'create:shaft');
    assert.equal(at().blockAt([1, 0, 0]), undefined);
    await run(h, 3);
    assert.equal(at().at([3, 0, 0]).name, 'create:powered_shaft');
  }
});
test('reject known conflicts at placement and validate complete pasted assemblies in staged order', async () => {
  const h = new EditHistory(empty());
  const conflicts: [State, State, Vec][] = [
    [state('create:mechanical_mixer'), basin, [0, 1, 0]],
    [state('create:mechanical_press'), basin, [0, 1, 0]],
    [state('create:encased_fan', { facing: 'west' }), state('create:nozzle', { facing: 'east' }), [-1, 0, 0]],
    [
      state('create:water_wheel', { facing: 'east' }),
      state('create:water_wheel', { facing: 'east' }),
      [0, 1, 0],
    ],
    [
      state('create:large_cogwheel', { axis: 'y' }),
      state('create:brass_encased_cogwheel', { axis: 'y' }),
      [0, 0, 1],
    ],
    [state('create:crushing_wheel', { axis: 'y' }), state('create:crushing_wheel', { axis: 'y' }), [0, 0, 1]],
    [
      state('create:gantry_shaft', { facing: 'east' }),
      state('create:gantry_carriage', { facing: 'east' }),
      [-1, 0, 0],
    ],
    [state('minecraft:stone_slab', { type: 'bottom' }), state('minecraft:redstone_wire'), [0, -1, 0]],
  ];
  for (const [first, second, pos] of conflicts) {
    assert.throws(() =>
      h.planCells('failed', [
        { state: first, pos },
        { state: second, pos: zero },
      ])
    );
    assert.equal(h.current().blocks.length, 0);
  }
  await run(
    h,
    h.planCells('valid', [
      { state: state('create:nozzle', { facing: 'east' }), pos: [1, 0, 0] },
      { state: state('create:encased_fan', { facing: 'east' }), pos: zero },
    ])
  );
  assert.equal(h.current().blocks.length, 2);
  await run(h, remove(h, zero));
  assert.equal(h.current().blocks.length, 0);
  await fill(h, state('addon:unknown'), zero);
  assert.equal(h.current().blocks.length, 1);
});
test('paired wheels create one gap per slice and leave no stale controller after removal', async () => {
  const h = new EditHistory(empty());
  const wheel = state('create:crushing_wheel', { axis: 'z' });
  await fill(h, wheel, zero);
  await fill(h, wheel, [2, 0, 0]);
  const gap = (z: number) => new Neighborhood(h.current()).at([1, 0, z]).name;
  assert.equal(gap(0), 'create:crushing_wheel_controller');
  const bp = h.current(),
    clip = copyArea(bp, machineBounds(bp));
  await run(h, planPaste(h, clip, [0, 0, 1], 2, 1, false));
  assert.equal(gap(1), gap(0));
  assert.equal(h.current().blocks.length, 6);
  await run(h, 2);
  assert.equal(h.current().blocks.length, 3);
  await run(h, remove(h, zero));
  assert.equal(h.current().blocks.length, 1);
  await run(h, 2);
  assert.equal(gap(0), 'create:crushing_wheel_controller');
});
test('rotation keeps transverse shafts aligned and copies NBT in the stable coordinate frame', () => {
  const clip = {
    size: [1, 1, 1] as Vec,
    skipped: 0,
    glue: [],
    cells: [
      {
        pos: zero,
        state: state('create:mechanical_saw', { facing: 'up', axis_along_first: 'true' }),
        nbt: compound('create:mechanical_saw', { x: int(0), y: int(0), z: int(0) }),
      },
    ],
  };
  const rotated = transform(clip, 1, 'x');
  assert.equal(rotated.cells[0].state.properties.axis_along_first, 'false');
  assert.equal(transform(rotated, 3, 'none').cells[0].state.properties.axis_along_first, 'true');
  const data = plain(pasteCells(rotated, zero, 0, 1, [3, 5, 7])[0].nbt);
  assert.deepEqual([data.x, data.y, data.z], [-3, -5, -7]);
});
test('a chain of hanging Create ladders follows its support in a single undoable step', async () => {
  const h = new EditHistory(empty());
  await fill(h, state('minecraft:stone'), [0, 2, 0]);
  await fill(h, state('create:andesite_ladder', { facing: 'east' }), [1, 0, 0], [1, 3, 1]);
  await run(h, remove(h, [0, 2, 0]));
  assert.equal(h.current().blocks.length, 0);
  await run(h, 2);
  assert.equal(h.current().blocks.length, 4);
});
test('a gap keeps each pasted tank and glue independent on all six sides', async () => {
  for (let direction = 0; direction < 6; direction++) {
    const h = new EditHistory(empty());
    await fill(h, tank, zero, [1, 2, 1]);
    const box = machineBounds(h.current());
    await run(h, h.glue(box, false));
    const clip = copyArea(h.current(), box);
    const start = adjacentOrigin(box, clip.size, direction, 1);
    const a = direction % 3,
      step = box.size[a] + 1;
    assert.equal(start[a], direction < 3 ? step : -step);
    assert.throws(() => planPaste(h, clip, start, direction, 2, false, -1), /间隔/);
    await run(h, planPaste(h, clip, start, direction, 2, false, 1));
    const out = roundTrip(h);
    assert.equal(out.blocks.length, 6);
    assert.deepEqual(
      out.glue?.map((g) => g.min[a]).sort((x, y) => x - y),
      [0, step, 2 * step]
    );
    assert.ok(out.blocks.every((b) => b.pos[a] % step < box.size[a]));
    await run(h, 2);
    assert.equal(roundTrip(h).blocks.length, 2);
  }
});

test('placement mates a single output to exposed shaft ports and keeps the placement cell', () => {
  for (const [i, dir] of faces.entries()) {
    const support = state('create:shaft', { axis: 'xyz'[i >> 1] });
    const site = placementSite('create:creative_motor', zero, i, support);
    assert.equal(site.face, i ^ 1);
    assert.equal(site.pos[i >> 1], i % 2 ? 1 : -1);
    const bp = empty();
    bp.palette = [support, state('create:creative_motor', { facing: faces[site.face] })];
    bp.size = [3, 3, 3];
    bp.blocks = [
      { pos: [1, 1, 1], state: 0 },
      { pos: site.pos.map((n) => n + 1) as Vec, state: 1 },
    ];
    assert.equal(kineticNetworks(bp).groups[0].nodes.length, 2, dir);
    assert.equal(placementSite('create:encased_fan', zero, i, support).face, i);
  }
  const motor = 'create:creative_motor';
  assert.equal(placementSite(motor, zero, 0, state('create:mechanical_press', { facing: 'east' })).face, 1);
  for (const part of ['start', 'middle', 'end', 'pulley']) {
    const belt = state('create:belt', { part, facing: 'north', slope: 'horizontal' });
    assert.equal(placementSite(motor, zero, 1, belt).face, part === 'middle' ? 1 : 0);
    assert.equal(placementSite(motor, zero, 3, belt).face, 3);
  }
  assert.equal(placementSite(motor, zero, 2).face, 2);
  assert.equal(
    placementSite('create:cogwheel', zero, 4, state('create:cogwheel', { axis: 'x' })).face >> 1,
    0
  );
  assert.equal(orientationText(state('minecraft:oak_stairs', { facing: 'south' })), '朝南');
});
test('stack outside aligns transverse axes with the slice, bounding all copies and gaps', () => {
  const box = { min: [8, 3, 4] as Vec, size: [2, 4, 5] as Vec },
    bounds = { min: [1, 0, 0] as Vec, size: [17, 10, 20] as Vec };
  for (let i = 0; i < 6; i++) {
    const axis = i % 3,
      ref = stackAnchor(box, bounds, i),
      first = adjacentOrigin(ref, box.size, i, 1);
    const area = pasteBounds(first, box.size, i, 3, 1);
    assert.equal(area.size[axis], box.size[axis] * 3 + 2);
    assert.equal(
      area.min[axis],
      i < 3 ? bounds.min[axis] + bounds.size[axis] + 1 : bounds.min[axis] - area.size[axis] - 1
    );
    for (const j of [0, 1, 2]) if (j !== axis) assert.equal(area.min[j], box.min[j]);
  }
});
test('an in-place press follows the belt route without adding material transfer', () => {
  const bp = empty();
  bp.size = [1, 3, 3];
  bp.palette = ['start', 'middle', 'end'].map((part) =>
    state('create:belt', { part, slope: 'horizontal', facing: 'south' })
  );
  bp.palette.push(state('create:mechanical_press', { facing: 'east' }));
  bp.blocks = [0, 1, 2].map((i) => ({ pos: [0, 0, i] as Vec, state: i }));
  const count = transportRoutes(bp).groups.flat().length;
  const press = { pos: [0, 2, 1] as Vec, state: 3 },
    middle = bp.blocks[1];
  const g = transportRoutes({ ...bp, blocks: [...bp.blocks, press] });
  assert.equal(g.groups.flat().length, count);
  assert.ok(localTransportRoute(g, press).members.has(middle));
  assert.ok(localTransportRoute(g, middle).members.has(press));
  const wrong = transportRoutes({
    ...bp,
    blocks: [...bp.blocks, press],
    palette: [...bp.palette.slice(0, 3), state('create:mechanical_mixer')],
  });
  assert.ok(!wrong.byBlock.has(press));
});
