/** [测] 独立挑战的场景目标
 *  查: 规则算错、状态没保住 | 集成 | 持久 | 必过 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { tasks } from '../src/ponder/tasks.ts';
import { example } from '../src/ponder/scenes.ts';
import { inspectGoal } from '../src/ponder/outcomes.ts';
import { NetworkAnalysis } from '../src/debug/network-analysis.ts';
import { readSavedLinks } from '../src/saved-links.ts';
import type { Block } from '../src/blueprint.ts';

type Pos = Block['pos'];
function play(page: Parameters<typeof tasks>[0], version: number) {
  const bp = example(page, version);
  const work = { frameShift: [0, 0, 0] as Pos, index: 0 };
  const analysis = new NetworkAnalysis();
  const at = (pos: Pos) => bp.blocks.find((b) => b.pos.join() === pos.join())!;
  const viewer = {
    blueprint: bp,
    blockAt: at,
    selectedBlock: undefined as Block | undefined,
    kineticEnabled: true,
    connectionsMode: 'machine',
    get links() {
      return readSavedLinks(bp).links;
    },
    kinetic: {
      analysis,
      mode: page === 'repair' ? 'power' : page === 'transport' ? 'transport' : 'redstone',
      transportLayer: 'items',
      signalTrace: 'in',
      transportVisible: 5,
      options: { fullTransport: true, actorLabels: true },
      get dynamic() {
        analysis.ensureNetworks(bp);
        return analysis.dynamic;
      },
      dynamicOf: analysis.dynamicOf.bind(analysis),
      assembled: analysis.assembled,
      displayed: new Set(),
      actorMotion: new Map(),
      actorVisitOrder: true,
      hiddenActorLabels: new Set<Block>(),
      get signalValues() {
        return analysis.signals(bp);
      },
      get data() {
        analysis.ensureNetworks(bp);
        return analysis.data;
      },
    },
  };
  const goal = tasks(page, viewer as never, { work } as never);
  const replace = (pos: Pos, name = 'minecraft:stone') => {
    at(pos).state = bp.palette.push({ name, properties: {} }) - 1;
  };
  const move = (shift: Pos) => {
    work.frameShift = shift;
    for (const b of bp.blocks) b.pos = b.pos.map((v, i) => v + shift[i]) as Pos;
    bp.size = bp.size.map((v, i) => v + shift[i]) as Pos;
  };
  return { bp, goal, at, viewer, work, replace, move, analysis };
}
for (const v of [3465, 3955]) {
  test('物流挑战必须看见完整分支，只选对箱子或只开开关不够 · ' + v, () => {
    const { viewer, goal, at } = play('transport', v);
    viewer.selectedBlock = at([0, 0, 0]);
    viewer.kinetic.options.fullTransport = false;
    assert.deepEqual(inspectGoal(goal).flags, [true, false, true]);
    viewer.kinetic.options.fullTransport = true;
    viewer.kinetic.transportVisible = 2;
    assert.ok(!inspectGoal(goal).pass);
    viewer.kinetic.transportVisible = 5;
    assert.ok(inspectGoal(goal).pass);
  });
  test('动态结构以当前组装和工作顺序为准，关闭卡片仍可验证，关掉总开关不能达标 · ' + v, () => {
    for (const id of ['labels', 'dynamic'] as const) {
      const { viewer, goal, at } = play(id, v),
        k = viewer.kinetic;
      const assembly = k.dynamic!.structures[0];
      k.assembled.add(assembly);
      assert.ok(!inspectGoal(goal).pass);
      k.displayed.add(assembly);
      if (id === 'labels') {
        for (const x of [2, 3]) k.hiddenActorLabels.add(at([x, 0, 0]));
        assert.ok(inspectGoal(goal).pass);
        k.options.actorLabels = false;
        assert.deepEqual(inspectGoal(goal).flags, [true, false, true]);
      } else {
        k.actorVisitOrder = false;
        k.actorMotion.set(assembly, 'east');
        viewer.selectedBlock = at([3, 0, 0]);
        assert.ok(inspectGoal(goal).pass);
        k.actorVisitOrder = true;
        assert.ok(!inspectGoal(goal.followup!).pass);
        viewer.selectedBlock = at([1, 0, 0]);
        assert.ok(inspectGoal(goal.followup!).pass);
        k.displayed.delete(assembly);
        assert.ok(!inspectGoal(goal.followup!).pass);
      }
    }
  });
  test('红石检查读实际目标，原点改变时仍认灯，选错或换成石头不过关 · ' + v, () => {
    for (const wrong of [false, true]) {
      const { goal, at, viewer, replace, move, analysis } = play('redstone', v);
      if (wrong) replace([3, 0, 0]);
      move([3, 2, 1]);
      const plate = at([6, 3, 1]);
      analysis.setSignal(plate, { enabled: true, strength: 11 });
      viewer.selectedBlock = plate;
      assert.deepEqual(inspectGoal(goal).flags, [true, false]);
      viewer.selectedBlock = at([6, 2, 1]);
      assert.equal(inspectGoal(goal).pass, !wrong);
      analysis.setSignal(plate, { enabled: false, strength: 11 });
      assert.equal(inspectGoal(goal).pass, false);
    }
  });
  test('物流、追线和动力臂只认相应的真实目标 · ' + v, () => {
    for (const page of ['links', 'transport', 'trace', 'signals'] as const) {
      for (const wrong of [false, true]) {
        const { goal, at, viewer, replace, move } = play(page, v);
        const pos: Pos = page === 'links' ? [2, 0, 0] : page === 'transport' ? [0, 0, 0] : [1, 1, 1];
        if (wrong) replace(pos);
        const target = at(pos);
        move([1, 0, 2]);
        viewer.selectedBlock = at([2, 0, 2]);
        if (page === 'links') assert.ok(inspectGoal(goal).pass);
        viewer.selectedBlock = target;
        assert.equal(inspectGoal(goal.followup ?? goal).pass, !wrong, page);
      }
    }
    const { goal, at, viewer } = play('links', v);
    viewer.selectedBlock = at([2, 0, 0]);
    delete at([1, 0, 0]).nbt;
    assert.equal(inspectGoal(goal.followup!).pass, false);
  });
  test('排障允许从背面供电，替掉冲压机、断带、拆掉带头马达都不算修好 · ' + v, () => {
    for (const variant of ['front', 'back', 'press', 'middle', 'motor', 'broken', 'off']) {
      const { goal, at, bp, move, replace } = play('repair', v);
      if (variant === 'press') replace([3, 2, 0], 'create:creative_motor');
      else if (variant !== 'off') {
        const north = variant === 'back';
        const state =
          bp.palette.push({
            name: 'create:creative_motor',
            properties: { facing: north ? 'south' : 'north' },
          }) - 1;
        bp.blocks.push({ pos: [3, 2, north ? -1 : 1], state });
      }
      if (variant === 'middle') replace([4, 0, 0]);
      if (variant === 'motor') replace([0, 0, 1]);
      if (variant === 'broken') bp.palette[at([3, 0, 0]).state].properties.part = 'start';
      move([1, 0, 2]);
      assert.equal(inspectGoal(goal).pass, variant === 'front' || variant === 'back', variant);
    }
  });
}
test('编辑挑战分别核对新增机壳与原有部件，错误时提示剩余动作', () => {
  const { goal, work, at, bp } = play('edit', 3955);
  assert.deepEqual(inspectGoal(goal).flags, [false, true]);
  assert.match(inspectGoal(goal).help, /重做/);
  bp.blocks.push({ pos: [2, 1, 1], state: at([1, 1, 0]).state });
  work.index = 1;
  assert.ok(inspectGoal(goal).pass);
  bp.palette[at([0, 1, 0]).state].properties.axis = 'x';
  work.index = 2;
  assert.deepEqual(inspectGoal(goal).flags, [true, false]);
  assert.doesNotMatch(inspectGoal(goal).help, /撤销两次/);
});
