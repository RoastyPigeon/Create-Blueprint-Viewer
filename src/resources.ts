import {bindingTable,stateValue,type BindingTable} from './session/binding-manifest.ts';
import {applyCatalogNames,type Catalog} from './session/catalog-manifest.ts';
import {parseManifest} from './session/import-manifest.ts';
import {PackageTags,itemTagPath} from './package-tags.ts';
import {Tags,fluidTagPath} from './tags.ts';
import {RecipeIndex} from './recipe-index.ts';
import {potionMixingRecipes,brewingStandRecipes,readBrewingTable,POTION_NAME_KEY,type BrewingTable} from './potion-mixing.ts';
import {automationRecipes} from './create-automation.ts';
import type {Registry} from './recipe-reader.ts';
import {isFunnel} from './block-families.ts';
import {sides} from './neighborhood.ts';
import {readRecipes,recipePath} from './processing-efficiency.ts';
import createDefaults from './create-defaults.json' with {type:'json'};
import vanillaDefaults from './vanilla-defaults.json' with {type:'json'};
import {literalSpriteLayouts} from './ct-class-layouts.ts';
import {ResourceAtlasRules,type AtlasLayout} from './resource-atlas-rules.ts';
import { unzip } from 'fflate';
import {ResourceFiles,inflateEntry,readZip,type ZipEntry} from './resource-files.ts';
import type { State } from './blueprint.ts';
import { componentModels } from './components.ts';
import {versionBlocks,comparedVersions} from './version-blocks.ts';
export interface ModelUse { model: string; x?: number; y?: number; uvlock?: boolean; weight?: number; transform?: number[]; component?: boolean }
// NbtUtils.readBlockState starts with the registered default state. These
// defaults are from the supported Create versions, not placement heuristics.
// Vanilla tables are the default-state columns of misode/mcmeta <version>-summary/blocks/data.json.
// Independent dumps of these two builds are identical, including propertyless blocks.
const createByBuild:Record<string,Record<string,Record<string,string>>>={
  '1.20.1/6.0.8':createDefaults,
  '1.21.1/6.0.10':createDefaults,
};
const vanillaByVersion:Record<string,Record<string,Record<string,string>>>=vanillaDefaults;
const modelDefaults:Record<string,Record<string,string>>={
  'minecraft:ochre_froglight':{axis:'y'},
  'minecraft:pearlescent_froglight':{axis:'y'},
  'minecraft:verdant_froglight':{axis:'y'},
  'minecraft:lantern':{hanging:'false'},
  'minecraft:soul_lantern':{hanging:'false'},
  // MetalScaffoldingBlock inherits the vanilla ScaffoldingBlock constructor in both profiles.
  'create:andesite_scaffolding':{bottom:'false'},
  'create:brass_scaffolding':{bottom:'false'},
  'create:copper_scaffolding':{bottom:'false'},
  'create:metal_girder':{axis:'y',x:'false',z:'false',top:'false',bottom:'false',waterlogged:'false'},
  'create:andesite_ladder':{waterlogged:'false'},
  'minecraft:smoker':{lit:'false'},
  'minecraft:barrel':{open:'false',facing:'north'},
  'farmersdelight:cooking_pot':{facing:'north',support:'none'},
  'minecraft:stone_button':{powered:'false'},
  'create:framed_glass_door':{visible:'true'},
  'create:track':{turn:'false',waterlogged:'false'},
  'create:contraption_controls':{open:'false',virtual:'false',waterlogged:'false'},
  'create:large_water_wheel':{extension:'false'},
  'create:smart_chute':{powered:'true'},
  'create:basin':{facing:'down'},
  'create:packager':{linked:'false',powered:'false'},
  'create:pulse_timer':{facing:'north',powered:'false',powering:'false',inverted:'false'},
  'create:redstone_requester':{axis:'x',powered:'false'},
};
export interface Element { from: number[]; to: number[]; rotation?: { origin: number[]; axis: string; angle: number; rescale?: boolean }; faces: Record<string, { texture: string; uv?: number[]; rotation?: number; tintindex?: number; cullface?: string }> }
export interface Model { generated?:boolean; display?:Record<string,{rotation?:number[];translation?:number[];scale?:number[]}>; parent?: string; textures?: Record<string, string>; elements?: Element[]; loader?: string; model?: string; flip_v?: boolean; children?: Record<string, Model>; render_type?: string }
export function location(id: string, kind: string, suffix = '.json') { const [ns, path] = id.includes(':') ? id.split(':') : ['minecraft', id]; return `assets/${ns}/${kind}/${path}${suffix}`; }
export function condition(rule: any, props: Record<string, string>): boolean {
  if (!rule) return true;
  return Object.entries(rule).every(([k, v]) => k === 'OR' ? (v as any[]).some(r => condition(r, props)) : k === 'AND' ? (v as any[]).every(r => condition(r, props)) : String(v).split('|').includes(props[k]));
}
export function modelsFor(state: any, props: Record<string, string>): ModelUse[] {
  const picked: ModelUse[] = []; const add = (v: ModelUse | ModelUse[]) => { if (Array.isArray(v)) { if(v.length) picked.push(v[0]); } else if (v) picked.push(v); };
  if (state.variants) { const match = Object.entries(state.variants).find(([key]) => key === '' || key.split(',').every(part => { const [k, v] = part.split('='); return v.split('|').includes(props[k]); })); if (match) add(match[1] as ModelUse); }
  for (const part of state.multipart ?? []) if (condition(part.when, props)) add(part.apply);
  return picked;
}
const MIB=1024*1024;
/** What the viewer keeps from a jar or export: models, textures, two languages, recipes, item tags and the exporter's tables. */
const keepResource=(name:string,size:number)=>name==='blueprint-viewer/catalog-v2.json'||name==='blueprint-viewer/recipes-v1.json'||recipePath.test(name)||(/SpriteShifts?(?:Registry)?\.class$/i.test(name)&&size<2*MIB)||name==='META-INF/MANIFEST.MF'||name==='blueprint-viewer/defaults.json'||name==='blueprint-viewer/conduction-v1.json'||name==='blueprint-viewer/solid-sides-v1.json'||name==='version.json'||itemTagPath.test(name)||fluidTagPath.test(name)||name==='blueprint-viewer/registry-v1.json'||name==='blueprint-viewer/brewing-v1.json'||/^blueprint-viewer\/fallback\/assets\/[^/]+\/models\/.+\.json$/.test(name)||/^assets\/[^/]+\/(blockstates|models|textures)\//.test(name)&&/\.(json|png|mcmeta|obj|mtl)$/.test(name)||/^assets\/[^/]+\/lang\/(?:en_us|zh_cn)\.json$/.test(name);
/** Kept entries stay compressed until read; archives the reader does not understand are fully unzipped instead. */
async function openArchive(bytes:Uint8Array):Promise<Map<string,Uint8Array|ZipEntry>>{
  let total=0;
  const keep=(name:string,size:number)=>{if(!keepResource(name,size)||size>16*MIB)return false;total+=size;return true;};
  let entries:ZipEntry[]|undefined;
  try{entries=readZip(bytes,keep);}catch{total=0;}
  if(!entries){
    const files=await new Promise<Record<string,Uint8Array>>((resolve,reject)=>unzip(bytes,{filter:f=>keep(f.name,f.originalSize)&&total<=384*MIB},(error,result)=>error?reject(error):resolve(result)));
    if(total>384*MIB)throw new Error('资源解压体积超过限制。');
    return new Map(Object.entries(files));
  }
  if(total>384*MIB)throw new Error('资源解压体积超过限制。');
  return new Map(entries.map(e=>[e.name,e]));
}
export class Resources {
  readonly connectedAtlases=new ResourceAtlasRules();
  private archiveLayouts=new Map<string,Map<string,AtlasLayout>>();
  bindingTargets:BindingTable|null=null;
  catalog?:Catalog; files = new ResourceFiles(); names: Record<string, string> = {}; sources: string[] = []; modelCache = new Map<string, Model>();
  private exportedDefaults=new Map<string,Record<string,string>>();
  private conductionTable=new Map<string,number|Record<string,number>>();
  private solidTable=new Map<string,number|Record<string,number>>();
  conduction(state:State,face?:string){return this.stateBit(this.conductionTable,state,face===undefined?6:sides.indexOf(face));}
  /** Does the block fill this side (exported from the player's own game)? */
  solidSide(state:State,face:string){return this.stateBit(this.solidTable,state,sides.indexOf(face));}
  private stateBit(table:ReadonlyMap<string,number|Record<string,number>>,state:State,bit:number):boolean|undefined {
    const entry=table.get(state.name);
    if(entry===undefined)return;
    const mask=stateValue(entry,state,this.exportedDefaults.get(state.name));
    if(mask===undefined||mask<0||bit<0)return;
    return (mask&(1<<bit))!==0;
  }
  private createBuild?:string;
  /** Item tags from the loaded jars or the world export: later copies add to a tag unless they say replace. */
  private packageTags=new PackageTags();
  readonly isPackageId=(id:string)=>this.packageTags.has(id);
  private fluidTags=new Tags(fluidTagPath);
  /** Every item and fluid id the exporting game had registered; absent for jar-only resources. */
  private registry?:Registry;
  /** The brewing stand table exported from the game (brewing-v1.json); without it the vanilla table in potion-mixing.ts is used. */
  private brewing?:BrewingTable;
  /** Potion colours from the exported brewing table, for icons. */
  get potionColors(){return this.brewing?.colors;}
  private book?:RecipeIndex;private mods?:Set<string>;
  /** Recipe book index over every loaded recipe file, built on first use. */
  /** Mods present: the registry's namespaces in a world export, else those with assets, plus the shared tag namespaces. */
  loadedMods(){if(this.mods)return this.mods;const mods=this.mods=new Set(['minecraft','c','forge','neoforge']);if(this.registry){for(const id of [...this.registry.items,...this.registry.fluids])mods.add(id.slice(0,id.indexOf(':')));}else for(const key of this.files.keys()){const m=/^assets\/([^/]+)\//.exec(key);if(m)mods.add(m[1]);}return mods;}
  get catalogTags(){return {itemTags:this.packageTags,fluidTags:this.fluidTags};}
  readonly hasItem=(id:string)=>this.registry?this.registry.items.has(id):this.files.has('assets/'+id.replace(':','/models/item/')+'.json');
  recipeBook(){if(!this.book){const mods=this.loadedMods();const hasItem=this.hasItem;this.book=RecipeIndex.build(this.files,this.packageTags,this.fluidTags,this.registry,mod=>mods.has(mod),read=>[...brewingStandRecipes(hasItem,this.brewing?.mixes),...(mods.has('create')?[...potionMixingRecipes(hasItem,this.brewing?.mixes),...automationRecipes(this.automationInput(read,hasItem))]:[])]);}return this.book;}
  /** What Create's generated recipes need: existing fluids and items, and the serializers it leaves out of automation. */
  private automationInput(recipes:readonly import('./recipe-reader.ts').RecipeEntry[],hasItem:(id:string)=>boolean){
    const fluids=new Set(this.registry?.fluids??[]),items=new Set(this.registry?.items??[]);
    if(!this.registry){for(const r of recipes)for(const s of [...r.inputs.flatMap(sl=>sl.options),...r.outputs])if(!s.tag&&!s.kind)(s.fluid?fluids:items).add(s.id);
      for(const key of this.files.keys()){const m=/^assets\/([^/]+)\/models\/item\/([^/]+)\.json$/.exec(key);if(m)items.add(m[1]+':'+m[2]);}}
    const ignored=new Set<string>();
    for(const path of ['data/create/tags/recipe_serializer/automation_ignore.json','data/create/tags/recipe_serializers/automation_ignore.json'])if(this.files.has(path))try{for(const v of this.json(path).values??[]){const id=typeof v==='string'?v:v?.id;if(typeof id==='string')ignored.add(id);}}catch{}
    return {recipes,fluids,items,hasItem,ignoredSerializers:ignored,brewing:this.brewing?.mixes};
  }
  minecraftVersion?:string; dataVersion?:number;
  recipeSnapshot?:{source:'world'|'client';count:number;skipped:number};
  /** The loaded game export was made on the title screen: it has no recipes, tags or brewing table of a world. */
  exportWithoutRecipes=false;
  private worldRecipes?:ReturnType<typeof readRecipes>;
  private recipeIndex?:ReturnType<typeof readRecipes>;
  recipes(){return this.worldRecipes??(this.recipeIndex??=readRecipes(this.files));}
  async add(buffer: ArrayBuffer, source: string) {
    return (await this.prepareImport(buffer, source))();
  }
  /** Validate all archives in a drop before changing the active instance.
   * Applying a prepared archive reports whether it discarded earlier layers. */
  async prepareImport(buffer: ArrayBuffer, source: string) {
    if (buffer.byteLength > 256 * 1024 * 1024) throw new Error('资源文件超过 256 MB，请拆分资源包。');
    const files=await openArchive(new Uint8Array(buffer));
    const read=(path:string)=>{const v=files.get(path);return v===undefined||v instanceof Uint8Array?v:inflateEntry(v);};
    const {imported,table,solid,recipeInfo,worldRecipes,catalog}=parseManifest(files,read);
    const versionFile=read('version.json');
    const version=versionFile ? JSON.parse(new TextDecoder().decode(versionFile)) : undefined;
    const hasVersion=typeof version?.id==='string'&&Number.isInteger(version.world_version);
    if(imported&&!hasVersion)throw new Error('查看器资源包缺少游戏版本。');
    let createBuild:string|undefined;
    const manifestPath='META-INF/MANIFEST.MF';
    const manifestFile=read(manifestPath);
    if(manifestFile){
      const manifest=new TextDecoder().decode(manifestFile).split(/\r?\n\r?\n/,1)[0];
      const field=(name:string)=>manifest.match(new RegExp('^'+name+': ([^\r\n]+)','m'))?.[1]?.trim();
      if(field('Implementation-Title')==='Create')
        createBuild=field('Built-On-Minecraft')+'/'+field('Implementation-Version');
      files.delete(manifestPath);
    }
    const tags:Record<string,Uint8Array>={};
    for(const path of [...files.keys()])if(itemTagPath.test(path)||fluidTagPath.test(path)){tags[path]=read(path)!;files.delete(path);}
    let registry:Registry|undefined, brewing:BrewingTable|undefined;
    const registryFile=read('blueprint-viewer/registry-v1.json');
    if(registryFile){
      const raw=JSON.parse(new TextDecoder().decode(registryFile));
      if(!Array.isArray(raw?.items)||!Array.isArray(raw?.fluids))throw new Error('查看器注册表清单格式无效。');
      registry={items:new Set(raw.items),fluids:new Set(raw.fluids)};
      files.delete('blueprint-viewer/registry-v1.json');
    }
    const brewingFile=read('blueprint-viewer/brewing-v1.json');
    if(brewingFile){
      brewing=readBrewingTable(JSON.parse(new TextDecoder().decode(brewingFile)));
      if(!brewing)throw new Error('查看器酿造表格式无效。');
      files.delete('blueprint-viewer/brewing-v1.json');
    }
    const namespaces=new Set([...files.keys()].flatMap(k=>k.match(/^assets\/([^/]+)\/blockstates\//)?.slice(1)??[]));
    const paths=new Map<string,AtlasLayout>();
    for (const key of files.keys()){
      if(!key.endsWith('.class'))continue;
      const registrations=literalSpriteLayouts(read(key)!);
      files.delete(key);
      for(const [id,layout] of registrations){
        const [ns,rel]=id.includes(':')?id.split(':'):['',id];
        for(const candidate of ns?[ns]:namespaces){
          const path='assets/'+candidate+'/textures/'+(rel.startsWith('block/')?rel:'block/'+rel)+'.png';
          if(files.has(path))paths.set(path,layout);
        }
      }
    }
    const apply = (freshClient = false) => {
      const replace=!!imported || !!(hasVersion && (freshClient || (this.minecraftVersion && this.minecraftVersion!==version.id)));
      if(replace){
        this.catalog=catalog;this.worldRecipes=undefined;this.recipeSnapshot=undefined;this.exportWithoutRecipes=false;
        this.files.clear();this.packageTags=new PackageTags();this.fluidTags=new Tags(fluidTagPath);
        this.registry=undefined;this.brewing=undefined;this.sources=[];this.archiveLayouts.clear();this.createBuild=undefined;
        this.exportedDefaults.clear();this.conductionTable.clear();this.solidTable.clear();
      }
      if(hasVersion){this.minecraftVersion=version.id;this.dataVersion=version.world_version;}
      if(recipeInfo){this.worldRecipes=worldRecipes;this.recipeSnapshot=recipeInfo;}
      if(imported){this.exportWithoutRecipes=!recipeInfo;this.exportedDefaults=imported;this.conductionTable=table;this.solidTable=solid;}
      if(createBuild)this.createBuild=createBuild;
      if(registry)this.registry=registry;
      if(brewing)this.brewing=brewing;
      this.packageTags.add(tags);this.fluidTags.add(tags);
      for(const [key,stored] of files)this.files.set(key,stored);
      if(paths.size||this.archiveLayouts.has(source)){this.archiveLayouts.delete(source);this.archiveLayouts.set(source,paths);}
      this.bindingTargets=bindingTable(this.catalog,id=>this.files.has(location(id,'blockstates')));
      this.recipeIndex=undefined;this.book=undefined;this.mods=undefined;
      this.sources=[...this.sources.filter(name=>name!==source),source];
      this.modelCache.clear();this.connectedAtlases.rebuild(this,this.archiveLayouts.values());this.updateNames();
      return {replace};
    };
    return Object.assign(apply, { client: !!hasVersion && !imported });
  }
  addLanguage(bytes: Uint8Array) {
    JSON.parse(new TextDecoder().decode(bytes));
    this.files.set('assets/minecraft/lang/zh_cn.json', bytes); this.updateNames();
  }
  private updateNames() {
    this.names = {};
    for (const lang of ['en_us', 'zh_cn']) for (const key of this.files.keys()) if (key.endsWith(`/lang/${lang}.json`)) { try { Object.assign(this.names, this.json(key)); } catch { /* Bad language data must not prevent model viewing. */ } }
    applyCatalogNames(this.names,this.catalog);
    for (const [potion, key] of this.brewing?.names ?? []) this.names[POTION_NAME_KEY+potion] = key;
  }
  json(path: string): any { const bytes = this.files.get(path); if (!bytes) throw new Error(`缺少资源：${path}`); return JSON.parse(new TextDecoder().decode(bytes)); }
  model(id: string, chain: string[] = []): Model {
    if(id==='builtin/entity'||id==='minecraft:builtin/entity')return {};
    if(id==='builtin/generated'||id==='minecraft:builtin/generated')return {generated:true};
    if (chain.includes(id) || chain.length > 32) throw new Error(`模型父级循环：${id}`);
    const cached = this.modelCache.get(id); if (cached) return cached;
    const own = this.json(location(id, 'models')) as Model;
    const parent = own.parent ? this.model(own.parent, [...chain, id]) : {};
    const result = { ...parent, ...own, display:{...parent.display,...own.display}, textures: { ...parent.textures, ...own.textures } }; this.modelCache.set(id, result); return result;
  }
  displayAlias(s:State){
    if(this.files.has(location(s.name,'blockstates')))return;
    // BnB 2.3.5 ChainIdMigrations.BLOCK_RENAMES, display lookup only.
    const aliases:Record<string,string>={'bits_n_bobs:small_flanged_cogwheel_chain':'bits_n_bobs:small_flanged_cogwheel','bits_n_bobs:large_flanged_cogwheel_chain':'bits_n_bobs:large_flanged_cogwheel','bits_n_bobs:small_cogwheel_chain':'create:cogwheel','bits_n_bobs:large_cogwheel_chain':'create:large_cogwheel'};
    const id=aliases[s.name];return id&&this.files.has('assets/bits_n_bobs/blockstates/small_flanged_cogwheel.json')&&this.files.has(location(id,'blockstates'))?id:undefined;
  }
  displayState(s:State,notes?:Set<string>):State{
    let registered:Record<string,string>|undefined;
    if(s.name.startsWith('create:')&&this.createBuild&&(!this.minecraftVersion||this.createBuild.startsWith(this.minecraftVersion+'/')))
      registered=createByBuild[this.createBuild]?.[s.name.slice(7)];
    const defaults=this.exportedDefaults.get(s.name)??registered??(s.name.startsWith('minecraft:')&&this.minecraftVersion ? vanillaByVersion[this.minecraftVersion]?.[s.name.slice(10)] : undefined)??modelDefaults[s.name];
    if(!defaults||Object.keys(defaults).every(k=>s.properties[k]!==undefined))return s;
    notes?.add('省略的状态按游戏注册默认值预览；详情中的属性来自原文件。');
    return {...s,properties:{...defaults,...s.properties}};
  }
  uses(s: State, notes?:Set<string>) {
    const alias=this.displayAlias(s),display=this.displayState(alias?{...s,name:alias}:s,notes),definition=this.json(location(display.name,'blockstates'));
    let base=modelsFor(definition,display.properties);
    // Generated schematics may omit the dry default. Only fill this known
    // property for supported Create blocks; never select an arbitrary variant.
    if(!base.length && display.properties.waterlogged===undefined &&
       (isFunnel(display.name)||['create:belt','create:weighted_ejector'].includes(display.name))){
      base=modelsFor(definition,{...display.properties,waterlogged:'false'});
      if(base.length)notes?.add('蓝图未记录含水状态；按未含水外观显示，原始属性保留。');
    }
    if(!base.length && definition.variants){
      // When the omitted fields cannot change the model, its rotation or its weight,
      // the resource itself determines the appearance even without a mod registry.
      const compatible=Object.entries(definition.variants).filter(([key])=>
        key.split(',').every(part=>{
          const [field,values]=part.split('=');
          const saved=display.properties[field];
          return saved===undefined||values?.split('|').includes(saved);
        }));
      if(compatible.length && compatible.every(([,use])=>JSON.stringify(use)===JSON.stringify(compatible[0][1]))){
        base=modelsFor({variants:{'':compatible[0][1]}},{});
        notes?.add('省略的属性不影响此资源模型的外观。');
      }
    }
    if(!base.length && definition.variants)notes?.add('基础外观没有匹配当前属性的模型；附加部件可能仍然可见。');
    if(display.name==='create:water_wheel'&&base.length){
      const {x,y}=base[0];
      return [...base,{model:'create:block/water_wheel/wheel',x,y,component:true}];
    }
    return [...base,...componentModels(display)];
  }
  name(s: State) { return this.names[`block.${s.name.replace(':', '.')}`] ?? this.names[`block.${(this.displayAlias(s)??s.name).replace(':','.')}`] ?? s.name; }
  versionIssue(s:State):string|undefined {
    if(this.files.has(location(s.name,'blockstates'))||!comparedVersions.includes(this.minecraftVersion??''))return;
    const available=versionBlocks[s.name];
    if(available&&available!==this.minecraftVersion)return `版本不匹配：当前 Minecraft ${this.minecraftVersion} 没有此方块；已确认它存在于 ${available}。保留原始方块，不进行版本转换。`;
  }
  texture(model: Model, ref: string): string {
    const seen = new Set<string>(); while (ref.startsWith('#')) { if (seen.has(ref)) throw new Error('纹理引用循环'); seen.add(ref); const next = model.textures?.[ref.slice(1)]; if (!next) throw new Error(`缺少纹理引用：${ref}`); ref = next; } return location(ref, 'textures', '.png');
  }
}
