import { updateWorkstations } from './workstations.ts';
import { hangingLadder, support, placementIssue, type GroundSupport } from './placement-rules.ts';
import type { State } from '../blueprint.ts';
import { type Tag, plain } from '../nbt.ts';
import { directions, sides, gridKey, opposite, offset, axisOf } from '../neighborhood.ts';
import { multiblockRule } from '../multiblock-rules.ts';
import { pipeFaces } from '../fluid-routes.ts';
import { isFluidContainer } from '../containers.ts';
import { profileFor, type Vec, axes } from './region.ts';
import { windowShape } from './preview-models.ts';
import type { Catalog } from '../session/catalog-manifest.ts';
import type { Cell, Change } from './history.ts';

import { compound, byte, int, position } from './tags.ts';
type Read = (pos: Vec) => Cell | undefined;
type Write = (pos: Vec, after?: Cell) => void;
const mutablePipe = (s: State) => s.name === 'create:fluid_pipe' || s.name === 'create:encased_fluid_pipe';
function joinPipe(b: Cell, read: Read, write: Write) {
  const ends = sides.filter((d) => {
    const other = read(offset(b.pos, directions[d]))?.state;
    return (
      other && (mutablePipe(other) || pipeFaces(other)?.includes(opposite[d]) || isFluidContainer(other))
    );
  });
  if (ends.length === 1) ends.push(opposite[ends[0]]);
  if (!ends.length) {
    const existing = pipeFaces(b.state) ?? [];
    const axis = axisOf(existing[0] ?? 'north');
    ends.push(...sides.filter((s) => axisOf(s) === axis));
  }
  const properties = { ...b.state.properties };
  for (const d of sides) properties[d] = String(ends.includes(d));
  if (sides.some((d) => properties[d] !== b.state.properties[d]))
    write(b.pos, { ...b, state: { ...b.state, properties } });
}
function group(
  seed: Cell,
  read: Read,
  write: Write,
  visited: Set<string | number>,
  profiles?: Catalog['structures'],
  requestedWindow?: boolean
) {
  const s = seed.state,
    rule = multiblockRule(s);
  if (rule?.group !== 'controller') return;
  const axis = rule.axis(s),
    lengths = profileFor(s.name, profiles)?.[axis];
  if (!lengths?.length) return;
  const along = 'xyz'.indexOf(axis),
    [u, v] = axes.filter((i) => i !== along);
  const queue = [seed],
    todo = new Map<number | string, Cell>();
  visited.add(gridKey(seed.pos));
  for (let i = 0; i < queue.length; i++) {
    const b = queue[i];
    todo.set(gridKey(b.pos), b);
    for (const d of sides) {
      const pos = offset(b.pos, directions[d]),
        k = gridKey(pos);
      if (visited.has(k)) continue;
      const n = read(pos);
      if (!n || n.state.name !== s.name || rule.axis(n.state) !== axis) continue;
      visited.add(k);
      queue.push(n);
    }
  }
  // Prefer the largest complete rectangular volume at the lowest available corner.
  queue.sort((a, b) => a.pos[along] - b.pos[along] || a.pos[u] - b.pos[u] || a.pos[v] - b.pos[v]);
  for (const root of queue) {
    if (!todo.has(gridKey(root.pos))) continue;
    let width = 1,
      length = 1;
    const point = (x: number, y: number, z: number) => {
      const p: Vec = [...root.pos];
      p[u] += x;
      p[v] += z;
      p[along] += y;
      return p;
    };
    for (let w = 1; w <= Math.min(3, lengths.length); w++) {
      let h = 0;
      layer: for (; h < lengths[w - 1]; h++)
        for (let x = 0; x < w; x++)
          for (let z = 0; z < w; z++) if (!todo.has(gridKey(point(x, h, z)))) break layer;
      if (w * w * h >= width * width * length) {
        width = w;
        length = h;
      }
    }
    const window = requestedWindow ?? plain(root.nbt)?.Window ?? root.state.properties.shape !== 'plain';
    for (let y = 0; y < length; y++)
      for (let x = 0; x < width; x++)
        for (let z = 0; z < width; z++) {
          const pos = point(x, y, z),
            key = gridKey(pos),
            b = todo.get(key)!;
          todo.delete(key);
          const fields: Record<string, Tag> =
            b.nbt?.type === 10 ? { ...(b.nbt.value as Record<string, Tag>) } : {};
          delete fields.Controller;
          delete fields.Size;
          delete fields[rule.length];
          fields.LastKnownPos = position(pos);
          if (b === root) {
            fields.Size = int(width);
            fields[rule.length] = int(length);
          } else fields.Controller = position(root.pos);
          const props = { ...b.state.properties };
          if (rule.cull === 'sides') {
            props.top = String(y === length - 1);
            props.bottom = String(y === 0);
            props.shape = window ? windowShape(width, x, z) : 'plain';
            fields.Window = byte(!!window);
          }
          if (rule.length === 'Length' && (s.name === 'create:item_vault' || 'large' in props))
            props.large = String(width === 3);
          write(pos, { pos, state: { name: s.name, properties: props }, nbt: compound(s.name, fields) });
        }
  }
}
/** Recompute only connected storage touched by a change, plus local device ports.
 * Coordinates here always use the history's stable origin, including negative points. */
