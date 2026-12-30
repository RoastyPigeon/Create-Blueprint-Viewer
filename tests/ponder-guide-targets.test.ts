import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Ray, Vector3 } from 'three';
import { lessonBoxes } from '../src/ponder/follow.ts';
import { throughLayer } from '../src/ponder/guide-inspection.ts';
import type { ViewState } from '../src/view-memory.ts';
import type { Block, State } from '../src/blueprint.ts';
import type { Viewer } from '../src/renderer.ts';
import { storageNetworks } from '../src/storage-networks.ts';
import { postalLinks, type PostalEndpoint } from '../src/postal-links.ts';
import {
  chooseTargets,
  guideCandidates,
  postalCandidates,
  postalIntro,
  postalTip,
} from '../src/ponder/guide-targets.ts';

test('临时剖开面对当前方向的目标层，保留玩家的视角、半透明和原剖切记录', () => {
  const position: Block['pos'] = [4, 7, 13];
  for (const axis of [0, 1, 2])
    for (const sign of [-1, 1]) {
      const before: ViewState = {
        position: [3, 3, 3],
        target: [2, 2, 2],
        up: [0, 1, 0],
        zoom: 1.2,
        opacity: 0.16,
        ghost: true,
        slice: { axis: 1, layer: 5, mode: 'above' },
      };
      before.position[axis] = 2 + sign * 18;
      const previous = structuredClone(before);
      const layer = throughLayer(before, position, 9);
      assert.deepEqual(layer.slice, { axis, layer: position[axis], mode: 'single' });
      assert.deepEqual(layer.target, [4.5, 7.5, 13.5]);
      assert.equal(layer.position[axis] - layer.target[axis], sign * 9);
      assert.equal(layer.opacity, 0.16);
      assert.equal(layer.ghost, true);
      assert.deepEqual(before, previous);
    }
});

test('点金框穿透外壳，在同一直线上优先选靠近镜头的目标，退场后不拦截', () => {
  const boxes = lessonBoxes();
  const ray = new Ray(new Vector3(0.5, 0.5, 12), new Vector3(0, 0, -1));
  boxes.set('aim', [[0, 0, 9]]);
  boxes.set('labels', [
    [0, 0, 1],
    [0, 0, 7],
  ]);
  assert.deepEqual(boxes.hit(ray), [0, 0, 7]);
  ray.origin.set(0.5, 0.5, -1);
  ray.direction.z = 1;
  assert.deepEqual(boxes.hit(ray), [0, 0, 1]);
  ray.origin.x = 1.2;
  assert.equal(boxes.hit(ray), undefined);
  ray.origin.x = 0.5;
  boxes.set('labels', []);
  assert.equal(boxes.hit(ray), undefined);
  boxes.selection.dispose();
});

function fixture() {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const rect = { left: 0, right: 600, top: 0, bottom: 600, width: 600, height: 600 } as DOMRect;
  const bar = { left: 0, right: 600, top: 500, bottom: 600 } as DOMRect;
  const palette: State[] = [],
    blocks: Block[] = [];
  function put(name: string, x: number, y = 0, z = 0) {
    const b: Block = { pos: [x, y, z], state: palette.push({ name, properties: {} }) - 1 };
    blocks.push(b);
    return b;
  }
  const viewer = {
    camera,
    renderer: { domElement: { getBoundingClientRect: () => rect } },
    blueprint: { palette, blocks },
    visibility: { hidden: new Set<Block>() },
    slice: { mode: 'all', axis: 1, layer: 0 },
    walkBlockAt: () => undefined,
  } as unknown as Viewer;
  const pick = (candidates: ReturnType<typeof guideCandidates>) =>
    chooseTargets(candidates, viewer, bar, (s) => s.name);
  return { viewer, put, pick, mail: (ends: PostalEndpoint[]) => pick(postalCandidates(ends)) };
}

test('当前蓝图只有打包机和请求器时，标出两类设备，不虚构收件方', () => {
  const { viewer, put, mail } = fixture();
  const inner = put('打包机', 0),
    exposed = put('打包机', -2),
    request = put('红石请求器', 2);
  const ends = [inner, exposed, request].map((block) => ({ block, send: '北站' }));
  viewer.walkBlockAt = () => exposed;
  const { labels, picks } = mail(ends);
  assert.deepEqual(
    picks.map((p) => p.block),
    [exposed, request]
  );
  assert.equal(labels[0][1], exposed.pos);
  assert.match(labels[1][0], /红石请求器.*点此选中/);
  assert.match(postalIntro(ends), /没有邮箱/);
  assert.match(postalTip(ends, request), /没有邮箱/);
  assert.match(postalIntro([]), /没有可查/);
});

test('邮递优先展示真正匹配的收发设备，通配符与信息卡一致', () => {
  for (const [send, receive] of [
    ['南仓-1', '南仓-*'],
    ['南仓-?', '南仓-2'],
  ]) {
    const { put, mail } = fixture();
    const ends: PostalEndpoint[] = [
      { block: put('打包机', 0), send: '北仓' },
      { block: put('邮箱', -1), receive: '西仓', receiveEnabled: true },
      { block: put('邮箱', 1), receive, receiveEnabled: false },
      { block: put('工厂仪表', -2), slot: 'bottom_left', send },
      { block: put('货物蛙港', 2), receive, receiveEnabled: true },
    ];
    const { picks } = mail(ends);
    assert.deepEqual(
      picks.map((p) => p.endpoint),
      ends.slice(3)
    );
    const [a, b] = picks;
    assert.equal(a.slot, 'bottom_left');
    assert.equal(postalLinks(ends, a.block, a.slot)[0].to.block, b.block);
    assert.match(postalTip(ends, a.block, a.slot), /可寄往.*1 个/);
    assert.match(postalTip(ends, b.block), /可接收自.*1 个/);
    assert.match(postalTip(ends, ends[2].block), /仅发送包裹/);
    assert.match(postalTip(ends, ends[0].block), /没有匹配的收件方/);
    assert.match(postalTip(ends, ends[1].block), /没有匹配的发件方/);
  }
});

