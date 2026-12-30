import type { Blueprint, State } from '../blueprint.ts';
import { machineBounds } from './blank.ts';
import {
  transform,
  pasteBounds,
  stackAnchor,
  planPaste,
  adjacentOrigin,
  type SelectionCopy,
} from './clipboard.ts';
import { el } from '../ui/elements.ts';
import { regionContents, volume, coordinateLimit, type Region } from './region.ts';
import { translate, type EditHistory, type Step, type Request, type Operation } from './history.ts';
import { frameSupport } from '../item-frames.ts';
import { multiblockRule } from '../multiblock-rules.ts';

const labels: Record<Operation, string> = {
  empty: '只填空气',
  fill: '整区填充',
  shell: '空心填充',
  replace: '指定替换',
  clear: '清空选区',
};
function panel(title: string) {
  const dialog = el('dialog', 'edit-dialog');
  dialog.setAttribute('aria-label', title);
  const cancel = el('button', 'edit-back', '取消');
  cancel.onclick = () => dialog.close();
  dialog.append(el('strong', 'dialog-cap', title));
  dialog.onclose = () => dialog.remove();
  document.getElementById('app')!.append(dialog);
  return { dialog, cancel };
}
export function newBlueprintPanel(
  version: string | undefined,
  preset: HTMLSelectElement,
  create: (name: string, profile: string) => boolean
) {
  const { dialog, cancel } = panel('新建蓝图');
  const form = el('form', 'new-blueprint-form'),
    name = el('input');
  name.id = 'new-name';
  name.value = '新蓝图';
  name.addEventListener(
    'click',
    () => {
      if (name.value === '新蓝图') name.select();
    },
    { once: true }
  );
  name.maxLength = 72;
  name.required = true;
  const label = el('label', '', '蓝图名称');
  label.append(name);
  const target = el('select');
  target.setAttribute('aria-label', '游戏版本');
  for (const option of preset.options) target.append(option.cloneNode(true));
  target.value = preset.value;
  const submit = el('button', 'primary', '开始搭建');
  cancel.type = 'button';
  const actions = el('div', 'edit-confirm');
  actions.append(cancel, submit);
  form.append(
    label,
    version ? el('p', '', '当前资源 · Minecraft ' + version) : target,
    el('p', '', '右键在地板上放下第一块，继续搭建会自动扩展范围。导出时只保留搭建范围，地板不会写入蓝图。'),
    actions
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    try {
      if (create(name.value, target.value)) dialog.close();
    } catch (err) {
      name.setCustomValidity((err as Error).message);
      name.reportValidity();
    }
  };
  name.oninput = () => name.setCustomValidity('');
  dialog.append(form);
  dialog.showModal();
  name.select();
}
export function historyPanel(history: EditHistory, go: (index: number) => void) {
  const { dialog, cancel } = panel('操作历史');
  const list = el('div', 'edit-timeline');
  const buttons = [
    '原始蓝图',
    ...history.entries.map(
      (s, i) =>
        i +
        1 +
        ' · ' +
        s.title +
        (s.changes.length ? ' · ' + s.changes.length + ' 格' : '') +
        (s.adhesive ? ' · ' + Math.abs(s.adhesive.before.length - s.adhesive.after.length) + ' 处' : '')
    ),
  ].map((text, i) => {
    const b = el('button', '', text);
    b.setAttribute('aria-current', String(history.index === i));
    b.disabled = i === history.index;
    b.onclick = () => {
      dialog.close();
      go(i);
    };
    return b;
  });
  list.append(...buttons);
  cancel.textContent = '关闭';
  dialog.append(
    list,
    el('p', '', '点击回到任一步。回退后再修改会清除之后的记录。可从页面下方的「本机草稿」恢复暂存记录。'),
    cancel
  );
  dialog.showModal();
  buttons[history.index].scrollIntoView({ block: 'nearest' });
}
function losesSupport(s: Step, bp: Blueprint) {
  if (!bp.itemFrames?.length) return false;
  const supports = new Set(bp.itemFrames.map((f) => frameSupport(f).join(',')));
  // Only clearing removes support. Clearing never expands the frame.
  return s.changes.some((c) => c.before && !c.after && supports.has(translate(c.pos, s.shift).join(',')));
}
function affectsStructure(s: Step) {
  return [...s.touched].some((name) => multiblockRule({ name, properties: {} })?.group === 'controller');
}
type NameOf = (state: State) => string;
function extraRemovals(s: Step, name: NameOf) {
  if (!s.adjacent) return '';
  // The history planner appends adjacent cells after the cells explicitly selected.
  const removed = new Map<string, number>();
  for (const c of s.changes.slice(-s.adjacent)) {
    if (c.after || !c.before) continue;
    const label = name(c.before.state);
    removed.set(label, (removed.get(label) ?? 0) + 1);
  }
  return removed.size
    ? '失去支撑，将一并拆除' + [...removed].map(([label, n]) => label + ' × ' + n).join('、') + '。'
    : '';
}
function warning(s: Step, bp: Blueprint, name: NameOf, single = false) {
  const removed = extraRemovals(s, name);
  const frame = losesSupport(s, bp);
  if (single && !removed && !frame && !s.lost && !s.disconnectedPorts) return '';
  const issue = affectsStructure(s);
  return [
    removed,
    s.disconnectedPorts ? s.disconnectedPorts + ' 个货物蛙港将与链轮或链条断开，保留绑定记录。' : '',
    frame ? '会移除物品展示框的支撑，展示框实体仍保留。' : '',
    s.lost ? '将清除 ' + s.lost + ' 格的配置或库存，撤销可恢复。' : '',
    s.configured > s.lost ? '保留 ' + (s.configured - s.lost) + ' 格的原有配置。' : '',
    s.adjacent && !removed ? '含邻近联动 ' + s.adjacent + ' 格。' : '',
    issue ? '会更新可识别的储存结构。原有库存、流体不自动重新分配。' : '',
    s.size.some((v, i) => v !== bp.size[i]) ? '尺寸将扩展为 ' + s.size.join(' × ') + '。' : '',
  ]
    .filter(Boolean)
    .join(' ');
}
export function singleWarning(s: Step, bp: Blueprint, name: NameOf = (state) => state.name) {
  return warning(s, bp, name, true);
}

