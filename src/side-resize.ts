import {preferences} from './session/storage.ts';
/**
 * [块] 侧栏宽度拖动
 * 负责: 侧栏右边缘的拖动条；配方书和其他标签页各记一个宽度（浏览器本地），双击恢复默认，方向键微调
 * 接入: main.ts 启动时 `installSideResize`，切换侧栏标签页后调用 `apply()`
 * 别用于: 窄屏布局（≤780px 时侧栏在 3D 视图下方，拖动条隐藏）
 * 关键词: 侧栏 宽度 拖动 配方书 记住宽度
 */

export interface SideResize {
  /** Applies the remembered width of the current tab (recipe book or not). */
  apply():void;
}

const keys = {book:'side-width-book', side:'side-width'} as const;
const read = (key:string) => { try { const v = Number(preferences.getItem(key)); return Number.isFinite(v) && v > 0 ? v : undefined; } catch { return; } };
const write = (key:string, v:number|undefined) => { try { if (v === undefined) preferences.removeItem(key); else preferences.setItem(key, String(Math.round(v))); } catch { /* Session only. */ } };

/** Width limits: the sidebar keeps its filters usable, the 3D view keeps at least 320 px. */
export function clampSideWidth(width:number, mainWidth:number) {
  return Math.round(Math.max(200, Math.min(width, mainWidth-320, 1000)));
}

export function installSideResize(main:HTMLElement, workspace:HTMLElement, isBook:()=>boolean):SideResize {
  const grip = document.createElement('div');
  grip.className = 'side-resize'; grip.tabIndex = 0;
  grip.setAttribute('role', 'separator'); grip.setAttribute('aria-orientation', 'vertical'); grip.setAttribute('aria-label', '侧栏宽度');
  grip.title = '拖动调整侧栏宽度，双击恢复默认';
  workspace.append(grip);
  const key = () => isBook() ? keys.book : keys.side;
  const sidebar = () => main.querySelector<HTMLElement>('aside.right');
  let frame = 0;
  const set = (width:number|undefined) => {
    const variable = isBook() ? '--book-width' : '--side-width';
    if (width === undefined) main.style.removeProperty(variable);
    else main.style.setProperty(variable, clampSideWidth(width, main.clientWidth)+'px');
    grip.setAttribute('aria-valuenow', String(Math.round(sidebar()?.getBoundingClientRect().width ?? 0)));
    cancelAnimationFrame(frame); frame = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  };
  const save = () => { const w = sidebar()?.getBoundingClientRect().width; write(key(), w); };
  grip.addEventListener('pointerdown', e => {
    if (e.button !== 0 || grip.classList.contains('dragging')) return;
    e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.classList.add('dragging');
    const start = sidebar()!.getBoundingClientRect().width;
    const move = (m:PointerEvent) => { if (m.pointerId === e.pointerId) set(start+m.clientX-e.clientX); };
    const up = (event:PointerEvent) => {
      if (event.pointerId !== e.pointerId) return;
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      grip.removeEventListener('lostpointercapture', up);
      grip.classList.remove('dragging');
      save();
    };
    grip.addEventListener('lostpointercapture', up);
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('dblclick', () => { write(key(), undefined); set(undefined); });
  grip.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const w = sidebar()?.getBoundingClientRect().width ?? 0;
    set(w+(e.key === 'ArrowRight' ? 1 : -1)*(e.shiftKey ? 50 : 10)); save();
  });
  // A smaller window keeps the remembered width only as far as it fits.
  window.addEventListener('resize', () => {
    // Live redraws also dispatch resize. Only restore the committed width outside a drag.
    if (grip.classList.contains('dragging')) return;
    const w = read(key());
    if (w === undefined) return;
    const fit = clampSideWidth(w, main.clientWidth)+'px';
    const variable = isBook() ? '--book-width' : '--side-width';
    if (main.style.getPropertyValue(variable) !== fit) main.style.setProperty(variable, fit);
  });
  return {apply() {
    main.style.removeProperty('--book-width');
    main.style.removeProperty('--side-width');
    const w = read(key());
    if (w !== undefined) set(w);
  }};
}
