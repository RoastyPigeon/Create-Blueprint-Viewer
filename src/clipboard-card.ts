import {itemName} from './config-card.ts';
import {itemRow,pageNav} from './list-parts.ts';
import type {Block,State} from './blueprint.ts';import type {Resources} from './resources.ts';import type {ItemIcons} from './item-icons.ts';import {readClipboard} from './clipboard-data.ts';import {localizedText} from './filter-attributes.ts';
const viewedPages=new WeakMap<Block,number>();
export function showClipboard(host:HTMLElement,state:State,block:Block,res:Resources,icons:ItemIcons){
 host.replaceChildren();const data=readClipboard(state,block);host.hidden=!data;if(!data)return;
 const heading=document.createElement('small');heading.className='config-title';heading.textContent='剪贴板内容 · 只读';host.append(heading);
 if(data.note){const p=document.createElement('p');p.className='small';p.textContent=data.note;host.append(p);}
 if(data.copiedValues){const p=document.createElement('small');p.textContent='另存有机器配置，见详情中的原始数据。';host.append(p);}
 if(!data.pages.length){const p=document.createElement('p');p.textContent=data.note?'没有可显示的页面。':'空白剪贴板';host.append(p);return;}
 const {nav,open}=pageNav(data.pages.map((_,i)=>`第 ${i+1} / ${data.pages.length} 页`),{previous:'剪贴板上一页',next:'剪贴板下一页',select:'剪贴板页码'},Math.min(viewedPages.get(block)??0,data.pages.length-1),show);
 const page=document.createElement('div');page.className='clipboard-page';host.append(nav,page);
 function show(index:number){viewedPages.set(block,index);page.replaceChildren();page.scrollTop=0;
  if(!data!.pages[index].length){page.textContent='（空白页）';return;}
  for(const entry of data!.pages[index]){const row=document.createElement('div');row.className='clipboard-entry';const check=document.createElement('span');check.className='clipboard-check';check.textContent=entry.checked?'☑':'☐';check.setAttribute('aria-label',entry.checked?'已勾选':'未勾选');const body=document.createElement('div'),text=document.createElement('div');text.className='clipboard-text';const full=localizedText(typeof entry.text==='string'?{text:entry.text}:entry.text,res);text.textContent=full.length>16384?full.slice(0,16384)+'…（此项过长，完整内容见原始数据）':full;body.append(text);
   if(entry.icon){body.append(itemRow(entry.icon.id,itemName(entry.icon,res)+(entry.amount?' × '+entry.amount:''),icons));}
   row.append(check,body);page.append(row);
  }
 }
 open();
}
