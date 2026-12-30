import { lessonHost } from '../ponder/bridge.ts';
/** Some embedded browsers throw on resolving window.localStorage itself.
 * Keep failed writes (including deletes) authoritative for this tab only. */
export function resilientStorage(resolve: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  const volatile = new Map<string, string | null>();
  const write = (key: string, value: string | null) => {
    try {
      const storage = resolve();
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      volatile.delete(key);
    } catch {
      volatile.set(key, value);
    }
  };
  return {
    getItem(key: string) {
      if (volatile.has(key)) return volatile.get(key) ?? null;
      try {
        return resolve().getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key: string, value: string) => write(key, value),
    removeItem: (key: string) => write(key, null),
  };
}

// Lessons inherit the current theme and keys but never publish their own preferences.
function lessonStorage() {
  const values = new Map<string, string | null>();
  return {
    getItem: (key: string) =>
      values.has(key)
        ? (values.get(key) ?? null)
        : [
              'viewer.edit.keys',
              'blueprint-viewer.theme',
              'side-width',
              'side-width-book',
              'edit-tools',
            ].includes(key)
          ? globalThis.localStorage.getItem(key)
          : null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.set(key, null),
  };
}
const temporary = lessonHost && lessonStorage();
export const preferences = resilientStorage(() => temporary ?? globalThis.localStorage);
