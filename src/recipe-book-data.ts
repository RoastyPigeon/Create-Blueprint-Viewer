import {stackKey,type RecipeIndex} from './recipe-index.ts';
import type {RecipeEntry,Slot,Stack} from './recipe-reader.ts';
import {machineRecipes} from './processing-efficiency.ts';
import {potionName} from './potion-mixing.ts';
import {itemMatches} from './item-search.ts';
/**
 * [块] 配方书的列表数据与筛选
 * 负责: 把配方索引变成一行一物的列表；解析搜索框（@模组、#标签、普通词）；按场景、种类、关系筛选并给出各条件的数量；配方种类的显示名和对应机器
 * 接入: `bookItems(index, names)` 建一次；`filterBook(items, query, filters, index)` 每次输入后调用；界面在 recipe-book.ts
 * 别用于: 配方本身的读取（recipe-reader.ts）
 * 依据: 资源语言文件的 item./block./fluid. 键；机械动力机器与配方种类的对应沿用 processing-efficiency.ts
 * 关键词: 配方书 搜索 筛选 前缀 模组 标签 数量 机器
 */
export type ItemKind = 'item'|'fluid'|'other';
export interface BookItem {key:string; id:string; kind:ItemKind; mod:string; name:string; text:string; sources:number; uses:number; guessed:boolean; unknown:boolean}
export type Relation = 'all'|'craftable'|'used'|'none'|'guessed'|'unknown';
export interface BookFilters {kind:ItemKind|'all'; relation:Relation; /** Scene: only these keys (blueprint, bookmarks, recent). */ only?:ReadonlySet<string>}
/** Search words: `@mod`, `#tag`, `in:type` (an ingredient of that kind of recipe), `out:type` (made by it), plain words. */
export interface Query {mods:string[]; tags:string[]; terms:string[]; ins:string[]; outs:string[]}
/** What the search and the rule groups need from the index. */
export type QueryIndex = Pick<RecipeIndex,'itemTags'|'fluidTags'> & Partial<Pick<RecipeIndex,'types'|'ofType'>>;

const itemKey = (id:string) => id.replace(':','.');
/** Display name of an item, fluid or other resource key, from the loaded language files. */
export function displayName(key:string, names:Record<string,string>) {
  const fluid = key.startsWith('fluid:'), other = !fluid && /^[a-z_]+:[^:@]+:/.test(key);
  const full = fluid ? key.slice(6) : other ? key.slice(key.indexOf(':')+1) : key;
  const potion = other ? undefined : potionName(full, names);
  if (potion) return potion;
  // Another mod's item carrying a potion ("mod:flask@minecraft:healing") is named after its item.
  const id = !fluid && !other && full.includes('@') ? full.slice(0, full.indexOf('@')) : full, k = itemKey(id);
  return (fluid ? names['fluid.'+k] ?? names['fluid_type.'+k] ?? names['block.'+k] : names['item.'+k] ?? names['block.'+k] ?? names['fluid.'+k]) ?? id;
}

