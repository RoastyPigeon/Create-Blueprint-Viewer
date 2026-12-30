import { Decompress } from 'fflate';

export interface Tag { type: number; value: number | bigint | string | Tag[] | Record<string, Tag> | Int8Array | Int32Array | BigInt64Array; listType?: number }
export const MAX_BYTES = 128 * 1024 * 1024;
export function unpack(input: Uint8Array): Uint8Array {
  if (input.length > MAX_BYTES) throw new Error('文件过大，第一版最多读取 128 MB。');
  if (input[0] === 10) return input;
  const chunks: Uint8Array[] = []; let size = 0;
  const stream = new Decompress((chunk) => { size += chunk.length; if (size > MAX_BYTES) throw new Error('解压后超过 128 MB，已停止读取。'); chunks.push(chunk); });
  for (let i = 0; i < input.length; i += 4096) stream.push(input.subarray(i, i + 4096), i + 4096 >= input.length);
  const out = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}
export function readNBT(input: Uint8Array): { name: string; root: Tag } {
  const data = unpack(input); const view = new DataView(data.buffer, data.byteOffset, data.byteLength); let p = 0; let count = 0;
  function take(n: number) { if (n < 0 || p + n > data.length) throw new Error('蓝图数据不完整或长度无效。'); const at = p; p += n; return at; }
  const u8 = () => view.getUint8(take(1)); const i32 = () => view.getInt32(take(4));
  function string() { const n = view.getUint16(take(2)); const bytes = data.subarray(take(n), p); // Java modified UTF-8, including surrogate pairs.
    let result = ''; for (let i = 0; i < bytes.length;) { const a = bytes[i++]; if (a < 128) result += String.fromCharCode(a); else if ((a & 224) === 192) { if (i >= bytes.length) throw new Error('字符串损坏'); result += String.fromCharCode(((a & 31) << 6) | (bytes[i++] & 63)); } else if ((a & 240) === 224) { if (i + 1 >= bytes.length) throw new Error('字符串损坏'); result += String.fromCharCode(((a & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63)); } else throw new Error('不支持的 NBT 字符编码'); } return result;
  }
  function length(width = 1) { const n = i32(); if (n < 0 || n > 2_000_000 || n * width > data.length - p) throw new Error('NBT 数组长度无效或超出查看范围。'); return n; }
  function tag(type: number, depth: number): Tag {
    if (++count > 4_000_000 || depth > 128) throw new Error('NBT 结构过于复杂。');
    switch (type) {
      case 1: return { type, value: view.getInt8(take(1)) };
      case 2: return { type, value: view.getInt16(take(2)) };
      case 3: return { type, value: i32() };
      case 4: return { type, value: view.getBigInt64(take(8)) };
      case 5: return { type, value: view.getFloat32(take(4)) };
      case 6: return { type, value: view.getFloat64(take(8)) };
      case 7: { const n = length(); return { type, value: new Int8Array(data.slice(take(n), p).buffer) }; }
      case 8: return { type, value: string() };
      case 9: { const listType = u8(), n = length(); if (!listType && n) throw new Error('无效的 NBT 列表'); return { type, listType, value: Array.from({ length: n }, () => tag(listType, depth + 1)) }; }
      case 10: { const value: Record<string, Tag> = Object.create(null); for (;;) { const t = u8(); if (!t) break; const key = string(); if (Object.hasOwn(value, key)) throw new Error('NBT 包含重复字段'); value[key] = tag(t, depth + 1); } return { type, value }; }
      case 11: { const n = length(4); return { type, value: Int32Array.from({ length: n }, () => i32()) }; }
      case 12: { const n = length(8); return { type, value: BigInt64Array.from({ length: n }, () => view.getBigInt64(take(8))) }; }
      default: throw new Error(`未知 NBT 类型：${type}`);
    }
  }
  if (u8() !== 10) throw new Error('需要 Java 版结构 NBT 蓝图，不支持此文件格式。');
  const name = string(), root = tag(10, 0);
  if (p !== data.length) throw new Error('NBT 末尾有额外数据，无法确认格式。');
  return { name, root };
}
export function plain(tag: Tag | undefined): any {
  if (!tag) return undefined;
  if (tag.type === 10) return Object.fromEntries(Object.entries(tag.value as Record<string, Tag>).map(([k, v]) => [k, plain(v)]));
  if (tag.type === 9) return (tag.value as Tag[]).map(plain);
  return tag.value;
}
