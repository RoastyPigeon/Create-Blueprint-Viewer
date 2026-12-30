import type {LocalReads} from './debug/local-reads.ts';
import {beltController} from './saved-position.ts';
import {isSail,isTank,isVault} from './block-families.ts';
import type {Block,Blueprint,State} from './blueprint.ts';
import {plain,type Tag} from './nbt.ts';
import {axisOf,directions,opposite} from './neighborhood.ts';

// Which saved blocks a contraption anchor would take along when it assembles.
// Follows Contraption.moveBlock / searchMovedStructure, ChassisBlockEntity and SuperGlueEntity.isGlued
// of Create 6.0.8 (1a1a9a2) and 6.0.10 (ac0c444).
type Pos=Block['pos'];
export interface DynamicStructure {
  anchor:Block;kind:string;members:Block[];
  /** Smallest structure that carries this one's anchor (e.g. the crane carrying the head's bearing). */
  parent?:DynamicStructure;children:DynamicStructure[];
  index:number;
}
export interface DynamicStructures {
  structures:DynamicStructure[];
  /** Innermost structure holding each block. */
  byBlock:Map<Block,DynamicStructure>;
  /** Every block that could assemble a moving structure, including ones with nothing in front. */
  assemblers:Block[];
  /** Every chassis with its glueable faces and what it would take along on its own. */
  chassis:ChassisReach[];
}
export interface ChassisReach {block:Block;faces:string[];range:number;carried:Block[]}
/** LinearChassisBlock / RadialChassisBlock.getGlueableSide: the state property that makes `face` sticky. */
export function glueableSide(s:State,face:string):string|undefined{
  const axis=s.properties.axis;
  if(linearChassis.has(s.name))return axisOf(face)===axis?(directions[face].some(v=>v>0)?'sticky_top':'sticky_bottom'):undefined;
  if(s.name!=='create:radial_chassis'||axisOf(face)===axis)return;
  const map:Record<string,Record<string,string>>={
    x:{north:'sticky_west',south:'sticky_east',up:'sticky_north',down:'sticky_south'},
    y:{north:'sticky_north',south:'sticky_south',east:'sticky_east',west:'sticky_west'},
    z:{up:'sticky_north',down:'sticky_south',east:'sticky_east',west:'sticky_west'}};
  return map[axis]?.[face];
}

const MAX_BLOCKS=2048; // CKinetics.maxBlocksMoved default
const DEFAULT_CHASSIS_RANGE=8; // maxChassisRange 16, initial value max/2
const anchorKinds:Record<string,string>={
  'create:mechanical_bearing':'机械轴承','create:windmill_bearing':'风车轴承','create:clockwork_bearing':'时钟轴承',
  'create:mechanical_piston':'机械活塞','create:sticky_mechanical_piston':'黏性机械活塞',
  'create:rope_pulley':'绳索滑轮','create:elevator_pulley':'电梯滑轮','create:gantry_carriage':'龙门车','create:cart_assembler':'矿车装配站',
};
const linearChassis=new Set(['create:linear_chassis','create:secondary_linear_chassis']);
const isAir=(s:State|undefined)=>!s||/^minecraft:(?:cave_|void_)?air$/.test(s.name);
// StandardBogeyBlock inherits the two axial sticky faces of AbstractBogeyBlock.
function stickyBogeyFace(s:State,face:string){
  return (s.name==='create:small_bogey'||s.name==='create:large_bogey')&&axisOf(face)===(s.properties.axis??'x');
}

const clockwise:Record<string,string>={north:'east',east:'south',south:'west',west:'north'};
function chestPartnerFace(s:State){
  if(s.name!=='minecraft:chest'&&s.name!=='minecraft:trapped_chest')return;
  const side=clockwise[s.properties.facing??'north'];
  if(side&&s.properties.type==='left')return side;
  if(side&&s.properties.type==='right')return opposite[side];
}
/**
 * BlockMovementChecksImpl.isBlockAttachedTowardsFallback: does the block hang on its neighbour in `dir`?
 * Vaults and tanks count as attached to the rest of the same multiblock (ConnectivityHandler.isConnected).
 */
