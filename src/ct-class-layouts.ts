import type {AtlasLayout} from './resource-atlas-rules.ts';

const types:Record<string,AtlasLayout>={OMNIDIRECTIONAL:'omni',RECTANGLE:'rectangle',CROSS:'cross',HORIZONTAL:'horizontal',VERTICAL:'vertical',HORIZONTAL_KRYPPERS:'horizontal_kryppers'};
const ctType='com/simibubi/create/foundation/block/connected/AllCTTypes';
const entry='Lcom/simibubi/create/foundation/block/connected/CTSpriteShiftEntry;';
interface Constant {tag:number;a?:number;b?:number;text?:string}

/** Read literal Create registrations as data. Never load or invoke addon code.
 * Recognised: a one-string layout wrapper, or getCT(AllCTTypes.X, "path").
 * Each recognised expression must end by storing a CTSpriteShiftEntry field. */
export function literalSpriteLayouts(bytes:Uint8Array):Map<string,AtlasLayout>{
 const result=new Map<string,AtlasLayout>();
 try{
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(d.getUint32(0)!==0xcafebabe)return result;
  let p=8;
  const u1=()=>d.getUint8(p++),u2=()=>{const v=d.getUint16(p);p+=2;return v;},u4=()=>{const v=d.getUint32(p);p+=4;return v;};
  const count=u2(),cp:Constant[]=[];
  for(let i=1;i<count;i++){
   const tag=u1(),c:Constant={tag};cp[i]=c;
   switch(tag){
    case 1:{const n=u2();c.text=new TextDecoder().decode(bytes.subarray(p,p+n));p+=n;break;}
    case 3:case 4:p+=4;break;
    case 5:case 6:p+=8;i++;break;
    case 7:case 8:case 16:case 19:case 20:c.a=u2();break;
    case 9:case 10:case 11:case 12:case 17:case 18:c.a=u2();c.b=u2();break;
    case 15:p++;c.a=u2();break;
    default:return result;
   }
  }
  const str=(i:number|undefined)=>cp[i??0]?.text??'';
  const indirect=(i:number|undefined)=>str(cp[i??0]?.a);
  const member=(i:number)=>{const c=cp[i],nt=cp[c?.b??0];return {owner:indirect(c?.a),name:str(nt?.a),desc:str(nt?.b)};};
  u2();const self=indirect(u2());u2();const interfaces=u2();p+=2*interfaces;
  const methods=new Map<string,Uint8Array>();
  for(const isMethod of [false,true]){
   const n=u2();for(let i=0;i<n;i++){
    u2();const name=str(u2()),desc=str(u2()),attrs=u2();
    for(let k=0;k<attrs;k++){
     const kind=str(u2()),len=u4(),end=p+len;
     if(end>bytes.length)return result;
     if(isMethod&&kind==='Code'&&len>=8){const length=d.getUint32(p+4);if(length>len-8)return result;methods.set(name+desc,bytes.subarray(p+8,p+8+length));}
     p=end;
    }
   }
  }
  const ix=(b:Uint8Array,p:number)=>b[p]*256+b[p+1];
  const layout=(i:number)=>{const m=member(i);return m.owner===ctType?types[m.name]:undefined;};
  const wrappers=new Map<string,AtlasLayout>();
  for(const [key,b] of methods){
   if(b.length!==8||b[0]!==178||b[3]!==42||b[4]!==184||b[7]!==176)continue;
   const type=layout(ix(b,1)),callee=member(ix(b,5));
   if(type&&callee.desc.endsWith(entry))wrappers.set(key,type);
  }
  const b=methods.get('<clinit>()V');if(!b)return result;
  for(let i=0;i<b.length-6;i++){
   const wide:boolean=b[i]===19;if(!wide&&b[i]!==18)continue;
   const c=cp[wide?ix(b,i+1):b[i+1]],call=i+(wide?3:2);
   if(c?.tag!==8||b[call]!==184||b[call+3]!==179)continue;
   const path=indirect(wide?ix(b,i+1):b[i+1]),fn=member(ix(b,call+1)),field=member(ix(b,call+4));
   if(fn.owner!==self||!fn.desc.endsWith(entry)||field.owner!==self||field.desc!==entry||!/^([a-z0-9_.-]+:)?[a-z0-9_/.-]+$/.test(path))continue;
   const type=wrappers.get(fn.name+fn.desc)??(i>=3&&b[i-3]===178&&fn.desc.includes('CTType;Ljava/lang/String;)')?layout(ix(b,i-2)):undefined);
   if(type)result.set(path,type);
  }
 }catch{/* Nonstandard or truncated classes are not a source of rules. */}
 return result;
}

