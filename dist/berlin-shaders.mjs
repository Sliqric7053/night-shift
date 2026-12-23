// Display-referred night palette. Authored Tint arrives linear from glTF. These
// shaders write display RGB to the default framebuffer, without a post-process.
export const common = /* glsl */ `
uniform float uFar;
uniform float uTime;
uniform float uD;
uniform float uX;
uniform float uBoost;
uniform vec3 uMist;
uniform sampler2D uNoise;
float sat(float v){return clamp(v,0.,1.);}
float grain(vec2 p){return texture2D(uNoise,p).r;}
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float stripe(float x,float halfWidth){
 float w=max(.00001,fwidth(x)*.6);return 1.-smoothstep(halfWidth-w,halfWidth+w,abs(x));
}
float sq(float a){return a*a;}
vec3 haze(vec3 c,float d,float bias){
 float f=sat((d-7.)/uFar);
 float fog=1.-exp(-f*(.65+1.5*f));
 return mix(c,uMist,max(fog,smoothstep(.71,1.,f))*bias);
}
`;
export const formVert=/* glsl */`
#ifdef COURIER_RIG
uniform mat4 uJoint[9];
#endif
varying vec3 vPaint;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vGlow;
varying float vDepth;
void main(){
 vec4 p=vec4(position,1.);
 vec3 n=normal;
 #ifdef COURIER_RIG
   if(uv.y>.5){
     mat4 joint=uJoint[int(uv.y+.5)-1];
     p=joint*p;n=mat3(joint)*n;
   }
 #endif
 #ifdef USE_INSTANCING
   p=instanceMatrix*p;
   mat3 m=mat3(instanceMatrix);
   n=m*(n/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
 #endif
 vec4 world=modelMatrix*p;
 vWorld=world.xyz;
 vNormal=normalize(mat3(modelMatrix)*n);
 vPaint=sqrt(max(color.rgb,vec3(0.)));
 vGlow=uv.x;
 vec4 v=viewMatrix*world;
 vDepth=-v.z;
 gl_Position=projectionMatrix*v;
}`;
export const formFrag=common+/* glsl */`
varying vec3 vPaint;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vGlow;
varying float vDepth;
uniform float uHero;
uniform float uImpact;
uniform float uAccent;
uniform float uSignal;
uniform float uLandmark;
uniform float uGhost;
void main(){
 vec3 n=normalize(vNormal);
 vec3 eye=normalize(cameraPosition-vWorld);
 float wrap=sat(dot(n,normalize(vec3(.39,.8,.44)))*.57+.56);
 float rim=pow(sat(1.-abs(dot(n,eye))),3.);
 float sun=sat(dot(n,vec3(-.84,.4,-.36)));
 vec3 pale=vec3(.9,.93,1.);
 vec3 c=vPaint;
 if(uAccent>.5&&vGlow>.8&&c.g>c.r+.25)c=vec3(1.,.61,.14);
 float plane=smoothstep(.39,.78,vGlow);
 float band=.5+.5*cos(vWorld.z*.41-vWorld.x*.17);
 float light=sat(.26+wrap*.47+sun*.22+band*.22);
 vec3 cool=vec3(.42,.61,.92)+band*vec3(.18,.09,.04);
 vec3 base=c*cool*light;
 base+=sun*vec3(.143,.056,.042)*(.6+c.r);
 base+=rim*vec3(.021,.048,.067);
 if(uHero>.5){
   float spec=pow(sat(dot(normalize(eye+vec3(-.53,.61,.62)),n)),22.);
   float thin=pow(sat(dot(normalize(eye+vec3(.9,.2,-.38)),n)),12.);
   base=c*(vec3(.43,.58,.82)+vec3(.64,.54,.42)*wrap)+rim*vec3(.13,.25,.3);
   base+=spec*vec3(.24,.27,.25)+thin*vec3(.1,.27,.38);
   base+=vec3(.34,.08,.04)*sun*(.35+c.r);
   // Short reflected light on the player's silhouette after a measured impact.
   base+=vec3(1.,.26,.075)*uImpact*(rim*1.85+.14);
 }
 base=mix(base,c*(.66+.48*vGlow),plane);
 if(uHero==0.&&c.r>.8&&c.g>.52&&c.b<.23)base+=vec3(.31,.16,.012);
 base+=c*max(vGlow-.76,0.)*.6;
 if(uSignal>.0){
   base=mix(base,c*(1.34+.08*sin(4.5*uTime))*uSignal,smoothstep(.63,.9,vGlow));
   base+=vec3(.02,.08,.10)*rim;
 }
 vec3 result=haze(base,vDepth,mix(1.,.39,uLandmark));
 if(uLandmark>.0)result=mix(result,uMist,.16);
 if(uGhost>.0){
   gl_FragColor=vec4(mix(vec3(.24,.8,.97),vec3(.77,.96,1.),rim),uGhost*(.075+.28*rim+.07*vGlow));
 }
 #ifdef DISTANT_TOWER
 else{
  float coverage=1.-smoothstep(uFar-28.,uFar+8.,vDepth);
  if(coverage<=.002)discard;
  gl_FragColor=vec4(result,coverage);
 }
 #else
 else gl_FragColor=vec4(result,1.);
 #endif
}`;
export const surfaceVert=/* glsl */`
varying vec2 vUV;
varying float vDepth;
void main(){
 vUV=uv;
 vec4 p=modelViewMatrix*vec4(position,1.);
 vDepth=-p.z;
 gl_Position=projectionMatrix*p;
}`;
export const roadFrag=common+/* glsl */`
uniform vec4 uGate;
uniform vec2 uCrash;
uniform vec2 uDirect;
varying vec2 vUV;
varying float vDepth;
void main(){
 float x=vUV.x,d=vUV.y,side=abs(x),fwd=d-uD;
 float grainy=grain(vUV*vec2(.51,.68))-.5;
 float patches=grain(vUV*vec2(.011,.0056));
 float ripple=grain(vUV*vec2(.073,.33))-.5;
 #ifdef FINE_GRAIN
  ripple+=.38*(grain(vUV*vec2(.21,1.4))-.5);
  grainy+=.27*(grain(vUV*1.52)-.5);
 #endif
 float wet=.38+.62*smoothstep(.18,.78,patches);
 float warped=x+ripple*.205+grainy*.05;
 float pool=sq(.5+.5*cos((d+ripple*.5)*.392699));
 float bend=sin(d*.043);
 float edge=smoothstep(2.06,4.26,side);
 float light=sq(sat((vDepth-2.)*.023));
 vec3 base=mix(vec3(.066,.099,.149),vec3(.131,.181,.227),patches);
 base+=grainy*.09+ripple*.042;
 base+=light*uMist*.34;
 // Broken bands from windows, station lamps and vehicle lights in wet asphalt.
 vec3 warm=vec3(1.,.367,.184),cool=vec3(.141,.627,.884);
 vec3 local=mix(warm,cool,smoothstep(-.4,.4,x*bend+.09));
 float lightbar=1./(1.+sq((abs(warped)-3.30)*3.1));
 float wide=1./(1.+sq((abs(warped)-2.4)*1.3));
 float broken=sat(grain(vec2((warped+.6)*.034,d*.00062))*.99+ripple*.42);
 float wall=pow(broken,2.)*(.032+edge*.43);
 vec3 reflection=local*(wall+pool*(lightbar*.45+wide*.19));
 reflection+=vec3(.079,.24,.31)*wet*sq(.5+.5*cos(warped*6.4+sin(.059*d)))*.4;
 if(d>504.&&d<596.)reflection+=vec3(.186,.074,.25)*sq(.5+.5*cos(d*.785));
 float vault=smoothstep(487.,499.,d)*(1.-smoothstep(536.,552.,d));
 base+=reflection*wet*(1.-.69*vault);
 // Bike contact shadows, swept headlight and the warm tail reflector.
 float offset=warped-uX;
 float lampCast=sq(sat(1.-abs(offset)*.51))*smoothstep(.41,2.,fwd)*(1.-smoothstep(3.,13.,fwd));
 base+=lampCast*vec3(.179,.302,.325)*(.45+.85*wet);
 base+=vec3(.48,.044,.035)*sq(sat(1.-abs(offset)*2.1))*sat(-fwd*.88)*sat(1.+fwd*.24)*wet;
 float shade=sat(1.-sq((x-uX)*1.15)-sq(fwd*.64));
 base*=1.-.77*shade;
 float tire=sq(sat(1.-abs(x-uX)*4.))*sat(1.-abs(abs(fwd)-.58)*2.);
 base*=1.-tire*.95;
 // Two lane separators. The playable lane centres stay free of painted stripes.
 float paint=stripe(side-1.325,.034)*(1.-smoothstep(1.45,1.57,mod(d,5.5)));
 float edgeMark=stripe(side-3.884,.054);
 float tick=stripe(side-3.695,.115)*(1.-smoothstep(.07,.17,mod(d,2.)));
 base=mix(base,vec3(.728,.8,.75),sat((paint*.66*(1.-vault)+edgeMark*.86+tick*.76)*(.85+.5*grainy)));
 // Raised edge and scored platform slabs.
 float walk=smoothstep(4.065,4.095,side);
 vec3 tiles=vec3(.185,.24,.309)+reflection*.39+pool*.051+grainy*.061;
 tiles*=1.-.38*sat(stripe(fract(d*.71)-.5,.008)+stripe(fract(side*1.4)-.5,.012));
 base=mix(base,tiles,walk);
 base*=1.-smoothstep(6.32,14.,side)*.67;
 base+=mix(cool,warm,smoothstep(-.21,.21,bend))*stripe(side-4.126,.04)*(.55+pool*.44);
 // Gate 'landing lights' are painted along the same curve as the actual portal.
 float dx=x-uGate.x,gap=uGate.y-d;
 vec3 pulse=mix(vec3(.22,1.,.832),vec3(1.,.63,.18),uGate.z)*uGate.w;
 float span=smoothstep(-.5,.14,gap)*(1.-smoothstep(8.,14.,gap));
 float phase=gap-abs(dx)*.56;
 float aa=min(.15,max(.0001,fwidth(phase)*.6));
 float chevrons=sat(1.-smoothstep(.815,.971,abs(dx)))*(1.-smoothstep(.094-aa,.094+aa,abs(mod(phase,2.08)-.78)));
 float posts=1./(1.+sq((abs(warped-uGate.x)-1.2)*5.));
 base+=pulse*(chevrons*.81+posts*.61*wet+.08*sat(1.-abs(dx)*.68))*span;
 base+=pulse*stripe(gap,.183)*sat(8.-abs(dx)*6.);
 float safeX=abs(x-uDirect.x);
 float directArrow=(1.-smoothstep(.815,.971,safeX))*(1.-smoothstep(.094-aa,.094+aa,abs(mod(gap-safeX*.56,2.08)-.78)));
 float directPosts=1./(1.+sq((abs(warped-uDirect.x)-1.2)*5.));
 base+=vec3(.22,1.,.832)*uDirect.y*((directArrow*.81+directPosts*.61*wet)*span+stripe(gap,.183)*sat(8.-safeX*6.));
 // At the split, the express ribbon stays left until after the striped
 // barrier. Its crossover goes from 522 to 545 m; the direct ribbon holds.
 if(vault>0.&&side<4.06){
  float entry=smoothstep(495.5,497.,d);
  float cross=smoothstep(522.,545.,d);
  float guide=mix(-2.65,2.65,cross),a=abs(x-guide),b=abs(x-2.65);
  float safe=min(a,b);
  float start=entry*(1.-smoothstep(544.,551.,d));
  vec3 arrow=mix(vec3(1.,.66,.13),vec3(.19,.96,.87),step(b,a));
  float line=1.-smoothstep(.048,.104,abs(safe-.84));
  float turn=sat(1.-abs(d-533.5)/11.5);
  float waves=mod(d+(a<b?(x-guide)*turn*.44:0.)+safe*.72,4.8);
  float mark=(1.-smoothstep(.21,.31,abs(waves-2.4)))*(1.-smoothstep(.50,.70,safe));
  float shine=.23/(1.+sq((safe-.84)*5.));
  base=mix(base,base*.27+arrow*.08,start*(1.-smoothstep(.78,.96,safe)));
  base+=start*arrow*(.69*line+mark*.94+shine);
  float radius=.95*smoothstep(497.,513.,d);
  float stop=(1.-smoothstep(520.,521.2,d))*entry;
  float blocked=1.-smoothstep(radius-.06,radius+.06,side);
  float slash=1.-smoothstep(.21,.39,abs(mod(d-side*1.04,2.25)-1.125));
  base=mix(base,mix(vec3(.14,.045,.115),vec3(.69,.165,.18),slash),stop*blocked);
  base+=stop*vec3(.96,.37,.32)*(1.-smoothstep(.034,.081,abs(side-radius)));
 }
 float warn=sat(1.-abs(uCrash.y-d-1.3)*.214)*sat(1.-abs(warped-uCrash.x)*.674);
 base+=vec3(.85,.028,.045)*warn*wet;
 gl_FragColor=vec4(haze(base,vDepth,1.),1.);
}`;

