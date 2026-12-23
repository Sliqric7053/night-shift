// All lengths are metres. Positive angles roll right. Input is read-only.
// The crank is a display clock keyed to the run, shared across renderer swaps.
// No wall-clock time passes during pause, resize, menu or repeated draws.
const pedalling=new WeakMap();
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
function pedal(s,drive){
 let clock=pedalling.get(s);
 const t=s.elapsed,d=s.d;
 if(!clock||clock.t>t||clock.d>d){
  clock={phase:-1.42-4.6*t-.15*d,t,d,drive};
  pedalling.set(s,clock)
 }
 if(t>clock.t){
  // Auto gearing limits the fastest cadence to 108 rpm. Ease into a coast
  // when bracing, unloading the pedals almost entirely under hard braking.
  clock.phase-=(4.6*(t-clock.t)+.15*(d-clock.d))*(drive+clock.drive)*.5;
  clock.t=t;clock.d=d;clock.drive=drive
 }
 return clock.phase
}
export function riderPose(s,corner,reduced=false){
 const r=s.rider,load=r.brace;
 // Unbraked coasting is capped at 12 m/s² in the simulation.
 const brake=clamp((-s.acceleration-12)/16,0,1);
 const drive=(1-.4*load)*(1-.94*brake)*(1-.85*r.impact);
 const phase=pedal(s,drive),stroke=Math.sin(phase),push=Math.cos(phase);
 const scale=reduced?.42:1,effort=drive*scale;
 // Let the bicycle roll between the legs. The sprung rider lags the
 // handlebar on entry and carries weight through a rapid reversal.
 // The pedal needs extra road clearance as the fork compresses.
 const limit=.488-.084*brake-.03*load-.039*r.impact;
 const bank=clamp(.55*s.bank+.028*s.vx+.64*corner,-limit,limit);
 const turn=clamp(1.50*bank+.89*r.lean,-1,1);
 const roll=clamp(.36*r.lean+.10*corner-bank-.050*push*effort,-.415,.415);
 const hipX=scale*(.034*stroke*drive-.111*turn+r.kick);
 const drop=.84*r.compression+.017*load+.017*brake-.008*effort*Math.sin(2*phase);
 const hipBack=.075*brake-.035*load-.033*r.impact;
 const hipRoll=.059*push*effort-.09*turn*scale;
 const twist=scale*(.087*turn-.075*stroke*drive);
 const pitch=scale*clamp(.96*r.pitch+.011*brake+.015*drive*Math.cos(phase*2),-.04,.237);
 const sag=scale*clamp(.011*load+.033*brake+.16*r.compression+.018*r.impact,0,.058);
 const heel=scale*(.155*brake+.051*load);
 return {phase,bank,load,turn,roll,hipX,drop,hipBack,hipRoll,twist,pitch,sag,heel,
   lift:scale*(.022*load+.036*brake+.026*r.impact),gaze:scale*(.25*turn+.38*corner),headRoll:-(bank+roll)*.72,effort}
}

// Ghost samples contain only time, line and distance. Never borrow player loads.
export function coastPose(distance,time){
 return {phase:-1.42-4.6*time-.15*distance,bank:0,sag:0,load:0,turn:0,hipX:0,drop:0,hipBack:0,
   hipRoll:0,pitch:0,twist:0,roll:0,heel:0,effort:1,lift:0,gaze:0,headRoll:0}
}
