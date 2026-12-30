import {BoxGeometry,Matrix4} from 'three';
import {visible,type Block,type Blueprint,type Slice} from './blueprint.ts';
import type {DroppedItem,Minecart} from './blueprint-entities.ts';
import {frameSupport,itemFrameSurfaces} from './item-frames.ts';
import {boardSupports,recipeBoardSurfaces} from './recipe-boards.ts';
import {entityCube,modelSurfaces,type Surface} from './model-parts.ts';
import type {Resources} from './resources.ts';
import type {Neighborhood} from './neighborhood.ts';
import {savedItemSurfaces} from './saved-item-surfaces.ts';

const radians=(v:number)=>v*Math.PI/180;
const cell=(pos:Block['pos'])=>pos.map(Math.floor) as Block['pos'];
function droppedSurfaces(drop:DroppedItem,res:Resources,notes:Set<string>):Surface[]{
  const {pos,item}=drop;
  let parts:Surface[],flat:boolean,groundScale:number;
  try{
    const model=res.model(item.id.replace(':',':item/'));
    parts=savedItemSurfaces(item,res,'ground',notes);flat=!!model.generated;groundScale=model.display?.ground?.scale?.[1]??1;
  }catch(error){
    notes.add(`掉落物 ${item.id}：${(error as Error).message}`);
    const geometry=new BoxGeometry(.25,.25,.25);geometry.translate(pos[0],pos[1]+.15,pos[2]);
    return [{geometry,texture:'__placeholder__',color:0xff34cb}];
  }
  // Vanilla stack-count thresholds; the offsets and angle are held still for the preview.
  const copies=1+[1,16,32,48].filter(limit=>item.count>limit).length;
  const spread=[[0,0,0],[-.08,.035,.055],[.085,.045,-.075],[.04,.1,.09],[-.055,.12,-.08]];
  const matrix=new Matrix4().makeTranslation(pos[0],pos[1]+.1+.25*groundScale,pos[2]).multiply(new Matrix4().makeRotationY(radians(drop.yaw)));
  const out:Surface[]=[];
  for(let i=0;i<copies;i++){
    const [x,y,z]=spread[i];
    const local=matrix.clone().multiply(new Matrix4().makeTranslation(x,y,flat?(i-(copies-1)/2)*.09375:z));
    for(const p of parts){
      const geometry=i===copies-1?p.geometry:p.geometry.clone();geometry.applyMatrix4(local);out.push({...p,geometry});
    }
  }
  return out;
}

function cartSurfaces(cart:Minecart,res:Resources):Surface[]{
  const [x,y,z]=cart.pos,part=(base:boolean,offsetX:number,offsetZ:number,yaw:number)=>{
    const element=base?entityCube([-10,-8,-1],[20,16,2],0,10,'#cart',32):entityCube([-8,-9,-1],[16,8,2],0,0,'#cart',32);
    const matrix=new Matrix4().makeTranslation(x,y+.375,z)
      .multiply(new Matrix4().makeRotationY(radians(180-cart.yaw))).multiply(new Matrix4().makeRotationZ(radians(-cart.pitch)))
      .multiply(new Matrix4().makeScale(-1,-1,1)).multiply(new Matrix4().makeTranslation(offsetX/16,4/16,offsetZ/16))
      .multiply(base?new Matrix4().makeRotationX(Math.PI/2):new Matrix4().makeRotationY(radians(yaw)));
    const parts=modelSurfaces({textures:{cart:'minecraft:entity/minecart'},elements:[element]},{model:''},res);
    for(const p of parts)p.geometry.applyMatrix4(matrix);
    return parts;
  };
  return [...part(true,0,0,0),...part(false,-9,0,270),...part(false,9,0,90),...part(false,0,-7,180),...part(false,0,7,0)];
}

export function* entitySurfaces(bp:Blueprint,res:Resources,notes:Set<string>){
  for(const b of bp.recipeBoards??[])yield {surfaces:recipeBoardSurfaces(b,res,notes),supports:boardSupports(b)};
  for(const f of bp.itemFrames??[])yield {surfaces:itemFrameSurfaces(f,res,notes),supports:[frameSupport(f)]};
  for(const d of bp.droppedItems??[])yield {surfaces:droppedSurfaces(d,res,notes),supports:[cell(d.pos)]};
  for(const c of bp.minecarts??[])yield {surfaces:cartSurfaces(c,res),supports:[cell(c.pos)]};
}

export function entityDisposition(supports:Block['pos'][],slice:Slice,hidden:Set<Block>,world?:Neighborhood):0|1|2{
  let result:0|2=0;
  for(const pos of supports){
    const block=world?.blockAt(pos);
    if(block&&hidden.has(block))continue;
    if(visible(pos,slice))return 1;
    result=2;
  }
  return result;
}
