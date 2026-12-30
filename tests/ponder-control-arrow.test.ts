import assert from 'node:assert/strict';
import test from 'node:test';
import { GAUGE_SCALE, gaugePadding, MOTOR_NOTE } from '../src/kinetic-overlay.ts';
import { placeExplanation } from '../src/ponder/explanation.ts';
import { arrowPosition } from '../src/ponder/control-arrow.ts';
import { heldSlot, scrollDirection, visibleControl } from '../src/ponder/spotlight.ts';
import { recipeTreeTarget } from '../src/ponder/search.ts';
import { tasks } from '../src/ponder/tasks.ts';
import { volumes } from '../src/ponder/catalog.ts';
import { challengeHint } from '../src/ponder/hints.ts';

const top = { left: 860, top: 70, width: 96, height: 38 };

test('箭头从空白侧指向金框中心，贴边、底部、左右栏各自翻转', () => {
  assert.deepEqual(arrowPosition(top, 1366, 850), { x: 908, y: 114, angle: 0, scale: 1 });
  assert.deepEqual(arrowPosition({ ...top, top: 800 }, 1366, 850), { x: 908, y: 794, angle: 180, scale: 1 });
  assert.deepEqual(arrowPosition({ ...top, top: 345, left: 0 }, 1366, 850), {
    x: 102,
    y: 364,
    angle: -90,
    scale: 1,
  });
  assert.deepEqual(arrowPosition({ ...top, top: 345, left: 1270 }, 1366, 850), {
    x: 1264,
    y: 364,
    angle: 90,
    scale: 1,
  });
  assert.equal(arrowPosition({ ...top, width: 0 }, 1366, 850), undefined);
  assert.equal(arrowPosition({ ...top, height: 2 }, 1366, 850), undefined);
});

test('避让讲解栏和光标，密排时用短箭头保护相邻的选择框', () => {
  const panel = { left: 660, top: 110, width: 550, height: 180 };
  assert.equal(arrowPosition(top, 1366, 850, [panel])?.angle, 180);
  const xAxis = { left: 21, top: 218, width: 82, height: 36 };
  const crowded = [
    { left: 15, top: 169, width: 253, height: 45, weight: 3 },
    { left: 15, top: 215, width: 253, height: 42, weight: 3 },
    { left: 15, top: 260, width: 253, height: 110 },
  ];
  assert.deepEqual(arrowPosition(xAxis, 1366, 850, crowded), { x: 62, y: 260, angle: 0, scale: 0.6 });
  assert.equal(arrowPosition({ left: 0, top: 0, width: 130, height: 100 }, 130, 100), undefined);
});

test('同一动力源上方的标签和表盘不能因短窗口中的留白挤掉应力条', () => {
  for (const h of [320, 462, 614, 810, 1080]) {
    const unit = h / (2 * Math.tan(Math.PI / 8));
    const px = GAUGE_SCALE * unit;
    const between = -MOTOR_NOTE.centerY * MOTOR_NOTE.height * px;
    const pad = gaugePadding(unit);
    assert(pad > 0 && pad <= 2);
    assert(between > 0.03 * px + 4 * pad);
    if (h >= 810) assert.equal(pad, 2);
  }
});

test('思索讲解连到目标边缘，避开播放控件，兼顾四角、短屏和多目标比较', () => {
  const screen = { width: 1120, height: 550 };
  const player = { left: 292, top: 459, width: 536, height: 83 };
  const size = { width: 320, height: 82 };
  const cases = [
    [top],
    [{ ...top, left: 12, top: 4 }],
    [{ ...top, left: 1012, top: 502 }],
    [{ ...top, left: 438, top: 412 }],
    [
      { ...top, left: 406, top: 163 },
      { ...top, left: 668, top: 283 },
    ],
  ];
  for (const targets of cases) {
    const { box, lines } = placeExplanation(screen, size, targets, [player, ...targets]);
    assert(
      box.left >= 0 &&
        box.top >= 0 &&
        box.left + box.width <= screen.width &&
        box.top + box.height <= screen.height
    );
    assert(
      box.top + box.height <= player.top ||
        box.left + box.width <= player.left ||
        box.left >= player.left + player.width
    );
    assert.equal(lines.length, targets.length);
    for (const [i, target] of targets.entries()) {
      const { x, y } = lines[i].to;
      const dx = Math.abs((x - target.left) / target.width - 0.5),
        dy = Math.abs((y - target.top) / target.height - 0.5);
      assert(Math.abs(Math.max(dx, dy) - 0.5) < 1e-6);
    }
  }
  assert.deepEqual(placeExplanation(screen, size, [], [player]).lines, []);
  const old = { left: 590, top: 284, width: 300, height: 60 };
  assert.deepEqual(placeExplanation(screen, old, [], [player], old), { box: old, lines: [] });
  const moved = placeExplanation({ width: 480, height: 320 }, old, [], [], old);
  assert.deepEqual(moved.box, { ...old, left: 170, top: 250 });
  const result = { left: 900, top: 300, width: 110, height: 40 };
  const changed = placeExplanation({ width: 1200, height: 720 }, old, [result], [result], old);
  const { x, y } = changed.lines[0].to;
  assert(x >= result.left && x <= result.left + result.width);
  assert(y >= result.top && y <= result.top + result.height);
});

