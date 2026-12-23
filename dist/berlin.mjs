import {riderPose,coastPose} from './rider-motion.mjs';
import {roadCue,ink,alpha} from './road-cue.mjs';
import {scuffs} from './contact.mjs';
import * as T from 'three';
import {createRouteSigns} from './route-cues.mjs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import * as race from './race-core.mjs';
const {GATES,HAZARDS,LENGTH,LANES,ghostAt}=race;
const markers=race.GATE_MARKERS||GATES;
import {frame,zone,bridge,canopy} from './route.mjs';
import * as shader from './berlin-shaders.mjs';

const V=T.Vector3, clamp=T.MathUtils.clamp;
const rad=Math.PI;
const unit=v=>({value:v});
function rng(seed){return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)}
function painted(w,h,paint){
 const cvs=document.createElement('canvas');cvs.width=w;cvs.height=h;
 paint(cvs.getContext('2d'));
 const texture=new T.CanvasTexture(cvs);
 texture.wrapS=T.RepeatWrapping;
 return texture;
}
function noise(){
 const rand=rng(6003),bytes=new Uint8Array(256*256*4);
 for(let i=0;i<bytes.length;i+=4){bytes[i]=Math.floor(rand()*256);bytes[i+3]=255}
 const tex=new T.DataTexture(bytes,256,256);
 tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;tex.generateMipmaps=true;
 tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.needsUpdate=true;
 return tex;
}
function skyline(){
 return painted(2048,384,c=>{
  const random=rng(1989);
  for(let layer=0;layer<3;layer++){
   for(let x=-1;x<2048;){
    const w=12+Math.floor(random()*38),y=141+layer*51+Math.floor(random()*89)-Math.floor(random()**7*121);
    c.fillStyle=['#645379','#454671','#263957'][layer];c.fillRect(x,y,w,384-y);
    if(random()<.5)c.fillRect(x+5,y-7,w*.35,7);
    if(random()<.22){
     c.fillRect(x+8,y-28,1,29);
     c.fillStyle='#ff625a';c.fillRect(x+7,y-29,3,2)
    }
    for(let i=4;i<w-3;i+=5)for(let j=y+8;j<326;j+=8)if(random()<.24){
     c.fillStyle=random()>.34?'#91b5c780':'#ffb986ae';c.fillRect(x+i,j,3,2)
    }
    x+=w-1;
   }
  }
 });
}
const labels=[
 ['U8    Kottbusser Tor','071c46','c4f6ff'],['SPÄTI   /   24H','f2573b','fff1c6'],
 ['KREUZBERG   36','202545','ffad75'],['NACHTPOST  //  96','122744','a8ffed'],
 ['MORITZPLATZ','08386a','edfaff'],['FUNKHAUS','522763','fbc4ff'],
 ['S   Warschauer Straße','173f4a','9ffdc7'],['BERLIN   //   OST','14274f','79d9ff'],
 ['OBERBAUMBRÜCKE','662935','ffce98'],['U1   Schlesisches Tor','142757','ffffff'],
 ['U2   Alexanderplatz','152652','ffca75'],['ZIEL    /    960 M','0a3340','8affdf'],
 ['KINO   •   2096','ee603a','fff4c9'],['KRAFTWERK','3c2955','e5c4ff'],
 ['⇢    ⇢    ⇢','253255','ffc770'],['⇠    ⇠    ⇠','253255','ffc770']
];
function signage(){
 return painted(512,1024,c=>{c.scale(1,2/3);
  c.textAlign='center';c.textBaseline='middle';
  labels.forEach(([word,bg,fg],i)=>{
   const y=i*96;
   c.fillStyle='#'+bg;c.fillRect(0,y,512,96);
   c.fillStyle='#'+fg;c.fillRect(11,y+7,490,2);c.fillRect(11,y+87,490,2);
   c.font='900 57px sans-serif';c.fillText(word,256,y+49,456)
  })
 });
}
function sculpt(geo,material,parent){
 const mesh=new T.Mesh(geo,material);parent.add(mesh);return mesh;
}
function drawSurface(name,geometry,mat,parent){
 const mesh=sculpt(geometry,mat,parent);mesh.name=name;mesh.frustumCulled=false;return mesh;
}
function placement(d,x,h=0,turn=0,sx=1,sy=1,sz=1,follow=true){
 const p=frame(d,x,h);
 return new T.Matrix4().compose(new V(p.x,p.y,p.z),
  new T.Quaternion().setFromEuler(new T.Euler(follow?Math.atan(p.grade):0,-p.yaw,0,'YXZ')).multiply(new T.Quaternion().setFromAxisAngle(new V(0,1,0),turn)),new V(sx,sy,sz));
}
function geometry(points,uv,index){
 const geo=new T.BufferGeometry();
 geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
 geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
 geo.setIndex(index);return geo;
}
function road(scene,uniforms,budget){
 const p=[],uv=[],idx=[],rows=[[-7.75,.15],[-4.11,.15],[-4.06,0],[4.06,0],[4.11,.15],[7.75,.15]];
 const stride=rows.length,step=1;
 for(let d=-18;d<LENGTH+195;d+=step){
  const k=p.length/3,reach=bridge(d)?4.69:30;
  for(const [a,h] of rows){
   const x=Math.abs(a)>6?Math.sign(a)*reach:a,o=frame(d,x,h);
   p.push(o.x,o.y,o.z);uv.push(x,d)
  }
  if(k)for(let j=k;j<k+stride-1;j++)idx.push(j-stride,j-stride+1,j,j-stride+1,j+1,j);
 }
 const mesh=drawSurface('Asphalt · Spree',geometry(p,uv,idx),new T.ShaderMaterial({
  uniforms,vertexShader:shader.surfaceVert,fragmentShader:shader.roadFrag,defines:budget?{}:{FINE_GRAIN:1}
 }),scene);
 return (d,far)=>{
  mesh.geometry.setDrawRange(Math.max(0,Math.floor(d+3))*(stride-1)*6,Math.ceil(far+30)*(stride-1)*6);
 }
}

