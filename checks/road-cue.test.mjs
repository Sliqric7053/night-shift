import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {verifiedTemplate} from '../tools/version-cache.mjs';
import {roadCue,ink,alpha} from '../dist/road-cue.mjs';
import {projectedCue} from '../dist/projected-cue.mjs';
import {cases} from '../analyze.mjs';
import {ride} from '../scenarios.mjs';
import * as previous from '../tests/fixtures/v3/dist/race-core.mjs';
import {frame} from '../dist/route.mjs';
import {scuffs} from '../dist/contact.mjs';
const read=p=>readFileSync(new URL(p,import.meta.url));
function faces(s,q){
 const rows=[];
 roadCue(s,q,(color,...v)=>rows.push({color,v}));
 return rows;
}
test('the corrected baseline preserves the released renderer and every immutable file',()=>{
 // Mobile activation and recovery changed. The lifecycle test compares the unchanged race mix.
 assert.equal(createHash('sha256').update(read('../dist/race-audio.mjs')).digest('hex'),'297001099ec5c999533f15b7549d9bb1c71d2214f6ec5e79b18a35c3ab596f51');
 for(const f of ['index.html','race-core.mjs','contact.mjs','route.mjs','assets/district.glb','assets/courier.glb','assets/spire.glb']){
  // Keep the original HTML assertion behind a full graph and byte check.
  assert.deepEqual(f==='index.html'?verifiedTemplate():read('../dist/'+f),read('../tests/fixtures/v3/dist/'+f));
 }
 const released=read('../tests/fixtures/v3/RUNTIME-SHA256SUMS').toString().trim().split('\n');
 // Only the rider joint palette changed in the vertex shader.
 const originalShader=read('../tests/fixtures/v3/dist/berlin-shaders.mjs').toString();
 assert.equal(read('../dist/berlin-shaders.mjs').toString(),originalShader
   .replace('uArm[6]','uJoint[9]').replace('mat4 arm=uArm','mat4 joint=uJoint')
   .replace('p=arm*p;n=mat3(arm)*n;','p=joint*p;n=mat3(joint)*n;'));
 const renderer=released.find(line=>line.endsWith('  dist/berlin.mjs'));
 assert.equal(createHash('sha256').update(read('../tests/fixtures/v3/dist/berlin.mjs')).digest('hex'),renderer.split('  ')[0]);
 assert.deepEqual(read('../dist/style.css'),read('../tests/fixtures/approved/style.css'));
 assert.deepEqual(read('../dist/projected-cue.mjs'),read('../tests/fixtures/approved/projected-cue.mjs'));
});
test('no forecast means no paint, including boot, pause handoff, finish and already-crossed thresholds',()=>{
 const q={phase:'risk',d:150,lane:0,action:'steer',side:1};
 for(const phase of ['menu','countdown','paused','finished'])assert.equal(faces({phase,d:126},q).length,0);
 for(const d of [150,151])assert.equal(faces({phase:'running',d},q).length,0);
 assert.equal(faces({phase:'running',d:128},null).length,0);
});
test('every 120 Hz scenario fits the pavement and mesh allocation and retains exact scores and samples',()=>{
 const actions=new Set();let max=0;
 for(const {name,tape,d} of cases){
  const reference=JSON.parse(read('../tests/fixtures/projections/'+name+'.json')),known=new Map(reference.frames.map(f=>[f.step,f]));
  let warnings=0,compared=0;
  const actual=ride(tape,{onFrame(s,input){
   const q=projectedCue(s,input),rows=faces(s,q);
   max=Math.max(max,rows.length);
   if(known.has(s.steps)){assert.deepEqual(q,known.get(s.steps).q);compared++}
   if(!q){assert.equal(rows.length,0);return}
   actions.add(q.action);
   for(const row of rows){
    assert(row.color<ink.length);assert(alpha[row.color]>0&&alpha[row.color]<=1);
    for(let i=0;i<8;i+=2){
     const x=row.v[i],dist=row.v[i+1];
     assert(Math.abs(x)<4.06);
     assert(dist>s.d&&dist<q.d);
     if(q.action==='after')assert(dist>=q.after);
     const point=frame(dist,x,.017);
     assert(Number.isFinite(point.x+point.y+point.z));
    }
   }
   if(q.d===d){
    if(q.phase==='risk'){
      warnings++;
      assert(q.clearance<0);
    }
    if(q.phase==='hold'){
     assert(q.clearance>=0);
     if(!q.ifTurn)assert(rows.every(v=>v.color===5));
    }
    if(q.action==='none'||q.action==='mark')assert(rows.every(v=>v.color<2));
    if(q.action==='brake'&&q.d-s.d>4)assert(rows.some(v=>v.color===3));
    if(!s.lastPass||s.elapsed-s.lastPass.t>.5)scuffs(s,false,()=>assert.fail('a projection cannot create a contact effect'));
   }
  }});
  assert.ok(compared>0);assert.equal(compared,reference.frames.length);
  if(['clean','close','direct'].includes(name))assert.equal(warnings,0);
  assert.deepEqual(actual,ride(tape,{api:previous}));
  assert(previous.validRecord({samples:actual.samples,time:actual.elapsed}));
 }
 assert.deepEqual([...actions].sort(),['after','brake','hold','mark','none','steer']);
 assert(max<=128);console.log('Peak road mesh',max,'quads out of 128');
});
test('resume, recovery and split text preserve the existing state entry points',()=>{
 const game=read('../dist/game.mjs').toString();
 assert.equal((game.match(/projectedCue\(state/g)||[]).length,1);
 assert(game.includes("if(!first)pulsePressed=false"));
 assert(game.includes("if(clearHint)renderView(0)"));
 assert(game.includes("view?.sample(dt*1000)"));
 const renderer=read('../dist/berlin.mjs').toString();
 assert(renderer.includes('if(resizePending)resizeBuffer();'));
 assert(!renderer.includes('renderer.setPixelRatio(.'));
 assert(read('../dist/route-cues.mjs').toString().includes("'LAST '+span+' m IN '"));
});
