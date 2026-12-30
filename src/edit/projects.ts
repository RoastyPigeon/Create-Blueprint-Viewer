import type { ViewState } from '../view-memory.ts';
import type { EditHistory } from './history.ts';
import { el } from '../ui/elements.ts';
export interface Instance {
  builtin?: string;
  builtinName?: string;
  dropped: string[];
}
export interface ProjectInfo extends Instance {
  id: string;
  name: string;
  when: number;
  index: number;
  steps: number;
}
export interface Project extends ProjectInfo {
  data: ReturnType<EditHistory['snapshot']>;
  view: ViewState;
}

// An open connection lets pagehide start the last transaction synchronously.
let connection: IDBDatabase | undefined;
let opening: Promise<IDBDatabase> | undefined;
function database() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('blueprint-viewer-projects', 1);
    open.onupgradeneeded = () => {
      for (const store of ['info', 'projects']) open.result.createObjectStore(store);
    };
    open.onsuccess = () => {
      const db = open.result;
      const release = () => {
        if (connection === db) connection = undefined;
        db.close();
      };
      db.onversionchange = db.onclose = release;
      connection = db;
      resolve(db);
    };
    open.onerror = () => reject(open.error);
  }).finally(() => {
    opening = undefined;
  }));
}
async function access<T>(
  mode: IDBTransactionMode,
  action: (info: IDBObjectStore, projects: IDBObjectStore) => IDBRequest<T>
) {
  const db = connection ?? (await database());
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(['info', 'projects'], mode);
    tx.onabort = () => reject(tx.error ?? Error('草稿写入已中止。'));
    try {
      const request = action(tx.objectStore('info'), tx.objectStore('projects'));
      if (mode === 'readwrite') tx.commit?.();
      tx.oncomplete = () => resolve(request.result);
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}
export function saveProject(p: Project) {
  const { view, data, ...info } = p;
  return access('readwrite', (meta, projects) => {
    meta.put(info, p.id);
    return projects.put(p, p.id);
  });
}
type WorkProgress = NonNullable<
  ReturnType<ReturnType<typeof import('./workbench.ts').installWorkbench>['checkpoint']>
>;
interface Checkpoint {
  at: number;
  progress: WorkProgress;
}
// Store the transient tools separately so a manual draft open never starts a paste.
// The same transaction queue as saveProject keeps checkpoints behind pending edits.
export function saveProgress(id: string, at: number, progress: WorkProgress) {
  return access('readwrite', (_, store) => store.put({ at, progress }, 'tools:' + id));
}
export async function readProgress(id: string, at: number) {
  const saved = await access<Checkpoint | undefined>('readonly', (_, store) => store.get('tools:' + id));
  if (saved?.at === at) return saved.progress;
}
export function projectInfo(id: string) {
  return access<ProjectInfo | undefined>('readonly', (info) => info.get(id));
}
export async function readProject(id: string) {
  const project = await access<Project>('readonly', (_, store) => store.get(id));
  if (!project) throw Error('草稿已被移除。');
  return project;
}
export async function projectList(load: (project: Project) => Promise<void>, removed: (id: string) => void) {
  const items = await access<ProjectInfo[]>('readonly', (info) => info.getAll());
  const dialog = el('dialog', 'edit-dialog project-dialog');
  dialog.setAttribute('aria-label', '本机草稿');
  const title = el('strong', 'dialog-cap');
  const help = el('p', 'project-info');
  const list = el('ul', 'project-list');
  const close = el('button', '', '关闭');
  const footer = el('div', 'edit-confirm');
  footer.append(close);
  dialog.append(title, help, list, footer);
  function updateSummary() {
    const count = list.childElementCount;
    title.textContent = count ? '本机草稿 · ' + count + ' 份' : '本机草稿';
    help.textContent = count
      ? '点击草稿继续编辑。清除网站数据会删除草稿，请另行导出重要蓝图。'
      : '暂无草稿。打开编辑后可点「暂存」，停止编辑片刻也会自动保存。';
    list.hidden = !count;
  }
  for (const p of items.sort((a, b) => b.when - a.when)) {
    const row = el('li', 'project-row'),
      open = el('button', 'project-open'),
      del = el('button', 'project-delete', '删除');
    open.title = '继续编辑「' + p.name + '」';
    del.setAttribute('aria-label', '删除草稿「' + p.name + '」');
    const time = new Date(p.when).toLocaleString();
    const resources = [p.builtinName, ...p.dropped].filter(Boolean).join(' · ');
    open.append(
      el('b', 'project-name', p.name),
      el('span', 'project-progress', p.index + ' / ' + p.steps + ' 步'),
      el('span', 'project-time', time)
    );
    if (resources) open.append(el('span', 'project-sources', resources));
    open.onclick = async () => {
      try {
        open.disabled = true;
        const project = await readProject(p.id);
        dialog.close();
        await load(project);
      } catch (e) {
        window.alert((e as Error).message);
      } finally {
        open.disabled = false;
      }
    };
    del.onclick = async () => {
      if (!window.confirm('删除本机草稿「' + p.name + '」？不会删除原文件。')) return;
      try {
        await access('readwrite', (info, store) => {
          info.delete(p.id);
          store.delete('tools:' + p.id);
          return store.delete(p.id);
        });
        removed(p.id);
        row.remove();
        updateSummary();
        close.focus({ preventScroll: true });
      } catch (e) {
        window.alert((e as Error).message);
      }
    };
    row.append(open, del);
    list.append(row);
  }
  updateSummary();
  close.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  document.getElementById('app')!.append(dialog);
  dialog.showModal();
}