function decorate(scene,library,uniforms,material,gateMat,expressMat,hazardMat,budget){
 const batches=new Map(),plates=[],glints=[],trains=[];
 function add(mesh,d,transform,mat=material,tag=mesh) {
  if(!batches.has(tag))batches.set(tag,{mesh,mat,items:[]});
  batches.get(tag).items.push({d,transform});
 }
 function sign(d,x,h,w,t,row,yaw=0){plates.push({d,m:placement(d,x,h,yaw,w,t,1,false),row})}
 function glow(d,x,h,w,t,r,g,b){glints.push({d,x,h,w,t,r,g,b})}
 // Blend only distant tower silhouettes. The high-rises keep a longer
 // draw window so a batch boundary cannot replace the sky in one frame.
 const towers=material.clone();
 towers.uniforms=material.uniforms;towers.transparent=true;
 towers.defines={DISTANT_TOWER:1};
 const trainStops=[24,186,489,701,882],rand=rng(2207);
 for(let d=-12,i=-1;d<LENGTH+178;d+=12,i++){
  const area=zone(d);
  for(let side of [-1,1]){
   const left=side<0,turn=left?rad:0;
   const setback=side*(6.36+rand()*.65);
   const clear=bridge(d)||(area===1&&left)||(area===4&&!left&&i%3!==0);
   if(!clear&&!trainStops.some(v=>Math.abs(v-d)<7)){
    const index=Math.abs(i+(left?5:0));
    const key=(i===0||index%5===3)?'Kiosk':(area===4||index%4===2||area===3?'Werk':'Altbau');
    const height=key==='Kiosk'?1:(.77+rand()*.34);
    add(key,d,placement(d,setback,-.53,turn,1,height,1.005,false));
    if(key==='Kiosk')sign(d,setback-side*1.17,2.38,7.53,.81,index%2?1:12,-side*rad/2);
    else if(index%2===0)sign(d,setback-side*(key==='Werk'?1.42:.94),2.95*height,6.81,.68,[2,3,7,5,4,13][(Math.floor(index/2)+area)%6],-side*rad/2);
   }
   if((!budget||i%2===0)&&i%3!==1&&!bridge(d)&&!(side<0&&d>36&&d<84)){
    add('Tower',d,placement(d,side*(16.5+rand()*13),-1,turn,1,.61+rand()*.93,1,false),towers)
   }
  }
 }
 for(let d=-8;d<=LENGTH+154;d+=4){
  for(const s of [-1,1]){
   if(bridge(d)||(zone(d)===1&&s<0)||(zone(d)===4&&s>0))add('Barrier',d,placement(d,4.35*s));
   if(d%16===0&&!canopy(d)){
    add('Mast',d,placement(d,4.55*s,0,s<0?rad:0));
    glow(d,3.349*s,5.67,2.85,1.99,1,.59,.22)
   }
  }
 }
 for(const [i,d] of trainStops.entries()){
  add('Bahn',d,placement(d,0));
  sign(d-2.161,0,5.741,5.3,.915,[0,9,6,4,10][i]);
  const car=new T.InstancedMesh(library.Train,material,3);
  car.frustumCulled=false;car.name='U-Bahn';scene.add(car);
  trains.push({d,car,basis:placement(d,0,5.895)});
 }
 for(let d of [307,379,451]){
  add('IronArch',d,placement(d,0));sign(d-.712,0,8.35,5.7,.74,8)
 }
 for(let d=504;d<598;d+=8){
  add('Arcade',d,placement(d,0));glow(d,0,4.85,5.43,1.54,.42,.13,.86)
 }
 const forkSigns=createRouteSigns(T),badges=[];
 for(const g of markers){
  if(g.express||g.safe){
   const group=new T.Group();
   forkSigns.add(group,g);
   group.applyMatrix4(placement(g.d,LANES[g.lane]));
   badges.push({group,d:g.d});scene.add(group)
  }
  const x=LANES[g.lane];add('Gate',g.d,placement(g.d,x),g.express?expressMat:gateMat,g.express?'Express':'Gate');
  const tint=g.express?[1,.46,.05]:[.11,1,.69];
  for(let s of [-1,1])glow(g.d-.22,x+s*1.23,1.4,.983,2.83,...tint);
  glow(g.d-.248,x,2.8,2.91,1.41,...tint)
 }
 for(const h of HAZARDS){
  const x=LANES[h.lane];
  const pinch=h.d===race.BEND.barrier;
  add('Hazard',h.d,placement(h.d,x,0,0,pinch?.84:1,1,1),hazardMat);
  if(pinch)sign(h.d-.27,0,1.42,1.23,1.23,15);
  glow(h.d-.5,x,.839,1.53,1.01,1,.012,.08)
 }
 add('Finish',LENGTH,placement(LENGTH,0));sign(LENGTH-.36,0,3.42,4.49,.62,11);
 const draws=[];
 for(const [name,b] of batches){
  const mesh=new T.InstancedMesh(library[b.mesh],b.mat,b.items.length);
  mesh.name=name;mesh.frustumCulled=false;if(name==='Tower')mesh.renderOrder=-3;scene.add(mesh);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);draws.push({mesh,items:b.items})
 }

 // Static signs and emissive halos share a single geometry each. Clip by distance.
 function batchDecoration(items,halos){
  const pos=[],uv=[],idx=[],tint=[],extent=[];
  items.sort((a,b)=>a.d-b.d);
  for(const item of items){
   const k=pos.length/3;
   const o=halos?frame(item.d,item.x,item.h):null;
   for(const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
    if(halos){
     pos.push(o.x,o.y,o.z);uv.push(x,y);extent.push(item.w,item.t);
     tint.push(item.r,item.g,item.b);
    }else{
     const p=new V(x*.5,y*.5,0).applyMatrix4(item.m);
     pos.push(p.x,p.y,p.z);uv.push(.5+.498*x,1-(item.row+.5-.483*y)/16)
    }
   }
   idx.push(k,k+1,k+2,k,k+2,k+3)
  }
  const geo=geometry(pos,uv,idx);
  if(halos){
   geo.setAttribute('tint',new T.Float32BufferAttribute(tint,3));
   geo.setAttribute('extent',new T.Float32BufferAttribute(extent,2))
  }
  const mat=new T.ShaderMaterial(halos?{
   uniforms,vertexShader:shader.glowVert,fragmentShader:shader.glowFrag,
   transparent:true,blending:T.AdditiveBlending,depthWrite:false
  }:{
   uniforms,vertexShader:shader.surfaceVert,fragmentShader:shader.signFrag
  });
  const result=drawSurface(halos?'Glints':'Type',geo,mat,scene);
  if(halos)result.renderOrder=1;
  return function range(start,end){
   let a=0,b=0;
   while(a<items.length&&items[a].d<start)a++;
   b=a;while(b<items.length&&items[b].d<end)b++;
   result.visible=b>a;geo.setDrawRange(a*6,(b-a)*6)
  }
 }
 const signs=batchDecoration(plates,false),sparks=batchDecoration(glints,true);
 const shift=new T.Matrix4(),local=new T.Matrix4();
 // Retire a passed portal after the rear tyre has cleared the posts.
 // The raised chase camera crosses that plane a few metres later. Waiting
 // for the next 8 m scenery batch puts the opaque lintel across the rider.
 let previous=-Infinity,retired=-Infinity;
 return function update(d,clock,far){
  const section=Math.floor(d/8)*8;
  let passed=-Infinity;
  for(const gate of GATES){
   if(gate.d+1.3>d)break;
   passed=gate.d
  }
  if(section!==previous||passed!==retired){
   const start=section-19,end=section+far+12;
   for(const {mesh,items} of draws){
    const portal=mesh.name==='Gate'||mesh.name==='Express';
    if(!portal&&section===previous)continue;
    let n=0;const limit=end+(mesh.name==='Tower'?54:0);
    for(const entry of items)if(entry.d>=start&&entry.d<limit&&(!portal||entry.d>passed))mesh.setMatrixAt(n++,entry.transform);
    mesh.count=n;mesh.visible=n>0;mesh.instanceMatrix.needsUpdate=true
   }
   for(const sign of badges)sign.group.visible=sign.d>passed&&sign.d<end;
   if(section!==previous)signs(start,end);
   sparks(Math.max(start,passed),end);
   previous=section;retired=passed
  }
  for(const {d:stop,car,basis} of trains){
   car.visible=stop>=d-12&&stop<d+far;
   if(!car.visible)continue;
   const x=(clock*7.85+stop*.15+26)%83-41;
   for(let i=0;i<3;i++)car.setMatrixAt(i,local.multiplyMatrices(basis,shift.makeTranslation(x+(i-1)*12.8,0,0)));
   car.instanceMatrix.needsUpdate=true
  }
 }
}

