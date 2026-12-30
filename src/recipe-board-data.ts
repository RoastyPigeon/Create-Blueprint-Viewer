import {entityFacing,type EntityPosition} from './entity-data.ts';

export interface RecipeBoard {pos:EntityPosition;facing:number;orientation:number;size:number;entityIndex:number;icons:{section:number;secondary:boolean;id:string}[]}
export function readRecipeBoard(pos:EntityPosition,n:Record<string,any>,entityIndex:number):RecipeBoard {
  if(![1,2,3].includes(n.Size))throw Error('配方蓝图尺寸无效');
  const facing=entityFacing(n.Facing),recipes=(n.NeoForgeData??n.ForgeData)?.Recipes??{},icons:RecipeBoard['icons']=[];
  for(let section=0;section<n.Size*n.Size;section++)for(const secondary of [false,true]){
    const items=recipes[String(section)]?.Items,stack=Array.isArray(items)?items.find((s:any)=>s?.Slot===(secondary?10:9)):undefined;
    if(stack&&typeof stack.id==='string'&&stack.id.includes(':')&&stack.id!=='minecraft:air'&&Number(stack.count??stack.Count??0)>0)icons.push({section,secondary,id:stack.id});
  }
  return {pos,facing,orientation:Number.isInteger(n.Orientation)?n.Orientation:0,size:n.Size,entityIndex,icons};
}
