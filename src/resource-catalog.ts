import { deadline } from './session/deadline.ts';
import type { CachedBase, CachedLayer } from './session/import-file.ts';
import { fileBytes, resourceLimit as limit } from './session/file-bytes.ts';
import { fingerprint as hash } from './session/fingerprint.ts';

export interface PresetResource {
  name: string;
  urls: string[];
  sha256?: string;
  size?: number;
  revision?: string;
}
interface Profile {
  id: string;
  version: string;
}
export interface Catalog extends Profile {
  mode: 'local' | 'hosted';
  resources: PresetResource[];
  profiles: Profile[];
  blueprints: { name: string; url: string; title?: string; description?: string }[];
  hasSchematicsDirectory?: boolean;
  language?: PresetResource;
}
export const hosted = () =>
  document.querySelector<HTMLMetaElement>('meta[name="viewer-mode"]')?.content === 'hosted';
async function response(url: string, timeout = 120000) {
  const r = await fetch(url, {
    cache: 'no-store',
    credentials: 'same-origin',
    signal: deadline(timeout),
  });
  if (!r.ok) throw new Error('无法读取内置资源（' + r.status + '）');
  return r;
}

interface RemoteFile {
  name: string;
  url: string;
  sha256: string;
  size: number;
}
function remoteFile({ name, url, size, sha256 }: RemoteFile): PresetResource {
  if (
    !url?.startsWith('https://') ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > limit ||
    !/^[a-f0-9]{64}$/.test(sha256)
  )
    throw Error('内置资源清单缺少有效校验信息');
  return { name, urls: [url], size, sha256 };
}
export function selectPreset(
  profiles: (Profile & {
    blueprints?: Catalog['blueprints'];
    resources: RemoteFile[];
    language?: RemoteFile;
  })[],
  id?: string
): Catalog {
  const p = profiles.find((item) => item.id === (id ?? 'mc1211')) ?? (id ? undefined : profiles[0]);
  if (!p?.resources.length) throw new Error('没有对应游戏版本的内置资源');
  return {
    id: p.id,
    version: p.version,
    mode: 'hosted',
    profiles: profiles.map(({ id, version }) => ({ id, version })),
    resources: p.resources.map(remoteFile),
    language: p.language && remoteFile(p.language),
    // The hosted build can offer bundled examples. Never follow arbitrary URLs from a manifest.
    blueprints: Array.isArray(p.blueprints)
      ? p.blueprints.filter(
          (item) => typeof item?.name === 'string' && /^\/blueprints\/[a-z0-9-]+\.nbt$/.test(item.url)
        )
      : [],
  };
}
export async function loadCatalog(id?: string): Promise<Catalog> {
  const local: Catalog & { languageUrl?: string; languageRevision?: string } = hosted()
    ? selectPreset((await (await response('/presets.json', 12000)).json()).profiles, id)
    : await (
        await response(
          '/api/catalog' + (id ? '?profile=' + encodeURIComponent(id) : '?default=latest'),
          12000
        )
      ).json();
  if (local.languageUrl)
    local.language = { name: '原版中文名称', urls: [local.languageUrl], revision: local.languageRevision };
  const profile = (p: Profile) => typeof p?.id === 'string' && typeof p.version === 'string' && !!p.version;
  const resource = (r: PresetResource) =>
    typeof r?.name === 'string' &&
    Array.isArray(r.urls) &&
    r.urls.length &&
    r.urls.every((url) => typeof url === 'string' && url);
  if (
    !profile(local) ||
    !Array.isArray(local.profiles) ||
    !local.profiles.every(profile) ||
    !Array.isArray(local.resources) ||
    !local.resources.length ||
    !local.resources.every(resource) ||
    (local.language && !resource(local.language)) ||
    !Array.isArray(local.blueprints) ||
    !local.blueprints.every((b) => typeof b?.name === 'string' && typeof b.url === 'string')
  )
    throw Error('内置资源清单格式异常，请重试。');
  return local;
}

type Progress = (bytes: number, expected?: number) => void;
async function download(resource: PresetResource, progress?: Progress) {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  for (const url of resource.urls) {
    const r = await response(url);
    const expected = resource.size ?? (Number(r.headers.get('content-length')) || undefined);
    if (!r.body) throw Error('文件为空');
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > (resource.size ?? limit)) {
        await reader.cancel();
        throw Error('文件超过预期大小');
      }
      parts.push(value);
      progress?.(total, expected);
    }
  }
  if (!total || (resource.size !== undefined && total !== resource.size)) throw Error('文件不完整');
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes.buffer;
}
export async function resourceBytes(resource: PresetResource, progress?: Progress) {
  const data = await download(resource, progress);
  if (resource.sha256 && (await hash(data)) !== resource.sha256)
    throw Error(resource.name + ' 文件校验不一致');
  return data;
}

export async function readLayer(layer: CachedLayer) {
  const data = await fileBytes(layer.file, limit);
  if ((await hash(data)) !== layer.sha256) throw Error('本机缓存损坏');
  return data;
}

// Only use files identified by the current catalog. Local launchers provide
// file revisions, public releases pin SHA-256. Never fetch a URL from storage.
export async function loadLayers(
  catalog: Catalog,
  previous: CachedBase | undefined,
  apply: (bytes: ArrayBuffer, name: string, language: boolean) => Promise<void>,
  progress: (name: string, index: number, total: number, bytes?: number, size?: number) => void,
  cache = true
) {
  const layers: CachedLayer[] = [];
  const list = catalog.language ? [...catalog.resources, catalog.language] : catalog.resources;
  let missingLanguage = false;
  for (const [i, r] of list.entries()) {
    const language = i === catalog.resources.length;
    const key = r.sha256 ?? (r.revision ? 'local:' + i + ':' + r.revision : '');
    const old = previous?.layers[i];
    const hit =
      key &&
      old?.key === key &&
      old.name === r.name &&
      !!old.language === language &&
      (!r.sha256 || (old.sha256 === r.sha256 && old.file.size === r.size))
        ? old
        : undefined;
    progress(r.name, i, list.length);
    try {
      const cached = hit && (await readLayer(hit).catch(() => undefined));
      const bytes =
        cached ?? (await resourceBytes(r, (n, size) => progress(r.name, i, list.length, n, size)));
      await apply(bytes, r.name, language);
      if (!cache) continue;
      layers.push(
        cached && hit
          ? hit
          : {
              name: r.name,
              key,
              language,
              sha256: r.sha256 ?? (await hash(bytes)),
              file: new File([bytes], r.name),
            }
      );
    } catch (error) {
      if (language) {
        missingLanguage = true;
        continue;
      }
      throw Error(
        r.name +
          ' 加载失败，' +
          (error instanceof TypeError ? '请检查网络或手动导入资源。' : (error as Error).message)
      );
    }
  }
  const unchanged =
    previous?.version === catalog.version &&
    previous.layers.length === layers.length &&
    layers.every((entry, i) => entry === previous.layers[i]);
  return { base: { version: catalog.version, layers }, unchanged, missingLanguage };
}
