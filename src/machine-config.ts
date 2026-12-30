import {stockKind} from './containers.ts';
import {isFilteredPassage,isUnfilteredFunnel,isValveHandle} from './block-families.ts';
import {plain} from './nbt.ts';
import {packageAddress} from './logistics-data.ts';
import {sidedFilters,hasSideFilters} from './machine-filter-slots.ts';
import type {Block,Blueprint,State} from './blueprint.ts';
export interface SavedFilterItem{id:string;raw:Record<string,any>;nested?:SavedFilter}
export interface SavedFilter{kind:'empty'|'item'|'list'|'attributes'|'package'|'unknown';items:SavedFilterItem[];blacklist?:boolean;respectData?:boolean;note?:string;address?:string}
export interface MachineConfig{rows:{label:string;value:string}[];filter?:SavedFilter;sideFilters?:{label:string;filter:SavedFilter}[]}
const record=(v:any):Record<string,any>=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
const finite=(v:any):v is number=>typeof v==='number'&&Number.isFinite(v);
const bool=(v:any)=>v===true||v===1;
const number=(v:number)=>Number(v.toFixed(3)).toLocaleString('zh-CN',{maximumFractionDigits:3});
export const diodeNames=new Set(['create:pulse_repeater','create:pulse_extender','create:pulse_timer']);
export function diodeTicks(state:State,block?:Block){if(!diodeNames.has(state.name))return;const value=plain(block?.nbt)?.ScrollValue;return finite(value)&&Number.isInteger(value)&&value>=0?value:undefined;}
export function diodeText(ticks:number){return ticks<60?ticks+'t':ticks<1200?Math.floor(ticks/20)+'s':Math.floor(ticks/1200)+'m';}
export function duration(ticks:number){return number(ticks/20)+' 秒（'+number(ticks)+' tick）';}
export function readFilter(input:unknown,depth=0):SavedFilter{
 const raw=record(input),id=raw.id;
 if(!Object.keys(raw).length||id==='minecraft:air'||raw.Count===0||raw.count===0)return{kind:'empty',items:[]};
 if(typeof id!=='string')return{kind:'unknown',items:[],note:'过滤数据格式未识别，见原始数据'};
 const tag=record(raw.tag),components=record(raw.components);
 if(id==='create:package_filter')return{kind:'package',items:[{id,raw}],address:packageAddress(raw)};
 if(id==='create:attribute_filter')return{kind:'attributes',items:[{id,raw}],note:'标签 / 属性条件见原始数据'};
 if(id==='create:filter'){
  const entries=components['create:filter_items']??tag.Items?.Items??[],out:SavedFilter={kind:'list',items:[],blacklist:bool(components['create:filter_items_blacklist']??tag.Blacklist),respectData:bool(components['create:filter_items_respect_nbt']??tag.RespectNBT)};
  if(!Array.isArray(entries)){out.note='物品列表格式未识别，见原始数据';return out;}
  if(depth>=4){out.note='嵌套过滤条件见原始数据';return out;}
  for(const value of entries.slice(0,18)){const item=record(value.item??value);if(typeof item.id!=='string'||item.id==='minecraft:air'||item.Count===0||item.count===0)continue;out.items.push({id:item.id,raw:item,...(['create:filter','create:attribute_filter','create:package_filter'].includes(item.id)?{nested:readFilter(item,depth+1)}:{})});}
  return out;
 }
 return{kind:'item',items:[{id,raw}]};
}
function targetStock(s:State,b:Block,bp?:Blueprint){const dir=s.properties.target==='ceiling'?[0,1,0]:s.properties.target==='floor'?[0,-1,0]:({north:[0,0,-1],south:[0,0,1],west:[-1,0,0],east:[1,0,0]}[s.properties.facing]);if(!bp||!dir)return;const target=bp.blocks.find(t=>t.pos.every((v,i)=>v===b.pos[i]+dir[i]));return target&&stockKind(bp.palette[target.state],target);}
function amount(value:number,target:ReturnType<typeof stockKind>,stacks:boolean){if(target==='fluid')return number(value)+' mB';if(target==='items')return stacks?number(value/64)+' 组（'+number(value)+' 个）':number(value)+' 个';// ThresholdSwitchBlockEntity adds item counts and fluid mB together when a block has both, and labels the sum as items.
 if(target==='mixed')return number(value)+'（物品个数与流体 mB 相加）';return number(value)+'（保存值）';}
