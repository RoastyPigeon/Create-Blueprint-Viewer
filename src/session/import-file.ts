import { localId } from './fingerprint.ts';
/** One origin-private file. Only a short directory is read before the player
 * accepts recovery. The ZIP/JAR payloads stay compressed and in load order. */
export interface CachedLayer {
  name: string;
  key: string;
  sha256: string;
  file: File;
  language?: boolean;
}
export interface CachedBase {
  version: string;
  layers: CachedLayer[];
}
export interface CachedImports {
  id: string;
  files: File[];
  base?: CachedBase;
  size: number;
  builtin?: string;
}

const path = 'blueprint-viewer-imports.bin';
const maxDirectory = 2 * 1024 * 1024;

export function mergeImports(previous: readonly File[], added: readonly File[]) {
  const ordered = new Map<string, File>();
  for (const file of [...previous, ...added]) {
    ordered.delete(file.name);
    ordered.set(file.name, file);
  }
  return [...ordered.values()];
}

export function encodeImports(files: readonly File[], builtin?: string, base?: CachedBase) {
  const id = localId();
  const entries = files.map(({ name, size }) => ({ name, size }));
  const layers = base?.layers.map(({ file, ...meta }) => ({ ...meta, size: file.size }));
  const header = new TextEncoder().encode(
    JSON.stringify({ id, builtin, entries, version: base?.version, layers })
  );
  if ((!files.length && !layers?.length) || header.length > maxDirectory) throw Error('资源清单过大或为空');
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, header.length, true);
  return { id, data: new Blob([length, header, ...(base?.layers.map((l) => l.file) ?? []), ...files]) };
}

export async function decodeImports(file: Blob): Promise<CachedImports> {
  const invalid = () => Error('本机资源缓存不完整');
  if (file.size < 4) throw invalid();
  const count = new DataView(await file.slice(0, 4).arrayBuffer()).getUint32(0, true);
  let offset = 4 + count;
  if (!count || count > maxDirectory || offset > file.size) throw invalid();
  const { id, builtin, entries, layers, version } = JSON.parse(await file.slice(4, offset).text());
  if (
    typeof id !== 'string' ||
    !id ||
    (builtin !== undefined && typeof builtin !== 'string') ||
    !Array.isArray(entries) ||
    (!entries.length && !layers?.length) ||
    (layers !== undefined &&
      (!builtin || typeof version !== 'string' || !Array.isArray(layers) || !layers.length))
  )
    throw invalid();
  const files: File[] = [];
  const base: CachedBase | undefined = layers ? { version, layers: [] } : undefined;
  for (const { name, key, sha256, size, language } of layers ?? []) {
    if (
      typeof name !== 'string' ||
      typeof key !== 'string' ||
      typeof sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(sha256) ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size > 256 * 1024 * 1024 ||
      offset + size > file.size ||
      (language !== undefined && typeof language !== 'boolean')
    )
      throw invalid();
    base!.layers.push({
      name,
      key,
      sha256,
      language,
      file: new File([file.slice(offset, offset + size)], name),
    });
    offset += size;
  }
  if (base && !base.layers.some((l) => !l.language)) throw invalid();
  for (const { name, size } of entries) {
    if (
      typeof name !== 'string' ||
      !/\.(jar|zip)$/i.test(name) ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      offset + size > file.size
    )
      throw invalid();
    files.push(new File([file.slice(offset, offset + size)], name));
    offset += size;
  }
  if (offset !== file.size) throw invalid();
  return { id, files, size: file.size, builtin, base };
}

function absent(error: unknown) {
  return error instanceof DOMException && error.name === 'NotFoundError';
}

export async function readImports(root: FileSystemDirectoryHandle) {
  try {
    const handle = await root.getFileHandle(path);
    return await decodeImports(await handle.getFile());
  } catch (error) {
    if (!absent(error)) throw error;
  }
}

// close() publishes a replacement at the same path, including when the new
// set is much smaller. Never remove the previous set before the import succeeds.
export async function writeImports(
  root: FileSystemDirectoryHandle,
  files: File[],
  builtin?: string,
  base?: CachedBase
) {
  const { id, data } = encodeImports(files, builtin, base);
  const handle = await root.getFileHandle(path, { create: true });
  const output = await handle.createWritable();
  try {
    await output.write(data);
    await output.close();
  } catch (error) {
    await output.abort().catch(() => {});
    throw error;
  }
  return { id, size: data.size };
}

export async function removeImports(root: FileSystemDirectoryHandle) {
  try {
    await root.removeEntry(path);
  } catch (error) {
    if (!absent(error)) throw error;
  }
}

export const importSize = (bytes: number) =>
  bytes < 1048576 ? Math.max(1, Math.ceil(bytes / 1024)) + ' KiB' : (bytes / 1048576).toFixed(1) + ' MiB';
