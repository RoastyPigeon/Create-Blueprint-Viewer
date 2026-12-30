import type {State} from './blueprint.ts';
import {sides} from './neighborhood.ts';
import table from './conduction-defaults.json' with {type:'json'};

// Which blocks carry redstone power, exported from the running game (Minecraft 1.21.1, Create 6.0.10, Create: Connected 1.3.3):
// bits 0–5 = BlockState.shouldCheckWeakPower for down/up/north/south/west/east, bit 6 = isRedstoneConductor.
// The Create classes overriding either are the same in 6.0.8. A resource export from the player's own game takes precedence.
const full=new Set(table.full),none=new Set(table.none),other=table.other as unknown as Record<string,number|Record<string,Record<string,number>>>;
/** Does this block pass power on to a neighbour on `face` (or at all)? undefined: not a block of the exported game. */
export function builtinConduction(state:State,face?:string):boolean|undefined{
  let mask=full.has(state.name)?127:none.has(state.name)?0:undefined as number|undefined;
  if(mask===undefined){
    const entry=other[state.name];
    if(entry===undefined)return;
    if(typeof entry==='number')mask=entry;
    else{const prop=Object.keys(entry)[0];mask=entry[prop][state.properties[prop]]??0;}
  }
  const bit=face===undefined?6:sides.indexOf(face);
  return bit>=0&&(mask&(1<<bit))!==0;
}
