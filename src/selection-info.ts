import type {Block,State} from './blueprint.ts';
import {beltCasing} from './belt-casing.ts';

export const propertyNames:Record<string,string>={face:'安装面',open:'开启',lit:'点亮',half:'半部',type:'类型',shape:'形状',extended:'伸出',inverted:'反转',locked:'锁定',pointing:'传递方向',rotation:'旋转',mode:'模式',facing:'朝向',axis:'轴向',vertical:'竖放',axis_along_first:'横轴位置',waterlogged:'含水',power:'红石强度',powered:'已激活',triggered:'已触发',north:'北侧',south:'南侧',east:'东侧',west:'西侧',casing:'包壳',part:'部位',slope:'坡度',state:'保存状态'};
const values:Record<string,string>={floor:'地面',wall:'墙面',ceiling:'天花板',top:'上半',bottom:'下半',upper:'上部',lower:'下部',left:'左',right:'右',single:'单个',north:'北',south:'南',east:'东',west:'西',up:'上',down:'下',true:'是',false:'否',x:'X',y:'Y',z:'Z',horizontal:'水平',vertical:'竖直',upward:'上坡',downward:'下坡',sideways:'侧放',start:'起点',middle:'中段',end:'终点',pulley:'带轮'};
export const propertyValue=(value:string)=>values[value]??value;
export function selectionFacts(state:State,block:Block):string[]{
  const p=state.properties,facts:string[]=[];
  if(p.facing)facts.push(`朝向：${propertyValue(p.facing)}`);
  if(state.name==='create:sequenced_gearshift')facts.push(`传动轴：${p.vertical==='true'?'Y（竖直）':propertyValue(p.axis??'未知')}`);
  else if(p.axis)facts.push(`轴向：${propertyValue(p.axis)}`);
  if(state.name==='create:belt'){
    const {casing,covered}=beltCasing(block);
    const label=({NONE:'未包壳',ANDESITE:'安山包壳',BRASS:'黄铜包壳'} as Record<string,string>)[casing];
    facts.push(label??(p.casing==='false'?'未包壳':'已包壳 · 材质未记录'));
    if(covered&&['ANDESITE','BRASS'].includes(casing))facts.push('有护盖');
    if(p.slope)facts.push(propertyValue(p.slope));
  }
  if(p.waterlogged==='true')facts.push('含水');
  if(p.power!==undefined)facts.push(`蓝图红石强度：${p.power}`);
  return facts;
}
