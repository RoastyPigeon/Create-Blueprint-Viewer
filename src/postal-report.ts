import type { Block } from './blueprint.ts';
import { plain } from './nbt.ts';
import { directions, offset, opposite, type Neighborhood } from './neighborhood.ts';
import { hasDestination, postalLinks, selectedPostal, type PostalEndpoint } from './postal-links.ts';
import { parcelWalker, type ParcelStep, type ParcelRoute, type Transport } from './postal-transport.ts';
import type { SavedLink } from './saved-links.ts';
import { networkUUID } from './storage-networks.ts';

export interface PostalReport {
  own: PostalEndpoint[];
  links: SavedLink[];
  paths: Map<SavedLink, ParcelStep[]>;
  local: boolean;
  network: boolean;
}
type Dispatch = { origin: PostalEndpoint; address: string; orders: PostalEndpoint[]; routes?: ParcelRoute[] };
const key = (l: SavedLink) => [l.from.pos, l.from.slot, l.to.pos, l.to.slot].join('|');

// Orders describe the requested address. Only a mounted link on that network
// can supply a packager; an order is never itself a physical transport edge.
function providers(world: Neighborhood, ends: PostalEndpoint[], levels?: ReadonlyMap<Block, number>) {
  const suppliers = new Map<Block, PostalEndpoint[]>();
  const orders = new Map<string, PostalEndpoint[]>();
  for (const e of ends)
    if (e.kind === 'order' && hasDestination(e)) {
      const data = plain(e.block.nbt);
      const freq = networkUUID(e.slot ? data?.[e.slot]?.Freq : data?.Freq);
      if (freq) {
        const list = orders.get(freq) ?? [];
        list.push(e);
        orders.set(freq, list);
      }
    }
  const bp = world.blueprint;
  for (const b of bp.blocks) {
    const s = bp.palette[b.state];
    if (s.name !== 'create:stock_link') continue;
    const data = plain(b.nbt);
    const freq = networkUUID(data?.Freq);
    if (!freq) continue;
    const { face, facing } = s.properties;
    const dir = directions[face === 'floor' ? 'down' : face === 'ceiling' ? 'up' : opposite[facing]];
    const machine = dir && world.blockAt(offset(b.pos, dir));
    if (!machine || bp.palette[machine.state].name !== 'create:packager') continue;
    const list = suppliers.get(machine) ?? [];
    if ((levels?.get(b) ?? data?.Power) !== 15) list.push(...(orders.get(freq) ?? []));
    suppliers.set(machine, list);
  }
  return suppliers;
}

