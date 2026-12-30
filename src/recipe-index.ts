import {readRecipe,type RecipeEntry,type Registry,type Stack} from './recipe-reader.ts';
import {Tags,itemTagPath,fluidTagPath} from './tags.ts';
import type {ReadableFiles} from './resource-files.ts';
import {recipePath} from './processing-efficiency.ts';

/**
 * [块] 配方索引
 * 负责: 按物品查来源（谁能做出它）和用途（它能用来做什么）、按配方种类列配方；标签原料展开成具体物品
 * 接入: `RecipeIndex.build(files, tags, registry?)`，资源实例的 `recipeBook()` 会建好并缓存
 * 别用于: 界面排序、蓝图线索推荐（配方书界面另做）
 * 依据: recipe-reader.ts 的统一格式；标签成员来自 tags.ts
 * 关键词: 配方书 来源 用途 查配方 索引 标签展开
 */
export interface IndexStats {recipes:number; types:number; items:number; unreadableRecipes:number; guessedRecipes:number}

const push = (map:Map<string,number[]>, key:string, value:number) => {
  const list = map.get(key);
  if (!list) map.set(key, [value]);
  else if (list[list.length-1] !== value) list.push(value);
};
/** Items get plain keys, fluids "fluid:", other resources their kind ("other:"), so water the item and water the fluid stay apart. */
export const stackKey = (s:Pick<Stack,'id'|'fluid'|'kind'>) => (s.kind ? s.kind+':' : s.fluid ? 'fluid:' : '')+s.id;

/** Namespace of a stack key: "fluid:create:honey" and "create:cogwheel" both give "create". */
/** The part after "@" (a potion in "minecraft:potion@minecraft:healing") is the variant, not the item's mod. */
export const keyMod = (key:string) => { const parts = key.split('@')[0].split(':'); return parts.length > 2 ? parts[1] : parts[0]; };
const conditionKeys = ['neoforge:conditions','conditions','forge:conditions','fabric:load_conditions'];
/** Mod-loaded conditions (with not / and / or) in a recipe file; other condition types count as met. */
export function conditionsMet(json:unknown, loaded:(mod:string)=>boolean):boolean {
  if (!json || typeof json !== 'object') return true;
  const test = (c:any):boolean => {
    if (!c || typeof c !== 'object') return true;
    const type = String(c.type ?? c.condition ?? '').replace(/^[a-z_]+:/, '');
    if (type === 'mod_loaded') return typeof c.modid !== 'string' || loaded(c.modid);
    if (type === 'all_mods_loaded') return !Array.isArray(c.values) || c.values.every((m:unknown) => typeof m !== 'string' || loaded(m));
    if (type === 'any_mods_loaded') return !Array.isArray(c.values) || c.values.some((m:unknown) => typeof m === 'string' && loaded(m));
    if (type === 'not') return !test(c.value);
    if (type === 'and') return (c.values ?? []).every(test);
    if (type === 'or') return (c.values ?? []).some(test);
    return true;
  };
  const o = json as Record<string,unknown>;
  return conditionKeys.every(k => !Array.isArray(o[k]) || (o[k] as unknown[]).every(test));
}

export class RecipeIndex {
  readonly recipes:RecipeEntry[] = [];
  private byOutput = new Map<string,number[]>();
  private byInput = new Map<string,number[]>();
  private byType = new Map<string,number[]>();
  /** Every item or fluid key the registry, a recipe or a tag mentions. */
  readonly known = new Set<string>();
  // Compatibility tags can contain optional items from absent mods, even when the tag itself exists.
  private loaded?:(mod:string)=>boolean;
  hasLoadedMod(key:string) { return this.loaded?.(keyMod(key)) ?? true; }
  /** Where each recipe came from, for showing its raw JSON. */
  readonly paths = new Map<string,string>();
  private byId = new Map<string,RecipeEntry>();
  readonly itemTags:Tags; readonly fluidTags:Tags;
  constructor(itemTags = new Tags(itemTagPath), fluidTags = new Tags(fluidTagPath)) { this.itemTags = itemTags; this.fluidTags = fluidTags; }

