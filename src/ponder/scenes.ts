import { blankBlueprint } from '../edit/blank.ts';
import { previewState } from '../edit/preview-models.ts';
import type { Block } from '../blueprint.ts';
import { catalog, type Topic } from './catalog.ts';

export const stockLinkSites: readonly [Block['pos'], Block['pos']] = [
  [0, 1, 4],
  [2, 1, 4],
];

// Tiny, self-contained structures. The same palette + NBT goes through the normal
// analysis pipeline, including when resources come from a different instance.
export function example(id: Topic, version: number) {
  const bp = blankBlueprint('思索 · ' + catalog.find((c) => c.id === id)!.name, version);
  function put(
    x: number,
    y: number,
    z: number,
    name: string,
    properties: Record<string, string> = {},
    nbt?: Block['nbt']
  ) {
    const pos: Block['pos'] = [x, y, z];
    pos.forEach((v, i) => (bp.size[i] = Math.max(bp.size[i], v + 1)));
    bp.blocks.push({ pos, state: bp.palette.length, nbt });
    bp.palette.push({ name: name.includes(':') ? name : 'create:' + name, properties });
  }
  const chest = (x: number, y: number, z: number) =>
    put(x, y, z, 'minecraft:chest', { facing: 'south', type: 'single' });
  const press = (x: number) => put(x, 2, 0, 'mechanical_press', { facing: 'south' });
  switch (id) {
    case 'dust':
    case 'diagnostic': {
      const pair = id === 'dust';
      for (const z of pair ? [0, 2] : [1]) {
        for (let x = 0; x <= 5; x++) put(x, 0, z, 'minecraft:stone');
        put(0, 1, z, 'minecraft:light_weighted_pressure_plate', { power: '0' });
        for (let x = 1; x < 5; x++)
          if (x === 3 && z === 2)
            put(x, 1, z, 'minecraft:repeater', {
              facing: 'west',
              delay: '1',
              powered: 'false',
              locked: 'false',
            });
          else
            put(x, 1, z, 'minecraft:redstone_wire', {
              west: 'side',
              east: 'side',
              north: 'none',
              south: 'none',
              power: '0',
            });
        if (pair) put(5, 1, z, 'minecraft:redstone_lamp', { lit: 'false' });
        else {
          put(5, 1, z, 'minecraft:lever', { face: 'floor', facing: 'south', powered: 'false' });
          put(2, 0, 0, 'minecraft:stone');
          bp.palette[bp.blocks.find((b) => b.pos.join() === '2,1,1')!.state].properties.north = 'side';
          put(2, 1, 0, 'minecraft:redstone_lamp', { lit: 'false' });
        }
      }
      break;
    }
    case 'interlock':
      put(
        0,
        0,
        0,
        'creative_motor',
        { facing: 'east' },
        { type: 10, value: { ScrollValue: { type: 3, value: 32 } } }
      );
      put(1, 0, 0, 'shaft', { axis: 'x' });
      put(2, 0, 0, 'clutch', { axis: 'x', powered: 'false' });
      put(2, 1, 0, 'minecraft:lever', { face: 'floor', facing: 'north', powered: 'false' });
      put(3, 0, 0, 'shaft', { axis: 'x' });
      put(4, 0, 0, 'cogwheel', { axis: 'x' });
      break;
    case 'signals':
    case 'trace':
    case 'redstone':
      put(0, 1, 1, 'minecraft:stone');
      put(0, 2, 1, 'minecraft:lever', { face: 'floor', facing: 'north', powered: 'false' });
      put(1, 1, 1, 'brass_funnel', { facing: 'south', extracting: 'true', powered: 'false' });
      chest(1, 1, 0);
      put(1, 0, 0, 'minecraft:hopper', { facing: 'down', enabled: 'true' });
      put(3, 0, 0, 'minecraft:redstone_lamp', { lit: 'false' });
      put(3, 1, 0, 'minecraft:light_weighted_pressure_plate', { power: '0' });
      break;
    case 'labels':
    case 'dynamic':
      put(0, 0, 0, 'mechanical_bearing', { facing: 'east' });
      for (let x = 1; x <= 3; x++) put(x, 0, 0, 'deployer', { facing: 'south', axis_along_first: 'false' });
      chest(1, 1, 0);
      put(2, 1, 0, 'portable_storage_interface', { facing: 'up' });
      // This example creates a glue box without an existing NBT entity to reference.
      bp.glue = [{ min: [1, 0, 0], max: [4, 2, 1], entityIndex: -1 }];
      bp.entities = 1;
      break;
    case 'transport': {
      chest(0, 4, 0);
      put(0, 3, 0, 'chute', { facing: 'down' });
      chest(0, 2, 0);
      put(0, 1, 0, 'chute', { facing: 'down' });
      chest(0, 0, 0);
      put(0, 2, 1, 'brass_funnel', { facing: 'south', extracting: 'true', powered: 'false' });
      // The registered pipe default opens all six faces. Use the editor's straight pipe.
      const model = 'create:fluid_pipe';
      for (const x of [2, 4]) {
        const pipe = previewState(model, { model, properties: { axis: 'x' } });
        put(x, 1, 0, pipe.name, pipe.properties);
      }
      put(3, 1, 0, 'mechanical_pump', { facing: 'east' });
      put(2, 3, 0, 'minecraft:dropper', { facing: 'east' });
      break;
    }
    case 'walk':
      for (let x = 0; x < 13; x++) for (let z = 0; z < 13; z++) put(x, 0, z, 'minecraft:stone');
      break;
    case 'spacing':
      for (let x = 0; x < 6; x++)
        put(x, 0, 0, 'belt', {
          facing: 'east',
          slope: 'horizontal',
          part: x === 0 ? 'start' : x === 5 ? 'end' : 'middle',
          casing: 'false',
        });
      press(0);
      put(
        0,
        2,
        1,
        'creative_motor',
        { facing: 'north' },
        { type: 10, value: { ScrollValue: { type: 3, value: 32 } } }
      );
      break;
    case 'repair':
      for (let x = 0; x < 7; x++)
        put(x, 0, 0, 'belt', {
          facing: 'east',
          slope: 'horizontal',
          part: x === 0 ? 'start' : x === 6 ? 'end' : 'middle',
          casing: 'false',
        });
      press(3);
      put(
        0,
        0,
        1,
        'creative_motor',
        { facing: 'north' },
        { type: 10, value: { ScrollValue: { type: 3, value: 32 } } }
      );
      break;
    case 'custom':
    case 'power':
      press(0);
      put(0, 2, 1, 'shaft', { axis: 'z' });
      put(0, 0, 0, 'depot');
      break;
    case 'efficiency':
    case 'rate':
    case 'recipe':
      for (const x of [0, 1]) {
        press(x);
        put(x, 0, 0, 'depot');
        put(
          x,
          2,
          1,
          'creative_motor',
          { facing: 'north' },
          { type: 10, value: { ScrollValue: { type: 3, value: 64 } } }
        );
      }
      break;
    case 'links':
      for (const [x, y, z] of stockLinkSites) {
        chest(x, y - 1, z - 1);
        put(x, y - 1, z, 'packager', { facing: 'south', linked: 'true', powered: 'false' });
        put(
          x,
          y,
          z,
          'stock_link',
          { face: 'floor', facing: 'south', powered: 'false', waterlogged: 'false' },
          { type: 10, value: { Freq: { type: 11, value: Int32Array.of(10, 11, 12, 13) } } }
        );
      }
      put(
        1,
        0,
        0,
        'mechanical_arm',
        { ceiling: 'false' },
        {
          type: 10,
          value: {
            InteractionPoints: {
              type: 9,
              listType: 10,
              value: [-1, 1].map((x) => ({
                type: 10,
                value: {
                  Type: { type: 8, value: 'create:depot' },
                  Mode: { type: 8, value: x < 0 ? 'TAKE' : 'DEPOSIT' },
                  Pos: { type: 11, value: Int32Array.of(x, 0, 0) },
                },
              })),
            },
          },
        }
      );
      put(0, 0, 0, 'depot');
      put(2, 0, 0, 'depot');
      break;
    default:
      for (let x = 0; x < 4; x++) for (let z = 0; z < 3; z++) put(x, 0, z, 'minecraft:stone');
      put(0, 1, 0, 'shaft', { axis: 'z' });
      put(1, 1, 0, 'andesite_casing');
      if (id === 'view') press(2);
  }
  return bp;
}
