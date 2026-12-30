import {itemIconSurfaces} from './recipe-boards.ts';
import type {Resources} from './resources.ts';
import type {SavedItem} from './entity-data.ts';

const potionColors:Record<string,number>={water:0x385dc6,awkward:0x385dc6,mundane:0x385dc6,thick:0x385dc6,
  healing:16262179,harming:11101546,poison:8889187,regeneration:13458603,strength:16762624,weakness:4738376,slow_falling:15978425,
  swiftness:3402751,slowness:9154528,leaping:16646020,fire_resistance:16750848,water_breathing:10017472,invisibility:16185078,night_vision:12779366,luck:5882118};

export function savedItemSurfaces(item:Omit<SavedItem,'count'>,res:Resources,context:string,notes:Set<string>){
  const parts=itemIconSurfaces(item.id,res,context);
  for(const part of parts)if(part.texture==='assets/minecraft/textures/item/potion_overlay.png'){
    const color=item.customColor??potionColors[String(item.potion??'minecraft:water').replace(/^minecraft:/,'').replace(/^(long|strong)_/,'')];
    if(Number.isInteger(color))part.color=color&0xffffff;
    else notes.add(`药水颜色未识别：${item.potion}`);
  }
  return parts;
}
