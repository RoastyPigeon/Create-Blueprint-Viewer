import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp, viewerConfig } from '../server.mjs';
import { createHash } from 'node:crypto';

test('clean installation lists presets offline and exposes only pinned downloads on demand', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'viewer-release-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sha256 = createHash('sha256').update('test').digest('hex');
  const file = { name: 'test', url: 'https://example.invalid/test', sha256, size: 4 };
  const profiles = ['mc1201', 'mc1211'].map((id) => ({ id, version: id, resources: [file], language: file }));
  await writeFile(path.join(dir, 'presets.json'), JSON.stringify({ profiles }));
  const request = globalThis.fetch;
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', (url: string) => {
    urls.push(url);
    return Promise.resolve(new Response('test'));
  });
  const server = createApp(await viewerConfig(dir), 4261);
  await new Promise<void>((resolve) => server.listen(4261, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = 'http://127.0.0.1:4261';
  const catalog = await (await request(base + '/api/catalog?default=latest')).json();
  assert.equal(catalog.id, 'mc1211');
  assert.equal(catalog.hasSchematicsDirectory, false);
  assert.equal(catalog.schematicsDirectory, undefined);
  assert.match(catalog.installation, /^[a-f0-9]{64}$/);
  assert.deepEqual(catalog.blueprints, []);
  assert.equal((await request(base + '/api/resource/999')).status, 404);
  assert.deepEqual(urls, []);
  for (const f of [catalog.resources[0], catalog.language]) {
    assert.equal(f.sha256, sha256);
    assert.equal(await (await request(base + f.urls[0])).text(), 'test');
  }
  assert.deepEqual(urls, [file.url, file.url]);
  await writeFile(path.join(dir, 'local.config.json'), JSON.stringify({ version: 'local' }));
  assert.equal((await viewerConfig(dir)).version, 'local');
  await writeFile(path.join(dir, 'bundled.config.json'), JSON.stringify({ profiles: [{ id: 'bundle' }] }));
  assert.equal((await viewerConfig(dir)).profiles[0].id, 'bundle');
});
