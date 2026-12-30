// Dynamic-structure view of 彩虹调试: assemblers, structure outlines, chassis and actors.
import {Color,Matrix4,Vector3} from 'three';
import {visible,type Blueprint,type Block,type Slice} from './blueprint.ts';
import {directions} from './neighborhood.ts';
import {mergedOutline,type Segment} from './kinetic-paths.ts';
import type { KineticOverlay } from './kinetic-overlay.ts';
import {EDGE_LAYER,networkColor,SOURCE,structureBorder,type Stroke} from './kinetic-style.ts';
import {structureActors} from './structure-actors.ts';
import type {DynamicStructure} from './dynamic-structures.ts';
import {drawMotionTag,type MotionKind} from './efficiency-gauges.ts';

export function drawDynamic(o:KineticOverlay,bp:Blueprint,selected:Block|undefined,slice:Slice,hidden:Set<Block>){
  for(const m of o.meshes.values()){m.count=0;m.visible=false;}
  o.useNetworkMask=false;o.focused=undefined;o.shown=[];
  const dyn=o.dynamic!,edges:Stroke[]=[],members=new Set<Block>();
  // The structure being looked at: the one an assembler drives, else the innermost one holding the block.
  const own=o.dynamicOf(selected);
  const shows=(b:Block)=>!hidden.has(b)&&visible(b.pos,slice);
  const rowsFor=(s:DynamicStructure)=>structureActors(bp,s,dyn.byBlock,o.actorMotion.get(s)??'unknown',o.actorVisitOrder);
  o.actorRows=own?rowsFor(own):[];
  if(o.options.actorLabels)for(const structure of o.assembled){
    if(!o.displayed.has(structure))continue;
    const rows=structure===own?o.actorRows:rowsFor(structure);
    for(const row of rows){
      if(!shows(row.block)||o.hiddenActorLabels.has(row.block))continue;
      const sprite=o.addLabel(row.label,new Vector3(...row.position),.46,'#ffffff',true);
      if(sprite){
        sprite.userData.actor=row.block;
        o.landmarks?.add('actor',sprite.position.toArray(),row.block,row.label,sprite);
      }
    }
  }
  // Start from the assemblers only. A structure's outline appears when its own switch is on,
  // or when it is simulated as assembled and selected.
  const drawn=dyn.structures.filter(s=>o.displayed.has(s)||o.assembled.has(s)&&s===own);
  const bodies=new Set<Block>();
  for(const s of drawn){
    const parts=s.members.filter(shows);if(!parts.length)continue;
    const focus=s===own,color=networkColor(s.index);
    edges.push({network:0,segments:mergedOutline(parts),width:focus?.032:.02,color});
    for(const b of parts){bodies.add(b);members.add(b);}
    const at=new Vector3(...s.anchor.pos).addScalar(.5).add(new Vector3(0,.95,0));
    // The kind of movement as an icon: bearings turn, pistons, pulleys and gantries slide, cart assemblers ride a minecart.
    const motion:MotionKind=s.kind.includes('轴承')?'rotate':s.kind.includes('矿车')?'cart':'translate',text=`结构 ${s.index} · ${s.members.length} 块${o.assembled.has(s)?' · 已组装':''}`;
    const tag=o.addGauge('motion:'+motion+'|'+text+'|'+color.getHexString()+'|'+focus,()=>drawMotionTag(motion,text,'#'+color.getHexString(),focus),at,.028,focus?1e6:s.members.length);
    if(tag)tag.userData.block=s.anchor;
  }
  const inDrawn=new Set(drawn.flatMap(s=>s.members));
  // Chassis: a green square on every glueable face; the selected chassis (or those of the focused
  // structure) get a label, and the selected one outlines what it takes along.
  const slime=new Color(0x7bd36b),picked=selected&&dyn.chassis.find(c=>c.block===selected);
  for(const c of dyn.chassis){
    if(!shows(c.block)||c!==picked&&!inDrawn.has(c.block))continue;
    const centre=c.block.pos.map(v=>v+.5);
    for(const face of c.faces){
      const n=directions[face],axis=n.findIndex(v=>v!==0),u=(axis+1)%3,v=(axis+2)%3,inset=.36;
      const corner=(a:number,b:number)=>{const p=[...centre];p[axis]+=n[axis]*.505;p[u]+=a*inset;p[v]+=b*inset;return p as Block['pos'];};
      const square:[number,number][]=[[-1,-1],[1,-1],[1,1],[-1,1]];
      edges.push({network:0,width:c===picked?.04:.026,color:slime,segments:[
        ...square.map((s,i)=>[corner(...s),corner(...square[(i+1)%4])] as Segment),[corner(-1,-1),corner(1,1)],[corner(1,-1),corner(-1,1)]]});
    }
    if(c===picked||c.faces.length&&own&&inDrawn.has(c.block)&&own.members.includes(c.block)){
      const names:Record<string,string>={up:'上',down:'下',north:'北',south:'南',east:'东',west:'西'};
      o.addLabel(`底盘 · 黏 ${c.faces.map(f=>names[f]).join('')||'无'} · 范围 ${c.range} · 带 ${c.carried.length} 块`,new Vector3(...centre).add(new Vector3(0,.8,0)),.24,'#bff0b0');
    }
    if(c===picked&&c.carried.length){edges.push({network:0,segments:mergedOutline(c.carried),width:.022,color:slime});for(const b of c.carried)members.add(b);}
  }
  if(o.options.assemblers)for(const a of dyn.assemblers){
    if(!shows(a))continue;
    o.landmarks?.add('assembler',new Vector3(...a.pos).addScalar(.5).toArray(),a);
    const carries=dyn.structures.some(s=>s.anchor===a);
    edges.push({network:0,segments:mergedOutline([a]),width:a===selected?structureBorder.selected:carries?structureBorder.normal:.024,color:a===selected?SOURCE:carries?structureBorder.color:new Color(0x8f7f55)});
    members.add(a);
  }
  // Default: only the edges you can see, hidden by the outlined blocks in front.
  for(const c of dyn.chassis)if(shows(c.block)&&(c===picked||inDrawn.has(c.block)))bodies.add(c.block);
  if(o.options.assemblers)for(const a of dyn.assemblers)if(shows(a))bodies.add(a);
  const occlude=edges.length>0;
  o.edge.depthTest=occlude;
  o.drawStrokes('edges',edges,o.edge,4);
  const front=o.batch('front-depth',o.front,occlude?bodies.size:0,3);
  if(front?.visible){
    front.layers.set(EDGE_LAYER);
    const m=new Matrix4();let i=0;
    for(const b of bodies)front.setMatrixAt(i++,m.makeTranslation(b.pos[0]+.5,b.pos[1]+.5,b.pos[2]+.5));
    front.instanceMatrix.needsUpdate=true;front.computeBoundingSphere();
  }
  if(!o.options.highlight)return;
  if(o.options.invertHighlight){
    // With no outlines enabled the overview normally highlights assemblers only.
    // Use actual structure membership here so the stationary building is visible.
    return o.outside(bp,drawn.length?inDrawn:dyn.byBlock,slice,hidden);
  }
  return members.size?members:undefined;
}
