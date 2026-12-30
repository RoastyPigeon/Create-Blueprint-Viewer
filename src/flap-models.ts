import { Matrix4 } from 'three';
import type { Block, State } from './blueprint.ts';
import type { Tag } from './nbt.ts';
import type { ModelUse, Resources } from './resources.ts';

// Direction ordinals 2..5 in BeltTunnelBlockEntity.writeFlapsAndSides.
const horizontal = ['north', 'south', 'west', 'east'] as const;
const yaw = {north: 0, south: 180, west: 90, east: -90};
const tunnelStrip = 'create:block/belt_tunnel/flap';
export const nativeTunnel = (s: State) => s.name === 'create:andesite_tunnel' || s.name === 'create:brass_tunnel';

// FlapStuffs.renderFlaps, at rest. The partial model contains a single strip.
export function flapStrips(model: string, side: string, zOffset = 0): ModelUse[] {
  const angle = yaw[side as keyof typeof yaw];
  if (angle === undefined) return [];
  const frame = new Matrix4().makeTranslation(.5, .5, .5)
    .multiply(new Matrix4().makeRotationY(angle * Math.PI / 180))
    .multiply(new Matrix4().makeTranslation(-.5, -.5, -.5));
  return Array.from({length: 4}, (_, i): ModelUse => ({
    model, component: true,
    transform: Array.from(frame.clone().multiply(new Matrix4().makeTranslation((.075 - 3.05 * i) / 16, 0, zOffset)).elements),
  }));
}

export function tunnelFlapMask(state: State, block: Block): number | undefined {
  const fields = block.nbt?.type === 10 ? block.nbt.value as Record<string, Tag> : undefined;
  if (!nativeTunnel(state) && !(fields?.Flaps && fields?.Sides?.type === 9)) return;
  const tag = fields?.Flaps;
  if (tag?.type !== 9 || !Array.isArray(tag.value)) return -1;
  let mask = 0;
  for (const direction of tag.value) {
    const n = direction.value;
    if (direction.type !== 3 || typeof n !== 'number' || !Number.isInteger(n) || n < 2 || n > 5) return -1;
    mask |= 1 << (n - 2);
  }
  return mask;
}

function addonStrip(state: State, body: ModelUse[], res: Resources): string | undefined {
  const [ns, name] = state.name.split(':');
  const path = (id: string) => 'assets/' + id.replace(':', '/models/') + '.json';
  const named = ns + ':block/' + name + '/flap';
  if (res.files.has(path(named))) return named;
  const seen = new Set<string>();
  for (const use of body) {
    if (use.component) continue;
    let model: string | undefined = use.model;
    while (model && !seen.has(model) && seen.size < 32) {
      seen.add(model);
      if (/^create:block\/tunnel\/(?:brass|andesite)_tunnel\//.test(model)) return tunnelStrip;
      const sibling = model.slice(0, model.lastIndexOf('/') + 1) + 'flap';
      if (model.startsWith(ns + ':') && res.files.has(path(sibling))) return sibling;
      if (!res.files.has(path(model))) break;
      model = res.json(path(model)).parent;
    }
  }
}

export function tunnelFlaps(state: State, block: Block, body: ModelUse[], res: Resources, notes: Set<string>): ModelUse[] {
  const mask = tunnelFlapMask(state, block);
  if (mask === undefined || mask === 0) return [];
  if (mask < 0) {
    notes.add('隧道缺少有效的卷帘方向记录，仅显示已知外观。');
    return [];
  }
  const model = nativeTunnel(state) ? tunnelStrip : addonStrip(state, body, res);
  if (!model) {
    notes.add('此方块保存了卷帘方向，资源中未识别到对应的帘条模型。');
    return [];
  }
  return horizontal.flatMap((side, i) => mask & (1 << i) ? flapStrips(model, side) : []);
}
