import { expectedOutputs } from '../machine-recipe-pick.ts';
import { machineCounts, runsPerMachine } from '../recipe-rates.ts';
import type { RecipeEntry } from '../recipe-reader.ts';
import type { Resources } from '../resources.ts';
import { circuitPage } from './circuits.ts';
import { stockLinkSites } from './scenes.ts';
import { builtAs, isolatesLayer, objective, walkFloorProgress } from './outcomes.ts';
import { lessonTargets } from './targets.ts';
import type { Callout } from './callouts.ts';
import type { Topic } from './catalog.ts';
import type { Viewer } from '../renderer.ts';
import type { installEditor } from '../edit/editor.ts';
import type { Block } from '../blueprint.ts';
import { batchToolName, keyLabel } from '../edit/shortcuts.ts';
import { heldSlot, visibleControl } from './spotlight.ts';
import { handleMaterial, recipeTarget, recipeTreeTarget, searchReady } from './search.ts';
type Editor = ReturnType<typeof installEditor>;
type Pos = Block['pos'];
import { from as batchStart, to as batchEnd, type WalkFrame } from './walk-preview.ts';
export interface Step {
  selector: string;
  walk?: WalkFrame;
  walkResult?: WalkFrame;
  searchResult?: string;
  /** Other actions taught in this step must reach the same postcondition. */
  alternative?: { selector: string; words: string } | { contextAt: Pos };
  failure?: string;
  tip: string;
  extra?: string;
  value?: string;
  words?: string;
  read?: boolean;
  labels?: Callout[];
  resultLabels?: Callout[];
  /** Keep this readout visible alongside the action and briefly after practising it. */
  observe?: string;
  /** A command which changes panels can leave its original control off screen. */
  after?: { selector: string; tip: string };
  at?: Pos;
  subject?: string;
  side?: number;
  perform?: () => void;
  ok?: () => boolean;
  mouse?: 'right' | 'middle' | 'turn' | 'replace';
}
export function tasks(id: Topic, viewer: Viewer, editor: Editor, resources?: Pick<Resources, 'recipeBook'>) {
  const steps: Step[] = [];
  const intro: Record<Topic, string> = {
    signals: '找到信号源',
    dust: '两条支路',
    trace: '从漏斗出发',
    interlock: '动力通路',
    diagnostic: '观察两端',
    labels: '组装与显示',
    custom: '找到轴口',
    redstone: '断电对照',
    power: '接动力',
    dynamic: '组装定位',
    transport: '物品路线',
    efficiency: '设定转速',
    repair: '找断点',
    view: '分层查看',
    edit: '选材料',
    project: '留下改动',
    walk: '手持方块',
    batch: '框选整机',
    copy: '框选范围',
    spacing: '找出空格',
    links: '打开链接',
    recipe: '查做法',
    rate: '选工序',
  };
  const chapters = new Map([[0, intro[id]]]);
  const chapter = (name: string) => chapters.set(steps.length, name);
  const shown = (s: string) => !!visibleControl(s);
  const field = (s: string) => (visibleControl(s) as HTMLInputElement | undefined)?.value;
  const active = (s: string) => visibleControl(s)?.getAttribute('aria-checked') === 'true';
  const click = (selector: string, tip: string, words?: string, ok?: () => boolean) =>
    steps.push({ selector, tip, words, ok });
  const set = (selector: string, value: string, tip: string) => steps.push({ selector, value, tip });
  const read = (selector: string, tip: string) => steps.push({ selector, tip, read: true });
  const extra = (text: string) => {
    steps[steps.length - 1].extra = text;
  };
  const observe = (selector: string) => {
    steps[steps.length - 1].observe = selector;
  };
  const after = (selector: string, tip: string) => {
    steps.at(-1)!.after = { selector, tip };
  };
  const mark = (...labels: Callout[]) => {
    steps[steps.length - 1].labels = labels;
  };
  const result = (...labels: Callout[]) => {
    steps[steps.length - 1].resultLabels = labels;
  };
  const scene = (
    at: Pos,
    subject: string,
    tip: string,
    perform: () => void = () => viewer.select(viewer.blockAt(at)),
    ok = () => shown('#selection-card'),
    mouse?: Step['mouse'],
    side?: number
  ) => steps.push({ selector: '#viewport canvas', at, subject, side, tip, perform, ok, mouse });
  const mode = (name: string, label: string) =>
    click(
      '[data-mode=' + name + ']',
      '切换到「' + label + '」。',
      undefined,
      () => viewer.kinetic.mode === name
    );
  const work = editor.work;
  const targets = lessonTargets(viewer, () => work.frameShift);
  const { selected, original } = targets;
  const aim = (at: Pos) => targets.at(at)!;
  const simulatedPress = () => {
    const k = viewer.kinetic,
      source = k.simulation?.source,
      press = original([0, 2, 0]);
    const group = source && k.data?.byBlock.get(source);
    return !!press && !!group && k.data?.byBlock.get(press) === group;
  };
  // The rendered result is authoritative. The real search already understands
  // translated names, pinyin, initials, IDs, filters and (in the viewer) coordinates.
  const search = (
    panel: string,
    value: string,
    tip: string,
    result: string,
    pick: string,
    ok: () => boolean
  ) => {
    const selector = panel + ' input[type=search]';
    steps.push({ selector, value, tip, searchResult: result, ok: () => searchReady(selector, result) });
    click(result, pick, undefined, ok);
    if (panel === '#block-palette') observe(heldSlot);
  };
  const equip = () =>
    search(
      '#block-palette',
      '安山机壳',
      '搜索「安山机壳」。也可以用全拼 anshanjike、首字母 asjk 或物品 ID。',
      '[data-block-key="create:andesite_casing"]',
      '点安山机壳放进快捷栏。配方书模式下要先关掉配方书。',
      () => work.held === 'create:andesite_casing'
    );
  const undo = (tip: string) => click('#edit-undo', tip, undefined, () => work.index === 0);
  const dir = '[aria-label=运动方向]',
    order = '[aria-label=工作元件次序]';
  const amount = '.rt-amount',
    rate = '[aria-label=每分钟产量]';
  let resetChallenge: (() => void) | undefined;
  const challenge = (...args: Parameters<typeof objective>) => ({
    steps,
    chapters,
    ...objective(...args),
    resetChallenge,
  });
  const firstActorSelected = () =>
    targets.actors().some((row) => row.label === '1' && row.block === viewer.selectedBlock);
  const assemblyShown = () => !!targets.assembly();
  const numberIs = (s: string, n: number) => Number(field(s)) === n;
  const correctTree = () => shown(recipeTreeTarget(id, true));
  if (
    [
      'signals',
      'trace',
      'dust',
      'interlock',
      'diagnostic',
      'labels',
      'custom',
      'redstone',
      'power',
      'dynamic',
      'efficiency',
      'transport',
    ].includes(id)
  )
    click('#kinetic-toggle', '打开彩虹调试。', undefined, () => viewer.kineticEnabled);
  if (['edit', 'batch', 'project', 'copy', 'spacing', 'walk'].includes(id))
    click(
      '#edit-toggle',
      '点「编辑」。左键拆除，右键放置。进入独立挑战后可以拖动视角。',
      undefined,
      () => work.enabled
    );
  switch (id) {
    case 'signals':
    case 'dust':
    case 'trace':
    case 'interlock':
    case 'diagnostic':
      return { ...circuitPage(id, { viewer, steps, chapter, targets }), steps, chapters, resetChallenge };
    case 'redstone': {
      mode('transport', '物流');
      read('#viewport', '先看断电时的两条路径。箱子前接黄铜漏斗，底下另有原版漏斗。记住朝前的出料线。');
      mark(['前方 · 黄铜漏斗', [1, 1, 1]], ['下方 · 原版漏斗', [1, 0, 0]]);
      chapter('触发信号');
      mode(id, '红石');
      read(
        '#viewport',
        '金色小方块标出信号源。这里有两个，分别是拉杆和测重压力板。拉杆可以通过脚下的石头锁住旁边的黄铜漏斗。'
      );
      mark(['拉杆 · 信号源', 'source', [0, 2, 1]], ['测重压力板 · 信号源', 'source', [3, 1, 0]]);
      click('#signal-source-list summary', '展开「全部信号源」，比较拉杆和测重压力板。', undefined, () =>
        shown('.signal-source-list input')
      );
      mark(['拉杆', [0, 2, 1]], ['测重压力板', [3, 1, 0]]);
      const lever = '.signal-source-list input[aria-label*="0, 2, 1"]',
        plate = '.signal-source-list input[type=range]';
      click(
        lever,
        '打开拉杆。信号穿过石头，黄铜漏斗侧面的红灯亮起，出料暂停。',
        undefined,
        () => !!viewer.kinetic.analysis.signalOverrides.get(aim([0, 2, 1]))?.enabled
      );
      mark(['拉杆下的石头', [0, 1, 1]], ['受控漏斗', [1, 1, 1]]);
      extra('也可以点选拉杆，在信息卡里切换开关。');
      result(['信号强度 {n}', 'gauge', [0, 2, 1]], ['控制方向', 'signalArrow', [1, 1, 1]]);
      set(plate, '7', '把测重压力板调到 7 级。下方的红石灯亮起，旁边的漏斗仍被拉杆锁住。');
      extra('也可以点选测重压力板，在信息卡中调节强度。');
      mark(['压力板', [3, 1, 0]], ['红石灯', [3, 0, 0]]);
      result(['压力板输出 {n}', 'gauge', [3, 1, 0]], ['受控的灯', [3, 0, 0]]);
      chapter('双向追线');
      scene([1, 1, 1], '黄铜漏斗', '点黄铜漏斗。拉杆通过下方石头强充能，石头是中间路径。', undefined, () =>
        shown('[aria-label=追线方向]')
      );
      set('[aria-label=追线方向]', 'in', '选「向上游找来源」，从漏斗找到拉杆。');
      mark(['上游 · 拉杆', 'source', [0, 2, 1]]);
      scene([0, 2, 1], '拉杆', '点拉杆，比较下游控制对象。');
      set('[aria-label=追线方向]', 'out', '选「向下游看控制对象」，看通向漏斗的箭头。');
      result(['通向漏斗的箭头', 'signalArrow', [1, 1, 1]]);
      chapter('通断对比');
      click(
        '#dismiss-selection',
        '关闭信息卡，让两条出料路线都露出来。',
        undefined,
        () => !shown('#selection-card')
      );
      mode('transport', '物流');
      read(
        '#viewport',
        '通电后向前的黄铜漏斗出料线消失，下面那条还在。切换网络会保留模拟输入，问号表示结果待定。'
      );
      mark(['黄铜漏斗已锁定', [1, 1, 1]], ['仍可出料', [1, 0, 0]]);
      mode(id, '红石');
      click(
        '#kinetic-settings button',
        '点「恢复初始状态」清除全部模拟输入。单个开关旁的「恢复自动」只撤回该项。',
        '恢复初始状态',
        () => !viewer.kinetic.analysis.signalOverrides.size
      );
      mode('transport', '物流');
      read('#viewport', '解除锁定后，黄铜漏斗前方的出料线重新出现。');
      mark(['恢复出料', [1, 1, 1]]);
      mode(id, '红石');
      return challenge(
        '让测重压力板输出 11 级，选中它控制的灯。',
        [
          [
            '压力板实际输出 11 级',
            () => viewer.kinetic.signalValues?.outputs.get(original([3, 1, 0])!) === 11,
            '打开压力板并设为 11 级。侧栏和信息卡都能调。',
          ],
          [
            '选中受控的红石灯',
            () => selected([3, 0, 0]) && targets.controls([3, 1, 0], [3, 0, 0]),
            '点压力板正下方的红石灯。',
          ],
        ],
        '核对压力板实际输出和红石灯的位置。'
      );
    }
    case 'repair': {
      const powered = () => targets.driven(original([3, 2, 0]));
      const runningBelt = () => targets.belt(7) && targets.driven(original([0, 0, 0]));
      click('#kinetic-toggle', '点顶部「彩虹调试」，看看传送带和冲压机哪边接了马达。');
      result(['传送带马达', [0, 0, 1]], ['缺动力的冲压机', [3, 2, 0]]);
      scene([3, 2, 0], '冲压机', '点冲压机，只看它所在的动力网。它单独成网，传送带的马达带不动它。');
      mark(['传送带马达', [0, 0, 1]], ['缺动力的冲压机', [3, 2, 0]]);
      click('#kinetic-toggle', '关掉彩虹调试，回到编辑前的视图。');
      chapter('补马达');
      click('#edit-toggle', '进入编辑，接上缺少的动力。', undefined, () => work.enabled);
      search(
        '#block-palette',
        '创造马达',
        '搜索「创造马达」。可以输入名称、拼音、首字母 czmd 或物品 ID。',
        '[data-block-key="create:creative_motor"]',
        '把马达选进快捷栏。',
        () => work.held === 'create:creative_motor'
      );
      scene(
        [3, 2, 0],
        '冲压机轴口',
        '右键冲压机轴口装马达。',
        () => work.placeAt([3, 2, 0], 5),
        () => work.index === 1,
        'right',
        5
      );
      result(['新装的马达', [3, 2, 1]]);
      chapter('试机');
      click('#kinetic-toggle', '再点「彩虹调试」，看看传送带和冲压机是否各有一台马达。', undefined, powered);
      result(['传送带马达', [0, 0, 1]], ['冲压机马达', [3, 2, 1]]);
      read(
        '#viewport',
        '收料时在带尾前方高一格处放箱子，点箱子朝带尾的侧面装安山漏斗。游戏里从进料端投铁锭，检查箱子里有没有铁板。'
      );
      mark(['带尾 · 缺收料装置', [6, 0, 0]]);
      undo('撤销刚装上的马达，观察冲压机再次失去动力。');
      result(['缺动力的冲压机', [3, 2, 0]]);
      return challenge(
        '给冲压机补上创造马达，在动力调试中检查两路传动。',
        [
          [
            '冲压机接入马达并转动',
            powered,
            () =>
              original([3, 2, 0])
                ? '在编辑中选创造马达，右键点冲压机的轴口。'
                : '冲压机已经被拆掉了，先撤销或重试本关。',
          ],
          ['七格传送带完整且有动力', runningBelt, '检查整条传送带和带头的马达。误拆可撤销或重试本关。'],
          ['打开动力调试', () => viewer.kineticEnabled && viewer.kinetic.mode === 'power'],
        ],
        '关调试后右键给冲压机轴口装上创造马达，再打开动力调试。'
      );
    }
    case 'custom':
    case 'power':
      mode('power', '动力');
      chapter('比较转速');
      click(
        '.kinetic-sim-row button',
        '这台冲压机没接马达。点「放置动力源」，准备在空轴口接入测试动力。',
        '放置动力源',
        () => viewer.kineticPlacing
      );
      mark(['冲压机', [0, 2, 0]]);
      scene(
        [0, 2, 1],
        '空轴口',
        '点传动杆外端的空轴口。看动力线能不能连到冲压机。',
        () => viewer.onKineticPlace(aim([0, 2, 1])),
        () => !!viewer.kinetic.simulation,
        undefined,
        5
      );
      result(['传动线', 'shaft']);
      if (id === 'custom') {
        chapter('输入转速');
        const custom = '[aria-label="自定义转速 RPM"]';
        set(custom, '96', '在转速框输入 96，按回车。没有合适的预设时可以自己填写。');
        observe('.kinetic-sim-result');
        set('[aria-label=动力源转向]', '-1', '切到负值。转速大小不变，箭头方向会反过来。');
        mark(['观察转向', 'spin']);
        observe('.kinetic-sim-result');
        read('.kinetic-sim-result', '读出负号和 RPM，再看带动的设备数量。更换轴口时用「更换动力源」。');
        chapter('移除模拟');
        click(
          '.kinetic-sim-row button',
          '点「清除」撤走临时动力。',
          '清除',
          () => !viewer.kinetic.simulation
        );
        read('#viewport', '这条线又没了动力。现在自己找回刚才的轴口。');
        mark(['传动杆', [0, 2, 1]]);
        return challenge(
          '重新接入动力，设成反转 48 RPM。',
          [
            ['接到冲压机这一路', simulatedPress, '点「放置动力源」，再点传动杆末端。'],
            ['反转 48 RPM', () => viewer.kinetic.simulation?.rpm === -48],
          ],
          '输入 48，选负值。'
        );
      }
      click(
        '.kinetic-sim-row button',
        '选 64 RPM。左栏看带动数量，传动杆上方看整网应力需求。',
        '64',
        () => Math.abs(viewer.kinetic.simulation?.rpm ?? 0) === 64
      );
      observe('.kinetic-sim-result');
      result(['整网应力需求', 'stress']);
      click(
        '.kinetic-sim-row button',
        '改到 128 RPM，对比总 SU。固定调速支路可能不随输入同比加速。',
        '128',
        () => Math.abs(viewer.kinetic.simulation?.rpm ?? 0) === 128
      );
      mark(['转向箭头', 'spin']);
      observe('.kinetic-sim-result');
      result(['整网应力需求', 'stress'], ['转向箭头', 'spin']);
      chapter('改变转向');
      set(
        '[aria-label=动力源转向]',
        '-1',
        '选「负值」，观察转向。模拟源不限容量；实际动力容量不足才会过载，红色超速是另一类问题。'
      );
      mark(['转向箭头', 'spin']);
      observe('.kinetic-sim-result');
      read(
        '.kinetic-sim-result',
        '这里列出接入的轴口、设定转速和带动的部件数。转速用 RPM，应力用 SU。接入真实动力时还要核对可供 SU、断开的支路和转向冲突。'
      );
      return challenge(
        '给冲压机接入模拟动力，设为正转 32 RPM。',
        [
          ['动力接在冲压机这一路', simulatedPress, '点「放置动力源」或「更换动力源」，选择冲压机旁的轴口。'],
          ['正转', () => (viewer.kinetic.simulation?.rpm ?? 0) > 0, '把转向改为正值。'],
          ['32 RPM', () => Math.abs(viewer.kinetic.simulation?.rpm ?? 0) === 32, '点 32 或输入转速。'],
        ],
        '正值 +，再点 32。'
      );
    case 'labels':
    case 'dynamic':
      mode('dynamic', '动态结构');
      click(
        'input[aria-label^="模拟组装"]',
        '勾第一列模拟组装。第二列只控制边框，单独隐藏不会拆机。',
        undefined,
        () => !!viewer.kinetic.assembled.size
      );
      mark(['组装器', 'assembler']);
      click('button[title=定位到组装器]', '点组装器名称定位，展开这组机械手的工作列表。', undefined, () =>
        shown('#selection-card')
      );
      if (id === 'labels') {
        chapter('编号开关');
        click(
          'input[aria-label^="显示第"]',
          '勾第二列显示边框，让工作编号出现。',
          undefined,
          () => !!viewer.kinetic.displayed.size
        );
        set(order, 'visit', '选同一刻内的处理顺序。从列表找到编号最小的机械手。');
        result(['最先访问 · {n} 号', 'firstActor']);
        observe('.dynamic-list [data-actor-order="1"]');
        const entry = 'input[aria-label$="的标注"]';
        click(
          entry,
          '关掉第一行的编号。它仍然会工作，只是隐藏了标记。',
          undefined,
          () => viewer.kinetic.hiddenActorLabels.size === 1
        );
        read('#viewport', '比较剩下的两个标记。其他机械手仍沿用原来的编号。');
        mark(['仍是 {n} 号', 'actor', [2, 0, 0]], ['仍是 {n} 号', 'actor', [3, 0, 0]]);
        chapter('恢复显示');
        click(
          entry,
          '再点一次恢复。按住开关拖过其他行，可以批量切换。',
          undefined,
          () => !viewer.kinetic.hiddenActorLabels.size
        );
        return challenge(
          '组装并显示结构，打开工作次序标注，只留第一行机械手的编号。',
          [
            ['组装并显示', assemblyShown, '勾同一行的「模拟组装」和「显示」。'],
            [
              '显示工作次序',
              () => viewer.kinetic.options.actorLabels,
              '打开侧栏上方的「在已组装且已勾选显示的结构上标注工作次序」。',
            ],
            [
              '仅第一行勾选',
              () => {
                const rows = targets.actors();
                return (
                  rows.length === 3 &&
                  rows[0].label === '1' &&
                  rows.every((row, i) => viewer.kinetic.hiddenActorLabels.has(row.block) === (i !== 0))
                );
              },
            ],
          ],
          '选择「同一刻内的处理顺序」，点组装器名称，在工作元件列表只勾第一行。'
        );
      }
      chapter('经过次序');
      set(order, 'motion', '切到「经过次序」。问号表示还缺方向或不能可靠推算。');
      set(dir, 'east', '假设向东平移。最东侧先经过，同行可能并列。');
      click(
        'input[aria-label^="显示第"]',
        '勾第二列「显示」，让边框和机械手编号一起出现。显示编号还需要打开上方的工作次序标注。',
        undefined,
        () => !!viewer.kinetic.displayed.size
      );
      result(['最先经过 · {n} 号', 'firstActor']);
      read('#viewport', '看机械手前方的编号。假设整排向东平移，东端的 1 号最先经过目标。');
      mark(['最先经过 · {n} 号', 'firstActor']);
      chapter('同刻访问');
      set(
        order,
        'visit',
        '切到「同一刻内的处理顺序」。编号含省略的工作元件，所以会跳号。看列表标的保存或推算来源。'
      );
      result(['最先访问 · {n} 号', 'firstActor']);
      observe('.dynamic-list [data-actor-order="1"]');
      read(
        '#viewport',
        '现在 1 号换到了另一端。这个编号表示同一刻内的访问顺序，和刚才哪只机械手先经过是两件事。'
      );
      mark(['最先访问 · {n} 号', 'firstActor']);
      observe('.dynamic-list [data-actor-order="1"]');
      chapter('共享库存');
      mode('transport', '物流');
      click(
        '.shared-inventory summary',
        '展开共享库存。结构内的箱子可以供机械手使用，移动式存储接口是交接点。',
        undefined,
        () => shown('.shared-inventory[open] button')
      );
      mark(['共享箱子', [1, 1, 0]], ['移动式存储接口', [2, 1, 0]]);
      mode(id, '动态结构');
      return challenge(
        '组装并显示结构，设为向东移动，选中最先经过的机械手。',
        [
          ['组装并显示', assemblyShown, '勾同一行的「模拟组装」和「显示」。'],
          ['经过次序', () => !viewer.kinetic.actorVisitOrder],
          [
            '向东移动',
            () => {
              const s = targets.assembly();
              return !!s && viewer.kinetic.actorMotion.get(s) === 'east';
            },
          ],
          ['选中最先经过的机械手', firstActorSelected],
        ],
        '若方向没有出现，先点组装器名称。详情挡住时拖动标题。',
        {
          goal: '再切回同一刻内的处理顺序，选中最先访问的机械手。',
          criteria: [
            ['同刻处理', () => viewer.kinetic.actorVisitOrder],
            ['选中 1 号机械手', firstActorSelected],
          ],
          hint: '按列表最小编号找机械手。',
        }
      );
    case 'transport':
      mode(id, '物流');
      click('.transport-layer button', '选「物品」，单独看物品路线。', '物品', () =>
        active('.transport-layer button:nth-child(2)')
      );
      read('#viewport', '实线箭头从上箱经溜槽指向中间箱。投掷器前的短虚线表示物品可能被抛出。');
      mark(['物品方向', 'itemArrow', [0, 3, 0]], ['抛出虚线', 'itemExit', [2, 3, 0]]);
      chapter('查看分支');
      scene(
        [0, 3, 0],
        '上段溜槽',
        '点上段溜槽。中间箱有两个出口，单线路在这里停下。如果容器只有一个去向，仍会追下去。',
        undefined,
        () => viewer.kinetic.transportVisible === 2
      );
      click(
        '#kinetic-settings input[aria-label="显示关联的完整线路"]',
        '勾选「显示关联的完整线路」，比较通向下箱和前方漏斗的两个分支。',
        undefined,
        () => viewer.kinetic.options.fullTransport && viewer.kinetic.transportVisible > 2
      );
      result(['下箱', [0, 0, 0]], ['前方漏斗', [0, 2, 1]]);
      read(
        '#viewport',
        '完整线路里，一路继续落到下箱，另一路从前方漏斗排出。漏斗嘴下方的短虚线表示物品会向下掉落。'
      );
      mark(['通向下箱', 'itemArrow', [0, 1, 0]], ['掉落虚线', 'itemExit', [0, 2, 1]]);
      chapter('切换管路');
      click('#kinetic-legend button', '点「查看全部物流网络」取消单线选择。', '查看全部物流网络');
      click('.transport-layer button', '切到「流体」，只查看管道和泵。', '流体', () =>
        active('.transport-layer button:nth-child(4)')
      );
      read('#viewport', '蓝青色珠串表示管路。中间的菱形是动力泵，沿着珠串找到两边的管道。');
      mark(['动力泵', 'pump'], ['管路珠点', 'bead', [2, 1, 0]]);
      read('#viewport', '尖角表示推算的流向，管道尽头的虚线表示敞口。');
      mark(['敞口虚线', 'pipeExit', [4, 1, 0]], ['流向尖角', 'pipeArrow']);
      return challenge(
        '只看物品，展开完整线路，沿中间箱向下的分支选中最底下的箱子。',
        [
          [
            '只看物品',
            () =>
              viewer.kineticEnabled &&
              viewer.kinetic.mode === 'transport' &&
              viewer.kinetic.transportLayer === 'items',
          ],
          [
            '显示两条出料分支',
            () => viewer.kinetic.options.fullTransport && viewer.kinetic.transportVisible > 2,
            '点上段溜槽，在左侧勾「显示关联的完整线路」，比较中间箱向下和向前的分支。',
          ],
          ['选中最下方的箱子', () => selected([0, 0, 0])],
        ],
        '在物流里选「物品」，沿中间箱下方的溜槽找到底部箱子。'
      );
    case 'efficiency': {
      mode(id, '效率');
      click('.speed-source button', '选择按固定转速，先用相同转速比较这两台冲压机。', '按固定转速');
      set('#kinetic-settings input[type=number]', '128', '假设转速改成 128，按回车确认。');
      extra('点选机器会跳到它所在的标注页。');
      click(
        '.speed-source button',
        '切到按动力网实际转速。两台马达各设为 64。断开的设备会显示未知，停转与未知含义不同。',
        '按动力网实际转速'
      );
      mark(['创造马达', [0, 2, 1]], ['创造马达', [1, 2, 1]]);
      chapter('拆开设备');
      scene(
        [0, 2, 0],
        '冲压机',
        '点一台冲压机。镜头中的引线对应机器，点选会自动翻到对应页。',
        undefined,
        () => shown('#selection-efficiency')
      );
      mark(['效率标注', 'rate']);
      click('#selection-efficiency .rate-split', '点拆开这一组，比较单台和整组估算。');
      mark(['成组效率', 'rate']);
      result(['单台效率', 'rate']);
      chapter('选择配方');
      click('#selection-efficiency .efficiency-recipe-buttons button', '点选配方，按实际做法重算。');
      set('[aria-label=筛选配方]', '铁板', '搜铁板，检查输入是否为铁锭。');
      click('.rb-pick .rb-use', '选用铁板冲压配方。');
      after('#selection-efficiency .efficiency-recipe-head', '配方已切换为铁板冲压。看下方的单机产量。');
      chapter('估算台数');
      set('[aria-label=效率显示单位]', 'minute', '把显示单位改成「每分」。看刚选的铁板配方每分钟能做几件。');
      result(['每分钟产量', 'rate']);
      read(
        '#selection-efficiency .efficiency-rate',
        '满供时，目标每分钟 120 件除以单台每分钟件数，向上取整就是台数。断料和停机会减产。多工序请用「生产规划」。'
      );
      click(
        '#selection-efficiency .efficiency-recipe-buttons button',
        '点「改回默认」，清除示例配方。',
        '改回默认'
      );
      after(
        '#selection-efficiency .efficiency-recipe-head',
        '配方已变为「未指定」。点「选配方」可以重新选择。'
      );
      set('[aria-label=效率显示单位]', 'second', '把单位切回每秒。做题时记得换算到每分钟。');
      let answer = NaN;
      const speed = viewer.kinetic;
      // Match the same expanded item tags as the recipe picker (including
      // c:ingots/iron and forge:ingots/iron). Keep the selected recipe identity.
      let recipes: Map<RecipeEntry, number> | undefined;
      const ironRecipes = () => {
        if (recipes) return recipes;
        recipes = new Map();
        for (const entry of resources?.recipeBook().uses('minecraft:iron_ingot') ?? []) {
          if (entry.type !== 'create:pressing') continue;
          const sheets = expectedOutputs(entry)
            .filter((o) => o.stack.id === 'create:iron_sheet')
            .reduce((sum, o) => sum + o.perRun, 0);
          if (sheets > 0) recipes.set(entry, sheets);
        }
        return recipes;
      };
      const pressConfigured = () => {
        for (const x of [0, 1]) {
          const block = original([x, 2, 0]);
          if (!block) continue;
          const recipe = speed.efficiency.picks?.get(block);
          if (recipe && ironRecipes().has(recipe)) return true;
        }
        return false;
      };
      // The numerical answer belongs to the stated target. It is independent of
      // the route used to calculate it and of the speed currently being edited.
      const needs = new Map<RecipeEntry, number>();
      const correctNumber = () => {
        if (!Number.isInteger(answer) || answer < 1) return false;
        const recipes = ironRecipes();
        const picks = [...(speed.efficiency.picks?.values() ?? [])].filter((entry) => recipes.has(entry));
        return (picks.length ? picks : [...recipes.keys()]).some((recipe) => {
          if (!needs.has(recipe)) {
            const rate = runsPerMachine(recipe, 96, speed.efficiency.version);
            if (!('perSecond' in rate)) return false;
            needs.set(recipe, machineCounts(120 / (rate.perSecond * 60 * recipes.get(recipe)!)).whole);
          }
          return answer === needs.get(recipe);
        });
      };
      resetChallenge = () => {
        answer = NaN;
      };
      return {
        ...challenge(
          '在「彩虹调试 → 效率」核对一台冲压机。固定 96 RPM，用铁锭压铁板。每分 120 件，在下方填入最低台数。',
          [
            [
              '图中设备固定 96 RPM',
              () => !speed.efficiencyUsesNetwork && speed.efficiency.rpm === 96,
              () =>
                shown('.rt-close')
                  ? '配方树可以算台数。关掉配方树，在「彩虹调试 → 效率」核对图里的冲压机。'
                  : '打开「彩虹调试 → 效率」，选「按固定转速」，输入 96 并按回车。',
            ],
            [
              '给冲压机选铁锭压铁板',
              pressConfigured,
              '点图里的冲压机，在信息卡选配方，搜铁板并选用铁锭冲压。',
            ],
            [
              '效率显示单位为每分',
              () => speed.efficiency.unit === 'minute',
              '把「效率」侧栏的显示单位切到每分。',
            ],
            ['最低台数', correctNumber, '120 除以单台每分钟的铁板件数，小数向上取整。'],
          ],
          '按单台产量计算，别把两台的合计当成单台。'
        ),
        question: {
          label: '最低台数',
          set: (n: number) => {
            answer = n;
          },
        },
      };
    }
    case 'view': {
      const axis = (n: number, tip: string) =>
        click('.axis-row input[value="' + n + '"]', tip, undefined, () => viewer.slice.axis === n);
      set('#slice-mode', 'single', '保持 Y 轴，点「完整结构」，选「只看指定层」查看第 2 层的冲压机。');
      extra('层号从 0 起。Y 向上，X 向东，Z 向南。');
      result(['第 2 层 · 冲压机', [2, 2, 0]]);
      axis(0, '点 X，竖着切一片。最东侧是 X = 3，这里只有一排石头。');
      axis(2, '点 Z，换个方向竖切。现在只留最南侧的石头，和刚才那排垂直。');
      axis(1, '点 Y，回到水平分层。冲压机在第 2 层，传动杆在它下面一层。');
      result(['第 2 层 · 冲压机', [2, 2, 0]]);
      set('#layer', '1', '把「当前层」拖到 1，或点一次减号。现在能看到传动杆和安山机壳。');
      extra('想保留切面一侧的结构，可以在下拉框里选「当前层及下方」或「当前层及上方」。');
      result(['传动杆', [0, 1, 0]], ['安山机壳', [1, 1, 0]]);
      click(
        '#ghost-layers',
        '打开「半透明」，让上下两层淡淡地显现，方便对照冲压机和传动杆的位置。',
        undefined,
        () => viewer.ghostLayers
      );
      result(['上层参照', [2, 2, 0]]);
      chapter('查找定位');
      search(
        '#block-browser',
        '传动杆',
        '搜「传动杆」。也可用拼音、首字母 cdg、ID 或坐标 0,1,0。',
        '.block-results button[title="create:shaft"]',
        '点传动杆的搜索结果，镜头会移到它面前并打开信息卡。',
        () => selected([0, 1, 0])
      );
      set('#slice-mode', 'all', '在剖切下拉框选「完整结构」，让所有层恢复正常显示。');
      steps.at(-1)!.alternative = { selector: '#peek-slice', words: '显示全部' };
      extra('也可以点传动杆信息卡里的「显示全部」。');
      chapter('隐藏还原');
      click(
        '#selected-actions',
        '点传动杆信息卡右上角的半虚线方块图标，打开「显示与隐藏」菜单。',
        undefined,
        () => shown('.block-menu')
      );
      steps.at(-1)!.alternative = { contextAt: [0, 1, 0] };
      extra('也可以直接右键单击传动杆。');
      mark(['传动杆', [0, 1, 0]]);
      click(
        '.block-menu button',
        '点「隐藏这个方块」，只隐藏这根传动杆。顶部会出现「已隐藏 1」。',
        '隐藏这个方块',
        () => viewer.visibility.hidden.size === 1
      );
      extra('「隐藏同类型」按方块种类隐藏。「隐藏整层」和「隐藏一列」还要选 X、Y 或 Z。');
      click(
        '#hidden-blocks',
        '点顶部「已隐藏 1」打开恢复菜单。切回「完整结构」只会取消剖切。',
        undefined,
        () => shown('.block-menu')
      );
      click(
        '.block-menu button',
        '点「恢复全部显示」，找回传动杆。只想恢复一格时，展开「恢复某个方块」按名称或坐标查找。',
        '恢复全部显示（1 个）',
        () => viewer.visibility.hidden.size === 0
      );
      return challenge(
        '恢复被隐藏的石头。只看最底层，关闭半透明，选中 (2, 0, 1) 的石头。',
        [
          [
            '沿 Y 轴只看最底层',
            () =>
              viewer.slice.axis === 1 &&
              viewer.slice.layer === work.frameShift[1] &&
              isolatesLayer(viewer.slice.mode, viewer.slice.layer, (viewer.blueprint?.size[1] ?? 0) - 1),
            '选 Y，把当前层调到 0。「只看指定层」和「当前层及下方」都可以。',
          ],
          ['关闭半透明', () => !viewer.ghostLayers, '关掉「半透明」，让上方机器完全消失。'],
          [
            '恢复地板的 12 格石头',
            () =>
              Array.from({ length: 12 }, (_, i) => original([i % 4, 0, Math.floor(i / 4)])).every(
                (b) => !!b && !viewer.visibility.hidden.has(b)
              ),
            '点「已隐藏」→「恢复全部显示」。如果拆过地板，请先撤销。',
          ],
          ['选中石头 (2, 0, 1)', () => selected([2, 0, 1])],
        ],
        '在「查找与数量」输入 2,0,1，点搜索结果定位石头。也可以直接点中这格。'
      );
    }
    case 'edit':
      equip();
      chapter('放置转向');
      scene(
        [2, 0, 1],
        '地板顶面',
        '右键点地板放一格安山机壳。',
        () => work.placeAt([2, 0, 1], 3),
        () => work.index === 1,
        'right',
        3
      );
      scene(
        [0, 1, 0],
        '传动杆',
        '对准传动杆按 ' + keyLabel('turn') + ' 转向一次。反向用 ' + keyLabel('reverse') + '。',
        () => work.rotate(aim([0, 1, 0]), false),
        () => work.index === 2,
        'turn'
      );
      result(['已转向', [0, 1, 0]]);
      chapter('吸取替换');
      scene(
        [0, 1, 0],
        '传动杆',
        '中键点传动杆。看左侧快捷栏，选中格会从安山机壳换成传动杆。',
        () => work.sample(aim([0, 1, 0])),
        () => work.held === 'create:shaft',
        'middle'
      );
      observe(heldSlot);
      scene(
        [2, 1, 1],
        '安山机壳',
        '按 Shift 点右键，用传动杆替换新放的机壳。',
        () => work.placeAt([2, 1, 1], 5, true),
        () => work.index === 3,
        'replace'
      );
      result(['替换后的传动杆', [2, 1, 1]]);
      chapter('撤销重做');
      click('#edit-undo', '撤销替换，核对机壳是否恢复。', undefined, () => work.index === 2);
      result(['恢复的机壳', [2, 1, 1]]);
      click('#edit-redo', '重做一次，机壳又变回传动杆。', undefined, () => work.index === 3);
      result(['重做后的传动杆', [2, 1, 1]]);
      return challenge(
        '回到只放过一格机壳的时刻。',
        [
          [
            '目标格恢复为安山机壳',
            () => viewer.blueprint?.palette[aim([2, 1, 1])?.state]?.name === 'create:andesite_casing',
            () =>
              work.index === 0
                ? '回退过头了。重做一次，恢复第一步放下的机壳。'
                : '撤销刚才的替换，或在「更多工具 → 操作历史」回到放置机壳那一步。',
          ],
          ['地板、原传动杆和原机壳保持原样', () => builtAs(viewer.blueprint, 'preserved', work.frameShift)],
        ],
        '原传动杆应沿 Z 轴。撤销转向，或在操作历史中回到第一次放置机壳。'
      );
    case 'project':
      equip();
      scene(
        [2, 0, 1],
        '地板顶面',
        '先在地板上放一块机壳，产生一条操作记录。',
        () => work.placeAt([2, 0, 1], 3),
        () => work.index === 1,
        'right',
        3
      );
      result(['刚放的机壳', [2, 1, 1]]);
      chapter('回看历史');
      click('#edit-more', '展开更多工具。', undefined, () => shown('#edit-history'));
      click(
        '#edit-history',
        '打开操作历史。选先前一步可回到那一刻，回退后再编辑会产生新的历史。',
        undefined,
        () => shown('dialog[open]')
      );
      read(
        'dialog[open] .edit-timeline [aria-current=true]',
        '高亮行是当前进度。点更早的一行可以回退，回退后再修改会清除之后的记录。正式工作台的暂存记录可从「本机草稿」恢复。'
      );
      chapter('暂存导出');
      click('dialog[open] > button:last-child', '关闭历史面板。');
      after('#edit-download', '历史面板已关闭。回到上方的编辑工具栏，可以导出当前版本。');
      read(
        '#edit-download',
        '要带到别处，请导出 NBT。放入同版本实例 schematics 文件夹，用蓝图桌写入空白蓝图，先在创造模式试机。'
      );
      return challenge(
        '把练习恢复到未放机壳的状态。',
        () => builtAs(viewer.blueprint, 'original', work.frameShift),
        '撤销刚才的放置。'
      );
    case 'walk': {
      equip();
      const frame = (walk: WalkFrame, walkResult?: WalkFrame) =>
        Object.assign(steps.at(-1)!, { walk, walkResult });
      const progress = () => walkFloorProgress(viewer.blueprint, work.frameShift, work.appliedSteps);
      chapter('第一人称');
      read(
        '#walk-mode',
        '点「漫游」，左键点绿框地面落脚。用 WASD 移动，双击空格飞行，按 ' +
          keyLabel('walkHelp') +
          ' 收起或展开右侧提示。'
      );
      mark(['可选的落脚点', [6, 0, 9], [0, 0.5, 0]]);
      read(
        '#viewport',
        '准星在画面中央。按 ' +
          keyLabel('library') +
          ' 选材，再按一次返回。滚轮切换快捷格，按 ' +
          keyLabel('turn') +
          ' 转动手中方块。'
      );
      frame('hand');
      observe(heldSlot);
      scene(
        [9, 0, 5],
        '准星下的石头顶面',
        '右键点准星下的石头顶面，放一块安山机壳。放错时可以左键拆除。',
        () => work.placeAt([9, 0, 5], 3),
        () => work.index === 1,
        'right',
        3
      );
      frame('hand');
      result(['放好的一格', [9, 1, 5]]);
      chapter('两点框选');
      read(
        '#viewport',
        '按 ' + keyLabel('box') + ' 拿出「' + batchToolName + '」。下方会显示手中材料和选点进度。'
      );
      frame('start');
      observe('.walk-quill');
      scene(
        [4, 0, 5],
        '起点的石头顶面',
        '右键点第一块石头的顶面。选区起点在它上方一格。',
        () => editor.quill.corners(batchStart),
        () => editor.quill.stage() === 'corner',
        'right',
        3
      );
      frame('start', 'first');
      scene(
        [7, 0, 3],
        '对角的石头顶面',
        '转向对角，再右键点石头顶面。框住的区域会变成 4 × 1 × 3。',
        () => editor.quill.corners(batchStart, batchEnd),
        () => editor.quill.adjusting,
        'right',
        3
      );
      frame('end', 'area');
      chapter('批量放置');
      scene(
        [6, 1, 5],
        '选区正面',
        '现在有 12 格。对准面滚动可调大小，按住 Shift 锁面。再点右键打开「批量修改」。',
        editor.reviewRegion,
        () => shown('.edit-dialog[open] [aria-label=批量操作]'),
        'right',
        5
      );
      frame('area', 'confirm');
      observe('.walk-quill');
      click(
        '.edit-dialog[open] .edit-confirm .primary',
        '「只填空气」会保留已有方块。核对实际修改 12 格，点「确认修改」。',
        undefined,
        () => work.index === 2
      );
      frame('confirm', 'done');
      observe('.edit-dialog[open] [aria-label=批量操作]');
      read(
        '#viewport',
        '整片地板一次铺好，按 ' +
          keyLabel('undo') +
          ' 可以整批撤销。按 ' +
          keyLabel('box') +
          ' 收起框选，Esc 退出漫游。'
      );
      frame('done');
      mark(['一次铺好 12 格', [6, 1, 4], [0, 0.5, 0]]);
      return challenge(
        '进入编辑并选材。在漫游中往石头地板上单独放一格，再框选另一片，批量铺至少两格。按 Esc 退出。',
        [
          [
            '单独放一格',
            () => progress().single,
            '选安山机壳，点「漫游」后左键落脚。对准石头顶面点右键放一格。',
          ],
          [
            '一次框选铺至少两格',
            () => progress().batch,
            '在漫游中按 ' + keyLabel('box') + '，右键点两处石头顶面，再右键，确认「只填空气」。',
          ],
          [
            '完成搭建并退出漫游',
            () =>
              document.querySelector('#walk-mode')?.getAttribute('aria-pressed') === 'false' &&
              progress().single &&
              progress().batch,
            '按 Esc 退出漫游。',
          ],
        ],
        '选好材料再进入漫游，在石头地板上分别试试单格和批量放置。'
      );
    }
    case 'spacing': {
      click('.edit-open', '点「选区」打开工具，按钮会变成「方块列表」。这次只复制上方的冲压机和马达。');
      click('.edit-card button', '框选整机，看边框里有多少空气。', '框选整机');
      set('[aria-label=起点Y]', '2', '起点 Y 改成 2，让下沿刚好贴着冲压机底面。');
      set('[aria-label=尺寸Y]', '1', '尺寸 Y 改成 1。顶层只有两格机器，选区却有 6 × 1 × 2 格。');
      result(['顶层有多余的空气', () => editor.regionRim]);
      chapter('裁掉空格');
      set(
        '[aria-label=尺寸X]',
        '1',
        '尺寸 X 从 6 缩到 1，让边框紧贴机器。沿 X 堆叠时，每份占的宽度也从 6 格变成 1 格。'
      );
      result(['只留 1 × 1 × 2 格', () => editor.regionRim]);
      click('.edit-card button', '复制紧贴机器的这一小块。', '复制');
      click('.edit-card button', '打开粘贴，观察蓝框。', '粘贴…');
      chapter('沿带加装');
      set('[aria-label=粘贴位置]', '1', '选「从选区向东 +X」，从机器旁边开始。贴整机外侧会从带尾以外开始。');
      set('[aria-label=堆叠次数]', '2', '份数填 2，保留间隔 0。看两套新机器如何紧挨着排在传送带上。');
      result(['两份的范围', () => editor.regionRim]);
      click('dialog[open] .primary', '确认粘贴，核对三台冲压机是否相邻。', undefined, () => work.index === 1);
      result(['原机', [0, 2, 0]], ['新增两台中的最后一台', [2, 2, 0]]);
      undo('撤销刚才的粘贴。新增两组一起消失，原有冲压机和传送带保留。');
      const is = (x: number, y: number, z: number, id: string) =>
        viewer.blueprint?.palette[aim([x, y, z])?.state]?.name === 'create:' + id;
      return challenge(
        '只复制上层冲压机与马达，向东连排三份，原带上共四台。',
        [
          [
            '四组冲压机和马达相邻',
            () =>
              [0, 1, 2, 3].every(
                (x) =>
                  is(x, 2, 0, 'mechanical_press') &&
                  is(x, 2, 1, 'creative_motor') &&
                  viewer.blueprint?.palette[aim([x, 2, 1])?.state]?.properties.facing === 'north' &&
                  targets.driven(aim([x, 2, 0]))
              ),
          ],
          ['保留六格带，没有多余方块', () => viewer.blueprint?.blocks.length === 14 && targets.belt(6)],
        ],
        '编辑中框选整机，起点 Y=2，尺寸 1×1×2。复制后从选区向东 +X 粘贴 3 份，间隔 0。'
      );
    }
    case 'batch':
    case 'copy':
      if (id === 'batch') equip();
      click(
        '.edit-open',
        '点「选区」，按钮变成「方块列表」就打开了。按 ' +
          keyLabel('box') +
          ' 可选两个对角，滚轮调面，Shift 锁面。',
        undefined,
        () => shown('.edit-card')
      );
      click(
        '.edit-card button',
        id === 'batch'
          ? '点「框选整机」，把 12 格石头地板都框进来。指定替换只列出框内已有的方块。'
          : '先框选整机，核对边框。',
        '框选整机',
        () => shown('.edit-save')
      );
      result(['整机选区边框', () => editor.regionRim]);
      if (id === 'batch') {
        chapter('指定替换');
        click('.edit-apply', '打开批量修改。「只填空气」会保留现有机器，这次只换一种方块。', undefined, () =>
          shown('[aria-label=批量操作]')
        );
        set(
          '[aria-label=批量操作]',
          'replace',
          '选「指定替换」。列表里只会出现选区内已有的方块，空气会保留。'
        );
        set('[aria-label=被替换方块]', 'minecraft:stone', '选石头作为被替换方块。检查应只涉及 12 格。');
        click(
          'dialog[open] .primary',
          '确认替换。检查地板变成机壳，传动杆还在。',
          undefined,
          () => work.index === 1
        );
        result(['安山机壳地板', [2, 0, 1]], ['保留的传动杆', [0, 1, 0]]);
      } else {
        chapter('选取单片');
        click('.edit-card button', '点框选单片。复制局部时先定切片方向和厚度。', '框选单片…');
        set('[aria-label=切片方向]', '0', '沿 X 切片。用设备坐标的第一项找起点，本例从 0 开始，厚度 1。');
        click('dialog[open] .primary', '确认这一片，观察边框。');
        result(['切片边框', () => editor.regionRim]);
        chapter('复制粘贴');
        click('.edit-card button', '点「复制」，把选中的薄片放进剪贴板。', '复制');
        click('.edit-card button', '点粘贴，先看落点预览。', '粘贴…');
        set(
          '[aria-label=粘贴位置]',
          '7',
          '在「粘贴位置」选「贴整机外侧 · 东 +X」。跨片的传送带要连两端一起选。'
        );
        result(['粘贴范围', () => editor.regionRim]);
        chapter('镜像堆叠');
        set('[aria-label=旋转]', '1', '旋转 90°，注意长宽互换。');
        mark(['粘贴范围', () => editor.regionRim]);
        set('[aria-label=镜像]', '1', '选 X 轴镜像。观察蓝框里的预览，贴好后用传动杆核对左右。');
        mark(['镜像后的范围', () => editor.regionRim]);
        set('[aria-label=堆叠次数]', '2', '把份数调成 2。若预览冲突，先检查方向和间隔。');
        result(['两份合计的范围', () => editor.regionRim]);
        click('dialog[open] .primary', '确认粘贴，两片共占一条历史。', undefined, () => work.index === 1);
      }
      undo(id === 'copy' ? '撤销粘贴，新增的两片一同消失。' : '撤销批量替换，确认地板恢复为石头。');
      if (id === 'copy')
        return challenge(
          '复制 X=0、厚度 1 的单片，在整机上方 +Y 贴三份，保持原方向。',
          [
            ['一次粘贴三份', () => work.index === 1 && viewer.blueprint?.blocks.length === 26],
            ['沿 +Y 贴在整机上方，保持原方向', () => builtAs(viewer.blueprint, 'copy', work.frameShift)],
          ],
          '编辑中框选 X 方向第 0 片，复制。按 ' +
            keyLabel('paste') +
            '，选贴整机外侧 · 上 +Y，原方向，份数 3，间隔 0。',
          {
            goal: '现在一次撤销全部三份。',
            criteria: [
              [
                '撤销后三份消失，原件完整',
                () => work.index === 0 && builtAs(viewer.blueprint, 'original', work.frameShift),
              ],
            ],
            hint: '点撤销，或按 ' + keyLabel('undo') + '。',
          }
        );
      return challenge(
        '用一次批量操作把 12 格石头地板换成安山机壳，保留上面的传动杆和机壳。',
        [
          ['一次完成替换', () => work.index === 1],
          ['地板已换，原有机器完整', () => builtAs(viewer.blueprint, 'batch', work.frameShift)],
        ],
        '选安山机壳，打开「选区」，点「框选整机」。在「批量修改…」中指定替换石头，核对实际修改 12 格。'
      );
    case 'links':
      click(
        '#network-toggle',
        '点「链接」，右侧已选「仓储网络」。看两台打包机上的仓储链接站，同色轮廓表示它们在同一个网络里。',
        undefined,
        () => document.querySelector('#network-toggle')?.getAttribute('aria-pressed') === 'true'
      );
      read(
        '#network-legend',
        '看左下角的「仓储网络 1 · 2 方块」。1 是网络编号，2 是成员数。这里的两个成员是仓储链接站。'
      );
      mark(['仓储链接站', stockLinkSites[0]], ['同一仓储网络', stockLinkSites[1]]);
      extra('查看自己的蓝图时，点仓储链接站可单看它所在的网络。点空白处恢复显示其他网络。');
      set('#link-mode', 'machine', '把「仓储网络」切换到「机器目标」，查看动力臂与置物台之间的连线。');
      result(['取料置物台', [0, 0, 0]], ['放料置物台', [2, 0, 0]]);
      chapter('核对目标');
      scene([1, 0, 0], '动力臂', '点中间动力臂，核对两侧置物台。沿着连线看它从哪里取料、往哪里放。');
      observe('#selection-links');
      read(
        '#selection-links',
        '看信息卡的「连接信息」。蓝色的「取物点 → 动力臂」表示取料，橙色的「动力臂 → 投放点」表示放料。'
      );
      mark(['取料置物台', [0, 0, 0]], ['放料置物台', [2, 0, 0]]);
      return challenge(
        '打开机器目标，选中动力臂，找出它把物品放到哪里。',
        [
          ['机器目标', () => viewer.connectionsMode === 'machine'],
          ['选中动力臂', () => selected([1, 0, 0])],
        ],
        '打开链接，类型选机器目标，再点两座置物台之间的动力臂。',
        {
          goal: '选中负责接收物品的置物台。',
          criteria: [['放料置物台', () => selected([2, 0, 0]) && targets.feeds([1, 0, 0], [2, 0, 0])]],
          hint: '在动力臂的「连接信息」里，点橙色「动力臂 → 投放点」下的坐标即可选中。',
        }
      );
    case 'recipe':
    case 'rate': {
      click('[data-tab=blocks]', '打开方块库。', undefined, () => shown('#library-recipes'));
      after('#library-recipes', '方块库已打开。顶部开关可以切换到配方书。');
      click(
        '#library-recipes',
        '开启配方书模式。配方来自当前资源，缺配方时需要补充对应版本的数据。',
        undefined,
        () => shown('#recipe-book')
      );
      const item = id === 'recipe' ? '拉杆' : '铁板';
      search(
        '#recipe-book',
        item,
        '搜索「' + item + '」。支持拼音、首字母 ' + (id === 'recipe' ? 'lg' : 'tb') + ' 和物品 ID。',
        recipeTarget(id),
        '点「' + item + '」右侧的「配方」，看做法。注意区分模组。',
        () => shown(recipeTreeTarget(id))
      );
      const method = id === 'recipe' ? '用木棍合成拉杆' : '用冲压机制作铁板';
      after(recipeTreeTarget(id), '找到「' + method + '」这张卡。');
      steps[steps.length - 1].failure = '配方书里没找到「' + method + '」的做法。换回内置资源后再试本课。';
      extra('选中蓝图里的方块，也可以点信息卡上的书本查看配方。');
      click(
        recipeTreeTarget(id),
        '找到「' + method + '」的做法，点这张卡上的「配方树」。只有一种做法时，按钮在物品名旁。',
        undefined,
        correctTree
      );
      if (id === 'recipe') {
        chapter('备料数量');
        set(amount, '6', '把一次目标改成 6。整次按实际批次向上取整，剩余是多做出来的部分。');
        click('.rt-head button', '切到列表，查看每一步的材料。', '列表');
        chapter('更换做法');
        click(
          '.rt-main .rt-pick,.rt-main .rt-node .rt-node .rt-machine',
          '点木棍旁的选择做法。比较备木料自己做和直接用库存。'
        );
        click(
          '.rt-chooser button',
          '点直接提供，停止往下展开这一项。连续加工步骤也能折叠并命名为工序包。',
          '直接提供'
        );
        click('.rt-main .rt-pick', '再点木棍旁的「直接提供」，试着换成自己制作。', '直接提供');
        click('.rt-chooser .rb-use.primary', '点「用这个」。看右侧的「需要提供」，木棍换成了制作它的原料。');
        result(['木棍的原料', 'materials']);
        read(
          handleMaterial,
          '在「需要提供」中核对材料。直接提供木棍时要备木棍，自己做时要备所选做法的原料。'
        );
        mark(['木棍的原料', 'materials']);
        chapter('工序包');
        click('.rt-main .rt-refold', '点顶行「折叠」，把这段工序收起来。', '折叠');
        click('.rt-main .rt-fold-tag', '点折叠标记查看里面的步骤。');
        set('.rt-pack-name', '拉杆备料', '把工序包命名为「拉杆备料」。示例中保存的包仅在本课可用。');
        click(
          '.rt-chooser button',
          '点「存为工序包」。平时可在相同产物的做法中套用它。',
          '存为工序包',
          () => !!document.querySelector('.rt-main .rt-fold-tag')?.textContent?.includes('拉杆备料')
        );
        click('.rt-ch-close', '关掉做法选择面板，回到数量和原料汇总。');
        return challenge(
          '打开拉杆配方树，一次做 12 个，木棍由库存直接提供。',
          [
            [method, correctTree],
            ['一次 12 个', () => numberIs(amount, 12)],
            [
              '直接提供木棍',
              () =>
                !!visibleControl('.rt-sum-row[data-input-kind=provided][data-input-key="minecraft:stick"]'),
            ],
          ],
          '在方块库开启配方书模式，搜索拉杆。打开配方树，设置顶部数量，切换到列表，点木棍的做法选直接提供。'
        );
      }
      chapter('设定产量');
      set(rate, '120', '找到材料汇总下的机器数量，输入每分钟 120 个铁板。它与树顶一次做几个无关。');
      observe('.rt-rate-list');
      set('[aria-label=转速]', '64', '统一按 64 RPM，查看冲压机需求，凑整后的数量与图内已有设备对比。');
      observe('.rt-rate-list');
      chapter('设备缺口');
      read(
        '.rt-rate-list',
        '需要几台取决于每分钟工序次数和单机速度。未展开的工序不计入，供料、红石停顿和堵塞都可能降低产量。'
      );
      mark(['蓝图已有和还缺的台数', 'need']);
      const answers = [NaN, NaN];
      const pressCount = (key: 'required' | 'missing') =>
        Number(visibleControl('.rt-rate-row[data-machine="create:mechanical_press"]')?.dataset[key]);
      resetChallenge = () => answers.fill(NaN);
      return {
        ...challenge(
          '规划每分钟 240 个铁板，转速 64 RPM。在下方填入冲压机总台数和缺口。',
          [
            [method, correctTree, '从方块库打开配方书，搜索铁板，选用冲压做法打开配方树。'],
            ['每分钟 240 个', () => numberIs(rate, 240)],
            ['64 RPM', () => numberIs('[aria-label=转速]', 64)],
            [
              '总台数正确',
              () => answers[0] === pressCount('required'),
              '看「机器数量」里动力冲压机旁的「至少」台数。',
            ],
            ['缺口正确', () => answers[1] === pressCount('missing'), '总台数减去已安装台数，够用时填 0。'],
          ],
          '在机器数量中更改每分钟产量和转速。'
        ),
        questions: ['需要台数', '还缺台数'].map((label, i) => ({
          label,
          set: (n: number) => {
            answers[i] = n;
          },
        })),
      };
    }
  }
}
