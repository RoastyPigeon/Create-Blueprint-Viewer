// Small canvas pictures for the efficiency view: a ring per machine (one turn = one work cycle,
// split into its actions) and a thin bar per logistics part (filled by its share of full speed).
import {showFanSites,showProcessingTiers} from './efficiency/fan-card.ts';
import {linkButton,posText} from './list-parts.ts';
import {amountText,cycleOf,efficiencyKinds,formatNumber,itemText,rateColors,phaseColors,phaseNames,rateText,type EfficiencyInfo,type Phase,type TimeUnit} from './kinetic-efficiency-view.ts';
import {expectedOutputs} from './machine-recipe-pick.ts';
import type {Stack} from './recipe-reader.ts';
import {dragCheckboxes} from './checkbox-drag.ts';
import type {Block} from './blueprint.ts';

const background='rgba(16,21,27,.88)',track='#3a3f4a',ink='#f3efe6';
/** Border of the picked mark: the same green as the selection box, thick, instead of growing the mark. */
const PICK='#6dff9a';
function pickBorder(ctx:CanvasRenderingContext2D,w:number,h:number,r:number){ctx.save();ctx.strokeStyle=PICK;ctx.lineWidth=6;ctx.beginPath();ctx.roundRect(3,3,w-6,h-6,r);ctx.stroke();ctx.restore();}

function fitFont(ctx:CanvasRenderingContext2D,text:string,weight:number,size:number,width:number){
  for(;size>14;size-=2){ctx.font=weight+' '+size+'px system-ui,sans-serif';if(ctx.measureText(text).width<=width)break;}
  return size;
}

export interface RingSpec {
  phases?:Phase[];
  /** Number (or short state) in the middle. */
  center:string;
  /** Parallel machines drawn as this ring (badge ×N when above 1). */
  count:number;
  /** Small unit under the number when the centre is an interval (秒). */
  unit?:string;
  /** Grey ring: stopped, unknown or not working. */
  idle?:boolean;
  picked?:boolean;
}
/** Canvas 160 × 128: the ring at the left, room for the ×N badge at the top right. */
export function drawRing(spec:RingSpec){
  const canvas=document.createElement('canvas');canvas.width=160;canvas.height=128;
  const ctx=canvas.getContext('2d')!,cx=64,cy=64;
  ctx.fillStyle=background;ctx.beginPath();ctx.arc(cx,cy,62,0,Math.PI*2);ctx.fill();
  if(spec.picked){ctx.strokeStyle=PICK;ctx.lineWidth=6;ctx.beginPath();ctx.arc(cx,cy,59,0,Math.PI*2);ctx.stroke();}
  ctx.lineWidth=13;ctx.lineCap='butt';
  ctx.strokeStyle=track;ctx.beginPath();ctx.arc(cx,cy,45,0,Math.PI*2);ctx.stroke();
  const phases=spec.idle?[]:spec.phases??[],total=phases.reduce((n,p)=>n+p.ticks,0);
  if(total>0){
    const gap=phases.length>1?.07:0;let start=-Math.PI/2;
    for(const p of phases){
      const sweep=p.ticks/total*Math.PI*2;
      ctx.strokeStyle=phaseColors[p.kind];ctx.beginPath();
      ctx.arc(cx,cy,45,start+gap/2,start+Math.max(gap/2+.02,sweep-gap/2));ctx.stroke();
      start+=sweep;
    }
  }else if(!spec.idle&&!spec.phases){
    ctx.strokeStyle=phaseColors.work;ctx.beginPath();ctx.arc(cx,cy,45,0,Math.PI*2);ctx.stroke();
  }
  const size=fitFont(ctx,spec.center,700,34,62);
  ctx.fillStyle=spec.idle?'#b8b2c2':ink;ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='700 '+size+'px system-ui,sans-serif';ctx.fillText(spec.center,cx,spec.unit?cy-6:cy+2);
  if(spec.unit){ctx.font='600 18px system-ui,sans-serif';ctx.fillStyle='#b8c4d0';ctx.fillText(spec.unit,cx,cy+20);}
  if(spec.count>1){
    // A solid yellow pill at the lower right, so merged machines stand out without reading the number.
    const label='×'+spec.count;ctx.font='800 30px system-ui,sans-serif';
    const w=Math.max(52,ctx.measureText(label).width+20);
    ctx.fillStyle='#ffd36b';ctx.beginPath();ctx.roundRect(158-w,84,w,40,20);ctx.fill();
    ctx.strokeStyle='rgba(16,21,27,.9)';ctx.lineWidth=3;ctx.stroke();
    ctx.fillStyle='#412402';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label,158-w/2,105);
  }
  return canvas;
}

