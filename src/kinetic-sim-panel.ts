import {speedLegend} from './debug-legends.ts';
import {linkButton,posText} from './list-parts.ts';
import {infoTip} from './info-tip.ts';
import type {Block} from './blueprint.ts';
import type {KineticOverlay} from './kinetic-overlay.ts';
import {FAN_PROCESS_LABEL,type FanAirflow} from './fan-airflow.ts';
import {formatRpm,MAX_SPEED,SPEED_PRESETS,spinLabel,type Axis} from './kinetic-speeds.ts';
import {nodeAxis} from './kinetic-overlay.ts';
import {formatSU,stressLabel,stressNeedLabel} from './kinetic-stress.ts';

export interface SimControls {
  placing:boolean;
  /** Why the last click could not take a motor. */
  message:string;
  rpm:number;     // magnitude chosen in the panel
  sign:1|-1;
  startPlacing():void;
  setRpm(rpm:number,sign:1|-1):void;
  clear():void;
  locate(block:Block):void;
}
const dirName:Record<string,string>={east:'东 +X',west:'西 −X',up:'上 +Y',down:'下 −Y',south:'南 +Z',north:'北 −Z'};

export function fanSummary(air:FanAirflow){
  const parts=[air.pushing?'推风 → '+dirName[air.flow]:'吸风 · 从'+dirName[air.side]+'侧吸向鼓风机',`风程 ${air.length.toFixed(1)} / ${air.nominal.toFixed(1)} 格`];
  if(air.blocker)parts.push('被 ('+air.blocker.join(', ')+') 挡住'+(air.estimated?'（按完整方块估算）':''));
  else if(air.leavesBlueprint)parts.push('延伸到蓝图外');
  const processes=air.segments.filter(s=>s.process).map(s=>FAN_PROCESS_LABEL[s.process!]+' '+s.from+'–'+Math.min(s.to,Math.ceil(air.length))+' 格');
  if(processes.length)parts.push(processes.join('，'));
  return parts.join(' · ');
}

const faceNames:Record<string,string>={up:'上',down:'下',north:'北',south:'南',east:'东',west:'西'};
export function dynamicLabel(overlay:KineticOverlay,block:Block|undefined,name:(b:Block)=>string){
  const chassis=block&&overlay.dynamic?.chassis.find(c=>c.block===block);
  const own=structureLabel(overlay,block,name);
  if(!chassis)return own;
  const info=`底盘：黏性面 ${chassis.faces.map(f=>faceNames[f]).join('、')||'无'} · 范围 ${chassis.range} · 自身带走 ${chassis.carried.length} 块（未计入相连底盘）`;
  return own?own+'\n'+info:info;
}
function structureLabel(overlay:KineticOverlay,block:Block|undefined,name:(b:Block)=>string){
  const s=overlay.dynamicOf(block);if(!s||!block)return;
  const state=(x:typeof s)=>overlay.assembled.has(x)?'已模拟组装，传动部件已脱离动力网':'未组装，按静止方块计入动力网';
  if(s.anchor===block)return `组装器：带动第 ${s.index} 处动态结构，${s.members.length} 个方块（${state(s)}）`;
  const chain:string[]=[];for(let p=s.parent;p;p=p.parent)chain.push(`第 ${p.index} 处（${name(p.anchor)}）`);
  return `属于第 ${s.index} 处动态结构：${name(s.anchor)} ${posText(s.anchor)} 带动（${state(s)}）。`+(chain.length?`它又随 ${chain.join(' → ')} 一起移动。`:'');
}
export function simulatedSpeedLabel(overlay:KineticOverlay,block:Block|undefined){
  const hit=overlay.speedOf(block);if(!hit)return;
  const fan=(overlay.simulation?overlay.fans:overlay.powerFans).find(f=>f.block===block);
  if(hit.speed===undefined)return '模拟转速：未带动';
  if(hit.speed===0)return '推算转速 0 RPM · 停转'+(overlay.stressFor(block)?.overstressed?'（应力过载）':'（动力已断开）');
  const text=(overlay.result?.speeds.has(hit.node)?'模拟转速 ':'推算转速 ')+formatRpm(hit.speed)+' · '+spinLabel(hit.speed,nodeAxis(hit.node) as Axis|undefined)+(Math.abs(hit.speed)>MAX_SPEED?' · 超过 256 RPM，游戏中会损坏':'');
  const stress=overlay.stressFor(block),lines=[text];
  if(stress)lines.push(overlay.simulation&&stress.capacity===undefined?'整网应力需求 '+formatSU(stress.stress)+'（模拟动力源按不限容量计）':stressLabel(stress));
  if(fan)lines.push('鼓风机 '+fanSummary(fan.air));
  return lines.join('\n');
}

