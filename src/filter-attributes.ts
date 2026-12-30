import type {Resources} from './resources.ts';

export interface AttributeRules {mode:string;conditions:{text:string;known:boolean}[];note?:string}
const traits=new Set('placeable consumable fluid_container enchanted max_enchanted renamed damaged badly_damaged not_stackable equipable furnace_fuel washable hauntable crushable smeltable smokable blastable compostable'.split(' '));
const tagNames:Record<string,string>={'minecraft:logs':'原木','minecraft:planks':'木板','minecraft:fences':'栅栏','minecraft:saplings':'树苗','minecraft:leaves':'树叶','minecraft:wool':'羊毛','minecraft:flowers':'花','minecraft:coals':'煤炭','minecraft:stone_bricks':'石砖'};
const yes=(n:unknown)=>n===true||n===1;
const location=(v:any):string|undefined=>typeof v==='string'?v:v&&typeof v.Namespace==='string'&&typeof v.Path==='string'?v.Namespace+':'+v.Path:undefined;
const parameterFields:Record<string,string>={added_by:'modId',in_item_group:'group',has_enchant:'enchantId',shulker_fill_level:'level',has_color:'color',has_fluid:'fluidId',has_name:'name',book_author:'author',book_copy:'generation'};
function parameterCondition(key:string,value:any,inverted:boolean,res:Resources):string|undefined{
 let translation=({has_color:'color',shulker_fill_level:'shulker_level'} as Record<string,string>)[key]??key,parameter:string|undefined;
 if(key==='book_copy'&&Number.isInteger(value)&&value>=0)translation='book_copy_'+(['original','first','second'][value]??'tattered');
 else if(key==='has_color'){
  const color=typeof value==='number'?'white orange magenta light_blue yellow lime pink gray light_gray cyan purple blue brown green red black'.split(' ')[value]:value;
  if(typeof color==='string')parameter=res.names['color.minecraft.'+color]??color;
 }else if(key==='shulker_fill_level'&&['empty','partial','full'].includes(value))parameter=res.names['create.item_attributes.shulker_level.'+value]??value;
 else if(key==='added_by'&&typeof value==='string')parameter=({minecraft:'Minecraft 原版',create:'机械动力',create_connected:'创意传动'} as Record<string,string>)[value]??value;
 else if(key==='has_enchant'){const id=location(value);if(id)parameter=res.names['enchantment.'+id.replace(':','.')]??id;}
 else if(key==='has_fluid'){const id=location(value);if(id)parameter=res.names['fluid.'+id.replace(':','.')]??res.names['block.'+id.replace(':','.')]??id;}
 else if(key==='in_item_group'&&typeof value==='string'){
  const id=value.replace('minecraft:',''),alias:Record<string,string>={building_blocks:'buildingBlocks',colored_blocks:'coloredBlocks',natural_blocks:'natural',functional_blocks:'functional',redstone_blocks:'redstone',tools_and_utilities:'tools',combat:'combat',food_and_drinks:'foodAndDrink',ingredients:'ingredients',spawn_eggs:'spawnEggs'};
  parameter=res.names['itemGroup.'+(alias[id]??value.replace(':','.'))]??value;
 }else if((key==='has_name'||key==='book_author')&&typeof value==='string')parameter=value;
 const format=res.names['create.item_attributes.'+translation+(inverted?'.inverted':'')];
 if(!format||parameter===undefined&&!(key==='book_copy'&&Number.isInteger(value)&&value>=0))return;
 return format.replace(/%(?:1\$)?s/g,()=>parameter??'');
}
export function attributeRules(raw:Record<string,any>,res:Resources):AttributeRules{
 const c=raw.components??{},tag=raw.tag??{},mode=c['create:attribute_filter_whitelist_mode']??(['whitelist_disj','whitelist_conj','blacklist'][tag.WhitelistMode??0]);
 const result:AttributeRules={mode:({whitelist_disj:'允许：满足任意一项',whitelist_conj:'允许：满足全部条件',blacklist:'拒绝：满足任意一项'} as Record<string,string>)[mode]??'过滤模式未识别',conditions:[]};
 const entries=c['create:attribute_filter_matched_attributes']??tag.MatchedAttributes;
 if(!Array.isArray(entries)){result.note='属性列表未记录或格式未识别，见原始数据';return result;}
 for(const entry of entries.slice(0,128)){
  if(!entry||typeof entry!=='object'){result.conditions.push({text:'未识别的属性条件',known:false});continue;}
  const a=entry.attribute??entry,inverted=yes(entry.inverted??entry.Inverted);
  let type=a.type??a.attributeId,value=a.value;
  // Create 0.5 saves standard_trait and in_tag; Create 6 Forge saves attributeId.
  if(!type&&a.standard_trait){const trait=Object.keys(a.standard_trait).find(k=>traits.has(k.toLowerCase()));if(trait)type='create:'+trait.toLowerCase();}
  if(!type&&a.in_tag){type='create:in_tag';value=typeof a.in_tag.space==='string'&&typeof a.in_tag.path==='string'?a.in_tag.space+':'+a.in_tag.path:undefined;}
  if(!type)for(const [key,field]of Object.entries(parameterFields)){if(a[key]&&typeof a[key]==='object'){type='create:'+key;value=a[key][field]??a[key].id;break;}}
  if(type==='create:in_tag')value=location(value)??location(a.tag);
  const key=typeof type==='string'&&type.startsWith('create:')?type.slice(7):'';
  if(value===undefined&&parameterFields[key])value=a[parameterFields[key]];
  const template=res.names['create.item_attributes.'+key+(inverted?'.inverted':'')];
  if(traits.has(key)&&template&&!template.includes('%'))result.conditions.push({text:template,known:true});
  else if(key==='in_tag'&&typeof value==='string'){
   const name=tagNames[value],label=(name?name+' ':'')+'#'+value;
   result.conditions.push({text:(inverted?'不属于标签：':'属于标签：')+label,known:true});
  }else {const text=parameterCondition(key,value,inverted,res);result.conditions.push(text?{text,known:true}:{text:(inverted?'相反条件 · ':'')+'未识别属性：'+(typeof type==='string'?type:'见原始数据'),known:false});}
 }
 if(entries.length>128)result.note='其余属性见原始数据';
 return result;
}

/** Resolve translated text components without discarding literal custom names. */
export function localizedText(input:unknown,res:Resources,depth=0):string{
 if(depth>16)return '';
 if(typeof input==='string'){if(depth===0)try{return localizedText(JSON.parse(input),res,depth+1)}catch{/* literal name */}return input.slice(0,2048).replace(/§[0-9a-fk-or]/gi,'');}
 if(Array.isArray(input))return input.slice(0,64).map(v=>localizedText(v,res,depth+1)).join('');
 if(!input||typeof input!=='object')return '';
 const v=input as Record<string,any>;let text=typeof v.text==='string'?v.text:'';
 if(typeof v.translate==='string'){text=res.names[v.translate]??v.fallback??v.translate;let i=0;text=text.replace(/%(?:(\d+)\$)?s|%%/g,(m:string,n:string)=>m==='%'+'%'?'%':localizedText(v.with?.[n?Number(n)-1:i++]??m,res,depth+1));}
 return text+localizedText(v.extra,res,depth+1);
}
