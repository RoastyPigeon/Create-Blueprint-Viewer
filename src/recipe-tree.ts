import {stackKey} from './recipe-index.ts';
import type {RecipeEntry,Slot} from './recipe-reader.ts';
/**
 * [块] 配方树（计算）
 * 负责: 从一个物品往下展开配方，做法由玩家选（本树选的、设为默认的、书签、蓝图选用、唯一做法才自动展开）；同机器同产物只差一格原料的配方合并成一项；标签和合并后的原料多选一；产物份数；每步整数次数、剩余；循环检测；合计；单线链判断
 * 接入: `buildTree(src, key, batches, prefs)` 得到树；`treeTotals(root)` 合计；`chainOf(node)` 判断能否折叠；`sourcesFor(src, key, prefs)` 给做法列表用
 * 别用于: 界面（recipe-tree-view.ts）、效率模式的速率（以后在这棵树上按小数算）
 * 依据: docs/RECIPE-BOOK.md「配方树」（2026-12-05 按 EMI 改定）；序列组装的步骤由 recipe-reader.ts 读出
 * 关键词: 配方树 做法 选择 设为默认 书签 变种合并 多选一 标签 份数 剩余 循环检测 原材料 副产物 序列组装
 */
export interface TreeSource {
  sources(key:string):readonly RecipeEntry[];
  /** Book keys of a tag's members (the book's fallbacks for tags the resources lack included). */
  members(tag:string, fluid:boolean):string[];
  /** How many recipes use the item: common materials (ingots) have many, end products (tools) few. */
  uses(key:string):number;
  /** Mined or gathered (stone, ores, logs…; see `naturalTags`): never expanded by itself. */
  natural?(key:string):boolean;
}
/** Common tags of things taken from the world, 1.21 `c:` and 1.20.1 `forge:` names, plus vanilla's. */
export const naturalTags = ['c:stones','forge:stone','c:cobblestones','forge:cobblestone','c:ores','forge:ores','c:raw_materials','forge:raw_materials',
  'c:sands','forge:sand','c:gravels','forge:gravel','c:netherracks','forge:netherrack','c:obsidians','forge:obsidian','c:end_stones','forge:end_stones',
  'minecraft:logs','minecraft:base_stone_overworld','minecraft:base_stone_nether','minecraft:dirt','minecraft:sand','minecraft:leaves','minecraft:saplings'];
/**
 * Picks, by item key (a recipe id, or "" to provide it directly) and by choice-slot key (a member key).
 * `local`: this tree only; `saved`: 设为默认, every tree.
 */
export interface TreePrefs {
  local(key:string):string|undefined;
  saved(key:string):string|undefined;
  /** Recipes chosen for machines of the open blueprint. */
  blueprint:ReadonlySet<string>;
  /** Bookmarked recipes. */
  marks:ReadonlySet<string>;
}
/** A recipe in the tree: a real one, or several merged (same machine and products, one slot differing). */
export type TreeRecipe = RecipeEntry & {variants?:readonly RecipeEntry[]};
/** How the node's recipe was chosen. */
export type Via = 'local'|'saved'|'mark'|'blueprint'|'only';
/**
 * Why a node has no children: raw (nothing makes it), unresolved (nobody picked a way), provided (the player said so),
 * cycle (an ancestor), limit (the tree got too big).
 */
export type Stop = 'raw'|'unresolved'|'provided'|'cycle'|'limit';
/** A slot that takes one of several things (a tag, merged variants, alternatives). */
export interface TreeChoice {seg:string; tag?:string; members:string[]; at:number}
export interface TreeNode {
  /** Keys from the root down, joined by ">"; a choice slot uses its seg so the member doesn't change it. */
  path:string; key:string; amount:number;
  choice?:TreeChoice;
  /** Ways to make it, for the list: bookmarks first. */
  recipes:readonly TreeRecipe[];
  recipe?:TreeRecipe; via?:Via;
  /** Whole runs of the recipe. */
  crafts:number;
  stop?:Stop; children:TreeNode[];
  /** Other outputs, chances included. */
  byproducts:{key:string; amount:number}[];
  /** Made beyond what was needed, because runs are whole. */
  leftover:number;
  natural:boolean;
  /** Shown folded (see foldTree): the steps inside; children are then what goes in, byproducts those of every step. */
  /** Shown expanded although an ancestor is folded (the player kept this branch open). */
  kept?:boolean;
  fold?:{steps:TreeNode[]; name?:string; leftovers:{key:string; amount:number}[]};
}

