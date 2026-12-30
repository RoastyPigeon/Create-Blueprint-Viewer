import { batchToolName, keyLabel as key, type EditAction } from './shortcuts.ts';
import type { Step } from './history.ts';
import { desktopCorners } from './desktop-corners.ts';
import { walkQuill } from './walk-quill.ts';
import { regionFace } from './region-face.ts';
import { el } from '../ui/elements.ts';
import type { BlockOption } from './block-catalog.ts';
import type { EditorDeps } from './editor.ts';
import {
  axes,
  changeStorageAxis,
  adjust,
  shapeFor,
  profileFor,
  lengths,
  lengthAxis,
  wheelSteps,
  normalize,
  volume,
  occupied,
  type Vec,
  type Region,
  type Shape,
  type Action,
  coordinateLimit,
  spanLimit,
} from './region.ts';
import { modelPicker } from './model-picker.ts';
import { type Appearance } from './preview-models.ts';
import { anchorAt, faceAt, screenRay, regionOverlay } from './region-overlay.ts';

export interface Selection {
  box: Region;
  shape: Shape;
  profile?: ReturnType<typeof profileFor>;
  item?: BlockOption;
  appearance?: Appearance;
}
interface RegionProgress {
  draft?: Selection;
  confirmed?: Selection;
  show: boolean;
  action: Action;
  corners: ReturnType<ReturnType<typeof desktopCorners>['snapshot']>;
}
export function installRegion(
  host: HTMLElement,
  toolbar: HTMLElement,
  browser: HTMLElement,
  deps: EditorDeps
) {
  const { viewer } = deps,
    canvas = viewer.renderer.domElement,
    overlay = regionOverlay(viewer);
  const owner = new AbortController(),
    { signal } = owner;
  const label = el('div', 'edit-size');
  canvas.parentElement!.append(label);
  const open = el('button', 'edit-open', '选区'),
    card = el('div', 'edit-card');
  open.type = 'button';
  toolbar.append(open);
  host.append(card);
  card.innerHTML = `<div class="edit-modes"><button data-action="resize">调整大小</button><button data-action="move">移动选区</button></div>
 <p class="edit-hint">点击方块定位，点空处落在当前 Y 层，Alt＋单击可悬空。对准面连续滚动，按住 Shift 锁定面，Ctrl 缩放视角。</p>
 <div class="edit-fields"><span></span><b>X</b><b>Y</b><b>Z</b></div>
 <div class="edit-form"><select aria-label="选区用途"><option value="free">自由选区</option><option value="material">方块预览</option></select><select aria-label="多方块轴向"><option value="vaultX">沿 X 轴</option><option value="vaultZ">沿 Z 轴</option><option value="tank">沿 Y 轴</option></select></div>
 <div class="edit-appearance" hidden></div>
 <p class="edit-summary" role="status"></p><p class="edit-limit"></p>
 <div class="edit-actions"><button class="edit-save">确认选区</button><button class="edit-cancel">取消</button><button class="edit-clear">清除</button></div>
 <p class="edit-hint edit-note"></p>`;
  const apply = el('button', 'edit-apply', '批量修改…');
  card.querySelector('.edit-actions')!.after(apply);
  apply.hidden = true;
  const extra = el('div', 'edit-actions');
  const commands = ['复制', '粘贴…', '粘合', '除胶'].map((text) => el('button', '', text));
  extra.append(...commands);
  const all = el('button', '', '框选整机'),
    slice = el('button', '', '框选单片…');
  const copyTools = el('div', 'edit-actions edit-copy');
  const pick = el('button', '', `两点框选 · ${key('box')}`);
  const cornerTip = el('small');
  copyTools.append(pick, all, slice);
  apply.after(copyTools, cornerTip, extra);
  extra.hidden = true;
  let editing = false;
  const find = <T extends HTMLElement = HTMLButtonElement>(s: string) => card.querySelector<T>(s)!;
  const fields = find<HTMLElement>('.edit-fields'),
    summary = find<HTMLElement>('.edit-summary'),
    limit = find<HTMLElement>('.edit-limit');
  const models = modelPicker(find<HTMLElement>('.edit-appearance'), render);
  const [purpose, axis] = Array.from(card.querySelectorAll('select'));
  const save = find('.edit-save'),
    cancel = find('.edit-cancel'),
    clear = find('.edit-clear');
  const modes = Array.from(card.querySelectorAll<HTMLButtonElement>('[data-action]'));
  let active = false,
    show = false,
    selected: BlockOption | undefined,
    draft: Selection | undefined,
    confirmed: Selection | undefined;
  let action: Action = 'resize';
  const target = regionFace();
  const unlock = target.reset;
  const quill = walkQuill(
    deps,
    overlay,
    () => selected,
    () => deps.review(() => apply.click())
  );
  function quick(s: Selection) {
    corners.stop();
    if (!active || document.body.classList.contains('panels-hidden')) deps.openLibrary();
    draft = s;
    show = true;
    unlock();
    switchAction('resize');
    render();
  }
  const corners = desktopCorners(deps, overlay, quick, signal);
  function toggleCorners() {
    if (deps.walking() || !editing || !deps.blueprint() || deps.blocked()) return;
    if (corners.active) corners.stop();
    else {
      unlock();
      corners.start(selected);
    }
    pick.blur();
    render();
  }
  pick.onclick = toggleCorners;
  const inputs = (['min', 'size'] as const).flatMap((k) => {
    const title = k === 'min' ? '起点' : '尺寸';
    fields.append(el('span', '', title));
    return axes.map((i) => {
      const input = el('input');
      input.type = 'number';
      input.step = '1';
      input.min = String(k === 'min' ? -coordinateLimit : 1);
      input.max = String(k === 'min' ? coordinateLimit : spanLimit);
      input.setAttribute('aria-label', title + 'XYZ'[i]);
      input.onchange = () => {
        if (!draft) return;
        if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) {
          render();
          return;
        }
        const box = structuredClone(draft.box);
        box[k][i] = input.valueAsNumber;
        draft.box = normalize(box, draft.shape, i, draft.profile);
        unlock();
        render();
      };
      input.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Escape' && draft) input.value = String(draft.box[k][i]);
          input.blur();
        }
      };
      fields.append(input);
      return { input, k, i };
    });
  });
  function stamp() {
    const s = draft ?? confirmed;
    if (!s) return;
    label.textContent = s.box.size.join(' × ') + '  ·  ' + (draft ? target.label(action) : '已确认');
  }
  let visibilityChanged: (() => void) | undefined;
  function render() {
    const bp = deps.blueprint(),
      s = draft ?? confirmed;
    open.disabled = !bp;
    open.title = bp ? '框选区域或预览快捷栏方块' : '打开蓝图后框选区域';
    if (bp && !editing) open.title = '测量选区并预览方块，点「编辑」后可修改蓝图';
    if (corners.active) {
      open.textContent = `取消框选 · ${key('box')}`;
      open.title = '退出两点框选，保留之前的选区';
      card.hidden = label.hidden = true;
      browser.hidden = false;
      visibilityChanged?.();
      return;
    }
    const visible = active && show && !!bp && !!s;
    if (visible === card.hidden) visibilityChanged?.();
    open.textContent = visible
      ? host.classList.contains('book-mode')
        ? '返回配方书'
        : '方块列表'
      : !editing
        ? s
          ? '返回测量'
          : '测量选区'
        : s
          ? '返回选区'
          : '选区';
    if (deps.walking() && !deps.walkReady()) {
      open.disabled = true;
      open.title = editing ? '先点绿框落脚，再用框选工具' : '退出漫游后可测量选区';
      if (editing) open.textContent = '先落脚再框选';
    } else if (deps.walking() && editing) {
      open.textContent = `${quill.held ? '收起框选' : batchToolName} · ${key('box')}`;
      open.title = quill.held
        ? '收起框选工具，返回单格搭建'
        : '返回准星，右键选两个对角，再右键预览填充、替换或清空';
    }
    browser.hidden = visible;
    card.hidden = !visible;
    if (!visible) {
      label.hidden = true;
      if (!quill.held) overlay.hide();
      return;
    }
    const { box, shape, item } = s;
    const variant = models.render(s, deps.resources(), !!draft);
    for (const b of modes) {
      b.setAttribute('aria-pressed', String(b.dataset.action === action));
      b.disabled = !draft;
    }
    purpose.value = item ? 'material' : 'free';
    purpose.disabled = !draft;
    purpose.options[1].disabled = !selected && !item;
    purpose.options[1].textContent = item?.name ?? selected?.name ?? '请先选方块';
    axis.hidden = !s.profile || Object.keys(s.profile).length < 2;
    for (const opt of axis.options)
      opt.disabled = !s.profile?.[(['x', 'y', 'z'] as const)[lengthAxis(opt.value as Shape)]];
    axis.disabled = !draft;
    if (!axis.hidden) axis.value = shape;
    for (const { input, k, i } of inputs) {
      input.value = String(box[k][i]);
      input.disabled = !draft;
    }
    const hits = occupied(bp, box, overlay.maxSamples);
    const n = volume(box),
      conflict = !!item && hits.count > 0;
    summary.classList.toggle('conflict', conflict);
    summary.textContent =
      (draft ? '' : '已确认 · ') +
      n.toLocaleString() +
      ' 格 · ' +
      (conflict
        ? '已有 ' + hits.count + (editing ? ' 格被占用' : ' 格被占用，请移到空处')
        : '已有方块 ' + hits.count.toLocaleString() + ' 格') +
      (item && n > overlay.maxSamples ? ' · 抽样展示 ' + overlay.maxSamples + ' 格' : '');
    const limits = lengths(shape, s.profile),
      width = box.size[shape === 'tank' ? 0 : 1];
    limit.textContent =
      shape === 'free'
        ? item
          ? variant
            ? '仅预览所选外观，未检查支撑和选区外的连接。'
            : '预览默认外观，特殊放置和邻接形态暂未计算。'
          : '可包含现有方块。起点是三个轴的最小坐标。'
        : '截面同步调整 · 宽 1～' +
          limits.length +
          ' 格，当前' +
          (shape === 'tank' ? '高度' : '长度') +
          '上限 ' +
          limits[width - 1] +
          ' 格。';
    save.disabled = conflict && !editing;
    apply.hidden = extra.hidden = copyTools.hidden = cornerTip.hidden = !editing;
    cornerTip.textContent = `两点框选时右键点两个对角。${selected && selected.blockId !== 'create:belt' ? `按 ${key('mode')} 在贴面放置与框住原方块之间切换。` : ''}`;
    find<HTMLElement>('.edit-note').textContent = editing
      ? `${key('all')} 框选整机，${key('copy')} 复制，${key('paste')} 粘贴。可连续堆叠，整批一起撤销。`
      : `确认只记录本次查看的选区，不修改蓝图。${key('mode')} 切换操作，${key('confirm')} 确认，Esc 取消。${key('library')} 收起或展开侧栏。`;
    save.textContent = draft ? '确认选区' : '重新调整';
    cancel.hidden = !draft;
    clear.hidden = !confirmed;
    stamp();
    const state: import('../blueprint.ts').State | undefined =
      variant ??
      (item
        ? {
            name: item.blockId,
            properties:
              shape === 'vaultX'
                ? { axis: 'x' }
                : shape === 'vaultZ'
                  ? { axis: 'z' }
                  : s.profile?.y && (s.profile.x || s.profile.z)
                    ? { axis: 'y' }
                    : {},
          }
        : undefined);
    overlay.update(box, hits.positions, state, deps.resources(), target.current, target.locked);
  }
  function profileOf(item?: BlockOption) {
    return profileFor(item?.blockId, deps.resources().catalog?.structures);
  }
  function use(item?: BlockOption) {
    if (!draft || draft.item?.key === item?.key) return;
    const profile = profileOf(item),
      shape = shapeFor(item?.blockId, profile);
    draft = { item, shape, profile, box: normalize(draft.box, shape, undefined, profile) };
    unlock();
    render();
  }
  function switchAction(next: Action) {
    action = next;
    for (const b of modes) b.setAttribute('aria-pressed', String(b.dataset.action === action));
    stamp();
    target.changeMode();
    find<HTMLElement>('.edit-hint').textContent =
      '点击方块定位，Alt＋单击悬空。连续滚动沿用同一面，按住 Shift 可锁面。Ctrl 缩放视角。' +
      (action === 'move' ? '上下移动时，下滚升高，上滚降低。' : '上滚扩大，下滚缩小。');
  }
  function finish() {
    if (save.disabled) return;
    if (draft) {
      confirmed = draft;
      draft = undefined;
    } else if (confirmed) draft = structuredClone(confirmed);
    unlock();
    render();
    save.blur();
  }
  function revert() {
    draft = undefined;
    show = !!confirmed;
    unlock();
    render();
  }
  function reset() {
    corners.stop();
    quill.stop();
    draft = confirmed = undefined;
    show = false;
    unlock();
    overlay.reset();
    render();
  }
  open.onclick = () => {
    if (deps.walking() && editing) {
      open.blur();
      deps.toggleWalkTool();
      return;
    }
    const bp = deps.blueprint();
    if (!bp) return;
    if (corners.active) {
      toggleCorners();
      open.blur();
      return;
    }
    show = !show;
    if (show && !draft && !confirmed) {
      const [x, y, z] = bp.size;
      const rect = canvas.getBoundingClientRect();
      const initial = anchorAt(
        viewer,
        { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, altKey: false },
        Math.floor(y / 2),
        !!selected
      );
      draft = {
        box: normalize(
          { min: initial ?? [Math.floor(x / 2), y, Math.floor(z / 2)], size: [1, 1, 1] },
          'free'
        ),
        shape: shapeFor(selected?.blockId, profileOf(selected)),
        profile: profileOf(selected),
        item: selected,
      };
      switchAction('resize');
    }
    unlock();
    render();
    open.blur();
  };
  save.onclick = finish;
  cancel.onclick = revert;
  clear.onclick = reset;
  purpose.onchange = () => use(purpose.value === 'free' ? undefined : selected);
  axis.onchange = () => {
    rotateStorage(axis.value as Shape);
    axis.blur();
  };
  function rotateStorage(next: Shape) {
    if (!draft) return;
    changeStorageAxis(draft, next);
    unlock();
    render();
  }
  for (const b of modes)
    b.onclick = () => {
      switchAction(b.dataset.action as Action);
      b.blur();
    };
  const enabled = () => active && !corners.active && show && !!draft && !deps.blocked();
  viewer.regionClick = (e) => {
    if (corners.active) {
      corners.click(e);
      return true;
    }
    if (!enabled() || !draft || e.button !== 0) return false;
    const min = anchorAt(viewer, e, draft.box.min[1], !!draft.item);
    if (host.contains(document.activeElement)) (document.activeElement as HTMLElement)?.blur();
    if (min) {
      draft.box = normalize({ ...draft.box, min }, draft.shape, undefined, draft.profile);
      unlock();
      render();
    } else summary.textContent = '此处与当前层没有交点，可按 Alt 单击悬空定位。';
    return true;
  };
  function hover(x: number, y: number, scrolling = false) {
    const box = draft?.box;
    if (!box || !target.hover({ x, y }, () => faceAt(screenRay(viewer, x, y), box), scrolling)) return;
    stamp();
    overlay.highlight(target.current);
  }
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!enabled()) return;
      if (target.locked) return;
      if (e.buttons) {
        if (target.current) {
          unlock();
          stamp();
          overlay.highlight();
        }
        return;
      }
      hover(e.clientX, e.clientY);
      if (e.shiftKey) lockFace();
    },
    { signal }
  );
  canvas.addEventListener(
    'pointerleave',
    () => {
      if (target.locked) return;
      if (target.current) {
        unlock();
        stamp();
        overlay.highlight();
      }
    },
    { signal }
  );
  function lockFace() {
    if (!enabled() || !target.lock()) return;
    stamp();
    overlay.highlight(target.current, true);
  }
  function releaseFace() {
    if (!target.locked) return;
    unlock();
    // Resume picking on the next pointer move or wheel event.
    stamp();
    overlay.highlight();
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Shift') lockFace();
    },
    { signal }
  );
  window.addEventListener(
    'keyup',
    (e) => {
      if (e.key === 'Shift' && !e.shiftKey) releaseFace();
    },
    { signal }
  );
  window.addEventListener(
    'blur',
    () => {
      unlock();
      stamp();
      overlay.highlight();
    },
    { signal }
  );
  document.addEventListener(
    'wheel',
    (e) => {
      if (e.target !== canvas || e.ctrlKey || !e.deltaY || !enabled() || !draft) return;
      hover(e.clientX, e.clientY, true);
      const face = target.current;
      if (!face) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.shiftKey) lockFace();
      draft.box = adjust(
        draft.box,
        action,
        face,
        wheelSteps(action, face, e.deltaY),
        draft.shape,
        draft.profile
      );
      render();
    },
    { capture: true, passive: false, signal }
  );
  return {
    snapshot: (): RegionProgress => ({ draft, confirmed, show, action, corners: corners.snapshot() }),
    resume(progress: RegionProgress) {
      corners.stop();
      ({ draft, confirmed, show } = progress);
      unlock();
      switchAction(progress.action);
      if (active && progress.corners) corners.resume(progress.corners);
      render();
    },
    refreshKeys() {
      pick.textContent = '两点框选 · ' + key('box');
      if (corners.active) corners.status();
      if (active) render();
    },
    quill,
    overlay,
    quick,
    corners,
    toggleCorners,
    render,
    onVisibility(fn: () => void) {
      visibilityChanged = fn;
    },
    apply,
    commands,
    all,
    slice,
    get visible() {
      return corners.active || (active && show && !!(draft ?? confirmed));
    },
    get current() {
      if (corners.active) return;
      return quill.held ? quill.current : (draft ?? confirmed);
    },
    setEditing(value: boolean) {
      if (!value) corners.stop();
      editing = value;
      render();
    },
    refresh(offset: Vec, commit = false) {
      corners.stop();
      quill.refresh(offset, commit);
      if (!quill.held && commit && draft) {
        confirmed = draft;
        draft = undefined;
      }
      for (const s of [draft, confirmed]) if (s) for (const axis of axes) s.box.min[axis] += offset[axis];
      if (commit && !quill.held) show = false;
      unlock();
      render();
    },
    showList() {
      if (corners.active) {
        corners.stop();
        render();
      }
      if (deps.walking() && editing) {
        render();
        return;
      }
      if (show) {
        show = false;
        unlock();
        render();
      }
    },
    select(item?: BlockOption) {
      selected = item;
      if (corners.active) {
        corners.start(item);
        return;
      }
      quill.select();
      if (quill.held) return;
      if (draft) use(item);
      else render();
    },
    setActive(on: boolean) {
      if (active === on) {
        if (!on && editing) render();
        return;
      }
      if (!on) corners.stop();
      active = on;
      unlock();
      render();
    },
    reset,
    previewPaste(area: Region, invalid: boolean, step: Step | undefined, shift: Vec) {
      overlay.update(
        area,
        [],
        undefined,
        deps.resources(),
        undefined,
        false,
        invalid ? 'invalid' : 'region',
        step ? { paste: { step, origin: area.min.map((v, i) => v - shift[i]) as Vec } } : undefined
      );
      label.textContent =
        area.size.join(' × ') +
        (invalid
          ? ' · 无法粘贴'
          : step && step.changes.length > overlay.maxSamples
            ? ' · 抽样预览'
            : ' · 粘贴范围');
    },
    project() {
      if (!corners.active && active && show) overlay.project(label);
    },
    key(e: KeyboardEvent, command?: EditAction) {
      if (corners.active) {
        if (e.key === 'Escape') toggleCorners();
        else if (command === 'mode') {
          if (!e.repeat) corners.changeTarget(selected);
        } else return false;
        return true;
      }
      if (!enabled()) return false;
      if (command === 'turn' || command === 'reverse') {
        if (!axis.hidden && ['vaultX', 'vaultZ'].includes(draft!.shape)) {
          const next = draft!.shape === 'vaultX' ? 'vaultZ' : 'vaultX';
          if (!draft!.profile?.[next === 'vaultX' ? 'x' : 'z']) return false;
          if (!e.repeat) {
            rotateStorage(next);
          }
          return true;
        }
        return models.rotate(command === 'reverse', e.repeat);
      }
      if (e.key === 'Escape') revert();
      else if (command === 'mode' && (e.code !== 'Tab' || !host.contains(document.activeElement))) {
        if (!e.repeat) switchAction(action === 'move' ? 'resize' : 'move');
      } else if (command === 'confirm' && !(e.code === 'Enter' && e.target instanceof HTMLButtonElement))
        finish();
      else return false;
      return true;
    },
    get rim() {
      return overlay.rim;
    },
    get selection() {
      return confirmed ? structuredClone(confirmed) : undefined;
    },
    dispose() {
      owner.abort();
      viewer.regionClick = undefined;
      label.remove();
      quill.dispose();
      overlay.dispose();
    },
  };
}
