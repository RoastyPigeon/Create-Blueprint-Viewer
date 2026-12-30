import type {ReadableFiles} from './resource-files.ts';
import {sawBatchTicks} from './saw-efficiency.ts';

import type {FanProcess} from './fan-airflow.ts';

export const fanTypes:Record<string,FanProcess|undefined>={'create:splashing':'splashing','create:haunting':'haunting','minecraft:smoking':'smoking','minecraft:smelting':'blasting','minecraft:blasting':'blasting'};
export const machineRecipes:Record<string,string[]>={
  mechanical_saw:['create:cutting','minecraft:stonecutting'],millstone:['create:milling'],
  mechanical_press:['create:pressing','create:compacting'],mechanical_mixer:['create:mixing'],
  crushing_wheel:['create:crushing','create:milling'],crushing_wheel_controller:['create:crushing','create:milling'],
  deployer:['create:deploying','create:item_application','create:sandpaper_polishing'],spout:['create:filling'],item_drain:['create:emptying'],
  encased_fan:Object.keys(fanTypes),
  mechanical_crafter:['create:mechanical_crafting','minecraft:crafting_shaped','minecraft:crafting_shapeless','minecraft:crafting'],
};
export const recipePath=/^data\/([a-z0-9_.-]+)\/recipes?\/(.+)\.json$/;
interface Product {id:string; count:number; fluid:boolean; chance:number}
export interface InstanceRecipe {id:string;type:string;inputs:string[];outputs:Product[];duration?:number;condition:boolean;heat?:string}
const decode=new TextDecoder();
function ingredient(v:any):string{
  if(Array.isArray(v))return v.map(ingredient).join(' 或 ');
  if(typeof v==='string')return v;
  const id=v?.item??v?.fluid??(v?.tag?'#'+v.tag:v?.id);
  return (id??'特殊原料')+(v?.amount?' × '+v.amount+' mB':'');
}
export function readRecipes(files:ReadableFiles){
  const byId=new Map<string,InstanceRecipe>();
  for(const path of files.keys()){
    const match=recipePath.exec(path);if(!match)continue;
    try{
      const v=JSON.parse(decode.decode(files.get(path)!));
      if(typeof v?.type!=='string')continue;
      const id=match[1]+':'+match[2];
      const outputs:Product[]=[];
      const rawOutputs=v.results??v.result??[];
      for(const out of Array.isArray(rawOutputs)?rawOutputs:[rawOutputs]){
        if(!out)continue;
        const product=typeof out==='string'?out:out.id??out.item??out.fluid;
        if(typeof product!=='string')continue;
        const count=out.amount??out.count??v.count??1,chance=out.chance??1;
        if(!Number.isFinite(count)||count<=0||!Number.isFinite(chance)||chance<0||chance>1)continue;
        outputs.push({id:product,count,chance,fluid:out.amount!==undefined||!!out.fluid});
      }
      const duration=v.processing_time??v.processingTime??v.cookingtime;
      const ingredients=v.ingredients??(v.ingredient?[v.ingredient]:Object.values(v.key??{}));
      byId.set(id,{id,type:v.type,inputs:(Array.isArray(ingredients)?ingredients:[ingredients]).map(ingredient),outputs,duration,
        condition:!!(v.conditions?.length||v['neoforge:conditions']?.length),heat:v.heat_requirement??v.heatRequirement});
    }catch{/* Unsupported recipe serializers leave other recipes available. */}
  }
  return [...byId.values()];
}

// Full cycle including receipt/transfer, not just the time spent processing the fluid.
export const fluidItemTicks={spout:16+5,item_drain:4+20+5};
export function cycleTicks(machine:string,r:InstanceRecipe,rpm:number,batch:number,version?:string){
  if(machine==='spout'||machine==='item_drain')return fluidItemTicks[machine];
  // A fan needs a processing site and active currents. RPM alone cannot determine the time.
  if(!Number.isFinite(rpm)||!rpm||Math.abs(rpm)>256)return;
  const duration=r.type==='minecraft:stonecutting'?50:r.duration;
  if(machine==='mechanical_mixer'){
    if(!['1.20.1','1.21.1'].includes(version??''))return;
    if(Math.abs(rpm)<30)return Infinity;
    const factor=(r.duration||100)/100;
    const hold=Math.max(1,Math.floor(Math.log2(Math.floor(512/Math.abs(rpm))))*Math.ceil(factor*15)+1);
    return 1+(version==='1.20.1'?Math.min(512,hold):hold);
  }
  if(machine==='mechanical_press'){
    const step=Math.floor(1+59*Math.abs(rpm)/512);
    return Math.ceil(120/step)+Math.floor(120/step)+2;
  }
  if(typeof duration!=='number'||!Number.isInteger(duration)||duration<=0||duration>100000)return;
  if(machine==='millstone')return 1+Math.ceil(duration/Math.max(1,Math.floor(Math.abs(rpm)/16)));
  if(machine==='mechanical_saw')return sawBatchTicks(rpm,duration,batch);
}
