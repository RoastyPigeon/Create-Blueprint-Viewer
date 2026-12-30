import type { Vec } from '../edit/region.ts';
export const tools = [
  { id: 'create:belt_connector', name: '传送带' },
  { id: 'create:mechanical_press', name: '动力冲压机' },
  { id: 'create:creative_motor', name: '创造马达' },
];
export interface Cue {
  chapter?: string;
  title: string;
  tip: string;
  seconds: number;
  actionAt?: number;
  // The number of complete editor operations at the start of this cue.
  built: number;
  item?: number;
  action: 'choose' | 'first' | 'place' | 'power' | 'export';
}
const introduction: Omit<Cue, 'seconds'>[] = [
  {
    chapter: '铺传送带',
    title: '选传送带',
    tip: '搜「传送带」或输入 csd，点选结果。看左上角亮起的快捷格，里面就是你手上的材料。按 1～9 换格。',
    built: 0,
    item: 0,
    action: 'choose',
  },
  {
    title: '定起点',
    tip: '右键点金色标记内的地板，定下传送带的第一端。',
    built: 0,
    item: 0,
    action: 'first',
  },
  {
    title: '连接另一端',
    tip: '沿同一排移出四格，在金色标记处点右键，连成五格传送带。按 Esc 可以重选起点。',
    built: 0,
    item: 0,
    action: 'place',
  },
  {
    chapter: '装冲压机',
    title: '选冲压机',
    tip: '在方块库把搜索词换成「动力冲压机」，点选这台机器。',
    built: 1,
    item: 1,
    action: 'choose',
  },
  {
    title: '对准带面',
    tip: '右键传送带中间一格的顶面。工作台会留出一格冲压空间。',
    built: 1,
    item: 1,
    action: 'place',
  },
  {
    chapter: '接入动力',
    title: '选动力源',
    tip: '搜索「创造马达」并选用。它适合在创造模式下试机。',
    built: 2,
    item: 2,
    action: 'choose',
  },
  {
    title: '驱动传送带',
    tip: '右键点带头朝向你的轴口，接上第一台马达。',
    built: 2,
    item: 2,
    action: 'place',
  },
  {
    title: '驱动冲压机',
    tip: '右键点冲压机侧面带灰色轴头的圆孔，接入第二台创造马达。第一台驱动传送带，第二台驱动冲压机。',
    built: 3,
    item: 2,
    action: 'place',
  },
  {
    chapter: '检查导出',
    title: '检查两路动力',
    tip: '点「彩虹调试」看两条动力线。要收料，在带尾前方高一格处放箱子，在朝带尾的一面装安山漏斗，箭头指向箱子。',
    built: 4,
    action: 'power',
  },
  {
    title: '导出蓝图',
    tip: '点「导出 NBT」，把副本放进同版本实例的 schematics 文件夹。在游戏蓝图桌选文件写入空白蓝图，先在创造世界放置试机。',
    built: 4,
    action: 'export',
  },
];

// Both players budget reading time from the text actually shown. A replaced
// caption needs its own reading interval, a persistent one can span the click.
export function cueTiming(step: {
  tip: string;
  extra?: string;
  read?: boolean;
  at?: unknown;
  value?: string;
  after?: { tip: string };
  labels?: unknown[];
  resultLabels?: unknown[];
}) {
  const units = (s: string) => (s.match(/[a-zA-Z]+|\d+(?:\.\d+)?|[^\s\p{P}]/gu) ?? []).length;
  const count = units(step.tip) + units(step.extra ?? '');
  const quick =
    count <= 8 &&
    !step.read &&
    !step.at &&
    !step.extra &&
    !step.labels?.length &&
    !step.resultLabels?.length &&
    step.value === undefined &&
    !step.after;
  const read = count / 5;
  const observe = step.labels?.length || step.resultLabels?.length || /\d/.test(step.tip) ? 2 : 1.5;
  const round = (s: number) => Math.ceil(s * 10) / 10;
  if (step.after) {
    const before = Math.max(2, round(read + 0.5));
    const seconds = round(before + Math.max(observe, units(step.after.tip) / 5 + 0.5));
    return { seconds, actionAt: before / seconds };
  }
  const seconds = quick ? Math.max(2.5, round(read + 1.3)) : Math.max(4, round(read + observe));
  return { seconds, actionAt: quick ? 0.6 : Math.min(0.68, 1 - observe / seconds) };
}

export const line: Cue[] = introduction.map((cue) => ({ ...cue, ...cueTiming(cue) }));
export function timings<T extends { seconds: number; chapter?: string; actionAt?: number }>(
  cues: readonly T[]
) {
  let duration = 0;
  const marks = cues.map((c) => {
    const mark = duration;
    // Accumulate to millisecond precision so decimal chapter boundaries stay seekable.
    duration = Math.round((duration + c.seconds) * 1000) / 1000;
    return mark;
  });
  function locate(time: number) {
    const value = Math.max(0, Math.min(time, duration));
    let index = 0;
    while (index + 1 < marks.length && value >= marks[index + 1]) index++;
    const fraction = (value - marks[index]) / cues[index].seconds;
    const cue = cues[index];
    const applied = fraction >= (cue.actionAt ?? 0.62);
    return { index, fraction, applied, cue };
  }
  const chapters = cues.flatMap((cue, i) =>
    cue.chapter ? [{ title: cue.chapter, index: i, start: marks[i] }] : []
  );
  return { duration, marks, locate, chapters };
}
export function timeline(cues: readonly Cue[]) {
  const time = timings(cues);
  return {
    ...time,
    locate(seconds: number) {
      const state = time.locate(seconds);
      return { ...state, built: state.cue.built + Number(state.applied && state.cue.action === 'place') };
    },
  };
}
export const track = timeline(line);
export function site(step: number, axis: 'x' | 'z') {
  // Use the actual press shaft. A vertical click normally produces a Z-axis press.
  const points: Record<number, [Vec, number]> = {
    1: [[0, -1, 0], 3],
    2: [[4, -1, 0], 3],
    4: [[2, 0, 0], 3],
    6: [[0, 0, 0], 5],
    7: [[2, 2, 0], axis === 'z' ? 5 : 1],
  };
  return points[step];
}
