import {BoxGeometry,Color,InstancedMesh,Matrix4,MeshBasicMaterial,Quaternion,Scene,Vector3,type Camera,type ColorRepresentation,type WebGLRenderer} from 'three';
import type {Block} from './blueprint.ts';
import {mergedOutline,type Segment} from './kinetic-paths.ts';

// Shared outline drawing, the way 彩虹调试 draws its borders:
//  1. a group of blocks becomes one merged contour (seams between neighbours vanish);
//  2. each contour edge is a thin box of a fixed width, so lines keep their thickness at any zoom;
//  3. the outlined blocks themselves are written to depth first, so edges on their far side are hidden,
//     while unrelated blocks in front never cover the outline.
// Use OutlineLayer for a self-contained overlay; writeStrokes alone when a view manages its own passes.

// [块] 合并边框
// 负责: 一组方块画成一个外轮廓，固定线宽，背面被自己挡住
// 接入: `OutlineLayer`；自己管绘制顺序的视图用 `writeStrokes`
// 关键词: 边框 轮廓 选中 高亮
export {mergedOutline};
export type {Segment};
export interface Stroke {segments:Segment[];width:number;color:Color}
export interface OutlineBox {min:readonly number[];max:readonly number[]}

/** The twelve edges of an axis-aligned box. */
export function boxSegments(min:readonly number[],max:readonly number[]):Segment[]{
  const out:Segment[]=[];
  for(let axis=0;axis<3;axis++){
    const u=(axis+1)%3,v=(axis+2)%3;
    for(const a of [min[u],max[u]])for(const b of [min[v],max[v]]){
      const from=[0,0,0] as Segment[0],to=[0,0,0] as Segment[1];
      from[u]=to[u]=a;from[v]=to[v]=b;from[axis]=min[axis];to[axis]=max[axis];out.push([from,to]);
    }
  }
  return out;
}

const up=new Vector3(0,1,0);
/** Write strokes into an instanced unit box mesh; returns how many instances were written. */
export function writeStrokes(mesh:InstancedMesh,strokes:readonly Stroke[],each?:(index:number,stroke:Stroke)=>void){
  const a=new Vector3(),b=new Vector3(),dir=new Vector3(),scale=new Vector3(),quat=new Quaternion(),matrix=new Matrix4();
  let i=0;
  for(const stroke of strokes)for(const [from,to] of stroke.segments){
    a.fromArray(from);b.fromArray(to);dir.subVectors(b,a);const len=dir.length();if(len<1e-6)continue;
    quat.setFromUnitVectors(up,dir.divideScalar(len));matrix.compose(a.lerp(b,.5),quat,scale.set(stroke.width,len,stroke.width));
    mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,stroke.color);each?.(i,stroke);i++;
  }
  mesh.count=i;mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
  return i;
}

export class OutlineLayer {
  readonly scene=new Scene();
  private unit=new BoxGeometry();
  private stroke=new MeshBasicMaterial({depthTest:true,depthWrite:false,toneMapped:false});
  // Bodies only fill depth. The offset pushes them back a little, so edges on the near faces still pass.
  private body=new MeshBasicMaterial({colorWrite:false,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
  private strokes?:InstancedMesh;
  private bodies?:InstancedMesh;
  private mesh(current:InstancedMesh|undefined,material:MeshBasicMaterial,count:number,order:number){
    if(current&&current.instanceMatrix.count>=count)return current;
    if(current){current.removeFromParent();current.dispose();}
    const mesh=new InstancedMesh(this.unit,material,Math.max(64,count));mesh.renderOrder=order;mesh.frustumCulled=false;mesh.count=0;this.scene.add(mesh);
    return mesh;
  }
  /** Blocks are merged per entry; boxes (sub-block shapes such as one gauge panel) keep their own twelve edges. */
  static contour(blocks:readonly Block[],boxes:readonly OutlineBox[]=[]):Segment[]{
    return [...(blocks.length?mergedOutline([...blocks]):[]),...boxes.flatMap(b=>boxSegments(b.min,b.max))];
  }
  set(strokes:readonly Stroke[],bodies:readonly OutlineBox[]){
    const count=strokes.reduce((n,s)=>n+s.segments.length,0);
    this.strokes=this.mesh(this.strokes,this.stroke,count,1);writeStrokes(this.strokes,strokes);
    this.bodies=this.mesh(this.bodies,this.body,bodies.length,0);
    const matrix=new Matrix4();
    bodies.forEach((b,i)=>{
      matrix.makeScale(b.max[0]-b.min[0],b.max[1]-b.min[1],b.max[2]-b.min[2]).setPosition((b.min[0]+b.max[0])/2,(b.min[1]+b.max[1])/2,(b.min[2]+b.max[2])/2);
      this.bodies!.setMatrixAt(i,matrix);
    });
    this.bodies.count=bodies.length;this.bodies.instanceMatrix.needsUpdate=true;this.bodies.computeBoundingSphere();
  }
  get empty(){return !this.strokes?.count;}
  /** Edges and depth bodies currently drawn (for tests and diagnostics). */
  get strokeCount(){return this.strokes?.count??0;}
  get bodyCount(){return this.bodies?.count??0;}
  clear(){if(this.strokes)this.strokes.count=0;if(this.bodies)this.bodies.count=0;}
  /** Draw over the finished frame with its own depth: bodies first (depth only), then strokes. */
  render(renderer:WebGLRenderer,camera:Camera){
    if(this.empty)return;
    const auto=renderer.autoClear;
    try{renderer.autoClear=false;renderer.clearDepth();renderer.render(this.scene,camera);}finally{renderer.autoClear=auto;}
  }
  dispose(){this.strokes?.dispose();this.bodies?.dispose();this.scene.clear();this.unit.dispose();this.stroke.dispose();this.body.dispose();}
}
/** Convenience for unit blocks as depth bodies. */
export const blockBoxes=(blocks:Iterable<Block>):OutlineBox[]=>[...blocks].map(b=>({min:b.pos,max:b.pos.map(v=>v+1)}));
export const strokeColor=(c:ColorRepresentation)=>new Color(c);
