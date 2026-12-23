// Round 1b. Presentation only. Race state, timing, controls and saved records are read-only.
import { GATES, BEND, CLEARANCE, validRecord } from './race-core.mjs';

const forks = GATES.filter(g => g.express);
export const LEAD = 20, EXIT = 34;
const span = LEAD + EXIT;
const readable = new WeakMap();

// Compare the same pair of timing lines on each recorded trajectory. Using
// samples on BOTH sides makes a replay tie its ghost at every frame cadence.
function timeAt(rows, d) {
  let lo = 0, hi = rows.length - 1;
  if (hi < 1 || rows[0][1] > d || rows[hi][1] < d) return null;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (rows[mid][1] < d) lo = mid;
    else hi = mid;
  }
  const [t0, d0] = rows[lo], [t1, d1] = rows[hi];
  // Missing or coarse data cannot support hundredth-second comparisons.
  if (t1 <= t0 || t1-t0 > .101 || d1 <= d0 || d1-d0 > 45*(t1-t0)+.01) return null;
  return t0 + (d-d0) * (t1-t0) / (d1-d0);
}

export function splitAt(rows, gate) {
  const end = timeAt(rows, gate.d+EXIT);
  if (end == null) return null;
  const start = timeAt(rows, gate.d-LEAD);
  if (start == null || end-start < span/45-.001 || end-start > span/7+.001) return null;
  return {end, seconds:end-start};
}

function ghostSplit(record, gate) {
  if (!record || typeof record !== 'object') return null;
  if (!readable.has(record)) readable.set(record, validRecord(record));
  return readable.get(record) ? splitAt(record.samples, gate) : null;
}

export function routeSignal(s, ghost, avoid) {
  if (s.phase !== 'running') return null;
  for (let i=0; i<forks.length; i++) {
    const gate = forks[i];
    if (s.gateIndex === gate.id) {
      const expressLeft = gate.lane === 0, holdLeft=gate.d===BEND.gate;
      return { phase:'offer', gateId:gate.id, expressLeft, holdLeft,
        text:holdLeft ? 'Left express, hold left past the block, then cross right. Right direct, hold lane.' : expressLeft ? 'Left express, boost and cross. Right direct, hold lane.' :
                           'Left direct, hold lane. Right express, boost and cross.' };
    }
    if (s.gateIndex <= gate.id || s.d > gate.d+EXIT+62) continue;
    const choice = s.choices[i];
    if (!choice) continue;
    const name = choice === 'missed' ? 'NO PULSE' : choice.toUpperCase();
    const line = gate.safeLane === 0 ? 'LEFT' : 'RIGHT';
    const split = splitAt(s.samples, gate);
    if (!split) {
      const bump = s.feedbackLeft > 0 && s.feedback.startsWith('BUMP');
      const beforeBlock = gate.d===BEND.gate && !s.bend?.pass && s.d<BEND.barrier;
      const hold = s.x>=CLEARANCE ? 'HOLD RIGHT' : 'HOLD LEFT · THEN RIGHT';
      let detail = bump ? 'BUMP · SPEED LOST' : choice === 'express' ?
        (beforeBlock ? hold : 'TURBO · EXIT '+line) : choice === 'direct' ? 'HOLD '+line : 'KEEP RIDING';
      // Keep the route name and measured splits. An immediate, conflicting
      // exit instruction yields to the road cue until the block is behind.
      if (!bump && avoid && choice !== 'missed') {
        const direction = avoid.side < 0 ? 'LEFT' : 'RIGHT';
        if (!avoid.side) detail = 'BLOCK AHEAD';
        else if (!detail.split(' · THEN ')[0].endsWith(direction)) detail = 'DODGE '+direction;
      }
      return {phase:'choice', gateId:gate.id, choice, title:name, detail, bump,
        text:name+' · '+detail};
    }
    if (s.elapsed-split.end > 1.3) continue;
    const comparison = ghostSplit(ghost, gate);
    const delta = comparison ? split.seconds - comparison.seconds : null;
    const clock = 'LAST '+span+' m IN '+split.seconds.toFixed(2)+' s';
    let title = name, detail = clock;
    if (delta != null) {
      title = clock+'  /  GHOST '+comparison.seconds.toFixed(2)+' s';
      detail = Math.abs(delta)<.03 ? 'WITHIN 0.03 s OF GHOST' :
        Math.abs(delta).toFixed(2)+' s '+(delta<0 ? 'FASTER' : 'SLOWER')+' THAN GHOST';
    }
    return {phase:'result', gateId:gate.id, choice, title, detail, text:(delta!=null ? name+' · ' : '')+title+' · '+detail,
      seconds:split.seconds, ghostSeconds:comparison?.seconds ?? null, delta};
  }
  return null;
}

