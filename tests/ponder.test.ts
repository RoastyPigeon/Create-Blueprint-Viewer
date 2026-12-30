import { test } from 'node:test';
import assert from 'node:assert/strict';
import { targetFace } from '../src/ponder/target.ts';
import { line, track, site, tools, timeline, timings, cueTiming } from '../src/ponder/lesson.ts';
import { NetworkAnalysis } from '../src/debug/network-analysis.ts';
import { blankBlueprint } from '../src/edit/blank.ts';

test('思索逐段切换和反向拖动均指向已完成的操作数', () => {
  assert.equal(track.locate(-1).index, 0);
  assert.equal(track.locate(track.duration + 3).index, line.length - 1);
  assert.deepEqual(
    [9, 1, 7, 3, 5, 0].map((i) => track.locate(track.marks[i]).built),
    [4, 0, 3, 1, 2, 0]
  );
  for (const [i, mark] of track.marks.entries()) {
    const start = track.locate(mark);
    assert.equal(start.index, i);
    assert.equal(start.applied, false);
    if (i > 0) assert.equal(start.built, track.locate(mark - 0.01).built);
    if (start.cue.item !== undefined) assert.ok(tools[start.cue.item].id);
    if (['first', 'place'].includes(start.cue.action)) assert.ok(site(i, 'z'));
  }
});
test('练习选两端地板和中段带面，冲压机马达跟随实际轴向', () => {
  assert.deepEqual(site(1, 'z'), [[0, -1, 0], 3]);
  assert.deepEqual(site(2, 'z'), [[4, -1, 0], 3]);
  assert.deepEqual(site(4, 'z'), [[2, 0, 0], 3]);
  assert.deepEqual(site(7, 'z'), [[2, 2, 0], 5]);
  assert.deepEqual(site(7, 'x'), [[2, 2, 0], 1]);
});
test('章节按任务起点定位，讲解时长改变后不沿用固定秒数', () => {
  assert.deepEqual(
    track.chapters.map((c) => c.start),
    [0, 3, 5, 8].map((i) => track.marks[i])
  );
  const changed = timeline(line.map((c, i) => (i === 0 ? { ...c, seconds: c.seconds + 2 } : c)));
  assert.deepEqual(
    changed.chapters.map((c) => c.start),
    track.chapters.map(({ start }, i) => (i === 0 ? 0 : start + 2))
  );
  for (const chapter of changed.chapters) assert.equal(changed.locate(chapter.start).index, chapter.index);
});
test('演示和练习共用带面及轴端，目标平面不落到背后地板', () => {
  for (const [step, axis, center] of [
    [1, 'z', [0.5, 0, 0.5]],
    [4, 'z', [2.5, 13 / 16, 0.5]],
    [6, 'z', [0.5, 0.5, 1]],
    [7, 'z', [2.5, 2.5, 1]],
    [7, 'x', [3, 2.5, 0.5]],
  ] as const) {
    const [pos, side] = site(step, axis);
    const face = targetFace(pos, side, step === 4 || step === 6 ? 'create:belt' : undefined);
    assert.deepEqual(face.center.toArray(), center);
    const dim = Math.floor(side / 2);
    for (const edge of face.edges) assert.equal(edge.getComponent(dim), center[dim]);
  }
});
test('红石引导临时试开关不写入草稿，退出只恢复原有模拟输入', () => {
  const analysis = new NetworkAnalysis();
  const a = { state: 0, pos: [1, 2, 3] as [number, number, number] },
    b = { state: 0, pos: [4, 5, 6] as [number, number, number] };
  const value = { enabled: true, strength: 6 };
  analysis.setSignal(a, value);
  const before = analysis.snapshotInputs();
  const finish = analysis.previewSignals();
  analysis.setSignal(a, { enabled: false, strength: 0 });
  analysis.setSignal(b, value);
  assert.equal(analysis.signalOverrides.size, 2);
  assert.deepEqual(analysis.snapshotInputs(), before);
  assert.equal(finish(), true);
  assert.deepEqual([...analysis.signalOverrides], [[a, value]]);
  const stale = analysis.previewSignals();
  analysis.reset();
  assert.equal(stale(), false);
  assert.equal(analysis.signalOverrides.size, 0);
});
test('继续草稿只按坐标恢复输入，不持有上次的方块引用，缺失的目标跳过', () => {
  const old = new NetworkAnalysis();
  old.simulation = { source: { pos: [1, 0, 0], state: 0 }, face: 'south', rpm: -64 };
  const signal = { enabled: true, strength: 7 };
  old.setSignal({ pos: [0, 0, 0], state: 1 }, signal);
  old.setSignal({ pos: [2, 0, 0], state: 1 }, signal);
  const saved = structuredClone(old.snapshotInputs());
  const bp = blankBlueprint('test', 3955);
  bp.size = [2, 1, 1];
  bp.blocks = [
    { pos: [0, 0, 0], state: 1 },
    { pos: [1, 0, 0], state: 0 },
  ];
  const fresh = new NetworkAnalysis();
  fresh.resumeInputs(bp, (p) => bp.blocks[p[0]], saved);
  assert.equal(fresh.simulation?.source, bp.blocks[1]);
  assert.equal(fresh.simulation?.rpm, -64);
  assert.equal(fresh.signalOverrides.size, 1);
  assert.deepEqual(fresh.signalOverrides.get(bp.blocks[0]), signal);
});

test('读说明、短导航和操作后换文案分别留时间', () => {
  const short = cueTiming({ tip: '切到「物流」。' });
  assert.ok(short.seconds >= 2.5 && short.seconds <= 3);
  assert.ok(line[7].seconds >= 9);
  const tip = '请先看右边的信息卡，然后把选中的配方改回默认。';
  const after = { tip: '这个配方已清除，现在按常见配方的时长计算。' };
  const result = cueTiming({ tip, after });
  const split = result.seconds * result.actionAt;
  assert.ok(split >= 4 && result.seconds - split >= 4);
  assert.equal(timings([result]).locate(split - 0.02).applied, false);
  assert.equal(timings([result]).locate(split + 0.02).applied, true);
});
test('专项演示按时长分章，暂停拖动时能区分点击前后', () => {
  const time = timings([
    { chapter: '准备', seconds: 3.4 },
    { seconds: 5.15 },
    { chapter: '验证', seconds: 4 },
  ]);
  assert.deepEqual(
    time.chapters.map((c) => c.index),
    [0, 2]
  );
  assert.equal(time.locate(2).applied, false);
  assert.equal(time.locate(3.2).applied, true);
  assert.equal(time.locate(time.chapters[1].start).index, 2);
  assert.equal(time.locate(time.duration).applied, true);
  assert.equal(time.locate(1).index, 0);
});
