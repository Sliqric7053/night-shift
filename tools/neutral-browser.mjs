// Exercise the real entry point in two isolated pages using only repository assets.
// Browser requests are fulfilled in memory. No HTTP server or stored browser traces.
import {createRequire} from 'node:module';
import {readFileSync,existsSync,realpathSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fixtureFor} from './fixtures.mjs';

const require=createRequire(import.meta.url);
let chromium;
try { ({chromium}=require('playwright')); }
catch(error) { if(error.code!=='MODULE_NOT_FOUND')throw error; }
const executablePath=process.env.TEST_CHROMIUM || chromium?.executablePath();
export const unavailable=!chromium || (!process.env.TEST_CHROMIUM && !existsSync(executablePath));
const dir=realpathSync(path.resolve(import.meta.dirname,'../dist'));
const prior=new URL('../tests/fixtures/v4/dist/game.mjs',import.meta.url);
const origin='http://night-shift.test';
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.glb':'model/gltf-binary','.woff':'font/woff'};
export async function compareWarnings(profile,compat){
 const browser=await chromium.launch({executablePath,headless:true,
  args:compat?['--disable-webgl']:['--use-gl=angle','--use-angle=swiftshader']
 });
 try { return [await replay(browser,profile,compat,true),await replay(browser,profile,compat,false)]; }
 finally { await browser.close(); }
}

