import {gantryModes} from './debug/gantry-drive.ts';
import type {Block,Blueprint,State} from './blueprint.ts';
import {plain} from './nbt.ts';
import type {redstoneGraph,SignalEdge} from './redstone-graph.ts';

type Graph=ReturnType<typeof redstoneGraph>;
const wire='minecraft:redstone_wire';
const binary=(on:boolean)=>on?15:0;
const analog=(n:unknown)=>Math.min(15,Math.max(0,Math.trunc(Number(n)||0)));

export interface SignalOverride {enabled:boolean;strength:number}
export function adjustableSource(s:State){
  return ['create:analog_lever','create_connected:linked_analog_lever','minecraft:light_weighted_pressure_plate','minecraft:heavy_weighted_pressure_plate','minecraft:target','minecraft:daylight_detector','minecraft:comparator','minecraft:sculk_sensor','minecraft:calibrated_sculk_sensor'].includes(s.name)
    ||s.name==='create:redstone_link'&&s.properties.receiver==='true';
}

/**
 * How a signal source looks with a simulated setting: levers and buttons flip `powered`, plates and sensors show the
 * strength in `power`, torches `lit`. Undefined when no property shows the setting (e.g. the analog lever).
 */
export function overrideLook(s:State,setting:SignalOverride):State|undefined{
  const p=s.properties,strength=setting.enabled?(adjustableSource(s)?analog(setting.strength):15):0;
  let next:Record<string,string>|undefined;
  if(p.powering!==undefined)next={...p,powering:String((strength>0)!==(p.inverted==='true'))};
  else if(p.powered!==undefined)next={...p,powered:String(strength>0)};
  else if(p.power!==undefined)next={...p,power:String(strength)};
  else if(p.lit!==undefined&&s.name.includes('redstone')&&s.name.includes('torch'))next={...p,lit:String(strength>0)};
  if(!next||Object.keys(next).every(k=>next![k]===p[k]))return;
  return {name:s.name,properties:next};
}

function savedOutput(s:State,b:Block){
  const p=s.properties;
  if(s.name==='minecraft:redstone_block')return 15;
  if(s.name==='create:analog_lever'||s.name==='create_connected:linked_analog_lever')return analog(plain(b.nbt)?.State);
  if(p.power!==undefined)return analog(p.power);
  if(s.name.includes('redstone_torch')||s.name==='minecraft:redstone_wall_torch')return binary(p.lit!=='false');
  if(s.name==='minecraft:comparator')return analog(plain(b.nbt)?.OutputSignal);
  if(s.name==='create:redstone_link')return analog(plain(b.nbt)?.[p.receiver==='true'?'Receive':'Transmit']);
  if(/create:(stockpile_switch|threshold_switch)$/.test(s.name))return binary(!!plain(b.nbt)?.PoweredAfterDelay);
  if(s.name.startsWith('create:pulse_')||p.powering!==undefined)return binary((p.powering==='true')!==(p.inverted==='true'));
  return binary(p.powered==='true');
}