const sep = '>';
export const segment = (path:string) => path.slice(path.lastIndexOf(sep)+1);
const derived = new Set(['shapeless','packing','stripping','emptying']);
const certaintyRank = (r:RecipeEntry) => r.inputCertainty === 'unknown' || r.outputCertainty === 'unknown' ? 2 : r.inputCertainty === 'guessed' || r.outputCertainty === 'guessed' ? 1 : 0;

/** The one key every non-empty slot asks for, if they all ask for the same thing. */
function soleInput(src:TreeSource, r:RecipeEntry):string|undefined {
  let only:string|undefined;
  for (const slot of r.inputs) {
    if (!slot.options.length) continue;
    const keys = slotKeys(src, slot);
    if (keys.length !== 1 || (only && only !== keys[0])) return;
    only = keys[0];
  }
  return only;
}
function slotKeys(src:TreeSource, slot:Slot):string[] {
  if (slot.options.length !== 1) return [];
  const s = slot.options[0];
  if (s.kind && s.tag) return [];
  if (!s.tag) return [stackKey(s)];
  const m = src.members(s.id, s.fluid); return m.length === 1 ? m : [];
}
/**
 * Compressing and uncompressing the wrong way: the item made from a less common one that is itself made only from
 * this item (ingot from nuggets or from a block; raw iron from its block). Nuggets from an ingot are fine: the ingot is
 * the more common material.
 */
export function reversible(src:TreeSource, r:RecipeEntry, key:string) {
  const y = soleInput(src, r);
  return !!y && y !== key && src.uses(y) < src.uses(key) && src.sources(y).some(back => soleInput(src, back) === key);
}
/** The least common thing the recipe takes; a tag counts as its most used member. Breaking down a tool scores low, an ingot high. */
function inputUses(src:TreeSource, r:RecipeEntry) {
  let min = Infinity;
  for (const slot of r.inputs) {
    const o = slot.options[0];
    if (!o || o.kind) continue;
    const keys = o.tag ? src.members(o.id, o.fluid) : [stackKey(o)];
    if (keys.length) min = Math.min(min, Math.max(...keys.slice(0, 200).map(k => src.uses(k))));
  }
  return min;
}
/**
 * Some slot can only be filled by an item already on the path (or the item itself), or takes a tag the item belongs to
 * (stonecutting andesite from any andesite variant).
 */
function loopsBack(src:TreeSource, r:RecipeEntry, key:string, path:ReadonlySet<string>) {
  return r.inputs.some(slot => slot.options.length > 0 && slot.options.every(o => {
    if (!o.tag) return path.has(stackKey(o));
    const m = o.kind ? [] : src.members(o.id, o.fluid); return m.length > 0 && (m.includes(key) || m.every(k => path.has(k)));
  }));
}
/**
 * Candidate recipes, best first: bookmarked, chosen for a blueprint machine, then ones that don't lead back up the
 * path, don't compress or uncompress the wrong way, make the item as their main output and not by chance, aren't
 * Create's derived copies or manual-only, were read with certainty, take things from the world rather than made ones,
 * and take common materials rather than end products.
 */