export interface BarSpec {
  /** Share of full speed, 0–1; undefined draws an empty track (unknown). */
  fill?:number;
  color:string;
  picked?:boolean;
  /** Small pictures before the text (fan media: water, fire, soul fire, smoke, or plain air). */
  icons?:MediumIcon[];
  /** A stack picture after the number: the rate counts stacks (one 组 each). */
  stack?:boolean;
  /** A parcel instead: the rate counts packages. */
  parcel?:boolean;
}
export type MediumIcon='splashing'|'blasting'|'haunting'|'smoking'|'air';
const iconColors:Record<MediumIcon,string>={splashing:'#4a9bff',blasting:'#ff8a2e',haunting:'#3fe6e0',smoking:'#b9b2a6',air:'#bfe8ff'};
/** One 32 × 32 medium icon with its top-left corner at (x, y). */
function drawIcon(ctx:CanvasRenderingContext2D,icon:MediumIcon,x:number,y:number){
  ctx.save();ctx.translate(x,y);ctx.fillStyle=ctx.strokeStyle=iconColors[icon];ctx.lineCap='round';ctx.lineJoin='round';
  // A flame with three tongues, so it never reads as the single-tipped water drop.
  const flame=(inner:string,bottom:number)=>{
    ctx.beginPath();ctx.moveTo(16,1);ctx.bezierCurveTo(19,7,22,9,21,13);ctx.bezierCurveTo(24,11,25,8,25,6);
    ctx.bezierCurveTo(29,12,30,18,27,bottom-5);ctx.bezierCurveTo(25,bottom,20,bottom,16,bottom);
    ctx.bezierCurveTo(12,bottom,7,bottom,5,bottom-5);ctx.bezierCurveTo(2,18,3,12,7,6);ctx.bezierCurveTo(7,8,8,11,11,13);
    ctx.bezierCurveTo(10,9,13,7,16,1);ctx.fill();
    ctx.fillStyle=inner;ctx.beginPath();ctx.moveTo(16,12);ctx.bezierCurveTo(19,16,22,bottom-8,20,bottom-3);ctx.bezierCurveTo(18,bottom,14,bottom,12,bottom-3);ctx.bezierCurveTo(10,bottom-8,13,16,16,12);ctx.fill();
  };
  switch(icon){
    case 'splashing':
      ctx.beginPath();ctx.moveTo(16,2);ctx.bezierCurveTo(20,10,26,15,26,21);ctx.arc(16,21,10,0,Math.PI);ctx.bezierCurveTo(6,15,12,10,16,2);ctx.fill();
      ctx.fillStyle='rgba(255,255,255,.55)';ctx.beginPath();ctx.ellipse(12,21,2.2,4,-.4,0,Math.PI*2);ctx.fill();break;
    case 'blasting':flame('#ffe066',31);break;
    case 'haunting':
      // Soul fire burns on soul sand: a dark brown block under a cyan flame with a pale core.
      ctx.fillStyle='#4a3628';ctx.fillRect(3,25,26,7);ctx.fillStyle='#6b5040';ctx.fillRect(3,25,26,2);
      ctx.fillStyle=iconColors.haunting;flame('#eafffd',26);break;
    case 'smoking':
      for(const [cx,cy,r] of [[10,22,7],[20,20,8],[15,12,7],[23,9,5]] as const){ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fill();}
      ctx.fillStyle='rgba(16,21,27,.35)';ctx.beginPath();ctx.arc(20,22,4,0,Math.PI*2);ctx.fill();break;
    case 'air':
      ctx.lineWidth=3.2;
      for(const [y0,w] of [[9,22],[17,26],[25,18]] as const){ctx.beginPath();ctx.moveTo(3,y0);ctx.lineTo(3+w-4,y0);ctx.arc(3+w-4,y0-3.5,3.5,Math.PI/2,-Math.PI*.6,true);ctx.stroke();}
      break;
  }
  ctx.restore();
}
/** Three ingots stacked two-and-one: one stack (组) of items. */
function drawStack(ctx:CanvasRenderingContext2D,x:number,y:number,color:string){
  const ingot=(ix:number,iy:number)=>{ctx.beginPath();ctx.moveTo(ix+3,iy);ctx.lineTo(ix+11,iy);ctx.lineTo(ix+14,iy+8);ctx.lineTo(ix,iy+8);ctx.closePath();ctx.fill();ctx.stroke();};
  ctx.save();ctx.fillStyle=color;ctx.strokeStyle='rgba(16,21,27,.9)';ctx.lineWidth=1.5;
  ingot(x+1,y+20);ingot(x+15,y+20);ingot(x+8,y+11);
  ctx.restore();
}
/** A taped parcel seen from a corner: one package. */
function drawParcel(ctx:CanvasRenderingContext2D,x:number,y:number,color:string){
  const face=(points:number[][],alpha:number)=>{
    ctx.globalAlpha=alpha;ctx.beginPath();points.forEach(([px,py],i)=>i?ctx.lineTo(x+px,y+py):ctx.moveTo(x+px,y+py));ctx.closePath();ctx.fill();
  };
  ctx.save();ctx.fillStyle=color;
  face([[14,0],[28,7],[14,14],[0,7]],1);face([[0,9],[13,16],[13,31],[0,24]],.75);face([[28,9],[15,16],[15,31],[28,24]],.5);
  // Tape over the top and down the left side.
  ctx.fillStyle=background;face([[9,2.5],[23,9.5],[19,11.5],[5,4.5]],.9);
  ctx.restore();
}
/** Canvas 48 high: icons and short text on the left, a thin bar on the right. */
export function drawBar(spec:BarSpec){
  // Numbers and units live on the leader line. The graphic only carries
  // medium, cargo and fill, so it stays legible at small sizes.
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;
  const icons=spec.icons??[],barWidth=84;
  canvas.width=Math.max(100,icons.length*36+6);canvas.height=74;
  const cx=canvas.width/2;
  icons.forEach((icon,i)=>drawIcon(ctx,icon,cx-icons.length*18+i*36,10));
  if(spec.stack)drawStack(ctx,cx-16,7,spec.color);
  else if(spec.parcel)drawParcel(ctx,cx-16,8,spec.color);
  const x=cx-barWidth/2,y=icons.length||spec.stack||spec.parcel?54:32;
  ctx.fillStyle=track;ctx.beginPath();ctx.roundRect(x,y,barWidth,10,5);ctx.fill();
  if(spec.fill!==undefined&&spec.fill>0){
    ctx.fillStyle=spec.color;ctx.beginPath();ctx.roundRect(x,y,Math.max(10,barWidth*Math.min(1,spec.fill)),10,5);ctx.fill();
  }
  return canvas;
}

