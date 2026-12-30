import type {Block,State} from './blueprint.ts';
import {directions,opposite,isCopycat} from './neighborhood.ts';
import {fanCollisionBoxes,type FanState} from './fan-obstacles.ts';
import {hasFullBox,shapeDepthAlong,type Box} from './collision-boxes.ts';

// Encased fan air current under a simulated speed. Follows IAirCurrentSource.getMaxDistance,
// EncasedFanBlockEntity.getAirFlowDirection, AirCurrent.getFlowLimit/rebuild and the
// fan_transparent / fan_processing_catalysts tags of Create 6.0.8 and 6.0.10 (default server config).
export const FAN_ARGMAX=256,FAN_MIN_DISTANCE=3,FAN_MAX_DISTANCE=20;
export type FanProcess='splashing'|'haunting'|'smoking'|'blasting';
export const FAN_PROCESS_LABEL:Record<FanProcess,string>={splashing:'洗涤',haunting:'缠魂',smoking:'烟熏',blasting:'熔炼'};
export const FAN_PROCESS_COLOR:Record<FanProcess|'air',number>={air:0xbfe8ff,splashing:0x3d8bff,haunting:0x4fe0d2,smoking:0xb0a090,blasting:0xff7a2e};
type Pos=Block['pos'];
export interface FanSegment {from:number;to:number;process?:FanProcess}
export interface FanAirflow {
  /** Side of the fan that holds the current (its facing). */
  side:string;
  /** Direction the air moves. */
  flow:string;pushing:boolean;
  /** Reach set by speed alone. */
  nominal:number;
  /** Reach after obstacles, measured from the fan face. */
  length:number;
  blocker?:Pos;
  /** The current leaves the blueprint; outside cells are treated as open air. */
  leavesBlueprint:boolean;
  /** Obstacle shape was estimated as a full block. */
  estimated:boolean;
  segments:FanSegment[];
}

const transparent=new Set(['create:blaze_burner','create:lit_blaze_burner','create:sail_frame','create:andesite_bars','create:brass_bars','create:copper_bars',
  'create:copycat_base','minecraft:iron_bars','minecraft:mangrove_roots','minecraft:campfire','minecraft:soul_campfire']);
const isTransparent=(s:State)=>transparent.has(s.name)||/^minecraft:(?:waxed_)?(?:(?:exposed|weathered|oxidized)_)?copper_grate$/.test(s.name)
  ||/^[^:]+:.*_leaves$/.test(s.name)||/^[^:]+:.*_fence$/.test(s.name);
// Blocks without a collision shape in vanilla; air flows straight through.
const noCollision=/^minecraft:(?:(?:cave_|void_)?air|water|lava|bubble_column|light|structure_void|fire|soul_fire|(?:soul_|redstone_)?(?:wall_)?torch|redstone_wire|(?:powered_|detector_|activator_)?rail|.*_(?:wall_)?(?:hanging_)?sign|.*_(?:wall_)?banner|.*_button|lever|.*_pressure_plate|tripwire(?:_hook)?|short_grass|grass|tall_grass|fern|large_fern|dead_bush|.*_sapling|vine|cobweb)$/;
const flowers=/^minecraft:(?:dandelion|poppy|blue_orchid|allium|azure_bluet|.*_tulip|oxeye_daisy|cornflower|lily_of_the_valley|wither_rose|torchflower|sunflower|lilac|rose_bush|peony|pink_petals)$/;

// AirCurrent checks fan_transparent on the copied material first. Other materials
// (including solid blocks) use the shape of the host, never the copied model.
function alwaysPass(s:FanState){
  if(isCopycat(s))return !s.copiedMaterial || isTransparent(s.copiedMaterial);
  return noCollision.test(s.name)||flowers.test(s.name)||isTransparent(s)
    ||s.name==='minecraft:snow'&&(s.properties.layers??'1')==='1';
}

export function fanProcessAt(s:State|undefined):FanProcess|undefined{
  if(!s)return;
  const p=s.properties,water=s.name==='minecraft:water'||p.waterlogged==='true',lava=s.name==='minecraft:lava';
  if(water)return 'splashing';
  // BlazeBurnerBlock.HEAT_LEVEL is saved under the state name "blaze" (none, smouldering, fading, kindled, seething).
  const lit=p.lit!=='false';
  if(s.name==='minecraft:soul_fire'||s.name==='minecraft:soul_campfire'&&lit||s.name==='create:lit_blaze_burner'&&p.flame_type==='soul')return 'haunting';
  if(s.name==='minecraft:fire'||s.name==='minecraft:campfire'&&lit||s.name==='create:lit_blaze_burner'&&p.flame_type!=='soul'
    ||s.name==='create:blaze_burner'&&p.blaze==='smouldering')return 'smoking';
  if(lava||s.name==='create:blaze_burner'&&['fading','kindled','seething'].includes(p.blaze))return 'blasting';
}

export function fanAirflow(fan:Block,state:State,speed:number,at:(pos:Pos)=>FanState|undefined,boxesFor?:(s:State)=>Box[]|undefined):FanAirflow|undefined{
  const facing=state.properties.facing;
  if(!speed||!directions[facing])return;
  const sign=directions[facing].find(v=>v!==0)!;
  // The current always occupies the facing side; pulling only reverses the air inside it.
  const flow=speed*sign>0?facing:opposite[facing],pushing=flow===facing,dir=directions[facing];
  const factor=Math.min(Math.abs(speed)/FAN_ARGMAX,1),nominal=FAN_MIN_DISTANCE+(FAN_MAX_DISTANCE-FAN_MIN_DISTANCE)*factor;
  const cell=(i:number)=>fan.pos.map((v,k)=>v+dir[k]*i) as Pos;
  let length=nominal,blocker:Pos|undefined,leavesBlueprint=false,estimated=false;
  for(let i=0;i<nominal;i++){
    const pos=cell(i+1),s=at(pos);
    if(!s){leavesBlueprint=true;continue;}
    if(alwaysPass(s))continue;
    const boxes=fanCollisionBoxes(s,boxesFor);
    if(!boxes){estimated=true;length=i;blocker=pos;break;}
    const depth=shapeDepthAlong(boxes,dir.findIndex(v=>v!==0),sign as 1|-1);
    if(depth===undefined)continue;
    blocker=pos;
    // Create returns immediately for Shapes.block(), but adds 1/32 for a partial shape even at depth zero.
    length=depth===0&&hasFullBox(boxes)?i:Math.min(i+depth+1/32,nominal);
    break;
  }
  const limit=Number.isInteger(length)?length:Math.floor(length)+1;
  const segments:FanSegment[]=[];
  let process:FanProcess|undefined,current:FanSegment|undefined;
  const order=pushing?Array.from({length:limit},(_,i)=>i+1):Array.from({length:limit},(_,i)=>limit-i);
  for(const i of order){
    process=fanProcessAt(at(cell(i)))??process;
    const offset=pushing?i-1:i;
    if(!current)current={from:offset,to:offset,process};
    else if(current.process!==process){current.to=offset;segments.push(current);current={from:offset,to:offset,process};}
  }
  if(current){current.to=pushing?limit:0;segments.push(current);}
  for(const s of segments)if(s.from>s.to)[s.from,s.to]=[s.to,s.from];
  return {side:facing,flow,pushing,nominal,length:Math.max(0,length),blocker,leavesBlueprint,estimated,segments:segments.filter(s=>s.to>s.from)};
}