export function attachedTowards(s:State,dir:string,sameMultiblock?:()=>boolean):boolean{
  const id=s.name,p=s.properties,facing=p.facing;
  // Create's floor diodes inherit DiodeBlock, just like vanilla repeaters and comparators.
  if(/^create:(?:pulse_repeater|pulse_extender|pulse_timer|powered_latch|powered_toggle_latch)$/.test(id))return dir==='down';
  if(stickyBogeyFace(s,dir))return true;
  if(isVault(id)||isTank(id))return !!sameMultiblock?.();
  if(/^minecraft:(?:ladder|(?:soul_|redstone_)?wall_torch|.*_wall_sign)$/.test(id))return facing===opposite[dir];
  if(/^(?:minecraft|create):(?:harvester|plough|hand_crank|nozzle|redstone_link)$/.test(id))return facing===opposite[dir];
  if(/_door$/.test(id))return p.half==='lower'&&dir==='up'||dir==='down';
  if(p.face&&/^minecraft:(?:lever|.*_button|grindstone)$/.test(id))return p.face==='ceiling'?dir==='up':p.face==='floor'?dir==='down':facing===opposite[dir];
  if(p.hanging!==undefined&&!/_hanging_sign$/.test(id))return dir===(p.hanging==='true'?'up':'down');
  if(/^minecraft:(?:.*_sign|.*_pressure_plate|flower_pot|potted_.*|repeater|comparator|redstone_wire|.*_carpet|(?:soul_|redstone_)?torch|(?:powered_|detector_|activator_)?rail)$/.test(id))return dir==='down';
  // Sails join neighbours in their own plane.
  if(isSail(id))return !!facing&&axisOf(dir)!==axisOf(facing);
  if(id==='create:sticker'&&p.extended==='true')return facing===dir;
  return false;
}
const sticky=(s:State)=>s.name==='minecraft:slime_block'||s.name==='minecraft:honey_block';
const step=(p:Pos,face:string,n=1)=>p.map((v,i)=>v+directions[face][i]*n) as Pos;
const key=(p:Pos)=>p.join(',');

