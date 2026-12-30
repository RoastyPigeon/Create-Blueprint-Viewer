import { PACKAGES } from './cargo-kinds.ts';
import type { Blueprint, Block } from './blueprint.ts';
import { isBeltFunnel, isItemBelt, isFilteredPassage } from './block-families.ts';
import { packager, shipping, tunnel } from './containers.ts';
import { plain } from './nbt.ts';
import { directions, opposite, offset, type Neighborhood } from './neighborhood.ts';
import { acceptsPackage, packageGates, type PackageGate } from './postal-filters.ts';
import { matchAddress } from './postal-address.ts';
import { canReceive, hasDestination, type PostalEndpoint } from './postal-links.ts';
import { inventoryParts, type transportRoutes, type TransportEdge } from './transport-routes.ts';

export type Transport = ReturnType<typeof transportRoutes>;
export interface ParcelStep {
  from: Block;
  to: Block;
  // No edge when walking between parts of the same inventory.
  edge?: TransportEdge;
  via?: Block;
  store?: ReadonlySet<Block>;
  conditional?: boolean;
  sorted?: boolean;
}
export interface ParcelRoute {
  steps: ParcelStep[];
  conditional: boolean;
  sorted: boolean;
  local: boolean;
}
type Visit = {
  block: Block;
  previous?: Visit;
  step?: ParcelStep;
  conditional: boolean;
  sorted: boolean;
};
const wheel = 'create:chain_conveyor';
const frog = 'create:package_frogport';
const brass = 'create:brass_tunnel';

function sideOf(a: Block, b: Block) {
  const dx = b.pos[0] - a.pos[0],
    dz = b.pos[2] - a.pos[2];
  return dx > 0 ? 'east' : dx < 0 ? 'west' : dz > 0 ? 'south' : dz < 0 ? 'north' : undefined;
}