async function replay(browser,profile,compat,baseline){
 const viewport={width:320,height:480};
 const p=await browser.newPage({viewport,hasTouch:true,isMobile:true,deviceScaleFactor:1,serviceWorkers:'block'});
 const trace={errors:[],warnings:[],files:[],rows:[]};
 p.on('pageerror',e=>trace.errors.push(String(e)));
 p.on('console',m=>{if(['warning','error'].includes(m.type()))trace.warnings.push(m.text().slice(0,300))});
 await p.route('**/*',route=>{
  const url=new URL(route.request().url());
  const file=path.resolve(dir,'.'+decodeURIComponent(url.pathname));
  if(url.origin!==origin||!file.startsWith(dir+path.sep)){trace.errors.push(url.href);return route.abort()}
  trace.files.push(url.pathname);
  const request=realpathSync(file);
  if(!request.startsWith(dir+path.sep)){trace.errors.push(url.href);return route.abort()}
  let body=readFileSync(baseline&&url.pathname==='/game.mjs'?prior:request);
  if(url.pathname==='/game.mjs')body=Buffer.from(body.toString()+`
  window.observeRace=()=>({
    mode,projected:typeof roadHint==="undefined"?null:roadHint,steps:state.steps,elapsed:state.elapsed,d:state.d,x:state.x,vx:state.vx,speed:state.speed,bank:state.bank,
    hazards:state.hazardIndex,collisions:state.collisions,combo:state.combo,
    feedback:state.feedbackLeft?state.feedback:'',feedbackDom:$('feedback').textContent,guide:$('gate-kind').textContent,
    hint:$('timing').textContent,signal:document.querySelector('.route-announcement').textContent,
    pass:state.lastPass?{...state.lastPass}:null,bend:state.bend?{...state.bend}:null,
    rider:state.rider?{...state.rider}:null,gate:state.gateIndex,
    comparison:$('time').textContent,visibleDistance:$('distance').textContent
  });
  `);
  return route.fulfill({body,contentType:types[path.extname(file)]});
 });
 await p.addInitScript(()=>{
  let frames=[],id=0,time=1000;
  window.requestAnimationFrame=fn=>{frames.push(fn);return ++id};
  window.fireFrame=ms=>{
    time+=ms;const pending=frames;frames=[];
    for(const f of pending)f(time);
  };
  window.inputKey=(code,down)=>window.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,cancelable:true,bubbles:true}));
 });
 try{
 await p.goto(origin+'/index.html',{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>document.querySelector('#game').dataset.ready==='true',null,{polling:50,timeout:22000});
 const meta=trace.meta=await p.evaluate(()=>{
  const game=document.querySelector('#game'),canvas=document.querySelector('#viewport');
  const gl=game.dataset.renderer==='webgl2'?canvas.getContext('webgl2'):null;
  const ext=gl?.getExtension('WEBGL_debug_renderer_info');
  return {...game.dataset,msaa:gl?.getParameter(gl.SAMPLES),gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null};
 });
 assert.equal(meta.renderer,compat?'compatibility':'webgl2',JSON.stringify({meta,errors:trace.errors,warnings:trace.warnings}));
 if(compat)assert(!trace.files.some(f=>/\.glb|three|\/berlin\.mjs/.test(f)));
 await p.evaluate(()=>{fireFrame(0);document.querySelector('#start').click()});
 // 100ms increments through countdown; no key occurs before simulation step 274.
 const start=await p.evaluate(()=>{
  for(let i=0;i<31&&observeRace().mode!=='running';i++)fireFrame(100);
  return observeRace()
 });
 assert(start.steps>0&&start.steps<=12,'unexpected initial step '+start.steps);
 const {tape,summary}=fixtureFor(profile);
 const begin=1668,last=1697;
 trace.input=tape.filter(([i])=>i<last);
 await p.evaluate(tape=>{
  let cursor=0,held=0,brake=0;
  window.skipTo=goal=>{
   let now=observeRace().steps;
   const changes=[];
   while(now<goal){
    if(tape[cursor]?.[0]===now){
     const row=tape[cursor++];changes.push(row);
     const steer=row[1],down=row[3];
     if(steer!==held){
      if(held)inputKey(held<0?'ArrowLeft':'ArrowRight',false);
      if(steer)inputKey(steer<0?'ArrowLeft':'ArrowRight',true);
      held=steer;
     }
     if(down!==brake){inputKey('ArrowDown',!!down);brake=down}
     if(row[2]){inputKey('Space',true);inputKey('Space',false)}
    }
    const steps=Math.min(12,goal-now,(tape[cursor]?.[0]??Infinity)-now);
    if(!(steps>0))throw Error('step issue '+now);
    fireFrame(steps*1000/120);
    const observed=observeRace().steps;
    if(observed!==now+steps)throw Error('RAF '+now+' expected '+steps+' advanced to '+observed);
    now=observed;
   }
   const canvas=document.querySelector('#viewport');
   return {...observeRace(),steer:held,brake,changes,width:canvas.width,height:canvas.height};
  };
 },tape);
 const stale=/\b(?:LEFT|RIGHT|HOLD|CROSS|STAY WIDE|LINE UP)\b/;
 const expectedTicks={hit:16,unbraked:13,graze:5}[profile];
 let samples=0,errors=0;
 for(let goal=begin;goal<=last;goal++){
   const row=await p.evaluate(goal=>skipTo(goal),goal);
   Object.assign(row,await p.evaluate(()=>({
    target:document.querySelector('#target-lane').textContent,
    glyph:[...document.querySelectorAll('.lane-cues span')].flatMap((v,i)=>v.classList.contains('target')?[i]:[]),
    feedbackPaint:document.querySelector('#feedback').innerText,
   })));
   assert.equal(row.steps,goal);trace.rows.push(row);
   const hot=row.projected?.action==='none'&&row.hint==='WATCH BLOCK';
   if(hot){
    assert.equal(row.target,'Caution');assert.deepEqual(row.glyph,[]);
    assert.equal(row.signal,'EXPRESS · BLOCK AHEAD');
    assert.equal(row.projected.side,0);
    assert.equal(row.feedback,'EXPRESS · HOLD LEFT');
    assert.equal(row.feedbackDom,baseline?row.feedback:'');
    assert.equal(row.feedbackPaint,row.feedbackDom);
    if(stale.test(row.feedbackDom))errors++;
    samples++;
   }else assert.equal(row.feedbackDom,row.feedback);
 }
 assert.equal(samples,expectedTicks);
 assert.equal(errors,baseline?expectedTicks:0);
 const impact=trace.rows.find(r=>r.pass?.d===520);
 assert(impact);assert.deepEqual(impact.pass,summary.bend.pass);
 assert.match(impact.feedbackDom,profile==='graze'?/^BUMP · GRAZE/:/^BUMP · HIT/);
 assert.deepEqual(trace.errors,[]);assert.deepEqual(trace.warnings,[]);
 trace.pass=true;
 return trace;
 }finally{await p.close()}
}
