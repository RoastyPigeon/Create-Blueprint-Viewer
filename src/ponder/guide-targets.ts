import { Vector3 } from 'three';
import { isAir, visible, type Block, type State } from '../blueprint.ts';
import { panelSlots } from '../factory-panels.ts';
import { plain } from '../nbt.ts';
import { matchAddress } from '../postal-address.ts';
import { postalLegend, postalStatus } from '../postal-card.ts';
import type { PostalReport } from '../postal-report.ts';
import { hasDestination, postalLinks, selectedPostal, type PostalEndpoint } from '../postal-links.ts';
import { networkUUID, networksForSelection } from '../storage-networks.ts';
import type { Viewer } from '../renderer.ts';
import { project } from './outline.ts';

// These are live addresses on the player's blueprint, not coordinates in the practice scene.
export type GuideSubject = 'postal' | 'arm' | 'storage' | 'trace' | 'hide';
export type Candidate = {
  block: Block;
  slot?: string;
  group?: string;
  endpoint?: PostalEndpoint;
  routeFrom?: Block;
  priority?: number;
  prefix?: string;
};
const isPort = (e: PostalEndpoint) => e.receiveEnabled !== undefined || e.receive !== undefined;
export function postalIntro(ends: PostalEndpoint[]) {
  if (!ends.length) return '这份蓝图里没有可查邮递地址的设备。换一份带打包机、货物蛙港或邮箱的蓝图再试。';
  const pick = '选中设备，查看信息卡里的「邮递地址」。';
  const send = ends.some((e) => e.send !== undefined || e.sendLabel);
  const receive = ends.some(isPort);
  if (ends.some((e) => e.kind === 'filter'))
    return pick + '包裹过滤器按地址分流。即使没有邮箱或货物蛙港，也能沿传送带查找出口。';
  if (!send && !receive) return pick + '仓储发报机在下单时指定地址，信息卡会列出蓝图保存的上次使用记录。';
  if (!receive) return pick + '本图没有邮箱或货物蛙港。可以查设备保存的寄往地址和本地包裹路线。';
  if (!send) return pick + '可以查看邮箱或货物蛙港的接收设置。本图没有保存发件方。';
  return pick + '「寄往」表示包裹要去哪里，「接收」表示邮箱或货物蛙港收哪些包裹。';
}

export function postalCandidates(endpoints: readonly PostalEndpoint[]): Candidate[] {
  return endpoints.map((e) => {
    const { block, slot, send, receive, receiveEnabled, sendLabel } = e;
    if (e.kind === 'filter')
      return { block, endpoint: e, group: 'filter', prefix: '地址分流 · ', priority: 0 };
    if (isPort(e))
      return {
        block,
        slot,
        endpoint: e,
        group: 'receive',
        prefix: receiveEnabled ? '接收 · ' : '仅发送 · ',
        priority: receiveEnabled && receive !== undefined ? 0 : 2,
      };
    if (send !== undefined || sendLabel)
      return {
        block,
        slot,
        endpoint: e,
        group: 'send',
        prefix: hasDestination(e) ? '寄往 · ' : e.kind === 'order' ? '请求 · ' : '打包与拆包 · ',
        priority: send !== undefined ? (send ? 0 : 1) : 2,
      };
    return { block, slot, endpoint: e, group: 'history', priority: 3 };
  });
}

// Choose the same directed pair that the address card can show. Many devices
// on big builds share a destination, so group by address before testing globs.
function postalPair<T extends Candidate>(ranked: T[]) {
  for (const sorter of ranked)
    if (sorter.routeFrom) {
      const sender = ranked.find((c) => c.block === sorter.routeFrom);
      if (sender) return [sender, sorter] as const;
    }
  const sends = new Map<string, T>(),
    ports = new Map<string, T>();
  for (const c of ranked) {
    const e = c.endpoint;
    if (!e) continue;
    if (e.send?.trim() && !sends.has(e.send)) sends.set(e.send, c);
    if (e.receiveEnabled && e.receive !== undefined && !ports.has(e.receive)) ports.set(e.receive, c);
  }
  if (!sends.size || !ports.size) return;
  for (const [address, from] of sends) {
    const to = ports.get(address);
    if (to) return [from, to] as const;
  }
  // Only the example picker is bounded. The card always computes every actual link.
  let remaining = 2048;
  for (const [address, from] of sends)
    for (const [filter, to] of ports) {
      if (!remaining--) return;
      if (matchAddress(address, filter)) return [from, to] as const;
    }
}