test('讲解优先放在弹窗外，不遮住同一窗口里的其他操作', () => {
  const modal = { left: 416, top: 182, width: 408, height: 314 };
  const action = { left: 432, top: 265, width: 376, height: 40 };
  const { box, lines } = placeExplanation(
    { width: 1240, height: 702 },
    { width: 334, height: 62 },
    [action],
    [modal]
  );
  assert(
    box.left + box.width <= modal.left ||
      box.left >= modal.left + modal.width ||
      box.top + box.height <= modal.top ||
      box.top >= modal.top + modal.height
  );
  assert.equal(lines.length, 1);
});

test('快捷格随当前选择变化，选材和中键吸取都要标出结果，配方与查看搜索不提示换材料', () => {
  const topics = new Set<string>();
  for (const id of volumes.flatMap((v) => v.pages)) {
    const { steps } = tasks(id, {} as never, {} as never);
    for (const step of steps) {
      const equips = step.mouse === 'middle' || step.selector.startsWith('[data-block-key=');
      assert.equal(
        step.observe === heldSlot,
        equips || (id === 'walk' && step.tip.includes('滚轮切换快捷格')),
        id + ' · ' + step.tip
      );
      if (equips) topics.add(id);
    }
  }
  assert.deepEqual([...topics].sort(), ['batch', 'edit', 'project', 'repair', 'walk']);
  assert.match(heldSlot, /aria-pressed=true/);
});

test('效率讲解在改回默认的同一步指向未指定的配方，不延迟到切换单位', () => {
  const { steps } = tasks('efficiency', {} as never, {} as never);
  const i = steps.findIndex((step) => step.words === '改回默认');
  assert.ok(i >= 0);
  assert.equal(steps[i].after?.selector, '#selection-efficiency .efficiency-recipe-head');
  assert.match(steps[i].after!.tip, /未指定/);
  assert.equal(steps[i + 1].after, undefined);
});

test('比较转速要能读到模拟结果与应力表，双源排障标出信号读数', () => {
  const power = tasks('power', {} as never, {} as never);
  const presets = power.steps.filter((step) => ['64', '128'].includes(step.words ?? ''));
  assert.equal(presets.length, 2);
  for (const step of presets) {
    assert.equal(step.observe, '.kinetic-sim-result');
    assert.ok(step.resultLabels?.some(([, kind]) => kind === 'stress'));
  }
  const dust = tasks('diagnostic', {} as never, {} as never);
  assert.equal(
    dust.steps.find((s) => s.subject === '灯旁的红石粉')?.observe,
    '#selection-roles .selection-reading'
  );
});

test('冲压线排障的第一步同时说明控件名称和任务', () => {
  const first = tasks('repair', {} as never, {} as never).steps[0];
  assert.equal(first.selector, '#kinetic-toggle');
  assert.match(first.tip, /彩虹调试.*马达/);
});

test('配方演示、跟练、挑战和提示指向同一种做法，同名产物的其他做法不算达成', (t) => {
  const controls = new Set<string>();
  Object.assign(globalThis, {
    document: { querySelectorAll: (s: string) => (controls.has(s) ? [{ getClientRects: () => [{}] }] : []) },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
  });
  for (const id of ['rate', 'recipe'] as const) {
    const lesson = tasks(id, {} as never, {} as never);
    const target = recipeTreeTarget(id);
    const selected = recipeTreeTarget(id, true);
    controls.clear();
    for (const selector of ['#library-recipes', '#recipe-book', '.rb-self', '.rt-amount', target])
      controls.add(selector);
    assert.equal(lesson.steps[4].selector, target);
    assert.match(target, id === 'rate' ? /create:pressing/ : /minecraft:stick/);
    assert.equal(lesson.steps[4].ok?.(), false);
    assert.equal(lesson.criteria[0][1](), false);
    assert.equal(challengeHint(id, true, 0).control, target);
    controls.delete(target);
    controls.add('#recipe-book .rb-nav button[title=返回物品列表]');
    assert.match(challengeHint(id, true, 0).control!, /返回物品列表/);
    controls.add(selected);
    assert.equal(lesson.steps[4].ok?.(), true);
    assert.equal(lesson.criteria[0][1](), true);
  }
});

