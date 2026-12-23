// Night Shift. Distances are metres. Positive x, vx and bank (radians) point right.
// One world-space checkpoint per id, even where riders have two marked options.
export const LENGTH = 960, LANES = [-2.65, 0, 2.65], EDGE = 3.45;
export const HZ = 120, MAX_SPEED = 45;
export const SPLITS = [320, 640, LENGTH];
const STEP = 1 / HZ;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round = value => Math.round(value * 1000) / 1000;
export const CLEARANCE = .95;
// Same timing lines as the 54 m fork board. No new scoring or ghost fields.
export const BEND = Object.freeze({ cue:460, entry:476, gate:496, barrier:520, exit:530 });
const LATE = 3;
const laneNames = ['LEFT', 'CENTER', 'RIGHT'];

// Two single-lane transfers to learn steering. Then three mirrored decisions.
// Cyan follows the exit lane. An amber rider can cross early enough to clear
// the central barrier or hold position and transfer immediately afterwards.
export const GATES = [
  [52, 1], [122, 0], [190, 1], [256, 2, 0],
  [329, 0], [382, 1], [438, 2], [496, 0, 2],
  [565, 2], [620, 1], [676, 0], [731, 2, 0],
  [798, 0], [855, 2], [916, 1],
].map(([d, lane, safeLane], id) => ({ id, d, lane, express: safeLane != null, safeLane }));

// Draw these in both renderers. Only GATES counts toward progress.
export const GATE_MARKERS = GATES.concat(GATES.filter(g => g.express).map(g => ({
  id: g.id, d: g.d, lane: g.safeLane, express: false, safe: true,
})));
export const HAZARDS = [
  [90, 2], [160, 0], [224, 1], [280, 1],
  [355, 0], [409, 0], [520, 1], [592, 1],
  [649, 2], [755, 1], [884, 2],
].map(([d, lane]) => ({ d, lane }));
export const nextGate = s => GATES[s.gateIndex] ?? null;
export const nextHazard = s => HAZARDS[s.hazardIndex] ?? null;

export function newRun() {
  return {
    phase: 'ready', x: 0, vx: 0, bank: 0, d: 0, speed: 14, acceleration: 0,
    elapsed: 0, steps: 0, remainder: 0, pulseHeld: false,
    boostLeft: 0, boostSpeed: 0, expressLeft: 0, expressSpeed: 0,
    combo: 0, bestCombo: 0, perfect: 0, good: 0, apex: 0,
    missed: 0, collisions: 0, express: 0, safe: 0, choices: [],
    gateIndex: 0, hazardIndex: 0, feedback: '', feedbackLeft: 0,
    samples: [], splits: [],
    rider: { lean:0, brace:0, compression:0, pitch:0, impact:0, kick:0,
      leanRate:0, verticalSpeed:0, kickSpeed:0 },
    lastPass: null, bend: { start:null, pass:null, end:null, seconds:null },
  };
}

export function start(s) {
  if (s.phase === 'ready') {
    s.phase = 'running';
    s.samples.push([0, 0, 0]);
  }
  return s;
}

function show(s, text, seconds = .85) {
  s.feedback = text;
  s.feedbackLeft = seconds;
}

