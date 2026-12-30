// [测] 能装东西的方块、方块家族、保存的坐标
// 查: 规则算错 | 纯逻辑 | 持久
import test from 'node:test';
import assert from 'node:assert/strict';
import {beltFunnelItems,funnelIds,isBeltFunnel,isFilteredPassage,isFunnel,isLockablePassage,isPlainFunnel,isSharedOnContraption,isTank,isUnfilteredFunnel,isVault} from '../src/block-families.ts';
import {hasStock,isFluidContainer} from '../src/containers.ts';
import {knownPosition,savedPosition} from '../src/saved-position.ts';
import {dynamicStructures} from '../src/dynamic-structures.ts';
import {fluidRoutes} from '../src/fluid-routes.ts';
import {machineConfig} from '../src/machine-config.ts';
import {sameMultiblock} from '../src/multiblocks.ts';
import {Neighborhood} from '../src/neighborhood.ts';
import {redstoneGraph} from '../src/redstone-graph.ts';
import type {Block,Blueprint} from '../src/blueprint.ts';
import type {Tag} from '../src/nbt.ts';

const int=(value:number):Tag=>({type:3,value}) as Tag,ints=(...value:number[]):Tag=>({type:11,value:Int32Array.from(value)}) as unknown as Tag;
const compound=(value:Record<string,Tag>):Tag=>({type:10,value}) as unknown as Tag;
function scene(){
  const bp:Blueprint={name:'t',size:[16,8,16],blocks:[],palette:[],entities:0,warnings:[]};
  const add=(pos:Block['pos'],name:string,properties:Record<string,string>={},nbt?:Tag)=>{const b={pos,state:bp.palette.push({name,properties})-1,nbt};bp.blocks.push(b);return b;};
  return {bp,add};
}
/** Two blocks of one multiblock along x. */
const pair=(s:ReturnType<typeof scene>,name:string,at:Block['pos'],properties:Record<string,string>,length:string,up=false)=>{
  const next:Block['pos']=up?[at[0],at[1]+1,at[2]]:[at[0]+1,at[1],at[2]];
  return [s.add(at,name,properties,compound({Size:int(1),[length]:int(2),LastKnownPos:ints(...at)})),
    s.add(next,name,properties,compound({Controller:ints(...at),LastKnownPos:ints(...next)}))];
};

