import { phone } from '../ui/phone.ts';
import { keyLabel as key, slotAction, slotBadge, slotHint } from './shortcuts.ts';
import { operators } from './placement.ts';
import { installCatalog, dragType, store } from '../ui/catalog-browser.ts';
import { el } from '../ui/elements.ts';
import { installSlotIcons } from '../recipes/slot-icons.ts';
import { blockOptions, type BlockOption } from './block-catalog.ts';
import type { Resources } from '../resources.ts';
import type { ItemIcons } from '../item-icons.ts';
import { blueprintItems, savedIds } from '../session/blueprint-session.ts';
import type { Blueprint } from '../blueprint.ts';

import { bindingTool, bindingTips } from './binding-targets.ts';
interface PaletteDeps {
  resources(): Resources;
  blueprint(): Blueprint | undefined;
  icons: ItemIcons;
  walkHud: HTMLElement;
  select(option?: BlockOption): void;
}

/** Shared catalogue plus a persistent nine-slot loadout. Unavailable slots survive instance changes. */
export function installPalette(host: HTMLElement, deps: PaletteDeps) {
  host.classList.add('recipe-book');
  const storageKey = 'edit-hotbar-v1',
    saved = store.get(storageKey);
  const slots = Array.from({ length: 9 }, (_, i) => saved[i] ?? '');
  const bar = el('div', 'edit-hotbar'),
    held = el('span', 'walk-held'),
    title = el('strong'),
    status = el('p', 'rb-status');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', '快捷物品栏');
  deps.walkHud.append(held);
  const icon = installSlotIcons(host, { treeHost: host, icon: (id, pixels) => deps.icons.icon(id, pixels) });
  const empty = new Set<string>();
  let selected = 0,
    dirty = true,
    active = false,
    editing = false;
  const choices = new Map<string, BlockOption>();
  const catalog = installCatalog(host, {
    names: () => deps.resources().names,
    blueprintItems: () => {
      const bp = deps.blueprint();
      return bp ? blueprintItems(bp, deps.resources().catalog?.blockItems) : empty;
    },
    blueprintMentions: () => {
      const bp = deps.blueprint();
      return bp ? savedIds(bp) : empty;
    },
    iconFor: icon.iconFor,
    select: (item) => choose(selected, item.key),
    selected: () => slots[selected],
  });
  const toolbar = el('div', 'edit-tools'),
    head = el('div', 'edit-head');
  const tip = el('small', '', `${slotHint()} 换格 · 右键清空 · ${key('library')} 收起`);
  head.append(title, tip);
  toolbar.append(head);
  const browser = el('div', 'edit-browser');
  browser.append(status, catalog.listView);
  host.append(toolbar, bar, browser);
  // Move the real bar out of the collapsed sidebar. Keep one set of buttons and icon observers.
  const dock = el('div', 'edit-dock');
  const expand = el('button', '', `${key('library')} · 方块库`);
  expand.type = 'button';
  expand.onclick = () => window.dispatchEvent(new Event('side-panel-open'));
  dock.append(expand);
  document.querySelector('.workspace')!.append(dock);
  let inHand = false;
  function layout() {
    const floating =
      !inHand && active && document.body.classList.contains('panels-hidden') && !!deps.blueprint();
    dock.hidden = !floating;
    if (inHand) {
      if (bar.parentElement !== deps.walkHud) deps.walkHud.append(bar);
    } else if (floating) {
      if (bar.parentElement !== dock) dock.prepend(bar);
    } else if (bar.parentElement !== host) toolbar.after(bar);
  }
  window.addEventListener('resize', layout);
  layout();
  const buttons = slots.map((_, i) => {
    const button = el('button');
    button.type = 'button';
    button.onclick = () => choose(i);
    button.oncontextmenu = (e) => {
      e.preventDefault();
      choose(i, '');
    };
    button.ondragover = (e) => {
      if (!e.dataTransfer?.types.includes(dragType)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    };
    button.ondrop = (e) => {
      const key = e.dataTransfer?.getData(dragType);
      if (!key || !choices.has(key)) return;
      e.stopPropagation();
      e.preventDefault();
      choose(i, key);
    };
    bar.append(button);
    return button;
  });
  function paintSlots() {
    expand.textContent = key('library') + ' · 方块库';
    buttons.forEach((btn, i) => {
      const option = choices.get(slots[i]);
      btn.replaceChildren(el('small', '', slotBadge(i)));
      if (option) btn.append(icon.iconFor(option.key, 'slot'));
      else if (slots[i]) btn.append(el('span', '', '?'));
      btn.title =
        '快捷栏 ' +
        (i + 1) +
        '（' +
        key(slotAction(i)) +
        '）' +
        ' · ' +
        (option ? option.name + ' · ' + option.blockId : slots[i] ? slots[i] + '（当前资源不可用）' : '空');
      btn.setAttribute('aria-label', btn.title);
    });
  }
  function paintSelection(notify = true) {
    buttons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(selected === i)));
    const item = choices.get(slots[selected]);
    title.textContent =
      selected + 1 + ' · ' + (item?.name ?? (slots[selected] ? '当前资源不可用' : '选择方块'));
    held.textContent =
      item?.name ?? (slots[selected] ? '当前资源不可用' : '空手 · ' + key('library') + ' 选材');
    const binding = bindingTool(item?.blockId, deps.resources().bindingTargets);
    tip.textContent = !editing
      ? deps.blueprint()
        ? '点「编辑」开始搭建。查看时可先选材、测量范围。'
        : '先新建或打开蓝图，再点「编辑」搭建。'
      : binding
        ? bindingTips[binding]
        : item?.blockId === 'create:belt'
          ? '右键点两端 · 右键带头延长，Shift 右键缩短'
          : item && operators.has(item.blockId)
            ? `点工作盆、置物台或平带顶面自动隔一格 · ${key('turn')} 转向`
            : item
              ? `右键放置 · ${key('turn')} 转向 · ${key('box')} 框选 · ${key('library')} 收起`
              : `点击或拖入 · 右键清空 · ${slotHint()} 切换 · ${key('library')} 收起`;
    if (editing && phone)
      tip.textContent = item
        ? item.blockId === 'create:belt'
          ? '点选传送带的起点和终点'
          : '轻点快捷格换材料'
        : '轻点列表选材，再点快捷格切换';
    title.title = item?.blockId ?? '';
    for (const row of host.querySelectorAll<HTMLElement>('[data-block-key]'))
      row.setAttribute('aria-pressed', String(row.dataset.blockKey === item?.key));
    if (notify) deps.select(item);
  }
  function choose(i: number, key?: string) {
    if (i < 0 || i >= slots.length) return;
    selected = i;
    if (key !== undefined) {
      slots[i] = key;
      store.set(storageKey, slots);
      paintSlots();
    }
    if (choices.has(slots[i])) catalog.remember(slots[i]);
    paintSelection();
  }
  function show() {
    if (!dirty) {
      catalog.sync();
      return;
    }
    dirty = false;
    const res = deps.resources();
    const items = blockOptions(res.files.keys(), res.hasItem, res.names, res.catalog?.blockItems);
    for (const item of items) choices.set(item.key, item);
    catalog.source(res.catalogTags, items);
    status.textContent = '请在设置中加载游戏资源，或导入带有方块和物品的资源包。';
    status.hidden = !!items.length;
    catalog.listView.hidden = !items.length;
    catalog.refresh();
    paintSlots();
    paintSelection();
  }
  return {
    // Only one bar owns slot contents, shortcut labels and icon subscriptions.
    // In first person it is passive so mouse input still reaches the crosshair.
    showHotbar(on: boolean) {
      if (inHand === on) return;
      inHand = on;
      bar.inert = on;
      deps.walkHud.hidden = !on;
      layout();
      if (on && dirty) show();
    },
    refreshKeys() {
      paintSlots();
      paintSelection(false);
    },
    cycleSlot(step: number) {
      choose((selected + step + slots.length) % slots.length);
    },
    query: catalog.query,
    toolbar,
    browser,
    choose,
    get slot() {
      return selected;
    },
    get selected() {
      return choices.get(slots[selected]);
    },
    initialBlock() {
      if (!slots[selected] && choices.has('minecraft:stone')) choose(selected, 'minecraft:stone');
    },
    canEquip: (key: string) => choices.has(key),
    equip(key: string) {
      if (choices.has(key)) choose(selected, key);
    },
    setEditing(on: boolean) {
      if (editing === on) return;
      editing = on;
      paintSelection(false);
    },
    setActive(on: boolean) {
      if (active === on) return;
      active = on;
      layout();
      if (on) show();
      else catalog.closeMenu();
    },
    resourcesChanged() {
      dirty = true;
      catalog.reset();
      icon.reset();
      choices.clear();
      if (active || inHand) show();
    },
    blueprintChanged() {
      layout();
      if (!dirty) catalog.refresh();
    },
    dispose() {
      window.removeEventListener('resize', layout);
      dock.remove();
      held.remove();
      bar.remove();
      catalog.dispose();
      icon.dispose();
    },
  };
}
