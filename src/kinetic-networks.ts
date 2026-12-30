import {gantryModes} from './debug/gantry-drive.ts';
import {reuseDrives,type PreviousDrive} from './debug/kinetic-reuse.ts';
import {beltController,savedPosition} from './saved-position.ts';
import {isValveHandle} from './block-families.ts';
import type {Block, Blueprint, State} from './blueprint.ts';
import {plain, type Tag} from './nbt.ts';
import {axisOf, directions, opposite, offset} from './neighborhood.ts';
import {crossShaftAxis, shaftRules} from './shaft-parts.ts';
// 1.20.1 saves {X,Y,Z}; 1.21.1 saves an int array.

type Pos = Block['pos'];
type Axis = 'x'|'y'|'z';
type Gear = 'small'|'large';
interface Ports {
  shafts: string[];
  axis?: Axis;
  gear?: Gear;
  controller?: boolean;
  poweredGantry?: boolean;
  carriageFacing?: string;
  belt?: {steps: Pos[]; facing:string; slope:string};
  chain?: string[];
  stopped?: boolean;
  /** Chain conveyor: saved offsets of the wheels its chains reach (1∶1, ChainConveyorBlockEntity.propagateRotationTo). */
  conveyor?: Pos[];
}
export interface KineticNode {
  block:Block; ports:Ports; neighbors:KineticNode[];
  /** Block state after the redstone simulation (clutch, gearshift). */
  effectiveState?:State;
  /** Simulated input strength of an adjustable chain gearshift. */
  signal?:number;
  /** Instruction a sequenced gearshift runs after the redstone simulation. */
  sequenceIndex?:number;
}
export interface KineticGroup {index:number; nodes:KineticNode[]}
const faces=Object.keys(directions);
const axisIndex={x:0,y:1,z:2};
const pair=(axis:Axis)=>faces.filter(d=>axisOf(d)===axis);
const axial=(axis:Axis):Ports=>({axis,shafts:pair(axis)});
const isAxis=(s:string):s is Axis=>s==='x'||s==='y'||s==='z';
const gearIds=new Map<string,Gear>(['cogwheel','andesite_encased_cogwheel','brass_encased_cogwheel','large_cogwheel','andesite_encased_large_cogwheel','brass_encased_large_cogwheel'].map(id=>['create:'+id,id.includes('large')?'large':'small']));
// Create Connected parts whose rotation rules were read from its source (SplitShaftBlockEntity subclasses).
const CONNECTED_VERIFIED=new Set(['brass_gearbox','parallel_gearbox','six_way_gearbox','inverted_clutch','inverted_gearshift','overstress_clutch',
  'centrifugal_clutch','freewheel_clutch','brake','kinetic_battery'].map(id=>'create_connected:'+id));
