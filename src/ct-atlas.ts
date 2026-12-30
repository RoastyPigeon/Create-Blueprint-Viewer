import type {BufferGeometry} from 'three';

export function rectangleIndex(c:{left:boolean;right:boolean;up:boolean;down:boolean}){
  return (c.left&&c.right?2:c.left?3:c.right?1:0)+4*(c.up&&c.down?1:c.up?2:c.down?0:3);
}

export function applyAtlasTile(geometry:BufferGeometry,size:number,index:number){
  const uv=geometry.getAttribute('uv'),column=index%size,row=Math.floor(index/size);
  for(let i=0;i<uv.count;i++)uv.setXY(i,(column+uv.getX(i))/size,1-(row+1-uv.getY(i))/size);
}
