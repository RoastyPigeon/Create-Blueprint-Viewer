import { preferences } from '../session/storage.ts';
export const readMap = <T>(key: string): Record<string, T> => {
  try {
    const v = JSON.parse(preferences.getItem(key) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};
export const writeMap = (key: string, v: object) => {
  try {
    preferences.setItem(key, JSON.stringify(v));
  } catch {
    /* Session only. */
  }
};
