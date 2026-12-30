// Collapsible sections of the selection card. Each section folds to one line with a short summary,
// so a busy block (ejector, gauge, crafter…) still reads at a glance. The section that matches the
// current view opens by itself; a section the player opens or closes by hand stays that way
// for later selections in this session.

export type SectionKey='roles'|'config'|'logistics'|'postal'|'clipboard'|'sign'|'links';
const manual=new Map<SectionKey,boolean>();

/** First meaningful lines of a section body, without its own heading, shortened for the summary line.
 * Reads the element structure (collapsed sections have no rendered line breaks). */
export function sectionSummary(body:HTMLElement,limit=26){
  const rowText=(el:Element)=>el.children.length?[...el.children].map(c=>c.textContent?.trim()??'').filter(Boolean).join(' '):el.textContent?.trim()??'';
  const lines:string[]=[];
  const visit=(el:Element,depth:number)=>{
    for(const child of el.children){
      if(lines.length>=2)return;
      if(child.classList.contains('config-title')||child.classList.contains('info-tip')||(child as HTMLElement).hidden)continue;
      // A definition list reads as "term value" pairs.
      if(child.tagName==='DL'){
        const items=[...child.children];
        for(let i=0;i<items.length&&lines.length<2;i++)if(items[i].tagName==='DT')lines.push((items[i].textContent?.trim()??'')+' '+(items[i+1]?.tagName==='DD'?items[++i].textContent?.trim()??'':''));
        continue;
      }
      // Containers of rows (lists, grids) are opened one level; anything else is one line.
      if(depth<2&&child.children.length>2&&!/^(DT|DD|SPAN|STRONG|B|BUTTON)$/.test(child.tagName))visit(child,depth+1);
      else{const t=rowText(child).replace(/\s+/g,' ');if(t&&!/只读$/.test(t))lines.push(t);}
    }
  };
  visit(body,0);
  const text=lines.join(' · ');
  return text.length>limit?text.slice(0,limit-1)+'…':text;
}

/**
 * Update every `details.card-section` inside the card: hide empty ones, refresh summaries, and open
 * `focus` (the section for the current view) unless the player chose otherwise.
 */
export function refreshSections(card:HTMLElement,focus:SectionKey|undefined,summaries:Partial<Record<SectionKey,string>>={}){
  for(const details of card.querySelectorAll<HTMLDetailsElement>('details.card-section')){
    const key=details.dataset.section as SectionKey,body=details.querySelector<HTMLElement>(':scope>.card-section-body>*');
    const empty=!body||body.hidden||!body.childNodes.length;
    details.hidden=empty;if(empty)continue;
    const em=details.querySelector<HTMLElement>(':scope>summary>em');
    if(em)em.textContent=summaries[key]??sectionSummary(body!);
    details.classList.toggle('current',key===focus);
    const wanted=manual.get(key)??key===focus;
    if(details.open!==wanted){details.dataset.syncing='1';details.open=wanted;}
  }
}

/** Remember the player's own open/close choices (ignoring the ones refreshSections makes). */
export function installSections(card:HTMLElement){
  for(const details of card.querySelectorAll<HTMLDetailsElement>('details.card-section')){
    details.addEventListener('toggle',()=>{
      if(details.dataset.syncing){delete details.dataset.syncing;return;}
      manual.set(details.dataset.section as SectionKey,details.open);
    });
  }
}
