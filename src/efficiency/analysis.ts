import { PACKAGES } from '../cargo-kinds.ts';
import { Vector3 } from 'three';
import { visible, type Blueprint, type Block, type Slice } from '../blueprint.ts';
import type { Callout } from './leader-layer.ts';
import type { KineticOverlay } from '../kinetic-overlay.ts';
import { directions, Neighborhood } from '../neighborhood.ts';
import { chuteAir, isChute } from '../chute-flow.ts';
import { chuteItemMotion, chuteLineRate } from '../chute-throughput.ts';
import { heatWarning } from '../machine-recipe-pick.ts';
import { isCrusherGap, wheelsBeside } from '../crushing-wheels.ts';
import { drawBar, drawRing } from '../efficiency-gauges.ts';
import {
  fanAirflow,
  FAN_MAX_DISTANCE,
  FAN_PROCESS_COLOR,
  FAN_PROCESS_LABEL,
  type FanProcess,
} from '../fan-airflow.ts';
import { indexFanSites } from './fan-processing.ts';
import { fanTypes } from '../processing-efficiency.ts';
import { stationIndex } from './stations.ts';
import {
  chuteFull,
  efficiencyKindOf,
  efficiencyKinds,
  rateText,
  amountText,
  rateColors,
  formatNumber,
  timeUnits,
  shortAmount,
  groupRates,
  efficiencyRates,
  brassTunnelGroups,
  fanMediumWarning,
  chuteLength,
  type RateEntry,
} from '../kinetic-efficiency-view.ts';

