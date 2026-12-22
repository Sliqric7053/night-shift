import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {start,newRun,tick,GATES,GATE_MARKERS,validRecord} from './dist/race-core.mjs';
import {LEAD,EXIT,splitAt,routeSignal,createRouteSigns,boardRect,drawBadge} from './dist/route-cues.mjs';
import {trial,routes} from './trials.mjs';
import * as THREE from './dist/vendor/three/build/three.module.js';

const forks=GATES.filter(g=>g.express);
const direct=trial({route:'DDD'}),clean=trial(),rushed=trial({anticipate:false});

// Replay only intent changes from a legal controller, never game-state edits.
function signals(run,ghost,hz=60) {
  const s=start(newRun()), events=[];
  let index=0,steer=0,last='';
  while(s.phase==='running') {
    let pulse=0;
    if(run.tape[index]?.[0]===s.steps)[,steer,pulse]=run.tape[index++];
    tick(s,1/hz,{steer,pulse});
    const value=routeSignal(s,ghost);
    const text=value?.text??'';
    if(value&&text!==last) events.push({...value,at:s.d,when:s.elapsed});
    last=text;
  }
  assert.equal(index,run.tape.length);
  assert.deepEqual({time:s.elapsed,samples:s.samples},run.record);
  return events;
}

test('unchanged contract and previous input tapes replay exactly',()=>{
  for(const file of ['trials.mjs']) {
    assert.deepEqual(readFileSync(file),readFileSync('tests/fixtures/ride/'+file));
  }
  for(const run of [clean,direct]) {
    const prefix='tests/fixtures/ride/evidence/'+run.summary.route;
    assert.deepEqual(run.record,JSON.parse(readFileSync(prefix+'-ghost.json')));
    assert.deepEqual(run.tape,JSON.parse(readFileSync(prefix+'-inputs.json')).tape);
  }
});

test('all eight route predictions precede commitment and match both physical option positions',()=>{
  for(const route of routes) {
    const events=signals(trial({route}),direct.record);
    const offers=events.filter(e=>e.phase==='offer');
    const turns=events.filter(e=>e.phase==='choice');
    const choices=turns.filter((e,i)=>!i||turns[i-1].gateId!==e.gateId);
    const bend=turns.filter(e=>e.gateId===7);
    assert.deepEqual(bend.map(e=>e.detail),route[1]==='E'
      ? ['HOLD LEFT · THEN RIGHT','TURBO · EXIT RIGHT']
      : ['HOLD RIGHT']);
    if(route[1]==='E') assert(bend[0].at<520 && bend[1].at>=520);
    const results=events.filter(e=>e.phase==='result');
    assert.deepEqual(offers.map(e=>e.expressLeft),[false,true,false]);
    assert.equal(choices.length,3);
    assert.equal(results.length,3);
    forks.forEach((g,i)=>{
      assert.ok(offers[i].at<g.d-45);
      assert.ok(offers[i].when+1<choices[i].when);
      assert.equal(offers[i].expressLeft,g.lane===0);
      assert.equal(choices[i].choice,route[i]==='E'?'express':'direct');
      assert.equal(choices[i].gateId,g.id);
      assert.equal(results[i].choice,choices[i].choice);
      assert.ok(results[i].at>=g.d+EXIT&&results[i].at<g.d+EXIT+5);
    });
  }
});

test('only observed local time deltas appear, with independent no-ghost, gain and loss cases',()=>{
  assert.equal(LEAD+EXIT,54);
  const initial=signals(direct,null);
  const fast=signals(clean,direct.record), late=signals(rushed,direct.record);
  const first=initial.find(e=>e.phase==='result');
  assert.equal(first.detail,'LAST 54 m IN 1.42 s');
  assert.equal(first.delta,null);
  assert.doesNotMatch(first.text,/GHOST|FASTER|SLOWER/);
  const gain=fast.find(e=>e.phase==='result'), loss=late.find(e=>e.phase==='result');
  assert.ok(Math.abs(gain.seconds-1.311816034)<1e-8);
  assert.ok(Math.abs(loss.seconds-1.567438419)<1e-8);
  assert.ok(Math.abs(gain.ghostSeconds-first.seconds)<1e-8);
  assert.equal(gain.detail,'0.10 s FASTER THAN GHOST');
  assert.equal(loss.detail,'0.15 s SLOWER THAN GHOST');
  assert.ok(late.some(e=>e.bump&&e.at>=280&&e.at<290));
  assert.equal(fast.some(e=>e.bump),false);
  // A replay against itself compares equal even when the display calls twice as often.
  const same=signals(clean,clean.record,120).filter(e=>e.phase==='result');
  assert.equal(same.length,3);
  assert.ok(same.every(e=>e.delta===0&&!/FASTER|SLOWER/.test(e.text)));
});

