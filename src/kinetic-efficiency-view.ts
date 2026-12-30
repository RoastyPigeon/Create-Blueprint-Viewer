// Efficiency view of 彩虹调试: working speed of each processing machine and carrying capacity of
// each logistics part, for routing and balancing. Machines on structures simulated as assembled are left out.
import {funnelIds,isFunnel,isItemBelt} from './block-families.ts';

import {type Blueprint,type Block,type State} from './blueprint.ts';

import {beltController} from './saved-position.ts';
import {directions} from './neighborhood.ts';
import {chuteLineRate} from './chute-throughput.ts';
import {plain} from './nbt.ts';
import {cycleTicks,fluidItemTicks,fanTypes,type InstanceRecipe} from './processing-efficiency.ts';
import type {RecipeEntry} from './recipe-reader.ts';

import {sawPhaseTicks} from './saw-efficiency.ts';


import {armInterval,beltInterval,ejectorRetract,beltEitherWay,tunnelInterval} from './machine-cadence.ts';
import type {FanSite} from './efficiency/fan-processing.ts';
import {FAN_PROCESS_LABEL,type FanProcess} from './fan-airflow.ts';

export type TimeUnit='tick'|'second'|'minute'|'hour';
export const timeUnits:Record<TimeUnit,{name:string;seconds:number}>={tick:{name:'t',seconds:1/20},second:{name:'秒',seconds:1},minute:{name:'分',seconds:60},hour:{name:'时',seconds:3600}};

export interface EfficiencySettings {
  /** RPM assumed for every part (default 256). */
  rpm:number;
  /** An explicit source choice. Unset follows the attached motor, otherwise uses the fixed estimate. */
  useNetwork?:boolean;
  /** Items a saw takes per pass: 1 normally, more only with batch processing switched on. */
  sawBatch:number;
  /** Base processing time of the saw's cutting recipes, in ticks. */
  sawDuration:number;
  /** Base processing time of milling and crushing recipes, in ticks (most common loaded value). */
  millDuration:number;crushDuration:number;
  /** Items fed to the crushing wheels at once (the whole stack is crushed together). */
  crushStack:number;
  /** Time unit of every label (rates are per tick, second, minute or hour). */
  unit:TimeUnit;
  version?:string;
  /** Recipes the player chose for single machines (the crushing controller for a pair of wheels). */
  picks?:ReadonlyMap<Block,RecipeEntry>;
}
export const defaultEfficiency:EfficiencySettings={rpm:256,sawBatch:1,sawDuration:50,millDuration:100,crushDuration:100,crushStack:1,unit:'second'};

/**
 * CrushingWheelControllerBlockEntity.tick: wheel speed |RPM| / 50 × 4; until the recipe is applied
 * (remaining time below 20) the stack advances by clamp(speed / log2(count), 0.25, 20) per tick,
 * after it by clamp(speed, 0.25, 20). Returns ticks to crush and to finish.
 */
export function crushPhases(rpm:number,duration:number,count:number):[number,number]{
  if(!Number.isFinite(rpm)||!rpm||!(count>0)||!Number.isFinite(duration))return [0,0];
  const speed=Math.fround(Math.abs(rpm)/50*4),f=Math.fround,log=f(Math.log(count))/f(Math.log(2));
  let rest=f(duration),ticks=0,applied=false,crush=0;
  while(ticks<100000){
    const p=Math.min(20,Math.max(.25,applied?speed:speed/log));
    rest=f(rest-p);ticks++;
    if(rest<20&&!applied){applied=true;crush=ticks;}
    if(applied&&rest<=0)break;
  }
  return [crush,ticks-crush];
}
/** Items assumed in one stack when a stack rate is turned into items. */
export const stackItems=64;

/** What a part of a work cycle is doing; each kind has one colour in the ring. */
export type PhaseKind='work'|'motion'|'transfer'|'wait';
export const phaseColors:Record<PhaseKind,string>={work:'#ffd36b',motion:'#7fb6ff',transfer:'#8fe3ff',wait:'#8a8494'};
export const phaseNames:Record<PhaseKind,string>={work:'加工',motion:'机构动作',transfer:'进出料',wait:'等待'};
export interface Phase {name:string;ticks:number;kind:PhaseKind}

export type RateKind='machine'|'logistics';
// Keep category swatches aligned with the 3D labels even when the page theme changes.
export const rateColors:Record<RateKind,string>={machine:'#ffd36b', logistics:'#8fe3ff'};

/**
 * How neighbouring labels of the same part combine: `sum` adds parallel machines into one total,
 * `chain` shows one label for a line (a whole belt, a chute column), `single` keeps its own label.
 */
