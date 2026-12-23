import {roadCue,ink,alpha} from './road-cue.mjs';
import {exchange,scuffs} from './contact.mjs';
import {drawForkSign} from './route-cues.mjs';
// CPU-only projection. Keep the route and gate positions in metres even on
// machines that cannot create a WebGL context. This module never fetches a GLB.
import * as race from './race-core.mjs';
import {frame,bridge,canopy} from './route.mjs';
const {LANES,GATES,HAZARDS,LENGTH,ghostAt}=race;
const markers=race.GATE_MARKERS||GATES;
const signals=[
 ...markers.map(g=>({type:'gate',...g})),
 ...HAZARDS.map(h=>({type:'hazard',...h})),
 ...[24,186,489,701,882].map((d,i)=>({type:'rail',d,i})),
 ...[307,379,451].map(d=>({type:'arch',d})),
 {type:'finish',d:LENGTH}
].sort((a,b)=>b.d-a.d);
const stations=['U8     KOTTBUSSER TOR','U1     SCHLESISCHES TOR','S     WARSCHAUER STR.','U8     MORITZPLATZ','U2     ALEXANDERPLATZ'];
const mint='#58ffe9',amber='#ffb041',dark='#101d34';
let sky=null,skyW=0,skyH=0;
function sunset(w,h){
 const img=document.createElement('canvas');img.width=w;img.height=h;
 const c=img.getContext('2d'),g=c.createLinearGradient(0,0,0,h*.59);
 g.addColorStop(0,'#19214d');g.addColorStop(.47,'#764c76');g.addColorStop(.69,'#e28b73');g.addColorStop(.87,'#354064');g.addColorStop(1,'#111f37');
 c.fillStyle=g;c.fillRect(0,0,w,h);
 c.fillStyle='#ffda91';c.beginPath();c.arc(.636*w,.238*h,.062*h,0,Math.PI*2);c.fill();
 for(let i=0;i<36;i++){
  const x=i*w/36,y=h*(.32+.073*Math.cos(i*13.72));
  c.fillStyle=i%3?'#3e4169':'#2e365d';c.fillRect(x,y,w/36+1,.49*h-y);
  c.fillStyle='#f6b37688';for(let j=0;j<5;j++)c.fillRect(x+4,y+6+j*h*.021,w*.014,1.8);
 }
 c.fillStyle='#26304c';c.fillRect(.508*w,.063*h,.002*w,.404*h);c.fillRect(.505*w,.202*h,.008*w,.281*h);
 c.beginPath();c.arc(.509*w,.194*h,.031*h,0,Math.PI*2);c.fill();
 c.fillStyle='#fbb27d';c.fillRect(.509*w-.03*h,.187*h,.06*h,.005*h);
 skyW=w;skyH=h;return img
}
export function paintRace(c,s,record,mode,reduced,hint=null){
 const {width:w,height:h}=c.canvas;
 if(!w||!h)return;
 if(!sky||w!==skyW||h!==skyH)sky=sunset(w,h);
 c.drawImage(sky,0,0);
 const rise=.4*Math.min(1,Math.max(0,(s.d-470)/31),Math.max(0,(553-s.d)/28));
 // Use the same lens and distance compensation as the 3D chase camera.
 const zoom=mode==='menu'?1:Math.min(1.18,Math.max(1,w/h*9/16));
 const d=s.d,cam=frame(d-5.7*zoom,s.x*(w<h?.88:.67),2.52+rise),here=frame(d),next=frame(d+13);
 const yaw=here.yaw*.7+next.yaw*.3,cs=Math.cos(yaw),sn=Math.sin(yaw);
 const focal=Math.min(h*.89,w*1.13)*zoom*(s.boostLeft>0&&!reduced?.932:1);
 const horizon=h*.449+focal*here.grade;
 function project(x,height,dist){
  const pt=frame(dist,x,height);
  const a=pt.x-cam.x,z=cam.z-pt.z,t=focal/Math.max(.5,z*cs+a*sn);
  return [w*.5+(a*cs-z*sn)*t,horizon+(cam.y-pt.y)*t,t]
 }
 function poly(color,...pts){
  c.fillStyle=color;c.beginPath();c.moveTo(pts[0][0],pts[0][1]);
  for(let i=1;i<pts.length;i++)c.lineTo(pts[i][0],pts[i][1]);
  c.closePath();c.fill()
 }
 function path(color,width,...pts){
  c.strokeStyle=color;c.lineWidth=Math.max(.002,width);c.beginPath();c.moveTo(pts[0][0],pts[0][1]);
  for(let i=1;i<pts.length;i++)c.lineTo(pts[i][0],pts[i][1]);c.stroke()
 }
 function text(value,x,y,size,color){
  if(size<4||size>350)return;c.font='bold '+size.toFixed(1)+'px sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillStyle=color;c.fillText(value,x,y)
 }
 function disc(x,y,r,col){c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fill()}
 c.lineCap='butt';c.lineJoin='round';
 const first=Math.floor(d/4)*4;
 for(let j=29;j>=-1;j--){
  const front=Math.max(first+4*j,d-4.9),back=first+4*(j+1);
  if(back<=front)continue;
  const n=project(0,0,front);
  poly(j>15?'#334766':j>8?'#263853':'#192940',project(-4.2,0,front),project(-4.2,0,back),project(4.2,0,back),project(4.2,0,front));
  for(const side of [-1,1]){
   const x=side*4.08,open=bridge(front)||(front>182&&front<302&&side<0);
   const p=project(x,0,front),q=project(x,0,back);
   poly(open?'#3a3548':'#334460',p,q,project(x*1.7,0,back),project(x*1.7,0,front));
   path(Math.sin(front*.043)>.03?'#ff9b70':'#71cbef',n[2]*.052,p,q);
   if(open){
    path('#273551',n[2]*.13,project(x,.82,front),project(x,.82,back));
    path('#6a7c90',n[2]*.063,p,project(x,.89,front))
   }else if(j>=0){
    const block=Math.floor(front/12)+(side>0?7:0),b=side*6.02,top=6.9+3*Math.sin(block*3.79);
    const l=project(b,0,front),r=project(b,0,back);
    poly(block%2?'#253356':'#313e63',l,r,project(b,top,back),project(b,top,front));
    if(j<17){
     for(let k=1;k<top-.64;k+=1.51){
      const on=(block*11+k*5+front)%7>4;
      poly(on?(block%3?'#f8a871':'#91dbe8'):'#172948',project(b,k,front+.51),project(b,k+.85,front+.51),project(b,k+.85,back-.54),project(b,k,back-.54))
     }
     path('#526586',n[2]*.154,project(b,top,front),project(b,top,back));
     if(front%12===0)path(block%2?'#f4846d':'#7bdef1',n[2]*.111,project(b,2.4,front),project(b,2.4,back))
    }
   }
   if(j<12){
    path('#92a4b7',n[2]*.034,project(1.325*side,0,front),project(1.325*side,0,front+1.85));
    const a=side*(2.88+.24*Math.cos(front*.77));
    poly(side>0?'#64b4ec23':'#f779641f',project(a-.43,0,front),project(a-.12,0,back),project(a+.27,0,back),project(a+.63,0,front))
   }
   if(front%16===0&&j>=0){
    const b=side*4.62,l=project(b,0,front),light=project(side*3.53,5.13,front);
    path('#13233b',l[2]*.087,l,project(b,4.92,front),light);
    path('#ffe5a0',l[2]*.066,light,project(side*4.04,5,front))
   }
  }
  if(front>=496&&front<548&&front>d-3){
   for(const left of [true,false]){
    const a=left?exchange(front):2.65,b=left?exchange(back):2.65;
    if(left&&a>2.36)continue;
    const tone=left?amber:mint;
    poly(left?'#3c2c2d':'#113440',project(a-.84,0,front),project(a+.84,0,front),project(b+.84,0,back),project(b-.84,0,back));
    for(const side of [-1,1])path(tone,n[2]*.072,project(a+.84*side,0,front),project(b+.84*side,0,back));
    path(tone,n[2]*.155,project(a-.65,0,front),project((b+a)*.5,0,front+.59),project(a+.65,0,front))
   }
   if(front<520){
    const a=Math.min(.95,(front-496)*.054),b=Math.min(.95,(back-496)*.054);
    poly('#531b33',project(-a,0,front),project(a,0,front),project(b,0,back),project(-b,0,back));
    for(const side of [-1,1])path('#ff695e',n[2]*.09,project(side*a,0,front),project(side*b,0,back));
    path('#da4846',n[2]*.2,project(-a,0,front),project(0,0,front+1.37),project(a,0,front))
   }
  }
  if(canopy(front)&&front%8===0){
   const deck=[[-4.5,0],[-4.5,3.54],[-3.4,4.96],[3.4,4.96],[4.5,3.54],[4.5,0]].map(([x,y])=>project(x,y,front));
   path('#212340',n[2]*.32,...deck);path('#c383ff',n[2]*.058,...deck.slice(1,5))
  }
 }

 if(hint){
  c.save();
  roadCue(s,hint,(tone,x,d,X,D,u,t,U,T)=>{
   c.globalAlpha=alpha[tone];
   poly(ink[tone],project(x,0,d),project(X,0,D),project(u,0,t),project(U,0,T))
  });
  c.restore()
 }
 for(const o of signals){
  const gap=o.d-d;if(gap<-3.45||gap>88)continue;
  const x=LANES[o.lane]||0,[X,Y,S]=project(x,0,o.d),color=o.express?amber:mint;
  if(o.type==='gate'){
   if(gap>58&&Math.abs(frame(o.d).yaw-yaw)>.42)continue;
   const points=[[-1.224,0],[-1.224,2.4],[-.914,2.78],[.914,2.78],[1.224,2.4],[1.224,0]].map(([a,b])=>project(x+a,b,o.d));
   path(dark,S*.267,...points);path(color,Math.max(1.7,S*.091),...points);
   if(gap>-.5)drawForkSign(c,o,...project(x,2.78,o.d));
   if(gap<29&&gap>-.62&&(!hint||o.d<hint.d))for(let k=1;k<=4;k++){
    const t=o.d-k*2.08;
    if(t>d-3.1)path(color,S*.108,project(x-.81,0,t-.47),project(x,0,t),project(x+.81,0,t-.47))
   }
  }else if(o.type==='hazard'){
   const pinch=o.d===race.BEND.barrier;
   if(pinch&&d<519.36){
    const [x,y,r]=project(0,1.42,o.d);
    c.fillStyle='#311027';c.fillRect(x-.613*r,y-.613*r,1.226*r,1.226*r);
    c.lineWidth=.094*r;c.strokeStyle='#ff3b55';c.strokeRect(x-.548*r,y-.548*r,1.096*r,1.096*r);
    for(const side of [-1,1])path('#fff2bf',.155*r,[x+side*.34*r,y-.34*r],[x-side*.34*r,y+.34*r])
   }
   c.save();c.translate(X,0);c.scale(pinch?.84:1,1);c.translate(-X,0);
   c.fillStyle='#8c213d';c.fillRect(X-.86*S,Y-.84*S,1.72*S,.84*S);
   for(let j=-2;j<=2;j++)path('#ffcd8b',.135*S,[X+(.29*j-.1)*S,Y-.187*S],[X+(.29*j+.08)*S,Y-.661*S]);
   path('#ff4a62',.087*S,[X-.86*S,Y-.79*S],[X+.86*S,Y-.79*S]);c.restore()
  }else if(o.type==='finish'){
   path(mint,.17*S,[X-4*S,Y],[X-4*S,Y-4*S],[X+4*S,Y-4*S],[X+4*S,Y]);
   for(let i=0;i<16;i++){c.fillStyle=i%2?'#ffffff':dark;c.fillRect(X+(-4+i*.5)*S,Y-4.1*S,.5*S,.41*S)}
   text('ZIEL    /    960 M',X,Y-3.43*S,.303*S,mint)
  }else if(o.type==='rail'){
   path('#16293f',.57*S,[X-5.31*S,Y],[X-5.31*S,Y-5.42*S],[X+5.31*S,Y-5.42*S],[X+5.31*S,Y]);
   c.fillStyle='#e99b2b';c.fillRect(X-12*S,Y-8.16*S,24*S,2.59*S);
   c.fillStyle='#ffedb9';for(let j=-8;j<8;j++)c.fillRect(X+1.5*j*S,Y-7.5*S,1.19*S,1.32*S);
   c.fillStyle='#142441';c.fillRect(X-13*S,Y-6*S,26*S,.893*S);
   text(stations[o.i],X,Y-5.574*S,.416*S,'#b3edef')
  }else{
   for(let sign of [-1,1]){
    const x=X+sign*5.73*S;
    c.fillStyle='#803f4e';c.fillRect(x-1.11*S,Y-8.66*S,2.22*S,8.66*S);
    poly('#243d56',[x-1.33*S,Y-8.66*S],[x,Y-12.77*S],[x+1.33*S,Y-8.66*S]);
    for(let i=-1;i<=1;i++)path('#ffc086',.093*S,[x+i*.41*S,Y-5.63*S],[x+i*.41*S,Y-3.5*S])
   }
   c.strokeStyle='#c68157';c.lineWidth=.648*S;c.beginPath();c.arc(X,Y-3*S,5.42*S,Math.PI,2*Math.PI);c.stroke();
   text('OBERBAUMBRÜCKE',X,Y-8.42*S,.332*S,'#fff0c4')
  }
 }
 function bike(x,distance,ghost){
  const [X,Y,S]=project(x,0,distance);
  c.save();c.lineCap='round';c.translate(X,Y);c.scale(S*1.1,S*1.1);
  c.globalAlpha=ghost?.29:1;
  c.fillStyle='#061127aa';c.beginPath();c.ellipse(0,0,.51,.092,0,0,Math.PI*2);c.fill();
  const r=ghost?null:s.rider;
  const curve=(next.yaw-here.yaw)*.54;
  const roll=ghost?0:s.bank+curve,counter=r?r.lean-s.bank-.68*curve:0;
  const down=r?.compression??0,kick=(r?.kick??0)*(reduced?.4:1),pitch=(r?.pitch??0)*(reduced?.5:1);
  c.rotate(roll);
  c.lineWidth=.103;c.strokeStyle='#081321';c.beginPath();c.ellipse(0,-.394,.076,.386,0,0,Math.PI*2);c.stroke();
  c.lineWidth=.014;c.strokeStyle=mint;c.stroke();
  for(let sign of [-1,1]){
   const pedal=.489+sign*.17*Math.sin(distance*.353);
   path(ghost?mint:'#eb6644',.07,[0,-.42],[sign*.149,-.93],[0,-1.19]);
   const knee=.207+.071*(r?.brace??0);
   path(ghost?mint:'#192337',.142,[kick+sign*.104,-1.128+down],[kick*.5+sign*knee,-(.81+pedal*.12)+down*.4],[sign*.17,-pedal]);
   path('#dae8e6',.062,[sign*.122,-pedal],[sign*.207,-pedal]);
   const elbow=sign*(.375+.061*(r?.brace??0))+kick*.5+.18*counter;
   const shoulder=[sign*.207+kick+.39*counter,-1.43+down+pitch*.21];
   path('#152439',.115,shoulder,[elbow,-1.17+down*.5],[sign*.261,-1]);
   path(ghost?mint:'#fc6339',.139,shoulder,[elbow,-1.244+down*.54])
  }
  c.translate(kick,-1.064+down);c.rotate(counter);c.scale(1,1-pitch*.45);c.translate(0,1.064);
  disc(0,-1.628,.194,'#102137');disc(0,-1.674,.179,'#f2f1e8');
  path(mint,.046,[-.139,-1.611],[.139,-1.611]);
  poly(dark,[-.25,-1.501],[.25,-1.501],[.218,-.956],[-.218,-.956]);
  poly(ghost?mint:'#ff9d45',[-.204,-1.474],[.204,-1.474],[.185,-1.091],[-.185,-1.091]);
  for(let j=-1;j<2;j++)path('#fff0cb',.022,[-.032+j*.055,-1.25],[.023+j*.055,-1.331]);
  path('#ff4a65',.036,[-.148,-1.032],[.148,-1.032]);c.restore()
 }
 const ghost=record&&mode==='running'?ghostAt(record,s.elapsed):null;
 if(ghost&&ghost.d>d-1.5&&ghost.d<d+77&&Math.hypot(ghost.d-d,ghost.x-s.x)>.58)bike(ghost.x,ghost.d,true);
 bike(s.x,d,false);
 scuffs(s,reduced,(x,y,a,X,Y,b,t,i)=>{
  const p=project(x,y,a),q=project(X,Y,b);path(i===0?'#ff6c1d':'#fff4c4',Math.max(1,t*p[2]),p,q)
 })
}

