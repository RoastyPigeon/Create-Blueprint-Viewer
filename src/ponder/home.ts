import { feedbackTarget, lessonFeedback } from '../ui/feedback.ts';
import { callouts, trackMarks } from './callouts.ts';
import { armOwners, guideCandidates, postalIntro, postalTip, type Candidate } from './guide-targets.ts';
import { guideInspection, type InspectionView } from './guide-inspection.ts';
import { guideFocus, guideScope, searchFocus, signalFocus } from './guide-focus.ts';
import { guidePage, guideSteps, returnFromVisit, type Hint } from './guide-steps.ts';
import { exampleForGuide } from './guide-practice.ts';
import type { Viewer } from '../renderer.ts';
import type { Block } from '../blueprint.ts';
import { captions, dismissGuide, fadeOut } from './motion.ts';
import { opening } from './opening.ts';
import { phone } from '../ui/phone.ts';
import { catalog, availableVolumes, type Topic } from './catalog.ts';
import { confirmClearRecords, courseRecords } from './course-records.ts';
import { el } from '../ui/elements.ts';
import { exportSteps } from '../ui/resource-guide.ts';
import { preferences } from '../session/storage.ts';
import type { Resources } from '../resources.ts';
import { line, tools, track } from './lesson.ts';
import { followLesson } from './follow.ts';
import { pointToEntry } from './control-arrow.ts';
import { bounds, heldSlot, layerButton, spotlight, visibleControl } from './spotlight.ts';
import type { LessonHost } from './bridge.ts';
import { keyLabel } from '../edit/shortcuts.ts';

export interface Home {
  viewer: Viewer;
  iconUrls(): Map<string, string>;
  resources(): Resources;
  prepareLesson(): Promise<Resources | undefined>;
  busy(): boolean;
  message(s: string): void;
  hasBlueprint(): boolean;
  hasFillMaterial(): boolean;
  selectedBlock(): Block | undefined;
  remember(): () => void;
  inspect(): InspectionView;
  previewSignals(): () => void;
}
const pressed = (sel: string) => () => document.querySelector(sel)?.getAttribute('aria-pressed') === 'true';
const selected = (tab: string) => () =>
  document.querySelector('[data-tab=' + tab + ']')?.getAttribute('aria-selected') === 'true';
