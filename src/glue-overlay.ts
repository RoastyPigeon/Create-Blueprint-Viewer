import {Color,Box3,BoxGeometry,DoubleSide,Group,InstancedMesh,Matrix4,Mesh,MeshBasicMaterial,Ray,Vector3,type Texture} from 'three';
import type {GlueRegion} from './glue.ts';
// Create SuperGlueSelectionHandler: passive / selected AABB outline colors and
// world-space line widths. The highlighted region uses the original glue face texture.
export const GLUE_STYLE={passive:0x4d9162,highlight:0x68c586,thin:1/64,thick:1/16};
export function glueEdges(region:GlueRegion,width:number){
  const result:{center:number[];size:number[]}[]=[];
  for(let axis=0;axis<3;axis++)for(const a of [0,1])for(const b of [0,1]){
    const center=region.min.map((n,i)=>(n+region.max[i])/2),size=[width,width,width];
    for(const [i,end]of [[(axis+1)%3,a],[(axis+2)%3,b]])center[i]=end?region.max[i]:region.min[i];
    size[axis]=region.max[axis]-region.min[axis]+width;result.push({center,size});
  }
  return result;
}
export class GlueOverlay extends Group {
  private geometry=new BoxGeometry(1,1,1);
  private material=new MeshBasicMaterial({color:0xffffff,depthTest:true,depthWrite:false});
  private faceMaterial=new MeshBasicMaterial({color:GLUE_STYLE.highlight,transparent:true,opacity:.5,depthWrite:false,side:DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  private faces:Mesh<BoxGeometry>[]=[];
  private meshes:InstancedMesh[]=[];private regions:GlueRegion[]=[];private hovered=-1;
  constructor(){super();this.visible=false;}
  setRegions(regions:GlueRegion[]){this.reset();this.regions=regions;for(const r of regions){const mesh=new InstancedMesh(this.geometry,this.material,12);mesh.renderOrder=990;this.meshes.push(mesh);this.add(mesh);this.updateRegion(this.meshes.length-1,false);
    const size=r.min.map((n,i)=>r.max[i]-n),g=new BoxGeometry(...size as [number,number,number]),uv=g.getAttribute('uv');
    // Tile in block units instead of stretching one glue icon across the whole box.
    const repeats=[[size[2],size[1]],[size[2],size[1]],[size[0],size[2]],[size[0],size[2]],[size[0],size[1]],[size[0],size[1]]];
    for(let f=0;f<6;f++)for(let i=0;i<4;i++){const k=f*4+i;uv.setXY(k,uv.getX(k)*repeats[f][0],uv.getY(k)*repeats[f][1]);}
    const face=new Mesh(g,this.faceMaterial);face.position.set(...r.min.map((n,i)=>(r.max[i]+n)/2) as [number,number,number]);face.visible=false;face.renderOrder=989;this.faces.push(face);this.add(face);
  } }
  setTexture(texture?:Texture){this.faceMaterial.map=texture??null;this.faceMaterial.needsUpdate=true;}
  private updateRegion(index:number,highlight:boolean){
    const mesh=this.meshes[index],matrix=new Matrix4(),width=highlight?GLUE_STYLE.thick:GLUE_STYLE.thin;
    for(const [i,e]of glueEdges(this.regions[index],width).entries()){
      matrix.makeScale(e.size[0],e.size[1],e.size[2]);matrix.setPosition(...e.center as [number,number,number]);mesh.setMatrixAt(i,matrix);
    }
    // One material is shared; per-instance colors keep each region independent.
    for(let i=0;i<12;i++)mesh.setColorAt(i,new Color(highlight?GLUE_STYLE.highlight:GLUE_STYLE.passive));
    mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor!.needsUpdate=true;mesh.computeBoundingSphere();
  }
  highlight(index:number){if(index===this.hovered)return false;if(this.hovered>=0){this.updateRegion(this.hovered,false);this.faces[this.hovered].visible=false;}this.hovered=index;if(index>=0){this.updateRegion(index,true);this.faces[index].visible=!!this.faceMaterial.map;}return true;}
  hover(ray:Ray){
    let best=Infinity,index=-1;const point=new Vector3();
    if(this.visible)this.regions.forEach((r,i)=>{const box=new Box3(new Vector3(...r.min),new Vector3(...r.max));if(ray.intersectBox(box,point)){const distance=ray.origin.distanceToSquared(point);if(distance<best){best=distance;index=i;}}});
    return this.highlight(index);
  }
  setEnabled(on:boolean){this.visible=on&&this.regions.length>0;if(!this.visible)this.highlight(-1);}
  reset(){for(const m of this.meshes)m.dispose();for(const f of this.faces)f.geometry.dispose();this.clear();this.meshes=[];this.faces=[];this.regions=[];this.hovered=-1;this.visible=false;this.setTexture();}
  dispose(){this.reset();this.geometry.dispose();this.material.dispose();this.faceMaterial.dispose();}
}
