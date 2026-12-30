import {savedPosition} from './saved-position.ts';
import {rectangleIndex,applyAtlasTile} from './ct-atlas.ts';
export {rectangleIndex} from './ct-atlas.ts';
import {Vector3} from 'three';
import type {Block,State} from './blueprint.ts';
import {plain} from './nbt.ts';
import {Neighborhood,directions,axisOf,offset} from './neighborhood.ts';
import type {Surface} from './model-parts.ts';
import type {Resources} from './resources.ts';
import {omniIndex,type CTContext} from './connected-textures.ts';
import {multiblockRule,assemblyDimensions} from './multiblock-rules.ts';
export const isMultiblock=(s:State)=>!!multiblockRule(s);
const indexes=new WeakMap<Neighborhood,Map<Block,string>>();
const conflicts=new WeakMap<Neighborhood,Set<Block>>();
function groups(world:Neighborhood){
  const cached=indexes.get(world);if(cached)return cached;
  const mismatch=new Set<Block>();conflicts.set(world,mismatch);
  const result=new Map<Block,string>(),data=new Map<Block,any>(),absolute=new Map<string,Block>();
  const blocks=world.blueprint.blocks.filter(b=>isMultiblock(world.at(b.pos)));
  for(const b of blocks){const n=plain(b.nbt)??{};data.set(b,n);const p=savedPosition(n.LastKnownPos);if(p)absolute.set(world.at(b.pos).name+':'+p.join(','),b);}
  for(const b of blocks){
    const s=world.at(b.pos),n=data.get(b),own=savedPosition(n.LastKnownPos),controller=savedPosition(n.Controller);
    if(multiblockRule(s)!.group==='connected-input'){
      const relative=savedPosition(n.ConnectedInput?.Data?.[0]),p=relative&&offset(b.pos,relative),root=p&&world.blockAt(p);
      const rootOffset=root&&savedPosition(data.get(root)?.ConnectedInput?.Data?.[0]);
      if(root&&world.at(root.pos).name===s.name&&rootOffset?.every(v=>v===0))result.set(b,s.name+':'+root.pos.join(','));
      continue;
    }
    const root=controller?(own?world.blockAt(offset(b.pos,controller.map((v,i)=>v-own[i]))):absolute.get(s.name+':'+controller.join(','))??world.blockAt(controller)):b;
    if(!root||world.at(root.pos).name!==s.name||savedPosition(data.get(root)?.Controller))continue;
    const rootWorld=savedPosition(data.get(root)?.LastKnownPos);if(controller&&rootWorld&&controller.some((v,i)=>v!==rootWorld[i]))continue;
    const rule=multiblockRule(s)!,dims=assemblyDimensions(s,data.get(root));if(!dims||rule.axis(s)!==rule.axis(world.at(root.pos)))continue;
    if(b.pos.some((v,i)=>v<root.pos[i]||v>=root.pos[i]+dims[i])){
      // A saved controller is stronger evidence than stale cached Length/Height.
      // Bound stale members by this rule's known cross-section and max length.
      const main=rule.axis(s),axis=main==='x'?0:main==='y'?1:2,limit=rule.staleLengthPerWidth?Math.max(dims[axis],Math.min(...dims.filter((_,i)=>i!==axis))*rule.staleLengthPerWidth):dims[axis];
      if(!controller||b.pos.some((v,i)=>v<root.pos[i]||v>=root.pos[i]+(i===axis?limit:dims[i])))continue;
      mismatch.add(b);
    }
    result.set(b,s.name+':'+root.pos.join(','));
  }
  indexes.set(world,result);return result;
}
export function sameMultiblock(world:Neighborhood,a:Block,b?:Block){
  if(!b)return false;const index=groups(world),key=index.get(a);return key!==undefined&&key===index.get(b);
}
export function multiblockRoot(world:Neighborhood,b:Block){const key=groups(world).get(b);return key?world.blockAt(key.slice(key.lastIndexOf(':')+1).split(',').map(Number)):undefined;}
export function multiblockSignature(b:Block,world:Neighborhood){
  const values=[];for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)for(let x=-1;x<=1;x++){const other=world.blockAt(offset(b.pos,[x,y,z]));values.push(sameMultiblock(world,b,other)?other!.state:-1);};
  return values.join(',');
}
function context(s:State,b:Block,face:string,world:Neighborhood):CTContext{
  const axis=axisOf(face),positive=['up','east','south'].includes(face),vault=multiblockRule(s)?.orientation==='horizontal-vault';
  let h=axis==='x'?[0,0,1]:[-1,0,0],v=axis==='y'?[0,0,-1]:[0,1,0];
  if(vault){const a=s.properties.axis;
    if(axis==='y'&&a==='x'){h=[-h[2],h[1],h[0]];v=[-v[2],v[1],v[0]];}
    else if(axis!==a&&axis!=='y'){v=a==='x'?[1,0,0]:[0,0,-1];h=[0,positive?1:-1,0];}
  }
  if(positive)h=h.map(n=>-n);if(face==='down'){h=h.map(n=>-n);v=v.map(n=>-n);}
  if(s.name==='create:mechanical_crafter'&&axis==='y'){
    const f=s.properties.facing,negative=['north','west'].includes(f),flip=face==='down'&&axisOf(f)==='z'?!negative:negative;
    if(flip){h=h.map(n=>-n);v=v.map(n=>-n);}
  }
  const connects=(x:number,y:number)=>{
    const other=world.blockAt(offset(b.pos,h.map((n,i)=>n*x+v[i]*y)));if(!sameMultiblock(world,b,other))return false;
    const t=world.at(other!.pos);
    if(vault)return t.properties.axis===s.properties.axis&&t.properties.large===s.properties.large;
    if(multiblockRule(s)?.matchState)return Object.keys(s.properties).length===Object.keys(t.properties).length&&Object.entries(s.properties).every(([k,v])=>t.properties[k]===v);
    return s.name!=='create:mechanical_crafter'||t.properties.facing===s.properties.facing;
  };
  const up=connects(0,1),down=connects(0,-1),left=connects(-1,0),right=connects(1,0);
  return {up,down,left,right,topLeft:up&&left&&connects(-1,1),topRight:up&&right&&connects(1,1),bottomLeft:down&&left&&connects(-1,-1),bottomRight:down&&right&&connects(1,-1)};
}
export function connectMultiblocks(s:State,b:Block,world:Neighborhood,parts:Surface[],res:Resources,notes:Set<string>){
  if(!isMultiblock(s))return;
  const rule=multiblockRule(s)!;
  const n=s.name==='create:item_vault'&&s.properties.large==='true'?plain(b.nbt):undefined;
  if(s.name==='create:item_vault'&&s.properties.large==='true'&&!savedPosition(n?.Controller)&&!(Number(n?.Size)>0&&Number(n?.Length)>0))
    notes.add('大型保险库没有保存主方块和尺寸信息，无法显示确定的组合边界；保留独立外观。');
  else if(!groups(world).has(b))notes.add('组合连接记录缺失或无法定位控制器；保留独立外观，不猜测合并。');
  if(conflicts.get(world)?.has(b))notes.add('保存的组合尺寸与成员记录不一致；按明确控制器记录连接，未重算或修改结构。');
  // A disconnected large vault selects an empty cell in Create's CT sheet.
  // Keep the original full-face textures until there is a confirmed neighbour.
  if(s.name==='create:item_vault' && !Object.values(directions).some(direction =>
    sameMultiblock(world,b,world.blockAt(offset(b.pos,direction)))))return;
  for(const part of parts){
    const n=new Vector3().fromBufferAttribute(part.geometry.getAttribute('normal'),0),face=Object.keys(directions).find(d=>n.dot(new Vector3(...directions[d]))>.999);if(!face)continue;
    // Tank inner and outer wall quads share cullface; using their normals alone
    // would leave a second internal wall. Keep geometry for slice/hide restoration.
    const wall=rule.cull==='sides'?part.cullface:rule.cull==='all'?face:undefined;
    if(wall&&(rule.cull==='all'||axisOf(wall)!=='y')&&sameMultiblock(world,b,world.blockAt(offset(b.pos,directions[wall]))))part.hideAgainst=directions[wall];
    const shift=rule.texture(s,face,part.texture);if(!shift)continue;
    const c=context(s,b,face,world),{target,size,layout}=shift;
    const index=layout==='omni'?omniIndex(c):layout==='horizontal'?Number(c.right)+2*Number(c.left):layout==='vertical'?Number(c.up)+2*Number(c.down):rectangleIndex(c);
    if(!target)continue;if(!res.files.has(target)){notes.add(`缺少组合连接贴图：${target}`);continue;}
    applyAtlasTile(part.geometry,size,index);part.texture=target;
  }
}
