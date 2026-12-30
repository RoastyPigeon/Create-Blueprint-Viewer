import type {Blueprint} from './blueprint.ts';
import {plain} from './nbt.ts';
import type {KineticGroup,KineticNode} from './kinetic-networks.ts';
import type {PowerSource} from './kinetic-sources.ts';
import {propagate,type SpeedResult} from './kinetic-speeds.ts';
import {referenceImpact} from './kinetic-targets.ts';

// Default stress capacities in SU per RPM (AllBlocks CStress.setCapacity, Create 6.0.8 / 6.0.10).
// KineticNetwork: capacity = Σ capacity × |generated speed|, stress = Σ impact × |speed|;
// the network is overstressed when stress exceeds capacity. Server configs can change all values.
const CAPACITY:Record<string,number>={
  'create:creative_motor':16384,'create:water_wheel':32,'create:large_water_wheel':128,
  'create:windmill_bearing':512,'create:hand_crank':8,
};
const STEAM_ENGINE=1024;

export interface NetworkStress {
  /** SU the known sources provide at their speeds; undefined when no source capacity is known. */
  capacity?:number;
  /** SU the network's machines use at their simulated speeds. */
  stress:number;
  /** Sources whose capacity depends on use (hand crank, battery) and are left out. */
  uncounted:number;
  overstressed:boolean;
  consumers:number;
}

/** Capacity one source adds, in SU, or undefined when it depends on how the source is used. */
export function sourceCapacity(bp:Blueprint,source:PowerSource):number|undefined{
  const name=bp.palette[source.node.block.state].name;
  if(source.speed===undefined)return;
  if(name==='create:powered_shaft'){
    // PoweredShaftBlockEntity: (efficiency × 1024) ÷ level per RPM, at 16 × level RPM.
    const n=plain(source.node.block.nbt)??{},eff=typeof n.EnginePower==='number'?n.EnginePower:0;
    return eff*STEAM_ENGINE*16;
  }
  const perRpm=CAPACITY[name];
  return perRpm===undefined?undefined:perRpm*Math.abs(source.speed);
}

/** Stress of one network from a speed result. `sources` are the network's real sources; a virtual motor has none. */
export function networkStress(bp:Blueprint,group:KineticGroup,result:SpeedResult,sources:readonly PowerSource[]):NetworkStress{
  let stress=0,consumers=0;
  for(const node of group.nodes){
    const name=bp.palette[node.block.state].name,impact=referenceImpact(name),speed=result.speeds.get(node);
    if(!impact||speed===undefined||speed===0)continue;
    // BeltBlockEntity: only the controller segment applies stress (belts have no impact by default anyway).
    stress+=impact*Math.abs(speed);consumers++;
  }
  let capacity:number|undefined,uncounted=0;
  for(const s of sources){
    const c=sourceCapacity(bp,s);
    if(c===undefined){if(s.speed!==0)uncounted++;continue;}
    capacity=(capacity??0)+c;
  }
  return {capacity,stress,uncounted,consumers,overstressed:capacity!==undefined&&!uncounted&&stress>capacity};
}

export const formatSU=(value:number)=>Math.round(value).toLocaleString('zh-CN')+' SU';
export function stressLabel(s:NetworkStress){
  if(s.capacity===undefined)return '应力消耗 '+formatSU(s.stress)+(s.uncounted?'（动力源容量取决于使用情况）':'');
  const percent=s.capacity>0?Math.round(s.stress/s.capacity*100):Infinity;
  return `应力 ${formatSU(s.stress)} / ${formatSU(s.capacity)}（${Number.isFinite(percent)?percent+'%':'无容量'}）`
    +(s.overstressed?' · 过载，整个动力网会停转':'')+(s.uncounted?' · 另有 '+s.uncounted+' 个动力源容量未计入':'');
}

/** A fixed output can contribute a constant load. Never extrapolate that load from 1 RPM. */
export interface StressNeed {perRpm?:number;at256:number;consumers:number;uniform:boolean;conflicts:number}
export function stressNeed(bp:Blueprint,group:KineticGroup,reference:KineticNode):StressNeed{
  const result=propagate(bp,[{node:reference,speed:256}]);
  const s=networkStress(bp,group,result,[]);
  const uniform=[...result.speeds.values()].every(v=>v===0||Math.abs(Math.abs(v)-256)<1e-9);
  const unit=propagate(bp,[{node:reference,speed:1}]);
  const conflicts=Math.max(result.conflicts.length,unit.conflicts.length);
  const scales=!conflicts && !result.unverified.size && !unit.unverified.size &&
    result.speeds.size===unit.speeds.size && [...result.speeds].every(([n,v])=>Math.abs(v-256*(unit.speeds.get(n)??NaN))<1e-7);
  return {perRpm:scales?s.stress/256:undefined,at256:s.stress,consumers:s.consumers,uniform:scales&&uniform,conflicts};
}
export function needSummary(n:StressNeed){
  if(n.conflicts)return '存在转速冲突，不能按固定比例估算';
  if(n.perRpm===undefined)return '以此部件 256 RPM 试算约 '+formatSU(n.at256)+'（请按实际转速模拟，不能按比例换算）';
  return '应力需求 '+n.perRpm.toLocaleString('zh-CN',{maximumFractionDigits:4})+' SU/RPM'+(n.uniform?'（全网同速）':'（以此部件转速计，网内有变速）');
}
export function stressNeedLabel(n:StressNeed){
  if(!n.consumers&&!n.conflicts)return '没有动力源 · 网内没有消耗应力的机器';
  return '没有动力源 · '+needSummary(n)+'\n'+n.consumers+' 台机器'+
    (n.perRpm===undefined?'':'，以此部件 256 RPM 试算需要 '+formatSU(n.at256))+'，按默认配置计算'+
    (n.conflicts?'，另有 '+n.conflicts+' 处转速冲突':'');
}