export function postalTip(
  endpoints: PostalEndpoint[],
  selected?: Block,
  slot?: string,
  report?: PostalReport
) {
  const own = selectedPostal(endpoints, selected, slot)[0];
  if (!own) return '在信息卡展开「邮递地址」。用「可寄往」查去向，用「可接收自」查来源。';
  const open = '展开信息卡的「邮递地址」。';
  const links = report?.links ?? postalLinks(endpoints, selected, slot);
  const sent = links.filter((l) => l.from.block === selected).length;
  const pickups = links.filter((l) => l.postalHandoff && l.to.block === selected).length;
  if (pickups)
    return open + '点「双向」。取包来源是送来待寄包裹的设备，「可接收自」只看按地址送到这里的包裹。';
  const received = links.length - sent;
  if (links.length) {
    const actions =
      sent && received
        ? '点「双向」对照包裹的来源与去向。'
        : sent
          ? '点「可寄往」查看 ' + sent + ' 个去向。'
          : '点「可接收自」查看 ' + received + ' 个来源。';
    const source =
      own.kind === 'filter'
        ? '先看哪些地址能通过。'
        : own.kind === 'order'
          ? '请求指定目的地，由同一仓储网络内的打包机供货。'
          : '';
    return open + source + actions + postalLegend(links);
  }
  if (own.kind === 'history' || (!own.sendLabel && !isPort(own) && own.send === undefined && !own.kind))
    return open + '仓储发报机下单时才指定地址，可在这里查看上次使用的地址。';
  if (report && (report.local || own.kind === 'filter' || own.kind === 'repackager'))
    return open + postalStatus(report);
  if (isPort(own)) {
    if (!own.receiveEnabled) return open + '这台设备设为「仅发送包裹」，不会匹配寄来的包裹。';
    if (own.receive === undefined) return open + '这台设备没有保存接收地址。';
    return open + '本图没有匹配的发件方。对照寄往地址，检查接收地址里的通配符。';
  }
  if (!hasDestination(own))
    return (
      open +
      (report?.network
        ? '这台打包机按订单填写地址，当前没有查到可走的邮递路线。'
        : '这个方块没有保存寄往地址。普通打包运输可在「彩虹调试 → 物流 → 包裹」查看。')
    );
  if (!endpoints.some(isPort))
    return open + '这份蓝图里没有邮箱或货物蛙港。可以对照寄往地址，检查传送带沿线的包裹过滤器。';
  return open + '本图没有匹配的收件方。检查邮箱或货物蛙港的接收开关和地址。';
}

export function armOwners(viewer: Pick<Viewer, 'links'>) {
  return new Set(
    viewer.links.flatMap((link) => (link.kind === 'take' || link.kind === 'deposit' ? link.owners : []))
  );
}

export function guideCandidates(subject: GuideSubject, viewer: Viewer, selected?: Block): Candidate[] {
  const bp = viewer.blueprint;
  if (!bp) return [];
  switch (subject) {
    case 'postal': {
      const candidates = postalCandidates(viewer.postalEndpoints);
      for (const c of candidates.filter((c) => c.group === 'filter').slice(0, 8)) {
        const report = viewer.postalFor(c.block);
        c.routeFrom = report?.links.find((l) => l.to.block === c.block && report.paths.has(l))?.from.block;
        const from = candidates.find((x) => x.block === c.routeFrom);
        if (from && !from.endpoint?.send) from.prefix = '按订单打包 · ';
      }
      return candidates;
    }
    case 'arm':
      return Array.from(armOwners(viewer), (block) => ({ block }));
    case 'storage':
      if (viewer.searchHighlighted) return [];
      return networksForSelection(viewer.networks, selected, viewer.selectedPanelSlot).flatMap((network) =>
        network.blocks.map((block) => {
          const gauge =
            bp.palette[block.state].name === 'create:factory_gauge' ? plain(block.nbt) : undefined;
          const slot = gauge
            ? panelSlots.find((key) => networkUUID(gauge[key]?.Freq) === network.id)
            : undefined;
          return { block, slot, prefix: '网络 ' + (network.index + 1) + ' · ' };
        })
      );
    case 'trace': {
      const graph = viewer.kinetic.redstone;
      const targets: Candidate[] = [];
      if (graph)
        for (const [block, index] of graph.byBlock) {
          if (!viewer.kinetic.visibleNetwork('redstone', index + 1)) continue;
          if (graph.sources.has(block)) targets.push({ block, group: 'source' });
          else if (bp.palette[block.state].name === 'minecraft:redstone_wire')
            targets.push({ block, group: 'wire', priority: 1 });
        }
      return targets;
    }
    case 'hide': {
      // Any block is valid here. Pick one exposed example without scanning a large build.
      const r = viewer.renderer.domElement.getBoundingClientRect();
      for (const [x, y] of [
        [0.5, 0.5],
        [0.38, 0.48],
        [0.62, 0.48],
        [0.5, 0.65],
      ]) {
        const block = viewer.walkBlockAt(r.left + r.width * x, r.top + r.height * y);
        if (block) return [{ block, prefix: '例如 · ' }];
      }
      const block = bp.blocks.find(
        (b) => !isAir(bp.palette[b.state]) && !viewer.visibility.hidden.has(b) && visible(b.pos, viewer.slice)
      );
      return block ? [{ block, prefix: '例如 · ' }] : [];
    }
  }
}

