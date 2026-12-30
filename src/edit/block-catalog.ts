import { materialKind } from '../material-kinds.ts';
import { displayName, type BookItem } from '../recipe-book-data.ts';
export interface BlockOption extends BookItem {
  blockId: string;
  forms: string[];
}

/** Use the loaded blockstates and item registry (item models for raw JARs).
 * Search by inventory identity, retaining the canonical block ID for the preview.
 * No recipe index or eager model/texture resolution is required. */
export function blockOptions(
  paths: Iterable<string>,
  hasItem: (key: string) => boolean,
  names: Record<string, string>,
  blockItems?: Readonly<Record<string, string>>
) {
  const options = new Map<string, BlockOption>();
  for (const path of paths) {
    const match = /^assets\/([^/]+)\/blockstates\/(.+)\.json$/.exec(path);
    if (!match) continue;
    const id = match[1] + ':' + match[2];
    if (
      /^minecraft:(?:air|void_air|cave_air|structure_void|moving_piston|piston_head|water|lava|fire|soul_fire|light)$/.test(
        id
      )
    )
      continue;
    const key = materialKind({ name: id, properties: {} }, blockItems)?.itemId;
    if (!key || !hasItem(key)) continue;
    // Prefer the inventory block itself over its mounted / enclosed variants.
    const previous = options.get(key);
    const forms = previous?.forms ?? [];
    forms.push(id);
    if (previous && key !== id) continue;
    const name = displayName(key, names);
    options.set(key, {
      key,
      id: key,
      kind: 'item',
      mod: match[1],
      name,
      blockId: id,
      forms,
      text: (name + ' ' + key + ' ' + id).toLocaleLowerCase(),
      sources: 0,
      uses: 0,
      guessed: false,
      unknown: false,
    });
  }
  for (const opt of options.values()) opt.forms.sort();
  return [...options.values()].sort(
    (a, b) => Number(b.mod === 'minecraft') - Number(a.mod === 'minecraft') || a.key.localeCompare(b.key)
  );
}
