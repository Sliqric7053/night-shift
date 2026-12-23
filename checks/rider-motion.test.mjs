import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {newRun,start,tick,HZ} from '../dist/race-core.mjs';
import {riderPose,coastPose} from '../dist/rider-motion.mjs';
import {profiles,makeTape} from '../bend-trials.mjs';
import {frame} from '../dist/route.mjs';

const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const manifest=b=>new Map(b.toString().trim().split('\n').map(row=>row.split('  ').reverse()));
test('every V5 asset, course, app, camera inputs, record and HUD dependency is intact',()=>{
 const prior=read('tests/fixtures/v5-base.sha256');
 assert.equal(sha(prior),'fceb90a66cfad4cc1972df985787b1a3a3c061db786fcad6e7b110c9f9c3c37e');
 const v5=manifest(prior),now=manifest(read('RUNTIME-SHA256SUMS'));
 // HTML is checked separately against its exact pre-versioning template.
 assert.deepEqual([...now.keys()].filter(k=>!v5.has(k)),['dist/rider-motion.mjs']);
 assert.deepEqual([...v5.keys()].filter(k=>k!=='dist/index.html'&&v5.get(k)!==now.get(k)),
  ['dist/berlin-2d.mjs','dist/berlin-shaders.mjs','dist/berlin.mjs']);
 assert.equal(sha(read('dist/assets/courier.glb')),v5.get('dist/assets/courier.glb'));
});

function replay(tape,observe){
 const s=start(newRun());
 let steer=0,brake=0,i=0;
 while(s.phase==='running'&&s.steps<8000){
  let pulse=0;
  if(tape[i]?.[0]===s.steps)[,steer,pulse,brake=0]=tape[i++];
  tick(s,1/HZ,{steer,brake,pulse});
  if(observe)observe(s,frame(s.d+13).yaw-frame(s.d).yaw)
 }
 assert.equal(s.phase,'finished');
 return s
}
test('per-step, repeated and sparse poses leave every race field and ghost sample unchanged',()=>{
 for(const profile of Object.values(profiles)){
  const tape=makeTape(profile),reference=replay(tape);
  for(const stride of [1,4,12]){
   let last=null;
   const run=replay(tape,(s,curve)=>{
    if(s.steps%stride)return;
    const p=riderPose(s,curve);
    assert(Object.values(p).every(Number.isFinite));
    assert(Math.abs(p.bank)<=.49&&Math.abs(p.roll)<=.415&&p.sag>=0&&p.sag<=.058);
    if(last!==null)assert(p.phase<=last&&last-p.phase<=stride*.096);
    if(s.steps%64===0)assert.deepEqual(p,riderPose(s,curve));
    last=p.phase;
   });
   assert.deepEqual(run,reference);
  }
 }
});
test('the outside hip and shoulders counter the bicycle while the head steadies',()=>{
 const s=start(newRun());
 for(let k=0;k<42;k++)tick(s,1/HZ,{steer:1});
 const a=riderPose(s,0);
 assert(a.bank>.30&&a.hipX<-.045&&a.roll<-.18);
 assert(Math.abs(a.bank+a.roll+a.headRoll)<.065);
 const reduced=riderPose(s,0,true);
 assert(Math.abs(reduced.hipX)<Math.abs(a.hipX));
 assert(reduced.sag<a.sag);
});
test('measured braking loads the fork, lowers the hips and slows the crank without wheel lift',()=>{
 const s=start(newRun());
 for(let j=0;j<155;j++)tick(s,1/HZ,{});
 const free=riderPose(s,0);
 tick(s,1/HZ,{});
 const seated=riderPose(s,0);
 for(let j=0;j<22;j++){tick(s,1/HZ,{brake:true});riderPose(s,0)}
 const loaded=riderPose(s,0);
 tick(s,1/HZ,{brake:true});const next=riderPose(s,0);
 assert(loaded.sag>.038&&loaded.drop>.06&&loaded.hipBack>0&&loaded.heel>.12);
 assert(loaded.phase-next.phase<(free.phase-seated.phase)*.18);
 for(let j=0;j<85;j++)tick(s,1/HZ,{});
 const restored=riderPose(s,0);
 assert(restored.sag<.006&&restored.drop<.02);
});
test('clock reset, paused redraw and a ghost are independent of player load',()=>{
 const s=start(newRun()),first=riderPose(s,0);
 tick(s,.1,{steer:-1});const left=riderPose(s,0);
 assert.notEqual(left.phase,first.phase);
 Object.freeze(s.rider);Object.freeze(s);
 assert.deepEqual(riderPose(s,0),left);assert.deepEqual(riderPose(start(newRun()),0),first);
 const ghost=coastPose(s.d,s.elapsed);
 assert.equal(ghost.load,0);assert.equal(ghost.hipX,0);assert.equal(ghost.sag,0);
});

test('the helmet, waist and lower sliders use whole disconnected mesh regions',()=>{
 const file=read('dist/assets/courier.glb'),size=file.readUInt32LE(12);
 const model=JSON.parse(file.subarray(20,20+size)),data=file.subarray(28+size);
 const spans=[...read('dist/berlin.mjs').toString().matchAll(/tag\('(\w+)',(\d+),(\d+),(\d+)\)/g)]
   .map(([,name,start,end,joint])=>({name,start:+start,end:+end,joint:+joint}));
 assert.equal(spans.length,4);
 const count={};
 for(const name of ['Pilot','Chassis']){
  const mesh=model.meshes[model.nodes.find(n=>n.name===name).mesh].primitives[0];
  const p=model.accessors[mesh.attributes.POSITION],i=model.accessors[mesh.indices];
  const bytes=i.componentType===5123?2:4;
  const offset=(model.bufferViews[i.bufferView].byteOffset||0)+(i.byteOffset||0);
  const tags=new Uint8Array(p.count);
  for(const s of spans.filter(s=>s.name===name)){
   assert(s.end<=p.count&&s.start<s.end);
   tags.fill(s.joint,s.start,s.end);
   count[s.joint]=(count[s.joint]||0)+s.end-s.start;
  }
  const joint=k=>tags[data.readUIntLE(offset+k*bytes,bytes)];
  for(let t=0;t<i.count;t+=3){
   assert.equal(joint(t),joint(t+1));
   assert.equal(joint(t),joint(t+2));
  }
 }
 assert.deepEqual(count,{7:72,8:640,9:56});
});
