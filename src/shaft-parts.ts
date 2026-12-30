import {Matrix4,Quaternion,Vector3} from 'three';
import type {State} from './blueprint.ts';
import type {ModelUse} from './resources.ts';
import {directions,opposite,axisOf} from './neighborhood.ts';
type Axis='x'|'y'|'z';
type Rule='full-axis'|'split-axis'|'split-facing'|'back'|'front'|'cross'|'facing-axis'|'perpendicular-horizontal'|'gearbox'|'six-way'|'encased-cog'|'sequenced'|'saw'|'chain';
const entries:[string[],Rule][]=[
  [['create:andesite_encased_shaft','create:brass_encased_shaft','create:encased_chain_drive','create:adjustable_chain_gearshift','create:metal_girder_encased_shaft','create:rotation_speed_controller','create:rope_pulley','create:flywheel'],'full-axis'],
  [['create:clutch','create:gearshift','create_connected:overstress_clutch','create_connected:inverted_clutch','create_connected:inverted_gearshift','create_connected:brake'],'split-axis'],
  [['create_connected:centrifugal_clutch','create_connected:freewheel_clutch','create_connected:kinetic_battery'],'split-facing'],
  [['create:mechanical_bearing','create:windmill_bearing','create:clockwork_bearing','create:encased_fan','create:cuckoo_clock','create:mysterious_cuckoo_clock','create_connected:kinetic_bridge'],'back'],
  [['create:creative_motor','create_connected:kinetic_bridge_destination'],'front'],
  [['create:deployer','create:mechanical_piston','create:sticky_mechanical_piston','create:gantry_carriage','create:speedometer','create:stressometer','create:fluid_valve'],'cross'],
  [['create:mechanical_press'],'facing-axis'],
  [['create:elevator_pulley','create:hose_pulley','create:weighted_ejector'],'perpendicular-horizontal'],
  [['create:gearbox','create_connected:parallel_gearbox','create_connected:brass_gearbox'],'gearbox'],
  [['create_connected:six_way_gearbox'],'six-way'],
  [['create:andesite_encased_cogwheel','create:brass_encased_cogwheel','create:andesite_encased_large_cogwheel','create:brass_encased_large_cogwheel','create_connected:encased_chain_cogwheel'],'encased-cog'],
  [['create:sequenced_gearshift'],'sequenced'],[['create:mechanical_saw'],'saw'],[['create:chain_conveyor'],'chain'],
];
export const shaftRules=new Map<string,Rule>(entries.flatMap(([ids,rule])=>ids.map(id=>[id,rule] as [string,Rule])));
const axes:Record<Axis,[number,number,number]>={x:[1,0,0],y:[0,1,0],z:[0,0,1]};
function orient(from:[number,number,number],to:[number,number,number]){
  return new Matrix4().makeTranslation(.5,.5,.5).multiply(new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(...from),new Vector3(...to)))).multiply(new Matrix4().makeTranslation(-.5,-.5,-.5));
}
const part=(model:string,m?:Matrix4):ModelUse=>({model:`create:block/${model}`,transform:m?Array.from(m.elements):undefined,component:true});
const full=(axis:Axis)=>part('shaft',orient(axes.y,axes[axis]));
const half=(facing:string)=>part('shaft_half',orient(directions.south,directions[facing]));
export function crossShaftAxis(facing:string,first:boolean):Axis{
  const a=axisOf(facing);return a==='x'?(first?'y':'z'):a==='y'?(first?'x':'z'):(first?'x':'y');
}
// Only standalone shaft components belong here. Embedded shafts (e.g. a belt pulley)
// stay with their complete model; never add a second shaft on top of them.
export function shaftParts(s:State):ModelUse[]{
  const rule=shaftRules.get(s.name);if(!rule)return [];
  const p=s.properties,f=p.facing??'south',axis=(p.axis??'y') as Axis;
  const pair=(a:Axis)=>Object.keys(directions).filter(d=>axisOf(d)===a).map(half);
  switch(rule){
    case 'full-axis':return [full(axis)];
    case 'split-axis':return pair(axis);
    case 'split-facing':return pair(axisOf(f));
    case 'back':return [half(opposite[f])];
    case 'front':return [half(f)];
    case 'cross':return [full(crossShaftAxis(f,p.axis_along_first==='true'))];
    case 'facing-axis':return [full(axisOf(f))];
    case 'perpendicular-horizontal':return [full(axisOf(f)==='x'?'z':'x')];
    case 'sequenced':return pair(p.vertical==='true'?'y':axis);
    case 'gearbox':return Object.keys(directions).filter(d=>axisOf(d)!==axis).map(half);
    case 'six-way':return Object.keys(directions).map(half);
    case 'encased-cog':return Object.keys(directions).filter(d=>axisOf(d)===axis&&(s.name==='create_connected:encased_chain_cogwheel'||p[['east','up','south'].includes(d)?'top_shaft':'bottom_shaft']==='true')).map(half);
    case 'saw':return axisOf(f)==='y'?[full(crossShaftAxis(f,p.axis_along_first==='true'))]:[half(opposite[f])];
    case 'chain':return [part('chain_conveyor/shaft')];
  }
}
