// Deterministic keyboard maneuvers. Controller only chooses buttons, never edits the race.
// A tape row is [startStep, heldSteer, pulseEdge, heldBrake], 120 steps/second.
// Capture the state after tick i-1, before applying the row for step i.
import {writeFileSync,mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import * as core from './dist/race-core.mjs';
import * as original from './tests/fixtures/v2/dist/race-core.mjs';
import {routeSignal} from './dist/route-cues.mjs';
import {trial,routes} from './trials.mjs';
const {HZ,LANES}=core;
const controls=trial().tape;
const base=new Map(controls.map(([n,...r])=>[n,r]));
export const profiles={
  clean:{turn:1692}, close:{turn:1650}, graze:{turn:1648}, hit:{turn:1634},
  recovery:{turn:1634,reverse:1672,brake:1672},
  unbraked:{turn:1634,reverse:1672},
};
const guide=(s,api)=>{
  const g=api.nextGate(s), h=api.nextHazard(s);
  const target=g?LANES[g.lane]:0;
  let aim=target;
  if (h&&(!g||h.d<g.d)) {
    const o=LANES[h.lane],side=s.x-o;
    if(target===o) aim=o+Math.sign(side||1)*2.65;
    else if(side*(target-o)<0&&Math.abs(side)>=.95) aim=Math.sign(s.x)*2.65;
  }
  const err=aim-s.x-.122*s.vx;
  return [Math.abs(err)<.32?0:Math.sign(err),!!(g&&g.d-s.d<=1.5&&Math.abs(s.x-target)<1.02)];
};
export function makeTape({turn,reverse=Infinity,brake=Infinity}) {
  const s=core.start(core.newRun()),tape=[];
  let steer=0,held=0,heldBrake=0,adjust=0;
  while(s.phase==='running'&&s.steps<18000) {
    const i=s.steps;
    let pulse=0,down=0;
    if(i<=1618) [steer,pulse]=base.get(i)??[steer,0];
    else if(s.d<520) {
      steer=i>=reverse?-1:i>=turn?1:0;
      down=+(i>=brake);
    } else {
      const [want,ready]=guide(s,core);
      if(i>=adjust){steer=want;adjust=i+12;}
      pulse=+ready;
    }
    if(held!==steer||heldBrake!==down||pulse)tape.push([i,steer,pulse,down]);
    held=steer;heldBrake=down;
    core.tick(s,2/HZ,{steer,pulse,brake:down});
  }
  assert.equal(s.phase,'finished');
  return tape;
}
export function play(tape,{api=core,trace=false,ghost=null,group=1}={}) {
  const s=api.start(api.newRun()),frames=[],lines={},events=[];
  let index=0,steer=0,brake=0,last='',measured=null;
  while(s.phase==='running'&&s.steps<18000) {
    const i=s.steps;
    let pulse=0;
    if(i===tape[index]?.[0])[,steer,pulse,brake=0]=tape[index++];
    const n=Math.min(group,(tape[index]?.[0]??Infinity)-i);
    assert.ok(n>0);
    const d=s.d,x=s.x;
    if(trace&&i>=1440&&i<=2160){
      const cue=api.gateCue(s),signal=routeSignal(s,ghost);
      const p=s.bend?.pass;
      frames.push({step:i,t:s.elapsed,d:s.d,x:s.x,vx:s.vx,speed:s.speed,bank:s.bank,
        input:{steer,brake,pulse},rider:{...s.rider},kind:p?.kind??null,
        clearance:p?.clearance??null,combo:s.combo,collisions:s.collisions,
        guide:[cue?.label,cue?.hint],feedback:s.feedbackLeft?s.feedback:'',
        split:s.bend?.seconds??null,board:signal?.text??null});
      const message=[cue?.label,cue?.hint,signal?.text,s.feedbackLeft?s.feedback:''].join(' / ');
      if(last!==message)events.push([i,s.d,message]);
      last=message;
      if(signal?.gateId===7&&signal.phase==='result'&&!measured)
        measured={seconds:signal.seconds,ghostSeconds:signal.ghostSeconds,delta:signal.delta};
    }
    api.tick(s,n/HZ,{steer,pulse,brake});
    for(const mark of [476,486,496,520,530,540,565,592])if(d<mark&&mark<=s.d){
      const f=(mark-d)/(s.d-d);
      lines[mark]={t:(i+n*f)/HZ,x:x+(s.x-x)*f};
    }
  }
  assert.equal(index,tape.length);
  assert.equal(s.phase,'finished');
  const summary={bend:s.bend,span486to540:lines[540].t-lines[486].t,lines,measured,
    finish:s.elapsed,collisions:s.collisions,perfect:s.perfect,missed:s.missed,
    valid:api.validRecord({time:s.elapsed,samples:s.samples})};
  return {s,frames,events,summary};
}

// From one identical approach, sweep every 60 Hz correction opportunity.
// The advertised target is a *left-side* clearance then the right exit gate.
export function boundary(){
  const s=core.start(core.newRun());
  let steer=0,offer,warning,hold;
  while(s.steps<1634){
    const i=s.steps, [turn,pulse]=base.get(i)??[steer,0];
    steer=turn;
    core.tick(s,2/HZ,{steer,pulse});
    const c=core.gateCue(s);
    if(!offer&&c?.gate.id===7)offer=[s.steps,s.d,c.hint];
    if(!warning&&s.feedback.startsWith('AFTER GATE'))warning=[s.steps,s.d,s.feedback];
    if(!hold&&c?.label==='HOLD LEFT'&&s.d>482)hold=[s.steps,s.d,c.hint];
  }
  const rows=[];
  for(const brake of [false,true])for(let reverse=1634;reverse<=1692;reverse+=2){
    const a=structuredClone(s);
    while(a.d<520) {
      const correcting=a.steps>=reverse;
      core.tick(a,2/HZ,{steer:correcting?-1:1,brake:brake&&correcting});
    }
    const p=a.bend.pass;
    rows.push({brake,reverse,clearance:p.clearance,kind:p.kind,side:p.side,speed:p.after});
  }
  const limits=[false,true].map(brake=>{
    const best=rows.filter(r=>r.brake===brake&&r.kind==='clear'&&r.side===-1).at(-1);
    const next=rows.find(r=>r.brake===brake&&r.reverse===best.reverse+2);
    return {best,next,leadSeconds:(best.reverse-warning[0])/HZ,offerLead:(best.reverse-offer[0])/HZ,postPulseSeconds:(best.reverse-hold[0])/HZ};
  });
  return {offer,warning,hold,limits,rows};
}

export function sameCourse(r1,r2) {
  for(const key of ['elapsed','d','x','vx','bank','speed','acceleration','bestCombo','perfect','good',
    'apex','missed','collisions','express','safe','choices','samples','splits']) {
    assert.deepEqual(r2[key],r1[key],key);
  }
}
export function compareRoutes(){
  const results=[];
  for(const route of routes)for(const hz of [30,60,120]){
    const t=trial({route,hz}),before=play(t.tape,{api:original}),now=play(t.tape);
    sameCourse(before.s,now.s);sameCourse(t.s,now.s);
    results.push({route,hz,finish:now.s.elapsed,collisions:now.s.collisions,
      side:now.s.bend.pass.side,clearance:now.s.bend.pass.clearance,seconds:now.s.bend.seconds});
  }
  return results;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const output='test-results/bend/';
  mkdirSync(output,{recursive:true});
  const save=(name,data,pretty=true)=>writeFileSync(output+name+'.json',JSON.stringify(data,null,pretty?2:0)+'\n');
  const cases={};
  const ref=play(makeTape(profiles.clean)).s,ghost={time:ref.elapsed,samples:ref.samples};
  for(const [name,profile] of Object.entries(profiles)) {
    const tape=makeTape(profile),run=play(tape,{trace:true,ghost});
    const repeats=[];
    for(let i=0;i<3;i++){
      const before=play(tape,{api:original}),after=play(tape,{trace:true,ghost});
      sameCourse(before.s,after.s);assert.deepEqual(after.frames,run.frames);
      repeats.push([before.s.elapsed,after.s.elapsed,after.s.bend.seconds,after.s.bend.pass.kind]);
    }
    const {frames,summary,events}=run;
    save(name+'-inputs',{hz:HZ,columns:['step','steer','pulse','brake'],profile,tape});
    save(name+'-trace',{hz:HZ,summary,events,frames},false);
    const band=frames.filter(f=>f.d>=510&&f.d<560);
    const peak=key=>Math.max(...band.map(f=>Math.abs(f.rider[key])));
    cases[name]={...summary,repeats,deltaVsClean:summary.bend.seconds-ref.bend.seconds,
      peak:{compression:peak('compression'),impact:peak('impact'),kick:peak('kick'),pitch:peak('pitch')}};
    console.log(name,summary.bend.pass.kind,summary.bend.pass.clearance.toFixed(5),
      summary.bend.seconds.toFixed(6),summary.span486to540.toFixed(6),summary.finish.toFixed(6),
      summary.collisions,summary.missed,cases[name].peak);
  }
  const f=boundary();
  save('maneuvers',cases);save('all-routes',compareRoutes());save('last-correction',f);
  console.log('approach',f.offer,'hold',f.hold,'limits',f.limits);
}
