import { controlArrow, scrollPointer } from './control-arrow.ts';
import { enterMark, fadeOut } from './motion.ts';
import { explanation } from './explanation.ts';
export type Rect = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'> & { source?: Element; key?: string };
// The same nine slots move between the sidebar, collapsed dock and walk HUD.
export const heldSlot = '.edit-hotbar > button[aria-pressed=true]';
export function visibleControl(selector: string, scope: ParentNode = document, words?: string) {
  return Array.from(scope.querySelectorAll<HTMLElement>(selector)).find(
    (node) =>
      node.getClientRects().length &&
      node.checkVisibility?.({ visibilityProperty: true }) !== false &&
      (!words || node.textContent?.trim() === words)
  );
}
export function bounds(selector: string): Rect | undefined {
  const e = visibleControl(selector);
  if (!e?.getClientRects().length) return;
  return elementBox(e, 4);
}
export function elementBox(e: Element, pad = 0): Rect {
  const box = e.getBoundingClientRect();
  return {
    source: e,
    left: box.left - pad,
    top: box.top - pad,
    width: box.width + 2 * pad,
    height: box.height + 2 * pad,
  };
}
// Scrollable lists and floating cards can hide part of the highlighted row.
// Clip the mask and its gold edge together, leaving the click target unchanged.
export function visiblePart(area: Rect, port: Rect): Rect {
  const left = Math.max(area.left, port.left);
  const top = Math.max(area.top, port.top);
  return {
    ...area,
    left,
    top,
    width: Math.max(0, Math.min(area.left + area.width, port.left + port.width) - left),
    height: Math.max(0, Math.min(area.top + area.height, port.top + port.height) - top),
  };
}
function clipped(area: Rect, nodes: Set<Element>) {
  if (!area.source) return area;
  nodes.add(area.source);
  for (let p = area.source.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight && p.scrollWidth <= p.clientWidth) continue;
    const style = getComputedStyle(p);
    if (!/auto|scroll/.test(style.overflowY + ' ' + style.overflowX)) continue;
    nodes.add(p);
    const box = p.getBoundingClientRect();
    area = visiblePart(area, {
      left: box.left + p.clientLeft,
      top: box.top + p.clientTop,
      width: p.clientWidth,
      height: p.clientHeight,
    });
  }
  return area;
}
export function scrollDirection(
  top: number,
  height: number,
  offset: number,
  full: number,
  y: number,
  size: number
) {
  if (size <= 0 || size > height || full <= height) return;
  if (y < top - 0.5 && offset > 0.5) return '上';
  if (y + size > top + height + 0.5 && full - offset - height > 0.5) return '下';
}

// Check the control itself, not the extra padding of its gold outline. With
// nested lists reveal the outermost clipped scrollport before the inner one.
function scrollTarget(control?: Element) {
  if (!control) return;
  let hint: { port: HTMLElement; control: Element; direction: '上' | '下' } | undefined;
  let box: DOMRect | undefined;
  for (let port = control.parentElement; port && port !== document.body; port = port.parentElement) {
    if (port.scrollHeight <= port.clientHeight || !/auto|scroll/.test(getComputedStyle(port).overflowY))
      continue;
    box ??= control.getBoundingClientRect();
    const top = port.getBoundingClientRect().top + port.clientTop;
    const direction = scrollDirection(
      top,
      port.clientHeight,
      port.scrollTop,
      port.scrollHeight,
      box.top,
      box.height
    );
    if (direction) {
      hint = { port, control, direction };
      box = port.getBoundingClientRect();
    }
  }
  return hint;
}

// A stepper edits the same value as the range input. Keep the gold outline on
// the requested control, but let both lessons and guided visits use its buttons.
export function layerButton(target: Element | undefined, hit: EventTarget | null) {
  return target?.id === 'layer' && hit instanceof Element && !!hit.closest('.layer-row :is(#prev,#next)');
}

