import type { Block, Blueprint } from './blueprint.ts';
import type { Resources } from './resources.ts';
import type { PostalReport } from './postal-report.ts';
import type { SavedLink } from './saved-links.ts';
import { slotName, type LinkMode } from './saved-links.ts';
const views = [
  ['双向', 'postal'],
  ['可寄往', 'postal_send'],
  ['可接收自', 'postal_receive'],
] as const;
const faces: Record<string, string> = {
  north: '北',
  east: '东',
  west: '西',
  south: '南',
  up: '上',
  down: '下',
};
export function postalDirections(host: HTMLElement, mode: LinkMode, show: (mode: LinkMode) => void) {
  const buttons = document.createElement('div');
  buttons.className = 'row postal-directions';
  buttons.setAttribute('role', 'group');
  buttons.setAttribute('aria-label', '邮递方向');
  for (const [label, id] of views) {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = id === 'postal' ? '同时查看寄往和接收' : '查看' + label;
    b.dataset.postalMode = id;
    b.onclick = () => show(id);
    buttons.append(b);
  }
  host.append(buttons);
  selectPostalDirection(host, mode);
}
export function selectPostalDirection(host: HTMLElement, mode: LinkMode) {
  for (const b of host.querySelectorAll<HTMLButtonElement>('button[data-postal-mode]')) {
    b.setAttribute('aria-pressed', String(mode === b.dataset.postalMode));
  }
  const lists = host.querySelectorAll<HTMLElement>('[data-postal-list]');
  if (!lists.length) return;
  let visible = false;
  for (const list of lists) {
    list.hidden = (mode === 'postal_send' || mode === 'postal_receive') && list.dataset.postalList !== mode;
    visible ||= !list.hidden;
  }
  const hint = host.querySelector('small.postal-empty');
  if (hint instanceof HTMLElement) hint.hidden = visible;
}
export function postalLegend(links: SavedLink[]) {
  const hints: string[] = [];
  if (links.some((l) => l.kind === 'route')) hints.push('青色实线沿设备走向标出包裹通路。');
  if (links.some((l) => l.kind === 'possible')) hints.push('金色虚线表示取决于订单、转向或过滤条件的通路。');
  if (links.some((l) => l.kind === 'address')) hints.push('青色虚线仅表示地址匹配，未确认运输通路。');
  return hints.join('');
}
export function postalStatus(report: PostalReport) {
  if (report.local) return '包裹只在本地运输。打开「彩虹调试 → 物流 → 包裹」查看。';
  if (report.own.some((e) => e.kind === 'filter')) return '未找到能沿当前路线通过过滤的包裹。';
  if (report.own.some((e) => e.kind === 'repackager' && !e.send)) return '理包机会沿用收到的包裹地址。';
  if (report.own.some((e) => e.kind === 'packager' && !e.send) && !report.network)
    return '未指定寄往地址，也未找到邮递通路。';
  if (report.own.some((e) => e.kind === 'port' && !e.receiveEnabled)) return '仅发送包裹，未找到下一站。';
  return '这份蓝图里没有找到匹配的收发对象。';
}
export function showPostal(
  host: HTMLElement,
  block: Block,
  bp: Blueprint,
  report: PostalReport | undefined,
  res: Resources,
  locate: (b: Block, slot: string | undefined, incoming: boolean, handoff: boolean) => void,
  show: (mode: LinkMode) => void,
  mode: LinkMode,
  slot?: string
) {
  host.replaceChildren();
  host.hidden = !report || (!report.own.length && !report.links.length);
  if (!report || host.hidden) return;
  const { own, links } = report;
  const text = (tag: string, value: string, parent = host) => {
    const el = document.createElement(tag);
    el.textContent = value;
    parent.append(el);
    return el;
  };
  for (const e of own) {
    if (e.send !== undefined) text('p', (e.sendLabel ?? '寄往') + '：' + (e.send || '空地址'));
    if (e.kind === 'port') {
      text('p', '收发设置：' + (e.receiveEnabled ? '发送且接收包裹' : '仅发送包裹'));
      text(
        'p',
        '接收地址：' +
          (e.receive === undefined ? '未记录' : e.receive || '空地址') +
          (e.receiveEnabled ? '' : '（仅发送时不生效）')
      );
    }
    for (const g of e.gates ?? [])
      for (const rule of g.rules) {
        text(
          'p',
          (g.side ? faces[g.side] + '面 · ' : '') +
            (rule.deny ? '排除' : '通过') +
            '地址：' +
            (rule.address || '空地址')
        );
      }
    if (e.note) text('small', e.note);
  }
  if (report.network) text('small', '已接仓储链接站，可按订单填写寄往地址。');
  postalDirections(host, mode, show);
  for (const [label, incoming, pickup] of [
    ['可寄往', false, false],
    ['可接收自', true, false],
    ['取包来源', true, true],
  ] as const) {
    const list = links.filter(
      (l) =>
        (!incoming || !!l.postalHandoff === pickup) &&
        (incoming ? l.to : l.from).block === block &&
        (!slot || (incoming ? l.to : l.from).slot === slot)
    );
    if (!list.length) continue;
    const detail = document.createElement('details');
    detail.dataset.postalList = pickup ? 'postal' : incoming ? 'postal_receive' : 'postal_send';
    detail.open = list.length <= 4;
    text('summary', label + ' · ' + list.length + ' 条', detail);
    host.append(detail);
    const pageSize = 12;
    let page = 0;
    const rows = document.createElement('div'),
      nav = document.createElement('div');
    nav.className = 'row';
    detail.append(rows, nav);
    const fill = () => {
      rows.replaceChildren();
      nav.replaceChildren();
      for (const l of list.slice(page * pageSize, (page + 1) * pageSize)) {
        const target = incoming ? l.from : l.to,
          b = document.createElement('button');
        b.className = 'file-button';
        b.textContent = [
          res.name(bp.palette[target.block!.state]),
          slotName(target.slot),
          target.pos?.join(' / '),
        ]
          .filter(Boolean)
          .join(' · ');
        b.title = l.label;
        text('small', l.label, b);
        b.onclick = () => locate(target.block!, target.slot, incoming, !!l.postalHandoff);
        rows.append(b);
      }
      if (list.length > pageSize) {
        for (const [label, delta] of [
          ['上一页', -1],
          ['下一页', 1],
        ] as const) {
          const b = document.createElement('button');
          b.textContent = label;
          b.disabled = page + delta < 0 || (page + delta) * pageSize >= list.length;
          b.onclick = () => {
            page += delta;
            fill();
          };
          nav.append(b);
        }
        text('small', `${page + 1} / ${Math.ceil(list.length / pageSize)}`, nav);
      }
    };
    fill();
  }
  if (links.length) {
    text('small', '这个方向没有关联，点「双向」查看另一方向。').className = 'postal-empty';
    text('small', postalLegend(links));
    selectPostalDirection(host, mode);
  } else if (!own.every((e) => e.kind === 'history')) text('small', postalStatus(report));
}
