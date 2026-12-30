import {InstancedMesh,MeshBasicMaterial,PerspectiveCamera,Ray,Vector3,type WebGLRenderer} from 'three';
import {referenceImpact} from '../src/kinetic-targets.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {kineticNetworks} from '../src/kinetic-networks.ts';
import {kineticOutline,mergedOutline,selectedAxis,transmissionLines} from '../src/kinetic-paths.ts';
import {KineticOverlay} from '../src/kinetic-overlay.ts';
import type {Blueprint,Block,State} from '../src/blueprint.ts';

type Entry=[Block['pos'],string,Record<string,string>];
function scene(...entries:Entry[]):Blueprint{
  return {name:'传动规则测试',size:[80,80,80],entities:0,warnings:[],palette:entries.map(([,id,properties]):State=>({name:id.includes(':')?id:'create:'+id,properties})),blocks:entries.map(([pos],state)=>({pos,state}))};
}
const shaft=(x:number,y:number,z:number,axis='x'):Entry=>[[x,y,z],'shaft',{axis}];
function sizes(bp:Blueprint){return kineticNetworks(bp).groups.map(g=>g.nodes.length);}
test('aligned shafts join, parallel sides and gaps stay separate; colours stable after reordered NBT',()=>{
  const bp=scene(shaft(2,0,0),shaft(0,0,0),shaft(1,0,0),shaft(0,1,0),shaft(4,0,0));
  assert.deepEqual(sizes(bp),[3,1,1]);const a=kineticNetworks(bp);bp.blocks.reverse();const b=kineticNetworks(bp);
  for(const block of bp.blocks)assert.equal(a.byBlock.get(block)?.index,b.byBlock.get(block)?.index);
  const row=a.groups[0];assert.equal(mergedOutline(row.nodes.map(n=>n.block)).length,12);
  const {shafts:lines}=transmissionLines(row.nodes);
  assert.equal(lines.length,4);assert.deepEqual([...new Set(lines.flat().map(p=>p[0]))].sort((x,y)=>x-y),[0,.5,1.5,2.5,3]);
});
test('gears mesh by axis, size and offset; a closed square retains all four connections',()=>{
  const cog=(x:number,y:number,z:number,axis:string,large=false):Entry=>[[x,y,z],large?'large_cogwheel':'cogwheel',{axis}];
  assert.deepEqual(sizes(scene(cog(1,1,1,'y',true),cog(2,1,2,'y'))),[2]);
  assert.deepEqual(sizes(scene(cog(1,1,1,'y',true),cog(2,1,1,'y'))),[1,1]);
  assert.deepEqual(sizes(scene(cog(1,1,1,'x',true),cog(2,2,1,'y',true))),[2]);
  assert.deepEqual(sizes(scene(cog(1,1,1,'x',true),cog(2,2,1,'x',true))),[1,1]);
  const g=kineticNetworks(scene(cog(0,0,0,'y'),cog(1,0,0,'y'),cog(1,0,1,'y'),cog(0,0,1,'y'))).groups;
  assert.equal(g.length,1);assert.ok(g[0].nodes.every(n=>n.neighbors.length===2));
});
test('meshing gears get one contact mark on the rim, not a centre line',()=>{
  const bp=scene([[1,1,1],'large_cogwheel',{axis:'z'}],[[2,2,1],'cogwheel',{axis:'z'}],[[0,0,1],'cogwheel',{axis:'x'}],[[3,2,1],'cogwheel',{axis:'z'}]);
  const overlay=new KineticOverlay(),slice={axis:1,mode:'all' as const,layer:0};
  const near=(a:number,b:number)=>Math.abs(a-b)<1e-6;
  {
    overlay.update(bp,true,undefined,slice,new Set());
    assert.equal((overlay.getObjectByName('gear-links') as InstancedMesh|undefined)?.count??0,0);
    const mesh=overlay.getObjectByName('gear-contacts') as InstancedMesh;
    assert.equal(mesh.count,2);
    // Large (r≈0.914) to small (0.5): the contact sits ra/(ra+rb) along the diagonal from the large centre.
    const m=mesh.instanceMatrix.array,t=Math.SQRT2-.5;
    const points=[0,1].map(i=>[m[i*16+12],m[i*16+13],m[i*16+14]]);
    assert.ok(points.some(p=>near(p[0],1.5+t/Math.SQRT2)&&near(p[1],1.5+t/Math.SQRT2)&&near(p[2],1.5)));
    assert.ok(points.some(p=>near(p[0],3)&&near(p[1],2.5)));
    overlay.update(bp,true,bp.blocks[0],slice,new Set([bp.blocks[1]]));assert.equal(mesh.count,0);
    overlay.update(bp,true,undefined,{axis:1,mode:'single',layer:1},new Set());assert.equal(mesh.count,0);
  }
  overlay.dispose();
});

