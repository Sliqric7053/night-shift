// Run the exact exported lifecycle with a fake clock, DOM and Web Audio API.
// Deterministic doubles cannot validate physical speaker routing.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {verifiedTemplate} from '../tools/version-cache.mjs';
import {createRaceAudio} from '../dist/race-audio.mjs';
import {start,newRun,gateCue,LANES} from '../dist/race-core.mjs';

function harness(t,{startState='suspended',support=true,policy='auto',api='normal',fault}={}){
  let now=0,id=0;
  const queue=new Map(),contexts=[],calls=[],buzzes=[];
  function advance(ms){
    const end=now+ms;
    for(;;){
      const next=[...queue].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next||next[1].at>end)break;
      queue.delete(next[0]);now=next[1].at;next[1].fn();
    }
    now=end;
  }
  function replace(key,value){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key]});
  }
  function element(){
    const handlers={};
    return {dataset:{},style:{},attr:{},hidden:false,
      after(b){this.next=b},setAttribute(k,v){this.attr[k]=v},
      addEventListener(k,fn){(handlers[k]??=[]).push(fn)},
      fire(k='click',isTrusted=true){for(const fn of handlers[k]||[])fn({isTrusted})}};
  }
  const node=()=>{const param={setTargetAtTime(){},setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}};
    return {connect(){},stop(){},gain:param,frequency:param,playbackRate:{...param},pan:{...param},Q:{}}};
  class Context{
    constructor(){
      if(fault==='construct')throw Error('denied');
      this.state=startState;this.currentTime=0;this.sampleRate=24000;this.started=[];this.destination={};
      this.promise=new Promise((r,j)=>{this.ok=r;this.deny=j});
      contexts.push(this);calls.push('new');
    }
    resume(){
      calls.push('resume');
      if(fault==='resume')throw Error('denied');
      return this.promise;
    }
    close(){this.closed=true;this.state='closed';return Promise.resolve()}
    set(state,time=this.currentTime){this.state=state;this.currentTime=time;this.onstatechange?.()}
    createBuffer(n,size,hz){
      const rows=Array.from({length:n},()=>new Float32Array(size));
      return {duration:size/hz,getChannelData:i=>rows[i]};
    }
    createBufferSource(){
      const x=node();
      x.start=()=>{calls.push('start');this.started.push(x)};
      return x;
    }
    createWaveShaper(){if(fault==='graph')throw Error('failed graph');return node()}
    createBiquadFilter(){return node()}
    createGain(){return node()}
    createStereoPanner(){return node()}
  }
  const window=element(),document=element(),button=element(),anchor=element();
  window.matchMedia=q=>({...element(),matches:q.includes('coarse')});
  if(support)window[support==='webkit'?'webkitAudioContext':'AudioContext']=Context;
  document.createElement=element;
  const session={get type(){return policy},set type(v){if(api==='reject')throw Error('not supported');policy=v;calls.push('session '+v)}};
  const nav={vibrate:p=>buzzes.push(p),userActivation:{isActive:true},
    get audioSession(){if(api==='throw')throw Error('disabled');return api==='none'?undefined:session}};
  replace('navigator',nav);replace('window',window);replace('document',document);
  replace('performance',{now:()=>now});
  replace('setTimeout',(fn,ms)=>{queue.set(++id,{fn,at:now+ms});return id});
  replace('clearTimeout',k=>queue.delete(k));
  const audio=createRaceAudio({button,lanes:LANES,gateCue,hapticAnchors:[anchor]});
  const s=start(newRun());
  return {audio,contexts,calls,buzzes,queue,session,window,nav,document,button,anchor,advance,
    state:()=>button.dataset.sound,pressed:()=>button.attr['aria-pressed'],
    click:()=>button.fire(),frame:(mode='running')=>audio.frame(s,mode,{count:2,brake:false}),
    live:()=>contexts.at(-1).set('running',.04)};
}