export function bookItems(index:RecipeIndex, names:Record<string,string>, placed?:ReadonlySet<string>):BookItem[] {
  const guessed = new Set<string>(), unknown = new Set<string>();
  for (const r of index.recipes) {
    const flag = r.inputCertainty === 'unknown' || r.outputCertainty === 'unknown' ? unknown : r.inputCertainty === 'guessed' || r.outputCertainty === 'guessed' ? guessed : undefined;
    if (flag) for (const s of r.outputs) if (!s.tag) flag.add(stackKey(s));
  }
  const items:BookItem[] = [];
  // A blueprint can contain blocks without a recipe, including creative-only drives.
  const keys=placed?.size?new Set([...index.known,...placed]):index.known;
  for (const key of keys) {
    const fluid = key.startsWith('fluid:'), other = !fluid && /^[a-z_]+:[^:@]+:/.test(key);
    const id = fluid ? key.slice(6) : other ? key.slice(key.indexOf(':')+1) : key;
    const sources = index.sourceCount(key), uses = index.useCount(key);
    // The registry's empty fluid and the flowing twin of each fluid never appear in recipes; leave them out.
    // Create's potion fluid without its potion data is listed once per potion instead (create:potion@bottle/potion).
    if (fluid && !sources && !uses && (id === 'minecraft:empty' || id === 'create:potion' || /:flowing_|_flowing$/.test(id))) continue;
    const name = displayName(key, names);
    items.push({key, id, kind: fluid ? 'fluid' : other ? 'other' : 'item', mod: id.split(':')[0], name,
      text: (name+' '+id).toLocaleLowerCase(), sources, uses, guessed: guessed.has(key), unknown: unknown.has(key)});
  }
  // Items first, then by mod with vanilla on top, then by id.
  const order = (i:BookItem) => i.kind === 'item' ? 0 : i.kind === 'fluid' ? 1 : 2;
  return items.sort((a,b) => order(a)-order(b) || (a.mod === 'minecraft' ? 0 : 1)-(b.mod === 'minecraft' ? 0 : 1) || a.mod.localeCompare(b.mod) || a.id.localeCompare(b.id));
}

/**
 * `@create #c:ingots in:crushing iron` → mods, tags, recipe kinds, plain terms. A tag word matches every tag whose id
 * contains it (`#ingot` → c:ingots, c:ingots/iron…); a recipe-kind word every kind whose id contains it (`in:crush` → create:crushing).
 */
export function parseQuery(text:string):Query {
  const q:Query = {mods:[], tags:[], terms:[], ins:[], outs:[]};
  for (const word of text.trim().toLocaleLowerCase().split(/\s+/)) {
    if (!word) continue;
    if (word.startsWith('@') && word.length > 1) q.mods.push(word.slice(1));
    else if (word.startsWith('#') && word.length > 1) q.tags.push(word.slice(1));
    else if (/^in:./.test(word)) q.ins.push(word.slice(3));
    else if (/^out:./.test(word)) q.outs.push(word.slice(4));
    else q.terms.push(word);
  }
  return q;
}
// Keys taking part in each recipe kind, per index: ingredients and products, tags expanded.
const kindKeys = new WeakMap<object, Map<string,{ins:Set<string>; outs:Set<string>}>>();
function recipeKindKeys(index:QueryIndex, type:string) {
  let byType = kindKeys.get(index); if (!byType) kindKeys.set(index, byType = new Map());
  let sets = byType.get(type);
  if (!sets) {
    sets = {ins:new Set(), outs:new Set()};
    const expand = (st:Stack, into:Set<string>) => {
      if (!st.tag) into.add(stackKey(st));
      else if (!st.kind) for (const id of (st.fluid ? index.fluidTags : index.itemTags).members(st.id)) into.add(stackKey({id, fluid:st.fluid}));
    };
    for (const r of index.ofType?.(type) ?? []) {
      for (const slot of r.inputs) for (const st of slot.options) expand(st, sets.ins);
      for (const st of r.outputs) expand(st, sets.outs);
    }
    byType.set(type, sets);
  }
  return sets;
}
/** Keys that are an ingredient (`in`) or a product (`out`) of any recipe kind whose id contains the word. */
function kindTest(index:QueryIndex, word:string, side:'ins'|'outs') {
  const types = (index.types?.() ?? []).map(t => t.type).filter(t => t === word || t.includes(word));
  const sets = types.map(t => recipeKindKeys(index, t)[side]);
  return (i:BookItem) => sets.some(s => s.has(i.key));
}
/** A tag word's members: items or fluids of every tag whose id contains it. */
function tagTest(index:QueryIndex, word:string) {
  const union = (tags:Pick<RecipeIndex['itemTags'],'names'|'members'>) => {
    const set = new Set<string>();
    for (const tag of tags.names()) if (tag === word || tag.includes(word)) for (const id of tags.members(tag)) set.add(id);
    return set;
  };
  const items = union(index.itemTags), fluids = union(index.fluidTags);
  return (i:BookItem) => i.kind === 'fluid' ? fluids.has(i.id) : items.has(i.id);
}
/**
 * The query as tests: `rest` checks words, tags and recipe kinds; `mod` checks the mods (kept apart so the mod list
 * can count what each mod would leave). Search and rule groups both use it.
 */
