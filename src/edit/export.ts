import { exportBounds } from './blank.ts';
import { gzipSync } from 'fflate';
import { parseBlueprint, type Blueprint, type State } from '../blueprint.ts';
import { MAX_BYTES, type Tag, plain } from '../nbt.ts';
import { int, compound } from './tags.ts';
import type { Vec } from './region.ts';
import { gridKey } from '../neighborhood.ts';

type Fields = Record<string, Tag>;
const fields = (tag?: Tag): Fields => (tag?.type === 10 ? (tag.value as Fields) : {});
const list = (listType: number, value: Tag[]): Tag => ({ type: 9, listType, value });
const entries = (tag?: Tag) => (tag?.type === 9 ? (tag.value as Tag[]) : []);
const vector = (v: number[], type = 3) =>
  list(
    type,
    v.map((value) => ({ type, value }))
  );
const string = (value: string): Tag => ({ type: 8, value });

// Java DataOutput writes UTF-16 code units as modified UTF-8, including NUL and surrogate pairs.
export function encodeNBT(root: Tag) {
  let view = new DataView(new ArrayBuffer(4096)),
    size = 0;
  function reserve(n: number) {
    const at = size;
    size += n;
    if (size > MAX_BYTES) throw Error('导出超过 128 MB。');
    if (size > view.byteLength) {
      const next = new Uint8Array(Math.min(MAX_BYTES, Math.max(size, view.byteLength * 2)));
      next.set(new Uint8Array(view.buffer));
      view = new DataView(next.buffer);
    }
    return at;
  }
  const u8 = (n: number) => {
    const p = reserve(1);
    view.setUint8(p, n);
  };
  const i32 = (n: number) => {
    const p = reserve(4);
    view.setInt32(p, n);
  };
  const i64 = (n: bigint) => {
    const p = reserve(8);
    view.setBigInt64(p, n);
  };
  function text(s: string) {
    const start = reserve(2);
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c > 0 && c < 128) u8(c);
      else {
        if (c < 2048) u8(192 | (c >> 6));
        else {
          u8(224 | (c >> 12));
          u8(128 | ((c >> 6) & 63));
        }
        u8(128 | (c & 63));
      }
    }
    const count = size - start - 2;
    if (count > 65535) throw Error('NBT 文本过长。');
    view.setUint16(start, count);
  }
  function tag(t: Tag) {
    const v = t.value;
    switch (t.type) {
      case 1:
        return u8(Number(v));
      case 2: {
        const p = reserve(2);
        view.setInt16(p, Number(v));
        return;
      }
      case 3:
        return i32(Number(v));
      case 4:
        return i64(v as bigint);
      case 5: {
        const p = reserve(4);
        view.setFloat32(p, Number(v));
        return;
      }
      case 6: {
        const p = reserve(8);
        view.setFloat64(p, Number(v));
        return;
      }
      case 7:
      case 11:
      case 12: {
        const arr = v as Int8Array | Int32Array | BigInt64Array;
        i32(arr.length);
        for (const n of arr)
          if (t.type === 7) u8(Number(n));
          else if (t.type === 11) i32(Number(n));
          else i64(n as bigint);
        return;
      }
      case 8:
        return text(v as string);
      case 9: {
        const a = v as Tag[];
        u8(t.listType ?? 0);
        i32(a.length);
        for (const child of a) {
          if (child.type !== t.listType) throw Error('列表内的 NBT 类型不一致。');
          tag(child);
        }
        return;
      }
      case 10: {
        for (const [key, item] of Object.entries(v as Fields)) {
          u8(item.type);
          text(key);
          tag(item);
        }
        u8(0);
        return;
      }
      default:
        throw Error('无法写出 NBT 类型 ' + t.type);
    }
  }
  u8(10);
  text('');
  tag(root);
  return new Uint8Array(view.buffer, 0, size);
}
function paletteTag(s: State, old?: Tag): Tag {
  const value: Fields = { ...fields(old), Name: string(s.name) };
  if (Object.keys(s.properties).length)
    value.Properties = {
      type: 10,
      value: Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, string(v)])),
    };
  else delete value.Properties;
  return { type: 10, value };
}
function shifted(t: Tag | undefined, shift: Vec) {
  if (!t || !shift.some(Boolean)) return t;
  if (t.type === 11 && (t.value as Int32Array).length === 3)
    return { type: 11, value: (t.value as Int32Array).map((v, i) => v + shift[i]) };
  const items = entries(t);
  return items.length === 3
    ? list(
        t.listType!,
        items.map((c, i) => ({ ...c, value: Number(c.value) + shift[i] }))
      )
    : t;
}
export function structure(bp: Blueprint, shift: Vec, version?: number): Tag {
  const root = fields(bp.root),
    palette = entries(root.palette);
  const originals = new Map<number | string, Tag>();
  for (const record of entries(root.blocks)) {
    const pos = plain(fields(record).pos);
    if (pos) originals.set(gridKey(pos.map((n: number, i: number) => n + shift[i])), record);
  }
  const blocks = bp.blocks.map((b): Tag => {
    const value: Fields = {
      ...fields(originals.get(gridKey(b.pos))),
      state: int(b.state),
      pos: vector(b.pos),
    };
    if (b.nbt) {
      const legacy = (bp.dataVersion ?? version) === 3465;
      const data = fields(b.nbt);
      const name = bp.palette[b.state].name;
      if (legacy && b.nbt !== value.nbt && (name === 'create:belt' || data.LastKnownPos?.type === 11)) {
        const copy = { ...data };
        for (const key of ['Controller', 'LastKnownPos']) {
          const p = copy[key];
          if (p?.type !== 11) continue;
          const [x, y, z] = p.value as Int32Array;
          copy[key] = { type: 10, value: { X: int(x), Y: int(y), Z: int(z) } };
        }
        value.nbt = { type: 10, value: copy };
      } else value.nbt = b.nbt;
    } else delete value.nbt;
    return { type: 10, value };
  });
  const glue = new Set(bp.glue?.map((g) => g.entityIndex));
  const entities: Tag[] = [];
  for (const [i, record] of entries(root.entities).entries()) {
    const f = fields(record);
    // Preserve opaque and even unsupported entities. Remove only recognized glue edited by the player.
    if (fields(f.nbt).id?.value === 'create:super_glue' && !glue.has(i)) {
      const g = plain(f.nbt);
      if (
        Array.isArray(g.From) &&
        Array.isArray(g.To) &&
        g.From.length === 3 &&
        g.To.length === 3 &&
        g.From.every(
          (n: number, j: number) => Number.isFinite(n) && Number.isFinite(g.To[j]) && n !== g.To[j]
        )
      )
        continue;
    }
    const value = { ...f };
    for (const key of ['pos', 'blockPos']) if (f[key]) value[key] = shifted(f[key], shift)!;
    entities.push({ type: 10, value });
  }
  for (const g of bp.glue ?? [])
    if (g.entityIndex < 0) {
      // Create recentres the entity on the bottom face. Only blockPos is integral.
      const center = g.min.map((v, i) => (i === 1 ? v : (v + g.max[i]) / 2));
      entities.push({
        type: 10,
        value: {
          pos: vector(center, 6),
          blockPos: vector(center.map(Math.floor)),
          nbt: compound('create:super_glue', {
            From: vector(
              g.min.map((v, i) => v - center[i]),
              6
            ),
            To: vector(
              g.max.map((v, i) => v - center[i]),
              6
            ),
            Motion: vector([0, 0, 0], 6),
            Rotation: vector([0, 0], 5),
          }),
        },
      });
    }
  const value: Fields = {
    ...root,
    blocks: list(10, blocks),
    entities: list(10, entities),
    size: vector(bp.size),
    palette: list(
      10,
      bp.palette.map((s, i) => paletteTag(s, palette[i]))
    ),
  };
  const target = bp.dataVersion ?? version;
  if (!value.DataVersion && target) value.DataVersion = int(target);
  return { type: 10, value };
}
export function exportBlueprint(bp: Blueprint, shift: Vec, version?: number) {
  bp = exportBounds(bp);
  const bytes = gzipSync(encodeNBT(structure(bp, shift, version)), { level: 4 });
  const check = parseBlueprint(bytes, bp.name);
  if (
    check.blocks.length !== bp.blocks.length ||
    check.size.join() !== bp.size.join() ||
    check.entities !== bp.entities ||
    check.glue?.length !== (bp.glue?.length ?? 0)
  )
    throw Error('导出回读不一致，已停止下载。');
  return bytes;
}