export function rankSources(src:TreeSource, key:string, prefs:Pick<TreePrefs,'marks'|'blueprint'>, ancestors:ReadonlySet<string> = new Set()):RecipeEntry[] {
  const path = new Set(ancestors).add(key);
  const scored = src.sources(key).map((r, n) => ({r, n, s:[
    prefs.marks.has(r.id) ? 0 : 1, prefs.blueprint.has(r.id) ? 0 : 1, loopsBack(src, r, key, path) ? 1 : 0,
    reversible(src, r, key) ? 1 : 0, sideOutput(src, r, key) ? 1 : 0, chancy(r) ? 1 : 0, r.origin && derived.has(r.origin) ? 1 : 0,
    certaintyRank(r), madeInputs(src, r), -inputUses(src, r)]}));
  scored.sort((a,b) => { for (let i = 0; i < a.s.length; i++) if (a.s[i] !== b.s[i]) return a.s[i]-b.s[i]; return a.n-b.n; });
  return scored.map(x => x.r);
}
/** The item only comes out as a side output, not the first one (cobblestone from crushing coal ore). */
export function sideOutput(src:TreeSource, r:RecipeEntry, key:string) {
  const first = r.outputs[0];
  if (!first) return false;
  const hit = first.tag ? !first.kind && src.members(first.id, first.fluid).includes(key) : stackKey(first) === key;
  return !hit;
}
/** The main output only comes by chance (nuggets from crushing a stone); sequenced assembly's weights don't count. */
const chancy = (r:RecipeEntry) => !r.sequence && !!r.outputs[0] && r.outputs[0].chance < 1;
/** Inputs that are not taken from the world: fewer means closer to raw materials (ore smelting before a filling recipe). */
function madeInputs(src:TreeSource, r:RecipeEntry) {
  if (!src.natural) return 0;
  let n = 0;
  for (const slot of r.inputs) {
    const o = slot.options[0];
    if (!o || o.kind) continue;
    const keys = o.tag ? src.members(o.id, o.fluid) : [stackKey(o)];
    if (!keys.some(k => src.natural!(k))) n++;
  }
  return n;
}
/** How many of the item one run of the recipe gives on average. */
export function yieldOf(src:TreeSource, r:RecipeEntry, key:string) {
  let y = 0;
  for (const s of r.outputs) {
    const hit = s.tag ? !s.kind && src.members(s.id, s.fluid).includes(key) : stackKey(s) === key;
    if (hit) y += s.count*s.chance;
  }
  return y > 0 ? y : 1;
}

/**
 * Same machine, same products, one input slot that differs: one entry whose slot takes any of them (smelting any iron
 * tool into nuggets; any iron ore into an ingot). Inputs of bookmarked or blueprint recipes go first.
 */
