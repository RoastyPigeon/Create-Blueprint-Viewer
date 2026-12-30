// Logistics view of 彩虹调试: item routes, their directions and shared inventories.
import {isPlainFunnel} from './block-families.ts';
import {Color,Matrix4,Quaternion,Vector3} from 'three';
import {visible,type Blueprint,type Block,type Slice} from './blueprint.ts';
import {directions} from './neighborhood.ts';
import {mergedOutline,type Segment} from './kinetic-paths.ts';
import {arrowHead,placeMarkers} from './overlay-marks.ts';
import {ITEMS,MIXED,PACKAGES} from './cargo-kinds.ts';
import type {PackageFace} from './package-marker.ts';
import type { KineticOverlay } from './kinetic-overlay.ts';
import {networkColor,structureBorder,type Stroke} from './kinetic-style.ts';
import {transportSegment} from './transport-geometry.ts';
import {localTransportRoute,type transportRoutes,type TransportEdge} from './transport-routes.ts';
import {fluidChain,type FluidRoutes} from './fluid-routes.ts';

/** Routes of parts picked together; a network picked as a whole is taken as it is. */
export function togetherRoute(graph:ReturnType<typeof transportRoutes>,blocks:Block[]){
  const total=new Map<number,number>(),mine=new Map<number,number>(),count=(m:Map<number,number>,i:number)=>m.set(i,(m.get(i)??0)+1);
  for(const i of graph.byBlock.values())count(total,i);
  const distinct=[...new Set(blocks)];
  for(const b of distinct)count(mine,graph.byBlock.get(b)!);
  const whole=new Set([...mine].filter(([i,n])=>n===total.get(i)).map(([i])=>i)),members=new Set<Block>(),edges=new Set<TransportEdge>();
  for(const [b,i] of graph.byBlock)if(whole.has(i))members.add(b);
  for(const i of whole)for(const e of graph.groups[i])edges.add(e);
  for(const b of distinct)if(!whole.has(graph.byBlock.get(b)!)){
    const route=localTransportRoute(graph,b);
    for(const m of route.members)members.add(m);
    for(const e of route.edges)edges.add(e);
  }
  return {members,edges};
}
export function drawTransport(o:KineticOverlay,bp:Blueprint,selected:Block|undefined,slice:Slice,hidden:Set<Block>){
  for(const mesh of o.meshes.values()){mesh.count=0;mesh.visible=false;}
  o.useNetworkMask=false;o.focused=undefined;o.shown=[];o.transportVisible=0;
  const graph=o.ensureTransport(bp),pool=selected&&graph.sharedInventories.find(p=>p.storage.includes(selected)||p.ports.includes(selected));
  const entry=selected&&pool?.storage.includes(selected)?pool.ports[0]:selected;
  const candidate=entry&&graph.byBlock.get(entry);
  const itemFocus=candidate!==undefined&&(graph.cargo.blocks.get(entry!)!&(o.transportLayer==='packages'?PACKAGES:o.transportLayer==='items'?ITEMS:MIXED))&&o.visibleNetwork('transport',candidate+1)?candidate:undefined;
  // Fluid routes share the view. A part on both kinds of route opens its item route first.
  const layer=o.transportLayer,fluids=layer==='all'||layer==='fluids'?o.ensureFluids(bp):undefined;
  const wanted=layer==='items'?ITEMS:layer==='packages'?PACKAGES:MIXED,boxes:PackageBox[]=[];
  const netsOf=(b:Block)=>[...fluids?.attached.get(b)??[fluids?.byBlock.get(b)]].filter((i):i is number=>i!==undefined&&o.visibleNetwork('fluid',i+1));
  const nets=selected?netsOf(selected):[],fluidPick=nets.find(i=>o.focusGroup.length>1&&o.focusGroup.every(b=>netsOf(b).includes(i)))??nets[0];
  const fluidFocus=layer==='fluids'||itemFocus===undefined?fluidPick:undefined;
  const itemsOn=layer!=='fluids'&&fluidFocus===undefined,fluidsOn=!!fluids&&(layer==='fluids'||itemFocus===undefined);
  const focus=itemsOn?itemFocus:undefined;
  o.transportFocus=focus;o.fluidFocus=fluidsOn?fluidFocus:undefined;
  // A network picked as a whole is taken as it is; a picked part is followed through containers with one way on.
  o.fluidGroups=o.fluidFocus===undefined?undefined:o.focusGroup.length>1?new Set([o.fluidFocus]):fluidChain(fluids!,selected!);
  // Several parts picked together: their networks, each followed from every picked part (whole when all of it is picked).
  const together=itemsOn&&focus!==undefined&&o.focusGroup.length>1?o.focusGroup.filter(b=>{const i=graph.byBlock.get(b);return i!==undefined&&o.visibleNetwork('transport',i+1);}):[];
  const focusSet=together.length?new Set(together.map(b=>graph.byBlock.get(b)!)):undefined;
  o.transportGroups=focusSet;
  const inFocus=(index:number)=>focusSet?focusSet.has(index):focus===undefined||index===focus;
  const local=entry&&focus!==undefined&&!o.options.fullTransport?together.length?togetherRoute(graph,together):localTransportRoute(graph,entry):undefined;
  o.transportMembers=local?.members;
  const contours:Stroke[]=[];
  const strokes:Stroke[]=[],members=new Set<Block>();
  const shows=(b:Block)=>!hidden.has(b)&&visible(b.pos,slice);
  if(itemsOn&&pool&&(focus!==undefined||!pool.ports.length))for(const block of [...pool.storage,...pool.ports]){
    if(shows(block)){members.add(block);local?.members.add(block);}
  }
  const center=(b:Block)=>new Vector3(...b.pos).addScalar(.5);
  for(const [index,edges] of itemsOn?graph.groups.entries():[]){
    if(!o.visibleNetwork('transport',index+1))continue;
    if(!inFocus(index))continue;
    const segments:Segment[]=[];
    for(const edge of edges){
      if(local&&!local.edges.has(edge))continue;
      const {from,to,directed,storageBothWays}=edge,cargo=graph.cargo.edges.get(edge)!;
      if(!(cargo&wanted))continue;
      if(!shows(from)||!shows(to))continue;
      if((edge.fromAnchor&&!shows(edge.fromAnchor))||(edge.toAnchor&&!shows(edge.toAnchor)))continue;
      members.add(from);members.add(to);o.transportVisible++;
      const [a,b]=transportSegment(edge);
      const delta=b.clone().sub(a);
      const scale=.5/Math.max(Math.abs(delta.x),Math.abs(delta.y),Math.abs(delta.z));
      if(graph.containers.has(from))a.addScaledVector(delta,scale);
      if(graph.containers.has(to))b.addScaledVector(delta,-scale);
      if(a.distanceToSquared(b)<1e-10)continue;
      segments.push([a.toArray(),b.toArray()]);
      const open=edge.requiresRotation||(!directed&&!storageBothWays),both=!!storageBothWays;
      // Packages: boxes with the direction printed on them. Items and packages: an arrow, then a box.
      const box=!!(cargo&PACKAGES&wanted),plain=!!(cargo&ITEMS&wanted);
      if(box){
        const length=a.distanceTo(b),n=Math.max(1,Math.round(length/2)),size=Math.min(.2,length*.4);
        for(let i=0;i<n;i++)boxes.push({at:a.clone().lerp(b,n===1?plain?.72:.55:(i+(plain?.72:.5))/n),dir:b.clone().sub(a).normalize(),size,face:open?'none':both?'both':'one',color:networkColor(index+1)});
      }
      if(open&&plain&&!box&&o.landmarks)o.landmarks.line('unknownDirection',a.toArray(),b.toArray(),from);
      if(open||!plain)continue;
      const arrow=(start:Vector3,end:Vector3)=>{
        const head=arrowHead(start,end,{at:box?.42:both?.87:.66,length:both||box?.13:.19,halfWidth:.09,planes:2});
        if(head.length)o.landmarks?.add('itemArrow',head[0][0],from);
        segments.push(...head);
      };
      arrow(a,b);if(both)arrow(b,a);
    }
    if(segments.length)strokes.push({segments,color:networkColor(index+1),network:index,width:.042});
  }
  for(const container of itemsOn?graph.storageGroups:[]){
    const index=graph.byBlock.get(container.members[0])!;
    if(!o.visibleNetwork('transport',index+1))continue;
    if(!inFocus(index))continue;
    if(local&&!local.members.has(container.members[0]))continue;
    if(!container.members.some(b=>graph.cargo.blocks.get(b)!&wanted))continue;
    const parts=container.members.filter(shows);
    if(!parts.length)continue;
    const picked=selected&&graph.containers.get(selected)===container;
    const color=networkColor(index+1);
    contours.push({segments:mergedOutline(parts),color,network:index,width:picked?structureBorder.selected:structureBorder.normal});
  }
  for(const [block,index] of itemsOn?graph.byBlock:[]){
    // A crushing wheel shared by two controllers shows with either route.
    const own=graph.controllersOf.get(block)?.map(c=>graph.byBlock.get(c)!)??[index];
    if(!own.some(n=>o.visibleNetwork('transport',n+1)))continue;
    if(!shows(block)||!(graph.cargo.blocks.get(block)!&wanted))continue;
    o.targets.add(bp,block);
    if(!own.some(inFocus))continue;
    if(local&&!local.members.has(block))continue;
    members.add(block);
    for(const exit of graph.exits.get(block)??[]){
      const cargo=graph.cargo.exits.get(block)!;if(!(cargo&wanted))continue;
      const start=center(block),dir=new Vector3(...directions[exit]);
      const point=(t:number)=>start.clone().addScaledVector(dir,t).toArray();
      let segments:Segment[]=[[point(.12),point(.36)],[point(.45),point(.66)]];
      if(isPlainFunnel(bp.palette[block.state].name)){
        const lip=start.clone().addScaledVector(dir,dir.y===0?.28:.32);
        if(dir.y===0)lip.y-=.32;
        const outward=dir.y===0?new Vector3(0,-1,0):dir;
        const beyond=(distance:number)=>lip.clone().addScaledVector(outward,distance).toArray();
        // The input stroke ends at the block centre. Continue it to the mouth;
        // only the free item outside the funnel uses the dashed marker.
        strokes.push({segments:[[start.toArray(),lip.toArray()]],width:.042,color:networkColor(index+1),network:index});
        segments=[[lip.toArray(),beyond(.18)],[beyond(.24),beyond(.43)]];
      }
      o.landmarks?.line('itemExit',segments[0][0],segments[1][1],block);
      strokes.push({segments,width:.065,color:networkColor(index+1),network:index});
      if(cargo&PACKAGES&wanted)boxes.push({at:new Vector3(...segments[segments.length-1][1]).addScaledVector(dir,.1),dir,size:.15,face:'one',color:networkColor(index+1)});
    }
  }
  if(fluids&&fluidsOn)drawFluids(o,bp,fluids,graph.groups.length,o.fluidGroups,shows,strokes,members);
  drawBoxes(o,boxes);
  o.storageOutlines.visible=contours.length>0;
  o.drawStrokes('storage-contours',contours,o.storageEdge,4);
  o.edge.depthTest=false;o.drawStrokes('edges',strokes,o.edge,4);
  if(!o.options.highlight||!members.size)return;
  return o.options.invertHighlight?o.outside(bp,members,slice,hidden):members;
}