test('不把缺少地址、历史记录、不能接收或不匹配的设备标作一对', () => {
  const { mail, put } = fixture();
  const from = { block: put('打包机', 0), sendLabel: '发货地址' };
  const ticker = { block: put('仓储发报机', 2) };
  const port = { block: put('邮箱', -1), receiveEnabled: true, receive: '' };
  assert.equal(mail([from, port, ticker]).picks.length, 1);
  const blank = { ...from, send: '' };
  assert.equal(mail([blank, port]).picks.length, 1);
  assert.equal(postalLinks([blank, port], blank.block).length, 0);
  assert.equal(postalLinks([blank, port], port.block).length, 0);
  assert.match(postalTip([from, port], from.block), /没有保存寄往/);
  assert.match(postalTip([ticker], ticker.block), /下单/);
  assert.equal(mail([{ ...from, send: 'A' }, port]).picks.length, 1);
  assert.equal(
    mail([
      { ...from, send: '' },
      { ...port, receiveEnabled: false },
    ]).picks.length,
    1
  );
});

test('截面、玩家手动隐藏、画面外和教程卡片下方的目标不能画错指示框', () => {
  const { viewer, put, pick } = fixture();
  const hidden = put('隐藏', 0),
    clipped = put('剖掉', 1, 1),
    outside = put('画面外', 45),
    underBar = put('面板下', 1, -5);
  viewer.visibility.hidden.add(hidden);
  viewer.slice.mode = 'single';
  const excluded = [{ block: hidden }, { block: clipped }];
  assert.equal(pick(excluded).available, undefined);
  assert.equal(pick(excluded).cutTarget?.block, clipped);
  assert.equal(pick([{ block: hidden }]).cutTarget, undefined);
  assert.match(pick(excluded).blocked, /完整结构.*恢复全部显示/);
  assert.doesNotMatch(pick(excluded.slice(1)).blocked, /已隐藏/);
  assert.doesNotMatch(pick(excluded.slice(0, 1)).blocked, /剖切/);
  const result = pick([...excluded, { block: outside }, { block: underBar }]);
  assert.equal(result.available?.block, outside);
  assert.equal(result.blocked, '');
  assert.deepEqual(result.labels, []);
  const onScreen = put('可见', -2);
  assert.deepEqual(
    pick([...excluded, { block: outside }, { block: onScreen }]).labels.map((l) => l[1]),
    [onScreen.pos]
  );
  assert.equal(viewer.visibility.hidden.has(hidden), true);
  assert.equal(viewer.slice.mode, 'single');
});

test('动力臂只标保存了取放点的所有者，仓储网络精确到仪表槽位', () => {
  const { viewer, put } = fixture();
  const arm = put('动力臂', 0),
    other = put('置物台', 1),
    gauge = put('create:factory_gauge', 2);
  Object.assign(viewer, {
    links: [
      { kind: 'take', owners: [arm] },
      { kind: 'deposit', owners: [arm] },
      { kind: 'address', owners: [other] },
    ],
  });
  assert.deepEqual(
    guideCandidates('arm', viewer).map((c) => c.block),
    [arm]
  );
  const slot = (n: number) => ({ type: 10, value: { Freq: { type: 11, value: Int32Array.of(0, 0, 0, n) } } });
  gauge.nbt = { type: 10, value: { top_left: slot(1), bottom_right: slot(2) } };
  Object.assign(viewer, { networks: storageNetworks(viewer.blueprint!) });
  assert.deepEqual(
    guideCandidates('storage', viewer).map((c) => c.slot),
    ['top_left', 'bottom_right']
  );
  viewer.selectedPanelSlot = 'bottom_right';
  assert.deepEqual(
    guideCandidates('storage', viewer, gauge).map((c) => c.slot),
    ['bottom_right']
  );
  viewer.searchHighlighted = true;
  assert.deepEqual(guideCandidates('storage', viewer), []);
});

test('红石追线可标出当前组的红石线，隐藏示例可直接使用真正点到的表面方块', () => {
  const { viewer, put } = fixture();
  const source = put('minecraft:lever', 0),
    wire = put('minecraft:redstone_wire', 1),
    lamp = put('minecraft:redstone_lamp', 2);
  Object.assign(viewer, {
    kinetic: {
      redstone: {
        byBlock: new Map([
          [source, 0],
          [wire, 1],
          [lamp, 1],
        ]),
        sources: new Set([source]),
      },
      visibleNetwork: (_: string, i: number) => i === 2,
    },
  });
  assert.deepEqual(
    guideCandidates('trace', viewer).map((c) => c.block),
    [wire]
  );
  viewer.walkBlockAt = () => lamp;
  assert.equal(guideCandidates('hide', viewer)[0].block, lamp);
});
