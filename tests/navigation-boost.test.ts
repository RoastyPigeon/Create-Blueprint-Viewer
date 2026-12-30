import test from 'node:test';import assert from 'node:assert/strict';import {MOUSE,Vector3} from 'three';import {editZoomTravel,installNavigationBoost,NAVIGATION_BOOST} from '../src/navigation-boost.ts';
test('编辑时快滚留在最近表面前，已有近景可原速退出，不限制远处缩放',()=>{
 let radius=9,distance=6;
 for(let i=0;i<30;i++){
  const step=editZoomTravel(-7,radius,distance);
  assert.ok(step<=0);
  radius+=step;distance+=step;
  assert.ok(distance>=.85-1e-9);
 }
 assert.ok(distance<.86);
 assert.equal(editZoomTravel(-2,1.1,0),0);
 assert.equal(editZoomTravel(2,1.1,0),2);
 assert.equal(editZoomTravel(-6,500,100),-6);
});
test('Ctrl triples navigation speeds, preserves right-pan, restores on release/blur and leaves pinch untouched',()=>{
 const windowTarget=new EventTarget(),canvas=new EventTarget(),controls={zoomSpeed:1,panSpeed:1,mouseButtons:{RIGHT:MOUSE.PAN}},cleanup=installNavigationBoost(canvas as unknown as HTMLElement,controls,windowTarget as unknown as Window);
 const send=(target:EventTarget,name:string,fields:Record<string,unknown>)=>target.dispatchEvent(Object.assign(new Event(name),fields));
 send(canvas,'wheel',{ctrlKey:true});assert.equal(controls.zoomSpeed,1); // Browser touchpad pinch has no held Control key.
 send(windowTarget,'keydown',{ctrlKey:true,key:'Control'});assert.equal(controls.zoomSpeed,NAVIGATION_BOOST);assert.equal(controls.panSpeed,NAVIGATION_BOOST);assert.equal(controls.mouseButtons.RIGHT,MOUSE.ROTATE); // OrbitControls swaps ROTATE + Ctrl to PAN.
 send(canvas,'pointerdown',{ctrlKey:true,pointerType:'mouse',button:2});assert.equal(controls.mouseButtons.RIGHT,MOUSE.ROTATE);
 send(windowTarget,'keyup',{ctrlKey:false,key:'Control'});assert.equal(controls.zoomSpeed,1);assert.equal(controls.panSpeed,1);assert.equal(controls.mouseButtons.RIGHT,MOUSE.PAN);
 send(windowTarget,'keydown',{ctrlKey:true});send(windowTarget,'blur',{});assert.equal(controls.panSpeed,1);cleanup();send(windowTarget,'keydown',{ctrlKey:true});assert.equal(controls.zoomSpeed,1);
});
test('失焦和捕获中断只清理未结束的拖动，下一次左键仍能旋转',()=>{
 const win=new EventTarget(),canvas=Object.assign(new EventTarget(),{clientHeight:600});
 let resets=0,rotations=0;
 const controls={enabled:true,state:0,zoomSpeed:1,panSpeed:1,mouseButtons:{LEFT:MOUSE.ROTATE},
  object:{position:new Vector3(0,0,5)},target:new Vector3(),connect:()=>resets++,rotateLeft:()=>rotations++};
 const cleanup=installNavigationBoost(canvas as unknown as HTMLElement,controls,win as unknown as Window);
 const send=(name:string,x=0,buttons=1)=>canvas.dispatchEvent(Object.assign(new Event(name),{
  pointerType:'mouse',pointerId:1,button:0,buttons,clientX:x,clientY:0,ctrlKey:false
 }));
 send('pointerdown');send('pointermove',20);win.dispatchEvent(new Event('blur'));
 send('pointermove',90);send('lostpointercapture');
 assert.equal(rotations,1);assert.equal(resets,1);
 send('pointerdown');send('lostpointercapture');assert.equal(resets,2);
 send('pointerdown');send('pointermove',30);send('pointerup');send('lostpointercapture');
 assert.equal(rotations,2);assert.equal(resets,2);
 cleanup();
});

test('首次触摸按屏幕距离平移，不继承相机初始化或鼠标加速的倍率',()=>{
 const win=new EventTarget(),canvas=new EventTarget();
 const controls={zoomSpeed:1,panSpeed:1,mouseButtons:{RIGHT:MOUSE.PAN},object:{position:new Vector3()},target:new Vector3()};
 const cleanup=installNavigationBoost(canvas as unknown as HTMLElement,controls,win as unknown as Window);
 controls.object.position.set(0,0,8);
 const touch=()=>canvas.dispatchEvent(Object.assign(new Event('pointerdown'),{pointerType:'touch'}));
 touch();assert.equal(controls.panSpeed,1);
 win.dispatchEvent(Object.assign(new Event('keydown'),{ctrlKey:true,key:'Control'}));
 assert.equal(controls.panSpeed,4*NAVIGATION_BOOST);
 touch();assert.equal(controls.panSpeed,1);
 cleanup();
});
