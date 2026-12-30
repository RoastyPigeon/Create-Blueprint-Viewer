import type {Block,Blueprint,State} from './blueprint.ts';

// [块] 粉碎轮间隙
// 负责: 认出看不见的粉碎轮控制器，换成两边的轮子
// 接入: `isCrusherGap`、`wheelsBeside`
// 关键词: 粉碎轮 控制器 点选
/** The invisible block between two crushing wheels. In game it cannot be pointed at: the wheels stand for it. */
export const isCrusherGap=(s:State)=>s.name==='create:crushing_wheel_controller';
/** The wheels on both sides of a gap. */
export function wheelsBeside(bp:Blueprint,gap:Block,at:(pos:Block['pos'])=>Block|undefined):Block[]{
  for(const d of [[1,0,0],[0,1,0],[0,0,1]]){
    const pair=[-1,1].map(k=>at(gap.pos.map((v,i)=>v+k*d[i]) as Block['pos']));
    if(pair.every(b=>b&&bp.palette[b.state].name==='create:crushing_wheel'))return pair as Block[];
  }
  return [];
}
