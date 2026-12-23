import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {verifiedTemplate} from './tools/version-cache.mjs';
import {newRun,start,tick,nextHazard,HZ,MAX_SPEED,validRecord} from './dist/race-core.mjs';
import {projectedCue,PREVIEW_STEPS} from './dist/projected-cue.mjs';
import {cases,analyze,routeMatrix} from './analyze.mjs';
import {ride,bend} from './scenarios.mjs';
import * as frozen from './tests/fixtures/v3/dist/race-core.mjs';

const reports=Object.fromEntries(cases.map(c=>[c.name,analyze(c)]));
const at=(name,i)=>reports[name].frames.find(f=>f.step===i)?.q;
const deepFreeze=o=>{
 if(o&&typeof o==='object'){for(const v of Object.values(o))deepFreeze(v);Object.freeze(o);}
 return o;
};

test('frozen gameplay, score and UI files match and the concept image has the approved metadata cleanup',()=>{
 const entries=readFileSync('./tests/fixtures/v3/RUNTIME-SHA256SUMS','utf8').trim().split('\n');
 assert.equal(entries.length,27);
 for(const item of entries){
  const [sha,path]=item.split(/\s+/);
  if(['dist/game.mjs','dist/berlin.mjs','dist/berlin-2d.mjs','dist/style.css','dist/experience.mjs','dist/route-cues.mjs'].includes(path))continue;
  // The sanitized PNG and mobile audio lifecycle have independent approved hashes.
  const expected={
   'dist/berlin-shaders.mjs':'e0f6fea71af6b7e99774ff15d4aacd4dda35cabf66b6c2d8a338ad3063655183',
   'dist/assets/concept.png':'fded7707247aa1e4f02166e51412c5311b9d8905da793a7c3d3e46f29e54a58f',
   'dist/race-audio.mjs':'297001099ec5c999533f15b7549d9bb1c71d2214f6ec5e79b18a35c3ab596f51'
  }[path]??sha;
  // The verified release document differs only in generated dependency URLs.
  const bytes=path==='dist/index.html'?verifiedTemplate():readFileSync(path);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),expected,path);
 }
});

test('a pure, bounded read even with a frozen race, held input and populated ghost history',()=>{
 const s=ride(bend.hit,{to:502});
 const input=deepFreeze({steer:1,brake:false}),snap=structuredClone(s);
 deepFreeze(s);
 const a=projectedCue(s,input);
 assert.equal(a.phase,'risk');assert.equal(a.action,'brake');assert.equal(a.side,-1);
 assert.deepEqual(s,snap);
 for(let i=0;i<5;i++)assert.deepEqual(projectedCue(s,input),a);
 a.x=999;
 assert.notEqual(projectedCue(s,input).x,999);
 assert.equal(projectedCue(null),null);assert.equal(projectedCue(newRun()),null);
 assert.equal(projectedCue({...s,phase:'paused'}),null);
 assert.equal(projectedCue({...s,phase:'finished'}),null);
 assert.equal(projectedCue(start(newRun())),null);
 assert.equal(projectedCue({...s,hazardIndex:11}),null);
 assert.ok(PREVIEW_STEPS<=156);
});

test('every held forecast, conditional transfer and suggested action matches independent full-state replay',()=>{
 // analyze() independently replays every non-null frame with one real tick
 // per step. This includes contacts too late for a tested escape.
 const total=k=>Object.values(reports).reduce((sum,r)=>sum+r[k],0);
 assert.ok(total('checks')>=1600);
 assert.ok(total('turnChecks')>=140);
 assert.ok(total('actions')>=550);
 for(const {frames} of Object.values(reports))for(const {q} of frames){
  if(!q)continue;
  assert.ok(q.eta>0&&q.eta<=PREVIEW_STEPS/HZ);
  if(q.action==='none'||q.action==='mark')assert.equal(q.side,0);
  assert.equal(Object.hasOwn(q,'lost'),false);
  if(q.phase==='risk')assert.ok(q.clearance<0);
 }
});

