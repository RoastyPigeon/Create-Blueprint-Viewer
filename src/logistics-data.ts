import {defaultPackageId} from './package-tags.ts';
import {plain} from './nbt.ts';
import type {Block} from './blueprint.ts';
export interface CargoItem {id:string;raw:Record<string,any>;count:number}
export interface CargoPackage {item:CargoItem;address:string;items:CargoItem[];path:string;note?:string}
const list=(v:any):any[]=>Array.isArray(v)?v:[];
const item=(v:any,count=v?.count??v?.Count):CargoItem|undefined=>v&&typeof v.id==='string'&&v.id!=='minecraft:air'&&Number.isFinite(count)&&count>0?{id:v.id,raw:v,count}:undefined;
export function packageAddress(stack:any):string {const v=stack?.components?.['create:package_address']??stack?.tag?.Address;return typeof v==='string'?v:'';}
export function addressConditions(address:string){return address.trim()?['地址条件：'+address,'支持 *（任意长度）、?（单个字符）、[范围] 和 {多个候选}；反斜杠用于转义。','在「邮递地址」里查看通过过滤的包裹和路线。']:['空地址过滤器只匹配没有写地址的包裹。'];}
export function requestData(block:Block){
 const n=plain(block.nbt)??{},order=n.EncodedRequest,entries=order?.ordered_stacks?.entries??order?.OrderedStacks?.Entries??order?.entries??order?.Entries;
 const read=(values:any)=>list(values).flatMap(e=>{const v=item(e.item_stack??e.Item,e.count??e.Amount);return v?[v]:[];});
 return {items:read(entries),recorded:order!==undefined,recognized:entries===undefined?order===undefined:Array.isArray(entries),partial:n.AllowPartial===true||n.AllowPartial===1,
  crafts:list(order?.ordered_crafts??order?.OrderedCrafts).map(c=>({count:c.count??c.Count,items:read(c.pattern?.entries??c.Pattern?.Entries)}))};
}
// Inspect saved item stacks, including inventories and carried packages. Do not
// search for guessed runtime inventories or mutate any input tags.
export function savedPackages(block:Block,isPackageId=defaultPackageId){
 const result:CargoPackage[]=[];let visited=0,truncated=false;
 const walk=(v:any,path:string,depth:number)=>{if(!v||typeof v!=='object'||ArrayBuffer.isView(v))return;if(depth>32||++visited>20000){truncated=true;return;}
  const stack=item(v),data=v.components?.['create:package_contents']??v.tag?.Items?.Items;
  if(stack&&(isPackageId(stack.id)||v.components?.['create:package_contents']!==undefined)){
   const items=list(data).flatMap(e=>{const child=item(e.item??e);return child?[child]:[];});
   result.push({item:stack,address:packageAddress(v),items,path,note:data!==undefined&&!Array.isArray(data)?'内容格式未识别，请查看原始数据':undefined});
  }
  for(const [key,value]of Object.entries(v))walk(value,path?path+'.'+key:key,depth+1);
 };walk(plain(block.nbt),'',0);return {packages:result,truncated};
}
