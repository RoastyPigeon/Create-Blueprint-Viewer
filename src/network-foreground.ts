import * as THREE from 'three';
import type {Block} from './blueprint.ts';
import type {StaticBatch} from './static-batch.ts';
interface InstanceSource{mesh:THREE.InstancedMesh;shown:Block[]}
interface StaticSource{mesh:THREE.Mesh;batch:StaticBatch<{block?:Block}>}
/** A separate depth buffer makes network models visible through unrelated geometry,
 * while retaining normal depth testing within each model and between network members. */
export class NetworkForeground{
 readonly scene=new THREE.Scene();
 strength=1;
 private memberBrightness=1;
 setAppearance(priority:number,brightness:number){
  this.strength=priority;
  if(this.memberBrightness===brightness)return;
  this.memberBrightness=brightness;
  for(const {mesh} of this.instances.values()){
   if(!mesh.visible||!mesh.instanceColor)continue;
   mesh.instanceColor.array.fill(brightness,0,mesh.count*3);
   mesh.instanceColor.needsUpdate=true;
  }
 }
 private target?:THREE.WebGLRenderTarget;
 private composite?:THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>;
 private screen=new THREE.Scene();
 private screenCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
 private size=new THREE.Vector2();
 private clearColor=new THREE.Color();
 private instances=new Map<THREE.InstancedMesh,{mesh:THREE.InstancedMesh;blocks:Block[]}>();
 private statics=new Map<THREE.Mesh,{mesh:THREE.Mesh;batch:StaticSource['batch']}>();
 private active:THREE.Mesh[]=[];
 private covered:THREE.Mesh[]=[];
 private partly:{mesh:THREE.Mesh;rest:THREE.BufferGeometry}[]=[];
 /** Runs the base draw without the models this layer repaints whole anyway (opaque, at full strength, own depth buffer). */
 drawBase(preserveWorldDepth:boolean,draw:()=>void){
  const skip=this.strength===1&&!preserveWorldDepth?this.covered.filter(m=>m.visible):[];
  const swap=this.strength===1&&!preserveWorldDepth?this.partly.map(p=>({...p,full:p.mesh.geometry})):[];
  try{for(const m of skip)m.visible=false;for(const s of swap)s.mesh.geometry=s.rest;draw();}
  finally{for(const m of skip)m.visible=true;for(const s of swap)s.mesh.geometry=s.full;}
 }
 constructor(){const light=new THREE.DirectionalLight(0xffefd8,2);light.position.set(20,40,15);this.scene.add(new THREE.HemisphereLight(0xe8f1ff,0x646c75,2.6),light);}
 update(members:Set<Block>|undefined,instances:InstanceSource[],statics:StaticSource[]){
  for(const mesh of this.active)mesh.visible=false;this.active=[];this.covered=[];this.partly=[];if(!members?.size)return;
  const matrix=new THREE.Matrix4(),tint=new THREE.Color().setScalar(this.memberBrightness);
  for(const source of instances){
   const selected=source.shown.flatMap((block,i)=>members.has(block)?[{block,i}]:[]);if(!selected.length)continue;
   if(selected.length===source.shown.length&&!(source.mesh.material as THREE.Material).transparent)this.covered.push(source.mesh);
   let entry=this.instances.get(source.mesh);
   if(!entry){const mesh=new THREE.InstancedMesh(source.mesh.geometry,source.mesh.material,source.mesh.instanceMatrix.count);entry={mesh,blocks:[]};this.instances.set(source.mesh,entry);this.scene.add(mesh);}
   entry.blocks=selected.map(s=>s.block);entry.mesh.count=selected.length;
   selected.forEach(({i},j)=>{source.mesh.getMatrixAt(i,matrix);entry!.mesh.setMatrixAt(j,matrix);entry!.mesh.setColorAt(j,tint);});
   entry.mesh.instanceMatrix.needsUpdate=true;entry.mesh.instanceColor!.needsUpdate=true;entry.mesh.computeBoundingSphere();entry.mesh.visible=true;this.active.push(entry.mesh);
  }
  for(const source of statics){
   const geometry=source.batch.priorityGeometry(owner=>!!owner.block&&members.has(owner.block));if(!geometry.drawRange.count)continue;
   let entry=this.statics.get(source.mesh);if(!entry){entry={mesh:new THREE.Mesh(geometry,source.mesh.material),batch:source.batch};this.statics.set(source.mesh,entry);this.scene.add(entry.mesh);}
   entry.mesh.visible=true;this.active.push(entry.mesh);
   if(!(source.mesh.material as THREE.Material).transparent)this.partly.push({mesh:source.mesh,rest:source.batch.restGeometry()});
  }
 }
 /** The source mesh is being thrown away. */
 forget(source:THREE.Mesh){
  const a=this.instances.get(source as THREE.InstancedMesh);if(a){a.mesh.removeFromParent();a.mesh.dispose();this.instances.delete(source as THREE.InstancedMesh);}
  const b=this.statics.get(source);if(b){b.mesh.removeFromParent();this.statics.delete(source);}
  this.active=this.active.filter(m=>m!==a?.mesh&&m!==b?.mesh);this.covered=this.covered.filter(m=>m!==source);this.partly=this.partly.filter(p=>p.mesh!==source);
 }
 pick(ray:THREE.Raycaster){return this.pickDetail(ray)?.block;}
 pickDetail(ray:THREE.Raycaster){
  if(this.strength===0||!this.active.length)return;
  this.scene.updateMatrixWorld(true);const hit=ray.intersectObjects(this.active,false)[0];if(!hit)return;
  for(const entry of this.instances.values())if(entry.mesh===hit.object&&hit.instanceId!==undefined)return {block:entry.blocks[hit.instanceId],point:hit.point};
  for(const entry of this.statics.values())if(entry.mesh===hit.object&&hit.faceIndex!=null){const block=entry.batch.priorityOwnerAt(hit.faceIndex)?.block;if(block)return {block,point:hit.point};}
 }
 render(renderer:THREE.WebGLRenderer,camera:THREE.Camera,annotations:THREE.Group,preserveWorldDepth=false){
  if(!this.active.length||this.strength===0)return;
  const autoClear=renderer.autoClear;
  try{
   renderer.autoClear=false;
   if(this.strength===1&&!preserveWorldDepth){renderer.clearDepth();renderer.render(this.scene,camera);}
   else this.blendForeground(renderer,camera);
   // Only markers may be repainted after the world depth was discarded. Rendering
   // the base scene again would paint the walk floor over all non-network blocks.
   renderer.render(annotations,camera);
  }finally{renderer.autoClear=autoClear;}
 }
 private blendForeground(renderer:THREE.WebGLRenderer,camera:THREE.Camera){
  if(!this.target){
   this.target=new THREE.WebGLRenderTarget(1,1,{samples:Math.min(4,renderer.capabilities.maxSamples)});
   const material=new THREE.MeshBasicMaterial({map:this.target.texture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
   this.composite=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
   this.composite.frustumCulled=false;this.screen.add(this.composite);
  }
  renderer.getDrawingBufferSize(this.size);if(this.size.x<1||this.size.y<1)return;this.target.setSize(this.size.x,this.size.y);
  const previous=renderer.getRenderTarget(),alpha=renderer.getClearAlpha();
  renderer.getClearColor(this.clearColor);
  try{
   renderer.setRenderTarget(this.target);renderer.setClearColor(0,0);renderer.clear();renderer.render(this.scene,camera);
  }finally{renderer.setRenderTarget(previous);renderer.setClearColor(this.clearColor,alpha);}
  this.composite!.material.opacity=this.strength;renderer.render(this.screen,this.screenCamera);
 }
 clear(){
  this.target?.dispose();this.target=undefined;
  if(this.composite){this.composite.geometry.dispose();this.composite.material.dispose();this.screen.clear();this.composite=undefined;}
  for(const {mesh}of this.instances.values()){mesh.removeFromParent();mesh.dispose();}for(const {mesh}of this.statics.values())mesh.removeFromParent();this.instances.clear();this.statics.clear();this.active=[];this.covered=[];this.partly=[];}
}