export function mergeVariants(list:readonly RecipeEntry[], prefs?:Pick<TreePrefs,'marks'|'blueprint'>):TreeRecipe[] {
  const out:TreeRecipe[] = [], groups = new Map<string,RecipeEntry[]>();
  const sig = (r:RecipeEntry) => {
    const filled = r.inputs.filter(sl => sl.options.length);
    if (filled.length !== 1 || r.sequence || r.grid && r.grid.width*r.grid.height > 1) return;
    const counts = new Set(filled[0].options.map(o => o.count));
    if (counts.size !== 1) return;
    return [r.type, r.heat ?? '', [...counts][0], ...r.outputs.map(o => (o.tag ? '#' : '')+stackKey(o)+'*'+o.count+'@'+o.chance)].join('|');
  };
  for (const r of list) {
    const k = sig(r);
    if (!k) { out.push(r); continue; }
    let g = groups.get(k);
    if (!g) { groups.set(k, g = []); out.push(r); }
    g.push(r);
  }
  const liked = (r:RecipeEntry) => prefs && (prefs.marks.has(r.id) || prefs.blueprint.has(r.id)) ? 0 : 1;
  return out.map(r => {
    const k = sig(r), g = k ? groups.get(k)! : [r];
    if (g.length < 2) return r;
    const ordered = [...g].sort((a,b) => liked(a)-liked(b));
    const options = ordered.flatMap(v => v.inputs.find(sl => sl.options.length)!.options);
    const seen = new Set<string>(), unique = options.filter(o => { const id = (o.tag ? '#' : '')+stackKey(o); if (seen.has(id)) return false; seen.add(id); return true; });
    return {...ordered[0], id:'group:'+k, inputs:[{options:unique}], variants:ordered};
  });
}
const contains = (r:TreeRecipe, id:string) => r.id === id || !!r.variants?.some(v => v.id === id);
/** The ways to make `key` as the tree lists them: merged, bookmarks first, then blueprint picks, then the ranking. */
export function sourcesFor(src:TreeSource, key:string, prefs:Pick<TreePrefs,'marks'|'blueprint'>, ancestors:ReadonlySet<string> = new Set()):TreeRecipe[] {
  return mergeVariants(rankSources(src, key, prefs, ancestors), prefs);
}
/** Book keys a slot can be filled with, in order, and its stable key. */
function slotChoice(src:TreeSource, slot:Slot):{seg:string; tag?:string; members:string[]}|undefined {
  const opts = slot.options.filter(o => !(o.tag && o.kind));
  if (!opts.length) return;
  const members = [...new Set(opts.flatMap(o => o.tag ? src.members(o.id, o.fluid) : [stackKey(o)]))];
  if (opts.length === 1 && opts[0].tag) return {seg:'#'+(opts[0].fluid ? 'fluid:' : '')+opts[0].id, tag:opts[0].id, members};
  if (opts.length === 1) return {seg:stackKey(opts[0]), members};
  let h = 5381; for (const ch of [...members].sort().join(',')) h = (h*33 ^ ch.charCodeAt(0)) >>> 0;
  return {seg:'any:'+members.length+':'+h.toString(36), members};
}
const countFor = (slot:Slot, member:string, src:TreeSource) =>
  (slot.options.find(o => o.tag ? !o.kind && src.members(o.id, o.fluid).includes(member) : stackKey(o) === member) ?? slot.options[0]).count;
const whole = (n:number) => Math.max(0, Math.ceil(n-1e-9));

/**
 * Expands from `key`, making `batches` runs of its recipe (or that many of it when nothing makes it). A node opens only
 * with a picked way: this tree's, the saved default, a bookmark, a blueprint pick, or its only way when that is not
 * mined, unpacked from its block or a side output. Runs are whole unless `exact`, which keeps the fractions (the
 * average share of each input per batch, no leftovers from rounding).
 */
