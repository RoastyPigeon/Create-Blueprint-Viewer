// [测] 导入资源单份缓存。文件切片、覆盖、附属顺序与清理。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeImports,
  encodeImports,
  mergeImports,
  readImports,
  removeImports,
  writeImports,
} from '../src/session/import-file.ts';

const pack = new File(['abc'], '整合包.zip');
const addon = new File(['xyz'], '附属.JAR');

test('recover compressed bytes in order with a separate identity for each import', async () => {
  const files = [pack, addon];
  const first = encodeImports(files, 'mc1211');
  const copy = await decodeImports(first.data);
  assert.equal(copy.id, first.id);
  assert.notEqual(copy.id, encodeImports(files, 'mc1211').id);
  assert.equal(copy.builtin, 'mc1211');
  assert.equal(copy.size, first.data.size);
  assert.deepEqual(
    copy.files.map((f) => f.name),
    files.map((f) => f.name)
  );
  assert.deepEqual(await Promise.all(copy.files.map((f) => f.text())), ['abc', 'xyz']);
});

test('latest same-name import wins and moves to the end without another copy', async () => {
  const replacement = new File(['updated'], addon.name);
  const other = new File(['more'], '补充.zip');
  const merged = mergeImports([pack, addon], [other, replacement]);
  assert.deepEqual(
    merged.map((f) => f.name),
    [pack.name, other.name, addon.name]
  );
  assert.equal(merged.at(-1), replacement);
});

test('ignore invalid directories, truncated or excess bytes and unsupported payloads', async () => {
  const { data } = encodeImports([pack]);
  for (const invalid of [
    data.slice(0, 2),
    data.slice(0, -1),
    new Blob([data, 'x']),
    new Blob([new Uint8Array(4).fill(255)]),
    encodeImports([new File(['a'], 'x.nbt')]).data,
  ]) {
    await assert.rejects(decodeImports(invalid));
  }
  assert.throws(() => encodeImports([]));
});

test('successive writes use one file, including a smaller replacement; clearing twice is safe', async () => {
  const records = new Map<string, Blob>();
  let fail = false,
    aborted = false;
  const missing = () => new DOMException('gone', 'NotFoundError');
  const dir = {
    async getFileHandle(name: string, opts?: { create?: boolean }) {
      if (!records.has(name) && !opts?.create) throw missing();
      return {
        getFile: async () => records.get(name),
        async createWritable() {
          let tmp: Blob;
          return {
            async write(data: Blob) {
              if (fail) throw new DOMException('full', 'QuotaExceededError');
              tmp = data;
            },
            async close() {
              records.set(name, tmp);
            },
            async abort() {
              aborted = true;
            },
          };
        },
      };
    },
    async removeEntry(name: string) {
      if (!records.delete(name)) throw missing();
    },
  } as unknown as FileSystemDirectoryHandle;
  assert.equal(await readImports(dir), undefined);
  const before = await writeImports(dir, [pack, addon]);
  const after = await writeImports(dir, [addon]);
  assert.ok(before.size > after.size);
  assert.equal(records.size, 1);
  assert.equal([...records.values()][0].size, after.size);
  assert.equal((await readImports(dir))?.id, after.id);
  fail = true;
  await assert.rejects(writeImports(dir, [pack]), { name: 'QuotaExceededError' });
  assert.ok(aborted);
  await removeImports(dir);
  await removeImports(dir);
  assert.equal(records.size, 0);
});