interface PackageBox {at:Vector3;dir:Vector3;size:number;face:PackageFace;color:Color}
/** Package boxes lie along their stretch; the printed arrow follows it. */
function drawBoxes(o:KineticOverlay,boxes:PackageBox[]){
  const m=new Matrix4(),q=new Quaternion(),s=new Vector3(),right=new Vector3(1,0,0);
  for(const face of ['one','both','none'] as const){
    const list=boxes.filter(b=>b.face===face),mesh=o.batch('package-'+face,o.packageBox[face],list.length,5);
    if(!mesh||!list.length)continue;
    list.forEach((b,i)=>{mesh.setMatrixAt(i,m.compose(b.at,q.setFromUnitVectors(right,b.dir),s.setScalar(b.size)));mesh.setColorAt(i,b.color);});
    mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor!.needsUpdate=true;mesh.computeBoundingSphere();
  }
}

/** Fluid networks share one blue–cyan family so they never take an item route's rainbow colour. */
export function fluidColor(index:number){return new Color().setHSL(.52+((index*.382)%1)*.12,.85,.58);}
/**
 * Fluid routes as a bead line: a line through the pipes with a bead on every pipe block, small
 * chevrons between beads in the pumped direction, and a diamond on each pump.
 */
function drawFluids(o:KineticOverlay,bp:Blueprint,fluids:FluidRoutes,offsetIndex:number,focus:ReadonlySet<number>|undefined,shows:(b:Block)=>boolean,strokes:Stroke[],members:Set<Block>){
  const center=(b:Block)=>new Vector3(...b.pos).addScalar(.5),beads:{pos:number[];color:Color}[]=[],pumpMarks:{pos:number[];color:Color}[]=[];
  for(const b of fluids.byBlock.keys())if(shows(b))o.targets.add(bp,b);
  for(const [index,edges] of fluids.groups.entries()){
    if(focus&&!focus.has(index)||!o.visibleNetwork('fluid',index+1))continue;
    const color=fluidColor(index),light=color.clone().lerp(new Color(0xffffff),.6);
    const line:Segment[]=[],marks:Segment[]=[],pumps=new Set<Block>(),pipes=new Set<Block>();
    for(const {from,to,face,dir} of edges){
      if(!shows(from)||!shows(to))continue;
      members.add(from);members.add(to);pipes.add(from);if(!fluids.containers.has(to))pipes.add(to);
      for(const part of fluids.containers.get(to)??[])if(shows(part))members.add(part);
      for(const b of [from,to])if(bp.palette[b.state].name==='create:mechanical_pump')pumps.add(b);
      o.transportVisible++;
      const step=new Vector3(...directions[face]);
      const a=center(from),b=fluids.containers.has(to)?a.clone().addScaledVector(step,.5):a.clone().add(step);
      line.push([a.toArray(),b.toArray()]);
      if(dir){
        const head=arrowHead(dir>0?a:b,dir>0?b:a,{at:.58,length:.1,halfWidth:.08,planes:2});
        if(head.length)o.landmarks?.add('pipeArrow',head[0][0],from);
        marks.push(...head);
      }
    }
    // Open to the world: dashed, pointing the way the fluid goes.
    for(const open of fluids.opens){
      if(open.group!==index||!shows(open.pipe))continue;
      members.add(open.pipe);pipes.add(open.pipe);if(bp.palette[open.pipe.state].name==='create:mechanical_pump')pumps.add(open.pipe);
      const step=new Vector3(...directions[open.face]),start=center(open.pipe),point=(t:number)=>start.clone().addScaledVector(step,t);
      line.push([point(0).toArray(),point(.42).toArray()],[point(.52).toArray(),point(.64).toArray()],[point(.74).toArray(),point(.86).toArray()]);
      o.landmarks?.line('pipeExit',point(.52).toArray(),point(.86).toArray(),open.pipe);
      if(open.dir)marks.push(...arrowHead(open.dir>0?start:point(.9),open.dir>0?point(.9):start,{at:open.dir>0?1:.2,length:.12,halfWidth:.09,planes:2}));
    }
    if(o.landmarks){
      for(const pump of pumps)o.landmarks.add('pump',center(pump).toArray(),pump);
      for(const pipe of pipes)if(!pumps.has(pipe))o.landmarks.add('bead',center(pipe).toArray(),pipe);
    }
    for(const pump of pumps)pumpMarks.push({pos:center(pump).toArray(),color});
    if(!line.length)continue;
    const network=offsetIndex+index;
    strokes.push({segments:line,color,network,width:.05});
    if(marks.length)strokes.push({segments:marks,color:light,network,width:.026});
    for(const b of pipes)if(!pumps.has(b))beads.push({pos:center(b).toArray(),color:light});
  }
  const mesh=o.batch('fluid-beads',o.fluidBead,beads.length,5);
  if(mesh&&beads.length){
    placeMarkers(mesh,beads.map(b=>b.pos),[.2,.2,.2]);
    beads.forEach((b,i)=>mesh.setColorAt(i,b.color));mesh.instanceColor!.needsUpdate=true;
  }
  const pumps=o.batch('fluid-pumps',o.fluidPump,pumpMarks.length,5);
  if(pumps&&pumpMarks.length){
    placeMarkers(pumps,pumpMarks.map(p=>p.pos),[.4,.56,.4]);
    pumpMarks.forEach((p,i)=>pumps.setColorAt(i,p.color));pumps.instanceColor!.needsUpdate=true;
  }
}
