import { filterBlockNames } from './block-index.ts';
import { refreshPinyin } from './pinyin.ts';
import type { Viewer } from './renderer.ts';
import type { Blueprint, Block, State } from './blueprint.ts';
export function installVisibilityMenu(
  viewer: Viewer,
  getBlueprint: () => Blueprint | undefined,
  name: (s: State) => string,
  isBusy: () => boolean
) {
  const menu = document.createElement('div');
  menu.className = 'block-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', '显示与隐藏');
  (document.getElementById('app') ?? document.body).append(menu);
  const manager = document.createElement('button');
  manager.id = 'hidden-blocks';
  manager.textContent = '已隐藏 0';
  manager.title = '恢复被手动隐藏的方块';
  manager.hidden = true;
  (
    document.querySelector('.view-toolbar .tool-group[aria-label="显示"]') ??
    document.querySelector('.view-toolbar')!
  ).append(manager);
  // Windows may dispatch contextmenu after pointerup has opened/focused this overlay.
  // Catch it before it reaches either the canvas or the newly opened menu.
  document.addEventListener(
    'contextmenu',
    (e) => {
      const target = e.target;
      if (
        target instanceof Node &&
        (viewer.renderer.domElement.contains(target) || menu.contains(target) || manager.contains(target))
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    { capture: true }
  );
  const close = () => {
    menu.hidden = true;
  };
  const keepInView = (x = menu.offsetLeft, y = menu.offsetTop) => {
    if (menu.hidden) return;
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8)) + 'px';
  };
  // Both expanding a section and filtering its results change the popup height.
  new ResizeObserver(() => keepInView()).observe(menu);
  const refresh = () => {
    viewer.setSlice(viewer.slice);
    manager.textContent = `已隐藏 ${viewer.visibility.hidden.size}`;
    manager.hidden = !viewer.visibility.hidden.size;
  };
  function show(block: Block | undefined, x: number, y: number) {
    if (isBusy()) return;
    const bp = getBlueprint();
    if (!bp) return;
    menu.replaceChildren();
    const group = viewer.multiPicked;
    const hidden = [...viewer.visibility.hidden];
    const heading = document.createElement('div');
    heading.className = 'visibility-heading';
    const title = document.createElement('strong');
    title.textContent = '显示与隐藏';
    heading.append(title);
    if (block) {
      const subject = document.createElement('span'),
        coords = document.createElement('span');
      subject.className = 'visibility-subject';
      subject.textContent = subject.title = name(bp.palette[block.state]);
      coords.textContent = block.pos.join(' / ');
      heading.append(subject, coords);
    } else if (group.length || hidden.length) {
      const count = document.createElement('span');
      count.textContent = group.length ? '已选 ' + group.length + ' 个' : '已隐藏 ' + hidden.length + ' 个';
      heading.append(count);
    }
    menu.append(heading);
    const actionRow = (variant = '') => {
      const actions = document.createElement('div');
      actions.className = ('visibility-actions ' + variant).trim();
      menu.append(actions);
      return actions;
    };
    const button = (label: string, action: () => void, parent: HTMLElement = menu, count?: number) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.textContent = label;
      if (count !== undefined) {
        const quantity = document.createElement('small');
        quantity.textContent = `（${count} 个）`;
        b.append(quantity);
      }
      b.onclick = () => {
        action();
        refresh();
        close();
      };
      parent.append(b);
      return b;
    };
    if (group.length) {
      const actions = actionRow('visibility-multi');
      button(
        '隐藏多选方块',
        () => {
          viewer.select();
          viewer.visibility.hide(group);
        },
        actions
      );
      button('取消多选', () => viewer.select(), actions);
    }
    if (block) {
      const id = bp.palette[block.state].name,
        same = bp.blocks.filter((b) => bp.palette[b.state].name === id);
      const actions = actionRow();
      button(
        id === 'create:factory_gauge' ? '隐藏这一格（全部仪表）' : '隐藏这个方块',
        () => viewer.visibility.hide([block]),
        actions
      );
      button('隐藏同类型', () => viewer.visibility.hide(same), actions, same.length).title =
        '按方块 ID 匹配，包含不同朝向';
      const axes = ['X', 'Y', 'Z'] as const,
        directions = ['东西', '上下', '南北'] as const;
      for (const kind of ['layer', 'column'] as const) {
        const row = document.createElement('div');
        row.className = 'visibility-axes';
        const label = document.createElement('span');
        label.textContent = kind === 'layer' ? '隐藏整层' : '隐藏一列';
        row.append(label);
        menu.append(row);
        for (const axis of [0, 1, 2] as const) {
          const tip =
            kind === 'layer'
              ? '隐藏 ' + axes[axis] + ' = ' + block.pos[axis] + ' 的整层'
              : '隐藏穿过当前方块、沿 ' + axes[axis] + ' 轴的一列';
          const option = button(axes[axis], () => viewer.visibility.hideAligned(bp, block, kind, axis), row);
          option.title = tip + '（' + directions[axis] + '）';
          option.setAttribute('aria-label', option.title);
        }
      }
      if (same.some((b) => viewer.visibility.hidden.has(b)))
        button('恢复显示同类型', () => viewer.visibility.show(same));
    }
    if (hidden.length) {
      const restore = actionRow('visibility-restore');
      button('撤销上一次隐藏', () => viewer.visibility.undo(), restore);
      button('恢复全部显示', () => viewer.visibility.clear(), restore, hidden.length);
      const types = new Map<string, Block[]>();
      for (const b of hidden) {
        const id = bp.palette[b.state].name,
          list = types.get(id) ?? [];
        list.push(b);
        types.set(id, list);
      }
      const typeDetails = document.createElement('details'),
        typeTitle = document.createElement('summary');
      typeTitle.textContent = '按类型恢复显示';
      typeDetails.append(typeTitle);
      menu.append(typeDetails);
      for (const blocks of types.values())
        button(
          name(bp.palette[blocks[0].state]),
          () => viewer.visibility.show(blocks),
          typeDetails,
          blocks.length
        );
      const details = document.createElement('details'),
        summary = document.createElement('summary');
      summary.textContent = '恢复某个方块';
      details.append(summary);
      menu.append(details);
      const input = document.createElement('input');
      input.placeholder = '搜索名称、拼音、ID 或坐标';
      input.setAttribute('aria-label', '搜索已隐藏方块');
      details.append(input);
      const list = document.createElement('div');
      details.append(list);
      const populate = () => {
        list.replaceChildren();
        refreshPinyin(input, populate);
        const query = input.value.trim();
        const matches = query
          ? filterBlockNames(
              hidden,
              query,
              (state) => ({ name: name(bp.palette[state]), id: bp.palette[state].name }),
              true
            )
          : hidden;
        for (const b of matches.slice(0, 60))
          button(
            `${name(bp.palette[b.state])} · ${b.pos.join(' / ')}`,
            () => viewer.visibility.show([b]),
            list
          );
        if (matches.length > 60) {
          const tip = document.createElement('p');
          tip.textContent = '仅列出前 60 个，请输入名称或坐标缩小范围。';
          list.append(tip);
        }
      };
      input.oninput = populate;
      populate();
    }
    const tip = document.createElement('p');
    tip.textContent = hidden.length
      ? '恢复后仍受当前剖切范围限制。'
      : block || group.length
        ? '仅影响显示，可从顶部「已隐藏」恢复。'
        : '右键单击方块，选择要隐藏的范围。';
    menu.append(tip);
    menu.hidden = false;
    menu.scrollTop = 0;
    keepInView(x, y);
    menu.querySelector<HTMLButtonElement>('button')?.focus();
  }
  viewer.onContext = show;
  manager.onclick = () => {
    const r = manager.getBoundingClientRect();
    show(undefined, r.left, r.bottom);
  };
  document.addEventListener('pointerdown', (e) => {
    if (!menu.contains(e.target as Node) && e.target !== manager) close();
  });
  // A viewport resize is not a dismissal. Keep the active menu, its filters
  // and keyboard focus, even when the viewport shrinks around it.
  window.addEventListener('resize', () => keepInView());
  document.addEventListener('keydown', (e) => {
    if (menu.hidden) return;
    if (e.key === 'Escape') {
      close();
      manager.focus();
      return;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !(e.target instanceof HTMLInputElement)) {
      const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button')].filter(
          (b) => b.getClientRects().length
        ),
        i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(i + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus();
      e.preventDefault();
    }
  });
  return () => {
    manager.textContent = `已隐藏 ${viewer.visibility.hidden.size}`;
    manager.hidden = !viewer.visibility.hidden.size;
    close();
  };
}
