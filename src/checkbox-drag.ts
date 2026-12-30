// [块] 拖动勾选
// 负责: 在一列复选框上按住拖过就连续勾选或取消
// 接入: `dragCheckboxes`
// 关键词: 批量 勾选 显示隐藏
export function dragCheckboxes(list:HTMLElement,change:(indices:number[],on:boolean)=>void,disableButtons=false){
  let drag:{id:number;show:boolean;last:number;visited:Set<number>}|undefined;
  const items=Array.from(list.children) as HTMLLIElement[];
  function paint(index:number){
    if(!drag||index<0)return;
    for(let i=Math.min(drag.last,index);i<=Math.max(drag.last,index);i++){
      if(drag.visited.has(i))continue;
      drag.visited.add(i);
      items[i].querySelector('input')!.checked=drag.show;
      if(disableButtons)items[i].querySelector('button')!.disabled=!drag.show;
    }
    drag.last=index;
  }
  list.onpointerdown=e=>{
    if(drag||e.button!==0||!(e.target instanceof HTMLInputElement))return;
    const index=items.indexOf(e.target.closest('li')!);
    drag={id:e.pointerId,show:!e.target.checked,last:index,visited:new Set()};
    e.preventDefault();list.setPointerCapture(e.pointerId);paint(index);
  };
  list.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    const row=document.elementFromPoint(e.clientX,e.clientY)?.closest('li');
    if(row&&row.parentElement===list)paint(items.indexOf(row));
  };
  list.onlostpointercapture=list.onpointerup=list.onpointercancel=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const finished=drag;drag=undefined;
    change([...finished.visited],finished.show);
  };
}