test('clutch cutoff, encased gear caps, gearbox faces and speed controller top',()=>{
  const clutch=(powered:string):Entry=>[[1,0,0],'clutch',{axis:'x',powered}];
  assert.deepEqual(sizes(scene(shaft(0,0,0),clutch('false'),shaft(2,0,0))),[3]);
  assert.deepEqual(sizes(scene(shaft(0,0,0),clutch('true'),shaft(2,0,0))),[1,1,1]);
  assert.deepEqual(sizes(scene(shaft(0,1,0),[[1,1,0],'brass_encased_cogwheel',{axis:'x',top_shaft:'true',bottom_shaft:'false'}],shaft(2,1,0))),[1,2]);
  assert.deepEqual(sizes(scene(shaft(0,0,1),[[1,0,1],'gearbox',{axis:'y'}],shaft(1,1,1,'y'),shaft(1,0,0,'z'))),[3,1]);
  assert.deepEqual(sizes(scene([[0,0,0],'rotation_speed_controller',{axis:'x'}],[[0,1,0],'large_cogwheel',{axis:'z'}])),[2]);
});
test('belts join on their run including a slope, only pulleys expose shafts; saved conflicting controllers separate',()=>{
  const belt=(x:number,part:string,z=0):Entry=>[[x,x,z],'belt',{facing:'east',slope:'upward',part}];
  const bp=scene(belt(0,'start'),belt(1,'middle'),belt(2,'end'),shaft(1,1,1,'z'),shaft(2,2,1,'z'));
  assert.deepEqual(sizes(bp),[4,1]);
  for(let i=0;i<3;i++)bp.blocks[i].nbt={type:10,value:{Controller:{type:11,value:new Int32Array([i<2?1:7,3,8])}}};
  assert.deepEqual(sizes(bp),[2,1,2]);
});
test('chain drives require matching chain direction and ends; incomplete addon never bridges shafts',()=>{
  const drive=(z:number,part:string,axis_along_first='false'):Entry=>[[0,0,z],'encased_chain_drive',{axis:'x',part,axis_along_first}];
  assert.deepEqual(sizes(scene(drive(0,'start'),drive(1,'middle'),drive(2,'end'))),[3]);
  assert.deepEqual(sizes(scene(drive(0,'end'),drive(1,'start'))),[1,1]);
  assert.deepEqual(sizes(scene(drive(0,'start'),drive(1,'end','true'))),[1,1]);
  const bp=scene(shaft(0,0,0),[[1,0,0],'new_addon:gear',{axis:'x'}],shaft(2,0,0));
  bp.blocks[1].nbt={type:10,value:{Speed:{type:5,value:0}}};
  const data=kineticNetworks(bp);assert.equal(data.unknown.get('new_addon:gear'),1);assert.equal(data.groups.length,2);
});
test('independent overlay switches keep the full topology through slicing, hiding and clearing',()=>{
  const bp=scene(shaft(0,0,0),shaft(1,0,0),shaft(2,0,0),shaft(5,0,0));
  const overlay=new KineticOverlay(),slice={axis:0,layer:2,mode:'all' as const},hidden=new Set<Block>();
  let marked=overlay.update(bp,true,bp.blocks[0],slice,hidden);assert.equal(marked?.size,3);
  const count=()=>['edges','centers'].reduce((n,name)=>n+((overlay.getObjectByName(name) as import('three').InstancedMesh|undefined)?.count??0),0);
  assert.equal(count(),5);
  overlay.update(bp,true,bp.blocks[0],slice,hidden);assert.equal(count(),5);
  overlay.options.lines=false;marked=overlay.update(bp,true,undefined,slice,hidden);assert.equal(count(),0);assert.equal(marked?.size,4);
  overlay.options.lines=true;overlay.options.highlight=false;hidden.add(bp.blocks[1]);
  marked=overlay.update(bp,true,bp.blocks[0],slice,hidden);assert.equal(marked,undefined);assert.equal(count(),5);
  assert.equal(overlay.shown[0].nodes.length,3);overlay.update(bp,true,bp.blocks[0],{axis:0,layer:0,mode:'single'},hidden);assert.equal(count(),3);
  overlay.reset();assert.equal(overlay.data,undefined);assert.equal(overlay.children.length,0);overlay.dispose();
});


