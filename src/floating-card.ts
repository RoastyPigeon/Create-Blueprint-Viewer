import {placeSelectionCard,type SelectionAnchor} from './selection-anchor.ts';
export function cardBounds(x:number,y:number,w:number,h:number,width:number,height:number,top:number){return {x:Math.max(8,Math.min(x,Math.max(8,width-w-8))),y:Math.max(top,Math.min(y,Math.max(top,height-h-8)))};}
/** Move an automatically placed card off `avoid` (all in host pixels): above it, or else beside it, whichever moves less. */
export function avoidRect(p:{x:number;y:number},w:number,h:number,avoid:{left:number;top:number;right:number;bottom:number}|undefined,width:number,top:number){
 if(!avoid||p.x>=avoid.right||p.x+w<=avoid.left||p.y>=avoid.bottom||p.y+h<=avoid.top)return p;
 const options:{x:number;y:number}[]=[];
 if(avoid.top-h-8>=top)options.push({x:p.x,y:avoid.top-h-8});
 if(avoid.right+8+w<=width-8)options.push({x:avoid.right+8,y:p.y});
 if(avoid.left-w-8>=8)options.push({x:avoid.left-w-8,y:p.y});
 if(!options.length)return p;
 return options.reduce((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)<=Math.hypot(b.x-p.x,b.y-p.y)?a:b);
}
export function installFloatingCard(card:HTMLElement,heading:HTMLElement,toolbar:HTMLElement,host:HTMLElement,reset:HTMLElement,resize:HTMLElement,obstacles:HTMLElement[]=[]){
 let panelTop:number|undefined,corner:DOMRect|undefined;
 let anchor:SelectionAnchor|undefined,manual:{x:number;y:number}|undefined,selected=false,aside=false;
 const position=()=>{const width=host.clientWidth,height=host.clientHeight,top=toolbar.offsetTop+toolbar.offsetHeight+8;card.hidden=!selected||(!manual&&!anchor);if(card.hidden)return;
  const pager = host.querySelector<HTMLElement>('.rate-pager');
  const bottom = Math.min(pager?.offsetHeight ? pager.offsetTop : height, panelTop===undefined?height:Math.max(top+48,panelTop-host.getBoundingClientRect().top));
  card.style.maxHeight=Math.max(40,bottom-top-8)+'px';card.style.maxWidth=Math.max(100,width-16)+'px';
  // The legend (bottom left) stays readable: an automatically placed card steps around it; a dragged card stays where it was put.
  // Overlays on the canvas (legend, slice bar) stay readable: an automatically placed card steps around each.
  let p=manual?cardBounds(manual.x,manual.y,card.offsetWidth,card.offsetHeight,width,bottom,top):placeSelectionCard({...anchor!,height:bottom},card.offsetWidth,card.offsetHeight,top-8);
  // When tracing a route, keep the centre open for the whole path. Dragging
  // the card always takes priority over automatic positioning.
  if(aside&&!manual&&anchor&&width>=card.offsetWidth*2+100){
    const right=width-card.offsetWidth-10;
    p.x=anchor.right+8<=right?right:10;
    p.y=top;
  }
  if(!manual)for(const el of obstacles){
   if(!el.offsetHeight||el.hidden)continue;
   const r=el.getBoundingClientRect(),h=host.getBoundingClientRect();
   p=avoidRect(p,card.offsetWidth,card.offsetHeight,{left:r.left-h.left,top:r.top-h.top,right:r.right-h.left,bottom:r.bottom-h.top},width,top);
  }
  // A right-hand readout needs a left escape too. Only move automatically placed cards.
  const mark=!manual && host.querySelector<HTMLElement>('.rate-leaders:not([hidden]) .rate-hit[aria-pressed="true"]:not([hidden])');
  if(mark){
   const r=mark.getBoundingClientRect(),root=host.getBoundingClientRect();
   const left=r.left-root.left,right=r.right-root.left,w=card.offsetWidth;
   if(p.x<right&&p.x+w>left&&p.y<r.bottom-root.top&&p.y+card.offsetHeight>r.top-root.top){
    if(left-w-8>=8)p.x=left-w-8;
    else if(right+w+8<=width-8)p.x=right+8;
   }
  }
  if(corner){
   const r=host.getBoundingClientRect();
   const end=corner.left-r.left-8,below=corner.bottom-r.top+8;
   const w=card.offsetWidth,h=card.offsetHeight;
   if(p.x+w>end&&p.y<below){
    if(end>=w+8)p.x=end-w;
    else if(bottom-below>=120){card.style.maxHeight=(bottom-below-8)+'px';p.y=below;}
   }
  }
  card.style.left=p.x+'px';card.style.top=p.y+'px';if(manual)manual=p;
 };
 const restore=()=>{manual=undefined;card.style.width='';card.style.height='';position();};reset.addEventListener('click',restore);
 const minWidth=()=>parseFloat(getComputedStyle(card).minWidth)||210;
 function gesture(handle:HTMLElement,sizing:boolean){handle.addEventListener('pointerdown',e=>{if(e.button!==0||(!sizing&&(e.target as HTMLElement).closest('button')))return;e.preventDefault();e.stopPropagation();handle.setPointerCapture(e.pointerId);card.classList.add('dragging');window.getSelection()?.removeAllRanges();
   const start={x:e.clientX,y:e.clientY,left:card.offsetLeft,top:card.offsetTop,w:card.offsetWidth,h:card.offsetHeight};manual={x:start.left,y:start.top};
   const move=(event:PointerEvent)=>{if(event.pointerId!==e.pointerId)return;const dx=event.clientX-start.x,dy=event.clientY-start.y;
    if(sizing){card.style.width=Math.max(minWidth(),Math.min(start.w+dx,host.clientWidth-start.left-8))+'px';card.style.height=Math.max(100,Math.min(start.h+dy,host.clientHeight-start.top-8))+'px';}
    else manual={x:start.left+dx,y:start.top+dy};position();};
   const end=(event:PointerEvent)=>{if(event.pointerId!==e.pointerId)return;card.classList.remove('dragging');handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',end);handle.removeEventListener('pointercancel',end);handle.removeEventListener('lostpointercapture',end);};
   handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',end);handle.addEventListener('pointercancel',end);handle.addEventListener('lostpointercapture',end);
  });}
 gesture(heading,false);gesture(resize,true);
 resize.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();manual={x:card.offsetLeft,y:card.offsetTop};card.style.width=Math.max(minWidth(),card.offsetWidth+(e.key==='ArrowLeft'?-20:e.key==='ArrowRight'?20:0))+'px';card.style.height=Math.max(100,card.offsetHeight+(e.key==='ArrowUp'?-20:e.key==='ArrowDown'?20:0))+'px';position();});
 const observer=new ResizeObserver(position);[toolbar,card,host,...obstacles].forEach(el=>observer.observe(el));
 return {reserveBottom(y?:number,area?:DOMRect){if(y!==panelTop||area?.left!==corner?.left||area?.bottom!==corner?.bottom){panelTop=y;corner=area;position();}},anchor(value:SelectionAnchor|undefined,keepCenter=false){anchor=value;aside=keepCenter;position();},selection(value:boolean){selected=value;if(!value){anchor=undefined;manual=undefined;card.style.width='';card.style.height='';}position();},reset:restore,dispose(){observer.disconnect();}};
}
