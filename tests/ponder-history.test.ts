import { test } from 'node:test';
import assert from 'node:assert/strict';
import { practiceHistory } from '../src/ponder/practice-history.ts';
import { itemMatches } from '../src/item-search.ts';

test('练习只记录真正落下的编辑，连续撤销、重做、分支重录和重试不混用', () => {
  const edits = practiceHistory();
  edits.record(0, 0, 0);
  assert.equal(edits.step('undo', 0), undefined);
  edits.record(3, 0, 1);
  edits.record(4, 1, 1);
  edits.record(6, 1, 2);
  assert.equal(edits.step('undo', 2), 6);
  assert.equal(edits.step('undo', 1), 3);
  assert.equal(edits.step('redo', 0), 4);
  assert.equal(edits.step('redo', 1), 7);
  edits.record(8, 1, 2);
  assert.ok(!edits.canRedo(1));
  assert.equal(edits.step('undo', 2), 8);
  edits.reset();
  edits.record(11, 3, 4);
  assert.equal(edits.step('undo', 1), undefined);
  assert.equal(edits.step('undo', 4), 11);
});

test('方块搜索接收玩家常用叫法，只匹配指定物品，显示名和 ID 原样可查', () => {
  for (const [id, official, nickname] of [
    ['create:cogwheel', '齿轮', '小齿轮'],
    ['create:gearbox', '十字齿轮箱', '变速箱'],
    ['create:shaft', '传动杆', '传动轴'],
    ['create:mechanical_press', '动力冲压机', '辊压机'],
  ]) {
    const text = id + ' ' + official;
    for (const query of [official, nickname, id]) assert.ok(itemMatches(id, text, official, query), query);
    assert.ok(!itemMatches('addon:other', text, official, nickname));
  }
});
