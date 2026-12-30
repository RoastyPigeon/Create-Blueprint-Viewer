import { enterMark, fadeOut } from './motion.ts';
import type { Rect } from './spotlight.ts';
import { phone } from '../ui/phone.ts';

type Point = { x: number; y: number };
type Size = Pick<Rect, 'width' | 'height'>;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
const center = (r: Rect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
const area = (a: Rect, b: Rect, pad = 6) => {
  const width = Math.min(a.left + a.width, b.left + b.width + pad) - Math.max(a.left, b.left - pad);
  const height = Math.min(a.top + a.height, b.top + b.height + pad) - Math.max(a.top, b.top - pad);
  return Math.max(0, width) * Math.max(0, height);
};

// Keep the two ends on the outside of the boxes. The point of the leader
// never covers the face, button text or cursor the learner should be watching.
function border(r: Rect, toward: Point) {
  const { x, y } = center(r);
  const dx = toward.x - x,
    dy = toward.y - y;
  const t = Math.max(Math.abs(dx) / r.width, Math.abs(dy) / r.height) * 2 || 1;
  return { x: x + dx / t, y: y + dy / t };
}

export function placeExplanation(
  screen: Size & { top?: number; left?: number },
  size: Size,
  targets: Rect[],
  avoid: Rect[],
  previous?: Rect
) {
  // A comparison explains the group as a whole. Place it outside the group,
  // then attach one short leader to each of the existing scene labels.
  const aim = targets.length
    ? targets.reduce((a, b) => {
        const left = Math.min(a.left, b.left),
          top = Math.min(a.top, b.top);
        return {
          left,
          top,
          width: Math.max(a.left + a.width, b.left + b.width) - left,
          height: Math.max(a.top + a.height, b.top + b.height) - top,
        };
      })
    : undefined;
  const { width, height } = size;
  const edge = 10;
  const x0 = screen.left ?? 0,
    y0 = screen.top ?? 0;
  const start = aim ? center(aim) : { x: x0 + edge, y: y0 + 62 };
  const candidates: Rect[] = [];
  function add(x: number, y: number) {
    const left = Math.round(clamp(x, x0 + edge, x0 + screen.width - width - edge));
    const top = Math.round(clamp(y, y0 + edge, y0 + screen.height - height - edge));
    candidates.push({ left, top, width, height });
  }
  // Preserve the previous caption within a cue, never its old arrow endpoint.
  // An orphaned caption stays put even when a new panel takes the control's place.
  if (previous) {
    add(previous.left, previous.top);
    if (!aim) return { box: candidates[0], lines: [] };
  }
  if (aim) {
    for (const dy of [0, -height - 36, height + 36]) {
      for (const side of [1, -1]) {
        add(start.x - width / 2 + side * ((aim.width + width) / 2 + 56), start.y - height / 2 + dy);
        add(start.x - width / 2 + dy, start.y - height / 2 + side * ((aim.height + height) / 2 + 48));
      }
    }
    // A control inside a card may be far from the edge of that card.
    // Try the four edges of the enclosing UI before drawing across the scene.
    for (const obstacle of avoid) {
      if (!area(aim, obstacle, 0)) {
        if (obstacle.top + obstacle.height < aim.top)
          add(start.x - width / 2, obstacle.top + obstacle.height + 8);
        continue;
      }
      const left = start.x - width / 2,
        top = start.y - height / 2;
      add(left, obstacle.top - height - 12);
      add(left, obstacle.top + obstacle.height + 12);
      add(obstacle.left - width - 12, top);
      add(obstacle.left + obstacle.width + 12, top);
    }
  }
  for (const x of [edge, screen.width - width - edge, (screen.width - width) / 2]) {
    add(x0 + x, y0 + 60);
    add(x0 + x, y0 + (screen.height - height) / 2);
    add(x0 + x, y0 + screen.height - height - 106);
    if (phone) {
      add(x0 + x, y0 + edge);
      add(x0 + x, y0 + screen.height - height - edge);
    }
  }
  function score(r: Rect) {
    const c = center(r);
    const collision = avoid.reduce((n, b) => n + area(r, b), 0);
    if (!aim) return collision * 10 + Math.hypot(r.left - start.x, r.top - start.y);
    const distance = Math.hypot(
      Math.max(0, Math.abs(c.x - start.x) - (width + aim.width) / 2),
      Math.max(0, Math.abs(c.y - start.y) - (height + aim.height) / 2)
    );
    // Prefer short leaders that approach a comparison from the same side.
    // Otherwise a line to a distant label may cross the nearer one.
    const sideways =
      targets.length > 1 &&
      (aim.width > aim.height
        ? r.left + width < aim.left || r.left > aim.left + aim.width
        : r.top + height < aim.top || r.top > aim.top + aim.height);
    return (
      (previous && r !== candidates[0] ? 420 : 0) +
      (sideways ? 280 : 0) +
      area(r, aim, 22) * 1000 +
      collision * 10 +
      Math.abs(distance - 56) +
      Math.hypot(c.x - start.x, c.y - start.y) * 0.15
    );
  }
  let box = candidates[0],
    best = Infinity;
  for (const candidate of candidates) {
    const cost = score(candidate);
    if (cost < best) {
      box = candidate;
      best = cost;
    }
  }
  const lines = targets
    .filter((target) => !area(box, target, 6))
    .map((target) => ({
      from: border(box, center(target)),
      to: border(target, center(box)),
    }));
  return { box, lines };
}

export function explanation(root: HTMLElement, panel: HTMLElement) {
  const note = panel.querySelector<HTMLElement>('.ponder-note')!;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('ponder-leader');
  svg.setAttribute('aria-hidden', 'true');
  function leader() {
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.innerHTML = '<path pathLength="1"/><circle r="3"/>';
    svg.append(group);
    return { group, path: group.querySelector('path')!, dot: group.querySelector('circle')! };
  }
  const leaders: ReturnType<typeof leader>[] = [];
  root.insertBefore(svg, panel.parentElement === root ? panel : null);
  let previousTarget: Element | undefined, cue: string | undefined, last: Rect | undefined;
  return (focus: Rect | undefined, areas: Rect[], cursor?: Point) => {
    if (root.matches('.workshop.ponder-challenge')) {
      while (leaders.length) leaders.pop()!.group.remove();
      previousTarget = undefined;
      last = undefined;
      return;
    }
    // The full-screen lesson frame keeps its layout height when Android pans
    // the outer document above the keyboard. Use the parent's visible bounds.
    const viewport = phone && window.frameElement ? window.parent.visualViewport : window.visualViewport;
    const screen =
      phone && viewport
        ? {
            left: viewport.offsetLeft,
            top: viewport.offsetTop,
            width: viewport.width,
            height: viewport.height,
          }
        : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    if (phone) {
      const header = panel.querySelector('.ponder-line')?.getBoundingClientRect();
      const bottom = Math.min(screen.top + screen.height, panel.getBoundingClientRect().top + 4);
      screen.top = Math.max(screen.top, header?.bottom ?? 0);
      screen.height = Math.max(0, bottom - screen.top);
    }
    const visible = (r: Rect) => r.width > 1 && r.height > 1 && area(r, screen, 0) > 0;
    // The callout SVG uses viewport coordinates. Read the final label geometry,
    // ignoring the four-pixel entrance animation and labels fading out.
    const labels = Array.from(
      root.querySelectorAll<SVGRectElement>('.ponder-callouts > g:not([aria-hidden=true]) rect'),
      (node) => {
        const { x, y, width, height } = node.getBBox();
        return new DOMRect(x, y, width, height);
      }
    ).filter(visible);
    const focused = focus && visible(focus) && !focus.source?.matches('#viewport,canvas') ? focus : undefined;
    const targets = focused ? [focused] : labels;
    const avoid: Rect[] = [panel.getBoundingClientRect(), ...labels];
    // Observation steps often label points above the machine. Keep the middle
    // of the 3D view clear too, including what changes below the markers.
    const scene = areas.find((r) => r.source?.matches('canvas,#viewport'));
    if (scene && ((!focused && labels.length) || phone)) {
      avoid.push({
        left: scene.left + scene.width * 0.32,
        top: scene.top + scene.height * 0.31,
        width: scene.width * 0.36,
        height: scene.height * 0.38,
      });
    }
    for (const element of document.querySelectorAll(
      'dialog[open], .overlay-legends, #selection-card, .view-toolbar, [role=tablist], .rate-hit:not([hidden])'
    )) {
      const box = element.getBoundingClientRect();
      // Prefer a gap below the toolbar when both the note and its leaders fit.
      if (
        !phone &&
        !focused &&
        labels.length > 1 &&
        element.matches('.view-toolbar') &&
        box.bottom + note.offsetHeight + 30 > Math.min(...labels.map((label) => label.top))
      )
        continue;
      if (visible(box)) avoid.push(box);
    }
    for (const node of root.querySelectorAll(
      '.ponder-line > :is(strong,button), .ponder-arrow, .ponder-callouts > g:not([aria-hidden=true]) path, .ponder-face path.lit'
    )) {
      const rect = node.getBoundingClientRect();
      if (visible(rect)) avoid.push(rect);
    }
    for (const rect of areas)
      if (!rect.source?.matches('canvas,#viewport') && visible(rect)) avoid.push(rect);
    if (cursor) avoid.push({ left: cursor.x - 10, top: cursor.y - 10, width: 130, height: 54 });
    const same = root.dataset.cue !== undefined && root.dataset.cue === cue;
    const input =
      phone && document.activeElement?.matches('input[type=search]')
        ? document.activeElement.getBoundingClientRect()
        : undefined;
    if (input) avoid.push(input);
    const { box, lines } = placeExplanation(
      screen,
      note.getBoundingClientRect(),
      targets,
      avoid,
      same || !targets.length ? last : undefined
    );
    // In a very short viewport prefer keeping the active field and list usable.
    const suppress = !!input && area(box, input, 0) > 0;
    note.style.visibility = suppress ? 'hidden' : '';
    svg.style.visibility = suppress ? 'hidden' : '';
    const retarget = cue !== root.dataset.cue || previousTarget !== focused?.source;
    previousTarget = focused?.source;
    cue = root.dataset.cue;
    last = box;
    note.style.setProperty('--tip-x', box.left + 'px');
    note.style.setProperty('--tip-y', box.top + 'px');
    while (leaders.length > lines.length) fadeOut(leaders.pop()!.group);
    lines.forEach(({ from, to }, i) => {
      if (!leaders[i]) {
        const line = leader();
        enterMark(line.group);
        leaders.push(line);
      }
      const { path, dot, group } = leaders[i];
      const d = `M${from.x} ${from.y}L${to.x} ${to.y}`;
      const old = path.getAttribute('d');
      if (d === old) return;
      // Interpolate a change of subject once. Follow scrolling and camera motion directly.
      group.classList.toggle('retarget', !!old && retarget && !root.closest('.ponder-scrubbing'));
      path.setAttribute('d', d);
      dot.setAttribute('cx', String(to.x));
      dot.setAttribute('cy', String(to.y));
    });
  };
}
