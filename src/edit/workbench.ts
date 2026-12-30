import { preferences } from '../session/storage.ts';
import { keyLabel as key, type EditAction } from './shortcuts.ts';
import { isAir, type Blueprint, type Block, type State } from '../blueprint.ts';
import { projectControls } from './project-controls.ts';
import { setTip } from '../info-tip.ts';
import { materialKind } from '../material-kinds.ts';
import { editsOf, sessionOf } from '../session/blueprint-session.ts';
import { el } from '../ui/elements.ts';
import type { EditorDeps } from './editor.ts';
import type { installPalette } from './palette.ts';
import type { installRegion } from './region-tool.ts';
import { faceAt, screenRay, pasteFraming } from './region-overlay.ts';
import { EditHistory, translate, type Step } from './history.ts';
import type { Vec } from './region.ts';
import { placementControls } from './state-options.ts';
import { against, placementSite, faceNames, regionMaterial, rotateState } from './placement.ts';
import { placementGuide } from './placement-guide.ts';
import { isWalkDoor } from '../scene/walk-doors.ts';
import { bindingIntent, type BindingPoint } from './binding-targets.ts';
import { beltLine } from './belts.ts';
import { machineBounds } from './blank.ts';
import { copyArea, type SelectionCopy } from './clipboard.ts';
import {
  slicePanel,
  singleWarning,
  confirmChange,
  pastePanel,
  batchPanel,
  historyPanel,
} from './edit-dialogs.ts';

