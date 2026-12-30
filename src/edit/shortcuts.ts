import { preferences } from '../session/storage.ts';

export const batchToolName = '框选与批量修改';

export const shortcuts = {
  library: ['方块库 / 返回漫游', 'KeyE'],
  box: [batchToolName, 'KeyB'],
  walkHelp: ['漫游搭建提示', 'KeyH'],
  turn: ['顺时针转向', 'KeyR'],
  reverse: ['逆时针转向', 'Shift+KeyR'],
  remove: ['拆除 / 重选范围', 'Delete'],
  spectator: ['漫游穿墙', 'KeyV'],
  mode: ['切换选区操作', 'Tab'],
  confirm: ['确认选区 / 预览批量修改', 'Enter'],
  all: ['框选整机', 'Ctrl+KeyA'],
  copy: ['复制选区', 'Ctrl+KeyC'],
  paste: ['粘贴', 'Ctrl+KeyV'],
  undo: ['撤销', 'Ctrl+KeyZ'],
  redo: ['重做', 'Ctrl+KeyY'],
  redoAlt: ['重做（备用）', 'Ctrl+Shift+KeyZ'],
  slot1: ['快捷栏 1', 'Digit1'],
  slot2: ['快捷栏 2', 'Digit2'],
  slot3: ['快捷栏 3', 'Digit3'],
  slot4: ['快捷栏 4', 'Digit4'],
  slot5: ['快捷栏 5', 'Digit5'],
  slot6: ['快捷栏 6', 'Digit6'],
  slot7: ['快捷栏 7', 'Digit7'],
  slot8: ['快捷栏 8', 'Digit8'],
  slot9: ['快捷栏 9', 'Digit9'],
} as const;
export type EditAction = keyof typeof shortcuts;
export type Bindings = Record<EditAction, string>;
export const actions = Object.keys(shortcuts) as EditAction[];
export const defaults = () => Object.fromEntries(actions.map((a) => [a, shortcuts[a][1]])) as Bindings;
const storageKey = 'viewer.edit.keys';
type KeyInput = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>;
export function chord(e: KeyInput) {
  if (e.altKey || (e.ctrlKey && e.metaKey)) return '';
  return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.shiftKey ? 'Shift+' : '') + e.code;
}
export function allowed(key: string) {
  // Limit browser chords to common editing commands. Avoid collisions with camera and walk controls.
  if (key.startsWith('Ctrl+')) return /^Ctrl\+(Key[ACVXYZ]|Shift\+KeyZ)$/.test(key);
  if (/^(Shift\+)?Key[WASDQP]$/.test(key)) return false;
  return /^(Tab|Enter|Delete|Backspace|(Shift\+)?(Key[A-Z]|Digit\d|Numpad\d|Arrow(Left|Right|Up|Down)|BracketLeft|BracketRight|Comma|Period|Minus|Equal))$/.test(
    key
  );
}
export function usable(action: EditAction, key: string) {
  return allowed(key) && (key !== 'Ctrl+KeyA' || ['all', 'copy', 'paste'].includes(action));
}
export function decodeKeys(raw: string | null) {
  const result = defaults();
  if (!raw) return result;
  try {
    const saved = JSON.parse(raw);
    for (const a of actions) if (typeof saved?.[a] === 'string' && usable(a, saved[a])) result[a] = saved[a];
    // A player's existing bindings take precedence over a suggested help key.
    if (saved?.walkHelp === undefined) {
      const assigned = new Set(actions.filter((a) => a !== 'walkHelp').map((a) => result[a]));
      if (assigned.has(result.walkHelp)) {
        const letters = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', (letter) => 'Key' + letter);
        const free = [...letters, ...letters.map((key) => 'Shift+' + key)].find(
          (key) => usable('walkHelp', key) && !assigned.has(key)
        );
        if (free) result.walkHelp = free;
      }
    }
    return new Set(Object.values(result)).size === actions.length ? result : defaults();
  } catch {
    return result;
  }
}
let current = decodeKeys(preferences.getItem(storageKey));
export function currentKeys() {
  return { ...current };
}
export function saveKeys(keys: Bindings) {
  const raw = JSON.stringify(keys);
  current = decodeKeys(raw);
  preferences.setItem(storageKey, JSON.stringify(current));
}
export function editAction(e: KeyInput, keys = current) {
  const key = chord(e);
  return actions.find((a) => keys[a] === key);
}
export function keyName(key: string) {
  return key
    .replace(/Key|Digit/g, '')
    .replace('Numpad', '小键盘 ')
    .replace('Arrow', '方向键 ')
    .replace('BracketLeft', '[')
    .replace('BracketRight', ']')
    .replace('Comma', ',')
    .replace('Period', '.')
    .replace('Minus', '-')
    .replace('Equal', '=');
}
export const keyLabel = (action: EditAction) => keyName(current[action]);
export const slotAction = (index: number) => ('slot' + (index + 1)) as EditAction;
export const slotBadge = (index: number) =>
  keyLabel(slotAction(index))
    .replace('Shift+', '⇧')
    .replace('Ctrl+', '^')
    .replace('小键盘 ', '#')
    .replace('方向键 Left', '←')
    .replace('方向键 Right', '→')
    .replace('方向键 Up', '↑')
    .replace('方向键 Down', '↓')
    .replace('Delete', 'Del')
    .replace('Backspace', '⌫')
    .replace('Enter', '↵');
export const slotHint = () =>
  Array.from({ length: 9 }, (_, i) => current[slotAction(i)] === 'Digit' + (i + 1)).every(Boolean)
    ? '1～9'
    : '按快捷栏角标';