// Illuminate the labels, readouts and companion controls for the current task.
// The pointer and gold outline still belong only to the actual input.
function contextBoxes(target: Rect): Rect[] {
  const node = target.source;
  if (!node) return [];
  if (node.matches(heldSlot)) {
    const bar = node.parentElement!;
    const name = bar.parentElement?.querySelector('.edit-head strong,.walk-held');
    const row = [elementBox(bar, 3)];
    if (name?.getClientRects().length) row.push(elementBox(name, 3));
    return row;
  }
  if (node.matches('#network-toggle,#link-mode')) {
    const other = node.parentElement?.querySelector(
      node.id === 'network-toggle' ? '#link-mode' : '#network-toggle'
    );
    return other?.getClientRects().length ? [elementBox(other, 3)] : [];
  }
  const cut = node.closest('.slice-controls');
  if (cut) {
    const group = node.closest('.ghost-wrap,.ghost-option')
      ? '.ghost-option,.ghost-wrap'
      : node.closest('#slice-mode,.axis-row,.layer-row')
        ? '#slice-mode,.axis-row,.layer-row'
        : undefined;
    if (group)
      return Array.from(cut.querySelectorAll(group))
        .filter((part) => part !== node && part.getClientRects().length)
        .map((part) => elementBox(part, 3));
  }
  if (node.matches('.rt-sum > [data-input-kind]')) {
    return Array.from(node.parentElement!.querySelectorAll('h4:has(+ [data-input-kind]),[data-input-kind]'))
      .filter((part) => part !== node && part.getClientRects().length)
      .map((part) => elementBox(part, 3));
  }
  if (node.matches('#selection-links .saved-link')) {
    return [elementBox(node.parentElement!, 2)];
  }
  if (!node.matches('input,select,button')) return [];
  const row =
    node.closest(
      '.kinetic-sim-row,.rt-rate-set,.library-mode,.dynamic-list li,.rt-target,.rt-row,.rb-recipe-row,.rb-card,.rb-head,.paste-spacing,.edit-fields,.selection-heading,.block-menu,[data-lesson-row]'
    ) ?? node.closest('label');
  if (!row?.getClientRects().length) return [];
  const boxes = [elementBox(row, 3)];
  if (row.matches('.dynamic-head + .dynamic-list li')) {
    const head = row.closest('.dynamic-list')?.previousElementSibling;
    if (head?.matches('.dynamic-head')) boxes.push(elementBox(head, 3));
  }
  if (row.matches('.signal-setting') && row.previousElementSibling?.matches('label'))
    boxes.push(elementBox(row.previousElementSibling, 3));
  return boxes;
}
// One mask, several cutouts. The real controls keep their original layout and focus.
let serial = 0;
export function spotlight(
  host: HTMLElement,
  panel: HTMLElement,
  watch: (nodes: Element[], focus?: Element) => void
) {
  const id = `ponder-light-${++serial}`;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.classList.add('ponder-shade');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<defs><mask id="${id}"><rect width="100%" height="100%" fill="white"/></mask></defs><rect width="100%" height="100%" fill="black" fill-opacity=".72" mask="url(#${id})"/><g fill="none" stroke="currentColor" stroke-width="2"/>`;
  host.append(svg);
  const mask = svg.querySelector('mask')!,
    rings = svg.querySelector('g')!;
  // Track identity, not pixel distance. A large resize is still the same
  // button, while a new step may put a different button in the same spot.
  type Key = Element | string;
  function layer(parent: SVGElement, cutout: boolean) {
    const live = new Map<Key, { node: SVGRectElement; box: number[] }>();
    return (areas: Rect[]) => {
      const keep = new Set<Key>();
      areas.forEach(({ source, key, left, top, width, height }, i) => {
        if (width <= 0 || height <= 0) return;
        const id = source ?? key ?? String(i);
        keep.add(id);
        const box = [left, top, width, height].map(Math.round);
        const old = live.get(id);
        if (old && box.every((v, j) => v === old.box[j])) return;
        const node = old?.node ?? document.createElementNS(ns, 'rect');
        ['x', 'y', 'width', 'height'].forEach((name, j) => node.setAttribute(name, String(box[j])));
        if (!old) {
          node.setAttribute('rx', '5');
          if (cutout) node.setAttribute('fill', 'black');
          parent.append(node);
          enterMark(node);
        }
        live.set(id, { node, box });
      });
      for (const [id, item] of live)
        if (!keep.has(id)) {
          live.delete(id);
          fadeOut(item.node);
        }
    };
  }
  const holes = layer(mask, true),
    outlines = layer(rings, false);
  // The result of an action can appear far from the click. Give it its own
  // outline without redirecting input, keyboard focus or automatic scrolling.
  const readouts = document.createElementNS(ns, 'g');
  readouts.classList.add('ponder-observed');
  readouts.setAttribute('stroke', '#ffda7d');
  readouts.setAttribute('stroke-width', '3');
  rings.append(readouts);
  const observed = layer(readouts, false);
  const arrow = controlArrow(svg, panel);
  const note = panel.querySelector<HTMLElement>('.ponder-note');
  const explain = note ? explanation(host, panel) : undefined;
  const cue = scrollPointer(host);
  // Both mask planes must follow the viewport after the SVG moves to the host.
  const backdrop = svg.querySelector(':scope > rect')!;
  const base = mask.querySelector('rect')!;
  let width = 0,
    height = 0;
  let lastReading: Element | undefined;
  return (areas: Rect[], focus = 0, cursor?: { x: number; y: number }, observe?: string, aim?: Rect) => {
    if (width !== innerWidth || height !== innerHeight) {
      width = innerWidth;
      height = innerHeight;
      for (const plane of [backdrop, base]) {
        plane.setAttribute('width', String(width));
        plane.setAttribute('height', String(height));
      }
    }
    const scroll = scrollTarget(areas[focus]?.source);
    cue(scroll?.direction, scroll?.port);
    if (scroll) {
      areas = areas.slice();
      areas[focus] = elementBox(scroll.port);
      focus = -1;
    }
    const primary = areas[focus];
    const reading = !scroll && observe ? visibleControl(observe) : undefined;
    // Reveal a new readout inside its own pane once. Never move the action
    // out of view or fight a player scrolling back through the same pane.
    if (reading && reading !== lastReading) {
      const hidden = scrollTarget(reading);
      if (hidden) {
        const { port, direction } = hidden;
        const top = port.getBoundingClientRect().top + port.clientTop;
        const bottom = top + port.clientHeight;
        const box = reading.getBoundingClientRect();
        const shift = direction === '上' ? box.top - top - 5 : box.bottom - bottom + 5;
        const action = primary?.source;
        if (!action || !port.contains(action))
          reading.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        else if (primary.top - shift >= top && primary.top + primary.height - shift <= bottom)
          port.scrollTop += shift;
      }
    }
    lastReading = reading;
    const result = reading && elementBox(reading, 4);
    const secondary = result && result.source !== primary?.source ? result : undefined;
    const count = areas.length;
    if (primary) areas = [...areas, ...contextBoxes(primary)];
    if (secondary) areas = [...areas, ...contextBoxes(secondary), secondary];
    const nodes = new Set<Element>();
    areas = areas.map((area) => clipped(area, nodes));
    if (aim?.source) aim = clipped(aim, nodes);
    if (scroll) nodes.add(scroll.control);
    if (note) nodes.add(note);
    watch([...nodes], areas[focus]?.source);
    const output = secondary ? areas.at(-1) : undefined;
    arrow(areas[focus] ?? output, areas.slice(count), cursor);
    observed(output ? [output] : []);
    holes(areas);
    outlines(areas[focus] ? [areas[focus]] : []);
    const cueBox = scroll && host.querySelector('.ponder-scroll-cue');
    explain?.(cueBox ? elementBox(cueBox) : (aim ?? areas[focus] ?? output), areas, cursor);
    return scroll;
  };
}
