import {horizontalDisplayState} from './horizontal-connections.ts';
import {tunnelFlapMask,tunnelFlaps} from './flap-models.ts';
import { chest, entityCube, modelSurfaces, type Surface } from './model-surfaces.ts';
export { chest, entityCube, modelSurfaces, type Surface } from './model-surfaces.ts';
import {filterDisplay,filterDisplayKey} from './filter-display.ts';
import {diodeDisplay} from './diode-display.ts';
import {diodeTicks} from './machine-config.ts';
import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from 'three';
import { Resources, type Model, type ModelUse, type Element } from './resources.ts';
import { transformGeometry } from './geometry.ts';
import type { State, Block } from './blueprint.ts';
import { materialState, directions } from './neighborhood.ts';
export { materialState } from './neighborhood.ts';
import type { Neighborhood } from './neighborhood.ts';
import { connectTextures } from './connected-textures.ts';
import { pipeParts } from './pipe-parts.ts';
import { isFluid,fluidSurfaces } from './fluids.ts';
import { adjacentComponents } from './adjacent-components.ts';
import {beltCasing,beltCoverModels,beltCasingTexture} from './belt-casing.ts';
import {connectMultiblocks} from './multiblocks.ts';
import {detailKey,savedModelUse,mechanismModels,savedItems,chainSurfaces,beltDye} from './saved-details.ts';
import {placedBlock} from './placed-state.ts';
import {containerFluids,waterloggedSurfaces} from './contained-fluids.ts';
import {signTextSurfaces} from './sign-text.ts';

export const intentionallyInvisible = (s: State) => s.name === 'create:crushing_wheel_controller';
const copycat = (s: State) => s.name === 'create:copycat_panel' || s.name === 'create:copycat_step';
export function renderKey(state: State, block: Block) {
  const material = copycat(state)||['create:water_wheel','create:large_water_wheel'].includes(state.name) ? materialState(block) : undefined;
  const flaps=tunnelFlapMask(state,block);
  return `${block.state}${flaps===undefined?'':':flaps='+flaps}:${material ? JSON.stringify([material.name, Object.entries(material.properties).sort()]) : ''}${state.name==='create:belt'?':'+JSON.stringify(beltCasing(block)):''}:${detailKey(state,block)}:${diodeTicks(state,block)??''}:${filterDisplayKey(state,block)}`;
}
// SignRenderer's 64 x 32 atlas and 2/3 render scale, including the wall offset.
// Text remains available in the original block-entity data; no font substitution.
function sign(state:State,res:Resources):Surface[]{
  const wall=state.name.includes('_wall_'),hanging=state.name.endsWith('_hanging_sign');
  const wood=state.name.slice(10).replace(/_(wall_)?(hanging_)?sign$/,''),texture=`minecraft:entity/signs/${hanging?'hanging/':''}${wood}`;
  const use:ModelUse={model:'',y:wall?({south:0,west:90,north:180,east:270}[state.properties.facing]??0):Number(state.properties.rotation??0)*22.5};
  const box=(from:number[],size:number[],u:number,v:number):Element=>{
    const [x,y,z]=size,uv:Record<string,number[]>={west:[u,v+z,u+z,v+z+y],north:[u+z,v+z,u+z+x,v+z+y],east:[u+z+x,v+z,u+2*z+x,v+z+y],south:[u+2*z+x,v+z,u+2*z+2*x,v+z+y],up:[u+z,v,u+z+x,v+z],down:[u+z+x,v,u+z+2*x,v+z]};
    // ModelPart's negative Y/Z scale makes its north polygon the visible south face.
    [uv.north,uv.south]=[uv.south,uv.north];
    const faces=Object.fromEntries(Object.entries(uv).map(([d,a])=>[d,{texture:'#sign',uv:a.map((n,i)=>n/(i%2?2:4))}]));
    if(hanging)return {from,to:from.map((n,i)=>n+size[i]),faces};
    const low=[8+from[0]*2/3,8-(from[1]+y)*2/3-(wall?5:0),8-(from[2]+z)*2/3-(wall?7:0)];
    return {from:low,to:low.map((n,i)=>n+size[i]*2/3),faces};
  };
  if(hanging){
    // The hanging sign's 64x32 atlas has a separate board, support bar and two chain layouts.
    const elements=[box([1,0,7],[14,10,2],0,12)];
    if(wall)elements.push(box([0,14,6],[16,2,4],0,0));
    const chain=(x:number,width:number,u:number,angle:number):Element=>({
      from:[x-width/2,10,8],to:[x+width/2,16,8],
      rotation:{axis:'y',angle,origin:[x,10,8]},
      faces:{south:{texture:'#sign',uv:[u/4,3,(u+width)/4,6]}}
    });
    if(!wall&&state.properties.attached==='true')elements.push(chain(8,12,14,0));
    else for(const x of [3,13])elements.push(chain(x,3,0,45),chain(x,3,6,-45));
    return modelSurfaces({textures:{sign:texture},elements},use,res);
  }
  return modelSurfaces({textures:{sign:texture},elements:[box([-12,-14,-1],[24,12,2],0,0),...wall?[]:[box([-1,-2,-1],[2,14,2],0,14)]]},use,res);
}

