import {speedLegend} from './debug-legends.ts';
import {linkButton} from './list-parts.ts';
import {dragCheckboxes} from './checkbox-drag.ts';
import {infoTip} from './info-tip.ts';
import type {Block} from './blueprint.ts';
import type {KineticGroup} from './kinetic-networks.ts';
import {networkColor,type KineticOptions,type KineticOverlay,type NetworkListMode} from './kinetic-overlay.ts';
import {fluidColor} from './kinetic-transport-view.ts';

/** The network the view is about: the simulated one, else the selected part's. */
function viewedGroup(overlay:KineticOverlay,selected:Block|undefined):KineticGroup|undefined{
  if(overlay.simulation)return overlay.shown[0];
  const group=selected&&overlay.data?.byBlock.get(selected);
  return overlay.visibleNetwork('power',group?.index)?group:undefined;
}

/** Small floating legend (bottom left): what is shown, in one or two lines. Settings live in the sidebar. */
export function showKineticSummary(host:HTMLElement,overlay:KineticOverlay,selected:Block|undefined,selectedName:string|undefined){
  const data=overlay.data;if(!data)return;
  const group=viewedGroup(overlay,selected);
  const title=document.createElement('strong');
  title.textContent=(overlay.simulation?'模拟中 · ':'')+(group?'动力网 '+group.index+' · '+group.nodes.length+' 方块':'动力网 · '+data.groups.length+' 组');
  if(group){const chip=document.createElement('i');chip.style.background='#'+networkColor(group.index).getHexString();title.prepend(chip);}
  host.append(title);
  if(overlay.simulation)return;
  if(overlay.options.sourceCheck&&overlay.power){
    let powered=0,known=0,none=0,overloaded=0;
    for(const [g,info] of overlay.power){if(g.nodes.length<2&&!info.sources.length)continue;if(!info.sources.length)none++;else{powered++;if(info.result)known++;if(info.stress?.overstressed)overloaded++;}}
    const line=document.createElement('small');
    line.textContent=`应力计算：有源 ${powered} 网（已推算转速 ${known}，绿色菱形为动力源）· 无源 ${none} 网（灰色，点选部件查看应力需求）`;
    host.append(line);
    if(overloaded){const alert=document.createElement('small');alert.className='kinetic-sim-alert';alert.textContent=`应力过载 ${overloaded} 网：游戏中整网会停转。点选其中的部件可查看用量。`;host.append(alert);}
    if(known){host.append(speedLegend());}
  }
  const info=document.createElement('small');
  info.textContent=group?.nodes[0].ports.stopped?'离合器已通电，两端断开。':selectedName&&data.unknown.has(selectedName)?'选中部件的传动连接未知。'
    :!data.groups.length?'未找到已支持的传动部件。':group?'亮线标出选中转轴；取消选择看全部动力网络。':'点选传动部件可单看所属网络，详细选项在「彩虹调试」面板。';
  host.append(info);
}

const brightnessOpen={value:false};
/** Brightness block shared by every 彩虹调试 mode: folded at the bottom of the sidebar so issues and controls come first. */
export function showBrightnessSettings(host:HTMLElement,overlay:KineticOverlay,change:(key:'highlight'|'invertHighlight',on:boolean)=>void,sliders:HTMLElement){
  const fold=document.createElement('details');fold.className='kinetic-brightness-fold';fold.open=brightnessOpen.value;
  fold.ontoggle=()=>{brightnessOpen.value=fold.open;};
  const summary=document.createElement('summary'),status=document.createElement('em');
  const syncStatus=()=>{status.textContent=!overlay.options.highlight?'已关闭':overlay.options.invertHighlight?'反转高亮':'压暗其他方块';};
  syncStatus();summary.append('明暗与高亮',status);
  const box=document.createElement('fieldset');box.className='kinetic-options kinetic-brightness';box.setAttribute('aria-label','明暗');
  const wrap=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';input.checked=overlay.options.highlight;input.dataset.kinetic='highlight';
  wrap.title=overlay.mode==='dynamic'?'压暗动态结构、组装器和底盘以外的方块。':overlay.mode==='transport'?'压暗当前物流路线以外的方块。':overlay.mode==='redstone'?'压暗红石线路以外的方块。':overlay.mode==='efficiency'?'压暗本页标注的设备以外的方块。':'压暗所显示动力网络以外的方块。';
  wrap.append(input,document.createTextNode('压暗其他方块'));
  sliders.hidden=!input.checked;
  const reverse=document.createElement('label'),toggle=document.createElement('input');
  toggle.type='checkbox';toggle.dataset.kinetic='invertHighlight';toggle.checked=overlay.options.invertHighlight;
  toggle.disabled=!input.checked;
  reverse.title=overlay.mode==='dynamic'?'突出显示结构以外的方块。未勾选结构时，按蓝图内所有已识别的动态结构判断。':overlay.mode==='transport'?'突出显示当前物流路线以外的方块。':overlay.mode==='redstone'?'突出显示红石线路以外的方块。':overlay.mode==='efficiency'?'突出显示本页标注的设备以外的方块。':'突出显示当前动力网络以外的方块。';
  reverse.append(toggle,'反转明暗');
  toggle.onchange=()=>{change('invertHighlight',toggle.checked);syncStatus();};
  input.onchange=()=>{change('highlight',input.checked);sliders.hidden=!input.checked;toggle.disabled=!input.checked;syncStatus();};
  box.append(wrap,reverse,sliders);fold.append(summary,box);host.append(fold);
}