export function queryTests(query:Query, index:QueryIndex) {
  const tests = [...query.tags.map(w => tagTest(index, w)), ...query.ins.map(w => kindTest(index, w, 'ins')), ...query.outs.map(w => kindTest(index, w, 'outs'))];
  const rest = (i:BookItem) => query.terms.every(t => itemMatches(i.id, i.text, i.name, t)) && tests.every(has => has(i));
  const mod = (i:BookItem) => !query.mods.length || query.mods.some(m => i.mod === m || i.mod.startsWith(m));
  return {rest, mod};
}
/** Adds the token when missing, removes it when present; keeps the rest of the text. */
export function toggleToken(text:string, token:string) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const at = words.findIndex(w => w.toLocaleLowerCase() === token.toLocaleLowerCase());
  if (at >= 0) words.splice(at, 1); else words.push(token);
  return words.join(' ')+(words.length ? ' ' : '');
}

const relationTest:Record<Relation,(i:BookItem)=>boolean> = {
  all: () => true, craftable: i => i.sources > 0, used: i => i.uses > 0, none: i => !i.sources && !i.uses,
  guessed: i => i.guessed, unknown: i => i.unknown,
};
export interface BookResult {items:BookItem[]; mods:{mod:string;count:number}[]; kinds:Record<ItemKind|'all',number>; relations:Record<Relation,number>}

/** Filters the list; each facet's counts apply every other condition, so a choice shows what it would leave. */
export function filterBook(all:readonly BookItem[], query:Query, filters:BookFilters, index:QueryIndex):BookResult {
  const {rest, mod:modOk} = queryTests(query, index);
  const base = all.filter(i => (!filters.only || filters.only.has(i.key)) && rest(i));
  const kindOk = (i:BookItem) => filters.kind === 'all' || i.kind === filters.kind;
  const relationOk = relationTest[filters.relation];
  const mods = new Map<string,number>(), kinds = {all:0,item:0,fluid:0,other:0}, relations = {all:0,craftable:0,used:0,none:0,guessed:0,unknown:0};
  const items:BookItem[] = [];
  for (const i of base) {
    const m = modOk(i), k = kindOk(i), r = relationOk(i);
    if (k && r) mods.set(i.mod, (mods.get(i.mod) ?? 0)+1);
    if (m && r) { kinds.all++; kinds[i.kind]++; }
    if (m && k) for (const rel of Object.keys(relations) as Relation[]) if (relationTest[rel](i)) relations[rel]++;
    if (m && k && r) items.push(i);
  }
  return {items, kinds, relations, mods: [...mods].map(([mod, count]) => ({mod, count})).sort((a,b) => b.count-a.count || a.mod.localeCompare(b.mod))};
}

/** Common `c:` (1.21) or `forge:` (1.20.1) tags without a slash, largest first: ingots, ores, dusts… */
export function commonTags(index:Pick<RecipeIndex,'itemTags'>, limit=14) {
  return [...index.itemTags.names()].filter(t => /^(?:c|forge):[a-z_]+$/.test(t))
    .map(tag => ({tag, count: index.itemTags.members(tag).size})).filter(t => t.count > 1)
    .sort((a,b) => b.count-a.count).slice(0, limit);
}

// A full slot has a 32 CSS pixel image. Bound GPU and cache cost on extreme zoom.
export const recipeSlotPixels = (scale:number) => Math.max(16, Math.min(96, Math.round(32 * scale)));

