import { isAir, visible, type Block } from '../blueprint.ts';
import { dragged } from '../ui/pointer-intent.ts';
import type { BlockOption } from './block-catalog.ts';
import type { EditorDeps } from './editor.ts';
import type { installRegion, Selection } from './region-tool.ts';
import type { installWorkbench } from './workbench.ts';
import { cornerBox, contains, profileFor, shapeFor, type Vec } from './region.ts';
import { anchorAt } from './region-overlay.ts';
import { regionMaterial } from './placement.ts';

// Claim the press before OrbitControls. Crossing the click threshold is sticky,
// including when Shift is released first or the pointer returns to the start.
export function installQuickRegion(
  deps: EditorDeps,
  region: ReturnType<typeof installRegion>,
  work: ReturnType<typeof installWorkbench>,
  selection: () => BlockOption | undefined,
  signal: AbortSignal
) {
  const { viewer } = deps,
    canvas = viewer.renderer.domElement;
  const capture = { capture: true, signal };
  let press: PointerEvent | undefined,
    drag = false,
    start: Vec | undefined,
    draft: Selection | undefined,
    pending = 0;
  function done() {
    if (pending) cancelAnimationFrame(pending);
    pending = 0;
    const id = press?.pointerId;
    press = undefined;
    if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    if (drag) region.render();
    drag = false;
    draft = undefined;
    start = undefined;
  }
  function pick(e: PointerEvent) {
    if (!press || deps.blocked() || deps.walking()) return;
    if (!start) {
      const item = work.enabled ? selection() : undefined;
      if (item?.blockId === 'create:belt') return;
      const profile = profileFor(item?.blockId, deps.resources().catalog?.structures);
      const support = viewer.walkBlockAt(press.clientX, press.clientY);
      const floor = deps.floor.hit(press.clientX, press.clientY);
      if (!support && !floor && !press.altKey) return;
      start = anchorAt(viewer, press, (floor?.[1] ?? -1) + 1, !!item);
      if (!start) return;
      draft = {
        item,
        shape: shapeFor(item?.blockId, profile),
        profile,
        box: { min: start, size: [1, 1, 1] },
      };
    }
    if (!draft) return;
    const end = anchorAt(viewer, e, start[1], !!draft.item);
    if (!end) return;
    draft.box = cornerBox(start, end, draft);
    const res = deps.resources();
    region.overlay.update(draft.box, [], regionMaterial(res, draft), res);
    return draft;
  }
  function many(blocks: Block[], toggle = false) {
    const set = new Set(viewer.multiPicked);
    for (const b of blocks)
      if (toggle && set.has(b)) set.delete(b);
      else set.add(b);
    viewer.selectMany([...set]);
    deps.message(set.size ? '已多选 ' + set.size + ' 个方块 · 右键隐藏菜单 · Esc 清除' : '已取消多选。');
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (
        e.button !== 2 ||
        e.pointerType !== 'mouse' ||
        region.corners.active ||
        !e.shiftKey ||
        e.ctrlKey ||
        e.metaKey ||
        deps.walking() ||
        !deps.blueprint() ||
        deps.blocked() ||
        !viewer.controls.enabled
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      done();
      press = e;
      canvas.setPointerCapture(e.pointerId);
    },
    capture
  );
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!press || e.pointerId !== press.pointerId) return;
      e.stopImmediatePropagation();
      drag ||= dragged(press, e);
      if (!drag) return;
      if (pending) cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => {
        pending = 0;
        pick(e);
      });
    },
    capture
  );
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (!press || e.pointerId !== press.pointerId) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const bp = deps.blueprint();
      if (
        !bp ||
        deps.blocked() ||
        deps.walking() ||
        document.elementFromPoint(e.clientX, e.clientY) !== canvas
      )
        return done();
      drag ||= dragged(press, e);
      const edit = work.enabled,
        box = drag ? pick(e) : undefined,
        wasDrag = drag;
      done();
      if (!wasDrag) {
        if (edit) {
          if (!selection() || region.visible) {
            region.toggleCorners();
            region.corners.click(e);
          } else work.click(2, true, e.clientX, e.clientY);
          return;
        }
        const block = viewer.walkBlockAt(e.clientX, e.clientY);
        if (block) many([block], true);
        return;
      }
      if (!box)
        return deps.message(
          edit && selection()?.blockId === 'create:belt'
            ? '传送带请用右键依次选择两端。'
            : '从方块或虚拟地板上开始拖框。'
        );
      if (!edit) {
        many(
          bp.blocks.filter(
            (b) =>
              contains(box.box, b.pos) &&
              visible(b.pos, viewer.slice) &&
              !viewer.visibility.hidden.has(b) &&
              !isAir(bp.palette[b.state])
          )
        );
        return;
      }
      deps.openLibrary();
      region.quick(box);
      if (box.item) region.apply.click();
    },
    capture
  );
  for (const event of ['pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(
      event,
      (e) => {
        if (e.pointerId === press?.pointerId) done();
      },
      capture
    );
  window.addEventListener('blur', done, { signal });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || deps.walking() || deps.blocked()) return;
      if (press) done();
      else if (viewer.multiPicked.length) manyClear();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    capture
  );
  function manyClear() {
    viewer.select();
    deps.message('已取消多选。');
  }
  signal.addEventListener('abort', done, { once: true });
}
