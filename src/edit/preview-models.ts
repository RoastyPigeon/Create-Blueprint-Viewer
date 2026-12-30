import type { State, Block } from '../blueprint.ts';
import { axisOf, sides, Neighborhood, offset, directions } from '../neighborhood.ts';
import type { Step } from './history.ts';
import type { Vec } from './region.ts';

export interface Appearance {
  model: string;
  properties: Record<string, string>;
}
interface Variant {
  value: string;
  label: string;
}
const shafts = [
  { value: 'create:shaft', label: '裸轴' },
  { value: 'create:andesite_encased_shaft', label: '安山机壳' },
  { value: 'create:brass_encased_shaft', label: '黄铜机壳' },
];
const pipes = [
  { value: 'create:fluid_pipe', label: '普通管道' },
  { value: 'create:glass_fluid_pipe', label: '玻璃管道' },
  { value: 'create:encased_fluid_pipe', label: '包壳管道' },
];
const windows = [
  { value: 'window', label: '开窗' },
  { value: 'plain', label: '封闭' },
];
const families = [shafts, pipes];
const tanks = new Set(['create:fluid_tank', 'create:creative_fluid_tank']);

/** Keep inventory identity separate from placed block IDs and property-only changes. */
export function modelOptions(
  id: string,
  hasBlock: (id: string) => boolean,
  forms: string[] = [id],
  names: Record<string, string> = {}
) {
  const tank = tanks.has(id);
  if (tank) return { options: windows, initial: 'window' };
  const group = families.find((group) => group.some((v) => v.value === id));
  const ids = new Set([...(group?.map((v) => v.value) ?? [id]), ...forms]);
  const wall = Array.from(ids).some((v) => v.includes('wall_'));
  const options: Variant[] = [];
  for (const value of ids) {
    if (!hasBlock(value)) continue;
    const custom = group?.find((v) => v.value === value)?.label;
    const label =
      custom ??
      (wall
        ? value.includes('wall_')
          ? '贴墙'
          : value.includes('hanging')
            ? '悬挂'
            : '落地'
        : (names['block.' + value.replace(':', '.')] ?? value.split(':')[1]));
    options.push({ value, label });
  }
  if (options.length === 0) return;
  const duplicates = new Set(
    options
      .filter((opt) => options.some((o) => o.value !== opt.value && o.label === opt.label))
      .map((opt) => opt.label)
  );
  for (const opt of options) if (duplicates.has(opt.label)) opt.label = opt.value.split(':')[1];
  return { options, initial: id };
}

export function previewState(id: string, appearance: Appearance): State {
  const { model, properties } = appearance;
  if (tanks.has(id)) return { name: id, properties: { shape: model } };
  if (model === 'create:fluid_pipe' || model === 'create:encased_fluid_pipe')
    return {
      name: model,
      properties: Object.fromEntries(sides.map((side) => [side, String(axisOf(side) === properties.axis)])),
    };
  return { name: model, properties };
}

// FluidTankBlockEntity.setWindows in Create 6.0.8 and 6.0.10, relative to the controller.
export function windowShape(width: number, x: number, z: number) {
  if (width === 1) return 'window';
  if (width === 2) return 'window_' + (z ? 's' : 'n') + (x ? 'e' : 'w');
  return width === 3 && Math.abs(x - z) === 1 ? 'window' : 'plain';
}

export const isPreviewPipe = (state: State) => pipes.some((v) => v.value === state.name);
export const isTankModel = (id: string) => tanks.has(id);

/** Give a repeated model the same context as one freshly placed block. It must
 * not borrow neighbours or block entities from the blueprint's actual origin. */
export function isolatedPreview(state: State, nbt?: Block['nbt']) {
  const block: Block = { state: 0, pos: [0, 0, 0], nbt };
  const world = new Neighborhood({
    name: '放置预览',
    size: [1, 1, 1],
    blocks: [block],
    palette: [state],
    entities: 0,
    warnings: [],
  });
  return { block, world };
}

/** The edit step is in history coordinates. Translate it into the bounds of
 * the preview, including pastes in negative directions and previous expansions. */
export function pastePreview(step: Step, origin: Vec, size: Vec, limit: number) {
  const palette: State[] = [],
    blocks: Block[] = [];
  const indices = new Map<string, number>();
  const n = step.changes.length;
  for (let i = 0; i < Math.min(n, limit); i++) {
    const cell = step.changes[Math.floor((i * n) / Math.min(n, limit))].after;
    if (!cell) continue;
    const pos = cell.pos.map((v, j) => v - origin[j]) as Vec;
    if (pos.some((v, j) => v < 0 || v >= size[j])) continue;
    const key = JSON.stringify(cell.state);
    let state = indices.get(key);
    if (state === undefined) {
      state = palette.length;
      indices.set(key, state);
      palette.push(cell.state);
    }
    blocks.push({ pos, state, nbt: cell.nbt });
  }
  const world = new Neighborhood({ name: '粘贴预览', blocks, size, palette, entities: 0, warnings: [] });
  const groups = new Map<string, Block[]>();
  for (const b of blocks) {
    const key = b.nbt ? 'entity:' + b.pos.join(',') : world.signature(b.pos);
    const group = groups.get(key);
    if (group) group.push(b);
    else groups.set(key, [b]);
  }
  return { world, groups: [...groups.values()] };
}

/** Only drawn neighbors contribute to CT and culling, including sparse large selections.
 * Group equivalent local neighborhoods, not individual blocks. */
export function connectedPreview(state: State, size: Vec, positions: Vec[]) {
  const blocks: Block[] = positions.map((pos) => ({ state: 0, pos }));
  const world = new Neighborhood({
    name: '选区预览',
    size,
    blocks,
    palette: [state],
    entities: 0,
    warnings: [],
  });
  const groups = new Map<string, Block[]>();
  const simplePipe = isPreviewPipe(state) && state.name !== 'create:encased_fluid_pipe';
  for (const b of blocks) {
    const key = simplePipe
      ? sides
          .filter(
            (d) =>
              (state.properties.axis
                ? axisOf(d) === state.properties.axis
                : state.properties[d] === 'true') && world.blockAt(offset(b.pos, directions[d]))
          )
          .join(',')
      : world.signature(b.pos);
    const group = groups.get(key);
    if (group) group.push(b);
    else groups.set(key, [b]);
  }
  return { world, groups: [...groups.values()] };
}
