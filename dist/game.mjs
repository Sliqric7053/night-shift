import {guideForRoad} from './road-cue.mjs';
import {projectedCue} from './projected-cue.mjs';
import {createRaceAudio,normalizedBank} from './race-audio.mjs';
import {createRouteHud} from './route-cues.mjs';
import {paintRace} from './berlin-2d.mjs';
import {LENGTH,MAX_SPEED,LANES,GATES,newRun,start,tick,gateCue,validRecord,formatTime} from './race-core.mjs';
const $=id=>document.getElementById(id);
let canvas=$('viewport');const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const game=$('game'),boot=performance.now();
const budget=matchMedia('(pointer: coarse)').matches||innerWidth<760||
  (navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=4)||
  (navigator.deviceMemory&&navigator.deviceMemory<4);
let compatible=false,ctx2d=null,view=null,dirty=true;
const keys=new Set(), touch=new Set();
let state=newRun(), best=null, roadHint=null;
let count=0,mode='loading',lastFrame=0,pulsePressed=false,recordGhost=null,shownFeedback='';
const routeHud=createRouteHud($('guide'));
const sound=createRaceAudio({button:$('sound'),lanes:LANES,gateCue,hapticAnchors:[$('start'),$('resume')]});
function updateAudio(brake=false){
 sound.frame(state,mode,{brake,count,bank:normalizedBank(state,MAX_SPEED)});
}
const storageKey='night-shift-v2-best';
try{const r=JSON.parse(localStorage.getItem(storageKey));if(validRecord(r))best=r;}catch{}
function hudBest(){const t=best?formatTime(best.time):'—';$('menu-best').textContent=t;$('best').textContent=t;}
hudBest();
// Acquire the context before loading Three or fetching any GLB. This keeps
// compatibility play independent from the 3D assets, imports and shader compiler.
function showCompatibility(reason){
 if(compatible)return;
 compatible=true;
 view?.dispose();view=null;
 const replacement=document.createElement('canvas');
 replacement.id='viewport';replacement.tabIndex=-1;replacement.inert=canvas.inert;replacement.setAttribute('aria-label','Night Shift 2D compatibility view');
 canvas.replaceWith(replacement);canvas=replacement;ctx2d=canvas.getContext('2d',{alpha:false});
 game.dataset.renderer='compatibility';game.dataset.fallback=reason;
 document.querySelector('.version').textContent='V.01 · 2D COMPATIBILITY VIEW';
 const notice=document.createElement('p');notice.className='compat-notice';
 notice.textContent=reason==='no-webgl2'?'2D compatibility view · Open in a WebGL2-capable browser for the full Blender 3D experience.':'2D compatibility view · 3D rendering was interrupted. You can continue your ride.';
 $('local-note').after(notice);$('local-note').hidden=true;
 if(mode==='running'||mode==='countdown')canvas.focus({preventScroll:true});
 resize();
}
function renderView(dt){
 if(compatible){drawCompat();return}
 if(!view)return;
 try{
  view.update(state,mode,dt,recordGhost,mode==='running'?roadHint:null);
  view.render();
 }catch(error){console.warn('3D rendering stopped',error);showCompatibility('render')}
}
async function load(){
 let stage='context',timer;
 const step=name=>{if(!compatible){stage=name;game.dataset.stage=name}};
 const ac=new AbortController();
 try{
  step('context');
  let gl=canvas.getContext('webgl2',{alpha:false,antialias:!budget,depth:true,stencil:false,powerPreference:budget?'default':'high-performance'})
    ||canvas.getContext('webgl2',{alpha:false,antialias:false});
  // Four-sample antialiasing is exceptionally expensive on SwiftShader.
  // A WebGL context's sample count is immutable. Swap only after an actual
  // single-sample WebGL2 context is available and before attaching listeners.
  let softwareEdges=false;
  if(gl&&!budget&&gl.getContextAttributes()?.antialias){
   const renderer=gl.getExtension('WEBGL_debug_renderer_info');
   if(renderer&&/SwiftShader/i.test(gl.getParameter(renderer.UNMASKED_RENDERER_WEBGL))){
    const target=canvas.cloneNode(false);
    const single=target.getContext('webgl2',{alpha:false,antialias:false,depth:true,stencil:false,powerPreference:'high-performance'});
    if(single&&!single.isContextLost()&&single.getParameter(single.SAMPLES)===0){
     const original=gl;
     canvas.replaceWith(target);canvas=target;gl=single;softwareEdges=true;
     original.getExtension('WEBGL_lose_context')?.loseContext()
    }
   }
  }
  if(!gl){showCompatibility('no-webgl2')}
  else{
   canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();ac.abort();showCompatibility('lost')
   },{once:true});
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{ac.abort();reject(Error('3D load timed out'))},9000)});
   async function prepare(){
    step('imports');
    const {makeView}=await import('./berlin.mjs');
    if(ac.signal.aborted)return;
    const loaded=await makeView(canvas,gl,budget,reduced,ac.signal,step);
    if(ac.signal.aborted){loaded.dispose();return}
    view=loaded;
    view.update(state,'menu',0,null);
    const stats=await view.warm();
    if(ac.signal.aborted)return;
    if(softwareEdges){
     $('local-note').textContent='Auto-pedal on · Adaptive 3D · Edge smoothing off';
     $('local-note').title='WebGL2 uses software rendering here. Adaptive resolution stays on and single-sample edges reduce frame time.'
    }
    Object.assign(game.dataset,{renderer:'webgl2',quality:budget?'compact':softwareEdges?'software':'full',
     firstDraws:String(stats.calls),firstTriangles:String(stats.triangles),modelsMs:String(stats.modelsMs)});
   }
   await Promise.race([prepare(),deadline]);
  }
 }catch(e){console.warn('3D unavailable at '+stage,e);showCompatibility(stage)}
 finally{clearTimeout(timer)}
 $('loading').hidden=true;$('menu').hidden=false;mode='menu';state=newRun();
 game.dataset.stage='ready';game.dataset.ready='true';game.dataset.readyMs=String(Math.round(performance.now()-boot));
 dirty=false;
}
function drawCompat(){
 if(ctx2d)paintRace(ctx2d,state,recordGhost,mode,reduced,mode==='running'?roadHint:null)
}
function renderHud(){
 $('time').textContent=formatTime(state.elapsed);$('combo').textContent=state.combo;
 $('distance').textContent=Math.floor(state.d)+' / '+LENGTH+' M';$('progress').style.width=(state.d/LENGTH*100).toFixed(1)+'%';
 $('speed').textContent=Math.round(state.speed*3.6);$('speedfill').style.width=(state.speed/MAX_SPEED*100)+'%';
 const cue=guideForRoad(gateCue(state),roadHint,state.d),guide=$('guide');guide.hidden=!cue;
 $('boost-label').textContent=state.boostLeft>0?'TURBO · '+state.boostLeft.toFixed(1)+'S':cue?.ready?'PULSE READY':'CRUISING';
 document.querySelector('.pulse-control').classList.toggle('held',!!cue?.ready);
 if(cue){
  const {gate:g,ready,guideLane,guideGap,safe,label,hint}=cue;
  const fork=g.express&&!cue.avoid;
  guide.dataset.lane=String(guideLane);guide.dataset.fork=String(fork);
  guide.classList.toggle('ready',ready);guide.classList.toggle('express',fork&&!safe);
  $('gate-kind').textContent=label;
  $('gate-distance').textContent=Math.max(0,Math.round(guideGap))+' m';$('timing').textContent=hint;
  document.querySelectorAll('.lane-cues span').forEach((el,i)=>{
   el.classList.toggle('target',fork?(i===g.lane||i===g.safeLane):i===guideLane);
   el.classList.toggle('express-lane',fork&&i===g.lane);
   el.classList.toggle('direct-lane',fork&&i===g.safeLane);
  });
 }
 document.querySelectorAll('#gate-dots i').forEach((el,i)=>{el.className=i<state.gateIndex?'done':i===state.gateIndex?'now':''});
 routeHud(state,recordGhost,cue?.avoid);
 // A previous route instruction must not outlive a neutral obstacle warning.
 const staleDirection=cue?.avoid?.action==='none'&&/\b(?:LEFT|RIGHT|HOLD|CROSS|STAY WIDE|LINE UP)\b/.test(state.feedback);
 const feedback=state.feedbackLeft>0&&!staleDirection?state.feedback:'';if(feedback!==shownFeedback){$('feedback').textContent=feedback;shownFeedback=feedback;}
}
for(const g of GATES){const i=document.createElement('i');if(g.express)i.title='Express route';$('gate-dots').appendChild(i)}
function resetInputs(){roadHint=null;keys.clear();touch.clear();pulsePressed=false;document.querySelectorAll('[data-control]').forEach(x=>x.classList.remove('held'))}
function beginning(){
 if(mode==='loading')return;resetInputs();recordGhost=best;state=newRun();count=3;mode='countdown';
 $('menu').hidden=true;$('finish').hidden=true;$('paused').hidden=true;$('race').hidden=false;$('countdown').hidden=false;$('countdown').textContent='3';$('pause').disabled=true;shownFeedback='';hudBest();
 sound.wake();updateAudio();renderHud();canvas.focus?.();
}
function pause(){
 if(mode!=='running')return;const clearHint=!!roadHint;mode='paused';resetInputs();if(clearHint)renderView(0);$('paused').hidden=false;$('pause').disabled=true;updateAudio();
}
function resume(){if(mode!=='paused')return;mode='running';resetInputs();$('paused').hidden=true;$('pause').disabled=false;lastFrame=0;sound.wake();updateAudio();}
function menu(){mode='menu';state=newRun();resetInputs();$('menu').hidden=false;$('race').hidden=true;$('paused').hidden=true;$('finish').hidden=true;$('countdown').hidden=true;$('pause').disabled=true;dirty=true;hudBest();updateAudio()}
function finish(){
 const improved=!best||state.elapsed<best.time;
 if(improved){best={time:state.elapsed,samples:state.samples};if(validRecord(best)){try{localStorage.setItem(storageKey,JSON.stringify(best))}catch{}}}
 mode='finished';resetInputs();$('finish').hidden=false;$('race').hidden=true;$('pause').disabled=true;$('result-head').textContent=improved?'New record.':'Made it.';$('result-label').textContent=improved?'PERSONAL BEST':'DELIVERY COMPLETE';
 $('result-time').textContent=formatTime(state.elapsed);$('result-perfect').textContent=state.perfect;$('result-express').textContent=state.express;$('result-combo').textContent=state.bestCombo;$('result-bumps').textContent=state.collisions;$('result-ghost').textContent='Best '+formatTime(best.time)+' · your ghost is ready for the next run.';hudBest();updateAudio();
}
$('start').onclick=beginning;$('pause').onclick=pause;$('resume').onclick=resume;$('restart').onclick=beginning;$('return-menu').onclick=menu;$('again').onclick=beginning;$('finish-menu').onclick=menu;
const controls=new Set(['ArrowLeft','ArrowRight','ArrowDown','KeyA','KeyD','KeyS','Space','KeyP','Escape','Enter']);
window.addEventListener('keydown',e=>{if(!controls.has(e.code))return;if(e.target instanceof HTMLButtonElement&&(e.code==='Enter'||e.code==='Space')&&mode==='menu')return;if(['running','countdown','paused'].includes(mode)||e.code==='Enter')e.preventDefault();
 if(e.repeat){keys.add(e.code);return;}if(e.code==='KeyP'||e.code==='Escape'){if(mode==='running')pause();else if(mode==='paused')resume();return;}
 if(e.code==='Enter'){if(mode==='menu'||mode==='finished')beginning();return;}
 keys.add(e.code);if(e.code==='Space'&&mode==='running')pulsePressed=true;
});
window.addEventListener('keyup',e=>{keys.delete(e.code)});
window.addEventListener('blur',()=>{resetInputs();if(mode==='running')pause()});document.addEventListener('visibilitychange',()=>{if(document.hidden){if(mode==='running')pause();else updateAudio()}});
for(const b of document.querySelectorAll('[data-control]')){
 const key=b.dataset.control;function up(e){b.classList.remove('held');touch.delete(key);try{b.releasePointerCapture(e.pointerId)}catch{}}
 b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);if(key==='pulse'){pulsePressed=true}else touch.add(key);b.classList.add('held')});
 b.addEventListener('pointerup',up);b.addEventListener('pointercancel',up);b.addEventListener('lostpointercapture',()=>touch.delete(key));
}
function resize(){
 const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
 if(compatible){canvas.width=w;canvas.height=h}
 else view?.size();
 // ResizeObserver runs before paint, after animation callbacks. Redraw now
 // so a changed game box never presents a cleared or stretched old buffer.
 if(compatible||mode!=='loading')renderView(0)
}
// Mobile browser chrome can change 100dvh without a window resize event.
if('ResizeObserver' in window)new ResizeObserver(resize).observe(game);
else window.addEventListener('resize',resize);
function loop(now){
 requestAnimationFrame(loop);if(mode==='loading')return;
 const dt=lastFrame?Math.min(.12,(now-lastFrame)/1000):0;lastFrame=now;
 if(mode==='countdown'){count-=dt;if(count>0){$('countdown').textContent=Math.ceil(count);updateAudio()}else{$('countdown').hidden=true;mode='running';start(state);$('pause').disabled=false;}}
 if(mode==='running'){
 const steer=(keys.has('ArrowRight')||keys.has('KeyD')||touch.has('right')?1:0)-(keys.has('ArrowLeft')||keys.has('KeyA')||touch.has('left')?1:0),brake=keys.has('ArrowDown')||keys.has('KeyS')||touch.has('brake');
 let remain=dt,first=true;while(remain>0){const step=Math.min(.025,remain);tick(state,step,{steer,brake,pulse:first&&pulsePressed});first=false;remain-=step;}if(!first)pulsePressed=false;
 roadHint=state.phase==='running'?projectedCue(state,{steer,brake}):null;
 if(state.phase==='finished')finish();else updateAudio(brake);
 }
 if(mode==='paused'||mode==='finished')return;
 if(mode==='menu'&&!dirty)return;
 renderView(dt);dirty=false;
 if(mode==='running'||mode==='countdown')renderHud();
 if(mode==='running'&&dt>0)view?.sample(dt*1000);
}
requestAnimationFrame(loop);load();
