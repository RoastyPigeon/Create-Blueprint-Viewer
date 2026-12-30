import { keyLabel as key } from './shortcuts.ts';
import type { EditorDeps } from './editor.ts';
import type { Selection } from './region-tool.ts';
import type { BlockOption } from './block-catalog.ts';
import { cornerBox, profileFor, shapeFor, type Vec } from './region.ts';
import { anchorAt, type regionOverlay } from './region-overlay.ts';
import { el } from '../ui/elements.ts';

// Nothing is written to the previous selection until both corners are confirmed.
// The overlay during camera moves is only a wireframe, even for very large boxes.
export function desktopCorners(
  deps: EditorDeps,
  overlay: ReturnType<typeof regionOverlay>,
  complete: (s: Selection) => void,
  signal: AbortSignal
) {
  const canvas = deps.viewer.renderer.domElement;
  const hint = el('div', 'corner-hint');
  hint.hidden = true;
  canvas.parentElement!.append(hint);
  let canSwitch = false;
  let first: Vec | undefined,
    frame = 0,
    target: Selection | undefined;
  function status() {
    if (!target) return;
    const action = first
      ? '起点 ' + first.join(' / ') + ' · ' + target.box.size.join(' × ') + ' · 右键定对角'
      : '右键定起点';
    hint.textContent =
      (target.item ? target.item.name + ' · 贴面放置' : '自由选区 · 框住原方块') +
      ' · ' +
      action +
      ' · 拖动转视角' +
      (canSwitch ? ` · ${key('mode')} 改为${target.item ? '框住原方块' : '贴面放置'}` : '') +
      ' · Esc 取消';
  }
  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (!target) return;
    first = target = undefined;
    hint.hidden = true;
    overlay.hide();
  }
  function start(item?: BlockOption, available = !!item && item.blockId !== 'create:belt') {
    canSwitch = available;
    stop();
    if (item?.blockId === 'create:belt') item = undefined;
    const profile = profileFor(item?.blockId, deps.resources().catalog?.structures);
    target = {
      item,
      profile,
      shape: shapeFor(item?.blockId, profile),
      box: { min: [0, 0, 0], size: [1, 1, 1] },
    };
    overlay.hide();
    hint.hidden = false;
    status();
  }
  function changeTarget(item?: BlockOption) {
    if (canSwitch) start(target?.item ? undefined : item, true);
  }
  function point(e: PointerEvent) {
    const floor = deps.floor.hit(e.clientX, e.clientY);
    return anchorAt(deps.viewer, e, first?.[1] ?? (floor ? floor[1] + 1 : 0), !!target?.item);
  }
  function preview(end: Vec) {
    if (!target) return;
    target.box = cornerBox(first ?? end, end, target);
    overlay.update(target.box, [], undefined, deps.resources());
    status();
  }
  function click(e: PointerEvent) {
    if (!target || deps.blocked()) return;
    if (e.button === 0) {
      start(target.item, canSwitch);
      return;
    }
    if (e.button !== 2) return;
    const next = point(e);
    if (!next) {
      deps.message('此处没有交点，试试转动视角或按 Alt 悬空取点。');
      return;
    }
    if (!first) {
      first = next;
      preview(next);
      return;
    }
    const s = target;
    s.box = cornerBox(first, next, s);
    stop();
    complete(s);
  }
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!target) return;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (e.buttons || deps.blocked()) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!target || deps.blocked()) return;
        const next = point(e);
        if (next) preview(next);
      });
    },
    { signal }
  );
  signal.addEventListener(
    'abort',
    () => {
      stop();
      hint.remove();
    },
    { once: true }
  );
  return {
    get active() {
      return !!target;
    },
    snapshot: () => target && { target, first, canSwitch },
    resume(saved: { target: Selection; first?: Vec; canSwitch: boolean }) {
      start(saved.target.item, saved.canSwitch);
      first = saved.first;
      target = saved.target;
      status();
      overlay.update(target.box, [], undefined, deps.resources());
    },
    start,
    stop,
    click,
    changeTarget,
    status,
  };
}
