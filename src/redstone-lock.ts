import {isLockablePassage} from './block-families.ts';
import type {Block,State} from './blueprint.ts';
import {plain} from './nbt.ts';

// Parts that stop working while powered (Create 6.0.8 / 6.0.10, vanilla hopper). `powered` holds the parts whose input a
// redstone simulation changed; everything else keeps what the blueprint saved, so switching a source back restores it.
/** Saved as NBT Powered: ArmBlockEntity, DeployerBlockEntity, EjectorBlockEntity, PortableStorageInterfaceBlockEntity. */
const savedInNbt=new Set(['create:mechanical_arm','create:deployer','create:weighted_ejector','create:portable_storage_interface','create:portable_fluid_interface']);
/** FunnelBlockEntity.Mode.PAUSED and SmartChuteBlockEntity.canActivate. */
const savedInState=isLockablePassage;
// [块] 红石停用
// 负责: 判断部件是否被红石停住，含模拟输入
// 接入: `savedInNbt` 或 `isLockablePassage` 加一项
// 依赖: 方块家族
// 关键词: 红石 锁定 停用 充能
export function redstoneLocked(b:Block,s:State,powered?:ReadonlyMap<Block,boolean>){
  const hopper=s.name==='minecraft:hopper',nbt=savedInNbt.has(s.name);
  if(!hopper&&!nbt&&!savedInState(s.name))return false;
  const simulated=powered?.get(b);
  if(simulated!==undefined)return simulated;
  return hopper?s.properties.enabled==='false':nbt?!!plain(b.nbt)?.Powered:s.properties.powered==='true';
}
