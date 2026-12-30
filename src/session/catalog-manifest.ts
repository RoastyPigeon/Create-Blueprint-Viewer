import { validBindings, type BindingTable } from './binding-manifest.ts';
export type Profile = Partial<Record<'x' | 'y' | 'z', number[]>>;
export interface Catalog {
  language: string;
  bindings: BindingTable | null;
  names: Record<string, string>;
  blockItems: Record<string, string>;
  structures: Record<string, Profile>;
}
const validId = (s: unknown) => typeof s === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
function record(obj: unknown, test: (id: string, entry: unknown) => boolean) {
  return (
    !!obj &&
    typeof obj === 'object' &&
    !Array.isArray(obj) &&
    Object.entries(obj).every(([id, v]) => test(id, v))
  );
}
export function readCatalog(bytes: Uint8Array, defaults?: ReadonlyMap<string, unknown>): Catalog {
  const data = JSON.parse(new TextDecoder().decode(bytes));
  if (
    !defaults ||
    !validBindings(data?.bindings, defaults) ||
    typeof data?.language !== 'string' ||
    !record(data.names, (id, s) => validId(id) && typeof s === 'string' && !!s.trim() && s.length <= 512) ||
    !record(data.blockItems, (id, item) => defaults.has(id) && validId(item)) ||
    !record(
      data.structures,
      (id, profile) =>
        defaults.has(id) &&
        record(
          profile,
          (axis, list) =>
            /^[xyz]$/.test(axis) &&
            Array.isArray(list) &&
            list.length > 0 &&
            list.length <= 64 &&
            list.every((n) => Number.isInteger(n) && n >= 1 && n <= 4096)
        ) &&
        Object.keys(profile as object).length > 0
    )
  )
    throw new Error('查看器方块库清单格式无效，请重新导出。');
  return data;
}

// The client's default stack includes dynamically composed names absent from language files.
// Keep Chinese translations when the exporting client used a different language.
export function applyCatalogNames(names: Record<string, string>, catalog?: Catalog) {
  const key = (id: string) => id.replace(':', '.');
  if (catalog) {
    for (const [id, value] of Object.entries(catalog.names)) {
      const k = key(id);
      if (catalog.language === 'zh_cn' || !(names['item.' + k] || names['block.' + k]))
        names['item.' + k] = value;
    }
    for (const [id, item] of Object.entries(catalog.blockItems)) {
      const value = names['item.' + key(item)] ?? names['block.' + key(item)];
      if (value) names['block.' + key(id)] ??= value;
    }
  }
}
