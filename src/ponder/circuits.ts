import type { Viewer } from '../renderer.ts';
import type { Step } from './tasks.ts';
import type { Block } from '../blueprint.ts';
import { objective } from './outcomes.ts';
import type { lessonTargets } from './targets.ts';
type Pos = Block['pos'];
type Page = 'signals' | 'trace' | 'dust' | 'interlock' | 'diagnostic';
type Tools = {
  viewer: Viewer;
  steps: Step[];
  chapter: (title: string) => unknown;
  targets: ReturnType<typeof lessonTargets>;
};
export function circuitPage(page: Page, { viewer, steps, chapter, targets }: Tools) {
  const k = viewer.kinetic;
  const at = (pos: Pos) => targets.original(pos)!;
  const level = (pos: Pos) => k.signalValues?.outputs.get(at(pos));
  const action = (selector: string, tip: string, value?: string) => {
    const s: Step = { selector, tip, value };
    steps.push(s);
    return s;
  };
  const mode = (id: string, name: string) =>
    (action('[data-mode=' + id + ']', '切换到「' + name + '」。').ok = () => k.mode === id);
  const see = (tip: string, labels: Step['labels']) =>
    steps.push({ selector: '#viewport', tip, labels, read: true });
  const pick = (pos: Pos, subject: string, tip: string, observe?: string) =>
    steps.push({
      observe,
      selector: '#viewport canvas',
      at: pos,
      subject,
      tip,
      perform: () => viewer.select(at(pos)),
      ok: () => targets.selected(pos),
    });
  const list = () => action('#signal-source-list summary', '展开「全部信号源」，用坐标区分每一个输入。');
  const slider = (pos: Pos) => '.signal-source-list input[type=range][aria-label*="' + pos.join(', ') + '"]';
  const toggle = (pos: Pos) =>
    '.signal-source-list input[type=checkbox][aria-label*="' + pos.join(', ') + '"]';
  const lever: Pos = [0, 2, 1],
    funnel: Pos = [1, 1, 1];
  if (page === 'interlock') {
    mode('power', '动力');
    see('从左侧马达沿传动杆向右看，离合器接通后会带动右侧齿轮。', [
      ['输入马达', [0, 0, 0]],
      ['离合器', [2, 0, 0]],
      ['输出齿轮', [4, 0, 0]],
    ]);
    chapter('断开轴系');
    mode('redstone', '红石');
    list();
    action(toggle([2, 1, 0]), '打开离合器上方的拉杆，给它通电。').resultLabels = [['通电断开', [2, 0, 0]]];
    mode('power', '动力');
    see('离合器把两端分开了。右侧齿轮失去来自马达的传动。', [
      ['断点', [2, 0, 0]],
      ['输出侧', [4, 0, 0]],
    ]);
    chapter('重新接合');
    mode('redstone', '红石');
    return objective(
      '给离合器断电，回到动力视图，点选右端齿轮确认它重新转动。',
      [
        [
          '恢复传动',
          () => {
            const m = k.data?.byBlock;
            return (
              !!at([2, 0, 0]) &&
              !!m?.get(at([0, 0, 0])) &&
              m.get(at([0, 0, 0])) === m.get(at([4, 0, 0])) &&
              level([2, 1, 0]) === 0 &&
              targets.driven(at([4, 0, 0]))
            );
          },
          '在红石视图关闭拉杆。',
        ],
        [
          '在动力视图选中输出齿轮',
          () => viewer.kineticEnabled && k.mode === 'power' && targets.selected([4, 0, 0]),
        ],
      ],
      '切回动力，点最右边的齿轮，在信息卡里查看转速。'
    );
  }
  mode('redstone', '红石');
  if (page === 'signals') {
    see('先找金色小方块。它标出能提供信号的元件，旁边的数值表示当前强度。', [
      ['拉杆', 'source', lever],
      ['压力板', 'source', [3, 1, 0]],
    ]);
    pick(lever, '拉杆', '点拉杆，查看它的模拟开关。', '#selection-signal');
    chapter('打开信号');
    action('#selection-signal input[type=checkbox]', '在信息卡里打开拉杆。').extra =
      '左栏的「全部信号源」也可以切换同一个开关。';
    see('信号强度升到 15，箭头指向接收端。', [
      ['当前强度 {n}', 'gauge', lever],
      ['控制方向', 'signalArrow', funnel],
    ]);
    action('#dismiss-selection', '关掉信息卡，观察拉杆下面的石头。').resultLabels = [
      ['被充能的石头', [0, 1, 1]],
      ['受控漏斗', funnel],
    ];
    chapter('隔块供电');
    see('拉杆装在石头上。石头被充能后，紧贴它的黄铜漏斗会锁住。', [
      ['被充能的石头', [0, 1, 1]],
      ['受控漏斗', funnel],
    ]);
    return objective(
      '关掉拉杆，选中它控制的黄铜漏斗。',
      [
        ['拉杆关闭', () => level(lever) === 0],
        ['选中受控的黄铜漏斗', () => targets.selected(funnel) && targets.controls(lever, funnel)],
      ],
      '用信息卡或左边的信号源列表关掉拉杆，再点石头旁的漏斗。'
    );
  }
  if (page === 'trace') {
    list();
    action(toggle(lever), '打开拉杆，先复现漏斗停止出料的状态。');
    pick(funnel, '黄铜漏斗', '从停下来的漏斗开始，点选它。');
    chapter('找来源');
    action(
      '[aria-label=追线方向]',
      '在左侧「追线方向」选「向上游找来源」，找到给漏斗供电的开关。',
      'in'
    ).resultLabels = [['来源', 'source', lever]];
    pick(lever, '拉杆', '点选上游的拉杆，在左侧换个追线方向。');
    action('[aria-label=追线方向]', '选择向下游。跟着箭头回到漏斗。', 'out').resultLabels = [
      ['受控对象', funnel],
    ];
    chapter('解锁');
    const unlock = action(
      '#selection-signal input[type=checkbox]',
      '关掉信息卡里的开关，观察漏斗侧面的指示灯熄灭。'
    );
    unlock.labels = [['黄铜漏斗 · 已锁定', funnel]];
    unlock.resultLabels = [['指示灯熄灭', funnel]];
    action('#dismiss-selection', '关掉信息卡，换一个起点自己追线。');
    return objective(
      '选中黄铜漏斗，在左侧「追线方向」选「向上游找来源」，找出供电的开关。',
      [
        ['选中受控的黄铜漏斗', () => targets.selected(funnel) && targets.controls(lever, funnel)],
        [
          '侧栏追线方向为「向上游」',
          () => k.signalTrace === 'in' && k.mode === 'redstone' && viewer.kineticEnabled,
        ],
      ],
      '点漏斗，再在侧栏选择向上游找来源。'
    );
  }
  const first: Pos = [0, 1, page === 'dust' ? 0 : 1],
    next: Pos = [0, 1, 2],
    far: Pos = [5, 1, 1];
  list();
  if (page === 'dust') {
    action(slider(first), '把第一块压力板调到 6。第一格粉得到 6 级。', '6');
    see('每多走一格粉，强度减 1。第四格只有 3 级，但仍能点亮灯。', [
      ['第一格 · {n}', 'gauge', [1, 1, 0]],
      ['第四格 · {n}', 'gauge', [4, 1, 0]],
    ]);
    chapter('比较两排');
    action(slider(next), '第二块压力板也调到 6。看看中继器前后。', '6');
    see('中继器后重新得到 15 级。两盏灯都亮，末端强度却不同。', [
      ['中继器', [3, 1, 2]],
      ['输出 {n}', 'gauge', [4, 1, 2]],
    ]);
    chapter('降低输入');
    action(slider(first), '第一排调到 2。信号传不到灯，灯熄灭。', '2').resultLabels = [
      ['信号耗尽', [5, 1, 0]],
    ];
    return objective(
      '让两排输入都为 3 级，观察两盏灯。',
      [
        ['第一排 3 级', () => level(first) === 3],
        ['第二排 3 级', () => level(next) === 3],
        [
          '只有中继器一侧点亮',
          () =>
            k.signalValues?.simulatedPower.get(at([5, 1, 0])) === false &&
            k.signalValues?.simulatedPower.get(at([5, 1, 2])) === true,
        ],
      ],
      '展开全部信号源，分别调节两块测重压力板。'
    );
  }
  action(slider(first), '把左侧压力板调到 5，观察中间的灯。', '5').resultLabels = [
    ['左侧输入', first],
    ['受控的灯', [2, 1, 0]],
  ];
  chapter('两端供电');
  action(toggle(far), '打开右侧拉杆。红石粉取两端传来的较强信号。').resultLabels = [
    ['右侧输入', 'source', far],
  ];
  action(slider(first), '将左侧压力板拉回 0，看灯是否熄灭。', '0');
  see('右端仍然供电。沿红石粉看强度递减的方向，就能找到来路。', [
    ['仍有 {n} 级', 'gauge', [2, 1, 1]],
    ['另一端', far],
  ]);
  chapter('核对读数');
  pick(
    [2, 1, 1],
    '灯旁的红石粉',
    '点灯旁的红石粉，看信息卡里的「当前输入强度」。',
    '#selection-roles .selection-reading'
  );
  action('#dismiss-selection', '关闭信息卡。试试让电流从另一端过来。');
  return objective(
    '只从左端供电，让灯旁的红石粉恰好达到 7 级。',
    [
      ['右端关闭', () => level(far) === 0],
      ['灯旁强度 7', () => !!at([2, 1, 0]) && (level(first) ?? 0) > 0 && level([2, 1, 1]) === 7],
    ],
    '关掉拉杆。灯旁是第二格粉，压力板要比目标高一级。'
  );
}
