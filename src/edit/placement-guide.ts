import {
  BoxGeometry,
  EdgesGeometry,
  Group,
  LineSegments,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from 'three';
import { isAir, type Block } from '../blueprint.ts';
import { el } from '../ui/elements.ts';
import { beltTarget, beltCells, resizeBelt } from './belts.ts';
import type { EditorDeps } from './editor.ts';
import type { Vec } from './region.ts';

import { bindingGuide } from './binding-guide.ts';
import type { BlockOption } from './block-catalog.ts';
import type { regionOverlay } from './region-overlay.ts';
import { walkHand } from './walk-hand.ts';
import { keyLabel } from './shortcuts.ts';
import { orientationText, rotateState, faces, faceNames } from './placement.ts';
import { matingPorts } from '../kinetic-networks.ts';

/** One hover listener and one frame budget for all placement tools. */
export function placementGuide(
  deps: EditorDeps,
  available: () => boolean,
  selection: () => BlockOption | undefined,
  overlay: ReturnType<typeof regionOverlay>,
  hitSide: (b: Block, x: number, y: number) => number | undefined,
  signal: AbortSignal
) {
  const { viewer } = deps,
    canvas = viewer.renderer.domElement;
  const selected = () => selection()?.blockId;
  const bindings = bindingGuide(deps, selected, refresh, signal);
  const hand = walkHand(deps, overlay, selection, hitSide, signal, bindings);
  const desktop = () =>
    !deps.walking() && (!deps.temporary || document.body.classList.contains('lesson-challenge'));
  const enabled = () => available() && (desktop() || selected() === 'create:belt' || !!bindings.tool());
  const hint = el('span', 'belt-guide');
  hint.hidden = true;
  canvas.parentElement!.append(hint);
  const cube = new BoxGeometry(),
    edges = new EdgesGeometry(cube);
  function marker(color: number) {
    const box = new LineSegments(
      edges,
      new LineBasicMaterial({ color, depthTest: false, transparent: true })
    );
    box.renderOrder = 1104;
    return box;
  }
  const first = marker(0xffd263),
    last = marker(0x6bf8c4);
  const line = new Mesh(
    cube,
    new MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, opacity: 0.83 })
  );
  line.renderOrder = 1103;
  const group = new Group();
  group.visible = false;
  group.add(first, last, line);
  const sockets = faces.map((_, i) => {
    const wire = marker(0xffd263);
    wire.scale.setScalar(0.62).setComponent(Math.floor(i / 2), 0.014);
    wire.visible = false;
    group.add(wire);
    return wire;
  });
  viewer.annotations.add(group);
  let start: Vec | undefined,
    point: { x: number; y: number } | undefined,
    shift = false,
    request = 0,
    dirty = true,
    next = 0;
  const at = (p: Vec) => viewer.blockAt(p);
  function action(b: Block, side: number, shorten: boolean, origin: Vec) {
    const bp = deps.blueprint()!;
    const s = bp.palette[b.state];
    if (!start && s?.name === 'create:belt') {
      if (!['start', 'end'].includes(s.properties.part)) throw Error('对准端轴调整长度，左键中段拆整条。');
      const cells = resizeBelt(bp, at, b, shorten, origin);
      const dest = shorten
        ? cells.find((c) => c.state.properties.part === s.properties.part)!
        : cells.find((c) => !at(c.pos) || isAir(bp.palette[at(c.pos)!.state]))!;
      return { title: shorten ? '缩短传送带' : '延长传送带', from: b.pos, to: dest.pos, cells };
    }
    const to = beltTarget(bp, b, side);
    if (!start) {
      const existing = at(to);
      if (
        existing &&
        bp.palette[existing.state].name !== 'create:shaft' &&
        (!isAir(bp.palette[existing.state]) || bp.palette[existing.state].name === 'minecraft:structure_void')
      )
        throw Error('起点已被占用，请选择传动轴或空位。');
      return { to };
    }
    return { from: start, to, title: '连接传送带', cells: beltCells(bp, at, start, to, origin) };
  }
  function hide() {
    hand.ground();
    if (!deps.walking()) deps.floor.highlight();
    bindings.clear();
    hint.hidden = true;
    if (group.visible) viewer.requestDraw();
    group.visible = false;
    dirty = true;
  }
  function draw() {
    const bp = deps.blueprint(),
      walk = deps.walking(),
      aim = walk ? deps.aim() : point;
    if (!enabled() || !bp || (walk && !aim)) return hide();
    if (deps.blocked()) {
      dirty = true;
      return;
    }
    dirty = false;
    hint.hidden = false;
    const host = walk ? deps.floor.hud : canvas.parentElement!;
    if (hint.parentElement !== host) host.append(hint);
    hint.classList.toggle('walking', walk);
    const tool = bindings.tool();
    for (const socket of sockets) socket.visible = false;
    const base = aim && !walk ? deps.floor.hit(aim.x, aim.y) : undefined;
    hint.classList.toggle('binding', !!tool);
    if (tool) {
      group.visible = false;
      const hit = aim && viewer.editHitAt(aim.x, aim.y, base);
      const floor = aim && !hit ? (base ?? deps.floor.hit(aim.x, aim.y)) : undefined;
      const b = hit?.block ?? (floor ? { pos: floor, state: -1 } : undefined);
      const face = hit && aim ? hitSide(hit.block, aim.x, aim.y) : 3;
      if (!walk) {
        hand.ground(desktop() && !shift ? floor : undefined);
        deps.floor.highlight(floor);
      }
      const outcome = bindings.draw(b, face, hit?.point, shift);
      hint.textContent = outcome.text;
      hint.classList.toggle('invalid', outcome.bad);
      return;
    }
    if (selected() !== 'create:belt') {
      if (!aim) return hide();
      const { x, y } = aim;
      const block = viewer.editHitAt(x, y, base)?.block;
      const floor = block ? undefined : base;
      const held = selection();
      const preview = hand.ground(held && !shift ? floor : undefined);
      deps.floor.highlight(floor);
      if (!block && !floor) return hide();
      first.visible = line.visible = false;
      group.visible = last.visible = !!block;
      let text = '';
      if (block) {
        // On existing parts R still turns the pointed block. Do not cover a
        // shaft or a motor socket with a second model while aiming.
        last.position.set(...block.pos).addScalar(0.5);
        last.material.color.setHex(shift ? 0xffd263 : 0x67f4c9);
        const state = bp.palette[block.state];
        const name = deps.resources().name(state);
        let action =
          shift && held
            ? '替换为' + held.name
            : rotateState(deps.resources(), state, false)
              ? keyLabel('turn') + ' 转动此方块'
              : '';
        const ports = held && !shift && matingPorts(held.blockId, state);
        if (held && ports && ports.length) {
          const side = hitSide(block, x, y);
          const labels: string[] = [];
          faces.forEach((face, i) => {
            if (!ports.includes(face)) return;
            labels.push(faceNames[i].slice(0, 1));
            const socket = sockets[i],
              axis = Math.floor(i / 2);
            socket.visible = true;
            socket.position.copy(last.position);
            socket.position.setComponent(axis, block.pos[axis] + (i % 2 ? 1.01 : -0.01));
          });
          action =
            side !== undefined && ports.includes(faces[side])
              ? '已对准轴口 · 右键接入' + held.name
              : '轴口在' + labels.join('、') + '面 · 对准金框接入';
        }
        text = [name, orientationText(state), action].filter(Boolean).join(' · ');
      } else if (shift) text = '替换需要对准已有方块 · 松开 Shift 可放置';
      else if (preview && held) {
        const state = hand.material(held, 3, false);
        text =
          preview +
          (rotateState(deps.resources(), state, false) ? ' · ' + keyLabel('turn') + ' 转动预览' : '');
      }
      hint.hidden = !text;
      hint.classList.toggle('invalid', shift && !block);
      if (hint.textContent !== text) hint.textContent = text;
      viewer.requestDraw();
      return;
    }
    hand.ground();
    if (!walk) deps.floor.highlight();
    let text = start
      ? '起点 ' + start.join(' / ') + ' · 右键选终点 · Esc 取消'
      : '右键选起点，再选终点 · 可点传动轴或空位';
    let from = start,
      to: Vec | undefined,
      bad = false;
    if (aim) {
      const { x, y } = aim,
        block = viewer.editHitAt(x, y, base)?.block,
        floor = block ? undefined : (base ?? deps.floor.hit(x, y));
      const b = block ?? (floor ? { pos: floor, state: -1 } : undefined);
      const side = block ? hitSide(block, x, y) : 3;
      if (b && side !== undefined) {
        const end = !start && bp.palette[b.state]?.name === 'create:belt';
        to = end ? b.pos : beltTarget(bp, b, side);
        try {
          if (!start || start.some((v, i) => v !== to![i])) {
            const plan = action(b, side, shift, [0, 0, 0]);
            from = plan.from;
            to = plan.to;
            if (plan.cells) {
              if (plan.cells.some((c) => !isAir(c.state) && deps.occupies(c.pos)))
                throw Error('请先离开传送带路线。');
              text = end
                ? '右键延长 · Shift＋右键缩短 · 当前预览' + (shift ? '缩短' : '延长') + ' 1 格'
                : '右键连接 · 共 ' + plan.cells.length + ' 格（含两端） · Esc 取消';
            }
          }
        } catch (error) {
          bad = true;
          text =
            (error as Error).message + (start ? ' · Esc 取消' : end ? ' · 右键延长，Shift＋右键缩短' : '');
        }
      }
    }
    hint.textContent = walk ? text : '传送带 · ' + text;
    hint.classList.toggle('invalid', bad);
    group.visible = true;
    first.visible = !!from;
    last.visible = !!to;
    line.visible = !!(from && to);
    if (from) first.position.set(...from).addScalar(0.5);
    if (to) last.position.set(...to).addScalar(0.5);
    last.material.color.setHex(bad ? 0xff675b : 0x67f4c9);
    if (from && to) {
      const dir = new Vector3().subVectors(last.position, first.position);
      line.visible = dir.lengthSq() > 0;
      line.material.color.copy(last.material.color);
      line.position.copy(first.position).lerp(last.position, 0.5);
      line.scale.set(0.055, 0.055, dir.length());
      line.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), dir.normalize());
    }
    viewer.requestDraw();
  }
  let deferred = 0;
  function refresh() {
    clearTimeout(deferred);
    dirty = true;
    if (!request)
      request = requestAnimationFrame(() => {
        request = 0;
        if (!deps.walking()) draw();
      });
  }
  function hover(e: PointerEvent) {
    if (deps.walking() || !enabled()) return;
    point =
      e.type === 'pointerleave' || e.buttons || e.pointerType === 'touch'
        ? undefined
        : { x: e.clientX, y: e.clientY };
    shift = e.shiftKey;
    if (point && e.type === 'pointermove' && (viewer.blueprint?.blocks.length ?? 0) > 5000) {
      clearTimeout(deferred);
      deferred = window.setTimeout(refresh, 90);
      return;
    }
    refresh();
  }
  for (const key of ['pointerleave', 'pointermove', 'pointerup', 'pointerdown', 'pointercancel'] as const)
    canvas.addEventListener(key, hover, { signal });
  window.addEventListener(
    'blur',
    () => {
      point = undefined;
      shift = false;
      refresh();
    },
    { signal }
  );
  const changed = () => {
    if (enabled() && !deps.walking()) refresh();
  };
  viewer.controls.addEventListener('change', changed);
  const key = (e: KeyboardEvent) => {
    if (shift !== e.shiftKey) {
      shift = e.shiftKey;
      if (enabled()) refresh();
    }
  };
  window.addEventListener('keydown', key, { capture: true, signal });
  window.addEventListener('keyup', key, { capture: true, signal });
  signal.addEventListener(
    'abort',
    () => {
      viewer.controls.removeEventListener('change', changed);
      clearTimeout(deferred);
      cancelAnimationFrame(request);
      hint.remove();
      group.removeFromParent();
      for (const m of [first, last, line, ...sockets]) m.material.dispose();
      cube.dispose();
      edges.dispose();
    },
    { once: true }
  );
  return {
    action,
    bindings,
    hand,
    previewAt(aim?: { x: number; y: number }) {
      point = aim;
      refresh();
    },
    get origin() {
      return start;
    },
    hide,
    refresh,
    set(p?: Vec) {
      start = p;
      bindings.reset();
      refresh();
    },
    cancel() {
      if (bindings.points.length) {
        bindings.reset();
        refresh();
        deps.message('已取消绑定选点。');
        return true;
      }
      if (!start) return false;
      start = undefined;
      refresh();
      deps.message('已取消传送带起点。');
      return true;
    },
    tick(now: number, moved: boolean, heldShift: boolean) {
      // Walk mode consumes movement keys in capture phase. The hand and the
      // marker must sample the same modifier even while the camera is still.
      if (heldShift !== shift) {
        shift = heldShift;
        dirty = true;
        next = 0;
      }
      if (!enabled()) {
        if (!hint.hidden) hide();
        return;
      }
      dirty ||= moved;
      if (!dirty || now < next) return;
      const t = performance.now();
      draw();
      next = now + Math.min(250, Math.max(45, 5 * (performance.now() - t)));
    },
  };
}
