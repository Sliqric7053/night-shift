export const LENGTH=960, LANES=[-2.65,0,2.65], EDGE=3.45;
export const GATES=Array.from({length:15},(_,i)=>({id:i,d:52+i*60,lane:[1,0,2,1,2,0,1,2,0,2,1,0,1,2,0][i],express:[3,7,11].includes(i)}));
export const HAZARDS=Array.from({length:11},(_,i)=>({d:84+i*77,lane:[2,1,0,2,0,1,0,1,2,0,1][i]}));
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
export function newRun(){return {phase:'ready',x:0,vx:0,d:0,speed:14,elapsed:0,boostLeft:0,combo:0,bestCombo:0,perfect:0,good:0,missed:0,collisions:0,express:0,gateIndex:0,hazardIndex:0,feedback:'',feedbackLeft:0,samples:[],nextSample:0};}
export function start(s){s.phase='running';return s;}
function show(s,text){s.feedback=text;s.feedbackLeft=1.2}
export function nextGate(s){return GATES[s.gateIndex]||null;}
export function pulse(s){
 if(s.phase!=='running')return false;
 const g=nextGate(s);if(!g)return false;
 const gap=g.d-s.d, lateral=Math.abs(s.x-LANES[g.lane]);
 if(gap>14||gap<-3){show(s,'Hold for the next gate');return false;}
 if(lateral>1.1){show(s,'Line up with the illuminated lane');return false;}
 const perfect=Math.abs(gap)<=6;
 s.gateIndex++;s.combo++;s.bestCombo=Math.max(s.bestCombo,s.combo);
 if(perfect)s.perfect++;else s.good++;
 if(g.express){s.express++;s.boostLeft=3.1;show(s,'EXPRESS ROUTE · turbo!')}
 else{s.boostLeft=perfect?2.45:1.55;show(s,perfect?'PERFECT PULSE':'GOOD PULSE')}
 return true;
}
export function tick(s,dt,input={}){
 if(s.phase!=='running')return s;
 dt=clamp(Number(dt)||0,0,.05);
 const steer=clamp(Number(input.steer)||0,-1,1);
 s.vx+=(steer*6.8-s.vx)*Math.min(1,dt*10);
 s.x=clamp(s.x+s.vx*dt,-EDGE,EDGE);
 if(Math.abs(s.x)>=EDGE)s.vx*=.3;
 if(input.pulse)pulse(s);
 s.boostLeft=Math.max(0,s.boostLeft-dt);
 const target=input.brake?8:s.boostLeft>0?42:25;
 s.speed+=(target-s.speed)*Math.min(1,dt*(target>s.speed?1.7:3));
 s.speed=clamp(s.speed,5,45);
 const old=s.d;
 s.d=Math.min(LENGTH,s.d+s.speed*dt);
 s.elapsed+=dt;s.feedbackLeft=Math.max(0,s.feedbackLeft-dt);
 let g=nextGate(s);
 while(g&&s.d>g.d+3){s.gateIndex++;s.missed++;s.combo=0;show(s,'Pulse missed · keep riding');g=nextGate(s)}
 while(s.hazardIndex<HAZARDS.length&&s.d>=HAZARDS[s.hazardIndex].d){
  const h=HAZARDS[s.hazardIndex++];
  if(old<h.d&&Math.abs(s.x-LANES[h.lane])<.95){s.speed=Math.max(7,s.speed*.43);s.boostLeft=0;s.combo=0;s.collisions++;show(s,'BUMP · recover speed')}
 }
 if(s.elapsed>=s.nextSample){s.samples.push([+s.elapsed.toFixed(2),+s.d.toFixed(2),+s.x.toFixed(2)]);s.nextSample+=.1;}
 if(s.d>=LENGTH){s.phase='finished';s.samples.push([+s.elapsed.toFixed(2),LENGTH,+s.x.toFixed(2)]);}
 return s;
}
export function validRecord(record){
 if(!record||typeof record.time!=='number'||!(record.time>0&&record.time<400)||!Array.isArray(record.samples)||record.samples.length<2||record.samples.length>5000)return false;
 let t=-1,d=-1;
 for(const row of record.samples){if(!Array.isArray(row)||row.length!==3||!row.every(Number.isFinite)||row[0]<t||row[1]<d||row[1]>LENGTH||row[1]<0||Math.abs(row[2])>EDGE+.1)return false;t=row[0];d=row[1];}
 return d===LENGTH&&Math.abs(t-record.time)<.1;
}
export function ghostAt(record,t){
 if(!record||t<0||t>record.time)return null;
 const a=record.samples;let lo=0,hi=a.length-1;
 while(lo+1<hi){const mid=(lo+hi)>>1;if(a[mid][0]<t)lo=mid;else hi=mid;}
 const p=a[lo],q=a[hi],f=clamp((t-p[0])/Math.max(.001,q[0]-p[0]),0,1);return {d:p[1]+(q[1]-p[1])*f,x:p[2]+(q[2]-p[2])*f}
}
export const formatTime=t=>Number.isFinite(t)?(Math.floor(t/60)+':'+(t%60).toFixed(2).padStart(5,'0')):'--:--.--';
