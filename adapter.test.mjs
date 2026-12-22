import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import * as v1 from './tests/fixtures/v1-race-core.mjs';
import * as ride from './dist/race-core.mjs';
import {routes,trial} from './trials.mjs';
import {createRaceScore,normalizedBank,rideParams} from './dist/race-audio.mjs';

function observe(core,opts={}){
  const calls=[];
  const score=createRaceScore({lanes:core.LANES,nextGate:core.nextGate,gateCue:core.gateCue,notify:(name,t,pan)=>calls.push({name,t,pan}),...opts});
  return {...score,calls,find:k=>calls.filter(c=>c.name===k)};
}

test('v1 fallback follows pulse admissibility across both edges of the original window',()=>{
  for(const gap of [14.001,14,12,0,-3,-3.001])for(const x of [0,1.1,1.101]){
    const t=observe(v1),s=v1.start(v1.newRun());
    s.d=v1.nextGate(s).d-gap;s.x=x;
    t.frame(s,'running');t.frame(s,'running');
    const accepted=v1.pulse(s);
    assert.equal(t.find('ready').length,Number(accepted));
    t.frame(s,'running');
    assert.equal(t.find('good').length+t.find('perfect').length,Number(accepted));
  }
});

test('gateCue owns ready and lane, including null and hazard guidance',()=>{
  let cue={lane:0,guideLane:2,ready:false};
  const t=observe(ride,{gateCue:()=>cue,nextGate:()=>assert.fail('Unexpected legacy fallback')});
  const s=ride.start(ride.newRun());s.d=52;
  t.frame(s,'running');cue=null;t.frame(s,'running');
  assert.equal(t.find('ready').length,0);
  cue={lane:0,guideLane:2,ready:true};t.frame(s,'running');
  assert.equal(t.find('ready').length,1);assert.ok(t.find('ready')[0].pan<0);
  s.gateIndex=15;cue=null;t.frame(s,'running');
  assert.equal(t.find('ready').length,1);
});

test('every ride gate and both fork choices agree with actual pulse() near timing and lane boundaries',()=>{
  let probes=0;
  for(const g of ride.GATE_MARKERS){
    for(const gap of [22.01,22,20,18.01,18,16,14.01,14,6,1.5,0,-3,-3.01]){
      for(const offset of [-1.21,-1.19,-1.09,0,1.09,1.19,1.21]){
        const s=ride.start(ride.newRun()),t=observe(ride);
        s.gateIndex=g.id;s.d=g.d-gap;
        s.x=Math.max(-ride.EDGE,Math.min(ride.EDGE,ride.LANES[g.lane]+offset));
        const cue=ride.gateCue(s);
        t.frame(s,'running');t.frame(s,'running');
        const scored=ride.pulse(s);
        assert.equal(scored,cue.ready);assert.equal(t.find('ready').length,+scored);
        if(scored)assert.equal(t.find('ready')[0].pan,ride.LANES[cue.lane]/6);
        t.frame(s,'running');t.frame(s,'running');
        assert.equal(t.find('express').length,s.express);
        assert.equal(t.calls.filter(c=>['good','perfect','express'].includes(c.name)).length,+scored);
        if(scored&&g.safe)assert.equal(s.choices.at(-1),'direct');
        probes++;
      }
    }
  }
  assert.equal(probes,1638);
});

test('split markers share a single ready note even after switching sides, pausing and toggling audio',()=>{
  const s=ride.start(ride.newRun()),t=observe(ride);
  s.gateIndex=3;s.d=238;s.x=-2.65;t.frame(s,'running');
  t.frame(s,'paused');t.frame(s,'running');t.reset(true);t.frame(s,'running');
  s.x=0;t.frame(s,'running');s.x=2.65;s.d=244;t.frame(s,'running');
  assert.equal(t.find('ready').length,1);assert.ok(t.find('ready')[0].pan<0);
  assert.ok(ride.pulse(s));t.frame(s,'running');t.frame(s,'running');
  assert.equal(t.find('express').length,1);assert.ok(t.find('express')[0].pan>0);
  assert.equal(t.find('good').length,0);
  t.frame(ride.newRun(),'countdown',{count:3});
  const next=ride.start(ride.newRun());next.gateIndex=3;next.d=238;next.x=-2.65;
  t.frame(next,'running');assert.equal(t.find('ready').length,2);
});

