import { stateOptions, turn } from '../src/edit/state-options.ts';
import { markPreviewFaces, previewSamples } from '../src/edit/preview-faces.ts';
import { faceGeometry } from '../src/geometry.ts';
import { sides } from '../src/neighborhood.ts';
import type { Surface } from '../src/model-parts.ts';
import { readCatalog, applyCatalogNames } from '../src/session/catalog-manifest.ts';
import { profileFor, wheelSteps } from '../src/edit/region.ts';
import { blueprintItems } from '../src/session/blueprint-session.ts';
import { modelOptions, previewState, connectedPreview, pastePreview } from '../src/edit/preview-models.ts';
import { pipeParts, openPipe } from '../src/pipe-parts.ts';
import { storagePreview } from '../src/edit/storage-preview.ts';
import { sameMultiblock } from '../src/multiblocks.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Ray, Vector3 } from 'three';
import type { Blueprint } from '../src/blueprint.ts';
import { blockOptions } from '../src/edit/block-catalog.ts';
import {
  adjust,
  axes,
  normalize,
  occupied,
  regionContents,
  shapeFor,
  volume,
  type Region,
} from '../src/edit/region.ts';
import { faceAt } from '../src/edit/region-overlay.ts';

test('paste preview keeps transformed orientation and excludes adjacent repairs outside the selection', () => {
  const state = { name: 'minecraft:observer', properties: { facing: 'west' } };
  const changes = [-3, -2, -1].map((x) => {
    const pos: [number, number, number] = [x, 0, 0];
    return { pos, after: { pos, state } };
  });
  const step: import('../src/edit/history.ts').Step = {
    title: '镜像',
    size: [5, 1, 1],
    shift: [3, 0, 0],
    changes,
    configured: 0,
    lost: 0,
    touched: new Set(),
  };
  const { world, groups } = pastePreview(step, [-3, 0, 0], [2, 1, 1], 512);
  assert.equal(groups.flat().length, 2);
  assert.equal(world.at([0, 0, 0])?.properties.facing, 'west');
  assert.equal(world.blockAt([2, 0, 0]), undefined);
  assert.equal(pastePreview(step, [-3, 0, 0], [2, 1, 1], 1).groups.flat().length, 1);
  assert.deepEqual(changes[0].pos, [-3, 0, 0]);
});