export type RateLink='sum'|'chain'|'single';
export interface Rate {
  kind:RateKind;
  /** Throughput per second; absent when the label is a state such as 停转 or ?. */
  perSecond?:number;
  /** What is counted: 件, 次, 堆, 批, mB. */
  noun:string;
  /** Fixed text used instead of a rate. */
  text?:string;
  /** Short role shown before the rate when one block has two labels (排液 / 转运), or a mode. */
  role?:string;
  /** Short note after the rate (满则等). */
  suffix?:string;
  detail:string;
  link:RateLink;
  /** Parts sharing this key form one chain (all segments of a belt). */
  key?:string;
  /** Offset to the next part down a chute line. */
  down?:Block['pos'];
  /** One work cycle split into its actions, from the Create source. */
  phases?:Phase[];
  /** Something about the cycle the ring does not show (start-up and stop actions). */
  note?:string;
  /** Rate of this part at full speed (256 RPM); a logistics bar is filled by perSecond / full. */
  full?:number;
  /** Items per stack used to also give an item rate (belts). */
  perStack?:number;
  /** Mechanical crafter timings; a connected grid becomes one label in drawEfficiency. */
  crafter?:{hop:number;craft:number};
  /** A chute whose items a fan moves: 1 up, −1 down. */
  wind?:1|-1;
  /** Drawn as a bar even for a machine (the fan: its bar is the air current). */
  bar?:boolean;
  /** The recipe chosen for this machine: runs per second (when known) and a problem with it. */
  recipe?:{entry:RecipeEntry;runs?:number;warning?:string};
  /** One shared stack per candidate location, ranked by effective currents. */
  sites?:FanSite[];
  tiers?:{items:string;ticks:number}[];
  /** Air current of a fan at the assumed or network speed. */
  airflow?:{length:number;nominal:number;processes:string[];media:FanProcess[];
color?:string;assumedPush:boolean;blocked:boolean;estimated:boolean};
}

export function formatNumber(n:number){
  if(n>=10000)return (n/10000).toFixed(n>=100000?0:1).replace(/\.0$/,'')+' 万';
  if(n>=10)return String(Math.round(n));
  if(n>=1)return n.toFixed(1).replace(/\.0$/,'');
  return String(Number(n.toPrecision(2)));
}
/** The number alone in the chosen unit, or the state text (停转, ?). */
const unitWords:Record<TimeUnit,string>={tick:'t',second:' 秒',minute:' 分钟',hour:' 小时'};
/** Fluids read like the game: 1000 mB and more as buckets with decimals (2560 mB → 2.56 B). */
export function fluidAmount(v:number,noun:string):[string,string]{
  if(noun==='mB'&&v>=1000)return [String(Number((v/1000).toFixed(v>=100000?0:2))),'B'];
  return [formatNumber(v),noun];
}
// Preserve whole-tick precision for intervals such as 33 ticks = 1.65 seconds.
function intervalText(value:number,unit:TimeUnit){
  const ticks=Math.round(value*20);
  return unit==='second'&&Math.abs(value*20-ticks)<1e-7?String(ticks/20):formatNumber(value);
}
/** Below one per unit a rate reads as an interval: 每 7.6 秒 1 批 rather than 0.13 批/秒. */
export function amountText(perSecond:number,noun:string,unit:TimeUnit){
  const v=perSecond*timeUnits[unit].seconds;
  if(v>0&&v<1)return '每 '+intervalText(1/v,unit)+unitWords[unit]+' 1 '+noun;
  if((unit==='minute'||unit==='hour')&&noun!=='mB'&&v<10000) return planningNumber(v)+' '+noun+'/'+timeUnits[unit].name;
  const [n,shown]=fluidAmount(v,noun);
  return n+' '+shown+'/'+timeUnits[unit].name;
}
// Minutely and hourly readouts are also used to size a factory. Mark
// approximations, including values such as 88.888… that used to read as 89.
function planningNumber(value:number) {
  const rounded=Number(value.toFixed(2));
  return Math.abs(value-rounded)>1e-9 ? '≈'+rounded : String(rounded);
}
/** Short form for the ring centre: the rate, or the interval with its unit (7.6秒). */
export function shortAmount(perSecond:number,unit:TimeUnit){
  const v=perSecond*timeUnits[unit].seconds;
  if(v>0&&v<1)return intervalText(1/v,unit)+timeUnits[unit].name;
  if((unit==='minute'||unit==='hour')&&v<10000)return planningNumber(v);
  return formatNumber(v);
}
export const rateNumber=(r:Rate,unit:TimeUnit)=>r.text??shortAmount(r.perSecond!,unit);
export const rateText=(r:Rate,unit:TimeUnit)=>(r.role?r.role+' ':'')+(r.text??amountText(r.perSecond!,r.noun,unit))+(r.suffix?' · '+r.suffix:'');
/** Item rate of a stack rate, for belts: 堆 × items per stack. */
export const itemText=(r:Rate,unit:TimeUnit)=>r.perStack&&r.perSecond!==undefined?amountText(r.perSecond*r.perStack,'件',unit):undefined;
export const cycleOf=(r:Rate)=>r.phases?.reduce((n,p)=>n+p.ticks,0);

