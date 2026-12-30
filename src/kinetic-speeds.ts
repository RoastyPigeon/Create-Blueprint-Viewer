import type {Block,Blueprint,State} from './blueprint.ts';
import {plain,type Tag} from './nbt.ts';
import {axisOf,directions,opposite,sides} from './neighborhood.ts';
import type {KineticGroup,KineticNode} from './kinetic-networks.ts';

// Hypothetical speed check. Values follow Create's signed block speed:
// a positive value turns counter-clockwise when viewed from the positive end of the rotation axis.
// Rules follow RotationPropagator and the listed block entities in Create 6.0.8 (1a1a9a2) and 6.0.10 (ac0c444).
export const MAX_SPEED=256; // CKinetics.maxRotationSpeed default
export const SPEED_PRESETS=[32,64,128,256] as const;

type Pos=Block['pos'];
export type Axis='x'|'y'|'z';
export interface SpeedConflict {a:KineticNode;b:KineticNode;expected:number;actual:number;reverse:boolean}
export interface SpeedResult {
  source:KineticNode;
  rpm:number;
  speeds:Map<KineticNode,number>;
  /** Neighbour that delivered the speed, like Create's KineticBlockEntity.source. */
  from:Map<KineticNode,KineticNode>;
  conflicts:SpeedConflict[];
  overspeed:KineticNode[];
  /** Parts whose ratio is not modelled; speed passes through unchanged and is marked. */
  unverified:Set<KineticNode>;
  /** Links that could not be resolved (missing saved values); the far side stays unreached. */
  blocked:{node:KineticNode;reason:string}[];
}

const step=(face:string)=>directions[face].find(v=>v!==0)!;
const faceOf=(d:Pos)=>Object.keys(directions).find(f=>directions[f].every((v,i)=>v===d[i]));
const nearest=(d:Pos)=>{
  let best=0;for(let i=1;i<3;i++)if(Math.abs(d[i])>Math.abs(d[best]))best=i;
  return faceOf(d.map((v,i)=>i===best?Math.sign(v):0) as Pos)!;
};
const axisIndex={x:0,y:1,z:2};
const tags=(b:Block)=>b.nbt?.value as Record<string,Tag>|undefined;
const savedNumber=(b:Block,key:string)=>{const v=plain(tags(b)?.[key]);return typeof v==='number'&&Number.isFinite(v)?v:undefined;};

// Parts whose speed rule is not modelled yet. They keep the incoming speed and are marked.
const UNVERIFIED=new Set(['create_connected:encased_chain_cogwheel']);

/** ChainGearshiftBlockEntity.getModifierForSignal */
export function chainModifier(state:State,block:Block,simulated?:number):number|undefined{
  if(state.name!=='create:adjustable_chain_gearshift')return 1;
  const signal=simulated??savedNumber(block,'Signal');
  if(signal===undefined)return state.properties.powered==='true'?undefined:1;
  return signal===0?1:1+(signal+1)/16;
}

/** SequencedGearshiftBlockEntity.getModifier: idle passes nothing; turn instructions pass ×2/×1/×−1/×−2. */
export function sequencerModifier(block:Block,simulated?:number){
  const n=plain(block.nbt) as {InstructionIndex?:number;Instructions?:{Type?:string;Modifier?:string}[]}|undefined;
  const index=simulated??n?.InstructionIndex;
  if(typeof index!=='number'||index<0)return 0;
  const list=Array.isArray(n?.Instructions)&&n.Instructions.length?n.Instructions:[{Type:'TURN_ANGLE',Modifier:'FORWARD'},{Type:'END'}];
  const ins=list[index];if(!ins)return 0;
  const type=String(ins.Type??'').toUpperCase();
  if(type!=='TURN_ANGLE'&&type!=='TURN_DISTANCE')return 0;
  return ({FORWARD_FAST:2,FORWARD:1,BACK:-1,BACK_FAST:-2} as Record<string,number>)[String(ins.Modifier??'FORWARD').toUpperCase()]??1;
}
/**
 * RotationPropagator.getAxisModifier for the face a part sends rotation through
 * (Create gearbox, gearshift, clutch, sequenced gearshift; Create Connected's split-shaft parts via its mixin).
 */
