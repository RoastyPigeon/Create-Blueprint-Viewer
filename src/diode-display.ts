import {PlaneGeometry,Matrix4} from 'three';
import type {Block,State} from './blueprint.ts';import type {Surface} from './model-parts.ts';import {diodeTicks,diodeText} from './machine-config.ts';
export interface ValueLabel{text:string;color:string;outline?:boolean}
// ValueBox adds 5 font units after the slot transform: 0.5 * 5 / 64.
// The slot origin alone (2.6/16) is BELOW the actual panel (3.1/16).
export function diodeDisplay(s:State,b:Block):Surface[]{const ticks=diodeTicks(s,b);if(ticks===undefined)return[];const text=diodeText(ticks),yaw=({south:0,west:90,north:180,east:270}[s.properties.facing]??0)*Math.PI/180,matrix=new Matrix4().makeTranslation(.5,2.6/16+5/128,.5).multiply(new Matrix4().makeRotationY(-yaw)).multiply(new Matrix4().makeRotationX(-Math.PI/2));return[{geometry:new PlaneGeometry(.29,.16).applyMatrix4(matrix),texture:'__diode_value__'+text,valueLabel:{text,color:'#592424'},unlit:true}];}
export function valueCanvas(label:ValueLabel){const canvas=document.createElement('canvas');canvas.width=256;canvas.height=128;const ctx=canvas.getContext('2d')!;ctx.font='bold 86px monospace';ctx.textAlign='center';ctx.textBaseline='middle';if(label.outline){ctx.strokeStyle='#333333';ctx.lineWidth=12;ctx.lineJoin='round';ctx.strokeText(label.text,128,66,242);}ctx.fillStyle=label.color;ctx.fillText(label.text,128,66,242);return canvas;}
