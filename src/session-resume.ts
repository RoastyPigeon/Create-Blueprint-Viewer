/**
 * [块] 恢复上一次查看内容
 * 负责: 上次会话的读写、是否提示恢复及提示文本。
 * 接入: 用 `readSession` 读取，用 `worthResuming` 判断是否提示，保存时调用 `writeSession`。
 */
// "恢复上一次查看内容": what was on screen when the page was left, offered back once on the next visit.
import { importSize, type CachedImports } from './session/import-file.ts';
import { validView, type ViewState } from './view-memory.ts';
export type SideTab = 'kinetic'|'find'|'overview'|'recipes'|'blocks';
export interface Session {
  v:1;
  at:number;
  /** Id in the recent-blueprints store, and its file name for the dialog. */
  blueprint?:{id:string; name:string};
  draftId?:string;
  draftView?:ViewState;
  draftSlot?:number;
  /** Built-in resource profile that was loaded (mc1201 / mc1211). */
  builtin?:string;
  /** Its version line, for the dialog. */
  builtinName?:string;
  /** Match the file on disk by identity, never by a potentially reused ZIP name. */
  importId?:string;
  dropped:string[];
  tab:SideTab;
  /** The recipe book page and its title. */
  book?:{view:unknown; label:string};
  /** 彩虹调试 mode when it was on. */
  kinetic?:string;
}
export interface TreeMemory {root:string; batches:number; name?:string}
const KEY = 'viewer-session';
const tabs:readonly SideTab[] = ['kinetic','find','overview','recipes','blocks'];
type StorageLike = Pick<Storage,'getItem'|'setItem'|'removeItem'>;

export function readSession(storage:StorageLike):Session|undefined {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? 'null');
    if (!v || v.v !== 1 || typeof v.at !== 'number') return undefined;
    const s:Session = {v:1, at:v.at, dropped:Array.isArray(v.dropped) ? v.dropped.filter((d:unknown) => typeof d === 'string') : [], tab:tabs.includes(v.tab) ? v.tab : 'find'};
    if (typeof v.importId==='string' && v.importId) s.importId=v.importId;
    if(typeof v.draftId==='string' && v.draftId) {
      s.draftId=v.draftId;
      if(validView(v.draftView))s.draftView=v.draftView;
      if(Number.isInteger(v.draftSlot) && v.draftSlot>=0 && v.draftSlot<9)s.draftSlot=v.draftSlot;
    }
    if (v.blueprint && typeof v.blueprint.id === 'string' && typeof v.blueprint.name === 'string') s.blueprint = {id:v.blueprint.id, name:v.blueprint.name};
    if (typeof v.builtin === 'string') s.builtin = v.builtin;
    if (typeof v.builtinName === 'string') s.builtinName = v.builtinName;
    if (v.book && typeof v.book.label === 'string' && v.book.view && typeof v.book.view === 'object') s.book = {view:v.book.view, label:v.book.label};
    if (typeof v.kinetic === 'string') s.kinetic = v.kinetic;
    return s;
  } catch { return undefined; }
}
export function writeSession(storage:StorageLike, s:Session) { try { storage.setItem(KEY, JSON.stringify(s)); } catch { /* Not kept. */ } }

/** The tree the recipe-tree panel left open, if any. */
export function readTree(storage:StorageLike):TreeMemory|undefined {
  try {
    const v = JSON.parse(storage.getItem('recipe-tree-last') ?? 'null');
    if (!v || v.open !== true || typeof v.root !== 'string') return undefined;
    return {root:v.root, batches:typeof v.batches === 'number' && v.batches >= 1 ? Math.floor(v.batches) : 1, name:typeof v.name === 'string' ? v.name : undefined};
  } catch { return undefined; }
}

/** Nothing worth offering: no blueprint, no resources, no book page or tree. */
export function worthResuming(s:Session|undefined, tree:TreeMemory|undefined):s is Session {
  return !!s && (!!s.draftId || !!s.blueprint || !!s.builtin || s.dropped.length > 0 || !!s.book || !!tree);
}

