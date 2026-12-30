import {beltFunnelItems} from './block-families.ts';
import type {State} from './blueprint.ts';
// Inventory identity only: never rewrite the blueprint's block ID or state.
const aliases:Record<string,string>={
 ...beltFunnelItems,
 'create:glass_fluid_pipe':'create:fluid_pipe','create:encased_fluid_pipe':'create:fluid_pipe',
 'minecraft:redstone_wire':'minecraft:redstone','minecraft:wall_torch':'minecraft:torch','minecraft:redstone_wall_torch':'minecraft:redstone_torch','minecraft:soul_wall_torch':'minecraft:soul_torch',
};
export function materialKind(state:State,blockItems?:Readonly<Record<string,string>>){
 if(state.name==='create:crushing_wheel_controller')return;
 const wall=state.name.startsWith('minecraft:')?state.name.replace(/_wall_(sign|hanging_sign|banner|head|skull|fan)$/, '_$1'):state.name;
 const id=aliases[state.name]??blockItems?.[state.name]??wall,itemId=id==='create:belt'?'create:belt_connector':id;
 return {id,itemId,label:id==='minecraft:redstone'?'红石':undefined};
}
