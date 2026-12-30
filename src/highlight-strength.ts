import type {HighlightLevels} from './network-emphasis.ts';

export function highlightControls(levels:HighlightLevels,change:(key:keyof HighlightLevels,value:number)=>void){
 const group=document.createElement('div');
 function row(key:keyof HighlightLevels,name:string,description:string){
   const label=document.createElement('label'),title=document.createElement('span');
   const slider=document.createElement('input'),amount=document.createElement('output');
   label.className='highlight-strength';title.textContent=name;
   slider.type='range';slider.min='0';slider.max='100';slider.step='1';slider.dataset.highlight=key;
   slider.setAttribute('aria-label',name);slider.setAttribute('aria-description',description);
   slider.oninput=()=>change(key,Number(slider.value)/100);
   label.title=description;label.append(title,amount,slider);group.append(label);
   return (value:number)=>{
     const percent=Math.round(value*100);
     slider.value=String(percent);amount.value=percent+'%';slider.setAttribute('aria-valuetext',amount.value);
   };
 }
 const dark=row('dark','暗处压暗程度','0% 保持原亮度，100% 最暗');
 const bright=row('bright','亮处亮度','0% 与暗处同亮，100% 保持原亮度');
 const hint=document.createElement('small');hint.textContent='亮处 0% 与暗处同亮，100% 为原亮度。';group.append(hint);
 const sync=(values:HighlightLevels)=>{dark(values.dark);bright(values.bright);};
 sync(levels);
 return {group,sync};
}
