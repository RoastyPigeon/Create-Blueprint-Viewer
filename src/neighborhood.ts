import { isAir,type Blueprint,type Block,type State } from './blueprint.ts';
import { plain } from './nbt.ts';
export const isCopycat=(s:State)=>s.name==='create:copycat_panel'||s.name==='create:copycat_step';
export function materialState(block?:Block):State|undefined {
  const m=plain(block?.nbt)?.Material;
  return m&&typeof m.Name==='string'?{name:m.Name,properties:m.Properties??{}}:undefined;
}
// [块] 方向表
// 负责: 六个面的向量、顺序、反面和所在轴
// 接入: `directions`、`sides`、`opposite`、`axisOf`、`offset`
// 别用于: 只在平面内转动的模型朝向（collision-boxes、factory-paths 的二维向量）
// 关键词: 朝向 相反方向 面序号 轴
export const directions:Record<string,[number,number,number]>={down:[0,-1,0],up:[0,1,0],north:[0,0,-1],south:[0,0,1],west:[-1,0,0],east:[1,0,0]};
/** Direction.values() order: what saved side numbers and exported side bits count by. */
export const sides=Object.keys(directions);
export const opposite:Record<string,string>={down:'up',up:'down',north:'south',south:'north',west:'east',east:'west'};
export const axisOf=(d:string)=>d==='up'||d==='down'?'y':d==='east'||d==='west'?'x':'z';
export const offset=(p:number[],v:number[])=>p.map((n,i)=>n+v[i]) as Block['pos'];
const air:State={name:'minecraft:air',properties:{}};
// Signed coordinates around a blueprint are common in edit previews. Keep them
// distinct from out-of-bounds lookups and fractional entity positions.
export function gridKey(p:readonly number[]){
 const [x,y,z]=p;
 if((x|0)!==x||(y|0)!==y||(z|0)!==z||x< -8192||x>=8192||y< -8192||y>=8192||z< -8192||z>=8192)return p.join(',');
 return x+16384*(z+16384*y);
}
export class Neighborhood {
  private blocks:Map<number|string,Block>;
  blueprint:Blueprint;
  constructor(blueprint:Blueprint){this.blueprint=blueprint;this.blocks=new Map();for(const b of blueprint.blocks)this.blocks.set(gridKey(b.pos),b);}
  at(pos:number[]):State{const b=this.blocks.get(gridKey(pos));return b?this.blueprint.palette[b.state]:air;}
  blockAt(pos:number[]){return this.blocks.get(gridKey(pos));}
  signature(pos:number[]):string{const values=[];for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)for(let x=-1;x<=1;x++){const b=this.blockAt(offset(pos,[x,y,z])),m=b&&isCopycat(this.blueprint.palette[b.state])?materialState(b):undefined;values.push([b?.state??-1,m?[m.name,Object.entries(m.properties).sort()]:null]);}return JSON.stringify(values);}
}
// Create CopycatPanelBlock/CopycatStepBlock connectivity filtering before material lookup.
function occluded(s:State,t:State,face:string){
  if(s.name!==t.name)return false;
  const f=s.properties.facing,g=t.properties.facing;
  if(s.name.endsWith('step')){
    if(s.properties.half!==t.properties.half)return axisOf(face)==='y'&&(face==='up')===(s.properties.half==='top');
    if(axisOf(face)==='y')return false;
  }
  return g===opposite[f]&&face===f||g===f&&axisOf(face)!==axisOf(f);
}
export function textureNeighbor(world:Neighborhood,from:number[],to:number[],face:string):State{
  const s=world.at(from),t=world.at(to),f=s.properties.facing;
  if(isCopycat(s)){
    const diff=from.map((n,i)=>n-to[i]),axis=directions[f].findIndex(n=>n!==0),coord=diff[axis],sign=directions[f][axis];
    let allowed=false;
    if(s.name.endsWith('panel'))allowed=!(diff.every((n,i)=>n===-directions[f][i]))&&(s.name!==t.name?coord!==-sign:occluded(s,t,f)||f===t.properties.facing&&coord===0);
    else allowed=!diff.every((n,i)=>n===directions[f][i])&&s.name===t.name&&(diff[1]!==0?occluded(t,s,diff[1]>0?'up':'down'):occluded(s,t,f)||f===t.properties.facing&&s.properties.half===t.properties.half&&coord===0);
    if(!allowed)return air;
  }
  if(!isCopycat(t))return t;
  if(t.name.endsWith('panel')){
    const tf=t.properties.facing,axis=directions[tf].findIndex(n=>n!==0),coord=to[axis]-from[axis];
    if(s.name!==t.name?tf!==opposite[face]:tf===opposite[s.properties.facing]&&!(coord!==0&&coord===directions[tf][axis]))return air;
  }else {
    if(s.name!==t.name)return air;
    const tf=t.properties.facing,axis=directions[tf].findIndex(n=>n!==0),coord=to[axis]-from[axis];
    if(t.properties.half!==s.properties.half?to[1]===from[1]:tf===opposite[s.properties.facing]&&!(coord!==0&&coord!==directions[tf][axis]))return air;
  }
  return materialState(world.blockAt(to))??air;
}
export class Visibility {
  hidden=new Set<Block>();
  private history:Block[][]=[];
  hide(blocks:Block[]){const added=blocks.filter(b=>!this.hidden.has(b));if(!added.length)return;added.forEach(b=>this.hidden.add(b));this.history.push(added);}
  hideAligned(bp:Blueprint,anchor:Block,kind:'layer'|'column',axis:0|1|2){
    const first=(axis+1)%3,second=(axis+2)%3;
    const matches=bp.blocks.filter(({state,pos})=>!isAir(bp.palette[state])&&(kind==='layer'
      ?pos[axis]===anchor.pos[axis]
      :pos[first]===anchor.pos[first]&&pos[second]===anchor.pos[second]));
    this.hide(matches);
  }
  show(blocks:Block[]){blocks.forEach(b=>this.hidden.delete(b));}
  undo(){this.history.pop()?.forEach(b=>this.hidden.delete(b));}
  clear(){this.hidden.clear();this.history=[];}
}