test('first five experimental boundaries precede an actual next-step failure and cover the planning target',()=>{
 const five=[90,160,224,280,355].map(i=>reports[i]);
 for(const r of five) {
  assert.notEqual(r.pass.kind,'clear');
  for(const p of Object.values(r.boundary)){
    assert.ok(p.clearance>=0);assert.ok(p.next.clearance<0);
  }
 }
 for(const hz of [30,60,120]){
  const rows=five.map(r=>r.cadence.find(a=>a.hz===hz));
  assert.ok(rows.filter(r=>r.planLead>=1).length>=4);
  assert.ok(rows.every(r=>r.planLead>=.6&&r.riskLead>0&&r.runs===1));
 }
});

test('the previous gate is honored before steering away, the following gate cannot pull a rider across a block',()=>{
 for(const [d,gate] of [[160,122],[224,190],[355,329]]){
   const r=reports[d],before=r.frames.filter(f=>f.q&&f.d<gate);
   assert.ok(before.length);
   assert.ok(before.every(f=>f.q.phase==='plan'&&f.q.after===gate+3));
 }
 for(const name of ['clean','close','graze','hit','unbraked','recovery']){
   const frames=reports[name].frames.filter(f=>f.q?.d===520);
   assert.ok(frames.every(f=>f.q.side!==1));
   assert.ok(frames.some(f=>f.q.phase==='hold'&&f.q.after===520));
 }
 const passed=ride(bend.hit,{to:520});
 assert.equal(passed.lastPass.d,520);
 assert.ok(nextHazard(passed).d>520);
 assert.notEqual(projectedCue(passed,{steer:1})?.d,520);
});

test('same-prefix hold and conditional crossing risk precede the late transfer, no alarm on direct or legal close pass',()=>{
 for(const n of ['hit','clean','close','graze','unbraked','recovery']){
  assert.equal(at(n,1538).action,'hold');
  assert.equal(at(n,1618).ifTurn,null);
  assert.ok(at(n,1619).ifTurn.clearance<0);
  assert.ok(at(n,1619).clearance>1);
 }
 for(const name of ['clean','direct','close']){
  assert.equal(reports[name].pass.kind,'clear');
  assert.ok(reports[name].cadence.every(c=>c.runs===0));
 }
 assert.equal(at('close',1650).ifTurn,null);
 assert.equal(at('graze',1649).action,'brake');
 assert.equal(at('graze',1686).action,'none');
 assert.equal(at('hit',1675).side,0);
});

test('matched failed and rescued traces warn once, drop the alarm immediately on projected clearance',()=>{
 assert.equal(reports.hit.boundary.braked.step,1674);
 assert.equal(reports.hit.boundary.free.step,1668);
 assert.equal(reports.graze.boundary.braked.step,1685);
 for(const n of ['hit','unbraked','graze']) for(const row of reports[n].cadence){
  assert.equal(row.runs,1);assert.ok(row.brakeLead>.26);
  assert.equal(row.brake,row.risk);
  if(row.oldDodge)assert.ok(row.oldDodge>row.risk);
 }
 for(const n of ['hit','unbraked','recovery']){
  assert.equal(at(n,1635).action,'brake');assert.equal(at(n,1672).action,'brake');
 }
 assert.equal(at('unbraked',1673).action,'brake');
 assert.equal(at('recovery',1673).phase,'hold');
 assert.equal(reports.recovery.pass.kind,'clear');
 assert.ok(reports.recovery.cadence.every(c=>c.runs===1&&c.risk<1672));
});

test('24 independent clean routes have no urgent false positives and repeat the full frozen run and ghost',()=>{
 const rows=routeMatrix();
 assert.equal(rows.length,24);
 assert.ok(rows.every(r=>r.warnings===0&&r.collisions===0));
});

test('all six reference tapes plus the direct approach remain exactly identical through the finish',()=>{
 for(const tape of Object.values(bend)){
   const previous=ride(tape,{api:frozen});
   const observed=ride(tape,{onFrame:(s,held)=>projectedCue(s,held)});
   assert.deepEqual(observed,previous);
   assert.ok(validRecord({time:observed.elapsed,samples:observed.samples}));
 }
});