// The existing Blender draw batches share geometry between player and ghost.
// Label the disconnected waist, helmet and lower fork sliders once in memory.
// These vertex ranges follow the profiles in export-assets.py. The release
// tests pin the mesh and verify that no triangle crosses a joint boundary.
function bindCourier(asset){
 function tag(name,first,end,joint){
  const uv=asset.getObjectByName(name).geometry.attributes.uv;
  for(let i=first;i<end;i++)uv.setY(i,joint)
 }
 tag('Pilot',0,72,7);tag('Pilot',1680,2320,8);
 tag('Chassis',340,368,9);tag('Chassis',516,544,9)
}

function upperBody(pilot,material){
 const joints=Array.from({length:9},()=>new T.Matrix4());
 material.defines={...material.defines,COURIER_RIG:1};
 material.uniforms.uJoint=unit(joints);
 const neck=new V(0,1.554,-.211),offset=new V(),angles=new T.Euler();
 const inverse=new T.Matrix4(),q=new T.Quaternion();
 const aim=new V(),elbow=new V(),grip=new V(),axis=new V(),bend=new V();
 const sides=[-1,1].map((side,i)=>{
  const a=new V(side*.218,1.432,-.136),b=new V(side*.35,1.174,-.144),c=new V(side*.285,.96,-.411);
  const up=b.clone().sub(a),lo=c.clone().sub(b);
  return {a,b,c,side,index:3*i,l:up.length(),r:lo.length(),upper:up.normalize(),lower:lo.normalize()}
 });
 function rotate(m,from,to,base,dir){
  q.setFromUnitVectors(base,dir.normalize());
  m.makeRotationFromQuaternion(q);
  m.setPosition(aim.copy(from).applyQuaternion(q).negate().add(to))
 }
 return function(body,waist,frame){
  // Leave a small elbow bend at full reach. Drop the shoulder girdle
  // into the jacket when a fast reversal would otherwise pull a glove off.
  pilot.updateMatrix();
  let tuck=0;
  for(const {a,c,l,r} of sides){
   aim.copy(a).applyMatrix4(pilot.matrix).sub(c);
   const height=Math.sqrt(Math.max(0,(l+r-.012)**2-aim.x**2-aim.z**2));
   tuck=Math.max(tuck,aim.y-height)
  }
  pilot.position.y-=tuck;
  pilot.updateMatrix();inverse.copy(pilot.matrix).invert();
  joints[6].multiplyMatrices(inverse,waist);
  // Keep the gaze up while the shoulders absorb a load.
  const helmet=joints[7].makeRotationFromEuler(angles.set(.81*body.pitch,-body.gaze,-body.headRoll,'ZXY'));
  helmet.setPosition(offset.copy(neck).applyMatrix4(helmet).negate().add(neck));
  helmet.elements[13]+=body.lift;
  // The lower sliders stay at the axle while the frame compresses.
  joints[8].copy(frame).invert();
  for(const {a,b,c,side,index,l,r,upper,lower} of sides){
   grip.copy(c).applyMatrix4(inverse);
   axis.subVectors(grip,a);
   const length=axis.length();axis.normalize();
   const along=(l*l-r*r+length*length)/(2*length);
   const reach=Math.sqrt(Math.max(0,l*l-along*along));
   bend.set(side*(1.04+.92*body.load+.36*side*body.turn),-.56+.32*body.load,1).addScaledVector(axis,-axis.dot(bend)).normalize();
   elbow.copy(a).addScaledVector(axis,along).addScaledVector(bend,reach);
   rotate(joints[index],a,a,upper,bend.subVectors(elbow,a));
   rotate(joints[index+1],b,elbow,lower,bend.subVectors(grip,elbow));
   joints[index+2].copy(inverse)
  }
 }
}

