import type {State} from './blueprint.ts';
import type {ItemIcons} from './item-icons.ts';
import {materialKind} from './material-kinds.ts';

// Lists name blocks the way the game does: a small item icon and the translated name.
// Icons render lazily once their row scrolls into view and share the ItemIcons cache.
let icons:ItemIcons|undefined;
let observer:IntersectionObserver|undefined;
export function useBlockIcons(value:ItemIcons){icons=value;}

function load(slot:HTMLElement){
  const id=slot.dataset.item;if(!id||!icons)return;
  void icons.icon(id).then(url=>{
    if(!url||!slot.isConnected)return;
    const img=document.createElement('img');img.src=url;img.alt='';img.width=img.height=16;slot.replaceChildren(img);
  });
}
/** Icon slot for a block state; shows ◇ until the icon is ready or when the resources have none. */
export function blockIcon(state:State){
  const slot=document.createElement('span');slot.className='block-icon';slot.setAttribute('aria-hidden','true');slot.textContent='◇';
  const item=materialKind(state)?.itemId??state.name;slot.dataset.item=item;
  observer??=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){observer!.unobserve(e.target);load(e.target as HTMLElement);}},{rootMargin:'64px'});
  observer.observe(slot);
  return slot;
}
// [块] 方块图标加名字
// 负责: 列表里像游戏那样显示方块图标、译名和坐标，滚到才渲染
// 接入: `setBlockLabel`，只要图标用 `blockIcon`
// 关键词: 方块 图标 名字 列表
/** Fill `host` with icon + name (+ position): "◇ 传送带 (4, 3, 3)". */
export function setBlockLabel(host:HTMLElement,state:State,name:string,pos?:readonly number[],extra=''){
  const text=document.createElement('span');text.className='block-name';
  text.textContent=name+(pos?' ('+pos.join(', ')+')':'')+extra;
  host.replaceChildren(blockIcon(state),text);host.classList.add('with-block-icon');
  return host;
}
