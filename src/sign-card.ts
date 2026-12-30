import {pageNav} from './list-parts.ts';
import type {Block,State} from './blueprint.ts';
import type {Resources} from './resources.ts';
import {readSign,signLines} from './sign-data.ts';
const viewedSides=new WeakMap<Block,number>();
export function showSign(host:HTMLElement,state:State,block:Block,res:Resources){
 host.replaceChildren();const data=readSign(state,block);host.hidden=!data;if(!data)return;
 const heading=document.createElement('small');heading.className='config-title';heading.textContent='告示牌内容 · 只读';host.append(heading);
 const {nav,open}=pageNav(data.sides.map(side=>side.label),{previous:'告示牌正面',next:'告示牌背面',select:'告示牌阅读面'},viewedSides.get(block)??0,show);
 const page=document.createElement('div');page.className='clipboard-page sign-page';page.setAttribute('aria-live','polite');host.append(nav,page);
 function show(index:number){viewedSides.set(block,index);page.replaceChildren();page.scrollTop=0;
  const side=data!.sides[index],lines=signLines(side,res);
  if(!side.recorded){page.textContent='蓝图未记录这一面的文字。';return;}
  if(lines.every(line=>!line.trim())){page.textContent='（这一面为空白）';return;}
  for(const line of lines){const row=document.createElement('div');row.className='clipboard-text sign-line';row.textContent=line||'\u00a0';page.append(row);}
 }
 open();
}