// One source of truth for timing, steering assistance and scoring. Amber and
// cyan windows at a split never overlap spatially. A centered rider is offered
// the cyan route until they commit to one side by steering.
export function gateCue(s) {
  const gate = nextGate(s);
  if (!gate) return null;
  const tutorial = gate.id < 3;
  const safe = gate.express && s.x * LANES[gate.lane] <= 0;
  const lane = safe ? gate.safeLane : gate.lane;
  const gap = gate.d - s.d;
  const lateral = Math.abs(s.x - LANES[lane]);
  const early = tutorial ? 22 : safe ? 18 : 14;
  const late = LATE;
  const aligned = lateral <= (tutorial ? 1.2 : 1.1);
  const ready = aligned && gap <= early && gap >= -late;
  const perfect = ready && Math.abs(gap) <= (tutorial ? 8 : 5.5)
                        && lateral <= (tutorial ? 1.05 : .8);
  const apex = perfect && Math.abs(gap) <= 2 && lateral <= .36;
  const h = nextHazard(s);
  const hazard = h && h.d < gate.d && h.d > s.d ? h : null;
  const hold = hazard && Math.abs(s.x - LANES[hazard.lane]) >= CLEARANCE &&
    (hazard.lane === lane || (LANES[lane] - LANES[hazard.lane]) * (s.x - LANES[hazard.lane]) < 0);
  const dodge = hazard && Math.abs(s.x - LANES[hazard.lane]) < CLEARANCE && hazard.d - s.d < 45;
  let hint, guideLane = lane, guideGap = gap;
  let label = gate.express ? (ready ? (safe ? 'DIRECT' : 'EXPRESS') : 'CHOOSE A LINE') : 'NEXT PULSE';
  if (ready) hint = apex ? 'APEX · PULSE NOW' : perfect ? 'PERFECT · PULSE NOW' : 'PULSE NOW';
  else if (hold) {
    guideLane = s.x < LANES[hazard.lane] ? 0 : 2;
    label = 'HOLD ' + laneNames[guideLane];
    guideGap = hazard.d - s.d;
    hint = 'THEN ' + laneNames[lane];
  } else if (dodge) {
    label = laneNames[hazard.lane] + ' BLOCKED';
    guideGap = hazard.d - s.d;
    if (hazard.d === BEND.barrier) {
      // Aim for the nearer open side after accounting for current drift.
      const coast = Math.min(.12, guideGap / s.speed);
      guideLane = s.x + s.vx*coast < 0 ? 0 : 2;
    } else if (lane === hazard.lane) guideLane = s.x < LANES[hazard.lane] ? 0 : 2;
    hint = gate.express && hazard.lane === 1 ? 'DODGE LEFT OR RIGHT' :
      'DODGE ' + (LANES[guideLane] < s.x ? 'LEFT' : 'RIGHT');
  } else if (gate.express) hint = gate.lane === 0 ? 'L EXPRESS · R DIRECT' : 'L DIRECT · R EXPRESS';
  else if (aligned) hint = 'WAIT FOR PULSE';
  else hint = 'STEER ' + (s.x < LANES[lane] ? 'RIGHT' : 'LEFT');
  return { gate, lane, guideLane, gap, guideGap, safe, hazard, early, late, aligned, ready, perfect, apex, label, hint };
}

export function pulse(s) {
  if (s.phase !== 'running') return false;
  const cue = gateCue(s);
  if (!cue) return false;
  const {gate, safe, gap, early, late, ready, perfect, apex} = cue;
  if (!ready) {
    // Don't erase successful feedback if the same button bounces.
    if (s.feedbackLeft < .45)
      show(s, gap > early || gap < -late ? 'WAIT FOR PULSE' : 'LINE UP WITH A GATE', .5);
    return false;
  }
  s.gateIndex++;
  s.combo++;
  s.bestCombo = Math.max(s.bestCombo, s.combo);
  if (perfect) s.perfect++;
  else s.good++;
  if (apex) s.apex++;

  if (gate.express) s.choices.push(safe ? 'direct' : 'express');
  if (gate.express && !safe) {
    s.express++;
    s.expressLeft = 3.1;
    s.expressSpeed = apex ? 45 : perfect ? 43 : 39;
    show(s, gate.d === BEND.gate ? 'EXPRESS · HOLD LEFT' : 'EXPRESS · HOLD THEN CROSS');
  } else {
    if (safe) s.safe++;
    s.boostSpeed = safe ? (apex ? 36 : perfect ? 35 : 32) :
      perfect ? 37 + Math.min(2, (s.combo - 1) * .5) + (apex ? 1.5 : 0) : 33;
    s.boostLeft = safe ? 1.35 : perfect ? 2.45 : 1.25;
    show(s, (apex ? 'PERFECT APEX' : perfect ? 'PERFECT' : 'GOOD') +
      (safe ? ' · DIRECT' : apex ? '' : ' PULSE'));
  }
  // An early tap on the exit cannot shorten the preceding express burn.
  s.boostLeft = Math.max(s.boostLeft, s.expressLeft);
  return true;
}

