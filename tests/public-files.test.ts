import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprint, portableFingerprint } from '../src/session/fingerprint.ts';
import { blueprintBytes, blueprintLimit, fileBytes, resourceLimit } from '../src/session/file-bytes.ts';

test('LAN and secure contexts use identical SHA-256 file fingerprints', async () => {
  for (const size of [0, 3, 65, 65537]) {
    const data = new Uint8Array(size).fill(65).buffer;
    assert.equal(await portableFingerprint(data), await fingerprint(data));
  }
});

test('oversized files are rejected before any payload read', async () => {
  for (const limit of [blueprintLimit, resourceLimit]) {
    let reads = 0;
    const file = {
      size: limit + 1,
      arrayBuffer() {
        reads++;
        return new ArrayBuffer(0);
      },
    };
    assert.throws(() => fileBytes(file as unknown as Blob, limit), /超过/);
    assert.equal(reads, 0);
    file.size = limit;
    await fileBytes(file as unknown as Blob, limit);
    assert.equal(reads, 1);
  }
});

test('directory and recent reads stop oversized responses and accept streams without length', async () => {
  const headers = { 'content-length': String(blueprintLimit + 1) };
  const oversized = new Response('x', { headers });
  await assert.rejects(blueprintBytes(oversized), /128 MB/);
  assert.equal(oversized.body?.locked, false);
  const data = await blueprintBytes(new Response('ok'));
  assert.equal(new TextDecoder().decode(data), 'ok');
});
