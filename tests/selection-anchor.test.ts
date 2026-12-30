import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from 'three';
import {selectionAnchor,placeSelectionCard} from '../src/selection-anchor.ts';

function camera(){const c=new PerspectiveCamera(45,800/600,.05,1000);c.position.set(.5,.5,8);c.lookAt(.5,.5,.5);c.updateMatrixWorld();return c;}
test('selected cube anchor tracks camera pan, rotation and zoom; offscreen selections are hidden',()=>{
  const c=camera(),a=selectionAnchor([0,0,0],c,800,600)!;
  assert.ok(a.left<400&&a.right>400&&a.top<300&&a.bottom>300);
  c.position.x+=2;c.lookAt(2.5,.5,.5);c.updateMatrixWorld();const pan=selectionAnchor([0,0,0],c,800,600)!;
  assert.ok(pan.right<a.right-100);
  c.position.set(6,5,8);c.lookAt(.5,.5,.5);c.updateMatrixWorld();const rotated=selectionAnchor([0,0,0],c,800,600)!;
  const center=new Vector3(.5,.5,.5).project(c);assert.ok(rotated.left<(center.x+1)*400&&rotated.right>(center.x+1)*400);
  c.position.set(.5,.5,4);c.lookAt(.5,.5,.5);c.updateMatrixWorld();const close=selectionAnchor([0,0,0],c,800,600)!;
  assert.ok(close.right-close.left>a.right-a.left);
  assert.equal(selectionAnchor([100,0,0],c,800,600),undefined);
  assert.equal(selectionAnchor([0,0,10],c,800,600),undefined);
});
test('compact card sits above-right of the cube and stays in view at edges or when expanded',()=>{
  const a={left:300,right:340,top:300,bottom:340,width:800,height:600};
  const normal=placeSelectionCard(a,220,100,50);assert.ok(normal.x>a.right);assert.ok(normal.y+100<a.top);
  for(const anchor of [a,{...a,left:750,right:790},{...a,top:10,bottom:50},{...a,width:300,left:100,right:150}])for(const h of [100,400]){
    const p=placeSelectionCard(anchor,220,h,50);
    assert.ok(p.x>=8&&p.x+220<=anchor.width-8);assert.ok(p.y>=58&&p.y+h<=anchor.height-28);
  }
});
