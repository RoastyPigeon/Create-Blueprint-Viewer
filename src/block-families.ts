// [块] 方块家族
// 负责: 回答“这个 ID 是不是漏斗、传送带漏斗、邮箱、工具箱、阀门手轮、风帆、包裹、保险库、储罐”
// 接入: 漏斗在 `funnelTable` 加一行，其余改对应的判断
// 别用于: 只认其中一种材质的外观规则（机壳贴图、齿轮转向各有自己的范围）
// 依据: 对照 1.20.1 与 1.21.1 本机全部模组的方块 ID，与合并前各处写法结果相同
// 关键词: 漏斗 邮箱 工具箱 手轮 风帆 智能溜槽 过滤 包裹 保险库 料仓 储罐
import type {State} from './blueprint.ts';

// Vertical and sideways belts transmit rotation but have no item lane.
export const isItemBelt=(s:State)=>s.name==='create:belt'&&!['vertical','sideways'].includes(s.properties.slope);
export const carriesTransportedItems=(s?:State)=>!!s&&(isItemBelt(s)||s.name==='create:depot'||s.name==='create:weighted_ejector');

const funnelTable=[
  {plain:'create:andesite_funnel',belt:'create:andesite_belt_funnel',filter:false},
  {plain:'create:brass_funnel',belt:'create:brass_belt_funnel',filter:true},
];
const plainFunnels=new Set(funnelTable.map(f=>f.plain)),beltFunnels=new Set(funnelTable.map(f=>f.belt));
const filterFunnels=new Set(funnelTable.filter(f=>f.filter).flatMap(f=>[f.plain,f.belt]));
export const funnelIds:readonly string[]=[...plainFunnels,...beltFunnels];
/** The funnel item a belt funnel is placed from. */
export const beltFunnelItems:Readonly<Record<string,string>>=Object.fromEntries(funnelTable.map(f=>[f.belt,f.plain]));
export const isPlainFunnel=(id:string)=>plainFunnels.has(id);
export const isBeltFunnel=(id:string)=>beltFunnels.has(id);
export const isFunnel=(id:string)=>isPlainFunnel(id)||isBeltFunnel(id);
/** Funnels without a filter slot; their saved filter data is dormant. */
export const isUnfilteredFunnel=(id:string)=>isFunnel(id)&&!filterFunnels.has(id);
/** Passages with an item filter and a set amount. */
export const isFilteredPassage=(id:string)=>filterFunnels.has(id)||id==='create:smart_chute';
/** Passages that save in their state that redstone stops them. */
export const isLockablePassage=(id:string)=>isFunnel(id)||id==='create:smart_chute';
export const isPostbox=(id:string)=>/^create:[a-z_]+_postbox$/.test(id);
export const isToolbox=(id:string)=>/^create:[a-z_]+_toolbox$/.test(id);
export const isValveHandle=(id:string)=>/^create:[a-z_]*valve_handle$/.test(id);
export const isSail=(id:string)=>/^create:(?:sail_frame|[a-z_]+_sail)$/.test(id);
export const isVault=(id:string)=>id==='create:item_vault'||id==='create_connected:item_silo';
/** Chests, barrels, shulker boxes, vaults and toolboxes: where goods are kept rather than worked on. */
export const isStorageBlock=(id:string)=>isVault(id)||/^minecraft:(?:chest|trapped_chest|barrel|(?:\w+_)?shulker_box)$/.test(id)||isToolbox(id);
/**
 * MountedStorageManager.isExposed: what a portable storage interface reaches on a moving structure. Dispensers and
 * droppers are mounted too but tagged internal (mounted_item_storage_type/internal), so they stay out. Add-on blocks
 * whose handler is a plain ItemStackHandler also join in game (fallback); a blueprint cannot tell which those are.
 */
export const isSharedOnContraption=(id:string)=>isStorageBlock(id)||id==='create:depot'||id==='create:creative_crate';
export const isTank=(id:string)=>/^(?:create:(?:creative_)?fluid_tank|create_connected:(?:creative_)?fluid_vessel)$/.test(id);
