import test from 'node:test';
import assert from 'node:assert/strict';
import { guidePage, guideSteps, returnFromVisit, type Hint } from '../src/ponder/guide-steps.ts';

test('选中方块、打开菜单和选范围都计入步骤，未操作时也能逐步翻阅', () => {
  let selected = false,
    opened = false;
  const steps = guideSteps([
    ['#edit-toggle', '退出编辑', () => true, 'access'],
    ['canvas', '选中方块', () => selected || opened, 'pick'],
    ['#selected-actions', '打开菜单', () => opened, 'pick'],
    ['.block-menu', '选范围', undefined, 'pick'],
  ]);
  assert.equal(steps.length, 3);
  for (const page of [0, 1, 2, 1, 0]) assert.deepEqual(guidePage(steps, page, false), { page, action: 0 });
  selected = true;
  assert.deepEqual(guidePage(steps, 1, true), { page: 1, action: 1 });
  assert.deepEqual(guidePage(steps, 0, false), { page: 0, action: 0 });
  opened = true;
  assert.deepEqual(guidePage(steps, 2, true), { page: 2, action: 2 });
  selected = false;
  assert.deepEqual(guidePage(steps, 1, true), { page: 2, action: 2 });
  assert.deepEqual(guidePage(steps, 1, false), { page: 1, action: 1 });
  selected = true;
  opened = false;
  assert.deepEqual(guidePage(steps, 2, false), { page: 2, action: 1 });
});

test('只有进入时已满足的界面操作可省略，说明和有完成条件的步骤都能返回', () => {
  let active = false;
  const source: Hint[] = [
    ['#open', '打开蓝图', () => active, 'access'],
    ['#view', '观察', undefined, 'read'],
    ['#field', '操作', () => active, 'pick'],
    ['#out', '查看结果'],
  ];
  const steps = guideSteps(source);
  assert.equal(steps.length, 4);
  assert.deepEqual(guidePage(steps, 3, false), { page: 3, action: 0 });
  active = true;
  assert.deepEqual(guidePage(steps, 1, true), { page: 1, action: 1 });
  assert.deepEqual(guidePage(steps, 2, false), { page: 2, action: 2 });
  assert.deepEqual(guidePage(steps, 0, false), { page: 0, action: 0 });
  assert.equal(steps.length, 4);
  assert.deepEqual(guideSteps(source), source.slice(1));
});

test('从引导进入漫游，退出且渲染结束后只返回一次，取消后不再弹出', (t) => {
  let walking = true,
    busy = false,
    calls = 0;
  const control = { isConnected: true, getAttribute: () => String(walking) } as unknown as HTMLElement;
  let notify: (() => void) | undefined, frame: (() => void) | undefined;
  const browser = {
    document: { getElementById: () => ({}), querySelector: () => null },
    window: new EventTarget(),
    MutationObserver: class {
      constructor(onChange: () => void) {
        notify = onChange;
      }
      observe() {}
      disconnect() {
        notify = undefined;
      }
    },
    requestAnimationFrame(fn: () => void) {
      frame = fn;
      return 1;
    },
    cancelAnimationFrame() {
      frame = undefined;
    },
  };
  Object.assign(globalThis, browser);
  t.after(() => {
    for (const key of Object.keys(browser)) Reflect.deleteProperty(globalThis, key);
  });
  const watch = () =>
    returnFromVisit(
      control,
      () => busy,
      () => calls++
    );
  watch();
  notify?.();
  assert.equal(Boolean(frame), false);
  walking = false;
  busy = true;
  notify?.();
  assert.equal(Boolean(frame), false);
  busy = false;
  notify?.();
  notify?.();
  assert.equal(calls, 0);
  frame?.();
  assert.equal(calls, 1);
  assert.equal(Boolean(notify), false);
  const cancel = watch();
  notify?.();
  cancel();
  frame?.();
  assert.equal(calls, 1);
  assert.equal(Boolean(notify), false);
});
