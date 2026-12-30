import {BoxGeometry,Euler,Matrix4,Quaternion,Vector3} from 'three';
import type {RecipeBoard} from './recipe-board-data.ts';
import type {Resources} from './resources.ts';
import {chest,modelSurfaces,type Surface} from './model-surfaces.ts';
const radians=(n:number)=>n*Math.PI/180;
export function boardRotation(b:RecipeBoard){
 const horizontalYaw:Record<number,number>={2:180,3:0,4:90,5:270};
 return {pitch:b.facing===0?90:b.facing===1?-90:0,yaw:b.facing<2?(horizontalYaw[b.orientation]===undefined?0:180+horizontalYaw[b.orientation]):horizontalYaw[b.facing]};
}
export function boardFrame(b:RecipeBoard){const {yaw,pitch}=boardRotation(b);return new Matrix4().makeTranslation(...b.pos).multiply(new Matrix4().makeRotationY(radians(-yaw))).multiply(new Matrix4().makeRotationX(radians(pitch)));}
export function boardSupports(b:RecipeBoard){
 const m=boardFrame(b),out:[number,number,number][]=[],start=b.size===3?-1:0;
 for(let y=0;y<b.size;y++)for(let x=0;x<b.size;x++){const p=new Vector3(x+start,y+start,-.5).applyMatrix4(m);out.push([Math.floor(p.x+1e-7),Math.floor(p.y+1e-7),Math.floor(p.z+1e-7)]);}return out;
}
/** `layer0Tint`: colour of a generated item's first layer, as the game tints a potion's liquid. */
export function itemIconSurfaces(id:string,res:Resources,context='gui',layer0Tint?:number):Surface[]{
 const model=res.model(id.replace(':',':item/'));
 let parts:Surface[];
 if(['minecraft:chest','minecraft:trapped_chest','minecraft:ender_chest'].includes(id))parts=chest({name:id,properties:{type:'single',facing:'south'}},res);
 else if(model.generated){
  parts=[];for(let i=0;i<5;i++){if(!model.textures?.['layer'+i])continue;
   parts.push(...modelSurfaces({textures:model.textures,elements:[{from:[0,0,8+i*.01],to:[16,16,8+i*.01],faces:{south:{texture:'#layer'+i,uv:[0,0,16,16]}}}]},{model:''},res).map(p=>({...p,unlit:true,...(i===0&&layer0Tint!==undefined?{color:layer0Tint}:{})})));
  }
 }else parts=modelSurfaces(model,{model:''},res);
 if(!parts.length)throw new Error(`物品图标尚不支持：${id}`);
 const gui=model.display?.[context]??{},rotation=(gui.rotation??[0,0,0]).map(radians),translation=(gui.translation??[0,0,0]).map(n=>n/16),scale=gui.scale??[1,1,1];
 const matrix=new Matrix4().compose(new Vector3(...translation as [number,number,number]),new Quaternion().setFromEuler(new Euler(...rotation as [number,number,number],'XYZ')),new Vector3(...scale as [number,number,number])).multiply(new Matrix4().makeTranslation(-.5,-.5,-.5));
 for(const p of parts)p.geometry.applyMatrix4(matrix);return parts;
}
export function recipeBoardSurfaces(b:RecipeBoard,res:Resources,notes:Set<string>):Surface[]{
 const frame=boardFrame(b),out:Surface[]=[];
 try{
  const paper=frame.clone().multiply(new Matrix4().makeRotationX(Math.PI/2)).multiply(new Matrix4().makeTranslation(b.size===2?0:-.5,-1/32,b.size===2?-1:-.5));
  const model=res.model(`create:entity/crafting_blueprint_${['small','medium','large'][b.size-1]}`);
  for(const p of modelSurfaces(model,{model:''},res)){p.geometry.applyMatrix4(paper);p.unlit=true;out.push(p);}
 }catch(error){notes.add(`配方蓝图板面：${(error as Error).message}`);const g=new BoxGeometry(b.size,b.size,1/16);g.translate(b.size===2?.5:0,b.size===2?.5:0,0);g.applyMatrix4(frame);out.push({geometry:g,texture:'__placeholder__',color:0xff34cb,unlit:true});}
 for(const icon of b.icons)try{
  const offset=b.size===3?-1:0,x=icon.section%b.size+offset,y=Math.floor(icon.section/b.size)+offset;
  const matrix=frame.clone().multiply(new Matrix4().makeTranslation(x,y,1/32+.001)).multiply(new Matrix4().makeScale(.5,.5,1/1024));
  if(icon.secondary)matrix.multiply(new Matrix4().makeTranslation(.325,-.325,1)).multiply(new Matrix4().makeScale(.625,.625,1));
  for(const p of itemIconSurfaces(icon.id,res)){p.geometry.applyMatrix4(matrix);p.unlit=true;out.push(p);}
 }catch(error){notes.add(`配方蓝图图标 ${icon.id}：${(error as Error).message}`);const offset=b.size===3?-1:0,g=new BoxGeometry(icon.secondary?.2:.32,icon.secondary?.2:.32,.001);g.translate(icon.section%b.size+offset+(icon.secondary?.1625:0),Math.floor(icon.section/b.size)+offset-(icon.secondary?.1625:0),.034);g.applyMatrix4(frame);out.push({geometry:g,texture:'__placeholder__',color:0xff34cb,unlit:true});}
 return out;
}
