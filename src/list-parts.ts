import type {Block} from './blueprint.ts';
import type {ItemIcons} from './item-icons.ts';

/** "(4, 3, 3)" */
export const posText=(b:Block)=>'('+b.pos.join(', ')+')';
/**
 * [块] 面板里的链接按钮
 * 负责: 列表里点一下就定位或切换的文字按钮
 * 接入: `linkButton`，内容要带图标的自己往返回的按钮里放
 * 关键词: 定位 按钮 列表
 */
export function linkButton(text:string,onclick:()=>void){
  const b=document.createElement('button');b.type='button';b.className='kinetic-sim-link';b.textContent=text;b.onclick=onclick;
  return b;
}
/**
 * [块] 物品行
 * 负责: 一行物品图标加文字，图标渲染好再换上
 * 接入: `itemRow`
 * 别用于: 方块列表（block-label 按滚动位置渲染图标）
 * 关键词: 物品 图标 过滤
 */
export function itemRow(id:string,text:string,icons:ItemIcons,noteMissing=false){
  const row=document.createElement('div');row.className='filter-item';row.title=id;
  const icon=document.createElement('span');icon.className='filter-icon';icon.textContent='◇';icon.setAttribute('aria-hidden','true');
  const name=document.createElement('span');name.textContent=text;row.append(icon,name);
  void icons.icon(id).then(url=>{
    if(!row.isConnected)return;
    if(!url){if(noteMissing)row.title+=' · 图标资源不可用';return;}
    const img=document.createElement('img');img.src=url;img.alt='';img.width=img.height=24;icon.replaceChildren(img);
  });
  return row;
}
/**
 * [块] 书页翻页条
 * 负责: 剪贴板和告示牌的“上一页、选页、下一页”，记住当前页
 * 接入: `pageNav`，翻页后调用 show
 * 别用于: 搜索结果这类总数会变的列表
 * 关键词: 翻页 上一页 下一页
 */
export function pageNav(labels:readonly string[],names:{previous:string;next:string;select:string},start:number,show:(index:number)=>void){
  const nav=document.createElement('div');nav.className='clipboard-nav';
  const previous=document.createElement('button'),next=document.createElement('button'),select=document.createElement('select');
  previous.textContent='‹';next.textContent='›';
  previous.setAttribute('aria-label',names.previous);next.setAttribute('aria-label',names.next);select.setAttribute('aria-label',names.select);
  labels.forEach((label,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=label;select.append(option);});
  nav.append(previous,select,next);
  const go=(index:number)=>{
    if(index<0||index>=labels.length)return;
    start=index;select.value=String(index);previous.disabled=index===0;next.disabled=index===labels.length-1;show(index);
  };
  previous.onclick=()=>go(start-1);next.onclick=()=>go(start+1);select.onchange=()=>go(Number(select.value));
  return {nav,open:()=>go(start)};
}
