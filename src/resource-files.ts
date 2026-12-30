import {inflateSync} from 'fflate';

/**
 * [块] 按需解压的资源文件表
 * 负责: 记住每个资源文件在压缩包里的位置，读到哪个才解压哪个；大型整合包不必一次解开全部材质和模型
 * 接入: `readZip` 读出压缩包目录并只复制要保留的压缩数据；`ResourceFiles` 当 Map 用（get/has/set/keys）
 * 别用于: 需要遍历全部内容的场合（values、entries 会逐个解压，只在测试或小资源里用）
 * 依据: ZIP 文件格式（APPNOTE 4.3，含 ZIP64），ATM10 导出包 27.8 万个条目
 * 关键词: 解压 压缩包 内存 资源 jar zip
 */
export interface ZipEntry {name:string;size:number;method:number;data:Uint8Array}

const u16=(b:Uint8Array,i:number)=>b[i]|b[i+1]<<8;
const u32=(b:Uint8Array,i:number)=>(b[i]|b[i+1]<<8|b[i+2]<<16)+b[i+3]*0x1000000;
const u64=(b:Uint8Array,i:number)=>u32(b,i)+u32(b,i+4)*0x100000000;
const utf8=new TextDecoder();

/**
 * Lists a ZIP from its central directory and copies the compressed bytes of the kept entries into one
 * new buffer, so the original file can be released. Throws on anything it does not understand; callers
 * fall back to a full unzip.
 */
export function readZip(bytes:Uint8Array,keep:(name:string,size:number)=>boolean):ZipEntry[]{
  let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(bytes,i)===0x06054b50){end=i;break;}
  if(end<0)throw new Error('no end of central directory');
  let count=u16(bytes,end+10),offset=u32(bytes,end+16);
  if(count===0xffff||offset===0xffffffff){
    const locator=end-20;
    if(locator<0||u32(bytes,locator)!==0x07064b50)throw new Error('missing zip64 locator');
    const z=u64(bytes,locator+8);
    if(u32(bytes,z)!==0x06064b50)throw new Error('bad zip64 record');
    count=u64(bytes,z+32);offset=u64(bytes,z+48);
  }
  const picked:{name:string;size:number;method:number;start:number;length:number}[]=[];
  let at=offset,total=0;
  for(let n=0;n<count;n++){
    if(u32(bytes,at)!==0x02014b50)throw new Error('bad central header');
    const method=u16(bytes,at+10),nameLength=u16(bytes,at+28),extraLength=u16(bytes,at+30),commentLength=u16(bytes,at+32);
    let compressed=u32(bytes,at+20),size=u32(bytes,at+24),local=u32(bytes,at+42);
    const name=utf8.decode(bytes.subarray(at+46,at+46+nameLength));
    if(size===0xffffffff||compressed===0xffffffff||local===0xffffffff){
      for(let e=at+46+nameLength;e<at+46+nameLength+extraLength;e+=4+u16(bytes,e+2)){
        if(u16(bytes,e)!==1)continue;
        let f=e+4;
        if(size===0xffffffff){size=u64(bytes,f);f+=8;}
        if(compressed===0xffffffff){compressed=u64(bytes,f);f+=8;}
        if(local===0xffffffff)local=u64(bytes,f);
      }
    }
    at+=46+nameLength+extraLength+commentLength;
    if(name.endsWith('/')||!keep(name,size))continue;
    if(method!==0&&method!==8)throw new Error('unsupported compression '+method);
    if(u32(bytes,local)!==0x04034b50)throw new Error('bad local header');
    const start=local+30+u16(bytes,local+26)+u16(bytes,local+28);
    if(start+compressed>bytes.length)throw new Error('entry past end of file');
    picked.push({name,size,method,start,length:compressed});total+=compressed;
  }
  const packed=new Uint8Array(total);let cursor=0;
  return picked.map(p=>{
    packed.set(bytes.subarray(p.start,p.start+p.length),cursor);
    const data=packed.subarray(cursor,cursor+p.length);cursor+=p.length;
    return {name:p.name,size:p.size,method:p.method,data};
  });
}

export function inflateEntry(e:ZipEntry){
  return e.method===0?e.data.slice():inflateSync(e.data,{out:new Uint8Array(e.size)});
}

/** The part of a Map that resource readers need: list paths, read one. */
export interface ReadableFiles {keys():Iterable<string>;get(path:string):Uint8Array|undefined}
type Stored=Uint8Array|ZipEntry;
const isEntry=(v:Stored):v is ZipEntry=>!(v instanceof Uint8Array);

/** Map of resource paths whose values may still be compressed; reading one inflates it, recent reads are kept. */
export class ResourceFiles implements ReadableFiles{
  private stored=new Map<string,Stored>();
  private recent=new Map<string,Uint8Array>();
  private recentBytes=0;
  private readonly cacheLimit:number;
  constructor(cacheLimit=32*1024*1024){this.cacheLimit=cacheLimit;}
  get size(){return this.stored.size;}
  has(path:string){return this.stored.has(path);}
  get(path:string):Uint8Array|undefined{
    const value=this.stored.get(path);
    if(value===undefined||!isEntry(value))return value;
    const hit=this.recent.get(path);
    if(hit){this.recent.delete(path);this.recent.set(path,hit);return hit;}
    const bytes=inflateEntry(value);
    if(bytes.byteLength<=this.cacheLimit/4){
      this.recent.set(path,bytes);this.recentBytes+=bytes.byteLength;
      for(const [old,b] of this.recent){if(this.recentBytes<=this.cacheLimit)break;this.recent.delete(old);this.recentBytes-=b.byteLength;}
    }
    return bytes;
  }
  set(path:string,value:Stored){this.forget(path);this.stored.set(path,value);return this;}
  delete(path:string){this.forget(path);return this.stored.delete(path);}
  clear(){this.stored.clear();this.recent.clear();this.recentBytes=0;}
  keys(){return this.stored.keys();}
  *values(){for(const path of this.stored.keys())yield this.get(path)!;}
  *entries():Generator<[string,Uint8Array]>{for(const path of this.stored.keys())yield [path,this.get(path)!];}
  [Symbol.iterator](){return this.entries();}
  /** Compressed bytes held, for measurements. */
  heldBytes(){let n=0;for(const v of this.stored.values())n+=isEntry(v)?v.data.byteLength:v.byteLength;return n;}
  private forget(path:string){const b=this.recent.get(path);if(b){this.recent.delete(path);this.recentBytes-=b.byteLength;}}
}
