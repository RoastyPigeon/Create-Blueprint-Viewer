import { enterMark, fadeOut } from './motion.ts';
import type { Rect } from './spotlight.ts';

const ns = 'http://www.w3.org/2000/svg';
const glyph = `<g class="ponder-arrow-body" stroke-linejoin="round">
  <path d="M0 0 15 18H7V42H-7V18H-15Z" fill="#ffca55" stroke="#191611" stroke-width="3"/>
  <path d="M-11 16 0 3 11 16H5V39" fill="none" stroke="#fff3ae" stroke-width="2"/>
  <path d="M-5 35H5V40H-5Z" fill="#e9982d"/>
</g>`;

// The tip is outside the gold frame. Keep the whole shaft and its short pulse
// on screen, favouring the open side of the toolbar or sidebar.
export function arrowPosition(
  box: Rect,
  width: number,
  height: number,
  avoid: (Rect & { weight?: number })[] = []
) {
  if (box.width < 4 || box.height < 4) return;
  const cx = box.left + box.width / 2,
    cy = box.top + box.height / 2;
  const side = cy > 120 && (cx < width * 0.3 || cx > width * 0.7);
  const down = cy < height / 2 ? 1 : -1,
    right = cx < width / 2 ? 1 : -1;
  const directions = side
    ? [
        [right, 0],
        [0, down],
        [0, -down],
        [-right, 0],
      ]
    : [
        [0, down],
        [0, -down],
        [right, 0],
        [-right, 0],
      ];
  let best,
    cost = Infinity;
  // In a dense group prefer a short pointer to covering a neighbouring label.
  for (const scale of [1, 0.6]) {
    for (const [dx, dy] of directions) {
      const x = Math.round(cx + dx * (box.width / 2 + 6)),
        y = Math.round(cy + dy * (box.height / 2 + 6));
      const a = x + dx * 25 * scale,
        b = y + dy * 25 * scale;
      const w = (dx ? 26 : 18) * scale,
        h = (dx ? 18 : 26) * scale;
      if (a - w < 0 || b - h < 0 || a + w > width || b + h > height) continue;
      let overlap = 0;
      for (const r of avoid) {
        const xSpan = Math.min(r.left + r.width, a + w) - Math.max(r.left, a - w);
        const ySpan = Math.min(r.top + r.height, b + h) - Math.max(r.top, b - h);
        if (xSpan > 0 && ySpan > 0) overlap += xSpan * ySpan * (r.weight ?? 1);
      }
      if (overlap >= cost) continue;
      best = { x, y, angle: dx ? -90 * dx : dy > 0 ? 0 : 180, scale };
      cost = overlap;
      if (!cost) return best;
    }
  }
  return best;
}

// The mask can cut out a single field inside a dialog, while the text and
// other controls beside it must remain legible. Prefer the open edge.
function dialogNeighbors(source?: Element) {
  const dialog = source?.closest('dialog[open]');
  const boxes: Rect[] = [];
  if (dialog) {
    for (let node = source; node && node !== dialog; node = node.parentElement ?? undefined) {
      for (const other of node.parentElement!.children) {
        if (other === node) continue;
        const box = other.getBoundingClientRect();
        if (box.width && box.height) boxes.push(box);
      }
    }
  }
  return boxes;
}

export function controlArrow(svg: SVGSVGElement, panel: HTMLElement) {
  let live: { source: Element; node: SVGGElement } | undefined;
  return (box: Rect | undefined, context: Rect[], cursor?: { x: number; y: number }) => {
    const source = box?.source;
    const target = box && source && !source.matches('canvas,#viewport,#app') ? box : undefined;
    const pos =
      target &&
      arrowPosition(target, innerWidth, innerHeight, [
        { ...panel.getBoundingClientRect().toJSON(), weight: 20 },
        ...dialogNeighbors(source),
        ...context.map((r) => ({
          ...r,
          weight: r.source?.matches('select,button,input') || (source && r.source?.contains(source)) ? 3 : 1,
        })),
        ...(cursor ? [{ left: cursor.x - 3, top: cursor.y, width: 94, height: 49, weight: 4 }] : []),
      ]);
    if (live && (!pos || live.source !== source)) {
      fadeOut(live.node);
      live = undefined;
    }
    if (!pos || !source) return;
    if (!live) {
      const node = document.createElementNS(ns, 'g');
      node.classList.add('ponder-arrow');
      node.innerHTML = glyph;
      svg.append(node);
      enterMark(node);
      live = { source, node };
    }
    const transform = `translate(${pos.x} ${pos.y}) rotate(${pos.angle}) scale(${pos.scale})`;
    if (live.node.getAttribute('transform') !== transform) live.node.setAttribute('transform', transform);
  };
}

// A target below the fold needs a direction, not a click pointer on the
// container. Keep this marker outside the form when there is room.
export function scrollPointer(root: HTMLElement) {
  let live: HTMLElement | undefined;
  return (direction: '上' | '下' | undefined, port: HTMLElement | undefined) => {
    if (live && (!port || live.dataset.direction !== direction)) {
      fadeOut(live);
      live = undefined;
    }
    if (!direction || !port) return;
    if (!live) {
      live = document.createElement('div');
      live.className = 'ponder-scroll-cue';
      live.dataset.direction = direction;
      live.setAttribute('aria-hidden', 'true');
      const arrow = document.createElementNS(ns, 'svg');
      arrow.setAttribute('viewBox', '-18 -3 36 49');
      arrow.innerHTML = glyph;
      live.append(arrow, '向' + direction + '滚动');
      root.append(live);
      enterMark(live);
    }
    const box = port.getBoundingClientRect();
    const x = Math.min(box.right + 8, innerWidth - live.offsetWidth - 6);
    const y = direction === '下' ? box.bottom - live.offsetHeight - 8 : box.top + 8;
    live.style.left = Math.round(Math.max(4, x)) + 'px';
    live.style.top = Math.round(Math.max(4, Math.min(y, innerHeight - live.offsetHeight - 4))) + 'px';
  };
}

// A native dialog sits above the lesson overlay. Attach the same mark to
// its focused control so it scrolls with the button and vanishes on blur.
export function pointToEntry(entry: HTMLElement) {
  entry.classList.add('ponder-entry');
  const icon = document.createElementNS(ns, 'svg');
  icon.classList.add('ponder-entry-arrow');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('viewBox', '0 0 56 36');
  icon.innerHTML = '<g transform="translate(53 18) rotate(90)">' + glyph + '</g>';
  entry.append(icon);
  enterMark(icon);
  entry.addEventListener(
    'blur',
    () => {
      entry.classList.remove('ponder-entry');
      icon.remove();
    },
    { once: true }
  );
}
