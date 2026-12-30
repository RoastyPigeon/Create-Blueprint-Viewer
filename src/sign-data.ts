import type {Block,State} from './blueprint.ts';
import {plain} from './nbt.ts';
import {localizedText} from './filter-attributes.ts';
import type {Resources} from './resources.ts';
export interface SignSide{label:string;lines:unknown[];recorded:boolean;glowing:boolean}
export interface SignData{sides:SignSide[]}
// 1.20/1.21 signs save JSON components. Plain numeric strings must not be lost.
function component(value:unknown):unknown{
 if(typeof value!=='string')return value;
 try{const parsed=JSON.parse(value);if(typeof parsed==='string')return {text:parsed};if(parsed&&typeof parsed==='object')return parsed;}catch{/* literal fallback */}
 return {text:value};
}
export function readSign(state:State,block:Block):SignData|undefined{
 if(!/^minecraft:.*_sign$/.test(state.name))return;
 const data=block.nbt?plain(block.nbt):{},legacy=['Text1','Text2','Text3','Text4'].some(k=>k in data);
 const front=data.front_text??(legacy?{messages:[data.Text1,data.Text2,data.Text3,data.Text4],has_glowing_text:data.GlowingText}:undefined);
 return {sides:[front,data.back_text].map((side,index)=>({label:index?'背面':'正面',recorded:Array.isArray(side?.messages),lines:Array.from({length:4},(_,i)=>component(side?.messages?.[i]??'')),glowing:side?.has_glowing_text===1||side?.has_glowing_text===true}))};
}
export function signLines(side:SignSide,res:Resources){return side.lines.map(line=>localizedText(line,res));}
