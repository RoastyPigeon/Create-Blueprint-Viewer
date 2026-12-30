import {strict as assert} from 'node:assert';
import test from 'node:test';
import {chuteAir,chuteFlows} from '../src/chute-flow.ts';
import {chuteItemMotion,chuteLineRate} from '../src/chute-throughput.ts';
import {Neighborhood} from '../src/neighborhood.ts';
import {crushPhases,cycleOf,defaultEfficiency,efficiencyRates,groupRates,itemText,rateNumber,rateText,type Rate,type TimeUnit} from '../src/kinetic-efficiency-view.ts';

const state=(name:string,properties:Record<string,string>={})=>({name:'create:'+name,properties});
const block=(pos:[number,number,number])=>({pos,state:0}) as any;
const s={...defaultEfficiency,version:'1.21.1'};
const texts=(name:string,rpm:number|undefined,props:Record<string,string>={},unit:TimeUnit='second',settings=s)=>
  efficiencyRates(state(name,props),rpm,settings).map(r=>rateText(r,unit));

test('efficiency view rates at the default 256 RPM',()=>{
  assert.deepEqual(texts('mechanical_saw',256,{facing:'up'}),['2.2 件/秒']);
  assert.deepEqual(texts('mechanical_saw',256,{facing:'north'}),[]);
  assert.deepEqual(texts('mechanical_saw',256,{facing:'up'},'second',{...s,sawBatch:10}),['15 件/秒']);
  assert.deepEqual(texts('belt',256,{part:'middle',slope:'horizontal'}),['10 堆/秒']);
  assert.deepEqual(texts('belt',256,{part:'middle',slope:'vertical'}),[]);
  assert.deepEqual(texts('mechanical_mixer',16),['不工作']);
  assert.deepEqual(texts('mechanical_press',0),['停转']);
  assert.deepEqual(texts('mechanical_press',undefined),['?']);
  assert.deepEqual(texts('spout',undefined),['每 1.05 秒 1 件']);
  assert.deepEqual(texts('deployer',256),['3.3 次/秒']);
  assert.deepEqual(texts('mechanical_arm',256),['1.3 次/秒']);
  assert.deepEqual(texts('mechanical_pump',256),['2.56 B/秒']);
  assert.deepEqual(texts('chute',undefined),['2.5 堆/秒']);
  assert.deepEqual(texts('andesite_belt_funnel',undefined),['2.2 次/秒']);
  assert.deepEqual(texts('item_drain',undefined),['排液 每 1.45 秒 1 件','转运 2.2 堆/秒']);
  assert.deepEqual(texts('millstone',256),['2.5 件/秒']);
});

test('labels follow the chosen time unit',()=>{
  assert.deepEqual(texts('mechanical_saw',256,{facing:'up'},'tick'),['每 9t 1 件']);
  assert.equal(rateNumber({kind:'machine',perSecond:20/152,noun:'批',link:'single',detail:''},'second'),'7.6秒');
  assert.equal(rateText({kind:'machine',perSecond:20/33,noun:'次',link:'single',detail:''},'second'),'每 1.65 秒 1 次');
  assert.equal(rateText({kind:'machine',perSecond:20/152,noun:'批',link:'single',detail:''},'second'),'每 7.6 秒 1 批');
  assert.deepEqual(texts('mechanical_saw',256,{facing:'up'},'minute'),['≈133.33 件/分']);
  assert.deepEqual(texts('belt',256,{slope:'horizontal'},'tick'),['每 2t 1 堆']);
  assert.deepEqual(texts('mechanical_pump',256,{},'tick'),['128 mB/t']);
  assert.deepEqual(texts('mechanical_pump',64,{},'minute'),['38.4 B/分']);
  assert.deepEqual(texts('belt',256,{slope:'horizontal'},'hour'),['3.6 万 堆/时']);
});

test('parallel parts add up, a belt or chute column is one line',()=>{
  const saw:Rate={kind:'machine',perSecond:20/7,noun:'件',link:'sum',detail:''};
  const belt:Rate={kind:'logistics',perSecond:32/3,noun:'堆',link:'chain',key:'belt:0,0,0',detail:''};
  const chute:Rate={kind:'logistics',perSecond:5,noun:'堆',link:'chain',down:[0,-1,0],detail:''};
  const funnel:Rate={kind:'logistics',perSecond:20/9,noun:'次',link:'sum',detail:''};
  const groups=groupRates([
    {block:block([0,0,0]),name:'create:mechanical_saw',rate:saw},{block:block([0,0,1]),name:'create:mechanical_saw',rate:saw},
    {block:block([0,0,3]),name:'create:mechanical_saw',rate:saw},
    {block:block([1,0,0]),name:'create:belt',rate:belt},{block:block([5,0,0]),name:'create:belt',rate:belt},
    {block:block([9,5,9]),name:'create:chute',rate:chute},{block:block([9,4,9]),name:'create:smart_chute',rate:chute},{block:block([10,5,9]),name:'create:chute',rate:chute},
    {block:block([20,0,0]),name:'create:smart_chute',rate:chute},{block:block([21,0,0]),name:'create:smart_chute',rate:chute},
    {block:block([2,0,0]),name:'create:brass_funnel',rate:funnel},{block:block([2,0,1]),name:'create:brass_funnel',rate:funnel},
    {block:block([4,0,4]),name:'create:brass_funnel',rate:funnel},
  ]);
  assert.deepEqual(groups.map(g=>[g.text,g.entries.length]),[
    ['2 台 · 5.7 件/秒',2],['2.9 件/秒',1],['11 堆/秒',2],['5 堆/秒',2],['5 堆/秒',1],['2 个 · 共 10 堆/秒',2],['2 个 · 共 4.4 次/秒',2],['2.2 次/秒',1],
  ]);
});

