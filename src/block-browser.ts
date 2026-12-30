import { infoTip } from './info-tip.ts';
import { refreshPinyin } from './pinyin.ts';
import { itemMatches } from './item-search.ts';
import type { ItemIcons } from './item-icons.ts';
import { BlockIndex } from './block-index.ts';
import type { Block, Blueprint, State } from './blueprint.ts';
export function installBlockBrowser(
  host: HTMLElement,
  locate: (b: Block) => void,
  isBusy: () => boolean,
  icons: Pick<ItemIcons, 'icon'>,
  highlight: (blocks: Block[]) => void,
  itemName?: (id: string) => string,
  strengthControl?: HTMLElement
) {
  const query = document.createElement('input');
  query.type = 'search';
  query.placeholder = '名称、拼音、ID 或坐标，如 9,7,13';
  query.setAttribute('aria-label', '搜索蓝图方块');
  const highlightOption = document.createElement('label');
  highlightOption.className = 'ghost-option';
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.id = 'search-highlight';
  highlightOption.append(toggle, '高亮搜索结果');
  highlightOption.title = '突出所有匹配的方块，并压暗周围结构。';
  const info = document.createElement('p');
  info.className = 'hint';
  info.setAttribute('aria-live', 'polite');
  const list = document.createElement('div');
  list.className = 'block-results';
  const nav = document.createElement('div');
  nav.className = 'row';
  const prev = document.createElement('button'),
    next = document.createElement('button');
  prev.textContent = '上一页';
  next.textContent = '下一页';
  nav.append(prev, next);
  const hint = infoTip(
    '定位会显示目标；必要时切换到目标层，不恢复其他已隐藏方块。坐标使用蓝图内的 X、Y、Z。',
    '查找说明'
  );
  const materials = document.createElement('details'),
    title = document.createElement('summary');
  title.textContent = '方块数量清单';
  materials.append(title);
  const countInfo = document.createElement('p');
  countInfo.className = 'hint';
  materials.append(countInfo);
  const filter = document.createElement('input');
  filter.type = 'search';
  filter.placeholder = '筛选名称、拼音或 ID';
  filter.setAttribute('aria-label', '筛选方块数量清单');
  materials.append(filter);
  const counts = document.createElement('div');
  counts.className = 'block-counts';
  materials.append(counts);
  const countHint = infoTip(
    '按整张蓝图计数，同物品的漏斗、管道形态合并，粉碎轮控制器不列入。数量仍为方块位置数，不等同于物品消耗；传送带按段计数，管道包壳未另计材料。剖切和隐藏不改变数量。',
    '计数说明'
  );
  materials.append(countHint);
  const strength = document.createElement('details');
  if (strengthControl) {
    const label = document.createElement('summary');
    label.textContent = '调整高亮明暗';
    strength.append(label, strengthControl);
  }
  host.append(
    query,
    highlightOption,
    ...(strengthControl ? [strength] : []),
    info,
    list,
    nav,
    hint,
    materials
  );
  let index: BlockIndex | undefined,
    page = 0,
    results: Block[] = [],
    label: (s: State) => string = () => '',
    blueprint: Blueprint | undefined,
    exactKind: string | undefined;
  const pageSize = 20;
  function ensureIndex() {
    if (blueprint && !index) index = new BlockIndex(blueprint, label, itemName);
  }
  function show() {
    list.replaceChildren();
    nav.hidden = !results.length;
    prev.disabled = page === 0;
    next.disabled = (page + 1) * pageSize >= results.length;
    info.textContent = !blueprint
      ? '先打开一张蓝图。'
      : !query.value.trim()
        ? '输入名称、拼音、首字母、ID 或完整坐标查找。'
        : !results.length
          ? '没有找到匹配方块。'
          : `找到 ${results.length} 个 · 第 ${page + 1} / ${Math.ceil(results.length / pageSize)} 页`;
    for (const b of results.slice(page * pageSize, (page + 1) * pageSize)) {
      const button = document.createElement('button');
      button.className = 'file-button';
      button.textContent = label(blueprint!.palette[b.state]);
      const pos = document.createElement('small');
      pos.textContent = b.pos.join(' / ') + ' · 点击定位';
      button.append(pos);
      button.title = blueprint!.palette[b.state].name;
      button.onclick = () => {
        if (!isBusy()) locate(b);
      };
      list.append(button);
    }
  }
  function syncHighlight() {
    if (strengthControl) strength.hidden = toggle.disabled || !toggle.checked;
    highlight(toggle.checked ? results : []);
  }
  toggle.onchange = syncHighlight;
  function search() {
    page = 0;
    if (exactKind || query.value.trim()) ensureIndex();
    if (!exactKind) refreshPinyin(query, search);
    results = exactKind
      ? (index?.materials.find((k) => k.id === exactKind)?.blocks ?? [])
      : (index?.search(query.value) ?? []);
    show();
    syncHighlight();
  }
  let countRevision = 0;
  // Render only rows near the visible part of the opened list; reuse the shared icon cache.
  const iconObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const slot = entry.target as HTMLElement;
        iconObserver.unobserve(slot);
        const revision = countRevision,
          id = slot.dataset.item!;
        void icons.icon(id).then((url) => {
          if (!slot.isConnected || revision !== countRevision) return;
          if (!url) {
            slot.title = '当前资源没有可用图标';
            return;
          }
          const img = document.createElement('img');
          img.src = url;
          img.alt = '';
          img.width = img.height = 24;
          slot.replaceChildren(img);
          slot.title = '';
        });
      }
    },
    { root: counts, rootMargin: '48px' }
  );
  function showCounts() {
    countRevision++;
    iconObserver.disconnect();
    counts.replaceChildren();
    if (!materials.open) return;
    ensureIndex();
    const q = filter.value.trim().toLocaleLowerCase();
    refreshPinyin(filter, showCounts);
    const rows =
      index?.materials.filter((k) =>
        itemMatches(
          k.itemId,
          (k.name + ' ' + k.id + ' ' + k.sourceIds.join(' ')).toLocaleLowerCase(),
          k.name,
          q
        )
      ) ?? [];
    countInfo.textContent = index
      ? `${index.materials.reduce((n, k) => n + k.blocks.length, 0).toLocaleString()} 个方块位置 · ${index.materials.length} 类`
      : '先打开一张蓝图。';
    for (const k of rows) {
      const button = document.createElement('button');
      button.className = 'count-row';
      const icon = document.createElement('span');
      icon.className = 'filter-icon count-icon';
      icon.textContent = '◇';
      icon.setAttribute('aria-hidden', 'true');
      icon.dataset.item = k.itemId;
      const name = document.createElement('span');
      name.className = 'count-name';
      name.textContent = k.name;
      const total = document.createElement('strong');
      total.textContent = k.blocks.length.toLocaleString();
      button.append(icon, name, total);
      button.title = k.sourceIds.join(' / ') + ' · 点击查找这一类';
      button.onclick = () => {
        if (isBusy()) return;
        exactKind = k.id;
        query.value = k.name;
        search();
        query.focus();
      };
      counts.append(button);
      iconObserver.observe(icon);
    }
    if (index && !rows.length) counts.textContent = '没有匹配的种类。';
  }
  query.oninput = () => {
    exactKind = undefined;
    search();
  };
  filter.oninput = showCounts;
  materials.ontoggle = showCounts;
  prev.onclick = () => {
    if (page > 0) {
      page--;
      show();
    }
  };
  next.onclick = () => {
    if ((page + 1) * pageSize < results.length) {
      page++;
      show();
    }
  };
  return (bp: Blueprint | undefined, name: (s: State) => string, keepQuery = false) => {
    blueprint = bp;
    label = name;
    index = undefined;
    if (!keepQuery) {
      query.value = '';
      filter.value = '';
      exactKind = undefined;
    }
    toggle.disabled = query.disabled = filter.disabled = !bp;
    search();
    showCounts();
  };
}