// Follow the same ports and current motion/locks as the logistics overlay.
// Keep the address on a single parcel: two routes merging at a vault do not
// exchange their filters, and unwrapping ends the parcel's journey.
export function parcelWalker(
  world: Neighborhood,
  graph: Transport,
  ends: PostalEndpoint[],
  isPackage?: (id: string) => boolean
) {
  const bp: Blueprint = world.blueprint;
  const state = (b: Block) => bp.palette[b.state],
    id = (b: Block) => state(b).name;
  const at = (b: Block, side: string) => world.blockAt(offset(b.pos, directions[side]));
  const ports = new Map(ends.filter((e) => e.kind === 'port').map((e) => [e.block, e]));
  const rewrite = new Set(
    ends.filter((e) => e.kind === 'repackager' && hasDestination(e)).map((e) => e.block)
  );
  const gates = new Map<Block, PackageGate[]>(ends.filter((e) => e.gates).map((e) => [e.block, e.gates!]));
  function filters(b: Block) {
    if (id(b) !== brass && !isFilteredPassage(id(b))) return [];
    let saved = gates.get(b);
    if (!saved) gates.set(b, (saved = packageGates(id(b), plain(b.nbt) ?? {})));
    return saved;
  }
  const gate = (b: Block, side?: string) =>
    filters(b).find((g) => g.side === side && g.filter.kind !== 'empty');
  const rear = (b: Block, other: Block) => {
    const back = opposite[state(b).properties.facing];
    return back && at(b, back) === other;
  };
  function exits(b: Block) {
    const steps: ParcelStep[] = [];

    for (const edge of graph.incident.get(b) ?? []) {
      const to = edge.from === b ? edge.to : edge.from;

      if ((edge.directed && edge.from !== b) || !((graph.cargo.edges.get(edge) ?? 0) & PACKAGES)) continue;
      if ((packager(id(b)) && rear(b, to)) || (id(to) === 'create:packager' && rear(to, b))) continue;
      const transfer = id(b) === wheel || id(to) === wheel || id(b) === frog || id(to) === frog;
      steps.push({
        from: b,
        to,
        edge,
        conditional: !!edge.requiresRotation || (!edge.directed && !transfer),
      });
    }
    return steps;
  }
  const stores = new Map<Block, Set<Block>>();
  function storeParts(b: Block) {
    const cached = stores.get(b);
    if (cached) return cached;
    const parts = inventoryParts(graph, b);
    for (const p of parts) stores.set(p, parts);
    return parts;
  }
  const tunnelAt = (b: Block) => {
    if (!isItemBelt(state(b))) return;
    const above = at(b, 'up');
    return above && tunnel(id(above)) && graph.neighbors.get(b)?.has(above) ? above : undefined;
  };
  function permits(step: ParcelStep, address: string, tests: (PackageGate | undefined)[]) {
    for (const rule of tests) {
      if (!rule) continue;
      const allowed = acceptsPackage(rule.filter, address, isPackage);
      if (allowed === 'no') return false;
      step.conditional ||= allowed === 'unknown';
      step.sorted ||= !!rule.rules.length;
    }
    return true;
  }
  // A connected row of brass tunnels distributes to one common set of
  // outlets. Compare filtered and default outlets across that whole row.
  function outlets(b: Block, previous: Block | undefined, address: string) {
    if (graph.boundaries.has(b)) {
      const options: ParcelStep[][] = [];
      const parts = storeParts(b);
      for (const part of parts)
        for (const step of exits(part)) {
          if (step.to === previous || parts.has(step.to)) continue;
          if (!permits(step, address, [gate(step.to)])) continue;
          options.push(part === b ? [step] : [{ from: b, to: part, store: parts }, step]);
        }
      return options;
    }
    const first = tunnelAt(b);
    const back = previous && sideOf(b, previous);
    const options: { steps: ParcelStep[]; priority: boolean; uncertain: boolean }[] = [];
    const row: { belt: Block; roof?: Block; across: ParcelStep[] }[] = [{ belt: b, roof: first, across: [] }];
    const visited = new Set<Block>();
    if (first) visited.add(first);
    for (const { belt, roof, across } of row) {
      for (const step of [...exits(belt), ...(roof ? exits(roof) : [])]) {
        const to = step.to;
        if (to === previous || to === belt || to === roof) continue;
        if (
          roof &&
          id(roof) === brass &&
          step.from === roof &&
          id(to) === brass &&
          step.edge?.fromAnchor &&
          step.edge.toAnchor
        ) {
          const other = at(to, 'down');
          if (!visited.has(to) && other && tunnelAt(other) === to) {
            visited.add(to);
            row.push({
              belt: other,
              roof: to,
              across: [...across, { ...step, from: belt, to: other, via: roof, conditional: false }],
            });
          }
          continue;
        }
        const side = sideOf(belt, to);
        if (roof === first && roof && side && side === back) continue;
        const output = roof && side ? gate(roof, side) : undefined;
        const input = tunnelAt(to);
        const incoming = input && side ? gate(input, opposite[side]) : undefined;
        const passage = gate(to);
        // BrassTunnelBlockEntity.testFlapFilter also consults the receiving
        // belt funnel opposite the opening. Reject before picking the default.
        const adjacent = roof && side ? at(roof, side) : undefined;
        const catcher =
          adjacent &&
          isBeltFunnel(id(adjacent)) &&
          state(adjacent).properties.facing === opposite[side!] &&
          state(adjacent).properties.shape === 'pulling'
            ? adjacent
            : undefined;
        if (catcher && !graph.neighbors.get(to)?.has(catcher)) continue;
        const adjacentFilter = catcher ? gate(catcher) : undefined;
        if (!permits(step, address, [output, incoming, passage, adjacentFilter])) continue;
        const priority = !!roof && !!(output || passage || adjacentFilter);
        options.push({
          steps: [...across, { ...step, from: belt, via: roof }],
          priority,
          uncertain: !!step.conditional,
        });
      }
    }
    if (!first || id(first) !== brass) return options.map((o) => o.steps);
    const preferred = options.some((o) => o.priority && !o.uncertain);
    const possible = options.some((o) => o.priority && o.uncertain);
    return options
      .filter((o) => o.priority || !preferred)
      .map((o) => {
        if (possible && !o.priority) o.steps[o.steps.length - 1].conditional = true;
        return o.steps;
      });
  }

  return function walk(origin: PostalEndpoint, address: string) {
    const queue: Visit[] = [{ block: origin.block, conditional: false, sorted: false }];
    const visits = new Map<Block, number>();
    const routes: ParcelRoute[] = [];
    const finish = (v: Visit, local = false) => {
      if (!v.previous) return;
      const steps: ParcelStep[] = [];
      for (let p: Visit | undefined = v; p?.step; p = p.previous) steps.push(p.step);
      routes.push({ steps: steps.reverse(), conditional: v.conditional, sorted: v.sorted, local });
    };
    for (const v of queue) {
      const b = v.block,
        previous = v.previous?.block;
      const bit = (v.conditional ? 1 : 2) << (v.sorted ? 2 : 0);
      const unit = graph.boundaries.has(b) ? storeParts(b).values().next().value! : b;
      const seen = visits.get(unit) ?? 0;
      if (seen & bit || (v.conditional && seen & (bit << 1))) continue;
      visits.set(unit, seen | bit);
      if (previous) {
        const endpoint = ports.get(b);
        if (endpoint && id(previous) === wheel) {
          if (canReceive(endpoint) && matchAddress(address, endpoint.receive!)) finish(v);
          continue;
        }
        // Forwarding and signing on a repackager are different operations.
        if (id(b) === 'create:packager' || id(b) === 'create:mechanical_saw' || rewrite.has(b)) {
          finish(v, !address.trim() && !v.sorted);
          continue;
        }
        if (endpoint) {
          // A package entering a port is a dispatch, even when the remote
          // station or the next chain isn't captured in this blueprint.
          finish(v);
          if (id(b) !== frog) continue;
        }
      }
      const paths = outlets(b, previous, address);
      if (
        !paths.length &&
        !shipping(id(b)) &&
        id(b) !== wheel &&
        (graph.boundaries.has(b) || graph.exits.has(b) || v.sorted)
      ) {
        finish(v, !address.trim() && !v.sorted);
        continue;
      }
      for (const steps of paths) {
        let next = v;
        for (const step of steps) {
          next = {
            block: step.to,
            step,
            previous: next,
            conditional: next.conditional || !!step.conditional,
            sorted: next.sorted || !!step.sorted,
          };
        }
        const target = next.block;
        if (id(b) === frog && id(target) !== wheel) continue;
        if (
          id(b) !== wheel &&
          id(target) === frog &&
          (at(target, 'down') !== b ||
            (!packager(id(b)) &&
              ports.get(target)?.receiveEnabled &&
              matchAddress(address, ports.get(target)?.receive ?? '')))
        )
          continue;
        queue.push(next);
      }
    }
    // Once we can follow a chain beyond the dispatch port, count only the
    // receiving address as the destination, not the intermediate loading port.
    const dispatched = new Set<Block>();
    for (const route of routes)
      for (const step of route.steps)
        if (id(step.from) === frog && id(step.to) === wheel) dispatched.add(step.from);
    return routes.filter((r) => !dispatched.has(r.steps[r.steps.length - 1].to));
  };
}
