/**
 * [块] 拼音搜索
 * 负责: 判断一段拉丁字母是否按拼音匹配中文名称的一段连续文字；字典按需加载（约 53 KB gzip）
 * 接入: `textMatches(text, name, term)` 给各搜索框用；第一次遇到字母查询时调 `loadPinyin()`，加载完重新筛选
 * 依据: 每个汉字取它任一读音的非空前缀，所以全拼（lieyan）、首字母（ly）、混写（lyan、zhzh）都能搜到；多音字每个读音都算
 * 关键词: 拼音 首字母 搜索 多音字
 */
let table:Map<string,string[]>|undefined;
let loading:Promise<void>|undefined;

/** "a啊阿 ai爱…" → character → readings. */
export function parsePinyin(data:string) {
  const map = new Map<string,string[]>();
  for (const group of data.split(' ')) {
    const syllable = /^[a-z]+/.exec(group)?.[0];
    if (!syllable) continue;
    for (const ch of group.slice(syllable.length)) { const list = map.get(ch); if (list) list.push(syllable); else map.set(ch, [syllable]); }
  }
  return map;
}
export function loadPinyin():Promise<void> {
  return loading ??= import('./pinyin-data.ts').then(m => { table = parsePinyin(m.default); });
}
export const pinyinReady = () => !!table;

/** Refilter only the query that is still active after the lazy dictionary arrives. */
export function refreshPinyin(input:HTMLInputElement,update:()=>void) {
  const value=input.value;
  if(!table && /(?:^|\s)[a-z]+(?:\s|$)/i.test(value))
    void loadPinyin().then(()=>{ if(input.isConnected && input.value===value) update(); });
}
const latin = /^[a-z]+$/, cjk = /[一-鿿]/;
/** Worth a pinyin try: the term is plain letters and the name has Chinese. */
export const wantsPinyin = (name:string, term:string) => latin.test(term) && cjk.test(name);

/** Does `query` (lower-case letters) match a run of `text`? Each Chinese character takes a non-empty prefix of one of its readings; anything else matches itself. */
export function pinyinMatch(text:string, query:string, readings = table) {
  if (!readings || !query) return false;
  const chars = [...text.toLocaleLowerCase()], n = chars.length, m = query.length;
  const seen = new Uint8Array((n+1)*(m+1)); // 1 = failed already
  const from = (i:number, j:number):boolean => {
    if (j === m) return true;
    if (i === n || seen[i*(m+1)+j]) return false;
    const ch = chars[i], rs = readings.get(ch);
    if (ch === ' ') { if (from(i+1, j)) return true; }
    else if (!rs) { if (ch === query[j] && from(i+1, j+1)) return true; }
    else for (const r of rs) {
      let k = 0; while (k < r.length && j+k < m && r[k] === query[j+k]) k++;
      // Any non-empty prefix: the whole reading, the initial, zh/ch/sh, or the start of the last syllable typed.
      for (let len = k; len >= 1; len--) if (from(i+1, j+len)) return true;
    }
    seen[i*(m+1)+j] = 1; return false;
  };
  for (let i = 0; i < n; i++) if (from(i, 0)) return true;
  return false;
}

/** A search term matches the lower-cased text directly, or the name by pinyin once the dictionary is in. */
export function textMatches(text:string, name:string, term:string) {
  return text.includes(term) || (!!table && wantsPinyin(name, term) && pinyinMatch(name, term));
}
