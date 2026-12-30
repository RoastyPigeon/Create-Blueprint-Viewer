import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { TextureSources } from '../src/scene/texture-sources.ts';
import { serveAsset, isBuildAsset } from '../feedback/asset-cache.mjs';
import type { Resources } from '../src/resources.ts';

test('cache only content-addressed build assets, never a fallback, error or private response', async () => {
  for (const file of [
    '/',
    '/index.html',
    '/assets/app.js',
    '/assets/app-12345678.json',
    '/ponder-check.js',
    '/api/asset-12345678.js',
    '/downloads/name-12345678.jar',
  ])
    assert.equal(isBuildAsset(file), false);
  for (const file of ['/assets/style-ab12_CD-.css', '/assets/three-XysrER-1.js'])
    assert.ok(isBuildAsset(file));
  const request = new Request('https://example.com/assets/vendor-12345678.js');
  async function run(init: ResponseInit) {
    const response = new Response('chunk', init);
    return serveAsset(request, { fetch: async () => response });
  }
  const chunk = await run({ headers: { 'Content-Type': 'text/javascript' } });
  assert.match(chunk.headers.get('Cache-Control')!, /immutable/);
  assert.equal(await chunk.text(), 'chunk');
  for (const init of [
    { status: 404 },
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    { headers: { 'Set-Cookie': 'id=1' } },
  ])
    assert.equal((await run(init)).headers.get('Cache-Control'), null);
});

function fakePixels(side = 16) {
  return { source: { width: side, height: side } as HTMLCanvasElement, cutout: false };
}
test('lesson texture reuse requires both original texture and frame metadata, and ignores late results', async () => {
  const sources = new TextureSources(async () => fakePixels());
  const files = new Map<string, Uint8Array>();
  const res = { files } as Resources;
  const bytes = new Uint8Array([1]);
  const load = () => sources.read(res, 'demo', bytes);
  const first = await load();
  assert.equal(first, await load());
  files.set('demo.mcmeta', new Uint8Array());
  const next = await load();
  assert.notEqual(first, next);
  assert.equal(next, await load());
  files.delete('demo.mcmeta');
  assert.notEqual(next, await load());
  assert.notEqual(await load(), await sources.read(res, 'demo', bytes.slice()));
  const late = load();
  sources.clear();
  assert.notEqual(await late, await load());
});
test('texture LRU respects count and decoded-byte limits', async () => {
  const cache = new TextureSources(async (_, path) =>
    fakePixels(path === 'big' ? 2048 : path.startsWith('medium') ? 1024 : 16)
  );
  const bytes = new Uint8Array();
  const load = (key: string) => cache.read({ files: new Map() } as Resources, key, bytes);
  const hot = await load('0'),
    cold = await load('1');
  for (let i = 2; i < 128; i++) await load(String(i));
  assert.equal(hot, await load('0'));
  await load('128');
  assert.notEqual(cold, await load('1'));
  const one = await load('medium');
  await load('medium2');
  assert.notEqual(one, await load('medium'));
  assert.notEqual(await load('big'), await load('big'));
});
