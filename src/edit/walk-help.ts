import { bindingTips } from './binding-targets.ts';
import { batchToolName, keyLabel as key, slotHint } from './shortcuts.ts';
import { el } from '../ui/elements.ts';
import { preferences } from '../session/storage.ts';
import type { walkQuill } from './walk-quill.ts';

type Phase = 'landing' | 'library' | ReturnType<ReturnType<typeof walkQuill>['stage']>;
type Movement = 'walking' | 'flying' | 'spectator';
type Row = [keys: string, action: string];
interface Page {
  title: string;
  tip: string;
  rows: Row[];
}

// The selected tool owns left/right clicks. Never show the single-block
// controls while a click would actually move a corner or open a preview.
export function walkHelpPage(phase: Phase, movement: Movement, keyboardLocked = false): Page {
  const library: Row = [key('library'), '打开方块库选材'];
  const box: Row = [key('box'), batchToolName];
  const leave: Row = [key('box'), '收起框选，回到单格搭建'];
  const confirm = '右键 / ' + key('confirm');
  const turn: Row = [key('turn') + ' / ' + key('reverse'), '顺时针 / 逆时针转向'];
  const reset: Row = ['左键', '放弃这次框选，重新选点'];
  const slots: Row = [slotHint(), '切换快捷栏材料'];
  const handSlots: Row = ['滚轮 / ' + slotHint(), '切换快捷格，首尾循环'];
  const flight: Row = ['双击空格', movement === 'walking' ? '开始飞行' : '结束飞行'];
  const climb: Row = ['空格 / Shift', '上升 / 下降'];
  const spectator: Row = [key('spectator'), movement === 'spectator' ? '移出方块后退出穿墙' : '切换穿墙观察'];
  const move: Row = ['WASD', keyboardLocked ? '移动，按住 Ctrl 加速' : '移动，Ctrl+W 可能关页'];
  const undo: Row = [key('undo') + ' / ' + key('redo'), '撤销 / 重做'];
  const escape: Row = ['Esc', '退出漫游，保留当前视角'];
  switch (phase) {
    case 'landing':
      return {
        title: '选择落脚点',
        tip: '左键点方块顶面或虚拟地板。绿框能站，红框处请换个位置，头顶要留两格空间。',
        rows: [
          ['左键拖动', '转动视角找空地'],
          ['滚轮', '拉近或拉远'],
          ['Esc', '取消进入漫游'],
        ],
      };
    case 'library':
      return {
        title: '随身选材',
        tip: '先点快捷格，再搜索并点选方块。也可以拖到快捷格。选好按 ' + key('library') + ' 返回准星。',
        rows: [
          [key('box'), '切换框选工具并返回漫游'],
          ['右键快捷格', '清空这一格'],
          ['Esc', '退出漫游'],
        ],
      };
    case 'empty':
      return {
        title: batchToolName,
        tip: '当前快捷格没有材料。按 ' + key('library') + ' 选材，再用两个对角圈出要填充的范围。',
        rows: [library, slots, leave],
      };
    case 'start':
    case 'corner': {
      const first = phase === 'start';
      return {
        title: batchToolName + (first ? ' · 1/3' : ' · 2/3'),
        tip: first
          ? '对准方块表面、虚拟地板或空中，右键选起点。第二次右键选对角。'
          : '移动准星，让蓝框罩住要修改的区域，右键选另一角。两个角都算在范围内。',
        rows: [
          [confirm, first ? '定下起点' : '定下另一角'],
          ...(first ? [] : [reset]),
          library,
          slots,
          leave,
        ],
      };
    }
    case 'move':
    case 'resize': {
      const resize = phase === 'resize';
      return {
        title: batchToolName + ' · 3/3',
        tip: '连续滚动会沿用同一面。右键预览填充、替换或清空，点「确认修改」才生效，整批可一次撤销。',
        rows: [
          [confirm, '预览批量修改'],
          ['滚轮', resize ? '对准一面，上滚拉大，下滚缩小' : '移动整个选区，瞄准上下表面时下滚上移'],
          [key('mode'), resize ? '切换到移动选区' : '切换到调整大小'],
          ['按住 Shift', '转动视角时仍锁定当前面'],
          turn,
          reset,
          leave,
        ],
      };
    }
    case 'display':
    case 'arm':
    case 'chain':
    case 'frog':
    case 'postbox':
    case 'track':
    case 'storage':
      return {
        title: {
          display: '显示链接器',
          arm: '动力臂选点',
          chain: '连接锁链',
          frog: '货物蛙港',
          postbox: '邮箱与站点',
          track: '轨道选点',
          storage: '仓储网络',
        }[phase],
        tip: bindingTips[phase] + '。普通位置右键照常放置。',
        rows: [
          ['Shift + 右键目标', '贴面放置，保留目标'],
          ['Shift + 右键其他方块', '门旁贴放，其余原位替换'],
          ['左键已选点', '取消这个点'],
          ['Esc', '清空选点，再按退出'],
          library,
          handSlots,
          undo,
          move,
          spectator,
        ],
      };
    case 'belt':
      return {
        title: '连接传送带',
        tip: '对准传动轴或空位，先右键选起点，再右键选终点。传送带由两端连成，批量填充请换其他材料。',
        rows: [
          ['右键端轴', '延长一格'],
          ['Shift + 右键端轴', '缩短一格'],
          ['左键中段', '拆除整条传送带'],
          ['Esc', '取消起点，再按退出漫游'],
          library,
          handSlots,
          undo,
          move,
          spectator,
        ],
      };
    case 'single':
      return {
        title: movement === 'spectator' ? '穿墙观察' : movement === 'flying' ? '飞行搭建' : '漫游搭建',
        tip: '按 ' + key('library') + ' 选材，再按一次返回。底部亮框是手上的方块，右键放置，左键拆除。',
        rows: [
          box,
          turn,
          ['右键门', '临时开关，铁门需红石'],
          ['Shift + 右键', '门旁贴放，其余原位替换'],
          ['中键', '吸取方块到快捷格'],
          handSlots,
          undo,
          move,
          ...(movement === 'spectator'
            ? [climb]
            : movement === 'flying'
              ? [climb, flight]
              : [flight, ['空格', '跳跃'] as Row]),
          spectator,
          escape,
        ],
      };
  }
}