export function showSimulationPanel(host:HTMLElement,overlay:KineticOverlay,controls:SimControls,name:(b:Block)=>string){
  const box=document.createElement('section');box.className='kinetic-sim';box.classList.toggle('active',!!overlay.simulation);host.append(box);
  const title=document.createElement('strong');title.textContent=overlay.simulation?'模拟中 · 按转速着色':'模拟转速 · 假设试算';box.append(title);
  const actions=document.createElement('div');actions.className='kinetic-sim-row';
  const place=document.createElement('button');place.type='button';
  place.textContent=controls.placing?'点选传动部件…（再点取消）':overlay.simulation?'更换动力源':'放置动力源';
  place.setAttribute('aria-pressed',String(controls.placing));place.onclick=()=>controls.startPlacing();
  actions.append(place);
  if(overlay.simulation){const clear=document.createElement('button');clear.type='button';clear.textContent='清除';clear.onclick=()=>controls.clear();actions.append(clear);}
  box.append(actions);

  const speedRow=document.createElement('div');speedRow.className='kinetic-sim-row';
  for(const preset of SPEED_PRESETS){
    const b=document.createElement('button');b.type='button';b.textContent=String(preset);
    b.setAttribute('aria-pressed',String(controls.rpm===preset));b.onclick=()=>controls.setRpm(preset,controls.sign);speedRow.append(b);
  }
  const custom=document.createElement('input');custom.type='number';custom.min='1';custom.max=String(MAX_SPEED);custom.step='1';
  custom.value=String(controls.rpm);custom.setAttribute('aria-label','自定义转速 RPM');custom.title='自定义转速，1–256 RPM';
  custom.onchange=()=>{const v=Math.round(custom.valueAsNumber);if(Number.isFinite(v)&&v>=1&&v<=MAX_SPEED)controls.setRpm(v,controls.sign);else custom.value=String(controls.rpm);};
  const unit=document.createElement('span');unit.textContent='RPM';
  const sign=document.createElement('select');sign.setAttribute('aria-label','动力源转向');
  sign.title='与在该位置放一台创造马达时设定的正负值相同';
  sign.add(new Option('正值 +','1'));sign.add(new Option('负值 −','-1'));sign.value=String(controls.sign);
  sign.onchange=()=>controls.setRpm(controls.rpm,Number(sign.value) as 1|-1);
  speedRow.append(custom,unit,sign);box.append(speedRow);

  const r=overlay.result,sim=overlay.simulation;
  const line=(text:string,className?:string)=>{const s=document.createElement('small');s.textContent=text;if(className)s.className=className;box.append(s);return s;};
  if(controls.message)line(controls.message,'kinetic-sim-alert');
  if(!sim||!r){
    if(controls.placing)line('点传动部件靠近某个空轴口的一侧，模拟动力源会接在那个轴口外的空格里。');
    else box.append(infoTip('像放一台创造马达那样，把模拟动力源接到某个部件的空轴口上，按机械动力的传动规则推算转速和转向。','模拟说明'));
  }else{
    const total=overlay.data?.byBlock.get(sim.source)?.nodes.length??0;
    line(`动力源接在 ${name(sim.source)} ${posText(sim.source)} 的${dirName[sim.face].split(' ')[0]}侧轴口 · 设定 ${sim.rpm>0?'+':'−'}${formatRpm(sim.rpm)} · 带动 ${r.speeds.size}/${total} 个部件`,'kinetic-sim-result');
    if(r.conflicts.length){
      let s:Element=line(`转速冲突 ${r.conflicts.length} 处，游戏中会损坏部件：`,'kinetic-sim-alert');
      for(const c of r.conflicts.slice(0,5)){
        const b=linkButton(`${posText(c.a.block)} → ${posText(c.b.block)}：应为 ${c.expected>0?'+':'−'}${formatRpm(c.expected)}，已有 ${c.actual>0?'+':'−'}${formatRpm(c.actual)}${c.reverse?'（转向相反）':'（快慢不一）'}`,()=>controls.locate(c.b.block));s.after(b);s=b;
      }
    }
    if(r.overspeed.length)line(`超过 256 RPM：${r.overspeed.length} 个部件，游戏中会损坏`,'kinetic-sim-alert');
    if(r.unverified.size)line(`变速规则未建模：${[...new Set([...r.unverified].map(n=>name(n.block)))].join('、')}，按原速传过`);
    for(const b of r.blocked.slice(0,3))line(`${name(b.node.block)} ${posText(b.node.block)} 未带动：${b.reason}`);
    if(overlay.fans.length){
      const list=document.createElement('details'),title=document.createElement('summary');
      list.className='sim-fans';
      const counts=new Map<number,number>();
      for(const f of overlay.fans){
        const speed=Math.abs(f.speed);
        counts.set(speed,(counts.get(speed)??0)+1);
      }
      title.textContent='鼓风机 '+overlay.fans.length+' 台 · '+[...counts].sort(([a],[b])=>a-b).map(([v,n])=>formatRpm(v)+' × '+n).join('，');
      list.append(title);
      for(const f of overlay.fans){
        list.append(linkButton(posText(f.block)+' '+formatRpm(f.speed)+' · '+fanSummary(f.air),()=>controls.locate(f.block)));
      }
      box.append(list);
    }
    line('粗线带暗边、按转速分档着色的是模拟画面；箭头为转向，菱形点为齿轮啮合处，选中齿轮时标出 ×2 / ÷2。按机械动力 6.0.8 / 6.0.10 规则和默认配置推算，不代表蓝图实际运行。');
  }
}

/** One-line simulation status and the speed bands, for the small floating legend. */
export function simulationSummary(host:HTMLElement,overlay:KineticOverlay){
  const r=overlay.result,sim=overlay.simulation;if(!r||!sim)return;
  const total=overlay.data?.byBlock.get(sim.source)?.nodes.length??0;
  const s=document.createElement('small');
  s.textContent=`设定 ${sim.rpm>0?'+':'−'}${formatRpm(sim.rpm)} · 带动 ${r.speeds.size}/${total}`+(r.conflicts.length?` · 冲突 ${r.conflicts.length}`:'')+(r.overspeed.length?` · 超速 ${r.overspeed.length}`:'');
  if(r.conflicts.length||r.overspeed.length)s.className='kinetic-sim-alert';
  host.append(s);
  host.append(speedLegend());
}

/** Selection card line for a power source block. */
export function sourceLabel(overlay:KineticOverlay,block:Block|undefined){
  const s=overlay.sourceAt(block);if(s)return '动力源：'+s.note;
  const need=overlay.stressNeedFor(block);return need?stressNeedLabel(need):undefined;
}
