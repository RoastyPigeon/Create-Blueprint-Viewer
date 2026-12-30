import type {State} from './blueprint.ts';
import {savedPosition} from './saved-position.ts';
import {directions} from './neighborhood.ts';

export interface MachineTarget {
  kind: 'take'|'deposit'|'chain'|'launch'|'unknown-arm';
  offset?: number[];
  label: string;
  pointType?: string;
}

type Reader = (state:State, data:Record<string,any>) => MachineTarget[];

function armPoints(_state:State, data:Record<string,any>):MachineTarget[] {
  if (!Array.isArray(data.InteractionPoints)) return [];
  return data.InteractionPoints.map((point:any) => {
    const offset=savedPosition(point?.Pos), pointType=typeof point?.Type==='string'?point.Type:undefined;
    if(point?.Mode==='TAKE') return {kind:'take',offset,pointType,label:'取物点'};
    if(point?.Mode==='DEPOSIT') return {kind:'deposit',offset,pointType,label:'投放点'};
    return {kind:'unknown-arm',offset,pointType,label:'交互点（方向未知）'};
  });
}

const readers: Record<string,Reader> = {
  'create:mechanical_arm': armPoints,
  'create:chain_conveyor': (_state,n) => Array.isArray(n.Connections)
    ? n.Connections.map((pos:unknown) => ({kind:'chain',label:'相连的链轮',offset:savedPosition(pos)})) : [],
  'create:weighted_ejector': (state,n) => {
    if(n.HorizontalDistance===undefined && n.VerticalDistance===undefined) return [];
    const dir=directions[state.properties.facing];
    const offset=dir && dir[1]===0 && Number.isInteger(n.HorizontalDistance) && Number.isInteger(n.VerticalDistance)
      ? [dir[0]*n.HorizontalDistance,n.VerticalDistance,dir[2]*n.HorizontalDistance] : undefined;
    return [{kind:'launch',label:'弹射设定落点',offset}];
  }
};

export function targetReader(state:State,n:Record<string,any>):Reader|undefined {
  if(Object.hasOwn(readers,state.name)) return readers[state.name];
  // Addons using Create's serialized arm point format share the same decoder.
  if(Array.isArray(n.InteractionPoints) && n.InteractionPoints.length && n.InteractionPoints.every((p:any)=>
    p && typeof p.Type==='string' && (p.Mode==='TAKE'||p.Mode==='DEPOSIT') && savedPosition(p.Pos))) return armPoints;
}