function axisModifier(state:State,block:Block,face:string,sourceFace:string|undefined,sequenceIndex?:number){
  const id=state.name,p=state.properties;
  // Freewheel and centrifugal clutches cut their facing side whatever drives them.
  if((id==='create_connected:centrifugal_clutch'||id==='create_connected:freewheel_clutch')&&face===p.facing&&p.uncoupled==='true')return 0;
  if(!sourceFace)return 1;
  const out=face!==sourceFace,same=step(face)===step(sourceFace);
  switch(id){
    case 'create:gearbox':
      if(axisOf(face)===axisOf(sourceFace))return face===sourceFace?1:-1;
      return same?-1:1;
    case 'create:gearshift':return out&&p.powered==='true'?-1:1;
    case 'create:clutch':return out&&p.powered==='true'?0:1;
    case 'create:sequenced_gearshift':return out?sequencerModifier(block,sequenceIndex):1;
    case 'create_connected:inverted_gearshift':return out&&p.powered!=='true'?-1:1;
    case 'create_connected:inverted_clutch':return out&&p.powered!=='true'?0:1;
    case 'create_connected:overstress_clutch':return out&&p.state==='uncoupled'?0:1;
    case 'create_connected:parallel_gearbox':return same?1:-1;
    case 'create_connected:six_way_gearbox':{
      let m=same?1:-1;const axis=p.axis;
      if((axisOf(face)===axis)!==(axisOf(sourceFace)===axis))m*=axisOf(face)===axis?-.5:-2;
      return m;
    }
    case 'create_connected:brass_gearbox':{
      const faceId=(f:string)=>sides.filter(d=>axisOf(d)!==p.axis).indexOf(f)+1;
      const flipped=(f:string)=>{const i=faceId(f);return i>0&&p['face_'+i+'_flipped']==='true'?-1:1;};
      return (same?1:-1)*flipped(face)*flipped(sourceFace);
    }
  }
  return 1;
}

/** GantryCarriageBlockEntity.getGantryPinionModifier */
function pinion(shaftFacing:string,carriageFacing:string){
  const axis=axisOf(shaftFacing),dir=step(shaftFacing);
  if(axis==='y'&&(carriageFacing==='north'||carriageFacing==='east'))return -dir;
  if(axis==='x'&&(carriageFacing==='down'||carriageFacing==='south'))return -dir;
  if(axis==='z'&&(carriageFacing==='up'||carriageFacing==='west'))return -dir;
  return dir;
}

type Transfer={speed:number}|{blocked:string};
function transfer(bp:Blueprint,from:KineticNode,to:KineticNode,speed:number,sourceFace:string|undefined,targetSourceFace:string|undefined):Transfer{
  const a=from.ports,b=to.ports,sa=from.effectiveState??bp.palette[from.block.state],sb=to.effectiveState??bp.palette[to.block.state];
  const d=to.block.pos.map((v,i)=>v-from.block.pos[i]) as Pos;
  const face=faceOf(d);
  // Speed controller and the large cog on top: the receiving side takes the saved target speed.
  if(face&&(face==='up'&&a.controller&&b.gear==='large'||face==='down'&&b.controller&&a.gear==='large')){
    const controller=a.controller?from:to,target=savedNumber(controller.block,'ScrollValue');
    if(target===undefined)return {blocked:'转速控制器没有保存目标转速'};
    return {speed:target};
  }
  if(face&&a.shafts.includes(face)&&b.shafts.includes(opposite[face])){
    // A part reached for the first time takes this face as its source side.
    const back=axisModifier(sb,to.block,opposite[face],targetSourceFace??opposite[face],to.sequenceIndex);
    return {speed:back?speed*axisModifier(sa,from.block,face,sourceFace,from.sequenceIndex)/back:0};
  }
  if(face&&a.chain?.includes(face)&&b.chain?.includes(opposite[face])){
    const ma=chainModifier(sa,from.block,from.signal),mb=chainModifier(sb,to.block,to.signal);
    if(ma===undefined||mb===undefined)return {blocked:'可调链式传动箱没有保存信号强度'};
    return {speed:speed*ma/mb};
  }
  if(face&&a.poweredGantry&&b.carriageFacing===face)return {speed:speed*pinion(sa.properties.facing,b.carriageFacing)};
  if(face&&b.poweredGantry&&a.carriageFacing===opposite[face])return {speed:speed*pinion(sb.properties.facing,a.carriageFacing)};
  if(a.gear&&b.gear&&a.axis&&b.axis){
    if(a.gear==='large'&&b.gear==='large'){
      const fromDiff=d[axisIndex[a.axis]],toDiff=d[axisIndex[b.axis]];
      return {speed:speed*((fromDiff>0)!==(toDiff>0)?-1:1)};
    }
    if(a.gear==='large')return {speed:speed*-2};
    if(b.gear==='large')return {speed:speed*-.5};
    return {speed:-speed};
  }
  if(a.belt&&b.belt)return {speed};
  if(a.conveyor&&b.conveyor&&(a.conveyor.some(o=>o.every((v,i)=>v===d[i]))||b.conveyor.some(o=>o.every((v,i)=>v===-d[i]))))return {speed};
  return {blocked:'连接方式未建模'};
}

