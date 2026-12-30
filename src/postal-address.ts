// Create PackageItem.matchAddress + Catnip Glob (verified against bundled Ponder).
// Keep each comparison directional: in particular a blank receiving filter only
// accepts blank addresses. Do not turn wildcard matches into connected components.
export function addressPattern(glob:string):string {
 let out='^',group=false,negative=false,fixed=true,i=0;
 const next=()=>glob[i]??'\0',regexMeta='.^$+{[]|()',globMeta='\\*?[{';
 while(i<glob.length){const c=glob[i++];
  if(c==='*'){out+='.*';if(!group)fixed=false;}
  else if(c==='?'){out+='.';if(!group)fixed=true;}
  else if(c===','){out+=group?'|':',';if(!group)fixed=true;}
  else if(c==='\\'){if(i===glob.length)throw Error('地址转义不完整');const n=glob[i++];out+=(regexMeta.includes(n)||globMeta.includes(n)?'\\':'')+n;if(!group)fixed=true;}
  else if(c==='['){
   if(next()===']'||next()==='!'&&glob[i+1]===']')throw Error('空字符范围');
   out+='[';if(next()==='^'){out+='\\^';i++;}else{if(next()==='!'){out+='^';i++;}if(next()==='-'){out+='-';i++;}}
   let range=false,last='',end='';
   while(i<glob.length){end=glob[i++];if(end===']')break;
    if(end==='\\'){if(i===glob.length)throw Error('地址转义不完整');const n=glob[i++];out+=(']-\\'.includes(n)?'\\':'')+n;continue;}
    // Java character-class intersection is not a portable JS regexp feature.
    if(end==='['||end==='&'&&next()==='&')throw Error('暂不支持嵌套字符集合');
    out+=end;if(end==='-'){if(!range)throw Error('无效字符范围');end=glob[i++]??'\0';if(end==='\0'||end===']')break;if(end<last)throw Error('无效字符范围');out+=end;range=false;}else{range=true;last=end;}
   }
   if(end!==']')throw Error('字符范围未闭合');out+=']';if(!group)fixed=true;
  }else if(c==='{'){if(group)throw Error('地址组不能嵌套');negative=next()==='!';out+=negative?(fixed?'(?!':'(?<!'):'(?:';if(negative)i++;group=true;}
  else if(c==='}'&&group){out+=')';if(negative&&fixed){out+='.*';fixed=false;}group=false;}
  else {out+=(regexMeta.includes(c)||']}\0'.includes(c)?'\\':'')+c;if(!group)fixed=true;}
 }
 if(group)throw Error('地址组未闭合');return out+'$';
}
const blank=(s:string)=>s.trim().length===0;
export function matchAddress(sent:string,filter:string):boolean{
 if(blank(filter))return blank(sent);
 if(filter==='*'||sent==='*'||filter===sent)return true;
 const matches=(pattern:string,text:string)=>{try{const result=new RegExp(addressPattern(pattern),'u').exec(text);return result?.[0]===text;}catch{return false;}};
 return matches(sent,filter)||matches(filter,sent);
}
