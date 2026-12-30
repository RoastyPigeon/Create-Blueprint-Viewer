import {preferences} from './session/storage.ts';
export function installViewTools(host:HTMLElement,message:(text:string)=>void){
 const bar=document.createElement('div');bar.className='view-tools';bar.innerHTML='<button type="button" class="icon-button" title="全屏查看" aria-label="全屏查看">⛶</button><button type="button" class="icon-button" title="保存当前视角为 PNG 图片" aria-label="导出图片"><svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true" style="display:block;margin:auto;fill:currentColor"><path fill-rule="evenodd" d="M1 5h4l2-3h6l2 3h4v12H1zm2 2v8h14V7h-3l-2-3H8L6 7z"/><circle cx="10" cy="10.5" r="3.4" fill="none" stroke="currentColor" stroke-width="1.7"/></svg></button>';host.append(bar);
 const [full,exportButton]=Array.from(bar.querySelectorAll('button'));
 // Phones keep the panel handle outside the canvas so it never covers a block.
 const panels=document.createElement('button');panels.type='button';panels.id='side-handle';panels.className='side-handle';
 const phoneReader=document.body.classList.contains('phone-reader');
 document.querySelector(phoneReader?'main':'.workspace')!.append(panels);
 // The side panel starts collapsed; the reader's last choice is remembered in this browser.
 // Keep desktop preferences separate from the temporary phone panel.
 const stacked=matchMedia('(max-width:780px), (pointer:coarse) and (max-height:550px)');
 let wanted=true;
 const setPanels=(hidden:boolean)=>{
   wanted=hidden;
   document.body.classList.toggle('panels-hidden',hidden&&(phoneReader||!stacked.matches));
   const label=phoneReader?(hidden?'展开查看面板':'收起查看面板'):(hidden?'展开侧栏':'收起侧栏');
   panels.title=label;
   panels.setAttribute('aria-label',label);
   panels.setAttribute('aria-pressed',String(hidden));
   if(phoneReader){
     const text=document.createElement('span');
     text.textContent=hidden?'查看 · 查找 · 方块库':'收起面板';
     panels.replaceChildren(text);
   }else{
     panels.innerHTML=hidden?'<span>▸</span><b>剖切 · 查找 · 概览 · 方块库</b>':'<span>◂</span>';
   }
 };
 let saved:string|null=null;try{saved=preferences.getItem('side-panel');}catch{}
 setPanels(phoneReader||saved!=='open');
 stacked.addEventListener('change',()=>{setPanels(wanted);window.dispatchEvent(new Event('resize'));});
 // Opening 彩虹调试 shows the panel for this visit without changing the remembered choice.
 window.addEventListener('side-panel-close',()=>{if(!wanted){setPanels(true);window.dispatchEvent(new Event('resize'));}});
 window.addEventListener('side-panel-open',()=>{if(wanted){setPanels(false);window.dispatchEvent(new Event('resize'));}});
 panels.onclick=()=>{
   const hidden=!wanted;
   setPanels(hidden);
   if(!phoneReader)try{preferences.setItem('side-panel',hidden?'closed':'open');}catch{}
   window.dispatchEvent(new Event('resize'));
 };
 const update=()=>{const label=document.fullscreenElement?'退出全屏':'全屏查看';full.title=label;full.setAttribute('aria-label',label);};document.addEventListener('fullscreenchange',update);
 full.onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else message('此浏览器不支持全屏，可用“收起侧栏”扩大画面。');}catch{message('浏览器未允许全屏，可用“收起侧栏”扩大画面。');}};
 return {exportButton,dispose:()=>document.removeEventListener('fullscreenchange',update)};
}
