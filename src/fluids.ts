import { BufferGeometry,Float32BufferAttribute } from 'three';
import type { State, Block } from './blueprint.ts';
import { Neighborhood,offset } from './neighborhood.ts';
import type { Surface } from './model-surfaces.ts';
import type { Resources } from './resources.ts';
export const isFluid=(s:State)=>s.name==='minecraft:water'||s.name==='minecraft:lava';
export const PREVIEW_WATER_COLOR=0x3f76e4;
export const fluidKind=(s:State)=>isFluid(s)?s.name:s.properties.waterlogged==='true'?'minecraft:water':'';
export function ownHeight(s:State){const level=Number(s.properties.level??0);return (level>=8?8:8-level)/9;}
export function fluidSurfaces(state:State,block:Block,world:Neighborhood,res:Resources,notes:Set<string>):Surface[]{
  const water=state.name==='minecraft:water',kind=state.name;
  const solid=(s:State)=>{
    if(s.name==='minecraft:air'||isFluid(s))return false;
    try{return res.uses(s).some(use=>res.model(use.model).elements?.some(e=>!e.rotation&&e.from.every(v=>v===0)&&e.to.every(v=>v===16)))}catch{return false;}
  };
  const height=(pos:number[])=>{
    const s=world.at(pos);
    if(fluidKind(s)===kind)return fluidKind(world.at(offset(pos,[0,1,0])))===kind?1:ownHeight(s);
    return solid(s)?-1:0;
  };
  const base=height(block.pos);
  const corner=(x:number,z:number)=>{
    const a=height(offset(block.pos,[x,0,0])),b=height(offset(block.pos,[0,0,z]));
    if(base>=1||a>=1||b>=1)return 1;
    const values=[base,a,b];
    if(a>0||b>0){const diagonal=height(offset(block.pos,[x,0,z]));if(diagonal>=1)return 1;values.push(diagonal);}
    let sum=0,weight=0;for(const v of values)if(v>=0){const w=v>=.8?10:1;sum+=v*w;weight+=w;}return sum/weight;
  };
  const nw=corner(-1,-1),sw=corner(-1,1),ne=corner(1,-1),se=corner(1,1);
  const out:Surface[]=[],texture=(flow:boolean)=>`assets/minecraft/textures/block/${water?'water':'lava'}_${flow?'flow':'still'}.png`;
  const quad=(points:number[][],uv:number[][],flow=false)=>{
    const geometry=new BufferGeometry();geometry.setAttribute('position',new Float32BufferAttribute(points.flat(),3));geometry.setAttribute('uv',new Float32BufferAttribute(uv.map(([u,v])=>[u,1-v]).flat(),2));geometry.setIndex([0,1,2,2,1,3]);geometry.computeVertexNormals();
    out.push({geometry,texture:texture(flow),color:water?PREVIEW_WATER_COLOR:0xffffff,translucent:water,opacity:water?.7:1,emissive:!water});
  };
  quad([[0,nw-.001,0],[0,sw-.001,1],[1,ne-.001,0],[1,se-.001,1]],[[0,0],[0,1],[1,0],[1,1]]);
  quad([[0,.001,1],[0,.001,0],[1,.001,1],[1,.001,0]],[[0,1],[0,0],[1,1],[1,0]]);
  for(const [a,b] of [[[0,nw,0],[1,ne,0]],[[1,se,1],[0,sw,1]],[[0,sw,1],[0,nw,0]],[[1,ne,0],[1,se,1]]])
    quad([a,[a[0],0,a[2]],b,[b[0],0,b[2]]],[[0,(1-a[1])/2],[0,.5],[.5,(1-b[1])/2],[.5,.5]],true);
  // Shared liquid faces are hidden only while the neighbouring liquid is visible.
  // Slice/hide can expose them without modifying liquid levels or rebuilding the blueprint.
  const sides=[[0,1,0],[0,-1,0],[0,0,-1],[0,0,1],[-1,0,0],[1,0,0]];
  out.forEach((surface,i)=>{if(fluidKind(world.at(offset(block.pos,sides[i])))===kind)surface.hideAgainst=sides[i];});
  notes.add('按保存液位与周围方块生成静态液面；不模拟流动。水使用固定颜色，未读取生物群系。');
  return out;
}
