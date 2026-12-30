import {addonControllers} from './compat/multiblocks.ts';
import type {State} from './blueprint.ts';
import {axisOf} from './neighborhood.ts';
// [块] 多方块规则
// 负责: 保险库、储罐、料仓、发酵罐、合成器怎么认成一组、怎么连纹理
// 接入: `rules` 加一行；外观不清楚的附属只填分组，纹理返回空
// 依赖: 保存的坐标
// 关键词: 多方块 整组 连接纹理 控制器
export interface MultiblockRule {
 group:'controller'|'connected-input'; axis:(state:State)=>'x'|'y'|'z'; length:'Length'|'Height';
 orientation:'horizontal-vault'|'standard'|'crafter'; cull:'all'|'sides'|'none'; matchState?:boolean; staleLengthPerWidth?:number; assemblyNote?:string;
 texture:(s:State,face:string,path:string)=>{target:string;size:number;layout:'rectangle'|'omni'|'horizontal'|'vertical'}|undefined;
}
const vaultTexture:MultiblockRule['texture']=(s,_,path)=>/\/vault_.*_small\.png$/.test(path)?{target:path.replace('_small.png',s.properties.large==='true'?'_large.png':'_medium.png'),size:4,layout:'rectangle'}:undefined;
const tankTexture:MultiblockRule['texture']=(s,face,path)=>/\/(fluid_tank(?:_top|_inner)?|creative_fluid_tank)\.png$/.test(path)?{target:path.replace('.png','_connected.png'),size:4,layout:'rectangle'}:axisOf(face)==='y'&&path.endsWith('/creative_casing.png')?{target:path.replace('.png','_connected.png'),size:8,layout:'omni'}:undefined;
const tank:MultiblockRule={group:'controller',axis:()=> 'y',length:'Height',orientation:'standard',cull:'sides',texture:tankTexture};
const vessel:MultiblockRule={group:'controller',axis:s=>s.properties.axis==='x'?'x':'z',length:'Height',orientation:'horizontal-vault',cull:'none',staleLengthPerWidth:3,texture:()=>undefined};
// Explicit resource-backed registrations. JAR JSON does not describe arbitrary
// Java renderer rules: unknown addons are never merged by name resemblance.
const rules:Readonly<Record<string,MultiblockRule>>={
 'create:item_vault':{group:'controller',axis:s=>s.properties.axis==='x'?'x':'z',length:'Length',orientation:'horizontal-vault',staleLengthPerWidth:3,cull:'all',texture:vaultTexture},
 'create:fluid_tank':tank,'create:creative_fluid_tank':tank,
 'create_connected:item_silo':{group:'controller',axis:()=> 'y',length:'Length',orientation:'standard',cull:'all',matchState:true,staleLengthPerWidth:3,texture:vaultTexture},
 // Lying tanks; their connected textures are not drawn, only the grouping is used.
 'create_connected:fluid_vessel':vessel,'create_connected:creative_fluid_vessel':vessel,
 ...addonControllers,
 'create:mechanical_crafter':{group:'connected-input',axis:()=> 'y',length:'Height',orientation:'crafter',cull:'none',texture:(s,face,path)=>{const a=axisOf(face);if(a===axisOf(s.properties.facing)&&path.endsWith('/brass_casing.png'))return {target:path.replace('.png','_connected.png'),size:8,layout:'omni'};if(a!==axisOf(s.properties.facing)&&path.endsWith('/crafter_side.png'))return {target:path.replace('.png','_connected.png'),size:2,layout:a==='y'&&axisOf(s.properties.facing)!=='x'?'horizontal':'vertical'};}}
};
export const multiblockRule=(s:State)=>rules[s.name];
export function assemblyDimensions(s:State,n:any){const rule=multiblockRule(s);if(!rule)return;const size=Number(n?.Size)||1,length=Number(n?.[rule.length])||1;if(!Number.isInteger(size)||size<1||size>3||!Number.isInteger(length)||length<1||length>4096)return;const axis=rule.axis(s),dims=[size,size,size];dims[axis==='x'?0:axis==='y'?1:2]=length;return dims;}
