import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import {
  aimPoint,
  boundary,
  center,
  cubeShape,
  edges,
  hull,
  rectangle,
  spriteBox,
} from '../src/ponder/outline.ts';
import { lessonBoxes, lessonCamera } from '../src/ponder/follow.ts';
import { visiblePart } from '../src/ponder/spotlight.ts';
import { Landmarks } from '../src/debug/landmarks.ts';
import { locate, type Callout } from '../src/ponder/callouts.ts';
import { tasks } from '../src/ponder/tasks.ts';

test('信息卡和滚动列表只框出可见部分，滚出视口后不再画框', () => {
  const area = { left: 825, top: 256, width: 234, height: 139, key: 'links' };
  const port = { left: 815, top: 148, width: 254, height: 182 };
  assert.deepEqual(visiblePart(area, port), { ...area, height: 74 });
  assert.deepEqual(visiblePart({ ...area, top: 165 }, port), { ...area, top: 165 });
  assert.equal(visiblePart({ ...area, top: 331 }, port).height, 0);
  const row = { ...area, left: 800, top: 136 };
  assert.deepEqual(visiblePart(row, port), { ...row, left: 815, top: 148, width: 219, height: 127 });
});

test('演示和跟练固定镜头，进入挑战放开，重复进入和退出不改写原来的开关', () => {
  const controls = { enabled: true };
  const input = lessonCamera(controls);
  assert.equal(input.locked, true);
  assert.equal(controls.enabled, false);
  input.lock();
  input.release();
  assert.equal(input.locked, false);
  assert.equal(controls.enabled, true);
  // A player may have entered first-person mode during the challenge.
  controls.enabled = false;
  input.release();
  assert.equal(controls.enabled, false);
  controls.enabled = true;
  input.lock();
  assert.equal(controls.enabled, false);
  input.release();
  assert.equal(controls.enabled, true);

  controls.enabled = false;
  const guide = lessonCamera(controls);
  guide.lock();
  guide.release();
  assert.equal(controls.enabled, false);
});

function fixture() {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const rect = { left: 0, top: 0, width: 300, height: 300, right: 300, bottom: 300 } as DOMRect;
  return { camera, rect };
}
test('金色选框复用三维选中层，相邻目标保留各自的边，同一格仅画一次', () => {
  const { set, selection } = lessonBoxes();
  assert.ok(
    set('labels', [
      [0, 0, 0],
      [0, 1, 0],
    ])
  );
  assert.equal(selection.outline.bodyCount, 2);
  assert.equal(selection.outline.strokeCount, 48);
  assert.ok(!set('aim', [[0, 1, 0]]));
  assert.ok(
    !set('labels', [
      [0, 1, 0],
      [0, 0, 0],
    ])
  );
  assert.ok(set('labels', []));
  assert.equal(selection.outline.bodyCount, 1);
  assert.equal(selection.outline.strokeCount, 24);
  assert.ok(set('aim', []));
  assert.ok(selection.outline.empty);
  selection.dispose();
});
test('同一红石竖条缩放后保持屏幕尺寸，描边包含底部数字，编号跟随距离变化', () => {
  const { camera, rect } = fixture();
  const sprite = {
    visible: true,
    scale: { x: 0.02, y: 0.06 },
    center: { x: 0.5, y: 0 },
    material: { sizeAttenuation: false },
  };
  const bounds = (z: number) => edges(spriteBox(sprite, new Vector3(0, 0, z), camera, rect)!);
  const bar = bounds(0);
  assert.deepEqual(bar, bounds(5));
  assert.equal(bar.top + bar.height, 152);
  assert.ok(Math.abs((bar.height - 4) / (bar.width - 4) - 3) < 1e-6);
  sprite.material.sizeAttenuation = true;
  sprite.center.y = 0.5;
  assert.deepEqual(center(bounds(0)), [150, 150]);
  assert.ok(bounds(5).height > bounds(0).height);
});

