import { editHint, type HintWork, type HintTarget } from './edit-hints.ts';
import type { Topic } from './catalog.ts';
import { visibleControl } from './spotlight.ts';
import { recipeTarget, recipeTreeTarget, searchReady } from './search.ts';
import { lessonPosition } from './targets.ts';
import { isolatesLayer } from './outcomes.ts';
import type { Block } from '../blueprint.ts';

// Challenge targets are opt-in. Resolve against the current UI; opening a list,
// switching modes or finishing the first goal can change what is useful.
export function challengeHint(id: Topic, first: boolean, missing = -1, work?: HintWork): HintTarget {
  const shift = work?.frameShift ?? [0, 0, 0];
  const source = (position: Block['pos'], type = 'checkbox') =>
    '.signal-source-list input[type=' +
    type +
    '][aria-label*="' +
    lessonPosition(position, shift).join(', ') +
    '"]';
  const signal = (control: string) => (visibleControl(control) ? control : '#signal-source-list summary');
  const field = (sel: string) => (visibleControl(sel) as HTMLInputElement | undefined)?.value;
  const checked = (sel: string) => visibleControl(sel)?.getAttribute('aria-checked') === 'true';
  const modes = {
    power: 'power',
    custom: 'power',
    transport: 'transport',
    dynamic: 'dynamic',
    labels: 'dynamic',
    redstone: 'redstone',
    trace: 'redstone',
    diagnostic: 'redstone',
    signals: 'redstone',
    dust: 'redstone',
    interlock: 'redstone',
    efficiency: 'efficiency',
  } as Partial<Record<Topic, string>>;
  const mode = modes[id];
  if (mode) {
    if (id === 'efficiency' && visibleControl('.rt-close')) return { control: '.rt-close' };
    if (!visibleControl('#kinetic-toggle[aria-pressed=true]')) return { control: '#kinetic-toggle' };
    if (!(id === 'interlock' && !first) && !visibleControl('[data-mode=' + mode + '][aria-checked=true]'))
      return { control: '[data-mode=' + mode + ']' };
    if ((id === 'labels' || id === 'dynamic') && !visibleControl('input[aria-label^="模拟组装"]:checked'))
      return { control: 'input[aria-label^="模拟组装"]' };
    if ((id === 'labels' || id === 'dynamic') && !visibleControl('input[aria-label^="显示第"]:checked'))
      return { control: 'input[aria-label^="显示第"]' };
    if (id === 'labels' && visibleControl('[data-dynamic-option=actorLabels]:not(:checked)'))
      return { control: '[data-dynamic-option=actorLabels]' };
    if (id === 'labels' && field('[aria-label=工作元件次序]') !== 'visit')
      return { control: '[aria-label=工作元件次序]' };
    if ((id === 'labels' || id === 'dynamic') && !visibleControl('.dynamic-list[data-network-list=dynamic]'))
      return { control: 'button[title=定位到组装器]' };
    if ((id === 'power' || id === 'custom') && first) {
      const button = '.kinetic-sim .kinetic-sim-row button[aria-pressed]';
      return visibleControl(button)?.getAttribute('aria-pressed') === 'true'
        ? { port: true }
        : { control: button };
    }
  }
  if (['batch', 'spacing', 'copy', 'walk', 'repair', 'project', 'edit'].includes(id))
    return editHint(id, first, work, missing);
  if (['recipe', 'rate'].includes(id) && !visibleControl(recipeTreeTarget(id, true))) {
    if (visibleControl('.rt-close')) return { control: '.rt-close' };
    if (!visibleControl('#library-recipes')) return { control: '[data-tab=blocks]' };
    if (!visibleControl('#recipe-book')) return { control: '#library-recipes' };
    const tree = recipeTreeTarget(id);
    if (visibleControl(tree)) return { control: tree };
    const back = '#recipe-book .rb-nav button[title=返回物品列表]';
    if (visibleControl(back)) return { control: back };
    const fieldSelector = '#recipe-book input[type=search]';
    const result = recipeTarget(id);
    return { control: searchReady(fieldSelector, result) ? result : fieldSelector };
  }
  switch (id) {
    case 'signals':
      return first
        ? {
            control: signal(source([0, 2, 1])),
            labels: [['拉杆', [0, 2, 1]]],
          }
        : { labels: [['黄铜漏斗', [1, 1, 1]]] };
    case 'trace':
      return first ? { labels: [['黄铜漏斗', [1, 1, 1]]] } : { control: '[aria-label=追线方向]' };
    case 'interlock':
      return first
        ? {
            control: signal(source([2, 1, 0])),
            labels: [['拉杆', [2, 1, 0]]],
          }
        : checked('[data-mode=power]')
          ? { labels: [['输出齿轮', [4, 0, 0]]] }
          : { control: '[data-mode=power]' };
    case 'dust':
      return {
        control: signal(source([0, 1, first ? 0 : 2], 'range')),
        labels: [
          ['第一排', [5, 1, 0]],
          ['第二排', [5, 1, 2]],
        ],
      };
    case 'diagnostic':
      return {
        control: signal(first ? source([5, 1, 1]) : source([0, 1, 1], 'range')),
        labels: [['看这里的强度', 'gauge', [2, 1, 1]]],
      };
    case 'labels':
      return {
        control: !visibleControl('li:first-child input[aria-label$="的标注"]:checked')
          ? 'li:first-child input[aria-label$="的标注"]'
          : 'li:not(:first-child) input[aria-label$="的标注"]:checked',
      };
    case 'custom':
      return {
        control:
          field('[aria-label="自定义转速 RPM"]') === '48'
            ? '[aria-label=动力源转向]'
            : '[aria-label="自定义转速 RPM"]',
      };
    case 'redstone': {
      if (!first) return { labels: [['受控红石灯', [3, 0, 0]]] };
      const slider = source([3, 1, 0], 'range'),
        toggle = source([3, 1, 0]);
      return {
        control: signal(
          field(slider) === '11' && visibleControl(toggle + ':not(:checked)') ? toggle : slider
        ),
        labels: [
          ['测重压力板', [3, 1, 0]],
          ['红石灯', [3, 0, 0]],
        ],
      };
    }
    case 'transport': {
      const items = '.transport-layer button:nth-child(2)';
      if (!checked(items)) return { control: items };
      if (missing === 1) {
        const full = '[aria-label="显示关联的完整线路"]';
        return visibleControl(full) ? { control: full } : { labels: [['上段溜槽', [0, 3, 0]]] };
      }
      return { labels: [['下箱', [0, 0, 0]]] };
    }
    case 'power':
      return {
        control:
          field('[aria-label=动力源转向]') === '1' ? '.kinetic-sim-row button' : '[aria-label=动力源转向]',
        words: field('[aria-label=动力源转向]') === '1' ? '32' : undefined,
      };
    case 'dynamic': {
      const order = '[aria-label=工作元件次序]';
      const actor = '.dynamic-list button[data-actor-order="1"]';
      if (first && missing === 3) return { control: actor };
      if (first) return { control: field(order) === 'motion' ? '[aria-label=运动方向]' : order };
      return field(order) === 'visit' ? { control: actor } : { control: order };
    }
    case 'efficiency':
      if (!visibleControl('.speed-source button')) return { control: '[data-tab=kinetic]' };
      if (missing === 1) {
        const filter = '[aria-label=筛选配方]',
          use =
            '.rb-pick .rb-use[data-products~="create:iron_sheet"][data-ingredients~="minecraft:iron_ingot"]';
        if (visibleControl(filter)) return { control: searchReady(filter, use) ? use : filter };
        const recipe = '#selection-efficiency .efficiency-recipe-buttons button';
        return visibleControl(recipe) ? { control: recipe } : { labels: [['冲压机', [0, 2, 0]]] };
      }
      if (missing === 2) return { control: '[aria-label=效率显示单位]' };
      if (missing === 3)
        return visibleControl('#selection-efficiency .efficiency-rate')
          ? { control: '#selection-efficiency .efficiency-rate' }
          : { labels: [['冲压机', [0, 2, 0]]] };
      return {
        control: checked('.speed-source button')
          ? '#kinetic-settings input[type=number]'
          : '.speed-source button',
      };
    case 'view':
      if (!visibleControl('#slice-mode')) return { control: '[data-tab=find]' };
      if (!visibleControl('.axis-row input[value="1"]:checked'))
        return { control: '.axis-row input[value="1"]' };
      if (missing === 2) {
        if (visibleControl('.visibility-restore'))
          return { control: '.visibility-restore button:last-child' };
        return { control: visibleControl('#hidden-blocks') ? '#hidden-blocks' : '#edit-undo' };
      }
      if (missing === 3) {
        const coords = lessonPosition([2, 0, 1], shift);
        return {
          control:
            field('#block-browser input[type=search]')?.replace(/\s/g, '') === coords.join()
              ? '.block-results button[title="minecraft:stone"]'
              : '#block-browser input[type=search]',
          message: '在「查找与数量」搜 ' + coords.join() + '，点石头的搜索结果。也能直接点中这格。',
          labels: [['目标石头', [2, 0, 1]]],
        };
      }
      if (missing === 1) return { control: '#ghost-layers' };
      return {
        control: isolatesLayer(
          field('#slice-mode'),
          shift[1],
          Number(visibleControl('#layer')?.getAttribute('max'))
        )
          ? '#layer'
          : '#slice-mode',
      };
    case 'recipe':
      if (missing === 2) {
        const stick = '[data-item-key="minecraft:stick"]';
        if (visibleControl('.rt-chooser'))
          return visibleControl('.rt-chooser' + stick)
            ? { control: '.rt-chooser button', words: '直接提供' }
            : { control: '.rt-ch-close' };
        const pick = '.rt-main :is(.rt-pick,.rt-machine)' + stick;
        if (visibleControl(pick)) return { control: pick };
        return { control: '.rt-head button', words: '列表' };
      }
      return { control: '.rt-amount' };
    case 'rate':
      if (missing >= 3) return { control: '.rt-rate-row[data-machine="create:mechanical_press"]' };
      return {
        control:
          Number(field('[aria-label=每分钟产量]')) === 240 ? '[aria-label=转速]' : '[aria-label=每分钟产量]',
      };
    case 'links':
      if (!visibleControl('#network-toggle[aria-pressed=true]')) return { control: '#network-toggle' };
      if (field('#link-mode') !== 'machine') return { control: '#link-mode' };
      if (first) return { labels: [['动力臂', [1, 0, 0]]] };
      const deposit = '#selection-links [data-link-kind=deposit] button';
      if (visibleControl(deposit)) return { control: deposit };
      if (document.querySelector(deposit)) return { control: '[data-section=links] summary' };
      return { labels: [['放料置物台', [2, 0, 0]]] };
    default:
      return {};
  }
}
