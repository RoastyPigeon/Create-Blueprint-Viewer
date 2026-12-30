import { el } from './elements.ts';

/** Works with both inventory items and block states. The caller supplies ordering and filter semantics. */
export interface PickerItem {
  key: string;
  id: string;
  name: string;
}
export function itemRow(item: Pick<PickerItem, 'name' | 'id'>, icon: HTMLElement, action?: () => void) {
  const row = action ? el('button', 'rb-row') : el('div', 'rb-row');
  if (row instanceof HTMLButtonElement) row.type = 'button';
  if (action) row.onclick = action;
  row.title = item.id;
  const text = el('span', 'rb-row-text');
  text.append(el('span', 'rb-row-name', item.name), el('small', '', item.id));
  row.append(icon, text);
  return row;
}

export function withRecipeButton(row: HTMLElement, name: string, open: () => void) {
  const wrap = el('div', 'rb-row-wrap rb-recipe-row');
  row.title += (row instanceof HTMLButtonElement ? ' · 单击选用' : '') + ' · 点「配方」查看做法与用途';
  const detail = el('button', 'rb-open-recipe', '配方');
  detail.type = 'button';
  detail.setAttribute('aria-label', '查看配方：' + name);
  detail.onclick = open;
  wrap.append(row, detail);
  return wrap;
}

export function visibleRange(length: number, scrollTop: number, height: number, rowHeight: number) {
  const first = Math.min(length, Math.max(0, Math.floor(scrollTop / rowHeight) - 5));
  return [first, Math.min(length, first + Math.ceil(height / rowHeight) + 10)] as const;
}
export function itemPicker<T extends PickerItem>(
  scroller: HTMLElement,
  options: {
    items: () => readonly T[];
    icon: (item: T) => HTMLElement;
    action: (item: T) => (() => void) | undefined;
    decorate?: (item: T, row: HTMLElement) => HTMLElement;
    rowHeight?: number;
  }
) {
  const rowHeight = options.rowHeight ?? (window.matchMedia('(pointer: coarse)').matches ? 44 : 38),
    spacer = el('div', 'rb-spacer'),
    rows = el('div', 'rb-rows');
  scroller.append(spacer, rows);
  let oldFirst = -1,
    oldLast = -1;
  function draw(force = false) {
    const items = options.items();
    const [first, last] = visibleRange(items.length, scroller.scrollTop, scroller.clientHeight, rowHeight);
    if (!force && oldFirst === first && oldLast === last) return;
    oldFirst = first;
    oldLast = last;
    spacer.style.height = items.length * rowHeight + 'px';
    rows.style.transform = 'translateY(' + first * rowHeight + 'px)';
    const visible = document.createDocumentFragment();
    for (const item of items.slice(first, last)) {
      const row = itemRow(item, options.icon(item), options.action(item));
      row.style.height = rowHeight + 'px';
      visible.append(options.decorate?.(item, row) ?? row);
    }
    rows.replaceChildren(visible);
  }
  const scroll = () => draw();
  scroller.addEventListener('scroll', scroll);
  const resize = new ResizeObserver(() => draw(true));
  resize.observe(scroller);
  return {
    draw,
    dispose() {
      resize.disconnect();
      scroller.removeEventListener('scroll', scroll);
      rows.remove();
      spacer.remove();
    },
  };
}