/** Selection card part of the efficiency view: rate, the cycle split into actions, assumptions. */
/** Choosing a recipe for a machine from the efficiency card. */
export interface RecipeChoice {
  pickable(b:Block):boolean;
  /** `group`: the other machines drawn as the same mark, offered to take the same recipe. */
  pick(b:Block,group:Block[]):void;
  clear(b:Block,group:Block[]):void;
  typeName(type:string):string;
  stackName(s:Stack):string;
  /** The blaze burner under a mixer's basin, when there is one whose heat can be set. */
  burner?(mixer:Block):BurnerControl|undefined;
}
/** Heat level of one blaze burner, changed in the open blueprint (its look follows). */
export interface BurnerControl {level:string; /** Level saved in the blueprint. */ saved:string; edited:boolean; set(level:string):void; reset():void}
// The three heat levels a blaze in the burner can be at; an empty burner (no blaze) is not a heat level, so it only shows when saved that way.
const heatLevels:[string,string][] = [['smouldering','闷烧 · 不加热'],['kindled','加热'],['seething','超级加热（喂了烈焰蛋糕）']];
const otherLevels:Record<string,string> = {none:'空燃烧室（蓝图原样）', fading:'加热（快熄灭）'};
/** A select for a blaze burner's heat level, plus a button back to the saved level once changed. */
export function heatControl(host:HTMLElement,control:BurnerControl,label='燃烧室'){
  const row=document.createElement('div');row.className='efficiency-heat';
  const select=document.createElement('select');select.setAttribute('aria-label','烈焰人燃烧室热量');
  // A level outside the three (empty, fading) stays listed while it is the saved one, to go back to it.
  const saved=control.saved;
  const levels=heatLevels.some(([k])=>k===saved)?heatLevels:[...heatLevels,[saved,otherLevels[saved]??saved] as [string,string]];
  for(const [value,text] of levels)select.add(new Option(text,value));
  select.value=control.level;select.onchange=()=>control.set(select.value);
  row.append(label+' ',select);
  if(control.edited){const back=document.createElement('button');back.type='button';back.textContent='改回蓝图';back.title='恢复蓝图里保存的热量';back.onclick=()=>control.reset();row.append(back);}
  host.append(row);
}
function recipeSection(box:HTMLElement,info:EfficiencyInfo,unit:TimeUnit,choice:RecipeChoice){
  const r=info.rate,source=info.source!,picked=r.recipe,group=(info.heads??info.members??[]).filter(m=>m!==source&&choice.pickable(m)),wrap=document.createElement('div');wrap.className='efficiency-recipe';
  const head=document.createElement('p');head.className='efficiency-recipe-head';
  const buttons:HTMLButtonElement[]=[];
  const button=(text:string,click:()=>void,title:string)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.title=title;b.onclick=click;buttons.push(b);return b;};
  if(picked){
    const main=picked.entry.outputs[0];
    head.textContent='配方：'+choice.typeName(picked.entry.type)+(main?' · '+choice.stackName(main):'');head.title=picked.entry.id;
    wrap.append(head);
    for(const o of expectedOutputs(picked.entry)){
      const p=document.createElement('p');
      const each=o.stack.fluid?formatNumber(o.perRun)+' mB':'× '+formatNumber(o.perRun);
      p.textContent=choice.stackName(o.stack)+' '+each+(o.stack.chance<1?'（概率 '+formatNumber(o.stack.chance*100)+'%）':'')
        +(picked.runs!==undefined?' · 单机 '+amountText(picked.runs*o.perRun,o.stack.fluid?'mB':'件',unit):'');
      wrap.append(p);
    }
    if(picked.runs===undefined)wrap.append(Object.assign(document.createElement('p'),{className:'efficiency-note',textContent:'这台机器按堆或按气流加工，每秒产量取决于供料，这里只列每次的产物'}));
    if(picked.warning)wrap.append(Object.assign(document.createElement('p'),{className:'warning',textContent:picked.warning}));
    const burner=picked.entry.heat&&picked.entry.heat!=='none'?choice.burner?.(source):undefined;
    if(burner)heatControl(wrap,burner,'下方燃烧室');
    button('换配方',()=>choice.pick(source,group),'从这台机器能做的配方里重新选');button('改回默认',()=>choice.clear(source,group),r.airflow?'列出所有加工介质':'不指定配方，按常见配方时长计算'+(group.length?'（同组 '+(group.length+1)+' 台一起）':''));
  }else{
    head.textContent=r.airflow?'配方未指定，列出所有加工介质':'配方：未指定，按常见配方时长计算';wrap.append(head);
    button('选配方…',()=>choice.pick(source,group),r.airflow?'按配方筛选加工位置、查看产物':'按真实配方的耗时、概率产物和加热条件计算');
  }
  const row=document.createElement('div');row.className='efficiency-recipe-buttons';row.append(...buttons);wrap.append(row);
  box.append(wrap);
}

