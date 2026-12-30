import {BoxGeometry,Matrix4,Vector3,Quaternion,PlaneGeometry} from 'three';
import {plain} from './nbt.ts';
import type {Block,State} from './blueprint.ts';
import type {Resources,ModelUse} from './resources.ts';
import {modelSurfaces,type Surface} from './model-surfaces.ts';
import {itemIconSurfaces} from './recipe-boards.ts';
import {crossShaftAxis} from './shaft-parts.ts';
import {directions,opposite,axisOf,offset,type Neighborhood} from './neighborhood.ts';
import {savedPosition} from './saved-position.ts';
import {basinFluids} from './contained-fluids.ts';
import {panelSlots,panelFrame,panelItemFrame} from './factory-panels.ts';
import {frogFrame,frogTarget} from './frogport.ts';
const T=(x:number,y:number,z:number)=>new Matrix4().makeTranslation(x,y,z),R=(axis:'x'|'y'|'z',degrees:number)=>new Matrix4().makeRotationAxis(new Vector3(axis==='x'?1:0,axis==='y'?1:0,axis==='z'?1:0),degrees*Math.PI/180);
const S=(scale:number)=>new Matrix4().makeScale(scale,scale,scale),C=(r:Matrix4)=>T(.5,.5,.5).multiply(r).multiply(T(-.5,-.5,-.5));
const yaw:Record<string,number>={south:0,west:-90,north:180,east:90,up:0,down:0};
const num=(n:unknown,fallback=0)=>typeof n==='number'&&Number.isFinite(n)?n:fallback;
export const detailData=(b?:Block):any=>plain(b?.nbt)??{};
export const savedItem=(n:any)=>n&&typeof n.id==='string'&&n.id!=='minecraft:air'&&num(n.count??n.Count)>0?n:undefined;
export function deployerItem(n:any){return savedItem(n.HeldItem)??(n.HeldItem===undefined?savedItem(n.Inventory?.find?.((i:any)=>i.Slot===0)):undefined);}
const isBlockItem=(id:string,res:Resources)=>{try{return !res.model(id.replace(':',':item/')).generated}catch{return false}};
export function savedModelUse(s:State,original:ModelUse,b:Block|undefined,res:Resources):ModelUse{
 const use={...original},n=detailData(b);
 if(s.name==='create:deployer'&&use.model.endsWith('/hand_pointing'))use.model=use.model.replace('hand_pointing',n.Mode==='PUNCH'?'hand_punching':deployerItem(n)?'hand_holding':'hand_pointing');
 if(s.name==='create:mechanical_arm'){
  const m=new Matrix4().fromArray(use.transform??new Matrix4().elements);
  if(use.model.endsWith('/claw_base')&&n.Goggles){use.model=use.model.replace('/claw_base','/claw_base_goggles');if(s.properties.ceiling==='true')m.multiply(R('z',180));}
  const item=savedItem(n.HeldItem);
  if(item&&use.model.endsWith('_claw_grip')){const flip=use.model.includes('/lower_')?-1:1,opening=isBlockItem(item.id,res)?3/16:5/64;m.multiply(T(0,flip*(opening-1/16),0));}
  if(use.transform)use.transform=Array.from(m.elements);
 }
 return use;
}
export const hasSavedDetails=(s:State)=>/^minecraft:.*_sign$/.test(s.name)||/^create:(contraption_controls|package_frogport|factory_gauge|belt|basin|.*fluid_tank|speedometer|stressometer|.*pulley|chain_conveyor|mechanical_arm|deployer|mechanical_crafter)$/.test(s.name);
export function detailKey(s:State,b:Block){return hasSavedDetails(s)?JSON.stringify(detailData(b),(_,v)=>typeof v==='bigint'?'long:'+v.toString():v)+(/fluid_tank|chain_conveyor|package_frogport/.test(s.name)?':'+b.pos.join(','):''):'';}
export function gaugeFaces(s:State){const f=s.properties.facing??'south',a=crossShaftAxis(f,s.properties.axis_along_first==='true');return ['north','south','east','west'].filter(d=>d!==opposite[f]&&axisOf(d)!==a&&(a!=='y'||d===f));}
export function mechanismModels(s:State,b:Block,notes:Set<string>,world?:Neighborhood):ModelUse[]{
 const n=detailData(b),id=s.name,f=s.properties.facing??'south',out:ModelUse[]=[];
 const add=(name:string,m=new Matrix4())=>out.push({model:'create:block/'+name,component:true,transform:Array.from(m.elements)});
 if(id==='create:contraption_controls'){
  const rotation=({north:0,east:-90,south:180,west:90} as Record<string,number>)[f];
  if(rotation!==undefined){
   const pose=C(R('y',rotation));
   add('contraption_controls/button',pose);
   add('contraption_controls/indicator_'+(n.Disabled?4:0),pose);
  }
 }

 if(id==='create:package_frogport'){
  const frame=frogFrame(b,world);add('package_frogport/body',frame);add('package_frogport/'+(n.Goggles?'head_goggles':'head'),frame);
  const target=frogTarget(b,world);if(n.Target&&target.note)notes.add(target.note+'；朝向使用保存的放置角度。');
  notes.add('蛙港按静止姿态显示；选中时，目标连线的颜色表示是否符合默认放置范围。');
 }
 if(id==='create:factory_gauge'){
  for(const slot of panelSlots){const p=n[slot];if(!p||typeof p!=='object'||!Object.keys(p).length)continue;
   const active=num(p.FilterAmount)>0,frame=panelFrame(s,slot);
   add('factory_gauge/panel'+(n.Restocker?'_restocker':'')+(active?'_with_bulb':''),frame);
   const missingAddress=(p.TargetedBy?.length||n.Restocker)&&!p.RecipeAddress;
   if(active)add('factory_gauge/'+(p.RedstonePowered||missingAddress?'bulb_red':'bulb_light'),frame);
  }
  notes.add('工厂仪表按保存槽位显示面板与灯罩；不重算库存或指示灯动画。');
 }
 if(id==='create:speedometer'||id==='create:stressometer'){
  const value=Math.max(0,Math.min(2,num(n.Value))),pivot=5.75/16;
  for(const face of gaugeFaces(s)){const m=C(R('y',yaw[face]-90));add('gauge/'+id.slice(7)+'/head',m);add('gauge/dial',m.clone().multiply(T(0,pivot,pivot)).multiply(R('x',-90*value)).multiply(T(0,-pivot,-pivot)));}
  notes.add(n.Value===undefined?'仪表未保存读数，指针显示默认静止位置。':'仪表按保存读数显示指针；不重算转速或应力。');
 }
 if(['create:rope_pulley','create:elevator_pulley','create:hose_pulley'].includes(id)){
  const elevator=id==='create:elevator_pulley',hose=id==='create:hose_pulley',prefix=id.slice(7),amount=num(typeof n.Offset==='object'?n.Offset?.Value:n.Offset),d=Math.max(0,Math.min(4096,amount)),running=hose||!!n.Running||!!n.MirrorParent;
  if(amount!==d)notes.add('滑轮伸出长度异常，已限制显示范围。');
  const axis=hose?(axisOf(f)==='x'?'z':'x'):s.properties.axis;
  const coil=C(R('y',elevator?yaw[f]:axis==='x'?90:0)),orient=elevator?C(R('y',180+yaw[f])):new Matrix4();
  add(prefix+'/'+(hose?'hose_coil':'rope_coil'),coil);
  if(running||d===0)add(prefix+'/'+(elevator||d>.25?'pulley_magnet':'rope_half_magnet'),T(0,-d,0).multiply(orient));
  const fraction=d%1;
  if((elevator?d>0:d>.75)&&(fraction<.25||fraction>.75))add(prefix+'/rope_half',T(0,-(fraction>.75?fraction-1:fraction),0).multiply(orient));
  if(running)for(let i=0;i<d-(elevator?.25:1.25);i++)add(prefix+'/rope',T(0,-(d-i-(elevator?0:1)),0).multiply(orient));
  notes.add('卷筒、绳索/软管和末端按保存伸出量静止显示；未重建移动中的装配体。');
 }
 if(id==='create:chain_conveyor')add('chain_conveyor/wheel');
 if(id==='create:mechanical_crafter'&&(n.Cover||n.Phase&&n.Phase!=='IDLE')&&!['CRAFTING','INSERTING'].includes(n.Phase))add('mechanical_crafter/lid',C(R('y',yaw[f]+90).multiply(R('x',({up:0,left:270,down:180,right:90}[s.properties.pointing??'up']??0)))));
 return out;
}
export function savedItems(s:State,b:Block,res:Resources,notes:Set<string>):Surface[]{
 const n=detailData(b),f=s.properties.facing??'south',out:Surface[]=[];
 const add=(stack:any,m:Matrix4,context='fixed')=>{const item=savedItem(stack);if(!item)return;
  try{for(const p of itemIconSurfaces(item.id,res,context)){p.geometry.applyMatrix4(m);out.push(p);}}
  catch(e){notes.add(`保存的物品 ${item.id}：${(e as Error).message}`);out.push({geometry:new BoxGeometry(.3,.3,.03).applyMatrix4(m),texture:'__placeholder__',color:0xff34cb});}
 };
 if(s.name==='create:factory_gauge')for(const slot of panelSlots){const item=savedItem(n[slot]?.Filter);if(!item)continue;
  let blockItem=false;try{blockItem=isBlockItem(item.id,res);}catch{/* add() reports missing items. */}
  const scale=(blockItem?1:.5)+1/64,custom=/^create:(shaft|cogwheel|large_cogwheel)$/.test(item.id)||/_fence$|_button$/.test(item.id)||item.id==='minecraft:end_rod'?-.1:0;
  add(item,panelItemFrame(s,slot).multiply(S(scale)).multiply(T(0,0,(blockItem?0:-.15)+custom)));
 }
 if(s.name==='create:deployer'){
  const item=deployerItem(n);if(item){const block=isBlockItem(item.id,res),punch=n.Mode==='PUNCH',display=f==='up'&&!n.Speed&&!punch;
   const m=T(.5,.5,.5).multiply(R('y',yaw[f]+180));
   if(display)m.multiply(T(0,block?9/16:11/16,0)).multiply(S(block?1.25:1));
   else{m.multiply(R('x',f==='up'?90:f==='down'?270:0)).multiply(T(0,punch?1/8:0,-11/16-(punch?1/16:0))).multiply(S(punch?.75:block?.75-1/64:.5));}
   add(item,m,display?'ground':punch?'thirdperson_righthand':'fixed');
  }
 }
 if(s.name==='create:mechanical_crafter'&&!n.Cover){const dir=directions[f],m=T(.5+dir[0]*.58,.5,.5+dir[2]*.58).multiply(S(.5)).multiply(R('y',yaw[f]));
  if(!n.Phase||n.Phase==='IDLE')add(n.Inventory?.Items?.[0],m.multiply(T(0,0,-1/256)).multiply(R('y',180)));
  else {for(const entry of (n.GroupedItems?.Grid??[]).slice(0,256))add(entry.item,m.clone().multiply(T(num(entry.x)*.5,num(entry.y)*.5,0)).multiply(R('y',180)));notes.add('合成器物品按保存网格静止展开，未复现加工进度动画。');}
 }
 if(s.name==='create:mechanical_arm'){
  const item=savedItem(n.HeldItem);if(item){const block=isBlockItem(item.id,res);
   const m=T(.5,.5,.5).multiply(R('x',s.properties.ceiling==='true'?180:0)).multiply(T(0,4/16,0)).multiply(T(0,2/16,0)).multiply(R('x',135)).multiply(T(0,0,-14/16)).multiply(R('x',-135)).multiply(T(0,0,-15/16)).multiply(R('x',-45)).multiply(R('x',90)).multiply(T(0,block?-9/16:-10/16,0)).multiply(S(block?.5:.625));add(item,m);
  }
 }
 if(s.name==='create:basin'){
  const items=[...(n.InputItems?.Items??[]),...(n.OutputItems?.Items??[])].filter(savedItem).slice(0,18);
  const total=basinFluids(n).reduce((sum,f)=>sum+f.amount,0),surface=total?.125+.75*(1-(1-Math.min(1,total/2000))**2):0,height=.2+Math.max(.125,Math.min(.6,surface-.3))+(total?1.5/32:0);
  items.forEach((item,i)=>{const a=i/Math.max(1,items.length)*Math.PI*2,r=items.length===1?0:.125;add(item,T(.5+Math.cos(a)*r,height,.5+Math.sin(a)*r).multiply(R('y',a*180/Math.PI+35)).multiply(R('x',65)),'ground');});
 }
 if(out.length)notes.add('已显示保存的物品；使用静止姿态，不执行加工或运输。');
 return out;
}
import {chainSpan} from './chain-geometry.ts';
export function chainSurfaces(s:State,b:Block,world:Neighborhood,res:Resources,notes:Set<string>):Surface[]{
 if(s.name!=='create:chain_conveyor')return [];
 const n=detailData(b),out:Surface[]=[],connections=Array.isArray(n.Connections)?n.Connections:[];
 for(const v of connections.slice(0,64)){
  const delta=savedPosition(v);if(!delta||delta.every(v=>v===0)||delta.some(v=>Math.abs(v)>256)){notes.add('忽略无效或过长的链条连接记录。');continue;}
  const endBlock=world.blockAt(offset(b.pos,delta));if(!endBlock||world.at(endBlock.pos).name!==s.name){notes.add('链条目标不在蓝图中，保留连接数据但不绘制悬空连接。');continue;}
  const {start,end}=chainSpan([0,0,0],delta as Block['pos'],num(n.Speed)<0),diff=end.clone().sub(start),length=diff.length();
  const q=new Quaternion().setFromUnitVectors(new Vector3(0,1,0),diff.clone().normalize()),m=new Matrix4().compose(start,q,new Vector3(1,1,1));
  // Crossed cutout strips, one outgoing side per saved directed connection.
  for(const rotation of [45,135])for(let step=0;step<Math.ceil(length);step++){
   const len=Math.min(1,length-step),g=new PlaneGeometry(3/16,len);const uv=g.getAttribute('uv');for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*3/16,uv.getY(i)*len);
   g.rotateY(rotation*Math.PI/180);g.translate(0,step+len/2,0);g.applyMatrix4(m);out.push({geometry:g,texture:'assets/minecraft/textures/block/chain.png'});
  }
  const guard=C(R('y',Math.atan2(diff.x,diff.z)*180/Math.PI));out.push(...modelSurfaces(res.model('create:block/chain_conveyor/guard'),{model:'',transform:Array.from(guard.elements)},res));
 }
 if(connections.length)notes.add('链条按保存的相对连接绘制；不推测包裹位置或重新建立运输路径。');
 return out;
}
export function beltDye(parts:Surface[],b:Block,res:Resources,notes:Set<string>){
 const dye=detailData(b).Dye;if(typeof dye!=='string')return;
 const color=dye.toLowerCase();if(!/^(white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black)$/.test(color)){notes.add('传送带染色记录无效，保留默认带面。');return;}
 for(const p of parts){const match=p.texture.match(/\/belt(_offset|_diagonal)?\.png$/);if(!match)continue;
  const target=`assets/create/textures/block/belt/${color}${match[1]==='_diagonal'?'_diagonal':''}_scroll.png`;
  if(!res.files.has(target)){notes.add('缺少染色传送带贴图：'+target);continue;}
  p.texture=target;const uv=p.geometry.getAttribute('uv'),scale=match[1]==='_diagonal'?3/8:.5;
  for(let i=0;i<uv.count;i++)uv.setY(i,1-((1-uv.getY(i))*scale+(match[1]==='_offset'?.5:0)));
 }
}