function courier(scene,asset,material){
 const root=new T.Group(),swing=new T.Group(),parts={};
 scene.add(root);root.add(swing);swing.add(asset);
 asset.traverse(m=>{if(m.isMesh){m.material=material;parts[m.name]=m}});
 const pilot=parts.Pilot,solveBody=upperBody(pilot,material);
 // Both hubs remain on the rigid wheelbase. Pitch only the sprung frame.
 swing.add(parts.BackWheel,parts.FrontWheel);
 const rear=parts.BackWheel.position,waist=new T.Matrix4(),base=new V();
 const sole=new V(0,-.09,-.07);
 const links=['L','R'].map((key,i)=>{
  const top=parts['Upper'+key],leg=parts['Lower'+key],shoe=parts['Shoe'+key],pedal=parts['Crank'+key];
  const a=leg.position.clone().sub(top.position),b=shoe.position.clone().sub(leg.position);
  return {top,leg,shoe,pedal,rest:top.position.clone(),len1:a.length(),len2:b.length(),base1:a.normalize(),base2:b.normalize(),phase:i*rad}
 });
 const ankle=new V(),diff=new V(),knee=new V(),axis=new V(),p={};
 const pivot=new V(0,1.064,.188),pelvis=new V();
 function pose(d,x,yaw,body){
  const lean=-body.bank,cs=Math.cos(lean),sn=Math.sin(lean);
  // The tread has a 343 mm centre radius and a 40 x 47.2 mm section.
  frame(d,x,Math.hypot(.04*cs,.0472*sn)-.04*cs,p);
  root.position.set(p.x,p.y,p.z);
  root.rotation.set(Math.atan(p.grade),-p.yaw,0,'YXZ');
  swing.rotation.set(0,yaw,lean,'YXZ');
  parts.BackWheel.rotation.x=parts.FrontWheel.rotation.x=-d/.383;
  asset.rotation.x=-Math.asin(body.sag/1.199);
  asset.position.copy(rear).applyQuaternion(asset.quaternion).negate().add(rear);
  asset.updateMatrix();
  const {phase,load,turn}=body;
  pelvis.copy(pivot);
  pelvis.x+=body.hipX;pelvis.y-=body.drop;pelvis.z+=body.hipBack;
  waist.makeRotationZ(-body.hipRoll);
  waist.setPosition(base.copy(pivot).applyMatrix4(waist).negate().add(pelvis));
  pilot.rotation.set(-body.pitch,-body.twist,-body.roll,'ZXY');
  pilot.position.copy(pivot).applyQuaternion(pilot.quaternion).negate().add(pelvis);
  solveBody(body,waist,asset.matrix);
  for(const {top,leg,shoe,pedal,rest,len1,len2,base1,base2,phase:offset} of links){
   top.position.copy(rest).applyMatrix4(waist);
   const a=phase+offset,side=Math.sign(rest.x);
   pedal.rotation.x=a;
   // Rotate the foot around the actual pedal surface, never the ankle.
   shoe.rotation.x=body.heel+body.effort*(.18*Math.sin(a)-.08);
   ankle.set(0,-.184,0).applyQuaternion(pedal.quaternion).add(pedal.position);
   ankle.x=rest.x;
   ankle.sub(axis.copy(sole).applyQuaternion(shoe.quaternion));
   diff.subVectors(ankle,top.position);
   const length=diff.length();
   const along=(len1*len1-len2*len2+length*length)/(2*length);
   const lift=Math.sqrt(Math.max(0,len1*len1-along*along));
   // Open the inside knee and let the outside leg track the frame.
   const spread=.102+.26*load+.27*Math.max(0,side*turn);
   knee.set(side*length*spread,-diff.z,diff.y);
   knee.addScaledVector(diff,-knee.dot(diff)/(length*length)).normalize().multiplyScalar(lift).addScaledVector(diff,along/length);
   top.quaternion.setFromUnitVectors(base1,axis.copy(knee).normalize());
   leg.position.copy(top.position).add(knee);
   leg.quaternion.setFromUnitVectors(base2,diff.sub(knee).normalize());
   shoe.position.copy(ankle)
  }
 }
 return {root,pose}
}

