// [测] 拼音搜索
// 查: 规则算错 | 纯逻辑 | 持久
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadPinyin,parsePinyin,pinyinMatch,textMatches} from '../src/pinyin.ts';

test('full pinyin, initials and mixes match a run of the name', async () => {
  await loadPinyin();
  for (const q of ['lieyan', 'ly', 'lyan', 'liey', 'dangaopei', 'dgp', 'yandan', 'gaop']) assert.ok(pinyinMatch('烈焰蛋糕胚', q), q);
  for (const q of ['lyx', 'pei2', 'yanlie', 'x']) assert.ok(!pinyinMatch('烈焰蛋糕胚', q), q);
  // Every reading of a polyphone counts; latin parts match themselves.
  assert.ok(pinyinMatch('重型齿轮', 'zhongxing')); assert.ok(pinyinMatch('重型齿轮', 'chongxing'));
  assert.ok(pinyinMatch('铁板 II', 'tbii'));
  assert.ok(pinyinMatch('绿宝石', 'lvbs'));
});

test('search terms try the text first, then pinyin on the name', async () => {
  await loadPinyin();
  assert.ok(textMatches('烈焰蛋糕胚 create:blaze_cake_base', '烈焰蛋糕胚', 'blaze'));
  assert.ok(textMatches('烈焰蛋糕胚 create:blaze_cake_base', '烈焰蛋糕胚', 'lydg'));
  assert.ok(!textMatches('stone minecraft:stone', 'Stone', 'st0'));
});

test('the table parser keeps every reading of a character', () => {
  const t = parsePinyin('chong重虫 zhong重中');
  assert.deepEqual(t.get('重'), ['chong', 'zhong']); assert.deepEqual(t.get('中'), ['zhong']);
});
