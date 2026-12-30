import { deadline } from '../session/deadline.ts';
import { preferences } from '../session/storage.ts';
import {
  importSize,
  mergeImports,
  readImports,
  removeImports,
  writeImports,
  type CachedImports,
  type CachedBase,
} from '../session/import-file.ts';

const preference = 'viewer.cache-imports';
const lock = 'blueprint-viewer-imports';

// Bound only reads. Never let a delayed writer outlive its exclusive lock.
async function cacheRead<T>(read: Promise<T>) {
  let timer = 0;
  try {
    return await Promise.race([
      read,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(Error('本机缓存读取超时')), 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function installImportCache(temporary: boolean, changed: () => void) {
  const toggle = document.querySelector<HTMLInputElement>('#cache-imports')!;
  const label = document.getElementById('cache-imports-info')!;
  const clear = document.querySelector<HTMLButtonElement>('#cache-imports-clear')!;
  let supported = false;
  try {
    supported = !temporary && typeof navigator.storage?.getDirectory === 'function';
  } catch {
    // Some embedded browsers deny access to the storage getter itself.
  }
  const enabled = () => supported && preferences.getItem(preference) !== 'off';
  let current: { id: string; size: number } | undefined;
  let notice = '';
  let otherSize = 0;
  const clearFailed = '清除失败，请重试或查看浏览器的站点存储设置。';
  let pending = 0;
  function paint() {
    toggle.checked = enabled();
    toggle.disabled = !supported || !!pending;
    clear.disabled = !supported || !!pending || (!current && !notice && !otherSize);
    label.textContent = !supported
      ? '当前环境无法缓存，刷新后需要重新导入。'
      : notice ||
        (otherSize
          ? '本机另有 ' + importSize(otherSize) + ' 资源缓存，可以清除。'
          : current
            ? '已缓存 ' + importSize(current.size) + ' · 仅保留当前一套'
            : enabled()
              ? '加载或导入后自动缓存，仅保留当前一套。'
              : '已关闭，刷新后需要重新导入。');
  }
  async function exclusive<T>(action: (dir: FileSystemDirectoryHandle) => Promise<T>) {
    const run = async () => action(await cacheRead(navigator.storage.getDirectory()));
    pending++;
    paint();
    try {
      return await (navigator.locks ? navigator.locks.request(lock, { signal: deadline(5000) }, run) : run());
    } finally {
      pending--;
      paint();
    }
  }
  async function forget(expected?: string) {
    if (!supported) return;
    try {
      await exclusive(async (dir) => {
        // A stale restore dialog must never erase a different tab's newer import.
        if (expected) {
          const existing = await cacheRead(readImports(dir));
          if (existing && existing.id !== expected) {
            current = undefined;
            notice = '';
            return;
          }
        }
        await removeImports(dir);
        otherSize = 0;
        current = undefined;
        notice = '';
      });
    } catch {
      notice = clearFailed;
      paint();
    }
  }
  async function setting(disable: boolean) {
    if (disable) preferences.setItem(preference, 'off');
    await forget();
    changed();
  }
  toggle.onchange = () => {
    if (!toggle.checked) void setting(true);
    else {
      preferences.removeItem(preference);
      paint();
    }
  };
  clear.onclick = () => void setting(false);
  window.addEventListener('storage', (event) => {
    if (event.key === preference) {
      if (!enabled()) current = undefined;
      paint();
    }
  });
  paint();

  return {
    get enabled() {
      return enabled();
    },
    get id() {
      return current?.id;
    },
    clear: forget,
    // Another tab (or an interrupted reload) can leave a valid file without
    // this tab holding its id. Keep the bytes visible and removable in settings.
    async inspect() {
      if (!supported || pending) return;
      try {
        await exclusive(async (dir) => {
          const file = await cacheRead(readImports(dir));
          notice = '';
          if (file?.id !== current?.id) current = undefined;
          otherSize = file && !current ? file.size : 0;
        });
      } catch {
        notice = '无法读取本机缓存，可以清除后重新导入。';
        paint();
      }
    },
    // Read the directory only. Browser File slices are resolved on demand.
    async open(id?: string, builtin?: string): Promise<CachedImports | undefined> {
      if (!id || !enabled()) return;
      try {
        return await exclusive(async (dir) => {
          const record = await cacheRead(readImports(dir));
          if (record?.id !== id || record.builtin !== builtin) return;
          current = { id, size: record.size };
          otherSize = 0;
          notice = '';
          return record;
        });
      } catch {
        // A temporary read or permission error must not erase the previous import.
        notice = '本机缓存暂时无法读取，仍可手动导入资源。';
        paint();
        return;
      }
    },
    async save(added: File[], retained: string[], builtin?: string, base?: CachedBase) {
      if (!enabled() || (!added.length && !base)) return;
      try {
        await exclusive(async (dir) => {
          if (!enabled()) return;
          otherSize = 0;
          let files: File[] = [];
          if (!base && (retained.length || builtin) && current) {
            const previous = await cacheRead(readImports(dir));
            if (previous?.id === current.id && previous.builtin === builtin) {
              files = previous.files;
              base = previous.base;
            }
          }
          const all = mergeImports(files, added);
          const names = new Set(all.map((file) => file.name));
          // The player may have cleared the cached base before adding a JAR.
          // A partial set would restore its overrides without the base.
          if (retained.some((name) => !names.has(name))) {
            current = undefined;
            notice = '当前资源未完整缓存，请一起导入基础资源和附属。';
            return;
          }
          try {
            current = await writeImports(dir, all, builtin, base);
          } catch (error) {
            // Parsing already succeeded. If publishing fails (e.g. quota), even
            // the previous file is obsolete. Remove it while still holding the lock.
            try {
              await removeImports(dir);
            } catch {
              current = undefined;
              notice = '新资源未缓存。' + clearFailed;
              return;
            }
            throw error;
          }
          notice = '';
        });
        return notice;
      } catch (err) {
        // Do not describe last visit's bytes as the resource set we just loaded.
        current = undefined;
        notice =
          err instanceof DOMException && err.name === 'QuotaExceededError'
            ? '本机空间不足，本次资源未缓存。'
            : '未能缓存，刷新后请重新导入。';
        paint();
        return notice;
      }
    },
  };
}
