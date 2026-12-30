import type { EditorDeps } from './editor.ts';
import { EditHistory } from './history.ts';
import { readProject, saveProject, projectList, type Instance, type Project } from './projects.ts';
import { captureView } from '../view-memory.ts';
import { exportBlueprint } from './export.ts';
import { el } from '../ui/elements.ts';

// A new blueprint has no source file, so checkpoint it even at step zero.
export function projectControls(
  deps: EditorDeps,
  current: () => EditHistory | undefined,
  open: () => EditHistory,
  restored: (h: EditHistory) => void,
  sync: () => void,
  signal: AbortSignal
) {
  const node = (id: string) => document.getElementById('edit-' + id)!;
  const status = node('status');
  let projectId: string | undefined,
    savedIndex = -1,
    timer: number | undefined,
    stamp = 0;
  const save = node('save') as HTMLButtonElement,
    download = node('download') as HTMLButtonElement;
  // Only explicit actions need a confirmation. Autosaves keep the toolbar status.
  let notice: HTMLElement | undefined;
  function confirmAction(text: string) {
    if (deps.temporary || signal.aborted) return;
    notice?.remove();
    const item = el('div', 'action-notice', text);
    item.setAttribute('aria-hidden', 'true');
    status.closest('.workspace')?.append(item);
    notice = item;
    window.setTimeout(() => item.remove(), 1910);
  }
  const forget = () => {
    notice?.remove();
    window.clearTimeout(timer);
    timer = undefined;
    stamp++;
    projectId = undefined;
    savedIndex = -1;
  };
  const pending = () => {
    if (deps.temporary) return false;
    const h = current();
    return !!h && (!!h.entries.length || !!projectId) && savedIndex !== h.index;
  };
  async function persist() {
    if (deps.temporary) return true;
    const bp = deps.blueprint(),
      h = current();
    if (!bp || !h) return;
    window.clearTimeout(timer);
    timer = undefined;
    const token = ++stamp,
      id = (projectId ??= crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-'));
    const { viewer } = deps;
    const project: Project = {
      ...deps.instance(),
      name: bp.name,
      id,
      index: h.index,
      steps: h.entries.length,
      when: Date.now(),
      data: h.snapshot(),
      view: captureView(
        viewer.camera,
        viewer.controls,
        viewer.slice,
        viewer.ghostLayers,
        viewer.ghostOpacity
      ),
    };
    status.textContent = '正在暂存…';
    try {
      await saveProject(project);
      if (token !== stamp) return;
      savedIndex = project.index;
      status.textContent = '已暂存';
      return true;
    } catch {
      if (token !== stamp) return;
      status.textContent = '暂存失败';
      deps.message('浏览器无法暂存。请导出新蓝图后再关闭页面。');
    }
  }
  save.onclick = () => {
    if (!deps.blocked() && deps.blueprint()) {
      open();
      void persist().then((saved) => {
        if (saved) confirmAction('✓ 已暂存当前蓝图');
      });
    }
  };
  download.onclick = () => {
    if (deps.blocked() || !deps.blueprint()) return;
    void deps.task(async () => {
      const h = open(),
        bp = h.current();
      if (!bp.dataVersion && !deps.resources().dataVersion) throw Error('请先加载目标版本的游戏资源。');
      const bytes = exportBlueprint(bp, h.frame.shift, deps.resources().dataVersion);
      const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'application/gzip' }));
      const a = el('a');
      a.href = url;
      a.download = bp.fromScratch ? bp.name : bp.name.replace(/\.nbt$/i, '') + '-编辑-' + Date.now() + '.nbt';
      a.click();
      confirmAction('已发起 NBT 下载，请查看浏览器下载记录');
      deps.message('已发起 NBT 下载 · ' + a.download + '。请在浏览器下载记录中确认。');
      download.dispatchEvent(new Event('blueprint-exported'));
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
  };
  async function restore(project: Project) {
    if (!discard()) return;
    const h = EditHistory.restore(project.data);
    await deps.task(async () => {
      await deps.resume(project, h.current());
      forget();
      projectId = project.id;
      savedIndex = h.index;
      restored(h);
      sync();
    });
  }
  document.getElementById('projects-open')!.onclick = () => {
    if (deps.temporary || deps.blocked()) return;
    void projectList(restore, (id) => {
      if (projectId === id) {
        forget();
        sync();
      }
    }).catch(() => deps.message('浏览器无法打开本机草稿。'));
  };
  function discard() {
    return !pending() || window.confirm('最近的修改尚未暂存，继续会丢失这些修改。确定放弃吗？');
  }
  signal.addEventListener('abort', forget, { once: true });
  return {
    forget,
    pending,
    get id() {
      return projectId;
    },
    saveNew() {
      open();
      return persist();
    },
    flush() {
      if (timer !== undefined) void persist();
    },
    async resume(id: string, view: Project['view'] | undefined, instance: Instance) {
      const project = await readProject(id);
      await restore({ ...project, ...instance, view: view ?? project.view });
    },
    discard,
    changed() {
      if (deps.temporary) return;
      stamp++;
      savedIndex = -1;
      window.clearTimeout(timer);
      // Establish the draft and its connection on the first edit of an imported file.
      if (!projectId) void persist();
      else timer = window.setTimeout(() => void persist(), 1300);
    },
    render(enabled: boolean, index: number) {
      save.hidden = download.hidden = !enabled;
      const bp = deps.blueprint();
      download.disabled = !!bp?.fromScratch && !bp.blocks.length;
      status.hidden = !enabled && !index;
      status.textContent = deps.temporary
        ? '练习副本'
        : pending()
          ? index === 0
            ? '已回到起点 · 待暂存历史'
            : '等待自动暂存'
          : savedIndex === index
            ? '已暂存'
            : '仅本页';
    },
  };
}
