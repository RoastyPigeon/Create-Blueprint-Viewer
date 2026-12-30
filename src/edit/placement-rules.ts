import { isAir, type State } from '../blueprint.ts';
import { directions, opposite, offset, axisOf, sides } from '../neighborhood.ts';
import { walkShape } from '../walk-physics.ts';
import { isItemBelt, isValveHandle, isFunnel, isBeltFunnel, beltFunnelItems } from '../block-families.ts';
import { processingSaw, tunnel } from '../containers.ts';
import type { Vec } from './region.ts';

const directional = new Set([
  'create:hand_crank',
  'create:redstone_link',
  'create:gantry_carriage',
  'create:nozzle',
]);
const elevated = new Set(['create:mechanical_mixer', 'create:mechanical_press']);
const tanks = new Set(['create:fluid_tank', 'create:creative_fluid_tank']);
const gear = /^create:(?:(?:brass|andesite)_encased_)?(large_)?cogwheel$/;
const ladder = /^create:(?:andesite|brass|copper)_ladder$/;
export const hangingLadder = (s: State) => ladder.test(s.name);
export function support(s: State) {
  const p = s.properties;
  if (tunnel(s.name) || s.name === 'create:steam_whistle_extension') return 'down';
  if (s.name === 'create:steam_whistle') return p.wall === 'true' ? p.facing : 'down';
  if (directional.has(s.name) || isValveHandle(s.name)) return opposite[p.facing];
  if (/^minecraft:[a-z_]+_hanging_sign$/.test(s.name) && !s.name.endsWith('_wall_hanging_sign')) return 'up';
  if (s.name === 'minecraft:lantern' || s.name === 'minecraft:soul_lantern')
    return p.hanging === 'true' ? 'up' : 'down';
  if (
    /^minecraft:(?:[a-z_]+_)?rail$/.test(s.name) ||
    (/^minecraft:[a-z_]+_sign$/.test(s.name) && !s.name.includes('wall_') && !s.name.includes('hanging_'))
  )
    return 'down';
  if (p.face && ['wall', 'ceiling', 'floor'].includes(p.face))
    return p.face === 'floor' ? 'down' : p.face === 'ceiling' ? 'up' : opposite[p.facing];
  if (
    hangingLadder(s) ||
    s.name === 'minecraft:ladder' ||
    /(_wall_sign|wall_torch|_wall_banner)$/.test(s.name)
  )
    return opposite[p.facing];
  if (
    /(:torch|:soul_torch|:redstone_torch|:redstone_wire|:repeater|:comparator|_pressure_plate)$/.test(s.name)
  )
    return 'down';
}

