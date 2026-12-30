import { Vector3 } from 'three';
import type { Block } from '../blueprint.ts';
import { boxSegments, strokeColor, type OutlineBox, type Stroke } from '../outline-layer.ts';
import type { EditorDeps } from './editor.ts';
import type { Vec } from './region.ts';
import { beside } from './placement.ts';
import { chainProblem } from './chain-bindings.ts';
import { placementProblem } from './binding-data.ts';
import {
  bindingTips,
  bindingTool,
  pointCenter,
  samePos,
  selectBinding,
  targetAt,
  type BindingPoint,
} from './binding-targets.ts';

const pointName = (p: BindingPoint) => {
  switch (p.kind) {
    case 'arm':
      return p.mode === 'TAKE' ? '取物点' : '投放点';
    case 'display':
      return '显示目标';
    case 'chain':
      return '锁链传动轮';
    case 'track':
      return '轨道';
    case 'storage':
      return '仓储网络';
    case 'postbox':
      return '列车站点';
    case 'frog':
      return p.anchor.connection ? '链条挂点' : '链轮挂点';
  }
};

export function bindingGuide(
  deps: EditorDeps,
  selected: () => string | undefined,
  refresh: () => void,
  signal: AbortSignal
) {
  const viewer = deps.viewer,
    layer = viewer.placementOutline;
  let points: BindingPoint[] = [];
  let finished: { ends: Vector3[]; placed: Vector3 } | undefined;
  let timer = 0;
  function dismiss() {
    window.clearTimeout(timer);
    finished = undefined;
  }
  signal.addEventListener('abort', dismiss, { once: true });
  function confirm(links: BindingPoint[], pos: Vec, offset: Vec) {
    dismiss();
    if (!tool() || links[0]?.kind !== tool() || signal.aborted) return;
    const shift = new Vector3(...offset);
    finished = {
      ends: links.map((p) => pointCenter(p).clone().add(shift)),
      placed: new Vector3(...pos).addScalar(0.5).add(shift),
    };
    refresh();
    timer = window.setTimeout(() => {
      finished = undefined;
      refresh();
    }, 1350);
  }
  const table = () => deps.resources().bindingTargets;
  const tool = () => bindingTool(selected(), table());
  const at = (p: Vec) => {
    const b = viewer.blockAt(p);
    return b ? deps.resources().displayState(deps.blueprint()!.palette[b.state]) : undefined;
  };
  function target(b: Block | undefined, point?: Vector3) {
    const kind = tool();
    if (!kind || !b || b.state < 0) return;
    const state = deps.resources().displayState(deps.blueprint()!.palette[b.state]);
    return targetAt(
      table(),
      kind,
      b,
      state,
      at,
      point,
      kind === 'track' ? viewer.camera.getWorldDirection(new Vector3()) : undefined
    );
  }
  function wheel(p: Vec) {
    const b = viewer.blockAt(p);
    if (!b) throw Error('链轮已移除，请重新选点。');
    return { ...b, state: deps.blueprint()!.palette[b.state] };
  }
  function checkChain(p: BindingPoint) {
    const first = points[0];
    if (p.kind === 'chain') {
      const error = chainProblem(wheel(p.pos), first ? wheel(first.pos) : undefined, table()!);
      if (error) throw Error(error);
    }
  }
  function choose(p: BindingPoint) {
    dismiss();
    if (p.kind === 'storage' && table()?.devices[at(p.pos)?.name ?? '']?.panel && !p.slot)
      throw Error('请对准工厂仪表中已有读数的那一格。');
    checkChain(p);
    points = selectBinding(points, p);
    const last = points.find((t) => samePos(t.pos, p.pos))!;
    deps.message(
      '已选' +
        pointName(last) +
        ' ' +
        p.pos.join(' / ') +
        '。' +
        (p.kind === 'chain'
          ? '右键选择另一台链轮。'
          : p.kind === 'arm'
            ? p.rule.first === p.rule.alternate
              ? '左键取消选点。'
              : '右键切换用途，左键取消选点。'
            : '右键选择放置位置。')
    );
  }
  function deselect(b: Block) {
    const i = points.findIndex((p) => samePos(p.pos, b.pos));
    if (i < 0) return false;
    const point = points.splice(i, 1)[0];
    deps.message('已取消' + pointName(point) + '。');
    return true;
  }
  function clear() {
    if (!layer.empty) {
      layer.clear();
      viewer.requestDraw();
    }
  }

  function draw(b: Block | undefined, face: number | undefined, hit: Vector3 | undefined, shift: boolean) {
    const kind = tool()!,
      t = target(b, hit),
      strokes: Stroke[] = [],
      boxes: OutlineBox[] = [];
    const mark = (center: Vector3, color: number, size = 1.014) => {
      const min = center
          .clone()
          .addScalar(-size / 2)
          .toArray(),
        max = center
          .clone()
          .addScalar(size / 2)
          .toArray();
      boxes.push({ min, max });
      strokes.push({
        segments: boxSegments(min, max),
        color: strokeColor(color),
        width: size < 1 ? 0.026 : 0.037,
      });
    };
    const line = (a: Vector3, b: Vector3, color: number) =>
      strokes.push({
        segments: [[a.toArray(), b.toArray()]],
        width: 0.028,
        color: strokeColor(color),
      });
    const gold = 0xffcf56,
      good = 0x5ef0bf,
      bad = 0xff675b,
      blue = 0x69ceff,
      orange = 0xff9958;
    const marker = (p: BindingPoint, color: number) => {
      if (p.kind === 'frog') {
        if (!p.anchor.connection) mark(new Vector3(...p.pos).addScalar(0.5), color);
        mark(p.anchor.point, color, 0.28);
      } else mark(pointCenter(p), color);
    };
    let problem = '',
      text = bindingTips[kind];
    const colors = (p: BindingPoint) => (p.kind === 'arm' ? (p.mode === 'TAKE' ? blue : orange) : gold);
    for (const p of points) marker(p, colors(p));
    if (points.length) {
      if (kind === 'arm') {
        const takes = points.filter((t) => t.kind === 'arm' && t.mode === 'TAKE').length;
        text = '蓝色取物 ' + takes + ' · 橙色投放 ' + (points.length - takes) + ' · 右键继续选点或放置动力臂';
      } else
        text = '已选' + pointName(points[0]) + ' · ' + (kind === 'chain' ? '右键另一台链轮连接' : '右键放置');
    }
    if (finished) {
      mark(finished.placed, gold);
      for (const end of finished.ends) {
        mark(end, gold, kind === 'frog' ? 0.28 : 1.014);
        line(end, finished.placed, gold);
      }
    }
    if (t && !shift) {
      const current = points.find((p) => samePos(p.pos, t.pos));
      if (!current)
        try {
          checkChain(t);
        } catch (e) {
          problem = (e as Error).message;
        }
      const color = problem ? bad : good;
      if (!current || kind === 'frog') marker(t, color);
      if (!current && points[0] && kind === 'chain') line(pointCenter(points[0]), pointCenter(t), color);
      if (t.kind === 'arm') {
        const next = selectBinding(points, t).find((p) => samePos(p.pos, t.pos))!;
        text =
          (current ? pointName(current) + ' · ' : '') +
          (t.rule.first === t.rule.alternate
            ? (current ? '' : '右键选点 · ') + (t.mode === 'TAKE' ? '仅可取物' : '仅可投放')
            : '右键设为' + pointName(next)) +
          (current ? ' · 左键取消' : '') +
          (t.rule.type === 'create:saw' ? ' · 动力锯需转动' : '');
      } else if (t.kind === 'storage' && !t.frequency) {
        text =
          table()?.devices[at(t.pos)?.name ?? '']?.panel && !t.slot
            ? '对准已有仪表'
            : '右键选中，放置后共用新网络';
      } else if (current && kind === 'chain') text = '已选起点 · 右键另一台链轮连接 · 左键取消';
      else if (current && kind !== 'frog') text = '已选' + pointName(current) + ' · 左键取消';
      else text = kind === 'chain' && points.length ? '右键连接两台链轮' : '右键选' + pointName(t);
      text += ' · Shift＋右键贴面放置';
    } else if (b && face !== undefined) {
      const pos = shift && !t ? b.pos : beside(b.pos, face);
      if (points.length && kind !== 'chain') {
        problem = placementProblem(points, pos, table()!) ?? '';
        const center = new Vector3(...pos).addScalar(0.5);
        for (const p of points) line(pointCenter(p), center, problem ? bad : colors(p));
        if (!deps.walking()) mark(center, problem ? bad : good);
      }
      if (!points.length && !shift)
        text =
          kind === 'storage'
            ? '右键放置并新建仓储网络 · 指向已有设备可选网络'
            : kind === 'chain'
              ? '右键放置普通锁链 · 指向链轮可连接'
              : kind === 'display'
                ? '右键直接放置 · 要绑定，请先点显示屏、告示牌等目标'
                : '右键普通放置 · ' + bindingTips[kind];
      if (shift && b.state >= 0) text = t ? '贴面放置 · 保留目标方块' : '替换当前方块';
    }
    if (finished && !problem && (!b || finished.placed.equals(new Vector3(...b.pos).addScalar(0.5))))
      text =
        kind === 'chain'
          ? '锁链已连接'
          : kind === 'display'
            ? '已绑定显示目标 · 在游戏内设置显示内容'
            : kind === 'arm'
              ? '已绑定 ' + finished.ends.length + ' 个取放点'
              : '已绑定';
    if (points.length) text += ' · Esc 取消';
    if (problem) text = problem + ' · Esc 取消';
    if (strokes.length) layer.set(strokes, boxes);
    else layer.clear();
    viewer.requestDraw();
    return { text, bad: !!problem };
  }
  return {
    table,
    tool,
    target,
    choose,
    deselect,
    draw,
    clear,
    confirm,
    get points() {
      return points;
    },
    reset(saved: BindingPoint[] = []) {
      dismiss();
      points = saved.slice();
      clear();
    },
  };
}
