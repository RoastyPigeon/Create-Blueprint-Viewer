import {Color,DepthTexture,DoubleSide,EqualDepth,NearestFilter,NoBlending,RedFormat,ShaderMaterial,UnsignedIntType,Vector2,WebGLRenderTarget,type Camera,type Scene,type WebGLRenderer} from 'three';

export const NETWORK_MASK_LAYER=2;

// The network masks and the visible geometry must use exactly the same projection.
const vertex=(tinted=false)=>`
invariant gl_Position;
attribute float networkId;
attribute float symbolKind;
flat varying int vNetwork;
flat varying int vSym;
flat varying vec3 vAnchor;
${tinted ? 'varying vec3 vTint,vNormal,vEye; varying vec3 vCap; flat varying int vKind;' : ''}
void main(){
  vNetwork=int(networkId);vSym=int(symbolKind);
  mat4 transform=modelViewMatrix*instanceMatrix;
  // Gear marks (rings, fills, teeth, contacts) reach past their own cell; occlusion uses the gear centre.
  vec4 centre=projectionMatrix*transform*vec4(0.,0.,0.,1.);
  vAnchor=centre.xyz/centre.w*.5+.5;
  vec4 eye=transform*vec4(position,1.);
  ${tinted ? `
    mat3 m=mat3(instanceMatrix);
    vec3 n=normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
    vNormal=normalMatrix*m*n;vEye=-eye.xyz;vTint=instanceColor;
    vKind=int(symbolKind);
    vCap=vec3(position.xz,abs(normal.y));` : ''}
  gl_Position=projectionMatrix*eye;
}`;
const readId=`
uniform sampler2D firstNetwork;
flat varying int vNetwork;
int nearestId(){
  ivec3 bytes=ivec3(texelFetch(firstNetwork,ivec2(gl_FragCoord.xy),0).rgb*255.0+0.5);
  return bytes.r+(bytes.g<<8)+(bytes.b<<16);
}`;
const clipForeign=readId+`
uniform sampler2D otherDepth;
uniform sampler2D firstDepth;
uniform bool useMask;
flat varying int vSym;
flat varying vec3 vAnchor;
void clipForeignNetwork(){
  if(!useMask)return;
  if(vSym>=2){
    // Sample the projected hub once per symbol position. Sampling at each rim fragment
    // would punch holes where an unrelated block only overlaps a tooth on screen.
    if(any(lessThan(vAnchor.xy,vec2(0.)))||any(greaterThanEqual(vAnchor.xy,vec2(1.))))return;
    ivec2 at=ivec2(vAnchor.xy*vec2(textureSize(firstNetwork,0)));
    ivec3 bytes=ivec3(texelFetch(firstNetwork,at,0).rgb*255.+.5);
    int hubNetwork=bytes.r+(bytes.g<<8)+(bytes.b<<16);
    if(hubNetwork==0)return;
    float foreign=hubNetwork==vNetwork?texelFetch(otherDepth,at,0).r:texelFetch(firstDepth,at,0).r;
    if(vAnchor.z>foreign+0.00000006)discard;
    return;
  }
  int first=nearestId();
  if(first!=0 && first!=vNetwork)discard;
  if(gl_FragCoord.z>texelFetch(otherDepth,ivec2(gl_FragCoord.xy),0).r+0.00000006)discard;
}`;
const colorFragment=clipForeign+`
varying vec3 vTint,vNormal,vEye;
varying vec3 vCap;
flat varying int vKind;
uniform bool blackRim;
uniform float discOpacity;
void main(){
  clipForeignNetwork();
  vec3 n=normalize(vNormal),look=normalize(vEye);
  vec3 color=vTint;
  float alpha=1.;
  if(vKind==3){
    color*=.72+.20*abs(dot(n,look))+.06*n.y;
    alpha=discOpacity;
  }else if(blackRim){
    float facing=abs(dot(n,look));
    float core=smoothstep(.34,.60,facing);
    if(vKind==1 && vCap.z>.99)core*=1.-smoothstep(.36,.48,length(vCap.xy));
    color*=mix(.009,1.,core);
  }
  gl_FragColor=vec4(color,alpha);
  #include <colorspace_fragment>
}`;

