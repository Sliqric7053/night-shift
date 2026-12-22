import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as core from './dist/race-core.mjs';
import * as parent from './tests/fixtures/v2/dist/race-core.mjs';
import {profiles,makeTape,play,compareRoutes,boundary,sameCourse} from './bend-trials.mjs';
const {HZ,BEND,CLEARANCE}=core;
const tapes=Object.fromEntries(Object.entries(profiles).map(([name,profile])=>[name,makeTape(profile)]));
const ref=play(tapes.clean).s;
const ghost={time:ref.elapsed,samples:ref.samples};
const runs=Object.fromEntries(Object.entries(tapes).map(([n,t])=>[n,play(t,{trace:true,ghost})]));
const near=(actual,expected,epsilon=1e-9)=>assert.ok(Math.abs(actual-expected)<epsilon,actual+' != '+expected);
const at=(name,step)=>runs[name].frames.find(f=>f.step===step);

test('release gates, timing constants, storage and entry logic are untouched',()=>{
  for(const key of ['GATES','HAZARDS','LANES','GATE_MARKERS','LENGTH','SPLITS','HZ','MAX_SPEED'])
    assert.deepEqual(core[key],parent[key]);
  for(const file of ['game.mjs','experience.mjs','experience-math.mjs'])
    assert.deepEqual(readFileSync('dist/'+file),readFileSync('./tests/fixtures/v2/dist/'+file));
  assert.ok(parent.validRecord(ghost)&&core.validRecord(ghost));
  assert.equal(BEND.barrier-BEND.gate,24);
  assert.equal(BEND.exit-BEND.entry,54);
});

test('24 route and frame rate combinations retain exact parent times, motion, splits and sample arrays',()=>{
  const rows=compareRoutes();
  assert.equal(rows.length,24);
  for(const r of rows) {
    assert.equal(r.collisions,0);
    assert.ok(r.clearance>1);
    assert.equal(r.side,r.route[1]==='D'?1:-1);
  }
});

test('every scripted passage repeats and preserves prior physics through finish at 30, 60 and 120 Hz',()=>{
  for(const [name,tape] of Object.entries(tapes)){
    const original=play(tape,{api:parent}).s;
    for(const group of [4,2,1]){
      const pass=play(tape,{group});
      sameCourse(original,pass.s);
      assert.deepEqual(pass.s.bend,runs[name].s.bend);
      assert.deepEqual(pass.s.rider,runs[name].s.rider);
      assert.equal(pass.s.missed,0);
      assert.ok(pass.summary.valid);
    }
  }
});

test('exact swept crossing and split match independent distance intersections, no early attribution',()=>{
  for(const {s,summary,frames} of Object.values(runs)){
    const {start,end,seconds,pass}=s.bend;
    assert.ok(Object.isFrozen(pass));
    near(start,summary.lines[476].t);near(end,summary.lines[530].t);
    near(seconds,end-start);near(pass.x,summary.lines[520].x);near(pass.t,summary.lines[520].t);
    near(pass.clearance,Math.abs(pass.x)-CLEARANCE);
    assert.equal(pass.kind==='clear',pass.clearance>=0);
    near(pass.lost,pass.before-pass.after);
    for(const frame of frames){
      assert.equal(frame.kind,frame.d<520?null:pass.kind);
      assert.equal(frame.split,frame.d<530?null:seconds);
      if(frame.d<520)assert.equal(frame.rider.impact,0);
    }
    assert.ok(Math.abs(summary.measured.seconds-seconds)<.003);
  }
});

test('one 60 Hz frame separates the measured close pass and graze, with no phantom collision',()=>{
  const a=runs.close,b=runs.graze;
  assert.equal(profiles.close.turn-profiles.graze.turn,2);
  assert.deepEqual(a.frames.filter(f=>f.step<1648),b.frames.filter(f=>f.step<1648));
  assert.equal(a.s.bend.pass.kind,'clear');near(a.s.bend.pass.clearance,.03366,.00001);
  assert.equal(b.s.bend.pass.kind,'graze');near(b.s.bend.pass.clearance,-.08234,.00001);
  assert.equal(a.s.collisions,0);assert.equal(b.s.collisions,1);
  assert.equal(a.s.bend.pass.lost,0);near(b.s.bend.pass.after,b.s.bend.pass.before*.7);
  assert.match(at('close',1696).feedback,/^CLEAR · 0.03 M/);
  assert.match(at('graze',1696).feedback,/^BUMP · GRAZE −47 KM/);
  assert.match(at('hit',1696).feedback,/^BUMP · HIT −81 KM/);
  assert.ok(b.s.bend.seconds-a.s.bend.seconds>.11);
  assert.equal(at('graze',1696).combo,0);
  assert.equal(b.frames.find(f=>f.d>565).combo,1);
});