function contactTrail(scene){
 const geo=new T.BufferGeometry(),positions=new Float32Array(26*9),colors=new Float32Array(26*9);
 const points=new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage);
 const tints=new T.BufferAttribute(colors,3).setUsage(T.DynamicDrawUsage);
 geo.setAttribute('position',points);geo.setAttribute('color',tints);
 const effect=drawSurface('Tread scuff',geo,new T.MeshBasicMaterial({
  vertexColors:true,side:T.DoubleSide,toneMapped:false,depthWrite:false
 }),scene);
 const a={},b={};let j=0;
 function add(x,y,d,X,Y,D,w,hue){
  frame(d,x,y,a);frame(D,X,Y,b);
  // Use the projected direction to keep each hot edge visibly thick.
  const dx=b.x-a.x,dy=b.y-a.y;
  const scale=w/(Math.hypot(dx,dy)||1),nx=-dy*scale,ny=dx*scale;
  positions.set([a.x-nx,a.y-ny,a.z,a.x+nx,a.y+ny,a.z,b.x,b.y,b.z],j);
  colors.set([1,.97,.68,1,.74,.27,1,hue===0?.15:.61,.02],j);j+=9;
 }
 return (s,reduced)=>{
  j=0;scuffs(s,reduced,add);
  effect.visible=j>0;
  if(j){geo.setDrawRange(0,j/3);points.needsUpdate=tints.needsUpdate=true}
 }
}

