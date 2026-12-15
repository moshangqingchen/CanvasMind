// Original, purpose-written shaders. No reference-project source or assets are used.
export const neuralVertexShader = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in float aGroup;
layout(location=2) in float aBrightness;
layout(location=3) in float aPhase;
layout(location=4) in float aSize;
layout(location=5) in float aDepth;
uniform vec2 uResolution;
uniform vec4 uNodes[5];
uniform vec3 uColors[5];
uniform float uTime;
uniform float uDpr;
uniform float uGrowth;
uniform vec4 uHighlights;
uniform float uSelected;
uniform float uKind;
uniform float uDeparture;
uniform float uIntro;
uniform float uLightTheme;
uniform vec2 uPointer;
out vec2 vPosition;
out vec3 vColor;
out float vLight;
out float vPhase;
out float vDepth;
out vec3 vNormal;
vec3 rotate(vec3 p, float a) {
  float c=cos(a),s=sin(a);
  p.xz=mat2(c,-s,s,c)*p.xz;
  p.yz=mat2(.985,-.1725,.1725,.985)*p.yz;
  return p;
}
void main(){
  int group=int(aGroup+.1);
  vec4 node=uNodes[group];
  vec3 p=aPosition;
  if(uKind<.5) {
    p=rotate(p,uTime*.05);
    p*=1.+sin(p.x*7.+p.y*5.+uTime*.18)*cos(p.z*6.-uTime*.13)*.018;
  }
  float perspective=1.+p.z*.13;
  vec2 position=node.xy+p.xy*node.z*perspective;
  if(uKind>1.5&&uKind<2.5) {
    float t=aPosition.x;
    vec2 direction=normalize(node.xy-uNodes[0].xy);
    vec2 start=uNodes[0].xy+direction*uNodes[0].z*.81;
    vec2 end=node.xy-direction*node.z*.58;
    vec2 delta=end-start;
    vec2 normal=normalize(vec2(-delta.y,delta.x));
    float bow = clamp(length(delta)*.1,6.,22.)*(direction.y>0.?1.:-1.);
    position=mix(start,end,t)+normal*sin(t*3.14159265)*(bow+sin(t*6.283+uTime*.65)*2.);
    p.z=0.;
  }
  if(uKind>2.5&&uKind<3.5) position=node.xy+p.xy*node.z*(1.+uDeparture*2.);
  if(uKind>6.5) position=aPosition.xy;
  vPosition=position;
  float selectedFade=uSelected>0.5&&group!=0&&abs(uSelected-float(group))>.5?.55:1.;
  float hover=group==0?0.:uHighlights[group-1];
  float anyHover=min(1.,dot(uHighlights,vec4(1.)));
  float hoverFade=group==0?1.:1.-.68*max(0.,anyHover-hover);
  float hoverBoost=1.+.59*hover;
  float grow=smoothstep(aDepth-.28,aDepth+.15,uGrowth);
  vLight=aBrightness*node.w*selectedFade*hoverFade*hoverBoost*grow*uIntro;
  if(uKind>5.5&&uKind<6.5&&uPointer.x>=0.) vLight*=1.+(1.-smoothstep(0.,120.,distance(position,uPointer)))*.65;
  vColor=uColors[group];
  vPhase=aPhase; vDepth=p.z; vNormal=normalize(p);
  gl_Position=vec4(position/uResolution*vec2(2.,-2.)+vec2(-1.,1.),clamp(-p.z*.2,-.9,.9),1.);
  float pointScale=node.z/(min(uResolution.x,uResolution.y)*(group==0?.22:.052));
  gl_PointSize=max(1.,aSize*uDpr*(1.+p.z*.2)*(uKind<.5 ? 1. : 1.1)*(uLightTheme>.5?1.24:1.)*pointScale);
}`;

export const neuralLineFragment = `#version 300 es
precision highp float;
in vec3 vColor; in float vLight; in float vPhase; in float vDepth; in vec3 vNormal;
in vec2 vPosition;
uniform float uTime; uniform float uKind; uniform float uLightTheme;
uniform vec4 uNodes[5]; uniform vec3 uGold;
uniform vec3 uSilver; uniform vec3 uEmber; uniform vec3 uEmberLight;
out vec4 outColor;
void main(){
  if(uKind>2.5&&uKind<3.5) for(int i=1;i<5;i++) {
    vec2 q=vPosition-uNodes[i].xy;
    if(abs(q.x)<102.&&q.y> -100.&&q.y<172.) discard;
  }
  float front=smoothstep(-.8,.7,vDepth)*.7+.3;
  vec3 color=vColor;
  float alpha=vLight*front;
  if(uKind>1.5&&uKind<2.5) {
    float wave=fract(uTime*.37-vPhase+.17);
    float stream=exp(-wave*12.)*(1.-smoothstep(.78,1.,vPhase));
    alpha*=1.16+4.2*stream;
    color=mix(mix(uEmberLight,color,smoothstep(.0,.84,vPhase)),uSilver,stream*.8);
  }
  if(uKind>6.5) color=uGold;
  outColor=vec4(color,alpha*(uLightTheme>.5?1.15:1.));
}`;

export const neuralPointFragment = `#version 300 es
precision highp float;
in vec3 vColor; in float vLight; in float vPhase; in float vDepth; in vec3 vNormal;
in vec2 vPosition;
uniform float uTime; uniform float uKind; uniform float uLightTheme;
uniform vec3 uSilver; uniform vec3 uEmber; uniform vec3 uEmberLight; uniform vec3 uGold;
out vec4 outColor;
void main(){
  float d=length(gl_PointCoord-.5)*2.;
  if(d>1.) discard;
  float shape=exp(-d*d*4.5)*(1.-smoothstep(.7,1.,d));
  float flicker=.55+.45*sin(uTime*(.55+vPhase)+vPhase*37.);
  vec3 color=uKind<.5?mix(uEmber,uEmberLight,vPhase*vPhase*.35):uKind>6.5?uGold:vColor;
  float alpha=shape*vLight*(.7+.3*flicker);
  if(uKind<.5) { alpha*=.68*smoothstep(.09,.44,length(vNormal.xy)*abs(vDepth)+.15); color*=1.1; }
  outColor=vec4(color,alpha*(uLightTheme>.5?1.2:1.));
}`;

export const neuralFullscreenVertex = `#version 300 es
precision highp float;
out vec2 vUv;
void main(){
  vec2 position=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  vUv=position;
  gl_Position=vec4(position*2.-1.,0.,1.);
}`;

export const neuralBackgroundFragment = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform vec2 uResolution; uniform vec4 uCore;
uniform vec3 uBackground; uniform vec3 uCenter; uniform vec3 uHaze; uniform vec3 uSilver; uniform vec3 uEmber;
uniform float uLightTheme; uniform float uFlash; uniform float uTime; uniform float uIntro; uniform float uRipple;
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123); }
void main(){
  vec2 uv=vec2(vUv.x,1.-vUv.y);
  float vignette=1.-smoothstep(.2,.8,length(uv-.5));
  vec3 color=mix(uBackground,uCenter,vignette*.8);
  vec2 delta=(uv*uResolution-uCore.xy)/max(1.,uCore.z);
  float r=length(delta);
  float halo=exp(-r*r*.47)*.041+exp(-pow(abs(r-.91)*3.3,2.))*.032;
  float ember=exp(-r*r*10.)*.17;
  if(uLightTheme>.5) { color=mix(color,uSilver,exp(-r*r*.65)*.035*uIntro); color=mix(color,uEmber,exp(-r*r*2.)*.06*uIntro); }
  else {
    vec3 haze=mix(uHaze,uEmber,clamp(.48-.36*delta.x-.32*delta.y,0.,1.));
    color+=(haze*halo+uEmber*ember)*uIntro;
    vec2 grid=uv*uResolution/32.;
    vec2 cell=floor(grid);
    float seed=hash(cell);
    vec2 center=.12+.76*vec2(fract(seed*27.),fract(seed*73.));
    vec2 pos=(fract(grid)-center)*32.;
    float density=smoothstep(.47,1.,seed);
    float stars=density*(.46+.26*sin(seed*193.+uTime*.55))/(1.+6.*dot(pos,pos));
    color+=mix(haze,uSilver,.62)*stars*vignette*uIntro;
  }
  if(uRipple>=0.) {
    float ring=exp(-pow(abs(r-(.3+uRipple*2.8))*45.,2.))*(1.-uRipple)*.035;
    color=mix(color,uEmber,ring);
  }
  color+=(hash(gl_FragCoord.xy)-.5)*.025;
  color=mix(color,uLightTheme>.5?uEmber:uSilver,uFlash*exp(-r*r*.55)*.48);
  outColor=vec4(color,1.);
}`;

export const neuralBlurFragment = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D uTexture; uniform vec2 uStep; uniform float uExtract;
vec3 tap(vec2 p){ vec3 c=texture(uTexture,p).rgb; return uExtract>.5?max(c-vec3(.34),vec3(0.)):c; }
void main(){
  vec3 color=tap(vUv)*.227027;
  color+=(tap(vUv+uStep*1.384615)+tap(vUv-uStep*1.384615))*.316216;
  color+=(tap(vUv+uStep*3.230769)+tap(vUv-uStep*3.230769))*.070270;
  outColor=vec4(color,1.);
}`;

export const neuralCompositeFragment = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D uTexture; uniform sampler2D uBloom; uniform float uBloomAmount;
void main(){ outColor=vec4(texture(uTexture,vUv).rgb+texture(uBloom,vUv).rgb*uBloomAmount,1.); }
`;