export function drawEfficiency(
  o: KineticOverlay,
  bp: Blueprint,
  selected: Block | undefined,
  slice: Slice,
  hidden: Set<Block>,
  speedOf?: (b: Block) => number | undefined,
  deferPage = false
) {
  for (const mesh of o.meshes.values()) {
    mesh.count = 0;
    mesh.visible = false;
  }
  o.useNetworkMask = false;
  o.focused = undefined;
  o.shown = [];
  // Saved blueprints hold structures taken apart: their machines count until the structure is simulated as assembled.
  const s = o.efficiency,
    moving = new Set([...o.assembled].flatMap((a) => a.members)),
    stopped: Block[] = [];
  const entries: RateEntry[] = [],
    tunnels = brassTunnelGroups(bp);
  // Shown together with the logistics view: a part on hidden item and pipe networks is hidden here too.
  const routes = o.ensureTransport(bp),
    pipes = o.ensureFluids(bp),
    filter = o.efficiencyFilter;
  filter.counts.clear();
  filter.unlinked = 0;
  const at2 = o.stateAt(bp);
  const speeds = new Map<Block, number>();
  // Compute every physical current before applying slice, page or visibility filters.
  const currents = new Map<Block, { block: Block; air: NonNullable<ReturnType<typeof fanAirflow>> }>();
  for (const b of bp.blocks) {
    const state = bp.palette[b.state];
    if (state.name !== 'create:encased_fan') continue;
    if (moving.has(b)) {
      speeds.set(b, 0);
      continue;
    }
    const known = o.transportSpeeds.get(b);
    const sign = known && Number.isFinite(known) ? Math.sign(known) : undefined;
    const speed = speedOf
      ? speedOf(b)
      : s.rpm * (sign ?? directions[state.properties.facing]?.find((v) => v !== 0) ?? 1);
    speeds.set(b, speed ?? NaN);
    if (!speed || !Number.isFinite(speed)) continue;
    const air = fanAirflow(b, state, speed, at2, o.collisionBoxes);
    if (air) currents.set(b, { block: b, air });
  }
  const sites = indexFanSites(currents.values(), at2, o.collisionBoxes);
  const chutes = chuteAir(new Neighborhood(bp), speeds);
  // Press, mixer and spout work on the belt, depot or basin two blocks below; they belong to its network.
  const { at, byHead } = stationIndex(bp);
  const workBelow = new Set(['press', 'mixer', 'spout', 'deployer']);
  const shown = (b: Block) => !hidden.has(b) && visible(b.pos, slice) && !moving.has(b);
  const wheelsOf = (b: Block) =>
    isCrusherGap(bp.palette[b.state]) ? wheelsBeside(bp, b, (pos) => at.get(pos.join(','))) : [];
  for (const b of bp.blocks) {
    const station = byHead.get(b);
    if (station?.transfers !== undefined && station.head !== b) continue;
    const parts = station?.parts.filter(shown);
    const isPair = station?.operation === 'crushing_wheel_controller';
    if (isPair && !parts?.length) continue;
    if (!shown(b) && (!station || (station.transfers === undefined && !isPair) || !parts?.length)) continue;
    const state = station?.inferredPair
      ? { name: 'create:crushing_wheel_controller', properties: {} }
      : bp.palette[b.state];
    const kind = efficiencyKindOf(state.name);
    if (!kind) continue;
    // The crushing controller turns with the wheels beside it.
    const wheels = station?.inferredPair ? station.parts : wheelsOf(b),
      wheel = speedOf ? wheels[0] : undefined;
    // A tunnel works at the speed of the belt under it.
    const under = kind === 'tunnel' ? at.get([b.pos[0], b.pos[1] - 1, b.pos[2]].join(',')) : undefined;
    const rpm = speedOf ? speedOf(wheel ?? under ?? b) : s.rpm;
    const rates = efficiencyRates(state, rpm, s, b, tunnels.get(b), station?.target);
    if (!rates.length) continue;
    if (station) {
      const movingPart = station.parts.some((p) => moving.has(p));
      const varying =
        station.transfers !== undefined &&
        speedOf &&
        station.parts.some((p) => {
          const v = speedOf(p);
          return v !== rpm && (v === undefined || rpm === undefined || Math.abs(v) !== Math.abs(rpm));
        });
      const pairSpeeds = speedOf && wheels.length === 2 ? wheels.map(speedOf) : undefined;
      const pairIssue =
        pairSpeeds &&
        (pairSpeeds.some((v) => v === undefined)
          ? '轮对转速未知'
          : pairSpeeds.some((v) => !v)
            ? '有粉碎轮停转'
            : Math.sign(pairSpeeds[0]!) === Math.sign(pairSpeeds[1]!)
              ? '两轮同向旋转'
              : Math.abs(pairSpeeds[0]!) !== Math.abs(pairSpeeds[1]!)
                ? '两轮速度不同，暂不估算'
                : undefined);
      const problem =
        station.problem ??
        pairIssue ??
        (movingPart ? '部分元件已组装' : varying ? '组内转速不一致或未知' : undefined);
      if (problem) {
        if (kind === 'saw') continue;
        rates.splice(0, rates.length, {
          kind: 'machine',
          text: '?',
          detail: problem,
          noun: '',
          link: 'single',
        });
      } else if (wheels.length === 2) {
        for (const r of rates) {
          r.link = 'sum';
          if (station.inferredPair)
            r.note = ['蓝图未存轮缝控制器，按平行轮对推断' + (!speedOf ? '，假定两轮反向旋转' : ''), r.note]
              .filter(Boolean)
              .join('；');
        }
      } else if (station.transfers !== undefined) {
        const rate = rates[0];
        if (rate.crafter) {
          const { hop, craft } = rate.crafter,
            hops = station.transfers * hop;
          rates[0] = {
            ...rate,
            perSecond: 20 / (1 + hops + craft),
            link: 'sum',
            phases: [
              { name: '启动', ticks: 1, kind: 'wait' },
              ...(hops
                ? [{ name: '传递 ' + station.transfers + ' 次', ticks: hops, kind: 'transfer' as const }]
                : []),
              { name: '合成', ticks: craft, kind: 'work' },
            ],
            note:
              station.parts.length +
              ' 格合成器 · 最长传递 ' +
              station.transfers +
              ' 段 · 一个出口，配方用不满网格时可能更快',
          };
        }
      }
    }
    for (const r of rates)
      if (r.recipe && (kind === 'mixer' || station?.target === 'basin') && !r.recipe.warning)
        r.recipe.warning = heatWarning(bp, b, r.recipe.entry.heat, (pos) => at.get(pos.join(',')));
    // Stopped by redstone: no mark, the card says why. Switching the signal back brings it in again.
    if (o.locked(bp, b)) {
      stopped.push(b);
      continue;
    }
    filter.counts.set(kind, (filter.counts.get(kind) ?? 0) + 1);
    const work = workBelow.has(kind) ? station?.parts[1] : undefined;
    const network =
      routes.byBlock.get(b) ?? (wheel && routes.byBlock.get(wheel)) ?? (work && routes.byBlock.get(work));
    // A part on an item route and a pipe network (spout, drain) shows while either is shown.
    const pipeNets = [...(pipes.attached.get(b) ?? [pipes.byBlock.get(b)])],
      pipe = pipeNets.find((i) => i !== undefined && o.visibleNetwork('fluid', i + 1)) ?? pipeNets[0];
    if (network === undefined && pipe === undefined) filter.unlinked++;
    if (
      network === undefined && pipe === undefined
        ? !filter.showUnlinked
        : !(network !== undefined && o.visibleNetwork('transport', network + 1)) &&
          !(pipe !== undefined && o.visibleNetwork('fluid', pipe + 1))
    )
      continue;
    if (filter.hiddenKinds.has(kind)) continue;
    // Packages do not stack: on a line of packages only, each stack is one package.
    const parcels = routes.cargo.blocks.get(b) === PACKAGES,
      from = entries.length;
    for (const rate of rates) {
      if (rate.down) {
        // Same fan directions as the item routes; with an assumed speed only the size is replaced.
        const total = chutes.air.get(b) ?? 0,
          n = chuteLength(b, chutes.lower, chutes.inputs);
        if (!Number.isFinite(total)) {
          entries.push({
            block: b,
            name: state.name,
            rate: {
              ...rate,
              perSecond: undefined,
              noun: '',
              text: '?',
              detail: '受鼓风机影响，但鼓风机的转向未知：接上动力源或放置模拟动力后可算',
            },
          });
          continue;
        }
        const motion = chuteItemMotion(total);
        entries.push({
          block: b,
          name: state.name,
          rate: {
            ...rate,
            perSecond: chuteLineRate(total, n),
            full: chuteFull,
            wind: total ? (motion > 0 ? 1 : -1) : undefined,
            suffix: total ? (motion > 0 ? '向上' : '向下') : undefined,
            detail:
              (total
                ? '受鼓风机影响，物品 ' +
                  formatNumber(Math.abs(motion) * 20) +
                  ' 格/秒＝风 ' +
                  formatNumber(Math.abs(total) / 64) +
                  (motion < 0 ? ' ＋ 重力 4' : '')
                : '只靠重力，物品 4 格/秒') +
              ' · ' +
              n +
              ' 节溜槽逐刻模拟：前一堆离开后后一堆才能进入，所以慢于物品速度。256 RPM 往下吹约 5 堆/秒，往上送和只靠重力都约 2.5 堆/秒（已进游戏核对）',
          },
        });
        continue;
      }
      if (rate.bar && rate.text === '气流') {
        // The fan's bar is its current: reach from speed, cut by blocks, with the media it passes.
        const air = currents.get(b)?.air;
        // A fan blowing straight into a chute drives the chute (shown on the chute's own bar) and processes nothing: leave it out.
        if (air?.blocker && air.length < 0.5 && isChute(at2(air.blocker)?.name ?? '')) {
          continue;
        }
        if (air) {
          const processes = [
            ...new Set(air.segments.map((x) => x.process).filter((p): p is FanProcess => !!p)),
          ];
          const length = Math.round(air.length * 10) / 10;
          const wanted = rate.recipe && fanTypes[rate.recipe.entry.type];
          const covered = sites.get(b) ?? [];
          entries.push({
            block: b,
            name: state.name,
            rate: {
              ...rate,
              text:
                (processes.length ? processes.map((p) => FAN_PROCESS_LABEL[p]).join('＋') : '无介质') +
                ' ' +
                formatNumber(length) +
                ' 格',
              sites: wanted ? covered.filter((site) => site.medium === wanted) : covered,
              airflow: {
                length: air.length,
                nominal: air.nominal,
                processes: processes.map((p) => FAN_PROCESS_LABEL[p]),
                media: processes,
                assumedPush: !speedOf && !o.transportSpeeds.get(b),
                blocked: !!air.blocker,
                estimated: air.estimated,
                color:
                  processes.length === 1
                    ? '#' + FAN_PROCESS_COLOR[processes[0]].toString(16).padStart(6, '0')
                    : undefined,
              },
              recipe: rate.recipe && {
                ...rate.recipe,
                warning: fanMediumWarning(rate.recipe.entry.type, processes),
              },
            },
          });
          continue;
        }
      }
      entries.push({ block: b, name: state.name, rate });
    }
    // A dimmed machine remains clickable, even when its label is on another page.
    if (entries.length > from) for (const part of parts ?? [b]) o.targets.add(bp, part);
    for (let i = from; i < entries.length; i++) {
      const entry = entries[i];
      if (!['spout', 'drain', 'chute', 'funnel'].includes(kind))
        entry.rpm = rpm === undefined ? undefined : Math.abs(rpm);
      entry.parts = parts ?? [b];
      entry.operation = station?.operation;
    }
    if (parcels)
      for (const e of entries.slice(from))
        if (e.rate.kind === 'logistics' && e.rate.noun === '堆')
          e.rate = {
            ...e.rate,
            noun: '包裹',
            perStack: undefined,
            note: [
              '这里只走包裹，包裹不能堆叠，一堆就是一个包裹；间隔沿用物品的数值，包裹没有单独实测',
              e.rate.note,
            ]
              .filter(Boolean)
              .join('；'),
          };
  }
  const groups = groupRates(entries, s.unit);
  o.efficiencyInfo.clear();
  for (const b of stopped)
    o.efficiencyInfo.set(b, [
      {
        rate: {
          kind: 'logistics',
          noun: '',
          text: '0 · 被红石信号停用',
          detail: '解除信号后恢复',
          link: 'single',
        },
        count: 1,
        link: 'single',
        text: '0',
      },
    ]);
  let machines = 0,
    logistics = 0;
  for (const original of groups) {
    if (original.kind === 'machine') machines += original.entries.length;
    else logistics++;
    const heads = original.entries.map((e) => e.block);
    const splittable = original.link === 'sum' && heads.length > 1;
    const open = splittable && heads.some((b) => o.splitStations.has(b));
    const split = splittable
      ? {
          open,
          count: heads.length,
          total: original.total,
          toggle: () => {
            for (const head of heads)
              if (open) o.splitStations.delete(head);
              else o.splitStations.add(head);
            o.refreshEfficiency();
          },
        }
      : undefined;
    const drawn = open
      ? original.entries.map((e) => ({
          ...original,
          entries: [e],
          rate: e.rate,
          text: rateText(e.rate, s.unit),
          total: e.rate.perSecond,
        }))
      : [original];
    for (const group of drawn) {
      const groupMembers = [...new Set(group.entries.flatMap((e) => e.parts ?? [e.block]))];
      const sources = group.entries.map((e) => e.block);
      for (const e of group.entries)
        for (const part of e.parts ?? [e.block]) {
          const list = o.efficiencyInfo.get(part) ?? [];
          const simulated =
            o.result && o.data?.byBlock.get(o.result.source.block) === o.data?.byBlock.get(e.block);
          const basis =
            e.rpm === undefined
              ? undefined
              : '本次按' +
                (!speedOf ? '固定' : simulated ? '模拟' : '动力网推算') +
                '转速 ' +
                formatNumber(e.rpm) +
                ' RPM 估算';
          list.push({
            basis,
            rate: e.rate,
            count: group.entries.length,
            link: group.link,
            text: group.text,
            total: group.total,
            members: groupMembers,
            heads: sources,
            source: e.block,
            split,
          });
          o.efficiencyInfo.set(part, list);
        }
      const anchors = group.entries.flatMap((e) =>
        e.parts?.includes(e.block) ? [e.block] : (e.parts ?? [e.block])
      );
      if (!anchors.length) continue;
      const center = new Vector3();
      for (const block of anchors) center.add(new Vector3(...block.pos));
      center.divideScalar(anchors.length);
      const distance = (b: Block) =>
        (b.pos[0] - center.x) ** 2 + (b.pos[1] - center.y) ** 2 + (b.pos[2] - center.z) ** 2;
      const mark = anchors.reduce((a, b) => (distance(a) <= distance(b) ? a : b));
      const markBlock = wheelsOf(mark).find(shown) ?? mark;
      const picked = !!selected && groupMembers.includes(selected);
      addCallout(o, group, markBlock, groupMembers, picked);
    }
  }
  o.efficiencyCounts = { machines, logistics };
  // The viewer resolves the actual page after camera projection. Without a viewport,
  // use the explicit selection or all available callouts.
  if (deferPage && o.callouts.length) return;
  const picked =
    selected &&
    (o.focusGroup.length
      ? o.focusGroup
      : o.efficiencyInfo.has(selected)
        ? [selected, ...o.efficiencyGroup(selected)]
        : undefined);
  return efficiencyHighlight(o, bp, slice, hidden, picked ? [{ members: picked.filter(shown) }] : o.callouts);
}

