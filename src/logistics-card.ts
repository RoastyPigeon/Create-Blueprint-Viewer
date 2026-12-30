import {itemRow} from './list-parts.ts';
import type {Block,State} from './blueprint.ts';import type {Resources} from './resources.ts';import type {ItemIcons} from './item-icons.ts';
import {itemName} from './config-card.ts';import {requestData,savedPackages,type CargoItem} from './logistics-data.ts';
import {DEFAULT_PORT_RANGE,frogTarget} from './frogport.ts';import type {Neighborhood} from './neighborhood.ts';
export function showLogistics(host:HTMLElement,state:State,block:Block,res:Resources,icons:ItemIcons,world?:Neighborhood){
 host.replaceChildren();const cargo=savedPackages(block,res.isPackageId),request=state.name==='create:redstone_requester'?requestData(block):undefined,target=state.name==='create:package_frogport'?frogTarget(block,world):undefined;host.hidden=!request&&!cargo.packages.length&&!cargo.truncated&&!target;if(host.hidden)return;
 const text=(parent:HTMLElement,tag:string,value:string)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e;};
 text(host,'small','请求与包裹 · 只读').className='config-title';
 if(target){
  text(host,'p',target.point?'蛙港目标：'+target.point.toArray().map(n=>Number(n.toFixed(3))).join(' / '):target.note!);
  if(target.reach){
   const {distance,status}=target.reach;
   const label={below:'目标低于蛙港，无法向下连接',far:'超出连接距离',valid:'在连接范围内'}[status];
   const line=text(host,'p',label);
   if(status!=='valid')line.style.color='var(--route-invalid)';
   text(host,'small',`目标距离 ${distance.toFixed(2)} 格 · Create 默认上限 ${DEFAULT_PORT_RANGE} 格`);
  }
 }
 const row=(parent:HTMLElement,i:CargoItem)=>parent.append(itemRow(i.id,itemName(i,res)+' × '+i.count.toLocaleString('zh-CN'),icons));
 if(request){text(host,'p',request.partial?'缺货时允许部分请求':'物品齐全才请求');text(host,'strong','每次请求数量');request.items.forEach(i=>row(host,i));if(!request.items.length)text(host,'p',!request.recorded?'蓝图未保存请求清单':request.recognized?'未配置请求物品':'请求格式未识别，请查看原始数据');
  for(const c of request.crafts){const d=document.createElement('details');text(d,'summary','合成请求 × '+String(c.count));c.items.forEach(i=>row(d,i));host.append(d);}
 }
 if(cargo.packages.length){let page=0;const body=document.createElement('div'),nav=document.createElement('div');nav.className='row';host.append(body,nav);const fill=()=>{body.replaceChildren();nav.replaceChildren();const p=cargo.packages[page];text(body,'strong',`包裹 ${page+1} / ${cargo.packages.length}`);row(body,p.item);text(body,'p','寄往：'+(p.address||'空地址'));const location=p.path==='HeldBox'?'待输出包裹':p.path==='InsertedBox'?'最近拆开的包裹（历史记录）':p.path.startsWith('Inventory.Items.')&&Number.isInteger(p.item.raw.Slot)?'库存第 '+(p.item.raw.Slot+1)+' 格':'保存位置：'+p.path;text(body,'small',location).title=p.path;p.items.forEach(i=>row(body,i));if(!p.items.length)text(body,'p',p.note??'空包裹（未保存内容）');if(p.note&&p.items.length)text(body,'small',p.note);if(cargo.packages.length>1)for(const [label,delta]of [['上一包',-1],['下一包',1]]as const){const b=document.createElement('button');b.textContent=label;b.disabled=page+delta<0||page+delta>=cargo.packages.length;b.onclick=()=>{page+=delta;fill();};nav.append(b);}};fill();}
 if(cargo.truncated)text(host,'small','保存的数据过多或嵌套过深，其余内容请查看原始数据。');
}