/** Display settings for the power view, shown in the right sidebar. */
export function showKineticSettings(host:HTMLElement,overlay:KineticOverlay,change:(key:keyof KineticOptions,on:boolean)=>void){
  const data=overlay.data;if(!data)return;
  const controls=document.createElement('fieldset');controls.className='kinetic-options';controls.setAttribute('aria-label','动力网显示');
  for(const [key,text] of [['sourceCheck','应力计算'],['lines','中心传动线'],['consumers','消耗点'],['assembledOutlines','已组装结构边框']] as const){
    const wrap=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';input.checked=overlay.options[key];input.dataset.kinetic=key;
    if(key==='lines')wrap.title='查看全部时，不同动力网按前后遮挡。单看一个动力网时，可看清该网的完整路径。';
    if(key==='consumers')wrap.title='总览显示所有可见消耗点，选中动力网后只显示该网的消耗点。';
    if(key==='assembledOutlines'){wrap.title='在动态结构模式中模拟组装的结构，在这里画灰色整体边框。关闭后隐藏该边框。';wrap.hidden=!overlay.assembled.size;}
    if(key==='sourceCheck')wrap.title='绿色菱形标出动力源。有动力源的网按转速着色，并核算应力用量和容量；没有动力源的网变灰，点选其中的部件可查看每 RPM 需要多少应力。';
    input.onchange=()=>{
      change(key,input.checked);
    };wrap.append(input,document.createTextNode(text));controls.append(wrap);
  }
  host.append(controls);
  host.append(infoTip('开启消耗点时，金色方块标记有应力消耗的部件，指向或点选可查看每 RPM 的参考消耗。灰色、无边框的是没有连到其他部件的单个部件。','图例说明'));
  const dyn=overlay.dynamic;
  if(dyn?.structures.length){
    const n=document.createElement('small');n.className='hint';
    n.textContent=`动态结构 ${dyn.structures.length} 处，共 ${dyn.byBlock.size} 个方块，已模拟组装 ${overlay.assembled.size} 处。未组装的结构按静止方块计入动力网；在「彩虹调试 → 动态结构」中逐个模拟组装。`;
    host.append(n);
  }
  if(data.unknown.size){
    const details=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent='连接未知 · '+data.unknown.size+' 种部件';details.append(summary);
    for(const [name,count] of data.unknown){const row=document.createElement('small');row.textContent=name+' × '+count;details.append(row);}
    host.append(details);
  }
}

