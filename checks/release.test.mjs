import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {cases} from '../analyze.mjs';
import {ride} from '../scenarios.mjs';
import {projectedCue} from '../dist/projected-cue.mjs';

const read = path => readFileSync(new URL('../'+path, import.meta.url));
const hash = path => createHash('sha256').update(read(path)).digest('hex');
const inventory = path => readdirSync(new URL('../'+path,import.meta.url),{withFileTypes:true})
  .flatMap(file=>file.isDirectory()?inventory(path+'/'+file.name):[path+'/'+file.name]).sort();
function hashes(file) {
  const lines=read(file).toString().trim().split(/\r?\n/);
  const map=new Map();
  for(const line of lines){
    const [,digest,path]=line.match(/^([a-f0-9]{64})  (dist\/.+)$/)??[];
    assert.ok(path&&!path.includes('..')&&!map.has(path),line);
    map.set(path,digest);
  }
  return map;
}

test('the runtime manifest covers exactly the public files with their release bytes',()=>{
  const release=hashes('RUNTIME-SHA256SUMS');
  assert.equal(release.size,29);
  assert.deepEqual(inventory('dist'),[...release.keys()].sort());
  for(const [path,digest] of release)assert.equal(hash(path),digest,path);
  // Retain the privacy-reviewed image, editable scene and pre-fix control.
  assert.equal(hash('dist/assets/concept.png'),'fded7707247aa1e4f02166e51412c5311b9d8905da793a7c3d3e46f29e54a58f');
  assert.equal(hash('source/night-shift.blend'),'2904751d161cbe0ef8dcba0cac27b759116df807f5b3d38b2da1671409607757');
  assert.equal(hash('tests/fixtures/v4/dist/game.mjs'),'90008b3628988dde3c83585c2d1a6f51ba56b6cc51edd1f17301588d33824bb4');
  assert.notEqual(hash('dist/game.mjs'),hash('tests/fixtures/v4/dist/game.mjs'));
});

test('the local v3 comparison files retain their original hashes and historical entry point',()=>{
  const v3='tests/fixtures/v3/';
  const manifest=hashes(v3+'RUNTIME-SHA256SUMS');
  assert.equal(manifest.size,27);
  for(const path of inventory(v3+'dist')){
    assert.equal(hash(path),manifest.get(path.slice(v3.length)),path);
  }
  // The historical entry point stayed identical from v2 to v3.
  // v4 adds the projection call, covered by the road and release checks.
  assert.deepEqual(read(v3+'dist/game.mjs'),read('tests/fixtures/v2/dist/game.mjs'));
});

test('the twelve standard forecast cases have complete, sequential synthetic expectations',()=>{
  assert.equal(cases.length,12);
  let count=0;
  for(const {name} of cases){
    const {frames}=JSON.parse(read('tests/fixtures/projections/'+name+'.json'));
    assert.ok(frames.length>0);
    for(const [index,frame] of frames.entries()){
      assert.equal(frame.step,frames[0].step+index);
      assert.deepEqual(Object.keys(frame),['step','q']);
      count++;
    }
  }
  assert.equal(count,2212);
});

test('the mirrored missed fork reproduces all 174 forecast frames and the late left correction',()=>{
  const original=cases.find(c=>c.name==='280');
  const tape=original.tape.map(([step,...keys])=>[step===884?896:step,...keys]);
  const {frames}=JSON.parse(read('tests/fixtures/projections/280L.json'));
  const expected=new Map(frames.map(({step,q})=>[step,q]));
  let checked=0;
  ride(tape,{to:280,onFrame(s,input){
    if(!expected.has(s.steps))return;
    const q=projectedCue(s,input);
    assert.deepEqual(q,expected.get(s.steps));
    if(s.steps>=948&&s.steps<=992)assert.equal(q.side,-1);
    checked++;
  }});
  assert.equal(checked,174);
  assert.equal(checked,frames.length);
});
