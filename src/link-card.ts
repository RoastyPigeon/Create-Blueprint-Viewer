import {targetReader} from './machine-targets.ts';
import {plain} from './nbt.ts';
import type {Block,Blueprint} from './blueprint.ts';import type {Resources} from './resources.ts';import {slotName,linkTouches,type LinkEnd,type SavedLink} from './saved-links.ts';
const status={air:'空位',outside:'目标在蓝图外',missing:'此处缺少对应目标',unknown:'保存的是世界坐标，无法确定蓝图内位置',invalid:'连接记录无法识别',unset:'未设置目标',ok:''};
export function showLinks(host:HTMLElement,block:Block,bp:Blueprint,links:SavedLink[],res:Resources,locate:(b:Block,slot?:string)=>void,slot?:string){
 host.replaceChildren();const selected=links.filter(l=>linkTouches(l,block,slot)),state=bp.palette[block.state],supported=!!targetReader(state,plain(block.nbt)??{})||['create:display_link','create:factory_gauge'].includes(bp.palette[block.state].name);host.hidden=!selected.length&&!supported;if(host.hidden)return;
 const title=document.createElement('small');title.textContent='连接信息 · 只读';title.className='config-title';host.append(title);
 if(!selected.length){const p=document.createElement('p');p.textContent='蓝图未记录可识别的连接。';host.append(p);return;}
 function endpoint(end:LinkEnd){const row=document.createElement('div');row.className='link-end';const name=end.block?res.name(bp.palette[end.block.state]):status[end.status],position=end.pos??end.saved;const text=[name,slotName(end.slot),position?(end.pos?'坐标 ':'保存坐标 ')+position.join(' / '):''].filter(Boolean).join(' · ');
  if(end.block&&(end.block!==block||slot&&end.slot&&end.slot!==slot)){const button=document.createElement('button');button.textContent=text;button.title='定位这个连接对象';button.onclick=()=>locate(end.block!,end.slot);row.append(button);}else row.textContent=text;
  return row;
 }
 for(const link of selected.slice(0,40)){const row=document.createElement('div');row.className='saved-link';row.dataset.linkKind=link.kind;const heading=document.createElement('strong');heading.textContent=link.label+(link.amount!==undefined?' · 保存数量 '+link.amount:'');if(link.category==='machine'&&link.owners.includes(block)){
    heading.textContent=link.kind==='take'?'取物点 → 动力臂':link.kind==='deposit'?'动力臂 → 投放点':link.label;
    if(link.pointType)heading.title=link.pointType;
    if(link.kind==='take'||link.kind==='deposit')heading.style.color=link.kind==='take'?'var(--link-take)':'var(--link-deposit)';
    row.append(heading,endpoint(link.from.block===block?link.to:link.from));host.append(row);continue;
  }
  const arrow=document.createElement('small');arrow.textContent=link.directed?'↓':'↔';row.append(heading,endpoint(link.from),arrow,endpoint(link.to));host.append(row);}
 if(selected.length>40){const more=document.createElement('p');more.textContent=`共 ${selected.length} 条，当前列出前 40 条；完整数据见详情。`;host.append(more);}
}
