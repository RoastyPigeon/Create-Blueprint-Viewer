import {isPostbox,isToolbox,isTank,isVault} from './block-families.ts';
import type {Block,State} from './blueprint.ts';
import {plain} from './nbt.ts';

// [块] 能装东西的方块
// 负责: 回答一个方块能不能存取物品或流体，附属方块按保存的数据认
// 接入: 物品 `inventory`、`savesItems`，流体 `isFluidContainer`、`savesTank`，都算 `hasStock`
// 别用于: 动态结构能带走哪些储物、比较器读哪些方块（游戏里是另外的名单）
// 依据: 对照 1.21.1-6.0.10 源码，未进游戏测
// 关键词: 容器 储物 缓存 保险库 料仓 储罐 箱子
export const packager=(id:string)=>id==='create:packager'||id==='create:repackager';
export const crusher='create:crushing_wheel_controller';
export const platformInputs=new Set(['create:depot','create:track_station','create:weighted_ejector','create:basin','create:millstone', 'create:item_drain']);
export const psi='create:portable_storage_interface',drain='create:item_drain';
export const tunnel=(id:string)=>id==='create:andesite_tunnel'||id==='create:brass_tunnel';
export const shipping=(id:string)=>id==='create:package_frogport'||isPostbox(id);
export const processingSaw=(s:State)=>s.name==='create:mechanical_saw'&&s.properties.facing==='up';
export const processInventory=new Set(['create:millstone','create:mechanical_crafter']);
export const vanillaContainer=(s:State)=>/^minecraft:(?:chest|trapped_chest|barrel|hopper|dispenser|dropper|crafter|furnace|smoker|blast_furnace|brewing_stand|(?:\w+_)?shulker_box)$/.test(s.name);
// Confirmed unsided storage receivers for vanilla automation in the supported loaders.
// Create blocks whose item handler takes input on every face and can be emptied again:
// DeployerBlockEntity.getCapability ignores the side (hand + overflow); the creative crate is bottomless.
const handlerOnAllSides=new Set(['create:deployer','create:creative_crate']);
export const storageReceiver=(s:State)=>s.name===addonStorage||vanillaContainer(s)||isVault(s.name)||handlerOnAllSides.has(s.name);
// Stands for an add-on block whose saved data holds an item inventory.
export const addonStorage='viewer:addon_storage';
// Create Connected: hands through the inventory it is attached to.
export const accessPort='create_connected:inventory_access_port';
// Other blocks of the supported game versions with an item handler of their own.
const otherHandlers=new Set(['create:track_station','create:stock_ticker','minecraft:composter','minecraft:jukebox','minecraft:chiseled_bookshelf','minecraft:decorated_pot']);
export const inventory=(s:State)=>storageReceiver(s)||otherHandlers.has(s.name)||s.name===accessPort
  ||s.name===crusher||tunnel(s.name)||packager(s.name)||shipping(s.name)||s.name===psi||s.name===drain||processingSaw(s)||processInventory.has(s.name)||isToolbox(s.name)
  ||['create:item_vault','create:depot','create:basin','create:weighted_ejector'].includes(s.name);
/** Vanilla-style containers save Items, Create-style handlers save Inventory:{Size,Items}. */
export function savesItems(b:Block){
  const saved=plain(b.nbt) as {Items?:unknown;Inventory?:{Items?:unknown}}|undefined;
  return Array.isArray(saved?.Items)||Array.isArray(saved?.Inventory?.Items);
}
/** VanillaFluidTargets: pipes fill from and into these without a tank. */
const vanillaTargets=/^minecraft:(?:\w*cauldron|beehive|bee_nest)$/;
/** Known fluid containers and fluid-handling machines a straight pipe part can open into. */
const containers=new Set(['create:basin','create:item_drain','create:spout','create:hose_pulley','create:portable_fluid_interface']);

export const isFluidContainer=(s:State)=>isTank(s.name)||containers.has(s.name)||vanillaTargets.test(s.name);
/** Add-on tanks and machines save their tank. */
export const savesTank=(b:Block)=>{const n=b.nbt?.type===10?b.nbt.value as Record<string,unknown>:undefined;return !!n&&('TankContent' in n||'Tanks' in n||'InputTanks' in n);};

/** Has an item or fluid handler: what a threshold switch or a smart observer can look into. */
export function stockKind(s:State,b:Block) {
  const items = inventory(s) || savesItems(b);
  const fluid = isTank(s.name) || containers.has(s.name) || savesTank(b);
  if (items && fluid) return 'mixed';
  if (items) return 'items';
  if (fluid) return 'fluid';
}
export const hasStock=(s:State,b:Block)=>stockKind(s,b)!==undefined;