function advanceBike(s, steer, brake) {
  // Bank leads the contact patch. A short brake tap loads the front wheel,
  // tightening a change of direction at the expense of forward momentum.
  const pace = s.speed / MAX_SPEED;
  const maxBank = .27 + .23 * pace;
  const pressingEdge = s.x * steer > 0 && Math.abs(s.x) === EDGE;
  const targetBank = pressingEdge ? 0 : steer * maxBank;
  const leanRate = brake ? 22 : steer === 0 ? 17 : 15 - 3 * pace;
  s.bank += (targetBank - s.bank) * leanRate * STEP;
  const vxTarget = (s.bank / maxBank) * (5.35 + pace * 2.3);
  const traction = brake ? 19 : steer === 0 ? 13 : 13 - pace * 3;
  s.vx += (vxTarget - s.vx) * traction * STEP;
  s.x = clamp(s.x + s.vx * STEP, -EDGE, EDGE);
  if (Math.abs(s.x) === EDGE && s.x * s.vx > 0) s.vx = 0;

  // A pulse changes the available drive, never velocity directly. Turning
  // hard scrubs speed. Lifting a brake or losing turbo leaves a short coast.
  const drive = s.expressLeft > 0 ? s.expressSpeed : s.boostLeft > 0 ? s.boostSpeed : 25;
  const target = brake ? 8 : drive - s.vx * s.vx * .056 - (pressingEdge ? 4 : 0);
  const force = clamp((target - s.speed) * (brake ? 4 : 2.1),
                      brake ? -28 : -12, s.boostLeft > 0 ? 20 : 13);
  s.acceleration += (force - s.acceleration) * (brake ? 22 : 14) * STEP;
  s.speed = clamp(s.speed + s.acceleration * STEP, 7, MAX_SPEED);
}

// A second sprung mass. Positive lean and kick point right. Compression is
// downward travel of the hip in metres. Inputs and real contact impulses drive
// the load, never the display frame or a canned d-to-pose animation. This
// state is one-way so it cannot inject extra steering, speed or score.
function loadRider(s, brake) {
  const r = s.rider;
  const h = nextHazard(s);
  const entry = h?.d === BEND.barrier && s.d < h.d
    ? clamp(1 - (h.d-s.d) / (s.speed * .92), 0, 1) : 0;
  const braking = clamp(-s.acceleration / 28, 0, 1);
  const force = Math.abs(s.bank) * (1 + s.speed / MAX_SPEED);
  // Lower before the transfer, stay braced through a loaded turn, unwind on release.
  const load = clamp(Math.max(force, .86*entry, brake ? .5 : 0) + .45*braking, 0, 1);
  r.brace += (load-r.brace) * (load > r.brace ? 19 : 8) * STEP;
  r.impact = Math.max(0, r.impact - 2.8*STEP);
  const upright = s.bank * (.64 - .23*r.brace);
  r.leanRate += ((upright-r.lean)*252 - r.leanRate*23) * STEP;
  r.lean += r.leanRate * STEP;
  r.verticalSpeed += ((.066*r.brace-r.compression)*490 - 23*r.verticalSpeed) * STEP;
  r.compression = clamp(r.compression+r.verticalSpeed*STEP, -.035, .155);
  r.kickSpeed -= (375*r.kick + 21*r.kickSpeed) * STEP;
  r.kick += r.kickSpeed * STEP;
  const pitch = .08*r.brace + .10*braking + .24*r.impact;
  r.pitch += (pitch-r.pitch) * 19*STEP;
}