export function confirmChange(title: string, warning: string, apply: () => void) {
  const { dialog, cancel } = panel(title);
  const confirm = el('button', 'primary', '确认修改');
  const actions = el('div', 'edit-confirm');
  actions.append(cancel, confirm);
  dialog.append(el('p', '', warning), actions);
  confirm.onclick = () => {
    dialog.close();
    apply();
  };
  dialog.showModal();
}
export function batchPanel(
  history: EditHistory,
  bp: Blueprint,
  box: Region,
  material: State | undefined,
  name: (state: State) => string,
  apply: (step: Step) => void
) {
  const { dialog, cancel } = panel('批量修改 · ' + box.size.join(' × '));
  const action = el('select'),
    match = el('select'),
    summary = el('p', 'edit-effects'),
    details = el('p', 'edit-risk');
  action.setAttribute('aria-label', '批量操作');
  match.setAttribute('aria-label', '被替换方块');
  for (const [key, label] of Object.entries(labels)) {
    const option = new Option(label, key);
    option.disabled = !material && key !== 'clear';
    action.append(option);
  }
  action.value = material ? 'empty' : 'clear';
  const { types, count } = regionContents(bp, box);
  for (const [key, { state, count: amount }] of types)
    match.append(new Option(name(state) + ' × ' + amount.toLocaleString() + ' · ' + key, key));
  const contents = el('small');
  dialog.dataset.material = material?.name ?? '';
  summary.setAttribute('role', 'status');
  const confirm = el('button', 'primary', '确认修改');
  const hint = el('p');
  let step: Step | undefined;
  function preview() {
    step = undefined;
    confirm.disabled = true;
    const op = action.value as Operation;
    const noTarget = op === 'replace' && !count;
    match.hidden = match.disabled = op !== 'replace' || noTarget;
    cancel.textContent = '取消';
    contents.textContent =
      '选区共 ' +
      volume(box).toLocaleString() +
      ' 格 · 已有方块 ' +
      count.toLocaleString() +
      ' 格' +
      (count ? '（' + types.size.toLocaleString() + ' 种）' : '');
    if (noTarget) {
      cancel.textContent = '返回调整选区';
      hint.textContent = '';
      summary.textContent = '选区里没有可替换的方块。';
      details.textContent = '返回后框住要替换的方块。放到空处可选「只填空气」。';
      return;
    }
    hint.textContent =
      (op === 'clear'
        ? '清除范围内的所有方块'
        : material
          ? (op === 'replace' ? '替换为 ' : '放置 ') + name(material) + ' · ' + material.name
          : '') + (op === 'shell' ? '，内部保持不变' : '');
    details.textContent = '';
    try {
      const req: Request = {
        box,
        operation: op,
        material,
        match: match.value,
        title: labels[op] + (op !== 'clear' && material ? ' · ' + name(material) : ''),
      };
      step = history.plan(req);
      const n = step.changes.length;
      summary.textContent = n
        ? '实际修改 ' + n.toLocaleString() + ' 格 · 记为一步'
        : op === 'clear'
          ? '选区里没有可清除的方块。'
          : op === 'empty'
            ? '选区里没有空位。要更换已有方块，请选「指定替换」。'
            : op === 'replace'
              ? '选中的方块已经是要放置的状态。'
              : '没有需要修改的方块';
      if (!n && (op === 'clear' || op === 'replace')) cancel.textContent = '返回调整选区';
      const delta = step.shift.map((v, i) => v - history.frame.shift[i]) as Region['min'];
      details.textContent =
        warning(step, bp, name) +
        (delta.some(Boolean)
          ? ' 原点调整后，这次选区起点为 ' + translate(box.min, delta).join(' / ') + '。'
          : '');
      confirm.disabled = !n;
    } catch (e) {
      summary.textContent = (e as Error).message;
    }
  }
  action.onchange = match.onchange = preview;
  confirm.onclick = () => {
    if (step) {
      dialog.close();
      apply(step);
    }
  };
  const buttons = el('div', 'edit-confirm');
  buttons.append(cancel, confirm);
  dialog.append(
    contents,
    action,
    match,
    hint,
    summary,
    details,
    el(
      'small',
      '',
      '包含隐藏和剖切掉的方块。会更新储存结构、管口和部分依附方块。' +
        (!material ? ' 选用方块后可填充或替换。' : '')
    ),
    buttons
  );
  preview();
  // The preview includes automatic neighbour updates.
  dialog.showModal();
}

