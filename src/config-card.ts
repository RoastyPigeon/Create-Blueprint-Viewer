import {itemRow} from './list-parts.ts';
import {machineConfig,type SavedFilter,type SavedFilterItem} from './machine-config.ts';import type {Block,Blueprint,State} from './blueprint.ts';import type {Resources} from './resources.ts';import type {ItemIcons} from './item-icons.ts';import {attributeRules,localizedText} from './filter-attributes.ts';
import {addressConditions} from './logistics-data.ts';
export function itemName(item:SavedFilterItem,res:Resources){const custom=item.raw.components?.['minecraft:custom_name']??item.raw.tag?.display?.Name;return (custom?localizedText(custom,res):undefined)||res.names['item.'+item.id.replace(':','.')]||res.names['block.'+item.id.replace(':','.')]||(res.isPackageId(item.id)?res.names[item.id.startsWith('create:rare_')?'item.create.rare_package':'item.create.package']||'包裹':item.id);}
export function showConfig(host:HTMLElement,state:State,block:Block,bp:Blueprint,res:Resources,icons:ItemIcons,openRaw:()=>void,slot?:string){
 host.replaceChildren();const config=machineConfig(state,block,bp,slot,key=>res.names[key]);host.hidden=!config.rows.length&&!config.filter&&!config.sideFilters?.length;if(host.hidden)return;
 const heading=document.createElement('small');heading.className='config-title';heading.textContent='保存的配置 · 只读';host.append(heading);
 const fields=document.createElement('dl');for(const row of config.rows){const label=document.createElement('dt'),value=document.createElement('dd');label.textContent=row.label;value.textContent=row.value;fields.append(label,value);}host.append(fields);
 const rawButton=()=>{const button=document.createElement('button');button.className='config-raw';button.textContent='查看原始条件';button.onclick=openRaw;return button;};
 const row=(item:SavedFilterItem)=>itemRow(item.id,itemName(item,res),icons,true);
 function attributes(parent:HTMLElement,item:SavedFilterItem){const rules=attributeRules(item.raw,res),mode=document.createElement('p');mode.className='filter-title';mode.textContent=rules.mode;parent.append(mode);const list=document.createElement('ul');list.className='filter-conditions';for(const condition of rules.conditions){const li=document.createElement('li');li.textContent=condition.text;list.append(li);}parent.append(list);if(!rules.conditions.length){const p=document.createElement('small');p.textContent=rules.note??'未选择任何属性';parent.append(p);}else if(rules.note){const p=document.createElement('small');p.textContent=rules.note;parent.append(p);}parent.append(rawButton());}
 function fill(parent:HTMLElement,filter:SavedFilter){
  if(filter.kind==='empty'){const p=document.createElement('p');p.textContent='过滤：未设置';parent.append(p);return;}
  const title=document.createElement('p');title.className='filter-title';title.textContent=filter.kind==='list'?(filter.blacklist?'拒绝以下物品':'允许以下物品'):'过滤物品';parent.append(title);
  if(filter.kind==='list'){const p=document.createElement('small');p.textContent=filter.respectData?'匹配物品附加数据':'忽略物品附加数据';parent.append(p);}
  const add=(item:SavedFilterItem,target:HTMLElement)=>{target.append(row(item));if(item.nested){if(item.nested.kind==='attributes'){attributes(target,item);}else{const detail=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('div');summary.textContent='展开嵌套过滤条件';detail.append(summary,body);detail.ontoggle=()=>{if(detail.open&&!body.childNodes.length)fill(body,item.nested!);};target.append(detail);}}};
  filter.items.slice(0,4).forEach(item=>add(item,parent));if(filter.items.length>4){const detail=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('div');summary.textContent='展开其余 '+(filter.items.length-4)+' 项';detail.append(summary,body);detail.ontoggle=()=>{if(detail.open&&!body.childNodes.length)filter.items.slice(4).forEach(item=>add(item,body));};parent.append(detail);}
  if(filter.kind==='list'&&!filter.items.length&&!filter.note){const p=document.createElement('small');p.textContent=filter.blacklist?'空拒绝列表：不排除物品':'空允许列表：不接收物品';parent.append(p);}
  if(filter.kind==='attributes'&&filter.items[0])attributes(parent,filter.items[0]);
  if(filter.kind==='package')for(const condition of addressConditions(filter.address??'')){const p=document.createElement('p');p.textContent=condition;parent.append(p);}
  if(filter.note&&filter.kind!=='attributes'){const p=document.createElement('small');p.textContent=filter.note;parent.append(p,rawButton());}
 }
 if(config.filter){const filter=document.createElement('div');filter.className='saved-filter';fill(filter,config.filter);host.append(filter);}
 for(const side of config.sideFilters??[]){const group=document.createElement('div'),title=document.createElement('strong');group.className='saved-filter';title.textContent=side.label;group.append(title);fill(group,side.filter);host.append(group);}
}