function checkBarrier(s, oldD, oldX, distance) {
  let h;
  while ((h = nextHazard(s)) && h.d <= s.d) {
    s.hazardIndex++;
    if (oldD >= h.d) continue;
    // Use the same swept crossing for the hit, its visible response and clearance.
    const f = (h.d-oldD) / distance;
    const x = oldX + (s.x-oldX)*f;
    const side = Math.sign(x - LANES[h.lane]);
    const offset = Math.abs(x - LANES[h.lane]);
    const kind = offset >= CLEARANCE ? 'clear' : offset > .72 ? 'graze' : 'hit';
    const before = s.speed;
    if (kind !== 'clear') {
      s.collisions++;
      s.combo = s.boostLeft = s.expressLeft = s.acceleration = 0;
      s.speed = Math.max(7, s.speed * (kind === 'graze' ? .7 : .47));
      // An actual impulse, scaled by lost speed. Full contact pitches harder,
      // glancing contact produces a larger lateral deflection. Tires stay planted.
      const r = s.rider;
      r.impact = clamp((before-s.speed) / 22, .18, 1);
      r.verticalSpeed += 4.05*r.impact;
      r.kickSpeed += side * (kind === 'graze' ? 4.9 : 1.9) * r.impact;
      show(s, kind === 'graze' ? 'BUMP · CLIPPED EDGE' : 'BUMP · RECOVER', .75);
    }
    const pass = s.lastPass = Object.freeze({
      d:h.d, t:(s.steps-1+f)*STEP, x, lane:h.lane, side,
      clearance:offset-CLEARANCE, kind, before, after:s.speed, lost:before-s.speed,
    });
    if (h.d === BEND.barrier) {
      s.bend.pass = pass;
      const margin = pass.clearance < .01 ? '<1 CM' : pass.clearance.toFixed(2)+' M';
      const loss = Math.round(pass.lost*3.6);
      show(s, kind === 'clear' ? 'CLEAR · '+margin :
        'BUMP · '+(kind === 'graze' ? 'GRAZE' : 'HIT')+' −'+loss+' KM/H', .9);
    }
  }
}

function timeBend(s, oldD, distance) {
  // The two forks share one gate id. Warn before choosing either side, not
  // only after the pulse when a full-speed rider has about half a second left.
  if (oldD < BEND.cue && s.d >= BEND.cue)
    show(s, 'AFTER GATE · STAY WIDE', 1.1);
  if (oldD < BEND.entry && s.d >= BEND.entry)
    s.bend.start = (s.steps+(BEND.entry-oldD)/distance)*STEP;
  if (oldD < BEND.exit && s.d >= BEND.exit && s.bend.start !== null) {
    s.bend.end = (s.steps+(BEND.exit-oldD)/distance)*STEP;
    s.bend.seconds = s.bend.end-s.bend.start;
  }
}

function step(s, steer, brake) {
  const oldX = s.x, oldD = s.d, oldSpeed = s.speed;
  advanceBike(s, steer, brake);
  const distance = (s.speed + oldSpeed) * STEP * .5;
  s.d = Math.min(LENGTH, oldD + distance);
  timeBend(s, oldD, distance);
  // Interpolate at the timing line, including the fractional final step.
  while (s.splits.length < SPLITS.length && s.d >= SPLITS[s.splits.length]) {
    const fraction = (SPLITS[s.splits.length] - oldD) / distance;
    s.splits.push((s.steps + Math.max(0, fraction)) * STEP);
  }
  s.steps++;
  s.elapsed = s.d === LENGTH ? s.splits[s.splits.length - 1] : s.steps * STEP;
  s.feedbackLeft = Math.max(0, s.feedbackLeft - STEP);
  s.expressLeft = Math.max(0, s.expressLeft - STEP);
  s.boostLeft = Math.max(0, s.boostLeft - STEP);
  let g;
  while ((g = nextGate(s)) && s.d > g.d + LATE) {
    if (g.express) s.choices.push('missed');
    s.gateIndex++;
    s.missed++;
    s.combo = 0;
    show(s, 'MISSED · KEEP RIDING', .65);
  }
  checkBarrier(s, oldD, oldX, distance);
  loadRider(s, brake);
  if (s.d === LENGTH) {
    s.phase = 'finished';
    s.x = oldX + (s.x - oldX) * ((LENGTH - oldD) / distance);
    s.samples.push([s.elapsed, LENGTH, round(s.x)]);
  } else if (s.steps % (HZ / 10) === 0) {
    s.samples.push([s.steps / HZ, round(s.d), round(s.x)]);
  }
}

