import {Matrix4,Vector3} from 'three';
import type {Block,Blueprint,Slice} from './blueprint.ts';import {visible} from './blueprint.ts';
import {plain} from './nbt.ts';import {panelFrame,panelCenter,panelSlots} from './factory-panels.ts';
import type {SavedLink} from './saved-links.ts';import type {Resources} from './resources.ts';import {modelSurfaces,type Surface} from './model-parts.ts';
const vectors={south:[0,1],north:[0,-1],west:[-1,0],east:[1,0]} as const;
type Direction=keyof typeof vectors;
const opposite:Record<Direction,Direction>={south:'north',north:'south',west:'east',east:'west'};
const parity={south:0,north:0,west:1,east:1};
export interface FactoryPath{ends:Block[];surfaces:Surface[];link:SavedLink}
/** FactoryPanelConnection's half-block grid and saved ArrowBending modes. */
export function gridPath(x:number,z:number,mode:number):Direction[]{
 let first=[0,0],last=[Math.floor(x*2+.1),Math.floor(z*2+.1)];
 if(mode>1){const flipX=(x>0)!==(mode%2===1),flipZ=(z>0)!==(mode%2===0),ceil=last.map(v=>Math.ceil(v/2)),floor=last.map(v=>Math.floor(v/2));first=[flipX?floor[0]:ceil[0],flipZ?floor[1]:ceil[1]];last=[flipX?ceil[0]:floor[0],flipZ?ceil[1]:floor[1]];}
 const path:Direction[]=[];let current:Direction|undefined,previous:Direction|undefined;
 for(const travel of [first,last]){const preferZ=mode===4?Math.abs(travel[1])>Math.abs(travel[0]):mode%2===1,order:Direction[]=preferZ?['south','north','west','east']:['west','east','south','north'];
  const distance=(d:Direction)=>Math.abs(travel[0]+vectors[d][0])+Math.abs(travel[1]+vectors[d][1]);
  for(let i=0;i<100&&(travel[0]||travel[1]);i++){for(const d of order){if(previous&&d===opposite[previous])continue;if(!current||distance(d)<distance(current))current=d;}if(!current)break;previous=current;travel[0]+=vectors[current][0];travel[1]+=vectors[current][1];path.push(current);}
 }
 return path;
}
export function pathDisposition(ends:Block[],slice:Slice,hidden:Set<Block>):0|1|2{if(ends.some(b=>hidden.has(b)))return 0;const shown=ends.map(b=>visible(b.pos,slice));return shown.every(Boolean)?1:shown.every(v=>!v)?2:0;}
export function factoryPathSurfaces(bp:Blueprint,links:SavedLink[],res:Resources,notes:Set<string>):FactoryPath[]{
 const out:FactoryPath[]=[],obstacles:Vector3[]=[];let remaining=8192;
 for(const b of bp.blocks){const s=bp.palette[b.state];if(s.name!=='create:factory_gauge')continue;const n=plain(b.nbt)??{};for(const slot of panelSlots)if(n[slot]&&Object.keys(n[slot]).length)obstacles.push(panelCenter(s,slot).add(new Vector3(...b.pos)));}
 for(const link of links){if(link.category!=='factory'||!link.from.block||!link.to.block||!link.to.slot)continue;
  const from=link.from.block,to=link.to.block,state=bp.palette[to.state],source=bp.palette[from.state];if(state.name!=='create:factory_gauge')continue;
  const root=new Matrix4().makeTranslation(...to.pos).multiply(panelFrame(state,link.to.slot)),inverse=root.clone().invert(),sourceSlot=link.from.slot??link.sourceSlot;
  if(!sourceSlot){notes.add('部分仪表外部连接未保存接入槽位，仅在“显示链接”中显示关系。');continue;}
  // The original surface path is planar; do not project a different mounting plane onto this wall.
  const sourcePoint=panelCenter(state,sourceSlot).add(new Vector3(...from.pos)),local=sourcePoint.clone().applyMatrix4(inverse);
  if(Math.abs(local.y-1.5/16)>.01||(source.name==='create:factory_gauge'&&(source.properties.face!==state.properties.face||source.properties.facing!==state.properties.facing))){notes.add('非共面仪表连接保留在“显示链接”中，不虚构贴面走线。');continue;}
  const dx=.25-local.x,dz=.25-local.z,savedMode=link.pathMode,mode=typeof savedMode==='number'&&Number.isInteger(savedMode)&&savedMode>=0&&savedMode<=4?savedMode:-1;
  let path:Direction[]=[];
  for(const actual of mode<0?[0,1,2,3,4]:[mode]){path=gridPath(dx,dz,actual);if(mode>=0||actual===4)break;let x=0,z=0;
   const blocked=path.slice(0,-1).some(d=>{x+=vectors[d][0]*.5;z+=vectors[d][1]*.5;const point=new Vector3(.25+x,1.5/16,.25+z).applyMatrix4(root);return obstacles.some(o=>o.distanceToSquared(point)<(3/16)**2);});if(!blocked)break;
  }
  if(!path.length)continue;
  const travelled=path.reduce((p,d)=>[p[0]+vectors[d][0]*.5,p[1]+vectors[d][1]*.5],[0,0]);
  if(Math.abs(travelled[0]+dx)>.01||Math.abs(travelled[1]+dz)>.01){notes.add('仪表贴面连接过长，未绘制不完整线路；关系仍可在连接信息中查看。');continue;}
  if(path.length>remaining){notes.add('仪表贴面连接超过显示预算，剩余关系仍可在连接信息中查看。');break;}remaining-=path.length;
  const n=(plain(to.nbt)??{})[link.to.slot]??{},display=source.name==='create:display_link',redstone=source.name==='create:redstone_link',support=display||redstone,reverse=support&&(display||source.properties.receiver!=='true');
  const missingAddress=((n.TargetedBy?.length??0)>0||(plain(to.nbt)??{}).Restocker)&&!n.RecipeAddress;
  const color=display?0x3c9852:redstone?(reverse?(n.FilterAmount===0?0x888898:n.Satisfied?0xef0000:0x580101):(n.RedstonePowered?0xef0000:0x580101)):(n.FilterAmount===0||missingAddress||n.RedstonePowered?0x888898:n.Waiting?0x5b3b3b:n.Satisfied?0x9eff7f:n.PromisedSatisfied?0x22afaf:0x3d6ebd);
  const height=display?0:redstone?.5:1+(n.PromisedSatisfied?1:n.Satisfied?0:2),surfaces:Surface[]=[];let x=0,z=0;
  try{path.forEach((d,i)=>{if(!reverse){x+=vectors[d][0]*.5;z+=vectors[d][1]*.5;}const arrow=reverse?i===path.length-1:i===0,model='create:block/factory_gauge/connections/'+(display?'dotted':arrow?'arrow':'line')+'_'+(reverse?d:opposite[d]);
    const transform=root.clone().multiply(new Matrix4().makeTranslation(.25+x,(height+parity[d]*.125)/512,.25+z));
    for(const p of modelSurfaces(res.model(model),{model,transform:Array.from(transform.elements)},res))surfaces.push({...p,color,unlit:true});
    if(reverse){x+=vectors[d][0]*.5;z+=vectors[d][1]*.5;}
   });out.push({ends:[from,to],surfaces,link});
  }catch(e){surfaces.forEach(p=>p.geometry.dispose());notes.add('仪表贴面连接：'+(e as Error).message);}
 }
 if(out.length)notes.add('仪表贴面连线使用原版箭头、实线与虚线，按保存连接和状态静止显示；不计算信号或库存。');
 return out;
}