type Lookup = (pos: Vec) => State | undefined;
export type GroundSupport = (x: number, y: number, z: number) => boolean;
export function placementIssue(state: State, pos: Vec, at: Lookup, ground?: GroundSupport) {
  const {
    name,
    properties: { facing, axis },
  } = state;
  const above = () => at(offset(pos, directions.up));
  const below = () => at(offset(pos, directions.down));
  if (
    (name === 'create:basin' && elevated.has(above()?.name ?? '')) ||
    (elevated.has(name) && below()?.name === 'create:basin')
  )
    return '工作盆与搅拌器或冲压机之间需留一格';
  if (name === 'create:track' && (below()?.name === name || above()?.name === name))
    return '铁轨不能直接叠放在另一条铁轨上';
  if (name === 'create:chute' && above()?.name === name && above()?.properties.facing !== 'down')
    return '斜向溜槽的正下方不能接普通溜槽';
  if (gear.test(name) || name === 'create:water_wheel' || name === 'create:crushing_wheel') {
    for (const d of sides) {
      const adjacent = at(offset(pos, directions[d]));
      if (!adjacent) continue;
      const other = adjacent.properties,
        along = axisOf(d);
      if (
        name === 'create:water_wheel' &&
        adjacent.name === name &&
        facing &&
        other.facing &&
        (axisOf(facing) !== along || axisOf(other.facing) !== along)
      )
        return '相邻水车只能沿同一根轴排列';
      if (!axis) continue;
      if (
        name === 'create:crushing_wheel' &&
        adjacent.name === name &&
        (axis !== along || axis !== other.axis)
      )
        return '粉碎轮轮面之间需要留一格';
      if (
        gear.test(name) &&
        gear.test(adjacent.name) &&
        axis !== along &&
        other.axis &&
        other.axis !== along &&
        (name.includes('large_') || adjacent.name.includes('large_'))
      )
        return '齿轮轮面重叠，大小齿轮可斜向相接';
    }
  }
  if (isFunnel(state.name) && directions[facing]) {
    const back = at(offset(pos, directions[opposite[facing]]));
    if (back && isFunnel(back.name)) return '漏斗背面不能贴着另一个漏斗';
  }
  const d = support(state);
  if (!d || !directions[d]) return;
  const base = at(offset(pos, directions[d]));
  if (
    name === 'create:gantry_carriage' &&
    (base?.name !== 'create:gantry_shaft' || axisOf(base.properties.facing) === axisOf(facing))
  )
    return '龙门滑块需要贴在龙门传动杆侧面';
  if (
    name === 'create:nozzle' &&
    (!base || base.name !== 'create:encased_fan' || base.properties.facing !== facing)
  )
    return '喷嘴需要安装在鼓风机的风口';
  if ((name === 'create:steam_engine' || name === 'create:steam_whistle') && !tanks.has(base?.name ?? ''))
    return '蒸汽引擎或汽笛需要贴在流体储罐上';
  if (
    name === 'create:steam_whistle_extension' &&
    !(base?.name === 'create:steam_whistle' || (base?.name === name && base.properties.shape !== 'single'))
  )
    return '汽笛延长段下方需要汽笛';
  if (ladder.test(name) && above()?.name === name && above()?.properties.facing === facing) return;
  if (tunnel(state.name)) {
    if (!base || base.name !== 'create:belt' || base.properties.slope !== 'horizontal')
      return '隧道下方需要水平传送带';
    return;
  }
  // The grid is a top surface only. It cannot act as a machine, a wall or
  // the underside of a ceiling, and it never replaces an actual block.
  if ((!base || isAir(base)) && d === 'down' && ground?.(pos[0], pos[1] - 1, pos[2])) return;
  if (!base || isAir(base) || !walkShape(base).length) return '缺少支撑方块';
  if (
    base.name.endsWith('_slab') &&
    base.properties.type !== 'double' &&
    ((d === 'down' && base.properties.type === 'bottom') || (d === 'up' && base.properties.type === 'top'))
  )
    return '半砖的这一面无法支撑该方块';
}
export function alignTunnel(state: State, below?: State): State {
  if (!tunnel(state.name) || below?.name !== 'create:belt' || !directions[below.properties.facing])
    return state;
  const axis = axisOf(below.properties.facing);
  if (state.properties.axis === axis) return state;
  return { ...state, properties: { ...state.properties, axis } };
}

const beltForms = new Map(Object.entries(beltFunnelItems).map(([belt, item]) => [item, belt]));
const platforms = new Set(['create:depot', 'create:weighted_ejector', 'create:item_drain']);
// FunnelItem and BeltFunnelBlock.updateShape use the same conversion for
// placement and later changes to the support. Performance is independent of inventory size.
export function onTransport(state: State, below?: State): State {
  if (!isFunnel(state.name)) return alignTunnel(state, below);
  const { facing, shape, extracting, ...rest } = state.properties;
  if (!directions[facing] || directions[facing][1]) return state;
  const belt = below?.name === 'create:belt';
  const supported = below && (belt ? isItemBelt(below) : platforms.has(below.name) || processingSaw(below));
  const form = isBeltFunnel(state.name);
  if (!supported)
    return !form
      ? state
      : {
          name: beltFunnelItems[state.name],
          properties: { ...rest, facing, extracting: String(shape === 'pushing') },
        };
  const along = belt && axisOf(below.properties.facing) === axisOf(facing);
  const next = along
    ? shape === 'extended'
      ? 'extended'
      : 'retracted'
    : (form ? shape === 'pushing' : extracting === 'true')
      ? 'pushing'
      : 'pulling';
  if (form && shape === next) return state;
  return {
    name: form ? state.name : beltForms.get(state.name)!,
    properties: { ...rest, facing, shape: next },
  };
}
