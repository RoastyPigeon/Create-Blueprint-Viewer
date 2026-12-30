import { el } from '../ui/elements.ts';
import { catalog, type Topic } from './catalog.ts';

// Only completion flags belong to this reset. The first lesson bookmark, last
// course, and workbench have independent lifetimes.
export function courseRecords(store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  const key = (id: string) => 'ponder.done.' + id;
  return {
    record(id: string) {
      store.setItem(key(id), '1');
    },
    finished() {
      return new Set(catalog.filter(({ id }) => store.getItem(key(id)) === '1').map(({ id }) => id));
    },
    clear(pages: ReadonlySet<Topic>) {
      for (const id of pages) store.removeItem(key(id));
    },
  };
}

export function confirmClearRecords(count: number, clear: () => void) {
  const dialog = el('dialog', 'ponder-reset ponder-shell');
  const title = el('strong', 'ponder-heading ponder-cap', '清空全部通关记录？');
  const detail = el(
    'p',
    '',
    '将清除本机已通关的 ' + count + ' 页专项挑战记录。入门课进度和上次学习位置会保留。'
  );
  title.id = 'ponder-reset-title';
  detail.id = 'ponder-reset-detail';
  dialog.setAttribute('aria-labelledby', title.id);
  dialog.setAttribute('aria-describedby', detail.id);
  const actions = el('div', 'ponder-actions');
  const cancel = el('button', '', '取消');
  const confirm = el('button', 'primary', '确认清空');
  cancel.autofocus = true;
  cancel.onclick = () => dialog.close();
  confirm.onclick = () => {
    dialog.close();
    clear();
  };
  actions.append(cancel, confirm);
  dialog.append(title, detail, actions);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
