// [测] 包裹物品
// 查: 接口约定 | 集成 | 持久
import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {Resources} from '../src/resources.ts';
import {filterCargo,ITEMS,PACKAGES} from '../src/cargo-kinds.ts';
import {itemName} from '../src/config-card.ts';

function pack(files:Record<string,unknown>) {
  return zipSync(Object.fromEntries(Object.entries(files).map(([key,value])=>[key,strToU8(JSON.stringify(value))]))).buffer as ArrayBuffer;
}
for(const [version,folder] of [['1.20.1','items'],['1.21.1','item']]){
  test(version+' 附属 JAR 与世界导出名单给出相同的过滤类型和物品名称',async()=>{
    const root='data/create/tags/'+folder+'/packages.json';
    const nested='data/addon/tags/'+folder+'/parcels.json';
    const jar=new Resources(),world=new Resources();
    const addon={id:'addon:parcel',raw:{}};
    const result=(r:Resources)=>[filterCargo({kind:'item',items:[addon]},r.isPackageId),itemName(addon,r)];
    await jar.add(pack({[root]:{values:['#addon:parcels']}}),'base.jar');
    await jar.add(pack({[nested]:{values:[{id:addon.id,required:false}]}}),'addon.jar');
    await world.add(pack({'version.json':{id:version,world_version:1},'blueprint-viewer/defaults.json':{},[root]:{replace:true,values:[addon.id]}}),'world.zip');
    assert.deepEqual(result(jar),[PACKAGES,'包裹']);
    assert.deepEqual(result(world),result(jar));
    await jar.add(pack({[root]:{replace:true,values:[]}}),'override.jar');
    assert.deepEqual(result(jar),[ITEMS,addon.id]);
    assert.equal(jar.isPackageId('create:rare_creeper_package'),false);
    assert.deepEqual(result(world),[PACKAGES,'包裹']);
    await world.add(pack({'version.json':{id:'other',world_version:2}}),'next.jar');
    assert.deepEqual(result(world),[ITEMS,addon.id]);
    assert.equal(world.isPackageId('create:rare_creeper_package'),true);
  });
}
