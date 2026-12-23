// Offline replay. Screen cadence samples the identical 120 Hz legal tapes.
// The separate 24-route check generates new control tapes at each cadence.
import {writeFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {projectedCue,PREVIEW_STEPS} from './dist/projected-cue.mjs';
import {ride,sweep,first,bend} from './scenarios.mjs';
import {routes,trial} from './trials.mjs';
import * as previous from './tests/fixtures/v3/dist/race-core.mjs';
import {HZ,gateCue,nextHazard,tick,validRecord} from './dist/race-core.mjs';

export const cases=[...first.map(c=>({...c,name:String(c.d)})),
 ...Object.entries(bend).map(([name,tape])=>({name,tape,d:520,side:name==='direct'?1:-1}))];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' differs from '+b);
export function follow(s,steer,brake) {
  // Deliberately replay complete state with 1/120 s calls, separate from
  // the lightweight projection snapshots and their batched substeps.
  const a=structuredClone(s),target=nextHazard(a);
  for(let i=0;i<PREVIEW_STEPS&&a.d<target.d;i++)tick(a,1/HZ,{steer,brake});
  return a.d>=target.d?a.lastPass:null;
}

export function analyze(c,verify=true) {
  const {name,tape,d,side}=c;
  const frames=[],events=[];
  let last='',checks=0,turnChecks=0,actions=0;
  const s=ride(tape,{to:d,onFrame:(r,held)=>{
    if(nextHazard(r)?.d!==d||d-r.d>60)return;
    const q=projectedCue(r,held);
    const old=gateCue(r);
    const dodge=old?.hazard?.d===d&&old?.hint.startsWith('DODGE');
    const f={step:r.steps,d:r.d,x:r.x,vx:r.vx,bank:r.bank,speed:r.speed,
      steer:held.steer,brake:held.brake,pulse:held.pulse,oldDodge:!!dodge,q};
    frames.push(f);
    const tag=q?[q.phase,q.action,q.side,q.ifTurn?'cut':''].join('/'):'';
    if(tag!==last){events.push({step:r.steps,d:r.d,tag});last=tag;}
    if(!q||!verify)return;
    const p=follow(r,held.steer,held.brake);
    assert.equal(p.d,d);near(q.x,p.x);near(q.clearance,p.clearance);near(q.eta,p.t-r.elapsed);
    checks++;
    if(q.ifTurn){
      const turn=follow(r,-q.side,false);assert.equal(turn.d,d);
      near(q.ifTurn.clearance,turn.clearance);near(q.ifTurn.x,turn.x);near(q.ifTurn.eta,turn.t-r.elapsed);
      assert.ok(turn.clearance<0&&q.clearance>=0);turnChecks++;
    }
    if(q.phase==='risk'){
      assert.ok(q.clearance<0);
      if(q.action!=='none'){
        const clear=follow(r,q.side,q.action==='brake');
        assert.equal(clear.kind,'clear');assert.equal(clear.side,q.side);actions++;
      }
    }
  }});
  const data=s.lastPass.kind==='clear'?null:sweep(c);
  const cadence=[30,60,120].map(hz=>{
    const every=HZ/hz, shown=frames.filter(f=>f.step%every===0);
    const at=fn=>shown.find(fn)?.step??null;
    const first=at(f=>f.q),cut=at(f=>f.q?.ifTurn),risk=at(f=>f.q?.phase==='risk');
    const brake=at(f=>f.q?.action==='brake'),oldDodge=at(f=>f.oldDodge);
    const latest=key=>data?.rows.filter(r=>r.step%every===0&&r[key].kind==='clear'&&r[key].exitSide===side).at(-1)?.step??null;
    const lastBrake=latest('braked'),lastSteer=latest('free');
    const lead=n=>n==null||lastBrake==null?null:(lastBrake-n)/HZ;
    let runs=0,active=false,riskFrames=0;
    for(const f of shown){
      const on=f.q?.phase==='risk';
      if(on){riskFrames++;if(!active)runs++;}
      active=on;
    }
    return {hz,first,cut,risk,brake,oldDodge,lastSteer,lastBrake,planLead:lead(first),
      riskLead:lead(risk),brakeLead:lead(brake),oldDodgeLead:lead(oldDodge),
      riskBeforeContact:risk==null?null:s.lastPass.t-risk/HZ,runs,riskFrames};
  });
  return {name,d,pass:s.lastPass,events,cadence,checks,turnChecks,actions,frames,
    boundary:data?{free:data.free,braked:data.braked}:null,sweep:data?.rows};
}

export function routeMatrix(){
  const out=[];
  for(const hz of [30,60,120])for(const route of routes){
    const run=trial({hz,route}),freq=HZ/hz;
    let warnings=0,plans=0,holds=0,cut=0,frames=0;
    const q=ride(run.tape,{onFrame:(s,held)=>{
      if(s.steps%freq)return;
      frames++;
      const cue=projectedCue(s,held);
      if(cue?.phase==='risk')warnings++;
      if(cue?.phase==='hold')holds++;
      if(cue?.phase==='plan')plans++;
      if(cue?.ifTurn)cut++;
    }});
    const older=ride(run.tape,{api:previous});
    assert.deepEqual(q,older);
    assert.deepEqual({time:q.elapsed,samples:q.samples},run.record);
    assert.equal(q.collisions,0);assert.equal(warnings,0);
    assert.ok(validRecord(run.record));assert.ok(previous.validRecord(run.record));
    out.push({route,hz,frames,plans,holds,cut,warnings,finish:q.elapsed,collisions:q.collisions});
  }
  return out;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const output='test-results/projections/';
 mkdirSync(output,{recursive:true});
 const save=(file,value,pretty=true)=>writeFileSync(output+file+'.json',JSON.stringify(value,null,pretty?2:0)+'\n');
 const summaries=[];
 const table=['case,hz,pass,firstCue,ifCut,firstRisk,firstBrake,oldDodge,lastSteer,lastBrake,cueLeadSec,riskLeadSec,oldDodgeLeadSec,riskRuns'];
 for(const c of cases){
   const {sweep,frames,...report}=analyze(c);
   save(c.name+'-trace',{...report,rows:'pulse, brake and steering were applied before each sampled step',tape:c.tape,frames,sweep},false);
   summaries.push(report);
   for(const a of report.cadence)table.push([c.name,a.hz,report.pass.kind,a.first,a.cut,a.risk,a.brake,a.oldDodge,a.lastSteer,a.lastBrake,
     a.planLead?.toFixed(4),a.riskLead?.toFixed(4),a.oldDodgeLead?.toFixed(4),a.runs].join(','));
 }
 save('summary',summaries);save('routes',routeMatrix());
 writeFileSync(output+'leads.csv',table.join('\n')+'\n');
 console.log('Held, hypothetical turns and corrective checks',...['checks','turnChecks','actions'].map(key=>summaries.reduce((n,r)=>n+r[key],0)));
 console.log(table.filter((r,i)=>!i||i%3===0).join('\n'));
}
