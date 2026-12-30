import { Vector3, type Camera } from 'three';
import type { Block } from '../blueprint.ts';
import { leaderLayout, type LeaderInsets, type Point } from './placement.ts';

export interface Callout {
  title: string;
  speed: string;
  value: string;
  color: string;
  key: string;
  icon: () => HTMLCanvasElement;
  anchor: Block;
  members: Block[];
  selected: boolean;
  priority: number;
}

/** Layout and picking share screen coordinates. The canvas is also composited into marked PNGs. */
export class LeaderLayer {
  readonly canvas = document.createElement('canvas');
  readonly root = document.createElement('div');
  private zones: HTMLButtonElement[] = [];
  private targets: { item: Callout; anchor: Block }[] = [];
  private icons = new Map<string, HTMLCanvasElement>();
  private page = 0;
  private previous?: Callout[];
  private hovered?: Callout;
  private pager = document.createElement('div');
  private counter = document.createElement('span');
  private following = true;
  private visible: Callout[] = [];

  followSelection() {
    this.following = true;
  }

  constructor(
    host: HTMLElement,
    private choose: (block: Block) => void,
    private hover: (parts?: Block[]) => void,
    private redraw: () => void,
    private onPageChange: () => void
  ) {
    this.root.className = 'rate-leaders';
    this.root.hidden = true;
    this.canvas.setAttribute('aria-hidden', 'true');
    const shift = (label: string, step: number) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = step < 0 ? '‹' : '›';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.onclick = () => {
        this.following = false;
        this.page += step;
        this.highlight();
        this.onPageChange();
      };
      return b;
    };
    this.pager.className = 'rate-pager';
    this.pager.title = '点机器可跳到对应标注。翻页查看其他设备。';
    this.counter.setAttribute('aria-live', 'polite');
    this.pager.append(shift('上一页效率标注', -1), this.counter, shift('下一页效率标注', 1));
    this.root.append(this.canvas, this.pager);
    host.append(this.root);
  }
  private highlight(item?: Callout) {
    if (item === this.hovered) return;
    this.hovered = item;
    this.hover(item?.members);
    this.redraw();
  }
  private zone(i: number) {
    if (!this.zones[i]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rate-hit';
      b.onpointerleave = b.onblur = () => this.highlight();
      b.onpointerenter = b.onfocus = () => this.highlight(this.targets[i]?.item);
      b.onclick = () => {
        const target = this.targets[i];
        if (target) this.choose(target.anchor);
      };
      this.zones.push(b);
      this.root.append(b);
    }
    return this.zones[i];
  }
  dispose() {
    this.root.remove();
    this.icons.clear();
  }
  render(
    items: Callout[] | undefined,
    camera: Camera,
    width: number,
    height: number,
    scale: number,
    selected?: Block,
    insets?: LeaderInsets
  ) {
    if (this.previous !== items) {
      this.highlight();
      this.targets.length = 0;
      if (!items) {
        this.page = 0;
        this.following = true;
        this.visible = [];
      }
      this.previous = items;
    }
    if (!items?.length || width < 100 || height < 100) {
      this.root.hidden = true;
      this.visible = [];
      return items?.length ? this.visible : undefined;
    }
    this.root.hidden = false;
    const w = Math.ceil(width * scale),
      h = Math.ceil(height * scale);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const points: Point[] = [];
    const p = new Vector3();
    const project = (b: Block) => {
      p.set(...b.pos)
        .addScalar(0.5)
        .project(camera);
      return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && Math.abs(p.z) <= 1;
    };
    const anchors = new Map<number, Block>();
    items.forEach((item, i) => {
      // A long belt can extend well past the frame while the clicked end is in full view.
      const anchor =
        item.selected && selected && project(selected)
          ? selected
          : project(item.anchor)
            ? item.anchor
            : item.members.find(project);
      if (!anchor) return;
      anchors.set(i, anchor);
      points.push({ i, x: ((p.x + 1) * width) / 2, y: ((1 - p.y) * height) / 2, priority: item.priority });
    });
    const reveal = this.following ? points.find((p) => items[p.i].selected)?.i : undefined;
    const layout = leaderLayout(points, width, height, this.page, reveal, insets);
    if (this.hovered && !layout.indices.some((i) => items[i] === this.hovered)) this.highlight();
    this.page = layout.page;
    this.pager.hidden = layout.pages <= 1;
    const pageText = '标注 ' + (this.page + 1) + ' / ' + layout.pages;
    if (this.counter.textContent !== pageText) this.counter.textContent = pageText;
    const { rows, box } = layout;
    for (let i = rows.length; i < this.zones.length; i++) this.zones[i].hidden = true;
    // Draw all wires first, leaving every name and readout unobscured.
    for (const row of rows) {
      const item = items[row.i],
        hot = item === this.hovered || item.selected;
      const x = row.left ? row.x0 + box : row.x0;
      ctx.globalAlpha = this.hovered && !hot ? 0.13 : 1;
      ctx.beginPath();
      ctx.moveTo(x, row.y0 + 38);
      ctx.lineTo(row.x, row.y);
      ctx.strokeStyle = '#07131ccc';
      ctx.lineWidth = hot ? 5 : 3;
      ctx.stroke();
      ctx.strokeStyle = hot ? '#8dffc0' : item.color;
      ctx.lineWidth = hot ? 2.5 : 1.25;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(row.x, row.y, hot ? 4 : 2.8, 0, Math.PI * 2);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
      ctx.strokeStyle = '#081017';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    rows.forEach(({ i, x0: x, y0: y, left }, j) => {
      const item = items[i],
        hot = item === this.hovered || item.selected;
      const color = hot ? '#8dffc0' : item.color;
      ctx.globalAlpha = this.hovered && !hot ? 0.45 : 1;
      ctx.fillStyle = hot ? '#11352ff5' : '#0e1923e8';
      ctx.beginPath();
      ctx.roundRect(x, y, box, 39, 4);
      ctx.fill();
      if (item.selected) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      let img = this.icons.get(item.key);
      if (!img) {
        img = item.icon();
        if (this.icons.size >= 128) this.icons.delete(this.icons.keys().next().value!);
        this.icons.set(item.key, img);
      }
      const k = Math.min(46 / img.width, 34 / img.height);
      const ix = left ? x + 25 : x + box - 25;
      ctx.drawImage(
        img,
        ix - (img.width * k) / 2,
        y + (38 - img.height * k) / 2,
        img.width * k,
        img.height * k
      );
      const tx = left ? x + 50 : x + 7,
        space = box - 57;
      ctx.fillStyle = '#f2f6f8';
      ctx.font = 'bold 14px "Microsoft YaHei",sans-serif';
      ctx.fillText(item.title, tx, y + 16, space);
      ctx.font = '12px system-ui,sans-serif';
      ctx.fillStyle = color;
      ctx.fillText([item.speed, item.value].filter(Boolean).join(' · '), tx, y + 32, space);
      ctx.fillRect(left ? x + 47 : x, y + 37, box - 47, hot ? 3 : 2);
      const b = this.zone(j);
      b.hidden = false;
      b.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      b.style.width = box + 'px';
      const anchor = anchors.get(i)!;
      if (this.targets[j]?.item !== item || this.targets[j]?.anchor !== anchor) {
        this.targets[j] = { item, anchor };
        b.setAttribute('aria-label', [item.title, item.speed, item.value].join(' '));
        b.setAttribute('aria-pressed', String(item.selected));
        b.title = '定位 ' + item.title + ' · ' + anchor.pos.join(' / ');
      }
    });
    ctx.globalAlpha = 1;
    // Camera movement usually only shifts the wires. Reuse the page to avoid rebuilding 3D batches.
    if (
      this.visible.length !== layout.indices.length ||
      layout.indices.some((i, j) => this.visible[j] !== items[i])
    )
      this.visible = layout.indices.map((i) => items[i]);
    return this.visible;
  }
}
