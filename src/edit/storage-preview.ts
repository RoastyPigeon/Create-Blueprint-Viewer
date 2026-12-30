import type { State, Block } from '../blueprint.ts';
import { windowShape } from './preview-models.ts';
import type { Tag } from '../nbt.ts';
import { Neighborhood } from '../neighborhood.ts';
import { multiblockSignature } from '../multiblocks.ts';
import type { Profile } from '../session/catalog-manifest.ts';
import { multiblockRule } from '../multiblock-rules.ts';
import { shapeFor, profileFor, lengths, type Vec } from './region.ts';

/** Local preview only. The existing connected-texture code expects an independent
 * controller and its members. Never join a preview to a real, adjacent machine. */
export function storagePreview(
  state: State,
  size: Vec,
  profile: Profile | undefined = profileFor(state.name)
) {
  const rule = multiblockRule(state);
  if (rule?.group !== 'controller') return;
  const shape = shapeFor(state.name, profile);
  if (shape === 'free') return;
  const tank = shape === 'tank',
    width = tank ? size[0] : size[1],
    axis = tank ? 1 : state.properties.axis === 'z' ? 2 : 0;
  const limits = lengths(tank ? 'tank' : axis === 0 ? 'vaultX' : 'vaultZ', profile);
  if (
    width < 1 ||
    width > limits.length ||
    size.some((n, i) => !Number.isInteger(n) || n < 1 || (i === axis ? n > limits[width - 1] : n !== width))
  )
    return;
  const root: Tag = {
    type: 10,
    value: { Size: { type: 3, value: width }, [rule.length]: { type: 3, value: size[axis] } },
  };
  const member: Tag = { type: 10, value: { Controller: { type: 11, value: new Int32Array(3) } } };
  const blocks: Block[] = [],
    palette: State[] = [],
    indices = new Map<string, number>();
  for (let y = 0; y < size[1]; y++) {
    const properties: Record<string, string> = { ...state.properties };
    if (rule.cull === 'sides')
      Object.assign(properties, { top: String(y === size[1] - 1), bottom: String(y === 0), shape: 'plain' });
    if (!tank) properties.axis = axis === 0 ? 'x' : 'z';
    if (rule.length === 'Length') properties.large = String(width === 3);
    for (let z = 0; z < size[2]; z++)
      for (let x = 0; x < size[0]; x++) {
        if (rule.cull === 'sides' && state.properties.shape === 'window')
          properties.shape = windowShape(width, x, z);
        const key = JSON.stringify(properties);
        let index = indices.get(key);
        if (index === undefined) {
          index = palette.length;
          indices.set(key, index);
          palette.push({ name: state.name, properties: { ...properties } });
        }
        blocks.push({ state: index, pos: [x, y, z], nbt: x + y + z ? member : root });
      }
  }
  const world = new Neighborhood({ name: '选区预览', size, blocks, palette, entities: 0, warnings: [] });
  const groups = new Map<string, Block[]>();
  for (const block of blocks) {
    const signature = multiblockSignature(block, world);
    const list = groups.get(signature);
    if (list) list.push(block);
    else groups.set(signature, [block]);
  }
  return { world, groups: [...groups.values()] };
}
