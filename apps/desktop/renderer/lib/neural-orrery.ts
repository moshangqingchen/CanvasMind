import { neuralRandom } from "./neural-scene-geometry";

// Four vertices per disc. Only the area around each body runs the optical shader.
export const orreryVertex = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform vec4 uNodes[5];
out vec2 vLocal;
flat out int vBody;
void main() {
  vBody = gl_InstanceID;
  vec4 node = uNodes[vBody];
  vLocal = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * (vBody == 0 ? 1.62 : 1.55);
  vec2 screen = node.xy + node.z * vLocal;
  gl_Position = vec4(screen / uResolution * vec2(2.,-2.) + vec2(-1.,1.), 0., 1.);
}`;

export const orreryFragment = `#version 300 es
precision highp float;
in vec2 vLocal;
flat in int vBody;
uniform vec4 uNodes[5];
uniform vec3 uColors[5];
uniform vec3 uEmber, uEmberLight, uSilver, uShell;
uniform float uTime, uIntro, uLightTheme, uSelected, uRipple, uFlash;
uniform vec4 uHighlights;
out vec4 outColor;
const float TAU = 6.283185307;
float sq(float x) { return x*x; }
float glint(float x, float width) { return 1. / (1.+sq(x/width)); }
float tick(float a, float count, float width) {
  return 1. - smoothstep(width, width*1.8, abs(fract(a*count/TAU+.5)-.5));
}
float star(vec2 p, float w) {
  vec2 d=abs(p)/w;
  return 1. / (1.+dot(d,d)) + .56/(1.+d.x*d.y*2.+dot(d,d)*.006);
}
void main() {
  vec2 q = vLocal;
  float r = length(q);
  if(r>1.54) discard;
  float a = atan(q.y,q.x);
  float t = uTime;
  float px = 1. / max(1.,uNodes[vBody].z);
  bool paper = uLightTheme > .5;
  if(vBody != 0) {
    vec2 p = q + vec2(0., .22);
    float radius = length(p);
    float angle = atan(p.y,p.x);
    float body = float(vBody);
    float highlighted = uSelected == body ? 1. : uHighlights[vBody-1];
    float dim = 1. - .58 * max(0., min(1., uSelected + dot(uHighlights, vec4(1.))) - highlighted);
    float turn = angle - t*.16 + body;
    float arc = smoothstep(-.68,.45,cos(turn*3.));
    float scale = .966 + .012*sin(t*.7+body);
    float halo = .095*glint(radius-.69,.39) + .055*glint(radius-.95,.13);
    float orbit = glint(radius-scale,px*.54)*(.23 + arc*.54);
    float crest = star(p-scale*vec2(cos(t*.16-body),sin(t*.16-body)),.025);
    float wash = max(0.,1.-radius*.98)*.17;
    float intensity = (halo+orbit+wash+crest*1.26)*(.68+.76*highlighted);
    float fade = (1.-smoothstep(.32,.83,p.y))*(1.-smoothstep(1.1,1.48,radius));
    vec3 hue = mix(uColors[vBody],uSilver,min(1.,crest)*.55);
    outColor = vec4(hue, intensity * fade * uIntro * uNodes[vBody].w * dim * (paper?.74:1.));
    return;
  }

  vec3 warm = mix(uEmber, uEmberLight, .38);
  vec3 ice = mix(uColors[1], uColors[4], .55);
  if (uSelected > .5) ice = mix(ice, uColors[int(uSelected)], .72);
  for (int i=0; i<4; i++) ice = mix(ice, uColors[i+1], .78*uHighlights[i]);

  // The glass limb picks up opposite warm and blue reflections. Thin flares
  // vary with azimuth instead of increasing exposure over the whole scene.
  float d = r - .795;
  float ignition = 1. - smoothstep(.62,.99,uIntro);
  float sweep = .5+.5*cos(a-t*.38);
  float ignitionWave = glint(r-1.4*uIntro,.023)*ignition;
  float phase = a - .075*t;
  float key = pow(max(0.,cos(a+2.17-.17*sin(t*.37))), 6.);
  float fill = pow(max(0.,cos(a-.84-.17*sin(t*.25))), 9.);
  float stream = sin(phase*9.+t*.22+sin(phase*13.-t*.25)*.62);
  float strand = sin(phase*37.+2.1*stream+t*.16);
  float detail = sin(phase*71.-t*.31+strand*1.4);
  float atmosphere = (.86+stream*.14+strand*.08+detail*.05);
  float rim = glint(d,px*.9)*1.18 + glint(d,.019)*.45 + glint(d,.074)*.29;
  rim *= (.53+key+fill*.84)*atmosphere;
  float corona = glint(d-.011-(strand+stream)*.006,.008)*(.16+key*.29);
  float rays = max(0.,strand*.6+detail*.32+.3);
  corona += glint(d,.12)*(.27+key*.68+fill*.43)*(.72+rays*.24);
  float side = smoothstep(-.46,.85,sin(a+.85)) * smoothstep(.17,.72,r);
  vec3 edge = mix(warm,ice,side);
  vec3 color = (rim+corona*.55)*edge;
  color += uSilver*glint(d,px*.44)*(.32+key+.64*fill);

  // A brass register just outside the sphere, with rotating minute divisions.
  float dial = glint(r-.978,px*.43)*(.23+.25*sin(phase*4.));
  dial += glint(r-1.024,px*.4)*(.21+.16*cos(phase*5.+.42*t));
  dial += tick(phase,120.,.055)*glint(r-.995,.009)*.46;
  dial += tick(phase,24.,.014)*glint(r-.993,.023)*.65;
  dial += tick(phase,8.,.006)*glint(r-1.05,.008)*1.3;
  color += mix(edge,uSilver,.24)*max(0.,dial);

  float inside = 1. - smoothstep(-.008,.002,d);
  float z = sqrt(max(0.,1.-sq(r/.795)));
  float spiral = a*3. + z*12. - t*.42;
  float clouds = .48+.26*sin(spiral+stream*.42)+.19*cos(spiral*2.+z*8.)+.07*detail;
  color += inside * (ice*(.05+.1*side)+edge*(.13+.17*clouds))*pow(1.-z,1.7);
  color += (.32+.68*clouds)*ice*glint(r-.49,.14)*.08*inside;
  float twist = .015*sin(a*3.-t*.71) + .008*sin(a*7.+t*.55);
  float filament = glint(r-.28-twist,.003) + .5*glint(r-.32+twist,.003);
  color += warm*filament*(.14+.37*clouds);
  float pulse = .95 + sin(t*1.22)*.05 + uFlash*.35;
  color += (warm+ice*.4)*ignitionWave*(.55+.65*sweep);
  color += uEmber*(glint(r,.185)*.43 + glint(r,.053)*.98)*pulse;
  color += uEmberLight*star(q,.023)*1.48*pulse;
  color += uSilver*(glint(q.y,px*.66)*glint(q.x,.21)*.86+glint(r,.029));
  color += uEmberLight*.92*star(q-.795*vec2(cos(-2.17+.17*sin(t*.37)),sin(-2.17+.17*sin(t*.37))),.018);
  color += ice*.89*star(q-.795*vec2(cos(.84+.17*sin(t*.25)),sin(.84+.17*sin(t*.25))),.014);
  if (uRipple>=0.) color += edge*glint(r-.08-1.5*uRipple,.014)*(1.-uRipple)*.58;
  float opacity = 1.-smoothstep(1.16,1.54,r);
  if (paper) {
    float ink = max(color.r,max(color.g,color.b));
    vec3 brass = mix(edge, uShell, .04);
    float reflection = glint(d,px*.63)*.85 + glint(r,.029);
    brass = mix(brass, vec3(1.), min(1.,reflection));
    outColor=vec4(brass,min(.97,ink*1.19)*opacity*uIntro);
  } else {
    outColor=vec4(color,opacity*uIntro);
  }
}`;

export const ORRERY_VERTEX_STRIDE = 11;

// All orbital elements are generated once. Phase, radius, inclination and
// angular velocity are evaluated on the GPU. Thin rings use paired vertices.
export function createOrreryGeometry() {
  const random = neuralRandom(81273);
  const points: number[] = [], lines: number[] = [];
  const tau = Math.PI * 2;
  const bands = [
    // projected tilt, inclination, radius, speed, cool tint, brightness
    [-.32, 1.265, 1.37, .235, .03, .74],
    [-.32, 1.265, 1.45, .18, .08, .31],
    [.63, 1.18, 1.17, -.165, .87, .55],
    [1.96, 1.01, 1.07, .14, .26, .43],
    [-.98, .67, .635, -.285, .13, .36],
    [.21, 1.155, .50, .42, .54, .48],
  ];
  const add = (out: number[], band: number, angle: number, width: number, height: number, size: number, energy: number) => {
    const [tilt, incline, radius, speed, cool, light] = bands[band];
    out.push(angle, radius+width, height, tilt, incline, speed, cool, light*energy, size, band, random());
  };
  for (let band = 0; band < bands.length; band++) {
    for (let segment = 0; segment < 240; segment++) {
      for (const step of [segment,segment+1]) add(lines,band,tau*step/240,0,0,1,1);
    }
    // A bright travelling head, a halo and a tapering tail share one orbit.
    const head = band*2.07+.26;
    add(points,band,head,0,0,31,.43);
    add(points,band,head,0,0,8,2.7);
    for (let i=1; i<=45; i++)
      add(points,band,head-i*.006*Math.sign(bands[band][3]),0,0,2.6,1.2*(1-i/46));
  }
  for (let i=0; i<4800; i++) {
    const band = random() < .54 ? 0 : Math.floor(random()*bands.length);
    const spread = (band === 0 ? .18 : .082)*Math.pow(random(),2);
    const size = 1.15+Math.pow(random(),6)*3.8;
    add(points,band,random()*tau,(random()-.5)*spread*2,(random()-.5)*spread,size,.23+random()*.96);
  }
  return { lines: new Float32Array(lines), points: new Float32Array(points) };
}

export const orbitVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aOrbit;
layout(location=1) in float aTilt;
layout(location=2) in float aInclination;
layout(location=3) in float aSpeed;
layout(location=4) in float aCool;
layout(location=5) in float aEnergy;
layout(location=6) in vec3 aSpark;
uniform vec2 uResolution, uPointer;
uniform vec4 uNodes[5];
uniform float uTime, uDpr, uIntro, uLightTheme, uKind;
uniform vec4 uHighlights;
uniform vec3 uColors[5], uSilver, uEmberLight, uEmber;
out vec3 vColor;
out float vIntensity;
mat2 turn(float a) { float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
void main(){
  float t=uTime;
  float phase=aOrbit.x+aSpeed*t;
  float band=aSpark.y;
  float flight = 1.-smoothstep(.06,1.,uIntro);
  vec3 p=vec3(cos(phase),sin(phase),0.)*aOrbit.y;
  p.z=aOrbit.z;
  float nearPointer=uPointer.x<0.?0.:1.-smoothstep(0.,uNodes[0].z*1.6,distance(uPointer,uNodes[0].xy));
  p.yz=turn(aInclination+.077*sin(.27*t+band*.7)+.54*flight)*p.yz;
  p.xy=turn(aTilt+.07*sin(.185*t)+.84*flight)*p.xy;
  float distanceToCenter=length(p.xy);
  // Outer belts pass behind the glass. Inner belts show through the core.
  float outside = smoothstep(.78,.805,distanceToCenter);
  float fade = band>=4. ? .77+.22*p.z : mix(.034,1.,max(outside,step(0.,p.z)));
  for(int i=1;i<5;i++) {
    vec2 card = (uNodes[0].xy+uNodes[0].z*p.xy)-uNodes[i].xy;
    fade *= smoothstep(68.,102.,length(card-vec2(0.,94.)));
  }
  float depth=clamp(.72+p.z*.24,.39,1.09);
  float pulse=.8+.2*sin(t*1.8+aSpark.z*72.);
  if(uKind<.5) pulse=.71+.27*cos(phase*2.-t*1.8);
  float emphasis=1.+nearPointer*.42;
  vIntensity=aEnergy*uIntro*fade*depth*pulse*emphasis;
  if(uLightTheme>.5) vIntensity*=1.52;
  vec3 warm=mix(uEmber,uEmberLight,.57+.37*cos(phase*3.+t*.2));
  vec3 ice=mix(uColors[1],uColors[4],.48);
  for(int i=0;i<4;i++) ice=mix(ice,uColors[i+1],.84*uHighlights[i]);
  vColor=mix(warm,ice,aCool);
  if(aSpark.x>5.) vColor=mix(vColor,uSilver,.6);
  vec2 screen=uNodes[0].xy+uNodes[0].z*p.xy*(1.+p.z*.047+flight*.18);
  gl_Position=vec4(screen/uResolution*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  float scale=clamp(uNodes[0].z/(min(uResolution.x,uResolution.y)*.22),.42,1.65);
  gl_PointSize=max(1.,aSpark.x*depth*uDpr*scale);
}`;

export const orbitFragment = `#version 300 es
precision highp float;
in vec3 vColor;
in float vIntensity;
uniform float uKind;
out vec4 outColor;
void main(){
  float alpha=vIntensity;
  if(uKind>.5) {
    vec2 q=gl_PointCoord-.5;
    float r=dot(q,q);
    alpha*=(1.-smoothstep(.04,.25,r))/(1.+r*12.);
  }
  outColor=vec4(vColor,alpha);
}`;