const electrical=(e:SignalEdge)=>!['观察面','读取目标','绊线触发','铁轨传电','触点相接'].includes(e.kind);
export function simulateTriggers(bp:Blueprint,graph:Graph,overrides:ReadonlyMap<Block,SignalOverride>){
  const outputs=new Map<Block,number>(),levels=new Map<Block,number>(),unknown=new Set<Block>();
  const state=(b:Block)=>bp.palette[b.state];
  // A newly built circuit starts with configured switches, no passing entities or stored wire charge.
  for(const [b,f] of graph.nodes){
    const s=state(b),id=s.name;
    if(!graph.sources.has(b)&&f!=='wire'&&f!=='link')continue;
    const transient=f==='wire'||f==='plate'||f==='observer'||f==='link'||id.endsWith('_button')||
      /^minecraft:(repeater|comparator|target|tripwire_hook|detector_rail|trapped_chest|lightning_rod|(?:calibrated_)?sculk_sensor)$/.test(id);
    const contact=id==='create:redstone_contact';
    outputs.set(b,contact?binary(!!graph.incoming.get(b)?.some(e=>e.kind==='触点相接')):transient?0:savedOutput(s,b));
  }
  const queue:Block[]=[],queued=new Set<Block>(),changes=new Map<Block,number>();
  const enqueue=(b:Block)=>{if(!queued.has(b)){queue.push(b);queued.add(b);}};
  const peer=(e:SignalEdge,b:Block)=>e.from===b?e.to:e.from;
  const changedInputs=new Set<Block>(),changedOutputs=new Set<Block>();
  function notify(b:Block){
    changedOutputs.add(b);
    for(const e of graph.outgoing.get(b)??[])if(electrical(e)){const target=peer(e,b);changedInputs.add(target);enqueue(target);}
  }
  function incoming(b:Block,kind?:string){
    let result=0;
    for(const e of graph.incoming.get(b)??[]){
      if(!electrical(e)||kind&&kind!==e.kind)continue;
      result=Math.max(result,(outputs.get(peer(e,b))??0)-(e.kind==='红石粉'?1:0));
    }
    return result;
  }
  for(const b of outputs.keys()){
    notify(b);
    enqueue(b);
  }
  for(const [b,f] of graph.nodes){
    if(f!=='load'||graph.incoming.has(b))continue;
    // Loads left without a source after an edit. Do not infer manual or edge-triggered state.
    if(/^minecraft:(redstone_lamp|hopper|powered_rail|activator_rail|dispenser|dropper|crafter)$/.test(state(b).name)||
      /^create:(clutch|gearshift|smart_chute|(?:brass|andesite)_(?:belt_)?funnel|weighted_ejector|deployer|mechanical_arm|portable_(?:fluid|storage)_interface)$/.test(state(b).name))
      changedInputs.add(b);
  }
  for(const [b,setting] of overrides){
    if(!graph.sources.has(b))continue;
    outputs.set(b,setting.enabled?(adjustableSource(state(b))?analog(setting.strength):15):0);notify(b);
  }
  // Settle the static network. Timing devices retain their own output until explicitly triggered.
  for(let i=0;i<queue.length;i++){
    const b=queue[i];queued.delete(b);
    if(overrides.has(b)||unknown.has(b))continue;
    const s=state(b),id=s.name;
    let next:number;
    if(id===wire||id==='create:redstone_link')next=incoming(b);
    else if(id==='minecraft:redstone_torch'||id==='minecraft:redstone_wall_torch')next=binary(!incoming(b,'火把控制'));
    else if(id==='minecraft:repeater'){
      if(incoming(b,'侧锁'))continue;
      next=binary(incoming(b,'主输入')>0);
    }else if(id==='minecraft:comparator'){
      const read=graph.incoming.get(b)?.find(e=>e.kind==='读取目标');
      // A comparator can read a container through one conductor. In a fresh build
      // that inventory is empty. Environment-dependent readings stay unresolved.
      const input=incoming(b,'主输入');
      const through=read?.via!==undefined&&input===15;
      if(read&&!through&&!/^(minecraft:(chest|trapped_chest|barrel|hopper|dispenser|dropper|furnace|blast_furnace|smoker|brewing_stand|(?:.*_)?shulker_box|decorated_pot)|create:(item_vault|fluid_tank|basin|depot|spout|item_drain))$/.test(state(read.from).name)){unknown.add(b);continue;}
      const main=read&&!through?0:input,side=incoming(b,'比较侧输入');
      next=s.properties.mode==='subtract'?Math.max(0,main-side):main>=side?main:0;
    }else continue;
    if(next===outputs.get(b))continue;
    const count=(changes.get(b)??0)+1;changes.set(b,count);
    if(count>64){unknown.add(b);continue;}
    outputs.set(b,next);notify(b);
  }
  // A feedback loop or an unread inventory prevents a definite downstream result.
  for(const b of unknown)for(const e of graph.outgoing.get(b)??[]){
    const next=peer(e,b);if(electrical(e)&&!overrides.has(next))unknown.add(next);
  }
  for(const e of graph.edges)if(electrical(e)){
    const value=outputs.get(e.from)??0;
    if(e.via)levels.set(e.via,Math.max(levels.get(e.via)??0,value));
    levels.set(e.to,Math.max(levels.get(e.to)??0,e.kind==='红石粉'?value-1:value));
  }
  // Bidirectional dust has no canonical input end. Use the resolved level for both the gauge and card.
  for(const [b,value] of outputs)if(state(b).name===wire)levels.set(b,value);
  // Relays are not free-standing signal sources. Start from actual powered rails and cap EACH
  // propagation at eight steps even when edges from several potential sources overlap.
  const rails:Block[]=[],distance=new Map<Block,number>(),activeRailEdges=new Set<SignalEdge>();
  for(const b of graph.nodes.keys()){
    if(!/^minecraft:(powered|activator)_rail$/.test(state(b).name))continue;
    changedInputs.add(b);
    if(!levels.has(b))levels.set(b,0);
    if((levels.get(b)??0)>0&&!unknown.has(b)){rails.push(b);distance.set(b,0);}
  }
  for(const b of rails){
    const n=distance.get(b)!;
    if(n===8)continue;
    for(const edge of graph.outgoing.get(b)??[]){
      if(edge.kind!=='铁轨传电'||(distance.get(edge.to)??Infinity)<=n)continue;
      activeRailEdges.add(edge);
      if(!distance.has(edge.to)){
        distance.set(edge.to,n+1);levels.set(edge.to,15);rails.push(edge.to);
      }
    }
  }
  const simulatedPower=new Map<Block,boolean>(),simulatedLevel=new Map<Block,number>();
  for(const b of changedInputs)if(!unknown.has(b)){simulatedPower.set(b,(levels.get(b)??0)>0);simulatedLevel.set(b,levels.get(b)??0);}
  // A saved chain gearshift can retain a previous Signal. Only discard it when both the
  // unpowered state and a known, connected input confirm zero, never for an unwired block.
  for(const [b,level] of levels)if(level===0&&!unknown.has(b)&&state(b).name==='create:adjustable_chain_gearshift'
    &&state(b).properties.powered==='false'&&graph.incoming.get(b)?.some(electrical))simulatedLevel.set(b,0);
  for(const [b,mate] of graph.doorPairs){
    if(!changedInputs.has(b))continue;
    if(unknown.has(b)||unknown.has(mate)){
      simulatedPower.delete(b);simulatedLevel.delete(b);continue;
    }
    const level=Math.max(levels.get(b)??0,levels.get(mate)??0);
    for(const half of [b,mate]){simulatedPower.set(half,level>0);simulatedLevel.set(half,level);}
  }
  // The graph excludes mounted rods. Share the drive rule without presenting
  // each rod as a separate electrical input or touching other shaft sections.
  const rods=graph.gantryShafts;
  const gantries=rods.some(b=>simulatedPower.has(b))
    ?gantryModes({...bp,blocks:rods},undefined,simulatedPower,levels,'changed'):undefined;
  const locked=new Map<Block,boolean>();
  for(const b of outputs.keys())if(state(b).name==='minecraft:repeater')locked.set(b,incoming(b,'侧锁')>0);
  return {locked,outputs,levels,unknown,simulatedPower,simulatedLevel,changedOutputs,gantries,activeRailEdges};
}
