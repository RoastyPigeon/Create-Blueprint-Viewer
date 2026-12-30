import { blueprintBytes, fileBytes, FileTooLarge } from './session/file-bytes.ts';
import { localId } from './session/fingerprint.ts';

export interface BlueprintSource {
  label: string;
  url?: string;
  handle?: FileSystemFileHandle;
  id?: string;
}

interface RecentBlueprint extends BlueprintSource {
  id: string;
  name: string;
  fingerprint: string;
  info: string;
  lastOpened: number;
  snapshot: Blob;
}

const storeName = 'blueprints';
const limit = 5;

async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('create-viewer-recent-blueprints', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, {keyPath:'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function entries(): Promise<RecentBlueprint[]> {
  const db = await database();
  try {
    const rows = await new Promise<RecentBlueprint[]>((resolve, reject) => {
      const request = db.transaction(storeName).objectStore(storeName).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return rows.sort((a,b) => b.lastOpened - a.lastOpened);
  } finally { db.close(); }
}

async function write(action: (store: IDBObjectStore) => void) {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('写入最近蓝图失败'));
      action(tx.objectStore(storeName));
    });
  } finally { db.close(); }
}

export async function rememberBlueprint(name: string, fingerprint: string, snapshot: Blob, info: string, source: BlueprintSource): Promise<string> {
  let id = source.id;
  if (!id && source.handle) {
    for (const row of await entries()) {
      if (row.handle && await source.handle.isSameEntry(row.handle).catch(() => false)) {
        id = row.id;
        break;
      }
    }
  }
  id ??= source.url ? 'url:' + source.url : source.handle ? localId() : 'copy:' + fingerprint + '/' + name;
  const record = {...source, id, name, fingerprint, snapshot, info, lastOpened:Date.now()};
  const save = () => write(store => {
    // Serialize eviction and promotion with other tabs in a single transaction.
    const request = store.getAll();
    request.onsuccess = () => {
      const previous = (request.result as RecentBlueprint[]).sort((a,b) => b.lastOpened - a.lastOpened);
      record.lastOpened = Math.max(Date.now(), (previous[0]?.lastOpened ?? 0) + 1);
      for (const old of previous.filter(row => row.id !== record.id).slice(limit - 1)) store.delete(old.id);
      store.put(record);
    };
  });
  // Some browsers can read a handle but cannot persist it.
  try { await save(); } catch (error) {
    if (!record.handle) throw error;
    delete record.handle;
    await save();
  }
  return id;
}

export async function pickBlueprint(input: HTMLInputElement): Promise<FileSystemFileHandle | undefined> {
  const api = window as Window & {showOpenFilePicker?: (options:object) => Promise<FileSystemFileHandle[]>};
  if (api.showOpenFilePicker) {
    try {
      const [handle] = await api.showOpenFilePicker({id:'viewer-blueprint', types:[{description:'Minecraft 蓝图',accept:{'application/octet-stream':['.nbt']}}]});
      return handle;
    } catch (error) {
      if ((error as DOMException).name === 'AbortError') return;
      if ((error as DOMException).name !== 'SecurityError') throw error;
    }
  }
  input.click();
}

/** Opens a recent entry: the original file when still readable, else the saved copy. */
async function reopen(row: RecentBlueprint, open: Reopen, report: (message:string)=>void) {
  let bytes: ArrayBuffer | undefined;
  if (row.url || row.handle) {
    try {
      if (row.url) {
        const response = await fetch(row.url,{cache:'no-store'});
        if (response.ok) bytes = await blueprintBytes(response);
      } else if (row.handle) bytes = await fileBytes(await row.handle.getFile());
    } catch (error) {
      if (error instanceof FileTooLarge) throw error;
      // The original may have moved or permission may have expired.
    }
  }
  const usedCopy = !bytes;
  await open(bytes ?? await fileBytes(row.snapshot),row.name,{id:row.id, label:row.label, url:row.url, handle:row.handle});
  if (usedCopy) report('已打开上次保存的副本。要查看原文件的新改动，请点“打开蓝图”。');
}
export async function hasRecent(id: string) {
  const db = await database();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const request = db.transaction(storeName).objectStore(storeName).getKey(id);
      request.onsuccess = () => resolve(request.result !== undefined);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}
