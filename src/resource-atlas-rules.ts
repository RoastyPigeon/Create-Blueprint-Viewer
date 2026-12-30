import type {State} from './blueprint.ts';
import type {Resources} from './resources.ts';
export type AtlasLayout='omni'|'rectangle'|'cross'|'horizontal'|'vertical'|'horizontal_kryppers';
type PaletteFace='pillar'|'layered'|'cap';
export interface SurfaceRule {target:string;size:number;layout?:AtlasLayout;match:'block'|'axis'|'state'|'facing';columns:boolean;declared:boolean;registered:boolean;paletteFace?:PaletteFace;unresolvedShape?:boolean}
const widths:Record<AtlasLayout,number>={omni:8,rectangle:4,cross:4,horizontal:2,vertical:2,horizontal_kryppers:2};
function dimension(bytes:Uint8Array|undefined){
 if(!bytes||bytes.length<24)return;
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(v.getUint32(0)!==0x89504e47 || v.getUint32(12)!==0x49484452)return;
 return [v.getUint32(16),v.getUint32(20)];
}
export class ResourceAtlasRules {
 private sprites=new Map<string,SurfaceRule>();
 private models=new WeakMap<State,Map<string,SurfaceRule>>();
 rebuild(res:Resources,archives:Iterable<Map<string,AtlasLayout>>){
  const registered=new Map<string,AtlasLayout>();
  for(const archive of archives)for(const [sprite,layout] of archive)registered.set(sprite,layout);
  this.sprites.clear();this.models=new WeakMap();
  for(const key of res.files.keys()){
   if(!key.endsWith('_connected.png'))continue;
   const source=key.replace(/_connected\.png$/,'.png'),base=dimension(res.files.get(source)),target=dimension(res.files.get(key));
   if(!base||!target||!base[0]||base[0]!==base[1]||target[0]!==target[1])continue;
   const size=target[0]/base[0];if(![2,4,8].includes(size))continue;
   // Create's vertical / horizontal / Kryppers layouts all occupy 2x2.
   // Only use a directional layout if the sprite or metadata disambiguates it.
   let layout:AtlasLayout|undefined=size===8?'omni':undefined;
   let match:SurfaceRule['match']='block',explicit=false;
   if(size===2){
    if(/(?:^|\/)vertical_[^/]*\.png$/.test(source))layout='vertical';
   }
   const native=registered.get(source);
   const hasRegistration=!!native && widths[native]===size;
   if(hasRegistration)layout=native;
   if(res.files.has(source+'.mcmeta')){
    try{const declared=res.json(source+'.mcmeta').create_blueprint_viewer?.connected;
     if(declared){
      if(!Object.hasOwn(widths,declared.layout)||widths[declared.layout as AtlasLayout]!==size)continue;
      layout=declared.layout;
      explicit=true;
      if(declared.match==='axis'||declared.match==='state'||declared.match==='facing')match=declared.match;
     }
    }catch{continue;}
   }
   this.sprites.set(source,{target:key,size,layout,match,columns:false,declared:explicit,registered:hasRegistration});
  }
 }
 forState(res:Resources,state:State):Map<string,SurfaceRule>{
  let found=this.models.get(state);if(found)return found;
  found=new Map();this.models.set(state,found);
  if(!this.sprites.size)return found;
  try{
   for(const use of res.uses(state)){
    if(use.component)continue;
    const model=res.model(use.model);
    // Restrict inferred connections to cubes. An explicit per-sprite declaration
    // can opt a static JSON partial model into the same face-level rule.
    const elements=model.elements;
    if(model.loader||!elements?.length)continue;
    const e=elements[0],cube=elements.length===1&&!e.rotation?.angle&&e.from.every(n=>n===0)&&e.to.every(n=>n===16)&&Object.keys(e.faces).length===6;
    for(const element of elements)for(const face of Object.values(element.faces)){
     const path=res.texture(model,face.texture),rule=this.sprites.get(path);
     if(!rule)continue;
     if(!cube&&!rule.declared&&!rule.registered){
      if(!found.has(path))found.set(path,{...rule,unresolvedShape:true});
      continue;
     }
     const column=state.properties.axis!==undefined && (model.parent?.includes('cube_column')??false);
     const profile=path.match(/\/palettes\/stone_types\/(pillar|cap|layered)\/[^/]+_cut_\1\.png$/)?.[1] as PaletteFace|undefined;
     const key=path.slice(path.lastIndexOf('/')+1);
     let layout=rule.layout;
     if(!rule.declared && !rule.registered){
      if(profile==='layered' && rule.size===2)layout='horizontal_kryppers';
      if(profile==='pillar' && rule.size===4)layout='rectangle';
     }
     // Create wooden windows use vertical CT on the side sprite. Restrict this
     // registration to Create's palette path; foreign 2x2 sheets stay ambiguous.
     if(!layout && /assets\/create\/textures\/block\/palettes\/[^/]+_window\.png$/.test(path) && key===state.name.split(':')[1]+'.png')layout='vertical';
     let match=rule.match;
     if(!rule.declared&&match==='block'){
      if(column)match='axis';
      else if(!cube && state.properties.facing)match='facing';
     }
     found.set(path,{...rule,layout,columns:column,paletteFace:rule.declared?undefined:profile,match});
    }
   }
  }catch{/* The main model resolver reports unavailable or invalid resources. */}
  return found;
 }
}

