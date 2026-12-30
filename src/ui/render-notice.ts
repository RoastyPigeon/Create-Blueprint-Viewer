import project from '../../package.json' with { type: 'json' };
import type { GraphicsFault } from '../scene/graphics.ts';
import { browser } from './feedback.ts';

const labels: Record<GraphicsFault, string> = {
  unsupported: 'WebGL 2 · 无法创建上下文',
  initialization: 'WebGL 2 · 渲染器初始化失败',
  lost: 'WebGL 2 · 上下文丢失',
  restore: 'WebGL 2 · 画面尚未恢复',
};

export function renderNotice(retry: () => void, exitLesson?: () => void) {
  const panel = document.createElement('section');
  panel.id = 'render-notice';
  panel.hidden = true;
  panel.setAttribute('aria-labelledby', 'render-title');
  panel.innerHTML = `<div>
    <h2 id="render-title"></h2>
    <p id="render-reason"></p>
    <ol>
      <li>检查浏览器设置中是否已开启硬件加速。</li>
      <li>更新浏览器和显卡驱动，或换用支持 WebGL 2 的浏览器。</li>
      <li id="render-reload">重新加载页面后再试。</li>
    </ol>
    <div class="render-actions">
      <button class="primary" id="render-retry">重新尝试</button>
      <button id="render-export" hidden>导出当前蓝图</button>
      <button id="render-feedback">反馈问题</button>
      <button id="render-exit" hidden>退出思索</button>
    </div>
    <details><summary>查看错误详情</summary><pre></pre>
      <button id="render-copy">复制诊断信息</button>
    </details>
    <p role="status"></p>
  </div>`;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector<T>(selector)!;
  const again = get<HTMLButtonElement>('#render-retry');
  const output = get('[role=status]');
  const status = document.getElementById('status')!;
  const backup = get<HTMLButtonElement>('#render-export');
  const workspace = document.querySelector<HTMLElement>('.workspace')!;
  const settingsNote = document.createElement('p');
  settingsNote.className = 'hint';
  settingsNote.hidden = true;
  document.querySelector('#settings .settings-head')!.after(settingsNote);
  workspace.append(panel);
  const blocked: (() => void)[] = [];
  const controls =
    '#ponder-open,#new-blueprint,#open,#recent-toggle,#projects-open,#close,#instance,#resources,#retry-catalog,#preset,#performance-check,#drag-check,.view-tools button[aria-label="导出图片"]';
  let fault: GraphicsFault | undefined;
  let diagnostics = '';
  function lock() {
    document.body.classList.add('render-unavailable');
    for (const node of document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>(controls)) {
      if (node.disabled) continue;
      node.disabled = true;
      blocked.push(() => {
        node.disabled = false;
      });
    }
    for (const node of document.querySelectorAll<HTMLElement>(
      'main > aside, main > #side-handle, .workspace > :not(#render-notice), #recent-list'
    )) {
      if (!node.inert) {
        node.inert = true;
        blocked.push(() => {
          node.inert = false;
        });
      }
    }
  }
  function unlock() {
    document.body.classList.remove('render-unavailable');
    for (const undo of blocked.splice(0)) undo();
    get<HTMLDetailsElement>('details').open = false;
    settingsNote.hidden = panel.hidden = true;
  }
  // Ignore workbench shortcuts and file drops while the scene is suspended.
  const guard = (e: Event) => {
    if (!fault) return;
    if (e.type === 'keydown' || e.type === 'keyup') {
      if (e.target instanceof Element && e.target.closest('dialog')) return;
    } else e.preventDefault();
    e.stopImmediatePropagation();
  };
  for (const name of ['keydown', 'keyup', 'dragover', 'drop']) window.addEventListener(name, guard, true);
  again.onclick = () => {
    again.disabled = true;
    output.textContent = '正在检查三维渲染…';
    retry();
  };
  get('#render-feedback').onclick = () => document.getElementById('feedback-open')!.click();
  if (exitLesson) {
    get('#render-exit').hidden = false;
    get('#render-exit').onclick = exitLesson;
  }
  get('#render-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(diagnostics);
      output.textContent = '已复制诊断信息。';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(get('pre'));
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      output.textContent = '请手动复制上方的诊断信息。';
    }
  };
  return {
    get fault() {
      return fault;
    },
    diagnostic(): Record<string, string> {
      return fault ? { feature: labels[fault] } : {};
    },
    message(value: string) {
      if (!fault) status.textContent = value;
      else if (!backup.hidden) output.textContent = value;
    },
    show(reason: GraphicsFault, save?: () => void) {
      if (!fault) lock();
      fault = reason;
      const runtime = reason === 'lost' || reason === 'restore';
      status.textContent = runtime ? '三维渲染已中断' : '三维渲染不可用';
      panel.hidden = settingsNote.hidden = again.disabled = false;
      settingsNote.textContent =
        '三维渲染不可用，加载资源和画面检查已暂停。仍可修改偏好、查看资源说明或下载导出模组。';
      backup.hidden = !save;
      backup.onclick = save ?? null;
      get('#render-title').textContent = runtime ? '三维画面已中断' : '当前浏览器无法启动三维渲染';
      get('#render-reason').textContent = runtime
        ? '浏览器恢复图形连接后会自动重绘。当前内容仍在本页，重试不会清空编辑。'
        : '加载资源、查看和编辑蓝图需要 WebGL 2。设置、关于和反馈仍可使用。';
      get('#render-reload').textContent = runtime
        ? save
          ? '如需刷新或关闭页面，请先导出未保存的蓝图。'
          : '如有未保存的编辑，请保留本页，等待恢复。'
        : '重新加载页面后再试。';
      diagnostics = ['查看器 ' + project.version, '浏览器 ' + browser(), labels[reason]].join('\n');
      get('pre').textContent = diagnostics;
      output.textContent = reason === 'restore' ? '暂未恢复，请稍后重试。' : '';
    },
    clear() {
      if (!fault) return;
      fault = undefined;
      unlock();
      status.textContent = '三维渲染已恢复';
    },
  };
}