export function efficiencyHighlight(
  o: KineticOverlay,
  bp: Blueprint,
  slice: Slice,
  hidden: Set<Block>,
  page: readonly Pick<Callout, 'members'>[]
) {
  // An empty result still means dimming is enabled (e.g. every machine is locked).
  if (!o.options.highlight) return;
  const members = new Set(page.flatMap((item) => item.members));
  return o.options.invertHighlight ? o.outside(bp, members, slice, hidden) : members;
}

function addCallout(
  o: KineticOverlay,
  group: ReturnType<typeof groupRates>[number],
  anchor: Block,
  members: Block[],
  picked: boolean
) {
  const s = o.efficiency,
    first = group.entries[0],
    kind = efficiencyKindOf(first.name);
  const machine = efficiencyKinds.find((k) => k.key === kind)?.name ?? '设备';
  const name =
    kind === 'crusher'
      ? '粉碎轮组'
      : first.operation === '自动打包'
        ? '压机＋工作盆'
        : first.operation === '自动搅拌'
          ? '搅拌器＋工作盆'
          : machine;
  const push = (key: string, icon: () => HTMLCanvasElement) => {
    const peak = r.sites?.[0];
    const boost = peak && !peak.mixed && peak.fans.length > 1 ? ' · 最高 ×' + peak.fans.length : '';
    const title = name + boost + (r.role ? ' · ' + r.role : '') + (count > 1 ? ' ×' + count : '');
    const speed =
      first.rpm !== undefined
        ? formatNumber(Math.abs(first.rpm)) + ' RPM'
        : r.text === '?' && r.detail === '转速未知'
          ? '转速未知'
          : '';
    const value = r.airflow
      ? formatNumber(Math.round(r.airflow.length * 10) / 10) + ' 格'
      : (r.text ?? amountText(group.total!, r.noun, s.unit));
    o.callouts.push({
      key,
      title,
      value,
      speed,
      icon,
      members,
      anchor,
      selected: picked,
      color: rateColors[group.kind],
      priority: (group.kind === 'machine' ? 1000 : 0) + count,
    });
  };
  const r = group.rate,
    count = group.link === 'sum' ? group.entries.length : 1;
  const number = r.text ?? shortAmount(group.total!, s.unit);
  // An interval (one every 7.6 seconds) puts the unit in small type under the number.
  const interval = r.text === undefined && group.total! * timeUnits[s.unit].seconds < 1;
  if (!r.bar && (r.phases || group.kind === 'machine')) {
    const idle = r.perSecond === undefined;
    const unitName = interval ? timeUnits[s.unit].name : undefined;
    const center2 = idle
      ? (({ 停转: '停', 不工作: '✕' } as Record<string, string>)[r.text!] ?? r.text!)
      : interval
        ? number.slice(0, -unitName!.length)
        : number;
    const key =
      'ring:' +
      center2 +
      '|' +
      unitName +
      '|' +
      count +
      '|' +
      idle +
      '|' +
      picked +
      '|' +
      (r.phases?.map((p) => p.kind + p.ticks).join(',') ?? '');
    push(key, () => drawRing({ phases: r.phases, center: center2, unit: unitName, count, idle, picked }));
  } else {
    const stack = r.noun === '堆',
      parcel = r.noun === '包裹';
    const icons = r.airflow
      ? r.airflow.media.length
        ? r.airflow.media
        : ['air' as const]
      : r.wind
        ? ['air' as const]
        : undefined;
    const fill = r.airflow
      ? r.airflow.length / FAN_MAX_DISTANCE
      : r.perSecond === undefined
        ? r.text === '随带速'
          ? 1
          : undefined
        : r.full
          ? r.perSecond / r.full
          : 1;
    const color = r.airflow
      ? (r.airflow.color ?? (r.airflow.media.length ? '#ffd36b' : '#bfe8ff'))
      : rateColors[group.kind];
    const key = 'bar:' + '|' + fill + '|' + color + '|' + picked + '|' + icons + '|' + stack + '|' + parcel;
    push(key, () =>
      drawBar({ fill, color, picked, icons, stack: stack && !r.airflow, parcel: parcel && !r.airflow })
    );
  }
}