// Fixed simulation time, independent of render refresh. The host already caps
// background/UI gaps to 120 ms. Process a key edge before the first substep.
export function tick(s, dt, input = {}) {
  if (s.phase !== 'running' || !Number.isFinite(dt) || dt <= 0) return s;
  if (input.pulse && !s.pulseHeld) pulse(s);
  s.pulseHeld = !!input.pulse;
  const steer = Number.isFinite(input.steer) ? clamp(input.steer, -1, 1) : 0;
  s.remainder += Math.min(dt, .12) * HZ;
  const count = Math.floor(s.remainder + 1e-9);
  s.remainder = Math.max(0, s.remainder - count);
  for (let i = 0; i < count && s.phase === 'running'; i++) step(s, steer, !!input.brake);
  return s;
}

// Preserve the original [time, distance, x] rows. v1 rounded to centiseconds,
// omitted t=0 and could emit a duplicate final time. Validate once on loading.
function validRow(row) {
  return Array.isArray(row) && row.length === 3 &&
    Number.isFinite(row[0]) && Number.isFinite(row[1]) && Number.isFinite(row[2]) &&
    row[0] >= 0 && row[1] >= 0 && row[1] <= LENGTH && Math.abs(row[2]) <= EDGE + .01;
}

export function validRecord(record) {
  const rows = record?.samples;
  if (!Number.isFinite(record?.time) || record.time <= 0 || record.time >= 400 ||
      !Array.isArray(rows) || rows.length < 2 || rows.length > 5000) return false;
  let t = -1, d = -1;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!validRow(row) || row[0] < t || row[1] < d) return false;
    if (i === 0 && (row[0] > .05 || row[1] > 1 || Math.abs(row[2]) > .2)) return false;
    if (row[0] === t && (i !== rows.length - 1 || row[1] !== LENGTH)) return false;
    t = row[0];
    d = row[1];
  }
  return d === LENGTH && Math.abs(t - record.time) <= .005001;
}

export function ghostAt(record, t) {
  const a = record?.samples;
  if (!Number.isFinite(t) || !Number.isFinite(record?.time) || t < 0 ||
      t > record.time || record.time <= 0 || !Array.isArray(a) || a.length < 2 ||
      a.length > 5000 || !validRow(a[a.length - 1]) || a[a.length - 1][1] !== LENGTH) return null;
  if (t === record.time) return { d: LENGTH, x: a[a.length - 1][2] };
  let lo = 0, hi = a.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (!validRow(a[mid])) return null;
    if (a[mid][0] <= t) lo = mid;
    else hi = mid;
  }
  const p = a[lo], q = a[hi];
  if (!validRow(p) || !validRow(q) || p[0] > q[0] || p[1] > q[1]) return null;
  const f = q[0] === p[0] ? 1 : clamp((t - p[0]) / (q[0] - p[0]), 0, 1);
  return { d: p[1] + (q[1] - p[1]) * f, x: p[2] + (q[2] - p[2]) * f };
}

export function formatTime(t) {
  if (!Number.isFinite(t) || t < 0) return '--:--.--';
  const cs = Math.round(t * 100);
  return Math.floor(cs / 6000) + ':' + ((cs % 6000) / 100).toFixed(2).padStart(5, '0');
}