test('catalog uses the inventory form without loading any recipes', () => {
  const names = { 'block.create.brass_funnel': '黄铜漏斗' };
  const paths = [
    'brass_belt_funnel',
    'brass_funnel',
    'andesite_funnel',
    'andesite_belt_funnel',
    'crushing_wheel_controller',
    'fluid_pipe',
    'encased_fluid_pipe',
    'glass_fluid_pipe',
    'belt',
    'creative_motor',
    'no_item',
  ].map((x) => 'assets/create/blockstates/' + x + '.json');
  paths.push(
    'assets/test/blockstates/misc/storage.json',
    'assets/test/models/item/only.json',
    'assets/minecraft/blockstates/air.json',
    'assets/minecraft/blockstates/redstone_wire.json'
  );
  const choices = blockOptions(paths, (id) => id !== 'create:no_item', names);
  assert.deepEqual(
    choices.map((x) => x.key),
    [
      'minecraft:redstone',
      'create:andesite_funnel',
      'create:belt_connector',
      'create:brass_funnel',
      'create:creative_motor',
      'create:fluid_pipe',
      'test:misc/storage',
    ]
  );
  assert.deepEqual(
    choices,
    blockOptions([...paths].reverse(), (id) => id !== 'create:no_item', names)
  );
  assert.equal(choices.find((x) => x.name === '黄铜漏斗')?.blockId, 'create:brass_funnel');
  assert.equal(choices.find((x) => x.key === 'create:belt_connector')?.blockId, 'create:belt');
});
const box: Region = { min: [-3, 0, 8], size: [2, 3, 4] };
test('ray picking and wheel direction work from all six sides', () => {
  for (const axis of axes)
    for (const side of [-1, 1] as const) {
      const center = new Vector3(-2, 1.5, 10),
        dir = new Vector3().setComponent(axis, -side);
      const ray = new Ray(center.addScaledVector(dir, -12), dir);
      const face = faceAt(ray, box)!;
      assert.deepEqual(face, { axis, side });
      const moved = adjust(box, 'move', face, 4);
      assert.equal(moved.min[axis], box.min[axis] + side * 4);
      assert.deepEqual(moved.size, box.size);
      const expanded = adjust(box, 'resize', face, 1);
      assert.equal(expanded.size[axis], box.size[axis] + 1);
      assert.equal(expanded.min[axis], box.min[axis] - (side === -1 ? 1 : 0));
      assert.deepEqual(adjust(expanded, 'resize', face, -1), box);
      assert.equal(adjust(box, 'resize', face, -20).size[axis], 1);
    }
  assert.deepEqual(box, { min: [-3, 0, 8], size: [2, 3, 4] });
  assert.equal(faceAt(new Ray(new Vector3(), new Vector3(0, 1, 0)), box), undefined);
});
test('storage constraints couple only the cross section and preserve the opposite face', () => {
  const tank = normalize(box, shapeFor('create:fluid_tank'), 2);
  assert.deepEqual(tank.size, [3, 3, 3]);
  assert.deepEqual(adjust(tank, 'resize', { axis: 0, side: -1 }, -1, 'tank'), {
    min: [-2, 0, 8],
    size: [2, 3, 2],
  });
  const vault = normalize({ min: [0, 0, 0], size: [14, 2, 3] }, shapeFor('create:item_vault'));
  assert.deepEqual(vault.size, [6, 2, 2]);
  assert.deepEqual(normalize(box, 'vaultZ', 1).size, [3, 3, 4]);
  assert.deepEqual(normalize(box, 'free'), box);
});
test('occupied includes unknown blocks, excludes air and the outer boundary, caps samples only', () => {
  const bp: Blueprint = {
    name: 'bounds',
    entities: 0,
    warnings: [],
    size: [10, 10, 10],
    palette: ['minecraft:air', 'addon:unknown'].map((name) => ({ name, properties: {} })),
    blocks: [
      { state: 0, pos: [0, 1, 1] },
      { state: 1, pos: [1, 1, 1] },
      { state: 1, pos: [2, 1, 1] },
      { state: 1, pos: [3, 1, 1] },
    ],
  };
  const region: Region = { min: [-1, 0, 0], size: [4, 2, 2] };
  assert.deepEqual(occupied(bp, region, 1), { count: 2, positions: [[1, 1, 1]] });
  assert.equal(volume(region), 16);
  assert.equal(occupied(bp, { min: [0, 0, 0], size: [4096, 4096, 4096] }).count, 3);
});
test('替换列表按选区内方块 ID 计数，排除空气与框外方块，同一方块的各个朝向合并', () => {
  const bp: Blueprint = {
    name: 'counts',
    entities: 0,
    warnings: [],
    size: [4, 1, 1],
    palette: [
      { name: 'create:shaft', properties: { axis: 'z' } },
      { name: 'create:shaft', properties: { axis: 'x' } },
      { name: 'minecraft:cave_air', properties: {} },
      { name: 'minecraft:stone', properties: {} },
    ],
    blocks: [0, 1, 2, 3].map((state) => ({ pos: [state, 0, 0], state })),
  };
  const box: Region = { min: [-2, 0, 0], size: [5, 1, 1] };
  const { types, count } = regionContents(bp, box);
  assert.equal(count, occupied(bp, box, 0).count);
  assert.deepEqual(
    [...types].map(([id, value]) => [id, value.count]),
    [['create:shaft', 2]]
  );
  assert.equal(regionContents(bp, { min: [2, 0, 0], size: [1, 1, 1] }).types.size, 0);
});
test('tank windows follow the footprint without splitting the storage group', () => {
  for (const id of ['create:fluid_tank', 'create:creative_fluid_tank']) {
    for (const [width, expected] of [
      [1, ['window']],
      [2, ['window_nw', 'window_ne', 'window_sw', 'window_se']],
      [3, ['plain', 'window', 'plain', 'window', 'plain', 'window', 'plain', 'window', 'plain']],
    ] as const) {
      for (const model of ['window', 'plain']) {
        const state = previewState(id, { model, properties: {} });
        const { world } = storagePreview(state, [width, 3, width])!;
        const { blocks } = world.blueprint;
        assert.ok(blocks.every((b) => sameMultiblock(world, blocks[0], b)));
        for (let y = 0; y < 3; y++) {
          const layer = blocks.filter((b) => b.pos[1] === y).map((b) => world.at(b.pos).properties);
          assert.deepEqual(
            layer.map((p) => p.shape),
            model === 'window' ? expected : expected.map(() => 'plain')
          );
          assert.ok(layer.every((p) => p.bottom === String(y === 0) && p.top === String(y === 2)));
        }
      }
    }
  }
});
test('appearance options respect installed models and selected casing', () => {
  assert.equal(
    modelOptions('addon:fluid_tank', () => false),
    undefined
  );
  const id = 'create:brass_encased_shaft';
  const family = modelOptions(id, (name) => !name.includes('andesite'))!;
  assert.equal(family.initial, id);
  assert.deepEqual(
    family.options.map((v) => v.value),
    ['create:shaft', id]
  );
  assert.deepEqual(previewState(id, { model: 'create:shaft', properties: { axis: 'z' } }), {
    name: 'create:shaft',
    properties: { axis: 'z' },
  });
});
test('straight preview pipes use the selected axis and distinct end connections', () => {
  for (const axis of ['x', 'y', 'z'] as const) {
    const id = 'create:fluid_pipe';
    for (const { value: model } of modelOptions(id, () => true)!.options) {
      const state = previewState(id, { model, properties: { axis } });
      assert.deepEqual(
        sides.filter((d) => openPipe(state, d)),
        { x: ['west', 'east'], y: ['down', 'up'], z: ['north', 'south'] }[axis]
      );
      const { world, groups } = connectedPreview(
        state,
        [3, 3, 3],
        Array.from({ length: 27 }, (_, i) => [i % 3, Math.floor(i / 3) % 3, Math.floor(i / 9)])
      );
      if (model === 'create:encased_fluid_pipe') {
        assert.equal(groups.length, 27);
        continue;
      }
      assert.equal(groups.length, 3);
      assert.equal(groups.flat().length, 27);
      const rims = groups.map(
        ([b]) => pipeParts(state, b, world).filter((p) => p.model.includes('/rim/')).length
      );
      assert.deepEqual(rims, model === 'create:encased_fluid_pipe' ? [0, 0, 0] : [1, 0, 1]);
    }
  }
});
test('storage preview forms one connected volume without writing to a blueprint', () => {
  for (const [name, axis, size] of [
    ['create:item_vault', 'x', [6, 2, 2]],
    ['create:item_vault', 'z', [3, 3, 9]],
    ['create:fluid_tank', 'y', [3, 32, 3]],
  ] as const) {
    const { world, groups } = storagePreview({ name, properties: { axis } }, [...size])!;
    const { blocks } = world.blueprint;
    assert.equal(groups.flat().length, size[0] * size[1] * size[2]);
    assert.ok(groups.length < blocks.length);
    assert.ok(blocks.every((b) => sameMultiblock(world, blocks[0], b)));
    if (axis === 'y') {
      assert.equal(world.at([0, 0, 0]).properties.bottom, 'true');
      assert.equal(world.at([0, 31, 0]).properties.top, 'true');
      assert.equal(world.at([0, 1, 0]).properties.top, 'false');
    }
  }
  assert.equal(storagePreview({ name: 'create:fluid_tank', properties: {} }, [4096, 4096, 4096]), undefined);
});