// BrassTunnelBlockEntity.SelectionMode order (ScrollValue). Modes change where a stack
// goes; brassTunnelTimer (default 10 ticks) only passes before the same stack is handed out again.
const tunnelModes:{name:string;suffix?:string}[]=[
  {name:'分流'},{name:'强制分流',suffix:'有出口满则等'},{name:'轮询'},{name:'强制轮询',suffix:'按顺序，满则等'},
  {name:'最近优先'},{name:'随机'},{name:'同步输入',suffix:'等各路都有货'},
];
export interface TunnelGroup {key:string;size:number;mode:number|undefined}
/** Brass tunnels side by side over parallel belts (same belt axis) link into one group that shares outputs. */
export function brassTunnelGroups(bp:Blueprint){
  const at=new Map<string,Block>(),out=new Map<Block,TunnelGroup>();
  for(const b of bp.blocks)if(bp.palette[b.state].name==='create:brass_tunnel')at.set(b.pos.join(','),b);
  for(const start of at.values()){
    if(out.has(start))continue;
    const axis=bp.palette[start.state].properties.axis,across=axis==='x'?2:0,members=[start];
    for(let i=0;i<members.length;i++)for(const d of [-1,1]){
      const pos=[...members[i].pos];pos[across]+=d;
      const next=at.get(pos.join(','));
      if(next&&!members.includes(next)&&bp.palette[next.state].properties.axis===axis)members.push(next);
    }
    const modes=new Set(members.map(m=>Number(plain(m.nbt)?.ScrollValue??0)));
    // Saved distribution targets (side exits and belts ahead) count the outputs when present.
    const targets=new Set(members.flatMap(m=>((plain(m.nbt)?.Targets??[]) as any[]).map(t=>JSON.stringify(t))));
    const group={key:'tunnel:'+start.pos.join(','),size:targets.size||members.length,mode:modes.size===1?[...modes][0]:undefined};
    for(const m of members)out.set(m,group);
  }
  return out;
}

/** Bar reference for chutes: one fan blowing down at 256 RPM. */
export const chuteFull=5;
const recipe=(duration?:number)=>({id:'',type:'',inputs:[],outputs:[],duration,condition:false}) as InstanceRecipe;

/** Labels of one block at the given speed; empty when the block has no rate shown here. */
export {workTarget,type WorkTarget} from './efficiency/stations.ts';
import type {WorkTarget} from './efficiency/stations.ts';
/**
 * Rates of one part; a machine with a chosen recipe uses that recipe's time and carries it (with runs per second) on its
 * machine rate. Each item a saw, millstone or crushing wheel takes, and each press, mix or deploy, is one recipe run.
 */