// Small projected strip shared with the 2D road. The quads sit just above the
// road and remain depth-tested against the wheels, barriers and gate pillars.
function forecast(scene){
 const geo=new T.BufferGeometry(),pos=new T.BufferAttribute(new Float32Array(128*6*3),3);
 const tint=new T.BufferAttribute(new Float32Array(128*6*4),4);
 pos.setUsage(T.DynamicDrawUsage);tint.setUsage(T.DynamicDrawUsage);
 geo.setAttribute('position',pos);geo.setAttribute('tint',tint);
 const surface=drawSurface('Road guidance',geo,new T.ShaderMaterial({
  transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
  vertexShader:'attribute vec4 tint; varying vec4 vInk; void main(){ vInk=tint;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader:'varying vec4 vInk;void main(){gl_FragColor=vInk;}'
 }),scene);
 const colors=ink.map((hex,i)=>[...hex.slice(1).match(/../g).map(c=>parseInt(c,16)/255),alpha[i]]);
 let n=0;const p={};
 function vertex(tone,x,d){
  frame(d,x,.017,p);pos.setXYZ(n,p.x,p.y,p.z);
  const c=colors[tone];tint.setXYZW(n++,c[0],c[1],c[2],c[3])
 }
 function quad(t,x,d,X,D,u,a,U,b){
  vertex(t,x,d);vertex(t,X,D);vertex(t,u,a);
  vertex(t,x,d);vertex(t,u,a);vertex(t,U,b)
 }
 return (s,cue)=>{
  n=0;roadCue(s,cue,quad);surface.visible=n>0;
  if(!n)return;
  geo.setDrawRange(0,n);pos.needsUpdate=tint.needsUpdate=true
 }
}

