import {preferences} from './session/storage.ts';
import type {Blueprint,Block,State} from './blueprint.ts';
import {plain,type Tag} from './nbt.ts';
/**
 * [块] 查看器里对打开蓝图做的改动与记忆
 * 负责: 改一个方块的状态属性（如烈焰人燃烧室的热量），记住原状态以便改回；效率模式选的配方和改过的热量按蓝图存进浏览器；
 *   从方块数据里找出提到的物品（选配方时按蓝图线索排序）
 * 接入: main.ts 的 recipeChoice / 燃烧室热量控件；渲染用 renderer.ts 的 `setDisplayStates`
 * 别用于: 写回蓝图文件（查看器只读，不保存 .nbt）
 * 依据: 结构 NBT 的方块表（palette）与方块实体数据
 * 关键词: 改状态 热量 燃烧室 记忆 preferences 线索 过滤器 物品
 */

const sameProps = (a:Record<string,string>, b:Record<string,string>) => {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => a[k] === b[k]);
};
/** Palette index of this state, added to the palette when new. */
export function stateIndex(bp:Blueprint, state:State) {
  let i = bp.palette.findIndex(p => p.name === state.name && sameProps(p.properties, state.properties));
  if (i < 0) { i = bp.palette.length; bp.palette.push({name: state.name, properties: {...state.properties}}); }
  return i;
}

/** Block states changed in the viewer, with the saved state to go back to. */
export class StateEdits {
  private original = new Map<Block,number>();
  readonly bp:Blueprint;
  constructor(bp:Blueprint) { this.bp = bp; }
  /** Sets some properties of a block's state; going back to the saved state forgets the edit. */
  set(b:Block, properties:Record<string,string>) {
    const s = this.bp.palette[b.state], next = stateIndex(this.bp, {name: s.name, properties: {...s.properties, ...properties}});
    if (!this.original.has(b)) this.original.set(b, b.state);
    b.state = next;
    if (this.original.get(b) === next) this.original.delete(b);
  }
  reset(b:Block) { const saved = this.original.get(b); if (saved !== undefined) { b.state = saved; this.original.delete(b); } }
  resetAll() { for (const b of [...this.original.keys()]) this.reset(b); }
  has(b:Block) { return this.original.has(b); }
  /** Palette index of the state saved in the blueprint. */
  savedState(b:Block) { return this.original.get(b) ?? b.state; }
  /** Draw a base scene without committing or losing any in-memory state overrides, even on load failure. */
  async withSavedStates<T>(draw:()=>Promise<T>):Promise<T>{
    const active = this.blocks().map(b=>[b,b.state] as const);
    for(const [b] of active)b.state=this.savedState(b);
    try{return await draw();}
    finally{for(const [b,state] of active)b.state=state;}
  }
  get size() { return this.original.size; }
  blocks() { return [...this.original.keys()]; }
}

/** What the viewer remembers per blueprint: recipes chosen for machines and burner heat levels, by position. */
export interface SavedEdits {picks?:Record<string,string>; heat?:Record<string,string>}
const storageKey = (key:string) => 'blueprint-edits:'+key;
export function loadEdits(key:string|undefined):SavedEdits {
  if (!key) return {};
  try { const v = JSON.parse(preferences.getItem(storageKey(key)) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function saveEdits(key:string|undefined, edits:SavedEdits) {
  if (!key) return;
  try {
    const empty = !Object.keys(edits.picks ?? {}).length && !Object.keys(edits.heat ?? {}).length;
    if (empty) preferences.removeItem(storageKey(key)); else preferences.setItem(storageKey(key), JSON.stringify(edits));
  } catch { /* storage off or full: edits last until the page closes */ }
}

const idLike = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
/** Every "namespace:path" string in a block's saved data: filter items, held items, inventory and tank contents. */
export function nbtIds(nbt:Tag|undefined, out = new Set<string>()) {
  const walk = (v:unknown, depth:number) => {
    if (depth > 12 || v == null) return;
    if (typeof v === 'string') { if (idLike.test(v)) out.add(v); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, depth+1); return; }
    if (typeof v === 'object') for (const x of Object.values(v)) walk(x, depth+1);
  };
  if (nbt) walk(plain(nbt), 0);
  return out;
}
