import test from 'node:test';
import assert from 'node:assert/strict';
import { hotbarWheel } from '../src/edit/hotbar-wheel.ts';
import { walkHelpPage } from '../src/edit/walk-help.ts';
import { batchToolName, currentKeys, saveKeys } from '../src/edit/shortcuts.ts';

const row = (page: ReturnType<typeof walkHelpPage>, keys: string) =>
  page.rows.find(([control]) => control === keys)?.[1];

test('漫游搭建在落脚、选材、单格与传送带阶段给出对应的鼠标操作', () => {
  const landing = walkHelpPage('landing', 'walking');
  assert.match(landing.tip, /虚拟地板/);
  assert.match(landing.tip, /两格/);
  const library = walkHelpPage('library', 'walking');
  assert.match(library.tip, /按 E 返回准星/);
  assert.match(row(library, 'B')!, /框选/);
  const hand = walkHelpPage('single', 'walking');
  assert.match(hand.tip, /底部亮框/);
  assert.match(hand.tip, /右键放置，左键拆除/);
  assert.equal(row(hand, 'B'), batchToolName);
  assert.match(row(hand, 'Shift + 右键')!, /替换/);
  const belt = walkHelpPage('belt', 'walking');
  assert.doesNotMatch(belt.tip, /右键放置/);
  assert.match(belt.tip, /起点.*终点/);
  assert.match(row(belt, '右键端轴')!, /延长/);
  assert.match(row(belt, 'Shift + 右键端轴')!, /缩短/);
  assert.match(row(belt, 'Esc')!, /取消起点/);
});

test('滚轮在手持材料时换格，拿出框选工具后不再提示滚轮换格', () => {
  for (const stage of [
    'single',
    'belt',
    'display',
    'arm',
    'chain',
    'frog',
    'postbox',
    'track',
    'storage',
  ] as const) {
    assert.match(row(walkHelpPage(stage, 'walking'), '滚轮 / 1～9')!, /切换快捷格/);
  }
  for (const stage of ['landing', 'library', 'empty', 'start', 'corner', 'resize', 'move'] as const) {
    assert.equal(row(walkHelpPage(stage, 'walking'), '滚轮 / 1～9'), undefined);
  }
});

test('滚轮逐格响应，触控板连续小幅滑动累计，换向或停顿后再次立即响应', () => {
  const read = hotbarWheel();
  let t = 0;
  const roll = (deltaY: number, deltaMode = 0) => read({ deltaY, deltaMode, timeStamp: (t += 10) });
  assert.deepEqual(
    [roll(-100), roll(-100), roll(120), roll(1, 1), roll(1, 2), roll(0)],
    [-1, -1, 1, 1, 1, 0]
  );
  t += 200;
  assert.deepEqual(
    [roll(3), roll(20), roll(20), roll(20), roll(1), roll(-2), roll(-4)],
    [1, 0, 0, 1, 0, -1, 0]
  );
  t += 200;
  assert.equal(roll(-1), -1);
});

test('框选工具区分空快捷格、两次定点与确认前预览，左键只重新选点', () => {
  assert.match(walkHelpPage('empty', 'walking').tip, /没有材料/);
  for (const [index, phase] of (['start', 'corner', 'resize'] as const).entries()) {
    const page = walkHelpPage(phase, 'walking');
    assert.ok(page.title.endsWith(index + 1 + '/3'));
    assert.doesNotMatch(JSON.stringify(page), /拆除|右键放置/);
    assert.match(row(page, '右键 / Enter')!, [/起点/, /另一角/, /预览/][index]);
    if (index > 0) assert.match(row(page, '左键')!, /重新选点/);
  }
  const resize = walkHelpPage('resize', 'flying'),
    move = walkHelpPage('move', 'flying');
  assert.match(resize.tip, /确认修改.*才生效/);
  for (const page of [resize, move]) {
    assert.match(page.tip, /连续滚动.*同一面/);
    assert.match(row(page, '按住 Shift')!, /转动视角.*锁定/);
  }
  assert.match(row(resize, '滚轮')!, /拉大/);
  assert.match(row(move, '滚轮')!, /移动整个选区/);
  assert.match(row(resize, 'Tab')!, /移动/);
  assert.match(row(move, 'Tab')!, /大小/);
});

test('飞行、穿墙和键盘锁定时同步提示，避免把浏览器快捷键当作安全的加速键', () => {
  const onFoot = walkHelpPage('single', 'walking', false);
  assert.match(row(onFoot, 'WASD')!, /Ctrl\+W/);
  const flying = walkHelpPage('single', 'flying', true);
  assert.match(row(flying, 'WASD')!, /加速/);
  assert.match(row(flying, '双击空格')!, /结束飞行/);
  const spectator = walkHelpPage('single', 'spectator');
  assert.equal(row(spectator, '双击空格'), undefined);
  assert.match(row(spectator, 'V')!, /移出方块/);
});

test('选材和框选的各阶段使用玩家保存的按键', () => {
  const old = currentKeys();
  try {
    saveKeys({ ...old, library: 'KeyG', box: 'KeyF', confirm: 'KeyJ', mode: 'KeyT' });
    assert.match(walkHelpPage('single', 'walking').tip, /按 G 选材/);
    assert.match(walkHelpPage('library', 'walking').tip, /按 G 返回/);
    assert.equal(row(walkHelpPage('single', 'walking'), 'F'), batchToolName);
    assert.ok(row(walkHelpPage('corner', 'walking'), '右键 / J'));
    assert.ok(row(walkHelpPage('resize', 'walking'), 'T'));
    assert.equal(row(walkHelpPage('resize', 'walking'), 'Tab'), undefined);
  } finally {
    saveKeys(old);
  }
});
