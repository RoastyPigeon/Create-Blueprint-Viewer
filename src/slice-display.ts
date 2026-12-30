import {visible,type Block,type Slice} from './blueprint.ts';
import {offset,type Neighborhood} from './neighborhood.ts';
export function blockDisposition(block:Block,slice:Slice,hidden:Set<Block>,world?:Neighborhood,hideAgainst?:number[]):0|1|2{
 if(hidden.has(block))return 0;
 const shown=visible(block.pos,slice),other=hideAgainst&&world?.blockAt(offset(block.pos,hideAgainst));
 if(other&&!hidden.has(other)&&(shown?visible(other.pos,slice):!visible(other.pos,slice)))return 0;
 return shown?1:2;
}
// Ghosts are only slice exclusions. Explicitly hidden blocks never reappear here.
export function sliceBatches(all:Block[],slice:Slice,hidden:Set<Block>,world:Neighborhood|undefined,hideAgainst?:number[]){
 const solid:Block[]=[],ghost:Block[]=[];
 for(const block of all){
  const show=blockDisposition(block,slice,hidden,world,hideAgainst);
  if(show)(show===1?solid:ghost).push(block);
 }
 return {solid,ghost};
}

// Distance from the fan face to the cut plane. A hidden fan has no visible current.
export function visibleAirLength(block:Block, direction:number[], length:number, slice:Slice, hidden:ReadonlySet<Block>){
 if(hidden.has(block)||!visible(block.pos,slice))return 0;
 const step=direction[slice.axis];
 if(!step||slice.mode==='all')return length;
 if(slice.mode==='single')return 0;
 const towardCut=slice.mode==='below'?step>0:step<0;
 return towardCut?Math.min(length,Math.abs(block.pos[slice.axis]-slice.layer)):length;
}
