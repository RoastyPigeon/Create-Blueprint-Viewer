import {isAir,type Blueprint,type Block,type State} from './blueprint.ts';

export type IssueKind='version'|'missing'|'saved'|'unsupported'|'info';
export interface DisplayIssue {kind:IssueKind;state:number;notes:string[];blocks:Block[]}
export const ISSUE_LABELS:Record<IssueKind,string>={version:'版本不匹配',missing:'资源缺失或读取失败',saved:'蓝图记录不完整或不一致',unsupported:'外观暂未完整支持',info:'显示说明'};
// The renderer keeps explanatory notes alongside failures. Never count normal
// static-pose/connection explanations as missing resources.
export function issueKind(note:string):IssueKind {
 if(/版本不匹配/.test(note))return 'version';
 if(/记录(?:缺失|不一致)|缺少[^。；]*记录|没有保存主方块/.test(note))return 'saved';
 if(/缺少|缺失|读取失败|纹理引用循环|模型父级循环/.test(note))return 'missing';
 if(/模型不可用|无匹配模型|没有匹配|暂不支持|尚未支持|未支持的|尚未显示|仍未显示|未实现|无法显示|显示失败|尚未完整适配/.test(note))return 'unsupported';
 return 'info';
}
export function collectDisplayIssues(bp:Blueprint,notes:Map<number,string[]>,versionIssue:(s:State)=>string|undefined):DisplayIssue[]{
 const byState=new Map<number,Block[]>();for(const b of bp.blocks){if(isAir(bp.palette[b.state]))continue;const list=byState.get(b.state)??[];list.push(b);byState.set(b.state,list);}
 const result:DisplayIssue[]=[];
 for(const [state,blocks]of byState){const version=versionIssue(bp.palette[state]);const groups=new Map<IssueKind,string[]>(),missing=notes.get(state)?.some(n=>issueKind(n)==='missing');
  for(const note of new Set([...(notes.get(state)??[]),...(version?[version]:[])])){
   // Missing blockstates are expected with a confirmed version mismatch.
   const kind=version&&issueKind(note)!=='info'?'version':missing&&note.startsWith('模型不可用')?'missing':issueKind(note);const group=groups.get(kind)??[];group.push(note);groups.set(kind,group);
  }
  for(const [kind,lines]of groups)result.push({kind,state,notes:lines,blocks});
 }
 // Identical explanations across facing/axis variants should be one useful row.
 const merged=new Map<string,DisplayIssue>();for(const item of result){const key=JSON.stringify([bp.palette[item.state].name,item.kind,[...item.notes].sort()]),existing=merged.get(key);if(existing)existing.blocks.push(...item.blocks);else merged.set(key,{...item,blocks:[...item.blocks]});}return [...merged.values()];
}
export function showDisplayDiagnostics(host:HTMLElement,bp:Blueprint,notes:Map<number,string[]>,name:(s:State)=>string,version:(s:State)=>string|undefined,globalNotes:string[],locate:(b:Block)=>void){
 host.replaceChildren();const issues=collectDisplayIssues(bp,notes,version),affected=new Set(issues.filter(i=>i.kind!=='info').flatMap(i=>i.blocks));
 const caption=document.createElement('p');caption.textContent=affected.size?`${affected.size} 个方块涉及资源、蓝图记录或外观限制。同类说明合并，可逐个定位；限制不代表整个方块都无法显示。`:'未发现已识别的方块显示问题。';host.append(caption);
 for(const kind of ['version','missing','saved','unsupported','info'] as const){const entries=issues.filter(i=>i.kind===kind),globals=globalNotes.filter(n=>issueKind(n)===kind);if(!entries.length&&!globals.length)continue;
  const group=document.createElement('details');group.className='diagnostic-group '+kind;group.open=kind!=='info';const title=document.createElement('summary');title.textContent=ISSUE_LABELS[kind]+` · ${new Set(entries.flatMap(i=>i.blocks)).size} 方块`+(globals.length?` · ${globals.length} 条整体提示`:'');group.append(title);
  for(const line of globals){const p=document.createElement('p');p.textContent=line;group.append(p);}
  for(const entry of entries){const item=document.createElement('details'),summary=document.createElement('summary');summary.textContent=`${name(bp.palette[entry.state])} · ${entry.blocks.length} 个`;item.append(summary);const text=document.createElement('p');text.textContent=entry.notes.join('\n');item.append(text);
   let index=0;const button=document.createElement('button');button.className='wide diagnostic-locate';const label=()=>button.textContent=`定位 ${index+1}/${entry.blocks.length} · ${entry.blocks[index].pos.join(' / ')}`;label();button.onclick=()=>{locate(entry.blocks[index]);index=(index+1)%entry.blocks.length;label();};item.append(button);group.append(item);
  }host.append(group);
 }
}
