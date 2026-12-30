import {panelBounds} from './factory-panels.ts';
import {Color,Group,type Camera,type WebGLRenderer} from 'three';
import type {Block,Blueprint,Slice} from './blueprint.ts';
import {visible} from './blueprint.ts';
import {OutlineLayer,type OutlineBox,type Stroke} from './outline-layer.ts';
import {networksForSelection,storageNetworks,type StorageNetwork} from './storage-networks.ts';

// Create LogisticallyLinkedClientHandler highlights each linked block in blue. Here each network is one
// merged contour in its own stable colour, drawn like the 彩虹调试 borders (far-side edges hidden).
export class NetworkOverlay extends Group {
 networks:StorageNetwork[]=[];enabled=false;
 private blueprint?:Blueprint;
 readonly outline=new OutlineLayer();
 constructor(){super();this.visible=false;}
 load(bp:Blueprint){this.reset();this.blueprint=bp;this.networks=storageNetworks(bp);}
 update(selected:Block|undefined,slice:Slice,hidden:Set<Block>,slot?:string){
  this.visible=this.enabled&&this.networks.length>0;if(!this.visible){this.outline.clear();return;}
  const strokes:(Stroke&{layer:number})[]=[],bodies:OutlineBox[]=[],seen=new Set<Block>();
  for(const network of networksForSelection(this.networks,selected,slot)){
   const blocks:Block[]=[],boxes:OutlineBox[]=[];let layer=0;
   for(const b of network.blocks){
    if(hidden.has(b)||!visible(b.pos,slice))continue;
    // A multi-panel gauge can sit in several networks: earlier networks get a wider rim around the later ones.
    layer=Math.max(layer,this.networks.filter(n=>n.index<network.index&&n.blocks.includes(b)).length);
    const panel=slot&&b===selected?panelBounds(this.blueprint!.palette[b.state],b,slot):undefined;
    if(panel)boxes.push({min:panel.min.toArray(),max:panel.max.toArray()});else blocks.push(b);
    if(!seen.has(b)){seen.add(b);bodies.push(panel?{min:panel.min.toArray(),max:panel.max.toArray()}:{min:b.pos,max:b.pos.map(v=>v+1)});}
   }
   if(blocks.length||boxes.length)strokes.push({segments:OutlineLayer.contour(blocks,boxes),width:.04+.03*layer,color:new Color(network.color),layer});
  }
  // Wider rims first, so the narrower outline on top stays visible.
  strokes.sort((a,b)=>b.layer-a.layer);
  this.outline.set(strokes,bodies);
 }
 renderOutlines(renderer:WebGLRenderer,camera:Camera){if(this.visible)this.outline.render(renderer,camera);}
 reset(){this.outline.clear();this.networks=[];this.enabled=false;this.visible=false;}
 dispose(){this.reset();this.outline.dispose();}
}