  /**
   * `loaded` says whether a mod is present. Recipes whose load conditions need a missing mod are skipped
   * (Create ships compat recipes for dozens of mods), and items of missing mods are left out of `known`.
   */
  /** `extra`: recipes the game makes in code (brewing, Create's automation), from the recipes read from files; added after them. */
  static build(files:ReadableFiles, itemTags:Tags, fluidTags:Tags, registry?:Registry, loaded?:(mod:string)=>boolean, extra?:(read:readonly RecipeEntry[])=>readonly RecipeEntry[]) {
    const index = new RecipeIndex(itemTags, fluidTags);
    index.loaded = loaded;
    for (const path of files.keys()) {
      const match = recipePath.exec(path);
      if (!match) continue;
      let json:unknown;
      try { json = JSON.parse(new TextDecoder().decode(files.get(path)!)); } catch { continue; }
      if (loaded && !conditionsMet(json, loaded)) continue;
      const entry = readRecipe(match[1]+':'+match[2], json, registry);
      if (entry) { index.add(entry, itemTags, fluidTags); index.paths.set(entry.id, path); }
    }
    if (extra) for (const entry of extra([...index.recipes])) index.add(entry, itemTags, fluidTags);
    if (registry) { for (const id of registry.items) index.known.add(id); for (const id of registry.fluids) index.known.add('fluid:'+id); }
    if (loaded) for (const key of index.known) if (!index.hasLoadedMod(key)) index.known.delete(key);
    return index;
  }

  private add(entry:RecipeEntry, itemTags:Tags, fluidTags:Tags) {
    const n = this.recipes.push(entry) - 1;
    this.byId.set(entry.id, entry);
    push(this.byType, entry.type, n);
    // Only item and fluid tags are exported; tags of other kinds stay as the tag itself.
    const expand = (s:Stack) => !s.tag ? [stackKey(s)] : s.kind ? [] : [...(s.fluid ? fluidTags : itemTags).members(s.id)].map(id => stackKey({id, fluid:s.fluid}));
    for (const s of entry.outputs) for (const key of expand(s)) { push(this.byOutput, key, n); this.known.add(key); }
    for (const slot of entry.inputs) for (const s of slot.options) {
      if (s.tag) push(this.byInput, (s.kind ? '#'+s.kind+':' : s.fluid ? '#fluid:' : '#')+s.id, n);
      for (const key of expand(s)) { push(this.byInput, key, n); this.known.add(key); }
    }
  }

  /** Recipes that make this item (key from `stackKey`). */
  sources(key:string) { return (this.byOutput.get(key) ?? []).map(n => this.recipes[n]); }
  /** Recipes that take this item, directly or through a tag it belongs to. */
  uses(key:string) { return [...new Set(this.byInput.get(key) ?? [])].map(n => this.recipes[n]); }
  recipe(id:string) { return this.byId.get(id); }
  sourceCount(key:string) { return this.byOutput.get(key)?.length ?? 0; }
  useCount(key:string) { return this.byInput.get(key)?.length ?? 0; }
  /** Recipes asking for a whole tag, e.g. "#c:ingots/iron". */
  usesTag(tag:string, fluid=false) { return (this.byInput.get((fluid ? '#fluid:' : '#')+tag) ?? []).map(n => this.recipes[n]); }
  ofType(type:string) { return (this.byType.get(type) ?? []).map(n => this.recipes[n]); }
  types() { return [...this.byType].map(([type, list]) => ({type, count:list.length})).sort((a,b) => b.count-a.count); }
  stats():IndexStats {
    return {recipes:this.recipes.length, types:this.byType.size, items:this.known.size,
      unreadableRecipes:this.recipes.filter(r => r.inputCertainty === 'unknown' || r.outputCertainty === 'unknown').length,
      guessedRecipes:this.recipes.filter(r => r.inputCertainty === 'guessed' || r.outputCertainty === 'guessed').length};
  }
}
