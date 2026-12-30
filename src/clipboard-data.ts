import type {Block,State} from './blueprint.ts';import {plain} from './nbt.ts';
export interface ClipboardLine{checked:boolean;text:unknown;icon?:{id:string;raw:Record<string,any>};amount?:number}
export interface SavedClipboard{pages:ClipboardLine[][];savedPage:number;note?:string;copiedValues:boolean}
const record=(v:any):Record<string,any>=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
function legacyText(v:unknown){if(typeof v==='string')try{const parsed=JSON.parse(v);if(parsed!==null&&(typeof parsed==='object'||typeof parsed==='string'))return parsed;}catch{/* Keep malformed legacy text readable. */}return v;}
export function readClipboard(s:State,b:Block):SavedClipboard|undefined{
 if(s.name!=='create:clipboard')return;
 const n=record(plain(b.nbt)),modern=n.components?.['create:clipboard_content']??n.Item?.components?.['create:clipboard_content'],legacy=record(n.Item?.tag),data=modern===undefined?legacy:record(modern),rawPages=modern===undefined?data.Pages:data.pages;
 const out:SavedClipboard={pages:[],savedPage:0,copiedValues:!!(data.copied_values??data.CopiedValues)};
 if(rawPages===undefined){if(s.properties.written==='true')out.note='蓝图未记录可读取的剪贴板内容；可在详情查看原始数据。';return out;}
 if(!Array.isArray(rawPages)){out.note='剪贴板页格式未识别，见原始数据。';return out;}
 if(rawPages.length>128)out.note='先显示前 128 页，其余内容保留在原始数据中。';
 for(const page of rawPages.slice(0,128)){
  const entries=modern===undefined?record(page).Entries:page,lines:ClipboardLine[]=[];out.pages.push(lines);
  if(!Array.isArray(entries)){out.note='部分页的内容格式未识别，见原始数据。';continue;}
  if(entries.length>256)out.note='过长页面先显示前 256 项，其余内容保留在原始数据中。';
  for(const raw of entries.slice(0,256)){const entry=record(raw),icon=record(entry.icon??entry.Icon),amount=entry.item_amount??entry.ItemAmount;
   lines.push({checked:entry.checked===true||entry.checked===1||entry.Checked===true||entry.Checked===1,text:modern===undefined?legacyText(entry.Text??'（未记录文字）'):entry.text??'（未记录文字）',...(typeof icon.id==='string'&&icon.id!=='minecraft:air'&&(icon.count??icon.Count??1)>0?{icon:{id:icon.id,raw:icon}}:{}),...(typeof amount==='number'&&Number.isFinite(amount)&&amount>0?{amount}:{})});
  }
 }
 const saved=data.previously_opened_page??data.PreviouslyOpenedPage;out.savedPage=Number.isInteger(saved)?Math.max(0,Math.min(saved,out.pages.length-1)):0;return out;
}
