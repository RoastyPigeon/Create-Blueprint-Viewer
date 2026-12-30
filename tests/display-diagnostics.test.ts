import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectDisplayIssues,issueKind} from '../src/display-diagnostics.ts';
test('saved connection and flap metadata are not failed resource loads',()=>{
 for(const note of ['组合连接记录缺失或无法定位控制器','隧道缺少有效的卷帘方向记录','保存的组合尺寸与成员记录不一致','大型保险库没有保存主方块和尺寸信息'])assert.equal(issueKind(note),'saved');
 assert.equal(issueKind('缺少贴图：create:xxx'),'missing');
});
import {imageFilename} from '../src/image-export.ts';
import type {Blueprint} from '../src/blueprint.ts';
test('display checks distinguish real failures from saved-state explanations',()=>{
 assert.equal(issueKind('缺少贴图：test'),'missing');assert.equal(issueKind('模型不可用，显示紫色占位体。'),'unsupported');assert.equal(issueKind('已按原始邻接关系连接支持的机壳/边框纹理；隐藏操作不会改变连接状态。'),'info');assert.equal(issueKind('动态贴图仅显示第一帧。'),'info');assert.equal(issueKind('包裹外观尚未显示。'),'unsupported');
});
test('counts exclude air, deduplicate notes and retain every block for locating',()=>{
 const bp:Blueprint={name:'test',size:[3,1,1],entities:0,warnings:[],palette:[{name:'minecraft:air',properties:{}},{name:'minecraft:crafter',properties:{}}],blocks:[{pos:[0,0,0],state:0},{pos:[1,0,0],state:1},{pos:[2,0,0],state:1}]};
 const before=JSON.stringify(bp),notes=new Map([[0,['缺少模型']],[1,['缺少资源：crafter','缺少资源：crafter','动态贴图仅显示第一帧。']]]);
 const missing=collectDisplayIssues(bp,notes,()=>undefined);assert.equal(missing.length,2);assert.equal(missing[0].blocks.length,2);assert.equal(missing[0].notes.length,1);
 const version=collectDisplayIssues(bp,notes,()=> '版本不匹配');assert.deepEqual(version.map(i=>i.kind),['version','info']);assert.equal(version[0].blocks[1],bp.blocks[2]);assert.equal(JSON.stringify(bp),before);
});
test('image download names are safe and keep readable Chinese titles',()=>{assert.equal(imageFilename('机器: A/B.nbt'),'机器_ A_B-预览.png');assert.equal(imageFilename(''), '蓝图-预览.png');});
test('same diagnostic across orientations merges; missing models are not double-counted as unsupported',()=>{
 const bp:Blueprint={name:'test',size:[2,1,1],entities:0,warnings:[],palette:[{name:'create:belt',properties:{axis:'x'}},{name:'create:belt',properties:{axis:'z'}}],blocks:[{pos:[0,0,0],state:0},{pos:[1,0,0],state:1}]};
 const groups=collectDisplayIssues(bp,new Map([[0,['缺少资源：belt','模型不可用，显示紫色占位体。']],[1,['缺少资源：belt','模型不可用，显示紫色占位体。']]]),()=>undefined);
 assert.equal(groups.length,1);assert.equal(groups[0].kind,'missing');assert.deepEqual(groups[0].blocks.map(b=>b.pos),[[0,0,0],[1,0,0]]);
});