export class KineticLineOcclusion{
  private nearest=new WebGLRenderTarget(1,1,{minFilter:NearestFilter,magFilter:NearestFilter,depthTexture:new DepthTexture(1,1,UnsignedIntType)});
  private other=new WebGLRenderTarget(1,1,{format:RedFormat,depthTexture:new DepthTexture(1,1,UnsignedIntType)});
  private uniforms={
    firstNetwork:{value:this.nearest.texture},firstDepth:{value:this.nearest.depthTexture},otherDepth:{value:this.other.depthTexture},useMask:{value:false},
    blackRim:{value:false},discOpacity:{value:1}
  };
  private ids=new ShaderMaterial({
    uniforms:this.uniforms,vertexShader:vertex(),fragmentShader:`flat varying int vNetwork;
      void main(){gl_FragColor=vec4(vec3(vNetwork&255,(vNetwork>>8)&255,(vNetwork>>16)&255)/255.0,1.0);}`,
    blending:NoBlending,side:DoubleSide,toneMapped:false
  });
  private otherDepth=new ShaderMaterial({
    uniforms:this.uniforms,vertexShader:vertex(),
    fragmentShader:readId+'\nvoid main(){if(nearestId()==vNetwork)discard;gl_FragColor=vec4(0.0);}',
    colorWrite:false,blending:NoBlending,side:DoubleSide,toneMapped:false
  });
  readonly lines=new ShaderMaterial({uniforms:this.uniforms,vertexShader:vertex(true),fragmentShader:colorFragment,toneMapped:false});
  // Draw only the closest disc face. Shafts already drawn underneath remain faintly visible.
  readonly discDepth=new ShaderMaterial({
    uniforms:this.uniforms,vertexShader:vertex(),fragmentShader:clipForeign+'\nvoid main(){clipForeignNetwork();gl_FragColor=vec4(0.);}',
    colorWrite:false,toneMapped:false
  });
  readonly discFace=new ShaderMaterial({
    uniforms:this.uniforms,vertexShader:vertex(true),fragmentShader:colorFragment,
    transparent:true,depthFunc:EqualDepth,depthWrite:false,toneMapped:false
  });
  setAppearance(blackRim:boolean,discOpacity:number){
    this.uniforms.blackRim.value=blackRim;
    this.uniforms.discOpacity.value=discOpacity;
  }
  private size=new Vector2();
  private clearColor=new Color();

  prepare(renderer:WebGLRenderer,camera:Camera,scene:Scene,enabled:boolean){
    this.uniforms.useMask.value=enabled;
    if(!enabled)return;
    const target=renderer.getRenderTarget(),layer=camera.layers.mask,override=scene.overrideMaterial;
    const alpha=renderer.getClearAlpha();renderer.getClearColor(this.clearColor);
    if(target)this.size.set(target.width,target.height);else renderer.getDrawingBufferSize(this.size);if(this.size.x<1||this.size.y<1)return;
    this.nearest.setSize(this.size.x,this.size.y);this.other.setSize(this.size.x,this.size.y);
    try{
      camera.layers.set(NETWORK_MASK_LAYER);
      renderer.setRenderTarget(this.nearest);renderer.setClearColor(0,0);renderer.clear(true,true,false);
      scene.overrideMaterial=this.ids;renderer.render(scene,camera);
      renderer.setRenderTarget(this.other);renderer.clearDepth();
      scene.overrideMaterial=this.otherDepth;renderer.render(scene,camera);
    }finally{
      renderer.setRenderTarget(target);renderer.setClearColor(this.clearColor,alpha);
      scene.overrideMaterial=override;camera.layers.mask=layer;
    }
  }
  releaseTargets(){this.nearest.dispose();this.other.dispose();}
  dispose(){this.releaseTargets();this.ids.dispose();this.otherDepth.dispose();this.lines.dispose();this.discDepth.dispose();this.discFace.dispose();}
}
