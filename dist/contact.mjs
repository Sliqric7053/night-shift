// Renderer only. The simulation owns the pass time, side, clearance and impulse.
export function contact(s) {
 const p=s.lastPass;
 if(!p||p.kind==='clear'||s.elapsed<p.t||s.elapsed-p.t>.48)return null;
 return p;
}

// A small fan of wheel scuffs. The swept hit decides which side was touched.
// Let each little streak fall under gravity as the moving wheel pulls away.
export function scuffs(s,reduced,emit){
 const p=contact(s);
 if(!p||reduced)return;
 const t=s.elapsed-p.t,hard=p.kind==='hit',strength=Math.min(1,p.lost/18);
 const n=hard?26:21;
 for(let i=0;i<n;i++){
  const side=hard?(i%2?1:-1):-(p.side||1);
  const seed=(i*7%19)/19,fire=(i%7)*.038,age=t-fire;
  if(age<0||age>.22)continue;
  const vx=side*(1.6+seed*5.9)*strength;
  const vz=3+(i*17%13)*.64,vy=1.5+(i*11%17)*.27;
  const x=s.x+side*.18+age*vx,y=.13+vy*age-4.905*age*age;
  const d=s.d-.24-age*vz;
  const duration=.066*(1-age/.25);
  emit(x,y,d,x+vx*duration,y+(vy-9.81*age)*duration,d-vz*duration,
   (.034+.02*seed)*(1-age/.25),i%3);
 }
}
export function exchange(d){
 const f=Math.min(1,Math.max(0,(d-522)/23));
 return -2.65+5.3*f*f*(3-2*f);
}