const profileLabel = (id:string) => id === 'mc1201' ? 'MC 1.20.1 内置资源' : id === 'mc1211' ? 'MC 1.21.1 内置资源' : id+' 内置资源';
const tabLabel:Record<SideTab,string> = {kinetic:'彩虹调试', find:'查看', overview:'概览', recipes:'配方书', blocks:'方块库'};
const modeLabel:Record<string,string> = {power:'动力', transport:'物流', redstone:'红石', dynamic:'动态结构', efficiency:'效率'};

export function missingImportNote(missing: string[], resumeBook: boolean) {
  if (!missing.length) return '';
  return '请重新导入 '+missing.join('、')+(resumeBook ? '，配方书和配方树会接着恢复。' : '。');
}

/** The dialog's lines: what comes back, and which files still need the player. */
export function sessionLines(s:Session, tree:TreeMemory|undefined, cache?:CachedImports) {
  const items:string[] = [];
  if (s.blueprint) items.push('蓝图：'+s.blueprint.name+(s.kinetic ? `（彩虹调试 · ${modeLabel[s.kinetic] ?? s.kinetic}）` : ''));
  if (s.builtin) items.push('资源：'+(s.builtinName ? '内置 '+s.builtinName : profileLabel(s.builtin)));
  if (s.book) items.push('配方书：'+s.book.label);
  if (tree) items.push('配方树：'+(tree.name ?? tree.root)+(tree.batches > 1 ? ` × ${tree.batches}` : ''));
  if (s.tab !== 'find' && !(s.tab === 'kinetic' && s.kinetic)) items.push('侧栏：'+tabLabel[s.tab]);
  const available = new Set(cache?.files.map(f=>f.name));
  const missing = s.dropped.filter(name=>!available.has(name));
  if (cache) {
    const parts = cache.base ? ['内置资源'] : [];
    if (cache.files.length) parts.push(cache.files[0].name+(cache.files.length>1?' 等 '+cache.files.length+' 个文件':''));
    items.push('本机资源缓存：'+parts.join('和')+'（'+importSize(cache.size)+'）');
  }
  const needs = [
    cache ? '恢复时一起加载资源。选「不用了」会删除这份缓存，保留草稿和原文件。' : '',
    missingImportNote(missing, !!s.book || !!tree),
  ].filter(Boolean).join(' ');
  return {items, needs};
}

/** Keep the source and the exact last saved draft separate, including for same-name files. */
export function askResume(lines:{items:string[]; needs:string},draft?:{name:string; index:number;steps:number}):Promise<boolean|'draft'> {
  const dialog = document.createElement('dialog'); dialog.className = 'resume-dialog'; dialog.setAttribute('aria-labelledby', 'resume-title');
  const title = document.createElement('h2'); title.id = 'resume-title'; title.className='dialog-cap'; title.textContent = '是否恢复上一次查看内容？';
  const list = document.createElement('ul'); for (const t of lines.items) { const li = document.createElement('li'); li.textContent = t; list.append(li); }
  dialog.append(title, list);
  if (lines.needs) { const p = document.createElement('p'); p.className = 'resume-needs'; p.textContent = lines.needs; dialog.append(p); }
  const row = document.createElement('div'); row.className = 'resume-actions';
  const no = document.createElement('button'); no.type = 'button'; no.textContent = '不用了';
  const yes = document.createElement('button'); yes.type = 'button'; yes.className = 'primary'; yes.textContent = '恢复';
  let edit:HTMLButtonElement|undefined;
  if(draft){
    const note=document.createElement('p');
    note.className='resume-draft';
    const label=document.createElement('b');
    label.textContent='上次编辑的本机草稿 · '+draft.index+' / '+draft.steps+' 步';
    note.append(label, draft.name);
    dialog.append(note);
    edit=document.createElement('button');
    edit.type='button'; edit.textContent='继续编辑草稿'; edit.className='primary';
    yes.className='';
    yes.textContent='仅恢复查看，不载入草稿';
  }
  row.append(no, yes); if(edit)row.append(edit); dialog.append(row); (document.getElementById('app')??document.body).append(dialog);
  return new Promise(resolve => {
    const done = (v:boolean|'draft') => { dialog.close(); dialog.remove(); resolve(v); };
    yes.onclick = () => done(true); no.onclick = () => done(false);
    dialog.addEventListener('cancel', e => { e.preventDefault(); done(false); });
    if(edit)edit.onclick=()=>done('draft');
    dialog.showModal(); (edit??yes).focus();
  });
}