const EPSILON=1e-4;
/** `sourceFace`: the face the motor feeds; gearboxes and gearshifts read their input side from it. */
export function simulateSpeeds(bp:Blueprint,group:KineticGroup,sourceBlock:Block,rpm:number,sourceFace?:string):SpeedResult|undefined{
  const source=group.nodes.find(n=>n.block===sourceBlock);if(!source)return;
  return propagate(bp,[{node:source,speed:rpm,face:sourceFace}]);
}
export interface SpeedSeed {node:KineticNode;speed:number;face?:string}
/** Spread rotation from one or more sources at once; where two fronts disagree a conflict is recorded. */
export function propagate(bp:Blueprint,seeds:SpeedSeed[]):SpeedResult{
  const source=seeds[0].node,rpm=seeds[0].speed,seedFace=new Map(seeds.map(s=>[s.node,s.face]));
  const speeds=new Map<KineticNode,number>(seeds.map(s=>[s.node,s.speed])),from=new Map<KineticNode,KineticNode>();
  const conflicts:SpeedConflict[]=[],blocked:SpeedResult['blocked']=[],unverified=new Set<KineticNode>();
  const seenPair=new Set<string>(),key=(a:KineticNode,b:KineticNode)=>[a.block.pos.join(','),b.block.pos.join(',')].sort().join('|');
  const sourceSide=(n:KineticNode)=>{if(seedFace.has(n))return seedFace.get(n);const p=from.get(n);return p?nearest(p.block.pos.map((v,j)=>v-n.block.pos[j]) as Pos):undefined;};
  const queue=seeds.map(s=>s.node);
  for(let i=0;i<queue.length;i++){
    const node=queue[i],speed=speeds.get(node)!;
    if(UNVERIFIED.has(bp.palette[node.block.state].name))unverified.add(node);
    if(speed===0)continue;
    const parent=from.get(node),side=sourceSide(node);
    for(const next of node.neighbors){
      if(next===parent)continue;
      const result=transfer(bp,node,next,speed,side,speeds.has(next)?sourceSide(next):undefined);
      if('blocked' in result){blocked.push({node:next,reason:result.blocked});continue;}
      const expected=result.speed,actual=speeds.get(next);
      if(actual===undefined){
        if(expected===0)continue;
        speeds.set(next,expected);from.set(next,node);queue.push(next);continue;
      }
      if(expected===0||Math.abs(expected-actual)<=EPSILON)continue;
      const k=key(node,next);if(seenPair.has(k))continue;seenPair.add(k);
      conflicts.push({a:node,b:next,expected,actual,reverse:Math.sign(expected)!==Math.sign(actual)});
    }
  }
  const overspeed=[...speeds].filter(([,s])=>Math.abs(s)>MAX_SPEED+EPSILON).map(([n])=>n);
  return {source,rpm,speeds,from,conflicts,overspeed,unverified,blocked:blocked.filter(b=>!speeds.has(b.node))};
}

/** Speed bands shared by the legend and the overlay. */
export const SPEED_BANDS=[
  {max:16,color:0x6f8cff,label:'≤ 16'},
  {max:32,color:0x3fd0c9,label:'≤ 32'},
  {max:64,color:0x7ddc5a,label:'≤ 64'},
  {max:128,color:0xffd23f,label:'≤ 128'},
  {max:256,color:0xff8a3d,label:'≤ 256'},
  {max:Infinity,color:0xff3b5c,label:'> 256 超速'},
] as const;
export const speedBand=(speed:number)=>SPEED_BANDS.find(b=>Math.abs(speed)<=b.max+EPSILON)!;
export const formatRpm=(speed:number)=>{const v=Math.abs(speed);return (Number.isInteger(v)?String(v):v.toFixed(v<10?2:1))+' RPM';};
/** Which way the part turns, read from the positive end of its axis. */
export function spinLabel(speed:number,axis:Axis|undefined){
  if(!speed)return '停转';
  const turn=speed>0?'逆时针':'顺时针';
  return axis?`从 +${axis.toUpperCase()} 端看${turn}`:turn;
}
