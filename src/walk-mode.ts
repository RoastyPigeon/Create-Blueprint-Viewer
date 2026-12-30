import {hotbarWheel} from './edit/hotbar-wheel.ts';
import {walkPointer,walkResume} from './scene/walk-capture.ts';
import {editAction,keyLabel as key} from './edit/shortcuts.ts';
import {BoxGeometry,EdgesGeometry,Euler,LineBasicMaterial,LineSegments,Vector3} from 'three';
import type {Viewer} from './renderer.ts';
import {visible,type Block,type State} from './blueprint.ts';
import {walkExit} from './scene/walk-exit.ts';
import {doorHint,isWalkDoor,needsPower,WalkDoors} from './scene/walk-doors.ts';
import {captureView,restoreCamera} from './view-memory.ts';
import {walkFloor} from './edit/walk-floor.ts';
import {walkHelp} from './edit/walk-help.ts';
import type {Vec} from './edit/region.ts';
import {Walker,walkShape} from './walk-physics.ts';

export function installWalk(viewer:Viewer,button:HTMLButtonElement,keep:HTMLInputElement,hint:HTMLElement){
  const canvas=viewer.renderer.domElement,keys=new Set<string>(),look=new Euler(0,0,0,'YXZ');
  const box=new BoxGeometry(.6,1.8,.6),marker=new LineSegments(new EdgesGeometry(box),new LineBasicMaterial({color:0x86e09e,depthTest:false}));
  box.dispose();marker.visible=false;marker.renderOrder=25;viewer.annotations.add(marker);
  const floor=walkFloor(viewer),help=walkHelp(hint,floor.hud);
  let tools:{simulation:()=>ReadonlyMap<Block,State>;guide:ReturnType<typeof import('./edit/placement-guide.ts').placementGuide>;hand:ReturnType<typeof import('./edit/walk-hand.ts').walkHand>;quill:ReturnType<typeof import('./edit/walk-quill.ts').walkQuill>;busy:()=>boolean;enabled:boolean;showHotbar:(on:boolean)=>void;cycleSlot:(step:number)=>void;click:(button:number,shift:boolean,x:number,y:number,base?:Vec)=>void;library:()=>void;changed:()=>void}|undefined;
  let building=false,spectator=false;
  let paused:'library'|'review'|'interrupted'|undefined;
  const owner=new AbortController(),{signal}=owner,capture={signal,capture:true};
  const pointer=walkPointer(canvas,interrupt,signal);
  const exitView=walkExit(viewer,signal),doors=new WalkDoors();
  const lookup=(pos:Vec)=>viewer.blockAt(pos);
  const baseState=(b:Block)=>tools?.simulation().get(b)??viewer.blueprint!.palette[b.state];
  const displayDoors=()=>viewer.setDisplayStates(doors.compose(tools!.simulation(),lookup));
  const prompt=document.createElement('div');
  prompt.className='walk-door-hint';prompt.hidden=true;
  canvas.parentElement!.append(prompt);
  signal.addEventListener('abort',()=>prompt.remove(),{once:true});
  let hasDoors=false,nextDoor=0,doorDirty=true,noticeUntil=0;
  function passage(x:number,y:number){
    if(!hasDoors||building&&(tools?.quill.held||tools?.guide.origin))return;
    const hit=viewer.walkHitAt(x,y);
    if(!hit||!isWalkDoor(baseState(hit.block)))return;
    if(building&&tools?.guide.bindings.target(hit.block,hit.point))return;
    return hit.block;
  }
  function showDoor(text=''){
    prompt.hidden=!text;
    if(prompt.textContent!==text)prompt.textContent=text;
  }
  const showResume=walkResume(canvas.parentElement!,()=>{if(paused==='interrupted')pause()},stop,signal);
  // Hide only while aiming. Do not overwrite the player's saved sidebar preference.
  let previousPanel:string|undefined;
  function aimPanel(){
    if(!building)return;
    tools?.showHotbar(true);
    previousPanel??=document.getElementById('side-handle')?.getAttribute('aria-pressed')??'false';
    window.dispatchEvent(new Event('side-panel-close'));
  }
  const aim=()=>{const r=canvas.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}};
  function refresh(delta:Vec=[0,0,0]){
    if(!building||!saved||!walker)return;
    tools?.hand.hide();
    const change=new Vector3(...delta);
    walker.resetBelow=floor.height-5;
    hasDoors=viewer.blueprint!.palette.some(isWalkDoor);
    if(doors.active){doors.rebase(delta,lookup,baseState);displayDoors()}
    doorDirty=true;
    walker.feet.add(change);walker.spawn.add(change);
    saved.slice.layer=Math.max(0,saved.slice.layer+delta[saved.slice.axis]);
    viewer.camera.position.set(walker.feet.x,walker.eyeY,walker.feet.z);
    viewer.camera.quaternion.setFromEuler(look);viewer.camera.updateProjectionMatrix();
    lastEye.copy(viewer.camera.position);
  }
  function releaseInput(){
    keys.clear();freeClick=undefined;previousSpace=-Infinity;
    pendingX=pendingY=moveX=moveZ=0;
    tools?.hand.setShift(false);tools?.quill.lock(false);
  }
  function interrupt(){
    if(walking&&!paused)pause('interrupted');
  }
  function pause(reason?:typeof paused){
    paused=reason;
    cancelAnimationFrame(frame);
    frame=0;
    if(!reason && walking && walker) startTick();
    showDoor();doorDirty=true;
    releaseInput();
    showResume(reason==='interrupted');
    if(reason)pointer.release();
    if(reason==='interrupted')return;
    if(reason)tools?.showHotbar(false);
    floor.cursor.hidden=!!reason;
    tools?.hand.hide();
    tools?.guide.hide();
    tools?.quill.pause(!!reason);
    if(!reason){
      aimPanel();lookDirty=true;
      void pointer.acquire();
      if(walker&&!locked&&!lockPending)void lockMovement(walker);
    }
    updateHint();
  }
  function toggleTool(){
    if(!walking||!building||!tools||tools.busy()||paused==='interrupted')return;
    tools.hand.hide();
    tools.guide.hide();tools.guide.cancel();
    tools.quill.toggle();
    tools.changed();
    keys.delete('ShiftLeft');keys.delete('ShiftRight');
    if(paused)pause();
    else updateHint();
  }
  function review(open:()=>void){
    if(!walking||!building||paused)return;
    const session=walker;
    pause('review');
    open();
    const dialog=document.querySelector<HTMLDialogElement>('.edit-dialog[open]');
    const resume=()=>{if(walker===session&&walking&&paused==='review')pause(document.hasFocus()&&!document.hidden?undefined:'interrupted')};
    if(dialog)dialog.addEventListener('close',resume,{once:true});else resume();
  }
  function action(e:PointerEvent){
    if(tools?.busy())return;
    if(building&&tools?.quill.held){tools.quill.click(e.button);return}
    const {x,y}=aim();
    if(e.button===2 && !(building&&e.shiftKey)){
      const b=passage(x,y);
      if(b){
        const iron=needsPower(baseState(b));
        if(doors.toggle(b,building,lookup,baseState,()=>!!walker?.insideSolid())){
          displayDoors();
          showDoor(iron?'临时切换铁门 · 游戏中需要红石':'');
        }else showDoor(iron&&building?'铁门需要红石控制':'请退开一点再开关门');
        noticeUntil=performance.now()+(prompt.hidden?150:1600);
        doorDirty=true;
        return;
      }
    }
    if(building)tools?.click(e.button,e.shiftKey,x,y,floor.hit(x,y));
  }
  let saved:ReturnType<typeof captureView>|undefined,walker:Walker|undefined,walking=false,spot:Vector3|undefined;
  let frame=0,last=0;
  let originalFov=45,moveX=0,moveZ=0;
  let previousSpace=-Infinity;
  // Keep only a few seconds of numbers. Never read back pixels or log per frame.
  const samples:{at:number;pos:string;back:number;camera:number;turn:number;rejected:number;ms:number}[]=[];
  const lastEye=new Vector3();
  let diagnostics='',sampleAt=0,back=0,cameraShift=0,turn=0,frameMs=0,lastYaw=0,rejected=0;
  function recordSample(now:number){
    samples.push({at:now,pos:walker!.feet.toArray().map(n=>n.toFixed(1)).join('/'),back,camera:cameraShift,turn,rejected,ms:frameMs});
    while(samples.length&&samples[0].at<now-6000)samples.shift();
    sampleAt=now;back=cameraShift=turn=frameMs=rejected=0;
  }
  function toggleDiagnostics(){
    if(diagnostics)diagnostics='';
    else if(walker){
      recordSample(performance.now());
      const peak=(key:'back'|'camera'|'turn'|'ms')=>Math.max(...samples.map(s=>s[key]));
      diagnostics='近 6 秒 · '+samples[0].pos+' → '+samples[samples.length-1].pos
        +' · 单帧逆向 '+peak('back').toFixed(2)+' 格 · 镜头偏移 '+peak('camera').toFixed(2)
        +' 格 · 最大转向 '+Math.round(peak('turn')*180/Math.PI)+'° · 最慢帧 '+Math.round(peak('ms'))+' ms · 已过滤鼠标跳变 '+samples.reduce((sum,s)=>sum+s.rejected,0)+' 次';
    }
    updateHint();
  }
  const walkKeys=['KeyW','KeyA','KeyS','KeyD','Space','ShiftLeft','ShiftRight','ControlLeft','ControlRight'];
  const keyboard=(navigator as Navigator & {keyboard?:{lock:(keys:string[])=>Promise<void>;unlock:()=>void}}).keyboard;
  let ownsFullscreen=false,locked=false,lockPending=false;
  const updateHint=()=>{
    const controls=walker?.flying?'飞行中 · 空格上升 · Shift 下降 · 双击空格落下':'WASD 移动 · 空格跳跃 · 双击空格飞行';
    const boost=locked?'Ctrl 加速':lockPending?'正在申请键盘锁定，请先松开 Ctrl':'键盘未锁定，Ctrl＋W 可能关闭页面';
    if(paused==='interrupted')return;
    if(building){
      hint.hidden=true;
      help.show(!walking?'landing':paused?'library':tools?.quill.stage()??'single',
        spectator?'spectator':walker?.flying?'flying':'walking',locked);
      return;
    }
    hint.textContent=diagnostics||controls+' · '+boost+(hasDoors?' · 右键开关门':'')+' · P 移动诊断 · Esc 退出';
  };
  async function lockMovement(session:Walker){
    if(!keyboard?.lock||!document.fullscreenElement)return;
    lockPending=true;updateHint();
    try{
      await keyboard.lock(walkKeys);
      if(walker===session&&walking&&document.fullscreenElement)locked=true;
    }catch{/* The browser may deny keyboard capture. Keep ordinary movement available. */}
    finally{if(walker===session&&walking){lockPending=false;updateHint();}}
  }
  function stop(){
    if(!saved)return;
    showDoor();
    if(doors.active){doors.clear();displayDoors()}
    tools?.showHotbar(false);tools?.guide.set();tools?.hand.reset();tools?.quill.stop();floor.hide();building=false;paused=undefined;spectator=false;
    showResume(false);pointer.release();freeClick=undefined;
    help.hide();
    const keepPosition=walking;
    const original=saved;saved=undefined;walking=false;previousSpace=-Infinity;walker=undefined;keys.clear();spot=undefined;marker.visible=false;
    if(locked||lockPending)keyboard?.unlock();
    locked=false;lockPending=false;
    if(ownsFullscreen&&document.fullscreenElement===document.documentElement)void document.exitFullscreen().catch(()=>{});
    ownsFullscreen=false;
    cancelAnimationFrame(frame);frame=0;
    viewer.controls.enabled=true;viewer.setSlice(original.slice);
    viewer.camera.fov=originalFov;
    if(keepPosition){
      viewer.camera.zoom=original.zoom;viewer.camera.updateProjectionMatrix();
      exitView();
    }else restoreCamera(original,viewer.camera,viewer.controls);
    if(previousPanel!==undefined){
      window.dispatchEvent(new Event(previousPanel==='true'?'side-panel-close':'side-panel-open'));
      previousPanel=undefined;
    }
    keep.disabled=false;button.textContent='漫游';button.setAttribute('aria-pressed','false');hint.hidden=true;viewer.draw();
    tools?.changed();
  }
  function start(){
    if(saved){stop();return;}
    const bp=viewer.blueprint;if(!bp)return;
    building=!!tools?.enabled;if(building)viewer.select();
    floor.update('walk');
    hasDoors=bp.palette.some(isWalkDoor);
    noticeUntil=nextDoor=0;doorDirty=true;
    originalFov=viewer.camera.fov;
    saved=captureView(viewer.camera,viewer.controls,viewer.slice,viewer.ghostLayers,viewer.ghostOpacity);
    if(!keep.checked)viewer.setSlice({...viewer.slice,mode:'all'});
    const shapes=new WeakMap<import('./blueprint.ts').State,ReturnType<typeof walkShape>>();
    walker=new Walker((x,y,z)=>{
      if(floor.solid(x,y,z))return [[0,0,0,1,1,1]];
      if(spectator)return [];
      const b=viewer.blockAt([x,y,z]);if(!b||!visible(b.pos,viewer.slice)||viewer.visibility.hidden.has(b))return [];
      const state=doors.current(b,baseState(b));
      let shape=shapes.get(state);if(!shape)shapes.set(state,shape=walkShape(state));return shape;
    });
    walker.resetBelow=floor.height-5;
    if(keyboard?.lock&&!document.fullscreenElement&&document.fullscreenEnabled){
      const session=walker;
      void document.documentElement.requestFullscreen().then(()=>{
        if(walker===session){
          ownsFullscreen=true;
          if(walking&&!lockPending&&!locked)void lockMovement(session);
        }else if(!saved&&document.fullscreenElement===document.documentElement)void document.exitFullscreen().catch(()=>{});
      }).catch(()=>{});
    }
    keep.disabled=true;button.textContent='退出漫游';button.setAttribute('aria-pressed','true');hint.hidden=false;
    tools?.changed();
    if(building)updateHint();
    else hint.textContent='拖动调整视角，左键点方块顶面或虚拟地板上的绿框落脚 · 头顶留两格 · Esc 取消';
    viewer.draw();
  }
  function preview(e:PointerEvent){
    const b=viewer.walkBlockAt(e.clientX,e.clientY);
    const pos=b?.pos??floor.hit(e.clientX,e.clientY);
    spot=pos&&walker?.landing(...pos);marker.visible=!!pos;
    if(pos){marker.material.color.setHex(spot?0x86e09e:0xff685b);marker.position.copy(spot??new Vector3(...pos).add(new Vector3(.5,1,.5))).y+=.9;}
    viewer.draw();
  }
  let pendingX=0,pendingY=0;
  function startTick(){
    if(frame || paused || !walking || !walker)return;
    last=performance.now();
    frame=requestAnimationFrame(tick);
  }
  function tick(now:number){
    frame=0;
    if(paused||!walking||!walker)return;
    const interval=Math.max(0,now-last),elapsed=Math.min(.125,interval/1000);last=now;
    frameMs=Math.max(frameMs,interval);
    cameraShift=Math.max(cameraShift,viewer.camera.position.distanceTo(lastEye));
    // Bound the whole frame as pointer lock can split one discontinuity into many small reports.
    const limit=Math.min(500,Math.max(180,interval*10));
    if(Math.hypot(pendingX,pendingY)>limit)rejected++;
    else if(pendingX||pendingY){
      look.y-=pendingX*.0025;
      look.x=Math.max(-1.55,Math.min(1.55,look.x-pendingY*.0025));
      lookDirty=true;
    }
    pendingX=pendingY=0;
    const angle=look.y-lastYaw;
    turn=Math.max(turn,Math.abs(Math.atan2(Math.sin(angle),Math.cos(angle))));lastYaw=look.y;
    const oldX=walker.feet.x,oldZ=walker.feet.z;
    const x=Number(keys.has('KeyD'))-Number(keys.has('KeyA')),z=Number(keys.has('KeyS'))-Number(keys.has('KeyW'));
    const fast=keys.has('ControlLeft')||keys.has('ControlRight');
    const pace=walker.flying?(fast?18:9):(fast?10:5.6);
    const vertical=Number(keys.has('Space'))-Number(keys.has('ShiftLeft')||keys.has('ShiftRight'));
    const length=Math.max(1,Math.hypot(x,z)),speed=pace/length,steps=Math.max(1,Math.ceil(elapsed*120)),dt=elapsed/steps;
    const targetX=(x*Math.cos(look.y)+z*Math.sin(look.y))*speed;
    const targetZ=(-x*Math.sin(look.y)+z*Math.cos(look.y))*speed;
    const blend=1-Math.exp(-20*dt);
    for(let i=0;i<steps;i++){
      moveX+=(targetX-moveX)*blend;moveZ+=(targetZ-moveZ)*blend;
      if(!x&&!z&&Math.hypot(moveX,moveZ)<.02){moveX=0;moveZ=0;}
      walker.step(moveX*dt,moveZ*dt,dt,vertical*pace);
    }
    const eyeY=walker.eyeY,camera=viewer.camera,pendingLook=lookDirty;
    if(camera.position.x!==walker.feet.x||camera.position.y!==eyeY||camera.position.z!==walker.feet.z||lookDirty){
      camera.position.set(walker.feet.x,eyeY,walker.feet.z);camera.quaternion.setFromEuler(look);viewer.draw();lookDirty=false;
    }
    const moved=camera.position.distanceToSquared(lastEye)>0||!!angle||pendingLook;
    const shift=keys.has('ShiftLeft')||keys.has('ShiftRight');
    if(hasDoors){
      doorDirty ||= moved;
      if(doorDirty && now>=nextDoor && now>=noticeUntil){
        const {x,y}=aim(),b=passage(x,y);
        showDoor(b?doorHint(doors.current(b,baseState(b)),building,shift):'');
        nextDoor=now+90;doorDirty=false;
      }
    }else if(!prompt.hidden)showDoor();
    if(building&&tools){
      tools.guide.tick(now,moved,shift);
      if(!tools.quill.held){
        tools.hand.setShift(shift);
        tools.hand.update(now,moved);
      }
      else if(moved)tools.quill.update();
    }
    lastEye.copy(camera.position);
    if(x||z)back=Math.max(back,-((walker.feet.x-oldX)*targetX+(walker.feet.z-oldZ)*targetZ)/pace);
    if(now-sampleAt>=250)recordSample(now);
    if(!frame && walking && !paused) frame=requestAnimationFrame(tick);
  }
  let lookDirty=true;
  const wheelStep=hotbarWheel();
  document.addEventListener('wheel',e=>{
    if(!walking||paused||!building||!tools||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||!e.deltaY)return;
    if(document.pointerLockElement!==canvas&&e.target!==canvas)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(tools.quill.held){tools.quill.wheel(e.deltaY,e.shiftKey);return}
    if(tools.busy()||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
    const step=wheelStep(e);
    if(step)tools.cycleSlot(step);
  },{...capture,passive:false});
  let freeClick:PointerEvent|undefined;
  canvas.addEventListener('pointerdown',e=>{
    freeClick=undefined;
    if(!walking)return;
    e.stopImmediatePropagation();
    if(paused||(!building&&e.button!==2))return;
    if(document.pointerLockElement===canvas){e.preventDefault();action(e);}
    else freeClick=e;
  },capture);
  canvas.addEventListener('pointercancel',()=>{freeClick=undefined;},capture);
  canvas.addEventListener('pointermove',e=>{
    if(!saved)return;
    if(!walking){if(!e.buttons)preview(e);return;}
    e.stopImmediatePropagation();
    if(freeClick&&Math.hypot(e.clientX-freeClick.clientX,e.clientY-freeClick.clientY)>4)freeClick=undefined;
    if(paused||document.pointerLockElement!==canvas&&e.buttons!==1)return;
    const events=e.getCoalescedEvents?.();
    for(const sample of events?.length?events:[e]){
      const dx=sample.movementX,dy=sample.movementY;
      // A single pointer-lock warp can turn a held forward key almost completely around.
      // Inspect individual reports so a fast turn accumulated during a slow frame still works.
      if(Math.max(Math.abs(dx),Math.abs(dy))>600){rejected++;continue;}
      pendingX+=dx;pendingY+=dy;
    }
  },capture);
  viewer.consumeClick=e=>{
    if(!saved)return false;
    if(walking||e.button!==0||!walker)return true;
    preview(e);if(!spot)return true;
    walker.resetBelow=floor.height-5;
    walking=true;floor.cursor.hidden=false;pendingX=pendingY=0;moveX=moveZ=0;lookDirty=true;
    tools?.changed();
    viewer.camera.fov=70;viewer.camera.zoom=1;viewer.camera.updateProjectionMatrix();
    marker.visible=false;walker.spawn.copy(spot);walker.reset();look.setFromQuaternion(viewer.camera.quaternion,'YXZ');look.x=0;look.z=0;
    samples.length=0;diagnostics='';back=cameraShift=turn=frameMs=rejected=0;lastYaw=look.y;
    lastEye.copy(viewer.camera.position);recordSample(performance.now());
    viewer.controls.enabled=false;updateHint();void lockMovement(walker);
    aimPanel();void pointer.acquire();
    startTick();
    return true;
  };
  window.addEventListener('keydown',e=>{
    if(!saved)return;
    if(document.querySelector('dialog[open]'))return;
    if(e.code==='Escape'){
      // The same key must not also dismiss the enclosing practice or editor.
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat&&!(walking&&building&&tools?.guide.cancel()))stop();
      return;
    }
    if(paused==='interrupted')return;
    const action=building?editAction(e):undefined;
    const typing=e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable]');
    if(action==='walkHelp'&&!e.defaultPrevented&&!typing){
      e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)help.flip();
      return;
    }
    const command=walking?action:undefined;
    if(e.key==='Shift'||command==='box')doorDirty=true;
    if(command==='box'&&!e.defaultPrevented&&!typing){
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat)toggleTool();
      return;
    }
    if(command==='library'&&!typing){
      e.preventDefault();e.stopImmediatePropagation();if(e.repeat)return;
      pause(paused?undefined:'library');
      if(paused)tools?.library();
      return;
    }
    if(paused || e.defaultPrevented)return;
    if(walking&&building&&tools&&!e.altKey){
      const quill=tools.quill;
      if(quill.key(e,command)){e.preventDefault();e.stopImmediatePropagation();return}
      if(quill.adjusting&&e.key==='Shift'){
        e.preventDefault();e.stopImmediatePropagation();quill.lock(true);return;
      }
    }
    if(command==='spectator'){
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat&&walker){
       spectator=!spectator;
       if(!spectator&&walker.insideSolid()){spectator=true;hint.hidden=false;hint.textContent=`请先离开方块内部，再按 ${key('spectator')} 退出穿墙。`;return}
       walker.flying=true;walker.velocity=0;updateHint();
      }return;
    }
    if(walking&&e.code==='KeyP'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){if(!e.repeat)toggleDiagnostics();return;}
    if(!walking||!walkKeys.includes(e.code))return;
    e.preventDefault();e.stopImmediatePropagation();keys.add(e.code);
    if(e.code==='Space'&&!e.repeat&&walker&&!spectator){
      if(e.timeStamp-previousSpace<=300){
        walker.flying=!walker.flying;walker.velocity=0;walker.grounded=false;previousSpace=-Infinity;updateHint();
      }else{
        previousSpace=e.timeStamp;
        if(!walker.flying&&walker.grounded){walker.velocity=8;walker.grounded=false;}
      }
    }
  },capture);
  window.addEventListener('keyup',e=>{
    if(!walking||!walkKeys.includes(e.code))return;
    if(e.key==='Shift')doorDirty=true;
    if(building&&e.key==='Shift'&&!e.shiftKey)tools?.quill.lock(false);
    e.preventDefault();e.stopImmediatePropagation();keys.delete(e.code);
  },capture);
  document.addEventListener('fullscreenchange',()=>{
    if(!document.fullscreenElement&&(ownsFullscreen||locked||lockPending)){
      if(locked||lockPending)keyboard?.unlock();
      ownsFullscreen=locked=lockPending=false;
      interrupt();
    }
  },{signal});
  window.addEventListener('blur',interrupt,{signal});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt()},{signal});
  canvas.addEventListener('pointerup',e=>{
    const down=freeClick;freeClick=undefined;
    if(down&&down.pointerId===e.pointerId&&down.button===e.button&&walking&&!paused&&document.pointerLockElement!==canvas)action(e);
  },capture);
  button.onclick=start;
  function occupies([x,y,z]:Vec){
    if(!walker||spectator||!building)return false;
    const p=walker.feet;
    return Math.abs(x+.5-p.x)<.8-1e-6&&Math.abs(z+.5-p.z)<.8-1e-6&&y+1>p.y+1e-6&&y<p.y+1.8-1e-6;
  }
  return {floor,doors,toggleTool,review,stop,refresh,occupies,attach(t:NonNullable<typeof tools>){tools=t;t.quill.onChange(()=>{if(building&&saved)updateHint()})},get editing(){return building&&walking},get aim(){return building&&walking&&!paused?aim():undefined},get walking(){return walking;},dispose(){viewer.consumeClick=undefined;owner.abort();stop();help.dispose();floor.dispose();button.onclick=null;marker.removeFromParent();marker.geometry.dispose();marker.material.dispose();},get active(){return !!saved;}};
}
