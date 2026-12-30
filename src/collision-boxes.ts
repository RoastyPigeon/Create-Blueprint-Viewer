import {isBeltFunnel,isPlainFunnel} from './block-families.ts';
import {Box3} from 'three';
import type {State} from './blueprint.ts';
import {modelSurfaces} from './model-parts.ts';
import type {Resources} from './resources.ts';

// Axis-aligned boxes of a block's model elements, after the variant rotation, in block units.
// For ordinary blocks (stairs, slabs, trapdoors, doors, panes, chains…) these match the collision
// shape. Elements with their own rotation and custom loaders are not resolved: the result is
// undefined so callers keep their conservative fallback.
export type Box=[number,number,number,number,number,number];
const cache=new WeakMap<Resources,Map<string,Box[]|undefined>>();
const key=(s:State)=>s.name+'['+Object.entries(s.properties).sort().map(([k,v])=>k+'='+v).join(',')+']';

export function modelBoxes(res:Resources,s:State):Box[]|undefined{
  let byState=cache.get(res);if(!byState)cache.set(res,byState=new Map());
  const k=key(s);if(byState.has(k))return byState.get(k);
  let result:Box[]|undefined=[];
  try{
    for(const use of res.uses(s)){
      if(use.component)continue;
      const model=res.model(use.model);
      if(model.loader){result=undefined;break;}
      for(const e of model.elements??[]){
        if(e.rotation&&e.rotation.angle){result=undefined;break;}
        const box=new Box3();
        for(const p of modelSurfaces({elements:[e],textures:model.textures},use,res)){p.geometry.computeBoundingBox();box.union(p.geometry.boundingBox!);p.geometry.dispose();}
        if(!box.isEmpty())result.push([box.min.x,box.min.y,box.min.z,box.max.x,box.max.y,box.max.z].map(v=>Math.round(v*1e4)/1e4) as Box);
      }
      if(!result)break;
    }
  }catch{result=undefined;}
  byState.set(k,result);return result;
}

export const hasFullBox=(boxes:readonly Box[])=>boxes.some(b=>b[0]<=0&&b[1]<=0&&b[2]<=0&&b[3]>=1&&b[4]>=1&&b[5]>=1);

// AirCurrent.DEPTH_TEST_COORDINATES and findMaxDepth: five points across the face the air enters.
const POINTS=[[.25,.25],[.25,.75],[.5,.5],[.75,.25],[.75,.75]];
/** Depth (0..1) at which the shape stops air flowing along `axis` in `sign` direction, or undefined if any test point is open. */
export function shapeDepthAlong(boxes:readonly Box[],axis:number,sign:1|-1):number|undefined{
  if(!boxes.length)return;
  if(hasFullBox(boxes))return 0;
  const [u,v]=[0,1,2].filter(i=>i!==axis);
  let depth=0;
  for(const [pu,pv] of POINTS){
    // VoxelShape looks the point up in half-open cells.
    const hits=boxes.filter(b=>b[u]<=pu&&pu<b[u+3]&&b[v]<=pv&&pv<b[v+3]);
    if(!hits.length)return;
    const d=sign>0?Math.min(...hits.map(b=>b[axis])):1-Math.max(...hits.map(b=>b[axis+3]));
    depth=Math.max(depth,d);
  }
  return depth;
}

// Funnel outline shapes from AllShapes (Create 6.0.8), in pixels, as defined for a funnel facing north
// (the back sticks out south, into the inventory). AirCurrent.getFlowLimit reads the collision shape with an
// empty context, which for funnels is this outline; the model's solid back plate would wrongly close it.
type Px=[number,number,number,number,number,number];
const funnelWall:Px[]=[[2,2,14,14,14,18],[1,8,12,15,15,14],[.1,13,7,15.9,15,11],[.1,9,8,15.9,13,12],[.1,5,9,15.9,9,13],[.1,1,10,15.9,5,14],[.1,-1,11,15.9,1,15]];
const beltShapes:Record<string,Px[]>={
  retracted:[[2,-2,14,14,14,18],[0,-5,8,16,16,14]],
  extended:[[2,-2,14,14,14,18],[3,-4,10,13,13,14],[2,-4,6,14,14,10],[0,-5,0,16,16,6]],
  pushing:[[2,-2,14,14,14,18],[1,8,12,15,15,14],[.1,13,7,15.9,15,11],[.1,9,8,15.9,13,12],[.1,5,9,15.9,9,13],[.1,1,10,15.9,5,14],[.1,-3,11,15.9,1,15]],
};
beltShapes.pulling=beltShapes.pushing;
const funnelFloor:Px[]=[[2,-2,2,14,8,14],[1,1,1,15,8,15],[0,4,0,16,10,16]];
const funnelCeiling:Px[]=[[2,8,2,14,18,14],[1,8,1,15,15,15],[0,6,0,16,12,16]];
const backOf:Record<string,[number,number]>={north:[0,1],south:[0,-1],west:[1,0],east:[-1,0]};
/** Turn a north-facing shape to face `facing` (the shapes are symmetric across x, so only the back direction matters). */
function turn(shape:Px[],facing:string):Box[]|undefined{
  const back=backOf[facing];if(!back)return;
  const [bx,bz]=back,[rx,rz]=[Math.abs(bz),Math.abs(bx)];
  return shape.map(([x0,y0,z0,x1,y1,z1])=>{
    const xs=[x0,x1].flatMap(x=>[z0,z1].map(z=>8+(z-8)*bx+(x-8)*rx)),zs=[x0,x1].flatMap(x=>[z0,z1].map(z=>8+(z-8)*bz+(x-8)*rz));
    return [Math.min(...xs),y0,Math.min(...zs),Math.max(...xs),y1,Math.max(...zs)].map(v=>v/16) as Box;
  });
}
/** Collision outline of Create funnels as the fan sees it, or undefined for other blocks. */
export function funnelBoxes(s:State):Box[]|undefined{
  const p=s.properties;
  if(isPlainFunnel(s.name)){
    if(p.facing==='up')return funnelFloor.map(b=>b.map(v=>v/16) as Box);
    if(p.facing==='down')return funnelCeiling.map(b=>b.map(v=>v/16) as Box);
    return turn(funnelWall,p.facing);
  }
  if(isBeltFunnel(s.name))return turn(beltShapes[p.shape]??beltShapes.retracted,p.facing);
}

/** Add-on blocks without exported data: a plain full cube carries redstone power, glass and leaves do not. undefined: shape unknown. */
export function fullCube(boxes:Box[]|undefined,state:State):boolean|undefined{
  if(!boxes)return;
  if(/glass|leaves/.test(state.name))return false;
  return boxes.some(b=>b.slice(0,3).every(v=>v<=0)&&b.slice(3).every(v=>v>=1));
}
