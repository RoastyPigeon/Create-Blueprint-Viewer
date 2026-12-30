import {Box3,BufferGeometry,Float32BufferAttribute} from 'three';
import type {Block,State} from './blueprint.ts';
import type {Resources} from './resources.ts';
import {plain} from './nbt.ts';
import {modelSurfaces,type Surface} from './model-surfaces.ts';
import {multiblockRoot,sameMultiblock} from './multiblocks.ts';
import {directions,offset,type Neighborhood} from './neighborhood.ts';
import {fluidSurfaces} from './fluids.ts';
import {faceGeometry} from './geometry.ts';
export function readFluid(n:any){n=n?.Fluid??n;const id=n?.FluidName??n?.id,amount=n?.Amount??n?.amount;return typeof id==='string'&&id!=='minecraft:empty'&&Number.isFinite(amount)&&amount>0?{id,amount}:undefined;}
const profiles:Record<string,{texture:string;color:number;opacity:number;emissive?:boolean}>={
 'minecraft:water':{texture:'assets/minecraft/textures/block/water_still.png',color:0x3f76e4,opacity:.7},
 'minecraft:lava':{texture:'assets/minecraft/textures/block/lava_still.png',color:0xffffff,opacity:1,emissive:true},
 'create:honey':{texture:'assets/create/textures/fluid/honey_still.png',color:0xffffff,opacity:1},
 'create:chocolate':{texture:'assets/create/textures/fluid/chocolate_still.png',color:0xffffff,opacity:1},
};
export function fluidBox(id:string,min:number[],max:number[],notes:Set<string>):Surface[]{
 const profile=profiles[id];if(!profile)notes.add(`液体 ${id} 的外观未适配，使用紫色液位占位，不替换成水。`);
 return Object.keys(directions).map(face=>({geometry:faceGeometry({from:min.map(v=>v*16),to:max.map(v=>v*16),faces:{[face]:{texture:'',uv:[0,0,16,16]}}},face,{model:''}),texture:profile?.texture??'__unknown_fluid__',color:profile?.color??0xd44de8,translucent:(profile?.opacity??.6)<1,opacity:profile?.opacity??.6,emissive:profile?.emissive,cullface:face}));
}
export function basinFluids(n:any){return [...(Array.isArray(n.InputTanks)?n.InputTanks:[]),...(Array.isArray(n.OutputTanks)?n.OutputTanks:[])].map(t=>readFluid(t.TankContent)).filter((f):f is NonNullable<typeof f>=>!!f);}
export function containerFluids(s:State,b:Block,world:Neighborhood,notes:Set<string>):Surface[]{
 const n=plain(b.nbt)??{},out:Surface[]=[];
 if(s.name==='create:basin'){
  const fluids=basinFluids(n),total=fluids.reduce((sum,f)=>sum+f.amount,0);if(!total)return out;
  const level=1-(1-Math.min(1,total/2000))**2;let x=.125;
  for(const f of fluids){const end=x+.75*f.amount/total;out.push(...fluidBox(f.id,[x,.125,.125],[end,.125+.75*level,.875],notes));x=end;}
 }
 if(s.name==='create:fluid_tank'||s.name==='create:creative_fluid_tank'){
  const root=multiblockRoot(world,b);if(!root)return out;const data=plain(root.nbt)??{},f=readFluid(data.TankContent);if(!f||data.Window===0)return out;
  const width=Math.max(1,Number(data.Size)||1),height=Math.max(1,Number(data.Height)||1),capacity=width*width*height*8000;
  const fill=s.name==='create:creative_fluid_tank'?1:Math.min(1,f.amount/capacity),top=.3125+(height-.5625)*fill,delta=b.pos.map((v,i)=>v-root.pos[i]);
  const lower=[.0703125,.3125,.0703125],upper=[width-.0703125,top,width-.0703125],min=lower.map((v,i)=>Math.max(0,v-delta[i])),max=upper.map((v,i)=>Math.min(1,v-delta[i]));
  if(min.some((v,i)=>v>=max[i]))return out;
  const parts=fluidBox(f.id,min,max,notes);for(const p of parts){const d=directions[p.cullface!],axis=d.findIndex(v=>v!==0),bound=d[axis]>0?max[axis]:min[axis];if(bound===(d[axis]>0?1:0)&&sameMultiblock(world,b,world.blockAt(offset(b.pos,d))))p.hideAgainst=d;}
  out.push(...parts);notes.add('按保存液量与组合尺寸显示液位（容量采用 Create 默认每格 8 桶；自定义服务端容量尚未导入）。');
 }
 if(out.length)notes.add('容器内液体仅显示保存内容，不推测空容器或模拟流动。');
 return out;
}
// Subtract opaque, axis-aligned model boxes from fluid triangles. UVs are
// interpolated at cut edges; no generated water surface covers slab/stair solids.
type Vertex={p:number[];uv:number[]};
function split(poly:Vertex[],axis:number,value:number,sign:number){
 const inside:Vertex[]=[],outside:Vertex[]=[];if(!poly.length)return {inside,outside};
 const distance=(v:Vertex)=>(v.p[axis]-value)*sign;
 for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],da=distance(a),db=distance(b);(da>=-1e-8?inside:outside).push(a);
  if((da>=-1e-8)!==(db>=-1e-8)){const t=da/(da-db),v={p:a.p.map((n,k)=>n+(b.p[k]-n)*t),uv:a.uv.map((n,k)=>n+(b.uv[k]-n)*t)};inside.push(v);outside.push(v);}
 }return {inside,outside};
}
function subtract(poly:Vertex[],box:Box3){let remaining=poly;const out:Vertex[][]=[];for(let axis=0;axis<3;axis++)for(const side of [1,-1]){const cut=split(remaining,axis,(side===1?box.min:box.max).getComponent(axis),side);if(cut.outside.length>=3)out.push(cut.outside);remaining=cut.inside;if(remaining.length<3)return out;}return out;}
export function waterloggedSurfaces(s:State,b:Block,world:Neighborhood,res:Resources,notes:Set<string>):Surface[]{
 if(s.properties.waterlogged!=='true')return [];
 const water=fluidSurfaces({name:'minecraft:water',properties:{level:'0'}},b,world,res,notes),boxes:Box3[]=[];
 // Leaves/glass intentionally retain a full fluid volume behind cutout/translucency.
 if(!/leaves|glass|ice/.test(s.name))try{
  for(const use of res.uses(s)){if(use.component)continue;const model=res.model(use.model);if(model.loader||model.render_type==='minecraft:translucent')continue;
   for(const e of model.elements??[]){if(e.rotation){notes.add('含水特殊斜面采用保守水面，复杂碰撞形状尚未完全复现。');continue;}
    const parts=modelSurfaces({elements:[e],textures:model.textures},use,res),box=new Box3();for(const p of parts){p.geometry.computeBoundingBox();box.union(p.geometry.boundingBox!);p.geometry.dispose();}if(!box.isEmpty())boxes.push(box);
   }
  }
 }catch{notes.add('含水方块的实体遮挡模型不可用，保留水面。');}
 for(const surface of water){let polygons:Vertex[][]=[];const g=surface.geometry,pos=g.getAttribute('position'),uv=g.getAttribute('uv'),index=g.getIndex()!;
  for(let i=0;i<index.count;i+=3)polygons.push(Array.from({length:3},(_,j)=>{const k=index.getX(i+j);return {p:[pos.getX(k),pos.getY(k),pos.getZ(k)],uv:[uv.getX(k),uv.getY(k)]};}));
  for(const box of boxes)polygons=polygons.flatMap(p=>subtract(p,box));
  const vertices:Vertex[]=[];for(const p of polygons)for(let i=1;i<p.length-1;i++)vertices.push(p[0],p[i],p[i+1]);
  const clipped=new BufferGeometry();clipped.setAttribute('position',new Float32BufferAttribute(vertices.flatMap(v=>v.p),3));clipped.setAttribute('uv',new Float32BufferAttribute(vertices.flatMap(v=>v.uv),2));clipped.setIndex(vertices.map((_,i)=>i));clipped.computeVertexNormals();g.dispose();surface.geometry=clipped;
 }
 notes.add('已叠加保存的含水水面，并裁去普通模型实体部分；不改变含水状态。');
 return water.filter(p=>{if(p.geometry.getAttribute('position').count)return true;p.geometry.dispose();return false;});
}