// Rank usable examples on screen. Two different roles teach more than two
// neighbouring copies of the same block. A label may select a recessed block.
export function chooseTargets(
  candidates: Candidate[],
  viewer: Viewer,
  panel: DOMRect,
  name: (s: State) => string
) {
  const bp = viewer.blueprint!;
  const r = viewer.renderer.domElement.getBoundingClientRect();
  const centerX = r.left + r.width / 2,
    centerY = r.top + r.height / 2;
  const v = new Vector3();
  let available: Candidate | undefined;
  let hidden = false,
    sliced = false;
  const ranked = candidates.flatMap((c) => {
    const { block } = c;
    const manual = viewer.visibility.hidden.has(block),
      cut = !visible(block.pos, viewer.slice);
    hidden ||= manual;
    sliced ||= cut;
    if (manual || cut) return [];
    available ??= c;
    const screen = project(v.set(...block.pos).addScalar(0.5), viewer.camera, r);
    if (!screen) return [];
    const [x, y] = screen;
    if (
      x < r.left ||
      x > r.right ||
      y < r.top ||
      y > r.bottom ||
      (x >= panel.left && x <= panel.right && y >= panel.top && y <= panel.bottom)
    )
      return [];
    return [
      {
        ...c,
        x,
        y,
        state: bp.palette[block.state],
        distance: v
          .set(...block.pos)
          .addScalar(0.5)
          .distanceToSquared(viewer.camera.position),
        score: Math.hypot(x - centerX, y - centerY),
      },
    ];
  });
  ranked.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0) || a.score - b.score);
  // Probe a bounded number of actual hit points, prioritizing the near side
  // over the centre of a dense build. Keep those examples while orbiting.
  function example(options: typeof ranked) {
    if (!options.length) return;
    const near = options.slice().sort((a, b) => a.distance - b.distance);
    const shortlist = [options[0], ...near.slice(0, 6)];
    const hit = shortlist.find((c) => viewer.walkBlockAt(c.x, c.y) === c.block);
    return { ...(hit ?? options[0]), obscured: !hit };
  }
  const pair = ranked[0]?.endpoint && postalPair(ranked);
  const main = pair?.[0] ?? ranked[0];
  function sameDevice(c: typeof main, model: typeof main) {
    if (pair?.[1].routeFrom) return c.block === model.block;
    if (c.state.name !== model.state.name || c.priority !== model.priority) return false;
    return (
      !pair || (c.endpoint?.send === model.endpoint?.send && c.endpoint?.receive === model.endpoint?.receive)
    );
  }
  const first = example(ranked.filter((c) => sameDevice(c, main)));
  const picks = first ? [first] : [];
  if (first) {
    const rest = ranked.filter(
      (c) =>
        c.block !== first.block &&
        (pair
          ? sameDevice(c, pair[1])
          : c.group !== 'history' &&
            (!c.endpoint || c.group === first.group) &&
            Math.hypot(c.x - first.x, c.y - first.y) >= 32)
    );
    const alternate =
      rest.find((c) => c.group && c.group !== first.group) ??
      rest.find((c) => c.state.name !== first.state.name || c.prefix !== first.prefix);
    if (alternate) {
      const second = example(rest.filter((c) => sameDevice(c, alternate) && c.prefix === alternate.prefix));
      if (second) picks.push(second);
    }
  }
  const labels = picks.map(
    (c) =>
      [(c.prefix ?? '') + name(c.state) + (c.obscured ? ' · 点此选中' : ''), c.block.pos] as [
        string,
        Block['pos'],
      ]
  );
  let blocked = '';
  if (!available && (hidden || sliced)) {
    const steps = [];
    if (sliced) steps.push('在「剖切」里选「完整结构」');
    if (hidden) steps.push('点「已隐藏 → 恢复全部显示」');
    blocked = '目标目前不可见。退出引导后，' + steps.join('，再') + '。';
  }
  const cutTarget =
    !available && sliced ? candidates.find((c) => !viewer.visibility.hidden.has(c.block)) : undefined;
  return { picks, labels, available, blocked, cutTarget };
}
