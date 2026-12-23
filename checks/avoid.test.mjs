import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gateCue} from '../dist/race-core.mjs';
import {projectedCue} from '../dist/projected-cue.mjs';
import {guideForRoad} from '../dist/road-cue.mjs';
import {routeSignal} from '../dist/route-cues.mjs';
import {ride} from '../scenarios.mjs';
import {cases} from '../analyze.mjs';
const missed=cases.find(c=>c.name==='280');
const mirror={...missed,name:'280L',tape:missed.tape.map(([n,...r])=>[n===884?896:n,...r])};
test('one immediate hazard decision for both sides of the same missed gate',()=>{
 for (const c of [missed,mirror]) {
  const side=c.name==='280'?1:-1;
  let count=0;
  ride(c.tape,{to:c.d,onFrame(s,held){
   if(s.steps<948||s.steps>992||s.steps%4)return;
   assert.equal(s.choices[0],'missed');
   const q=projectedCue(s,held),u=guideForRoad(gateCue(s),q,s.d);
   assert.equal(q.side,side);
   assert.equal(u.guideLane,side+1);assert.equal(u.avoid,q);
   assert(u.hint.endsWith(side>0?'RIGHT':'LEFT'));count++;
  }});
  assert.equal(count,12);
 }
});
test('every predicted immediate risk produces a valid single direction or a neutral warning',()=>{
 let checks=0,neutral=0;
 for(const c of [...cases,mirror]){
  ride(c.tape,{onFrame(s,held){
   const h=gateCue(s),q=projectedCue(s,held);
   const display=guideForRoad(h,q,s.d);
   if(!h||h.ready||q?.phase!=='risk'||h.hazard?.d!==q.d){
     assert.equal(display,h);return;
   }
   assert.equal(display.guideGap,q.d-s.d);
   assert.equal(display.avoid,q);
   if(q.side){
    assert.equal(Math.sign(display.guideLane-q.lane),q.side);
    assert(display.guideLane>=0&&display.guideLane<=2);
    assert(display.hint.endsWith(q.side===1?'RIGHT':'LEFT'));
   }else{
    assert.equal(display.guideLane,4);assert.equal(display.hint,'WATCH BLOCK');neutral++;
   }
   const route=routeSignal(s,null,display.avoid);
   if(route?.phase==='choice'&&route.choice!=='missed'&&!route.bump){
    const text=route.detail.split(' · THEN ')[0];
    if(!q.side)assert.equal(text,'BLOCK AHEAD');
    else assert(text.endsWith(q.side>0?'RIGHT':'LEFT'))
   }
   checks++;
  }})
 }
 assert(checks>600);assert(neutral>0);console.log('Risk instructions verified',checks,'including',neutral,'neutral');
});
test('only the approved guidance, camera, audio and sanitized image changes differ from the first v4 candidate',()=>{
 const hashes=path=>new Map(readFileSync(path,'utf8').trim().split('\n').map(line=>{
  const [sha,file]=line.split(/\s+/);return [file,sha];
 }));
 const prior=hashes('tests/fixtures/v4-base.sha256');
 const current=hashes('RUNTIME-SHA256SUMS');
 assert.equal(prior.size,29);
 assert.deepEqual([...prior.keys()].sort(),[...current.keys()].sort());
 assert.deepEqual([...current.keys()].filter(k=>current.get(k)!==prior.get(k)).sort(),
  ['dist/assets/concept.png','dist/berlin-2d.mjs','dist/berlin.mjs','dist/experience.mjs','dist/game.mjs','dist/race-audio.mjs','dist/road-cue.mjs','dist/route-cues.mjs']);
 // The mobile release replaces the audio lifecycle. Pin those bytes separately.
 assert.equal(createHash('sha256').update(readFileSync('dist/race-audio.mjs')).digest('hex'),'297001099ec5c999533f15b7549d9bb1c71d2214f6ec5e79b18a35c3ab596f51');
 for(const f of ['projected-cue.mjs','style.css','race-core.mjs','experience-math.mjs','index.html'])
  assert.equal(createHash('sha256').update(readFileSync('dist/'+f)).digest('hex'),prior.get('dist/'+f),f);
});
