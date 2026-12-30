import {entityFacing,savedItem,type EntityPosition,type SavedItem} from './entity-data.ts';

export interface ItemFrame {
  pos:EntityPosition;
  facing:number;
  rotation:number;
  glow:boolean;
  invisible:boolean;
  item?:Omit<SavedItem,'count'>;
}

export function readItemFrame(pos:EntityPosition,n:Record<string,any>):ItemFrame {
  const rotation=n.ItemRotation??0;
  if(!Number.isInteger(rotation))throw Error('物品展示框的旋转角度无效');
  return {pos,facing:entityFacing(n.Facing),rotation:((rotation%8)+8)%8,glow:n.id==='minecraft:glow_item_frame',
    invisible:!!n.Invisible,item:savedItem(n.Item)};
}
