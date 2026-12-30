import type {Block} from './blueprint.ts';

export type EntityPosition=Block['pos'];
export function entityPosition(value:unknown):value is EntityPosition {
  return Array.isArray(value) && value.length===3 && value.every(n=>Number.isFinite(n)&&Math.abs(n)<=16_777_216);
}
export function entityFacing(value:unknown):number {
  if(typeof value!=='number'||!Number.isInteger(value)||value<0||value>5)throw Error('朝向无效');
  return value;
}
export interface SavedItem {id:string;count:number;potion?:string;customColor?:number}
export function savedItem(stack:any):SavedItem|undefined {
  const count=stack?.count??stack?.Count??1;
  if(typeof stack?.id!=='string'||!stack.id.includes(':')||stack.id==='minecraft:air'||!Number.isInteger(count)||count<=0)return;
  const potion=stack.components?.['minecraft:potion_contents'];
  return {id:stack.id,count,potion:potion?.potion??stack.tag?.Potion,customColor:potion?.custom_color??stack.tag?.CustomPotionColor};
}