export function buildTree(src:TreeSource, key:string, batches:number, prefs:TreePrefs, {exact = false, budget = 600}:{exact?:boolean; budget?:number} = {}):TreeNode {
  let count = 0;
  const runs = exact ? (n:number) => Math.max(0, n) : whole;
  const node = (key:string, amount:number, path:string, ancestors:ReadonlySet<string>, choice?:TreeChoice, root=false):TreeNode => {
    count++;
    const natural = !!src.natural?.(key);
    const n:TreeNode = {path, key, amount, choice, recipes:[], crafts:0, children:[], byproducts:[], leftover:0, natural};
    if (ancestors.has(key)) { n.stop = 'cycle'; return n; }
    n.recipes = sourcesFor(src, key, prefs, ancestors);
    if (!n.recipes.length) { n.stop = 'raw'; return n; }
    const find = (id:string|undefined) => id ? n.recipes.find(r => contains(r, id)) : undefined;
    const local = prefs.local(key), saved = prefs.saved(key);
    let r:TreeRecipe|undefined, via:Via|undefined;
    if (local === '' || (local === undefined && saved === '')) { n.stop = 'provided'; return n; }
    if ((r = find(local))) via = 'local';
    else if ((r = find(saved))) via = 'saved';
    else if ((r = n.recipes.find(x => prefs.marks.has(x.id) || x.variants?.some(v => prefs.marks.has(v.id))))) via = 'mark';
    else if ((r = n.recipes.find(x => [...prefs.blueprint].some(id => contains(x, id))))) via = 'blueprint';
    else {
      // Its only way (Create's automatic copies of a crafting recipe don't count as another way).
      const own = n.recipes.filter(x => !(x.origin && derived.has(x.origin)));
      if (own.length === 1 && !natural && !reversible(src, own[0], key) && !sideOutput(src, own[0], key)) { r = own[0]; via = 'only'; }
    }
    if (!r) {
      // Mined, or only unpacked from its block or got as a side output: a raw material (its ways can still be picked).
      const own = n.recipes.filter(x => !(x.origin && derived.has(x.origin)));
      n.stop = natural || own.every(x => reversible(src, x, key) || sideOutput(src, x, key)) ? 'raw' : 'unresolved';
      return n;
    }
    if (count > budget) { n.stop = 'limit'; return n; }
    // A specific card keeps its own input while the merged group remains selectable.
    const chosenId=via==='local'?local:via==='saved'?saved:undefined;
    const preferred=r.variants?.find(v=>v.id===chosenId)?.inputs.find(slot=>slot.options.length);
    n.recipe = r; n.via = via;
    const y = yieldOf(src, r, key);
    if(!(y>0&&Number.isFinite(y))){n.recipe=undefined;n.stop="unresolved";return n;}
    if (root) { n.crafts = exact ? Math.max(0, amount) : Math.max(1, whole(amount)); n.amount = n.crafts*y; }
    else { n.crafts = runs(amount/y); n.leftover = Math.max(0, n.crafts*y-amount); }
    for (const s of r.outputs) {
      const k = (s.tag ? '#' : '')+stackKey(s);
      if (k !== key && !(s.tag && !s.kind && src.members(s.id, s.fluid).includes(key))) n.byproducts.push({key:k, amount:s.count*s.chance*n.crafts});
    }
    const next = new Set(ancestors).add(key);
    // The same thing in several slots (a crafting grid) is one child.
    const merged = new Map<string,{amount:number; choice:{seg:string; tag?:string; members:string[]}; slot:Slot}>();
    for (const slot of r.inputs) {
      if(!slot.options.length||!(slot.options[0].count>0))continue;
      const c = slotChoice(src, slot);
      if (!c) continue;
      const m = merged.get(c.seg);
      if (m) m.amount += slot.options[0].count*n.crafts;
      else merged.set(c.seg, {amount:slot.options[0].count*n.crafts, choice:c, slot});
    }
    for (const [seg, m] of merged) {
      const childPath = path+sep+seg;
      if (!m.choice.members.length) { count++; n.children.push({path:childPath, key:seg, amount:m.amount, choice:{...m.choice, at:-1}, recipes:[], crafts:0, stop:'raw', children:[], byproducts:[], leftover:0, natural:false}); continue; }
      if (m.choice.members.length === 1 && !m.choice.tag) { n.children.push(node(m.choice.members[0], m.amount, childPath, next)); continue; }
      const preferredKey=preferred?slotChoice(src,preferred)?.members[0]:undefined;
      const want = prefs.local(seg) ?? preferredKey ?? prefs.saved(seg);
      const at = Math.max(0, m.choice.members.indexOf(want ?? ''));
      const member = m.choice.members[at];
      // A member may ask for a different count than the first option.
      const amount = m.amount/m.slot.options[0].count*countFor(m.slot, member, src);
      n.children.push(node(member, amount, childPath, next, m.choice.members.length > 1 ? {...m.choice, at} : undefined));
    }
    return n;
  };
  return node(key, batches, key, new Set(), undefined, true);
}

/** A line of single children from this node down to a leaf, three nodes or more: shown folded as one. */
export function chainOf(n:TreeNode):TreeNode[]|undefined {
  const list = [n]; let c = n;
  while (c.children.length === 1) { c = c.children[0]; list.push(c); }
  return list.length >= 3 && !c.children.length ? list : undefined;
}

