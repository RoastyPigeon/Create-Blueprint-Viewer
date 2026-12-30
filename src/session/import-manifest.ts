import { readCatalog } from './catalog-manifest.ts';
import { readRecipes, recipePath } from '../processing-efficiency.ts';
type Snapshot = { source: 'world' | 'client'; count: number; skipped: number };

/** Validate the entire exported manifest before replacing the active instance. */
export function parseManifest<T>(files: Map<string, T>, read: (path: string) => Uint8Array | undefined) {
  const snapshot = read('blueprint-viewer/defaults.json');
  let imported: Map<string, Record<string, string>> | undefined;
  if (snapshot) {
    const raw = JSON.parse(new TextDecoder().decode(snapshot));
    if (!files.has('version.json') || !raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new Error('查看器资源包的注册表格式无效。');
    imported = new Map();
    for (const [id, fields] of Object.entries(raw)) {
      if (
        !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id) ||
        !fields ||
        typeof fields !== 'object' ||
        Array.isArray(fields) ||
        !Object.entries(fields).every(([k, v]) => /^[a-z0-9_]+$/.test(k) && typeof v === 'string')
      )
        throw new Error('查看器资源包包含无效的方块状态。');
      imported.set(id, fields as Record<string, string>);
    }
    files.delete('blueprint-viewer/defaults.json');
  }
  const stateTable = (path: string, name: string, max: number) => {
    const table = new Map<string, number | Record<string, number>>(),
      file = read(path);
    if (!file) return table;
    const raw = JSON.parse(new TextDecoder().decode(file));
    const valid = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= -1 && n <= max;
    if (!imported || !raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new Error('查看器' + name + '格式无效。');
    for (const [id, entry] of Object.entries(raw)) {
      if (
        !imported.has(id) ||
        !(
          valid(entry) ||
          (entry && typeof entry === 'object' && !Array.isArray(entry) && Object.values(entry).every(valid))
        )
      )
        throw new Error('查看器' + name + '包含无效状态。');
      table.set(id, entry as number | Record<string, number>);
    }
    files.delete(path);
    return table;
  };
  const table = stateTable('blueprint-viewer/conduction-v1.json', '导电表', 127),
    solid = stateTable('blueprint-viewer/solid-sides-v1.json', '实心面表', 63);
  let recipeInfo: Snapshot | undefined;
  let worldRecipes: ReturnType<typeof readRecipes> | undefined;
  const recipeManifest = read('blueprint-viewer/recipes-v1.json');
  if (recipeManifest) {
    const info = JSON.parse(new TextDecoder().decode(recipeManifest));
    if (
      !imported ||
      !['world', 'client'].includes(info?.source) ||
      !Number.isSafeInteger(info.count) ||
      info.count < 0 ||
      !Number.isSafeInteger(info.skipped) ||
      info.skipped < 0
    )
      throw new Error('查看器配方清单格式无效。');
    worldRecipes = readRecipes(
      new Map([...files.keys()].filter((path) => recipePath.test(path)).map((path) => [path, read(path)!]))
    );
    if (worldRecipes.length !== info.count) throw new Error('导出的配方清单不完整，请重新导出。');
    recipeInfo = info;
    files.delete('blueprint-viewer/recipes-v1.json');
  }
  const path = 'blueprint-viewer/catalog-v2.json',
    bytes = read(path);
  const catalog = bytes ? readCatalog(bytes, imported) : undefined;
  files.delete(path);
  return { imported, table, solid, recipeInfo, worldRecipes, catalog };
}