// The first input is the base block. Rotating tag icons alone easily confuse logs and wood.
export function baseMaterial(r:RecipeEntry, names:Record<string,string>) {
  if (r.type !== 'create:item_application' && r.type !== 'create:deploying') return;
  const options = r.inputs[0]?.options;
  if (options?.length !== 1) return;
  const s = options[0];
  if (!s.tag || s.fluid || s.kind) return;
  const key = s.id.replace(/[:/]/g, '.');
  // Both loaders use these tags. Some language packs only supply English for them.
  const label = /^(forge|c):stripped_logs$/.test(s.id) ? '去皮原木'
    : /^(forge|c):stripped_woods?$/.test(s.id) ? '去皮木头'
    : names['tag.item.'+key] ?? names['tag.block.'+key] ?? '#'+s.id;
  return {label, tag:'#'+s.id};
}

export interface TagView {ids:string[]; /** How the members were found when the resources don't define the tag. */ guess?:{how:'alias'; from:string}|{how:'name'}}
/**
 * Members of a tag for showing. A tag the loaded resources don't define (a pack loaded without the loader's
 * jar, say) falls back to the same path under `c`, `forge` or `minecraft`, then to an item named like the
 * singular path (`c:eggs` → `minecraft:egg`). Fallbacks are marked as guesses.
 */
export function tagView(tags:{has(tag:string):boolean; members(tag:string):ReadonlySet<string>}, tag:string, exists:(id:string)=>boolean):TagView {
  const own = [...tags.members(tag)];
  if (own.length || tags.has(tag)) return {ids:own};
  const path = tag.slice(tag.indexOf(':')+1);
  for (const ns of ['c', 'forge', 'minecraft']) {
    const alias = ns+':'+path;
    if (alias === tag || !tags.has(alias)) continue;
    const ids = [...tags.members(alias)];
    if (ids.length) return {ids, guess:{how:'alias', from:alias}};
  }
  if (!path.includes('/')) {
    const singular = [path, path.replace(/ies$/, 'y'), path.replace(/es$/, ''), path.replace(/s$/, '')];
    const id = [...new Set(singular)].map(p => 'minecraft:'+p).find(exists);
    if (id) return {ids:[id], guess:{how:'name'}};
  }
  return {ids:[]};
}

const vanillaTypes:Record<string,{label:string;machines:string[]}> = {
  crafting:{label:'合成', machines:['crafting_table']}, smelting:{label:'熔炼', machines:['furnace']},
  blasting:{label:'高炉熔炼', machines:['blast_furnace']}, smoking:{label:'烟熏', machines:['smoker']},
  campfire_cooking:{label:'营火烹饪', machines:['campfire','soul_campfire']}, stonecutting:{label:'切石', machines:['stonecutter']},
  smithing:{label:'锻造台', machines:['smithing_table']}, brewing:{label:'酿造台', machines:['brewing_stand']},
  // Serializer names, which resource packs (not world exports) use as the type
  crafting_shaped:{label:'有序合成', machines:['crafting_table']}, crafting_shapeless:{label:'无序合成', machines:['crafting_table']},
  crafting_transmute:{label:'合成', machines:['crafting_table']}, crafting_decorated_pot:{label:'特殊合成', machines:['crafting_table']},
  smithing_transform:{label:'锻造台', machines:['smithing_table']}, smithing_trim:{label:'锻造台纹饰', machines:['smithing_table']},
};
const vanilla = (path:string) => vanillaTypes[path] ?? (path.startsWith('crafting_special_') ? {label:'特殊合成', machines:['crafting_table']} : undefined);
/**
 * Every way to run a recipe type, for the card's "熔炉 · 鼓风机 + 熔岩" line. Create's encased fan runs vanilla
 * smelting and blasting recipes through lava and smoking recipes through fire, so these are one recipe kind, not two.
 */
