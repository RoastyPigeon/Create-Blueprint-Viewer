import type {State} from './blueprint.ts';
import type {Box} from './collision-boxes.ts';
import {sides} from './neighborhood.ts';
import table from './solid-sides.json' with {type:'json'};

// BlockHelper.hasBlockSolidSide for every block state, exported from the running game (Minecraft 1.21.1, Create 6.0.10,
// Create: Connected 1.3.3): not leaves, and the collision shape fills the side. Bits: down up north south west east.
const masks=new Map<string,number>();
for(const n of table.full)masks.set(n,63);
for(const n of table.none)masks.set(n,0);
for(const [n,m] of Object.entries(table.sides))masks.set(n,m as number);
const varying=new Map<string,[string[],number,Record<string,number>]>();
for(const [props,usual,others,names] of table.shapes as unknown as [string,number,Record<string,number>,string[]][])
  for(const n of names)varying.set(n,[props.split(','),usual,others]);

// [块] 实心侧面
// 负责: 判断方块某一面是否实心
// 接入: `solidSide`；新方块由导出数据补，不手写名单
// 依赖: 方向表
// 关键词: 实心 弹出 掉落
/** Does the block fill this side? undefined: neither exported nor readable from its model. */
export function solidSide(s:State,face:string,boxes?:(s:State)=>readonly Box[]|undefined):boolean|undefined{
  const i=sides.indexOf(face),v=varying.get(s.name);
  const mask=v?v[2][v[0].map(p=>s.properties[p]).join(',')]??v[1]:masks.get(s.name);
  if(mask!==undefined)return (mask&(1<<i))!==0;
  // Add-on blocks: the side of the model, when its boxes are known.
  if(/leaves/.test(s.name))return false;
  const list=boxes?.(s);if(!list)return;
  const axis=[1,1,2,2,0,0][i],end=i%2,[a,b]=[0,1,2].filter(n=>n!==axis);
  const touching=list.filter(x=>end?x[axis+3]>=1:x[axis]<=0);
  // The side is full when every cell between the box edges is covered.
  const cuts=(n:number)=>[...new Set([0,1,...touching.flatMap(x=>[x[n],x[n+3]])])].filter(x=>x>=0&&x<=1).sort((p,q)=>p-q);
  const us=cuts(a),vs=cuts(b);
  for(let p=0;p+1<us.length;p++)for(let q=0;q+1<vs.length;q++){
    const u=(us[p]+us[p+1])/2,w=(vs[q]+vs[q+1])/2;
    if(!touching.some(x=>x[a]<u&&u<x[a+3]&&x[b]<w&&w<x[b+3]))return false;
  }
  return true;
}