export function showEfficiencyCard(host:HTMLElement,infos:EfficiencyInfo[]|undefined,unit:TimeUnit,locate?:(b:Block)=>void,name?:(b:Block)=>string,choice?:RecipeChoice){
  host.replaceChildren();host.hidden=!infos?.length;
  let recipeShown=false;
  for(const info of infos??[]){
    const r=info.rate,box=document.createElement('div');box.className='efficiency-card';
    const line=(text:string,cls?:string)=>{const p=document.createElement('p');p.textContent=text;if(cls)p.className=cls;box.append(p);return p;};
    line((info.split||info.count>1?(r.kind==='machine'?'单机 · ':'单个 · '):'')+rateText(r,unit),'efficiency-rate');
    if(info.basis)line(info.basis);
    if(info.split){
      const {count,open,total,toggle}=info.split;
      if(open&&total!==undefined)line('整组 '+count+' 个 · '+amountText(total,r.noun,unit));
      const btn=document.createElement('button');btn.type='button';btn.className='rate-split';
      btn.textContent=open?'重新合并这一组':'拆开这一组 · '+count+' 个';
      btn.onclick=toggle;box.append(btn);
    }
    if(info.count>1&&info.link==='sum'&&info.total!==undefined)
      line('整组 '+info.count+(r.kind==='machine'?' 台相邻同速，合计 ':' 个相邻，合计 ')+rateText({...r,role:undefined,suffix:undefined,perSecond:info.total},unit));
    if(info.count>1&&info.link==='sum'&&info.total!==undefined||info.split?.open&&info.split.total!==undefined)
      line('合计按未取整的速率相加。','efficiency-note');
    const items=itemText(r,unit);
    if(items)line(r.noun==='次'?'每次 '+r.perStack+' 件，约 '+items:'按堆计 '+rateText({...r,role:undefined,suffix:undefined},unit)+'，每堆 '+r.perStack+' 件时约 '+items);
    if(r.full&&!r.down&&r.perSecond!==undefined&&r.perSecond<r.full)line('为满速（256 RPM）的 '+Math.round(r.perSecond/r.full*100)+'%');
    const total=cycleOf(r);
    if(r.phases&&total){
      const bar=document.createElement('div');bar.className='efficiency-phases';
      for(const p of r.phases){
        const seg=document.createElement('i');seg.style.flexGrow=String(p.ticks);seg.style.background=phaseColors[p.kind];
        seg.title=p.name+' '+p.ticks+'t（'+phaseNames[p.kind]+'）';bar.append(seg);
      }
      box.append(bar);
      const seconds=(total/20).toFixed(2).replace(/\.?0+$/,'');
      line(r.phases.map(p=>p.name+' '+p.ticks+'t').join(' · ')+' · 一轮 '+total+'t（'+seconds+' 秒）');
      if(r.phases.length>1){
        const longest=r.phases.reduce((a,b)=>b.ticks>a.ticks?b:a);
        line('最长：'+longest.name+'，占 '+Math.round(longest.ticks/total*100)+'%');
      }
    }
    if(r.airflow){
      const a=r.airflow;
      line('气流 '+(Math.round(a.length*10)/10)+' 格'+(a.blocked&&a.length<a.nominal?'（被挡住，转速可达 '+Math.round(a.nominal*10)/10+' 格）':'（转速决定，最长 20 格）')
        +' · '+(a.processes.length?'加工：'+a.processes.join('、'):'气流里没有加工介质')+(a.assumedPush?' · 按吹出方向估算':''));
      if(a.estimated)line('挡住气流的方块形状未知，按整格估算；加载资源后按可用形状估算','efficiency-note');
    }
    if(r.tiers)showProcessingTiers(box,r.tiers);
    if(r.sites?.length)showFanSites(box,r.sites,unit,locate);
    else if(r.airflow?.media.length)line('蓝图内未找到符合条件的加工位置。','efficiency-note');
    if(choice&&!recipeShown&&r.kind==='machine'&&info.source&&choice.pickable(info.source)){recipeShown=true;recipeSection(box,info,unit,choice);}
    if(r.note)line(r.note,'efficiency-note');
    line(r.detail,'efficiency-note');
    // The parts drawn as this one mark, each one click away.
    if(locate&&info.members&&info.members.length>1){
      const list=document.createElement('details'),summary=document.createElement('summary');
      summary.textContent='关联方块 · '+info.members.length+' 格';list.append(summary);
      for(const m of info.members)list.append(linkButton((name?.(m)??'')+' '+posText(m),()=>locate(m)));
      box.append(list);
    }
    host.append(box);
  }
}