const dark = '#061120', cyan = '#77ffeb', orange = '#ffb44a';
function polygon(c, pts) {
  c.beginPath();
  for (let i=0;i<pts.length;i+=2) {
    if (i) c.lineTo(pts[i],pts[i+1]);
    else c.moveTo(pts[i],pts[i+1]);
  }
  c.closePath();
}

// The silhouettes and values carry the distinction without hue. The glyph is
// shared by the course sign, controller legend and the two Three.js textures.
export function drawBadge(c, express, x, y, size) {
  c.save();
  c.translate(x,y);
  c.scale(size/100,size/100);
  c.lineJoin='round';
  c.shadowBlur=0;
  c.strokeStyle=dark;
  c.lineWidth=6;
  if (express) {
    polygon(c,[0,-46,46,0,0,46,-46,0]);
    c.fillStyle=orange;
    c.fill();
    c.stroke();
    polygon(c,[1,-29,-18,4,-3,4,-9,29,20,-7,5,-7,13,-29]);
    c.fillStyle=dark;
    c.fill();
  } else {
    c.beginPath();
    c.arc(0,0,43,0,Math.PI*2);
    c.fillStyle=dark;
    c.fill();
    c.stroke();
    c.beginPath();
    c.arc(0,0,39,0,Math.PI*2);
    c.lineWidth=7;
    c.strokeStyle=cyan;
    c.stroke();
    polygon(c,[0,-28,25,-1,9,-1,9,24,-9,24,-9,-1,-25,-1]);
    c.fillStyle=cyan;
    c.fill();
  }
  c.restore();
}

// x,y is the screen midpoint of the upper crossbar. Only six fork markers
// receive a symbol. Keep a little extra size at distance for low-res screens.
export function drawForkSign(c, g, x, y, scale) {
  if (!g.express && !g.safe) return;
  const size = Math.min(3.1*scale, Math.max(23, 1.98*scale));
  drawBadge(c,g.express,x,y-size*.4,size);
}

const W=320, H=52;
function tile(c,x,w) {
  c.beginPath();
  c.roundRect(x+1,1,w-2,H-2,10);
  c.fillStyle='#04101df5';
  c.fill();
  c.lineWidth=1.5;
  c.strokeStyle='#b3d9e9';
  c.stroke();
}

export function drawBoard(c, signal) {
  c.save();
  c.textAlign='left';
  c.textBaseline='middle';
  if (signal.phase==='offer') {
    for (const left of [true,false]) {
      const express = left === signal.expressLeft;
      const x=left ? 0 : 162;
      tile(c,x,158);
      drawBadge(c,express,x+25,26,42);
      c.fillStyle='#ffffff';
      c.font='bold 16px "Liberation Sans", Arial, sans-serif';
      c.fillText(express?'EXPRESS':'DIRECT',x+49,17,104);
      c.fillStyle=express?orange:cyan;
      c.font='bold 12px "Liberation Sans", Arial, sans-serif';
      c.fillText(express?(signal.holdLeft?'HOLD LEFT':'BOOST + CROSS'):'HOLD LANE',x+49,36,103);
    }
  } else {
    tile(c,0,W);
    const missed=signal.choice==='missed';
    const hasDelta=signal.delta!=null;
    if (hasDelta) {
      c.save();
      c.translate(28,26);
      const tie=Math.abs(signal.delta)<.03;
      if (signal.delta>0) c.rotate(Math.PI);
      c.strokeStyle=tie?'#ffffff':signal.delta<0?cyan:orange;
      c.lineWidth=5;
      for (const dy of [-6,6]) {
        c.beginPath();
        c.moveTo(-13,dy+(tie?0:5)); c.lineTo(0,dy-(tie?0:5)); c.lineTo(13,dy+(tie?0:5)); c.stroke();
      }
      c.restore();
    } else if (!missed) drawBadge(c,signal.choice==='express',28,26,44);
    const x=missed&&!hasDelta ? 16 : 56;
    c.font='bold 13px "Liberation Sans", Arial, sans-serif';
    c.fillStyle=missed?'#c1d5e5':signal.choice==='express'?orange:cyan;
    c.fillText(signal.title,x,16,W-x-10);
    c.font='bold 17px "Liberation Sans", Arial, sans-serif';
    c.fillStyle='#ffffff';
    c.fillText(signal.detail,x,35,W-x-10);
  }
  c.restore();
}

