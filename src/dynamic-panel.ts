import {linkButton,posText} from './list-parts.ts';
import {infoTip} from './info-tip.ts';
import {savedGroups} from './actor-visits.ts';
import {dragCheckboxes} from './checkbox-drag.ts';
import {motionNames} from './structure-actors.ts';
import type {Block,Blueprint} from './blueprint.ts';
import type {DynamicStructure} from './dynamic-structures.ts';
import {networkColor,type KineticOverlay} from './kinetic-overlay.ts';

export interface DynamicControls {
  assemble(structure:DynamicStructure,on:boolean):void;
  display(structure:DynamicStructure,on:boolean):void;
  locate(block:Block):void;
  setOption(key:'actorLabels'|'assemblers',on:boolean):void;
}

/** Panel for 彩虹调试 → 动态结构: every structure as one unit, nested under the one that carries it. */
export function showDynamicPanel(host:HTMLElement,overlay:KineticOverlay,selected:Block|undefined,controls:DynamicControls,name:(b:Block)=>string,bp:Blueprint){
  const dyn=overlay.dynamic;if(!dyn)return;
  const box=document.createElement('section');box.className='dynamic-panel';host.append(box);
  const title=document.createElement('strong');
  title.textContent=`动态结构 · ${dyn.structures.length} 处 · 组装器 ${dyn.assemblers.length} 个`;box.append(title);
  const line=(text:string)=>{const s=document.createElement('small');s.textContent=text;box.append(s);return s;};
  const tip=(text:string,label:string)=>{const t=infoTip(text,label);box.append(t);return t;};
  for(const [key,label] of [['assemblers','高亮组装器（金框：前方有结构；暗框：前方为空）'],['actorLabels','在已组装且已勾选显示的结构上标注工作次序']] as const){
    const option=document.createElement('label');option.className='dynamic-option';
    const input=document.createElement('input');input.type='checkbox';input.dataset.dynamicOption=key;input.checked=overlay.options[key];
    input.onchange=()=>controls.setOption(key,input.checked);
    option.append(input,label);box.append(option);
  }
  const choose=document.createElement('select');choose.setAttribute('aria-label','工作元件次序');
  choose.add(new Option('同一刻内的处理顺序','visit'));choose.add(new Option('经过次序','motion'));
  choose.value=overlay.actorVisitOrder?'visit':'motion';
  choose.onchange=()=>{overlay.actorVisitOrder=choose.value==='visit';controls.setOption('actorLabels',overlay.options.actorLabels);};box.append(choose);
  if(!overlay.actorVisitOrder&&dyn.structures.length)line('经过次序看谁先到。点选组装器或工作元件，选一个运动方向。');
  if(overlay.actorVisitOrder)for(const [i,group] of savedGroups(bp).entries()){
    const section=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent='已保存的装配体 '+(i+1)+' · '+group.visits.length+' 个访问项';section.append(summary);
    for(const v of group.visits){const row=document.createElement('small');row.textContent=v.rank+' · '+(v.name??'未知元件')+' · 局部坐标 '+(v.pos?.join(', ')??'?');section.append(row);}
    box.append(section);
  }
  if(!dyn.structures.length){line('没有找到会被组装的结构。');return;}
  const own=overlay.dynamicOf(selected);
  const head=document.createElement('div');head.className='dynamic-head';
  for(const title of ['组装','显示','结构与位置']){
    const label=document.createElement('span');label.textContent=title;head.append(label);
  }
  box.append(head);
  const list=document.createElement('ul');list.className='dynamic-list';box.append(list);
  const redraw=()=>controls.setOption('actorLabels',overlay.options.actorLabels);
  const row=(s:DynamicStructure,depth:number)=>{
    const li=document.createElement('li');if(s===own)li.className='current';
    const swatch=document.createElement('i');swatch.style.background='#'+networkColor(s.index).getHexString();
    const toggle=document.createElement('input');toggle.type='checkbox';toggle.checked=overlay.assembled.has(s);
    toggle.title='模拟组装：结构内的传动部件随结构运动，脱离动力网';toggle.setAttribute('aria-label',`模拟组装第 ${s.index} 处`);
    toggle.onchange=()=>controls.assemble(s,toggle.checked);
    const show=document.createElement('input');show.type='checkbox';show.checked=overlay.displayed.has(s);
    show.title='显示这处结构的整体边框';show.setAttribute('aria-label',`显示第 ${s.index} 处边框`);
    show.onchange=()=>controls.display(s,show.checked);
    const link=linkButton(`${s.index} · ${name(s.anchor)} ${posText(s.anchor)} · ${s.members.length} 块`,()=>controls.locate(s.anchor));link.title='定位到组装器';
    swatch.style.marginInlineStart=(depth*14)+'px';
    li.append(toggle,show,swatch,link);list.append(li);
    for(const c of s.children)row(c,depth+1);
  };
  for(const s of dyn.structures)if(!s.parent)row(s,0);
  for(const s of dyn.structures)if(s.parent&&!dyn.structures.includes(s.parent))row(s,0);
  if(own){
    const title=document.createElement('strong');title.textContent='工作元件 · 第 '+own.index+' 处';box.append(title);
    const actors=overlay.actorRows;
    if(!actors.length)line('当前结构中没有已识别的工作元件。');
    else{
      const motion=overlay.actorMotion.get(own)??'unknown';
      if(!overlay.actorVisitOrder){
        const direction=document.createElement('select');
        direction.setAttribute('aria-label','运动方向');
        for(const [value,text] of Object.entries(motionNames)){
          if(['positive','negative'].includes(value)&&!own.kind.includes('轴承'))continue;
          direction.add(new Option(text,value));
        }
        direction.value=motion;
        direction.onchange=()=>{overlay.actorMotion.set(own,direction.value);redraw();};
        box.append(direction);
      }
      const rotation=['positive','negative'].includes(motion);
      if(overlay.actorVisitOrder)tip('编号从 1 开始，包含列表中的其他工作元件。？表示缺少可靠的组装顺序。','顺序说明');
      else if(motion==='unknown')tip('例如刀头向东移动，最东边一排钻头先到，标 1；后一排标 2。选好方向后，？就会换成能算出的编号。','顺序说明');
      else if(rotation){
        const face=bp.palette[own.anchor.state].properties.facing;
        const reference=face==='up'||face==='down'?'南':face==='east'||face==='west'?'上':'东';
        tip('看轴承的正'+reference+'方：转动时，先经过这一侧的标 1，接着经过的标 2。同时经过的用同一个号。','顺序说明');
      }else tip('沿所选方向移动时，最前一排先到，标 1；下一排标 2。并排到达的元件用同一个号。','顺序说明');
      const list=document.createElement('ul');list.className='dynamic-list';list.dataset.networkList='dynamic';box.append(list);
      const apply=(indices:number[],on:boolean)=>{
        for(const i of indices){const b=actors[i].block;if(on)overlay.hiddenActorLabels.delete(b);else overlay.hiddenActorLabels.add(b);}
        redraw();
      };
      actors.forEach((actor,i)=>{
        const li=document.createElement('li'),input=document.createElement('input'),button=linkButton('',()=>controls.locate(actor.block));
        button.dataset.actorOrder=String(actor.label);
        if(actor.block===selected){
          li.className='current';li.dataset.selectedActor=actor.block.pos.join(',');
          button.setAttribute('aria-current','true');
        }
        input.type='checkbox';input.checked=!overlay.hiddenActorLabels.has(actor.block);
        input.setAttribute('aria-label','显示 '+name(actor.block)+posText(actor.block)+' 的标注');
        input.onchange=()=>apply([i],input.checked);
        const badge=document.createElement('b');badge.className='actor-order-number';badge.textContent=actor.label;
        button.append(badge,' '+name(actor.block)+' '+posText(actor.block)+' · '+actor.action+(actor.source?' · '+actor.source:''));
        li.append(input,button);list.append(li);
      });
      dragCheckboxes(list,apply);
    }
  }else line('点选结构或组装器，查看工作元件与顺序。');
  const n=overlay.assembled.size;
  line(n?`已模拟组装 ${n} 处：其中的传动部件已脱离动力网，切回「动力网络」可查看。`
    :'勾选即模拟组装：蓝图保存的是拆开的状态，默认所有部件都按静止方块计入动力网。按需启动的结构（如整机移动的起重机）保持不勾选即可。');
  tip('初始只画组装器。勾选「显示」画出结构的整体边框；已勾选「组装」的结构在选中它（点组装器或其中方块）时也会显示。按强力胶、黏液块/蜂蜜块、机壳底盘、活塞推动方向和方块附着（保险库/储罐多方块、帆、墙挂件、伸出的黏合器等）判断；移动的传送带会连带整条一起带走。','识别说明');
}

/** Small floating legend for the dynamic-structure view. */
export function dynamicSummary(host:HTMLElement,overlay:KineticOverlay,selected:Block|undefined,name:(b:Block)=>string){
  const dyn=overlay.dynamic;if(!dyn)return;
  const title=document.createElement('strong');title.textContent=`动态结构 · ${dyn.structures.length} 处`;host.append(title);
  const own=overlay.dynamicOf(selected),s=document.createElement('small');
  s.textContent=own?`第 ${own.index} 处 · ${name(own.anchor)} ${posText(own.anchor)} · ${own.members.length} 块${overlay.assembled.has(own)?' · 已组装':''}`
    :'金框为组装器。组装与显示开关在「彩虹调试」面板。';
  host.append(s);
}