export function efficiencyRates(state:State,rpm:number|undefined,s:EfficiencySettings,block?:Block,tunnel?:TunnelGroup,target:WorkTarget='belt'):Rate[]{
  const pick=block?s.picks?.get(block):undefined;
  if(!pick)return baseRates(state,rpm,s,block,tunnel,target);
  const d=pick.duration!==undefined&&Number.isInteger(pick.duration)&&pick.duration>0?pick.duration:undefined;
  const with_={...s,sawDuration:pick.type==='minecraft:stonecutting'?50:d??s.sawDuration,millDuration:d??s.millDuration,crushDuration:d??s.crushDuration,mixDuration:d??100};
  return baseRates(state,rpm,with_,block,tunnel,target).map(r=>{
    if(r.kind!=='machine')return r;
    return {...r,recipe:{entry:pick,runs:r.noun==='件'||r.noun==='次'?r.perSecond:undefined}};
  });
}
/** A fan's chosen recipe needs its medium in the current: lava for smelting and blasting, fire for smoking… */
export function fanMediumWarning(type:string,media:FanProcess[]){
  const want=fanTypes[type];
  return want&&!media.includes(want)?'气流里没有'+FAN_PROCESS_LABEL[want]+'所需的介质':undefined;
}
function baseRates(state:State,rpm:number|undefined,s:EfficiencySettings&{mixDuration?:number},block?:Block,tunnel?:TunnelGroup,target:WorkTarget='belt'):Rate[]{
  if(!state.name.startsWith('create:'))return [];
  const id=state.name.slice(7),p=state.properties;
  const speed=rpm===undefined?undefined:Math.min(256,Math.abs(rpm));
  // Parts driven by rotation: show 停转 / ? instead of a rate when the speed is 0 or unknown.
  const driven=(kind:RateKind,link:RateLink,make:(speed:number)=>Rate):Rate[]=>
    speed===undefined?[{kind,noun:'',text:'?',detail:'转速未知',link:'single'}]
    :speed===0?[{kind,noun:'',text:'停转',detail:'转速为 0',link}]
    :[make(speed)];
  switch(id){
    case 'mechanical_saw':
      if(p.facing!=='up')return [];
      return driven('machine','sum',v=>{
        // Two more ticks pass before the next item starts (in game, chute-fed: 23 / 43 / 54 / 84 / 165 for a 200-tick recipe).
        const [cut,out]=sawPhaseTicks(v,s.sawDuration,s.sawBatch)!,ticks=cut+out+2;
        return {kind:'machine',perSecond:s.sawBatch*20/ticks,noun:'件',link:'sum',detail:'每次 '+s.sawBatch+' 件 · '+ticks+'t · 配方时长 '+s.sawDuration,
          note:s.sawBatch>1?'一次多件要服务器开启 bulkCutting（默认关）；产物每 1t 只送出一堆，每多一堆产物多 1t':undefined,
          phases:[{name:'切割',ticks:cut,kind:'work'},{name:'出料',ticks:out,kind:'transfer'},{name:'接料起锯',ticks:2,kind:'transfer'}]};
      });
    case 'mechanical_press':
      return driven('machine','sum',v=>{
        // On a belt or a depot the next item is asked for one tick after the head is back (in game 11 / 19 / 23 / 33 / 63);
        // over a basin the next press starts in the same tick (10 / 18 / 22 / 32 / 62).
        const basin=target==='basin',wait=basin?1:2,ticks=cycleTicks('mechanical_press',recipe(),v,1)!+wait-1;
        // PressingBehaviour: the head runs 0 → 120 (presses at the bottom) → past 240 by lerp(RPM/512, 1, 60) per tick, then hands over.
        const step=Math.floor(1+59*v/512),down=Math.ceil(120/step);
        return {kind:'machine',perSecond:20/ticks,noun:'次',link:'sum',detail:(basin?'工作盆里每次 '+ticks+'t（材料充足）':'带上或置物台上每次 '+ticks+'t')+(target==='world'?'；压地上的掉落物也是这个间隔，每次一件':''),
          note:basin?undefined:'服务器开启 bulkPressing（默认关）时一次压整堆，周期不变',
          phases:[{name:'下压',ticks:down,kind:'work'},{name:'回升',ticks:ticks-down-wait,kind:'motion'},{name:basin?'完成':'完成并接料',ticks:wait,kind:'transfer'}]};
      });
    case 'mechanical_mixer':
      return driven('machine','sum',v=>{
        const ticks=cycleTicks('mechanical_mixer',recipe(s.mixDuration??100),v,1,s.version);
        if(ticks===undefined)return {kind:'machine',noun:'',text:'?',detail:'未知版本',link:'single'};
        if(!Number.isFinite(ticks))return {kind:'machine',noun:'',text:'不工作',detail:'低于 30 RPM',link:'sum'};
        // MechanicalMixerBlockEntity: with material left the head stays down (continueWithPreviousRecipe) and only stirs again.
        return {kind:'machine',perSecond:20/ticks,noun:'次',link:'sum',detail:'每次 '+ticks+'t · '+(s.mixDuration?'配方时长 '+s.mixDuration:'按标准配方时长'),
          phases:[{name:'搅拌',ticks:ticks-1,kind:'work'},{name:'出料',ticks:1,kind:'transfer'}],
          note:'连续有料时搅拌头不升起；开始时下降 20t，没料后升起 20t，不计入每轮'};
      });
    case 'deployer':
      return driven('machine','sum',v=>{
        // DeployerBlockEntity: timer 1000 out + 1000 back, counted down by clamp(2×RPM, 8, 512) per tick.
        // Used on the world it also rests 500 (and one tick to start again): in game 8 / 13 / 16 / 23 / 43.
        const step=Math.min(512,Math.max(8,2*v)),half=Math.ceil(1000/step)+1,rest=target==='world'?Math.ceil(500/step)+1:0,ticks=2*half+rest;
        return {kind:'machine',perSecond:20/ticks,noun:'次',link:'sum',detail:(rest?'对世界使用每次 ':'带上或置物台上每次 ')+ticks+'t',
          note:rest?'手上的物品用不了、或有东西要先送出时，每次多等 10t 再试':undefined,
          phases:[{name:'伸出（到头时使用）',ticks:half,kind:'work'},{name:'收回',ticks:half,kind:'motion'},...(rest?[{name:'间歇',ticks:rest,kind:'wait' as const}]:[])]};
      });
    case 'encased_fan':
      return driven('machine','single',v=>{
        return {kind:'machine',noun:'格',text:'气流',link:'single',bar:true,
          detail:'转速决定风程。按默认每 16 件 150 刻计算，不含等待进料和收料时间。'};
      });
    case 'spout':return [{kind:'machine',perSecond:20/fluidItemTicks.spout,noun:'件',link:'sum',detail:'每件 '+fluidItemTicks.spout+'t，与转速无关（供液充足）',phases:[{name:'注液',ticks:16,kind:'work'},{name:'收尾',ticks:5,kind:'motion'}]}];
    case 'item_drain':return [
      // ItemDrainBlockEntity: the item rolls 0.125 per tick to the middle, drains 20 ticks there, rolls on and leaves; one item
      // at a time. Fed by a full belt in game (1.21.1): 29 ticks per item.
      {kind:'machine',perSecond:20/fluidItemTicks.item_drain,noun:'件',role:'排液',link:'single',detail:'每件 '+fluidItemTicks.item_drain+'t（传送带供料，已进游戏核对），与转速无关；一次只容纳一件',
        phases:[{name:'滚入',ticks:4,kind:'transfer'},{name:'排液',ticks:20,kind:'work'},{name:'滚出并接下一件',ticks:5,kind:'transfer'}]},
      {kind:'logistics',perSecond:20/9,full:20/9,noun:'堆',role:'转运',link:'single',detail:'不排液的物品每 9t 向前送一堆'},
    ];
    case 'belt':{
      // Vertical and sideways belts carry no items.
      if(!isItemBelt(state))return [];
      const controller=block&&beltController(block);
      return driven('logistics','chain',v=>({kind:'logistics',perSecond:20/beltInterval(v),full:20/beltInterval(256),perStack:stackItems,noun:'堆',link:'chain',key:controller?'belt:'+controller:undefined,detail:'带速 '+formatNumber(20*v/480)+' 格/秒 · 满带每 '+beltInterval(v)+'t 出一堆'+(beltEitherWay(v)?'（这个转速正好整除，投料位置和带长不同时会是 '+480/v+' 或 '+(480/v+1)+'t）':'')+' · 件数按每堆 '+stackItems+' 件估算 · 带接带的交接更慢：256 / 128 / 64 RPM 实测 3 / 5 / 10t 一堆'}))
        .map(r=>({...r,link:'chain',key:controller?'belt:'+controller:undefined}));
    }
    case 'chute':case 'smart_chute':{
      const face=directions[p.facing]??directions.down;
      return [{kind:'logistics',perSecond:chuteLineRate(0,3),full:chuteFull,noun:'堆',link:'chain',down:[-face[0],-1,-face[2]],detail:'只靠重力 · 从容器取料每堆最多 '+(id==='chute'?16:64)+' 件'}];
    }
    case 'brass_tunnel':{
      const mode=tunnel?tunnel.mode:Number(plain(block?.nbt)?.ScrollValue??0),info=mode===undefined?undefined:tunnelModes[mode];
      const lanes=tunnel&&tunnel.size>1?' '+tunnel.size+' 路':'';
      // BrassTunnelBlockEntity: a stack leaves 3 ticks after it arrives and only then the next one enters; a stack that does
      // not go out completely is retried after brassTunnelTimer (10). Measured at 12 speeds and in every mode, see tunnelInterval.
      return driven('logistics','chain',v=>{
        // Synchronized: 4 at 256–160 RPM, then the belt's rhythm (5.8 / 8.5 / 11 / 16 / 31 at 100 / 64 / 48 / 32 / 16); 96, 80 and once 64 locked to 15.
        const ticks=mode===6?Math.max(4,tunnelInterval(v)):tunnelInterval(v);
        return {kind:'logistics',perSecond:20/ticks,full:20/3,noun:'堆',link:'chain',key:tunnel?.key,role:(info?.name??'模式不一')+lanes+' · 每入口',suffix:info?.suffix,
          detail:(mode===6?'同步输入：两路满供时每路平均 '+formatNumber(ticks)+'t 一堆'+(v<128&&v>50?'；两路节拍错开时会变成每 15t 一堆（96、80 RPM 实测如此，64 RPM 两种都出现过）':'')
              :'单入口满供、出口畅通：平均 '+formatNumber(ticks)+'t 一堆（各模式相同）')
            +(mode===6?'':'。两个入口同时满供两条出口时会互相等，每入口实测（256 / 128 / 64 / 32 RPM）：分流和强制分流 5.75 / 25 / 25 / 32，其余模式 3 / 4.75–7.7 / 14 / 16–25t')+'。同一堆没送完要再分时，每次等 10t（服务器 brassTunnelTimer）'};
      }).map(r=>({...r,link:'chain' as const,key:tunnel?.key}));
    }
    case 'andesite_tunnel':
      return [{kind:'logistics',noun:'',text:'随带速',link:'sum',detail:'只从经过的堆侧取，不限制带速'}];
    case 'mechanical_arm':
      return driven('logistics','sum',v=>{
        // ArmBlockEntity: four phases, each min(256,RPM)/1024 per tick; the output search can also hit a lazy tick from halfway on.
        const quarter=Math.ceil(1024/v),ticks=armInterval(v);
        return {kind:'logistics',perSecond:20/ticks,full:20/armInterval(256),noun:'次',link:'sum',detail:'取放一轮平均 '+formatNumber(ticks)+'t，最长 '+4*quarter+'t（找放件处有时会提前）· 每次最多一组',
          phases:[{name:'伸向取件处',ticks:quarter,kind:'motion'},{name:'找放件处',ticks:Math.round((ticks-3*quarter)*10)/10,kind:'wait'},{name:'伸向放件处',ticks:quarter,kind:'motion'},{name:'找取件处',ticks:quarter,kind:'wait'}]};
      });
    case 'millstone':
      return driven('machine','sum',v=>{
        // MillstoneBlockEntity: the timer grows by clamp(RPM / 16, 1, 512) per tick until the recipe time, one item per cycle.
        const step=Math.max(1,Math.floor(v/16)),work=Math.ceil(s.millDuration/step);
        return {kind:'machine',perSecond:20/(work+1),noun:'件',link:'sum',detail:'每件 '+(work+1)+'t · 研磨配方时长 '+s.millDuration,
          phases:[{name:'研磨',ticks:work,kind:'work'},{name:'出料',ticks:1,kind:'transfer'}]};
      });
    case 'crushing_wheel_controller':
      return driven('machine','single',v=>{
        // Fed by a chute in game (stacks of 16, 250 ticks): 48 / 93 / 119 / 183 / 363 ticks, three after the crushing.
        const n=Math.max(1,Math.min(64,s.crushStack)),[crush]=crushPhases(v,s.crushDuration,n);
        return {kind:'machine',perSecond:n*20/(crush+3),noun:'件',link:'single',
          detail:'每次 '+n+' 件一起粉碎 · 粉碎配方时长 '+s.crushDuration+' · 件数越多单件越快（速度除以 log₂件数，最低 0.25/t）',
          phases:[{name:'粉碎',ticks:crush,kind:'work'},{name:'出料并接料',ticks:3,kind:'transfer'}],
          note:'按溜槽供料。掉落物落在轮缝上时，每批再多约 25t（各转速实测 25–27）',
          tiers:[1,16,32,64].map(k=>{const t=crushPhases(v,s.crushDuration,k);return {items:String(k),ticks:t[0]+3};})};
      });
    case 'weighted_ejector':
      return driven('logistics','single',v=>{
        // EjectorBlockEntity: one tick to launch, the lid winds back by (RPM / 256) / distance per tick, then a stack from the
        // side needs 15 ticks to reach the middle and be launched (belt-fed in game; 2–5 when dropped from above).
        const nbt=plain(block?.nbt),h=Number(nbt?.HorizontalDistance??1),up=Number(nbt?.VerticalDistance??0);
        const distance=h||up?Math.hypot(h,up):1,retract=ejectorRetract(distance,v),set=Number(nbt?.ScrollValue??0);
        // maxStackSize: 0 launches whatever lies there (up to a merged stack), N waits for N items and takes no more.
        return {kind:'logistics',perSecond:20/(16+retract),full:20/(16+ejectorRetract(distance,256)),perStack:set||stackItems,noun:set?'次':'堆',link:'single',
          detail:(set?'每次弹出 '+set+' 件（设定数量）':'每次弹出台上全部，满供时合成整堆 '+stackItems+' 件')+' · 目标距离 '+formatNumber(distance)+' 格（水平 '+h+'，竖直 '+up+'），距离越远收回越慢',
          phases:[{name:'弹出',ticks:1,kind:'transfer'},{name:'收回',ticks:retract,kind:'motion'},{name:'物品进台',ticks:15,kind:'wait'}],
          note:'按传送带从侧面供料。漏斗从上方落料时进台只要 2–5t；溜槽供料实测 17t 左右。收回期间不接料；零散供料时由攒够数量的时间决定'};
      });
    case 'mechanical_crafter':
      return driven('machine','single',v=>{
        // MechanicalCrafterBlockEntity: countdown 1000 per hand-over and 2000 for the craft, by clamp(RPM, 4, 250) per tick.
        // A countdown ends when it drops below 0: 1000 at 250 per tick takes 5 ticks (in game: 1 + 5 + 5 + 9 for two hand-overs).
        const step=Math.min(250,Math.max(4,Math.floor(v))),hop=Math.floor(1000/step)+1,craft=Math.floor(2000/step)+1;
        return {kind:'machine',perSecond:20/craft,noun:'次',link:'single',key:undefined,crafter:{hop,craft},
          detail:'每次传递 '+hop+'t，合成 '+craft+'t',
          phases:[{name:'合成',ticks:craft,kind:'work'}]};
      });
    case 'mechanical_pump':
      return driven('logistics','single',v=>{
        const perTick=Math.max(1,Math.floor(v/2));
        return {kind:'logistics',perSecond:perTick*20,full:128*20,noun:'mB',link:'single',detail:'单个来源上限 '+perTick+' mB/t，出口再多总量不变、稳定后平分；缺液或接收端满时更少',
          note:'同一处分叉的两个来源合计仍是这个数；来源沿管路接在不同位置时，每个来源各算各的，合计可以超过它（4 个来源实测为 2 倍）'};
      });
  }
  if(isFunnel(state.name))return [{kind:'logistics',perSecond:20/9,full:20/9,noun:'次',link:'sum',detail:'主动取放每 9t 一次（安山每次 1 件，黄铜按过滤数量）；从带侧截取不受此限'}];
  return [];
}

