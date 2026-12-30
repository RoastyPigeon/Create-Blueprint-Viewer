import type {Block,State} from './blueprint.ts';
import {plain} from './nbt.ts';
import type {ModelUse} from './resources.ts';

export function beltCasing(block?:Block):{casing:string;covered:boolean}{
  const data=block?.nbt?plain(block.nbt):{};
  return {casing:typeof data?.Casing==='string'?data.Casing:'',covered:data?.Covered===1||data?.Covered===true};
}
export function beltCoverModels(state:State,block?:Block):ModelUse[]{
  const {casing,covered}=beltCasing(block);
  if(!covered||!['ANDESITE','BRASS'].includes(casing))return [];
  const axis=['east','west'].includes(state.properties.facing)?'x':'z';
  return [{model:`create:block/belt_cover/${casing.toLowerCase()}_belt_cover_${axis}`}];
}
// BeltModel substitutes only this casing sprite. Belt surfaces and pulleys keep
// their own textures, and the resource's saved model rotations remain intact.
export function beltCasingTexture(texture:string,block?:Block){
  return beltCasing(block).casing==='ANDESITE'&&texture==='assets/create/textures/block/belt/brass_belt_casing.png'
    ?'assets/create/textures/block/belt/andesite_belt_casing.png':texture;
}
