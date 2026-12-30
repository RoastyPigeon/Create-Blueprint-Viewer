import { preferences } from '../session/storage.ts';
import { itemPicker, withRecipeButton } from './item-picker.ts';
import { el } from './elements.ts';
import { loadPinyin, pinyinReady } from '../pinyin.ts';
import {
  commonTags,
  filterBook,
  addToFolder,
  freeFolderName,
  parseQuery,
  readFolders,
  sortBook,
  sortLabels,
  groupTest,
  queryRules,
  readRuleGroups,
  ruleKindLabels,
  ruleModeLabels,
  toggleInFolder,
  toggleToken,
  typeLabel,
  type RuleGroup,
  type RuleKind,
  type RuleMode,
  type SortBy,
  type BookFilters,
  type BookItem,
  type ItemKind,
  type Relation,
  type QueryIndex,
} from '../recipe-book-data.ts';
/** A number: that favorites folder. rule:n: that rule group. marks: the bookmarked recipes. */
type Scene = 'all' | 'blueprint' | 'recent' | 'marks' | number | `rule:${number}`;
const ruleIndex = (s: Scene) =>
  typeof s === 'string' && s.startsWith('rule:') ? Number(s.slice(5)) : undefined;
export const store = {
  raw(key: string): unknown {
    try {
      return JSON.parse(preferences.getItem(key) ?? 'null');
    } catch {
      return undefined;
    }
  },
  get(key: string): string[] {
    const v = store.raw(key);
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  },
  set(key: string, value: unknown) {
    try {
      preferences.setItem(key, JSON.stringify(value));
    } catch {
      /* Session only. */
    }
  },
};
export const keys = {
  folders: 'recipe-book-folders',
  oldBookmarks: 'recipe-book-bookmarks',
  marks: 'recipe-book-recipe-marks',
  recent: 'recipe-book-recent',
  sort: 'recipe-book-sort',
  rules: 'recipe-book-rule-groups',
} as const;
function readSort(key: string): { by: SortBy; reverse: boolean } {
  const v = store.raw(key) as { by?: unknown; reverse?: unknown } | undefined;
  const by = typeof v?.by === 'string' && v.by in sortLabels ? (v.by as SortBy) : 'default';
  return { by, reverse: v?.reverse === true };
}
/** Inline name box: Enter or leaving it saves, Esc cancels. */
export function askName(
  after: HTMLElement,
  initial: string,
  done: (name: string) => void,
  label = '收藏夹名称'
) {
  const input = el('input', 'rb-name-input');
  input.value = initial;
  input.maxLength = 40;
  input.setAttribute('aria-label', label);
  let over = false;
  const finish = (save: boolean) => {
    if (over) return;
    over = true;
    const v = input.value.trim();
    input.remove();
    if (save && v) done(v);
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      finish(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    }
  };
  input.onblur = () => finish(true);
  after.after(input);
  input.focus();
  input.select();
}