export function slicePanel(
  bounds: Region,
  slice: import('../blueprint.ts').Slice,
  apply: (box: Region) => void
) {
  const { dialog, cancel } = panel('框选整机中的单片');
  const axis = el('select'),
    layer = el('input'),
    count = el('input');
  axis.setAttribute('aria-label', '切片方向');
  ['X · 东西', 'Y · 上下', 'Z · 南北'].forEach((s, i) => axis.append(new Option(s, String(i))));
  axis.value = String(slice.axis);
  const buttons = el('div', 'edit-confirm'),
    ok = el('button', 'primary', '框选这一片');
  buttons.append(cancel, ok);
  const fields = [layer, count].map((e, i) => {
    const label = el('label', '', i ? '厚度' : '起始坐标');
    e.setAttribute('aria-label', i ? '厚度' : '起始坐标');
    e.type = 'number';
    e.step = '1';
    label.append(e);
    return label;
  });
  const text = el('p');
  function change() {
    const i = +axis.value,
      min = bounds.min[i],
      end = min + bounds.size[i] - 1;
    layer.min = String(min);
    layer.max = String(end);
    layer.value = String(
      slice.mode !== 'all' && slice.axis === i ? Math.min(end, Math.max(min, slice.layer)) : min
    );
    count.min = count.value = '1';
    count.max = String(bounds.size[i]);
    text.textContent = '坐标范围 ' + min + ' ～ ' + end + '。厚度从起点向正方向计算，另外两轴取整机范围。';
  }
  axis.onchange = change;
  const form = el('form');
  form.append(axis, ...fields, text, buttons);
  cancel.type = 'button';
  form.onsubmit = (event) => {
    event.preventDefault();
    const i = +axis.value,
      box = structuredClone(bounds);
    if (layer.valueAsNumber + count.valueAsNumber > bounds.min[i] + bounds.size[i]) {
      text.textContent = '这片超出了整机范围，请减小厚度或起始坐标。';
      return;
    }
    box.min[i] = layer.valueAsNumber;
    box.size[i] = count.valueAsNumber;
    dialog.close();
    apply(box);
  };
  layer.required = count.required = true;
  dialog.append(form);
  change();
  dialog.showModal();
}
export function pastePanel(
  history: EditHistory,
  bp: Blueprint,
  clip: SelectionCopy,
  box: Region,
  name: NameOf,
  apply: (s: Step, area: Region) => void,
  outline: (area?: Region, invalid?: boolean, step?: Step) => void
) {
  const { dialog, cancel } = panel('粘贴 · ' + clip.cells.length + ' 格');
  const row = el('div', 'edit-fields');
  const input = (label: string, value: number) => {
    const e = el('input');
    e.type = 'number';
    e.value = String(value);
    e.setAttribute('aria-label', label);
    return e;
  };
  dialog.classList.add('paste-panel');
  let accepted = false;
  dialog.addEventListener(
    'close',
    () => {
      if (!accepted) outline();
    },
    { once: true }
  );
  const coords = box.min.map((v, i) => input('粘贴 ' + 'XYZ'[i], v));
  row.append(el('span', '', '起点'), ...coords);
  const select = (name: string, choices: string[]) => {
    const e = el('select');
    e.setAttribute('aria-label', name);
    choices.forEach((s, i) => e.append(new Option(s, String(i))));
    return e;
  };
  const turn = select('旋转', ['原方向', '顺时针 90°', '旋转 180°', '逆时针 90°']),
    mirror = select('镜像', ['不镜像', 'X 轴镜像', 'Z 轴镜像']),
    axis = select('堆叠方向', [
      '沿 +X 堆叠',
      '沿 +Y 堆叠',
      '沿 +Z 堆叠',
      '沿 −X 堆叠',
      '沿 −Y 堆叠',
      '沿 −Z 堆叠',
    ]);
  const start = select('粘贴位置', [
    '按下方坐标粘贴',
    '从选区向东 +X',
    '从选区向上 +Y',
    '从选区向南 +Z',
    '从选区向西 −X',
    '从选区向下 −Y',
    '从选区向北 −Z',
    '贴整机外侧 · 东 +X',
    '贴整机外侧 · 上 +Y',
    '贴整机外侧 · 南 +Z',
    '贴整机外侧 · 西 −X',
    '贴整机外侧 · 下 −Y',
    '贴整机外侧 · 北 −Z',
  ]);
  if (
    clip.origin?.every((v, i) => v + history.frame.shift[i] === box.min[i]) &&
    box.size.every((n, i) => n === clip.size[i])
  ) {
    const i = clip.size.indexOf(Math.min(...clip.size));
    start.value = String(1 + i + (box.min[i] === 0 && box.size[i] < bp.size[i] ? 3 : 0));
  }
  const repeats = input('堆叠次数', 1),
    cover = select('覆盖', ['只放到空处', '允许覆盖已有方块']);
  repeats.min = '1';
  repeats.max = '128';
  const status = el('p'),
    confirm = el('button', 'primary', '确认粘贴'),
    buttons = el('div', 'edit-confirm');
  const copies = el('div', 'paste-spacing');
  const spacing = el('label', '', '间隔（格）'),
    gap = input('堆叠间隔', 0);
  gap.min = '0';
  gap.max = '4095';
  spacing.append(gap);
  const count = el('label', '', '份数 ');
  copies.append(count, spacing);
  count.append(repeats);
  buttons.append(cancel, confirm);
  dialog.append(
    el(
      'p',
      '',
      '保留空隙和方块配置。随每份复制完整胶区 ' +
        clip.glue.length +
        ' 处。' +
        (clip.skipped ? '跨选区的 ' + clip.skipped + ' 处胶区已跳过。' : '') +
        '不复制其他实体。'
    ),
    start,
    row,
    turn,
    mirror,
    axis,
    copies,
    cover,
    status,
    el(
      'small',
      '',
      '间隔 0 格时相邻设备可能连接。会复制方块配置及库存。选区内的锁链和绑定点随选区旋转，跨区锁链不复制。请核对曲线轨道与跨区目标。'
    ),
    buttons
  );
  status.className = 'paste-status';
  let bounds: Region | undefined, area: Region | undefined;
  let pending: Step | undefined;
  const preview = () => {
    area = undefined;
    pending = undefined;
    confirm.disabled = true;
    try {
      const shape =
        !+turn.value && !+mirror.value
          ? clip
          : transform(clip, +turn.value, (['none', 'x', 'z'] as const)[+mirror.value]);
      if (+start.value) {
        const direction = (+start.value - 1) % 6;
        const ref = +start.value > 6 ? stackAnchor(box, (bounds ??= machineBounds(bp)), direction) : box;
        const pos = adjacentOrigin(ref, shape.size, direction, gap.valueAsNumber);
        coords.forEach((e, i) => (e.value = String(pos[i])));
        axis.value = String(direction);
      }
      axis.disabled = !!+start.value;
      const first = coords.map((e) => e.valueAsNumber) as import('./region.ts').Vec;
      if (!first.every((v) => Number.isInteger(v) && Math.abs(v) <= coordinateLimit))
        throw Error('请填写有效的整数坐标。');
      if (repeats.checkValidity() && gap.checkValidity() && repeats.value && gap.value)
        area = pasteBounds(first, shape.size, +axis.value, repeats.valueAsNumber, gap.valueAsNumber);
      pending = planPaste(
        history,
        shape,
        first,
        +axis.value,
        repeats.valueAsNumber,
        cover.value === '1',
        gap.valueAsNumber
      );
      status.textContent =
        '范围 ' +
        area!.size.join(' × ') +
        ' · ' +
        pending.changes.length +
        ' 格。' +
        warning(pending, bp, name);
      confirm.disabled = false;
    } catch (error) {
      status.textContent = (error as Error).message;
    }
    outline(area, !pending, pending);
  };
  dialog.onchange = (e) => {
    if (e.target instanceof HTMLSelectElement) preview();
  };
  dialog.oninput = () => {
    confirm.disabled = true;
    pending = undefined;
  };
  for (const e of [...coords, repeats, gap])
    e.oninput = (event) => {
      event.stopPropagation();
      if (coords.includes(e)) start.value = '0';
      preview();
    };
  confirm.onclick = () => {
    if (pending && area) {
      accepted = true;
      dialog.close();
      apply(pending, area);
    }
  };
  preview();
  dialog.showModal();
}