test('滚动提示取决于整个按钮是否可见，兼容短屏、滚过头和小数像素', () => {
  assert.equal(scrollDirection(50, 250, 0, 520, 340, 36), '下');
  assert.equal(scrollDirection(50, 250, 60, 520, 280, 36), '下');
  assert.equal(scrollDirection(50, 250, 76, 520, 264.25, 36), undefined);
  assert.equal(scrollDirection(50, 250, 240, 520, 40, 36), '上');
  assert.equal(scrollDirection(50, 250, 250, 520, -30, 36), '上');
  assert.equal(scrollDirection(50, 520, 0, 520, 340, 36), undefined);
});
test('有尺寸的折叠控件也不能当箭头目标。按展开、找拉杆、再调压力板的顺序指引', (t) => {
  const shown = new Set([
    '#kinetic-toggle[aria-pressed=true]',
    '[data-mode=redstone][aria-checked=true]',
    '#signal-source-list summary',
  ]);
  const lever = '.signal-source-list input[type=checkbox][aria-label*="5, 1, 1"]';
  const plate = '.signal-source-list input[type=range][aria-label*="0, 1, 1"]';
  Object.assign(globalThis, {
    document: {
      querySelectorAll: (selector: string) => [
        { getClientRects: () => [{}], checkVisibility: () => shown.has(selector) },
      ],
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
  });
  assert.equal(visibleControl(lever), undefined);
  for (const topic of ['signals', 'diagnostic', 'redstone', 'dust', 'interlock'] as const)
    assert.equal(challengeHint(topic, true, 0).control, '#signal-source-list summary');
  shown.add(lever);
  shown.add(plate);
  assert.equal(challengeHint('diagnostic', true, 0).control, lever);
  assert.equal(challengeHint('diagnostic', false, 1).control, plate);
});
test('独立挑战按当前选区、复制内容和弹窗选项给提示，不能跳过选材和复制', (t) => {
  const controls = new Map([
    ['#edit-toggle[aria-pressed=true]', ''],
    ['#block-palette', ''],
  ]);
  Object.assign(globalThis, {
    document: {
      querySelectorAll: (s: string) =>
        controls.has(s) ? [{ getClientRects: () => [{}], value: controls.get(s) }] : [],
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
  });
  const work = { index: 0, held: 'minecraft:stone' };
  assert.equal(challengeHint('batch', true, 0, work).control, '#block-palette input[type=search]');
  work.held = 'create:andesite_casing';
  assert.equal(challengeHint('batch', true, 0, work).control, '.edit-open');
  controls.set('.edit-card', '');
  assert.equal(challengeHint('batch', true, 0, work).words, '框选整机');
  const whole = { min: [0, 0, 0], size: [4, 2, 3] };
  assert.equal(challengeHint('batch', true, 0, { ...work, activeRegion: whole }).control, '.edit-apply');
  const floorHint = (min: number[], size: number[]) =>
    challengeHint('batch', true, 0, { ...work, activeRegion: { min, size } });
  assert.equal(floorHint([0, 0, 0], [4, 1, 3]).control, '.edit-apply');
  assert.equal(floorHint([-1, -1, 0], [5, 2, 3]).control, '.edit-apply');
  assert.equal(floorHint([1, 1, 1], [1, 1, 1]).words, '框选整机');
  assert.equal(floorHint([1, 0, 0], [4, 1, 3]).words, '框选整机');
  assert.equal(challengeHint('copy', true, 0, { ...work, activeRegion: whole }).words, '框选单片…');
  const slice = { min: [0, 0, 0], size: [1, 2, 3] };
  assert.equal(
    challengeHint('copy', true, 0, { ...work, activeRegion: slice, copiedRegion: whole }).words,
    '复制'
  );
  assert.equal(
    challengeHint('copy', true, 0, { ...work, activeRegion: slice, copiedRegion: slice }).words,
    '粘贴…'
  );
  assert.equal(challengeHint('copy', false, 0, { ...work, index: 1 }).control, '#edit-undo');
});
test('软键盘平移可见区域后，讲解和失去目标的旧提示都留在屏内', () => {
  const screen = { left: 0, top: 256, width: 360, height: 350 };
  const old = { left: 20, top: 50, width: 300, height: 50 };
  const input = { left: 128, top: 355, width: 200, height: 38 };
  for (const targets of [[], [input]]) {
    const { box } = placeExplanation(screen, old, targets, [input], old);
    assert.ok(box.top >= screen.top + 10 && box.top + box.height <= screen.top + screen.height - 10);
    assert.ok(box.top + box.height <= input.top || box.top >= input.top + input.height);
  }
});
