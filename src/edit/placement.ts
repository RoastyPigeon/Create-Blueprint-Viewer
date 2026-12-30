import { matingFace } from '../kinetic-networks.ts';
import { isPlainFunnel } from '../block-families.ts';
import type { State } from '../blueprint.ts';
import type { Resources } from '../resources.ts';
import type { BlockOption } from './block-catalog.ts';
import type { Selection } from './region-tool.ts';
import { previewState } from './preview-models.ts';
import { placementControls, turn } from './state-options.ts';

export const faces = ['west', 'east', 'down', 'up', 'north', 'south'] as const;
export const faceNames = ['西 −X', '东 +X', '下 −Y', '上 +Y', '北 −Z', '南 +Z'];
export function regionMaterial(res: Resources, selection: Selection) {
  const { item, shape, appearance } = selection;
  if (!item) return;
  if (appearance) return res.displayState(previewState(item.blockId, appearance));
  const properties: Record<string, string> = {};
  if (shape === 'vaultX' || shape === 'vaultZ') properties.axis = shape === 'vaultX' ? 'x' : 'z';
  else if (shape === 'tank' && selection.profile?.y && (selection.profile.x || selection.profile.z))
    properties.axis = 'y';
  return res.displayState({ name: item.blockId, properties });
}
export function beside(cell: [number, number, number], side: number) {
  const pos: [number, number, number] = [...cell];
  pos[Math.floor(side / 2)] += side % 2 ? 1 : -1;
  return pos;
}

// Create AssemblyOperatorBlockItem.operatesOn (6.0.8 and 6.0.10).
export const operators = new Set([
  'create:mechanical_mixer',
  'create:mechanical_press',
  'create:spout',
  'create:deployer',
]);
const platforms = new Set(['create:basin', 'create:depot', 'create:weighted_ejector']);
export function placementSite(item: string, cell: [number, number, number], side: number, support?: State) {
  const raised =
    side === 3 &&
    operators.has(item) &&
    !!support &&
    (platforms.has(support.name) ||
      (support.name === 'create:belt' && support.properties.slope === 'horizontal'));
  const next = beside(cell, side);
  const facing = support && !raised ? matingFace(item, support, faces[side]) : faces[side];
  return {
    pos: raised ? beside(next, 3) : next,
    gap: raised ? next : undefined,
    face: raised && item === 'create:deployer' ? 2 : faces.findIndex((face) => face === facing),
  };
}
// Choose the registered wall form and only set properties the model actually has.
export function against(res: Resources, item: BlockOption, index: number) {
  const facing = faces[index],
    axis = 'xyz'[Math.floor(index / 2)],
    wall = axis !== 'y';
  const name =
    (wall && item.forms.find((v) => v.includes('wall_') && v.replace('wall_', '') === item.blockId)) ||
    item.blockId;
  const defaults = res.displayState({ name, properties: {} }),
    properties = { ...defaults.properties };
  for (const field of placementControls(res, name, false)) {
    const value =
      field.key === 'face'
        ? wall
          ? 'wall'
          : facing === 'up'
            ? 'floor'
            : 'ceiling'
        : field.key === 'axis' || field.key === 'horizontal_axis'
          ? axis
          : field.key === 'facing' || field.key === 'horizontal_facing'
            ? facing
            : undefined;
    if (value && field.choices.some((c) => c.value === value)) properties[field.key] = value;
  }
  if (name === 'minecraft:lantern' || name === 'minecraft:soul_lantern')
    properties.hanging = String(facing === 'down');
  if (name === 'create:steam_whistle') {
    properties.wall = String(wall);
    if (wall) properties.facing = faces[index ^ 1];
  }
  if (isPlainFunnel(name)) properties.extracting = 'true';
  return { name, properties };
}
export function orientationText(state: State) {
  const props = state.properties;
  const facing = props.facing ?? props.horizontal_facing,
    axis = props.axis ?? props.horizontal_axis;
  const names: Record<string, string> = {
    north: '北',
    east: '东',
    south: '南',
    west: '西',
    up: '上',
    down: '下',
  };
  const direction = axis
    ? axis.toUpperCase() + ' 轴'
    : facing
      ? '朝' + (names[facing] ?? facing)
      : props.rotation !== undefined
        ? Number(props.rotation) * 22.5 + '°'
        : '';
  return direction;
}
export function rotateState(res: Resources, state: State, reverse: boolean): State | undefined {
  if (state.name === 'create:belt') return;
  const props = res.displayState(state).properties;
  const next = turn(placementControls(res, state.name, false), props, reverse, true);
  const out = { ...state.properties };
  if (next) for (const key in next) if (next[key] !== props[key]) out[key] = next[key];
  const compass = ['north', 'east', 'south', 'west'];
  if (compass.every((d) => d in props)) {
    compass.forEach((d, i) => (out[compass[(i + (reverse ? 3 : 1)) % 4]] = props[d]));
  } else if (!next) return;
  return { name: state.name, properties: out };
}
