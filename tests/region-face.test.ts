import test from 'node:test';
import assert from 'node:assert/strict';
import { Ray, Vector3 } from 'three';
import { regionFace } from '../src/edit/region-face.ts';
import { faceAt } from '../src/edit/region-overlay.ts';
import { adjust, axes, wheelSteps, type Region } from '../src/edit/region.ts';

const initial: Region = { min: [0, 0, 0], size: [2, 1, 2] };
const view = () => new Ray(new Vector3(1, 2, 4), new Vector3(0, -0.75, -1).normalize());

test('普通编辑和漫游连续滚动时，新出现的顶面不能抢走原来的侧面', () => {
  for (const aim of [() => ({ x: 402, y: 350 }), view]) {
    const target = regionFace();
    let box = initial;
    const scroll = (delta: number) => {
      target.hover(aim(), () => faceAt(view(), box), true);
      const face = target.current!;
      assert.deepEqual(face, { axis: 2, side: 1 });
      box = adjust(box, 'resize', face, wheelSteps('resize', face, delta));
    };
    scroll(-120);
    assert.deepEqual(faceAt(view(), box), { axis: 1, side: 1 });
    for (let i = 0; i < 6; i++) scroll(-120);
    assert.deepEqual(box.size, [2, 1, 9]);
    assert.equal(target.label('resize'), '调大小 · Z+');
    for (let i = 0; i < 7; i++) scroll(120);
    assert.deepEqual(box, initial);
  }
});

test('沿六个面移动到准星外再反向滚回，选区的起点和大小都不变', () => {
  for (const axis of axes)
    for (const side of [-1, 1] as const) {
      const target = regionFace();
      let box = initial;
      for (const direction of [1, -1]) {
        for (let i = 0; i < 7; i++) {
          target.hover(view(), () => (box === initial ? { axis, side } : undefined), true);
          assert.deepEqual(target.current, { axis, side });
          const face = target.current!;
          box = adjust(box, 'move', face, wheelSteps('move', face, direction));
        }
        assert.equal(box.min[axis], direction > 0 ? (axis === 1 ? 7 : -7 * side) : 0);
      }
      assert.deepEqual(box, initial);
    }
});

test('小幅抖动不换面，主动挪鼠标、转头或走动可重新对准，Shift 优先', () => {
  const first = { axis: 2, side: 1 } as const,
    other = { axis: 0, side: -1 } as const;
  const turn = (x: number) => {
    const ray = view();
    ray.direction.setX(x).normalize();
    return ray;
  };
  const walk = (x: number) => {
    const ray = view();
    ray.origin.x += x;
    return ray;
  };
  for (const [start, slight, changed] of [
    [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 7, y: 0 },
    ],
    [view(), turn(0.01), turn(0.02)],
    [view(), walk(0.04), walk(0.08)],
  ]) {
    const target = regionFace();
    assert.equal(target.lock(), false);
    target.hover(start, () => first, true);
    target.hover(slight, () => other, true);
    assert.deepEqual(target.current, first);
    target.hover(changed, () => other, true);
    assert.deepEqual(target.current, other);
    assert.ok(target.lock());
    target.changeMode();
    target.hover(start, () => first, true);
    assert.equal(target.label('move'), '移动 · X− · 已锁面');
    target.reset();
    assert.equal(target.locked, false);
    target.hover(changed, () => first, true);
    assert.deepEqual(target.current, first);
    target.changeMode();
    target.hover(changed, () => undefined);
    assert.equal(target.current, undefined);
  }
});