/** Efficiency panel list: which kinds of part are drawn, variants on one row, batch switches. */
export function showEfficiencyKinds(host:HTMLElement,filter:{hiddenKinds:Set<string>;showUnlinked:boolean;counts:Map<string,number>;unlinked:number},changed:()=>void){
  const rows=efficiencyKinds.filter(k=>filter.counts.has(k.key)||filter.hiddenKinds.has(k.key));
  const box=document.createElement('section'),title=document.createElement('strong'),list=document.createElement('ul');
  box.className='dynamic-panel';list.className='dynamic-list';list.dataset.networkList='efficiency-kinds';
  title.textContent='按类型 · '+rows.length+' 种';
  const tools=document.createElement('div');tools.className='network-batch';
  const batch=(label:string,show:(k:typeof rows[number])=>boolean)=>{
    const b=document.createElement('button');b.type='button';b.textContent=label;
    b.onclick=()=>{for(const k of rows)if(show(k))filter.hiddenKinds.delete(k.key);else filter.hiddenKinds.add(k.key);changed();};tools.append(b);
  };
  batch('全部显示',()=>true);batch('全部隐藏',()=>false);batch('只看机器',k=>k.kind==='machine');batch('只看物流',k=>k.kind==='logistics');
  box.append(title,tools,list);
  for(const k of rows){
    const row=document.createElement('li'),check=document.createElement('input'),chip=document.createElement('i'),label=document.createElement('span');
    check.type='checkbox';check.checked=!filter.hiddenKinds.has(k.key);check.setAttribute('aria-label','显示'+k.name);
    check.onchange=()=>{if(check.checked)filter.hiddenKinds.delete(k.key);else filter.hiddenKinds.add(k.key);changed();};
    chip.style.background=rateColors[k.kind];
    label.textContent=k.name+' · '+(filter.counts.get(k.key)??0);label.title=k.ids.map(id=>'create:'+id).join('\n');
    row.append(check,chip,label);list.append(row);
  }
  dragCheckboxes(list,(indices,on)=>{for(const i of indices){const key=rows[i].key;if(on)filter.hiddenKinds.delete(key);else filter.hiddenKinds.add(key);}changed();});
  const unlinked=document.createElement('label'),toggle=document.createElement('input');
  toggle.type='checkbox';toggle.checked=filter.showUnlinked;
  toggle.onchange=()=>{filter.showUnlinked=toggle.checked;changed();};
  unlinked.append(toggle,' 不在物流网络里的元件 · '+filter.unlinked);unlinked.title='鼓风机、没连上漏斗、溜槽或管道的机器等；不受下面物品网络和流体管路开关影响';
  box.append(unlinked);host.append(box);
}

