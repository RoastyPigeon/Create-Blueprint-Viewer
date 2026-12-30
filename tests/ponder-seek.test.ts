import test from 'node:test';
import assert from 'node:assert/strict';
import { scrubber, committed } from '../src/ponder/seek.ts';
import { timings } from '../src/ponder/lesson.ts';
import { tasks } from '../src/ponder/tasks.ts';
import { example } from '../src/ponder/scenes.ts';
import { redstoneGraph } from '../src/redstone-graph.ts';

const steps = [{ read: false }, { read: true }, { read: false }, { read: false }];
const { locate } = timings(steps.map(() => ({ seconds: 10 })));

test('演示切到练习时取消排队的跳转，返回演示后仍可定位', async () => {
  const actions: number[] = [];
  const bar = scrubber(steps, async () => {}, async (i) => {
    actions.push(i);
    return true;
  });
  bar.seek(40, true);
  bar.cancel();
  assert.equal(await bar.flush(0, false, locate), undefined);
  assert.deepEqual(actions, []);
  bar.seek(15, true);
  assert.equal((await bar.flush(0, false, locate))?.index, 1);
  assert.deepEqual(actions, [0]);
});

test('在点击前后和纯讲解之间拖动，不重复触发已执行的开关', async () => {
  const actions: number[] = [];
  const bar = scrubber(
    steps,
    async () => {
      actions.push(-1);
    },
    async (i) => {
      actions.push(i);
      return true;
    }
  );
  assert.equal(committed(steps, 2, false), 1);
  bar.seek(26.1, true);
  await bar.flush(0, false, locate);
  assert.deepEqual(actions, [0]);
  bar.seek(18, true);
  await bar.flush(2, false, locate);
  assert.deepEqual(actions, [0]);
  bar.seek(26.3, true);
  await bar.flush(1, false, locate);
  assert.deepEqual(actions, [0, 2]);
  bar.seek(26.1, false);
  const paused = await bar.flush(2, true, locate);
  assert.deepEqual(actions, [0, 2, -1, 0]);
  assert.equal(paused?.paused, false);
  assert.equal(paused?.applied, false);
});

test('异步编辑期间继续拖动，按最新位置还原，跳过中间请求', async () => {
  const actions: number[] = [];
  const bar = scrubber(
    steps,
    async () => {
      actions.push(-1);
    },
    async (i) => {
      actions.push(i);
      if (i === 2) {
        bar.seek(39, false);
        bar.seek(8, true);
      }
      return true;
    }
  );
  bar.seek(40, true);
  const result = await bar.flush(0, false, locate);
  assert.equal(result?.time, 8);
  assert.equal(result?.paused, true);
  assert.equal(result?.applied, true);
  assert.deepEqual(actions, [0, 2, -1, 0]);
  assert.equal(bar.requested, undefined);
});

test('控件尚未就绪时停止在失败动作，不能越过它继续修改状态', async () => {
  const actions: number[] = [];
  const bar = scrubber(
    steps,
    async () => {},
    async (i) => {
      actions.push(i);
      return i !== 2;
    }
  );
  bar.seek(40, true);
  const result = await bar.flush(0, false, locate);
  assert.equal(result?.error, true);
  assert.equal(result?.index, 2);
  assert.deepEqual(actions, [0, 2]);
});

test('红石课第 5 步的标记与两版示例实际显示的金色信号源一致', () => {
  const step = tasks('redstone', {} as Parameters<typeof tasks>[1], {} as Parameters<typeof tasks>[2])
    .steps[4];
  assert.match(step.tip, /金色/);
  assert.ok(step.read);
  const targets = step
    .labels!.map(([, symbol, pos]) => {
      assert.equal(symbol, 'source');
      return pos!.join();
    })
    .sort();
  assert.equal(targets.length, 2);
  for (const version of [3465, 3955]) {
    const graph = redstoneGraph(example('redstone', version));
    assert.deepEqual(targets, [...graph.sources].map((b) => b.pos.join()).sort());
  }
});
