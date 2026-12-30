import {placeMarkers} from './overlay-marks.ts';
import {drawSignal} from './efficiency-gauges.ts';
// Redstone view of 彩虹调试: signal sources, wires and receivers, with the trigger simulation.
import {Color,Matrix4,Quaternion,Vector3} from 'three';
import {visible,type Blueprint,type Block,type Slice} from './blueprint.ts';
import {type Segment} from './kinetic-paths.ts';
import type { KineticOverlay } from './kinetic-overlay.ts';
import {networkColor} from './kinetic-style.ts';
import {dustSource,traceSignal,type SignalEdge} from './redstone-graph.ts';

export function drawRedstone(o:KineticOverlay,bp:Blueprint,selected:Block|undefined,slice:Slice,hidden:Set<Block>){
  for(const mesh of o.meshes.values()){mesh.count=0;mesh.visible=false;}
  o.useNetworkMask=false;o.focused=undefined;o.shown=[];
  const graph=o.ensureRedstone(bp);
  const values=o.analysis.ensureSignalValues(bp);
  selected=selected&&(graph.headToBase.get(selected)??selected);
  const index=selected&&graph.byBlock.get(selected);
  const focus=index!==undefined&&o.visibleNetwork('redstone',index+1)?selected:undefined;
  // Parts picked together are traced from each of them; a network picked as a whole is shown whole.
  const together=focus&&o.focusGroup.length>1?[...new Set(o.focusGroup.map(b=>graph.headToBase.get(b)??b))].filter(b=>{const i=graph.byBlock.get(b);return i!==undefined&&o.visibleNetwork('redstone',i+1);}):[];
  const starts=together.length?together:focus?[focus]:[],picks=new Set(starts);
  const whole=new Set([...new Set(together.map(b=>graph.byBlock.get(b)!))].filter(i=>graph.groups[i].every(b=>picks.has(b))));
  const trace=(upstream:boolean)=>{const out=new Set<SignalEdge>();for(const b of starts)if(!whole.has(graph.byBlock.get(b)!))for(const e of traceSignal(graph,b,upstream,values))out.add(e);return out;};
  const up=focus&&o.signalTrace!=='out'?trace(true):undefined;
  const down=focus&&o.signalTrace!=='in'?trace(false):undefined;
  const shows=(b:Block)=>!hidden.has(b)&&visible(b.pos,slice);
  const members=new Set<Block>(),segments=new Map<number,Segment[]>();
  const mark=(b:Block)=>{if(!members.has(b)){members.add(b);o.targets.add(bp,b);}};
  const center=(b:Block)=>new Vector3(...b.pos).addScalar(.5);
  const arrows:{matrix:Matrix4;color:Color}[]=[],drawnArrows=new Set<string>();
  for(const edge of graph.edges){
    const n=graph.byBlock.get(edge.from)!+1;
    if(!o.visibleNetwork('redstone',n)||focus&&!whole.has(n-1)&&!up?.has(edge)&&!down?.has(edge))continue;
    if(!shows(edge.from)||!shows(edge.to)||edge.via&&!shows(edge.via))continue;
    const path=edge.via?[edge.from,edge.via,edge.to]:[edge.from,edge.to];
    const source=dustSource(edge,values);
    if(source===edge.to)path.reverse();
    const sensing=edge.kind==='观察面'||edge.kind==='触点相接'||edge.kind==='读取目标'||edge.kind==='绊线触发';
    const active=values.activeRailEdges.has(edge)||sensing||values.unknown.has(edge.from)||(values.outputs.get(edge.from)??0)>0||
      edge.both&&(values.outputs.get(edge.to)??0)>0;
    const keyGroup=active?n:-n;
    let lines=segments.get(keyGroup);if(!lines)segments.set(keyGroup,lines=[]);
    path.forEach(mark);
    const points=path.map(center);
    const quasi=edge.kind.startsWith('准连接');
    if(quasi)points.splice(points.length-1,0,center(edge.to).add(new Vector3(0,1,0)));
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],last=i===points.length-1;
      if(a.equals(b))continue;
      if(sensing||quasi&&last){
        for(let j=0;j<4;j++)lines.push([a.clone().lerp(b,j/4).toArray(),a.clone().lerp(b,(j+.5)/4).toArray()]);
        o.landmarks?.line(sensing?'sense':'quasi',a.toArray(),b.toArray(),edge.to);
        if(sensing)continue;
      }else lines.push([a.toArray(),b.toArray()]);
      if((edge.both&&!source)||!last)continue;
      const key=n+'/'+a.toArray()+'/'+b.toArray();
      if(drawnArrows.has(key))continue;drawnArrows.add(key);
      const dir=b.clone().sub(a).normalize(),at=b.clone().addScaledVector(dir,-.33);
      o.landmarks?.add('signalArrow',at.toArray(),path[path.length-1]);
      arrows.push({matrix:new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0,1,0),dir)).setPosition(at),color:active?networkColor(n):networkColor(n).multiplyScalar(.32)});
    }
  }
  const arrowMesh=o.batch('signal-arrows',o.signalArrow,arrows.length,5);
  if(arrowMesh?.visible){
    arrows.forEach(({matrix,color},i)=>{arrowMesh.setMatrixAt(i,matrix);arrowMesh.setColorAt(i,color);});
    arrowMesh.instanceMatrix.needsUpdate=true;arrowMesh.instanceColor!.needsUpdate=true;arrowMesh.computeBoundingSphere();
  }
  for(const [b,i] of graph.byBlock){
    if((!focus||picks.has(b)||whole.has(i))&&shows(b)&&o.visibleNetwork('redstone',i+1))mark(b);
  }
  for(const [head,base] of graph.headToBase)if(members.has(base)&&shows(head))mark(head);
  for(const block of members){
    const value=values.outputs.get(block)??values.levels.get(block);
    if(value===undefined||!shows(block))continue;
    if(!value&&!graph.sources.has(block)&&block!==selected&&!values.unknown.has(block))continue;
    // A 15-cell bar filled to the signal level in redstone red; sources and the picked part win when bars overlap.
    const level=values.unknown.has(block)?undefined:value;
    const picked=block===selected,bar=o.addGauge('signal:'+level+'|'+picked,()=>drawSignal(level,picked),center(block).add(new Vector3(0,.45,0)),.05,block===selected?1e6:(graph.sources.has(block)?100:0)+value);
    if(bar){
      bar.center.set(.5,0);bar.userData.block=block;
      o.landmarks?.add('gauge',bar.position.toArray(),block,String(level??'?'),bar);
    }
  }
  const sources=[...graph.sources].filter(b=>members.has(b));
  const side=.23;
  if(o.landmarks)for(const b of sources)o.landmarks.cube('source',center(b).toArray(),b,side);
  const dots=o.batch('consumers',o.marker,sources.length,2);
  if(dots?.visible)placeMarkers(dots,sources.map(b=>center(b).toArray()),[side,side,side]);
  o.edge.depthTest=false;
  o.drawStrokes('edges',[...segments].map(([n,lines])=>({segments:lines,network:0,width:.047,color:networkColor(Math.abs(n)).multiplyScalar(n>0?1:.32)})),o.edge,4);
  if(o.options.highlight&&members.size)return o.options.invertHighlight?o.outside(bp,members,slice,hidden):members;
}