/** Kinds listed in the efficiency panel; variants of one part (chute and smart chute, the four funnels) share a row. */
export const efficiencyKinds:{key:string;name:string;kind:RateKind;ids:string[]}[]=[
  {key:'saw',name:'动力锯',kind:'machine',ids:['mechanical_saw']},
  {key:'press',name:'压机',kind:'machine',ids:['mechanical_press']},
  {key:'mixer',name:'搅拌器',kind:'machine',ids:['mechanical_mixer']},
  {key:'deployer',name:'机械手',kind:'machine',ids:['deployer']},
  {key:'fan',name:'鼓风机',kind:'machine',ids:['encased_fan']},
  {key:'spout',name:'注液器',kind:'machine',ids:['spout']},
  {key:'drain',name:'分液池',kind:'machine',ids:['item_drain']},
  {key:'millstone',name:'石磨',kind:'machine',ids:['millstone']},
  {key:'crusher',name:'粉碎轮',kind:'machine',ids:['crushing_wheel_controller']},
  {key:'crafter',name:'动力合成器',kind:'machine',ids:['mechanical_crafter']},
  {key:'belt',name:'传送带',kind:'logistics',ids:['belt']},
  {key:'chute',name:'溜槽',kind:'logistics',ids:['chute','smart_chute']},
  {key:'funnel',name:'漏斗',kind:'logistics',ids:funnelIds.map(id=>id.slice(7))},
  {key:'tunnel',name:'隧道',kind:'logistics',ids:['brass_tunnel','andesite_tunnel']},
  {key:'arm',name:'机械臂',kind:'logistics',ids:['mechanical_arm']},
  {key:'ejector',name:'弹射置物台',kind:'logistics',ids:['weighted_ejector']},
  {key:'pump',name:'机械泵',kind:'logistics',ids:['mechanical_pump']},
];
const kindById=new Map(efficiencyKinds.flatMap(k=>k.ids.map(id=>['create:'+id,k.key] as const)));
export const efficiencyKindOf=(name:string)=>kindById.get(name);