// ScrollOptionBehaviour saves the enum ordinal as ScrollValue (0 when never changed).
// ArmBlockEntity.SelectionMode and BrassTunnelBlockEntity.SelectionMode, same order in 6.0.8 and 6.0.10.
const ARM_MODES:[string,string][]=[['round_robin','轮询调度'],['forced_round_robin','强制轮询调度'],['prefer_first','第一目标优先']];
const TUNNEL_MODES:[string,string][]=[['split','分流'],['forced_split','强制分流'],['round_robin','轮询调度'],['forced_round_robin','强制轮询调度'],['prefer_nearest','最近优先'],['randomize','随机'],['synchronize','同步输入']];
function selectionMode(n:Record<string,any>,modes:[string,string][],prefix:string,lang?:(key:string)=>string|undefined){
 const index=Object.hasOwn(n,'ScrollValue')?n.ScrollValue:0;
 if(!finite(index)||!Number.isInteger(index)||!modes[index])return '未识别（保存值 '+String(index)+'）';
 const [id,fallback]=modes[index];return (lang?.(prefix+id)??fallback)+(Object.hasOwn(n,'ScrollValue')?'':'（默认）');
}
// Other value-box and screen settings, Create 6.0.8 / 6.0.10 (same enums and keys in both).
type Lang=((key:string)=>string|undefined)|undefined;
const option=(prefix:string,ids:[string,string][])=>({prefix,ids});
const MOVE=option('create.contraptions.movement_mode.',[['move_place','停止时总是将结构方块化'],['move_place_returned','停止时只在初始位置才将结构方块化'],['move_never_place','只有在动力方块摧毁后才将结构方块化']]);
const ROTATE=option('create.contraptions.movement_mode.',[['rotate_place','停止时总是将结构方块化'],['rotate_place_returned','停止时只在接近初始角度才将结构方块化'],['rotate_never_place','只有在旋转轴摧毁后才将结构方块化']]);
const DIRECTION=option('create.generic.',[['clockwise','顺时针方向'],['counter_clockwise','逆时针方向']]);
const SCROLL_OPTIONS:Record<string,{label:[string,string];modes:{prefix:string;ids:[string,string][]}}>={
 'create:mechanical_bearing':{label:['create.contraptions.movement_mode','运动模式'],modes:ROTATE},
 'create:mechanical_piston':{label:['create.contraptions.movement_mode','运动模式'],modes:MOVE},
 'create:sticky_mechanical_piston':{label:['create.contraptions.movement_mode','运动模式'],modes:MOVE},
 'create:rope_pulley':{label:['create.contraptions.movement_mode','运动模式'],modes:MOVE},
 'create:clockwork_bearing':{label:['create.contraptions.clockwork.clock_hands','沿时钟指针排列'],modes:option('create.contraptions.clockwork.',[['hour_first','时针优先'],['minute_first','分针优先'],['hour_first_24','24 小时制优先']])},
 'create:windmill_bearing':{label:['create.contraptions.windmill.rotation_direction','旋转方向'],modes:DIRECTION},
 'create:steam_engine':{label:['create.contraptions.windmill.rotation_direction','旋转方向'],modes:DIRECTION},
 'create:cart_assembler':{label:['create.contraptions.cart_movement_mode','矿车运动模式'],modes:option('create.contraptions.cart_movement_mode.',[['rotate','始终面朝前进方向'],['rotate_paused','矿车转向时机器停止工作'],['rotation_locked','旋转锁定']])},
 'create:mechanical_roller':{label:['create.contraptions.roller_mode','压路机模式'],modes:option('create.contraptions.roller_mode.',[['tunnel_pave','清理方块并铺路'],['straight_fill','竖直填充下方'],['wide_fill','坡度填充下方']])},
};
const SEQUENCE_STEP:Record<string,[string,string]>={TURN_ANGLE:['turn_angle','旋转'],TURN_DISTANCE:['turn_distance','驱动元件'],DELAY:['delay','延迟'],AWAIT:['await','等待'],END:['end','停止']};
const SEQUENCE_SPEED:Record<string,[string,string]>={FORWARD_FAST:['forward_fast','两倍速，正向'],FORWARD:['forward','一倍速，正向'],BACK:['back','一倍速，反向'],BACK_FAST:['back_fast','两倍速，反向']};
function stackName(raw:unknown,lang:Lang){
 const item=record(raw),id=item.id;
 if(typeof id!=='string'||id==='minecraft:air'||item.Count===0||item.count===0)return '空（不放物品）';
 const key=id.replace(':','.');return lang?.('item.'+key)??lang?.('block.'+key)??id;
}
function savedSettings(s:State,n:Record<string,any>,add:(label:string,value:string)=>void,lang:Lang){
 const t=(key:string,fallback:string)=>lang?.(key)??fallback;
 const scroll=finite(n.ScrollValue)?n.ScrollValue:undefined;
 const choice=SCROLL_OPTIONS[s.name];
 if(choice){const index=scroll??0,mode=Number.isInteger(index)?choice.modes.ids[index]:undefined;add(t(...choice.label),mode?t(choice.modes.prefix+mode[0],mode[1])+(scroll===undefined?'（默认）':''):'未识别（保存值 '+String(n.ScrollValue)+'）');}
 // ChassisBlockEntity.range: 1..maxChassisRange (default config 16), starts at 8.
 if(/^create:(secondary_)?linear_chassis$/.test(s.name)||s.name==='create:radial_chassis'){
  const radial=s.name==='create:radial_chassis';
  add(radial?t('create.contraptions.chassis.radius','粘附半径'):t('create.contraptions.chassis.range','粘附距离'),scroll===undefined?'8（默认）':number(scroll)+' 格');
 }
 if(s.name==='create:creative_motor')add(t('create.kinetics.creative_motor.rotation_speed','产生的RPM转速'),scroll===undefined?'16 RPM（默认）':number(scroll)+' RPM');
 // ValveHandleBlockEntity.angleInput: −180..180, starts at 45; the sign is the turning direction.
 if(isValveHandle(s.name)){const v=scroll??45;add(t('create.kinetics.valve_handle.rotated_angle','使用时旋转的角度'),Math.abs(v)+'°（'+(v<0?'⟳':'⟲')+'）'+(scroll===undefined?'（默认）':''));}
 if(s.name==='create:weighted_ejector')add(t('create.weighted_ejector.stack_size','弹射物品堆数量'),scroll===undefined||scroll===0?'不限（整组弹出）':number(scroll)+' 个');
 if(s.name==='create:deployer'){const mode=n.Mode==='USE'?['using','模式：使用']:n.Mode==='PUNCH'?['punching','模式：攻击']:undefined;add('工作模式',mode?t('create.tooltip.deployer.'+mode[0],mode[1]).replace(/^[^：:]*[：:]\s*/,''):'蓝图未保存（新放置的机械手为使用）');}
 if(s.name==='create:redstone_link'){
  add('模式',s.properties.receiver==='true'?'接收':'发送');
  if(Object.hasOwn(n,'FrequencyFirst')||Object.hasOwn(n,'FrequencyLast')){add(t('create.logistics.firstFrequency','频率 #1'),stackName(n.FrequencyFirst,lang));add(t('create.logistics.secondFrequency','频率 #2'),stackName(n.FrequencyLast,lang));}
 }
 if(s.name==='create:sequenced_gearshift'&&Array.isArray(n.Instructions)){
  n.Instructions.slice(0,5).forEach((raw:any,i:number)=>{
   const step=SEQUENCE_STEP[raw?.Type],speed=SEQUENCE_SPEED[raw?.Modifier],value=finite(raw?.Value)?raw.Value:undefined;
   if(!step){add('指令 '+(i+1),'未识别');return;}
   let text=t('create.gui.sequenced_gearshift.instruction.'+step[0],step[1]);
   if(raw.Type==='TURN_ANGLE'&&value!==undefined)text+=' '+value+'°';
   if(raw.Type==='TURN_DISTANCE'&&value!==undefined)text+=' '+value+' 格';
   if(raw.Type==='DELAY'&&value!==undefined)text+=' '+duration(value);
   if((raw.Type==='TURN_ANGLE'||raw.Type==='TURN_DISTANCE')&&speed)text+=' · '+t('create.gui.sequenced_gearshift.speed.'+speed[0],speed[1]);
   add('指令 '+(i+1),text);
  });
 }
 if(s.name==='create:elevator_contact'){
  if(typeof n.ShortName==='string')add(t('create.elevator_contact.floor_identifier','楼层名称'),n.ShortName||'（空）');
  if(typeof n.LongName==='string'&&n.LongName)add(t('create.elevator_contact.floor_description','楼层描述'),n.LongName);
 }
 if(s.name==='create:contraption_controls'&&Object.hasOwn(n,'Disabled'))add('筛选的装置',bool(n.Disabled)?'已停用':'工作中');
}
export function machineConfig(s:State,b:Block,bp?:Blueprint,slot?:string,lang?:(key:string)=>string|undefined):MachineConfig{
 const root=record(plain(b.nbt)),n=s.name==='create:factory_gauge'&&slot?record(root[slot]):root,rows:MachineConfig['rows']=[],out:MachineConfig={rows};const add=(label:string,value:string)=>rows.push({label,value});
 const distribution=lang?.('create.logistics.when_multiple_outputs_available')??'分配方法';
 if(s.name==='create:mechanical_arm')add(distribution,selectionMode(n,ARM_MODES,'create.mechanical_arm.selection_mode.',lang));
 if(s.name==='create:brass_tunnel')add(distribution,selectionMode(n,TUNNEL_MODES,'create.tunnel.selection_mode.',lang));
 savedSettings(s,n,add,lang);
 if(diodeNames.has(s.name)){const ticks=diodeTicks(s,b),label=s.name==='create:pulse_repeater'?'延时':s.name==='create:pulse_extender'?'延长时间':'脉冲间隔';add(label,ticks===undefined?'蓝图未记录':duration(ticks));if(s.properties.inverted!==undefined)add('输出模式',s.properties.inverted==='true'?'反向':'正常');}
 if(s.name==='minecraft:repeater'&&/^[1-4]$/.test(s.properties.delay??''))add('延时',duration(Number(s.properties.delay)*2));
 if(s.name==='create:rotation_speed_controller'&&finite(n.ScrollValue))add('目标转速',number(n.ScrollValue)+' RPM');
 if(s.name==='create:stockpile_switch'||s.name==='create:threshold_switch'){
  const target=targetStock(s,b,bp),invert=bool(n.Inverted),modern=finite(n.OnAboveAmount)||finite(n.OffBelowAmount);
  for(const [label,key]of (modern?[['上限','OnAboveAmount'],['下限','OffBelowAmount']]:[['上限','OnAbove'],['下限','OffBelow']]))if(finite(n[key]))add(label+(modern?'':'（旧版比例）'),(label==='上限'?'≥ ':'≤ ')+(modern?amount(n[key],target,bool(n.InStacks)):number(n[key]*100)+'%'));
  if(Object.hasOwn(n,'Inverted'))add('输出模式',invert?'反向 · 低存量开启':'正常 · 高存量开启');
  if(finite(n.CurrentAmount)&&n.CurrentAmount>=0)add('记录存量',amount(n.CurrentAmount,target,bool(n.InStacks)));
 }
 if(s.name==='create:factory_gauge'&&slot){if(finite(n.FilterAmount))add('目标数量',number(n.FilterAmount)+(bool(n.UpTo)?' 个':' 组'));if(typeof n.RecipeAddress==='string'&&n.RecipeAddress)add('收货地址',n.RecipeAddress);}
 const andesite=isUnfilteredFunnel(s.name);
 if(Object.hasOwn(n,'Filter')&&!andesite)out.filter=readFilter(n.Filter);
 if(hasSideFilters(s)||Array.isArray(n.Filters)){
  const names:Record<string,string>={north:'北',south:'南',east:'东',west:'西',up:'上',down:'下'};
  const sides=sidedFilters(n).filter(x=>names[x.side]);
  if(sides.length){
   delete out.filter;
   out.sideFilters=sides.map(x=>({label:names[x.side]+(s.name==='create:brass_tunnel'?'侧出口':'侧接口'),filter:readFilter(x.data.Filter)}));
  }
 }
 if(isFilteredPassage(s.name)&&finite(n.FilterAmount)){
  const mode=Object.hasOwn(n,'UpTo')?(bool(n.UpTo)?'最多 ':'恰好 '):'';
  add('保存的数量设置',n.FilterAmount===0?'不限数量':mode+number(n.FilterAmount)+' 个');
  if(s.name==='create:brass_funnel'&&s.properties.extracting==='false')add('数量生效条件','输出物品时使用');
 }
 return out;
}