function gear(ctx:CanvasRenderingContext2D,cx:number,cy:number,r:number,color:string){
  const teeth=r>14?10:7;ctx.save();ctx.fillStyle=color;ctx.beginPath();
  for(let i=0;i<teeth*2;i++){const a=i/teeth*Math.PI,rr=i%2?r:r*.78;ctx.lineTo(cx+Math.cos(a)*rr,cy+Math.sin(a)*rr);}
  ctx.closePath();ctx.fill();ctx.fillStyle='rgba(16,21,27,.95)';ctx.beginPath();ctx.arc(cx,cy,r*.32,0,Math.PI*2);ctx.fill();ctx.restore();
}
/** Gear ratio of a neighbour: large → small (faster, ×2) or small → large (slower, ÷2). */
export function drawRatio(faster:boolean){
  const canvas=document.createElement('canvas');canvas.width=150;canvas.height=56;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle=background;ctx.beginPath();ctx.roundRect(0,0,150,56,14);ctx.fill();
  const color=faster?'#7fe0a0':'#ffb86b',[a,b]=faster?[18,11]:[11,18];
  gear(ctx,24,28,a,'#9fc4ff');gear(ctx,74,28,b,'#9fc4ff');
  ctx.strokeStyle=color;ctx.lineWidth=4;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(44,28);ctx.lineTo(56,28);ctx.moveTo(51,22);ctx.lineTo(57,28);ctx.lineTo(51,34);ctx.stroke();
  ctx.fillStyle=color;ctx.font='800 28px system-ui,sans-serif';ctx.textBaseline='middle';ctx.fillText(faster?'×2':'÷2',98,30);
  return canvas;
}

