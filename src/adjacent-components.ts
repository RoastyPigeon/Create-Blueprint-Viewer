import { Matrix4,Vector3 } from 'three';
import type { Block,State } from './blueprint.ts';
import type { ModelUse } from './resources.ts';
import { Neighborhood,offset,directions,axisOf } from './neighborhood.ts';

const angles:Record<string,number>={up:0,left:270,down:180,right:90};
const horizontal:Record<string,number>={south:0,west:-90,north:180,east:-270};
const radians=(n:number)=>n*Math.PI/180;
const centered=(rotation:Matrix4)=>new Matrix4().makeTranslation(.5,.5,.5).multiply(rotation).multiply(new Matrix4().makeTranslation(-.5,-.5,-.5));
export const hasAdjacentComponents=(s:State)=>s.name==='create:mechanical_crafter'||s.name==='create:rotation_speed_controller';
// Unlike the other adjacent components, the crank depends on a block two cells away.
export function engineShaft(s:State,b:Block,world:Neighborhood){
  const p=s.properties,f=p.face==='floor'?'up':p.face==='ceiling'?'down':p.facing;
  if(!directions[f])return;
  const shaft=world.at(offset(b.pos,directions[f].map(v=>2*v)));
  if(shaft.name!=='create:powered_shaft'||!['x','y','z'].includes(shaft.properties.axis)||shaft.properties.axis===axisOf(f))return;
  return {f,axis:shaft.properties.axis};
}
export function crafterTarget(s:State):[number,number,number]{
  const v=new Vector3(0,1,0).applyAxisAngle(new Vector3(0,0,1),radians(-angles[s.properties.pointing??'up'])).applyAxisAngle(new Vector3(0,1,0),radians(horizontal[s.properties.facing??'south']));
  return v.toArray().map(n=>Math.round(n)||0) as [number,number,number];
}
export function adjacentComponents(s:State,b:Block,world:Neighborhood):ModelUse[]{
  if(s.name==='create:steam_engine'){
    const shaft=engineShaft(s,b,world);
    if(!shaft)return [];
    const vertical=axisOf(shaft.f)==='y',roll=vertical?shaft.axis==='z':shaft.axis==='y';
    const t=(x:number,y:number,z:number)=>new Matrix4().makeTranslation(x,y,z);
    const frame=centered(new Matrix4().makeRotationY(radians(horizontal[shaft.f]??0))
      .multiply(new Matrix4().makeRotationX(radians(shaft.f==='up'?0:shaft.f==='down'?180:90)))
      .multiply(new Matrix4().makeRotationY(roll?-Math.PI/2:0)));
    // SteamEngineRenderer at zero crank angle, in sixteenths of a block.
    const piston=(20-Math.sqrt(14**2-6**2))/16;
    const part=(name:string,m:Matrix4)=>({model:'create:block/steam_engine/'+name,component:true,transform:frame.clone().multiply(m).toArray()});
    return [part('piston',t(0,piston,0)),part('linkage',t(0,1+piston+.25,.5)
      .multiply(new Matrix4().makeRotationX(Math.asin(6/14))).multiply(t(0,-.25,-.5))),
      part('shaft_connector',t(0,2,0).multiply(centered(new Matrix4().makeRotationX(-Math.PI/2))))];
  }
  if(s.name==='create:rotation_speed_controller'){
    const above=world.at(offset(b.pos,[0,1,0]));
    // Dedicated, unencased large cog, with a horizontal axis (the renderer's actual rule).
    if(above.name!=='create:large_cogwheel'||!['x','z'].includes(above.properties.axis))return [];
    const transform=new Matrix4().makeTranslation(0,1,0).multiply(centered(new Matrix4().makeRotationY(s.properties.axis==='x'?Math.PI:Math.PI/2)));
    return [{model:'create:block/rotation_speed_controller/bracket',component:true,transform:Array.from(transform.elements)}];
  }
  if(s.name!=='create:mechanical_crafter')return [];
  const target=world.at(offset(b.pos,crafterTarget(s))),angle=angles[s.properties.pointing??'up'];
  const connected=target.name===s.name&&target.properties.facing===s.properties.facing&&Math.abs(angle-angles[target.properties.pointing??'up'])!==180;
  const transform=centered(new Matrix4().makeRotationY(radians(horizontal[s.properties.facing??'south']+90)).multiply(new Matrix4().makeRotationX(radians(angle))));
  return (connected?['belt_animated','belt']:['arrow']).map(name=>({model:`create:block/mechanical_crafter/${name}`,component:true,transform:Array.from(transform.elements)}));
}

