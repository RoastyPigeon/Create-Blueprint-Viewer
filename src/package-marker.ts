// The little parcel drawn on item routes that carry packages: a box with the direction printed on its four long sides.
import {BoxGeometry,CanvasTexture,Float32BufferAttribute,MeshBasicMaterial,NearestFilter,SRGBColorSpace} from 'three';

export type PackageFace='one'|'both'|'none';
/** A unit box whose four sides along X show the arrow (left half of the texture) pointing to +X; the ends show the plain lid. */
export function packageGeometry(){
  const g=new BoxGeometry(),pos=g.getAttribute('position'),normal=g.getAttribute('normal'),uv:number[]=[];
  for(let i=0;i<pos.count;i++){
    if(Math.abs(normal.getX(i))>.5){uv.push(.5+(pos.getY(i)+.5)/2,pos.getZ(i)+.5);continue;}
    uv.push((pos.getX(i)+.5)/2,(Math.abs(normal.getY(i))>.5?pos.getZ(i):pos.getY(i))+.5);
  }
  g.setAttribute('uv',new Float32BufferAttribute(uv,2));
  return g;
}
/** White where the network colour shows; dark rim and print so the box reads on any colour. */
function texture(face:PackageFace){
  if(typeof document==='undefined')return null;
  const c=document.createElement('canvas');c.width=128;c.height=64;
  const x=c.getContext('2d')!;
  for(const left of [0,64]){
    x.fillStyle='#fff';x.fillRect(left,0,64,64);
    x.strokeStyle='#1a1410';x.lineWidth=8;x.strokeRect(left+3,3,58,58);
  }
  x.fillStyle=x.strokeStyle='#1a1410';
  // Lid: a strip of tape across.
  x.globalAlpha=.55;x.fillRect(64+26,4,12,56);x.globalAlpha=1;
  if(face==='one'){x.fillRect(12,27,24,10);x.beginPath();x.moveTo(30,13);x.lineTo(54,32);x.lineTo(30,51);x.fill();}
  else if(face==='both'){x.fillRect(22,28,20,8);for(const [tip,base] of [[53,36],[11,28]]){x.beginPath();x.moveTo(base,16);x.lineTo(tip,32);x.lineTo(base,48);x.fill();}}
  else{x.globalAlpha=.55;x.fillRect(4,27,56,10);x.globalAlpha=1;}
  const t=new CanvasTexture(c);t.colorSpace=SRGBColorSpace;t.magFilter=NearestFilter;t.generateMipmaps=true;t.anisotropy=4;
  return t;
}
export function packageMaterials():Record<PackageFace,MeshBasicMaterial>{
  const make=(face:PackageFace)=>new MeshBasicMaterial({map:texture(face),depthTest:false,depthWrite:false,toneMapped:false});
  return {one:make('one'),both:make('both'),none:make('none')};
}