export type MotionKind='rotate'|'translate'|'cart';
/** A tag with the kind of movement drawn as an icon: turning arrow, straight double arrow, or a minecart. */
export function drawMotionTag(kind:MotionKind,text:string,color:string,picked=false){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!,font='600 30px system-ui,sans-serif';
  ctx.font=font;const w=Math.ceil(ctx.measureText(text).width)+66;canvas.width=w;canvas.height=48;
  ctx.fillStyle=background;ctx.beginPath();ctx.roundRect(0,0,w,48,12);ctx.fill();
  if(picked)pickBorder(ctx,w,48,12);
  ctx.strokeStyle=ctx.fillStyle=color;ctx.lineWidth=4;ctx.lineCap='round';ctx.lineJoin='round';
  if(kind==='rotate'){
    ctx.beginPath();ctx.arc(26,24,13,-Math.PI*.15,Math.PI*1.45);ctx.stroke();
    ctx.beginPath();ctx.moveTo(38,10);ctx.lineTo(38,21);ctx.lineTo(28,19);ctx.closePath();ctx.fill();
  }else if(kind==='translate'){
    ctx.beginPath();ctx.moveTo(11,24);ctx.lineTo(41,24);ctx.stroke();
    ctx.beginPath();ctx.moveTo(8,24);ctx.lineTo(17,16);ctx.lineTo(17,32);ctx.closePath();ctx.fill();
    ctx.beginPath();ctx.moveTo(44,24);ctx.lineTo(35,16);ctx.lineTo(35,32);ctx.closePath();ctx.fill();
  }else{
    ctx.beginPath();ctx.moveTo(9,14);ctx.lineTo(43,14);ctx.lineTo(39,31);ctx.lineTo(13,31);ctx.closePath();ctx.stroke();
    ctx.beginPath();ctx.arc(18,36,4.5,0,Math.PI*2);ctx.arc(34,36,4.5,0,Math.PI*2);ctx.fill();
  }
  ctx.font=font;ctx.textBaseline='middle';ctx.fillText(text,56,25);
  return canvas;
}

/** Redstone signal: 15 cells from the bottom, brighter red as the level rises; the number underneath. */
export function drawSignal(level:number|undefined,picked=false){
  const canvas=document.createElement('canvas');canvas.width=60;canvas.height=180;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle=background;ctx.beginPath();ctx.roundRect(0,0,60,180,10);ctx.fill();
  if(picked)pickBorder(ctx,60,180,10);
  for(let i=0;i<15;i++){
    const on=level!==undefined&&i<level;
    // Vanilla redstone dust: dark red at 1, bright red at 15.
    ctx.fillStyle=on?`hsl(0,95%,${24+i*2.6}%)`:'#2a2228';
    ctx.beginPath();ctx.roundRect(14,124-i*8,32,6.5,2);ctx.fill();
  }
  ctx.fillStyle=level?'#ffd0c8':'#b8b2c2';ctx.font='800 36px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText(level===undefined?'?':String(level),30,156);
  return canvas;
}