test('machine cog teeth and shaft sockets stay distinct, and pumps do not drive adjoining pipes',()=>{
  for(const id of ['mechanical_pump','mechanical_crafter','display_board']){
    const bp=scene([[1,1,1],id,{facing:'east'}],[[1,2,1],'cogwheel',{axis:'x'}],shaft(2,1,1));
    assert.deepEqual(sizes(bp),[2,1]);
  }
  const bp=scene([[1,0,1],'gantry_shaft',{facing:'east',powered:'true'}],[[1,1,1],'gantry_carriage',{facing:'up',axis_along_first:'true'}]);
  assert.deepEqual(sizes(bp),[2]);
  bp.palette[0].properties.powered='false';assert.deepEqual(sizes(bp),[1,1]);
});

test('shaft outlines follow each rotation axis and stop at gaps',()=>{
 for(const [axis,dim,facing] of [['x',0,'east'],['y',1,'up'],['z',2,'south']] as const){
   for(const [name,radius,properties] of [['shaft',3/16,{axis}],['gantry_shaft',4/16,{facing}]] as const){
     const bp=scene(...[0,1,3].map(n=>{const pos:Block['pos']=[0,0,0];pos[dim]=n;return [pos,name,properties] as Entry;}));
     const nodes=kineticNetworks(bp).groups.flatMap(g=>g.nodes);
     const segments=kineticOutline(nodes,bp);assert.equal(segments.length,24);
     for(const point of segments.flat())for(let d=0;d<3;d++){
       if(d!==dim)assert.equal(Math.abs(point[d]-.5),radius);
     }
     const axisLine=selectedAxis(nodes.find(n=>n.block===bp.blocks[0])!)!;
     assert.equal(axisLine[0][dim],0);assert.equal(axisLine[1][dim],1);
   }
 }
 const bp=scene([[0,0,0],'belt',{slope:'horizontal',part:'middle',facing:'north'}]);
 assert.equal(selectedAxis(kineticNetworks(bp).groups[0].nodes[0]),undefined);
});

test('kinetic picking skips a solid wall, selects the nearest kinetic body and follows camera and visibility',()=>{
  const drill=(z:number):Entry=>[[0,0,z],'mechanical_drill',{facing:'south'}];
  const bp=scene([[0,0,0],'minecraft:stone',{}],drill(1),drill(3),shaft(1,0,1,'y'));
  const o=new KineticOverlay(),slice={axis:2,layer:0,mode:'all' as const},hidden=new Set<Block>();
  const ray=new Ray(new Vector3(.5,.5,-2),new Vector3(0,0,1));
  const reload=(selected?:Block)=>o.update(bp,true,selected,slice,hidden);
  o.options.highlight=false;o.options.consumers=true;reload();assert.equal(o.hit(ray)?.block,bp.blocks[1]);assert.equal(o.markerAt(ray)?.impact,4);
  ray.origin.set(.03,.03,-2);assert.equal(o.markerAt(ray),undefined);
  ray.origin.set(.5,.5,5);ray.direction.set(0,0,-1);reload(bp.blocks[1]);
  assert.equal(o.hit(ray)?.block,bp.blocks[1]);assert.equal(o.markerAt(ray)?.block,bp.blocks[1]);
  ray.origin.x=1.5;assert.equal(o.hit(ray)?.block,bp.blocks[3]);ray.origin.x=.5;
  hidden.add(bp.blocks[2]);reload();assert.equal(o.markerAt(ray)?.block,bp.blocks[1]);
  o.options.consumers=false;reload();assert.equal(o.markerAt(ray),undefined);assert.equal(o.hit(ray)?.block,bp.blocks[1]);
  ray.origin.set(1.05,.5,5);assert.equal(o.hit(ray),undefined);
  ray.origin.x=1.5;assert.equal(o.hit(ray)?.block,bp.blocks[3]);
  o.update(bp,true,undefined,{axis:2,layer:0,mode:'single'},hidden);assert.equal(o.hit(ray),undefined);
  o.update(bp,false,undefined,slice,hidden);assert.equal(o.hit(ray),undefined);o.dispose();
});

