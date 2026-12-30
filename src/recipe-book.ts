import { lessonHost } from './ponder/bridge.ts';
import { installCatalog, library, saveFolders, store, keys, askName } from './ui/catalog-browser.ts';
import { itemRow, withRecipeButton } from './ui/item-picker.ts';
import { el } from './ui/elements.ts';
import type { StationMatch } from './efficiency/stations.ts';
import { installSlotIcons } from './recipes/slot-icons.ts';
import type { RecipeIndex } from './recipe-index.ts';
import { stackKey } from './recipe-index.ts';
import type { RecipeEntry, Stack, Slot } from './recipe-reader.ts';
import { loadPinyin, pinyinReady, textMatches } from './pinyin.ts';
import { installRecipeTree } from './recipe-tree-view.ts';
import { naturalTags } from './recipe-tree.ts';
import {
  baseMaterial,
  bookItems,
  craftGrid,
  methodMachines,
  displayName,
  freeFolderName,
  machinesFor,
  parseQuery,
  tagView,
  toggleInFolder,
  typeLabel,
  typeMethods,
  type TagView,
  type BookItem,
} from './recipe-book-data.ts';
/**
 * [块] 配方书标签页
 * 负责: 侧栏里的配方书：物品目录交给 ui/catalog-browser；物品详情（怎么做 / 能做什么）、机器的全部配方；统一版式的配方卡；收藏夹、规则分类、配方书签、最近、后退前进
 * 接入: `installRecipeBook(host, deps)`，标签页打开时调 `show()`，资源或蓝图变了调 `reset()` / `blueprintChanged()`
 * 别用于: 配方读取和索引（recipe-reader.ts / recipe-index.ts）、筛选和排序规则（recipe-book-data.ts）
 * 依据: docs/RECIPE-BOOK.md 的界面布局与统一版式
 * 关键词: 配方书 列表 详情 配方卡 收藏夹 规则分类 书签 排序 倒序 最近 后退 前进 定位机器
 */
export interface RecipeBookDeps {
  canEquip(key: string): boolean;
  equip(key: string): void;
  book(): RecipeIndex | undefined;
  /** A warning about the loaded resources shown above the book (an export without recipes). */
  notice?(): string | undefined;
  names(): Record<string, string>;
  icon(id: string, pixels?: number): Promise<string | undefined>;
  /** Item keys of the open blueprint's blocks. */
  blueprintItems(): ReadonlySet<string>;
  /** Item and fluid ids saved in the blueprint's block data (filters, held items, contents). */
  blueprintMentions(): ReadonlySet<string>;
  /** How many of these blocks the blueprint has; locate them on click. */
  blueprintMachines(ids: string[], type: string, recipe?: RecipeEntry): StationMatch[];
  locateMachines(match: StationMatch): void;
  rawRecipe(path: string): string | undefined;
  /** Create is present, so its encased fan can run furnace and smoker recipes. */
  createLoaded(): boolean;
  /** Where the recipe tree opens: over the 3D view. */
  treeHost: HTMLElement;
  /** Recipes chosen for machines of the open blueprint. */
  blueprintRecipes(): ReadonlySet<string>;
  /** Brings the book's tab forward (the tree links items back to it). */
  reveal(): void;
  /** Minecraft version of the loaded resources; whether a blueprint is open (the recipe tree's machine counts). */
  gameVersion?(): string | undefined;
  blueprintOpen?(): boolean;
}
/** machine: the recipes a blueprint machine can run (its block id, its recipe types). */
export type View =
  | { item: string; tab: 'sources' | 'uses' }
  | { type: string }
  | { machine: string; types: string[] }
  | { tag: string; fluid: boolean };
export interface PickRequest {
  /** "动力冲压机 · 3 / 1 / 4" */
  title: string;
  types: string[];
  current?: string;
  /** Machines drawn as one mark with this one; above 1 the pick offers to give them all the recipe. */
  groupSize?: number;
  /** Item and fluid ids the blueprint mentions (filters, held items, contents): near the machine, and anywhere. Matching recipes go first. */
  hints?: { near: ReadonlySet<string>; blueprint: ReadonlySet<string> };
  onPick(r: RecipeEntry, wholeGroup: boolean): void;
  onCancel(): void;
}
const pageSize = 30;
const certaintyLabel = { guessed: '推测', unknown: '未识别' } as const;

