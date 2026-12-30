import {Vector3,type Camera} from 'three';

export interface SelectionAnchor {left:number;right:number;top:number;bottom:number;width:number;height:number}
// Coordinates are local to the canvas, in CSS pixels. Use the selected cube's
// projected bounds so the small card sits outside its upper-right corner.
export function selectionAnchor(pos:number[],camera:Camera,width:number,height:number,size:number[]=[1,1,1]):SelectionAnchor|undefined{
  const center=new Vector3(pos[0]+size[0]/2,pos[1]+size[1]/2,pos[2]+size[2]/2).project(camera);
  if(!Number.isFinite(center.z)||center.z < -1||center.z > 1||width<=0||height<=0)return;
  const points=[];
  for(const x of [0,1])for(const y of [0,1])for(const z of [0,1]){
    const p=new Vector3(pos[0]+x*size[0],pos[1]+y*size[1],pos[2]+z*size[2]).project(camera);
    if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.z < -1||p.z > 1)return;
    points.push({x:(p.x+1)*width/2,y:(1-p.y)*height/2});
  }
  const left=Math.min(...points.map(p=>p.x)),right=Math.max(...points.map(p=>p.x)),top=Math.min(...points.map(p=>p.y)),bottom=Math.max(...points.map(p=>p.y));
  if(right<0||left>width||bottom<0||top>height)return;
  return {left,right,top,bottom,width,height};
}
export function placeSelectionCard(a:SelectionAnchor,w:number,h:number,toolbarBottom:number){
  const gap=8,minY=toolbarBottom+8,maxX=Math.max(gap,a.width-w-gap),maxY=Math.max(minY,a.height-h-28);
  let x=a.right+gap,y=a.top-h-gap;
  if(x>maxX)x=a.left-w-gap;
  if(y<minY)y=a.bottom+gap;
  return {x:Math.max(gap,Math.min(x,maxX)),y:Math.max(minY,Math.min(y,maxY))};
}
