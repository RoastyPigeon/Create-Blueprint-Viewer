import type { State } from '../blueprint.ts';
import { chainSpan } from '../chain-geometry.ts';
import { plain, type Tag } from '../nbt.ts';
import { savedPosition } from '../saved-position.ts';
import { stateValue, type BindingTable } from '../session/binding-manifest.ts';
import { byte } from './tags.ts';
import { relative } from './binding-data.ts';
import type { Vec } from './region.ts';

type Mirror = 'x' | 'z' | 'none';
type Entries = Record<string, Tag>;
const coords = (tag?: Tag) => savedPosition(plain(tag));
const object = (tag?: Tag) => (tag?.type === 10 ? (tag.value as Entries) : undefined);
function mapItems(list: Tag, map: (tag: Tag) => Tag): Tag {
  return list.type === 9 ? { ...list, value: (list.value as Tag[]).map(map) } : list;
}

/** A copied wheel must never create a one-way connection to an unrelated wheel.
 * Create generates a fresh track edge id when loading a copied station without Id. */
export function copyBindings(
  state: State,
  tag: Tag | undefined,
  table: BindingTable | null,
  includes: (offset: Vec) => boolean
) {
  const n = object(tag);
  if (!table || !n || !tag) return tag;
  if (Object.hasOwn(table.chain, state.name) && n.Connections?.type === 9) {
    const list = n.Connections.value as Tag[];
    const value = list.filter((t) => {
      const d = coords(t);
      return d && includes(d);
    });
    if (list.length !== value.length)
      return { ...tag, value: { ...n, Connections: { ...n.Connections, value } } };
  }
  if (table.devices[state.name]?.tool === 'track' && n.Id) {
    const fields = { ...n };
    delete fields.Id;
    return { ...tag, value: fields };
  }
  return tag;
}

export function bindingTransform(
  table: BindingTable | null,
  turns: number,
  mirror: Mirror,
  at: (pos: Vec) => State | undefined
) {
  const vector = ([x, y, z]: Vec): Vec => {
    if (mirror === 'x') x = -x;
    if (mirror === 'z') z = -z;
    for (let i = 0; i < turns; i++) [x, z] = [-z, x];
    return [x || 0, y, z || 0];
  };
  const move = (p: Tag) => {
    const delta = coords(p);
    if (!delta) return p;
    const next = vector(delta);
    if (p.type === 9) return { ...p, value: (p.value as Tag[]).map((t, i) => ({ ...t, value: next[i] })) };
    return relative(next, p.type === 10);
  };
  function field(t: Tag, key: string) {
    const n = object(t);
    return n?.[key] ? { ...t, value: { ...n, [key]: move(n[key]) } } : t;
  }
  function port(target: Tag) {
    const n = object(target);
    if (!n) return target;
    const legacy = !!n.RelativePos;
    const key = legacy ? 'RelativePos' : 'relative_pos',
      link = legacy ? 'Connection' : 'connection';
    const distance = legacy ? 'ChainPos' : 'chain_pos';
    const rel = coords(n[key]),
      delta = coords(n[link]);
    if (!rel) return target;
    const result = { ...n, [key]: move(n[key]) };
    const progress = n[distance]?.value;
    if (delta) {
      result[link] = move(n[link]);
      // Reflection interchanges the two outgoing strands of a span.
      if (mirror !== 'none' && typeof progress === 'number') {
        const length = chainSpan([0, 0, 0], delta, !!n[legacy ? 'Flipped' : 'flipped']?.value).distance();
        result[key] = relative(vector([rel[0] + delta[0], rel[1] + delta[1], rel[2] + delta[2]]), legacy);
        result[link] = relative(vector([-delta[0], -delta[1], -delta[2]]), legacy);
        result[distance] = { ...n[distance], value: length - progress };
      }
    } else if (typeof progress === 'number') {
      const a = mirror === 'x' ? -progress : mirror === 'z' ? 180 - progress : progress;
      result[distance] = { ...n[distance], value: (((a - 90 * turns) % 360) + 360) % 360 };
    }
    return { ...target, value: result };
  }
  // TrackShape uses the same shape codes across both loaders, including crossings.
  function shape(code: string) {
    if (/^[at][nesw]$/.test(code)) {
      const sides = 'nesw';
      let i = sides.indexOf(code[1]);
      if (mirror === 'x') i = 4 - i;
      if (mirror === 'z') i = 6 - i;
      return code[0] + sides[(i + turns) % 4];
    }
    if ((mirror !== 'none') !== !!(turns % 2))
      code = code.replace(
        /^(cr_)?([pn])d([xz]?)$/,
        (_, prefix, sign, axis) => (prefix ?? '') + (sign === 'p' ? 'nd' : 'pd') + axis
      );
    if (turns % 2)
      code = code.replace(
        /^(cr_[pn]d)?([xz])(o?)$/,
        (_, prefix, axis, o) => (prefix ?? '') + (axis === 'x' ? 'z' : 'x') + o
      );
    return code;
  }
  const trackAxis = (state: State, rotate: boolean) => {
    const data = table?.tracks[state.name];
    const properties = state.properties;
    const index = stateValue(
      data,
      rotate && properties.shape
        ? { name: state.name, properties: { ...properties, shape: shape(properties.shape) } }
        : state
    );
    return index ? table?.trackAxes[index - 1] : undefined;
  };
  function targetTrack(n: Entries, pos: Vec) {
    const rel = coords(n.TargetTrack);
    if (!rel) return n;
    const out: Entries = { ...n, TargetTrack: move(n.TargetTrack) };
    const s = at([pos[0] + rel[0], pos[1] + rel[1], pos[2] + rel[2]]);
    if (n.Bezier) out.Bezier = field(n.Bezier, 'Key');
    const oldAxis = s && trackAxis(s, false),
      newAxis = s && trackAxis(s, true);
    if (oldAxis && newAxis && !n.Bezier) {
      const [x, , z] = vector([oldAxis[0], 0, oldAxis[1]]);
      if (x * newAxis[0] + z * newAxis[1] < 0) out.TargetDirection = byte(!n.TargetDirection?.value);
    }
    const axis = n.RotatedAxis ?? n.PrevAxis;
    if (axis?.type === 9 && axis.listType === 6 && (axis.value as Tag[]).length === 3) {
      const v = vector(plain(axis));
      out.RotatedAxis = { ...axis, value: v.map((value) => ({ type: 6, value })) };
    }
    return out;
  }
  function transform(tag: Tag | undefined, state: State, pos: Vec): Tag | undefined {
    const n = object(tag);
    if (!table || !tag || !n || (!turns && mirror === 'none')) return tag;
    if (Object.hasOwn(table.chain, state.name) && n.Connections)
      return { ...tag, value: { ...n, Connections: mapItems(n.Connections, move) } };
    switch (table.devices[state.name]?.tool) {
      case 'arm':
        return n.InteractionPoints
          ? {
              ...tag,
              value: { ...n, InteractionPoints: mapItems(n.InteractionPoints, (t) => field(t, 'Pos')) },
            }
          : tag;
      case 'display':
        return field(tag, 'TargetOffset');
      case 'track':
        return { ...tag, value: targetTrack(n, pos) };
      case 'frog':
      case 'postbox':
        return n.Target ? { ...tag, value: { ...n, Target: port(n.Target) } } : tag;
      default:
        return tag;
    }
  }
  return { transform, shape };
}