test('bad, partial and too-coarse ghost records never produce a gain or penalty',()=>{
  const coarse={time:30,samples:[[0,0,0],[15,480,2],[30,960,1]]};
  assert.equal(validRecord(coarse),true);
  for(const record of [undefined,{},null,{time:20,samples:[null,null]},coarse]){
    const results=signals(clean,record).filter(e=>e.phase==='result');
    assert.equal(results.length,3);
    assert.ok(results.every(e=>e.delta===null&&!e.text.includes('GHOST')));
  }
  const g=forks[0];
  assert.equal(splitAt(clean.s.samples.filter(r=>r[1]<g.d+EXIT),g),null);
  assert.equal(splitAt([],g),null);
});

test('no-pulse run reports the absence of a choice and never awards express feedback',()=>{
  const s=start(newRun()), log=[];
  while (s.d<348) {
    tick(s,1/60);
    const e=routeSignal(s);
    if (e&&e.phase!=='offer')log.push(e);
  }
  assert.ok(log.some(e=>e.phase==='result'));
  assert.ok(log.every(e=>e.choice==='missed'&&e.text.includes('NO PULSE')));
  assert.equal(s.express+s.safe,0);
  assert.equal(routeSignal(s),null);
  assert.equal(routeSignal(clean.s),null);
});

test('panel stays in the wide header gap or above the compact portrait guide',()=>{
  for(const [w,h] of [[620,380],[768,432],[960,540],[1536,864],[320,680],[390,844]]){
    const r=boardRect(w,h);
    assert.ok(r.x>0&&r.y>=0&&r.x+r.width<w&&r.y+r.height<h);
    if(w>=620)assert.ok(r.x>=188&&r.y+r.height<=72);
    else assert.ok(r.y>=125&&r.y+r.height<192);
  }
  assert.equal(boardRect(520,390),null);
});

let canvasLib;
try {canvasLib=createRequire(import.meta.url)('@napi-rs/canvas')} catch {}
test('real Three scene allocates only shared sign resources and two visible quads per fork',
     {skip:!canvasLib},()=>{
  const old=globalThis.document;
  globalThis.document={createElement:()=>canvasLib.createCanvas(128,128)};
  try {
    const kit=createRouteSigns(THREE),group=new THREE.Group();
    for(const marker of GATE_MARKERS)kit.add(group,marker);
    const signs=group.children;
    assert.equal(signs.length,6);
    assert.equal(new Set(signs.map(o=>o.geometry)).size,1);
    assert.equal(new Set(signs.map(o=>o.material.map)).size,2);
    assert.ok(signs.every(o=>o.geometry.index.count===6&&o.material.map.image.width===128));
    for(let d=0;d<=960;d+=.5) {
      const visible=GATE_MARKERS.filter(g=>(g.safe||g.express)&&g.d-d>-10&&g.d-d<185);
      assert.ok(visible.length<=2);
    }
  } finally {if(old===undefined)delete globalThis.document;else globalThis.document=old}
});

test('grayscale 14 px glyphs retain opposite center contrast and visibly different pixels',
     {skip:!canvasLib},()=>{
  const mono=express=>{
    const pen=canvasLib.createCanvas(14,14).getContext('2d');
    pen.fillStyle='#142030';pen.fillRect(0,0,14,14);
    drawBadge(pen,express,7,7,14);
    const a=pen.getImageData(0,0,14,14).data;
    return Array.from({length:196},(_,i)=>a[4*i]*.2126+a[4*i+1]*.7152+a[4*i+2]*.0722);
  };
  const arrow=mono(false),bolt=mono(true);
  assert.ok(arrow[105]-bolt[105]>100);
  assert.ok(arrow.filter((v,i)=>Math.abs(v-bolt[i])>80).length>46);
});
