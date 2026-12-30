import { phone } from '../ui/phone.ts';
import { el } from '../ui/elements.ts';
import {
  actions,
  usable,
  chord,
  currentKeys,
  defaults,
  keyName,
  saveKeys,
  shortcuts,
  type EditAction,
} from './shortcuts.ts';

export function installShortcutPanel(signal: AbortSignal, refresh: () => void) {
  const dialog = el('dialog', 'edit-dialog edit-keys');
  dialog.setAttribute('aria-label', '编辑快捷键');
  const list = el('div', 'key-list'),
    status = el('div', 'key-status'),
    footer = el('div', 'key-footer');
  const reset = el('button', '', '恢复默认'),
    close = el('button', '', '取消'),
    save = el('button', 'primary', '保存');
  const help =
    '点右侧按键再按新键。Esc 取消录入，重复键可交换。选区按住 Shift 锁面，滚轮上滚扩大、下滚缩小。沿 Y 轴移动时下滚升高、上滚降低。';
  status.setAttribute('role', 'status');
  footer.append(reset, close, save);
  dialog.append(el('strong', 'dialog-cap', '编辑快捷键'), status, list, footer);
  document.getElementById('app')!.append(dialog);
  let draft = currentKeys(),
    target: EditAction | undefined,
    swap: string | undefined;
  const buttons = new Map<EditAction, HTMLButtonElement>();
  const label = (action: EditAction) => (phone && action === 'library' ? '方块库' : shortcuts[action][0]);
  function paint(message = help) {
    status.textContent = message;
    for (const [action, button] of buttons) {
      button.textContent = target === action ? '请按键…' : keyName(draft[action]);
      button.setAttribute('aria-pressed', String(action === target));
      button.setAttribute('aria-label', label(action) + ' · ' + button.textContent);
    }
    save.disabled = !!target;
  }
  for (const action of actions) {
    if (phone && (action === 'walkHelp' || action === 'spectator')) continue;
    const row = el('div'),
      button = el('button');
    button.dataset.bind = action;
    buttons.set(action, button);
    row.append(el('span', '', label(action)), button);
    list.append(row);
    button.onclick = () => {
      swap = undefined;
      target = target === action ? undefined : action;
      paint(
        target
          ? '正在设置「' + label(target) + '」。可用字母、数字、方向键、Shift 组合或常用编辑组合键。'
          : help
      );
    };
  }
  function open() {
    draft = currentKeys();
    target = undefined;
    swap = undefined;
    paint();
    dialog.showModal();
    list.scrollTop = 0;
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!dialog.open || !target) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat || ['Shift', 'Control', 'Meta', 'Alt'].includes(e.key)) return;
      if (e.key === 'Escape') {
        target = undefined;
        paint();
        return;
      }
      const key = chord(e);
      if (!usable(target, key)) {
        swap = undefined;
        paint('此键已保留给移动、浏览器或系统，或暂不支持。请换一个键，按 Esc 取消。');
        return;
      }
      const other = actions.find((a) => a !== target && draft[a] === key);
      if (other) {
        if (!buttons.has(other) || !usable(other, draft[target])) {
          paint('此组合与漫游移动冲突，请先给当前操作分配一个空闲键。');
          return;
        }
        if (swap !== key) {
          swap = key;
          paint(keyName(key) + ' 已分配给「' + shortcuts[other][0] + '」。再按一次交换两项，按 Esc 取消。');
          return;
        }
        draft[other] = draft[target];
      }
      draft[target] = key;
      target = undefined;
      swap = undefined;
      paint('已调整，点「保存」生效。');
    },
    { signal, capture: true }
  );
  reset.onclick = () => {
    target = undefined;
    draft = defaults();
    paint('已恢复默认，点「保存」生效。');
  };
  close.onclick = () => dialog.close();
  save.onclick = () => {
    saveKeys(draft);
    dialog.close();
    refresh();
  };
  for (const id of ['edit-keys', 'settings-keys'])
    document.getElementById(id)!.addEventListener('click', open, { signal });
  signal.addEventListener('abort', () => dialog.remove(), { once: true });
}
