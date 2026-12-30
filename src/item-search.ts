import { textMatches } from './pinyin.ts';

// Vocabulary belongs to search only. Always display, select and save the
// original registry entry, even if a pack supplies its own translation.
const nicknames = new Map<string, string[]>([
  ['create:cogwheel', ['小齿轮']],
  ['create:gearbox', ['变速箱']],
  ['create:shaft', ['传动轴']],
  ['create:mechanical_press', ['辊压机', '冲压机']],
  ['create:mechanical_mixer', ['搅拌器']],
]);

export function itemMatches(id: string, text: string, name: string, term: string) {
  if (textMatches(text, name, term)) return true;
  if (term.length < 2 || term.includes(':')) return false;
  return nicknames.get(id)?.some((alias) => textMatches(alias, alias, term)) ?? false;
}