test('signed bank uses the physical speed-dependent limit and takes precedence over lateral velocity',()=>{
  const s=ride.start(ride.newRun());
  for(const speed of [7,14,25,39,45])for(const fraction of [-1.08,-1,-.5,0,.5,1,1.08]){
    s.speed=speed;s.bank=(.27+.23*speed/ride.MAX_SPEED)*fraction;s.vx=-Math.sign(fraction)*6.8;
    const expected=Math.max(-1,Math.min(1,fraction));
    assert.ok(Math.abs(normalizedBank(s,ride.MAX_SPEED)-expected)<1e-12);
    assert.ok(Math.abs(rideParams(s).lean-expected)<1e-12);
  }
  assert.equal(normalizedBank({...v1.newRun(),vx:3.4}),.5);
  const moving=ride.start(ride.newRun());
  ride.tick(moving,1/120,{steer:1});
  assert.ok(normalizedBank(moving)>moving.vx/6.8);
});

for(const [name,core] of [['v1',v1],['ride',ride]]){
  test(name+' countdown, pause and finish are single events, bumps match real crossings',()=>{
    const s=core.newRun(),t=observe(core);
    for(const count of [3,2.51,2,1.8,1,.4])t.frame(s,'countdown',{count});
    core.start(s);t.frame(s,'running');t.frame(s,'paused');t.frame(s,'running');
    for(let i=0;i<6000&&s.phase==='running';i++){
      const n=s.collisions;
      core.tick(s,1/60,{});
      t.frame(s,s.phase);t.frame(s,s.phase);
      if(n<s.collisions){t.frame(s,'paused');t.frame(s,'running')}
      assert.equal(t.find('bump').length,s.collisions);
    }
    assert.equal(t.find('count').length,3);assert.equal(t.find('go').length,1);
    assert.equal(t.find('finish').length,1);assert.ok(s.collisions>0);
    assert.equal(t.find('miss').length,s.missed);
    assert.equal(t.find('express').length,0);
    assert.ok(core.validRecord({time:s.elapsed,samples:s.samples}));
  });
}

test('24 input-only rides cover all eight direct/express combinations at 30, 60 and 120 Hz',()=>{
  for(const hz of [30,60,120])for(const route of routes){
    const {s:control,tape}=trial({route,hz}),s=ride.start(ride.newRun());
    const t=observe(ride);t.frame(s,'running');
    let cursor=0,steer=0;
    for(let i=0;i<hz*60&&s.phase==='running';i++){
      let pulse=false;
      if(tape[cursor]?.[0]===s.steps)[,steer,pulse]=tape[cursor++];
      const before=s.gateIndex;
      ride.tick(s,1/hz,{steer,pulse});
      const n=t.calls.length;
      t.frame(s,s.phase,{bank:normalizedBank(s,ride.MAX_SPEED)},s.elapsed);
      for(const c of t.calls.slice(n)){
        if(c.name==='ready'){
          const cue=ride.gateCue(s);
          assert.ok(cue.ready);assert.equal(c.pan,ride.LANES[cue.lane]/6);
        }
        if(['good','perfect','express'].includes(c.name)){
          assert.equal(s.gateIndex,before+1);
          const gate=ride.GATES[before];
          const lane=gate.express&&s.choices.at(-1)==='direct'?gate.safeLane:gate.lane;
          assert.equal(c.pan,ride.LANES[lane]/6);
        }
      }
    }
    assert.deepEqual(s,control);
    assert.equal(t.find('ready').length,15);assert.equal(t.find('express').length,s.express);
    assert.equal(t.find('perfect').length+t.find('good').length,15-s.express);
    assert.equal(t.find('bump').length,s.collisions);
    assert.equal(s.choices.map(c=>c[0].toUpperCase()).join(''),route);
  }
});

test('staged hook keeps the v2 ghost key and routes pulse decisions to the ride core',()=>{
  const game=readFileSync(new URL('./dist/game.mjs',import.meta.url),'utf8');
  assert.match(game,/const storageKey='night-shift-v2-best'/);
  assert.match(game,/createRaceAudio\(\{button:\$\('sound'\),lanes:LANES,gateCue,hapticAnchors:\[\$\('start'\),\$\('resume'\)\]\}\)/);
  assert.match(game,/bank:normalizedBank\(state,MAX_SPEED\)/);
  assert.doesNotMatch(game,/chime\(|soundSetup\(|night-shift-v1-best/);
  assert.deepEqual(readFileSync(new URL('./dist/race-core.mjs',import.meta.url)),
    readFileSync(new URL('./tests/fixtures/ride/dist/race-core.mjs',import.meta.url)));
});
