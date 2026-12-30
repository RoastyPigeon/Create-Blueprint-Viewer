import type {Block} from './blueprint.ts';
import {plain,type Tag} from './nbt.ts';
/**
 * [块] 保存的坐标
 * 负责: 读方块数据里的坐标，认整数数组、列表和 {X,Y,Z} 三种写法
 * 接入: `savedPosition`；方块自己记的世界坐标用 `knownPosition`
 * 别用于: 动态结构里压成一个长整数的坐标（actor-visits 自己解）
 * 关键词: 坐标 控制器 Controller LastKnownPos
 */
export function savedPosition(v:any):Block['pos']|undefined{
  const p=Array.isArray(v)||ArrayBuffer.isView(v)?Array.from(v as ArrayLike<number>):v&&[v.X,v.Y,v.Z];
  return p?.length===3&&p.every(Number.isInteger)?p:undefined;
}
/** Where the block stood in the world it was saved from. */
export function knownPosition(n:any):Block['pos']|undefined{
  return savedPosition(n.LastKnownPos)??([n.x,n.y,n.z].every(Number.isInteger)?[n.x,n.y,n.z]:undefined);
}
/** The head of the belt a segment belongs to, as a key. */
export function beltController(b:Block):string|undefined{
  const tags=b.nbt?.value as Record<string,Tag>|undefined;
  return savedPosition(plain(tags?.Controller))?.join(',');
}
