import type { Tag } from '../nbt.ts';
import type { Vec } from './region.ts';
export const int = (value: number): Tag => ({ type: 3, value });
export const byte = (value: boolean): Tag => ({ type: 1, value: +value });
export const position = (p: Vec): Tag => ({ type: 11, value: Int32Array.from(p) });
export function compound(id: string, fields: Record<string, Tag>): Tag {
  return { type: 10, value: { id: { type: 8, value: id }, ...fields } };
}
