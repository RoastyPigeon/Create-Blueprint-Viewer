import type { Viewer } from '../renderer.ts';
import type { Block } from '../blueprint.ts';
import { beltLine } from '../edit/belts.ts';
import { operatingSpeed } from '../debug/network-analysis.ts';
import { structureActors } from '../structure-actors.ts';

type Pos = Block['pos'];
export function lessonPosition([x, y, z]: Pos, shift: Readonly<Pos>): Pos {
  return [x + shift[0], y + shift[1], z + shift[2]];
}

// Keep the identity of each example cell, not its Block object. An edit can
// replace every object and move the origin, and undo can move it back.
export function lessonTargets(viewer: Viewer, shift: () => Readonly<Pos>) {
  const bp = viewer.blueprint;
  const expected = new Map(bp?.blocks.map((b) => [b.pos.join(), bp.palette[b.state].name]));
  const at = (pos: Pos) => viewer.blockAt(lessonPosition(pos, shift()));
  function original(pos: Pos) {
    const block = at(pos);
    return block && expected.get(pos.join()) === viewer.blueprint?.palette[block.state]?.name
      ? block
      : undefined;
  }
  function selected(pos: Pos) {
    const b = original(pos);
    return !!b && viewer.selectedBlock === b;
  }
  function controls(source: Pos, load: Pos) {
    const from = original(source),
      to = original(load);
    if (!from || !to || !viewer.blueprint) return false;
    return (
      viewer.kinetic.analysis
        .ensureRedstone(viewer.blueprint)
        .outgoing.get(from)
        ?.some((e) => e.to === to) ?? false
    );
  }
  function feeds(arm: Pos, depot: Pos) {
    const from = original(arm),
      to = original(depot);
    return (
      !!from &&
      !!to &&
      viewer.links.some((l) => l.kind === 'deposit' && l.from.block === from && l.to.block === to)
    );
  }
  // Use the saved drive, never a temporary motor from the debugger.
  function driven(block: Block | undefined) {
    const bp = viewer.blueprint;
    if (!block || !bp) return false;
    const analysis = viewer.kinetic.analysis;
    analysis.ensureNetworks(bp);
    const group = analysis.data?.byBlock.get(block);
    if (!group) return false;
    const info = analysis.powerInfo(bp, group),
      node = group.nodes.find((n) => n.block === block);
    return !!(
      node &&
      info?.result &&
      info.known.some((s) => s.speed && bp.palette[s.node.block.state].name === 'create:creative_motor') &&
      operatingSpeed(info.result, node, info.stress?.overstressed)
    );
  }
  function belt(length: number) {
    const head = original([0, 0, 0]);
    const bp = viewer.blueprint;
    if (!bp || !head || bp.palette[head.state].name !== 'create:belt') return false;
    const run = beltLine(bp, head, (p) => viewer.blockAt(p));
    return run.length === length && run.every(({ block }, i) => block === original([i, 0, 0]));
  }
  // actorRows is only the list for the open card. Closing it must not
  // change the answer. Read the assembly's actual working order instead.
  function assembly() {
    const k = viewer.kinetic;
    const anchor = original([0, 0, 0]);
    const s = anchor && k.dynamicOf(anchor);
    return s && s.anchor === anchor && k.assembled.has(s) && k.displayed.has(s) ? s : undefined;
  }
  function actors() {
    const k = viewer.kinetic,
      bp = viewer.blueprint,
      s = assembly();
    if (!s || !k.dynamic || !bp) return [];
    return structureActors(bp, s, k.dynamic.byBlock, k.actorMotion.get(s) ?? 'unknown', k.actorVisitOrder);
  }
  return { at, original, selected, controls, feeds, driven, belt, assembly, actors };
}
