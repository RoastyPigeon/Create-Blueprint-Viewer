import type {Block, Blueprint, State} from './blueprint.ts';
import {axisOf, directions, offset} from './neighborhood.ts';
import {gearsMesh,type KineticNode} from './kinetic-networks.ts';

type Pos=Block['pos'];
export type Segment=[Pos,Pos];
const center=(p:Pos)=>p.map(v=>v+.5) as Pos;
export function transmissionLines(nodes:KineticNode[]){
  const shafts:Segment[]=[],gearLinks:Segment[]=[],included=new Set(nodes);
  for(const node of nodes){
    const start=center(node.block.pos),connected=new Set<string>();
    for(const other of node.neighbors){
      if(!included.has(other))continue;
      const d=other.block.pos.map((v,i)=>v-node.block.pos[i]) as Pos;
      const distance=d.reduce((sum,v)=>sum+Math.abs(v),0);
      const first=(d.find(v=>v!==0)??0)>0;
      if(gearsMesh(node.ports,other.ports,d,distance)){
        // Adjacent small gears already touch at their rims. Diagonal contacts need a visible path.
        if(first&&distance===2)gearLinks.push([start,center(other.block.pos)]);
      }else{
        connected.add(d.join(','));
        if(first)shafts.push([start,center(other.block.pos)]);
      }
    }
    for(const face of node.ports.shafts){
      const delta=directions[face];
      if(!connected.has(delta.join(',')))shafts.push([start,offset(start,delta.map(n=>n*.5))]);
    }
  }
  return {shafts,gearLinks};
}

// Same paths as transmissionLines, split at each joint so each half can carry its own part's speed colour.
export function halfLines(nodes:KineticNode[]){
  const halves:{node:KineticNode;segment:Segment}[]=[],gearLinks:{a:KineticNode;b:KineticNode;segment:Segment}[]=[],included=new Set(nodes);
  for(const node of nodes){
    const start=center(node.block.pos),connected=new Set<string>();
    for(const other of node.neighbors){
      if(!included.has(other))continue;
      const d=other.block.pos.map((v,i)=>v-node.block.pos[i]) as Pos;
      const distance=d.reduce((sum,v)=>sum+Math.abs(v),0);
      if(gearsMesh(node.ports,other.ports,d,distance)){
        if(distance===2&&(d.find(v=>v!==0)??0)>0)gearLinks.push({a:node,b:other,segment:[start,center(other.block.pos)]});
        continue;
      }
      connected.add(d.join(','));
      halves.push({node,segment:[start,offset(start,d.map(v=>v*.5))]});
    }
    for(const face of node.ports.shafts){
      const delta=directions[face];
      if(!connected.has(delta.join(',')))halves.push({node,segment:[start,offset(start,delta.map(n=>n*.5))]});
    }
  }
  return {halves,gearLinks};
}

// Examine the four cells around each grid edge. Two face-sharing cells make a flat surface, so their seam vanishes.
export function mergedOutline(blocks:Block[]):Segment[]{
  const strides=[4099*4099,4099,1];
  const key=(p:Pos)=>p[0]*strides[0]+p[1]*strides[1]+p[2];
  const occupied=new Set(blocks.map(b=>key(b.pos))),lines:Segment[]=[];
  for(let axis=0;axis<3;axis++){
    const u=(axis+1)%3,v=(axis+2)%3;
    const runs=new Map<string,number[]>();
    for(const {pos} of blocks)for(let du=0;du<=1;du++)for(let dv=0;dv<=1;dv++){
      const p=[...pos] as Pos;p[u]+=du;p[v]+=dv;
      const at=key(p);let mask=0;
      for(let i=0;i<4;i++){
        if(occupied.has(at-(i>>1)*strides[u]-(i&1)*strides[v]))mask|=1<<i;
      }
      const bit=1<<((du<<1)|dv);
      if((mask&-mask)!==bit||[3,5,10,12,15].includes(mask))continue;
      const rail=p[u]+','+p[v],values=runs.get(rail);
      if(values)values.push(p[axis]);else runs.set(rail,[p[axis]]);
    }
    for(const [key,values] of runs){
      const [a,b]=key.split(',').map(Number);values.sort((i,j)=>i-j);
      for(let i=0;i<values.length;i++){
        const start:Pos=[0,0,0];start[u]=a;start[v]=b;start[axis]=values[i];
        while(i+1<values.length&&values[i+1]===values[i]+1)i++;
        const end=[...start] as Pos;end[axis]=values[i]+1;lines.push([start,end]);
      }
    }
  }
  return lines;
}


// Create uses a six-voxel shaft and an eight-voxel gantry pole on both target versions.
export function thinShaft(state:State){
  const radius=state.name==='create:shaft'?3/16:state.name==='create:gantry_shaft'?4/16:0;
  if(!radius)return;
  const facing=state.properties.facing;
  const axis=state.name==='create:shaft'?state.properties.axis:directions[facing]&&axisOf(facing);
  if(axis!=='x'&&axis!=='y'&&axis!=='z')return;
  return {dim:'xyz'.indexOf(axis),radius};
}

// Shaft runs share a cross-section. Keep gaps and perpendicular neighbours separate.
export function kineticOutline(nodes:KineticNode[],bp:Blueprint):Segment[]{
  const boxes:Block[]=[],runs=new Map<string,{axis:number;radius:number;positions:Pos[]}>();
  for(const {block} of nodes){
    const shaft=thinShaft(bp.palette[block.state]);
    if(!shaft){boxes.push(block);continue;}
    const {dim:axis,radius}=shaft,key=[axis,radius,block.pos[(axis+1)%3],block.pos[(axis+2)%3]].join(',');
    let run=runs.get(key);
    if(!run){run={axis,radius,positions:[]};runs.set(key,run);}
    run.positions.push(block.pos);
  }
  const segments=mergedOutline(boxes);
  for(const {axis,radius,positions} of runs.values()){
    positions.sort((a,b)=>a[axis]-b[axis]);
    for(let i=0;i<positions.length;i++){
      const low=center(positions[i]),high=[...low] as Pos;
      for(let d=0;d<3;d++){low[d]-=d===axis ? .5 : radius;high[d]+=d===axis ? .5 : radius;}
      while(i+1<positions.length&&positions[i+1][axis]===positions[i][axis]+1)i++;
      high[axis]=positions[i][axis]+1;
      for(let d=0;d<3;d++)for(let mask=0;mask<4;mask++){
        const a=[...low] as Pos;
        if(mask&1)a[(d+1)%3]=high[(d+1)%3];
        if(mask&2)a[(d+2)%3]=high[(d+2)%3];
        const b=[...a] as Pos;b[d]=high[d];segments.push([a,b]);
      }
    }
  }
  return segments;
}

export function selectedAxis(node:KineticNode):Segment|undefined{
  const {ports}=node;
  const axis=ports.axis??(ports.shafts.length===1?axisOf(ports.shafts[0]):undefined);
  if(!axis)return;
  const sockets=ports.shafts.filter(face=>axisOf(face)===axis);
  if(!sockets.length)return;
  const start=center(node.block.pos),ends=sockets.map(face=>offset(start,directions[face].map(v=>v*.5)));
  if(ends.length===1)return [start,ends[0]];
  const dim='xyz'.indexOf(axis);
  ends.sort((a,b)=>a[dim]-b[dim]);
  return [ends[0],ends[1]];
}
