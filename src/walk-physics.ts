import {Vector3} from 'three';
import type {State} from './blueprint.ts';

type Box=[number,number,number,number,number,number];
const cube:Box=[0,0,0,1,1,1];
const facings=['north','east','south','west'];
function half(dir:number,lo:number,hi:number):Box{
  return [[0,lo,0,1,hi,.5],[.5,lo,0,1,hi,1],[0,lo,.5,1,hi,1],[0,lo,0,.5,hi,1]][dir] as Box;
}
export function walkShape(s:State):Box[]{
  const id=s.name,p=s.properties,f=Math.max(0,facings.indexOf(p.facing));
  if(/^minecraft:(air|cave_air|void_air|water|lava|.*torch|redstone_wire|.*rail|grass|short_grass|tall_grass|vine|light)$/.test(id))return [];
  if(id.endsWith('_slab')&&p.type!=='double')return [[0,p.type==='top'?.5:0,0,1,p.type==='top'?1:.5,1]];
  if(id.endsWith('_stairs')){
    const top=p.half==='top',lo=top?0:.5,hi=top?.5:1;
    const boxes:Box[]=[[0,top?.5:0,0,1,top?1:.5,1]],front=half(f,lo,hi);
    const side=half((f+(p.shape?.endsWith('left')?3:1))%4,lo,hi);
    if(p.shape?.startsWith('outer'))boxes.push([Math.max(front[0],side[0]),lo,Math.max(front[2],side[2]),Math.min(front[3],side[3]),hi,Math.min(front[5],side[5])]);
    else{boxes.push(front);if(p.shape?.startsWith('inner'))boxes.push(side);}
    return boxes;
  }
  if(id.endsWith('_fence_gate')){
    if(p.open==='true')return [];
    return f%2===0?[[0,0,.375,1,1.5,.625]]:[[.375,0,0,.625,1.5,1]];
  }
  if(id.endsWith('_door')||id.endsWith('_trapdoor')){
    const hatch=id.endsWith('_trapdoor');
    if(hatch&&p.open!=='true')return p.half==='top'?[[0,.8125,0,1,1,1]]:[[0,0,0,1,.1875,1]];
    const side=(f+(!hatch&&p.open==='true'?(p.hinge==='right'?1:3):2))%4;
    return [([[0,0,0,1,1,.1875],[.8125,0,0,1,1,1],[0,0,.8125,1,1,1],[0,0,0,.1875,1,1]][side]) as Box];
  }
  if(id.endsWith('_bed'))return [[0,0,0,1,9/16,1]];
  if(id.endsWith('_carpet'))return [[0,0,0,1,1/16,1]];
  if(id.endsWith('_fence')||id.endsWith('_wall'))return [[0,0,0,1,1.5,1]];
  return [cube];
}

export class Walker{
  feet=new Vector3();spawn=new Vector3();grounded=false;velocity=0;
  private shape:(x:number,y:number,z:number)=>Box[];
  constructor(shape:(x:number,y:number,z:number)=>Box[]){this.shape=shape;}
  private hits(x:number,y:number,z:number,height=1.8){
    const r=.30,e=1e-6;
    for(let i=Math.floor(x-r);i<=Math.floor(x+r);i++)
      for(let j=Math.floor(y)-1;j<=Math.floor(y+height);j++)
        for(let k=Math.floor(z-r);k<=Math.floor(z+r);k++)
          for(const [a,b,c,d,f,g] of this.shape(i,j,k))
            if(x+r>i+a+e&&x-r<i+d-e&&y+height>j+b+e&&y<j+f-e&&z+r>k+c+e&&z-r<k+g-e)return true;
    return false;
  }
  landing(x:number,y:number,z:number){
    const surfaces=this.shape(x,y,z).filter(b=>b[0]<=.5&&b[3]>=.5&&b[2]<=.5&&b[5]>=.5);
    if(!surfaces.length)return;
    const h=y+Math.max(...surfaces.map(b=>b[4]));
    if(!this.hits(x+.5,h,z+.5,2))return new Vector3(x+.5,h,z+.5);
  }
  insideSolid(){return this.hits(this.feet.x,this.feet.y,this.feet.z)}
  flying=false;
  resetBelow=-5;
  private stepOffset=0;
  get eyeY(){return this.feet.y+1.62-this.stepOffset;}
  reset(){this.stepOffset=0;this.flying=false;this.feet.copy(this.spawn);this.velocity=0;this.grounded=true;}
  step(dx:number,dz:number,dt:number,verticalSpeed=0){
    const p=this.feet;
    this.stepOffset*=Math.exp(-14*dt);
    if(this.stepOffset<.001)this.stepOffset=0;
    for(const [x,z] of [[dx,0],[0,dz]]){
      if(!x&&!z)continue;
      if(!this.hits(p.x+x,p.y,p.z+z)){p.x+=x;p.z+=z;}
      else if(!this.flying&&this.grounded&&!this.hits(p.x,p.y+.5,p.z)&&!this.hits(p.x+x,p.y+.5,p.z+z)){// Raise the collision body immediately, then let the eye catch up.
        let low=0,high=.5;
        for(let i=0;i<8;i++){
          const mid=(low+high)/2;
          if(this.hits(p.x+x,p.y+mid,p.z+z))low=mid;else high=mid;
        }
        p.x+=x;p.z+=z;p.y+=high;this.stepOffset=Math.min(.6,this.stepOffset+high);}
    }
    this.velocity=this.flying?verticalSpeed:Math.max(-16,this.velocity-26*dt);
    const dy=this.velocity*dt;
    if(this.hits(p.x,p.y+dy,p.z)){
      let low=0,high=1;
      for(let i=0;i<12;i++){const mid=(low+high)/2;if(this.hits(p.x,p.y+dy*mid,p.z))high=mid;else low=mid;}
      p.y+=low*dy;this.grounded=!this.flying&&dy<0;this.velocity=0;
    }else{p.y+=dy;this.grounded=false;}
    if(p.y<this.resetBelow)this.reset();
  }
}
