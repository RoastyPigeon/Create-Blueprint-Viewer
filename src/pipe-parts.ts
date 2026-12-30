import type { Block,State } from './blueprint.ts';
import { Neighborhood,directions,opposite,axisOf,offset } from './neighborhood.ts';
import type { ModelUse } from './resources.ts';
export const isPipeModel=(s:State)=>['create:fluid_pipe','create:encased_fluid_pipe','create:glass_fluid_pipe','create:mechanical_pump'].includes(s.name);
export function openPipe(s:State,d:string){
  if(s.name==='create:mechanical_pump')return axisOf(s.properties.facing)===axisOf(d);
  if(s.name==='create:glass_fluid_pipe')return s.properties.axis===axisOf(d);
  return ['create:fluid_pipe','create:encased_fluid_pipe'].includes(s.name)&&s.properties[d]==='true';
}
export function pipeParts(s:State,b:Block,world:Neighborhood):ModelUse[]{
  if(!isPipeModel(s))return [];
  const out:ModelUse[]=[],regular=s.name==='create:fluid_pipe',encased=s.name==='create:encased_fluid_pipe',pump=s.name==='create:mechanical_pump';
  const open=Object.keys(directions).filter(d=>openPipe(s,d));
  const straight=open.length===2&&opposite[open[0]]===open[1];
  for(const d of open){
    const other=world.at(offset(b.pos,directions[d]));
    // Known inventory endpoints only; arbitrary mod fluid capabilities cannot be inferred from NBT.
    const drain=['create:fluid_tank','create:creative_fluid_tank','create:basin','create:item_drain'].includes(other.name);
    const intoPump=other.name==='create:mechanical_pump'&&other.properties.facing===opposite[d];
    let parts:string[]=intoPump?[]:drain?['rim_connector','drain']:['rim_connector','rim'];
    if(encased&&!drain)parts=[];
    if(regular){
      if(intoPump)parts=['rim_connector'];
      else if(!drain&&other.name==='create:fluid_pipe'&&openPipe(other,opposite[d]))parts=[straight?'connection':'rim_connector'];
      else if(!drain&&other.name==='create:mechanical_pump'&&openPipe(other,opposite[d]))parts=['rim_connector'];
    }
    if(pump&&!drain)parts=[];
    if(s.name==='create:glass_fluid_pipe'){
      if(!drain&&(other.name==='create:fluid_pipe'||other.name==='create:glass_fluid_pipe'&&other.properties.axis===s.properties.axis))parts=[];
      parts=parts.filter(p=>p!=='rim_connector');
    }
    for(const p of parts)out.push({model:`create:block/fluid_pipe/${p}/${d}`,component:true});
  }
  if(regular&&['x','y','z'].some(a=>open.filter(d=>axisOf(d)!==a).length>2))out.push({model:'create:block/fluid_pipe/casing',component:true});
  return out;
}
