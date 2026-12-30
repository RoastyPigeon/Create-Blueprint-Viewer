import {BufferGeometry,Color,Float32BufferAttribute,type InstancedMesh,type Material,type Mesh} from 'three';
import type {Block} from './blueprint.ts';
import {networksForSelection,type StorageNetwork} from './storage-networks.ts';
export const UNRELATED_BRIGHTNESS=.065;
export const backgroundAtStrength=(strength:number)=>UNRELATED_BRIGHTNESS+(1-UNRELATED_BRIGHTNESS)*(1-strength);
export interface HighlightLevels {dark:number;bright:number}
export function highlightTones({dark,bright}:HighlightLevels){
 const background=backgroundAtStrength(dark);
 return {background,member:background+(1-background)*bright,priority:dark*bright};
}
export function emphasizedBlocks(networks:StorageNetwork[],selected:Block|undefined,enabled:boolean,slot?:string):Set<Block>|undefined{
 return enabled?new Set(networksForSelection(networks,selected,slot).flatMap(n=>n.blocks)):undefined;
}
export function networkBrightness(block:Block|undefined,members:Set<Block>|undefined,background=UNRELATED_BRIGHTNESS,member=1){return !members?1:block&&members.has(block)?member:background;}
const emissionTinted=new WeakSet<Material>();
export function tintEmission(material:Material){
 if(emissionTinted.has(material)||!('emissive' in material)||(material.emissive as Color).getHex()===0)return;
 emissionTinted.add(material);const previous=material.onBeforeCompile,cacheKey=material.customProgramCacheKey();
 material.onBeforeCompile=function(shader,renderer){previous.call(this,shader,renderer);shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )\ntotalEmissiveRadiance *= vColor.rgb;\n#endif');};
 material.customProgramCacheKey=()=>cacheKey+'|network-emissive-v1';material.needsUpdate=true;
}
export function tintInstances(mesh:InstancedMesh,blocks:Block[],members:Set<Block>|undefined,background=UNRELATED_BRIGHTNESS,member=1){
 if(!members&&!mesh.instanceColor)return;
 const first=!mesh.instanceColor,color=new Color();blocks.forEach((block,i)=>{const value=networkBrightness(block,members,background,member);mesh.setColorAt(i,color.setRGB(value,value,value));});
 if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
 for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){tintEmission(material);if(first)material.needsUpdate=true;}
}
export function enableVertexColors(mesh:Mesh){for(const material of (Array.isArray(mesh.material)?mesh.material:[mesh.material]) as (Material&{vertexColors:boolean})[]){tintEmission(material);if(!material.vertexColors){material.vertexColors=true;material.needsUpdate=true;}}}
/** The same buffers with white vertex colours added. A material once used for dimming keeps reading vertex colours,
 * and a mesh that has none would be drawn black. The source stays as it is, so it can still be merged with others. */
export function withVertexColors(source:BufferGeometry){
 const g=new BufferGeometry();g.setIndex(source.index);
 for(const [name,attribute] of Object.entries(source.attributes))g.setAttribute(name,attribute);
 if(!g.hasAttribute('color'))g.setAttribute('color',new Float32BufferAttribute(new Float32Array(source.getAttribute('position').count*3).fill(1),3));
 return g;
}
const geometryColors=new WeakMap<BufferGeometry,Float32Array>();
export function tintEntity(mesh:Mesh,active:boolean,background=UNRELATED_BRIGHTNESS){const g=mesh.geometry;if(!active&&!geometryColors.has(g))return;
 let original=geometryColors.get(g);if(!original){const count=g.getAttribute('position').count,colors=g.getAttribute('color');original=new Float32Array(count*3).fill(1);if(colors)for(let i=0;i<count;i++)original.set([colors.getX(i),colors.getY(i),colors.getZ(i)],i*3);geometryColors.set(g,original);g.setAttribute('color',new Float32BufferAttribute(original.slice(),3));}
 const attribute=g.getAttribute('color');for(let i=0;i<original.length;i++)attribute.array[i]=original[i]*(active?background:1);attribute.needsUpdate=true;enableVertexColors(mesh);
}