// BedRenderer rotates the entire ModelPart (including its unfolded texture) onto its back.
function bed(state:State,res:Resources):Surface[]{
  const head=state.properties.part==='head';
  const use={model:'',y:({north:0,east:90,south:180,west:270}[state.properties.facing]??0)};
  const texture=res.texture({},'minecraft:entity/bed/'+state.name.slice(10,-4));
  const base=new Matrix4().makeTranslation(0,9/16,0).multiply(new Matrix4().makeRotationX(Math.PI/2));
  function box(x:number,y:number,z:number,w:number,h:number,d:number,u:number,v:number,local=new Matrix4()):Surface{
    const corners=[[w,0,0],[w,h,0],[0,h,0],[0,0,d],[w,0,d],[w,h,d],[0,h,d],[0,0,0]];
    const pos:number[]=[],uv:number[]=[],indices:number[]=[];
    function quad(ids:number[],left:number,top:number,right:number,bottom:number){
      const start=pos.length/3;
      for(const i of ids){const [dx,dy,dz]=corners[i];pos.push((x+dx)/16,(y+dy)/16,(z+dz)/16);}
      for(const [a,b] of [[right,top],[left,top],[left,bottom],[right,bottom]])uv.push((u+a)/64,1-(v+b)/64);
      indices.push(start,start+1,start+2,start,start+2,start+3);
    }
    quad([4,3,7,0],d,0,d+w,d);quad([1,2,6,5],d+w,d,d+2*w,0);
    quad([7,3,6,2],0,d,d,d+h);quad([0,7,2,1],d,d,d+w,d+h);
    quad([4,0,1,5],d+w,d,2*d+w,d+h);quad([3,4,5,6],2*d+w,d,2*d+2*w,d+h);
    const g=new BufferGeometry();g.setAttribute('position',new Float32BufferAttribute(pos,3));
    g.setAttribute('uv',new Float32BufferAttribute(uv,2));g.setIndex(indices);
    g.applyMatrix4(base.clone().multiply(local));
    return {texture,geometry:transformGeometry(g,use)};
  }
  function leg(x:number,angle:number,row:number){
    const pose=new Matrix4().makeRotationZ(angle).multiply(new Matrix4().makeRotationX(Math.PI/2));
    return box(x,6,head?0:-16,3,3,3,50,row,pose);
  }
  return [box(0,0,0,16,16,6,0,head?0:22),leg(0,head?Math.PI/2:0,head?6:0),
    leg(-16,head?Math.PI:1.5*Math.PI,head?18:12)];
}