export const skyVert=/* glsl */`
varying vec3 vRay;
void main(){
 vec3 direction=vec3(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.);
 vRay=direction*mat3(viewMatrix);
 gl_Position=vec4(position.xy,.99999,1.);
}`;
export const skyFrag=common+/* glsl */`
varying vec3 vRay;
uniform sampler2D uSky;
void main(){
 vec3 ray=normalize(vRay);
 float h=max(.0,ray.y);
 vec3 sky=mix(vec3(.74,.37,.45),vec3(.205,.251,.49),smoothstep(.0,.32,h));
 sky=mix(sky,vec3(.022,.048,.155),smoothstep(.18,.79,h));
 vec2 cloud=ray.xy*vec2(.032,.21);
 float vapour=grain(cloud)*.49+grain(cloud*2.7)*.27+grain(cloud*5.6)*.16;
 sky+=vec3(.22,.14,.13)*smoothstep(.44,.67,vapour)*(1.-h*.83);
 float moon=length(ray-normalize(vec3(.174,.328,-1.)));
 sky+=vec3(1.,.51,.21)*(.07/(.035+moon*3.1));
 sky=mix(sky,vec3(1.,.858,.624),1.-smoothstep(.061,.064,moon));
 float stars=hash(floor(ray.xy*405.));
 sky+=smoothstep(.998,1.,stars)*smoothstep(.24,.56,h)*.43;
 vec2 town=vec2(atan(ray.x,-ray.z)*.366+.5,clamp((ray.y+.1)*2.71,0.,1.));
 vec4 col=texture2D(uSky,town);
 sky=mix(sky,col.rgb,col.a);
 if(ray.y<-.049){
  float wave=grain(ray.xy*vec2(.043,1.64))-.5;
  float flare=grain(vec2(ray.x*.092+wave*.003,.48));
  sky=mix(uMist,vec3(.035,.117,.207),sat(-ray.y*4.8));
  sky+=vec3(.81,.359,.22)*sq(sat((flare-.5)*2.))*(.36+wave*.67);
 }
 gl_FragColor=vec4(sky,1.);
}`;
export const signFrag=common+/* glsl */`
uniform sampler2D uSigns;
varying vec2 vUV;
varying float vDepth;
void main(){
 // Fold the marker out of the sightline as the leading wheel reaches it.
 if(vUV.y<.0625){
  if(uD>519.36)discard;
  // Analytic X in the unused bottom atlas row avoids minification of the
  // short side of a 512 x 64 lettering cell on a square road marker.
  vec2 p=abs(vUV*vec2(2.,32.)-1.);
  float border=max(p.x,p.y);
  float line=abs(p.x-p.y);
  float aa=clamp(fwidth(line),.02,.17);
  float crossInk=(1.-smoothstep(.17-aa,.17+aa,line))*(1.-smoothstep(.57,.73,border));
  vec3 plate=mix(vec3(.16,.025,.114),vec3(1.,.157,.21),step(.78,border)*(1.-step(.954,border)));
  vec3 ink=mix(plate,vec3(1.,.97,.86),crossInk);
  gl_FragColor=vec4(haze(ink,vDepth,.82),1.);
  return;
 }
 vec4 texel=texture2D(uSigns,vUV);
 vec3 c=texel.rgb*(.98+.024*cos(vUV.y*1650.));
 gl_FragColor=vec4(haze(c,vDepth,1.),1.);
}`;
export const glowVert=/* glsl */`
varying vec2 vUV;
varying vec3 vTint;
varying float vDepth;
attribute vec3 tint;
attribute vec2 extent;
void main(){
 vec4 p=modelViewMatrix*vec4(position,1.);
 vUV=uv;vTint=tint;vDepth=-p.z;
 p.xy+=uv*extent;
 gl_Position=projectionMatrix*p;
}`;
export const glowFrag=/* glsl */`
varying vec2 vUV;
varying vec3 vTint;
varying float vDepth;
uniform float uFar;
void main(){
 float r=dot(vUV,vUV);
 float halo=.115/(.15+r*5.9)*pow(max(0.,1.-r),2.);
 gl_FragColor=vec4(vTint,halo*(1.-smoothstep(20.,uFar,vDepth)));
}`;