/** Length of the chute line a chute belongs to. */
export function chuteLength(b:Block,lower:ReadonlyMap<Block,Block>,inputs:ReadonlyMap<Block,Block[]>){
  let n=1;
  for(let c=lower.get(b);c&&n<16;c=lower.get(c))n++;
  for(let c=inputs.get(b)?.[0];c&&n<16;c=inputs.get(c)?.[0])n++;
  return n;
}

export interface RateEntry {block:Block;name:string;rate:Rate;rpm?:number;parts?:Block[];operation?:string}
/** One rate shown on a block, with the group it was drawn in. */
export interface EfficiencyInfo {rate:Rate;count:number;link:RateLink;text:string;
  /** Every part drawn as this one mark. */
  members?:Block[];
  /** Group total per second when parallel parts add up. */
  total?:number;
  /** The part this rate was computed for (the crushing controller for a wheel): where a chosen recipe is kept. */
  source?:Block;
  heads?:Block[];
  basis?:string;
  split?:{open:boolean;count:number;total?:number;toggle:()=>void};
}
// Machines with different chosen recipes are separate marks even at the same rate.
const sameRate=(a:Rate,b:Rate)=>a.noun===b.noun&&a.suffix===b.suffix&&a.wind===b.wind&&a.recipe?.warning===b.recipe?.warning&&a.text===b.text&&a.perSecond===b.perSecond&&a.recipe?.entry.id===b.recipe?.entry.id;

