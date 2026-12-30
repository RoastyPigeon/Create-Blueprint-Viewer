import test from 'node:test';
import assert from 'node:assert/strict';
import { walkPointer } from '../src/scene/walk-capture.ts';

function harness() {
  const owner = new AbortController();
  let losses = 0;
  const doc = Object.assign(new EventTarget(), {
    pointerLockElement: null as HTMLCanvasElement | null,
    set(current: HTMLCanvasElement | null) {
      this.pointerLockElement = current;
      this.dispatchEvent(new Event('pointerlockchange'));
    },
    exitPointerLock() {
      this.set(null);
    },
  });
  const canvas = {
    ownerDocument: doc,
    async requestPointerLock() {
      doc.set(canvas);
    },
  } as unknown as HTMLCanvasElement;
  const pointer = walkPointer(canvas, () => losses++, owner.signal);
  return { canvas, doc, pointer, owner, losses: () => losses };
}

test('漫游只在已取得的鼠标锁意外丢失时暂停一次，继续后仍可再次暂停', async () => {
  const { doc, pointer, owner, losses } = harness();
  doc.set(null);
  await pointer.acquire();
  pointer.release();
  assert.equal(losses(), 0);
  await pointer.acquire();
  doc.set(null);
  doc.set(null);
  assert.equal(losses(), 1);
  await pointer.acquire();
  doc.set(null);
  assert.equal(losses(), 2);
  await pointer.acquire();
  owner.abort();
  doc.set(null);
  assert.equal(losses(), 2);
});

test('未允许锁定时仍可拖动转向，放弃未完成的请求后不抢回鼠标', async () => {
  const { doc, canvas, pointer, losses } = harness();
  let calls = 0;
  canvas.requestPointerLock = async () => {
    calls++;
    throw Error('denied');
  };
  await pointer.acquire();
  assert.equal(calls, 2);
  doc.set(null);
  assert.equal(losses(), 0);
  const pending = pointer.acquire();
  pointer.release();
  await pending;
  assert.equal(calls, 3);
  doc.set(canvas);
  assert.equal(doc.pointerLockElement, null);
  assert.equal(losses(), 0);
});

test('原始输入不可用时可切换到普通鼠标锁，放开鼠标看方块库不会弹第二层暂停', async () => {
  const { doc, canvas, pointer, losses } = harness();
  canvas.requestPointerLock = async (options) => {
    if (options?.unadjustedMovement) throw Error('unsupported');
    doc.set(canvas);
  };
  await pointer.acquire();
  assert.equal(doc.pointerLockElement, canvas);
  pointer.release();
  assert.equal(doc.pointerLockElement, null);
  assert.equal(losses(), 0);
});
