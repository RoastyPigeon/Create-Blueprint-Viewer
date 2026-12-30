import * as THREE from 'three';
// Fade a depth-correct ghost image once, instead of blending every hidden face.
export class GhostComposer{
 private base:THREE.WebGLRenderTarget;private ghosts:THREE.WebGLRenderTarget;
 private scene=new THREE.Scene();private camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
 private material:THREE.ShaderMaterial;private quad:THREE.Mesh;
 constructor(samples=0){
  const target=()=>{const t=new THREE.WebGLRenderTarget(1,1,{depthBuffer:true,samples});t.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);return t;};this.base=target();this.ghosts=target();
  this.material=new THREE.ShaderMaterial({depthTest:true,depthFunc:THREE.AlwaysDepth,depthWrite:true,toneMapped:false,uniforms:{baseColor:{value:this.base.texture},ghostColor:{value:this.ghosts.texture},baseDepth:{value:this.base.depthTexture},ghostDepth:{value:this.ghosts.depthTexture},opacity:{value:.12}},vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',fragmentShader:
   'varying vec2 vUv;uniform sampler2D baseColor;uniform sampler2D ghostColor;uniform sampler2D baseDepth;uniform sampler2D ghostDepth;uniform float opacity;void main(){vec4 base=texture2D(baseColor,vUv);vec4 ghost=texture2D(ghostColor,vUv);gl_FragDepth=texture2D(baseDepth,vUv).r;float foreground=step(texture2D(ghostDepth,vUv).r,texture2D(baseDepth,vUv).r);gl_FragColor=vec4(mix(base.rgb,ghost.rgb,opacity*ghost.a*foreground),base.a);\n#include <colorspace_fragment>\n}'});
  this.quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),this.material);this.quad.frustumCulled=false;this.scene.add(this.quad);
 }
 render(renderer:THREE.WebGLRenderer,base:THREE.Scene,ghosts:THREE.Scene,camera:THREE.Camera,opacity:number){
  const size=renderer.getDrawingBufferSize(new THREE.Vector2());if(size.x<1||size.y<1)return;if(this.base.width!==size.x||this.base.height!==size.y){this.base.setSize(size.x,size.y);this.ghosts.setSize(size.x,size.y);}
  const target=renderer.getRenderTarget(),autoClear=renderer.autoClear,color=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha();
  try{renderer.autoClear=true;renderer.setRenderTarget(this.base);renderer.render(base,camera);
   renderer.setRenderTarget(this.ghosts);renderer.setClearColor(0,0);renderer.render(ghosts,camera);
   this.material.uniforms.opacity.value=opacity;renderer.setClearColor(color,alpha);renderer.setRenderTarget(target);renderer.render(this.scene,this.camera);
  }finally{renderer.setRenderTarget(target);renderer.setClearColor(color,alpha);renderer.autoClear=autoClear;}
 }
 dispose(){this.base.dispose();this.ghosts.dispose();this.material.dispose();this.quad.geometry.dispose();this.scene.clear();}
}
