import { Vector3 } from 'three';
import { visible, type Block, type State } from '../blueprint.ts';
import type { Viewer } from '../renderer.ts';
import { el } from '../ui/elements.ts';
import type { ViewState } from '../view-memory.ts';
import type { Vec } from '../edit/region.ts';
import type { callouts, Callout } from './callouts.ts';
import { chooseTargets, type Candidate, type GuideSubject } from './guide-targets.ts';

// Face the closest grid plane straight on. A side view must not leave a wall
// of neighbours in the same horizontal layer blocking the chosen cell.
export function throughLayer(view: ViewState, pos: Vec, distance: number): ViewState {
  const dir = new Vector3(...view.position).sub(new Vector3(...view.target));
  const axis = [0, 1, 2].reduce((a, b) =>
    Math.abs(dir.getComponent(a)) >= Math.abs(dir.getComponent(b)) ? a : b
  );
  const normal = new Vector3().setComponent(axis, Math.sign(dir.getComponent(axis)) || 1);
  if (axis === 1) normal.z = 0.0001;
  const center = new Vector3(...pos).addScalar(0.5);
  return {
    position: center.clone().addScaledVector(normal, distance).toArray(),
    target: center.toArray(),
    up: [0, 1, 0],
    zoom: 1,
    slice: { axis, layer: pos[axis], mode: 'single' },
    ghost: view.ghost,
    opacity: view.opacity,
  };
}

export interface InspectionView {
  reveal(block: Block): void;
  reset(): void;
  close(): void;
}

// Live guides pin a small set of examples once. Orbiting only projects the
// pinned cells, and never re-ranks the whole machine or substitutes a new one.
export function guideInspection(
  viewer: Viewer,
  panel: HTMLElement,
  text: HTMLElement,
  name: (s: State) => string,
  begin: () => InspectionView,
  select: (example: Candidate, focus?: boolean) => void,
  advance: () => void
) {
  const tools = el('div', 'ponder-inspect'),
    row = el('div', 'ponder-cut-row');
  const tip = el('small', '', '左拖旋转 · 右拖平移 · 滚轮缩放 · 点金框或标签可直接选中');
  const restore = el('button', '', '还原视图');
  const outside = el('button', 'ponder-locate-target');
  restore.type = outside.type = 'button';
  tools.append(tip, row, outside);
  tools.hidden = true;
  let visit: InspectionView | undefined, subject: GuideSubject | undefined;
  let pinned: GuideSubject | undefined, blueprint: Viewer['blueprint'];
  let examples: Candidate[] = [],
    labels: Callout[] = [];
  let focused: Candidate | undefined,
    instruction = '',
    blocked = '';
  const title = (c: Candidate) => name(viewer.blueprint!.palette[c.block.state]);
  const pick = (cell: Vec) => examples.find((c) => c.block.pos === cell);
  const use = (cell: Vec) => {
    const example = pick(cell);
    if (example) select(example);
  };
  function reveal(example?: Candidate) {
    focused = example;
    if (example) visit?.reveal(example.block);
    else visit?.reset();
    row
      .querySelectorAll('button[aria-pressed]')
      .forEach((b, i) => b.setAttribute('aria-pressed', String(examples[i] === example)));
  }
  restore.onclick = () => reveal();
  outside.onclick = () => {
    const item = focused ?? examples[0];
    if (item) select(item, true);
  };
  function clear() {
    subject = undefined;
    tools.hidden = true;
    outside.hidden = true;
  }
  return {
    tools,
    get active() {
      return !!subject;
    },
    beginStep(kind: GuideSubject | undefined, candidates: Candidate[], stepText: string) {
      clear();
      if (!kind) return;
      instruction = stepText;
      // When going back from a card, the user might still be looking at one
      // temporary plane. Re-ranking that plane would drop the other endpoint.
      if (pinned === kind && blueprint === viewer.blueprint) {
        subject = kind;
        tools.hidden = false;
        return;
      }
      if (!candidates.length) return;
      visit?.close();
      visit = undefined;
      pinned = undefined;
      focused = undefined;
      row.replaceChildren();
      tools.hidden = false;
      const targets = chooseTargets(candidates, viewer, panel.getBoundingClientRect(), name);
      const fallback = targets.available ?? targets.cutTarget;
      examples = targets.picks.length ? targets.picks : fallback ? [fallback] : [];
      if (!examples.length) {
        text.textContent = targets.blocked || instruction;
        tools.hidden = true;
        return;
      }
      visit = begin();
      pinned = subject = kind;
      blueprint = viewer.blueprint;
      blocked = targets.blocked;
      labels = targets.labels.length
        ? targets.labels
        : examples.map((c) => [(c.prefix ?? '') + title(c), c.block.pos]);
      row.append(el('span', '', '临时剖开'));
      for (const c of examples) {
        const label = kind === 'storage' ? (c.prefix ?? '') + title(c) : title(c);
        const btn = el('button', '', label);
        btn.type = 'button';
        btn.setAttribute('aria-pressed', 'false');
        btn.setAttribute('aria-label', '剖开看' + label);
        btn.title = '只看目标所在层 · ' + c.block.pos.join(' / ');
        btn.onclick = () => reveal(focused === c ? undefined : c);
        row.append(btn);
      }
      row.append(restore);
    },
    draw(label: ReturnType<typeof callouts>) {
      const shown = examples.filter(
        (c) =>
          (!focused || c === focused) &&
          visible(c.block.pos, viewer.slice) &&
          !viewer.visibility.hidden.has(c.block)
      );
      const points = label(
        labels.filter((_, i) => shown.includes(examples[i])),
        use
      );
      const target = focused ?? examples[0];
      outside.hidden = !!points || !shown.length;
      if (!outside.hidden) {
        const caption = '定位并选中' + title(target);
        if (outside.textContent !== caption) outside.textContent = caption;
      }
      const info = points
        ? instruction
        : shown.length
          ? '当前看不到目标。拖动画面找回金框，或直接定位选中。'
          : blocked
            ? '目标在当前剖切范围外。点下方的设备名，临时查看它所在的层。'
            : instruction;
      if (text.textContent !== info) text.textContent = info;
    },
    // The viewer calls this only for a genuine click after its drag threshold.
    click(event: PointerEvent, cell?: Vec) {
      if (!subject) return false;
      if (event.button === 2 && subject !== 'hide') return true;
      const item = cell && pick(cell);
      if (item && (event.button === 0 || event.button === 2)) {
        select(item);
        if (event.button === 2) viewer.onContext(item.block, event.clientX, event.clientY);
        return true;
      }
      if (subject !== 'storage' && (event.button === 0 || event.button === 2)) advance();
      return false;
    },
    close() {
      clear();
      visit?.close();
      visit = undefined;
    },
  };
}
