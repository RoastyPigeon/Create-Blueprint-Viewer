// Timings read in game (Minecraft 1.21.1, Create 6.0.10, default server config, 2026-11-29): every sink was emptied
// each tick by a data pack and the arrivals counted over 4000 ticks. The decisive source methods match Create 6.0.8.
// These numbers are the reference; change the viewer, not the table.
import {strict as assert} from 'node:assert';
import test from 'node:test';
import {fanTiers} from '../src/efficiency/fan-processing.ts';
import {chuteLineRate} from '../src/chute-throughput.ts';
import {armInterval,beltInterval,ejectorRetract} from '../src/machine-cadence.ts';
import {cycleOf,defaultEfficiency,efficiencyRates,type EfficiencySettings} from '../src/kinetic-efficiency-view.ts';

const settings=(extra:Partial<EfficiencySettings>={})=>({...defaultEfficiency,version:'1.21.1',...extra});
const rate=(name:string,rpm:number,props:Record<string,string>={},extra:Partial<EfficiencySettings>={},i=0)=>efficiencyRates({name:'create:'+name,properties:props},rpm,settings(extra))[i];
const ticks=(name:string,rpm:number,props:Record<string,string>={},extra:Partial<EfficiencySettings>={},i=0,per=1)=>per*20/rate(name,rpm,props,extra,i).perSecond!;
const near=(a:number,b:number,label:string,by=1e-6)=>assert.ok(Math.abs(a-b)<=by,label+': '+a+' instead of '+b);
const RPM=[256,128,100,64,32];
const table=(label:string,expected:number[],of:(rpm:number)=>number,by?:number)=>RPM.forEach((rpm,i)=>near(of(rpm),expected[i],label+' at '+rpm,by));

test('machines: ticks per item at 256, 128, 100, 64 and 32 RPM',()=>{
  table('press over a belt',[11,19,23,33,63],r=>ticks('mechanical_press',r));
  table('saw, 200-tick recipe',[23,43,54,84,165],r=>ticks('mechanical_saw',r,{facing:'up'},{sawDuration:200}));
  table('deployer over a belt',[6,10,12,18,34],r=>ticks('deployer',r));
  table('mixer, standard recipe',[17,32,32,47,62],r=>ticks('mechanical_mixer',r));
  table('millstone, 250-tick recipe',[17,33,43,64,126],r=>ticks('millstone',r,{},{millDuration:250}));
  near(ticks('millstone',256,{},{millDuration:150}),11,'millstone, wheat');
  table('three crafters in a row',[20,33,44,65,128],r=>{const c=rate('mechanical_crafter',r).crafter!;return 1+2*c.hop+c.craft;});
  for(const [r,t] of [[256,48],[128,93],[100,119],[64,183],[32,363]])near(ticks('crushing_wheel_controller',r,{},{crushDuration:250,crushStack:16},0,16),t,'crushing wheels, 16 gravel at '+r);
});

test('press over a basin and deployer on the world',()=>{
  const on=(name:string,r:number,target:'basin'|'world')=>20/efficiencyRates({name:'create:'+name,properties:{}},r,settings(),undefined,undefined,target)[0].perSecond!;
  table('press over a basin',[10,18,22,32,62],r=>on('mechanical_press',r,'basin'));
  table('press on a loose item',[11,19,23,33,63],r=>on('mechanical_press',r,'world'));
  table('deployer on a lever',[8,13,16,23,43],r=>on('deployer',r,'world'));
  for(const [name,target] of [['mechanical_press','basin'],['deployer','world']] as const)for(const r of RPM)
    near(cycleOf(efficiencyRates({name:'create:'+name,properties:{}},r,settings(),undefined,undefined,target)[0])!,on(name,r,target),name+' phases at '+r);
});

test('bulk cutting (serverconfig bulkCutting): ticks until the next stack starts, 200-tick recipe',()=>{
  for(const [n,r,t] of [[16,256,60],[16,128,118],[16,64,234],[64,256,229],[64,128,456],[64,64,909]])
    near(ticks('mechanical_saw',r,{facing:'up'},{sawDuration:200,sawBatch:n},0,n),t,n+' items at '+r);
});