test('漏斗家族：四种漏斗各归各类，其他方块不算',()=>{
  assert.equal(funnelIds.length,4);
  for(const id of funnelIds){assert.ok(isFunnel(id)&&isLockablePassage(id));assert.notEqual(isPlainFunnel(id),isBeltFunnel(id));assert.notEqual(isUnfilteredFunnel(id),isFilteredPassage(id));}
  assert.ok(isUnfilteredFunnel('create:andesite_funnel')&&isUnfilteredFunnel('create:andesite_belt_funnel')&&isFilteredPassage('create:brass_belt_funnel'));
  assert.equal(beltFunnelItems['create:brass_belt_funnel'],'create:brass_funnel');
  assert.ok(isFilteredPassage('create:smart_chute')&&!isFunnel('create:smart_chute')&&!isFunnel('create:chute'));
  for(const id of ['create:item_vault','create_connected:item_silo'])assert.ok(isVault(id)&&!isTank(id));
  for(const id of ['create:fluid_tank','create:creative_fluid_tank','create_connected:fluid_vessel','create_connected:creative_fluid_vessel'])assert.ok(isTank(id)&&!isVault(id));
});
test('保存的坐标：三种写法，缺项和小数不算',()=>{
  for(const v of [[1,2,3],Int32Array.from([1,2,3]),{X:1,Y:2,Z:3}])assert.deepEqual(savedPosition(v),[1,2,3]);
  for(const v of [undefined,null,[1,2],{X:1,Y:2},[1,2,.5],'1,2,3'])assert.ok(!savedPosition(v));
  assert.deepEqual(knownPosition({x:4,y:5,z:6}),[4,5,6]);assert.deepEqual(knownPosition({LastKnownPos:{X:1,Y:2,Z:3},x:4,y:5,z:6}),[1,2,3]);
});
test('创意传动的料仓、流体容器和保险库、储罐一样整组随动态结构移动',()=>{
  for(const [name,properties,length,up] of [['create:item_vault',{axis:'x'},'Length',false],['create_connected:item_silo',{},'Length',true],['create:fluid_tank',{},'Height',true],['create_connected:fluid_vessel',{axis:'x'},'Height',false]] as const){
    const s=scene(),base=s.add([4,3,4],'create:mechanical_bearing',{facing:'up'}),[a,b]=pair(s,name,[4,4,4],properties,length,up),world=new Neighborhood(s.bp);
    // Beside it but not part of it.
    const other=s.add([5,5,5],name,properties,compound({Size:int(1),[length]:int(1)}));
    const members=dynamicStructures(s.bp,(x,y)=>sameMultiblock(world,x,y)).structures.find(x=>x.anchor===base)!.members;
    assert.ok(members.includes(a)&&members.includes(b),name);assert.ok(!members.includes(other),name);
  }
});
test('横放的流体容器整组算一个：两头的管道属于同一组容器',()=>{
  const s=scene(),[a,b]=pair(s,'create_connected:fluid_vessel',[4,1,4],{axis:'x'},'Height');
  s.add([3,1,4],'create:fluid_pipe',{west:'true',east:'true'});s.add([6,1,4],'create:fluid_pipe',{west:'true',east:'true'});
  const r=fluidRoutes(s.bp);
  assert.deepEqual([...r.containers.keys()],[a]);assert.deepEqual(r.containers.get(a),[a,b]);assert.equal(r.attached.get(a)?.size,r.groups.length);
});
test('阈值开关、智能侦测器能读有存货接口的方块；蒸汽引擎不是流体容器',()=>{
  const reads=(sensor:string,target:string,nbt?:Tag,properties:Record<string,string>={})=>{
    const s=scene(),b=s.add([1,1,1],sensor,{target:'wall',facing:'north'}),t=s.add([1,1,0],target,properties,nbt);
    return redstoneGraph(s.bp).edges.some(e=>e.from===t&&e.to===b);
  };
  const items=compound({Items:{type:9,listType:10,value:[]} as unknown as Tag});
  for(const sensor of ['create:stockpile_switch','create:content_observer']){
    for(const id of ['create:item_vault','create_connected:item_silo','create_connected:fluid_vessel','create:creative_fluid_tank','create:white_toolbox','minecraft:shulker_box','create:item_drain'])assert.ok(reads(sensor,id),sensor+' '+id);
    assert.ok(reads(sensor,'quark:oak_chest',items),sensor);assert.ok(!reads(sensor,'quark:oak_planks'),sensor);assert.ok(!reads(sensor,'create:steam_engine'),sensor);
  }
  for(const id of ['create:chain_conveyor','create:mechanical_pump','create:fluid_valve']){assert.ok(reads('create:content_observer',id,undefined,{facing:'up'}),id);assert.ok(!reads('create:stockpile_switch',id,undefined,{facing:'up'}),id);}
  assert.ok(!isFluidContainer({name:'create:steam_engine',properties:{}}));
  assert.ok(hasStock({name:'addon:vat',properties:{}},{pos:[0,0,0],state:0,nbt:compound({TankContent:compound({})})}));
});
test('阈值开关的单位：储罐类按 mB，存物品的按个数',()=>{
  const unit=(target:string)=>{
    const s=scene(),b=s.add([1,1,1],'create:stockpile_switch',{target:'wall',facing:'north'},compound({OnAboveAmount:int(128),OffBelowAmount:int(64)}));s.add([1,1,0],target);
    return machineConfig(s.bp.palette[b.state],b,s.bp).rows.map(r=>r.value).join();
  };
  for(const id of ['create:fluid_tank','create_connected:fluid_vessel'])assert.match(unit(id),/128 mB/);
  for(const id of ['create:item_vault','create_connected:item_silo','create:depot','minecraft:chest'])assert.match(unit(id),/128 个/);
  assert.match(unit('minecraft:stone'),/保存值/);
});

test('a storage interface on a moving structure reaches depots and creative crates, not dispensers', () => {
  for(const id of ['minecraft:chest','minecraft:barrel','minecraft:red_shulker_box','create:item_vault','create:brass_toolbox','create:depot','create:creative_crate'])assert.ok(isSharedOnContraption(id),id);
  for(const id of ['minecraft:dispenser','minecraft:dropper','minecraft:hopper','create:basin'])assert.ok(!isSharedOnContraption(id),id);
});
test('阈值开关的连线和单位读取同一个目标库存',()=>{
  const items=compound({Items:{type:9,listType:10,value:[]} as unknown as Tag});
  for(const [id,nbt,expected] of [
    ['addon:chest',items,'128 个'], ['create:spout',undefined,'128 mB'],
    ['addon:tank',compound({Tanks:compound({})}),'128 mB'], ['create:basin',undefined,'128（物品个数与流体 mB 相加）']
  ] as const){
    const s=scene(),sensor=s.add([1,1,1],'create:stockpile_switch',{target:'wall',facing:'north'},compound({OnAboveAmount:int(128)}));
    const target=s.add([1,1,0],id,{},nbt);
    assert.ok(redstoneGraph(s.bp).edges.some(e=>e.from===target&&e.to===sensor),id);
    assert.ok(machineConfig(s.bp.palette[sensor.state],sensor,s.bp).rows.some(r=>r.value.includes(expected)),id);
  }
});