const shortcutSettings: Hint = [
  '#settings-open',
  '点右上角齿轮，在「设置 → 编辑快捷键」里点要改的按键，按下新键后点「保存」。编辑时也可以从「更多工具 → 键位」进入。',
];
interface Alternative {
  label: string;
  steps: Hint[];
}
function questions(deps: Home) {
  const whenBuilt = (message: string, empty: string) => (preview: boolean) =>
    !preview && deps.viewer.blueprint?.blocks.length === 0 ? empty : message;
  const side: Hint = [
    '#side-handle',
    '先展开侧栏。',
    () => !document.body.classList.contains('panels-hidden'),
    'access',
  ];
  const view: Hint = ['[data-tab=find]', '在侧栏打开「查看」。', selected('find'), 'access'];
  const open: Hint = ['#open', '选择本机 .nbt 文件。也可以从「蓝图列表 → 最近」打开上次的蓝图。'];
  const need: Hint[] = deps.hasBlueprint()
    ? []
    : [[open[0], String(open[1]) + ' 打开后会继续引导。', deps.hasBlueprint]];
  const editMode: Hint = [
    '#edit-toggle',
    '点顶部带铅笔图标的「编辑」，打开搭建工具。',
    pressed('#edit-toggle'),
    'access',
  ];
  const moreTools: Hint = [
    '#edit-more',
    '点编辑工具栏的「更多工具」，展开隐藏的按钮。',
    () => document.getElementById('edit-more')?.getAttribute('aria-expanded') === 'true',
    'access',
  ];
  const viewMode: Hint = [
    '#edit-toggle',
    '请先退出编辑，再用鼠标选中方块。退出引导时会恢复工作模式。',
    () => !pressed('#edit-toggle')(),
    'access',
  ];
  const recover: Hint[] =
    document.getElementById('hidden-blocks')?.hidden === false
      ? [
          viewMode,
          [
            '#hidden-blocks',
            '点顶部的「已隐藏」，数字是手动隐藏的方块数。',
            () => !!visibleControl('.block-menu'),
          ],
          [
            { scope: '.block-menu', focus: '.visibility-restore button:last-child' },
            '点「恢复全部显示」，或展开「恢复某个方块」按名称、坐标找回一格。也可「撤销上一次隐藏」。如果还在剖切，记得在「查看」中选「完整结构」。',
            undefined,
            'pick',
          ],
        ]
      : [
          side,
          view,
          [
            '#slice-mode',
            '当前没有手动隐藏的方块。请在「剖切」中选「完整结构」，让被切掉的部分重新显示。',
            () => document.querySelector<HTMLSelectElement>('#slice-mode')?.value === 'all',
            'access',
          ],
          [
            '#viewport',
            (preview) =>
              preview
                ? '切到「完整结构」后，如果顶部仍有「已隐藏」，点它恢复手动隐藏的方块。画面太暗可以检查「彩虹调试 → 明暗与高亮」。'
                : '当前已显示完整结构，没有手动隐藏的方块。画面太暗可检查「彩虹调试 → 明暗与高亮」。要隐藏一格，左键选中方块，点信息卡右上角的半虚线方块图标，再选「隐藏这个方块」。隐藏后可点顶部「已隐藏」找回。',
            undefined,
            'read',
          ],
        ];
  const blocks: Hint = ['[data-tab=blocks]', '点「方块库」。', selected('blocks'), 'access'];
  const rainbow: Hint = ['#kinetic-toggle', '打开彩虹调试。', pressed('#kinetic-toggle'), 'access'];
  // Enabling a mode already opens its sidebar. Only direct the player to
  // the sidebar separately when they are returning to an active mode.
  const sidebar = (toggle: string, tab: Hint): Hint[] => (pressed(toggle)() ? [side, tab] : []);
  const network = (mode: string, name: string): Hint[] => [
    ...need,
    viewMode,
    rainbow,
    [
      '[data-mode=' + mode + ']',
      '选择「' + name + '」。',
      () => document.querySelector('[data-mode=' + mode + ']')?.getAttribute('aria-checked') === 'true',
      'access',
    ],
    ...sidebar('#kinetic-toggle', [
      '[data-tab=kinetic]',
      '在侧栏打开「彩虹调试」。',
      selected('kinetic'),
      'access',
    ]),
  ];
  const hasSources = () => !!document.querySelector('.signal-source-list > *');
  const hasTraceTargets = () => guideCandidates('trace', deps.viewer).length > 0;
  const armSelected = () => {
    const block = deps.selectedBlock();
    if (!block) return false;
    return armOwners(deps.viewer).has(block);
  };
  const linkSteps = (mode: 'storage' | 'machine', label: string): Hint[] => {
    const modeSelected = () => document.querySelector<HTMLSelectElement>('#link-mode')?.value === mode;
    return [
      ...need,
      viewMode,
      [
        '#network-toggle',
        () =>
          modeSelected()
            ? '点顶部的「链接」，就能查看右侧已选中的「' + label + '」。'
            : '先点顶部的「链接」，再把右侧下拉框切到「' + label + '」。',
        pressed('#network-toggle'),
        'access',
      ],
      ['#link-mode', '展开「链接」右侧的下拉框，选「' + label + '」。', modeSelected, 'access'],
    ];
  };
  const answers: [string, [string, Hint[], Alternative?][]][] = [
    [
      '查看蓝图',
      [
        [
          '怎样加载游戏资源？',
          [
            [
              '#settings-open',
              '点顶部齿轮，选好游戏版本，点「加载内置资源」。需要单个附属时再追加它的 JAR。齿轮旁会显示版本和资源数。默认只缓存当前一套资源，可以在设置里关闭或清除。',
            ],
          ],
        ],
        ['我有一份蓝图，怎么打开？', [open]],
        [
          '怎么继续上次的蓝图？',
          [
            [
              '#recent-toggle',
              '打开「蓝图列表 → 最近」，选择之前打开过的蓝图。如果原文件有新改动，请重新导入。',
            ],
          ],
        ],
        [
          '怎么恢复编辑进度？',
          [
            [
              '#projects-open',
              '下方「本机草稿」保存操作历史。刷新后可选「继续编辑草稿」。已缓存的资源会一起载入。选「不用了」会清除资源缓存，草稿仍在。',
            ],
          ],
        ],
        [
          '怎么隐藏方块？',
          [
            ...need,
            viewMode,
            [
              '#viewport > canvas',
              '左键单击想藏起来的方块，打开它的信息卡。也可以直接右键单击方块，跳到隐藏菜单。',
              () => !!visibleControl('#selected-actions,.block-menu'),
              'pick',
              'hide',
            ],
            [
              '#selected-actions',
              '点信息卡右上角的半虚线方块图标，打开「显示与隐藏」。右键单击方块也能打开同一菜单。',
              () => !!visibleControl('.block-menu'),
              'pick',
            ],
            [
              {
                scope: '.block-menu',
                focus: '.visibility-actions:not(.visibility-multi) button:first-child',
              },
              '选「隐藏这个方块」只藏这一格，或选「隐藏同类型」。要隐藏整层或一列，就点对应行的 X、Y、Z。之后可从顶部「已隐藏」找回。',
              undefined,
              'pick',
            ],
          ],
        ],
        ['看不到藏起来的方块？', [...need, ...recover]],
        [
          '怎样看强力胶？',
          [
            ...need,
            ...(document.body.classList.contains('edit-simple') && !visibleControl('#glue-toggle')
              ? [moreTools]
              : []),
            [
              '#glue-toggle',
              (preview) => {
                if (!preview && document.querySelector('#glue-toggle:disabled'))
                  return '「强力胶 · 0」表示这份蓝图没有保存胶区，所以按钮是灰色的。换一份带胶区的蓝图后，点这里查看粘连范围。';
                return !preview && pressed('#glue-toggle')()
                  ? '胶区已显示。把鼠标移到胶区上查看边界，再点「强力胶」收起。隐藏方块不会改变粘连范围。'
                  : '点「强力胶」显示保存的胶区。把鼠标移到胶区上查看边界。隐藏方块不会改变粘连范围。';
              },
              undefined,
              'pick',
            ],
          ],
        ],
        [
          '怎么查看仓储网络？',
          [
            ...linkSteps('storage', '仓储网络'),
            [
              '#network-legend',
              (preview) => {
                if (!preview && deps.viewer.searchHighlighted)
                  return '先点「知道了」，再到「查看」里关闭「高亮搜索结果」，让「仓储网络」的轮廓重新显示。';
                if (!preview && !deps.viewer.networks.length)
                  return '这份蓝图没有保存仓储网络。点「用示例练习」，看看两座仓储链接站怎样标出同一个网络。';
                return '「链接 → 仓储网络」用同色轮廓标出同网成员。左下角每行依次显示网络编号和成员数。点金色标签单看一组，点画面空白处恢复全部。';
              },
              undefined,
              'read',
              'storage',
            ],
          ],
        ],
        [
          '怎么找动力臂的取放点？',
          [
            ...linkSteps('machine', '机器目标'),
            [
              '#viewport > canvas',
              (preview) =>
                !preview && !armOwners(deps.viewer).size
                  ? '这份蓝图里没有保存取放点的动力臂。点「用示例练习」查看动力臂与置物台之间的连线。'
                  : '在「链接 → 机器目标」下，左键单击动力臂。被其他方块挡住时，点金色标签也能选中它。',
              armSelected,
              'pick',
              'arm',
            ],
            [
              {
                scope: '[data-section=links]',
                focus: (scope) => (visibleControl('.saved-link', scope) ? '.saved-link' : 'summary'),
              },
              '展开信息卡的「连接信息」。蓝色「取物点 → 动力臂」表示从哪里拿，橙色「动力臂 → 投放点」表示往哪里放。点坐标可定位。',
              undefined,
              'pick',
            ],
          ],
        ],
        [
          '怎么查包裹的邮递地址？',
          [
            ...need,
            viewMode,
            [
              '#viewport > canvas',
              (preview) => {
                if (preview)
                  return '左键单击打包机、包裹过滤器所在的设备、红石请求器、货物蛙港或邮箱，在信息卡里查看「邮递地址」。';
                return postalIntro(deps.viewer.postalEndpoints);
              },
              () => !!visibleControl('[data-section=postal]'),
              'pick',
              'postal',
            ],
            [
              {
                scope: '[data-section=postal]',
                focus: (scope) =>
                  visibleControl('.postal-directions', scope) ? '.postal-directions' : 'summary',
              },
              (preview) =>
                postalTip(
                  deps.viewer.postalEndpoints,
                  preview ? undefined : deps.selectedBlock(),
                  deps.viewer.selectedPanelSlot,
                  preview ? undefined : deps.viewer.postalReport
                ),
              undefined,
              'pick',
            ],
          ],
        ],
        [
          '怎么剖开机器看内部？',
          [
            ...need,
            side,
            view,
            [
              '#slice-mode',
              whenBuilt(
                '在剖切下拉框选「只看指定层」，画面只留一片。选「当前层及…」还会保留切面一侧的方块，方向随下方的轴变化。',
                '空白蓝图里没有可以剖开的机器。点「用示例练习」试着分层查看冲压机。'
              ),
              () => document.querySelector<HTMLSelectElement>('#slice-mode')?.value !== 'all',
            ],
            ['.axis-row', '点 Y 水平分层，从下往上看。要从侧面竖切，选 X 从西往东数，或选 Z 从北往南数。'],
            [
              '#layer',
              '层号从 0 开始。拖动「当前层」或点两侧的 − / ＋ 逐层查看。要还原剖切，在上方下拉框选「完整结构」。',
            ],
          ],
        ],
        [
          '怎么找指定方块？',
          [
            ...need,
            side,
            view,
            [
              { scope: '#block-browser', focus: searchFocus('.block-results button') },
              whenBuilt(
                '输入方块名、拼音、首字母、ID 或完整坐标，再点一条结果定位。',
                '这里只查找蓝图里已有的方块。现在还是空白蓝图，选材请用「方块库」。点「用示例练习」可试着查找并定位。'
              ),
              () => !!visibleControl('#selection-card') && !!visibleControl('.block-results button'),
              'pick',
            ],
          ],
        ],
      ],
    ],
    [
      '编辑搭建',
      [
        [
          '如何在漫游里搭建？',
          [
            ...need,
            editMode,
            [
              '#walk-mode',
              '点「漫游」，按右侧提示选落脚点。进入后按 ' +
                keyLabel('library') +
                ' 选材，滚轮换格，右键放置一格。按 ' +
                keyLabel('box') +
                ' 框选两个对角，可批量填充、替换或清空。按 ' +
                keyLabel('walkHelp') +
                ' 收起或展开提示。按 Esc 退出漫游，回到这里。',
              pressed('#walk-mode'),
              'visit',
            ],
          ],
        ],
        [
          '如何修改编辑快捷键？',
          [shortcutSettings],
          deps.hasBlueprint()
            ? {
                label: '看编辑入口',
                steps: [
                  editMode,
                  moreTools,
                  [
                    '#edit-keys',
                    '点「键位」，选中要改的按键，按下新键后点「保存」。改动也会同步到「设置 → 编辑快捷键」。',
                  ],
                ],
              }
            : undefined,
        ],

        [
          '怎么从零开始搭建？',
          [['#new-blueprint', '新建空白蓝图会进入编辑。想先练习放传送带和冲压机，可以点「看思索」。']],
        ],
        [
          '怎么批量填充选区？',
          [
            ...need,
            editMode,
            ...sidebar('#edit-toggle', blocks),
            [
              '#library-recipes',
              '关闭配方书模式，切回方块选取。',
              () => !document.querySelector<HTMLInputElement>('#library-recipes')?.checked,
              'access',
            ],
            [
              {
                scope: '#block-palette',
                observe: heldSlot,
                focus: (scope) =>
                  visibleControl('.edit-card', scope) ? '.edit-open' : searchFocus('[data-block-key]')(scope),
              },
              '先选填充材料。在方块库搜一种方块，点结果放入快捷栏。若面板正显示选区，先点「方块列表」。',
              deps.hasFillMaterial,
              'access',
            ],
            [
              '.edit-open',
              '点「选区」，用「起点」定位，再用「尺寸」设置各方向的格数。平时也可按 ' +
                keyLabel('box') +
                ' 取两个对角。',
              () => !!visibleControl('.edit-card'),
            ],
            [
              {
                scope: '.edit-card',
                focus: '.edit-apply',
                scrollTip: (direction) =>
                  '先核对「起点」和「尺寸」，再在左侧选区面板内向' + direction + '滚动，找到「批量修改…」。',
              },
              '点「批量修改…」。「只填空气」保留已有方块。「指定替换」只列出框内的方块，找不到目标时先调整选区。',
              () => !!visibleControl('dialog[open] [aria-label=批量操作]'),
              'pick',
            ],
          ],
        ],
        [
          '怎么复制一台机器？',
          [
            ...need,
            editMode,
            [
              '#viewport',
              whenBuilt(
                '点「知道了」，然后按 ' +
                  keyLabel('all') +
                  ' 框选整机，再按 ' +
                  keyLabel('copy') +
                  ' 复制，' +
                  keyLabel('paste') +
                  ' 预览粘贴。确认才会修改蓝图。',
                '先放下要复制的方块。蓝图还是空的，可以点「用示例练习」跟着复制一台机器。'
              ),
            ],
          ],
        ],
        [
          '如何保存到游戏里？',
          [
            ...need,
            editMode,
            [
              '#edit-download',
              (preview) =>
                !preview && document.querySelector('#edit-download:disabled')
                  ? '空白蓝图还不能导出。先在方块库选材料，右键放下一格，再点「导出 NBT」。把下载的文件放进游戏实例的 schematics 文件夹。'
                  : '点「导出 NBT」，把下载的文件放进游戏实例的 schematics 文件夹。「暂存」只保存在当前浏览器。',
            ],
          ],
        ],
      ],
    ],
    [
      '彩虹调试',
      [
        [
          '这台机器的动力从哪来？',
          [
            ...network('power', '动力'),
            [
              '#viewport',
              whenBuilt(
                '沿轴线找同色的传动部件。齿轮之间的斜线表示啮合，打开「消耗点」后，小方块标出消耗应力的机器。',
                '这份蓝图还是空的。点「用示例练习」，沿传动轴找到连接的动力部件。'
              ),
              undefined,
              'read',
              [
                ['消耗点', 'consumer'],
                ['齿轮啮合', 'gear'],
                ['传动线', 'shaft'],
              ],
            ],
            [
              '#kinetic-settings .kinetic-sim-row button',
              whenBuilt(
                '引导结束后，点「放置动力源」或「更换动力源」，再点传动部件的空轴口。调节转速和正负方向，查看各部件转速与总应力需求。',
                '放置动力源要先有可连接的传动部件。点「用示例练习」试着给空轴口接上动力。'
              ),
              undefined,
              'read',
            ],
          ],
        ],
        [
          '怎样看物品往哪走？',
          [
            ...network('transport', '物流'),
            [
              '#viewport',
              whenBuilt(
                '跟着箭头找下一台设备。直线表示方向待定，短虚线表示物品可能掉落或被发射。',
                '这份蓝图里还没有运输设备。点「用示例练习」，沿箭头查看物品和流体的去向。'
              ),
              undefined,
              'read',
              [
                ['物品方向', 'itemArrow'],
                ['掉落或发射', 'itemExit'],
                ['方向待定', 'unknownDirection'],
                ['泵', 'pump'],
                ['管道敞口', 'pipeExit'],
              ],
            ],
            [
              '#kinetic-settings [aria-label=显示的路线]',
              '引导结束后，选「物品」「包裹」或「流体」筛选路线。点传送带看进出料口，再勾选「显示关联的完整线路」可跨过容器继续看。',
              undefined,
              'read',
            ],
          ],
        ],
        [
          '怎么检查红石信号？',
          [
            ...network('redstone', '红石'),
            [
              '#viewport',
              whenBuilt(
                '先找金色小方块，它标出信号源。顺箭头看谁受控制。亮线有输出，暗线没有输出。⊙ 朝向你，⊗ 远离你。若画面里没有信号源，可点「用示例练习」。',
                '空白蓝图没有信号源。点「用示例练习」，试着用拉杆控制漏斗。'
              ),
              undefined,
              'read',
              [
                ['信号源', 'source'],
                ['信号方向', 'signalArrow'],
              ],
            ],
            [
              '#viewport',
              '短虚线表示观察或读取。向下的虚线箭头表示准连接，例如活塞上方有信号，活塞还需要方块更新才会响应。',
              undefined,
              'read',
              [
                ['观察或读取', 'sense'],
                ['准连接', 'quasi'],
              ],
            ],
            [
              '#signal-source-list summary',
              () =>
                document.querySelector<HTMLDetailsElement>('#signal-source-list')?.open
                  ? '「全部信号源」已展开。每行都有方块名、坐标和当前强度，点「下一步」试着调整。'
                  : '展开「全部信号源」，看看这份蓝图里有哪些输入。',
              () => !!document.querySelector<HTMLDetailsElement>('#signal-source-list')?.open,
              'access',
            ],
            [
              { scope: '#signal-source-list', focus: signalFocus(false) },
              (preview) =>
                preview || hasSources()
                  ? '试开信号源，看线路明暗。测重压力板可以调 0～15。平时也能点选方块在信息卡调节。离开试用后恢复原值。'
                  : '这份蓝图没有识别到信号源。点「用示例练习」可练习拉杆、测重压力板和追线。',
              undefined,
              'trial',
            ],
            [
              { scope: '#signal-source-list', focus: signalFocus(true) },
              (preview) =>
                preview || hasSources()
                  ? '手动调整后，点该项旁的「恢复自动」撤回这次调整。平时还可用列表下方的「恢复初始状态」清除全部模拟输入。问号表示结果待定。'
                  : '有信号源时，打开列表可以同时模拟多个输入。问号表示结果待定。',
              undefined,
              'trial',
            ],
            [
              '#viewport > canvas',
              (preview) =>
                preview || hasTraceTargets()
                  ? '点红石线、信号源或金色标签。选中后在侧栏选「向上游找来源」或「向下游看控制对象」。'
                  : '当前网络中没有可标出的信号源或红石线。可以点「用示例练习」试试追线。',
              () => !hasTraceTargets() || !!visibleControl('[aria-label=追线方向]'),
              'pick',
              'trace',
            ],
          ],
        ],
        [
          '怎样看动态结构？',
          [
            ...network('dynamic', '动态结构'),
            [
              {
                scope: '#kinetic-settings .dynamic-panel',
                focus: (panel) =>
                  panel.querySelector('.dynamic-list [aria-label^="模拟组装"]')
                    ? '.dynamic-list [aria-label^="模拟组装"]'
                    : 'strong',
              },
              (preview) =>
                preview || visibleControl('.dynamic-list [aria-label^="模拟组装"]')
                  ? '在结构列表中，「组装」模拟结构离开静止动力网，「显示」只控制标记是否可见。引导结束后可分别试试。'
                  : '这份蓝图没有识别到动态结构。点「用示例练习」可以试着组装结构、查看工作顺序。',
              undefined,
              'read',
            ],
            [
              '#viewport',
              '组装器用边框标出。勾选组装和显示后才能看到工作编号，问号表示暂时不能确定顺序。可点「用示例练习」试试。',
              undefined,
              'read',
              [
                ['工作次序 {n}', 'actor'],
                ['组装器', 'assembler'],
              ],
            ],
          ],
        ],
        [
          '怎么估算加工效率？',
          [
            ...network('efficiency', '效率'),
            [
              '#viewport',
              whenBuilt(
                '沿标注引线找到机器。相邻且效率相同的设备可能合并显示。引导结束后点机器，会跳到它所在的那一页。',
                '这份蓝图里还没有机器。点「用示例练习」，看看转速和配方怎样影响产量。'
              ),
              undefined,
              'read',
              [['效率标注', 'rate']],
            ],
            [
              '#kinetic-settings [aria-label=效率显示单位]',
              '引导结束后，在「显示单位」里选每秒或每分。比较产量时先统一单位，再核对加工方式、配方和转速。供料不足或红石停机会降低实际产量。',
              undefined,
              'read',
            ],
          ],
        ],
      ],
    ],
    [
      '配方书',
      [
        [
          '怎么存工序包？',
          [
            side,
            blocks,
            [
              '#library-recipes',
              '打开配方书模式。',
              () => !!document.querySelector<HTMLInputElement>('#library-recipes')?.checked,
              'access',
            ],
            [
              { scope: '#recipe-book', focus: searchFocus('.rb-open-recipe', true) },
              '引导结束后，搜产物，点「配方」再点「配方树」。在列表中折叠连续步骤，点折叠节点，起名并存为工序包。以后可在相同产物的做法中选用。',
              undefined,
              'read',
            ],
          ],
        ],

        [
          '怎么查询配方？',
          [
            side,
            blocks,
            [
              '#library-recipes',
              '打开配方书模式。',
              () => !!document.querySelector<HTMLInputElement>('#library-recipes')?.checked,
              'access',
            ],
            [
              { scope: '#recipe-book', focus: searchFocus('.rb-open-recipe') },
              '用名称、拼音、首字母或 ID 搜索物品，再点结果旁的「配方」查看做法和用途。若已打开做法，先点「返回」。',
              () => !!visibleControl('.rb-tree-card,.rb-self,.rb-ways'),
              'pick',
            ],
          ],
        ],
      ],
    ],
  ];
  if (phone) {
    for (const group of answers)
      group[1] = group[1].filter(([, hints]) => !hints.some(([target]) => target === '#walk-mode'));
  }
  return answers;
}
const button = (text: string, fn: () => void, cls = '') => {
  const b = el('button', cls, text);
  b.type = 'button';
  b.onclick = fn;
  return b;
};
const progressKey = 'ponder.press';
export function installPonder(deps: Home) {
  const records = courseRecords(preferences);
  const menu = el('dialog', 'ponder-home ponder-shell');
  menu.setAttribute('aria-label', '思索与引导');
  const anchor = document.getElementById('ponder-open')!;
  const host = el('dialog', 'ponder-host');
  host.setAttribute('aria-label', '思索 · 第一条冲压线');
  document.body.append(menu, host);
  let guideEvents: AbortController | undefined;
  let stopGuide: (() => void) | undefined;
  // Rebuild the menu for fresh completion counts and prerequisites.
  let bookmark:
    | {
        tab: number;
        expanded: boolean[];
        scroll: number;
        focus?: string;
        course?: string;
      }
    | undefined;
  function leaveDirectory() {
    if (!menu.open) return;
    const focused = document.activeElement;
    bookmark = {
      tab: Array.from(menu.querySelectorAll('.ponder-categories button')).findIndex(
        (b) => b.getAttribute('aria-pressed') === 'true'
      ),
      expanded: Array.from(menu.querySelectorAll<HTMLDetailsElement>('.ponder-volume'), (d) => d.open),
      scroll: menu.scrollTop,
      focus: focused && menu.contains(focused) ? (focused.textContent ?? undefined) : undefined,
      course: focused?.closest<HTMLElement>('[data-course]')?.dataset.course,
    };
    menu.close();
  }
  function returnToDirectory() {
    home(true);
  }

  async function launch(
    practice: boolean,
    step = 0,
    back?: () => void,
    course?: string,
    directChallenge = false,
    practiceFrom?: string
  ) {
    if (phone && course === 'walk') return home();
    if (deps.busy()) return deps.message('请先结束当前操作或退出漫游。');
    let res = deps.resources();
    if (!res.dataVersion && !res.sources.length && !deps.hasBlueprint()) {
      stopGuide?.();
      leaveDirectory();
      const ready = await deps.prepareLesson();
      if (!ready) return;
      res = ready;
    }
    if (!res.dataVersion || tools.some((tool) => !res.hasItem(tool.id))) {
      guide(
        '准备思索场景',
        [
          [
            '#settings-open',
            '点顶部齿轮，选择游戏版本，点「加载内置资源」。等原版和机械动力加载完成，关闭设置就能继续本课。',
          ],
        ],
        true
      );
      const settings = document.getElementById('settings')!;
      document.getElementById('settings-open')!.addEventListener(
        'click',
        () => {
          settings.addEventListener(
            'close',
            () => {
              const loaded = deps.resources();
              if (!deps.busy() && loaded.dataVersion && tools.every((t) => loaded.hasItem(t.id)))
                launch(practice, step, back, course, directChallenge, practiceFrom);
              else deps.message('请等资源加载完成，再点思索继续。');
            },
            { once: true }
          );
        },
        { once: true, signal: guideEvents?.signal }
      );
      return;
    }
    stopGuide?.();
    leaveDirectory();
    const frame = el('iframe');
    host.setAttribute(
      'aria-label',
      (frame.title = '思索 · ' + (catalog.find((c) => c.id === course)?.name ?? '第一条冲压线'))
    );
    const intro = opening(host, frame, practice, course, step, exit, directory, directChallenge);
    function directory() {
      again = returnToDirectory;
      exit();
    }
    let closing = false;
    function exit() {
      if (closing || !host.open || !frame.isConnected) return;
      closing = true;
      frame.inert = true;
      host.classList.add('leaving');
      fadeOut(host, () => {
        if (frame.isConnected) host.close();
      });
    }
    host.oncancel = (event) => {
      event.preventDefault();
      exit();
    };
    let ready = false;
    const timeout = setTimeout(() => {
      if (!ready) host.close();
    }, 30000);
    let again: (() => void) | undefined;
    const lesson: LessonHost = {
      directChallenge,
      directory,
      completed() {
        if (course) records.record(course);
      },
      course,
      replay(mode, index, nextCourse) {
        again = () => launch(mode, index, back, nextCourse ?? course);
        exit();
      },
      resources: res,
      iconUrls: deps.iconUrls(),
      textureSources: deps.viewer.textureSources,
      step,
      practice,
      practiceFrom,
      get opening() {
        return closing || intro.active;
      },
      ready: () => {
        if (course) preferences.setItem('ponder.last', course);
        ready = true;
        clearTimeout(timeout);
        intro.ready();
      },
      progress: (step, practice) => preferences.setItem(progressKey, JSON.stringify({ step, practice })),
      exit,
    };
    host.onclose = () => {
      clearTimeout(timeout);
      host.classList.remove('leaving');
      host.oncancel = null;
      intro.dispose();
      frame.remove();
      host.replaceChildren();
      if (!ready) deps.message('演示已关闭，工作台保持原样。');
      host.onclose = null;
      if (again) again();
      else if (back) back();
      else anchor.focus();
    };
    // An empty same-origin document with its own editor, input handlers, scene and undo stack.
    // Mount only this build's module and styles. No file picker, application session or draft is opened.
    Object.assign(frame, { lesson });
    const doc = frame.contentDocument!;
    doc.documentElement.lang = 'zh-CN';
    for (const style of document.head.querySelectorAll('link[rel=stylesheet],link[rel=modulepreload],style'))
      doc.head.append(style.cloneNode(true));
    const app = doc.createElement('div');
    app.id = 'app';
    doc.body.append(app);
    const entry = doc.createElement('script');
    entry.type = 'module';
    entry.src = document.querySelector<HTMLScriptElement>('script[type=module][src]')!.src;
    entry.onerror = () => host.close();
    doc.body.append(entry);
  }
  function guide(
    title: string,
    hints: Hint[],
    resource = false,
    start = 0,
    restore = deps.remember(),
    alternative?: Alternative
  ) {
    leaveDirectory();
    stopGuide?.();
    const root = el('div', 'ponder-guide');
    document.body.classList.add('ponder-guiding');
    const card = el('section', 'ponder-guide-card ponder-shell');
    const caption = el('strong', '', title),
      text = el('p');
    text.setAttribute('aria-live', 'polite');
    let index = start,
      action = start,
      raf = 0;
    const cancel = () => {
      stop();
      restore();
    };
    const events = (guideEvents = new AbortController());
    let resetTrial: (() => void) | undefined;
    function finishTrial() {
      resetTrial?.();
      resetTrial = undefined;
    }
    const release = hints.some((h) => Array.isArray(h[4])) ? trackMarks(deps.viewer) : undefined;
    const stop = () => {
      release?.();
      finishTrial();
      document.body.classList.remove('ponder-guiding');
      events.abort();
      tracking.dispose();
      inspect.close();
      cancelAnimationFrame(raf);
      dismissGuide(root);
      stopGuide = undefined;
    };
    stopGuide = stop;
    const previous = button('上一步', () => show(index - 1, false));
    previous.hidden = hints.length === 1;
    const next = button(
      '下一步',
      () => {
        if (index + 1 === hints.length) stop();
        else show(index + 1, false);
      },
      'primary'
    );
    const prerequisite = button('', () => show(action, false), 'ponder-return-step');
    prerequisite.hidden = true;
    const controls = el('div', 'ponder-actions');
    controls.append(previous, next);
    if (alternative)
      controls.append(
        button(alternative.label, () => guide(title, guideSteps(alternative.steps), false, 0, restore))
      );
    const lesson = exampleForGuide(title);
    const course = lesson?.course;
    if (!resource && /搭建|保存/.test(title))
      controls.append(
        button('看思索', () =>
          launch(
            false,
            title.includes('保存') ? line.length - 1 : 0,
            () => guide(title, hints, false, index, restore),
            course
          )
        )
      );
    if (course)
      controls.append(
        button('用示例练习', () => {
          cancel();
          launch(true, 0, undefined, course, false, lesson?.from);
        })
      );
    controls.append(
      button('返回思索', () => {
        cancel();
        returnToDirectory();
      }),
      button('退出引导', cancel)
    );
    const inspect = guideInspection(
      deps.viewer,
      card,
      text,
      (s) => deps.resources().name(s),
      deps.inspect,
      selectTarget,
      advance
    );
    const report = lessonFeedback(() => title + ' · 问题引导 ' + (index + 1) + ' / ' + hints.length);
    card.append(report, caption, text, prerequisite, inspect.tools);
    if (
      exportSteps.length &&
      hints.length === 1 &&
      hints[0][0] === '#settings-open' &&
      hints[0] !== shortcutSettings
    ) {
      const steps = el('ol', 'export-steps');
      steps.append(...exportSteps.map((step) => el('li', '', step)));
      const more = el('details');
      more.append(el('summary', '', '整合包资源怎么导出？'), steps);
      card.append(more);
    }
    card.append(controls);
    captions(caption, text);
    root.append(card);
    document.body.append(root);
    const tracking = followLesson(deps.viewer, root, card, position, inspect.click);
    const shade = spotlight(root, card, tracking.watch);
    const label = callouts(root, deps.viewer, card, tracking);
    const locate = guideFocus();
    let target: HTMLElement | undefined;
    let instruction = '';
    let scrolling = false;
    let readOnly = false;
    function selectTarget(example: Candidate, focus = false) {
      if (events.signal.aborted) return;
      deps.viewer.select(example.block, example.slot);
      if (focus) deps.viewer.focus();
      advance();
    }
    function position(entering = false) {
      const step = hints[action];
      target = visibleControl(guideScope(step));
      const area = locate(step, target, entering);
      const scene =
        (hints[action][3] === 'trial' || hints[action][0] === '#network-legend') && bounds('#viewport');
      const marks = hints[action][4];
      const pointAtBlocks = typeof marks === 'string';
      card.classList.toggle('above', !!area && area.top + area.height / 2 > innerHeight / 2);
      const scroll = shade(
        area ? (scene ? [area, scene] : [area]) : [],
        pointAtBlocks && !scene ? -1 : 0,
        undefined,
        area && typeof step[0] !== 'string' ? step[0].observe : undefined
      );
      const prompt = scroll && typeof step[0] !== 'string' && step[0].scrollTip?.(scroll.direction);
      if (scrolling || prompt) {
        scrolling = !!prompt;
        const message = (action === index && prompt) || instruction;
        if (text.textContent !== message) text.textContent = message;
      }
      if (inspect.active) inspect.draw(label);
      else label(pointAtBlocks ? [] : marks);
    }
    function show(requested: number, automatic = true, until = performance.now() + 1500) {
      cancelAnimationFrame(raf);
      const page = guidePage(hints, requested, automatic);
      index = page.page;
      action = page.action;
      const step = hints[action];
      if (step[3] !== 'trial') finishTrial();
      target = visibleControl(guideScope(step));
      tracking.cameraInput.lock();
      if (!target && automatic && performance.now() < until) {
        // A tab switch can finish opening its controls on a later frame.
        raf = requestAnimationFrame(() => {
          if (!events.signal.aborted) show(index, true, until);
        });
        return;
      }
      // Native selects and checkboxes have already changed by the time their event
      // reaches the guide. Only block a prerequisite that was met on page entry.
      readOnly =
        step[3] === 'access'
          ? !!step[2]?.()
          : step[3] !== 'pick' && step[3] !== 'visit' && (!!step[3] || target?.id === 'viewport');
      if (target && step[3] === 'trial') resetTrial ??= deps.previewSignals();
      previous.disabled = index === 0;
      caption.textContent = title + '  ·  ' + (index + 1) + ' / ' + hints.length;
      const tip = hints[index][1];
      instruction = typeof tip === 'string' ? tip : tip(action !== index);
      const subject = action === index && typeof step[4] === 'string' ? step[4] : undefined;
      const examples = subject ? guideCandidates(subject, deps.viewer, deps.selectedBlock()) : [];
      if (action === index && !examples.length && step[4] === 'hide')
        instruction = '画面中没有能隐藏的方块。请先恢复已隐藏的方块、切回完整结构，或打开有方块的蓝图。';
      text.textContent = instruction;
      next.textContent = index + 1 === hints.length ? '知道了' : '下一步';
      prerequisite.hidden = action === index;
      if (action !== index) prerequisite.textContent = '要跟着操作，先回到第 ' + (action + 1) + ' 步';
      inspect.beginStep(subject, examples, instruction);
      if (inspect.active) tracking.cameraInput.release();
      position(true);
    }
    const options = { capture: true, signal: events.signal };
    window.addEventListener('pagehide', cancel, options);
    // Read the popup's new position after the workbench clamps it to the viewport.
    window.addEventListener(
      'resize',
      () => {
        if (guideScope(hints[action]) === '.block-menu')
          requestAnimationFrame(() => {
            if (!events.signal.aborted) show(index, false);
          });
      },
      options
    );
    const isLabel = (e: Event) =>
      e.target instanceof Element &&
      root.contains(e.target) &&
      e.target.closest('.ponder-callouts [role=button]');
    function follow(e: Event) {
      if (feedbackTarget(e)) return;
      if (isLabel(e)) return;
      // Let the viewer separate clicks from drags. Advancing on pointerup
      // here would also advance when the player is still orbiting.
      if (inspect.active && e.target === deps.viewer.renderer.domElement) return;
      if (card.contains(e.target as Node)) {
        // Browsing the instructions must not dismiss the menu being explained.
        if (
          e.type === 'pointerdown' &&
          (e.target === previous ||
            e.target === prerequisite ||
            (e.target === next && index + 1 < hints.length))
        )
          e.stopPropagation();
        return;
      }
      if (target?.id === 'open' && e.target === document.getElementById('nbt-input')) return;
      if (
        hints[action][3] === 'trial' &&
        e.target instanceof Element &&
        e.target.closest('#signal-source-list .signal-source-list')
      ) {
        // Each change recreates the source list. Stay on this step until the player chooses Next.
        if (e.type === 'change' || e.type === 'click') {
          cancelAnimationFrame(raf);
          raf = requestAnimationFrame(() => {
            if (events.signal.aborted || hints[action][3] !== 'trial') return;
            position();
          });
        }
        return;
      }
      if (target?.matches('.edit-card') && e.target instanceof Element && e.target.closest('.edit-actions')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      const rightClick =
        target?.id === 'selected-actions' &&
        e instanceof MouseEvent &&
        e.button === 2 &&
        e.target instanceof Element &&
        e.target.matches('#viewport > canvas');
      if (
        readOnly ||
        (!target?.contains(e.target as Node) && !layerButton(target, e.target) && !rightClick)
      ) {
        if (e.target instanceof Element && e.target.closest('dialog[open]')) return;
        if (e.isTrusted) {
          e.stopImmediatePropagation();
          e.preventDefault();
        }
        return;
      }
      if (
        e.type !== 'click' &&
        e.type !== 'change' &&
        !(e.type === 'pointerup' && (rightClick || target?.matches('#viewport, #viewport canvas')))
      )
        return;
      if (target?.matches('.block-menu') && !(e.target as Element).closest('[role=menuitem]')) return;
      if (target?.id === 'block-browser' && !(e.target as Element).closest('.block-results button')) return;
      if (target?.id === 'recipe-book' && !(e.target as Element).closest('.rb-open-recipe')) return;
      if (target?.matches('.card-section') && !(e.target as Element).closest('button')) return;
      if (target instanceof HTMLSelectElement && e.type === 'click') return;
      advance();
    }
    function advance() {
      const before = action;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (action !== before || events.signal.aborted || hints[action][2]?.() === false) return;
        if (hints[action] === shortcutSettings) {
          const entry = document.querySelector<HTMLElement>('#settings[open] #settings-keys');
          if (entry) {
            stop();
            entry.scrollIntoView({ block: 'center' });
            entry.focus({ preventScroll: true });
            pointToEntry(entry);
          }
          return;
        }
        if (hints[action][3] === 'visit' && target) {
          const control = target;
          stop();
          stopGuide = returnFromVisit(control, deps.busy, () => {
            if (deps.hasBlueprint()) guide(title, hints, resource, index, restore);
          });
        } else if (action === hints.length - 1) stop();
        else show(action + 1);
      });
    }
    for (const event of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'contextmenu', 'click', 'drop'])
      window.addEventListener(event, follow, options);
    window.addEventListener(
      'wheel',
      (e) => {
        if (e.target instanceof Element && e.target.closest('#viewport')) follow(e);
      },
      { ...options, passive: false }
    );
    window.addEventListener('change', follow, options);
    window.addEventListener(
      'keydown',
      (e) => {
        if (feedbackTarget(e)) return;
        if (e.key === 'Escape') {
          e.stopImmediatePropagation();
          e.preventDefault();
          if (!e.repeat) cancel();
        } else if (isLabel(e)) {
          return;
        } else if (
          hints[action][3] === 'trial' &&
          e.target instanceof Element &&
          e.target.closest('#signal-source-list .signal-source-list')
        ) {
          e.stopImmediatePropagation();
        } else if ((readOnly || !target?.contains(e.target as Node)) && !card.contains(e.target as Node)) {
          if (readOnly && (e.code === 'Space' || e.code === 'Enter')) e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      options
    );
    if (hints[0][0] === '#open' && hints.length > 1) {
      const ready = new MutationObserver(() => {
        if (action === 0 && !deps.busy() && deps.hasBlueprint()) show(1);
      });
      ready.observe(document.getElementById('busy')!, { attributes: true, attributeFilter: ['hidden'] });
      events.signal.addEventListener('abort', () => ready.disconnect());
    }
    show(index);
  }
  function home(resume = false) {
    const savedPosition = resume ? bookmark : undefined;
    if (deps.busy()) return deps.message('请先结束当前操作或退出漫游。');
    stopGuide?.();
    menu.replaceChildren();
    const head = el('div', 'ponder-heading ponder-cap');
    head.append(
      el('strong', '', '你想做什么？'),
      button('关闭', () => menu.close())
    );
    const hero = el('section', 'ponder-hero');
    const actions = el('div', 'ponder-actions');
    actions.append(
      button('观看思索', () => launch(false), 'primary'),
      button('自己试试', () => launch(true))
    );
    try {
      const saved = JSON.parse(preferences.getItem(progressKey) ?? 'null');
      if (Number.isInteger(saved?.step) && line[saved.step] && saved.step > 0)
        actions.append(
          button('继续 · ' + line[saved.step].title, () => launch(!!saved.practice, saved.step))
        );
    } catch {
      /* A corrupt bookmark should never prevent opening the tutorial. */
    }
    hero.append(
      el(
        'small',
        '',
        '编辑入门  /  ' +
          track.chapters.length +
          ' 章 · ' +
          line.length +
          ' 步 · ' +
          Math.ceil(track.duration) +
          ' 秒'
      ),
      el('h2', '', '搭建第一条冲压生产线'),
      el('p', '', '选材、接传送带、安装冲压机，最后检查动力并导出。'),
      actions
    );
    const list = el('div', 'ponder-topics');
    const categories = el('div', 'ponder-actions ponder-categories');
    const groups = questions(deps);
    const choose = (i: number) => {
      Array.from(categories.children).forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
      list.replaceChildren();
      for (const [name, steps, alternative] of groups[i][1]) {
        list.append(
          button(name, () => guide(name, guideSteps(steps), false, 0, deps.remember(), alternative))
        );
      }
    };
    groups.forEach(([title], i) => categories.append(button(title, () => choose(i))));
    choose(savedPosition?.tab ?? 0);
    const courses = el('div', 'ponder-courses');
    const volumes = availableVolumes(phone);
    const available = new Set(volumes.flatMap((v) => v.pages));
    const recent = preferences.getItem('ponder.last');
    const last = phone && recent === 'walk' ? null : recent;
    const visibleRecords = () => new Set([...records.finished()].filter((id) => available.has(id)));
    const courseTitle = el('h3', 'ponder-course-title');
    const total = el('span');
    const badges: ((done: ReadonlySet<Topic>) => void)[] = [];
    const clear = button(
      '清空通关记录',
      () => {
        const done = visibleRecords();
        if (!done.size) return refresh();
        confirmClearRecords(done.size, () => {
          records.clear(done);
          refresh();
          total.focus({ preventScroll: true });
        });
      },
      'ponder-clear-records'
    );
    total.tabIndex = -1;
    total.setAttribute('aria-live', 'polite');
    courseTitle.append(total, clear);
    function refresh() {
      const done = visibleRecords();
      total.textContent =
        '专项思索 · ' + volumes.length + ' 个专题 · 已通关 ' + done.size + ' / ' + available.size + ' 页';
      clear.disabled = !done.size;
      for (const update of badges) update(done);
    }
    for (const volume of volumes) {
      const group = el('details', 'ponder-volume');
      const summary = el('summary');
      const count = el('small');
      badges.push((done) => {
        count.textContent =
          volume.pages.filter((id) => done.has(id)).length + ' / ' + volume.pages.length + ' 页完成';
      });
      summary.append(el('strong', '', volume.name), count);
      group.append(summary);
      group.open =
        savedPosition?.expanded[courses.childElementCount] ??
        (last ? volume.pages.some((id) => id === last) : volume.pages.includes('view'));
      courses.append(group);
      for (const [page, id] of volume.pages.entries()) {
        const c = catalog.find((c) => c.id === id)!;
        const row = el('div');
        const label = el('div');
        const name = el('strong');
        badges.push((done) => {
          name.textContent = (done.has(id) ? '✓ ' : String(page + 1) + ' · ') + c.name;
        });
        label.append(name, el('small', '', c.goal));
        row.append(
          label,
          button('演示', () => launch(false, 0, undefined, c.id), 'ponder-watch'),
          button('练习', () => launch(true, 0, undefined, c.id), 'ponder-try'),
          button('挑战', () => launch(false, 0, undefined, c.id, true), 'ponder-solve')
        );
        row.dataset.course = c.id;
        group.append(row);
      }
    }
    refresh();
    menu.append(
      head,
      hero,
      courseTitle,
      ...catalog
        .filter((c) => c.id === last)
        .map((c) => button('上次学习 · ' + c.name, () => launch(false, 0, undefined, c.id))),
      courses,
      el('h3', '', '在当前界面找功能'),
      categories,
      list
    );
    menu.showModal();
    if (savedPosition) {
      const source = Array.from(menu.querySelectorAll('button')).find(
        (b) =>
          b.textContent === savedPosition.focus &&
          b.closest<HTMLElement>('[data-course]')?.dataset.course === savedPosition.course
      );
      source?.focus({ preventScroll: true });
      menu.scrollTop = savedPosition.scroll;
    }
  }
  anchor.onclick = () => home();
  document.getElementById('ponder-start')!.onclick = () => home();
  return home;
}
