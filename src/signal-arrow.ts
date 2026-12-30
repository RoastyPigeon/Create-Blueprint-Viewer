import {ShaderMaterial} from 'three';

// Project the route tangent into the camera plane. An almost end-on route
// gets a dot (towards us) or a cross (away) instead of an unstable rotation.
export function signalArrowMaterial(){
  return new ShaderMaterial({depthTest:false,depthWrite:false,toneMapped:false,
    vertexShader:`
      varying vec2 mark;
      varying vec3 tint;
      varying float endOn;
      void main(){
        vec4 at=modelViewMatrix*instanceMatrix[3];
        vec3 tangent=normalize(mat3(modelViewMatrix)*instanceMatrix[1].xyz);
        vec2 along=tangent.xy-tangent.z*at.xy/at.z;
        float length2d=length(along);
        endOn=length2d<.09?sign(tangent.z):0.;
        vec2 axis=endOn!=0.?vec2(1.,0.):along/max(length2d,.00001);
        mark=position.xy*2.;
        tint=instanceColor;
        at.xy+=(axis*mark.x+vec2(-axis.y,axis.x)*mark.y)*.16;
        gl_Position=projectionMatrix*at;
      }`,
    fragmentShader:`
      varying vec2 mark;
      varying vec3 tint;
      varying float endOn;
      void main(){
        if(endOn==0.){
          float halfWidth=(1.-mark.x)*.49;
          if(abs(mark.y)>halfWidth)discard;
          gl_FragColor=vec4(abs(mark.y)>halfWidth-.14||mark.x<-.84?tint*.28:tint,1.);
        }else{
          float r=length(mark);if(r>.94)discard;
          bool bright=r>.72||(endOn>0.?r<.31:abs(abs(mark.x)-abs(mark.y))<.14);
          gl_FragColor=vec4(bright?tint:tint*.12,1.);
        }
        #include <colorspace_fragment>
      }`
  });
}
