// Long explanations live behind a small ⓘ button instead of sitting in the sidebar as paragraphs.
// One shared bubble shows the text on hover, keyboard focus or tap, so it is never clipped by a scrolling panel.

// [块] 说明气泡
// 负责: 长说明收进 ⓘ 按钮，悬停、聚焦或点按时显示
// 接入: `infoTip`
// 关键词: 提示 说明 帮助
/** A ⓘ button carrying `text`; with a label it reads like "ⓘ 图例说明". */
export function infoTip(text:string,label?:string){
  const button=document.createElement('button');
  button.type='button';button.className='info-tip'+(label?' labelled':'');
  button.dataset.tip=text;button.setAttribute('aria-label',(label??'说明')+'：'+text);
  button.textContent=label?'ⓘ '+label:'ⓘ';
  return button;
}
/** Change the text of an existing ⓘ button (static ones in the page template). */
export function setTip(button:HTMLElement,text:string){button.dataset.tip=text;button.setAttribute('aria-label',(button.textContent?.replace('ⓘ','').trim()||'说明')+'：'+text);}

let bubble:HTMLElement|undefined,owner:HTMLElement|undefined,pinned=false;
function place(target:HTMLElement){
  const host=target.closest('dialog[open]')??document.fullscreenElement??document.body;
  if(bubble!.parentElement!==host)host.append(bubble!);
  bubble!.textContent=target.dataset.tip??'';bubble!.hidden=false;bubble!.scrollTop=0;owner=target;
  const r=target.getBoundingClientRect(),w=bubble!.offsetWidth,h=bubble!.offsetHeight;
  const x=Math.max(8,Math.min(r.left,innerWidth-w-8));
  const y=r.bottom+6+h<innerHeight-8?r.bottom+6:Math.max(8,r.top-h-6);
  bubble!.style.left=x+'px';bubble!.style.top=y+'px';
}
function setPinned(on:boolean){pinned=on;bubble?.classList.toggle('pinned',on);}
function hide(){if(bubble)bubble.hidden=true;owner=undefined;setPinned(false);}
export function installInfoTips(){
  if(bubble)return;
  bubble=document.createElement('div');bubble.className='info-bubble';bubble.setAttribute('role','tooltip');bubble.hidden=true;(document.getElementById('app')??document.body).append(bubble);
  const tipOf=(e:Event)=>(e.target as HTMLElement|null)?.closest?.<HTMLElement>('.info-tip')??undefined;
  document.addEventListener('pointerover',e=>{const t=tipOf(e);if(t&&!pinned)place(t);});
  document.addEventListener('pointerout',e=>{const t=tipOf(e);if(t&&t===owner&&!pinned)hide();});
  document.addEventListener('focusin',e=>{const t=tipOf(e);if(t&&!pinned)place(t);});
  document.addEventListener('focusout',e=>{const t=tipOf(e);if(t&&t===owner&&!pinned)hide();});
  // Tap or click pins the bubble so long notes can be scrolled or copied; clicking outside or Escape closes it.
  document.addEventListener('click',e=>{
    const t=tipOf(e);
    if(t){e.preventDefault();if(pinned&&owner===t)hide();else{place(t);setPinned(true);}}
    else if(pinned&&!(e.target instanceof Node&&bubble!.contains(e.target)))hide();
  },true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&owner)hide();});
  document.addEventListener('close',e=>{if(owner&&e.target instanceof HTMLDialogElement&&e.target.contains(owner))hide();},true);
  addEventListener('scroll',e=>{if(owner&&!pinned&&e.target!==bubble)hide();},true);
}
