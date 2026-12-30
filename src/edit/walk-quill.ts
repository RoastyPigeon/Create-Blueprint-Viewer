import { batchToolName, keyLabel as key, type EditAction } from './shortcuts.ts';
import type { EditorDeps } from './editor.ts';
import type { Selection } from './region-tool.ts';
import { regionFace } from './region-face.ts';
import type { BlockOption } from './block-catalog.ts';
import { el } from '../ui/elements.ts';
import {
  changeStorageAxis,
  cornerBox,
  adjust,
  axes,
  lengthAxis,
  normalize,
  occupied,
  profileFor,
  shapeFor,
  wheelSteps,
  type Action,
  type Region,
  type Vec,
} from './region.ts';
import { faceAt, screenRay, type regionOverlay } from './region-overlay.ts';
import { modelPicker } from './model-picker.ts';
import { regionMaterial, orientationText } from './placement.ts';

import { bindingTool } from './binding-targets.ts';
export function walkQuill(
  deps: EditorDeps,
  overlay: ReturnType<typeof regionOverlay>,
  selection: () => BlockOption | undefined,
  apply: () => void
) {
  const viewer = deps.viewer;
  const hud = el('div', 'walk-quill'),
    icon = el('img'),
    line = el('strong'),
    hint = el('small');
  icon.alt = '';
  icon.hidden = true;
  hud.append(icon, line, hint);
  hud.hidden = true;
  deps.floor.hud.append(hud);
  let held = false,
    first: Vec | undefined,
    draft: Selection | undefined,
    mode: Action = 'resize';
  const target = regionFace();
  const models = modelPicker(el('div'), render);
  let onChange: (() => void) | undefined;
  function stage() {
    const item = selection();
    if (!held)
      return item?.blockId === 'create:belt'
        ? 'belt'
        : (bindingTool(item?.blockId, deps.resources().bindingTargets) ?? 'single');
    if (!item) return 'empty';
    return first ? 'corner' : draft ? mode : 'start';
  }
  function status() {
    const name = selection()?.name ?? `按 ${key('library')} 选择材料`;
    const size = draft?.box.size.join(' × ');
    const state = draft && !draft.profile && !first ? regionMaterial(deps.resources(), draft) : undefined;
    const direction = state && orientationText(state);
    line.textContent =
      batchToolName +
      ' · ' +
      name +
      (size ? ' · ' + size : '') +
      (direction ? ' · ' + direction : '') +
      (draft?.profile ? ' · ' + 'XYZ'[lengthAxis(draft.shape)] + ' 轴' : '');
    hint.textContent = first
      ? '起点已定 · 预览对角'
      : draft
        ? target.label(mode)
        : selection()
          ? '等待选起点'
          : '未选材料';
    onChange?.();
  }
  function render() {
    if (!held) return;
    if (!draft) overlay.hide();
    else if (first) overlay.update(draft.box, [], undefined, deps.resources());
    else {
      const bp = deps.blueprint();
      if (!bp) return;
      const res = deps.resources();
      models.render(draft, res, true);
      overlay.update(
        draft.box,
        occupied(bp, draft.box, overlay.maxSamples).positions,
        regionMaterial(res, draft),
        res,
        target.current,
        target.locked
      );
    }
    status();
  }
  function clear() {
    draft = first = undefined;
    target.reset();
    mode = 'resize';
    render();
  }
  function stop() {
    if (!held) return;
    held = false;
    clear();
    hud.hidden = true;
    overlay.hide();
  }
  function toggle() {
    if (held) {
      stop();
      return;
    }
    held = true;
    hud.hidden = false;
    icon.hidden = true;
    void deps.icons
      .icon('create:schematic_and_quill')
      .then((url) => {
        if (url && held) {
          icon.src = url;
          icon.hidden = false;
        }
      })
      .catch(() => {});
    clear();
  }
  function point(): Vec | undefined {
    const aim = deps.aim();
    if (!aim) return;
    const { x, y } = aim,
      ray = screenRay(viewer, x, y),
      b = viewer.walkBlockAt(x, y);
    if (b) {
      const pos: Vec = [...b.pos],
        side = faceAt(ray, { min: pos, size: [1, 1, 1] });
      if (side) pos[side.axis] += side.side;
      return pos;
    }
    const floor = deps.floor.hit(x, y);
    return floor
      ? [floor[0], floor[1] + 1, floor[2]]
      : ray.at(4, viewer.camera.position.clone()).floor().toArray();
  }
  function material(box: Region): Selection {
    const item = selection(),
      profile = profileFor(item?.blockId, deps.resources().catalog?.structures),
      shape = shapeFor(item?.blockId, profile);
    return { item, shape, profile, box: normalize(box, shape, undefined, profile) };
  }
  function update(scrolling = false) {
    if (!held || !draft || target.locked || deps.blocked()) return;
    if (first) {
      const end = point();
      if (!end) return;
      const next = cornerBox(first, end, draft);
      if (axes.every((i) => next.min[i] === draft!.box.min[i] && next.size[i] === draft!.box.size[i])) return;
      draft.box = next;
      render();
      return;
    }
    const aim = deps.aim();
    if (!aim) return;
    const ray = screenRay(viewer, aim.x, aim.y);
    const box = draft.box;
    if (!target.hover(ray, () => faceAt(ray, box), scrolling)) return;
    overlay.highlight(target.current);
    hint.textContent = target.label(mode);
  }
  function corners(start: Vec, end?: Vec, preview = false) {
    if (!held) return;
    target.reset();
    first = end && !preview ? undefined : start;
    draft = material({ min: start, size: [1, 1, 1] });
    if (end) draft.box = cornerBox(start, end, draft);
    render();
  }
  function click(button: number) {
    if (deps.blocked()) return;
    if (button === 0) {
      clear();
      return;
    }
    if (button !== 2) return;
    if (!selection()) {
      deps.message(`请按 ${key('library')} 选择要放置的方块，或切换到有材料的快捷格。`);
      return;
    }
    if (draft && !first) return apply();
    const pos = point();
    if (!pos) return;
    corners(first ?? pos, first ? pos : undefined);
    update();
  }
  function lock(on: boolean) {
    if (!held || !draft || first) return;
    if (on) {
      if (!target.lock()) return;
    } else {
      target.reset();
      update();
    }
    overlay.highlight(target.current, target.locked);
    hint.textContent = target.label(mode);
  }
  return {
    get held() {
      return held;
    },
    stage,
    corners,
    clear,
    onChange(notify: () => void) {
      onChange = notify;
    },
    get adjusting() {
      return held && !!draft && !first;
    },
    get current() {
      return draft;
    },
    stop,
    update,
    click,
    toggle,
    lock,
    select() {
      if (!held) {
        onChange?.();
        return;
      }
      if (draft && draft.item?.key !== selection()?.key) {
        target.reset();
        draft = material(draft.box);
        update();
      }
      render();
    },
    refresh(delta: Vec, commit: boolean) {
      if (!held) return;
      if (commit) {
        clear();
        return;
      }
      target.reset();
      if (first) first = first.map((v, i) => v + delta[i]) as Vec;
      if (draft) for (const i of axes) draft.box.min[i] += delta[i];
      render();
    },
    pause(on: boolean) {
      if (held) {
        hud.hidden = on;
        target.reset();
        if (!on) {
          update();
          render();
        }
      }
    },
    wheel(delta: number, shift: boolean) {
      if (!draft || first || deps.blocked() || !delta) return;
      update(true);
      const face = target.current;
      if (!face) return;
      if (shift) lock(true);
      draft.box = adjust(draft.box, mode, face, wheelSteps(mode, face, delta), draft.shape, draft.profile);
      render();
    },
    key(e: KeyboardEvent, command?: EditAction) {
      if (!held || !command || !['turn', 'reverse', 'mode', 'confirm', 'remove'].includes(command))
        return false;
      if (!e.repeat && !deps.blocked()) {
        if (command === 'remove') clear();
        else if (command === 'confirm') click(2);
        else if (draft && !first) {
          if (command === 'mode') {
            mode = mode === 'resize' ? 'move' : 'resize';
            target.changeMode();
            update();
            status();
          } else if (draft.profile?.x && draft.profile.z) {
            const next = draft.shape === 'vaultX' ? 'vaultZ' : 'vaultX';
            changeStorageAxis(draft, next);
            target.reset();
            update();
            render();
          } else if (!models.rotate(command === 'reverse', false)) deps.message('当前材料没有可旋转的方向。');
        }
      }
      return true;
    },
    dispose() {
      onChange = undefined;
      hud.remove();
    },
  };
}
