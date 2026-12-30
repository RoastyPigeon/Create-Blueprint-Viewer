import type {Block,State} from './blueprint.ts';
import {Neighborhood,axisOf,directions,offset,opposite} from './neighborhood.ts';

const horizontal=['north','east','south','west'] as const;
type Side=typeof horizontal[number];
type Pos=Block['pos'];
type Properties=State['properties'];
type WallHeight='none'|'low'|'tall';
const left:Record<string,Side>={north:'west',west:'south',south:'east',east:'north'};

const fullBlocks=new Set([
  'stone','smooth_stone','stone_bricks','mossy_stone_bricks','cracked_stone_bricks','chiseled_stone_bricks',
  'cobblestone','mossy_cobblestone','andesite','granite','diorite','polished_andesite','polished_granite',
  'polished_diorite','deepslate','cobbled_deepslate','deepslate_bricks','deepslate_tiles','tuff','calcite',
  'dirt','coarse_dirt','grass_block','sand','red_sand','gravel','bricks','glass','tinted_glass','terracotta',
  'iron_block','gold_block','copper_block','diamond_block','emerald_block','redstone_block','coal_block',
  'quartz_block','sandstone','red_sandstone','netherrack','nether_bricks','blackstone','basalt','end_stone',
  'obsidian','bedrock','furnace','crafting_table','barrel','clay','hay_block','white_terracotta',
  'snow_block','ice','packed_ice','blue_ice','amethyst_block','budding_amethyst','glowstone',
  'sea_lantern','netherite_block','lapis_block','prismarine','dark_prismarine','purpur_block',
  'purpur_pillar','polished_blackstone','polished_blackstone_bricks','soul_soil'
]);