/**
 * A folded run of the tree from `n` down: the steps inside, what goes in at its edge (leaves merged by item, and nodes
 * folded on their own, which stay separate and keep their insides), and the side outputs and extra made by the steps.
 */
export function foldSegment(n:TreeNode, folded:(path:string)=>boolean) {
  const steps:TreeNode[] = [], edge:TreeNode[] = [], leaves = new Map<string,TreeNode>();
  const by = new Map<string,number>(), left = new Map<string,number>();
  const add = (m:Map<string,number>, k:string, a:number) => { if (a > 1e-9) m.set(k, (m.get(k) ?? 0)+a); };
  const walk = (m:TreeNode, top:boolean) => {
    if (!top && (!m.children.length || folded(m.path))) {
      if (m.children.length) { edge.push(m); return; }
      const same = leaves.get(m.key);
      if (same) same.amount += m.amount; else { const c = {...m}; leaves.set(m.key, c); edge.push(c); }
      return;
    }
    steps.push(m);
    for (const b of m.byproducts) add(by, b.key, b.amount);
    if (!top) add(left, m.key, m.leftover);
    m.children.forEach(c => walk(c, false));
  };
  walk(n, true);
  const list = (m:Map<string,number>) => [...m].map(([key, amount]) => ({key, amount}));
  return {steps, edge, byproducts:list(by), leftovers:list(left)};
}
/**
 * The tree as shown: a node folded by the player (`foldOf` gives its name, "" for none, undefined when not folded) shows
 * only what goes in and what comes out. Display only: totals are summed on the real tree.
 */
export function foldTree(n:TreeNode, foldOf:(path:string)=>string|undefined, kept:(path:string)=>boolean = () => false):TreeNode {
  const f = n.children.length ? foldOf(n.path) : undefined;
  if (f === undefined) {
    const kids = n.children.map(c => foldTree(c, foldOf, kept));
    return kids.every((k, i) => k === n.children[i]) ? n : {...n, children:kids};
  }
  // A branch the player keeps open stops the run like a nested fold, but is shown expanded (marked `kept`).
  const seg = foldSegment(n, p => foldOf(p) !== undefined || kept(p));
  const edge = seg.edge.map(c => { const d = foldTree(c, foldOf, kept); return c.children.length && foldOf(c.path) === undefined && kept(c.path) ? {...d, kept:true} : d; });
  return {...n, children:edge, byproducts:seg.byproducts, fold:{steps:seg.steps, name:f || undefined, leftovers:seg.leftovers}};
}
/**
 * A 工序包: the ways picked inside a folded run, to use again wherever the item comes up. `picks` by item key (a recipe
 * id, "" for provided), `choices` by choice-slot key (the member used).
 */
export interface ProcessPack {id:string; name:string; key:string; picks:Record<string,string>; choices:Record<string,string>; steps:number; inputs:string[]}
export function packOf(n:TreeNode, name:string, id:string):ProcessPack {
  const seg = foldSegment(n, () => false), picks:Record<string,string> = {}, choices:Record<string,string> = {};
  for (const s of seg.steps) {
    picks[s.key] = s.recipe!.id;
    for (const c of s.children) {
      if (c.choice && c.choice.at >= 0) choices[c.choice.seg] = c.key;
      if (c.stop === 'provided') picks[c.key] = '';
    }
  }
  return {id, name, key:n.key, picks, choices, steps:seg.steps.length, inputs:seg.edge.map(e => e.key)};
}

export interface TreeTotals {
  /** What has to be supplied: the leaves, by key. */
  inputs:{key:string; amount:number; stop:Stop}[];
  /** Byproducts and what whole runs made beyond the need. */
  leftovers:{key:string; amount:number}[];
  /** Runs per recipe type. */
  steps:{type:string; crafts:number}[];
}
/**
 * Sums the tree with each item's need merged across branches before rounding to whole runs (three branches wanting a
 * few nuggets share one ingot). Every item has one recipe in a tree, so its inputs per run are the same everywhere.
 * Things stopped on a loop are counted as supplied. With `exact` (a tree built with `exact`) nothing is rounded.
 */