test('consumption markers leave through shafts intact and do not mark zero-impact or unknown items',()=>{
 for(const [id,facing,impact] of [['mechanical_press','east',8],['deployer','up',4]] as const){
   const bp=scene(shaft(0,0,0),[[1,0,0],id,{facing,axis_along_first:'true'}],shaft(2,0,0));
   assert.equal(kineticNetworks(bp).groups.length,1);
   assert.equal(referenceImpact(bp.palette[1].name),impact);
 }
 assert.equal(referenceImpact('create:mechanical_arm'),2);assert.equal(referenceImpact('create:shaft'),undefined);
 assert.equal(referenceImpact('addon:mechanical_press'),undefined);
});

test('foreground network masks are independent of edges, focus and consumer markers',()=>{
 const overlay=new KineticOverlay(),camera=new PerspectiveCamera();
 // A drill fed by a shaft (network 1) and a lone drill (network 2).
 const bp=scene([[0,0,1],'mechanical_drill',{facing:'south'}],shaft(0,0,0,'z'),[[3,0,1],'mechanical_drill',{facing:'west'}]);
 const hidden=new Set<Block>();
 const update=(selected?:Block)=>overlay.update(bp,true,selected,{mode:'all',axis:2,layer:0},hidden);
 const passes:string[][]=[];
 let target:unknown=null;
 const renderer={autoClear:true,clearDepth(){},clear(){},getClearAlpha(){return 1;},getClearColor(){},
   setClearColor(){},getRenderTarget(){return target;},setRenderTarget(t:unknown){target=t;},
   getDrawingBufferSize(v:{set(x:number,y:number):void}){v.set(160,90);},render(){
     passes.push(overlay.children.filter(m=>m.visible&&camera.layers.test(m.layers)).sort((a,b)=>a.renderOrder-b.renderOrder).map(m=>m.name));
   }} as unknown as WebGLRenderer;
 const mesh=(name:string)=>overlay.getObjectByName(name) as InstancedMesh;
 const material=(name:string)=>mesh(name).material as MeshBasicMaterial;
 const masks=[['centers','front-depth'],['centers','front-depth']];
 // Overview: no outlines and no stress markers, only the masked centre lines.
 camera.layers.set(3);update();overlay.renderOver(renderer,camera);
 assert.deepEqual(passes,[...masks,['centers']]);
 assert.equal(camera.layers.mask,8);assert.equal(renderer.autoClear,true);assert.equal(target,null);
 assert.equal(overlay.overrideMaterial,null);
 overlay.options.consumers=true;update();passes.length=0;overlay.renderOver(renderer,camera);
 assert.deepEqual(passes,[...masks,['centers'],['back-depth','consumers']]);assert.equal(mesh('consumers').count,2);
 passes.length=0;update(bp.blocks[0]);overlay.renderOver(renderer,camera);
 assert.deepEqual(passes,[['centers'],['back-depth','consumers']]);assert.equal(mesh('consumers').count,1);
 assert.equal(material('consumers').depthTest,true);
 hidden.add(bp.blocks[0]);update();assert.equal(mesh('consumers').count,1);
 hidden.clear();update();assert.equal(mesh('consumers').count,2);
 overlay.options.consumers=false;update();assert.equal(mesh('consumers').count,0);
 overlay.dispose();
});

test('gear symbols follow saved shaft openings, meshes and view filters',()=>{
 const bp=scene([[1,1,1],'millstone',{}],[[2,1,1],'cogwheel',{axis:'y'}],shaft(1,0,1,'y'),[[4,1,1],'mechanical_mixer',{}]);
 const net=kineticNetworks(bp),stone=net.groups[0].nodes.find(n=>n.block===bp.blocks[0])!;
 assert.deepEqual(selectedAxis(stone),[[1.5,1.5,1.5],[1.5,1,1.5]]);
 assert.equal(selectedAxis(net.groups[1].nodes[0]),undefined);
 const {shafts:lines}=transmissionLines(net.groups[0].nodes);
 assert.ok(lines.every(([a,b])=>a[0]===b[0])); // meshing gear rims meet without a fictitious shaft
 const o=new KineticOverlay(),slice={mode:'all' as const,axis:1,layer:1};
 const batch=(name:string)=>o.getObjectByName(name) as InstancedMesh;
 o.update(bp,true,undefined,slice,new Set());assert.equal(batch('gear-discs').count,3);
 o.update(bp,true,bp.blocks[0],slice,new Set([bp.blocks[1]]));
 assert.equal(batch('gear-dashed').count,1);assert.equal(batch('gear-discs').count,1);
 o.options.lines=false;o.update(bp,true,undefined,slice,new Set());assert.equal(batch('gear-dashed').visible,false);o.dispose();
});
