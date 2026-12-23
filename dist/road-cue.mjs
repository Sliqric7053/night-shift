// Pavement geometry in race metres. Both drawing paths use these same quads.
// The estimate never moves the bike or touches the score or actual contact.
import {LANES,CLEARANCE} from './race-core.mjs';
export const ink=['#541731','#ff535c','#ffe5ab','#fffdec','#121a31','#85fff0','#ffae38'];
export const alpha=[.68,.90,.96,1,.84,.76,.88];
export function roadCue(s,cue,emit){
 if(!cue||s.phase!=='running'||cue.d<=s.d)return;
 const {action,phase,side}=cue;
 const x=LANES[cue.lane],end=cue.d-.44;
 const begin=Math.max(s.d+.78,end-25,action==='after'?cue.after:0);
 if(begin>=end)return;
 // Project short road segments so that they follow changes in grade.
 function strip(tone,left,right,start,finish){
  for(let a=start;a<finish;a+=1.8){
   const b=Math.min(finish,a+1.8);
   emit(tone,left,a,right,a,right,b,left,b)
  }
 }
 if(phase==='hold'){
  const track=x+side*1.62;
  strip(5,track-.049,track+.049,begin,end);
  if(!cue.ifTurn)return;
 }
 const hold=phase==='hold',risk=phase==='risk';
 // Cover only the swept strip. A player's safe hold never paints their line red.
 const a=hold?x+Math.min(0,side*CLEARANCE):x-CLEARANCE;
 const b=hold?x+Math.max(0,side*CLEARANCE):x+CLEARANCE;
 const start=hold?Math.max(begin,end-13):begin;
 strip(0,a,b,start,end);
 const tone=hold?6:1;
 strip(tone,a,a+.055,start,end);strip(tone,b-.055,b,start,end);
 for(let m=end-1.55;m>start+.05;m-=2.35){
  const l=side===1?b-.06:a+.06,r=side===1?a+.06:b-.06;
  emit(tone,l,m,r,m+.79,r,m+1.19,l,m+.40)
 }
 if(!side||hold||action==='none'||action==='mark')return;
 // Two opposing bars indicate braking. Direction always uses a lateral
 // chevron on the open shoulder of the conflict, after the pulse if needed.
 if(action==='brake'){
  for(let i=0;i<2;i++){
   const u=begin+.1+i*1.55;
   if(u+1.34>end)break;
   for(const sign of [-1,1]){
    emit(4,x,u,x+.94*sign,u+.60,x+.94*sign,u+1.34,x,u+.74);
    emit(3,x,u+.13,x+.84*sign,u+.69,x+.84*sign,u+1.13,x,u+.57)
   }
  }
 }
 for(const shift of [4.4,11.6,18.8]){
  const d=end-shift;
  if(d-1.42<begin)continue;
  const base=x+side*.66;
  for(const sign of [-1,1]){
   emit(4,base+side*.51,d,base-side*.1,d+sign*1.42,base+side*.51,d+sign*1.42,base+side*1.18,d);
   emit(risk?3:2,base+side*.68,d,base+side*.1,d+sign*1.23,base+side*.45,d+sign*1.23,base+side*1.01,d)
  }
 }
}

// Only unify directions when the road and the HUD refer to the same block.
// A nearer pulse window or a downstream planning mark keeps its own timing.
export function guideForRoad(cue,projection,d){
 if(!cue||cue.ready||projection?.phase!=='risk'||cue.hazard?.d!==projection.d)return cue;
 const {lane,side,action}=projection;
 const move=side===0?'':side<0?'LEFT':'RIGHT';
 // A crossed fork may point to a later gate on the opposite side. Highlight
 // just the tested escape, never both branches or a direction with no test.
 const same=(cue.guideLane-lane)*side>0;
 const guideLane=!side?4:same?cue.guideLane:lane+side;
 const hold=same&&cue.label==='HOLD '+move;
 const label=hold?cue.label:['LEFT','CENTER','RIGHT'][lane]+' BLOCKED';
 const hint=!side?'WATCH BLOCK':action==='brake'?'BRAKE + STEER '+move:'DODGE '+move;
 return {...cue,guideGap:projection.d-d,guideLane,label,hint,avoid:projection}
}