export function installRecipeBook(host: HTMLElement, deps: RecipeBookDeps) {
  const lifetime = new AbortController();
  host.classList.add('recipe-book');
  let index: RecipeIndex | undefined,
    items: BookItem[] = [],
    byKey = new Map<string, BookItem>();
  let marks = store.get(keys.marks);
  const history: View[] = [];
  let at = -1;
  // Detail state: full width
  const detail = el('div', 'rb-detail');
  detail.hidden = true;
  const status = el('p', 'rb-status');
  // Pick state: choosing a recipe for one machine of the efficiency view
  const pickView = el('div', 'rb-detail rb-pick');
  pickView.hidden = true;
  let picking: PickRequest | undefined;
  const notice = el('p', 'rb-notice');
  notice.hidden = true;
  const markedRecipes = () =>
    marks.flatMap((id) => {
      const r = index?.recipe(id);
      return r ? [r] : [];
    });

  const catalog = installCatalog(host, {
    names: deps.names,
    blueprintItems: deps.blueprintItems,
    blueprintMentions: deps.blueprintMentions,
    iconFor: (key, size) => iconFor(key, size),
    canEquip: deps.canEquip,
    equip: deps.equip,
    select: (i) => open({ item: i.key, tab: i.sources ? 'sources' : 'uses' }),
    recipes: { count: () => markedRecipes().length, draw: drawMarks },
  });
  const { listView, refresh } = catalog;
  host.append(notice, status, listView, detail, pickView);

  const slots = installSlotIcons(host, deps),
    { iconFor, cycles } = slots;
  const name = (key: string) => byKey.get(key)?.name ?? displayName(key, deps.names());
  /** A tag's members as book keys; see tagView for the fallbacks when the resources don't define it. */
  function tagLabel(id: string) {
    const labels = deps.names(),
      key = id.replace(':', '.').replaceAll('/', '.');
    return labels['tag.item.' + key] ?? labels['tag.block.' + key] ?? labels['tag.fluid.' + key] ?? '#' + id;
  }
  function members(id: string, fluid: boolean): TagView {
    const v = tagView(fluid ? index!.fluidTags : index!.itemTags, id, (x) =>
      byKey.has(stackKey({ id: x, fluid }))
    );
    return { ...v, ids: v.ids.filter((x) => index!.hasLoadedMod(x)).map((x) => stackKey({ id: x, fluid })) };
  }
  const tree = installRecipeTree({
    host: deps.treeHost,
    source: () =>
      index && {
        sources: (k) => index!.sources(k),
        members: (tag, fluid) => members(tag, fluid).ids,
        uses: (k) => index!.useCount(k),
        natural: (k) => naturalKeys().has(k),
      },
    name,
    iconFor,
    typeLabel: (t) => typeLabel(t, deps.names()),
    known: (k) => byKey.has(k),
    card: (r) => card(r),
    blueprintMachines: deps.blueprintMachines,
    locateMachines: deps.locateMachines,
    openItem: (k) => {
      if (picking) return;
      deps.reveal();
      open({ item: k, tab: 'sources' });
    },
    marks: () => new Set(marks),
    blueprintRecipes: deps.blueprintRecipes,
    gameVersion: deps.gameVersion,
    blueprintOpen: deps.blueprintOpen,
  });
  // Members of the common "taken from the world" tags, per index.
  let natural: { of: RecipeIndex; keys: Set<string> } | undefined;
  const naturalKeys = () => {
    if (natural && natural.of === index) return natural.keys;
    const keys = new Set(naturalTags.flatMap((t) => [...index!.itemTags.members(t)]));
    natural = { of: index!, keys };
    return keys;
  };
  const treeButton = (key: string, recipe?: RecipeEntry, header = false) => {
    const recipeId = header ? undefined : recipe?.id;
    const b = el('button', header ? 'rb-self' : 'rb-tree-card', '配方树');
    b.dataset.product = key;
    // Identify the method, including the actual members of tagged ingredients.
    if (recipe) {
      b.dataset.recipeType = recipe.type;
      b.dataset.ingredients = recipe.inputs.flatMap((slot) => cycleKeys(slot.options)).join(' ');
    }
    b.type = 'button';
    b.title =
      (recipeId ? '用这个做法打开配方树' : '一层层展开它要用的材料，算出总共需要多少') +
      '；已经打开时再点一下收起';
    b.onclick = () => tree.toggle(key, recipeId);
    return b;
  };
  const guessNote = (v: TagView) =>
    !v.guess
      ? ''
      : v.guess.how === 'alias'
        ? `（资源里没有这个标签，按 #${v.guess.from} 显示）`
        : '（资源里没有这个标签，按名字推测）';
  /** Icon keys a slot cycles through: tag members, then the other choices; at most 64. */
  function cycleKeys(options: Stack[]) {
    const keys: string[] = [];
    for (const o of options) {
      if (o.kind) continue;
      if (o.tag) keys.push(...members(o.id, !!o.fluid).ids);
      else keys.push(stackKey(o));
    }
    return [...new Set(keys)].slice(0, 64);
  }

  // Bookmarked recipes as cards, newest first; the search matches their items' names, pinyin and ids.
  function drawMarks(
    q: ReturnType<typeof parseQuery>,
    info: HTMLElement,
    markView: HTMLElement,
    reverse: boolean
  ) {
    const all = markedRecipes(),
      missing = marks.length - all.length;
    const list = (reverse ? [...all].reverse() : all).filter((r) => {
      const w = words(r);
      return (
        q.terms.every((t) => textMatches(w, w, t)) &&
        q.mods.every((m) => w.includes(m + ':') || r.id.startsWith(m)) &&
        q.tags.every((t) => w.includes('#' + t))
      );
    });
    info.replaceChildren(
      `共 ${list.length} 个书签配方` + (missing ? `（另有 ${missing} 个在当前资源里找不到）` : '')
    );
    if (missing) {
      const drop = el('button', 'rb-clear', '清掉找不到的');
      drop.type = 'button';
      drop.title = '移除当前资源里没有的书签配方';
      drop.onclick = () => {
        marks = marks.filter((id) => index?.recipe(id));
        store.set(keys.marks, marks);
        refresh();
      };
      info.append(drop);
    }
    markView.replaceChildren();
    let n = 0;
    const more = () => {
      for (const r of list.slice(n, n + pageSize)) markView.append(card(r));
      n += pageSize;
      if (n < list.length) {
        const b = el(
          'button',
          'rb-more',
          `再显示 ${Math.min(pageSize, list.length - n)} 个（共 ${list.length}）`
        );
        b.type = 'button';
        b.onclick = () => {
          b.remove();
          more();
        };
        markView.append(b);
      }
    };
    if (!list.length)
      markView.append(
        el(
          'p',
          'hint',
          all.length
            ? '没有符合的书签配方。'
            : '还没有书签配方。在配方卡右上角点“书签”加入，加了书签的配方在物品页和选配方时排在最前面。'
        )
      );
    more();
    markView.scrollTop = 0;
  }

  // ---------- detail ----------
  function open(view: View, push = true) {
    if (push) {
      history.splice(at + 1);
      history.push(view);
      at = history.length - 1;
    }
    if ('item' in view) catalog.remember(view.item);
    listView.hidden = true;
    detail.hidden = false;
    drawDetail(view);
  }
  // Back and forward: the buttons, Alt+← / Alt+→ while the book shows a page, the mouse's side buttons over it.
  const go = (step: -1 | 1) => {
    const n = at + step;
    if (detail.hidden || !host.offsetParent || n < 0 || n >= history.length) return false;
    at = n;
    open(history[at], false);
    return true;
  };
  host.addEventListener('mouseup', (e) => {
    if ((e.button === 3 || e.button === 4) && go(e.button === 3 ? -1 : 1)) e.preventDefault();
  });
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!host.offsetParent || detail.hidden || e.defaultPrevented) return;
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && go(e.key === 'ArrowLeft' ? -1 : 1))
        e.preventDefault();
    },
    { signal: lifetime.signal }
  );
  function backToList() {
    closeFavorite?.();
    detail.hidden = true;
    listView.hidden = false;
    refresh();
  }
  function drawDetail(view: View) {
    if (!index) return;
    closeFavorite?.();
    hideTip();
    detail.replaceChildren();
    const nav = el('div', 'rb-nav');
    const list = el('button', '', '‹ 返回');
    list.type = 'button';
    list.title = '返回物品列表';
    list.onclick = backToList;
    const back = el('button', '', '←'),
      forward = el('button', '', '→');
    back.type = forward.type = 'button';
    back.title = '后退（Alt+←、鼠标侧键）';
    forward.title = '前进（Alt+→）';
    back.setAttribute('aria-label', '后退');
    forward.setAttribute('aria-label', '前进');
    back.disabled = at <= 0;
    forward.disabled = at >= history.length - 1;
    back.onclick = () => go(-1);
    forward.onclick = () => go(1);
    nav.append(list, back, forward);
    detail.append(nav);
    let recipes: RecipeEntry[];
    const head = el('div', 'rb-head');
    if ('item' in view) {
      const titleBox = el('div', 'rb-title');
      titleBox.append(el('strong', '', name(view.item)), el('small', '', view.item));
      const sources = index.sources(view.item),
        uses = index.uses(view.item);
      head.append(
        iconFor(view.item, 'slot'),
        titleBox,
        ...(sources.length
          ? [treeButton(view.item, sources.length === 1 ? sources[0] : undefined, true)]
          : []),
        favoriteButton(view.item)
      );
      if (deps.canEquip(view.item)) {
        const equip = el('button', 'rb-equip', '选用');
        equip.type = 'button';
        equip.title = '放入当前快捷格';
        equip.onclick = () => deps.equip(view.item);
        head.insertBefore(equip, titleBox.nextSibling);
      }
      detail.append(head);
      const tabs = el('div', 'rb-tabs');
      tabs.setAttribute('role', 'tablist');
      for (const [t, label, n] of [
        ['sources', '怎么做', sources.length],
        ['uses', '能做什么', uses.length],
      ] as const) {
        const b = el('button', '', `${label} ${n}`);
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(view.tab === t));
        b.onclick = () => {
          if (view.tab === t) return;
          const next = { item: view.item, tab: t };
          history[at] = next;
          drawDetail(next);
        };
        tabs.append(b);
      }
      detail.append(tabs);
      recipes = view.tab === 'sources' ? sources : uses;
    } else if ('machine' in view) {
      const titleBox = el('div', 'rb-title');
      titleBox.append(el('strong', '', name(view.machine)), el('small', '', view.machine + ' · 能做的配方'));
      const self = el('button', 'rb-self', '它怎么做');
      self.type = 'button';
      self.title = '查看这台机器本身的做法';
      self.onclick = () => open({ item: view.machine, tab: 'sources' });
      head.append(iconFor(view.machine, 'slot'), titleBox, self);
      detail.append(head);
      recipes = view.types.flatMap((t) => index!.ofType(t));
    } else if ('tag' in view) {
      const v = members(view.tag, view.fluid);
      const titleBox = el('div', 'rb-title');
      titleBox.append(
        el('strong', '', tagLabel(view.tag)),
        el(
          'small',
          '',
          (tagLabel(view.tag) === '#' + view.tag ? '' : '#' + view.tag + ' · ') +
            (view.fluid ? '流体标签' : '物品标签') +
            ' · ' +
            v.ids.length +
            ' 种' +
            guessNote(v)
        )
      );
      head.append(v.ids[0] ? iconFor(v.ids[0], 'slot') : iconFor('', 'slot', view.tag), titleBox);
      detail.append(head);
      const list = el('div', 'rb-tag-list');
      for (const k of v.ids) {
        const row = itemRow(
          { name: name(k), id: k },
          iconFor(k, 'slot'),
          deps.canEquip(k) ? () => deps.equip(k) : undefined
        );
        const i = byKey.get(k),
          ways = el(
            'span',
            'rb-row-ways',
            i?.sources ? i.sources + ' 种做法' : i?.uses ? i.uses + ' 个用途' : ''
          );
        row.append(ways);
        list.append(
          withRecipeButton(row, name(k), () =>
            open({ item: k, tab: i?.sources || !i?.uses ? 'sources' : 'uses' })
          )
        );
      }
      if (!v.ids.length)
        list.append(
          el('p', 'hint', '当前资源里没有这个标签，也找不到同名物品。加载整合包导出的资源后就能看到成员。')
        );
      detail.append(list);
      detail.scrollTop = 0;
      return;
    } else {
      const titleBox = el('div', 'rb-title');
      titleBox.append(
        el('strong', '', typeLabel(view.type, deps.names())),
        el('small', '', view.type + ' · 全部配方')
      );
      head.append(el('span', 'rb-icon', '⚙'), titleBox);
      detail.append(head);
      recipes = index.ofType(view.type);
    }
    recipes = markedFirst(recipes);
    // Recipe type chips
    const types = new Map<string, number>();
    for (const r of recipes) types.set(r.type, (types.get(r.type) ?? 0) + 1);
    const chips = el('div', 'rb-chips'),
      cards = el('div', 'rb-cards');
    let pick: string | undefined;
    const drawCards = () => {
      cards.replaceChildren();
      const list = pick ? recipes.filter((r) => r.type === pick) : recipes;
      let n = 0;
      const treeFor = 'item' in view && view.tab === 'sources' ? view.item : undefined;
      const more = () => {
        for (const r of list.slice(n, n + pageSize)) {
          const c = card(r);
          if (treeFor && recipes.length > 1)
            c.querySelector('.rb-card-top')!.insertBefore(
              treeButton(treeFor, r),
              c.querySelector('.rb-mark')
            );
          cards.append(c);
        }
        n += pageSize;
        if (n < list.length) {
          const b = el(
            'button',
            'rb-more',
            `再显示 ${Math.min(pageSize, list.length - n)} 个（共 ${list.length}）`
          );
          b.type = 'button';
          b.onclick = () => {
            b.remove();
            more();
          };
          cards.append(b);
        }
      };
      if (treeFor && !pick) {
        for (const p of tree.packsFor(treeFor)) {
          const c = el('div', 'rb-card rb-pack-card'),
            top = el('div', 'rb-card-top'),
            ins = el('div', 'rb-pack-ins');
          top.append(
            el('span', 'rb-machine', '工序包'),
            el('b', '', p.name),
            el('small', '', `${p.steps} 步`)
          );
          const go = el('button', 'rb-tree-card', '配方树');
          go.type = 'button';
          go.title = '套用这个工序包打开配方树（这一段折叠成包名）';
          go.onclick = () => tree.openPack(p.id);
          const del = el('button', 'rb-pack-del', '删除');
          del.type = 'button';
          del.title = '删除这个工序包（已经在用的选择不变）';
          del.onclick = () => {
            tree.deletePack(p.id);
            drawCards();
          };
          top.append(go, del);
          for (const k of p.inputs.slice(0, 10)) ins.append(iconFor(k));
          ins.title = '进来的材料：' + p.inputs.map((k) => name(k)).join('、');
          ins.append(el('span', 'rb-arrow', '→'), iconFor(treeFor));
          c.append(top, ins);
          cards.append(c);
        }
      }
      if (!list.length)
        cards.append(
          el(
            'p',
            'hint',
            'item' in view
              ? view.tab === 'sources'
                ? '没有配方能做出它。可能来自战利品、生物掉落或世界生成。'
                : '没有配方用到它。'
              : 'machine' in view
                ? '当前资源里没有这台机器能做的配方。'
                : '没有配方。'
          )
        );
      more();
    };
    if (types.size > 1) {
      const all = el('button', '', `全部 ${recipes.length}`);
      all.type = 'button';
      all.setAttribute('aria-pressed', 'true');
      chips.append(all);
      const set = (b: HTMLButtonElement, t: string | undefined) =>
        (b.onclick = () => {
          pick = t;
          chips.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          drawCards();
        });
      set(all, undefined);
      for (const [t, n] of [...types].sort((a, b) => b[1] - a[1])) {
        const b = el('button', '', `${typeLabel(t, deps.names())} ${n}`);
        b.type = 'button';
        b.title = t;
        b.setAttribute('aria-pressed', 'false');
        set(b, t);
        chips.append(b);
      }
      detail.append(chips);
    }
    detail.append(cards);
    drawCards();
    detail.scrollTop = 0;
  }

  /**
   * ☆ / ★ of an item page. With one folder a click puts the item in or takes it out; with several it opens a
   * list of folders to tick, and the list can make a new folder.
   */
  let closeFavorite: (() => void) | undefined;
  let repaintFavorite: (() => void) | undefined;
  function favoriteButton(key: string) {
    const wrap = el('span', 'rb-fav'),
      star = el('button', 'rb-star');
    star.type = 'button';
    const inAny = () => library.folders.some((f) => f.keys.includes(key));
    const paint = () => {
      const on = inAny(),
        where = library.folders.filter((f) => f.keys.includes(key)).map((f) => f.name);
      star.textContent = on ? '★' : '☆';
      star.setAttribute('aria-pressed', String(on));
      star.title =
        library.folders.length === 1
          ? on
            ? '移出收藏夹'
            : '加入收藏夹'
          : on
            ? '已在：' + where.join('、') + '。点击选择收藏夹'
            : '选择收藏夹';
    };
    let menu: HTMLElement | undefined;
    const close = () => {
      closeFavorite = undefined;
      menu?.remove();
      menu = undefined;
      document.removeEventListener('pointerdown', outside, true);
    };
    const outside = (e: Event) => {
      if (!wrap.contains(e.target as Node)) close();
    };
    const drawMenu = () => {
      menu ??= el('div', 'rb-fav-menu');
      menu.replaceChildren();
      menu.setAttribute('role', 'group');
      menu.setAttribute('aria-label', '收藏夹');
      library.folders.forEach((f, i) => {
        const row = el('label', 'rb-fav-row'),
          box = el('input');
        box.type = 'checkbox';
        box.checked = f.keys.includes(key);
        box.onchange = () => {
          library.folders = toggleInFolder(library.folders, i, key);
          saveFolders();
          paint();
        };
        row.append(box, el('span', '', f.name));
        menu!.append(row);
      });
      const add = el('button', 'rb-fav-new', '+ 新建收藏夹');
      add.type = 'button';
      add.onclick = () =>
        askName(add, freeFolderName(library.folders, '收藏夹'), (n) => {
          library.folders = [...library.folders, { name: freeFolderName(library.folders, n), keys: [key] }];
          saveFolders();
          paint();
          drawMenu();
        });
      menu.append(add);
      if (!menu.isConnected) {
        closeFavorite?.();
        closeFavorite = close;
        wrap.append(menu);
        document.addEventListener('pointerdown', outside, true);
      }
    };
    star.onclick = () => {
      if (menu) {
        close();
        return;
      }
      if (library.folders.length === 1) {
        library.folders = toggleInFolder(library.folders, 0, key);
        saveFolders();
        paint();
        return;
      }
      drawMenu();
    };
    // Right click opens the list even with one folder, to make another.
    star.oncontextmenu = (e) => {
      e.preventDefault();
      if (menu) close();
      else drawMenu();
    };
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menu) {
        e.stopPropagation();
        close();
        star.focus();
      }
    });
    repaintFavorite = paint;
    paint();
    wrap.append(star);
    return wrap;
  }
  const markedFirst = (list: RecipeEntry[]) => {
    if (!marks.length) return list;
    const s = new Set(marks);
    return [...list.filter((r) => s.has(r.id)), ...list.filter((r) => !s.has(r.id))];
  };
  /** Bookmark toggle on a recipe card. */
  function markButton(r: RecipeEntry) {
    const b = el('button', 'rb-mark');
    b.type = 'button';
    const paint = () => {
      const on = marks.includes(r.id);
      b.textContent = on ? '★ 书签' : '☆ 书签';
      b.setAttribute('aria-pressed', String(on));
      b.title = on ? '取消这个配方的书签' : '加书签：物品页和选配方时排在最前，左栏“配方书签”里能找到';
    };
    b.onclick = () => {
      marks = marks.includes(r.id) ? marks.filter((id) => id !== r.id) : [r.id, ...marks];
      store.set(keys.marks, marks);
      paint();
    };
    paint();
    return b;
  }
  // Search text of a recipe: its stacks' ids and names, lower case.
  const recipeText = new WeakMap<RecipeEntry, string>();
  const words = (r: RecipeEntry) => {
    let t = recipeText.get(r);
    if (!t) {
      const ks = [...r.inputs.flatMap((sl) => sl.options), ...r.outputs].map((st) =>
        st.tag ? '#' + st.id : stackKey(st)
      );
      t = (
        ks.join(' ') +
        ' ' +
        ks.map((k) => (k.startsWith('#') ? '' : name(k))).join(' ')
      ).toLocaleLowerCase();
      recipeText.set(r, t);
    }
    return t;
  };

  function stackEl(s: Stack, options: Stack[] = [s]) {
    const key = stackKey(s);
    const box = el('button', 'rb-slot');
    box.type = 'button';
    const tagMembers = s.tag && !s.kind ? members(s.id, !!s.fluid).ids : [];
    const iconKey = s.tag ? (tagMembers[0] ?? key) : key;
    box.append(iconFor(iconKey, 'slot', s.tag && !tagMembers.length ? s.id : undefined));
    if (s.tag) box.append(el('i', 'rb-tag', '#'));
    if (s.fluid || s.kind) {
      if (s.count !== 1)
        box.append(el('b', '', s.count >= 1000 ? (s.count / 1000).toLocaleString() + 'B' : s.count + ''));
    } else if (s.count > 1) box.append(el('b', '', String(s.count)));
    if (s.chance < 1) box.append(el('u', '', Math.round(s.chance * 1000) / 10 + '%'));
    box.setAttribute(
      'aria-label',
      (s.tag ? '#' + s.id : name(key)) + (options.length > 1 ? ` 等 ${options.length} 种` : '')
    );
    tip(box, () => tipLines(options));
    if (options.length > 1) box.append(el('i', 'rb-alt', '+' + (options.length - 1)));
    const keys = cycleKeys(options);
    if (keys.length > 1) {
      box.classList.add('cycling');
      cycles.set(box, { keys, at: Math.max(0, keys.indexOf(iconKey)) });
    }
    box.onclick = () => {
      if (picking) return;
      hideTip();
      if (s.tag) {
        if (!s.kind) open({ tag: s.id, fluid: !!s.fluid });
      }
      // A slot of several items opens the one it shows.
      else {
        const c = cycles.get(box),
          shown = c?.keys[c.at];
        open({ item: shown && !options.some((o) => o.tag) ? shown : key, tab: 'sources' });
      }
    };
    return box;
  }
  // Hover card of a slot: every choice with its icon; a tag lists its first members.
  const tipBox = el('div', 'rb-tip');
  tipBox.hidden = true;
  tipBox.setAttribute('role', 'tooltip');
  host.closest('#app')!.append(tipBox);
  function hideTip() {
    tipBox.hidden = true;
  }
  function tip(target: HTMLElement, lines: () => HTMLElement[]) {
    const show = () => {
      tipBox.replaceChildren(...lines());
      tipBox.hidden = false;
      const r = target.getBoundingClientRect(),
        t = tipBox.getBoundingClientRect();
      const left = Math.min(Math.max(4, r.left), innerWidth - t.width - 4),
        below = r.bottom + 6 + t.height < innerHeight;
      tipBox.style.left = left + 'px';
      tipBox.style.top = (below ? r.bottom + 6 : Math.max(4, r.top - 6 - t.height)) + 'px';
    };
    target.addEventListener('pointerenter', show);
    target.addEventListener('focus', show);
    target.addEventListener('pointerleave', hideTip);
    target.addEventListener('blur', hideTip);
  }
  function tipRow(k: string, text: string, extra?: string) {
    const row = el('div', 'rb-tip-row'),
      t = el('span', '', text);
    if (extra) t.append(el('em', '', extra));
    row.append(iconFor(k), t);
    return row;
  }
  function tipLines(options: Stack[]) {
    const out: HTMLElement[] = [];
    options.forEach((o, n) => {
      if (n) out.push(el('div', 'rb-tip-or', '或'));
      const amount = o.fluid ? ` ${o.count} mB` : o.kind ? ` ${o.count}` : o.count > 1 ? ' × ' + o.count : '';
      const chance = o.chance < 1 ? ` · ${Math.round(o.chance * 1000) / 10}%` : '';
      if (!o.tag) {
        out.push(tipRow(stackKey(o), name(stackKey(o)), amount + chance));
        return;
      }
      const v = o.kind ? ({ ids: [] } as TagView) : members(o.id, !!o.fluid);
      out.push(
        el(
          'div',
          'rb-tip-tag',
          tagLabel(o.id) +
            (tagLabel(o.id) === '#' + o.id ? '' : ' · #' + o.id) +
            (v.ids.length ? ` · 任意 ${v.ids.length} 种` : '') +
            amount +
            chance +
            guessNote(v)
        )
      );
      for (const k of v.ids.slice(0, 6)) out.push(tipRow(k, name(k)));
      if (v.ids.length > 6) out.push(el('div', 'rb-tip-more', `……还有 ${v.ids.length - 6} 种`));
      if (!v.ids.length && !o.kind) out.push(el('div', 'rb-tip-more', '当前资源里没有这个标签的成员'));
    });
    const o = options[0];
    out.push(el('div', 'rb-tip-hint', o.tag ? (o.kind ? '' : '点击查看标签内全部物品') : '点击查看它的配方'));
    return out;
  }
  function slotEl(slot: Slot) {
    if (!slot.options.length) {
      const e = el('span', 'rb-slot empty');
      e.setAttribute('aria-hidden', 'true');
      return e;
    }
    return stackEl(slot.options[0], slot.options);
  }
  // Recipes made by the game's code: what the badge says and why.
  function originBadge(r: RecipeEntry): [string, string] | undefined {
    switch (r.origin) {
      case 'brewing':
        return r.type === 'minecraft:brewing'
          ? ['代码配方', '原版酿造台的配方写在游戏代码里，没有配方文件。其他模组加的酿造配方这里看不到']
          : [
              '酿造换算',
              '机械动力把原版酿造台配方换算成搅拌配方：游戏代码里生成，不在配方文件中。其他模组加的酿造配方这里看不到',
            ];
      case 'shapeless':
        return [
          '自动无序合成',
          '机械动力让搅拌器做原料超过 1 种的无序合成（由这条合成配方换算，不需要加热）',
        ];
      case 'packing':
        return ['自动压缩', '原料正好 4 或 9 个且全部相同的合成配方，辊压机在工作盆上（塑形）也能做'];
      case 'filling':
        return [
          '通用装填',
          '机械动力对桶和玻璃瓶的通用处理：空桶装 1000 mB、玻璃瓶装 250 mB，游戏代码里生成',
        ];
      case 'emptying':
        return ['通用倒出', '机械动力对桶和玻璃瓶的通用处理：倒出桶里 1000 mB、瓶里 250 mB，游戏代码里生成'];
      case 'stripping':
        return [
          '仅手动',
          '机械动力在 JEI 里展示的“任意斧头右键原木”。动力锯不会剥皮；机械手只能对放在世界里的方块用斧头',
        ];
    }
  }
  function card(r: RecipeEntry) {
    const c = el('article', 'rb-card');
    const top = el('div', 'rb-card-top');
    const machine = el('button', 'rb-machine', typeLabel(r.type, deps.names()));
    machine.type = 'button';
    machine.title = r.type + ' · 点击查看这种配方的全部';
    machine.onclick = () => {
      if (!picking) open({ type: r.type });
    };
    top.append(machine);
    const methods = typeMethods(r.type, deps.names(), deps.createLoaded());
    const icons = methodMachines(r.type).filter((id) => byKey.has(id));
    if (icons.length || methods.length > 1 || (methods.length === 1 && methods[0] !== machine.textContent)) {
      const m = el('span', 'rb-methods');
      m.title = '能做这个配方的方式';
      for (const id of icons.slice(0, 3)) {
        const i = iconFor(id);
        i.classList.add('rb-mi');
        i.title = name(id);
        m.append(i);
      }
      m.append(methods.length ? methods.join(' · ') : icons.map(name).join(' · '));
      top.append(m);
    }
    for (const match of deps.blueprintMachines(machinesFor(r.type), r.type, r)) {
      const loc = el('button', 'rb-locate', match.label + ' ×' + match.count + ' ◎');
      loc.type = 'button';
      loc.title = '定位蓝图中的' + match.label + '。' + match.description;
      loc.onclick = () => deps.locateMachines(match);
      top.append(loc);
    }
    for (const part of [
      ['原料', r.inputCertainty],
      ['产物', r.outputCertainty],
    ] as const)
      if (part[1] !== 'known')
        top.append(el('span', 'rb-badge ' + part[1], part[0] + certaintyLabel[part[1]]));
    if (
      r.outputs.some(
        (o) => o.chance < 1 && r.inputs.some((i) => i.options.some((s) => stackKey(s) === stackKey(o)))
      )
    )
      top.append(el('span', 'rb-badge', '概率返还原料'));
    if (r.conditional) top.append(el('span', 'rb-badge', '有条件'));
    const origin = r.origin && originBadge(r);
    if (origin) {
      const b = el('span', 'rb-badge', origin[0]);
      b.title = origin[1];
      top.append(b);
    }
    top.append(markButton(r));
    const body = el('div', 'rb-card-body');
    const inputs = el('div', 'rb-inputs');
    const cells = craftGrid(r);
    if (cells) {
      // A crafting table's 3×3, as in game: shaped patterns from the top left, shapeless ones filled in order.
      inputs.classList.add('grid', 'craft');
      inputs.style.gridTemplateColumns = 'repeat(3, 36px)';
      for (const slot of cells) inputs.append(slotEl(slot));
      if (!r.grid) {
        const s = el('span', 'rb-shapeless', '⇄');
        s.title = '无序合成：原料放在任意格子都行';
        inputs.append(s);
      }
    } else {
      if (r.grid) {
        inputs.classList.add('grid');
        inputs.style.gridTemplateColumns = `repeat(${r.grid.width}, 36px)`;
      }
      for (const slot of r.inputs) inputs.append(slotEl(slot));
    }
    const mid = el('div', 'rb-mid');
    const conditions: string[] = [];
    if (r.duration !== undefined)
      conditions.push(
        (r.duration / 20).toLocaleString() + ' 秒' + (r.durationCertainty === 'guessed' ? '?' : '')
      );
    if (r.heat && r.heat !== 'none')
      conditions.push(r.heat === 'superheated' ? '超级加热' : r.heat === 'heated' ? '加热' : r.heat);
    mid.append(el('span', 'rb-arrow', '→'), ...conditions.map((t) => el('small', '', t)));
    const outputs = el('div', 'rb-outputs');
    for (const s of r.outputs) outputs.append(stackEl(s));
    body.append(inputs, mid, outputs);
    const base = baseMaterial(r, deps.names());
    if (base) {
      const hint = el('span', 'rb-base-material', '底材 · ' + base.label);
      hint.title = base.tag;
      body.append(hint);
    }
    c.append(top, body);
    // Sequenced assembly: the inputs above are totals; the loop's steps below.
    if (r.sequence) {
      const seq = el('p', 'rb-seq');
      seq.append(el('b', '', `循环 ×${r.loops}：`));
      r.sequence.forEach((st, n) => {
        if (n) seq.append(' → ');
        const adds = st.inputs
          .map((sl) => sl.options[0])
          .filter(Boolean)
          .map((o) =>
            o.tag
              ? tagLabel(o.id)
              : name(stackKey(o)) + (o.fluid ? ` ${o.count} mB` : o.count > 1 ? ' ×' + o.count : '')
          );
        seq.append(
          typeLabel(st.type, deps.names()) +
            (adds.length ? ' ' + adds.join('、') : '') +
            (st.kept && adds.length ? '（不消耗）' : '')
        );
      });
      seq.title =
        '原料格里是总量（每圈的量 × 圈数）；半成品' +
        (r.transitional ? '“' + name(stackKey(r.transitional)) + '”' : '') +
        '每圈按顺序走完这些步骤' +
        (r.sequence.some((st) => st.kept) ? '；标“不消耗”的是机械手拿着用、不会用掉的东西，不算进原料' : '');
      c.append(seq);
    }
    if (r.unread.length || r.inputCertainty !== 'known' || r.outputCertainty !== 'known') {
      const raw = el('details', 'rb-raw'),
        summary = el('summary', '', r.unread.length ? '配方详情 · 部分字段未解析' : '配方详情');
      raw.append(summary);
      if (r.unread.length) raw.append(el('small', '', '未解析字段 · ' + r.unread.join('、')));
      raw.ontoggle = () => {
        if (!raw.open || raw.querySelector('pre')) return;
        const path = index!.paths.get(r.id);
        const text = path ? deps.rawRecipe(path) : undefined;
        raw.append(el('pre', '', text ?? '找不到原始文件。'));
      };
      c.append(raw);
    }
    c.title = r.id;
    return c;
  }

  /** Recipes of the machine's types, searchable by their items; each card gets a 选用 button. */
  function drawPick(req: PickRequest) {
    picking = req;
    listView.hidden = detail.hidden = status.hidden = true;
    pickView.hidden = false;
    pickView.replaceChildren();
    const nav = el('div', 'rb-nav'),
      cancel = el('button', '', '取消');
    cancel.type = 'button';
    cancel.title = '不改这台机器的配方';
    cancel.onclick = () => {
      endPick();
      req.onCancel();
    };
    nav.append(el('strong', 'rb-pick-title', '为 ' + req.title + ' 选配方'), cancel);
    const find = el('input');
    find.type = 'search';
    find.placeholder = '按原料或产物的名称、ID 筛选';
    find.setAttribute('aria-label', '筛选配方');
    const all = req.types.flatMap((t) => index!.ofType(t));
    // Readable recipes first, then by type order (the machine's main type first).
    const rank = (r: RecipeEntry) =>
      r.inputCertainty === 'unknown' || r.outputCertainty === 'unknown'
        ? 2
        : r.inputCertainty === 'guessed' || r.outputCertainty === 'guessed'
          ? 1
          : 0;
    // Blueprint clues: an id saved near the machine counts 3, anywhere in the blueprint 1; tags count by their members.
    const clues = new Map<RecipeEntry, { score: number; names: string[] }>();
    if (req.hints)
      for (const r of all) {
        let score = 0;
        const names = new Set<string>();
        for (const st of [...r.inputs.flatMap((sl) => sl.options), ...r.outputs]) {
          const ids = st.tag
            ? st.kind
              ? []
              : [...(st.fluid ? index!.fluidTags : index!.itemTags).members(st.id)]
            : [st.id];
          const near = ids.find((id) => req.hints!.near.has(id)),
            far = near ?? ids.find((id) => req.hints!.blueprint.has(id));
          if (far) {
            score += near ? 3 : 1;
            names.add(name(stackKey({ id: far, fluid: st.fluid })));
          }
        }
        if (score) clues.set(r, { score, names: [...names] });
      }
    const clue = (r: RecipeEntry) => clues.get(r)?.score ?? 0;
    // The current recipe, then bookmarked ones, then blueprint clues.
    const marked = new Set(marks),
      isMarked = (r: RecipeEntry) => (marked.has(r.id) ? 1 : 0);
    all.sort(
      (a, b) =>
        (b.id === req.current ? 1 : 0) - (a.id === req.current ? 1 : 0) ||
        isMarked(b) - isMarked(a) ||
        clue(b) - clue(a) ||
        rank(a) - rank(b)
    );
    const count = el('p', 'rb-info'),
      cards = el('div', 'rb-cards');
    const draw = () => {
      const terms = find.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
      if (!pinyinReady() && terms.some((t) => /^[a-z]+$/.test(t)))
        void loadPinyin().then(() => {
          if (picking === req) draw();
        });
      const list = all.filter((r) => terms.every((t) => textMatches(words(r), words(r), t)));
      const hinted = list.filter((r) => clues.has(r)).length,
        bookmarked = list.filter((r) => marked.has(r.id)).length;
      count.textContent =
        `共 ${list.length} 个配方` +
        (req.types.length > 1
          ? '（' + req.types.map((t) => typeLabel(t, deps.names())).join('、') + '）'
          : '') +
        (bookmarked ? ` · ${bookmarked} 个书签配方排在最前` : '') +
        (hinted ? ` · ${hinted} 个和蓝图里的物品有关，排在前面` : '');
      cards.replaceChildren();
      let n = 0;
      const more = () => {
        for (const r of list.slice(n, n + pageSize)) {
          const c = card(r),
            use = el(
              'button',
              'rb-use ' + (r.id === req.current ? '' : 'primary'),
              r.id === req.current ? '当前配方' : '选用'
            );
          use.type = 'button';
          use.dataset.products = cycleKeys(r.outputs).join(' ');
          use.dataset.ingredients = r.inputs.flatMap((slot) => cycleKeys(slot.options)).join(' ');
          use.onclick = () => {
            const all =
              (req.groupSize ?? 1) > 1 &&
              (pickView.querySelector('.rb-pick-group input') as HTMLInputElement | null)?.checked === true;
            endPick();
            req.onPick(r, all);
          };
          const top = c.querySelector('.rb-card-top')!,
            hint = clues.get(r);
          if (hint) {
            const b = el('span', 'rb-badge clue', '蓝图线索');
            b.title = '蓝图里存着：' + hint.names.join('、') + '（机器附近的过滤器、手持物、容器内容优先）';
            top.insertBefore(b, top.querySelector('.rb-mark'));
          }
          top.append(use);
          cards.append(c);
        }
        n += pageSize;
        if (n < list.length) {
          const b = el(
            'button',
            'rb-more',
            `再显示 ${Math.min(pageSize, list.length - n)} 个（共 ${list.length}）`
          );
          b.type = 'button';
          b.onclick = () => {
            b.remove();
            more();
          };
          cards.append(b);
        }
      };
      if (!list.length)
        cards.append(el('p', 'hint', all.length ? '没有符合的配方。' : '当前资源里没有这台机器能做的配方。'));
      more();
    };
    let t: ReturnType<typeof setTimeout> | undefined;
    find.oninput = () => {
      clearTimeout(t);
      if (lessonHost) draw();
      else t = setTimeout(draw, 150);
    };
    const together = el('label', 'rb-pick-group'),
      box = el('input');
    box.type = 'checkbox';
    box.checked = true;
    together.append(box, ` 同组 ${req.groupSize} 台都用这个配方`);
    together.title = '这几台机器相邻、转速相同，画成一个标记';
    pickView.append(nav, ...((req.groupSize ?? 1) > 1 ? [together] : []), find, count, cards);
    draw();
    pickView.scrollTop = 0;
    find.focus();
  }
  function endPick() {
    picking = undefined;
    pickView.hidden = true;
    pickView.replaceChildren();
    if (index) {
      listView.hidden = false;
      refresh();
    }
  }

  function ensureIndex() {
    if (index) return true;
    const book = deps.book();
    if (!book) {
      status.textContent = '还没有配方数据。在设置里加载游戏资源，或拖入整合包导出的资源 ZIP。';
      status.hidden = false;
      listView.hidden = true;
      detail.hidden = true;
      return false;
    }
    const warn = deps.notice?.();
    notice.textContent = warn ?? '';
    notice.hidden = !warn;
    index = book;
    items = bookItems(book, deps.names(), deps.blueprintItems());
    byKey = new Map(items.map((i) => [i.key, i]));
    catalog.source(index, items);
    status.hidden = true;
    listView.hidden = false;
    detail.hidden = true;
    refresh();
    // Resuming the last visit: its page and its recipe tree, once.
    if (pending) {
      const p = pending;
      pending = undefined;
      if (p.view) open(p.view as View);
      if (p.tree) tree.restore((k) => byKey.has(k));
    }
    return true;
  }
  let buildTimer: ReturnType<typeof setTimeout> | undefined;
  let queuedPick: PickRequest | undefined;
  function cancelBuild() {
    clearTimeout(buildTimer);
    buildTimer = undefined;
    building = false;
    const last = queuedPick;
    queuedPick = undefined;
    last?.onCancel();
  }
  function build(next?: () => void, request?: PickRequest) {
    cancelBuild();
    building = true;
    queuedPick = request;
    status.hidden = false;
    status.textContent = '正在建立配方索引…';
    listView.hidden = detail.hidden = pickView.hidden = true;
    buildTimer = setTimeout(() => {
      building = false;
      queuedPick = undefined;
      buildTimer = undefined;
      if (ensureIndex()) next?.();
      else request?.onCancel();
    }, 30);
  }
  let building = false,
    pending: { view?: unknown; tree: boolean } | undefined;
  const pageLabel = (v: View) =>
    'item' in v
      ? name(v.item) + (v.tab === 'uses' ? ' · 能做什么' : '')
      : 'machine' in v
        ? name(v.machine)
        : 'tag' in v
          ? '#' + v.tag
          : typeLabel(v.type, deps.names());
  return {
    /** Called when the tab opens: builds the index the first time (about 1.5 s on ATM10). */
    show() {
      if (index || building) {
        if (index && !listView.hidden) catalog.sync();
        else if (index && !detail.hidden) repaintFavorite?.();
        return;
      }
      build();
    },
    /** Brings back the last visit's book page and recipe tree: now if recipes are loaded, else once they are. */
    resume(state: { view?: unknown; tree: boolean }) {
      if (!state.view && !state.tree) return;
      pending = state;
      if (index) {
        const p = pending;
        pending = undefined;
        if (p.view) open(p.view as View);
        if (p.tree) tree.restore((k) => byKey.has(k));
        return;
      }
      this.resumePending();
    },
    /** Resources loaded while another tab is open: builds the index anyway when a resume waits for it. */
    resumePending() {
      if (index || building || !pending || !deps.book()) return;
      build();
    },
    query: catalog.query,
    fromBlocks(text: string) {
      if (text === catalog.query.text) return;
      catalog.query.text = text;
      if (index && !detail.hidden) backToList();
    },
    suspendTree: tree.suspend,
    rewindLesson() {
      if (!lessonHost) return;
      this.cancelPick();
      tree.rewindLesson();
      catalog.query.text = '';
      if (index) backToList();
    },
    dispose() {
      cancelBuild();
      closeFavorite?.();
      catalog.closeMenu();
      hideTip();
      lifetime.abort();
      catalog.dispose();
      tree.dispose();
      tipBox.remove();
      slots.dispose();
    },
    /** Resources changed: drop the index; it is rebuilt when the tab opens next. */
    reset() {
      cancelBuild();
      closeFavorite?.();
      catalog.closeMenu();
      hideTip();

      tree.hide();
      catalog.reset();
      repaintFavorite = undefined;
      natural = undefined;
      if (picking) {
        const req = picking;
        picking = undefined;
        pickView.hidden = true;
        req.onCancel();
      }
      index = undefined;
      items = [];
      byKey.clear();
      slots.reset();
      detail.replaceChildren();
      pickView.replaceChildren();
      history.length = 0;
      at = -1;

      status.hidden = false;
      status.textContent = '资源已更换，打开时重新建立索引。';
      listView.hidden = detail.hidden = true;
    },
    blueprintChanged() {
      if (index) {
        items = bookItems(index, deps.names(), deps.blueprintItems());
        byKey = new Map(items.map((i) => [i.key, i]));
        catalog.source(index, items);
      }
      tree.refresh();
      if (index && !listView.hidden) refresh();
      else if (index && !detail.hidden && at >= 0) drawDetail(history[at]);
    },
    get ready() {
      return !!index;
    },
    /** The page the book shows (for resuming the visit later). */
    get page() {
      return index && !detail.hidden && at >= 0
        ? { view: history[at], label: pageLabel(history[at]) }
        : undefined;
    },
    /** Opens the pick state for one machine; builds the index first when needed. */
    pick(req: PickRequest) {
      if (picking) picking.onCancel();
      if (index) {
        drawPick(req);
        return;
      }
      build(() => drawPick(req), req);
    },
    /** Opens an item's recipes or a machine's recipe types from outside the book (the selected block); builds the index first when needed. */
    openView(view: View) {
      if (picking) {
        const req = picking;
        endPick();
        req.onCancel();
      }
      if (index) {
        open(view);
        return;
      }
      build(() => open(view));
    },
    cancelPick() {
      if (queuedPick) cancelBuild();
      if (picking) {
        const req = picking;
        endPick();
        req.onCancel();
      }
    },
    get picking() {
      return !!picking;
    },
  };
}