export function isPane(id:string){
  return /^minecraft:(?:iron_bars|glass_pane|[a-z_]+_stained_glass_pane)$/.test(id)
      || /^create:(?:(?:andesite|brass|copper)_bars|[a-z_]+_pane)$/.test(id);
}
function family(id:string) {
  if (isPane(id))return 'pane';
  if (/^minecraft:[a-z_]+_fence$/.test(id))return 'fence';
  if (/^(?:minecraft|create):[a-z_]+_wall$/.test(id))return 'wall';
  if (/^minecraft:[a-z_]+_fence_gate$/.test(id))return 'gate';
  if (/^(?:minecraft|create):[a-z_]+_stairs$/.test(id))return 'stairs';
}
function neighbour(world:Neighborhood,pos:Pos,side:string){
  const target=offset(pos,directions[side]);
  return target.every((v,i)=>v>=0 && v<world.blueprint.size[i])?world.at(target):undefined;
}
function knownCube(id:string){
  if(/^create:(?:encased_fan|(?:andesite|brass|copper|railway)_casing|(?:polished_)?cut_[a-z_]+(?:_bricks)?|small_[a-z_]+_bricks)$/.test(id))
    return !/_(?:wall|stairs|slab)$/.test(id);
  const path=id.slice(10);
  return id.startsWith('minecraft:') && (fullBlocks.has(path)||/_(?:bricks|planks|log|wood|wool|concrete|terracotta|ore|stained_glass)$/.test(path));
}
function stairShape(state:State,pos:Pos,world:Neighborhood){
  const {facing,half,shape='straight'}=state.properties;
  if(!left[facing]||!half)return shape;
  for(const [side,corner] of [[facing,'outer'],[opposite[facing],'inner']] as const){
    const next=neighbour(world,pos,side);
    if(!next)return shape;
    const f=next.properties.facing;
    if(family(next.name)!=='stairs'||!left[f]||next.properties.half!==half||axisOf(f)===axisOf(facing))continue;
    const guard=neighbour(world,pos,corner==='outer'?opposite[f]:f);
    if(!guard)return shape;
    if(family(guard.name)==='stairs'&&guard.properties.facing===facing&&guard.properties.half===half)continue;
    return corner+'_'+(f===left[facing]?'left':'right');
  }
  return 'straight';
}
function support(state:State,face:string,pos:Pos,world:Neighborhood):boolean|undefined{
  if(knownCube(state.name))return true;
  if(/^(?:minecraft|create):[a-z_]+_slab$/.test(state.name))return state.properties.type===undefined?undefined:state.properties.type==='double';
  if(family(state.name)==='stairs'){
    if(!left[state.properties.facing])return undefined;
    const shape=stairShape(state,pos,world),f=state.properties.facing;
    if(shape.startsWith('outer'))return false;
    return face===f || (shape==='inner_left'&&face===left[f]) || (shape==='inner_right'&&face===opposite[left[f]]);
  }
  if(/^minecraft:(?:air|cave_air|void_air|water|lava|barrier|carved_pumpkin|jack_o_lantern|melon|pumpkin|chest|trapped_chest|[a-z_]+_leaves)$/.test(state.name))return false;
}
function attaches(state:State,target:State,side:Side,pos:Pos,world:Neighborhood){
  const kind=family(state.name),other=family(target.name);
  if(other==='pane'||other==='wall')return kind==='pane'||kind==='wall';
  if(other==='fence')return kind==='fence' && (state.name==='minecraft:nether_brick_fence')===(target.name==='minecraft:nether_brick_fence');
  if(other==='gate')return kind!=='pane' && (target.properties.facing?axisOf(target.properties.facing)!==axisOf(side):undefined);
  return support(target,opposite[side],pos,world);
}
function connections(state:State,pos:Pos,world:Neighborhood){
  return horizontal.map(side=>{
    const target=neighbour(world,pos,side);
    return target && attaches(state,target,side,offset(pos,directions[side]),world);
  });
}
function paneOrFence(state:State,pos:Pos,world:Neighborhood){
  const result={...state.properties};
  connections(state,pos,world).forEach((v,i)=>{const k=horizontal[i];result[k]=v===undefined?(result[k]??'false'):String(v);});
  return result;
}
function gate(state:State,pos:Pos,world:Neighborhood){
  const f=state.properties.facing;
  if(!left[f])return state.properties;
  const ends=[left[f],opposite[left[f]]].map(d=>neighbour(world,pos,d));
  const inWall=ends.some(s=>s && family(s.name)==='wall')?'true':ends.every(Boolean)?'false':state.properties.in_wall??'false';
  return {...state.properties,in_wall:inWall};
}
function postOverride(id:string){
  return /^minecraft:(?:(?:soul_|redstone_)?torch|tripwire|[a-z_]+_(?:pressure_plate|banner|sign))$/.test(id)&&!id.endsWith('hanging_sign');
}
// The five vanilla coverage tests all include the centre 2x2 pixels.
// Wall arms additionally test the strip from the centre to their block edge.
function cover(above:State|undefined,world:Neighborhood,pos:Pos,wallAbove?:Properties):(side:Side|'up')=>boolean|undefined{
  if(!above)return ()=>undefined;
  if(wallAbove)return side=>side==='up'?(wallAbove.up==='true'||horizontal.some(d=>wallAbove[d]!=='none')):wallAbove[side]!=='none';
  const id=above.name,p=above.properties,kind=family(id);
  if(kind==='pane'||kind==='fence'){
    const arms=paneOrFence(above,pos,world);
    return side=>side==='up'||arms[side]==='true';
  }
  if(kind==='gate')return side=>p.open==='true'?false:p.open===undefined||!left[p.facing]?undefined:side==='up'||axisOf(side)!==axisOf(p.facing);
  if(kind==='stairs')return ()=>p.half===undefined?undefined:p.half==='bottom';
  if(/^(?:minecraft|create):[a-z_]+_slab$/.test(id))return ()=>p.type===undefined?undefined:p.type!=='top';
  if(knownCube(id)||/^minecraft:(?:barrier|pumpkin|carved_pumpkin|jack_o_lantern|melon|[a-z_]+_leaves)$/.test(id))return ()=>true;
  if(/^minecraft:(?:chest|trapped_chest|ender_chest)$/.test(id))return side=>side==='up';
  if(/^minecraft:[a-z_]+_carpet$/.test(id))return ()=>true;
  if(id==='minecraft:snow')return ()=>p.layers===undefined?undefined:Number(p.layers)>1;
  if(/^minecraft:[a-z_]+_trapdoor$/.test(id)){
    if(p.open===undefined || p.half===undefined)return ()=>undefined;
    return ()=>p.open==='false' && p.half==='bottom';
  }
  if(postOverride(id)||/^minecraft:(?:air|cave_air|void_air|water|lava|rail|[a-z_]+_rail)$/.test(id))return ()=>false;
  return ()=>undefined;
}
const wallCache=new WeakMap<Neighborhood,Map<Block,Properties>>();
function wall(state:State,block:Block,world:Neighborhood){
  let cache=wallCache.get(world);if(!cache){cache=new Map();wallCache.set(world,cache);}
  const column:Block[]=[];
  let cursor:Block|undefined=block;
  while(cursor && family(world.at(cursor.pos).name)==='wall' && !cache.has(cursor)){
    column.push(cursor);cursor=world.blockAt(offset(cursor.pos,directions.up));
  }
  // Top down so a long stack does not recurse and the lower wall sees the
  // displayed upper wall even when both were generated with missing properties.
  for(const b of column.reverse()){
    const s=world.at(b.pos),abovePos=offset(b.pos,directions.up),above=neighbour(world,b.pos,'up');
    const upper=world.blockAt(abovePos),wallAbove=upper && cache.get(upper);
    const covers=cover(above,world,abovePos,wallAbove),p={...s.properties};
    connections(s,b.pos,world).forEach((connected,i)=>{
      const k=horizontal[i],old=p[k] as WallHeight|undefined;
      if(connected===undefined){p[k]=old??'none';return;}
      const height=covers(k);
      p[k]=!connected?'none':height===true?'tall':height===false?'low':old==='tall'?'tall':'low';
    });
    const has=(side:Side)=>p[side]!=='none';
    const asymmetric=has('north')!==has('south')||has('east')!==has('west');
    const tallPair=p.north==='tall'&&p.south==='tall'||p.east==='tall'&&p.west==='tall';
    if(wallAbove?.up==='true'||!horizontal.some(has)||asymmetric)p.up='true';
    else if(tallPair)p.up='false';
    else if(above&&postOverride(above.name))p.up='true';
    else p.up=String(covers('up')??(p.up==='true'));
    cache.set(b,p);
  }
  return cache.get(block)??state.properties;
}
function plantOrWire(state:State,pos:Pos,world:Neighborhood){
  const wire=state.name==='minecraft:tripwire',p={...state.properties};
  for(const side of wire?horizontal:Object.keys(directions)){
    const target=neighbour(world,pos,side);
    if(!target){p[side]??='false';continue;}
    p[side]=String(wire?target.name==='minecraft:tripwire'||target.name==='minecraft:tripwire_hook'&&target.properties.facing===opposite[side]:
      target.name==='minecraft:chorus_plant'||target.name==='minecraft:chorus_flower'||side==='down'&&target.name==='minecraft:end_stone');
  }
  return p;
}
export function horizontalDisplayState(state:State,block:Block,world:Neighborhood,notes?:Set<string>):State {
  let properties:Properties;
  switch(family(state.name)){
    case 'wall':properties=wall(state,block,world);break;
    case 'gate':properties=gate(state,block.pos,world);break;
    case 'stairs':properties={...state.properties,shape:stairShape(state,block.pos,world)};break;
    case 'pane':case 'fence':properties=paneOrFence(state,block.pos,world);break;
    default:
      if(state.name!=='minecraft:chorus_plant'&&state.name!=='minecraft:tripwire')return state;
      properties=plantOrWire(state,block.pos,world);
  }
  if(Object.keys(properties).every(k=>properties[k]===state.properties[k]))return state;
  notes?.add('连接外观按蓝图内相邻方块显示，详情保留原始方向记录。');
  return {...state,properties};
}