export function postalReports(
  world: Neighborhood,
  ends: PostalEndpoint[],
  graph: Transport,
  isPackage?: (id: string) => boolean,
  levels?: ReadonlyMap<Block, number>
) {
  const walk = parcelWalker(world, graph, ends, isPackage);
  const supplied = providers(world, ends, levels);
  const dispatches: Dispatch[] = [];
  const deviceByBlock = new Map(ends.filter((e) => !e.slot).map((e) => [e.block, e]));
  for (const origin of ends) {
    if (origin.kind !== 'packager' && origin.kind !== 'repackager') continue;
    const orders = supplied.get(origin.block);
    // A repackager forwards the incoming address unless it is explicitly rewritten.
    const addresses = new Map<string, PostalEndpoint[]>();
    if (hasDestination(origin) || (!orders && origin.kind === 'packager'))
      addresses.set(origin.send?.trim() ? origin.send : '', []);
    for (const order of orders ?? []) {
      const list = addresses.get(order.send!) ?? [];
      list.push(order);
      addresses.set(order.send!, list);
    }
    for (const [address, requests] of addresses) dispatches.push({ origin, address, orders: requests });
  }
  return function report(block: Block, slot?: string): PostalReport {
    const own = selectedPostal(ends, block, slot);
    // Different orders may take the very same conveyor to one endpoint.
    // Retain each address, replace its purely logical match when a path exists.
    const addresses = new Map(postalLinks(ends, block, slot).map((link) => [key(link), link]));
    const routes = new Map<string, SavedLink>();
    const paths = new Map<SavedLink, ParcelStep[]>();
    const add = (link: SavedLink, path: ParcelStep[], address: string) => {
      const pair = key(link);
      if (!link.postalHandoff) addresses.delete(pair);
      const id = JSON.stringify([pair, path[0].from.pos, address]);
      const previous = routes.get(id);
      if (previous) {
        if (previous.kind === 'route' || link.kind === 'possible') return;
        paths.delete(previous);
      }
      routes.set(id, link);
      paths.set(link, path);
    };
    let local = false;
    const group = graph.byBlock.get(block);
    for (const d of dispatches) {
      const request = d.orders.find((e) => own.includes(e));
      if (!request && (group === undefined || group !== graph.byBlock.get(d.origin.block))) continue;
      // A sender's upstream never continues through its rear storage.
      for (const r of (d.routes ??= walk(d.origin, d.address))) {
        const dest = r.steps[r.steps.length - 1].to;
        if (r.local) {
          if (d.origin.block === block || dest === block) local = true;
          continue;
        }
        const index = r.steps.findIndex((s) => s.from === block || s.via === block);
        if (!request && block !== dest && index < 0) continue;
        const connect = (from: PostalEndpoint, to: Block, steps: ParcelStep[]) => {
          if (!steps.length || from.block === to) return;
          const conditional = steps.some((s) => s.conditional) || d.orders.length > 0;
          const handoff =
            deviceByBlock.get(to)?.kind === 'port' &&
            world.blueprint.palette[steps[steps.length - 1].from.state].name !== 'create:chain_conveyor';
          // At the receiving end an order and its supplier describe one shipment.
          // Keep unmatched requests and other gauge slots as address-only links.
          if (!handoff && to === block && d.orders.length) {
            for (const [pair, match] of addresses)
              if (
                match.to.block === to &&
                d.orders.some((order) => order.block === match.from.block && order.slot === match.from.slot)
              )
                addresses.delete(pair);
          }
          const label = [
            conditional ? '可能通路' : '运输通路',
            d.address || '空地址',
            handoff ? '交给发货端' : '',
            d.orders.length ? '按订单供货' : '',
            r.sorted ? '地址分流' : '',
          ]
            .filter(Boolean)
            .join(' · ');
          const link: SavedLink = {
            category: 'postal',
            kind: conditional ? 'possible' : 'route',
            label,
            directed: true,
            postalHandoff: handoff,
            from: { block: from.block, pos: from.block.pos, slot: from.slot, status: 'ok' },
            to: { block: to, pos: to.pos, status: 'ok' },
            owners: [
              ...new Set(steps.flatMap((s) => [s.from, s.to, ...(s.via ? [s.via] : []), ...(s.store ?? [])])),
            ],
          };
          add(link, steps, d.address);
        };
        if (request) connect(request, dest, r.steps);
        else if (block === dest || block === d.origin.block) {
          connect(d.origin, dest, r.steps);
        } else if (index >= 0) {
          connect(d.origin, block, r.steps.slice(0, index));
          connect({ block }, dest, r.steps.slice(index));
        }
      }
    }
    const links = [...routes.values()].sort(
      (a, b) => Number(b.kind === 'route') - Number(a.kind === 'route')
    );
    links.push(...addresses.values());
    return { own, links, paths, local, network: supplied.has(block) };
  };
}

// The transport graph is replaced on edits, changes to RPM or redstone, and
// assembly changes. Camera moves, clipping and direction tabs reuse its paths.
export function postalLookup(
  world: Neighborhood,
  ends: PostalEndpoint[],
  getTransport: () => Transport,
  isPackage?: (id: string) => boolean,
  levels?: () => ReadonlyMap<Block, number>
) {
  const devices = new Set(ends.map((e) => e.block));
  let cache:
    | {
        graph: Transport;
        read: ReturnType<typeof postalReports>;
        last?: { block: Block; slot?: string; report: PostalReport };
      }
    | undefined;
  return (block?: Block, slot?: string, includeTransit = false) => {
    if (!block || !ends.length || (!includeTransit && !devices.has(block))) return;
    const graph = getTransport();
    if (cache?.graph !== graph)
      cache = { graph, read: postalReports(world, ends, graph, isPackage, levels?.()) };
    const previous = cache.last;
    if (previous?.block === block && previous.slot === slot) return previous.report;
    const report = cache.read(block, slot);
    cache.last = { block, slot, report };
    return report;
  };
}
