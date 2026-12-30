import { graphNavigation } from './recipes/graph-navigation.ts';
import { el } from './ui/elements.ts';
import { readMap, writeMap } from './recipes/preferences.ts';
import { ratePanel } from './recipes/rate-panel.ts';
import type { StationMatch } from './efficiency/stations.ts';
import { preferences } from './session/storage.ts';
import {
  buildTree,
  chainOf,
  foldSegment,
  foldTree,
  formatAmount,
  packOf,
  sourcesFor,
  treeTotals,
  type ProcessPack,
  type TreeNode,
  type TreeRecipe,
  type TreeSource,
  type TreeChoice,
  type Stop,
  type Via,
} from './recipe-tree.ts';
import { numberDisplay, themeFor } from './appearance.ts';
import { machinesFor } from './recipe-book-data.ts';
import { stackKey } from './recipe-index.ts';
import type { RecipeEntry, Slot } from './recipe-reader.ts';
/**
 * [块] 配方树面板
 * 负责: 从配方书打开的二次展开面板，盖在三维视图上：EMI 式从上往下的图和缩进列表两种视图；点节点弹出做法列表（书签在前，变种合并，可设为默认、直接提供）；多选一原料的成员网格；产物份数（滚轮 / Shift ±16）；合计；机器定位
 * 接入: `installRecipeTree(deps)`，配方书调 `open(key, recipeId?)`；Esc 或“收起”关闭
 * 别用于: 树的计算（recipe-tree.ts）、配方卡的样子（配方书的 card）
 * 依据: docs/RECIPE-BOOK.md「配方树」（参考 EMI）
 * 关键词: 配方树 图 列表 选做法 设为默认 直接提供 份数 滚轮 成员 合计 剩余 定位 缩放 拖动
 */
export interface RecipeTreeDeps {
  /** Where the panel goes: over the 3D view. */
  host: HTMLElement;
  source(): TreeSource | undefined;
  name(key: string): string;
  iconFor(key: string, size?: 'slot', tagHint?: string): HTMLElement;
  /** Whether the book knows this item (a machine block to draw as an icon). */
  known(key: string): boolean;
  typeLabel(type: string): string;
  /** The book's recipe card. */
  card(r: TreeRecipe): HTMLElement;
  blueprintMachines(ids: string[], type: string, recipe?: RecipeEntry): StationMatch[];
  locateMachines(match: StationMatch): void;
  /** Shows the item's page in the book. */
  openItem(key: string): void;
  marks(): ReadonlySet<string>;
  blueprintRecipes(): ReadonlySet<string>;
  /** Minecraft version of the loaded resources (the mixer's timing differs). */
  gameVersion?(): string | undefined;
  /** Whether a blueprint is open, to compare machine counts with it. */
  blueprintOpen?(): boolean;
}
const button = (cls: string, text: string, title?: string) => {
  const b = el('button', cls, text);
  b.type = 'button';
  if (title) b.title = title;
  return b;
};
const keys = {
  saved: 'recipe-tree-choices',
  local: 'recipe-tree-local',
  fold: 'recipe-tree-open',
  view: 'recipe-tree-view',
  exact: 'recipe-tree-exact',
  sum: 'recipe-tree-sum',
  last: 'recipe-tree-last',
  by: 'recipe-tree-byproducts',
  void: 'recipe-tree-void',
  seg: 'recipe-tree-folded',
  kept: 'recipe-tree-kept',
  packs: 'recipe-tree-packs',
  rate: 'recipe-tree-rate',
} as const;
const stopLabels: Record<Stop, string> = {
  raw: '原材料',
  unresolved: '选择做法',
  provided: '直接提供',
  cycle: '循环',
  limit: '太大未展开',
};
const stopTitles: Record<Stop, string> = {
  raw: '原材料：采集、掉落或世界生成（有做法的也可以点开选）',
  unresolved: '还没选用哪种做法，先算作需要提供的材料。点它选一种',
  provided: '你选了直接提供：不往下展开',
  cycle: '上面已经在做它了：再往下会绕回去，所以停在这里',
  limit: '配方树太大，这里没有再展开',
};
const viaLabels: Record<Via, string> = {
  local: '',
  saved: '默认',
  mark: '书签',
  blueprint: '蓝图选用',
  only: '',
};
const viaTitles: Record<Via, string> = {
  local: '这棵配方树里选的',
  saved: '设为默认的做法，所有配方树都用它',
  mark: '书签配方：自动用它',
  blueprint: '蓝图里有机器选了这个配方',
  only: '只有这一种做法',
};

const nodeW = 78,
  nodeH = 60,
  gapX = 14,
  rowH = 100;