test('work cycles split into their actions and add up to the cycle',()=>{
  const phases=(name:string,rpm:number,props:Record<string,string>={})=>efficiencyRates(state(name,props),rpm,s)[0].phases?.map(p=>p.name+' '+p.ticks);
  assert.deepEqual(phases('mechanical_saw',256,{facing:'up'}),['切割 5','出料 2','接料起锯 2']);
  assert.deepEqual(phases('mechanical_press',256),['下压 4','回升 5','完成并接料 2']);
  assert.deepEqual(phases('mechanical_mixer',256),['搅拌 16','出料 1']);
  assert.deepEqual(phases('deployer',256),['伸出（到头时使用） 3','收回 3']);
  assert.deepEqual(phases('mechanical_arm',256),['伸向取件处 4','找放件处 3.7','伸向放件处 4','找取件处 4']);
  for(const [name,rpm,props] of [['mechanical_saw',64,{facing:'up'}],['mechanical_press',64,{}],['mechanical_mixer',64,{}],['deployer',64,{}]] as const){
    const r=efficiencyRates(state(name,props),rpm,s)[0];
    assert.equal(Math.round(20/cycleOf(r)!*1e6),Math.round(r.perSecond!*1e6),name);
  }
});

test('belts give stacks and items at 64 per stack; bars fill by share of full speed',()=>{
  const [belt]=efficiencyRates(state('belt',{slope:'horizontal'}),64,s);
  assert.equal(itemText(belt,'second'),'160 件/秒');
  assert.equal(belt.perSecond!/belt.full!,.25);
  assert.equal(rateNumber(belt,'second'),'2.5');
});

test('fan processing times depend on the sites, not a single isolated RPM',()=>{
  const [fan]=efficiencyRates(state('encased_fan',{facing:'east'}),64,s);
  assert.equal(fan.bar,true);assert.equal(fan.perSecond,undefined);
  assert.equal(fan.sites,undefined); // Only the scene can identify overlapping currents.
  assert.deepEqual(texts('encased_fan',0),['停转']);
});

test('millstone, crushing wheels, ejector, crafter and drain from the Create source',()=>{
  const phases=(name:string,rpm:number,settings=s,nbt?:any)=>efficiencyRates(state(name),rpm,settings,nbt&&({pos:[0,0,0],state:0,nbt} as any))[0].phases?.map(p=>p.name+' '+p.ticks);
  assert.deepEqual(phases('millstone',256),['研磨 7','出料 1']);
  assert.deepEqual(phases('millstone',256,{...s,millDuration:150}),['研磨 10','出料 1']); // wheat: 11 ticks in game
  // One item crushes at the 20/t cap; a full stack divides the speed by log2(64) but finishes 64 at once.
  // Gravel (250 ticks) in game: below 20 left after 12 ticks for one item, 68 for a stack of 64; whole rounds 14 and 70.
  assert.deepEqual(crushPhases(256,250,1),[12,1]);
  assert.deepEqual(crushPhases(256,250,64),[68,1]);
  assert.deepEqual(crushPhases(256,100,1),[5,0]);
  assert.deepEqual(crushPhases(256,100,64),[24,1]);
  assert.deepEqual(texts('crushing_wheel_controller',256,{},'second',{...s,crushStack:64}),['47 件/秒']);
  assert.deepEqual(phases('weighted_ejector',256),['弹出 1','收回 2','物品进台 15']);
  assert.deepEqual(phases('weighted_ejector',64,s,{type:10,value:{HorizontalDistance:{type:3,value:3},VerticalDistance:{type:3,value:4}}}),['弹出 1','收回 21','物品进台 15']);
  assert.deepEqual(efficiencyRates(state('mechanical_crafter'),256,s)[0].crafter,{hop:5,craft:9});
  assert.deepEqual(phases('item_drain',256),['滚入 4','排液 20','滚出并接下一件 5']); // 29 ticks in game
});

test('chute lines match the cadence measured in game (1.21.1, Create 6.0.10)',()=>{
  const ticks=(air:number,n:number)=>20/chuteLineRate(air,n);
  assert.equal(ticks(0,3),8);       // gravity, three chutes
  assert.equal(ticks(-256,3),4);    // a fan above blowing down at 256 RPM
  assert.equal(ticks(256,3),8);     // a fan below lifting at 256 RPM
  assert.equal(Math.round(ticks(0,1)),7); // a single gravity chute
});

test('the efficiency view takes chute directions from the same fan speeds as the item routes',()=>{
  const palette=[{name:'create:encased_fan',properties:{facing:'up'}},{name:'create:chute',properties:{facing:'down'}},{name:'create:encased_fan',properties:{facing:'down'}}];
  const blocks=[1,1,1,2].map((state,y)=>({pos:[0,y,0] as [number,number,number],state}));
  const bp={name:'t',size:[1,8,1],palette,blocks,entities:0,warnings:[]} as any,world=new Neighborhood(bp);
  // A fan above facing down with a negative speed blows down; the same fan reversed lifts.
  for(const speed of [-256,256]){
    const speeds=new Map([[blocks[3] as any,speed]]),{air}=chuteAir(world,speeds),flow=chuteFlows(world,speeds);
    assert.equal(air.get(blocks[0] as any),speed);
    assert.equal(flow.get(blocks[0] as any),Math.sign(speed));
    assert.equal(Math.sign(chuteItemMotion(air.get(blocks[0] as any)!)),Math.sign(speed));
  }
  // Without a known speed the direction stays unknown instead of being assumed.
  assert.equal(chuteFlows(world,new Map()).get(blocks[0] as any),0);
  assert.ok(Number.isNaN(chuteAir(world,new Map()).air.get(blocks[0] as any)));
});
