// Legal digital controls only. Steering decisions at 10 Hz, independent of pulse checks.
// This is a deterministic model benchmark, not a human trial or a browser FPS test.
import { start, newRun, tick, LANES, nextGate, nextHazard, HZ, validRecord, HAZARDS }
  from './dist/race-core.mjs';

export const routes = ['DDD','DDE','DED','DEE','EDD','EDE','EED','EEE'];
const trim = value => +value.toFixed(6);
export function trial({hz = 60, route = 'EEE', pulseAt = 1.5, anticipate = true,
                       steerInterval = .1, lineOnly = false} = {}) {
  if (!routes.includes(route)) throw Error('A route has three D/E choices');
  const s = start(newRun()), tape = [], pulses = [];
  let steer = 0, aimedAt = -1, adjustAt = 0, fork = 0;
  let previous = 0, topSpeed = 0, maxBank = 0;
  for (let frame = 0; frame < hz * 145 && s.phase === 'running'; frame++) {
    const g = nextGate(s), h = nextHazard(s);
    const safe = g?.express && route[fork] === 'D';
    const target = g ? LANES[safe ? g.safeLane : g.lane] : 0;
    let aim = target;
    if (anticipate && h && (!g || h.d < g.d)) {
      const obstruction = LANES[h.lane];
      const side = s.x - obstruction;
      if (target === obstruction) {
        aim = obstruction + Math.sign(side || 1) * 2.65;
      } else if (side * (target - obstruction) < 0 && Math.abs(side) >= .95) {
        aim = Math.sign(s.x) * 2.65;
      }
    }
    if (s.elapsed + 1e-8 >= adjustAt) {
      // Anticipate the roll-out after releasing a steering button.
      const error = aim - s.x - .122 * s.vx;
      steer = Math.abs(error) < .32 ? 0 : Math.sign(error);
      adjustAt = s.elapsed + steerInterval;
    }
    const pulse = !!(!lineOnly && g && aimedAt !== g.id && g.d - s.d <= pulseAt &&
                     Math.abs(s.x - target) < 1.02);
    if (pulse) {
      aimedAt = g.id;
      pulses.push([g.id, trim(g.d - s.d), trim(s.x)]);
    }
    if (steer !== previous || pulse) tape.push([s.steps, steer, Number(pulse)]);
    previous = steer;
    tick(s, 1 / hz, {steer, pulse});
    fork = s.choices.length;
    topSpeed = Math.max(topSpeed,s.speed);
    maxBank = Math.max(maxBank,Math.abs(s.bank));
  }
  const record = { time:s.elapsed, samples:s.samples };
  const summary = {
    hz, route, pulseAt, anticipate, lineOnly, steerInterval, time:trim(s.elapsed),
    splits:s.splits.map(trim), peakMps:trim(topSpeed), bankDegrees:trim(maxBank*180/Math.PI),
    perfect:s.perfect, good:s.good, apex:s.apex, missed:s.missed, collisions:s.collisions,
    bestCombo:s.bestCombo, choices:s.choices, express:s.express, safe:s.safe,
    inputs:tape.length, valid:validRecord(record), sampleCount:s.samples.length,
    bytes:JSON.stringify(record).length,
  };
  return { s, tape, pulses, summary, record };
}

// Compact tapes store the simulation step, the held steering direction and a
// pulse edge. Slice at every input so independent render cadences get identical
// commands at identical instants. No simulation state or samples are injected.
export function replay(tape, frameSizes = [2]) {
  const s = start(newRun());
  let cursor = 0, steer = 0, frame = 0;
  while (s.phase === 'running' && s.steps < 145 * HZ) {
    let count = frameSizes[frame++ % frameSizes.length];
    while (count > 0 && s.phase === 'running') {
      let pulse = false;
      if (tape[cursor]?.[0] === s.steps) {
        [, steer, pulse] = tape[cursor++];
      }
      const n = Math.min(count, 12, (tape[cursor]?.[0] ?? Infinity) - s.steps);
      if (n <= 0) throw Error('Unordered tape');
      tick(s, n / HZ, {steer,pulse});
      count -= n;
    }
  }
  return s;
}

// A late dodge, measured at the first center barrier. Both start on
// the same grid with no input until the final six metres before the hazard.
export function dodge(brake) {
  const s = start(newRun());
  const h = HAZARDS.find(h => h.lane === 1);
  while (s.d < h.d - 6) tick(s, 1/HZ);
  const from = s.d;
  while (s.d < h.d) tick(s, 1/HZ, { steer:1, brake });
  return { brake, from:trim(from), barrier:h.d, d:trim(s.d), x:trim(s.x),
           speed:trim(s.speed), collisions:s.collisions };
}