export function boardRect(w,h) {
  if (w<620 && h<670) return null;
  const width=Math.min(W, w>=620?w-376:w-16);
  return {x:Math.round((w-width)/2),y:w>=620?(h<=540?4:14):136,
          width,height:Math.round(H*width/W)};
}

export function createRouteSigns(THREE) {
  let plane;
  const materials = new Map();
  function add(group,g) {
    if (!g.express && !g.safe) return;
    if (!materials.has(g.express)) {
      const image=document.createElement('canvas');
      image.width=image.height=128;
      drawBadge(image.getContext('2d'),g.express,64,64,128);
      const map=new THREE.CanvasTexture(image);
      map.colorSpace=THREE.SRGBColorSpace;
      materials.set(g.express,new THREE.MeshBasicMaterial({
        map,transparent:true,depthWrite:false,toneMapped:false,
      }));
    }
    plane ??= new THREE.PlaneGeometry(2.04,2.04);
    const sign=new THREE.Mesh(plane,materials.get(g.express));
    sign.position.set(0,3.49,.31);
    group.add(sign);
  }

  return {add};
}

// Cumulative time at an actual gate. Timing uses the same sampled crossing
// on both runs, even for missed gates. The 54 m route board stays independent.
export function gateGap(rows, ghost, index) {
  const gate=GATES[index];
  if (!gate || !ghost || typeof ghost!=='object' || !Array.isArray(rows)) return null;
  if (!readable.has(ghost)) readable.set(ghost,validRecord(ghost));
  if (!readable.get(ghost)) return null;
  const rider=timeAt(rows,gate.d), best=timeAt(ghost.samples,gate.d);
  if (rider==null || best==null) return null;
  const hundredths=Math.round(Math.abs(rider-best)*100);
  const side=!hundredths?'Even':rider<best?'Ahead':'Behind';
  const sign=!hundredths?'':rider<best?'−':'+';
  const seconds=(hundredths/100).toFixed(2);
  return {number:index+1,side,seconds,value:sign+seconds+' s'};
}

function createGapReadout() {
  const box=document.getElementById('gate-gap');
  const summary=document.getElementById('gate-summary');
  const number=box.querySelector('.gap-gate'), time=box.querySelector('strong');
  const side=box.querySelector('.gap-side');
  let next=0;
  return (state,ghost)=>{
    if (state.phase!=='running' || !ghost) {
      if (next) {next=0;box.hidden=true;summary.textContent=''}
      return;
    }
    if (next>=GATES.length || state.samples.at(-1)?.[1]<GATES[next].d) return;
    const gap=gateGap(state.samples,ghost,next++);
    box.hidden=!gap;
    if (!gap) {summary.textContent='';return}
    number.textContent='At gate '+gap.number;
    time.textContent=gap.value;
    box.dataset.side=side.textContent=gap.side;
    const detail=gap.side==='Even'?'even with your ghost':
      gap.seconds+' seconds '+(gap.side==='Ahead'?'ahead of':'behind')+' your ghost';
    summary.textContent='At gate '+gap.number+', '+detail+'.';
  };
}

// The same single panel is attached to the guide in both renderers. An active
// run can switch from WebGL to compatibility mode without leaving a stale sign.
export function createRouteHud(guide) {
  const board=document.createElement('canvas');
  board.width=2*W;board.height=2*H;
  board.className='route-board';board.hidden=true;
  board.setAttribute('aria-hidden','true');
  const announcement=document.createElement('span');
  announcement.className='sr-only route-announcement';
  announcement.setAttribute('role','status');
  guide.append(board,announcement);
  const updateGap=createGapReadout();
  let lastText='';
  return function updateRouteHud(state,ghost,avoid){
    updateGap(state,ghost);
    const signal=routeSignal(state,ghost,avoid);
    const message=signal?.text||'';
    if (message===lastText) return;
    lastText=announcement.textContent=message;
    board.hidden=!signal;
    if (!signal) return;
    board.dataset.phase=signal.phase;
    board.dataset.gate=signal.gateId;
    const pen=board.getContext('2d');
    pen.setTransform(2,0,0,2,0,0);
    pen.clearRect(0,0,W,H);
    drawBoard(pen,signal);
  };
}