test('machines that do not depend on the speed',()=>{
  near(ticks('spout',256),21,'spout');
  near(ticks('item_drain',256),29,'item drain, emptying');
  near(ticks('item_drain',256,{},{},1),9,'item drain, passing on');
  // The rate belongs to the occupied site, not an isolated motor. The game trace
  // measures finish tick minus first observed processing tick. fanTiers counts
  // BOTH of these ticks. See video-quartz-stack.md#fan-timing (first read at 41).
  const elapsed=(currents:number)=>fanTiers(currents,'handler').map(t=>t.ticks-1);
  assert.deepEqual(elapsed(1),[152,302,452,602]); // 1, 16 → 152; 17 → 302; 64 → 602 in game
  assert.equal(elapsed(2)[0],76); // two soul-fire currents over the same 16 sand
});

test('logistics parts',()=>{
  for(const [r,t] of [[256,2],[240,3],[200,3],[160,3],[128,4],[100,5],[96,6],[80,7],[64,8],[48,11],[32,16],[16,31],[120,5],[60,9],[40,12],[30,17],[24,20],[20,25],[12,40],[8,60]])near(beltInterval(r),t,'belt at '+r);
  near(ticks('belt',256,{slope:'horizontal'}),2,'belt label');
  table('arm, average',[15.717,31.433,44,60.446,121],r=>armInterval(r),.1);
  table('pump, mB per tick',[128,64,50,32,16],r=>rate('mechanical_pump',r).perSecond!/20);
  for(const name of ['andesite_funnel','brass_funnel','andesite_belt_funnel','brass_belt_funnel'])near(ticks(name,256),9,name);
  for(const [air,n,t] of [[0,3,8],[-256,3,4],[256,3,8]] as const)near(20/chuteLineRate(air,n),t,'chutes, air '+air);
  near(20/chuteLineRate(0,1),7,'a single chute',.01);
  const synced={pos:[0,0,0],state:0,nbt:{type:10,value:{ScrollValue:{type:3,value:6}}}} as any;
  for(const [r,t] of [[256,4],[240,4],[200,4],[160,4],[128,4.75],[100,5.8],[64,8.5],[48,11],[32,16],[16,31]])
    near(20/efficiencyRates({name:'create:brass_tunnel',properties:{}},r,settings(),synced)[0].perSecond!,t,'synchronized tunnel at '+r,.02);
  for(const [r,t] of [[256,3],[240,3],[200,3.4],[160,4],[128,4.75],[100,5.8],[96,6],[80,7],[64,8.5],[48,11],[32,16],[16,31]])near(ticks('brass_tunnel',r),t,'brass tunnel, one full entry at '+r,.02);
});

test('ejector: ticks winding back for a target 5 and 2 blocks away',()=>{
  table('distance 5',[7,11,14,21,42],r=>ejectorRetract(5,r));
  table('distance 2',[3,5,7,9,17],r=>ejectorRetract(2,r));
  // A belt-fed ejector launches every 1 + 7 + 15 ticks at distance 5 and 256 RPM.
  const r=efficiencyRates({name:'create:weighted_ejector',properties:{facing:'south'}},256,settings(),{pos:[0,0,0],state:0,nbt:{type:10,value:{HorizontalDistance:{type:3,value:5},VerticalDistance:{type:3,value:0}}}} as any)[0];
  near(20/r.perSecond!,23,'ejector cycle');
});

test('the phases shown for a machine add up to its cycle',()=>{
  for(const r of RPM)for(const [name,props] of [['mechanical_press',{}],['mechanical_saw',{facing:'up'}],['deployer',{}],['mechanical_mixer',{}],['millstone',{}],['spout',{}],['item_drain',{}],['mechanical_arm',{}]] as [string,Record<string,string>][])
    near(cycleOf(rate(name,r,props))!,20/rate(name,r,props).perSecond!,name+' at '+r,name==='mechanical_arm'?.06:1e-6);
});