/** Stress of a network: the bar is the capacity, the fill the share in use (green, yellow from 60 %, red from 90 %). */
export function drawStress(stress:number,capacity:number|undefined,overstressed:boolean,picked=false){
  const canvas=document.createElement('canvas');canvas.width=260;canvas.height=70;
  const ctx=canvas.getContext('2d')!,share=capacity?stress/capacity:undefined;
  const su=(v:number)=>v>=10000?(v/1000).toFixed(0)+'k':v>=1000?(v/1000).toFixed(1).replace(/\.0$/,'')+'k':String(Math.round(v));
  ctx.fillStyle=background;ctx.beginPath();ctx.roundRect(0,0,260,70,12);ctx.fill();
  if(overstressed){ctx.strokeStyle='#ff5a5a';ctx.lineWidth=3;ctx.stroke();}
  if(picked)pickBorder(ctx,260,70,12);
  const color=share===undefined?'#8a8494':overstressed||share>.9?'#ff5a5a':share>.6?'#ffc94a':'#5fd38a';
  ctx.font='800 30px system-ui,sans-serif';ctx.textBaseline='middle';
  ctx.fillStyle=color;ctx.fillText(share===undefined?'需求 '+su(stress)+' SU':(overstressed?'超载 ':'')+Math.round(share*100)+'%',12,22);
  ctx.fillStyle='#c9c2d4';ctx.textAlign='right';ctx.fillText(capacity?su(capacity)+' SU':'',248,22);
  const x=12,y=48,w=236;
  ctx.fillStyle='#3a3f4a';ctx.beginPath();ctx.roundRect(x,y,w,10,5);ctx.fill();
  if(share!==undefined){
    ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,Math.max(8,w*Math.min(1,share)),10,5);ctx.fill();
    // Overload: the share above 100 % hangs past the bar in a paler red.
    if(share>1){ctx.globalAlpha=.45;ctx.beginPath();ctx.roundRect(x+w-Math.min(w,w*(share-1)),y+12,Math.min(w,w*(share-1)),5,2);ctx.fill();ctx.globalAlpha=1;}
  }
  return canvas;
}

/** Speed as a half dial from 0 to 256 RPM coloured by the speed bands, a needle, the RPM and the turning arrow. */
export function drawSpeed(rpm:number,bands:readonly {max:number;color:number}[],picked=false){
  const canvas=document.createElement('canvas');canvas.width=150;canvas.height=116;
  const ctx=canvas.getContext('2d')!,cx=75,cy=72,r=54,v=Math.abs(rpm),angle=(x:number)=>Math.PI*(1+Math.min(1,x/256));
  ctx.fillStyle=background;ctx.beginPath();ctx.roundRect(0,0,150,116,14);ctx.fill();
  if(picked)pickBorder(ctx,150,116,14);
  ctx.lineWidth=12;ctx.lineCap='butt';
  ctx.strokeStyle='#3a3f4a';ctx.beginPath();ctx.arc(cx,cy,r,Math.PI,Math.PI*2);ctx.stroke();
  let from=0;
  for(const b of bands){
    const to=Math.min(b.max,256);if(v<=from)break;
    ctx.strokeStyle='#'+b.color.toString(16).padStart(6,'0');ctx.beginPath();ctx.arc(cx,cy,r,angle(from),angle(Math.min(v,to)));ctx.stroke();
    from=to;if(from>=256)break;
  }
  const a=angle(v);ctx.strokeStyle='#f3efe6';ctx.lineWidth=4;ctx.lineCap='round';
  ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(cx+Math.cos(a)*(r-16),cy+Math.sin(a)*(r-16));ctx.stroke();
  ctx.fillStyle='#f3efe6';ctx.beginPath();ctx.arc(cx,cy,5,0,Math.PI*2);ctx.fill();
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='800 34px system-ui,sans-serif';
  ctx.fillText((Number.isInteger(v)?String(v):v.toFixed(1)),cx-8,cy+27);
  // The arrow shows the turning sense as spinLabel reads it (positive: counter-clockwise from the + end).
  ctx.fillStyle=rpm>0?'#7fe0a0':'#ff9a7a';ctx.font='700 26px system-ui,sans-serif';ctx.fillText(rpm>0?'↺':'↻',cx+40,cy+28);
  return canvas;
}
