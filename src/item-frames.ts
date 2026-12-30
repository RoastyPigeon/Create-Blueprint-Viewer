import {BoxGeometry,Matrix4,Vector3} from 'three';
import type {ItemFrame} from './item-frame-data.ts';
import type {Block} from './blueprint.ts';
import {savedItemSurfaces} from './saved-item-surfaces.ts';
import {modelSurfaces,type Surface} from './model-parts.ts';
import type {Resources} from './resources.ts';

const normals=[[0,-1,0],[0,1,0],[0,0,-1],[0,0,1],[-1,0,0],[1,0,0]];
// Vanilla ItemFrameRenderer translates from the saved entity center to the center of its cell.
function frameMatrix(frame:ItemFrame){
  const normal=normals[frame.facing],center=new Vector3(...frame.pos).addScaledVector(new Vector3(...normal),15/32);
  const pitch=[90,-90,0,0,0,0][frame.facing],yaw=[180,180,0,180,90,-90][frame.facing];
  return new Matrix4().makeTranslation(center.x,center.y,center.z)
    .multiply(new Matrix4().makeRotationX(pitch*Math.PI/180)).multiply(new Matrix4().makeRotationY(yaw*Math.PI/180));
}
export function frameSupport(frame:ItemFrame):Block['pos'] {
  return frame.pos.map((v,i)=>Math.floor(v-normals[frame.facing][i]*.5)) as Block['pos'];
}
function placeholder(width:number,height:number,depth:number,m:Matrix4):Surface{
  const g=new BoxGeometry(width,height,depth);g.applyMatrix4(m);return {geometry:g,texture:'__placeholder__',color:0xff34cb};
}
export function itemFrameSurfaces(frame:ItemFrame,res:Resources,notes:Set<string>){
  const out:Surface[]=[],base=frameMatrix(frame),map=frame.item?.id==='minecraft:filled_map';
  if(!frame.invisible){
    const modelId='minecraft:block/'+(frame.glow?'glow_item_frame':'item_frame')+(map?'_map':'');
    try{
      const matrix=base.clone().multiply(new Matrix4().makeTranslation(-.5,-.5,-.5));
      for(const p of modelSurfaces(res.model(modelId),{model:modelId},res)){p.geometry.applyMatrix4(matrix);out.push(p);}
    }catch(error){
      const m=base.clone().multiply(new Matrix4().makeTranslation(0,0,15/32));
      out.push(placeholder(.75,.75,1/16,m));notes.add(`物品展示框：${(error as Error).message}`);
    }
  }
  if(!frame.item)return out;
  const item=frame.item,icon=base.clone().multiply(new Matrix4().makeTranslation(0,0,frame.invisible ? .5 : 7/16))
    .multiply(new Matrix4().makeRotationZ(frame.rotation*Math.PI/4)).multiply(new Matrix4().makeScale(.5,.5,.5));
  try{
    const parts=savedItemSurfaces(item,res,'fixed',notes);
    for(const p of parts){
      p.geometry.applyMatrix4(icon);p.unlit=frame.glow;
      out.push(p);
    }
  }catch(error){notes.add(`展示框物品 ${item.id}：${(error as Error).message}`);out.push(placeholder(.32,.32,.008,icon));}
  if(map)notes.add('地图展示框使用地图物品图标；地图画面需要世界存档中的地图数据。');
  return out;
}