const foldOpen:Record<string,boolean>={};
const listFilter:Record<string,string>={};
export function showNetworkList(host:HTMLElement,overlay:KineticOverlay,mode:NetworkListMode,selected:Block|undefined,
  change:(numbers:number[],show:boolean)=>void,locate:(b:Block,group:Block[])=>void){
  const rows:{number:number;anchor:Block;size:number}[]=[];
  // A tank on several pipe networks counts for each of them.
  const routeBlocks=():[Block,number][]=>mode==='fluid'?[...overlay.fluids?.byBlock??[]].flatMap(([b,i])=>[...overlay.fluids!.attached.get(b)??[i]].map((n):[Block,number]=>[b,n])):[...overlay.transport?.byBlock??[]];
  const partsOf=(number:number):Block[]=>mode==='power'?overlay.data?.groups.find(g=>g.index===number)?.nodes.map(n=>n.block)??[]
    :mode==='redstone'?[...overlay.redstone?.groups[number-1]??[]]:routeBlocks().filter(([,i])=>i===number-1).map(([b])=>b);
  if(mode==='power'){
    for(const group of overlay.data?.groups??[])rows.push({number:group.index,anchor:group.nodes[0].block,size:group.nodes.length});
    }else if(mode==='redstone'){
    overlay.redstone?.groups.forEach((g,i)=>rows.push({number:i+1,size:g.length,anchor:g[0]}));
  }else if(mode==='fluid'?overlay.fluids:overlay.transport){
    const groups=new Map<number,{number:number;anchor:Block;size:number}>();
    for(const [block,index] of routeBlocks()){
      const row=groups.get(index);
      if(row)row.size++;else groups.set(index,{number:index+1,anchor:block,size:1});
    }
    rows.push(...groups.values());
  }
  const box=document.createElement('section'),title=document.createElement('strong'),list=document.createElement('ul');
  box.className='dynamic-panel';list.className='dynamic-list';list.dataset.networkList=mode;
  const name=mode==='power'?'动力网络':mode==='redstone'?'红石网络':mode==='fluid'?'流体管路':'物品网络';
  const color=(n:number)=>'#'+(mode==='fluid'?fluidColor(n-1):networkColor(n)).getHexString();
  title.textContent=name+' · '+rows.length+' 组';
  const index=selected&&(mode==='redstone'?overlay.redstone:mode==='fluid'?overlay.fluids:overlay.transport)?.byBlock.get(selected);
  const current=mode==='power'?selected&&overlay.data?.byBlock.get(selected)?.index:index===undefined?undefined:index+1;
  // Batch controls: show all, hide all, keep only the selected part's group, and a number filter.
  const tools=document.createElement('div');tools.className='network-batch';
  const batch=(label:string,run:()=>void,disabled=false)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=disabled;b.onclick=run;tools.append(b);};
  const all=rows.map(r=>r.number);
  batch('全部显示',()=>change(all,true));
  batch('全部隐藏',()=>change(all,false));
  batch('只看选中',()=>{change(all.filter(n=>n!==current),false);change([current!],true);},current===undefined);
  const filter=document.createElement('input');filter.type='search';filter.placeholder='按编号筛选';filter.setAttribute('aria-label','按编号筛选'+name);filter.value=listFilter[mode]??'';
  tools.append(filter);
  box.append(title,tools,list);host.append(box);
  // Networks of the same size fold together (largest sizes first); a size held by one network stays a plain row.
  const bySize=new Map<number,typeof rows>();
  for(const r of rows)(bySize.get(r.size)??bySize.set(r.size,[]).get(r.size)!).push(r);
  const sizes=[...bySize.keys()].sort((a,b)=>b-a);
  const fill=(target:HTMLUListElement,items:typeof rows)=>{
    for(const {number,anchor,size} of items){
      const row=document.createElement('li'),check=document.createElement('input'),chip=document.createElement('i'),button=linkButton('第 '+number+' 组 · '+size+' 方块',()=>locate(anchor,partsOf(number)));
      check.type='checkbox';check.checked=overlay.visibleNetwork(mode,number);check.setAttribute('aria-label','显示'+name+' '+number);
      check.onchange=()=>change([number],check.checked);chip.style.background=color(number);
      if(number===current)row.className='current';
      button.title='定位并显示整组，从 '+anchor.pos.join(', ')+' 起';
      button.disabled=!check.checked;row.append(check,chip,button);target.append(row);
    }
    dragCheckboxes(target,(indices,on)=>change(indices.map(i=>items[i].number),on),true);
  };
  const plain=sizes.filter(size=>bySize.get(size)!.length===1).map(size=>bySize.get(size)![0]);
  fill(list,plain);
  for(const size of sizes){
    const items=bySize.get(size)!;if(items.length<2)continue;
    const details=document.createElement('details'),summary=document.createElement('summary'),all=document.createElement('input'),inner=document.createElement('ul');
    inner.className='dynamic-list';inner.dataset.networkList=mode+'-size-'+size;
    const shown=items.filter(r=>overlay.visibleNetwork(mode,r.number)).length;
    all.type='checkbox';all.checked=shown===items.length;all.indeterminate=shown>0&&shown<items.length;
    all.setAttribute('aria-label','显示全部 '+size+' 方块的'+name);all.onclick=e=>e.stopPropagation();
    all.onchange=()=>change(items.map(r=>r.number),all.checked);
    const chips=document.createElement('span');chips.className='network-size-chips';
    for(const r of items.slice(0,8)){const chip=document.createElement('i');chip.style.background=color(r.number);chips.append(chip);}
    summary.append(all,' '+(size===1?'单个元件':'各 '+size+' 方块')+' · '+items.length+' 组 ',chips);
    const key=mode+':'+size;
    details.open=!!foldOpen[key]||items.some(r=>r.number===current);details.ontoggle=()=>{foldOpen[key]=details.open;};
    details.append(summary,inner);box.append(details);fill(inner,items);
  }
  // Filtering only hides rows; it never changes which groups are shown in the view.
  const apply=()=>{
    const q=filter.value.trim();listFilter[mode]=q;
    for(const li of box.querySelectorAll<HTMLLIElement>('li')){
      const n=li.querySelector('button')?.textContent?.match(/第 (\d+) 组/)?.[1];
      li.hidden=!!q&&!!n&&!n.includes(q);
    }
  };
  filter.oninput=apply;apply();
}
