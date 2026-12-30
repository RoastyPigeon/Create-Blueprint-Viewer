import type {LocalReads} from './debug/local-reads.ts';
import {pipeFaces} from './fluid-routes.ts';
import {hasStock} from './containers.ts';
import {funnelIds} from './block-families.ts';
import {type Block,type Blueprint,isAir,type State} from './blueprint.ts';
import {axisOf,directions,Neighborhood,offset,opposite} from './neighborhood.ts';
import {readFilter} from './machine-config.ts';
import {plain} from './nbt.ts';
import {builtinConduction} from './conduction.ts';

export interface SignalEdge {from:Block;to:Block;via?:Block;kind:string;both?:boolean}
type Family='wire'|'switch'|'plate'|'source'|'torch'|'diode'|'observer'|'link'|'sensor'|'load';
// Receivers that sample ordinary neighbour power and expose a named action.
const neighborPowerActions=new Map([
  ['minecraft:note_block','上升沿奏响'],['minecraft:tnt','点燃'],['minecraft:bell','响铃'],
  ['create:sticker','上升沿切换伸缩'],['create:steam_whistle','鸣笛（需蒸汽）'],
  ['create:adjustable_chain_gearshift','按强度调速'],['create:sequenced_gearshift','触发指令序列'],
  ['minecraft:hopper','锁定漏斗'],['create:weighted_ejector','锁定弹射'],
  ...funnelIds.map((id):[string,string]=>[id,'暂停漏斗传输']),
  ['create:smart_chute','锁定智能溜槽'],['create:cart_assembler','矿车经过时控制装拆'],
  ['create:clutch','断开传动'],['create:gearshift','切换转向'],
  // The rest of the Create 6.0.8 / 6.0.10 classes that call hasNeighborSignal or getSignal.
  ['create:mechanical_arm','停用机械臂'],['create:deployer','停用机械手'],['create:mechanical_crafter','上升沿立即合成'],
  ['create:portable_storage_interface','断开便携接口'],['create:portable_fluid_interface','断开便携接口'],
  ['create:gantry_shaft','切换龙门架'],['create:elevator_contact','呼叫升降机'],['create:haunted_bell','上升沿敲响'],['create:peculiar_bell','上升沿敲响'],
  ['create:rose_quartz_lamp','上升沿点亮'],['create:track_signal','强制红灯'],['create:track_station','列车时刻表条件（通电）'],
  ['create:display_link','暂停刷新'],['create:stock_link','锁定库存链接'],
  ['create_connected:brake','制动'],['create_connected:inverted_clutch','接通传动'],['create_connected:overstress_clutch','离合器控制'],
  ['create_connected:kinetic_battery','切换充放'],['create_connected:inventory_access_port','停用访问口'],['create_connected:inventory_bridge','停用库存桥'],
  ['minecraft:command_block','执行命令'],['minecraft:chain_command_block','执行命令'],['minecraft:repeating_command_block','执行命令'],
  ['minecraft:dragon_head','张嘴'],['minecraft:dragon_wall_head','张嘴'],['minecraft:piglin_head','动耳'],['minecraft:piglin_wall_head','动耳'],
  ['minecraft:big_dripleaf','保持平展'],
]);
// Both a receiver and a source.
const relays=new Set(['create:elevator_contact','create:rose_quartz_lamp']);
/** Attached by face/facing like a lever, powering the block it sits on strongly. */
const attached=new Set(['create:analog_lever','create:placard','create:factory_gauge','create_connected:linked_lever','create_connected:linked_analog_lever']);
function family(s:State):Family|undefined{
  const id=s.name;
  if(/^minecraft:.*_(door|trapdoor|fence_gate|copper_bulb)$/.test(id)||id==='minecraft:copper_bulb')return 'load';
  if(neighborPowerActions.has(id))return 'load';
  if(id==='minecraft:redstone_wire')return 'wire';
  if(id==='minecraft:lever'||/^minecraft:.*_button$/.test(id)||/^create_connected:linked_.*_button$/.test(id)||attached.has(id))return 'switch';
  if(/_nixie_tube$|^create:nixie_tube$/.test(id)&&id.startsWith('create:'))return 'load';
  if(/^minecraft:.*pressure_plate$/.test(id))return 'plate';
  if(['minecraft:redstone_block','create:redstone_contact','minecraft:detector_rail','minecraft:daylight_detector','minecraft:sculk_sensor','minecraft:calibrated_sculk_sensor','minecraft:tripwire_hook','minecraft:lightning_rod','minecraft:target','minecraft:lectern','minecraft:trapped_chest','minecraft:jukebox','create:desk_bell','create:track_observer'].includes(id))return 'source';
  if(/^minecraft:redstone_(wall_)?torch$/.test(id))return 'torch';
  if(/^(minecraft:(repeater|comparator)|create:(pulse_(repeater|extender|timer)|powered_(toggle_)?latch))$/.test(id))return 'diode';
  if(id==='minecraft:observer')return 'observer';
  if(id==='create:redstone_link')return 'link';
  if(/^create:(stockpile_switch|threshold_switch|content_observer)$/.test(id))return 'sensor';
  if(/^(minecraft:(powered_rail|activator_rail|redstone_lamp|piston|sticky_piston|dropper|dispenser|crafter|iron_door|iron_trapdoor)|create:(controller_rail|framed_glass_trapdoor|train_trapdoor|framed_glass_door|andesite_door|brass_door|copper_door|train_door|packager|repackager|redstone_requester|contraption_controls))$/.test(id))return 'load';
}
/** Fast prefilter for ordinary selection. Actual membership still excludes moving or unconnected quiet sources. */
export function signalSourceCandidate(s:State,f=family(s)){
  return !!f&&(['source','plate','switch','torch','observer','sensor','diode'].includes(f)||relays.has(s.name)||
    f==='link'&&s.properties.receiver==='true');
}
function conductor(s:State){
  const id=s.name;
  if(id.startsWith('minecraft:')&&id.endsWith('_slab'))return s.properties.type==='double';

  return /^(minecraft:(stone|smooth_stone|cobblestone|andesite|diorite|granite|deepslate|bricks|dirt|grass_block|sandstone|slime_block|barrel|furnace|dropper|dispenser|redstone_lamp|(?:iron|gold|copper|diamond|emerald|netherite|coal|lapis|quartz|bone|amethyst)_block|bedrock|basalt|blackstone|tuff|calcite|polished_(?:andesite|granite|diorite|deepslate)|.*_(concrete|terracotta|planks|wood|log|bricks|wool|ore))|create:((andesite|brass|copper|railway)_casing|item_vault|industrial_iron_block|linear_chassis|secondary_linear_chassis|radial_chassis|gearbox))$/.test(id);
}
function support(s:State){return s.properties.face==='ceiling'?'up':s.properties.face==='wall'||s.name.includes('wall_torch')?opposite[s.properties.facing??'north']:'down';}
function targetFace(s:State){
  const p=s.properties;return p.target==='floor'?'down':p.target==='ceiling'?'up':p.facing??'north';
}
const piston=(id:string)=>id==='minecraft:piston'||id==='minecraft:sticky_piston';
const quasi=(id:string)=>piston(id)||id==='minecraft:dispenser'||id==='minecraft:dropper';
const storage=/^(minecraft:(barrel|chest|trapped_chest|composter|hopper|cauldron|water_cauldron|furnace|dropper|dispenser)|create:(item_vault|fluid_tank|basin|depot))$/;
// Blocks with hasAnalogOutputSignal (vanilla 1.21.1, Create 6.0.8 / 6.0.10).
const analog=/^(minecraft:(barrel|chest|trapped_chest|composter|hopper|cauldron|water_cauldron|lava_cauldron|powder_snow_cauldron|furnace|blast_furnace|smoker|dropper|dispenser|brewing_stand|beehive|bee_nest|cake|.*candle_cake|chiseled_bookshelf|(?:chain_|repeating_)?command_block|.*copper_bulb|crafter|decorated_pot|detector_rail|end_portal_frame|jukebox|lectern|respawn_anchor|.*sculk_sensor|.*shulker_box)|create:(basin|blaze_burner|lit_blaze_burner|speedometer|stressometer|sequenced_gearshift|.*_toolbox|copper_backtank|netherite_backtank|controller_rail|item_vault|packager|repackager|depot|weighted_ejector|package_frogport|.*_postbox|redstone_requester|track_station|track_signal|item_drain|(?:creative_)?fluid_tank|spout|portable_storage_interface|portable_fluid_interface)|create_connected:(centrifugal_clutch|(?:creative_)?fluid_vessel|freewheel_clutch|inventory_access_port|inventory_bridge|item_silo|kinetic_battery|overstress_clutch|sequenced_pulse_generator))$/;
type Pos=Block['pos'];
export type WireDecision={from:Pos;to:Pos;via?:Pos;kind:string;both:boolean};
export function redstoneGraph(bp:Blueprint,exported?:(state:State,face?:string)=>boolean|undefined,cache?:LocalReads<WireDecision>){
  const world=new Neighborhood(bp),state=(b:Block)=>bp.palette[b.state];
  const conducts=(s:State,face?:string)=>exported?.(s,face)??builtinConduction(s,face)??conductor(s);
  const lookup=(p:Pos)=>world.blockAt(p),scan=cache?.begin(bp,lookup,undefined,exported),at=scan?.read??lookup;
  const neighbor=(b:Block,d:string)=>at(offset(b.pos,directions[d]));
  const nodes=new Map<Block,Family>(),incoming=new Map<Block,SignalEdge[]>(),outgoing=new Map<Block,SignalEdge[]>();
  const edges:SignalEdge[]=[],keys=new Set<string>(),groups:Block[][]=[],byBlock=new Map<Block,number>();
  function put(map:Map<Block,SignalEdge[]>,b:Block,e:SignalEdge){const list=map.get(b);if(list)list.push(e);else map.set(b,[e]);}
  function add(from:Block,to:Block,kind:string,via?:Block,both=false){
    if(from===to)return;
    scan?.record({from:from.pos,to:to.pos,via:via?.pos,kind,both});
    const a=from.pos.join(','),b=to.pos.join(','),key=(both&&a>b?b+'/'+a:a+'/'+b)+'/'+kind+'/'+(via?.pos??'');
    if(keys.has(key))return;
    keys.add(key);const e={from,to,kind,via,both};edges.push(e);put(outgoing,from,e);put(incoming,to,e);
    if(both){put(outgoing,to,e);put(incoming,from,e);}
  }
  const gantryShafts:Block[]=[];
  for(const b of bp.blocks){
    const s=state(b),f=family(s);if(f)nodes.set(b,f);
    if(s.name==='create:gantry_shaft')gantryShafts.push(b);
  }
  function output(b:Block,d:string){
    const s=state(b),f=nodes.get(b),p=s.properties,facing=p.facing??'north';
    if(f==='wire')return d==='down'||(axisOf(d)!=='y'&&['side','up'].includes(p[d]));
    if(f==='diode'||f==='observer')return d===opposite[facing];
    if(f==='torch')return d!==support(s);
    if(s.name==='minecraft:calibrated_sculk_sensor')return d!==opposite[facing];
    if(s.name==='create:redstone_contact'||s.name==='create:elevator_contact')return d!==facing;
    if(relays.has(s.name))return true;
    if(f==='sensor')return d!==targetFace(s);
    return f==='switch'||f==='source'||f==='plate'||f==='link'&&p.receiver==='true';
  }
  function input(b:Block,d:string,source:Block,through=false){
    const s=state(b),f=nodes.get(b),p=s.properties,facing=p.facing??'north';
    if(f==='wire')return through&&nodes.get(source)==='wire'?'':'信号';
    if(f==='torch')return d===support(s)?'火把控制':'';
    if(f==='diode'){
      if(d===facing)return '主输入';
      if(axisOf(d)==='y'||axisOf(d)===axisOf(facing))return '';
      if(s.name==='minecraft:comparator')return '比较侧输入';
      if(s.name==='minecraft:repeater'&&!through&&['minecraft:repeater','minecraft:comparator'].includes(state(source).name))return '侧锁';
      if(s.name==='create:powered_latch')return '侧面复位';
      return '';
    }
    if(s.name==='minecraft:calibrated_sculk_sensor'&&d===opposite[facing])return '校准振动频率';
    if(s.name.endsWith('copper_bulb'))return '上升沿切换亮灭';
    if(piston(s.name)&&d===facing)return '';
    if(s.name==='create:display_link'&&d===opposite[facing])return '';
    if(s.name==='create:rose_quartz_lamp'&&state(source).name===s.name)return '';
    if(s.name.endsWith('nixie_tube'))return '显示强度';
    if(s.name==='create:cart_assembler'&&p.rail_type==='detector_rail')return '装配站供电（探测铁轨按矿车载荷装拆）';
    if(f==='load')return neighborPowerActions.get(s.name)??'信号';
    if(f==='link'&&p.receiver!=='true')return '信号';
    return '';
  }
  const wireless=new Map<string,{send:Block[];receive:Block[]}>();
  for(const [b,f] of nodes){
    scan?.stop();
    const prior=f==='link'?undefined:scan?.start(b);
    if(prior){
      for(const e of prior)add(lookup(e.from)!,lookup(e.to)!,e.kind,e.via&&lookup(e.via),e.both);
      continue;
    }
    const s=state(b),p=s.properties,facing=p.facing??'north';
    if(s.name==='minecraft:tripwire_hook'&&p.attached==='true'&&directions[facing]){
      const strings:Block[]=[];
      for(let step=1;step<=41;step++){
        const part=at(offset(b.pos,directions[facing].map(v=>v*step) as Block['pos']));
        if(!part)break;
        const other=state(part);
        if(other.name==='minecraft:tripwire'){if(other.properties.disarmed!=='true')strings.push(part);continue;}
        if(other.name===s.name&&other.properties.facing===opposite[facing]&&other.properties.attached==='true')
          for(const string of strings)add(string,b,'绊线触发');
        break;
      }
    }
    // Two contacts face to face switch each other on.
    if(s.name==='create:redstone_contact'&&directions[facing]){
      const other=neighbor(b,facing);
      if(other&&state(other).name===s.name&&state(other).properties.facing===opposite[facing])add(b,other,'触点相接',undefined,true);
    }
    if(f==='link'){
      const n=plain(b.nbt),freq=[n?.FrequencyFirst,n?.FrequencyLast].map(x=>x?.id??'');
      if(freq.some(Boolean)){const k=JSON.stringify(freq);let channel=wireless.get(k);if(!channel)wireless.set(k,channel={send:[],receive:[]});channel[p.receiver==='true'?'receive':'send'].push(b);}
    }
    if(f==='observer'||f==='sensor'||s.name==='minecraft:comparator'){
      const d=f==='sensor'?targetFace(s):facing;
      const target=directions[d]&&neighbor(b,d);
      if(target&&!isAir(state(target))){
        const id=state(target).name,filter=readFilter(plain(b.nbt)?.Filter);
        const transported=/^create:(belt|mechanical_crafter|depot|.*funnel|.*chute|chain_conveyor|portable_storage_interface|packager|repackager)$/.test(id)||id==='minecraft:crafter'||!!pipeFaces(state(target));
        const stocked=storage.test(id)||hasStock(state(target),target),readable=stocked||transported;
        const listed=filter.items.some(item=>item.id===id);
        const simpleList=filter.kind==='list'&&!filter.note&&!filter.respectData&&!filter.items.some(item=>item.nested);
        const matchesBlock=filter.kind==='item'?listed:filter.kind==='list'?(simpleList?listed!==!!filter.blacklist:true):filter.kind==='attributes';
        const canRead=s.name==='create:content_observer'?(readable||matchesBlock):
          s.name==='minecraft:comparator'?analog.test(id):stocked||id==='create:rope_pulley'||id==='create:elevator_pulley';
        if(f==='observer'||canRead)add(target,b,f==='observer'?'观察面':'读取目标');
        // A comparator also reads a container behind one solid block.
        else if(s.name==='minecraft:comparator'&&conducts(state(target))){
          const behind=neighbor(target,d);
          if(behind&&analog.test(state(behind).name))add(behind,b,'读取目标',target);
        }
      }
    }
    for(const d of Object.keys(directions)){
      const adjacent=neighbor(b,d);
      if(f==='wire'&&axisOf(d)!=='y'&&['up','side'].includes(p[d])){
        const pos=offset(b.pos,directions[d]);
        for(const dy of [1,-1]){
          const high=dy===1,other=at(offset(pos,[0,dy,0]));
          if(!other||nodes.get(other)!=='wire')continue;
          if(high?p[d]!=='up':state(other).properties[opposite[d]]!=='up')continue;
          const overhead=high?neighbor(b,'up'):adjacent;
          if(overhead&&conducts(state(overhead)))continue;
          add(b,other,'红石粉',undefined,true);
        }
      }
      // Java quasi-connectivity: evaluate incoming power at the space above the device.
      if(d!=='up'&&output(b,d)){
        const below=at(offset(offset(b.pos,directions[d]),directions.down));
        if(below&&quasi(state(below).name))add(b,below,'准连接（需方块更新）');
      }
      if(!adjacent||!output(b,d)||f==='wire'&&nodes.get(adjacent)==='wire'&&axisOf(d)==='y')continue;
      const kind=input(adjacent,opposite[d],b);
      if(kind&&!(f==='wire'&&nodes.get(adjacent)==='wire'&&!output(adjacent,opposite[d])))add(b,adjacent,f==='wire'&&nodes.get(adjacent)==='wire'?'红石粉':kind,undefined,f==='wire'&&nodes.get(adjacent)==='wire');
      const strong=(s.name==='minecraft:tripwire_hook'||s.name==='minecraft:lightning_rod')&&d===opposite[facing]||
        (s.name.endsWith('sculk_sensor')||['minecraft:lectern','minecraft:detector_rail','minecraft:trapped_chest'].includes(s.name))&&d==='down'||
        (s.name==='create:desk_bell'||f==='link')&&d===opposite[facing]||f==='switch'&&d===support(s)||f==='plate'&&d==='down'||f==='torch'&&d==='up'||f==='diode'||f==='observer';
      if(!strong&&f!=='wire')continue;
      for(const side of Object.keys(directions)){
        if(!conducts(state(adjacent),opposite[side]))continue;
        if(side!=='up'){
          const below=at(offset(offset(adjacent.pos,directions[side]),directions.down));
          if(below&&quasi(state(below).name)&&below!==adjacent)add(b,below,'准连接（需方块更新）',adjacent);
        }
        const load=neighbor(adjacent,side);if(!load||load===b||!nodes.has(load))continue;
        const role=input(load,opposite[side],b,true);
        if(role&&(strong||nodes.get(load)!=='wire'))add(b,load,role,adjacent);
      }
    }
  }
  scan?.stop();
  // Powered rails relay only their own rail type, along matching ends, up to eight steps from a directly powered rail.
  const poweredRail=(b:Block)=>['minecraft:powered_rail','minecraft:activator_rail'].includes(state(b).name);
  const railEnd=(shape:string,side:string)=>shape===(axisOf(side)==='x'?'east_west':'north_south')?0:
    shape==='ascending_'+side?1:shape==='ascending_'+opposite[side]?0:undefined;
  const seeds=[...incoming.keys()].filter(b=>poweredRail(b)&&incoming.get(b)!.some(e=>e.kind==='信号'));
  for(const start of seeds){
    const distance=new Map([[start,0]]),queue=[start];
    for(const b of queue){
      const n=distance.get(b)!;if(n===8)continue;
      for(const side of ['north','south','east','west']){
        const height=railEnd(state(b).properties.shape??'north_south',side);if(height===undefined)continue;
        const p=offset(b.pos,directions[side]);
        for(const dy of [height,height-1]){
          const next=at(offset(p,[0,dy,0]));
          if(!next||state(next).name!==state(b).name||distance.has(next))continue;
          if(railEnd(state(next).properties.shape??'north_south',opposite[side])!==height-dy)continue;
          distance.set(next,n+1);queue.push(next);add(b,next,'铁轨传电');
        }
      }
    }
  }
  for(const channel of wireless.values())for(const a of channel.send)for(const b of channel.receive)
    if(a.pos.reduce((sum,v,i)=>sum+(v-b.pos[i])**2,0)<256**2)add(a,b,'无线');
  for(const start of new Set([...incoming.keys(),...outgoing.keys()])){
    if(byBlock.has(start))continue;
    const group=[start],index=groups.length;groups.push(group);byBlock.set(start,index);
    for(const b of group)for(const e of [...incoming.get(b)??[],...outgoing.get(b)??[]]){
      const next=e.from===b?e.to:e.from;if(!byBlock.has(next)){byBlock.set(next,index);group.push(next);}
    }
  }
  // Either half can receive power. Keep the other leaf of a double door independent.
  const doorPairs=new Map<Block,Block>();
  for(const b of incoming.keys()){
    const s=state(b);
    if(!s.name.endsWith('_door'))continue;
    const upper=s.properties.half==='upper',other=neighbor(b,upper?'down':'up');
    if(other&&state(other).name===s.name&&state(other).properties.half===(upper?'lower':'upper'))doorPairs.set(b,other);
  }
  const headToBase=new Map<Block,Block>();
  for(const base of byBlock.keys()){
    const s=state(base),p=s.properties;
    if(!piston(s.name)||p.extended!=='true'||!directions[p.facing])continue;
    const head=neighbor(base,p.facing);
    if(head&&state(head).name==='minecraft:piston_head'&&state(head).properties.facing===p.facing&&
       (state(head).properties.type??'normal')===(s.name==='minecraft:sticky_piston'?'sticky':'normal')){
      headToBase.set(head,base);
    }
  }
  const sources=new Set<Block>();
  for(const [b,f] of nodes){
    if(signalSourceCandidate(state(b),f))sources.add(b);
  }
  // Parts with another main job count as sources only where something takes their signal.
  const quiet=new Set(['create:factory_gauge','create:placard','create:elevator_contact','create:rose_quartz_lamp','minecraft:jukebox','minecraft:trapped_chest']);
  for(const b of sources)if(!byBlock.has(b)&&quiet.has(state(b).name))sources.delete(b);
  for(const b of sources)if(!byBlock.has(b)){byBlock.set(b,groups.length);groups.push([b]);}
  return {edges,groups,byBlock,incoming,outgoing,sources,headToBase,doorPairs,gantryShafts,nodes};
}
type SignalLevels={outputs:ReadonlyMap<Block,number>;unknown:ReadonlySet<Block>};
// Wires have no permanent direction. Use the same one-level falloff as
// simulation, without changing the shared edges used by that simulation.
export function dustSource(edge:SignalEdge,values?:SignalLevels){
  if(!edge.both||edge.kind!=='红石粉'||!values)return;
  const {from,to}=edge;
  if(values.unknown.has(from)||values.unknown.has(to))return;
  const a=values.outputs.get(from)??0,b=values.outputs.get(to)??0;
  if(a>0&&b>0&&Math.abs(a-b)===1)return a>b?from:to;
}
/** The card and sidebar display the same set of real connections. */
export function signalNeighbors(graph:ReturnType<typeof redstoneGraph>,block:Block,values?:SignalLevels){
  const incoming:SignalEdge[]=[],outgoing:SignalEdge[]=[],adjacent:SignalEdge[]=[];
  const edges=new Set([...(graph.incoming.get(block)??[]),...(graph.outgoing.get(block)??[])]);
  for(const edge of edges){
    const source=edge.both?dustSource(edge,values):edge.from;
    if(!source)adjacent.push(edge);
    else if(source===block)outgoing.push(edge);
    else incoming.push(edge);
  }
  return {incoming,outgoing,adjacent};
}
export function traceSignal(graph:ReturnType<typeof redstoneGraph>,start:Block,upstream:boolean,values?:SignalLevels){
  const seen=new Set([start]),queue=[start],edges=new Set<SignalEdge>(),map=upstream?graph.incoming:graph.outgoing;
  for(const b of queue)for(const edge of map.get(b)??[]){
    const source=dustSource(edge,values);
    if(source&&(source===b)===upstream)continue;
    // At two equal live fronts neither side powers the other. Still show
    // their shared segment, but do not trace through to the other source.
    if(!source&&edge.kind==='红石粉'&&values&&!values.unknown.has(edge.from)&&!values.unknown.has(edge.to)
      &&((values.outputs.get(edge.from)??0)>0||(values.outputs.get(edge.to)??0)>0)){
      edges.add(edge);continue;
    }
    edges.add(edge);const next=edge.from===b?edge.to:edge.from;if(seen.has(next))continue;seen.add(next);queue.push(next);
  }
  return edges;
}