// Keep placement and the network graph on the same definition of an exposed shaft.
export function matingPorts(item:string,support:State):readonly string[] | undefined {
  if(shaftRules.get(item)==='front') return portsFor(support)?.shafts;
}
export function matingFace(item:string,support:State,side:string) {
  if(matingPorts(item,support)?.includes(side))return opposite[side];
  if(gearIds.get(item)&&gearIds.has(support.name)){
    const axis=portsFor(support)?.axis;
    if(axis&&axis!==axisOf(side))return pair(axis)[0];
  }
  return side;
}
function portsFor(s:State):Ports|undefined {
  const p=s.properties, id=s.name, axis=p.axis, f=p.facing;
  const gear=gearIds.get(id);
  if(gear&&isAxis(axis)){
    const shafts=pair(axis).filter(d=>!id.includes('_encased_')||p[directions[d].some(v=>v>0)?'top_shaft':'bottom_shaft']==='true');
    return {axis,shafts,gear};
  }
  if(id==='create:belt'){
    if(!directions[f]||axisOf(f)==='y'||!['horizontal','sideways','vertical','upward','downward'].includes(p.slope)||!['start','middle','pulley','end'].includes(p.part))return;
    const [x,,z]=directions[f];
    const step:Pos=p.slope==='vertical'?[0,x+z,0]:[x,p.slope==='upward'?1:p.slope==='downward'?-1:0,z];
    const steps:Pos[]=[];
    if(p.part!=='end')steps.push(step);
    if(p.part!=='start')steps.push(step.map(v=>-v) as Pos);
    const rotation=p.slope==='sideways'?'y':x?'z':'x';
    return {shafts:p.part==='middle'?[]:pair(rotation),axis:rotation,belt:{steps,facing:f,slope:p.slope}};
  }
  if(id==='create:encased_chain_drive'||id==='create:adjustable_chain_gearshift'){
    if(!isAxis(axis)||!['none','start','middle','end'].includes(p.part)||!['true','false'].includes(p.axis_along_first))return;
    const cross=crossShaftAxis(pair(axis)[0],p.axis_along_first==='true');
    return {...axial(axis),chain:pair(cross).filter(d=>p.part==='middle'||p.part===(directions[d].some(v=>v>0)?'start':'end'))};
  }
  if(['create:shaft','create:powered_shaft','create:crushing_wheel','create:large_water_wheel'].includes(id))return isAxis(axis)?axial(axis):undefined;
  if(id==='create:water_wheel'&&directions[f])return axial(axisOf(f));
  if(id==='create:gantry_shaft'&&directions[f])return {...axial(axisOf(f)),poweredGantry:p.powered==='true'};
  if(id==='create:gantry_carriage'&&directions[f]&&['true','false'].includes(p.axis_along_first))
    return {...axial(crossShaftAxis(f,p.axis_along_first==='true')),carriageFacing:f};
  if(id==='create:mechanical_arm'||id==='create:mechanical_mixer'||id==='create:millstone')return {axis:'y',gear:'small',shafts:id==='create:millstone'?['down']:[]};
  if(['create:mechanical_crafter','create:mechanical_pump','create:display_board'].includes(id)&&directions[f])return {axis:axisOf(f),gear:'small',shafts:[]};
  // EjectorBlock.getRotationAxis: the horizontal facing turned clockwise; a shaft on both ends of that axis.
  if(id==='create:weighted_ejector'&&['north','south','east','west'].includes(p.facing))return axial(['north','south'].includes(p.facing)?'x':'z');
  if(id==='create:rotation_speed_controller')return axis==='x'||axis==='z'?{...axial(axis),controller:true}:undefined;
  if(id==='create:clutch'&&p.powered==='true')return {shafts:[],stopped:true};
  // Create Connected (1.2.3 / 1.3.3): the inverted clutch is open while unpowered, the overstress clutch once tripped.
  if(id==='create_connected:inverted_clutch'&&p.powered!=='true'||id==='create_connected:overstress_clutch'&&p.state==='uncoupled')return {shafts:[],stopped:true};
  if((id==='create_connected:centrifugal_clutch'||id==='create_connected:freewheel_clutch')&&p.uncoupled==='true'&&directions[f])return {...axial(axisOf(f)),shafts:[opposite[f]]};
  // ValveHandleBlock extends HandCrankBlock: same single shaft behind its facing.
  if((id==='create:mechanical_drill'||id==='create:hand_crank'||isValveHandle(id))&&directions[f])return {shafts:[opposite[f]]};
  // Visual shaft rules describe shaft openings. Conditional addon mechanisms require their own connectivity evidence.
  if(!id.startsWith('create:')&&!CONNECTED_VERIFIED.has(id))return;
  switch(shaftRules.get(id)){
    case 'gearbox':return isAxis(axis)?{shafts:faces.filter(d=>axisOf(d)!==axis)}:undefined;
    case 'full-axis': case 'split-axis':return isAxis(axis)?axial(axis):undefined;
    case 'front': case 'back':return directions[f]?{shafts:[shaftRules.get(id)==='front'?f:opposite[f]]}:undefined;
    case 'cross':return directions[f]&&['true','false'].includes(p.axis_along_first)?axial(crossShaftAxis(f,p.axis_along_first==='true')):undefined;
    case 'facing-axis':return directions[f]?axial(axisOf(f)):undefined;
    case 'perpendicular-horizontal':return directions[f]&&axisOf(f)!=='y'?axial(axisOf(f)==='x'?'z':'x'):undefined;
    case 'sequenced':return axial(p.vertical==='true'?'y':isAxis(axis)?axis:'x');
    case 'split-facing':return directions[f]?axial(axisOf(f)):undefined;
    case 'six-way':return {shafts:[...faces]};
    case 'saw':return !directions[f]?undefined:axisOf(f)==='y'?axial(crossShaftAxis(f,p.axis_along_first==='true')):{shafts:[opposite[f]]};
  }
}
export function gearsMesh(a:Ports,b:Ports,d:Pos,dist:number){
  if(!a.gear||!b.gear||!a.axis||!b.axis)return false;
  const alongA=d[axisIndex[a.axis]],alongB=d[axisIndex[b.axis]];
  if(a.gear==='large'&&b.gear==='large')return dist===2&&a.axis!==b.axis&&alongA!==0&&alongB!==0;
  return a.axis===b.axis&&alongA===0&&dist===(a.gear===b.gear?1:2);
}
function joins(a:KineticNode,b:KineticNode,d:Pos,face:string|undefined,dist:number){
  const p=a.ports,q=b.ports;
  if(face){
    if(p.shafts.includes(face)&&q.shafts.includes(opposite[face]))return true;
    if((p.poweredGantry&&p.axis!==axisOf(face)&&q.carriageFacing===face)||
       (q.poweredGantry&&q.axis!==axisOf(face)&&p.carriageFacing===opposite[face]))return true;
    if(p.chain?.includes(face)&&q.chain?.includes(opposite[face]))return true;
    if(face==='up'&&p.controller&&q.gear==='large'&&q.axis!=='y'&&q.axis!==p.axis)return true;
  }
  if(gearsMesh(p,q,d,dist))return true;
  if(p.belt&&q.belt&&p.belt.facing===q.belt.facing&&p.belt.slope===q.belt.slope
    &&p.belt.steps.some(v=>v.every((n,i)=>n===d[i]))&&q.belt.steps.some(v=>v.every((n,i)=>n===-d[i]))){
    const ca=beltController(a.block),cb=beltController(b.block);
    return ca===undefined||cb===undefined||ca===cb;
  }
  return false;
}
// Visit each possible shaft or gear pair once, including diagonals. Lexicographic offsets put vertical pairs bottom first.
const offsets:{d:Pos;face?:string;dist:number}[]=[];
for(let x=0;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
  if(x===0&&(y<0||y===0&&z<=0))continue;
  const d:Pos=[x,y,z],dist=x+Math.abs(y)+Math.abs(z);
  if(dist<=2)offsets.push({d,dist,face:faces.find(f=>directions[f].every((n,i)=>n===d[i]))});
}
const positionKey=(p:Pos)=>(p[0]*4099+p[1])*4099+p[2];
function conveyorPorts(block:Block):Ports{
  const saved=plain((block.nbt?.value as Record<string,Tag>|undefined)?.Connections);
  const conveyor=(Array.isArray(saved)?saved:[]).map(savedPosition).filter((p):p is Pos=>!!p);
  return {axis:'y',shafts:['up','down'],conveyor};
}
export function kineticNetworks(bp:Blueprint,dynamic?:ReadonlySet<Block>,power?:ReadonlyMap<Block,boolean>,levels?:ReadonlyMap<Block,number>,previous?:PreviousDrive,inputs?:ReadonlyMap<Block,number>){
  const gantries=gantryModes(bp,dynamic,power,inputs);
  const profiles=bp.palette.map(portsFor),at=new Map<number,KineticNode>(),unknown=new Map<string,number>();
  const groups:KineticGroup[]=[],byBlock=new Map<Block,KineticGroup>();
  for(const block of bp.blocks){
    const name=bp.palette[block.state].name;
    // Parts carried by a moving structure leave the network once it assembles.
    if(dynamic?.has(block))continue;
    const powered=gantries.get(block)??power?.get(block),saved=bp.palette[block.state];
    const effectiveState=powered!==undefined&&(name==='create:clutch'||name==='create:gearshift'||
      (name==='create:gantry_shaft'&&powered!==(saved.properties.powered==='true')))?
      {...saved,properties:{...saved.properties,powered:String(powered)}}:undefined;
    const ports=effectiveState?portsFor(effectiveState):name==='create:chain_conveyor'?conveyorPorts(block):profiles[block.state];
    if(ports){
      const node:KineticNode={block,effectiveState,ports,neighbors:[]};
      if(name==='create:adjustable_chain_gearshift'&&levels?.has(block))node.signal=levels.get(block);
      // SequencedGearshiftBlockEntity.onRedstoneUpdate: an idle sequencer that gets a signal runs instruction 0.
      // Later steps follow its timer; losing the signal does not stop a running program.
      if(name==='create:sequenced_gearshift'&&powered===true){
        const index=(plain(block.nbt) as {InstructionIndex?:number}|undefined)?.InstructionIndex;
        if(typeof index!=='number'||index<0)node.sequenceIndex=0;
      }
      at.set(positionKey(block.pos),node);continue;
    }
    if(name==='create:crushing_wheel_controller')continue; // Stores wheel speed for processing, has no kinetic ports.
    const tags=block.nbt?.value as Record<string,Tag>|undefined;
    if(shaftRules.has(name)||gearIds.has(name)||name==='create:belt'||name==='create:shaft'||tags&&('Speed' in tags||'StressImpact' in tags||'KineticSpeed' in tags))
      unknown.set(name,(unknown.get(name)??0)+1);
  }
  const nodes=[...at.values()].sort((a,b)=>a.block.pos[0]-b.block.pos[0]||a.block.pos[1]-b.block.pos[1]||a.block.pos[2]-b.block.pos[2]);
  const kept=previous&&reuseDrives(previous,bp,at,positionKey);
  for(const node of nodes)if(!kept?.has(node))for(const {d,face,dist} of offsets){
    const other=at.get(positionKey(offset(node.block.pos,d)));
    if(other&&!kept?.has(other)&&joins(node,other,d,face,dist)){node.neighbors.push(other);other.neighbors.push(node);}
  }
  for(const node of nodes)for(const d of node.ports.conveyor??[]){
    const other=at.get(positionKey(offset(node.block.pos,d)));
    if(other?.ports.conveyor&&!node.neighbors.includes(other)){node.neighbors.push(other);other.neighbors.push(node);}
  }
  for(const node of nodes){
    if(byBlock.has(node.block))continue;
    const same=kept?.get(node);
    if(same){
      const group={index:groups.length+1,nodes:same};groups.push(group);
      for(const member of same)byBlock.set(member.block,group);
      continue;
    }
    const group={index:groups.length+1,nodes:[node]};groups.push(group);byBlock.set(node.block,group);
    for(let i=0;i<group.nodes.length;i++)for(const next of group.nodes[i].neighbors){
      if(!byBlock.has(next.block)){byBlock.set(next.block,group);group.nodes.push(next);}
    }
  }
  return {groups,byBlock,unknown,gantries};
}
export type KineticNetworks=ReturnType<typeof kineticNetworks>;

