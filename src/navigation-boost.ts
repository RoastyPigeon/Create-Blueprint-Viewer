import {MOUSE,Vector3,Spherical} from 'three';
interface NavigationControls{connect?:(element:HTMLElement)=>void;object?:{position:Vector3};target?:Vector3;enabled?:boolean;state?:number;rotateSpeed?:number;pan?:(x:number,y:number)=>void;rotateLeft?:(a:number)=>void;rotateUp?:(a:number)=>void;update?:()=>unknown;zoomSpeed:number;panSpeed:number;mouseButtons:{LEFT?:MOUSE|null;RIGHT?:MOUSE|null}}
export const NAVIGATION_BOOST=3;
// Small machines can fit inside a single wheel notch. Slow down on the
// approach, stop short of the surface and never push an already close eye back.
export function editZoomTravel(travel:number,radius:number,surface=Infinity){
 if(travel>=0)return travel;
 const room=Math.max(0,Math.min(radius-1.65,surface-0.85));
  return room ? Math.max(travel,-room*.6) : 0;
}
export function installNavigationBoost(element:HTMLElement,controls:NavigationControls,keyboard:Window=window,onDrag:()=>void=()=>{},handles?:HTMLElement,editSurface?:()=>number|undefined){
 const zoom=controls.zoomSpeed,pan=controls.panSpeed,right=controls.mouseButtons.RIGHT,left=controls.mouseButtons.LEFT,rotate=controls.rotateSpeed??1;let held=false;
 function apply(on:boolean){held=on;controls.zoomSpeed=zoom*(on?NAVIGATION_BOOST:1);const distance=controls.object&&controls.target?controls.object.position.distanceTo(controls.target):32;
  controls.panSpeed=pan*(on?NAVIGATION_BOOST:1)*32/Math.max(.001,distance);
  // OrbitControls normally swaps right-pan to rotate under Ctrl. Its ROTATE
  // mapping swaps back to pan, preserving the user's requested Ctrl+right drag.
  controls.rotateSpeed=rotate*1.3*(on?NAVIGATION_BOOST:1);
  controls.mouseButtons.LEFT=on?MOUSE.PAN:left;
  controls.mouseButtons.RIGHT=on?MOUSE.ROTATE:right;
 }
 const doc=element.ownerDocument;
 let drag:{id:number;button:number;x:number;y:number;handle:boolean;lastX:number;lastY:number;started:boolean}|undefined;
 let suppressClick=false;
 function finish(e?:PointerEvent){
  if(e&&drag?.id!==e.pointerId)return;
  drag=undefined;
 }
 // The document may never receive pointerup after a focus switch or a capture transfer.
 // Reconnecting clears OrbitControls' pointer list without resetting the camera.
 function interrupt(e?:PointerEvent){
  if(!drag||e&&drag.id!==e.pointerId)return;
  const reset=!drag.handle;
  finish();
  if(reset){onDrag();controls.connect?.(element);}
 }
 const keys=new Set<string>();
 const forward=new Vector3(),translation=new Vector3();
 let frame=0,last=0;
 const editing=(target:EventTarget|null)=>!!(target as HTMLElement|null)?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])');
 function stopKeys(){keys.clear();if(frame)keyboard.cancelAnimationFrame(frame);frame=0;}
 function slide(now:number){
  frame=0;
  if(!controls.enabled||!keys.size||editing(doc?.activeElement)){stopKeys();return;}
  const eye=controls.object?.position,target=controls.target;
  if(!eye||!target){stopKeys();return;}
  forward.subVectors(target,eye).y=0;
  if(forward.lengthSq()<1e-18)forward.set(0,0,-1);
  forward.normalize();
  const ahead=Number(keys.has('KeyW'))-Number(keys.has('KeyS'));
  const right=Number(keys.has('KeyD'))-Number(keys.has('KeyA'));
  const up=Number(keys.has('KeyE'))-Number(keys.has('KeyQ'));
  translation.set(forward.x*ahead-forward.z*right,up,forward.z*ahead+forward.x*right);
  if(translation.lengthSq()){
   translation.normalize().multiplyScalar(12*Math.min((now-last)/1000,.05));
   eye.add(translation);target.add(translation);controls.update?.();
  }
  last=now;
  frame=keyboard.requestAnimationFrame(slide);
 }
 const key=(event:KeyboardEvent)=>{
  apply(event.ctrlKey);
  if(event.type==='keyup'){keys.delete(event.code);if(!keys.size)stopKeys();return;}
  if(event.ctrlKey||event.metaKey||event.altKey||editing(event.target)){stopKeys();return;}
  if(!controls.enabled||!['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE'].includes(event.code))return;
  event.preventDefault();keys.add(event.code);
  if(!frame){last=keyboard.performance.now();frame=keyboard.requestAnimationFrame(slide);}
 };
 const blur=()=>{stopKeys();interrupt();apply(false);};
 const down=(e:PointerEvent)=>{
  // The initial camera and target can coincide. Keep native touch pan in
  // screen space and clear any speed multiplier left by a mouse or Ctrl.
  if(e.pointerType==='touch'){controls.panSpeed=pan;return;}
  apply(e.ctrlKey);
  if(e.pointerType!=='mouse'||!controls.enabled||![0,2].includes(e.button)||doc?.pointerLockElement)return;
  if(e.button===2&&e.shiftKey&&!e.ctrlKey&&!e.metaKey)return;
  const handle=e.currentTarget===handles;
  if(handle&&(e.button!==0||!(e.target as HTMLElement).closest('.rate-hit')))return;
  interrupt();
  suppressClick=false;
  if(handle)(e.target as HTMLElement).setPointerCapture(e.pointerId);
  drag={id:e.pointerId,button:e.button,x:e.clientX,y:e.clientY,handle,lastX:e.clientX,lastY:e.clientY,started:false};
 };
 const move=(e:PointerEvent)=>{
  if(e.pointerType==='touch')return;
  apply(e.ctrlKey);
  const active=drag;
  if(!active||active.id!==e.pointerId)return;
  if(!e.buttons||!controls.enabled){interrupt(e);return;}
  if(!active.handle&&controls.state===-1)return;
  const distance=Math.hypot(e.clientX-active.x,e.clientY-active.y);
  // No pointer lock: Chrome shows its "press Esc" banner on every drag, and its first movement after locking can
  // jump by hundreds of pixels and fling the camera away. Right drag pans through OrbitControls as usual.
  const dx=e.clientX-active.lastX,dy=e.clientY-active.lastY;
  if(active.button===0&&controls.object&&controls.target){
   e.stopImmediatePropagation();
   if(!active.started&&distance<=4)return;
   active.started=true;
   if(active.handle)suppressClick=true;
   else onDrag();
   const eye=controls.object.position,scale=2*Math.PI*(controls.rotateSpeed??1)/Math.max(1,element.clientHeight);
   if(e.ctrlKey){
    look.setFromVector3(direction.subVectors(controls.target,eye));
    look.theta-=dx*scale;look.phi+=dy*scale;look.makeSafe();
    controls.target.copy(eye).add(direction.setFromSpherical(look));controls.update?.();
   }else{
    if(dx)controls.rotateLeft?.(dx*scale);
    if(dy)controls.rotateUp?.(dy*scale);
   }
  }
  active.lastX=e.clientX;active.lastY=e.clientY;
 };
 const direction=new Vector3(),look=new Spherical();
 const wheel=(event:WheelEvent)=>{
  if(!event.ctrlKey&&held)apply(false);
  if(!controls.enabled||!controls.object||!controls.target||!controls.update||event.ctrlKey&&!held)return;
  const eye=controls.object.position,target=controls.target;
  direction.subVectors(eye,target);
  const radius=direction.length();if(!radius)return;
  const pixels=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?element.clientHeight:1);
  let travel=pixels*.025*(held?NAVIGATION_BOOST:1);
  const surface=!held&&travel<0?editSurface?.():undefined;
  if(surface!==undefined)travel=editZoomTravel(travel,radius,surface);
  event.preventDefault();event.stopImmediatePropagation();direction.divideScalar(radius);
  if(Math.abs(travel)<.00001)return;
  eye.addScaledVector(direction,travel);
  // Carry the orbit centre forward once the eye reaches it, so zoom can continue through the scene.
  if(radius+travel<1)target.copy(eye).addScaledVector(direction,-1);
  controls.update();
 };
 const click=(e:MouseEvent)=>{
  if(suppressClick&&e.detail>0&&(e.target as HTMLElement).closest('.rate-hit')){
   e.preventDefault();e.stopImmediatePropagation();
  }
  suppressClick=false;
 };
 apply(false);
 const events=new AbortController(),{signal}=events;
 for(const surface of [element,handles]){
  if(!surface)continue;
  const capture={capture:true,signal};
  surface.addEventListener('pointerdown',down,capture);
  surface.addEventListener('pointermove',move,capture);
  surface.addEventListener('pointerup',finish,capture);
  surface.addEventListener('pointercancel',finish,capture);
  surface.addEventListener('lostpointercapture',interrupt,capture);
  surface.addEventListener('wheel',wheel,{...capture,passive:false});
 }
 handles?.addEventListener('click',click,{capture:true,signal});
 keyboard.addEventListener('keydown',key,{signal});
 keyboard.addEventListener('keyup',key,{signal});
 keyboard.addEventListener('blur',blur,{signal});
 return()=>{events.abort();stopKeys();finish();apply(false);controls.panSpeed=pan;controls.rotateSpeed=rotate;};
}