export function installWorkbench(
  deps: EditorDeps,
  palette: ReturnType<typeof installPalette>,
  region: ReturnType<typeof installRegion>,
  signal: AbortSignal
) {
  const node = (id: string) => document.getElementById('edit-' + id)!;
  const button = (id: string) => node(id) as HTMLButtonElement;
  const bar = node('bar'),
    toggle = button('toggle'),
    undo = button('undo'),
    redo = button('redo'),
    timeline = button('history'),
    card = node('block');
  const canvas = deps.viewer.renderer.domElement;
  const describe = (step: Step, bp: Blueprint) =>
    singleWarning(step, bp, (state) => deps.resources().name(state));
  const guide = placementGuide(
    deps,
    () => enabled && !region.visible && !region.quill.held,
    () => palette.selected,
    region.overlay,
    hitSide,
    signal
  );
  region.onVisibility(() => {
    guide.hand.ground();
    guide.set();
  });
  const binding = guide.bindings;
  const hand = guide.hand;
  const hint = document.querySelector<HTMLElement>('.viewport-hint')!;
  const controls = () =>
    `左键破坏 · 右键贴面放置 · Shift + 右键单击替换，指向可绑定目标时贴面放置，拖动批量放置 · ${key('box')} 两点框选 · 中键吸取`;
  let viewHint = '';
  const more = button('more');
  let expanded = preferences.getItem('edit-tools') === 'all';
  const tools = () => {
    more.hidden = !enabled;
    more.setAttribute('aria-expanded', String(expanded));
    more.textContent = expanded ? '收起工具' : '更多工具';
    document.body.classList.toggle('edit-simple', enabled && !expanded);
  };
  more.onclick = () => {
    expanded = !expanded;
    preferences.setItem('edit-tools', expanded ? 'all' : 'simple');
    tools();
  };
  function editing(on: boolean) {
    if (enabled === on) return;
    if (on) {
      viewHint = hint.dataset.tip ?? '';
      deps.viewer.select();
    }
    enabled = on;
    hand.reset();
    palette.setEditing(on);
    tools();
    const { viewer } = deps;
    viewer.kinetic.compactMotor = on;
    viewer.editNavigation = on;
    deps.editingChanged();
    if (viewer.kineticEnabled && viewer.kinetic.simulation) viewer.setKineticEnabled(true);
    guide.set();
    pointer = undefined;
    cardHistory = false;
    updateTip(on);
    region.setEditing(on);
  }
  function updateTip(on: boolean) {
    setTip(
      hint,
      on
        ? controls() +
            `\n指向方块按 ${key('turn')} 转向，${key('reverse')} 反向。${key('undo')} 撤销，${key('redo')} 重做。${key('box')} 两次右键框选，中途可转动视角。${key('all')} 框选整机，${key('copy')} 复制，${key('paste')} 粘贴。\n左键拖动旋转 · 右键拖动平移 · 选区开启时暂停单格编辑。\n触屏轻点或从查找结果定位可打开编辑卡片。`
        : viewHint
    );
  }
  let clipboard: SelectionCopy | undefined;
  function copiedRegion() {
    return clipboard?.origin && history
      ? { min: translate(clipboard.origin, history.frame.shift), size: clipboard.size }
      : undefined;
  }
  const drafts = projectControls(
    deps,
    () => history,
    () => getHistory(deps.blueprint()!),
    (h) => {
      history = h;
      originalKey = undefined;
      clipboard = undefined;
      guide.set();
      region.reset();
      editing(true);
      deps.openLibrary();
    },
    sync,
    signal
  );
  let originalKey: string | undefined;
  let history: EditHistory | undefined,
    enabled = false,
    cardHistory = false,
    block: Block | undefined,
    side = 3,
    pointer: { x: number; y: number } | undefined;
  function getHistory(bp: Blueprint) {
    if (!history) originalKey = sessionOf(bp).key;
    history ??= new EditHistory(bp, (b) => editsOf(bp).savedState(b));
    history.profiles = deps.resources().catalog?.structures;
    history.bindings = binding.table();
    history.ground = deps.floor.solid;
    return history;
  }
  let wasWalking = false;
  function sync() {
    const walking = deps.walking();
    if (wasWalking !== walking) {
      wasWalking = walking;
      if (enabled) {
        if (walking) {
          const instructions = '漫游搭建 · 按 ' + key('walkHelp') + ' 收起或展开右侧操作提示';
          setTip(hint, instructions);
          deps.message(instructions);
        } else {
          updateTip(true);
          deps.message('已返回普通编辑。');
        }
      }
    }
    guide.refresh();
    bar.hidden = !deps.blueprint() || walking;
    const bp = deps.blueprint();
    if (!walking) {
      if (bp) deps.floor.update(enabled ? 'edit' : 'view');
      else deps.floor.hide();
    }
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.textContent = enabled ? '退出编辑' : '编辑';
    const index = history?.index ?? 0;
    undo.disabled = !index;
    redo.disabled = index === (history?.entries.length ?? 0);
    timeline.textContent = '历史 · ' + index;
    for (const c of [undo, redo, timeline, button('keys')]) c.hidden = !enabled;
    drafts.render(enabled, index);
    drawCard();
  }
  // Only move the selection back if it still frames this paste. A later manual
  // selection takes precedence. Nothing in the history payload depends on the UI.
  type Box = import('./region.ts').Region;
  const boundAt = new WeakMap<Step, Vec>();
  const pasteSelections = new WeakMap<Step, { before: Box; after: Box }>();
  function run(target: Step | number, focus?: Vec, batch = false, pasted?: Box) {
    const h = history;
    if (!h || deps.blocked()) return;
    if (
      typeof target !== 'number' &&
      deps.walking() &&
      target.changes.some(
        (c) =>
          c.after && (!c.before || isAir(c.before.state)) && deps.occupies(translate(c.pos, h.frame.shift))
      )
    ) {
      deps.message(`无法在自己站立的位置放置方块，请挪开或按 ${key('spectator')} 切换穿墙观察。`);
      return;
    }
    const destination = typeof target === 'number' ? undefined : boundAt.get(target);
    if (typeof target !== 'number' && deps.walking()) {
      target.input = batch ? 'walk-region' : 'walk-single';
    }
    const targets = destination ? binding.points.slice() : [];
    guide.set();
    const restore =
      typeof target === 'number' ? h.entries[target < h.index ? target : target - 1] : undefined;
    const prior = region.visible && !deps.walking() ? region.current?.box : undefined;
    const before = pasted && prior ? structuredClone(prior) : undefined;
    let follow: Box | undefined;
    if (prior && restore && typeof target === 'number' && Math.abs(target - h.index) === 1) {
      const pair = pasteSelections.get(restore);
      if (pair) {
        const undoing = target < h.index,
          source = undoing ? pair.after : pair.before;
        if (prior.min.every((n, i) => n === source.min[i] && prior.size[i] === source.size[i]))
          follow = structuredClone(undoing ? pair.before : pair.after);
      }
    }
    if (restore?.changes.length === 1 && !block && cardHistory)
      focus = translate(restore.changes[0].pos, h.frame.shift);
    void deps.task(async () => {
      let movement: Vec = [0, 0, 0];
      await h.run(target, async (bp, offset) => {
        if (target === 0) sessionOf(bp).key = originalKey;
        await deps.draw(bp, offset, focus);
        movement = offset;
      });
      drafts.changed();
      region.refresh(movement, batch);
      if (movement.some(Boolean)) {
        const change = movement
          .map((n, i) => (n ? 'XYZ'[i] + (n > 0 ? ' +' : ' ') + n : ''))
          .filter(Boolean)
          .join('，');
        deps.message(
          '原点已调整，原有坐标统一平移 ' +
            change +
            '。' +
            (pasted ? '已选中新粘贴范围。' : '选区坐标已同步。')
        );
      }
      if (typeof target !== 'number' && target.adhesive) deps.showGlue();
      palette.blueprintChanged();
      if (pasted && !deps.walking()) {
        deps.openLibrary();
        const result = { min: translate(pasted.min, movement), size: pasted.size };
        if (before && typeof target !== 'number')
          pasteSelections.set(target, { before, after: structuredClone(result) });
        region.quick({ shape: 'free', box: result });
        if (!movement.some(Boolean))
          deps.message(`已框选新粘贴的范围，含份与份之间的空隙。${key('undo')} 一次撤销。`);
      } else if (follow) region.quick({ shape: 'free', box: follow });
      sync();
      if (destination && targets.length) binding.confirm(targets, destination, movement);
    });
  }
  // Browser-native confirm() releases pointer lock. Use the same pause, review
  // and resume path as a batch, even when just one configured block is affected.
  function submit(step: Step, warning: string, focus?: Vec, batch = false) {
    const apply = () => run(step, focus, batch);
    if (!warning) return apply();
    const open = () => confirmChange(step.title, warning, apply);
    if (deps.walking()) deps.review(open);
    else open();
  }
  toggle.onclick = () => {
    if (deps.blocked()) return;
    editing(!enabled);
    toggle.blur();
    if (enabled) deps.openLibrary();
    sync();
    deps.message(
      enabled
        ? matchMedia('(pointer:coarse)').matches
          ? '轻点方块打开编辑卡片。修改会暂存在本机。'
          : controls() + ' · 拖动仍可旋转或平移'
        : '已回到查看模式，保留本次编辑。'
    );
  };
  undo.onclick = () => {
    if (history?.index) run(history.index - 1);
  };
  redo.onclick = () => {
    if (history && !redo.disabled) run(history.index + 1);
  };
  timeline.onclick = () => {
    const bp = deps.blueprint();
    if (bp && !deps.blocked()) historyPanel(getHistory(bp), run);
  };
  region.apply.onclick = () => {
    const bp = deps.blueprint(),
      s = region.current;
    if (!bp || !s || !enabled || deps.blocked()) return;
    const res = deps.resources();
    batchPanel(
      getHistory(bp),
      bp,
      s.box,
      regionMaterial(res, s) ??
        (palette.selected ? res.displayState({ name: palette.selected.blockId, properties: {} }) : undefined),
      (state) => res.name(state),
      (step) => run(step, undefined, true)
    );
  };
  const [copy, paste, glue, unglue] = region.commands;
  function selectBox(box: import('./region.ts').Region, type: string) {
    deps.openLibrary();
    guide.set();
    region.quick({ shape: 'free', box });
    deps.message('已框选' + type + `，包含范围内隐藏的方块。${key('copy')} 复制，${key('paste')} 粘贴。`);
  }
  region.slice.onclick = () => {
    const bp = deps.blueprint();
    if (!enabled || !bp || deps.blocked() || deps.walking()) return;
    try {
      slicePanel(machineBounds(bp), deps.viewer.slice, (box) => selectBox(box, '单片'));
    } catch (e) {
      deps.message((e as Error).message);
    }
  };
  region.all.onclick = () => {
    const bp = deps.blueprint();
    if (!enabled || !bp || deps.blocked() || deps.walking()) return;
    try {
      selectBox(machineBounds(bp), '整机');
    } catch (e) {
      deps.message((e as Error).message);
    }
  };
  for (const button of region.commands)
    button.onclick = () => {
      const bp = deps.blueprint(),
        box =
          region.visible || region.quill.held
            ? region.current?.box
            : button === paste
              ? copiedRegion()
              : undefined;
      if (!enabled || deps.blocked() || !box || !bp) return;
      try {
        const h = getHistory(bp);
        if (button === copy) {
          clipboard = undefined;
          clipboard = copyArea(bp, box, (b) => editsOf(bp).savedState(b), binding.table());
          clipboard.origin = box.min.map((v, i) => v - h.frame.shift[i]) as Vec;
          deps.message(
            '已复制 ' + clipboard.cells.length + ` 格。${key('paste')} 可紧贴选区堆叠或输入坐标。`
          );
        } else if (button === paste) {
          if (!clipboard) return deps.message('请先复制一个选区。');
          const frame = pasteFraming(deps.viewer);
          pastePanel(
            h,
            bp,
            clipboard,
            box,
            (state) => deps.resources().name(state),
            (step, area) => {
              region.render();
              run(step, undefined, true, area);
            },
            (area, invalid, step) => {
              if (deps.walking()) return;
              frame(invalid && area && area.size.some((n) => n > 4096) ? undefined : area);
              if (!area) {
                region.render();
                return;
              }
              region.previewPaste(area, !!invalid, step, h.frame.shift);
            }
          );
        } else {
          const step = h.glue(box, button === unglue);
          const warning =
            button === unglue
              ? '将移除与选区相交的 ' +
                (step.adhesive!.before.length - step.adhesive!.after.length) +
                ' 整处强力胶，可撤销。'
              : '';
          submit(step, warning, undefined, true);
        }
      } catch (e) {
        deps.message((e as Error).message);
      }
    };
  function single(title: string, pos: Vec, material?: State, adjacent = false) {
    const bp = deps.blueprint();
    if (!enabled || !bp || deps.blocked()) return;
    try {
      const step = getHistory(bp).plan({
        title,
        box: { min: pos, size: [1, 1, 1] },
        operation: material ? (adjacent ? 'empty' : 'fill') : 'clear',
        material,
      });
      if (!step.changes.length) {
        deps.message(adjacent ? '该位置已有方块。需要覆盖时，请选中它并使用替换。' : '方块没有变化。');
        return;
      }
      submit(step, describe(step, bp), block ? pos : undefined);
    } catch (e) {
      deps.message((e as Error).message);
    }
  }
  function sample(b: Block) {
    const bp = deps.blueprint();
    if (!bp) return;
    const state = bp.palette[b.state];
    const id = materialKind(state, deps.resources().catalog?.blockItems)?.itemId;
    if (!palette.canEquip(id ?? '')) deps.openLibrary();
    if (id && palette.canEquip(id)) {
      palette.equip(id);
      deps.message('已吸取 ' + deps.resources().name(state) + ' 到当前快捷格。');
    } else deps.message('当前资源未提供可选用的对应方块。');
  }
  function saved(bp: Blueprint, b: Block) {
    return bp.palette[editsOf(bp).savedState(b)];
  }
  function place(b: Block, side: number, replace: boolean, pointerAction = false) {
    const item = palette.selected;
    if (!item) {
      deps.message('请先从方块库选用方块，或用中键吸取。');
      return;
    }
    const res = deps.resources();
    if (item.blockId === 'create:belt') {
      const bp = deps.blueprint()!;
      try {
        const h = getHistory(bp);
        const plan = guide.action(b, side, replace, h.frame.shift);
        if (!plan.cells) {
          guide.set(plan.to);
          deps.message('传送带起点 ' + plan.to.join(' / ') + '。右键选终点，Esc 取消。');
          return;
        }
        const step = h.planCells(
          plan.title,
          plan.cells,
          true,
          [],
          bp.palette[b.state]?.name === 'create:belt'
        );
        submit(step, describe(step, bp));
      } catch (error) {
        deps.message((error as Error).message);
      }
      return;
    }
    const bp = deps.blueprint()!;
    const site = placementSite(item.blockId, b.pos, side, b.state < 0 ? undefined : saved(bp, b));
    if (site.gap && (!replace || pointerAction)) {
      replace = false;
      for (const pos of [site.gap, site.pos]) {
        const occupied = deps.viewer.blockAt(pos);
        if (occupied && !isAir(saved(bp, occupied))) {
          deps.message('上方需要两格空间，已保留下方设备。');
          return;
        }
      }
    }
    const state =
      deps.walking() || b.state < 0
        ? hand.material(item, site.face, replace)
        : replace
          ? res.displayState({ name: item.blockId, properties: {} })
          : against(res, item, site.face);
    const pos = replace ? b.pos : site.pos;
    const table = binding.table();
    if (
      table &&
      table.devices[item.blockId] &&
      (binding.points.length || table.devices[item.blockId].tool === 'storage')
    ) {
      try {
        const step = getHistory(bp).planBinding(
          (binding.points.length ? '绑定并放置 ' : '放置 ') + item.name,
          pos,
          state,
          binding.points,
          (bp.dataVersion ?? res.dataVersion) === 3465,
          replace
        );
        if (binding.points.length) boundAt.set(step, pos);
        submit(step, describe(step, bp), block ? pos : undefined);
      } catch (error) {
        deps.message((error as Error).message);
      }
      return;
    }
    single((replace ? '替换为 ' : '放置 ') + item.name, pos, state, !replace);
  }
  function remove(b: Block) {
    const bp = deps.blueprint();
    if (bp && saved(bp, b).name === 'create:belt') {
      try {
        const line = beltLine(bp, b, (p) => deps.viewer.blockAt(p));
        const step = getHistory(bp).planCells(
          '拆除传送带',
          line.map((c) => ({ pos: c.pos, state: c.shaft ?? { name: 'minecraft:air', properties: {} } })),
          true
        );
        submit(
          step,
          '将拆除整条传送带（' +
            line.length +
            ' 格），保留端轴和中间带轮的传动轴。带上物品会一并移除，可撤销。' +
            describe(step, bp)
        );
      } catch (error) {
        deps.message((error as Error).message);
      }
      return;
    }
    if (bp) single('删除 ' + deps.resources().name(saved(bp, b)), b.pos);
  }
  function rotate(block: Block, reverse: boolean) {
    const bp = deps.blueprint();
    if (!bp) return;
    const s = rotateState(deps.resources(), saved(bp, block), reverse);
    if (s) single(reverse ? '逆时针转向' : '顺时针转向', block.pos, s);
    else deps.message('没有可旋转的方向属性。');
  }
  function drawCard() {
    const b = block,
      bp = deps.blueprint();
    card.replaceChildren();
    card.hidden = !enabled || !b || !bp || deps.walking();
    if (!b || !bp || card.hidden) return;
    const res = deps.resources(),
      s = saved(bp, b),
      item = palette.selected;
    const actions = el('div', 'edit-one'),
      face = el('select');
    face.setAttribute('aria-label', '贴面方向');
    faceNames.forEach((name, i) => face.append(new Option(name, String(i))));
    face.value = String(side);
    face.onchange = () => {
      side = Number(face.value);
      face.blur();
    };
    function action(key: string, title: string, fn: () => void, disabled = false) {
      const btn = el('button', '', title);
      btn.disabled = disabled;
      btn.dataset.edit = key;
      btn.onclick = fn;
      actions.append(btn);
    }
    actions.append(face);
    action('place', '贴面放置', () => place(b, side, false), !item);
    action('replace', '替换', () => place(b, side, true), !item);
    action('pick', '吸取', () => sample(b));
    action('rotate', `转向 ${key('turn')}`, () => rotate(b, false), !rotateState(res, s, false));
    action('remove', '删除', () => remove(b));
    card.append(el('strong', '', item ? '手持 · ' + item.name : '从方块库选用或中键吸取'), actions);
    if (s.name === 'create:belt') {
      card.append(el('small', '', '手持传送带时，右键端轴延长，Shift + 右键端轴缩短。'));
      return;
    }
    const fields = placementControls(res, s.name, false);
    if (!fields.length) return;
    const props = el('details'),
      selected = { ...s.properties };
    props.append(el('summary', '', '修改属性'));
    for (const field of fields) {
      const row = el('label', '', field.label);
      const input = el('select');
      input.setAttribute('aria-label', field.label);
      input.append(...field.choices.map((c) => new Option(c.label, c.value)));
      input.value = s.properties[field.key] ?? field.initial;
      input.onchange = () => (selected[field.key] = input.value);
      row.append(input);
      props.append(row);
    }
    const save = el('button', '', '应用属性');
    save.onclick = () => single('调整 ' + res.name(s), b.pos, { name: s.name, properties: selected });
    props.append(save);
    card.append(props);
  }
  function hitSide(b: Block, x: number, y: number) {
    const face = faceAt(screenRay(deps.viewer, x, y), { min: b.pos, size: [1, 1, 1] });
    return face && face.axis * 2 + Number(face.side === 1);
  }
  // The viewer has already ruled out drags, cancelled clicks and other active tools.
  function direct(button: number, shift: boolean, x: number, y: number, base?: Vec) {
    if (!enabled || deps.blocked()) return;
    const hit = deps.viewer.editHitAt(x, y, deps.walking() ? undefined : base),
      b = hit?.block;
    cardHistory = false;
    if (block) deps.viewer.select();
    if (!b) {
      if (base && button === 2 && !shift) place({ pos: base, state: -1 }, 3, false);
      if (button === 2 && shift) deps.message('没有可替换的方块。请对准已有方块，或松开 Shift 再右键放置。');
      return;
    }
    if (button === 1) sample(b);
    else if (button === 0) {
      if (binding.deselect(b)) guide.refresh();
      else remove(b);
    } else if (button === 2) {
      const target = binding.target(b, hit?.point);
      const intent =
        shift && deps.walking() && isWalkDoor(deps.blueprint()!.palette[b.state])
          ? 'force'
          : bindingIntent(target, shift);
      if (intent === 'select' && target) {
        try {
          const first = binding.points[0];
          if (first?.kind === 'chain' && target.kind === 'chain') {
            const bp = deps.blueprint()!;
            const step = getHistory(bp).planChain(
              first.pos,
              b.pos,
              (bp.dataVersion ?? deps.resources().dataVersion) === 3465
            );
            boundAt.set(step, b.pos);
            submit(step, describe(step, bp));
          } else binding.choose(target);
        } catch (error) {
          deps.message((error as Error).message);
        }
        guide.refresh();
        return;
      }
      const face = hitSide(b, x, y);
      if (face !== undefined || intent === 'replace') place(b, face ?? 0, intent === 'replace', true);
      else deps.message('请点在要贴放的方块表面。');
    }
  }
  deps.viewer.editClick = (e) => {
    if (!enabled) return false;
    if (deps.blocked() || region.visible) return true;
    const base = deps.floor.hit(e.clientX, e.clientY);
    if (e.pointerType === 'touch') {
      if (!base || deps.viewer.editHitAt(e.clientX, e.clientY, base)) return false;
      place({ pos: base, state: -1 }, 3, false);
    } else direct(e.button, e.shiftKey, e.clientX, e.clientY, base);
    return true;
  };
  signal.addEventListener(
    'abort',
    () => {
      deps.viewer.editClick = undefined;
    },
    { once: true }
  );
  const forgetPointer = () => {
    deps.floor.highlight();
    pointer = undefined;
  };
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (enabled && e.pointerType !== 'touch' && !e.buttons) {
        pointer = { x: e.clientX, y: e.clientY };
      }
    },
    { signal }
  );
  // The busy veil briefly covers the canvas after an edit. The mouse hasn't
  // moved. Keep its coordinates, never the old block, and re-pick on keydown.
  canvas.addEventListener(
    'pointerleave',
    (e) => {
      if (!(e.relatedTarget instanceof Element && e.relatedTarget.closest('#busy'))) forgetPointer();
    },
    { signal }
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      if (pointer && e.target !== canvas) forgetPointer();
    },
    { signal, capture: true }
  );
  canvas.addEventListener('pointercancel', forgetPointer, { signal });
  window.addEventListener('blur', forgetPointer, { signal });
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      deps.floor.highlight();
      if (!enabled || deps.blocked()) return;
      if (e.button === 1) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const b = deps.viewer.editHitAt(e.clientX, e.clientY, deps.floor.hit(e.clientX, e.clientY))?.block;
        if (b) sample(b);
      } else pointer = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY } : undefined;
    },
    { capture: true, signal }
  );
  canvas.addEventListener(
    'pointerup',
    (e) => {
      pointer = e.pointerType === 'touch' ? undefined : { x: e.clientX, y: e.clientY };
    },
    { signal }
  );
  return {
    refreshKeys() {
      undo.title = '撤销 ' + key('undo');
      redo.title = '重做 ' + key('redo') + ' / ' + key('redoAlt');
      if (enabled) {
        updateTip(true);
        drawCard();
      }
    },
    start() {
      editing(true);
      deps.openLibrary();
      palette.initialBlock();
      sync();
      return drafts.saveNew();
    },
    guide,
    hand,
    click: direct,
    get enabled() {
      return enabled;
    },
    get dirty() {
      return drafts.pending();
    },
    get draftId() {
      return drafts.id;
    },
    checkpoint() {
      const pasteFields = document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        '.paste-panel[open] :is(input,select)[aria-label]'
      );
      return {
        region: region.snapshot(),
        clipboard,
        belt: guide.origin,
        points: binding.points.slice(),
        query: palette.query.text,
        paste: Array.from(pasteFields, (field) => [field.getAttribute('aria-label')!, field.value] as const),
        inputs: deps.viewer.kinetic.analysis.snapshotInputs(),
        collapsed: document.body.classList.contains('panels-hidden'),
      };
    },
    resumeTools(saved: {
      region: ReturnType<typeof region.snapshot>;
      clipboard?: SelectionCopy;
      belt?: Vec;
      points?: BindingPoint[];
      query: string;
      paste: readonly (readonly [string, string])[];
      collapsed: boolean;
    }) {
      clipboard = saved.clipboard;
      palette.query.text = saved.query;
      region.resume(saved.region);
      guide.set(saved.belt);
      binding.reset(saved.points);
      if (saved.collapsed) window.dispatchEvent(new Event('side-panel-close'));
      if (clipboard && saved.paste.length) {
        paste.click();
        const fields = new Map(saved.paste);
        const panel = document.querySelector<HTMLDialogElement>('.paste-panel[open]');
        for (const field of panel?.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select') ??
          []) {
          const value = fields.get(field.getAttribute('aria-label')!);
          if (value !== undefined) field.value = value;
        }
        panel?.querySelector('select')?.dispatchEvent(new Event('change', { bubbles: true }));
      }
    },
    // Replay uses the ordinary placement checks and undo stack, never a second rule set.
    get index() {
      return history?.index ?? 0;
    },
    get historyLength() {
      return history?.entries.length ?? 0;
    },
    get appliedSteps() {
      return history?.entries.slice(0, history.index) ?? [];
    },
    get frameShift(): Readonly<Vec> {
      return history?.frame.shift ?? [0, 0, 0];
    },
    get copiedRegion() {
      return copiedRegion();
    },
    get activeRegion() {
      return region.visible ? region.current?.box : undefined;
    },
    get held() {
      return palette.selected?.key;
    },
    moveTo: (index: number) => {
      if (history && index >= 0 && index <= history.entries.length && index !== history.index) run(index);
    },
    rotate,
    sample,
    placeAt: (pos: Vec, side: number, replace = false) =>
      place(deps.viewer.blockAt(pos) ?? { pos, state: -1 }, side, replace, true),
    flushDraft: drafts.flush,
    resumeDraft: drafts.resume,
    get slot() {
      return palette.slot;
    },
    restoreSlot: palette.choose,
    discard: drafts.discard,
    pick(b?: Block) {
      block = b;
      if (b && enabled) cardHistory = true;
      if (b && pointer && enabled) {
        side = hitSide(b, pointer.x, pointer.y) ?? side;
      }
      drawCard();
    },
    reset() {
      hand.reset();
      drafts.forget();
      history = undefined;
      clipboard = undefined;
      guide.set();
      editing(false);
      block = undefined;
      side = 3;
      sync();
    },
    sync,
    drawCard,
    changeItem() {
      hand.select();
      guide.set();
      drawCard();
    },
    key(e: KeyboardEvent, command?: EditAction) {
      if (!enabled) return false;
      if (!deps.walking() && command === 'box') {
        if (!e.repeat) region.toggleCorners();
        return true;
      }
      if (!deps.walking() && !window.getSelection()?.toString()) {
        const cmd =
          command === 'all'
            ? region.all
            : command === 'copy' && region.visible
              ? copy
              : command === 'paste' && clipboard
                ? paste
                : undefined;
        if (cmd) {
          if (!e.repeat) cmd.click();
          return true;
        }
      }
      if (command === 'undo' || command === 'redo' || command === 'redoAlt') {
        if (!e.repeat) (command === 'undo' ? undo : redo).click();
        return true;
      }
      const turning = command === 'turn' || command === 'reverse';
      if (e.key === 'Escape' && guide.cancel()) return true;
      if (region.visible && !deps.walking()) return false;
      if (e.key === 'Escape' && block) deps.viewer.select();
      else if (turning || command === 'remove') {
        if (e.repeat) return true;
        if (turning && deps.walking()) {
          hand.rotate(command === 'reverse');
          return true;
        }
        if (pointer && document.elementFromPoint(pointer.x, pointer.y) !== canvas) forgetPointer();
        const at = deps.aim() ?? pointer;
        const floor = at && !deps.walking() ? deps.floor.hit(at.x, at.y) : undefined;
        const target = at ? deps.viewer.editHitAt(at.x, at.y, floor)?.block : block;
        if (!target) {
          if (!turning || !floor) return false;
          hand.ground(floor, command === 'reverse');
          guide.refresh();
          return true;
        }
        if (at) {
          cardHistory = false;
          if (block) deps.viewer.select();
        }
        if (turning) rotate(target, command === 'reverse');
        else remove(target);
      } else return false;
      return true;
    },
  };
}