// Crop full cube material faces into the same 2/4 pieces used by Create's copycat models.
// Interpolate UVs while cropping, so borders are retained instead of stretching a cube.
function copied(state:State,block:Block|undefined,res:Resources,world?:Neighborhood,notes=new Set<string>(),ctWorld=world):Surface[] {
  const material=materialState(block)??{name:'create:copycat_base',properties:{}};
  if(state.name==='create:copycat_panel'){
    const uses=res.uses(material);
    if(material.name.endsWith('_trapdoor'))return uses.flatMap(use=>modelSurfaces(res.model(use.model),use,res));
    if(material.name==='minecraft:iron_bars'||/^create:(andesite|brass|copper)_bars$/.test(material.name)){
      const source=res.model(uses[0].model),body=res.texture(source,'#particle');
      const rim=source.textures?.edge?res.texture(source,'#edge'):body;
      const bars=res.uses({name:'create:copycat_bars',properties:{facing:state.properties.facing}});
      return bars.flatMap(use=>modelSurfaces(res.model(use.model),use,res)).map(part=>{
        const vertical=state.properties.facing==='up'||state.properties.facing==='down';
        const top=Math.abs(part.geometry.getAttribute('normal').getY(0))>.99;
        return {...part,frontOnly:true,texture:!vertical&&top?rim:body};
      });
    }
  }
  const templates:Surface[]=[];
  try {
    for(const use of res.uses(material)) {
      const model=res.model(use.model);
      if(model.loader || model.elements?.length!==1 || model.elements[0].rotation || model.elements[0].from.some(v=>v!==0) || model.elements[0].to.some(v=>v!==16)) throw new Error(`伪装材质暂不支持此形状：${material.name}`);
      templates.push(...modelSurfaces(model,use,res));
    }
    if(block&&ctWorld)connectTextures(material,block,ctWorld,templates,res,notes);
    const n=directions[state.properties.facing??(state.name.endsWith('panel')?'up':'south')],axis=n.findIndex(v=>v!==0),sign=n[axis];
    const pieces:{min:number[];max:number[];offset:number[];skip:number[][]}[]=[];
    if(state.name.endsWith('panel')) {
      for(const front of [true,false]) {
        const min=[0,0,0],max=[1,1,1],offset=[0,0,0];
        if(sign>0){min[axis]=front?0:14/16;max[axis]=front?1/16:1;}else{min[axis]=front?15/16:0;max[axis]=front?1:2/16;}
        offset[axis]=front?0:-sign*13/16;
        pieces.push({min,max,offset,skip:[n.map(v=>v*(front?1:-1))]});
      }
    }else{
      const upper=state.properties.half==='top';
      for(const top of [true,false])for(const front of [true,false]){
        const min=[0,top?.75:0,0],max=[1,top?1:.25,1],offset=[0,0,0];
        if(sign>0){min[axis]=front?0:.75;max[axis]=front?.25:1;}else{min[axis]=front?.75:0;max[axis]=front?1:.25;}
        if(front)offset[axis]=sign*.5;
        if(top!==upper)offset[1]=upper?.5:-.5;
        pieces.push({min,max,offset,skip:[n.map(v=>v*(front?1:-1)),[0,top?-1:1,0]]});
      }
    }
    const out:Surface[]=[];
    for(const template of templates)for(const piece of pieces){
      const normal=new Vector3().fromBufferAttribute(template.geometry.getAttribute('normal'),0);
      if(piece.skip.some(s=>normal.dot(new Vector3(...s as [number,number,number]))>.99))continue;
      const g=template.geometry.clone(),p=g.getAttribute('position'),uv=g.getAttribute('uv');
      const origin=new Vector3().fromBufferAttribute(p,0),a=new Vector3().fromBufferAttribute(p,1).sub(origin),b=new Vector3().fromBufferAttribute(p,2).sub(origin);
      const u0=uv.getX(0),v0=uv.getY(0),ua=uv.getX(1)-u0,va=uv.getY(1)-v0,ub=uv.getX(2)-u0,vb=uv.getY(2)-v0;
      for(let i=0;i<p.count;i++){
        const point=new Vector3().fromBufferAttribute(p,i).clamp(new Vector3(...piece.min as [number,number,number]),new Vector3(...piece.max as [number,number,number]));
        const delta=point.clone().sub(origin),s=delta.dot(a)/a.lengthSq(),t=delta.dot(b)/b.lengthSq();
        uv.setXY(i,u0+ua*s+ub*t,v0+va*s+vb*t);point.add(new Vector3(...piece.offset as [number,number,number]));p.setXYZ(i,point.x,point.y,point.z);
      }
      out.push({...template,geometry:g});
    }
    return out;
  } finally {templates.forEach(p=>p.geometry.dispose());}
}
function baseBlockSurfaces(state:State,res:Resources,notes:Set<string>,block?:Block,world?:Neighborhood,ctWorld=world):Surface[]{
  if(intentionallyInvisible(state)){notes.add('粉碎轮控制器在游戏中不可见；已保留结构数据。');return [];}
  const out:Surface[]=[];
  try {
    if(/^minecraft:[a-z_]+_bed$/.test(state.name))return bed(state,res);
    if(isFluid(state)&&block&&world)return fluidSurfaces(state,block,world,res,notes);
    if(/^minecraft:.*_sign$/.test(state.name)){notes.add('已显示告示牌正反面保存文字；字体使用本机中文字体，未执行文字中的点击事件。');return sign(state,res);}
    if(['minecraft:chest','minecraft:trapped_chest'].includes(state.name)) {notes.add('箱子以关闭姿态显示，不显示内容物。');return chest(state,res);}
    if(copycat(state)) {notes.add('按保存的伪装材质裁切，已接入支持材质的连接纹理。');return copied(state,block,res,world,notes,ctWorld);}
    if(state.name==='create:belt'&&state.properties.casing==='true'&&!['NONE','ANDESITE','BRASS'].includes(beltCasing(block).casing))notes.add('蓝图未给出可识别的包壳类型，按基础模型显示。');
    const display=block&&world?horizontalDisplayState(state,block,world,notes):state;
    const body=res.uses(display,notes);
    const uses=[...body,...(block?tunnelFlaps(state,block,body,res,notes):[]),...(state.name==='create:belt'?beltCoverModels(state,block):[]),...(block&&world?[...pipeParts(state,block,world),...adjacentComponents(state,block,world)]:[])];
    if(!uses.length)throw new Error('未找到匹配当前属性的模型');
    for(const original of uses)try{
      const use=savedModelUse(state,original,block&&placedBlock(state,block),res);
      let model=res.model(use.model);
      if(use.model==='create:block/water_wheel/wheel'||use.model.startsWith('create:block/large_water_wheel/')){
        const wood=materialState(block)?.name??'minecraft:spruce_planks';
        const [ns,planks]=wood.split(':');
        const species=planks.replace(/_planks$/,'');
        const textures={...model.textures};
        for(const [key,names] of Object.entries({planks:[planks],log:[species+'_log',species+'_stem',species+'_block'],log_top:[species+'_log_top',species+'_stem_top',species+'_block_top']})){
          const name=names.find(n=>res.files.has('assets/'+ns+'/textures/block/'+n+'.png'));
          if(name)textures[key]=ns+':block/'+name;
        }
        model={...model,textures};
      }
      const surfaces=modelSurfaces(model,use,res);
      if(state.name==='create:belt'&&!use.component)for(const surface of surfaces)surface.texture=beltCasingTexture(surface.texture,block);
      out.push(...surfaces);
    }catch(error){notes.add(`${original.model}：${(error as Error).message}`);}
  }catch(error){notes.add((error as Error).message);}
  if(block&&world){connectTextures(state,block,ctWorld!,out,res,notes);connectMultiblocks(state,block,world,out,res,notes);}
  return out;
}
/** `ctWorld`: the blocks connected textures look at, when some are hidden or cut away. */
export function blockSurfaces(state:State,res:Resources,notes:Set<string>,block?:Block,world?:Neighborhood,ctWorld=world):Surface[]{
 state=res.displayState(state,notes);
 const alias=res.displayAlias(state);if(alias)notes.add(`按附属官方旧名称映射显示 ${alias}；原始方块 ID 与数据保持不变，未转换蓝图。`);
 const out=baseBlockSurfaces(state,res,notes,block,world,ctWorld);
 // Show the active lamp at full texture brightness even on its shaded faces.
 if(state.name==='minecraft:redstone_lamp'&&state.properties.lit==='true')for(const surface of out)surface.unlit=true;
 if(!block)return out;
 // Factory panels include a reversed-height inset: its gray underside sits above the
 // pale front. Match Create back-face culling or that underside occludes/z-fights it.
 for(const use of mechanismModels(state,block,notes,world))try{const surfaces=modelSurfaces(res.model(use.model),use,res);if(state.name==='create:factory_gauge'||state.name==='create:package_frogport')for(const surface of surfaces)surface.frontOnly=true;out.push(...surfaces);}catch(e){notes.add(`${use.model}：${(e as Error).message}`);}
 out.push(...signTextSurfaces(state,block));if(out.length)out.push(...diodeDisplay(state,block),...filterDisplay(state,block,res,notes,out,world));
 const empty=placedBlock(state,block);
 try{out.push(...savedItems(state,empty,res,notes));}catch(e){notes.add(`保存内容显示失败：${(e as Error).message}`);}
 if(state.name==='create:belt')beltDye(out,block,res,notes);
 if(world){out.push(...waterloggedSurfaces(state,block,world,res,notes),...(state.name==='create:fluid_tank'?[]:containerFluids(state,empty,world,notes)));try{out.push(...chainSurfaces(state,block,world,res,notes));}catch(e){notes.add(`链条显示失败：${(e as Error).message}`);}}
 return out;
}