test('moving vertically uses world up on both faces; resizing and horizontal motion stay face-relative', () => {
  for (const axis of axes)
    for (const side of [-1, 1] as const)
      for (const delta of [-100, 100]) {
        const f = { axis, side };
        const moved = adjust(box, 'move', f, wheelSteps('move', f, delta));
        assert.equal(moved.min[axis] - box.min[axis], Math.sign(delta) * (axis === 1 ? 1 : -side));
        const resized = adjust(box, 'resize', f, wheelSteps('resize', f, delta));
        assert.equal(resized.size[axis] - box.size[axis], -Math.sign(delta));
      }
});
test('controller profiles honor instance limits and keep raw addon inventories independent', () => {
  const name = 'createdieselgenerators:bulk_fermenter',
    profile = profileFor(name, { [name]: { y: [8, 8, 8] } });
  assert.equal(profileFor(name), undefined);
  const big: Region = { min: [0, 0, 0], size: [9, 200, 8] };
  assert.deepEqual(normalize(big, shapeFor(name, profile), 0, profile).size, [3, 8, 3]);
  const preview = storagePreview({ name, properties: {} }, [2, 8, 2], profile)!;
  assert.equal(preview.world.blueprint.blocks.length, 32);
  assert.ok(
    preview.world.blueprint.blocks.every((b) =>
      sameMultiblock(preview.world, preview.world.blueprint.blocks[0], b)
    )
  );
  assert.deepEqual(normalize(big, shapeFor(name, profile), 0, { y: [4, 5] }).size, [2, 5, 2]);
  assert.deepEqual(
    normalize(big, shapeFor('create_connected:item_silo'), 0, profileFor('create_connected:item_silo')).size,
    [3, 9, 3]
  );
  assert.equal(shapeFor('create:mechanical_crafter'), 'free');
  assert.equal(shapeFor('addon:fluid_tank'), 'free');
  const p = profileFor('addon:storage', { 'addon:storage': { z: [7, 9] } });
  assert.deepEqual(normalize(big, shapeFor('addon:storage', p), 1, p).size, [2, 2, 8]);
});
test('catalog validates references, resolves dynamic names and unifies wall variants in both lists', () => {
  const raw = {
    language: 'zh_cn',
    blockItems: { 'addon:mounted': 'addon:connector' },
    names: { 'addon:connector': '橡木连接器' },
    bindings: null,
    structures: { 'addon:mounted': { y: [4, 8] } },
  };
  const encode = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)),
    defaults = new Map([['addon:mounted', {}]]);
  const meta = readCatalog(encode(raw), defaults);
  assert.throws(() => readCatalog(encode(raw)));
  for (const y of [[], [0], [-1], [4097], [2.3], Array(65).fill(1)])
    assert.throws(() => readCatalog(encode({ ...raw, structures: { 'addon:mounted': { y } } }), defaults));
  const names: Record<string, string> = {
    'block.minecraft.bamboo_planks': '竹板',
    'block.addon.connector': '%1$s%2$s连接器',
  };
  const paths = ['assets/addon/blockstates/mounted.json', 'assets/addon/blockstates/bamboo_connector.json'];
  applyCatalogNames(names, meta);
  assert.equal(names['block.addon.bamboo_connector'], undefined);
  const rows = blockOptions(paths, () => true, names, meta.blockItems);
  assert.equal(rows.find((r) => r.key === 'addon:connector')?.name, '橡木连接器');
  const bp: Blueprint = {
    name: 'example',
    size: [1, 2, 1],
    entities: 0,
    warnings: [],
    palette: ['minecraft:oak_wall_sign', 'addon:mounted'].map((name) => ({ name, properties: {} })),
    blocks: [
      { state: 0, pos: [0, 0, 0] },
      { state: 1, pos: [0, 1, 0] },
    ],
  };
  assert.deepEqual([...blueprintItems(bp)], ['minecraft:oak_sign', 'addon:mounted']);
  assert.deepEqual([...blueprintItems(bp, meta.blockItems)], ['minecraft:oak_sign', 'addon:connector']);
});