export function installRecipeTree(deps: RecipeTreeDeps) {
  const lifetime = new AbortController();
  const panel = el('section', 'rt-panel');
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '配方树');
  deps.host.append(panel);
  let root: string | undefined,
    batches = 1,
    view: 'graph' | 'list' = preferences.getItem(keys.view) === 'list' ? 'list' : 'graph',
    exact = preferences.getItem(keys.exact) === '1';
  let saved = readMap<string>(keys.saved),
    local = readMap<Record<string, string>>(keys.local),
    folds = readMap<boolean>(keys.fold);
  let blueprint: ReadonlySet<string> = new Set(),
    marked: ReadonlySet<string> = new Set();
  const localOf = () => (local[root!] ??= {});
  const isOpen = (path: string, fallback: boolean) =>
    typeof folds[path] === 'boolean' ? folds[path] : fallback;
  const setFold = (path: string, on: boolean) => {
    folds[path] = on;
    const list = Object.keys(folds);
    if (list.length > 3000) for (const k of list.slice(0, list.length - 3000)) delete folds[k];
    writeMap(keys.fold, folds);
    draw();
  };
  // Runs folded by the player, by node path: the 工序包 name, or "" for a plain fold. Display only.
  const segs = readMap<string>(keys.seg);
  const setSeg = (path: string, name: string | undefined) => {
    if (name === undefined) delete segs[path];
    else segs[path] = name;
    writeMap(keys.seg, segs);
    draw();
  };
  const segOf = (path: string) => (typeof segs[path] === 'string' ? segs[path] : undefined);
  // Branches kept open inside a folded run, by node path.
  const kept = readMap<boolean>(keys.kept);
  const setKept = (path: string, on: boolean) => {
    if (on) kept[path] = true;
    else delete kept[path];
    writeMap(keys.kept, kept);
    draw();
  };
  const keptOf = (path: string) => kept[path] === true;
  // 工序包: picks of a folded run kept under a name, offered wherever that item comes up.
  let packs: ProcessPack[] = (() => {
    try {
      const v = JSON.parse(preferences.getItem(keys.packs) ?? '[]');
      return Array.isArray(v)
        ? v.filter(
            (p) =>
              p &&
              typeof p.key === 'string' &&
              typeof p.name === 'string' &&
              p.picks &&
              typeof p.picks === 'object'
          )
        : [];
    } catch {
      return [];
    }
  })();
  const savePacks = () => {
    try {
      preferences.setItem(keys.packs, JSON.stringify(packs));
    } catch {
      /* Session only. */
    }
  };
  /** Uses a pack: its picks become this tree's, and the node at `path` (if any) is folded under the pack's name. */
  function usePack(p: ProcessPack, path?: string) {
    Object.assign(localOf(), p.picks, p.choices);
    writeMap(keys.local, local);
    if (path) setSeg(path, p.name);
    else draw();
  }
  /** The real (unfolded) node at a path of the last tree drawn. */
  let lastTree: TreeNode | undefined, lastShown: TreeNode | undefined;
  const realNode = (path: string) => {
    const find = (n: TreeNode): TreeNode | undefined =>
      n.path === path ? n : n.children.map(find).find(Boolean);
    return lastTree && find(lastTree);
  };
  /** A pick for an item (recipe id, "" to provide it) or a choice slot (member key); undefined clears it. */
  function pick(key: string, value: string | undefined, everywhere: boolean) {
    const mine = localOf();
    if (value === undefined) {
      delete mine[key];
      delete saved[key];
    } else if (everywhere) {
      saved[key] = value;
      delete mine[key];
    } else mine[key] = value;
    writeMap(keys.saved, saved);
    writeMap(keys.local, local);
    draw();
  }

  // ---------- head ----------
  const head = el('div', 'rt-head'),
    title = el('div', 'rt-title');
  // The recipe multiplier, like EMI's "×1" beside the root: how many times the top recipe runs (the root node shows the products).
  // Beside the root when space allows, otherwise in the title. Type or roll the wheel (Shift: 16).
  let titleFor: string | undefined;
  const count = el('input', 'rt-amount');
  count.type = 'text';
  count.inputMode = 'numeric';
  count.value = '1';
  count.setAttribute('aria-label', '配方运行次数');
  const fitCount = () => {
    countBox.style.setProperty('--places', String(Math.min(7, Math.max(1, count.value.length))));
  };
  // The input remains the only focus target. Decorative digits never replace the editable value.
  const digits = el('span', 'rt-digits');
  digits.setAttribute('aria-hidden', 'true');
  const display = numberDisplay(digits);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const showDigits = (refresh = false) => {
    if (panel.hidden) return;
    const theme = themeFor(document.documentElement.dataset.theme ?? null);
    display.show(String(batches), theme, refresh, !reduced.matches && document.activeElement !== count);
  };
  const themeChange = new MutationObserver(refreshDigits);
  const showCount = () => {
    count.value = String(batches);
    fitCount();
    showDigits();
  };
  /** `typed`: the box keeps what is being typed until it is left; wheel and arrows show the new amount at once. */
  const setBatches = (n: number, typed = false) => {
    n = Math.max(1, Math.min(1e6, Math.floor(n)));
    if (n !== batches) {
      batches = n;
      draw();
    }
    if (!typed) showCount();
  };
  count.oninput = () => {
    count.value = count.value.replace(/\D/g, '');
    fitCount();
    const v = Number(count.value);
    if (v >= 1) setBatches(v, true);
  };
  count.onchange = showCount;
  count.onblur = () => {
    showCount();
    placeCount();
  };
  count.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      showCount();
      count.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      setBatches(batches + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 16 : 1));
    }
  };
  count.onfocus = () => {
    display.stop();
    count.select();
  };
  const countBox = el('label', 'rt-target');
  countBox.append(el('span', '', '×'), count, digits, el('small', '', '次'));
  countBox.title =
    '配方倍数：最上面的配方做几次（产物数量见节点）。直接输入，或在这里滚动滚轮调整（按住 Shift 一次 16）';
  const titleSlot = el('span', 'rt-title-slot');
  const wheelBatches = (e: WheelEvent) => {
    if (e.ctrlKey) return;
    e.preventDefault();
    e.stopPropagation();
    setBatches(batches + (e.shiftKey ? 16 : 1) * (e.deltaY < 0 || e.deltaX < 0 ? 1 : -1));
  };
  countBox.addEventListener('wheel', wheelBatches, { passive: false });
  const views = el('span', 'rt-views');
  const graphBtn = button('', '图', 'EMI 式：从上往下的图'),
    listBtn = button('', '列表', '缩进列表');
  graphBtn.onclick = () => setView('graph');
  listBtn.onclick = () => setView('list');
  views.append(graphBtn, listBtn);
  const rounding = el('span', 'rt-views');
  const wholeBtn = button('', '整次', '每一步按整次合成算，多出来的列在“剩余”'),
    exactBtn = button('', '小数', '按比例算平均用量，不取整');
  wholeBtn.onclick = () => setExact(false);
  exactBtn.onclick = () => setExact(true);
  rounding.append(wholeBtn, exactBtn);
  const zooms = el('span', 'rt-zooms');
  const zoomOut = button('', '−', '缩小（滚轮）'),
    zoomIn = button('', '+', '放大（滚轮）'),
    fit = button('', '回正', '缩放到放得下整棵树，并放回中间');
  zoomOut.onclick = () => navigation.zoomBy(1 / 1.2);
  zoomIn.onclick = () => navigation.zoomBy(1.2);
  fit.onclick = () => navigation.fitZoom();
  zooms.append(zoomOut, zoomIn, fit);
  const close = button('rt-close', '收起 ✕', '收起配方树，回到蓝图（Esc）');
  close.onclick = () => hide();
  // 副产物: each recipe's side outputs drawn on the top row, tied to their recipe by a dashed line.
  let showBy = preferences.getItem(keys.by) === '1';
  const byBtn = button('', '副产物', '在最上面一行、各配方的上方显示它的副产物，用虚线连回去');
  // Side outputs marked to be destroyed: kept out of the graph, listed (and restored) under 剩余.
  const voided = new Set<string>(
    (() => {
      try {
        const v = JSON.parse(preferences.getItem(keys.void) ?? '[]');
        return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
      } catch {
        return [];
      }
    })()
  );
  const setVoid = (key: string, on: boolean) => {
    if (on) voided.add(key);
    else voided.delete(key);
    try {
      preferences.setItem(keys.void, JSON.stringify([...voided]));
    } catch {
      /* Session only. */
    }
    draw();
  };
  byBtn.onclick = () => {
    showBy = !showBy;
    try {
      preferences.setItem(keys.by, showBy ? '1' : '0');
    } catch {
      /* Session only. */
    }
    draw();
    if (showBy && view === 'graph' && !panel.hidden) navigation.fitOverflow();
  };
  head.append(title, rounding, views, byBtn, zooms, close);
  const body = el('div', 'rt-body'),
    main = el('div', 'rt-main'),
    sum = el('aside', 'rt-sum');
  const chooser = el('div', 'rt-chooser');
  chooser.hidden = true;
  chooser.setAttribute('role', 'dialog');
  // The summary column folds away on its own, like the left side panel.
  const sumHandle = button('rt-sum-handle', '');
  const setSum = (open: boolean, save = true) => {
    body.classList.toggle('sum-closed', !open);
    sumHandle.setAttribute('aria-pressed', String(!open));
    sumHandle.title = open ? '收起右侧清单' : '展开右侧清单';
    sumHandle.replaceChildren(
      el('span', '', open ? '▸' : '◂'),
      ...(open ? [] : [el('b', '', '需要提供 · 工序')])
    );
    if (save)
      try {
        preferences.setItem(keys.sum, open ? '1' : '0');
      } catch {
        /* Session only. */
      }
  };
  sumHandle.onclick = () => setSum(body.classList.contains('sum-closed'));
  setSum(preferences.getItem(keys.sum) !== '0', false);
  body.append(main, sum, sumHandle, chooser);
  panel.append(head, body);
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || panel.hidden || e.defaultPrevented) return;
      e.preventDefault();
      if (!chooser.hidden) closeChooser();
      else hide();
    },
    { signal: lifetime.signal }
  );
  function setExact(v: boolean) {
    exact = v;
    try {
      preferences.setItem(keys.exact, v ? '1' : '0');
    } catch {
      /* Session only. */
    }
    draw();
  }
  function setView(v: 'graph' | 'list') {
    view = v;
    drawnShape = '';
    try {
      preferences.setItem(keys.view, v);
    } catch {
      /* Session only. */
    }
    draw();
  }

  const amountText = (key: string, n: number) =>
    key.startsWith('fluid:') ? formatAmount(n, true) : '× ' + formatAmount(n);
  const shortAmount = (key: string, n: number) =>
    key.startsWith('fluid:')
      ? n >= 1000
        ? formatAmount(n / 1000) + 'B'
        : formatAmount(n) + 'mB'
      : formatAmount(n);
  function itemLabel(key: string, n: number, onClick?: () => void) {
    const box = el('span', 'rt-item');
    const nameBtn = button('rt-name', deps.name(key), onClick ? '选择做法' : key + ' · 在配方书里查看');
    nameBtn.onclick = onClick ?? (() => deps.openItem(key));
    box.append(deps.iconFor(key), nameBtn, el('b', 'rt-amt', amountText(key, n)));
    return box;
  }
  const badge = (text: string, t: string, cls = '') => {
    const b = el('span', 'rt-badge ' + cls, text);
    b.title = t;
    return b;
  };
  /** Icon of a block that runs the recipe type (crafting table, press…), when the book has it. */
  const machineIcon = (type: string) => machinesFor(type).find((id) => id !== type && deps.known(id));
  function locateButton(r: TreeRecipe, cls = 'rt-locate') {
    const list = deps.blueprintMachines(machinesFor(r.type), r.type, r);
    if (!list.length) return;
    const actions = el('span', 'rt-locations');
    for (const match of list) {
      const b = button(
        cls,
        '◎ ' + match.label + ' ×' + match.count,
        '收起配方树并定位。' + match.description
      );
      b.onclick = (e) => {
        e.stopPropagation();
        hide();
        deps.locateMachines(match);
      };
      actions.append(b);
    }
    return actions;
  }
  const byText = (n: TreeNode) =>
    n.byproducts.map((b) => deps.name(b.key) + ' ' + amountText(b.key, b.amount)).join('\n');

  // ---------- chooser: the ways to make an item, and the members of a choice slot ----------
  function closeChooser() {
    chooser.hidden = true;
    chooser.replaceChildren();
  }
  /** In the chooser of a folded node: what is inside, unfold, and keep it as a 工序包. */
  function foldSection(node: TreeNode) {
    const f = node.fold!,
      box = el('div', 'rt-fold-info');
    const real = realNode(node.path);
    // Every step under this node, nested folds and branches kept open included, so the whole process reads here; each
    // branch is kept open, folded on its own, or merged back into this fold from this list.
    const all = real ? foldSegment(real, () => false).steps : f.steps;
    // Redraws the panel on the node as it is shown after a change.
    const again = () => {
      const find = (n: TreeNode): TreeNode | undefined =>
        n.path === node.path ? n : n.children.map(find).find(Boolean);
      const m = lastShown && find(lastShown);
      if (m?.fold) openChooser(m.key, m.choice, m);
      else closeChooser();
    };
    const state = (path: string) =>
      path === node.path ? undefined : segOf(path) !== undefined ? 'fold' : keptOf(path) ? 'open' : undefined;
    const marks = all.filter((s) => state(s.path)).map((s) => s.path);
    const depth = (path: string) => marks.filter((m) => path.startsWith(m + '>')).length;
    const outerOf = (path: string) =>
      marks.filter((m) => path.startsWith(m + '>')).sort((x, y) => y.length - x.length)[0];
    const groupOf = (path: string) => {
      const own = state(path);
      if (own) return own;
      const o = outerOf(path);
      return o ? state(o) : undefined;
    };
    const nOpen = all.filter((st) => groupOf(st.path) === 'open').length,
      nFold = all.filter((st) => groupOf(st.path) === 'fold').length;
    const extra = [nOpen ? `${nOpen} 步单独展开` : '', nFold > 0 ? `${nFold} 步单独折叠` : '']
      .filter(Boolean)
      .join('、');
    box.append(
      el(
        'h4',
        '',
        (f.name ? '工序包「' + f.name + '」' : '已折叠') +
          ` · ${f.steps.length} 步` +
          (extra ? `（另有 ${extra}）` : '')
      )
    );
    const steps = el('ol', 'rt-fold-steps');
    const set = (path: string, to: 'merge' | 'open' | 'fold') => {
      if (to === 'open') {
        kept[path] = true;
        delete segs[path];
      } else if (to === 'fold') {
        delete kept[path];
        segs[path] = '';
      } else {
        delete kept[path];
        delete segs[path];
      }
      writeMap(keys.kept, kept);
      writeMap(keys.seg, segs);
      draw();
      again();
    };
    all.forEach((s, i) => {
      const li = el(
        'li',
        '',
        deps.typeLabel(s.recipe!.type) +
          ' → ' +
          deps.name(s.key) +
          ' ' +
          amountText(s.key, s.amount + s.leftover)
      );
      const own = state(s.path),
        group = groupOf(s.path);
      if (group === 'open') li.classList.add('rt-step-open');
      else if (group === 'fold') li.classList.add('rt-step-fold');
      li.style.marginLeft = depth(s.path) * 12 + 'px';
      if (own === 'fold')
        li.append(
          ' ',
          el('span', 'rt-step-tag', segOf(s.path) ? '工序包「' + segOf(s.path) + '」' : '单独折叠')
        );
      if (i > 0 && s.children.length) {
        const opts: [string, 'merge' | 'open' | 'fold', string][] =
          own === 'open'
            ? [
                ['收起', 'merge', '把这个分支重新收进折叠'],
                ['折叠', 'fold', '把这个分支单独折叠成一个节点'],
              ]
            : own === 'fold'
              ? [
                  ['展开', 'open', '展开这个单独折叠的节点，照常显示'],
                  ['并入', 'merge', '取消它的单独折叠，并进上面这一段'],
                ]
              : [
                  ['单独展开', 'open', '把这一步和它下面的分支从折叠里拿出来，照常展开显示（其余照旧折叠）'],
                  ['单独折叠', 'fold', '把这一步和它下面的分支单独折叠成一个节点'],
                ];
        for (const [label, to, tip] of opts) {
          const k = button('rt-keep' + (own ? ' on' : ''), label, tip);
          k.onclick = () => set(s.path, to);
          li.append(' ', k);
        }
      }
      steps.append(li);
    });
    box.append(steps);
    const row = el('div', 'rt-ch-tools');
    const open = button('', '展开', '展开这一段（工序包里选的做法保留）');
    open.onclick = () => {
      closeChooser();
      setSeg(node.path, undefined);
    };
    const name = el('input', 'rt-pack-name');
    name.type = 'text';
    name.value = f.name ?? deps.name(node.key) + '产线';
    name.setAttribute('aria-label', '工序包名称');
    name.maxLength = 40;
    const save = button(
      'primary',
      f.name ? '另存为工序包' : '存为工序包',
      '记下这一段里选的做法；以后在任何配方树里点这个物品就能直接套用'
    );
    const done = el('small', 'rt-pack-note');
    save.onclick = () => {
      const real = realNode(node.path);
      if (!real || !real.children.length) return;
      const label = name.value.trim() || deps.name(node.key);
      const p = packOf(real, label, Date.now().toString(36));
      packs = [...packs.filter((x) => !(x.key === p.key && x.name === p.name)), p];
      savePacks();
      segs[node.path] = label;
      writeMap(keys.seg, segs);
      done.textContent = '已保存：以后打开' + deps.name(node.key) + '的做法列表就能看到';
      draw();
    };
    name.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        save.click();
      }
    };
    row.append(open, name, save);
    box.append(row, done);
    return box;
  }
  function openChooser(key: string, choice?: TreeChoice, node?: TreeNode) {
    const src = deps.source();
    if (!src) return;
    chooser.replaceChildren();
    chooser.hidden = false;
    chooser.setAttribute('aria-label', deps.name(key) + ' · 选择做法');
    chooser.dataset.itemKey = key;
    const top = el('div', 'rt-ch-head');
    const x = button('rt-ch-close', '×', '关闭（Esc）');
    x.setAttribute('aria-label', '关闭');
    x.onclick = closeChooser;
    top.append(deps.iconFor(key, 'slot'), el('strong', '', deps.name(key)), x);
    const every = el('label', 'rt-ch-every'),
      box = el('input');
    box.type = 'checkbox';
    every.append(box, ' 设为所有配方树的默认');
    every.title = '不勾：只在这棵配方树里用。勾上：以后打开任何配方树都用它';
    const tools = el('div', 'rt-ch-tools');
    const book = button('', '在配方书查看', '在左边配方书打开它');
    book.onclick = () => deps.openItem(key);
    const provide = button('', '直接提供', '不往下展开，算作需要提供的材料');
    provide.onclick = () => {
      pick(key, '', box.checked);
      closeChooser();
    };
    const reset = button('', '清除选择', '回到自动：书签、蓝图选用或唯一做法');
    reset.onclick = () => {
      pick(key, undefined, false);
      if (choice) pick(choice.seg, undefined, false);
      closeChooser();
    };
    tools.append(book, provide, reset);
    if (node?.children.length && !node.fold) {
      const f = button(
        '',
        '折叠这一段',
        '把它和下面的整段收成一个节点，只看进来的材料和产出（只改显示，不改计算）'
      );
      f.onclick = () => {
        closeChooser();
        setSeg(node.path, '');
      };
      tools.append(f);
    }
    chooser.append(top, every, tools);
    if (node?.kept) {
      const m = button('', '并回折叠', '把这个分支重新收进上面的折叠节点');
      m.onclick = () => {
        closeChooser();
        setKept(node.path, false);
      };
      tools.append(m);
    }
    if (node?.fold) chooser.append(foldSection(node));
    const mine = packs.filter((p) => p.key === key);
    if (mine.length) {
      chooser.append(el('h4', '', `工序包（${mine.length}）`));
      const list = el('div', 'rt-packs');
      for (const p of mine) {
        const row = el('div', 'rt-pack-row'),
          icons = el('span', 'rt-pack-in');
        for (const k of p.inputs.slice(0, 8)) icons.append(deps.iconFor(k));
        icons.title = '进来的材料：' + p.inputs.map((k) => deps.name(k)).join('、');
        const use = button(
          'rb-use primary',
          '用这个',
          '用这个工序包里选好的做法' + (node ? '，并把这一段折叠起来' : '')
        );
        use.onclick = () => {
          closeChooser();
          usePack(p, node?.path);
        };
        const del = button('rt-pack-del', '删除', '删除这个工序包（已经在用的选择不变）');
        del.onclick = () => {
          packs = packs.filter((x) => x !== p);
          savePacks();
          openChooser(key, choice, node);
        };
        row.append(el('b', '', p.name), el('small', '', `${p.steps} 步`), icons, use, del);
        list.append(row);
      }
      chooser.append(list);
    }
    if (choice && choice.members.length > 1) {
      chooser.append(
        el('h4', '', (choice.tag ? '#' + choice.tag + ' · ' : '') + `用哪一种（${choice.members.length}）`)
      );
      const grid = el('div', 'rt-members');
      choice.members.forEach((m, i) => {
        const b = button(
          'rt-member' + (i === choice.at ? ' on' : ''),
          '',
          deps.name(m) + (i === choice.at ? '（当前）' : '')
        );
        b.append(deps.iconFor(m, 'slot'));
        b.setAttribute('aria-label', deps.name(m));
        b.onclick = () => {
          pick(choice.seg, m, box.checked);
          openChooser(m, { ...choice, at: i });
        };
        grid.append(b);
      });
      chooser.append(grid);
    }
    const list = sourcesFor(src, key, { marks: marked, blueprint });
    const current = localOf()[key] ?? saved[key];
    chooser.append(el('h4', '', list.length ? `做法（${list.length}）` : '没有配方能做出它'));
    const cards = el('div', 'rt-ch-cards');
    let n = 0;
    const more = () => {
      for (const r of list.slice(n, n + 20)) {
        const c = deps.card(r),
          t = c.querySelector('.rb-card-top')!;
        if (r.variants) {
          c.querySelector('.rb-mark')?.remove();
          t.append(
            badge(
              `合并 ${r.variants.length} 种`,
              '同一种机器、同样产物，只是原料不同的 ' + r.variants.length + ' 个配方，原料任选一种'
            )
          );
        }
        const on = !!current && (r.id === current || !!r.variants?.some((v) => v.id === current));
        const use = button('rb-use ' + (on ? '' : 'primary'), on ? '当前' : '用这个');
        use.onclick = () => {
          pick(key, r.id, box.checked);
          closeChooser();
        };
        t.append(use);
        cards.append(c);
      }
      n += 20;
      if (n < list.length) {
        const b = button('rb-more', `再显示 ${Math.min(20, list.length - n)} 个（共 ${list.length}）`);
        b.onclick = () => {
          b.remove();
          more();
        };
        cards.append(b);
      }
    };
    more();
    chooser.append(cards);
    chooser.scrollTop = 0;
    x.focus();
  }

  // ---------- graph ----------
  /** Tooltip, click (pick a way) and, on the root, the wheel for batches. */
  function wire(b: HTMLElement, n: TreeNode, isRoot: boolean) {
    const lines = [deps.name(n.key) + ' ' + amountText(n.key, n.amount)];
    if (isRoot && chanceOutput(n)) lines.push('概率产物，数量为平均值');
    if (n.recipe)
      lines.push(
        deps.typeLabel(n.recipe.type) +
          ` · 跑 ${formatAmount(n.crafts)} 次` +
          (n.via && viaLabels[n.via] ? ' · ' + viaLabels[n.via] : '')
      );
    if (n.stop) lines.push(stopTitles[n.stop]);
    if (n.choice)
      lines.push(
        (n.choice.tag ? '#' + n.choice.tag : '多选一') + `：${n.choice.members.length} 种里任选一种`
      );
    if (n.leftover > 1e-9) lines.push('多做出 ' + amountText(n.key, n.leftover));
    if (n.byproducts.length) lines.push('副产物：' + byText(n).replace(/\n/g, '、'));
    if (n.kept) lines.push('', '上面的节点折叠了，这个分支单独展开着；点节点可以“并回折叠”');
    if (n.fold)
      lines.push(
        '',
        (n.fold.name ? '工序包「' + n.fold.name + '」' : '折叠') +
          ` · 里面 ${n.fold.steps.length} 步：` +
          n.fold.steps.map((s) => deps.typeLabel(s.recipe!.type)).join(' → '),
        '下面连着的是进来的材料；点节点可以展开或存为工序包'
      );
    if (isRoot && n.recipe) lines.push('', '滚动滚轮调整数量，按住 Shift 一次 16');
    lines.push(n.recipes.length || n.choice ? '点击选择做法' : '点击在配方书查看');
    b.title = lines.join('\n');
    b.onclick = () => (n.recipes.length || n.choice ? openChooser(n.key, n.choice, n) : deps.openItem(n.key));
    if (isRoot) b.addEventListener('wheel', wheelBatches, { passive: false });
  }
  function graphNode(n: TreeNode, isRoot: boolean): HTMLElement {
    const b = button('rt-gnode' + (n.stop ? ' stop-' + n.stop : '') + (isRoot ? ' root' : ''), '');
    const box = el(
      'span',
      'rt-gbox' +
        (n.recipe?.sequence || n.fold ? ' rt-pack' : '') +
        (n.fold ? ' rt-folded' : '') +
        (n.kept ? ' rt-kept' : '')
    );
    const m = n.recipe && machineIcon(n.recipe.type);
    if (m) {
      const mi = deps.iconFor(m);
      mi.classList.add('rt-gmachine');
      box.append(mi);
    }
    const icon = deps.iconFor(n.key, 'slot');
    icon.classList.add('rt-gicon');
    box.append(icon);
    if (n.choice) box.append(el('i', 'rt-ghash', '#'));
    const num = el('b', 'rt-gcount', shortAmount(n.key, n.amount));
    box.append(num);
    b.append(box);
    live.set(n.path, (m) => {
      num.textContent = shortAmount(m.key, m.amount);
      showPlus(m);
      wire(b, m, isRoot);
    });
    const label = n.fold
      ? (n.fold.name ?? '折叠') + ` · ${n.fold.steps.length} 步`
      : n.recipe
        ? deps.typeLabel(n.recipe.type) + (n.recipe.sequence ? ` ↺${n.recipe.loops}` : '')
        : n.stop === 'unresolved'
          ? `${stopLabels.unresolved} · ${n.recipes.length}`
          : n.stop
            ? stopLabels[n.stop]
            : '';
    b.append(el('small', 'rt-glabel', label));
    const plus = el('i', 'rt-gby', '+');
    b.append(plus);
    // Fold a run into this node, or open a folded one again.
    if (n.children.length) {
      const f = button(
        'rt-gfold' + (n.fold ? ' on' : ''),
        n.fold ? '⊞' : '⊟',
        n.fold ? '展开这一段' : '折叠这一段：只看进来的材料和产出'
      );
      f.onclick = (e) => {
        e.stopPropagation();
        setSeg(n.path, n.fold ? undefined : '');
      };
      b.append(f);
    }
    const showPlus = (m: TreeNode) => {
      plus.hidden = !(m.byproducts.length || m.leftover > 1e-9);
    };
    showPlus(n);
    wire(b, n, isRoot);
    return b;
  }

  // ---------- sequenced assembly: a packed node, opened in place ----------
  const seqKey = (n: TreeNode) => 'seq:' + n.path;
  const seqOpen = (n: TreeNode) => !!n.recipe?.sequence && isOpen(seqKey(n), false);
  const seqSteps = (n: TreeNode) => n.recipe!.sequence!.length;
  function seqTitle(n: TreeNode) {
    const r = n.recipe!;
    return `${seqSteps(n)} 步工序` + (r.loops! > 1 ? `，重复 ${r.loops} 圈` : '');
  }
  /** An item cell: icon, a short line under it, and a name in the tooltip. */
  function slotCell(slot: Slot | undefined, sub: string, cls = '') {
    const c = el('span', 'rt-scell ' + cls),
      o = slot?.options[0];
    if (o) {
      const members = o.tag ? (deps.source()?.members(o.id, o.fluid) ?? []) : [];
      const key = o.tag ? (members[0] ?? '#' + o.id) : stackKey(o);
      c.append(deps.iconFor(key, 'slot', o.tag && !members.length ? o.id : undefined));
      c.title =
        (o.tag ? '#' + o.id + (members.length ? ` · 任意 ${members.length} 种` : '') : deps.name(key)) +
        (slot!.options.length > 1 ? `（${slot!.options.length} 种任选）` : '');
    }
    c.append(el('small', '', sub));
    return c;
  }
  const arrow = () => el('span', 'rt-sarrow', '→');
  function seqNode(n: TreeNode, isRoot: boolean): HTMLElement {
    const r = n.recipe!;
    const box = el('div', 'rt-gseq' + (isRoot ? ' root' : ''));
    const head = el('div', 'rt-sq-head');
    const main = button('rt-sq-main', '');
    main.append(
      deps.iconFor(n.key),
      el('b', '', deps.name(n.key) + ' ' + amountText(n.key, n.amount)),
      el('small', '', deps.typeLabel(r.type))
    );
    live.set(n.path, (m) => wire(main, m, isRoot));
    wire(main, n, isRoot);
    const fold = button('rt-sq-toggle', '▾ 收起', '收起工序，只看原料和产物');
    fold.onclick = () => setFold(seqKey(n), false);
    head.append(main, fold);
    const flow = el('div', 'rt-sq-flow' + (r.loops! > 1 ? ' looped' : ''));
    const bases = r.base?.length ? r.base : [undefined];
    bases.forEach((sl, i) => {
      if (i) flow.append(arrow());
      flow.append(slotCell(sl, '底材'));
    });
    flow.append(arrow());
    const steps = el('div', r.loops! > 1 ? 'rt-sq-loop' : 'rt-sq-steps');
    r.sequence!.forEach((st, i) => {
      if (i) steps.append(arrow());
      const cell = el('span', 'rt-sstep' + (st.kept ? ' kept' : '')),
        m = machineIcon(st.type);
      if (m) {
        const mi = deps.iconFor(m);
        mi.classList.add('rt-smachine');
        cell.append(mi);
      } else cell.append(el('i', 'rt-smachine text', deps.typeLabel(st.type).slice(0, 2)));
      const add = st.inputs[0],
        o = add?.options[0];
      // Every step adds one item per pass, so "×1" says nothing; only fluids and odd counts get a label.
      const sub = !o
        ? ''
        : st.kept
          ? '不消耗'
          : o.fluid
            ? formatAmount(o.count) + 'mB'
            : o.count !== 1
              ? '×' + formatAmount(o.count)
              : '';
      const item = slotCell(add, sub, o ? '' : 'none');
      if (st.inputs.length > 1) item.append(el('i', 'rt-smore', '+' + (st.inputs.length - 1)));
      cell.append(item);
      cell.title =
        `第 ${i + 1} 步 · ${deps.typeLabel(st.type)}` +
        (o ? '：' + (item.title || '') : '：不加料') +
        (st.kept ? '\n手里的东西不会用掉，不算进原料' : '');
      steps.append(cell);
    });
    if (r.loops! > 1) steps.append(el('span', 'rt-sq-back', `↺ 重复 ${r.loops} 圈`));
    flow.append(steps, arrow());
    const out = r.outputs[0];
    const product = slotCell(
      out ? { options: [out] } : undefined,
      out && out.chance < 1 ? formatAmount(out.chance * 100) + '%' : '产物'
    );
    flow.append(product);
    if (n.byproducts.length)
      flow.append(
        badge(
          out && out.chance < 1 ? `废料 ${formatAmount((1 - out.chance) * 100)}%` : '副产物',
          byText(n),
          'rt-sq-scrap'
        )
      );
    box.append(head, flow);
    return box;
  }
  function seqOpener(n: TreeNode) {
    const t = button('rt-gseq-open', '▸', '展开：' + seqTitle(n));
    t.onclick = () => setFold(seqKey(n), true);
    return t;
  }
  // The overlay moves with the canvas but is not redrawn with it, so the multiplier keeps its focus while typing.
  const stage = el('div', 'rt-stage'),
    canvas = el('div', 'rt-canvas'),
    overlay = el('div', 'rt-canvas rt-overlay');
  stage.append(canvas, overlay);
  // Reserve room for seven digits even before editing. Keep the input reachable when
  // byproducts push the root to the edge, without moving or rescaling the graph.
  let countLeft = 0,
    stageWidth = 0;
  function placeCount() {
    if (panel.hidden || document.activeElement === count) return;
    const { zoom } = navigation;
    const x = navigation.x + countLeft * zoom;
    const fits = x >= 0 && x + 130 * zoom <= stageWidth;
    const slot = view === 'graph' && fits ? overlay : titleSlot;
    if (countBox.parentElement !== slot) slot.append(countBox);
  }
  const resizeStage = new ResizeObserver(([entry]) => {
    stageWidth = entry.contentRect.width;
    placeCount();
  });
  let size = { w: 0, h: 0 };
  const sideW = 50;
  // What the drawn graph looks like apart from its numbers. When only the multiplier changes, the numbers are
  // rewritten in place through live instead of rebuilding the graph.
  const live = new Map<string, (n: TreeNode) => void>();
  let drawnShape = '';
  const shapeOf = (t: TreeNode) => {
    const parts = [String(showBy), [...voided].join(','), String(exact)];
    const walk = (n: TreeNode) => {
      parts.push(
        [
          n.path,
          n.key,
          n.recipe?.id ?? '',
          n.stop ?? '',
          n.choice?.at ?? '',
          n.byproducts.map((b) => b.key).join(','),
          n.fold ? 'F' + n.fold.steps.length + (n.fold.name ?? '') : '',
          n.kept ? 'K' : '',
          seqOpen(n) ? 'open ' + amountText(n.key, n.amount) : '',
        ].join('|')
      );
      n.children.forEach(walk);
    };
    walk(t);
    return parts.join('\n');
  };
  const refresh = (t: TreeNode) => {
    const walk = (n: TreeNode) => {
      live.get(n.path)?.(n);
      for (const p of n.byproducts) live.get('by:' + n.path + ':' + p.key)?.(n);
      n.children.forEach(walk);
    };
    walk(t);
  };
  /** A side output on the top row: dashed, dimmer than the real nodes. */
  function byNode(n: TreeNode, key: string, amount: number, from: string): HTMLElement {
    const b = button('rt-gnode rt-gside', '');
    const box = el('span', 'rt-gbox'),
      icon = deps.iconFor(key, 'slot');
    icon.classList.add('rt-gicon');
    const num = el('b', 'rt-gcount', shortAmount(key, amount));
    box.append(icon, num);
    b.append(box);
    const tip = (a: number) => {
      b.title =
        deps.name(key) +
        ' ' +
        amountText(key, a) +
        '\n来自：' +
        from +
        '\n点击在配方书查看 · 右上角 ✕ 标记销毁';
    };
    tip(amount);
    b.onclick = () => deps.openItem(key);
    const x = button('rt-gvoid', '✕', '标记销毁：不再在配方树里显示（在右侧“剩余”里恢复）');
    x.onclick = (e) => {
      e.stopPropagation();
      setVoid(key, true);
    };
    b.append(x);
    live.set('by:' + n.path + ':' + key, (m) => {
      const a = m.byproducts.find((p) => p.key === key)?.amount ?? 0;
      num.textContent = shortAmount(key, a);
      tip(a);
    });
    return b;
  }
  function drawGraph(t: TreeNode) {
    const widths = new Map<TreeNode, number>(),
      levelH: number[] = [];
    // Opened sequences are built first and measured as rendered, so the layout matches what is drawn.
    canvas.replaceChildren();
    live.clear();
    const opened = new Map<TreeNode, { e: HTMLElement; w: number; h: number }>();
    const sizeOf = (n: TreeNode) => opened.get(n) ?? { w: nodeW, h: nodeH };
    const prepare = (n: TreeNode, level: number) => {
      if (seqOpen(n)) {
        const e = seqNode(n, level === 0);
        e.style.visibility = 'hidden';
        canvas.append(e);
        opened.set(n, { e, w: 0, h: 0 });
      }
      for (const child of n.children) prepare(child, level + 1);
    };
    prepare(t, 0);
    for (const box of opened.values()) {
      box.w = Math.max(nodeW, box.e.offsetWidth);
      box.h = box.e.offsetHeight;
    }
    const measure = (n: TreeNode, level: number): number => {
      const s = sizeOf(n);
      levelH[level] = Math.max(levelH[level] ?? 0, s.h);
      const kids =
        n.children.reduce((sum, c) => sum + measure(c, level + 1), 0) +
        gapX * Math.max(0, n.children.length - 1);
      const w = Math.max(s.w, kids);
      widths.set(n, w);
      return w;
    };
    const total = measure(t, 0);
    // Each row is as tall as its tallest node (an opened sequence); the gap between rows stays the same.
    const gapY = rowH - nodeH,
      tops: number[] = [];
    let acc = 8;
    for (const h of levelH) {
      tops.push(acc);
      acc += h + gapY;
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('rt-lines');
    const line = (d: string) => {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', d);
      svg.append(p);
    };
    const spots = new Map<TreeNode, { cx: number; y: number; w: number; h: number; level: number }>(),
      rows: [number, number][][] = [];
    let rootOpenerRight = 0;
    const measureBoxes: (() => void)[] = [];
    const place = (n: TreeNode, x0: number, level: number) => {
      const w = widths.get(n)!,
        cx = x0 + w / 2,
        y = tops[level],
        s = sizeOf(n);
      const e = opened.get(n)?.e ?? graphNode(n, level === 0);
      e.style.visibility = '';
      e.style.left = cx - s.w / 2 + 'px';
      e.style.top = y + 'px';
      canvas.append(e);
      // A plain node's box is narrower than its slot: lines and the multiplier attach to the box.
      measureBoxes.push(() =>
        spots.set(n, {
          cx,
          y,
          w: opened.has(n)
            ? s.w
            : Math.min(s.w, (e.querySelector('.rt-gbox') as HTMLElement | null)?.offsetWidth || s.w),
          h: opened.has(n) ? s.h : 41,
          level,
        })
      );
      (rows[level] ??= []).push([cx - s.w / 2, cx + s.w / 2]);
      if (n.recipe?.sequence && !seqOpen(n)) {
        const o = seqOpener(n);
        o.style.left = cx + 33 + 'px';
        o.style.top = y + 10 + 'px';
        canvas.append(o);
        if (n === t)
          measureBoxes.push(() => {
            rootOpenerRight = o.offsetLeft + o.offsetWidth;
          });
      }
      if (!n.children.length) return;
      const kids = n.children.reduce((sum, c) => sum + widths.get(c)!, 0) + gapX * (n.children.length - 1);
      let x = x0 + (w - kids) / 2;
      const bottom = y + s.h,
        bar = y + levelH[level] + gapY / 2,
        below = tops[level + 1],
        centers: number[] = [];
      for (const c of n.children) {
        const cw = widths.get(c)!;
        centers.push(x + cw / 2);
        place(c, x, level + 1);
        x += cw + gapX;
      }
      line(`M${cx} ${bottom}V${bar}`);
      if (centers.length > 1) line(`M${centers[0]} ${bar}H${centers[centers.length - 1]}`);
      for (const c of centers) line(`M${c} ${bar}V${below}`);
    };
    // Side outputs to show: per recipe, without the ones marked to be destroyed. The root's own sit left of it,
    // so room is made there first.
    const byOf = (n: TreeNode) => (showBy ? n.byproducts.filter((p) => !voided.has(p.key)) : []);
    const blockW = (k: number) => k * sideW + (k - 1) * 6;
    const rootBy = byOf(t).length,
      leftRoom = rootBy ? Math.max(0, blockW(rootBy) + 16 - (total - nodeW) / 2) : 0;
    place(t, 8 + leftRoom, 0);
    for (const measureBox of measureBoxes) measureBox();
    // The multiplier: just right of the root's box, at its middle (an opened sequence: by its title line).
    const r0 = spots.get(t)!,
      rootLeft = r0.cx - r0.w / 2,
      rootRight = r0.cx + r0.w / 2;
    // Leave the sequence opener clickable. Both offsets are in unzoomed coordinates.
    countLeft = Math.max(rootRight, rootOpenerRight) + 8;
    countBox.style.left = countLeft + 'px';
    countBox.style.top = r0.y + (opened.has(t) ? 8 : r0.h / 2 - 12) + 'px';
    let right = total + 16 + leftRoom;
    if (showBy) {
      // Each recipe's side outputs sit on the top row above that recipe, with square dashed lines like the tree's:
      // forked off the recipe's output stub, straight up, along a rail under the top row, and into each. The root's own
      // sit just left of it.
      const by0 = r0.y + 41,
        railBase = Math.max(r0.y + r0.h, tops[0] + Math.min(levelH[0], 48)) + 6;
      const byLine = (d: string) => {
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', d);
        p.classList.add('rt-byline');
        svg.prepend(p);
        return p;
      };
      const taken: [number, number][] = [[rootLeft - 4, countLeft + countBox.offsetWidth + 8]],
        lanes: number[] = [];
      const free = (l: number, r: number) => l >= 8 && taken.every(([a, b]) => r + 8 <= a || l >= b + 8);
      const putBlock = (want: number, w: number) => {
        const tries = [want, ...taken.flatMap(([a, b]) => [b + 8, a - 8 - w])].filter((l) => free(l, l + w));
        const l =
          tries.sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0] ??
          Math.max(...taken.map(([, b]) => b)) + 8;
        taken.push([l, l + w]);
        return l;
      };
      const drawBlock = (
        n: TreeNode,
        list: { key: string; amount: number }[],
        left: number,
        from: string
      ) => {
        const out: { e: HTMLElement; cx: number }[] = [];
        list.forEach((p, i) => {
          const x = left + i * (sideW + 6),
            e = byNode(n, p.key, p.amount, from);
          e.style.left = x + 'px';
          e.style.top = r0.y + 'px';
          canvas.append(e);
          out.push({ e, cx: x + sideW / 2 });
          right = Math.max(right, x + sideW + 8);
        });
        return out;
      };
      const hover = (items: { e: HTMLElement }[], lines: SVGPathElement[]) =>
        items.forEach(({ e }) => {
          e.onmouseenter = () => lines.forEach((l) => l.classList.add('hot'));
          e.onmouseleave = () => lines.forEach((l) => l.classList.remove('hot'));
        });
      if (rootBy) {
        const list = byOf(t),
          w = blockW(list.length),
          left = rootLeft - 12 - w;
        taken.push([left, left + w]);
        const items = drawBlock(t, list, left, '本配方');
        hover(items, [byLine(`M${rootLeft} ${r0.y + 20.5}H${items[0].cx}`)]);
      }
      const sources: TreeNode[] = [],
        parentOf = new Map<TreeNode, TreeNode>();
      const walk = (n: TreeNode) => {
        if (n !== t && byOf(n).length) sources.push(n);
        n.children.forEach((c) => {
          parentOf.set(c, n);
          walk(c);
        });
      };
      walk(t);
      sources.sort(
        (a, b) => spots.get(a)!.level - spots.get(b)!.level || spots.get(a)!.cx - spots.get(b)!.cx
      );
      sources.forEach((n, i) => {
        // The recipe's output stub forks where it meets its parent's bar: the main product turns along the bar towards
        // the next step. At either end of the bar the side outputs turn the other way into the gap beside the recipe;
        // between siblings, where the bar runs both ways, they go straight on up from the corner (a ┴). Nothing is
        // routed around: where a node is in the way the dashed line just runs under it.
        const p = spots.get(n)!,
          list = byOf(n),
          split = p.y - gapY / 2;
        const par = parentOf.get(n)!,
          ps = spots.get(par)!,
          at = par.children.indexOf(n);
        const end = at <= 0 || at === par.children.length - 1,
          under = Math.abs(p.cx - ps.cx) < 6;
        const away = Math.sign(p.cx - ps.cx) || -1;
        // Straight up from right under the parent would hide behind its own stub: step just aside instead.
        let lane = end ? p.cx + away * Math.max(p.w / 2 + 7, nodeW / 2 + gapX / 2) : under ? p.cx - 10 : p.cx;
        while (lanes.some((u) => Math.abs(u - lane) < 6)) lane += away * 6;
        lanes.push(lane);
        const w = blockW(list.length),
          left = putBlock(lane - w / 2, w),
          items = drawBlock(n, list, left, deps.name(n.key));
        const rail = railBase + (i % 4) * 4,
          xs = [lane, ...items.map((it) => it.cx)];
        const up = lane === p.cx ? `M${p.cx} ${split}V${rail}` : `M${p.cx} ${split}H${lane}V${rail}`;
        const lines = [
          byLine(up),
          byLine(`M${Math.min(...xs)} ${rail}H${Math.max(...xs)}`),
          ...items.map((it) => byLine(`M${it.cx} ${rail}V${by0}`)),
        ];
        right = Math.max(right, lane + 8);
        hover(items, lines);
      });
    }
    size = { w: right, h: acc - gapY + 8 };
    svg.setAttribute('width', String(size.w));
    svg.setAttribute('height', String(size.h));
    canvas.prepend(svg);
    canvas.style.width = size.w + 'px';
    canvas.style.height = size.h + 'px';
    navigation.applyZoom();
  }
  const navigation = graphNavigation(stage, canvas, overlay, {
    measure: () => size,
    active: () => !panel.hidden && view === 'graph',
    chooserOpen: () => !chooser.hidden,
    placeCount,
    signal: lifetime.signal,
  });

  // ---------- list ----------
  const tree = el('div', 'rt-tree');
  tree.setAttribute('role', 'tree');
  function wayBits(n: TreeNode, row: HTMLElement) {
    const way = el('span', 'rt-way');
    if (n.recipe) {
      const label = button(
        'rt-machine',
        deps.typeLabel(n.recipe.type) + (n.recipes.length > 1 ? ' ▾' : ''),
        n.recipe.id + '\n点击换做法（共 ' + n.recipes.length + ' 种）'
      );
      label.onclick = () => openChooser(n.key, n.choice, n);
      label.dataset.itemKey = n.key;
      way.append(label, el('small', '', `跑 ${formatAmount(n.crafts)} 次`));
      const loc = locateButton(n.recipe);
      if (loc) way.append(loc);
      if (n.via && viaLabels[n.via]) way.append(badge(viaLabels[n.via], viaTitles[n.via]));
      if (n.recipe.sequence) {
        const on = seqOpen(n),
          t = button(
            'rt-seq-btn',
            `${seqSteps(n)} 步` + (n.recipe.loops! > 1 ? ` ↺${n.recipe.loops}` : '') + (on ? ' ▾' : ' ▸'),
            (on ? '收起：' : '展开：') + seqTitle(n)
          );
        t.setAttribute('aria-expanded', String(on));
        t.onclick = () => setFold(seqKey(n), !on);
        way.append(t);
      }
    } else if (n.stop) {
      const b =
        n.stop === 'unresolved' || n.stop === 'provided' || (n.stop === 'raw' && n.recipes.length)
          ? button(
              'rt-pick',
              n.stop === 'unresolved' ? `选择做法（${n.recipes.length}）` : stopLabels[n.stop],
              stopTitles[n.stop]
            )
          : badge(stopLabels[n.stop], stopTitles[n.stop], 'stop');
      if (b instanceof HTMLButtonElement) {
        b.dataset.itemKey = n.key;
        b.onclick = () => openChooser(n.key, n.choice, n);
      }
      way.append(b);
    }
    row.append(way);
    if (n.byproducts.length || n.leftover > 1e-9) {
      const by = badge(
        '剩余',
        [n.leftover > 1e-9 ? '多做出 ' + amountText(n.key, n.leftover) : '', byText(n)]
          .filter(Boolean)
          .join('\n')
      );
      row.append(by);
    }
  }
  /** The opened steps of a sequenced assembly under its row. */
  function seqLines(n: TreeNode) {
    const r = n.recipe!,
      box = el('div', 'rt-seq-lines'),
      loop = r.loops! > 1,
      last = r.sequence!.length - 1;
    const slotText = (sl: Slot | undefined) => {
      const o = sl?.options[0];
      if (!o) return '';
      const members = o.tag ? (deps.source()?.members(o.id, o.fluid) ?? []) : [];
      const label = !o.tag
        ? deps.name(stackKey(o))
        : members.length
          ? deps.name(members[0]) + (members.length > 1 ? `（#${o.id} 任选）` : '')
          : '#' + o.id;
      return label + ' ' + (o.fluid ? formatAmount(o.count) + ' mB' : '×' + formatAmount(o.count));
    };
    box.append(
      el(
        'div',
        '',
        '底材：' + ((r.base ?? []).map((sl) => slotText(sl).replace(/ ×1$/, '')).join('、') || '—')
      )
    );
    r.sequence!.forEach((st, i) => {
      const mark = !loop ? '' : last === 0 ? '↺ ' : i === 0 ? '┌ ' : i === last ? '└ ' : '│ ';
      const adds = st.inputs.map(slotText).filter(Boolean).join('、');
      const line = el('div', '', `${mark}${i + 1}. ${deps.typeLabel(st.type)}：${adds || '不加料'}`);
      if (st.kept && adds) line.append(el('span', 'rt-seq-kept', ' 不消耗'));
      if (loop && i === last) line.append(el('span', 'rt-seq-loop', `　↺ 共 ${r.loops} 圈`));
      box.append(line);
    });
    const out = r.outputs[0];
    if (out)
      box.append(
        el(
          'div',
          '',
          '产出：' +
            deps.name(stackKey(out)) +
            (out.chance < 1 ? ` ${formatAmount(out.chance * 100)}% · 其余是废料` : '')
        )
      );
    return box;
  }
  function choiceChip(n: TreeNode, row: HTMLElement) {
    if (!n.choice) return;
    const chip = button(
      'rt-tag',
      (n.choice.tag ? '#' + n.choice.tag : '任选') + ` · ${n.choice.at + 1}/${n.choice.members.length}`,
      '可以用 ' + n.choice.members.length + ' 种里的任意一种，点击换'
    );
    chip.onclick = () => openChooser(n.key, n.choice, n);
    row.append(chip);
  }
  function listNode(n: TreeNode, depth: number): HTMLElement {
    const wrap = el('div', 'rt-node');
    const chain = chainOf(n),
      foldKey = 'fold:' + n.path,
      folded = chain && isOpen(foldKey, true);
    const row = el('div', 'rt-row' + (n.stop ? ' stop-' + n.stop : ''));
    row.setAttribute('role', 'treeitem');
    row.setAttribute('aria-level', String(depth + 1));
    if (chain && folded) {
      const last = chain[chain.length - 1],
        expand = button('rt-toggle', '▸', '展开这条单线');
      expand.setAttribute('aria-expanded', 'false');
      expand.onclick = () => setFold(foldKey, false);
      row.classList.add('rt-fold');
      const change = () => openChooser(n.key, n.choice, n);
      const pick = button('rt-pick', '换做法', '更改' + deps.name(n.key) + '的做法或改由库存提供');
      pick.dataset.itemKey = n.key;
      pick.onclick = change;
      row.append(expand, itemLabel(n.key, n.amount, change), pick);
      const steps = chain.filter((c) => c.recipe);
      const via = el('span', 'rt-via', `← ${steps.length} 步 ←`);
      via.title = steps.map((c) => deps.typeLabel(c.recipe!.type) + '：' + deps.name(c.key)).join('\n');
      row.append(
        via,
        itemLabel(
          last.key,
          last.amount,
          last.recipes.length || last.choice ? () => openChooser(last.key, last.choice, last) : undefined
        )
      );
      if (last.stop) row.append(badge(stopLabels[last.stop], stopTitles[last.stop], 'stop'));
      const by = chain.flatMap((c) => c.byproducts);
      if (by.length)
        row.append(
          badge('剩余', by.map((b) => deps.name(b.key) + ' ' + amountText(b.key, b.amount)).join('\n'))
        );
      row.append(badge('单线折叠', '一条到底的单线自动折成一行，计算照常按每一步算'));
      wrap.append(row);
      return wrap;
    }
    const open = n.children.length > 0 && isOpen(n.path, true);
    const t = button(
      'rt-toggle',
      n.children.length ? (open ? '▾' : '▸') : '·',
      n.children.length ? (open ? '收起' : '展开') : ''
    );
    if (!n.children.length) {
      t.disabled = true;
      t.setAttribute('aria-hidden', 'true');
    } else {
      t.setAttribute('aria-expanded', String(open));
      t.onclick = () => setFold(n.path, !open);
    }
    row.append(t, itemLabel(n.key, n.amount));
    choiceChip(n, row);
    wayBits(n, row);
    if (n.fold) {
      const f = button(
        'rt-tag rt-fold-tag',
        (n.fold.name ? '工序包「' + n.fold.name + '」' : '折叠') + ` · ${n.fold.steps.length} 步`,
        '下面是进来的材料。点开：看里面的步骤、展开、存为工序包'
      );
      f.onclick = () => openChooser(n.key, n.choice, n);
      row.append(f);
    }
    if (n.kept) {
      const k = button(
        'rt-tag rt-kept-tag',
        '单独展开 · 并回',
        '上面的节点折叠了，这个分支单独展开着。点一下把它并回折叠'
      );
      k.onclick = () => setKept(n.path, false);
      row.append(k);
    }
    if (!n.fold && n.children.length) {
      const f = button('rt-refold', '折叠', '把它和下面的整段收起来，只看进来的材料和产出');
      f.onclick = () => setSeg(n.path, '');
      row.append(f);
    }
    if (chain) {
      const fold = button('rt-refold', '折成一行', '把这条单线重新折成一行');
      fold.onclick = () => setFold(foldKey, true);
      row.append(fold);
    }
    wrap.append(row);
    if (seqOpen(n)) wrap.append(seqLines(n));
    if (open) {
      const kids = el('div', 'rt-children');
      kids.setAttribute('role', 'group');
      for (const c of n.children) kids.append(listNode(c, depth + 1));
      wrap.append(kids);
    }
    return wrap;
  }

  // ---------- totals ----------
  function chanceOutput(n: TreeNode) {
    return n.recipe?.outputs.some((o) => stackKey(o) === n.key && o.chance < 1);
  }
  function drawSum(t: ReturnType<typeof treeTotals>, exactTree: () => TreeNode) {
    sum.replaceChildren();
    const h = (label: string, hint: string) => {
      const e = el('h4', '', label);
      e.title = hint;
      sum.append(e);
    };
    if (lastTree?.recipe) {
      const average = chanceOutput(lastTree);
      h(
        '做 ' + formatAmount(lastTree.crafts) + ' 次 · ' + (average ? '预计平均产出' : '产出'),
        '配方倍数表示运行次数。概率产物按平均值统计，单次结果会波动。'
      );
      sum.append(itemLabel(lastTree.key, lastTree.amount));
      if (average) sum.append(el('div', 'rt-sum-note', '概率产物，实际数量会有波动。'));
    }
    if (t.inputs.length) {
      h('需要提供', '展开到底后剩下的材料。“选择做法”的点一下就能选');
      for (const i of t.inputs) {
        const row = el('div', 'rt-sum-row');
        row.dataset.inputKind = i.stop;
        row.dataset.inputKey = i.key;
        row.append(
          itemLabel(i.key, i.amount, i.stop === 'unresolved' ? () => openChooser(i.key) : undefined)
        );
        if (i.stop !== 'raw') row.append(el('small', 'rt-sum-note', stopLabels[i.stop]));
        sum.append(row);
      }
    }
    if (t.leftovers.length) {
      h('剩余', '副产物，和按整数次数多做出来的');
      for (const i of t.leftovers) {
        const gone = voided.has(i.key),
          row = el('div', 'rt-sum-row' + (gone ? ' voided' : ''));
        row.append(itemLabel(i.key, i.amount));
        if (gone) {
          const back = button('rt-unvoid', '已销毁 · 恢复', '恢复：在配方树里重新显示这种副产物');
          back.onclick = () => setVoid(i.key, false);
          row.append(back);
        } else if (showBy) {
          const x = button('rt-sum-void', '✕', '标记销毁：不在配方树里显示');
          x.onclick = () => setVoid(i.key, true);
          row.append(x);
        }
        sum.append(row);
      }
    }
    if (t.steps.length) {
      h('工序', '每种配方一共要跑几次');
      for (const s of t.steps) {
        const row = el('div', 'rt-sum-row');
        row.append(
          el('span', 'rt-machine', deps.typeLabel(s.type)),
          el('b', 'rt-amt', formatAmount(s.crafts) + ' 次')
        );
        row.title = s.type;
        sum.append(row);
      }
    }
    if (t.steps.length) {
      sum.append(renderRates(exactTree()));
    }
  }

  let renderRates = ratePanel(deps, keys.rate);
  let firstDraw = false;
  function draw() {
    if (panel.hidden || !root) return;
    const src = deps.source();
    if (!src) {
      closePanel(false);
      return;
    }
    blueprint = deps.blueprintRecipes();
    marked = deps.marks();
    const mine = local[root] ?? {};
    const real = buildTree(
      src,
      root,
      batches,
      { local: (k) => mine[k], saved: (k) => saved[k], blueprint, marks: marked },
      { exact }
    );
    // What is drawn has the player's folds applied; the totals are summed on the real tree.
    // Read the resolved method, including changes made in the tree itself.
    count.dataset.recipeType = real.recipe?.type ?? '';
    count.dataset.ingredients = real.children.map((node) => node.key).join(' ');
    lastTree = real;
    const t = foldTree(real, segOf, keptOf);
    lastShown = t;
    // Built once per item; the multiplier moves only when the view changes, so it keeps its focus while typing.
    if (titleFor !== root) {
      titleFor = root;
      title.replaceChildren(
        deps.iconFor(root, 'slot'),
        el('strong', '', deps.name(root)),
        titleSlot,
        el('small', '', '配方树')
      );
    }
    placeCount();
    if (document.activeElement !== count) showCount();
    graphBtn.setAttribute('aria-pressed', String(view === 'graph'));
    listBtn.setAttribute('aria-pressed', String(view === 'list'));
    wholeBtn.setAttribute('aria-pressed', String(!exact));
    exactBtn.setAttribute('aria-pressed', String(exact));
    zooms.hidden = byBtn.hidden = view !== 'graph';
    byBtn.setAttribute('aria-pressed', String(showBy));
    if (view === 'graph') {
      if (!stage.isConnected) main.replaceChildren(stage);
      const shape = shapeOf(t);
      if (shape === drawnShape && !firstDraw && canvas.childElementCount) refresh(t);
      else {
        drawGraph(t);
        drawnShape = shape;
      }
      if (firstDraw) {
        // A tree wider than the panel opens zoomed out (not below 60 %), top centre. Later redraws keep the pan.
        firstDraw = false;
        navigation.home();
      }
    } else {
      const top = tree.scrollTop;
      if (!tree.isConnected) main.replaceChildren(tree);
      tree.replaceChildren(listNode(t, 0));
      tree.scrollTop = top;
    }
    drawSum(treeTotals(real, exact), () =>
      exact && batches === 1
        ? real
        : buildTree(
            src,
            root!,
            1,
            { local: (k) => mine[k], saved: (k) => saved[k], blueprint, marks: marked },
            { exact: true }
          )
    );
    remember(true);
  }
  /** The last tree and whether it was left open, so a reload brings it back. */
  const remember = (open: boolean) => {
    if (root) writeMap(keys.last, { root, batches, open, name: deps.name(root) });
  };
  /** Closes the panel; `byUser` records that the tree was closed on purpose (not by a resource change). */
  let returnFocus: HTMLElement | undefined;
  function closePanel(byUser: boolean) {
    if (byUser && !panel.hidden) remember(false);
    navigation.stop();
    themeChange.disconnect();
    resizeStage.disconnect();
    reduced.removeEventListener('change', refreshDigits);
    display.stop();
    closeChooser();
    panel.hidden = true;
    deps.host.classList.remove('rt-open');
    if (byUser && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = undefined;
  }
  function refreshDigits() {
    showDigits(true);
  }
  function hide() {
    closePanel(true);
  }
  function open(key: string, recipeId?: string, amount = 1) {
    if (panel.hidden && document.activeElement instanceof HTMLElement) returnFocus = document.activeElement;
    drawnShape = '';
    if (root !== key) {
      sum.scrollTop = tree.scrollTop = 0;
      batches = amount;
      navigation.resetZoom();
      firstDraw = true;
    }
    root = key;
    count.dataset.product = key;
    if (recipeId) {
      const src = deps.source();
      if (src && localOf()[key] !== recipeId) {
        // Clear only a previously overridden input of this specific merged variant.
        const chosen = buildTree(
          src,
          key,
          1,
          {
            local: (k) => (k === key ? recipeId : undefined),
            saved: () => undefined,
            blueprint: deps.blueprintRecipes(),
            marks: deps.marks(),
          },
          { budget: 1 }
        );
        if (chosen.recipe?.variants)
          for (const child of chosen.children) if (child.choice) delete localOf()[child.choice.seg];
      }
      localOf()[key] = recipeId;
      writeMap(keys.local, local);
    }
    closeChooser();
    panel.hidden = false;
    deps.host.classList.add('rt-open');
    themeChange.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    resizeStage.observe(stage);
    reduced.addEventListener('change', refreshDigits);
    digits.replaceChildren();
    draw();
    close.focus();
  }
  return {
    suspend() {
      if (panel.hidden) return;
      remember(false);
      closePanel(false);
    },
    dispose() {
      lifetime.abort();
      closePanel(false);
      panel.remove();
    },
    // Only invoked by the isolated lesson workspace. Keep the recipe index alive.
    rewindLesson() {
      closePanel(false);
      root = undefined;
      view = 'graph';
      local = {};
      folds = {};
      for (const map of [segs, kept]) for (const key of Object.keys(map)) delete map[key];
      packs = [];
      preferences.removeItem(keys.rate);
      renderRates = ratePanel(deps, keys.rate);
    },
    /** Opens the tree of an item; with a recipe id that recipe becomes the item's pick in this tree. */
    open: (key: string, recipeId?: string) => open(key, recipeId),
    /** The 工序包 saved for an item, for the book's 怎么做 list. */
    packsFor: (key: string) =>
      packs
        .filter((p) => p.key === key)
        .map((p) => ({ id: p.id, name: p.name, steps: p.steps, inputs: [...p.inputs] })),
    /** Opens the item's tree with a pack applied and the root folded under the pack's name. */
    openPack(id: string) {
      const p = packs.find((x) => x.id === id);
      if (!p) return;
      open(p.key);
      Object.assign(localOf(), p.picks, p.choices);
      writeMap(keys.local, local);
      setSeg(p.key, p.name);
    },
    /** Deletes a pack (choices already applied stay). */
    deletePack(id: string) {
      packs = packs.filter((x) => x.id !== id);
      savePacks();
    },
    /** The book's 配方树 buttons: a second click on the tree already shown (same item, same recipe) closes it. */
    toggle(key: string, recipeId?: string) {
      const showing =
        !panel.hidden && root === key && (!recipeId || (local[key]?.[key] ?? saved[key]) === recipeId);
      if (showing) hide();
      else open(key, recipeId);
    },
    /** Resuming the last visit, after the book's index is built: reopens the tree that was open when the page was left. */
    restore(known: (key: string) => boolean) {
      if (!panel.hidden) return;
      const last = readMap<unknown>(keys.last) as { root?: unknown; batches?: unknown; open?: unknown };
      if (last.open !== true || typeof last.root !== 'string' || !known(last.root)) return;
      const n = typeof last.batches === 'number' && last.batches >= 1 ? Math.floor(last.batches) : 1;
      open(last.root, undefined, n);
    },
    hide: () => closePanel(false),
    /** Resources or the blueprint changed. */
    refresh() {
      if (!panel.hidden) {
        closeChooser();
        draw();
      }
    },
    get isOpen() {
      return !panel.hidden;
    },
  };
}