export function assemble(
  changes: Change[],
  read: Read,
  write: Write,
  profiles?: Catalog['structures'],
  shift: Vec = [0, 0, 0],
  ground?: GroundSupport
) {
  // History is relative to the original blueprint. The visible floor is
  // measured in the frame before this edit expands or shifts the bounds.
  const supportAt: GroundSupport | undefined =
    ground && ((x, y, z) => ground(x + shift[0], y + shift[1], z + shift[2]));
  const visited = new Set<number | string>(),
    near = new Map<number | string, Cell>();
  const at = (p: Vec) => read(p)?.state;
  const placed = new Set<number | string>();
  // Validate the staged world, never the order cells happened to be pasted.
  for (const c of changes) {
    const s = c.after?.state;
    if (!s) continue;
    placed.add(gridKey(c.pos));
    const invalid = placementIssue(s, c.pos, at, supportAt);
    if (invalid) throw Error(invalid + '（' + c.pos.map((v, i) => v + shift[i]).join(' / ') + '）。');
  }
  // Follow removals outwards, e.g. tank -> engine -> attached parts.
  // Never silently discard a newly pasted block after its support was removed.
  const affected = changes.slice();
  for (const c of affected) {
    for (const d of ['', ...sides]) {
      const b = read(d ? offset(c.pos, directions[d]) : c.pos);
      if (!b) continue;
      if (
        d &&
        (support(b.state) === opposite[d] || (d === 'down' && hangingLadder(b.state))) &&
        placementIssue(b.state, b.pos, at, supportAt)
      ) {
        if (placed.has(gridKey(b.pos))) throw Error('放置后会失去支撑，请检查选区。');
        write(b.pos);
        affected.push({ pos: b.pos, before: b });
        continue;
      }
      if (
        mutablePipe(b.state) &&
        (!d ||
          [c.before, c.after].some((cell) => cell && (pipeFaces(cell.state) || isFluidContainer(cell.state))))
      )
        near.set(gridKey(b.pos), b);
      if (
        (b.state.name === c.before?.state.name || b.state.name === c.after?.state.name) &&
        !visited.has(gridKey(b.pos))
      )
        group(
          b,
          read,
          write,
          visited,
          profiles,
          c.after?.state.name === c.before?.state.name &&
            c.after?.state.properties.shape !== undefined &&
            c.before?.state.properties.shape !== c.after.state.properties.shape
            ? c.after.state.properties.shape !== 'plain'
            : undefined
        );
    }
  }
  for (const b of near.values()) joinPipe(b, read, write);
  updateWorkstations(affected, read, write);
}
