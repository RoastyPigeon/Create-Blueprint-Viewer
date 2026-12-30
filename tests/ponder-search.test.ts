import assert from 'node:assert/strict';
import test from 'node:test';
import { BlockIndex, filterBlockNames } from '../src/block-index.ts';
import type { Block } from '../src/blueprint.ts';
import { loadPinyin, pinyinMatch } from '../src/pinyin.ts';
import { catalog } from '../src/ponder/catalog.ts';
import { example } from '../src/ponder/scenes.ts';
import { tasks } from '../src/ponder/tasks.ts';

test('思索中的搜索步骤按真实目标行判定，兼容首字母和多音字', async (t) => {
  await loadPinyin();
  const terms = new Map([
    ['安山机壳', ['asjk', 'anshanjike', 'anshanjiqiao']],
    ['传动杆', ['cdg', 'chuandonggan']],
    ['创造马达', ['czmd', 'chuangzaomada']],
    ['拉杆', ['lg', 'lagan']],
    ['铁板', ['tb', 'tieban']],
  ]);
  // The walk lesson also observes its mode button when building its steps.
  let field = '',
    target = '',
    value = '',
    shown = true,
    busy = false;
  const input = {
    get value() {
      return value;
    },
    getClientRects: () => [{}],
  };
  const row = { getClientRects: () => (shown ? [{}] : []), closest: () => (busy ? {} : null) };
  Object.assign(globalThis, {
    document: {
      getElementById: () => ({}),
      querySelectorAll: (s: string) => (s === field ? [input] : s === target ? [row] : []),
    },
    MutationObserver: class {
      observe() {}
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'MutationObserver');
  });
  const covered = [];
  for (const { id } of catalog) {
    const { steps } = tasks(id, {} as Parameters<typeof tasks>[1], {} as Parameters<typeof tasks>[2]);
    for (const [i, step] of steps.entries()) {
      if (!step.selector.includes('input[type=search]')) continue;
      covered.push(id);
      assert.ok(step.searchResult, id);
      assert.equal(step.searchResult, steps[i + 1].selector, id);
      assert.match(step.tip, /拼音|全拼/, id);
      assert.match(step.tip, /首字母/, id);
      field = step.selector;
      target = steps[i + 1].selector;
      assert.ok(step.ok);
      assert.ok(terms.has(step.value!), step.value);
      value = '';
      assert.equal(step.ok(), false);
      for (const term of terms.get(step.value!)!) {
        value = term;
        assert.ok(pinyinMatch(step.value!, term), term);
        assert.equal(step.ok(), true, term);
      }
      shown = false;
      assert.equal(step.ok(), false);
      shown = true;
      busy = true;
      assert.equal(step.ok(), false);
      busy = false;
    }
  }
  assert.deepEqual(covered.sort(), ['batch', 'edit', 'project', 'rate', 'recipe', 'repair', 'view', 'walk']);
});

test('查看按名称、拼音、首字母、ID、坐标定位同一个传动杆', async () => {
  await loadPinyin();
  const bp = example('view', 3955);
  const idx = new BlockIndex(bp, (s) => (s.name === 'create:shaft' ? '传动杆' : s.name));
  const expected = idx.search('0,1,0');
  assert.equal(expected.length, 1);
  for (const term of ['传动杆', 'CDG', 'chuandonggan', 'cdg create:', 'create:shaft', '0 / 1 / 0']) {
    assert.deepEqual(idx.search(term), expected, term);
  }
  for (const term of ['', 'zzzz', '0,0,999']) assert.deepEqual(idx.search(term), []);
});

test('按方块状态匹配拼音，保留原有顺序与隐藏列表的部分坐标检索', async () => {
  await loadPinyin();
  const rows: Block[] = Array.from({ length: 400 }, (_, i) => ({ state: i % 2, pos: [i, 0, 7] }));
  let reads = 0;
  const describe = (state: number) => {
    reads++;
    return { name: state ? '安山机壳' : '铁板', id: state ? 'create:andesite_casing' : 'create:iron_sheet' };
  };
  assert.deepEqual(
    filterBlockNames(rows, 'asjk', describe, true),
    rows.filter((b) => b.state === 1)
  );
  assert.equal(reads, 2);
  assert.deepEqual(filterBlockNames(rows, '381 / 0', describe, true), [rows[381]]);
  assert.deepEqual(filterBlockNames(rows, '381 / 0', describe), []);
});