const fanMedia:Record<string,string> = {'minecraft:smelting':'熔岩', 'minecraft:blasting':'熔岩', 'minecraft:smoking':'火', 'create:splashing':'水', 'create:haunting':'灵魂火'};
const createLabels:Record<string,string> = {'create:axe_stripping':'斧头剥皮', 'create:splashing':'洗涤', 'create:haunting':'缠魂', 'create:cutting':'切削', 'create:compacting':'塑形', 'create:filling':'注液', 'create:emptying':'分液'};
const createLangKeys:Record<string,string> = {cutting:'sawing', compacting:'packing', filling:'spout_filling', emptying:'draining', splashing:'fan_washing', haunting:'fan_haunting'};
/** The controller is the crushing wheels' hidden middle block, not something players place. */
const machineSkip = new Set(['crushing_wheel_controller']);
const basinTypes = new Set(['create:mixing', 'create:compacting']);
/** Blocks shown as icons on a recipe card: the stations and machines that run the type. */
export function methodMachines(type:string) {
  return machinesFor(type).filter(id => id !== type && !machineSkip.has(id.split(':')[1]));
}
/** Crafting-table types: their cards draw a 3×3 grid, shapeless ones included. */
const craftingGridTypes = new Set(['minecraft:crafting', 'minecraft:crafting_shaped', 'minecraft:crafting_shapeless', 'minecraft:crafting_transmute']);
/**
 * The nine cells of a crafting-table recipe, or undefined when it is not one (or does not fit 3×3). Shaped patterns
 * start at the top left; shapeless ingredients fill 2 wide up to 4 of them, else 3 wide, as JEI lays them out.
 */
export function craftGrid(r:{type:string; inputs:readonly Slot[]; grid?:{width:number;height:number}}):Slot[]|undefined {
  if (!craftingGridTypes.has(r.type) || !r.inputs.length) return;
  const cells:Slot[] = Array.from({length:9}, () => ({options:[]}));
  if (r.grid) {
    const {width, height} = r.grid;
    if (width > 3 || height > 3 || r.inputs.length !== width*height) return;
    r.inputs.forEach((s, i) => { cells[Math.floor(i/width)*3+i%width] = s; });
    return cells;
  }
  if (r.inputs.length > 9) return;
  const w = r.inputs.length <= 1 ? 1 : r.inputs.length <= 4 ? 2 : 3;
  r.inputs.forEach((s, i) => { cells[Math.floor(i/w)*3+i%w] = s; });
  return cells;
}
export function typeMethods(type:string, names:Record<string,string>, createLoaded=true) {
  const [ns, path] = type.split(':');
  const block = (id:string) => names['block.'+id.replace(':','.')] ?? id.split(':')[1];
  const list:string[] = ns === 'minecraft' ? (vanilla(path)?.machines ?? []).map(m => block('minecraft:'+m)) : [];
  if (createLoaded && fanMedia[type]) list.push(block('create:encased_fan')+' + '+fanMedia[type]);
  if (type === 'create:axe_stripping') list.push('手持斧头右键（手动）');
  if (type === 'create:sandpaper_polishing') list.push('手持砂纸', block('create:deployer')+' + 砂纸');
  // Other mods' types (deploying, mixing…): name the Create machines that run them, so "使用" says which block.
  else if (ns !== 'minecraft' && !fanMedia[type] && type !== 'create:axe_stripping')
    for (const [m, types] of Object.entries(machineRecipes)) if (types.includes(type) && !machineSkip.has(m))
      list.push(block('create:'+m)+(basinTypes.has(type) ? ' + '+block('create:basin') : ''));
  return list;
}
/** Name of a recipe type from the language files (Create, JEI/EMI keys), else a readable id. */
export function typeLabel(type:string, names:Record<string,string>) {
  const [ns, path] = type.split(':');
  if (ns === 'minecraft' && vanilla(path)) return vanilla(path)!.label;
  // Create names some categories differently from their recipe types (its own lang keys).
  if (ns === 'create' && names['create.recipe.'+(createLangKeys[path] ?? path)]) return names['create.recipe.'+(createLangKeys[path] ?? path)];
  if (createLabels[type]) return createLabels[type];
  for (const key of [`${ns}.recipe.${path}`, `recipe.${ns}.${path}`, `${ns}.jei.category.${path}`, `jei.${ns}.${path}`, `emi.category.${ns}.${path}`, `gui.jei.category.${path}`, `block.${ns}.${path}`])
    if (names[key]) return names[key];
  return path.replace(/[_/]/g, ' ');
}
/** Blocks that run this recipe type: vanilla stations, Create machines, else a block named like the type. */
export function machinesFor(type:string) {
  const [ns, path] = type.split(':');
  const list = new Set<string>([type]);
  if (ns === 'minecraft') for (const m of vanilla(path)?.machines ?? []) list.add('minecraft:'+m);
  for (const [machine, types] of Object.entries(machineRecipes)) if (types.includes(type)) list.add('create:'+machine);
  return [...list];
}