test('torso lags the bank, braces before the barrier, yields to impact and settles after the transfer',()=>{
  const clean=at('clean',1736);
  assert.ok(clean.bank>.4&&clean.rider.lean>.08&&clean.rider.lean<clean.bank*.6);
  assert.ok(at('clean',1672).rider.compression>at('clean',1618).rider.compression+.025);
  const peak=(name,key)=>Math.max(...runs[name].frames.map(f=>Math.abs(f.rider[key])));
  assert.equal(peak('clean','impact'),0);
  assert.equal(peak('recovery','impact'),0);
  assert.ok(peak('clean','compression')<.075);
  assert.ok(peak('graze','compression')>.10&&peak('graze','compression')<.12);
  assert.ok(peak('hit','compression')>.13&&peak('hit','compression')<.155);
  assert.ok(peak('graze','kick')>peak('hit','kick'));
  assert.ok(at('graze',1696).rider.kick<0);
  for(const {frames} of Object.values(runs)){
    const settled=frames.find(f=>f.step===1840).rider;
    assert.ok(settled.impact===0&&Math.abs(settled.kick)<.001&&Math.abs(settled.compression)<.005);
    for(const {rider} of frames){
      assert.ok(Object.values(rider).every(Number.isFinite));
      assert.ok(rider.impact>=0&&rider.impact<=1&&rider.brace>=0&&rider.brace<=1);
      assert.ok(rider.compression>=-.035&&rider.compression<=.155);
    }
  }
});

test('brake-assisted rescue changes outcome from the identical failing line, no stun or forced collision',()=>{
  const a=runs.recovery,b=runs.unbraked;
  assert.deepEqual(a.frames.filter(f=>f.step<1672),b.frames.filter(f=>f.step<1672));
  assert.equal(at('recovery',1672).input.brake,1);
  assert.equal(at('unbraked',1672).input.brake,0);
  assert.equal(a.s.bend.pass.kind,'clear');assert.equal(b.s.bend.pass.kind,'hit');
  assert.ok(a.s.bend.seconds+.19<b.s.bend.seconds);
  assert.ok(a.s.bend.pass.before<b.s.bend.pass.before);
  assert.equal(a.s.combo,15);
});

test('warning precedes the last successful correction by more than a second on the tested entry',()=>{
  const {limits,warning,rows}=boundary();
  assert.equal(rows.length,60);
  assert.equal(warning[2],'AFTER GATE · STAY WIDE');
  assert.deepEqual(limits.map(v=>v.best.reverse),[1668,1674]);
  for(const p of limits){
    assert.equal(p.best.kind,'clear');assert.equal(p.next.kind,'graze');
    assert.ok(p.leadSeconds>1.25&&p.postPulseSeconds<.6);
  }
});

test('pause or invalid dt cannot replay recoil, new run clears state, pure steering and braking load the rider',()=>{
  const s=core.start(core.newRun());
  for(let i=0;i<30;i++)core.tick(s,1/HZ,{steer:1,brake:true});
  assert.ok(s.rider.brace>.5&&s.rider.pitch>.05);
  const frozen=structuredClone(s);
  core.tick(s,NaN);core.tick(s,0);assert.deepEqual(s,frozen);
  s.phase='paused';core.tick(s,.05);assert.deepEqual(s.rider,frozen.rider);
  const next=core.newRun();
  assert.equal(next.lastPass,null);
  assert.deepEqual(next.bend,{start:null,pass:null,end:null,seconds:null});
  assert.ok(Object.values(next.rider).every(x=>x===0));
});