test('placement groups follow the inventory key, including addon members and wall signs', () => {
  const paths = ['minecraft:oak_wall_sign', 'minecraft:oak_sign', 'other:box', 'other:fixture'].map(
    (id) => 'assets/' + id.replace(':', '/blockstates/') + '.json'
  );
  const items = blockOptions(paths, () => true, {}, { 'other:fixture': 'other:box' });
  assert.equal(items.length, 2);
  for (const item of items) {
    const family = modelOptions(item.blockId, () => true, item.forms)!;
    assert.equal(family.options.length, 2);
    assert.equal(family.initial, item.key);
    if (item.key === 'minecraft:oak_sign')
      assert.deepEqual(
        family.options.map((opt) => opt.label),
        ['落地', '贴墙']
      );
  }
});
test('rotation is reversible and preserves the mount, including addon multipart conditions', () => {
  const def = {
    variants: {
      'finish=pine,powered=true': { model: 'test:pine' },
      'finish=oak,powered=false': { model: 'test:oak' },
    },
    multipart: [
      { when: { OR: [{ face: 'floor|wall' }, { face: 'ceiling' }], facing: 'north|east|south|west' } },
    ],
  };
  const props = { face: 'ceiling', facing: 'north', finish: 'pine' };
  const fields = stateOptions(def, props);
  assert.deepEqual(
    fields.map((f) => f.key),
    ['finish', 'face', 'facing']
  );
  assert.equal(fields.find((f) => f.key === 'face')!.choices.length, 3);
  const right = turn(fields, props, false)!;
  assert.deepEqual(right, { ...props, facing: 'east' });
  assert.deepEqual(turn(fields, right, true), props);
  assert.equal(turn(fields, props, true)!.facing, 'west');
  const sign = stateOptions({}, { rotation: '0' });
  assert.equal(turn(sign, { rotation: '0' }, true)!.rotation, '15');
  assert.equal(turn(sign, { rotation: '15' }, false)!.rotation, '0');
  assert.equal(turn([], {}, true), undefined);
});
function previewCube(height = 16): Surface[] {
  return sides.map((face) => ({
    geometry: faceGeometry(
      { from: [0, 0, 0], to: [16, height, 16], faces: { [face]: { texture: 'stone' } } },
      face,
      { model: 'stone', y: 90 }
    ),
    texture: 'stone',
    tinted: false,
    cullface: face,
  }));
}
test('repeated cube preview keeps only the outside, including rotated faces and sparse samples', () => {
  const parts = previewCube();
  try {
    markPreviewFaces(parts);
    const positions = Array.from({ length: 27 }, (_, i): [number, number, number] => [
      i % 3,
      Math.floor(i / 3) % 3,
      Math.floor(i / 9),
    ]);
    const visible = previewSamples(positions);
    for (const p of parts) {
      const step = p.hideAgainst!;
      const axis = step.findIndex((x) => x !== 0);
      assert.equal(visible(step).length, 9);
      assert.ok(visible(step).every((pos) => pos[axis] === (step[axis] > 0 ? 2 : 0)));
    }
    const sparse = previewSamples([
      [0, 0, 0],
      [2, 0, 0],
    ]);
    assert.equal(sparse([1, 0, 0]).length, 2);
    assert.equal(visible().length, 27);
  } finally {
    parts.forEach((p) => p.geometry.dispose());
  }
});
test('a half slab and an unpaired face cannot occlude a full boundary', () => {
  const slab = previewCube(8),
    cube = previewCube();
  try {
    markPreviewFaces(slab);
    assert.ok(slab.every((p) => !p.hideAgainst));
    cube[0].cullface = undefined;
    markPreviewFaces(cube);
    assert.equal(cube.filter((p) => p.hideAgainst).length, 4);
  } finally {
    [...slab, ...cube].forEach((p) => p.geometry.dispose());
  }
});