// ---------- 排序 ----------
export type SortBy = 'default'|'name'|'blueprint'|'sources'|'uses'|'mod';
export const sortLabels:Record<SortBy,string> = {default:'默认', name:'名称', blueprint:'蓝图相关', sources:'做法多少', uses:'用途多少', mod:'模组'};
const collator = new Intl.Collator('zh-Hans-CN-u-co-pinyin', {numeric:true, sensitivity:'base'});
/**
 * Orders a filtered list. `default` keeps the order it was given (vanilla first then by mod and id; recent or
 * favorites keep theirs). Counts and blueprint relevance put the most first, names go by pinyin; `reverse` flips
 * whichever order is chosen. Ties keep the given order.
 */
export function sortBook(list:readonly BookItem[], by:SortBy, reverse:boolean, relevance?:(key:string)=>number, search = ""):BookItem[] {
  const out = [...list];
  const cmp:((a:BookItem,b:BookItem)=>number)|undefined =
    by === 'name' ? (a,b) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id)
    : by === 'mod' ? (a,b) => (a.mod === 'minecraft' ? 0 : 1)-(b.mod === 'minecraft' ? 0 : 1) || a.mod.localeCompare(b.mod) || collator.compare(a.name, b.name)
    : by === 'sources' ? (a,b) => b.sources-a.sources
    : by === 'uses' ? (a,b) => b.uses-a.uses
    : by === 'blueprint' && relevance ? (a,b) => relevance(b.key)-relevance(a.key)
    : undefined;
  if (cmp) out.sort(cmp);
  if (reverse) out.reverse();
  const needle=search.trim().toLowerCase();
  if (needle && by==='default') {
    const exact=(item:BookItem)=>item.name.toLowerCase()===needle || item.id===needle || item.id.split(':')[1]===needle;
    const hits:BookItem[]=[],others:BookItem[]=[];
    for(const item of out)(exact(item)?hits:others).push(item);
    return hits.concat(others);
  }
  return out;
}