const visibilityKey = 'viewer.walk.help';

export function walkHelp(anchor: HTMLElement, hud: HTMLElement) {
  const workspace = anchor.closest<HTMLElement>('.workspace')!;
  const toolbar = workspace.querySelector<HTMLElement>('.view-toolbar')!;
  const banner = workspace.querySelector<HTMLElement>('#resource-banner');
  const host = el('div', 'walk-help');
  const card = el('section', 'walk-help-card');
  card.setAttribute('aria-label', '漫游搭建操作提示');
  const top = el('div', 'walk-help-top'),
    title = el('strong');
  const toggle = el('button'),
    badge = el('kbd'),
    label = el('span');
  const tip = el('p'),
    rows = el('dl');
  toggle.type = 'button';
  toggle.append(badge, label);
  top.append(title, toggle);
  card.append(top, tip, rows);
  host.append(card);
  host.hidden = true;
  anchor.after(host);

  let collapsed = false,
    lastPhase: Phase | undefined,
    lastMovement: Movement | undefined,
    lastKeyboardLock: boolean | undefined;
  function fit() {
    const rect = workspace.getBoundingClientRect();
    const bottom = Math.max(
      toolbar.getBoundingClientRect().bottom,
      banner?.getBoundingClientRect().bottom ?? 0
    );
    host.style.setProperty('--help-top', Math.ceil(bottom - rect.top) + 10 + 'px');
    // A tool can add a second line or a selection summary to the hotbar.
    // Measure only when the layout changes, never on each mouse movement.
    const clearance = hud.hidden ? 0 : Math.ceil(rect.bottom - hud.getBoundingClientRect().top) + 10;
    host.style.setProperty('--walk-clearance', clearance + 'px');
    host.classList.toggle('slim', rect.width < 620);
  }
  const size = new ResizeObserver(fit);
  function fold(value: boolean) {
    collapsed = value;
    card.classList.toggle('folded', value);
    toggle.setAttribute('aria-expanded', String(!value));
    label.textContent = value ? '操作提示' : '收起';
  }
  function flip() {
    fold(!collapsed);
    preferences.setItem(visibilityKey, collapsed ? 'off' : 'on');
  }
  toggle.onclick = () => {
    toggle.blur();
    flip();
  };
  function hide() {
    host.hidden = true;
    lastPhase = undefined;
    size.disconnect();
  }
  return {
    flip,
    show(phase: Phase, movement: Movement, keyboardLocked: boolean) {
      if (host.hidden) {
        host.hidden = false;
        badge.textContent = key('walkHelp');
        // Asking for the guided walkthrough should always reveal its instructions.
        fold(
          !document.body.classList.contains('ponder-guiding') && preferences.getItem(visibilityKey) === 'off'
        );
        for (const n of [workspace, toolbar, banner, hud]) if (n) size.observe(n);
        fit();
      }
      if (phase === lastPhase && lastMovement === movement && keyboardLocked === lastKeyboardLock) return;
      lastKeyboardLock = keyboardLocked;
      lastPhase = phase;
      lastMovement = movement;
      const page = walkHelpPage(phase, movement, keyboardLocked);
      title.textContent = page.title;
      tip.textContent = page.tip;
      rows.replaceChildren(
        ...page.rows.map(([keys, action]) => {
          const row = el('div');
          row.append(el('dt', '', keys), el('dd', '', action));
          return row;
        })
      );
    },
    hide,
    dispose() {
      hide();
      host.remove();
    },
  };
}
