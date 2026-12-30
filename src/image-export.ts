export interface ImageSnapshot {name:string;capture:(marks:boolean)=>HTMLCanvasElement;description:string;selection?:string}
export function selectionSummary(node:HTMLElement){
 if(node.hidden)return '';const clone=node.cloneNode(true) as HTMLElement;
 clone.querySelectorAll('button,select,details').forEach(n=>n.remove());
 clone.querySelectorAll('dt').forEach(n=>n.append('：'));
 clone.querySelectorAll('p,dd,li,.filter-item,.clipboard-entry,.sign-line,small,.config-title').forEach(n=>n.append('\n'));
 return clone.textContent?.replace(/[ \t]+/g,' ').replace(/\n\s*\n/g,'\n').trim()??'';
}
export function imageFilename(name:string){return (name.replace(/\.nbt$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim().slice(0,120)||'蓝图')+'-预览.png';}
function wrapped(ctx:CanvasRenderingContext2D,text:string,width:number){const lines:string[]=[];for(const paragraph of text.split('\n')){let line='';for(const char of paragraph){if(line&&ctx.measureText(line+char).width>width){lines.push(line);line='';}line+=char;}lines.push(line);}return lines;}
export function composeImage(source:HTMLCanvasElement,caption:string,selection?:string){
 const out=document.createElement('canvas'),scale=Math.max(1,Math.min(2,source.width/900)),panel=selection?Math.round(300*scale):0;
 out.width=source.width+panel;const context=out.getContext('2d');if(!context)throw new Error('浏览器无法生成图片');context.font=`${12*scale}px "Microsoft YaHei", sans-serif`;const captionLines=caption?wrapped(context,caption,out.width-32*scale):[];
 out.height=Math.max(source.height,selection?Math.round(240*scale):0)+(captionLines.length?Math.ceil((captionLines.length*19+24)*scale):0);
 context.fillStyle='#151d25';context.fillRect(0,0,out.width,out.height);context.drawImage(source,0,0);
 if(selection){context.fillStyle='#1c2b36';context.fillRect(source.width,0,panel,out.height);context.font=`${13*scale}px "Microsoft YaHei", sans-serif`;context.fillStyle='#e8dec8';const lines=wrapped(context,selection,panel-28*scale),max=Math.max(1,Math.floor((Math.max(source.height,240*scale)-36*scale)/(21*scale)));if(lines.length>max)lines.splice(max-1,Infinity,'…更多内容请在查看器中阅读');lines.forEach((line,i)=>context.fillText(line,source.width+14*scale,(25+i*21)*scale));}
 context.font=`${12*scale}px "Microsoft YaHei", sans-serif`;context.fillStyle='#b6c8d6';captionLines.forEach((line,i)=>context.fillText(line,16*scale,Math.max(source.height,selection?240*scale:0)+(20+i*19)*scale));return out;
}
export function installImageExport(button:HTMLButtonElement,snapshot:()=>ImageSnapshot|undefined,message:(text:string)=>void){
 const dialog=document.createElement('dialog');dialog.className='image-export';dialog.setAttribute('aria-label','导出当前视角图片');dialog.innerHTML='<form method="dialog"><div class="export-heading"><h3>导出当前视角图片</h3><button aria-label="关闭图片导出">×</button></div></form><p class="hint">保存为 PNG，保留当前视角、剖切与隐藏效果。仅在本机生成。</p><label><input type="checkbox" data-option="info" checked> 附带选中方块的信息摘要</label><label><input type="checkbox" data-option="caption" checked> 附带蓝图名、坐标及剖切说明</label><label><input type="checkbox" data-option="marks" checked> 保留选择高亮、强力胶和辅助连接标记</label><p class="export-status" role="status"></p><img alt="导出图片预览"><button class="primary export-save" type="button">保存 PNG</button>';
 (document.getElementById('app')??document.body).append(dialog);const preview=dialog.querySelector('img')!,status=dialog.querySelector('.export-status')!,save=dialog.querySelector<HTMLButtonElement>('.export-save')!,info=dialog.querySelector<HTMLInputElement>('[data-option="info"]')!;let state:ImageSnapshot|undefined,url:string|undefined,generation=0;
 const checked=(key:string)=>dialog.querySelector<HTMLInputElement>(`[data-option="${key}"]`)!.checked;
 const release=()=>{if(url)URL.revokeObjectURL(url);url=undefined;preview.removeAttribute('src');};
 async function generate(){if(!state)return;const ticket=++generation;save.disabled=true;status.textContent='正在生成图片…';try{
   const canvas=composeImage(state.capture(checked('marks')),checked('caption')?state.description:'',checked('info')?state.selection:undefined);
   const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('图片生成失败')),'image/png'));
   if(ticket!==generation||!dialog.open)return;release();url=URL.createObjectURL(blob);preview.src=url;status.textContent=`${canvas.width} × ${canvas.height} · PNG`;save.disabled=false;
  }catch(error){if(ticket===generation){release();status.textContent=`无法导出：${error instanceof Error?error.message:'请重试'}`;}}
 }
 button.onclick=()=>{state=snapshot();if(!state){message('请先打开蓝图，再导出图片。');return;}info.disabled=!state.selection;dialog.showModal();void generate();};
 dialog.querySelectorAll('input').forEach(input=>input.addEventListener('change',()=>void generate()));
 save.onclick=()=>{if(!url||!state)return;const link=document.createElement('a');link.href=url;link.download=imageFilename(state.name);link.click();message('已生成 PNG；请查看浏览器下载记录。');};
 dialog.addEventListener('close',()=>{generation++;release();state=undefined;});return ()=>{generation++;release();dialog.remove();};
}
