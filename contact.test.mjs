import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from './dist/race-core.mjs';
import * as prior from './tests/fixtures/v2/dist/race-core.mjs';
import * as v2 from './tests/fixtures/v2/dist/race-audio.mjs';
import * as candidate from './dist/race-audio.mjs';
import {names,fixtureFor} from './tools/fixtures.mjs';
import {replay} from './tools/replay.mjs';
const eventsFor=(c,score,events)=>score.createRaceScore({
  lanes:c.LANES,gateCue:c.gateCue,notify:(kind,at,pan)=>events.push({kind,at,pan})
});
const bumps=x=>x.filter(e=>e.kind==='bump');
const other=x=>x.filter(e=>e.kind!=='bump');
const run=(c,tape,stride,cb=()=>{})=>{
  const old=[],next=[],previous=eventsFor(c,v2,old),score=eventsFor(c,candidate,next);
  const result=replay(c,tape,(s,brake)=>{
    const args=[s,s.phase,{brake,bank:candidate.normalizedBank(s,c.MAX_SPEED)},s.elapsed];
    previous.frame(...args);score.frame(...args);
    score.frame(...args); // repeated display frame cannot repeat an event
    cb(s,brake);
  },{stride});
  return {result,old,next};
};
for(const name of names){
  const {tape,summary,frames}=fixtureFor(name);
  for(const stride of [1,2,4,12])test(name+' at '+(120/stride)+' Hz matches crossing, score, transport and cue stream',()=>{
    const pass=summary.bend.pass;
    let filtered=0,lastLoad=0;
    const {result,old,next}=run(core,tape,stride,(s,brake)=>{
      const before=v2.rideParams(s,brake),after=candidate.rideParams(s,brake);
      for(const k of Object.keys(before))if(k!=='bodyHz')assert.equal(after[k],before[k],k);
      if(s.steps>=1440&&s.steps<=2160) {
        const f=frames[s.steps-1440];
        for(const key of ['d','x','speed','bank','collisions'])assert.equal(s[key],f[key],key);
        assert.equal(s.rider.impact,f.rider.impact);
      }
      if(!s.rider.impact){
        assert.equal(after.bodyHz,before.bodyHz);
        assert.equal(after.treadHz,315+s.speed*13);
      }else{
        assert.ok(s.lastPass.t<=s.elapsed&&s.lastPass.clearance<0);
        assert.ok(after.bodyHz<before.bodyHz&&after.treadHz<315+s.speed*13);
        filtered++;lastLoad=s.elapsed;
      }
    });
    assert.deepEqual(result.bend.pass,pass);
    assert.equal(result.elapsed,summary.finish);
    assert.equal(result.collisions,summary.collisions);
    assert.equal(result.perfect,summary.perfect);
    assert.equal(result.missed,summary.missed);
    assert.deepEqual(other(old),other(next));
    assert.equal(bumps(next).length,summary.collisions);
    if(pass.kind==='clear'){
      assert.equal(filtered,0);assert.deepEqual(old,next);
      assert.equal(pass.lost,0);
    }else{
      const impact=bumps(next)[0];
      assert.ok(filtered>0&&lastLoad-pass.t<.36);
      assert.ok(Math.abs(impact.at-pass.t)<1e-9);
      assert.ok(pass.lost===pass.before-pass.after&&pass.lost>0);
      assert.equal(Math.sign(impact.pan),-pass.side);
      if(pass.kind==='graze')assert.ok(Math.abs(impact.pan)>.5);
      if(name==='hit')assert.ok(Math.abs(impact.pan)<.02);
      const ready=next.find(e=>e.at>impact.at&&e.kind==='ready');
      assert.ok(ready.at>lastLoad+.3);
      assert.ok(next.some(e=>e.at>impact.at&&e.kind==='perfect'));
    }
  });
  test(name+' on the shipped core keeps every legacy event, timing, pan and ride parameter',()=>{
    const {old,next}=run(prior,tape,2,(s,brake)=>{
      const prev=v2.rideParams(s,brake),now=candidate.rideParams(s,brake);
      for(const [k,v] of Object.entries(prev))assert.equal(now[k],v);
    });
    assert.deepEqual(old,next);
  });
}
test('pause, reset, retry and cloned crossing cannot replay a stale hit',()=>{
  const {tape}=fixtureFor('hit'),events=[],score=eventsFor(core,candidate,events);
  for(let run=0;run<2;run++){
    score.reset();
    const s=replay(core,tape,(s,brake)=>score.frame(s,'running',{brake},s.elapsed),{end:1700});
    assert.equal(bumps(events).length,run+1);
    for(const mode of ['paused','running','running'])score.frame(structuredClone(s),mode,{},s.elapsed);
    score.reset(true);score.frame(s,'running',{},s.elapsed);
    score.frame({...s,collisions:s.collisions+1,lastPass:{...s.lastPass}},'running',{},s.elapsed);
    assert.equal(bumps(events).length,run+1);
  }
});
test('clear observation never creates a bump and no unmute replays a past collision',()=>{
  const events=[],score=eventsFor(core,candidate,events);
  const hit=replay(core,fixtureFor('hit').tape,()=>{},{end:1700});
  const clear=replay(core,fixtureFor('close').tape,()=>{},{end:1700});
  score.frame(hit,'running',{},hit.elapsed);
  score.frame({...clear,collisions:hit.collisions+1},'running',{},clear.elapsed);
  assert.equal(bumps(events).length,0);
});
test('a restored speed neutralizes the tire filter even during residual rider motion',()=>{
  const s=replay(core,fixtureFor('hit').tape,()=>{},{end:1692});
  const recovered={...s,speed:s.lastPass.before};
  assert.ok(s.rider.impact>0);
  assert.equal(candidate.rideParams(recovered).bodyHz,v2.rideParams(recovered).bodyHz);
});
