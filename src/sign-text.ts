import {PlaneGeometry,Matrix4,Vector3} from 'three';
import {plain} from './nbt.ts';
import type {Block,State} from './blueprint.ts';
import type {Surface} from './model-parts.ts';
export interface TextRun {text:string;color?:string;bold?:boolean;italic?:boolean}
export interface SignText {lines:TextRun[][];color:string;glowing:boolean}
const colors:Record<string,string>={black:'#1d1d21',red:'#b02e26',green:'#5e7c16',brown:'#835432',blue:'#3c44aa',purple:'#8932b8',cyan:'#169c9c',light_gray:'#9d9d97',gray:'#474f52',pink:'#f38baa',lime:'#80c71f',yellow:'#fed83d',light_blue:'#3ab3da',magenta:'#c74ebd',orange:'#f9801d',white:'#f9fffe',dark_red:'#aa0000',gold:'#ffaa00',dark_green:'#00aa00',dark_blue:'#0000aa',dark_aqua:'#00aaaa',dark_purple:'#aa00aa'};
export function textRuns(input:unknown,inherited:Omit<TextRun,'text'>={},depth=0):TextRun[]{
 if(depth>16)return [];
 if(typeof input==='string'){
  if(depth===0){try{return textRuns(JSON.parse(input),inherited,depth+1)}catch{/* plain text */}}
  return [{...inherited,text:input.slice(0,2048).replace(/§[0-9a-fk-or]/gi,'')}];
 }
 if(Array.isArray(input))return input.slice(0,64).flatMap(v=>textRuns(v,inherited,depth+1));
 if(!input||typeof input!=='object')return [];
 const v=input as Record<string,any>,style={color:typeof v.color==='string'?(colors[v.color]??(/^#[\da-f]{6}$/i.test(v.color)?v.color:inherited.color)):inherited.color,bold:v.bold??inherited.bold,italic:v.italic??inherited.italic};
 return [...textRuns(v.text??v.translate??'',style,depth+1),...textRuns(v.extra??[],style,depth+1)];
}
export function signFaces(s:State,b?:Block):{text:SignText;matrix:Matrix4}[]{
 if(!/^minecraft:.*_sign$/.test(s.name))return [];
 const n=plain(b?.nbt)??{},wall=s.name.includes('_wall_'),hanging=s.name.endsWith('_hanging_sign');
 const yaw=wall?({south:0,west:90,north:180,east:270}[s.properties.facing]??0):Number(s.properties.rotation??0)*22.5;
 const frame=new Matrix4().makeTranslation(.5,0,.5).multiply(new Matrix4().makeRotationY(-yaw*Math.PI/180)).multiply(new Matrix4().makeTranslation(-.5,0,-.5));
 const out:{text:SignText;matrix:Matrix4}[]=[];
 for(const back of [false,true]){
  const data=n[back?'back_text':'front_text']??(back?{}:{messages:[n.Text1,n.Text2,n.Text3,n.Text4],color:n.Color,has_glowing_text:n.GlowingText});
  const lines=Array.from({length:4},(_,i)=>textRuns(data.messages?.[i]??''));if(!lines.some(l=>l.some(r=>r.text)))continue;
  const text={lines,color:colors[data.color]??colors.black,glowing:!!data.has_glowing_text};
  const matrix=frame.clone().multiply(new Matrix4().makeTranslation(.5,(hanging?5:wall?8.333333333:13.333333333)/16,.5-(wall&&!hanging?7/16:0)+(back?-1:1)*((hanging?1/16:1/24)+.002))).multiply(new Matrix4().makeRotationY(back?Math.PI:0));
  if(hanging)matrix.scale(new Vector3(.80,.80,1));
  out.push({text,matrix});
 }
 return out;
}
export function signTextSurfaces(s:State,b?:Block):Surface[]{
 return signFaces(s,b).map(({text,matrix})=>({geometry:new PlaneGeometry(.94,.47).applyMatrix4(matrix),texture:'__sign_text__'+JSON.stringify(text),label:text,unlit:true}));
}
export function signCanvas(text:SignText){
 const canvas=document.createElement('canvas');canvas.width=512;canvas.height=256;const ctx=canvas.getContext('2d')!;
 ctx.textBaseline='middle';
 text.lines.forEach((runs,line)=>{
  const font=(r:TextRun)=>`${r.italic?'italic ':''}${r.bold?'bold ':''}36px "Microsoft YaHei", "Noto Sans CJK SC", monospace`;
  const widths=runs.map(r=>{ctx.font=font(r);return ctx.measureText(r.text).width}),total=widths.reduce((a,b)=>a+b,0),scale=Math.min(1,492/Math.max(total,1));
  ctx.save();ctx.translate((512-total*scale)/2,32+line*64);ctx.scale(scale,1);
  let x=0;for(let i=0;i<runs.length;i++){const r=runs[i];ctx.font=font(r);ctx.fillStyle=r.color??text.color;if(text.glowing){ctx.strokeStyle=text.color==='#1d1d21'?'#f0ebcc':'#151515';ctx.lineWidth=3;ctx.strokeText(r.text,x,0);}ctx.fillText(r.text,x,0);x+=widths[i];}ctx.restore();
 });return canvas;
}
