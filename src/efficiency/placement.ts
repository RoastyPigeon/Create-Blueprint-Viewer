export interface Point {
  i: number;
  x: number;
  y: number;
  priority: number;
}
interface Row extends Point {
  left: boolean;
  x0: number;
  y0: number;
}

/** Space occupied by floating controls in canvas pixels. Keep camera projection unchanged. */
export interface LeaderInsets {
  bottom?: number;
  corner?: { left: number; bottom: number };
}

/** Keep endpoints in vertical order on each side. Overflow is paged, never dropped. */
export function leaderLayout(
  points: Point[],
  width: number,
  height: number,
  requested: number,
  reveal?: number,
  insets?: LeaderInsets
) {
  const two = width >= 590;
  const box = Math.min(two ? 196 : 168, width - 16);
  const top = height > 480 ? 92 : 54;
  const end = Math.min(height - (height > 480 ? 116 : 52), insets?.bottom ?? height);
  const gap = 49;
  const corner = insets?.corner;
  const start = (x: number) =>
    corner && x + box + 8 > corner.left ? Math.max(top, Math.ceil(corner.bottom) + 8) : top;
  const leftTop = start(30);
  const rightTop = start(width - box - 10);
  const capacity = (y: number) => Math.min(10, Math.max(0, Math.floor((end - y) / gap)));
  // With a single column, switch sides if the task card would hide the labels.
  const leftCount = two || leftTop < rightTop ? capacity(leftTop) : 0;
  const rightCount = !two && leftCount ? 0 : capacity(rightTop);
  const limit = Math.max(1, leftCount + rightCount);
  // Selection moves the pager, never the machine. Column packing is local to this page.
  const ordered = points.slice().sort((a, b) => b.priority - a.priority || a.i - b.i);
  const pages = Math.max(1, Math.ceil(points.length / limit));
  const index = reveal === undefined ? -1 : ordered.findIndex((p) => p.i === reveal);
  const page = index < 0 ? ((requested % pages) + pages) % pages : Math.floor(index / limit);
  const batch = ordered.slice(page * limit, (page + 1) * limit);
  const indices = batch.map((p) => p.i);
  batch.sort((a, b) => a.x - b.x || a.i - b.i);
  const preferLeft = batch.filter((p) => p.x < width / 2 || (rightTop > leftTop && p.y - 38 < rightTop));
  const cut = Math.min(leftCount, Math.max(batch.length - rightCount, preferLeft.length));
  const rows: Row[] = [];
  function column(list: Point[], left: boolean) {
    list.sort((a, b) => a.y - b.y || a.i - b.i);
    const x0 = left ? 30 : width - box - 10;
    const first = rows.length;
    const firstY = Math.min(left ? leftTop : rightTop, Math.max(top, end - gap));
    let low = firstY;
    list.forEach((point, index) => {
      const high = Math.max(firstY, end - (list.length - index) * gap);
      const y0 = Math.round(Math.min(high, Math.max(low, point.y - 38)));
      rows.push({ ...point, left, x0, y0 });
      low = y0 + gap;
    });
    // For crossing segments exchanging anchors strictly shortens the two wires.
    // Only compare the visible slots in this column (at most ten).
    const startX = left ? x0 + box : x0;
    const length = (point: Point, y: number) => Math.hypot(point.x - startX, point.y - y - 38);
    for (let pass = 0; pass < list.length; pass++) {
      let changed = false;
      for (let i = first; i < rows.length; i++)
        for (let j = i + 1; j < rows.length; j++) {
          const a = rows[i],
            b = rows[j];
          if (length(a, b.y0) + length(b, a.y0) + 0.5 >= length(a, a.y0) + length(b, b.y0)) continue;
          [a.y0, b.y0] = [b.y0, a.y0];
          changed = true;
        }
      if (!changed) break;
    }
  }
  column(batch.slice(0, cut), true);
  column(batch.slice(cut), false);
  rows.sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0);
  return { page, pages, rows, box, indices };
}
