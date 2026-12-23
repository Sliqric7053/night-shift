// Pure, conditional readout for a road marker. Never feed a projection to
// the score, ghost, contact effects or controller. Call after a real tick.
import { GATES, HZ, MAX_SPEED, LANES, CLEARANCE, nextHazard, tick } from './race-core.mjs';

// First five 120 Hz sweeps: 31 ticks for the hardest last steering rescue.
// Add one second to see the line and one 30 Hz display interval, round up.
export const PREVIEW_STEPS = Math.ceil((HZ + 31 + HZ/30) / 4) * 4;
const late = 3; // existing gate's trailing pulse window in metres
const brakeLead = 2*31/HZ; // allow one reaction window and one steering window

// The real integrator, including bank, traction, turbo decay and the swept
// test. No speculative pulse edge. Private arrays never copy the race history.
function probe(s, steer, brake) {
  const a = {...s, samples:[], choices:[], splits:[], rider:{...s.rider},
    bend:{...s.bend}, lastPass:null, remainder:0};
  const held = {steer,brake};
  for (let n=0; n<PREVIEW_STEPS && !a.lastPass; n+=12)
    tick(a, Math.min(12,PREVIEW_STEPS-n)/HZ, held);
  return a.lastPass;
}

// side is relative to the barrier, not necessarily the next pulse. Don't
// point across its face to line up a gate on the far side of a transfer.
function openSide(s,h,p) {
  if(h.lane!==1) return h.lane===0 ? 1 : -1;
  return Math.sign(s.x) || Math.sign(s.vx) || p.side || 1;
}

export function projectedCue(s, input={}) {
  if(s?.phase!=='running') return null;
  const h=nextHazard(s);
  if(!h || h.d<=s.d || h.d-s.d>MAX_SPEED*PREVIEW_STEPS/HZ) return null;
  const steer=Number.isFinite(input.steer)?Math.max(-1,Math.min(1,input.steer)):0;
  const brake=!!input.brake;
  const p=probe(s,steer,brake);
  if(!p || p.d!==h.d) return null;
  const side=openSide(s,h,p);
  const exitIndex=GATES.findIndex(g=>g.d>h.d);
  const entry=GATES[exitIndex-1], exit=GATES[exitIndex];
  // Within a frame of the trailing pulse window a normal transition is
  // still expected. Mark the obstacle, don't flash a second urgent direction.
  const after=entry ? entry.d+late+s.speed/30 : 0;
  const crossed=s.d>after;
  const result=(phase,action,dir,after=null,ifTurn=null)=>({
    d:h.d, lane:h.lane, phase, action, side:dir, after, ifTurn,
    eta:p.t-s.elapsed, x:p.x, clearance:p.clearance,
  });

  // If hitting the current pulse puts the rider in the blocked lane,
  // show the downstream escape *after* the gate. An uncommitted center
  // approach can use either side. This is lane geometry, not an alarm.
  if(!crossed && entry?.lane===h.lane && (s.d<entry.d || p.kind!=='clear'))
    return result('plan','after',h.lane===1 ? 0 : side,entry.d+late);

  if(p.kind==='clear'){
    // During a transfer into an upcoming pair neither side is settled.
    // Mark only the center block beyond it. Don't steer against the rider.
    if(h.lane===1 && entry?.express && s.d<entry.d &&
       (Math.abs(s.x)<CLEARANCE || p.side!==side))
      return result('plan','mark',0);
    // A quiet hold on the chosen side only when the exit gate is across
    // a center block. A legal early transfer that will clear gets no alarm.
    if(h.lane!==1 || !entry?.express || !exit ||
       p.side!==side ||
       LANES[exit.lane]*side>=0 || steer*side<0) return null;
    // Only darken the transfer line when steering across *now* would
    // intersect the block. This is a conditional preview, not a collision.
    const turn=probe(s,-side,false);
    const ifTurn=turn && turn.kind!=='clear' ?
      {x:turn.x, eta:turn.t-s.elapsed, clearance:turn.clearance} : null;
    return result('hold','hold',side,h.d,ifTurn);
  }

  // A different lane is still needed for the nearer pulse. Keep its
  // opening readable. The preview marks the blocked strip only.
  if(!crossed && !entry?.express)
    return s.gateIndex>entry.id ? result('plan','mark',0) : null;

  // Verify each suggested countersteer against the same physics. Full brake
  // helps an early fork transfer. Reserve the brake cue for this case or when
  // steering alone cannot make the margin.
  const clear=q=>q?.kind==='clear' && q.side===side;
  const closing=entry?.express && h.lane===1 && p.t-s.elapsed<=brakeLead && (steer*side<0 || s.vx*side<-.1);
  if(closing && clear(probe(s,side,true))) return result('risk','brake',side);
  if(clear(probe(s,side,false))) return result('risk','steer',side);
  if(!closing && clear(probe(s,side,true))) return result('risk','brake',side);
  // Only these two maneuvers were tested. Don't promise a late recovery.
  return result('risk','none',0);
}
