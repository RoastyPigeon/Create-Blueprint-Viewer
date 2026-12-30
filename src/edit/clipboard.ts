import { builtInBindings, type BindingTable } from '../session/binding-manifest.ts';
import { bindingTransform, copyBindings } from './binding-transform.ts';
import { isAir, type Blueprint } from '../blueprint.ts';
import { contains, axes, type Region, type Vec } from './region.ts';
import type { Cell, EditHistory } from './history.ts';
import { plain } from '../nbt.ts';
import { savedPosition } from '../saved-position.ts';
import { int, position } from './tags.ts';
import { beltLine } from './belts.ts';
import { Neighborhood, gridKey } from '../neighborhood.ts';

export interface SelectionCopy {
  size: Vec;
  cells: Cell[];
  glue: Region[];
  skipped: number;
  origin?: Vec;
  bindings?: BindingTable | null;
}
export function copyArea(
  bp: Blueprint,
  box: Region,
  saved: (b: Blueprint['blocks'][number]) => number = (b) => b.state,
  bindings: BindingTable | null = builtInBindings
): SelectionCopy {
  const cells: Cell[] = [],
    world = new Neighborhood(bp),
    checked = new Set<number | string>();
  for (const b of bp.blocks) {
    if (!contains(box, b.pos)) continue;
    const state = bp.palette[saved(b)];
    if (isAir(state)) continue;
    if (state.name === 'create:belt' && !checked.has(gridKey(b.pos))) {
      const line = beltLine(bp, b, (p) => world.blockAt(p));
      if (
        !['start', 'end'].every((part) =>
          line.some((c) => bp.palette[c.block.state].properties.part === part)
        ) ||
        line.some((c) => !contains(box, c.pos))
      )
        throw Error('请完整框选传送带的两端和中间段。');
      for (const c of line) checked.add(gridKey(c.pos));
    }
    const nbt = copyBindings(state, b.nbt, bindings, (d) => {
      const end = b.pos.map((n, i) => n + d[i]) as Vec;
      const other = contains(box, end) && world.blockAt(end);
      return !!(bindings && other && Object.hasOwn(bindings.chain, bp.palette[saved(other)].name));
    });
    cells.push({ pos: b.pos.map((n, i) => n - box.min[i]) as Vec, state, nbt });
  }
  if (!cells.length) throw Error('选区内没有可复制的方块。');
  const glue: Region[] = [];
  let skipped = 0;
  for (const g of bp.glue ?? []) {
    const min = g.min.map((v, i) => v - box.min[i]) as Vec;
    const size = g.max.map((v, i) => v - g.min[i]) as Vec;
    if (axes.every((i) => min[i] >= 0 && min[i] + size[i] <= box.size[i])) glue.push({ min, size });
    else if (axes.every((i) => min[i] < box.size[i] && min[i] + size[i] > 0)) skipped++;
  }
  return { cells, size: [...box.size], glue, skipped, bindings };
}
const directions = ['north', 'east', 'south', 'west'];
export function transform(copy: SelectionCopy, turns: number, mirror: 'x' | 'z' | 'none') {
  const [sx, sy, sz] = copy.size;
  const size: Vec = turns % 2 ? [sz, sy, sx] : [sx, sy, sz];
  const dir = (d: string) => {
    const i = directions.indexOf(d);
    if (i < 0) return d;
    const j = mirror === 'x' ? 4 - i : mirror === 'z' ? 6 - i : i;
    return directions[(j + turns) % 4];
  };
  const flip = (s: string) =>
    mirror === 'none' ? s : s.replace(/left|right/g, (x) => (x === 'left' ? 'right' : 'left'));
  function point(pos: Vec) {
    let [x, y, z] = pos,
      w = sx,
      d = sz;
    if (mirror === 'x') x = w - 1 - x;
    if (mirror === 'z') z = d - 1 - z;
    for (let n = 0; n < turns; n++) {
      [x, z] = [d - 1 - z, x];
      [w, d] = [d, w];
    }
    return [x, y, z] as Vec;
  }
  const glue = copy.glue.map((g) => {
    const a = point(g.min),
      b = point(axes.map((i) => g.min[i] + g.size[i] - 1) as Vec);
    return {
      min: axes.map((i) => Math.min(a[i], b[i])) as Vec,
      size: axes.map((i) => Math.abs(a[i] - b[i]) + 1) as Vec,
    };
  });
  const bindings = copy.bindings === undefined ? builtInBindings : copy.bindings;
  const tracks = new Map(
    copy.cells.filter((c) => bindings?.tracks[c.state.name]).map((c) => [gridKey(c.pos), c.state])
  );
  const links = bindingTransform(bindings, turns, mirror, (p) => tracks.get(gridKey(p)));
  const cells = copy.cells.map(({ pos, state, nbt }): Cell => {
    const properties: Record<string, string> = {};
    for (let [k, v] of Object.entries(state.properties)) {
      if (turns % 2) {
        if ((k === 'axis' || k === 'horizontal_axis') && (v === 'x' || v === 'z')) v = v === 'x' ? 'z' : 'x';
        if (
          (k === 'axis_along_first' || k === 'axis_along_first_coordinate') &&
          (v === 'true' || v === 'false')
        )
          v = String(v === 'false');
      }
      if (k === 'rotation' && /^\d+$/.test(v))
        v = String(
          ((mirror === 'x' ? 16 - Number(v) : mirror === 'z' ? 24 - Number(v) : Number(v)) + turns * 4) % 16
        );
      if (['shape', 'hinge', 'type'].includes(k)) v = flip(v);
      if (k === 'shape' && bindings?.tracks[state.name]) v = links.shape(v);
      if (k === 'facing' && state.name === 'create:belt' && state.properties.slope === 'vertical') {
        const axisX = ['north', 'south'].includes(v) !== !!(turns % 2);
        v = ['south', 'east'].includes(v) ? (axisX ? 'south' : 'east') : axisX ? 'north' : 'west';
      } else v = dir(v);
      properties[dir(k)] = v;
    }
    return {
      pos: point(pos),
      state: { name: state.name, properties },
      nbt: links.transform(nbt, state, pos),
    };
  });
  return { size, cells, glue, skipped: copy.skipped, bindings };
}
// Directions 0..2 are +XYZ, 3..5 are -XYZ. All coordinates here are display coordinates.
export function adjacentOrigin(box: Region, size: Vec, direction: number, gap = 0) {
  const min: Vec = [...box.min],
    axis = direction % 3;
  min[axis] += direction < 3 ? box.size[axis] + gap : -size[axis] - gap;
  return min;
}
function repeatOrigin(min: Vec, size: Vec, direction: number, index: number, gap: number) {
  const p: Vec = [...min],
    axis = direction % 3;
  p[axis] += (direction < 3 ? 1 : -1) * index * (size[axis] + gap);
  return p;
}
// Keep the other two coordinates aligned with the source slice, including for a negative stack.
export function stackAnchor(box: Region, bounds: Region, direction: number): Region {
  const i = direction % 3,
    min: Vec = [...box.min],
    size: Vec = [...box.size];
  min[i] = bounds.min[i];
  size[i] = bounds.size[i];
  return { min, size };
}
export function pasteBounds(first: Vec, size: Vec, direction: number, count: number, gap: number): Region {
  const last = repeatOrigin(first, size, direction, count - 1, gap);
  return {
    min: axes.map((i) => Math.min(first[i], last[i])) as Vec,
    size: axes.map((i) => size[i] + Math.abs(first[i] - last[i])) as Vec,
  };
}
export function planPaste(
  history: EditHistory,
  copy: SelectionCopy,
  min: Vec,
  direction: number,
  repeats: number,
  replace: boolean,
  gap = 0
) {
  if (!replace) history.checkAdditional(copy.cells.length * repeats);
  const items = pasteCells(copy, min, direction, repeats, history.frame.shift, gap);
  const glue: Region[] = [];
  for (let i = 0; i < repeats; i++) {
    const origin = repeatOrigin(min, copy.size, direction, i, gap);
    for (const g of copy.glue) glue.push({ min: g.min.map((v, j) => v + origin[j]) as Vec, size: g.size });
  }
  return history.planCells('粘贴 ' + repeats + ' 份', items, replace, glue);
}
export function pasteCells(
  copy: SelectionCopy,
  min: Vec,
  axis: number,
  repeats: number,
  shift: Vec,
  gap = 0
) {
  if (!Number.isInteger(gap) || gap < 0 || gap >= 4096) throw Error('间隔请输入 0～4095 的整数。');
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 128 || copy.cells.length * repeats > 200000)
    throw Error('堆叠次数须为 1～128，总数不能超过 20 万格。');
  const out: Cell[] = [];
  for (let i = 0; i < repeats; i++) {
    const origin = repeatOrigin(min, copy.size, axis, i, gap);
    const roots = new Map<string, Vec>();
    for (const b of copy.cells)
      if (b.state.name === 'create:belt' && b.state.properties.part === 'start') {
        const key = savedPosition(plain(b.nbt)?.Controller)?.join();
        if (!key || roots.has(key)) throw Error('无法区分传送带的控制器，请检查所选的传送带。');
        roots.set(key, b.pos.map((n, j) => origin[j] + n - shift[j]) as Vec);
      }
    for (const cell of copy.cells) {
      const pos = axes.map((j) => origin[j] + cell.pos[j]) as Vec;
      let nbt = cell.nbt;
      if (cell.state.name === 'create:belt') {
        const root = roots.get(savedPosition(plain(nbt)?.Controller)?.join() ?? '');
        if (!root || nbt?.type !== 10) throw Error('缺少完整的传送带控制器信息。');
        nbt = {
          type: 10,
          value: {
            ...(nbt.value as Record<string, import('../nbt.ts').Tag>),
            Controller: position(root),
            Speed: { type: 5, value: 0 },
            NeedsSpeedUpdate: { type: 1, value: 1 },
          },
        };
      }
      if (nbt?.type === 10 && ['x', 'y', 'z'].every((k) => Object.hasOwn(nbt!.value as object, k)))
        nbt = {
          type: 10,
          value: {
            ...(nbt.value as Record<string, import('../nbt.ts').Tag>),
            x: int(pos[0] - shift[0]),
            y: int(pos[1] - shift[1]),
            z: int(pos[2] - shift[2]),
          },
        };
      out.push({ pos, state: cell.state, nbt });
    }
  }
  return out;
}
