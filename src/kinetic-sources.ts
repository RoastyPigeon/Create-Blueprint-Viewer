import {isSail,isValveHandle} from './block-families.ts';
import type {Block,Blueprint} from './blueprint.ts';
import {plain} from './nbt.ts';
import {directions} from './neighborhood.ts';
import type {KineticGroup,KineticNode} from './kinetic-networks.ts';

// Rotation sources found in a blueprint, with the speed their saved data gives under default config.
// Create 6.0.8 / 6.0.10: CreativeMotorBlockEntity, WaterWheelBlockEntity (+Large), WindmillBearingBlockEntity,
// PoweredShaftBlockEntity (steam engine), HandCrankBlockEntity; Create Connected KineticBatteryBlockEntity.
export interface PowerSource {
  node:KineticNode;
  /** Signed Create speed of the source block; undefined when it depends on use (hand crank, battery). */
  speed?:number;
  note:string;
}
const SAILS_PER_RPM=8; // CKinetics.windmillSailsPerRPM default
export const isSailBlock=(name:string)=>isSail(name)||/^minecraft:[a-z_]+_wool$/.test(name);
const positive=(facing:string)=>!!directions[facing]?.some(v=>v>0);

/** `sails(anchor)`: sail-type blocks in the structure a windmill bearing would assemble. */
export function sourceOf(bp:Blueprint,node:KineticNode,sails:(anchor:Block)=>number):PowerSource|undefined{
  const block=node.block,s=bp.palette[block.state],n=(plain(block.nbt)??{}) as Record<string,any>,facing=s.properties.facing;
  const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:undefined;
  // ValveHandleBlock extends HandCrankBlock: turns only while used, up to its set angle.
  if(isValveHandle(s.name))return {node,note:'阀门手轮 · 只在转动时转，转到设定角度就停'};
  switch(s.name){
    case 'create:creative_motor':{
      // getGeneratedSpeed = convertToDirection(setting, FACING); the setting starts at 16.
      const v=num(n.ScrollValue)??16;
      return {node,speed:positive(facing)?v:-v,note:`创造马达 · 设定 ${v} RPM`};
    }
    case 'create:water_wheel':case 'create:large_water_wheel':{
      const flow=num(n.FlowScore),size=s.name==='create:large_water_wheel'?2:1;
      if(flow===undefined)return {node,note:'水车 · 没有保存水流记录'};
      const speed=Math.max(-1,Math.min(1,flow))*8/size;
      return {node,speed,note:speed?`水车 · ${Math.abs(speed)} RPM（按保存的水流方向）`:'水车 · 保存时没有水流，不转'};
    }
    case 'create:windmill_bearing':{
      const count=sails(block);
      if(!count)return {node,speed:0,note:'风车轴承 · 前方没有帆，无法运转'};
      // RotationDirection option: index 0 = clockwise -> +1.
      const dir=(num(n.ScrollValue)??0)===0?1:-1,rpm=Math.max(1,Math.min(16,Math.floor(count/SAILS_PER_RPM)));
      return {node,speed:rpm*dir,note:`风车轴承 · ${count} 块帆 → ${rpm} RPM（按组装运转计算）`};
    }
    case 'create:powered_shaft':{
      if(n.EnginePos===undefined)return {node,speed:0,note:'蒸汽引擎取力轴 · 没有连着引擎'};
      const eff=num(n.EnginePower)??0,dir=num(n.Direction)??1;
      const level=1+(eff>=1?3:Math.min(2,Math.floor(eff*4)));
      return {node,speed:dir*16*level,note:`蒸汽引擎 · ${16*level} RPM（按保存的引擎效率 ${Math.round(eff*100)}%）`};
    }
    case 'create:hand_crank':return {node,note:'手摇曲柄 · 只在摇动时转'};
    case 'create_connected:kinetic_battery':return {node,note:'动能电池 · 转速取决于电量'};
  }
}

export interface NetworkPower {sources:PowerSource[];known:PowerSource[]}
export function networkPower(bp:Blueprint,group:KineticGroup,sails:(anchor:Block)=>number):NetworkPower{
  const sources=group.nodes.map(n=>sourceOf(bp,n,sails)).filter((s):s is PowerSource=>!!s);
  return {sources,known:sources.filter(s=>s.speed!==undefined&&s.speed!==0)};
}
