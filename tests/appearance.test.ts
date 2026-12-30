/** [测] 查看器外观
 * 查: 状态没保住 | 纯逻辑 | 持久 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blueprintFrames, blueprintKeystrokes, glowSequence, readoutCells, readoutInterval, segmentMasks} from '../src/readouts.ts';
import {themeFor, themes} from '../src/appearance.ts';
import {peelTime, visibleCopperText} from '../src/copper-readout.ts';

test('copper wind travels left to right with an uneven edge and time for the last flakes', () => {
  for (const y of [-.5,0,.5]) {
    const times = [0,.25,.5,.75,1].map(x=>peelTime(x,y));
    assert.ok(times[0] > 0 && times[4] + .25 < 1);
    assert.deepEqual(times, [...times].sort((a,b)=>a-b));
  }
  assert.notEqual(peelTime(.5,-.25),peelTime(.5,.25));
});

test('copper wind keeps the visible filename intact and fits an ellipsis before clipping', () => {
  const measure = (value:string) => Array.from(value).length;
  assert.equal(visibleCopperText('64倍动力锯',6,measure),'64倍动力锯');
  assert.equal(visibleCopperText('锯💡切割.nbt',3,measure),'锯💡…');
});

test('first visit or invalid preferences use blueprint, existing themes survive reload', () => {
  for (const id of Object.keys(themes)) assert.equal(themeFor(id), id);
  for (const stale of [null, '', 'unknown', 'toString', '__proto__']) {
    assert.equal(themeFor(stale), 'blueprint');
  }
});

/** [测] 读数动效
 * 查: 画面表现 | 纯逻辑 | 持久 */
test('rolls six preceding digits without changing cell width or cycling punctuation', () => {
  assert.equal(glowSequence('2', 0, true).join(''), '678901');
  assert.equal(glowSequence('0', 1, true).join(''), '456789');
  assert.equal(glowSequence('锯', 2, false).length, 5);
  assert.deepEqual(glowSequence('·', 0, false), []);
  assert.deepEqual(glowSequence('💡', 1, false), []);
});

test('split flaps align units, keep unchanged digits still and preserve Unicode', () => {
  assert.deepEqual(readoutCells('09', '08', true).map(c => c.changed), [false,true]);
  assert.deepEqual(readoutCells('100', '99', true).map(c => c.before), [' ','9','9']);
  assert.equal(readoutCells('9', '10', true)[0].before, '0');
  assert.equal(readoutCells('💡锯', '💡切', false).length, 2);
});

test('filename changes retain old glyphs by position and start extra cells blank', () => {
  const cells = readoutCells('A站-💡1', '工业园💡', false);
  assert.deepEqual(cells.map(c => c.before), ['工','业','园','💡',' ']);
  assert.deepEqual(cells.map(c => c.changed), [true,true,true,false,true]);
  assert.deepEqual(readoutCells('车站','A站-💡1',false).map(c => c.before), ['A','站']);
});

test('theme labels change without invalidating saved preferences', () => {
  assert.deepEqual(Object.keys(themes), ['blueprint','andesite','copper','brass','rail','classic']);
  assert.deepEqual(Object.values(themes), ['蓝图风格','安山风格','铜绿风格','黄铜风格','列车风格','经典风格']);
});

test('long titles keep a separate start time for every visible cell', () => {
  for (const kind of ['brass','andesite','blueprint'] as const) {
    const ms = readoutInterval(kind, 65);
    assert.ok(ms > 0 && 64*ms < 1500);
  }
});
test('blueprint text and numeric readouts share a full gold cell and restore their host colours', () => {
  const text = blueprintFrames(true), number = blueprintFrames(false);
  const pulse = (frames:Keyframe[]) => frames.find(f => f.opacity === 1 && f.backgroundColor);
  assert.equal(text[0].opacity, 0);
  assert.equal(number[0].opacity, 1);
  for (const frames of [text, number]) {
    assert.equal(pulse(frames)?.backgroundColor, '#976e34');
    assert.equal(pulse(frames)?.color, '#fff2ba');
    assert.equal(frames.at(-1)?.backgroundColor, undefined);
  }
});

test('blueprint typing pauses at separators and has only one active letter', () => {
  const keys = blueprintKeystrokes(Array.from('车站-64倍'));
  assert.ok(keys[3].delay - keys[2].delay > keys[2].duration);
  assert.ok(keys[3].duration < keys[0].duration);
  const long = blueprintKeystrokes(Array.from('传动-64倍'.repeat(20)));
  assert.equal(long[0].delay, 0);
  for (const [i, key] of long.entries()) {
    assert.ok(key.duration > 0);
    assert.ok(key.delay + key.duration <= (long[i+1]?.delay ?? 1500));
  }
  assert.deepEqual(blueprintKeystrokes([]), []);
});

test('rail digits light the expected segments and remain distinguishable', () => {
  assert.equal(new Set(segmentMasks).size,10);
  assert.deepEqual(segmentMasks.map(m=>m.toString(2).replaceAll('0','').length),[6,2,5,5,4,5,6,3,7,6]);
});
