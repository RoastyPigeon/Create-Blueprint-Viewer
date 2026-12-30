import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { Landmarks } from '../src/debug/landmarks.ts';
import { locate, type Callout } from '../src/ponder/callouts.ts';
import { tasks } from '../src/ponder/tasks.ts';

function fixture() {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const landmarks = new Landmarks();
  const viewer = {
    camera,
    kineticEnabled: true,
    kinetic: { visible: true, landmarks },
  } as unknown as Parameters<typeof locate>[1];
  const rect = { left: 0, right: 600, top: 0, bottom: 600, width: 600, height: 600 } as DOMRect;
  const panel = { left: 0, right: 600, top: 500, bottom: 600 } as DOMRect;
  return { landmarks, viewer, show: (labels: Callout[]) => locate(labels, viewer, rect, panel) };
}

function lesson(id: 'transport' | 'dynamic') {
  return tasks(id, {} as Parameters<typeof tasks>[1], {} as Parameters<typeof tasks>[2]).steps;
}

test('物流引线指向箭头和虚线中点，清除路线后不残留', () => {
  const { landmarks, show } = fixture();
  const labels = lesson('transport').find((s) => s.labels?.some(([, kind]) => kind === 'itemArrow'))!.labels!;
  const block = (pos: [number, number, number]) => ({ pos }) as Parameters<Landmarks['add']>[2];
  landmarks.add('itemArrow', [0, 0, 0], block([9, 9, 9]));
  landmarks.add('itemArrow', [-2, 0, 0], block([0, 3, 0]));
  landmarks.line('itemExit', [1, 0, 0], [3, 0, 0], block([2, 3, 0]));
  assert.deepEqual(
    show(labels).map((p) => [p.label, p.x, p.y]),
    [
      ['物品方向', 196, 300],
      ['抛出虚线', 404, 300],
    ]
  );
  landmarks.clear();
  assert.deepEqual(show(labels), []);
  const marks = lesson('transport').flatMap((s) => s.labels?.map((l) => l[1]) ?? []);
  for (const kind of ['bead', 'pump', 'pipeArrow', 'pipeExit'] as const) assert.ok(marks.includes(kind));
});

test('切换次序后跟随实际的 1 号，隐藏时不能把其他编号当成第一台', () => {
  const { landmarks, show } = fixture();
  const [pass, visit] = lesson('dynamic').filter(
    (s) => s.read && s.labels?.some(([, kind]) => kind === 'firstActor')
  );
  const sprite = { visible: true };
  landmarks.add('actor', [0, 0, 0], undefined, '2');
  landmarks.add('actor', [2, 0, 0], undefined, '1', sprite);
  assert.equal(show(pass.labels!)[0].x, 404);
  sprite.visible = false;
  assert.deepEqual(show(pass.labels!), []);
  landmarks.clear();
  landmarks.add('actor', [-2, 0, 0], undefined, '1');
  assert.equal(show(visit.labels!)[0].x, 196);
  assert.match(show(visit.labels!)[0].label, /访问 · 1 号/);
});

test('屏幕外、相机后方、播放器遮挡或关闭的网络不会给出伪标记', () => {
  const { landmarks, viewer, show } = fixture();
  const labels: Callout[] = [['信号源', 'source']];
  landmarks.add('source', [0, -5, 0]);
  landmarks.add('source', [10, 0, 0]);
  landmarks.add('source', [0, 0, 15]);
  assert.deepEqual(show(labels), []);
  landmarks.add('source', [0, 0, 0]);
  assert.equal(show(labels).length, 1);
  viewer.kinetic.visible = false;
  assert.deepEqual(show(labels), []);
});