export function treeTotals(root:TreeNode, exact = false):TreeTotals {
  const runs = exact ? (n:number) => Math.max(0, n) : whole;
  type Made = {n:TreeNode; y:number; per:{key:string; per:number; made:boolean; stop:Stop}[]; by:{key:string; per:number}[]};
  const made = new Map<string,Made>(), order:string[] = [];
  const walk = (n:TreeNode) => {
    if (!n.recipe || n.crafts <= 0) return;
    if (!made.has(n.key)) {
      made.set(n.key, {n, y:n.recipe ? (n.amount+n.leftover)/n.crafts : 1,
        per:n.children.map(c => ({key:c.key, per:c.amount/n.crafts, made:!!c.recipe && c.crafts > 0, stop:c.stop ?? 'raw'})),
        by:n.byproducts.map(b => ({key:b.key, per:b.amount/n.crafts}))});
      order.push(n.key);
    }
    n.children.forEach(walk);
  };
  walk(root);
  const inputs = new Map<string,{amount:number; stop:Stop}>(), left = new Map<string,number>(), steps = new Map<string,number>();
  const supply = (k:string, a:number, stop:Stop) => { const e = inputs.get(k); if (e) e.amount += a; else inputs.set(k, {amount:a, stop}); };
  const add = (k:string, a:number) => { if (a > 1e-9) left.set(k, (left.get(k) ?? 0)+a); };
  if (!made.has(root.key)) { supply(root.key, root.amount, root.stop ?? 'raw'); return {inputs:[...inputs].map(([key, v]) => ({key, ...v})), leftovers:[], steps:[]}; }
  // Items before the items they use: count how many made items take each one.
  const takers = new Map<string,number>();
  for (const m of made.values()) for (const e of new Set(m.per.filter(e => e.made && made.has(e.key)).map(e => e.key))) takers.set(e, (takers.get(e) ?? 0)+1);
  const need = new Map<string,number>(), done = new Set<string>(), queue = [root.key];
  const run = (k:string) => {
    done.add(k);
    const m = made.get(k)!;
    const crafts = k === root.key ? root.crafts : runs((need.get(k) ?? 0)/m.y);
    if (k !== root.key) add(k, crafts*m.y-(need.get(k) ?? 0));
    steps.set(m.n.recipe!.type, (steps.get(m.n.recipe!.type) ?? 0)+crafts);
    for (const b of m.by) add(b.key, b.per*crafts);
    for (const e of m.per) {
      const amount = e.per*crafts;
      if (!e.made || !made.has(e.key)) { supply(e.key, amount, e.stop); continue; }
      need.set(e.key, (need.get(e.key) ?? 0)+amount);
      const t = (takers.get(e.key) ?? 1)-1; takers.set(e.key, t);
      if (t <= 0 && !done.has(e.key)) queue.push(e.key);
    }
  };
  while (queue.length || done.size < made.size) {
    // Items in a loop between branches never reach zero takers: go on in tree order.
    const k = queue.shift() ?? order.find(x => !done.has(x))!;
    if (!done.has(k)) run(k);
  }
  return {
    inputs:[...inputs].map(([key, v]) => ({key, ...v})).sort((a,b) => b.amount-a.amount),
    leftovers:[...left].map(([key, amount]) => ({key, amount})).sort((a,b) => b.amount-a.amount),
    steps:[...steps].map(([type, crafts]) => ({type, crafts})).sort((a,b) => b.crafts-a.crafts),
  };
}

/** 1, 0.25, 1.33; fluids in mB with thousands separators. */
export function formatAmount(n:number, fluid=false) {
  const r = Math.round(n*100)/100;
  const text = Math.abs(r-Math.round(r)) < 1e-9 ? Math.round(r).toLocaleString() : r.toLocaleString(undefined, {maximumFractionDigits:2});
  return fluid ? text+' mB' : text;
}