export async function makeView(canvas,gl,budget,reduced,signal,stage){
 const before=performance.now();
 const renderer=new T.WebGLRenderer({canvas,context:gl,alpha:false,antialias:gl.getContextAttributes()?.antialias===true});
 renderer.setClearColor(0x152340);
 let shaderError=false;
 renderer.debug.onShaderError=(ctx,program,vertex,fragment)=>{
  shaderError=true;console.error('Berlin shader',ctx.getProgramInfoLog(program),ctx.getShaderInfoLog(vertex),ctx.getShaderInfoLog(fragment))
 };
 const camera=new T.PerspectiveCamera(60,1,.075,285);
 const scene=new T.Scene(),loader=new GLTFLoader(),uniforms={
  uImpact:unit(0),uD:unit(0),uX:unit(0),uBoost:unit(0),uFar:unit(budget?105:147),uTime:unit(0),
  uGate:unit(new T.Vector4()),uDirect:unit(new T.Vector2()),uCrash:unit(new T.Vector2()),uMist:unit(new V(.236,.312,.466)),
  uSigns:unit(null),uSky:unit(null),uNoise:unit(null)
 };
 const far=uniforms.uFar.value;
 function shell(hero=0,accent=0,signal=0,landmark=0,ghost=0){
  return new T.ShaderMaterial({
   uniforms:{...uniforms,uHero:unit(hero),uAccent:unit(accent),uSignal:unit(signal),uLandmark:unit(landmark),uGhost:unit(ghost)},
   vertexColors:true,vertexShader:shader.formVert,fragmentShader:shader.formFrag,transparent:!!ghost,depthWrite:!ghost
  })
 }
 try{
  stage('models');
  const get=async name=>{
   const request=await fetch(new URL('./assets/'+name+'.glb',import.meta.url),{signal});
   if(!request.ok)throw Error(name+' '+request.status);
   const gltf=await loader.parseAsync(await request.arrayBuffer(),'');
   return gltf.scene
  };
  const assets=Promise.all(['district','courier','spire'].map(get));
  uniforms.uNoise.value=noise();uniforms.uSky.value=skyline();uniforms.uSigns.value=signage();
  const [kit,bike,spire]=await assets;
  signal.throwIfAborted?.();
  const modelsMs=performance.now()-before;
  stage('scene');
  const library={};
  kit.traverse(o=>{if(o.isMesh)library[o.name]=o.geometry});
  drawSurface('Sky',new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms,vertexShader:shader.skyVert,fragmentShader:shader.skyFrag,depthWrite:false
  }),scene).renderOrder=-1;
  const asphalt=road(scene,uniforms,budget);
  const city=decorate(scene,library,uniforms,shell(),shell(0,0,1),shell(0,1,1),shell(0,0,1),budget);
  const chips=contactTrail(scene),preview=forecast(scene);
  bindCourier(bike);
  const ghostBike=bike.clone(true);
  const player=courier(scene,bike,shell(1));
  const ghostMaterial=shell(1,0,0,0,.65);
  const ghost=courier(scene,ghostBike,ghostMaterial);
  ghost.root.visible=false;
  scene.add(spire);spire.traverse(o=>{if(o.isMesh)o.material=shell(0,0,0,1)});
  const look=new V(),camLoc={},target={},a={},b={};
  let cameraX=0,fov=59,lastD=-10,lean=0,ratio=1,scale=1,checks=0,spent=0;
  // Resizing discards the WebGL buffer. Queue requests until the next draw.
  let pendingMs=0,resizePending=true;
  function sample(ms){pendingMs=ms}
  function size(){resizePending=true}
  function resizeBuffer(){
   const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
   resizePending=false;
   ratio=Math.min(devicePixelRatio||1,budget?1.12:1.55,Math.sqrt((budget?740000:2120000)/(w*h)))*scale;
   renderer.setPixelRatio(ratio);renderer.setSize(w,h,false);camera.aspect=w/h;
   camera.updateProjectionMatrix()
  }
  function update(s,mode,dt,record,hint=null){
   if(pendingMs){adapt(pendingMs);pendingMs=0}
   if(resizePending)resizeBuffer();
   const d=s.d,x=s.x,menu=mode==='menu',narrow=camera.aspect<.86;
   const boosted=s.boostLeft>0||s.expressLeft>0;
   if(d<lastD||menu||mode==='countdown'){cameraX=x;lean=0}
   const speed=clamp((s.speed-12)/30,0,1);
   const g=GATES.find(g=>g.d>=d-5&&(!hint||g.d<hint.d)),h=HAZARDS.find(h=>h.d>=d-3);
   uniforms.uD.value=d;uniforms.uX.value=x;uniforms.uTime.value=s.elapsed;
   uniforms.uBoost.value=Number(boosted);
   uniforms.uGate.value.set(g?LANES[g.lane]:0,g?.d??-100,Number(g?.express??false),g?1:0);
   uniforms.uDirect.value.set(g?.safeLane!=null?LANES[g.safeLane]:0,g?.safeLane!=null?1:0);
   uniforms.uCrash.value.set(h?LANES[h.lane]:0,h?.d??-100);
   const violet=(1-Math.min(1,Math.abs(d-553)/111));
   uniforms.uMist.value.set(.227+.116*violet,.321-.066*violet,.48+.073*violet);
   asphalt(d,far);city(d,s.elapsed,far);
   frame(d,0,0,a);frame(d+13,0,0,b);
   const corner=b.yaw-a.yaw;
   lean+=(-clamp((s.bank??s.vx*.052)+corner*.69,-.43,.43)-lean)*(1-Math.exp(-dt*12));
   player.pose(d,x,-Math.atan2(s.vx,Math.max(24,s.speed))*.8,riderPose(s,corner,reduced));
   chips(s,reduced);preview(s,hint);
   uniforms.uImpact.value=reduced?0:s.rider?.impact??0;
   const prior=record&&mode==='running'?ghostAt(record,s.elapsed):null;
   const separation=prior?Math.hypot(prior.d-d,prior.x-x):0;
   ghost.root.visible=!!(prior&&prior.d>d-1.6&&prior.d<d+74&&separation>.55);
   if(ghost.root.visible){
    ghost.pose(prior.d,prior.x,0,coastPose(prior.d,s.elapsed));ghostMaterial.uniforms.uGhost.value=.68*clamp((separation-.55)*.76,0,1)
   }
   // The skyline landmark stays distant; a small world-space parallax avoids the
   // discontinuity of recycling the tower every time a road tile rolls over.
   spire.position.set(a.x+21-a.x*.23,a.y-5,a.z-154);
   // Beyond 16:9, trade peripheral field of view for a longer chase lens.
   // Move the camera back with the lens so the rear wheel stays in frame.
   const zoom=menu?1:clamp(camera.aspect*9/16,1,1.18),wide=zoom-1;
   if(menu){
    frame(d-(narrow?3.91:2.945),narrow?1.26:2.264,narrow?1.79:1.443,camLoc);
    frame(d+.691,narrow?-.34:-2.65,narrow?1.173:.951,target);
    fov=narrow?52:46
   }else{
    const follow=narrow?.91:.64;
    cameraX+=(x*follow-cameraX)*(1-Math.exp(-dt*(narrow?13:7.7)));
    const distance=narrow?6.28:5.09*zoom;
    const rise=.52*T.MathUtils.smoothstep(d,470,501)*(1-T.MathUtils.smoothstep(d,525,553));
    // Keep the horizon and near tyre in view as the vertical field narrows.
    frame(d-distance,cameraX,(narrow?2.45:2.34)-1.2*wide+rise,camLoc);
    frame(d+(narrow?9:12),cameraX*.65,1.32+5.2*wide,target);
    const desired=(narrow?66:58)+(reduced?0:speed*6+(boosted?2.2:0));
    if(mode==='countdown'||lastD<0)fov=desired;else fov+=(desired-fov)*(1-Math.exp(-dt*4));
   }
   camera.position.set(camLoc.x,camLoc.y,camLoc.z);
   camera.lookAt(look.set(target.x,target.y,target.z));
   if(!menu&&!reduced)camera.rotateZ(clamp(-lean*.078+corner*.071,-.042,.042));
   if(camera.zoom!==zoom||Math.abs(camera.fov-fov)>.008){
    camera.zoom=zoom;camera.fov=fov;camera.updateProjectionMatrix()
   }
   lastD=d
  }
  function render(){
   renderer.render(scene,camera);
   if(shaderError||gl.isContextLost())throw Error('3D presentation failed');
  }
  // Adapt presentation only. Leave input timing, state and ghost samples alone.
  function adapt(ms){
   if(ms<=0||ms>250)return;
   spent+=ms;checks++;
   if(checks>=75){
    const average=spent/checks;
    const goal=average>36?Math.max(.63,scale*.84):average<19?Math.min(1,scale+.05):scale;
    if(Math.abs(goal-scale)>.01){scale=goal;size()}
    checks=0;spent=0
   }
  }
  return {size,update,render,sample,
   async warm(){
    stage('shaders');
    if(renderer.extensions.has('KHR_parallel_shader_compile'))await renderer.compileAsync(scene,camera);
    signal.throwIfAborted?.();stage('frame');render();
    const info=renderer.info.render;
    return {modelsMs:Math.round(modelsMs),calls:info.calls,triangles:info.triangles}
   },
   dispose(){renderer.dispose()}
  }
 }catch(e){renderer.dispose();throw e}
}