/**
 * Adjacent machines of the same kind and rate share one label with their total, so a row of
 * identical saws reads as one station. A belt (all its segments) or a chute column is one line
 * with one label. Other parts keep one label each.
 */
export function groupRates(entries:RateEntry[],unit:TimeUnit='second'){
  const slot=(pos:Block['pos'],e:RateEntry)=>pos.join(',')+'|'+e.rate.kind+'|'+(e.rate.role??'');
  const footprint=(e:RateEntry)=>e.operation==='动力合成'&&e.parts?.length?e.parts:[e.block];
  const at=new Map(entries.flatMap(e=>footprint(e).map(b=>[slot(b.pos,e),e] as const))),byKey=new Map<string,RateEntry[]>();
  const add=(map:Map<string,RateEntry[]>,key:string,e:RateEntry)=>(map.get(key)??map.set(key,[]).get(key)!).push(e);
  const above=new Map<string,RateEntry[]>(),shift=(e:RateEntry)=>e.block.pos.map((v,i)=>v+e.rate.down![i]) as Block['pos'];
  for(const e of entries){
    if(e.rate.key)add(byKey,e.rate.key,e);
    if(e.rate.down)add(above,slot(shift(e),e),e);
  }
  const seen=new Set<RateEntry>(),groups:{entries:RateEntry[];text:string;kind:RateKind;link:RateLink;rate:Rate;total?:number}[]=[];
  for(const start of entries){
    if(seen.has(start))continue;seen.add(start);
    const members=[start];
    // A chute with no chute above or below is one of a row of parallel chutes: those add up.
    const lone=(e:RateEntry)=>!at.get(slot(shift(e),e))?.rate.down&&!above.get(slot(e.block.pos,e))?.length;
    const link:RateLink=start.rate.down&&lone(start)?'sum':start.rate.link;
    const take=(next:RateEntry|undefined)=>{if(next&&!seen.has(next)&&next.rpm===start.rpm&&next.operation===start.operation&&sameRate(next.rate,start.rate)){seen.add(next);members.push(next);}};
    if(link==='chain'&&start.rate.key)for(const e of byKey.get(start.rate.key)!)take(e);
    else if(link!=='single')for(let i=0;i<members.length;i++){
      const m=members[i];
      // A chute line: the chute it drops into and the chutes dropping into it.
      if(link==='chain'&&m.rate.down){
        const below=at.get(slot(shift(m),m));if(below?.rate.down)take(below);
        for(const e of above.get(slot(m.block.pos,m))??[])take(e);
        continue;
      }
      if(link==='chain')continue;
      for(const part of footprint(m)){
      const [x,y,z]=part.pos;
      for(const pos of [[x+1,y,z],[x-1,y,z],[x,y+1,z],[x,y-1,z],[x,y,z+1],[x,y,z-1]] as Block['pos'][]){
        const next=at.get(slot(pos,start));
        if(next&&next.name===start.name&&(!next.rate.down||lone(next)))take(next);
      }
      }
    }
    const single=rateText(start.rate,unit);
    const text=link==='sum'&&members.length>1
      ?members.length+(start.rate.kind==='machine'?' 台 · ':' 个 · ')+(start.rate.perSecond===undefined?single:(start.rate.kind==='machine'?'':'共 ')+rateText({...start.rate,perSecond:start.rate.perSecond*members.length},unit))
      :single;
    const total=link==='sum'&&start.rate.perSecond!==undefined?start.rate.perSecond*members.length:start.rate.perSecond;
    groups.push({entries:members,text,kind:start.rate.kind,link,rate:start.rate,total});
  }
  return groups;
}
