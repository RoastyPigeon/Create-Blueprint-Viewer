import {plain,type Tag} from './nbt.ts';
import {entityPosition,savedItem,type EntityPosition,type SavedItem} from './entity-data.ts';
import {readGlue,type GlueRegion} from './glue.ts';
import {readRecipeBoard,type RecipeBoard} from './recipe-board-data.ts';
import {readItemFrame,type ItemFrame} from './item-frame-data.ts';

export interface DroppedItem {pos:EntityPosition;item:SavedItem;yaw:number}
export interface Minecart {pos:EntityPosition;yaw:number;pitch:number}
export interface BlueprintEntities {
  entities:number;glue:GlueRegion[];recipeBoards:RecipeBoard[];itemFrames:ItemFrame[];
  droppedItems:DroppedItem[];minecarts:Minecart[];warnings:string[];
}
type Reader=(out:BlueprintEntities,pos:EntityPosition,nbt:Record<string,any>,index:number)=>void;
const frame:Reader=(out,pos,n)=>out.itemFrames.push(readItemFrame(pos,n));
const readers=new Map<string,Reader>([
  ['create:super_glue',(out,pos,n,index)=>out.glue.push(readGlue(pos,n,index))],
  ['create:crafting_blueprint',(out,pos,n,index)=>out.recipeBoards.push(readRecipeBoard(pos,n,index))],
  ['minecraft:item_frame',frame],['minecraft:glow_item_frame',frame],
  ['minecraft:item',(out,pos,n)=>{
    const item=savedItem(n.Item);
    if(!item)throw Error('没有有效的物品或堆叠数量');
    out.droppedItems.push({pos,item,yaw:finiteAngle(n.Rotation?.[0])});
  }],
  ['minecraft:minecart',(out,pos,n)=>{
    out.minecarts.push({pos,yaw:finiteAngle(n.Rotation?.[0]),pitch:finiteAngle(n.Rotation?.[1])});
    if(n.CustomDisplayTile)out.warnings.push(`矿车（${pos.join(', ')}）含自定义展示方块，当前仅显示车体。`);
  }]
]);
function finiteAngle(value:unknown){return typeof value==='number'&&Number.isFinite(value)?value:0;}

export function readBlueprintEntities(list?:Tag):BlueprintEntities {
  const entries=list?.type===9?list.value as Tag[]:[];
  const out:BlueprintEntities={entities:entries.length,glue:[],recipeBoards:[],itemFrames:[],droppedItems:[],minecarts:[],warnings:[]};
  const unknown=new Map<string,{count:number;first?:EntityPosition}>();
  for(const [index,entry] of entries.entries()){
    const fields=entry.type===10?entry.value as Record<string,Tag>:{};
    const data=fields.nbt?.type===10?fields.nbt.value as Record<string,Tag>:{};
    const id=typeof data.id?.value==='string'?data.id.value:'（缺少实体 ID）';
    const pos=plain(fields.pos),reader=readers.get(id);
    if(!reader){
      const group=unknown.get(id)??{count:0};group.count++;
      if(!group.first&&entityPosition(pos))group.first=pos;
      unknown.set(id,group);continue;
    }
    try{
      if(!entityPosition(pos))throw Error('蓝图内的位置无效');
      reader(out,pos,plain(fields.nbt),index);
    }catch(error){out.warnings.push(`第 ${index+1} 个实体 ${id} 尚未显示：${(error as Error).message}。`);}
  }
  for(const [id,{count,first}] of unknown){
    const sample=first?`，例如（${first.join(', ')}）`:'';
    out.warnings.push(`尚未显示实体 ${id}：共 ${count} 个${sample}。`);
  }
  return out;
}
