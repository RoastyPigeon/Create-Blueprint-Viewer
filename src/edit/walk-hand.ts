import { isWalkDoor } from '../scene/walk-doors.ts';
import { bindingIntent, type BindingPoint } from './binding-targets.ts';
import type { bindingGuide } from './binding-guide.ts';
import { keyLabel } from './shortcuts.ts';
import { isAir, type Block, type State } from '../blueprint.ts';
import type { EditorDeps } from './editor.ts';
import type { BlockOption } from './block-catalog.ts';
import type { Vec } from './region.ts';
import type { regionOverlay } from './region-overlay.ts';
import { against, orientationText, placementSite, rotateState } from './placement.ts';
import { placementIssue, onTransport } from './placement-rules.ts';
import { el } from '../ui/elements.ts';

// Keep a manual turn for the same material. A wall form and a floor form may
// have entirely different orientation properties. Never copy the support face.
export function handOrientation() {
  let fixed: State | undefined;
  function resolve(base: State): State {
    if (!fixed || fixed.name !== base.name) return base;
    const properties = { ...base.properties };
    for (const key of [
      'rotation',
      'facing',
      'horizontal_facing',
      'axis',
      'horizontal_axis',
      'north',
      'east',
      'south',
      'west',
    ])
      if (key in fixed.properties && key in properties) properties[key] = fixed.properties[key];
    return { name: base.name, properties };
  }
  return {
    resolve,
    fix(state?: State) {
      fixed = state;
    },
  };
}

export function walkHand(
  deps: EditorDeps,
  overlay: ReturnType<typeof regionOverlay>,
  selection: () => BlockOption | undefined,
  hitSide: (b: Block, x: number, y: number) => number | undefined,
  signal: AbortSignal,
  binding: ReturnType<typeof bindingGuide>
) {
  const orientation = handOrientation();
  const label = el('span', 'walk-hand');
  label.hidden = true;
  deps.floor.hud.append(label);
  signal.addEventListener('abort', () => label.remove(), { once: true });
  let itemKey: string | undefined,
    dirty = true,
    shown = false,
    next = 0,
    stamp = '';
  let firstPoint: BindingPoint | undefined;
  let shift = false,
    onFloor = false;
  function setShift(value: boolean) {
    if (shift === value) return;
    shift = value;
    dirty = true;
    next = 0;
  }
  function hide() {
    if (shown) overlay.hide();
    onFloor = false;
    shown = false;
    stamp = '';
    label.hidden = true;
    dirty = true;
  }
  function select() {
    const key = selection()?.key;
    if (key !== itemKey) {
      orientation.fix();
      itemKey = key;
    }
    dirty = true;
  }
  function material(item: BlockOption, face: number, replace: boolean) {
    const res = deps.resources();
    const base = replace
      ? res.displayState({ name: item.blockId, properties: {} })
      : against(res, item, face);
    return orientation.resolve(base);
  }
  function update(now: number, moved: boolean, reverse?: boolean, floor?: Vec) {
    const item = selection();
    if (!item || item.blockId === 'create:belt') {
      hide();
      if (reverse !== undefined)
        deps.message(item ? '传送带由起点和终点决定方向。' : '请先按 ' + keyLabel('library') + ' 选择方块。');
      return;
    }
    dirty ||= moved || firstPoint !== binding.points[0];
    firstPoint = binding.points[0];
    if ((!floor && reverse === undefined && (!dirty || now < next)) || deps.blocked()) return;
    const at = floor ? undefined : deps.aim();
    if (!at && !floor) return;
    onFloor = !!floor;
    dirty = false;
    const start = performance.now();
    const hit = at && deps.viewer.walkHitAt(at.x, at.y),
      b = hit?.block;
    const target = binding.target(b, hit?.point);
    const door = b && isWalkDoor(deps.blueprint()!.palette[b.state]);
    if (door && !shift && !target) {
      hide();
      dirty = false;
      return;
    }
    const intent = shift && door ? 'force' : bindingIntent(target, shift);
    const support = floor ?? b?.pos ?? (at && deps.floor.hit(at.x, at.y));
    const face = b && at ? hitSide(b, at.x, at.y) : 3;
    const site =
      support && face !== undefined
        ? placementSite(item.blockId, support, face, b ? deps.blueprint()!.palette[b.state] : undefined)
        : undefined;
    const side = site?.face ?? 3;
    // Large blueprints can make picking expensive. Coalesce movement but
    // always sample the final stationary pose and any explicit turn.
    next = now + Math.max(40, Math.min(250, (performance.now() - start) * 5));
    if (intent === 'select' && reverse === undefined) {
      if (shown) overlay.hide();
      shown = false;
      stamp = '';
      label.hidden = true;
      return;
    }
    const replace = !!(intent === 'replace' && b && !site?.gap);
    let state = material(item, side, replace);
    if (reverse !== undefined) {
      const turned = rotateState(deps.resources(), state, reverse);
      if (turned) {
        orientation.fix(turned);
        state = turned;
      } else deps.message('手上的方块没有可旋转的方向。');
    }
    const pos = replace ? b!.pos : (shift && !b) || intent === 'select' ? undefined : site?.pos;
    function occupied(p: Vec) {
      const existing = deps.viewer.blockAt(p);
      return !!(existing && !isAir(deps.blueprint()!.palette[existing.state]));
    }
    const atCell = (p: Vec) => {
      const b = deps.viewer.blockAt(p);
      return b ? deps.blueprint()!.palette[b.state] : undefined;
    };
    if (pos) state = onTransport(state, atCell([pos[0], pos[1] - 1, pos[2]]));
    const invalid = pos && placementIssue(state, pos, atCell, deps.floor.solid);
    const blocked =
      invalid ||
      (pos && (deps.occupies(pos) || (!replace && occupied(pos)) || !!(site?.gap && occupied(site.gap))));
    const id = JSON.stringify([
      state,
      pos,
      replace,
      blocked,
      !!site?.gap,
      firstPoint?.kind === 'frog' && firstPoint.anchor.point,
    ]);
    if (stamp === id) return;
    stamp = id;
    const direction = orientationText(state);
    label.hidden = false;
    label.textContent = [
      item.name,
      direction,
      invalid || (blocked ? '位置被占用' : replace ? '替换当前方块' : site?.gap ? '隔一格放置' : ''),
    ]
      .filter(Boolean)
      .join(' · ');
    if (pos)
      overlay.update(
        { min: pos, size: [1, 1, 1] },
        blocked ? [pos] : [],
        state,
        deps.resources(),
        undefined,
        false,
        'hand',
        { point: firstPoint }
      );
    else if (shown) overlay.hide();
    shown = !!pos;
  }
  return {
    update,
    // The desk and first-person view use identical placement rules and models.
    // Only the empty grid accepts a pre-turn here. R over a block edits it.
    ground(floor?: Vec, reverse?: boolean) {
      if (!floor) {
        if (onFloor) hide();
        return;
      }
      setShift(false);
      update(performance.now(), true, reverse, floor);
      if (shown) return label.textContent;
    },
    setShift,
    material,
    select,
    hide,
    reset() {
      hide();
      orientation.fix();
    },
    rotate(reverse: boolean) {
      update(performance.now(), false, reverse);
    },
  };
}