export const library = {
  folders: readFolders(store.raw(keys.folders), store.get(keys.oldBookmarks)),
  rules: readRuleGroups(store.raw(keys.rules)),
};
export function saveFolders() {
  store.set(keys.folders, library.folders);
}
export const dragType = 'application/x-recipe-book-item';
export function rememberKey(previous: string[], key: string) {
  return [key, ...previous.filter((k) => k !== key)].slice(0, 40);
}
interface CatalogDeps {
  names(): Record<string, string>;
  blueprintItems(): ReadonlySet<string>;
  blueprintMentions(): ReadonlySet<string>;
  iconFor(key: string, size: 'slot'): HTMLElement;
  select(item: BookItem): void;
  canEquip?(key: string): boolean;
  equip?(key: string): void;
  selected?(): string | undefined;
  recipes?: {
    count(): number;
    draw(q: ReturnType<typeof parseQuery>, info: HTMLElement, markView: HTMLElement, reverse: boolean): void;
  };
}
/** Shared item list, filter editor, folders and virtual rows. Recipe details never run in the block palette. */
export function installCatalog(host: HTMLElement, deps: CatalogDeps) {
  const blocks = !deps.recipes;
  const recentKey = blocks ? 'block-palette-recent' : keys.recent,
    sortKey = blocks ? 'block-palette-sort' : keys.sort;
  const tagListId = blocks ? 'palette-tag-names' : 'rb-tag-names';
  let index: QueryIndex | undefined,
    items: BookItem[] = [],
    byKey = new Map<string, BookItem>();
  let folders = library.folders,
    ruleGroups = library.rules,
    recent = store.get(recentKey),
    sort = readSort(sortKey),
    editingRules = false;
  const saveRules = () => {
    library.rules = ruleGroups;
    store.set(keys.rules, ruleGroups);
  };
  const syncFolders = () => {
    library.folders = folders;
    saveFolders();
  };
  let tags: ReturnType<typeof commonTags> = [];
  let hasCreate = false;
  const supported = (r: RuleGroup) => !blocks || r.rules.every((x) => x.kind !== 'in' && x.kind !== 'out');
  let scene: Scene = 'all',
    kind: ItemKind | 'all' = 'all',
    relation: Relation = 'all',
    shown: BookItem[] = [];

  // List state: mini filter sidebar | search + sort + virtual list (or the bookmarked recipes' cards)
  const listView = el('div', 'rb-list-view');
  const filters = el('nav', 'rb-filters');
  filters.setAttribute('aria-label', blocks ? '方块库筛选' : '配方书筛选');
  const main = el('div', 'rb-main');
  const search = el('input');
  search.type = 'search';
  // Select the previous query on re-entry, leaving later clicks and drags for caret editing.
  search.addEventListener('focus', () => {
    if (search.value) search.select();
  });
  search.placeholder = '名称、拼音或 ID；@模组 #标签';
  search.setAttribute('aria-label', blocks ? '搜索可放置方块' : '搜索物品');
  search.title = blocks
    ? search.placeholder
    : '名称、拼音或 ID；@模组、#标签、in:配方种类（作原料）、out:配方种类（作产物），例如 in:crushing';
  const bar = el('div', 'rb-bar');
  const info = el('p', 'rb-info');
  info.setAttribute('aria-live', 'polite');
  const sortBox = el('select', 'rb-sort');
  sortBox.setAttribute('aria-label', '排序方式');
  sortBox.title = '排序方式';
  const reverseBox = el('button', 'rb-reverse', '倒序');
  reverseBox.type = 'button';
  reverseBox.title = '把当前顺序倒过来';
  bar.append(info, sortBox, reverseBox);
  const scroller = el('div', 'rb-scroll');
  const markView = el('div', 'rb-cards rb-mark-view');
  markView.hidden = true;
  const ruleEditor = el('div', 'rb-rule-editor');
  ruleEditor.hidden = true;
  ruleEditor.setAttribute('role', 'group');
  ruleEditor.setAttribute('aria-label', '编辑规则');
  const liquidNote = el('p', 'rb-info');
  liquidNote.hidden = true;
  main.append(search, liquidNote, ruleEditor, bar, scroller, markView);
  listView.append(filters, main);
  const saveSort = () => store.set(sortKey, sort);
  sortBox.onchange = () => {
    sort = { ...sort, by: sortBox.value as SortBy };
    saveSort();
    refresh();
  };
  reverseBox.onclick = () => {
    sort = { ...sort, reverse: !sort.reverse };
    saveSort();
    refresh();
  };
  // ---------- filters ----------
  const groups = {
    scene: el('div', 'rb-group'),
    folders: el('div', 'rb-group rb-folders'),
    rules: el('div', 'rb-group rb-folders rb-rules'),
    kind: el('div', 'rb-group'),
    relation: el('div', 'rb-group'),
    tags: el('div', 'rb-group'),
    mods: el('div', 'rb-group rb-mods'),
  };
  filters.append(...Object.values(groups));
  function option(
    group: HTMLElement,
    label: string,
    count: number | undefined,
    on: boolean,
    click: () => void,
    title?: string
  ) {
    const b = el('button', 'rb-opt');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on));
    b.append(el('span', '', label));
    if (count !== undefined) b.append(el('em', '', count.toLocaleString()));
    if (title) b.title = title;
    b.onclick = click;
    group.append(b);
    return b;
  }
  function heading(group: HTMLElement, text: string) {
    group.replaceChildren(el('h4', '', text));
  }

  // Old rows must not stay clickable between a keystroke and the next paint.
  let searchFrame = 0;
  function finishSearch() {
    if (!searchFrame) return;
    cancelAnimationFrame(searchFrame);
    searchFrame = 0;
    scroller.inert = markView.inert = false;
    main.removeAttribute('aria-busy');
  }
  search.oninput = () => {
    if (searchFrame) return;
    scroller.inert = markView.inert = true;
    main.setAttribute('aria-busy', 'true');
    searchFrame = requestAnimationFrame(refresh);
  };

  const inBook = (keys: Iterable<string>) => {
    let n = 0;
    for (const k of keys) if (byKey.has(k)) n++;
    return n;
  };
  // Blueprint relevance: placed as a block 2, saved in block data (filters, contents) 1.
  const relevance = (key: string) => {
    const i = byKey.get(key);
    return (deps.blueprintItems().has(key) ? 2 : 0) + (i && deps.blueprintMentions().has(i.id) ? 1 : 0);
  };
  function drawScenes() {
    heading(groups.scene, '场景');
    for (const [s, label, n, title] of [
      ['all', '全部', items.length, ''],
      ['blueprint', '本蓝图用到', inBook(deps.blueprintItems()), '蓝图里放着的方块'],
      ['marks', '配方书签', deps.recipes?.count() ?? 0, '加了书签的配方'],
      ['recent', '最近', inBook(recent), blocks ? '最近选用的方块' : '最近查看的物品'],
    ] as const)
      if (s !== 'marks' || !blocks)
        option(
          groups.scene,
          label,
          n,
          scene === s,
          () => {
            scene = s;
            refresh();
          },
          title || undefined
        );
    if (hasCreate) {
      const active = parseQuery(search.value).mods.includes('create');
      option(
        groups.scene,
        '@create',
        undefined,
        active,
        () => {
          search.value = toggleToken(search.value, '@create');
          refresh();
        },
        active ? '清除机械动力模组筛选' : '筛选机械动力及其附属模组'
      );
    }
    heading(groups.folders, '收藏夹');
    const add = el('button', 'rb-add', '+');
    add.type = 'button';
    add.title = '新建收藏夹（也可以把物品拖到这里）';
    add.setAttribute('aria-label', '新建收藏夹');
    const newFolder = (keys: string[]) =>
      askName(groups.folders.querySelector('h4')!, freeFolderName(folders, '收藏夹'), (n) => {
        folders = [...folders, { name: freeFolderName(folders, n), keys }];
        syncFolders();
        scene = folders.length - 1;
        refresh();
      });
    add.onclick = () => newFolder([]);
    dropTarget(add, (key) => newFolder([key]));
    groups.folders.querySelector('h4')!.append(add);
    folders.forEach((f, i) => {
      const b = option(
        groups.folders,
        f.name,
        inBook(f.keys),
        scene === i,
        () => {
          scene = i;
          refresh();
        },
        '右键：重命名、清空、删除；可以把物品拖到这里'
      );
      if (flashed === i) b.classList.add('rb-flash');
      b.oncontextmenu = (e) => {
        e.preventDefault();
        folderMenu(i, b, e);
      };
      dropTarget(b, (key) => dropInto(i, key));
    });
    heading(groups.rules, '规则分类');
    const addRule = el('button', 'rb-add', '+');
    addRule.type = 'button';
    addRule.title = blocks
      ? '新建规则分类：按模组、标签或名称自动归类'
      : '新建规则分类：按模组、标签、名称、配方自动归类';
    addRule.setAttribute('aria-label', '新建规则分类');
    addRule.onclick = () =>
      askName(
        groups.rules.querySelector('h4')!,
        freeFolderName(ruleGroups, '分类'),
        (n) => newRuleGroup(n),
        '分类名称'
      );
    groups.rules.querySelector('h4')!.append(addRule);
    ruleGroups.forEach((g, i) => {
      if (!supported(g)) return;
      const b = option(
        groups.rules,
        g.name,
        ruleCount(i),
        scene === `rule:${i}`,
        () => {
          if (scene !== `rule:${i}`) editingRules = false;
          scene = `rule:${i}`;
          refresh();
        },
        ruleSummary(g) + '\n右键：编辑规则、重命名、复制、删除'
      );
      b.oncontextmenu = (e) => {
        e.preventDefault();
        ruleMenu(i, b, e);
      };
    });
    if (!ruleGroups.some(supported))
      groups.rules.append(
        el(
          'p',
          'rb-empty',
          blocks ? '点 + 按模组、标签或名称自动归类' : '点 + 按模组、标签、名称或配方自动归类'
        )
      );
  }
  // ---------- 规则分类 ----------
  const ruleTests = new Map<number, (i: BookItem) => boolean>();
  const ruleTest = (i: number) => {
    let t = ruleTests.get(i);
    if (!t) ruleTests.set(i, (t = groupTest(ruleGroups[i], index!)));
    return t;
  };
  const ruleCount = (i: number) => {
    const t = ruleTest(i);
    let n = 0;
    for (const it of items) if (t(it)) n++;
    return n;
  };
  const ruleSummary = (g: RuleGroup) => {
    const r = g.rules.filter((x) => x.value.trim());
    return r.length
      ? ruleModeLabels[g.mode] + '：' + r.map((x) => ruleKindLabels[x.kind] + ' ' + x.value).join('；')
      : '还没有规则';
  };
  function rulesChanged(redrawEditor: boolean) {
    saveRules();
    ruleTests.clear();
    if (redrawEditor) drawRuleEditor();
    refresh();
  }
  function newRuleGroup(
    name: string,
    rules: RuleGroup['rules'] = [{ kind: 'name', value: '' }],
    mode: RuleMode = 'any'
  ) {
    ruleGroups = [...ruleGroups, { name: freeFolderName(ruleGroups, name), mode, rules }];
    scene = `rule:${ruleGroups.length - 1}`;
    editingRules = true;
    rulesChanged(true);
    (ruleEditor.querySelector('.rb-rule-value') as HTMLElement | null)?.focus();
  }
  function ruleMenu(i: number, anchor: HTMLElement, e: MouseEvent) {
    const g = ruleGroups[i];
    openMenu(anchor, e, '规则分类“' + g.name + '”', (item) => {
      item('编辑规则', () => {
        scene = `rule:${i}`;
        editingRules = true;
        refresh();
      });
      item('重命名', () =>
        askName(
          anchor,
          g.name,
          (n) => {
            ruleGroups = ruleGroups.map((x, j) =>
              j === i ? { ...x, name: freeFolderName(ruleGroups, n, i) } : x
            );
            rulesChanged(false);
          },
          '分类名称'
        )
      );
      item('复制一份', () =>
        newRuleGroup(
          g.name + ' 副本',
          g.rules.map((r) => ({ ...r })),
          g.mode
        )
      );
      item(
        '删除分类',
        () => {
          if (!confirm(`删除规则分类“${g.name}”？`)) return;
          ruleGroups = ruleGroups.filter((_, j) => j !== i);
          const at = ruleIndex(scene);
          if (at === i) scene = 'all';
          else if (at !== undefined && at > i) scene = `rule:${at - 1}`;
          rulesChanged(false);
        },
        true
      );
    });
  }
  /** Mode, the rules (kind + value), add / from search / done. Values save as they're typed; the list follows. */
  function drawRuleEditor() {
    const at = ruleIndex(scene),
      g = at === undefined ? undefined : ruleGroups[at];
    ruleEditor.hidden = !g || !editingRules;
    ruleEditor.replaceChildren();
    if (!g || at === undefined || ruleEditor.hidden || !index) return;
    // The editor isn't redrawn while typing, so read the group afresh on every change.
    const cur = () => ruleGroups[at];
    const update = (next: Partial<RuleGroup>, redraw: boolean) => {
      ruleGroups = ruleGroups.map((x, j) => (j === at ? { ...x, ...next } : x));
      rulesChanged(redraw);
    };
    const head = el('div', 'rb-rule-head');
    const mode = el('select', 'rb-rule-mode');
    mode.setAttribute('aria-label', '规则模式');
    for (const m of Object.keys(ruleModeLabels) as RuleMode[]) {
      const o = el('option', '', ruleModeLabels[m]);
      o.value = m;
      mode.append(o);
    }
    mode.value = g.mode;
    mode.onchange = () => update({ mode: mode.value as RuleMode }, false);
    head.append(
      el('span', '', '列出'),
      mode,
      el(
        'span',
        'rb-rule-hint',
        g.mode === 'none'
          ? '下面规则的物品之外的全部'
          : g.mode === 'all'
            ? '下面每条规则都满足的物品'
            : '满足下面任一规则的物品'
      )
    );
    ruleEditor.append(head);
    g.rules.forEach((r, k) => {
      let typing: ReturnType<typeof setTimeout> | undefined;
      const row = el('div', 'rb-rule');
      const kindBox = el('select', 'rb-rule-kind');
      kindBox.setAttribute('aria-label', '规则种类');
      for (const kk of Object.keys(ruleKindLabels) as RuleKind[]) {
        if (blocks && (kk === 'in' || kk === 'out')) continue;
        const o = el('option', '', ruleKindLabels[kk]);
        o.value = kk;
        kindBox.append(o);
      }
      kindBox.value = r.kind;
      const setRule = (next: Partial<typeof r>, redraw: boolean) =>
        update({ rules: cur().rules.map((x, j) => (j === k ? { ...x, ...next } : x)) }, redraw);
      kindBox.onchange = () => setRule({ kind: kindBox.value as RuleKind, value: '' }, true);
      const value = ruleValueBox(r.kind, r.value);
      value.classList.add('rb-rule-value');
      value.setAttribute('aria-label', ruleKindLabels[r.kind]);
      if (value instanceof HTMLSelectElement) value.onchange = () => setRule({ value: value.value }, false);
      else
        value.oninput = () => {
          clearTimeout(typing);
          typing = setTimeout(() => setRule({ value: value.value }, false), 200);
        };
      const remove = el('button', 'rb-remove', '×');
      remove.type = 'button';
      remove.title = '删掉这条规则';
      remove.setAttribute('aria-label', '删掉这条规则');
      remove.onclick = () => update({ rules: cur().rules.filter((_, j) => j !== k) }, true);
      row.append(kindBox, value, remove);
      ruleEditor.append(row);
    });
    const tools = el('div', 'rb-rule-tools');
    const add = el('button', '', '+ 添加规则');
    add.type = 'button';
    add.onclick = () => {
      update({ rules: [...cur().rules, { kind: 'name', value: '' }] }, true);
      (
        ruleEditor.querySelectorAll('.rb-rule-value')[cur().rules.length - 1] as HTMLElement | undefined
      )?.focus();
    };
    tools.append(add);
    const fromSearch = queryRules(parseQuery(search.value)).filter(
      (r) => !blocks || (r.kind !== 'in' && r.kind !== 'out')
    );
    if (fromSearch.length) {
      const use = el('button', '', '加入搜索框的条件');
      use.type = 'button';
      use.title = blocks
        ? '加入搜索框里的名称、模组和标签'
        : '把搜索框里的词、@模组、#标签、in:/out: 变成规则，并清空搜索框';
      use.onclick = () => {
        search.value = '';
        update({ rules: [...cur().rules.filter((x) => x.value.trim()), ...fromSearch] }, true);
      };
      tools.append(use);
    }
    const done = el('button', 'rb-rule-done', '完成');
    done.type = 'button';
    done.onclick = () => {
      editingRules = false;
      refresh();
    };
    tools.append(done);
    ruleEditor.append(tools);
  }
  /** Value control of a rule: a list of the loaded mods or recipe kinds, a tag box with suggestions, or a text box. */
  function ruleValueBox(kind: RuleKind, value: string): HTMLInputElement | HTMLSelectElement {
    if (kind === 'mod' || kind === 'in' || kind === 'out') {
      const box = el('select');
      const choices =
        kind === 'mod'
          ? [...new Set(items.map((i) => i.mod))]
              .sort((a, b) => (a === 'minecraft' ? -1 : b === 'minecraft' ? 1 : a.localeCompare(b)))
              .map((m) => [m, m] as const)
          : (index!.types?.() ?? [])
              .map((t) => [t.type, `${typeLabel(t.type, deps.names())}（${t.type}）`] as const)
              .sort((a, b) => a[1].localeCompare(b[1], 'zh-Hans-CN'));
      const none = el(
        'option',
        '',
        kind === 'mod' ? '选一个模组' : kind === 'in' ? '选配方种类：作原料' : '选配方种类：作产物'
      );
      none.value = '';
      box.append(none);
      for (const [v, label] of choices) {
        const o = el('option', '', label);
        o.value = v;
        box.append(o);
      }
      if (value && !choices.some((c) => c[0] === value)) {
        const o = el('option', '', value + '（当前资源里没有）');
        o.value = value;
        box.append(o);
      }
      box.value = value;
      return box;
    }
    const box = el('input');
    box.type = 'text';
    box.value = value;
    box.placeholder = kind === 'tag' ? '例如 c:ingots，或其中一段 ingot' : '名称、拼音或 ID 里的词';
    if (kind === 'tag') {
      let list = document.getElementById(tagListId) as HTMLDataListElement | null;
      if (!list) {
        list = el('datalist');
        list.id = tagListId;
        host.append(list);
      }
      if (list.dataset.for !== String(items.length)) {
        list.dataset.for = String(items.length);
        list.replaceChildren(
          ...[...new Set([...index!.itemTags.names(), ...index!.fluidTags.names()])].sort().map((t) => {
            const o = el('option');
            o.value = t;
            return o;
          })
        );
      }
      box.setAttribute('list', tagListId);
    }
    return box;
  }
  // ---------- 收藏夹：右键菜单、拖进去 ----------

  let flashed: number | undefined, flashTimer: ReturnType<typeof setTimeout> | undefined;
  /** Lets list rows be dropped on the element; the dragged row's book key goes to `take`. */
  function dropTarget(target: HTMLElement, take: (key: string) => void) {
    const ok = (e: DragEvent) => !!e.dataTransfer?.types.includes(dragType);
    target.addEventListener('dragover', (e) => {
      if (!ok(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
      target.classList.add('rb-drop');
    });
    target.addEventListener('dragleave', () => target.classList.remove('rb-drop'));
    target.addEventListener('drop', (e) => {
      if (!ok(e)) return;
      e.preventDefault();
      e.stopPropagation();
      target.classList.remove('rb-drop');
      const key = e.dataTransfer!.getData(dragType);
      if (key) take(key);
    });
  }
  function dropInto(i: number, key: string) {
    folders = addToFolder(folders, i, key);
    syncFolders();
    flashed = i;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      flashed = undefined;
      host.querySelector('.rb-flash')?.classList.remove('rb-flash');
    }, 900);
    const top = scroller.scrollTop;
    refresh();
    scroller.scrollTop = top;
    drawRows(true);
  }
  let ctx: HTMLElement | undefined;
  const closeMenu = () => {
    ctx?.remove();
    ctx = undefined;
    document.removeEventListener('pointerdown', outsideMenu, true);
    document.removeEventListener('keydown', escMenu, true);
    window.removeEventListener('blur', closeMenu);
    filters.removeEventListener('scroll', closeMenu);
  };
  const outsideMenu = (e: Event) => {
    if (!ctx?.contains(e.target as Node)) closeMenu();
  };
  const escMenu = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
    }
  };
  type MenuItem = (label: string, act: () => void, danger?: boolean) => HTMLButtonElement;
  /** A small menu at the pointer (or under the anchor when opened from the keyboard). */
  function openMenu(anchor: HTMLElement, e: MouseEvent, label: string, fill: (item: MenuItem) => void) {
    closeMenu();
    const menu = el('div', 'rb-ctx');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', label);
    fill((text, act, danger = false) => {
      const b = el('button', danger ? 'danger' : '', text);
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.onclick = () => {
        closeMenu();
        anchor.focus({ preventScroll: true });
        act();
      };
      menu.append(b);
      return b;
    });
    // Keyboard (menu key, Shift+F10) opens it at the button.
    const r = anchor.getBoundingClientRect(),
      x = e.clientX || r.left + 8,
      y = e.clientY || r.bottom;
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
    host.closest('#app')!.append(menu);
    const m = menu.getBoundingClientRect();
    if (m.right > innerWidth - 4) menu.style.left = Math.max(4, innerWidth - 4 - m.width) + 'px';
    if (m.bottom > innerHeight - 4) menu.style.top = Math.max(4, y - m.height) + 'px';
    ctx = menu;
    (menu.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus();
    document.addEventListener('pointerdown', outsideMenu, true);
    document.addEventListener('keydown', escMenu, true);
    window.addEventListener('blur', closeMenu);
    filters.addEventListener('scroll', closeMenu);
  }
  /** Right-click menu of a folder: rename, empty, delete (delete only while another folder is left). */
  function folderMenu(i: number, anchor: HTMLElement, e: MouseEvent) {
    const f = folders[i];
    openMenu(anchor, e, '收藏夹“' + f.name + '”', (item) => {
      item('重命名', () =>
        askName(anchor, f.name, (n) => {
          folders = folders.map((x, j) => (j === i ? { ...x, name: freeFolderName(folders, n, i) } : x));
          syncFolders();
          refresh();
        })
      );
      const empty = item(blocks ? '清空方块' : '清空', () => {
        const left = blocks ? f.keys.filter((k) => !byKey.has(k)) : [];
        if (!confirm(`清空收藏夹“${f.name}”的 ${f.keys.length - left.length} 项？`)) return;
        folders = folders.map((x, j) => (j === i ? { ...x, keys: left } : x));
        syncFolders();
        refresh();
      });
      empty.disabled = blocks ? !inBook(f.keys) : !f.keys.length;
      const remove = item(
        '删除收藏夹',
        () => {
          if (f.keys.length && !confirm(`删除收藏夹“${f.name}”？里面的 ${f.keys.length} 项会一起移除。`))
            return;
          folders = folders.filter((_, j) => j !== i);
          syncFolders();
          if (scene === i) scene = 'all';
          else if (typeof scene === 'number' && scene > i) scene--;
          refresh();
        },
        true
      );
      if (blocks && inBook(f.keys) < f.keys.length) {
        remove.disabled = true;
        remove.title = '含方块库未显示的物品，请在配方书中删除';
      }
      if (folders.length < 2) {
        remove.disabled = true;
        remove.title = '至少保留一个收藏夹';
      }
    });
  }
  function refresh() {
    finishSearch();
    if (!index) return;
    if (folders !== library.folders || ruleGroups !== library.rules) {
      folders = library.folders;
      ruleGroups = library.rules;
      ruleTests.clear();
      editingRules = false;
    }
    if (typeof scene === 'number' && !folders[scene]) scene = 'all';
    const ruleAt = ruleIndex(scene);
    if (ruleAt !== undefined && (!ruleGroups[ruleAt] || !supported(ruleGroups[ruleAt]))) scene = 'all';
    const q = parseQuery(search.value);
    const liquid = q.terms.length === 1 ? q.terms[0].replace(/^minecraft:/, '') : '';
    const source = /^(水|水源|water)$/.test(liquid)
      ? 'water'
      : /^(岩浆|熔岩|lava)$/.test(liquid)
        ? 'lava'
        : '';
    liquidNote.hidden = !blocks || !source || byKey.has('minecraft:' + source);
    if (!liquidNote.hidden) {
      liquidNote.textContent =
        (source === 'water' ? '水源' : '熔岩源') + '请在游戏里补放。这里列出可放置的方块。';
    }
    // Letters may be pinyin (in the search or a name rule): fetch the dictionary once, then filter again.
    const latin = (t: string) => /^[a-z]+$/.test(t);
    if (
      !pinyinReady() &&
      (q.terms.some(latin) ||
        ruleGroups.some((g) =>
          g.rules.some((r) => r.kind === 'name' && r.value.toLocaleLowerCase().split(/\s+/).some(latin))
        ))
    )
      void loadPinyin().then(() => {
        if (index) {
          ruleTests.clear();
          refresh();
        }
      });
    drawScenes();
    const editorWas = !ruleEditor.hidden;
    if (ruleIndex(scene) === undefined) editingRules = false;
    if (editingRules !== editorWas || (editingRules && !ruleEditor.contains(document.activeElement)))
      drawRuleEditor();
    const cardsScene = scene === 'marks';
    for (const g of [groups.kind, groups.relation, groups.tags, groups.mods]) g.hidden = cardsScene;
    scroller.hidden = cardsScene;
    markView.hidden = !cardsScene;
    sortBox.hidden = cardsScene;
    reverseBox.setAttribute('aria-pressed', String(sort.reverse));
    if (cardsScene) {
      deps.recipes?.draw(q, info, markView, sort.reverse);
      return;
    }
    const folder = typeof scene === 'number' ? folders[scene] : undefined;
    const ordered = scene === 'recent' ? recent : folder?.keys;
    const rule = ruleIndex(scene);
    const only =
      scene === 'blueprint'
        ? deps.blueprintItems()
        : ordered
          ? new Set(ordered)
          : rule !== undefined
            ? new Set(items.filter(ruleTest(rule)).map((i) => i.key))
            : undefined;
    const f: BookFilters = { kind, relation, only };
    const result = filterBook(items, q, f, index);
    let base = result.items;
    if (ordered) {
      const order = new Map(ordered.map((k, i) => [k, i]));
      base = [...base].sort((a, b) => order.get(a.key)! - order.get(b.key)!);
    }
    shown = sortBook(base, sort.by, sort.reverse, relevance, search.value);
    sortBox.replaceChildren(
      ...(Object.keys(sortLabels) as SortBy[])
        .filter((k) => !blocks || (k !== 'sources' && k !== 'uses'))
        .map((by) => {
          const o = el(
            'option',
            '',
            by === 'default'
              ? scene === 'recent'
                ? '最近优先'
                : folder
                  ? '加入顺序'
                  : '默认（原版在前）'
              : sortLabels[by]
          );
          o.value = by;
          return o;
        })
    );
    sortBox.value = sort.by;
    groups.kind.hidden = groups.relation.hidden = blocks;
    if (!blocks) {
      heading(groups.kind, '种类');
      for (const [k, label] of [
        ['all', '全部'],
        ['item', '物品'],
        ['fluid', '流体'],
        ['other', '其他资源'],
      ] as const)
        if (k === 'all' || result.kinds[k] || kind === k)
          option(groups.kind, label, result.kinds[k], kind === k, () => {
            kind = k;
            refresh();
          });
      heading(groups.relation, '配方关系');
      for (const [r, label, title] of [
        ['all', '全部', ''],
        ['craftable', '有做法', '至少一个配方能做出它'],
        ['used', '有用途', '至少一个配方用到它'],
        ['none', '没有配方', '既不能做出也用不到'],
        ['guessed', '含推测', '有做法的字段名是推测的'],
        ['unknown', '含未识别', '有做法里有认不出的部分'],
      ] as const)
        if (r === 'all' || result.relations[r] || relation === r)
          option(
            groups.relation,
            label,
            result.relations[r],
            relation === r,
            () => {
              relation = r;
              refresh();
            },
            title || undefined
          );
    }
    heading(groups.tags, '常用标签');
    for (const t of tags)
      option(
        groups.tags,
        '#' + t.tag.split(':')[1],
        undefined,
        q.tags.includes(t.tag),
        () => {
          search.value = toggleToken(search.value, '#' + t.tag);
          refresh();
        },
        '#' + t.tag + ' · ' + t.count + ' 项'
      );
    heading(groups.mods, '模组');
    for (const m of result.mods)
      option(groups.mods, m.mod, m.count, q.mods.includes(m.mod), () => {
        search.value = toggleToken(search.value, '@' + m.mod);
        refresh();
      });
    for (const mod of q.mods)
      if (!result.mods.some((m) => m.mod === mod))
        option(groups.mods, mod, 0, true, () => {
          search.value = toggleToken(search.value, '@' + mod);
          refresh();
        });
    const noBlueprint = !deps.blueprintItems().size;
    info.replaceChildren(
      `共 ${shown.length.toLocaleString()} 项` +
        ((scene === 'blueprint' || sort.by === 'blueprint') && noBlueprint ? ' · 先打开一张蓝图' : '')
    );
    if (rule !== undefined && !editingRules) {
      const edit = el('button', 'rb-clear', '编辑规则');
      edit.type = 'button';
      edit.title = ruleSummary(ruleGroups[rule]);
      edit.onclick = () => {
        editingRules = true;
        refresh();
        (ruleEditor.querySelector('.rb-rule-value') as HTMLElement | null)?.focus();
      };
      info.append(edit);
    }
    if (scene === 'recent' && recent.length) {
      const clear = el('button', 'rb-clear', '全部清空');
      clear.type = 'button';
      clear.onclick = () => {
        recent = [];
        store.set(recentKey, recent);
        refresh();
      };
      info.append(clear);
    }
    scroller.scrollTop = 0;
    drawRows(true);
  }
  /** Takes one entry out of a favorites folder or the recent list, keeping the list's scroll position. */
  function forget(list: number | 'recent', key: string) {
    if (list === 'recent') {
      recent = recent.filter((k) => k !== key);
      store.set(recentKey, recent);
    } else {
      folders = toggleInFolder(folders, list, key);
      syncFolders();
    }
    const top = scroller.scrollTop;
    refresh();
    scroller.scrollTop = top;
    drawRows(true);
  }
  const picker = itemPicker<BookItem>(scroller, {
    items: () => shown,
    icon: (i) => deps.iconFor(i.key, 'slot'),
    action: (item) =>
      blocks
        ? () => deps.select(item)
        : deps.canEquip?.(item.key) && deps.equip
          ? () => deps.equip!(item.key)
          : undefined,
    decorate(i, row) {
      if (blocks) {
        row.dataset.blockKey = i.key;
        row.setAttribute('aria-pressed', String(deps.selected?.() === i.key));
        row.title = i.id + ' · 单击选用，拖入快捷栏或收藏夹';
      } else {
        const ways = el(
          'span',
          'rb-row-ways',
          i.sources ? i.sources + ' 种做法' : i.uses ? i.uses + ' 个用途' : ''
        );
        if (i.unknown || i.guessed) ways.classList.add(i.unknown ? 'unknown' : 'guessed');
        row.append(ways);
      }
      row.draggable = true;
      row.ondragstart = (e) => {
        e.dataTransfer!.setData(dragType, i.key);
        e.dataTransfer!.setData('text/plain', i.id);
        e.dataTransfer!.effectAllowed = 'copy';
        closeMenu();
        host.classList.add('rb-dragging');
      };
      row.ondragend = () => host.classList.remove('rb-dragging');
      const removable = typeof scene === 'number' || scene === 'recent';
      if (blocks && !removable) return row;
      const wrap = blocks ? el('div', 'rb-row-wrap') : withRecipeButton(row, i.name, () => deps.select(i));
      if (blocks) wrap.append(row);
      else wrap.dataset.itemId = i.id;
      if (typeof scene === 'number' || scene === 'recent') {
        const list = scene,
          remove = el('button', 'rb-remove', '×');
        remove.type = 'button';
        const label = list === 'recent' ? '从最近中移除' : '移出收藏夹';
        remove.title = label;
        remove.setAttribute('aria-label', label + '：' + i.name);
        remove.onclick = () => {
          forget(list, i.key);
        };
        wrap.append(remove);
      }
      return wrap;
    },
  });
  const drawRows = picker.draw;

  function sync() {
    if (folders !== library.folders || ruleGroups !== library.rules) {
      folders = library.folders;
      ruleGroups = library.rules;
      ruleTests.clear();
      editingRules = false;
      refresh();
    } else if (scene === 'recent') refresh();
    else drawRows(true);
  }
  function reset() {
    closeMenu();
    finishSearch();
    clearTimeout(flashTimer);
    ruleTests.clear();
    host.querySelector('#' + tagListId)?.remove();
    index = undefined;
    items = [];
    shown = [];
    byKey.clear();
    drawRows(true);
  }
  return {
    listView,
    query: {
      get text() {
        return search.value;
      },
      set text(value: string) {
        if (search.value === value) return;
        search.value = value;
        refresh();
      },
    },
    refresh,
    sync,
    reset,
    closeMenu,
    source(source: QueryIndex, entries: BookItem[]) {
      index = source;
      items = entries;
      hasCreate = entries.some((item) => item.mod === 'create');
      byKey = new Map(items.map((i) => [i.key, i]));
      ruleTests.clear();
      tags = blocks
        ? commonTags(source, Infinity)
            .map(({ tag }) => ({
              tag,
              count: [...source.itemTags.members(tag)].filter((id) => byKey.has(id)).length,
            }))
            .filter((t) => t.count > 1)
            .sort((a, b) => b.count - a.count)
            .slice(0, 14)
        : commonTags(source);
    },
    remember(key: string) {
      recent = rememberKey(recent, key);
      store.set(recentKey, recent);
      if (blocks) {
        if (scene === 'recent') refresh();
        else drawScenes();
      }
    },
    dispose() {
      reset();
      picker.dispose();
    },
  };
}
