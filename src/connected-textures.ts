import {horizontalDisplayState} from './horizontal-connections.ts';
import {multiblockRule} from './multiblock-rules.ts';
import type {SurfaceRule} from './resource-atlas-rules.ts';
import { Vector3 } from 'three';
import {applyAtlasTile,rectangleIndex} from './ct-atlas.ts';
import type { State, Block } from './blueprint.ts';
import type { Surface } from './model-parts.ts';
import { Neighborhood, directions, axisOf, opposite, offset, isCopycat, textureNeighbor } from './neighborhood.ts';
import type { Resources } from './resources.ts';
export const isStainedGlass=(s:State)=>/^minecraft:[a-z_]+_stained_glass(?:_pane)?$/.test(s.name);
export const isFramedGlass=(s:State)=>/^create:(?:(?:horizontal|vertical)_)?framed_glass$/.test(s.name);
const isFramedPane=(s:State)=>/^create:(?:(?:horizontal|vertical)_)?framed_glass_pane$/.test(s.name);
const isCreateWindow=(s:State)=>/^create:[a-z_]+_window(?:_pane)?$/.test(s.name);
export interface CTContext {up:boolean;down:boolean;left:boolean;right:boolean;topLeft:boolean;topRight:boolean;bottomLeft:boolean;bottomRight:boolean}
export function omniIndex(c:CTContext){
  let x=Number(c.up)+2*Number(c.down),y=Number(c.left)+2*Number(c.right);
  const borders=[c.up,c.down,c.left,c.right].filter(v=>!v).length;
  if(borders===0){x+=Number(c.topRight)+2*Number(c.topLeft);y+=2*Number(c.bottomRight)+Number(c.bottomLeft);}
  if(borders===1){
    if(!c.right&&(c.topLeft||c.bottomLeft)){y=4;x=-1+Number(c.bottomLeft)+2*Number(c.topLeft);}
    if(!c.left&&(c.topRight||c.bottomRight)){y=5;x=-1+Number(c.bottomRight)+2*Number(c.topRight);}
    if(!c.down&&(c.topLeft||c.topRight)){y=6;x=-1+Number(c.topLeft)+2*Number(c.topRight);}
    if(!c.up&&(c.bottomLeft||c.bottomRight)){y=7;x=-1+Number(c.bottomLeft)+2*Number(c.bottomRight);}
  }
  if(borders===2&&((c.up&&c.left&&c.topLeft)||(c.down&&c.left&&c.bottomLeft)||(c.up&&c.right&&c.topRight)||(c.down&&c.right&&c.bottomRight)))x+=3;
  return x+8*y;
}
export function casingFace(s:State,face:string):string|undefined{
  const id=s.name,p=s.properties,axis=axisOf(face);
  const match=id.match(/^create:(andesite|brass|copper|shadow_steel|refined_radiance)_casing$/);
  if(match)return match[1];
  if(id==='create:gearbox')return axis===p.axis?'andesite':undefined;
  if(id==='create:encased_fluid_pipe')return p[face]!=='true'?'copper':undefined;
  const encased=id.match(/^create:(andesite|brass)_encased_(shaft|(?:large_)?cogwheel)$/);
  if(!encased)return;
  if(encased[2]==='shaft')return axis!==p.axis?encased[1]:undefined;
  return axis===p.axis&&p[['up','east','south'].includes(face)?'top_shaft':'bottom_shaft']!=='true'?encased[1]:undefined;
}
const nativeCT=(s:State)=>isCopycat(s)||Object.keys(directions).some(d=>!!casingFace(s,d))||/^create:(andesite|brass)_encased_(large_)?cogwheel$/.test(s.name)||isFramedGlass(s)||isFramedPane(s)||isCreateWindow(s);
export const hasCT=(s:State,res?:Resources)=>nativeCT(s)||!!(res&&!multiblockRule(s)&&res.connectedAtlases.forState(res,s).size);
const pillarKeys:Record<string,Record<string,string>>={
  x:{up:'east',north:'north',south:'south',down:'west'},
  y:{north:'north',east:'east',south:'south',west:'west'},
  z:{up:'west',west:'south',east:'north',down:'east'},
};
function paletteContext(s:State,b:Block,face:string,world:Neighborhood,layered:boolean,generic?:SurfaceRule):CTContext{
  const axis=layered||generic&&!generic.columns?'y':s.properties.axis??'y',normal=axisOf(face),vertical=normal==='y';
  const positive=['up','south','east'].includes(face);
  let h=normal==='x'?'south':'west',v=vertical?'north':'up';
  // RotatedPillarCTBehaviour uses a rotated basis for horizontal columns.
  if(axis!=='y'){
    if(vertical && axis==='x'){h='north';v='east';}
    else if(!vertical && axis!==normal){h=positive?'up':'down';v=axis==='x'?'east':'north';}
  }
  if(positive)h=opposite[h];
  if(face==='down'){h=opposite[h];v=opposite[v];}
  const flip=axis==='x'?(!positive && normal!=='x'):axis==='z'&&!positive&&face!=='north';
  if(flip)h=opposite[h];
  if(flip && !(axis==='x'&&face==='north') && !(axis==='z'&&face==='west'))v=opposite[v];
  const same=(other:State)=>{
    if(other.name!==s.name)return false;
    if(generic?.match==='state')return Object.keys(s.properties).length===Object.keys(other.properties).length&&Object.entries(s.properties).every(([k,v])=>other.properties[k]===v);
    if(generic?.match==='facing')return other.properties.facing===s.properties.facing;
    if(generic)return generic.match==='block'||other.properties.axis===s.properties.axis;
    return layered||(other.properties.axis??'y')===axis;
  };
  const connects=(x:number,y:number)=>{
    const d=directions[h].map((n,i)=>n*x+directions[v][i]*y),q=offset(b.pos,d);
    const other=textureNeighbor(world,b.pos,q,face);
    if(!same(other))return false;
    if((generic||layered||axisOf(face)===axis)&&textureNeighbor(world,b.pos,offset(q,directions[face]),face).name===s.name)return false;
    if(generic||layered||isCopycat(world.at(b.pos))||isCopycat(world.at(q)))return true;
    const accepts=(state:State,dir:string)=>axisOf(dir)===axis||state.properties[pillarKeys[axis]?.[dir]]==='true';
    if(x && !accepts(s,x>0?h:opposite[h]))return false;
    if(y){
      const dir=y>0?v:opposite[v];
      if(!accepts(s,dir)||!accepts(other,opposite[dir]))return false;
    }
    return true;
  };
  const top=connects(0,1),down=connects(0,-1),l=connects(-1,0),r=connects(1,0);
  return {up:top,down,left:l,right:r,topLeft:top&&l&&connects(-1,1),topRight:top&&r&&connects(1,1),bottomLeft:down&&l&&connects(-1,-1),bottomRight:down&&r&&connects(1,-1)};
}
export function connectionContext(s:State,block:Block,face:string,world:Neighborhood,sideCog=false):CTContext{
  const axis=axisOf(face),positive=['up','east','south'].includes(face);
  let h=axis==='x'?[0,0,1]:[-1,0,0],v=axis==='y'?[0,0,-1]:[0,1,0];
  if(positive)h=h.map(n=>-n);
  if(s.name.endsWith('_pane')&&!positive)h=h.map(n=>-n);
  if(face==='down'){h=h.map(n=>-n);v=v.map(n=>-n);}
  if(s.name.includes('encased_')&&s.name.includes('cogwheel')){
    const a=s.properties.axis,reverse=a!=='y'&&axis!=='y'&&positive;
    const flipH=sideCog&&a==='y'&&axis!=='y'||sideCog&&a==='z'&&face==='down'||reverse;
    const flipV=sideCog&&a==='x'&&axis==='z'?face!=='south':reverse;
    if(flipH)h=h.map(n=>-n);if(flipV)v=v.map(n=>-n);
  }
  const connects=(x:number,y:number)=>{
    const pos=offset(block.pos,h.map((n,i)=>n*x+v[i]*y)),other=textureNeighbor(world,block.pos,pos,face),front=textureNeighbor(world,block.pos,offset(pos,directions[face]),face);
    if(sideCog)return other.name===s.name&&other.properties.axis===s.properties.axis||front.name.includes('large_cogwheel')&&front.properties.axis===s.properties.axis;
    if(isFramedPane(s)||isCreateWindow(s)&&s.name.endsWith('_pane'))return other.name===s.name;
    if(isFramedGlass(s)||isCreateWindow(s))return other.name===s.name&&front.name!==s.name;
    const family=casingFace(s,face);
    return !!family&&casingFace(other,face)===family&&casingFace(front,face)!==family;
  };
  const up=connects(0,1),down=connects(0,-1),left=connects(-1,0),right=connects(1,0);
  return{up,down,left,right,topLeft:up&&left&&connects(-1,1),topRight:up&&right&&connects(1,1),bottomLeft:down&&left&&connects(-1,-1),bottomRight:down&&right&&connects(1,-1)};
}
export const isLinearChassis=(s:State)=>s.name==='create:linear_chassis'||s.name==='create:secondary_linear_chassis';
const chassisTextures=/\/(?:linear_chassis_side|secondary_linear_chassis_side|linear_chassis_end|linear_chassis_end_sticky)\.png$/;
/** LinearChassisBlock.ChassisCTBehaviour (Create 6.0.8 / 6.0.10): its own up/right basis and UV flips per chassis axis. */
export function chassisContext(s:State,block:Block,face:string,world:Neighborhood):CTContext{
  const axis=s.properties.axis??'y',normal=axisOf(face),end=normal===axis,horizontalAxis=axis!=='y';
  const positive=['up','south','east'].includes(face);
  let h=!end&&horizontalAxis?(normal!=='y'?'down':axis==='x'?'north':'east'):normal==='x'?'south':'west';
  let v=end?(normal!=='y'?'up':'north'):({x:'east',y:'up',z:'south'} as Record<string,string>)[axis];
  if(positive)h=opposite[h];
  if(face==='down'){h=opposite[h];v=opposite[v];}
  const reverse=end&&horizontalAxis&&positive||!end&&horizontalAxis&&face==='down';
  const sh=(!end&&axis==='x'&&normal!=='y')||reverse?-1:1,sv=reverse?-1:1;
  const kind=(other:State)=>other.name===s.name&&(other.properties.axis??'y')===axis;
  const connects=(x:number,y:number)=>{
    const q=offset(block.pos,directions[h].map((n,i)=>n*x*sh+directions[v][i]*y*sv));
    if(!kind(textureNeighbor(world,block.pos,q,face)))return false;
    // End faces stop connecting where another chassis of the same kind covers the neighbour's face.
    return !end||!kind(textureNeighbor(world,block.pos,offset(q,directions[face]),face));
  };
  const up=connects(0,1),down=connects(0,-1),left=connects(-1,0),right=connects(1,0);
  return {up,down,left,right,topLeft:up&&left&&connects(-1,1),topRight:up&&right&&connects(1,1),bottomLeft:down&&left&&connects(-1,-1),bottomRight:down&&right&&connects(1,-1)};
}
export function connectTextures(s:State,block:Block,world:Neighborhood,parts:Surface[],res:Resources,notes:Set<string>){
  if(isLinearChassis(s)){
    for(const part of parts){
      if(!chassisTextures.test(part.texture))continue;
      const normal=new Vector3().fromBufferAttribute(part.geometry.getAttribute('normal'),0);
      const face=Object.keys(directions).find(d=>normal.dot(new Vector3(...directions[d]))>.999);
      const target=part.texture.replace('.png','_connected.png');
      if(!face||!res.files.has(target))continue;
      applyAtlasTile(part.geometry,8,omniIndex(chassisContext(s,block,face,world)));
      part.texture=target;
    }
    return;
  }
  if(isStainedGlass(s)&&!isCopycat(world.at(block.pos))){
    for(const part of parts){
      const face=part.cullface,step=face&&directions[face];
      if(!step)continue;
      const neighbor=world.at(offset(block.pos,step));
      if(neighbor.name!==s.name)continue;
      if(s.name.endsWith('_pane')&&step[1]&&['north','south','east','west'].some(d=>s.properties[d]!==neighbor.properties[d]))continue;
      const axis=step.findIndex(n=>n!==0),edge=step[axis]>0?1:0,p=part.geometry.getAttribute('position');
      if(Array.from({length:p.count},(_,i)=>Math.abs(p.getComponent(i,axis)-edge)<1e-5).every(Boolean))part.hideAgainst=step;
    }
  }
  const native=nativeCT(s);
  const discovered=native||multiblockRule(s)?undefined:res.connectedAtlases.forState(res,s);
  if(!native&&!discovered?.size)return;
  for(const part of parts){
    const normal=new Vector3().fromBufferAttribute(part.geometry.getAttribute('normal'),0);
    const face=Object.keys(directions).find(d=>normal.dot(new Vector3(...directions[d]))>.999);
    if(!face)continue;
    // Keep the geometry so slicing or hiding the neighbor can reveal this face again.
    const windowBlock=isCreateWindow(s)&&!s.name.endsWith('_pane');
    if(isFramedGlass(s)||isFramedPane(s)||isCreateWindow(s))part.frontOnly=true;
    const adjacentPos=offset(block.pos,directions[face]),adjacent=world.at(adjacentPos);
    let touchingPane=false;
    if((isFramedPane(s)||isCreateWindow(s)&&s.name.endsWith('_pane'))&&adjacent.name===s.name){
      touchingPane=true;
      if(axisOf(face)==='y'){
        // A stacked pane covers the centre post and only the arms it actually shares.
        part.geometry.computeBoundingBox();
        const center=part.geometry.boundingBox!.getCenter(new Vector3());
        const arm=center.x<.43?'west':center.x>.57?'east':center.z<.43?'north':center.z>.57?'south':undefined;
        if(arm)touchingPane=horizontalDisplayState(adjacent,world.blockAt(adjacentPos)!,world).properties[arm]==='true';
      }
    }
    if(!isCopycat(world.at(block.pos))&&(isFramedGlass(s)&&isFramedGlass(adjacent)||windowBlock&&adjacent.name===s.name||touchingPane)){
      const p=part.geometry.getAttribute('position'),axis=directions[face].findIndex(n=>n!==0),edge=directions[face][axis]>0?1:0;
      if(Array.from({length:p.count},(_,i)=>Math.abs(p.getComponent(i,axis)-edge)<1e-5).every(Boolean))part.hideAgainst=directions[face];
    }
    const family=casingFace(s,face),sideCog=/^create:(andesite|brass)_encased_cogwheel$/.test(s.name)&&axisOf(face)!==s.properties.axis;
    let target='',size=8,index=0;
    const rule=discovered?.get(part.texture);
    if(rule){
      if(rule.unresolvedShape){notes.add('资源含连接贴图，但未识别此局部模型的连接规则，暂用基础贴图。');continue;}
      if(!rule.layout){notes.add('资源含连接贴图，但未声明可识别的排列方向，暂用基础贴图。');continue;}
      if(!rule.declared&&!rule.paletteFace)notes.add('按资源中的配套图集预览同类方块的连接；附属自定义连接条件可能不同。');
      const layered=rule.paletteFace==='layered'||rule.paletteFace==='cap'&&s.properties.axis===undefined;
      const c=paletteContext(s,block,face,world,layered,rule.paletteFace?undefined:rule);
      target=rule.target;size=rule.size;
      switch(rule.layout){
       case 'omni':index=omniIndex(c);break;
       case 'rectangle':index=rectangleIndex(c);break;
       case 'cross':index=Number(c.up)+2*Number(c.down)+4*Number(c.left)+8*Number(c.right);break;
       case 'horizontal':index=Number(c.right)+2*Number(c.left);break;
       case 'vertical':index=Number(c.up)+2*Number(c.down);break;
       case 'horizontal_kryppers':index=!c.right&&!c.left?0:!c.right?3:!c.left?2:1;break;
      }
    }else if(isCreateWindow(s)&&part.texture.endsWith('/'+s.name.slice(7).replace(/_pane$/,'')+'.png')){
      if(axisOf(face)==='y')continue;
      const c=connectionContext(s,block,face,world);
      const rectangular=s.name.includes('industrial_iron')||s.name.includes('weathered_iron');
      size=rectangular?4:2;
      index=rectangular?rectangleIndex(c):Number(c.up)+2*Number(c.down);
      target=part.texture.replace('.png',s.name.includes('weathered_iron')?'_1_connected.png':'_connected.png');
    }else if((isFramedGlass(s)||isFramedPane(s))&&part.texture.endsWith('/framed_glass.png')){
      const c=connectionContext(s,block,face,world),verticalFace=axisOf(face)==='y';
      if(s.name.startsWith('create:horizontal_framed_glass')&&!verticalFace){size=2;index=!c.right&&!c.left?0:!c.right?3:!c.left?2:1;target=part.texture.replace('framed_glass.png','horizontal_framed_glass_connected.png');}
      else if(s.name.startsWith('create:vertical_framed_glass')){if(verticalFace)continue;size=2;index=Number(c.up)+2*Number(c.down);target=part.texture.replace('framed_glass.png','vertical_framed_glass_connected.png');}
      else {target=part.texture.replace('.png','_connected.png');index=omniIndex(c);}
    }else if(sideCog&&part.texture.endsWith('_encased_cogwheel_side.png')){
      const c=connectionContext(s,block,face,world,true),vertical=s.properties.axis==='x'||s.properties.axis==='z'&&axisOf(face)==='x';
      size=2;index=vertical?Number(c.up)+2*Number(c.down):Number(c.right)+2*Number(c.left);
      target=part.texture.replace('.png','_connected.png');
    }else if(family&&part.texture===`assets/create/textures/block/${family}_casing.png`){
      target=part.texture.replace('.png','_connected.png');index=omniIndex(connectionContext(s,block,face,world));
    }
    if(!target)continue;
    if(!res.files.has(target)){notes.add(`缺少连接贴图：${target}`);continue;}
    applyAtlasTile(part.geometry,size,index);
    part.texture=target;
  }
}