/** `sameMultiblock` tells whether two vault/tank blocks belong to one multiblock (see multiblocks.ts). */
export function dynamicStructures(bp:Blueprint,sameMultiblock?:(a:Block,b:Block)=>boolean,cache?:LocalReads<Pos>,unit?:(b:Block)=>Block|undefined):DynamicStructures{
  const cells=new Map<string,Block>();for(const b of bp.blocks)if(!isAir(bp.palette[b.state]))cells.set(key(b.pos),b);
  const lookup=(p:Pos)=>cells.get(key(p));
  const stateAt=(p:Pos)=>{const b=at(p);return b&&bp.palette[b.state];};
  const anchors=bp.blocks.filter(b=>anchorKinds[bp.palette[b.state].name]);
  // Contraption.moveBelt: a moved belt segment brings its whole belt (all segments sharing the saved controller).
  const beltChains=new Map<string,Block[]>(),beltKey=new Map<Block,string>();
  for(const b of bp.blocks){
    if(bp.palette[b.state].name!=='create:belt')continue;
    const k=beltController(b);if(!k)continue;
    beltKey.set(b,k);(beltChains.get(k)??beltChains.set(k,[]).get(k)!).push(b);
  }
  const glue=bp.glue??[];
  // A distant belt extension or a changed controller can affect this anchor without touching its face.
  const chains=new Map<string,string>();
  const input=(b:Block)=>{
    const id=bp.palette[b.state].name;
    if(isVault(id)||isTank(id))return unit?.(b)?.pos.join(',')??'';
    const k=beltKey.get(b);
    if(!k)return '';
    if(!chains.has(k))chains.set(k,beltChains.get(k)!.map(part=>key(part.pos)).join(';'));
    return chains.get(k)!;
  };
  const scan=cache?.begin(bp,lookup,input,JSON.stringify(glue.map(g=>[g.min,g.max]))),at=scan?.read??lookup;
  const inGlue=(r:{min:number[];max:number[]},p:Pos)=>p.every((v,i)=>v+.5>r.min[i]&&v+.5<r.max[i]);
  const glued=(a:Pos,b:Pos)=>glue.some(r=>inGlue(r,a)&&inGlue(r,b));
  const range=(b:Block)=>{const v=plain((b.nbt?.value as Record<string,Tag>|undefined)?.ScrollValue);return typeof v==='number'&&v>0?v:DEFAULT_CHASSIS_RANGE;};

  /** One chassis' own pick-up: its glueable faces, range and the cells it takes (ChassisBlockEntity.getIncludedBlockPositions*). */
  function reach(chassis:Block,forced?:string):ChassisReach{
    const s=bp.palette[chassis.state],axis=s.properties.axis as 'x'|'y'|'z',r=range(chassis),carried:Pos[]=[];
    const faces=Object.keys(directions).filter(f=>{const prop=glueableSide(s,f);return !!prop&&s.properties[prop]==='true';});
    if(s.name==='create:radial_chassis'){
      for(const face of faces){
        const frontier=[step(chassis.pos,face)],visited=new Set<string>();
        while(frontier.length){
          const p=frontier.shift()!;if(visited.has(key(p)))continue;
          if(Math.hypot(...p.map((v,i)=>v-chassis.pos[i]))>=r+.5||isAir(stateAt(p)))continue;
          visited.add(key(p));carried.push(p);
          for(const f of Object.keys(directions))if(axisOf(f)!==axis)frontier.push(step(p,f));
        }
      }
    }else for(const face of Object.keys(directions).filter(f=>axisOf(f)===axis)){
      if(forced!==face&&!faces.includes(face))continue;
      for(let i=1;i<=r;i++){const p=step(chassis.pos,face,i);if(isAir(stateAt(p)))break;carried.push(p);}
    }
    return {block:chassis,faces,range:r,carried:carried.map(p=>cells.get(key(p))!).filter(Boolean)};
  }
  function chassisPositions(start:Block,forced:string|undefined){
    const out:Pos[]=[],state=bp.palette[start.state],axis=state.properties.axis;
    if(axis!=='x'&&axis!=='y'&&axis!=='z')return out;
    const group=[start],seen=new Set([key(start.pos)]);
    for(let i=0;i<group.length;i++)for(const face of Object.keys(directions)){
      const next=at(step(group[i].pos,face));if(!next||seen.has(key(next.pos)))continue;
      const s=bp.palette[next.state];
      const same=state.name==='create:radial_chassis'?s.name===state.name&&axisOf(face)===axis:linearChassis.has(state.name)&&s.name===state.name;
      if(same&&s.properties.axis===axis){seen.add(key(next.pos));group.push(next);}
    }
    // Contraption.moveChassis: every attached chassis of the same kind and axis joins too, then adds its own pick-up.
    for(const chassis of group){if(chassis!==start)out.push(chassis.pos);out.push(...reach(chassis,forced).carried.map(b=>b.pos));}
    return out;
  }

  // `fixed` holds the anchor and, for pistons, its poles and head: they stay behind.
  function search(fixed:Set<string>,start:Pos,forced:string|undefined){
    const members:Block[]=[],visited=new Set<string>(fixed),frontier=[start];
    while(frontier.length&&members.length<MAX_BLOCKS){
      const pos=frontier.shift()!,k=key(pos);
      if(visited.has(k))continue;visited.add(k);
      const block=at(pos);if(!block)continue;
      const state=bp.palette[block.state];
      members.push(block);
      // moveBlock queues the partner position; the normal search handles air, fixed and visited cells.
      const partner=chestPartnerFace(state);
      if(partner)frontier.push(step(pos,partner));
      if(linearChassis.has(state.name)||state.name==='create:radial_chassis')frontier.push(...chassisPositions(block,forced));
      if(state.name==='create:belt'){const k=beltKey.get(block);if(k)for(const b of beltChains.get(k)!)frontier.push(b.pos);}
      // Contraption.moveBlock: a cart assembler right below a moved block comes along.
      const below=step(pos,'down');if(stateAt(below)?.name==='create:cart_assembler')frontier.push(below);
      // A bearing or windmill bearing carried along takes its own front block as a sub-structure.
      if((state.name==='create:mechanical_bearing'||state.name==='create:windmill_bearing')&&directions[state.properties.facing])
        frontier.push(step(pos,state.properties.facing));
      for(const face of Object.keys(directions)){
        const next=step(pos,face),other=stateAt(next);
        if(!other||visited.has(key(next)))continue;
        const canStick=(sticky(state)||sticky(other))&&!(sticky(state)&&sticky(other)&&state.name!==other.name);
        // The neighbour hangs on this block (Contraption.moveBlock: isBlockAttachedTowards(neighbour, back towards us)).
        const nb=cells.get(key(next))!;
        const attached=attachedTowards(other,opposite[face],()=>!!sameMultiblock?.(nb,block));
        if(canStick||attached||stickyBogeyFace(state,face)||glued(pos,next)||face===forced)frontier.push(next);
      }
    }
    return members;
  }

  const structures:DynamicStructure[]=[],byBlock=new Map<Block,DynamicStructure>();
  for(const anchor of anchors){
    const state=bp.palette[anchor.state],kind=anchorKinds[state.name],facing=state.properties.facing;
    const prior=scan?.start(anchor);
    if(prior){
      if(prior.length)structures.push({anchor,kind,members:prior.map(p=>lookup(p)!),children:[],index:0});
      continue;
    }
    let start:Pos|undefined,forced:string|undefined;const fixed=new Set([key(anchor.pos)]);
    if(state.name.includes('bearing')||state.name==='create:gantry_carriage'){if(directions[facing])start=step(anchor.pos,facing);}
    // MountedContraption.addToInitialFrontier: a minecart contraption starts on the block above the assembler.
    else if(state.name==='create:cart_assembler')start=step(anchor.pos,'up');
    else if(state.name.includes('piston')){
      if(!directions[facing])continue;
      let p=step(anchor.pos,facing);
      while(/^create:(?:piston_extension_pole|mechanical_piston_head)$/.test(stateAt(p)?.name??'')){fixed.add(key(p));p=step(p,facing);}
      start=p;forced=facing;
    }else{
      let p=step(anchor.pos,'down');
      while(/^create:(?:rope|pulley_magnet|elevator_contact)$/.test(stateAt(p)?.name??'')){fixed.add(key(p));p=step(p,'down');}
      start=p;
    }
    if(!start||isAir(stateAt(start)))continue;
    const members=search(fixed,start,forced);
    if(!members.length)continue;
    if(scan)for(const b of members)scan.record(b.pos);
    structures.push({anchor,kind,members,children:[],index:0});
  }
  scan?.stop();
  const sets=new Map(structures.map(s=>[s,new Set(s.members)]));
  for(const s of structures){
    let best:DynamicStructure|undefined;
    for(const o of structures)if(o!==s&&sets.get(o)!.has(s.anchor)&&(!best||o.members.length<best.members.length))best=o;
    if(best)s.parent=best;
  }
  // Structures may carry each other in a loop (a bearing turning a carriage that in turn carries the
  // bearing). Break each loop at its largest structure, which then counts as top level.
  for(const s of structures){
    const seen:DynamicStructure[]=[];let p:DynamicStructure|undefined=s;
    while(p&&!seen.includes(p)){seen.push(p);p=p.parent;}
    if(!p)continue;
    const loop=seen.slice(seen.indexOf(p));
    loop.reduce((a,b)=>b.members.length>a.members.length?b:a).parent=undefined;
  }
  for(const s of structures)s.parent?.children.push(s);
  // Number top-level first, children right after their parent.
  const ordered:DynamicStructure[]=[];
  const visit=(s:DynamicStructure)=>{ordered.push(s);for(const c of s.children)visit(c);};
  for(const s of structures)if(!s.parent)visit(s);
  ordered.forEach((s,i)=>s.index=i+1);
  for(const s of [...ordered].sort((a,b)=>b.members.length-a.members.length))for(const m of s.members)byBlock.set(m,s);
  const chassis=bp.blocks.filter(b=>linearChassis.has(bp.palette[b.state].name)||bp.palette[b.state].name==='create:radial_chassis').map(b=>reach(b));
  return {structures:ordered,byBlock,assemblers:anchors,chassis};
}