test('立体信号源跟着视距改变，漏斗、组装器和泵都标出整格，落脚点只标顶面', () => {
  const { camera, rect } = fixture();
  const panel = { top: 295, bottom: 300, left: 0, right: 300 } as DOMRect;
  const landmarks = new Landmarks();
  const block = { pos: [0, 0, 0] } as Parameters<Landmarks['cube']>[2];
  const viewer = {
    camera,
    kineticEnabled: true,
    kinetic: { visible: true, landmarks },
    blockAt: () => block,
    visibility: { hidden: new Set() },
  } as unknown as Parameters<typeof locate>[1];
  const width = (z: number) => {
    landmarks.clear();
    landmarks.cube('source', [0, 0, z], block, 0.23);
    return edges(locate([['信号源', 'source']], viewer, rect, panel)[0].shape!).width;
  };
  assert.ok(width(5) > width(0));
  const cell = cubeShape([0.5, 0.5, 0.5], 1, camera, rect);
  for (const kind of ['assembler', 'pump'] as const) {
    landmarks.add(kind, [0.5, 0.5, 0.5], block);
    assert.deepEqual(locate([[kind, kind]], viewer, rect, panel)[0].shape, cell);
  }
  assert.deepEqual(locate([['漏斗', block.pos]], viewer, rect, panel)[0].shape, cell);
  const top = locate([['落脚点', block.pos, [0, 0.5, 0]]], viewer, rect, panel)[0].shape!;
  assert.equal(top.length, 4);
  assert.ok(edges(top).height < edges(cell!).height);
});
test('贴合轮廓的引线在第一条边停下，光标中心落空时换到能点中模型的位置', () => {
  const shape = hull([
    [1, 0],
    [2, 1],
    [0, 1],
    [1, 2],
    [1, 1],
    [1, 2],
  ]);
  assert.equal(shape.length, 4);
  assert.deepEqual(boundary(shape, [-10, 1], [1, 1]), [0, 1]);
  const box = rectangle({ left: 0, top: 0, width: 10, height: 30 }, 0);
  assert.deepEqual(boundary(box, [5, -6], [5, 15]), [5, 0]);
  assert.ok(aimPoint(box, (x) => x >= 6)![0] >= 6);
  assert.equal(
    aimPoint(box, () => false),
    undefined
  );
});
test('压力板和灯在小视口紧贴时两者都要标出，重复同一目标才去重', () => {
  const { camera, rect } = fixture();
  const viewer = {
    camera,
    visibility: { hidden: new Set() },
    blockAt: () => undefined,
  } as unknown as Parameters<typeof locate>[1];
  const labels: Callout[] = [
    ['压力板', [0, 1, 0]],
    ['灯', [0, 0, 0]],
    ['重复', [0, 1, 0]],
  ];
  const list = locate(labels, viewer, rect, { top: 290, bottom: 300, left: 0, right: 300 } as DOMRect);
  assert.equal(list.length, 2);
  assert.ok(Math.abs(list[0].y - list[1].y) < 32);
});
test('跨三个方块讲解完整通路，遮住中间的标注也不影响输出端', () => {
  const { camera, rect } = fixture();
  const viewer = {
    camera,
    visibility: { hidden: new Set() },
    blockAt: () => undefined,
  } as unknown as Parameters<typeof locate>[1];
  const labels: Callout[] = [
    ['输入', [-2, 0, 0]],
    ['传递', [0, 0, 0]],
    ['输出', [2, 0, 0]],
  ];
  const points = locate(labels, viewer, rect);
  assert.deepEqual(
    points.map((p) => p.label),
    ['输入', '传递', '输出']
  );
  const { x, y } = points[1];
  const panel = { left: x - 6, right: x + 6, top: y - 6, bottom: y + 6 } as DOMRect;
  assert.deepEqual(
    locate(labels, viewer, rect, panel).map((p) => p.label),
    ['输入', '输出']
  );
});

test('点选整个方块与点击指定支撑面有不同的目标', () => {
  const scenes = (id: Parameters<typeof tasks>[0]) =>
    tasks(id, {} as Parameters<typeof tasks>[1], {} as Parameters<typeof tasks>[2]).steps.filter((s) => s.at);
  assert.deepEqual(
    scenes('redstone').map((s) => [s.subject, s.side]),
    [
      ['黄铜漏斗', undefined],
      ['拉杆', undefined],
    ]
  );
  assert.deepEqual(
    scenes('repair').map((s) => s.side),
    [undefined, 5]
  );
  assert.deepEqual(
    scenes('edit').map((s) => s.side),
    [3, undefined, undefined, undefined]
  );
});
