import { multiblockRule } from '../multiblock-rules.ts';
import type { Profile } from '../session/catalog-manifest.ts';
import { isAir, type Block, type Blueprint, type State } from '../blueprint.ts';

export type Vec = Block['pos'];
export type Axis = 0 | 1 | 2;
export const axes = [0, 1, 2] as const;
export interface Face {
  axis: Axis;
  side: 1 | -1;
}
export interface Region {
  min: Vec;
  size: Vec;
}
export type Action = 'move' | 'resize';
export type Shape = 'free' | 'vaultX' | 'vaultZ' | 'tank';
export const spanLimit = 4096;
export const coordinateLimit = 1_000_000;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));
export function profileFor(block?: string, profiles?: Record<string, Profile>): Profile | undefined {
  if (!block) return;
  if (profiles?.[block]) return profiles[block];
  const rule = multiblockRule({ name: block, properties: {} });
  if (rule?.group !== 'controller') return;
  if (!rule.staleLengthPerWidth && block !== 'create:fluid_tank' && block !== 'create:creative_fluid_tank')
    return;
  const limits = rule.staleLengthPerWidth
    ? [1, 2, 3].map((w) => w * rule.staleLengthPerWidth!)
    : [32, 32, 32];
  return rule.orientation === 'horizontal-vault' ? { x: limits, z: limits } : { y: limits };
}
export function shapeFor(block?: string, profile = profileFor(block)): Shape {
  return profile?.y ? 'tank' : profile?.x ? 'vaultX' : profile?.z ? 'vaultZ' : 'free';
}
export function lengthAxis(shape: Shape) {
  return shape === 'tank' ? 1 : shape === 'vaultX' ? 0 : 2;
}
export function lengths(shape: Shape, profile?: Profile): number[] {
  return (
    profile?.[(['x', 'y', 'z'] as const)[lengthAxis(shape)]] ?? (shape === 'tank' ? [32, 32, 32] : [3, 6, 9])
  );
}
export function wheelSteps(action: Action, face: Face, deltaY: number) {
  // Both the floor and ceiling use world up when moving; resizing is always face-relative.
  return Math.sign(deltaY) * (action === 'move' && face.axis === 1 ? face.side : -1);
}

/** Grid boxes are half open, including at negative coordinates. Only the storage
 * presets couple axes. Free selections must also work for copying occupied areas. */
export function normalize(box: Region, shape: Shape, changed?: Axis, profile?: Profile): Region {
  const min: Vec = [...box.min],
    size: Vec = [...box.size];
  for (const i of axes) {
    min[i] = clamp(min[i], -coordinateLimit, coordinateLimit);
    size[i] = clamp(size[i], 1, spanLimit);
  }
  if (shape !== 'free') {
    const length = lengthAxis(shape),
      limits = lengths(shape, profile);
    const [a, b] = axes.filter((i) => i !== length);
    size[a] = size[b] = Math.min(limits.length, size[changed === b ? b : a]);
    size[length] = Math.min(size[length], limits[size[a] - 1]);
  }
  return { min, size };
}
export function changeStorageAxis(s: { shape: Shape; box: Region; profile?: Profile }, next: Shape) {
  const old = lengthAxis(s.shape),
    to = lengthAxis(next),
    size = s.box.size;
  [size[old], size[to]] = [size[to], size[old]];
  s.shape = next;
  s.box = normalize(s.box, next, undefined, s.profile);
}
export function adjust(
  box: Region,
  action: Action,
  face: Face,
  steps: number,
  shape: Shape = 'free',
  profile?: Profile
): Region {
  const { axis, side } = face;
  const min: Vec = [...box.min],
    size: Vec = [...box.size];
  if (action === 'move') min[axis] += side * steps;
  else size[axis] += steps;
  const next = normalize({ min, size }, shape, axis, profile);
  if (action === 'resize' && side === -1) {
    next.min[axis] += box.size[axis] - next.size[axis];
    if (next.min[axis] < -coordinateLimit || next.min[axis] > coordinateLimit) return box;
  }
  return next;
}
// Both corners are inclusive. Keep the first corner fixed when a storage profile
// constrains the width or the length, even when pointing towards negative axes.
export function cornerBox(a: Vec, b: Vec, s: { shape: Shape; profile?: Profile }): Region {
  const size = a.map((v, i) => Math.abs(b[i] - v) + 1) as Vec;
  const cross = axes.filter((i) => i !== lengthAxis(s.shape));
  const changed = size[cross[1]] > size[cross[0]] ? cross[1] : cross[0];
  const box = normalize({ min: a, size }, s.shape, changed, s.profile);
  for (const i of axes) if (b[i] < a[i]) box.min[i] -= box.size[i] - 1;
  return box;
}

export function contains({ min, size }: Region, p: Vec) {
  return (
    p[0] >= min[0] &&
    p[0] < min[0] + size[0] &&
    p[1] >= min[1] &&
    p[1] < min[1] + size[1] &&
    p[2] >= min[2] &&
    p[2] < min[2] + size[2]
  );
}
export function volume(box: Region) {
  return box.size[0] * box.size[1] * box.size[2];
}
/** Count the blueprint, including cut/hidden blocks, never iterate a huge empty volume. */
function* blocksIn(bp: Blueprint, box: Region) {
  for (const block of bp.blocks) if (contains(box, block.pos) && !isAir(bp.palette[block.state])) yield block;
}

// A replacement matches the block ID across facings and other state variants.
// Count the full selection, independent of the sample budget for the overlay.
export function regionContents(bp: Blueprint, box: Region) {
  const types = new Map<string, { state: State; count: number }>();
  let count = 0;
  for (const block of blocksIn(bp, box)) {
    const state = bp.palette[block.state],
      entry = types.get(state.name);
    if (entry) entry.count++;
    else types.set(state.name, { state, count: 1 });
    count++;
  }
  return { types, count };
}
export function occupied(bp: Blueprint, box: Region, limit = 512) {
  let count = 0;
  const positions: Vec[] = [];
  for (const block of blocksIn(bp, box)) if (count++ < limit) positions.push(block.pos);
  return { count, positions };
}