// ---------- 收藏夹 ----------
export interface Folder {name:string; keys:string[]}
/** Saved folders, or one folder 收藏 holding the bookmarks of older versions. */
export function readFolders(raw:unknown, legacy:string[]):Folder[] {
  const list = Array.isArray(raw) ? raw.flatMap(f => typeof f?.name === 'string' && Array.isArray(f.keys) ? [{name:f.name as string, keys:(f.keys as unknown[]).filter((k):k is string => typeof k === 'string')}] : []) : [];
  return list.length ? list : [{name:'收藏', keys:[...legacy]}];
}
/** Adds the key to the front of the folder, or takes it out. */
export function toggleInFolder(folders:readonly Folder[], at:number, key:string):Folder[] {
  return folders.map((f, i) => i !== at ? f : {name:f.name, keys:f.keys.includes(key) ? f.keys.filter(k => k !== key) : [key, ...f.keys]});
}
/** Puts the key at the front of the folder if it isn't there yet; a folder that has it stays as it is. */
export function addToFolder(folders:readonly Folder[], at:number, key:string):Folder[] {
  return folders[at]?.keys.includes(key) ? [...folders] : toggleInFolder(folders, at, key);
}
/** A name no other folder has: 收藏夹 2, 收藏夹 3… */
export function freeFolderName(folders:readonly {name:string}[], wanted:string, except?:number) {
  const base = wanted.trim() || '收藏夹', taken = new Set(folders.filter((_, i) => i !== except).map(f => f.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

// ---------- 规则分类 ----------
/** 名称包含 / 模组是 / 带标签 / 是某类配方的原料 / 由某类配方做出. Each is one search word, so rules and search match alike. */
export type RuleKind = 'name'|'mod'|'tag'|'in'|'out';
export interface Rule {kind:RuleKind; value:string}
/** 满足任一 / 全部满足 / 排除（一条都不满足）, as Create's attribute filter. */
export type RuleMode = 'any'|'all'|'none';
export interface RuleGroup {name:string; mode:RuleMode; rules:Rule[]}
export const ruleKindLabels:Record<RuleKind,string> = {name:'名称包含', mod:'模组是', tag:'带标签', in:'可被加工', out:'可被做出'};
export const ruleModeLabels:Record<RuleMode,string> = {any:'满足任一', all:'全部满足', none:'排除（都不满足）'};
const ruleWord = (r:Rule) => { const v = r.value.trim().toLocaleLowerCase().replace(/^[@#]/, ''); return r.kind === 'mod' ? '@'+v : r.kind === 'tag' ? '#'+v : r.kind === 'in' ? 'in:'+v : r.kind === 'out' ? 'out:'+v : v; };
/** A rule as the search words it stands for. A name rule of several words needs all of them. */
export function ruleQuery(r:Rule):Query {
  if (r.kind === 'name') return {...parseQuery(''), terms:r.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)};
  return parseQuery(ruleWord(r));
}
const blank = (r:Rule) => !r.value.trim().replace(/^[@#]/, '');
/** Item test of a rule group. Blank rules are skipped; a group with no rules holds nothing. */
export function groupTest(g:RuleGroup, index:QueryIndex) {
  const tests = g.rules.filter(r => !blank(r)).map(r => { const t = queryTests(ruleQuery(r), index); return (i:BookItem) => t.mod(i) && t.rest(i); });
  if (!tests.length) return () => false;
  return g.mode === 'all' ? (i:BookItem) => tests.every(t => t(i)) : g.mode === 'none' ? (i:BookItem) => !tests.some(t => t(i)) : (i:BookItem) => tests.some(t => t(i));
}
/** The search box's words as rules, for starting a group from a search. */
export function queryRules(q:Query):Rule[] {
  return [...q.terms.map(v => ({kind:'name' as const, value:v})), ...q.mods.map(v => ({kind:'mod' as const, value:v})), ...q.tags.map(v => ({kind:'tag' as const, value:v})),
    ...q.ins.map(v => ({kind:'in' as const, value:v})), ...q.outs.map(v => ({kind:'out' as const, value:v}))];
}
export function readRuleGroups(raw:unknown):RuleGroup[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(g => typeof g?.name !== 'string' || !Array.isArray(g.rules) ? [] : [{name:g.name as string, mode:(g.mode in ruleModeLabels ? g.mode : 'any') as RuleMode,
    rules:(g.rules as unknown[]).flatMap(r => { const x = r as Rule|null; return x && typeof x.value === 'string' && x.kind in ruleKindLabels ? [{kind:x.kind, value:x.value}] : []; })}]);
}
