import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalog, volumes } from '../src/ponder/catalog.ts';
import { courseRecords } from '../src/ponder/course-records.ts';

test('通关记录按页保存，清空目录只移除当前课程的通关标记', () => {
  const keep = new Map([
    ['ponder.press', '{"step":4,"practice":true}'],
    ['ponder.last', 'edit'],
    ['blueprint-viewer.theme', 'copper'],
    ['side-width', '550'],
    ['ponder.done.unrelated', '1'],
  ]);
  const data = new Map(keep);
  const records = courseRecords({
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  });
  const pages = volumes.flatMap((volume) => volume.pages);
  assert.equal(pages.length, catalog.length);
  assert.equal(records.finished().size, 0);
  for (const id of pages) records.record(id);
  records.record('edit');
  assert.deepEqual(records.finished(), new Set(catalog.map((c) => c.id)));
  records.clear(records.finished());
  assert.equal(records.finished().size, 0);
  assert.deepEqual(data, keep);
  records.record('edit');
  assert.deepEqual([...records.finished()], ['edit']);
});
