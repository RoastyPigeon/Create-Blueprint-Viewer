import {entityPosition,type EntityPosition} from './entity-data.ts';
export interface GlueRegion {min:EntityPosition;max:EntityPosition;entityIndex:number}

export function readGlue(pos:EntityPosition,n:Record<string,any>,entityIndex:number):GlueRegion {
  if(!entityPosition(n.From)||!entityPosition(n.To))throw Error('强力胶范围坐标无效');
  const min=pos.map((v,i)=>v+Math.min(n.From[i],n.To[i])) as EntityPosition;
  const max=pos.map((v,i)=>v+Math.max(n.From[i],n.To[i])) as EntityPosition;
  if(min.some((v,i)=>v>=max[i]))throw Error('强力胶范围为空');
  return {min,max,entityIndex};
}