/** Reopens a recent blueprint by id (resuming the last visit); false when it is no longer in the list. */
export async function openRecent(id: string, open: Reopen, report: (message:string)=>void): Promise<boolean> {
  const row = (await entries()).find(r => r.id === id);
  if (!row) return false;
  await reopen(row, open, report);
  return true;
}
type Reopen = (bytes:ArrayBuffer, name:string, source:BlueprintSource) => Promise<void>;export function installRecentMenu(
  anchor: HTMLButtonElement, panel: HTMLElement, task:(fn:()=>Promise<void>)=>Promise<void>,
  open:Reopen, report:(message:string)=>void, showCatalog=true, onCatalog?:()=>void, onRemove?:(id:string)=>void
) {
  // The header 蓝图 menu: tab 目录 (the instance folder list, filled elsewhere) and tab 最近 (this module).
  const rowsHost = panel.querySelector<HTMLElement>('[data-pane="recent"]')!;
  // The web version has no instance folder: only 最近.
  let pane: 'catalog'|'recent' = showCatalog ? 'catalog' : 'recent';
  const tabs = [...panel.querySelectorAll<HTMLButtonElement>('[data-menu-tab]')];
  function showPane() {
    for (const tab of tabs) tab.setAttribute('aria-selected', String(tab.dataset.menuTab === pane));
    for (const el of panel.querySelectorAll<HTMLElement>('[data-pane]')) el.hidden = el.dataset.pane !== pane;
  }
  for (const tab of tabs) if (tab.dataset.menuTab === 'catalog') tab.hidden = !showCatalog;
  for (const tab of tabs) tab.onclick = () => { pane = tab.dataset.menuTab as typeof pane; void show(); };
  function close() { panel.hidden = true; rowsHost.replaceChildren(); anchor.setAttribute('aria-expanded','false'); }
  function position() {
    const rect = anchor.getBoundingClientRect();
    panel.style.left = Math.max(8, Math.min(rect.left, document.documentElement.clientWidth - panel.offsetWidth - 8)) + 'px';
    panel.style.top = (rect.bottom + 4) + 'px';
  }
  async function show() {
    panel.hidden = false; anchor.setAttribute('aria-expanded','true'); showPane(); position();
    if (pane !== 'recent') { onCatalog?.(); return; }
    rowsHost.textContent = '正在读取…';
    let rows: RecentBlueprint[];
    try { rows = await entries(); } catch { rowsHost.textContent = '浏览器暂时无法读取最近记录'; return; }
    if (panel.hidden) return;
    rowsHost.replaceChildren();
    if (!rows.length) rowsHost.textContent = '还没有最近打开的蓝图';
    for (const row of rows) {
      const line = document.createElement('div'), button = document.createElement('button'), detail = document.createElement('span'), remove = document.createElement('button');
      button.className = 'recent-entry'; button.textContent = row.name;
      const stamp = new Date(row.lastOpened).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
      detail.textContent = [row.label,row.info,stamp].join(' · ');
      if (rows.some(other => other.id !== row.id && other.name === row.name)) detail.textContent += ' · ' + row.fingerprint.slice(0,8);
      button.append(detail);
      button.onclick = () => {
        close();
        void task(async () => { await reopen(row, open, report); });
      };
      remove.className = 'recent-remove'; remove.textContent = '×'; remove.title = '从最近蓝图移除'; remove.setAttribute('aria-label','移除记录 '+row.name);
      remove.onclick = async () => {
        try { await write(store => { store.delete(row.id); }); onRemove?.(row.id); if (!panel.hidden) await show(); }
        catch { rowsHost.textContent = '记录移除失败，请重试'; }
      };
      line.append(button,remove); rowsHost.append(line);
    }
    position();
  }
  anchor.onclick = () => { if (panel.hidden) void show(); else close(); };
  document.addEventListener('pointerdown',e => { if (!panel.hidden && !panel.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); });
  document.addEventListener('keydown',e => { if (!panel.hidden && e.key === 'Escape') { close(); anchor.focus(); } });
  window.addEventListener('resize',()=>{if (!panel.hidden) position();});
  window.addEventListener('scroll',()=>{if (!panel.hidden) position();},true);
  return {close};
}