test('no autoplay, no vibration or playback policy change from other actions',t=>{
  const h=harness(t);
  h.button.fire('click',false);h.audio.wake();h.frame('menu');h.frame('countdown');h.frame();
  h.window.fire('orientationchange');h.document.fire('visibilitychange');h.advance(4000);
  assert.deepEqual(h.calls,[]);assert.deepEqual(h.buzzes,[]);assert.equal(h.queue.size,0);
  assert.equal(h.anchor.next.attr['aria-pressed'],'false');assert.equal(h.pressed(),'false');
  assert.equal(h.button.next.attr.role,'status');
});
test('activation, resume and single bounded menu confirmation happen in the gesture',t=>{
  const h=harness(t);h.click();
  assert.deepEqual(h.calls,['session playback','new','resume','start']);
  const c=h.contexts[0],ping=c.started[0].buffer;
  assert.equal(ping.duration,.075);
  assert.ok(Math.max(...ping.getChannelData(0))<=.0351);
  h.frame();assert.equal(c.started.length,1);assert.equal(h.pressed(),'false');
  c.set('running');assert.equal(h.pressed(),'false');c.currentTime=.04;h.advance(40);
  assert.equal(h.pressed(),'true');assert.equal(h.queue.size,0);
  h.frame();assert.equal(c.started.filter(s=>s.loop).length,5);
  h.click();h.advance(60);assert.equal(h.session.type,'auto');assert.ok(c.closed);
  h.audio.wake();assert.equal(h.contexts.length,1);
});
test('enabling mid-race primes only a silent frame, with no new music or haptics',t=>{
  const h=harness(t,{startState:'running'});h.frame();h.click();
  assert.deepEqual(h.calls,['session playback','new','start']);
  assert.deepEqual([...h.contexts[0].started[0].buffer.getChannelData(0)],[0]);
  h.live();h.frame();assert.equal(h.contexts[0].started.length,6);assert.deepEqual(h.buzzes,[]);
});
for(const mode of ['suspended','interrupted','closed'])test(mode+' cuts the graph, requires a real retry and cannot leak old events',t=>{
  const h=harness(t);h.click();h.live();h.frame();
  const old=h.contexts[0];const late=old.onstatechange;
  old.set(mode);assert.equal(h.state(),'interrupted');assert.equal(h.pressed(),'false');
  assert.match(h.button.next.textContent,/retry/);assert.equal(h.session.type,'auto');assert.ok(old.closed);
  h.nav.userActivation.isActive=false;h.audio.wake();h.frame();h.window.fire('orientationchange');
  assert.equal(h.contexts.length,1);h.nav.userActivation.isActive=true;h.audio.wake();h.live();
  late();assert.equal(h.pressed(),'true');assert.equal(h.contexts.length,2);
});
test('a delayed statechange cannot make a real Resume gesture mute the game',t=>{
  const h=harness(t);h.click();h.live();h.contexts[0].state='interrupted';h.audio.wake();
  assert.equal(h.contexts.length,2);h.live();assert.equal(h.pressed(),'true');
  h.contexts[1].state='suspended';h.click();assert.equal(h.contexts.length,3);h.live();
  assert.equal(h.pressed(),'true');
});
test('background, bfcache and rotation never reactivate without a gesture',t=>{
  const h=harness(t);h.click();h.live();h.document.hidden=true;
  h.document.fire('visibilitychange');h.window.fire('pagehide');h.audio.wake();h.click();
  assert.equal(h.contexts.length,1);assert.equal(h.session.type,'auto');assert.equal(h.state(),'interrupted');
  h.document.hidden=false;h.document.fire('visibilitychange');h.window.fire('pageshow');h.window.fire('orientationchange');
  h.advance(2000);assert.equal(h.contexts.length,1);assert.equal(h.pressed(),'false');
  h.audio.wake();h.live();assert.equal(h.pressed(),'true');
});
for(const mode of ['pending','resolved','frozen'])test(mode+' startup cannot claim success and times out cleanly',async t=>{
  const h=harness(t);h.click();const c=h.contexts[0];
  if(mode==='resolved')c.ok();if(mode==='frozen')c.set('running');
  await Promise.resolve();h.frame();h.advance(1600);
  assert.equal(h.state(),'retry');assert.equal(h.pressed(),'false');
  assert.ok(c.closed);assert.equal(c.started.length,1);assert.equal(h.queue.size,0);
  assert.equal(h.session.type,'auto');h.click();h.live();assert.equal(h.pressed(),'true');
});
test('running but stalled in a race also prompts recovery',t=>{
  const h=harness(t);h.click();h.live();h.frame();h.advance(1600);h.frame();
  assert.equal(h.pressed(),'false');assert.equal(h.state(),'retry');
});
test('late rejected resume cannot tear down a replacement or reverse explicit mute',async t=>{
  const h=harness(t);h.click();const c=h.contexts[0];h.click();h.click();h.live();
  c.deny(Error('late'));await Promise.resolve();assert.equal(h.pressed(),'true');
  h.click();h.audio.wake();assert.equal(h.contexts.length,2);assert.equal(h.pressed(),'false');
});
test('immediate rejection leaves an actionable control',async t=>{
  const h=harness(t);h.click();h.contexts[0].deny(Error('blocked'));await Promise.resolve();
  assert.equal(h.state(),'retry');assert.equal(h.pressed(),'false');assert.equal(h.session.type,'auto');
});
for(const fault of ['construct','resume','graph'])test(fault+' failure restores the prior policy',t=>{
  const h=harness(t,{fault,policy:'ambient'});h.click();if(fault==='graph')h.live();
  assert.equal(h.state(),'retry');assert.equal(h.session.type,'ambient');assert.equal(h.pressed(),'false');
});
for(const api of ['throw','reject','none'])test('optional audio session '+api+' still permits Web Audio',t=>{
  const h=harness(t,{api,support:'webkit'});h.click();h.live();assert.equal(h.pressed(),'true');
  h.click();assert.equal(h.session.type,'auto');
});
test('preexisting or newly changed capture policy is left alone',t=>{
  const h=harness(t,{policy:'play-and-record'});h.click();h.live();h.click();
  assert.equal(h.session.type,'play-and-record');h.session.type='auto';h.click();h.live();
  h.session.type='play-and-record';h.click();assert.equal(h.session.type,'play-and-record');
});
test('no audio API gives a clear fallback and no phantom device',t=>{
  const h=harness(t,{support:false});h.click();h.frame();assert.equal(h.state(),'unavailable');
  assert.match(h.button.next.textContent,/unavailable/);assert.deepEqual(h.calls,[]);
});
test('the original race mix is intact and only four mobile runtime files changed',()=>{
  const read=file=>readFileSync(new URL('../'+file,import.meta.url));
  // Compare the entry before release URL generation, after verifying the live graph.
  const original=verifiedTemplate();
  const hash=file=>createHash('sha256').update(file==='dist/index.html'?original:read(file)).digest('hex');
  // The pre-mobile release retained the v3 audio module byte for byte.
  const prior='tests/fixtures/v3/dist/race-audio.mjs';
  const baseline='tests/fixtures/v4-mobile-base.sha256';
  assert.equal(hash(baseline),'2f3acbdf6c7b192921a042cc3c2a2bce46221f8894ca166f734a7a8485f124c1');
  const manifest=new Map(read(baseline).toString().trim().split('\n').map(row=>{
    const [digest,file]=row.split('  ');
    return [file,digest];
  }));
  assert.equal(manifest.size,29);
  assert.equal(hash(prior),manifest.get('dist/race-audio.mjs'));
  const mix=file=>read(file).toString().split('export function createRaceAudio(')[0];
  assert.equal(mix('dist/race-audio.mjs'),mix(prior));
  // The same release changes the two cameras and the game-box resize hook.
  const mobile=new Map([
    ['dist/berlin-2d.mjs','023f1c7be3e7da0262d60630361b2ebf0d75d38c0a5d5a6a6172fbc90e2ab316'],
    ['dist/berlin.mjs','2489fb7afb53306bd5b25ce194f48e3996b5bc099d44fe4a90d253673b57477a'],
    ['dist/game.mjs','a878b8234dec6594b396e0c9244ac43f5e9f9b980c69a02ef3655e3efcb2c000'],
    ['dist/race-audio.mjs','297001099ec5c999533f15b7549d9bb1c71d2214f6ec5e79b18a35c3ab596f51'],
  ]);
  // Reconstruct the original mobile comparison for the three renderer
  // files now covered by the separate rider motion and runtime byte checks.
  const v5=new Map(read('tests/fixtures/v5-base.sha256').toString().trim().split('\n')
    .map(row=>row.split('  ').reverse()));
  const atMobile=file=>file.startsWith('dist/berlin')?v5.get(file):hash(file);
  for(const [file,old] of manifest)assert.equal(atMobile(file),mobile.get(file)??old,file);
  assert.deepEqual([...manifest].filter(([file,old])=>atMobile(file)!==old).map(([file])=>file).sort(),[...mobile.keys()]);
});
