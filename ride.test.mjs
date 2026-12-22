import test from 'node:test';
import assert from 'node:assert/strict';
import { newRun, start, tick, nextGate, gateCue, pulse, validRecord, ghostAt,
         EDGE, LENGTH, GATES, GATE_MARKERS, HAZARDS, LANES, HZ, MAX_SPEED, SPLITS,
         formatTime } from './dist/race-core.mjs';
import { trial, replay, dodge, routes } from './trials.mjs';

const advance = (s, n, input) => {
  for (let i=0;i<n;i++) tick(s,1/HZ,input);
  return s;
};
const sim = (id,gap,lane,offset=0) => {
  const s = start(newRun());
  s.gateIndex = id;
  s.d = GATES[id].d-gap;
  s.x = LANES[lane]+offset;
  s.hazardIndex = HAZARDS.findIndex(h=>h.d>s.d);
  if (s.hazardIndex<0) s.hazardIndex=HAZARDS.length;
  return s;
};

test('course budgets and all three paired gates share one id and a safe exit', () => {
  assert.equal(GATES.length,15);
  assert.equal(GATE_MARKERS.length,18);
  assert.equal(HAZARDS.length,11);
  assert.equal(LENGTH,960);
  for (const [i,g] of GATES.entries()) {
    assert.equal(g.id,i);
    assert.ok(!i || g.d>GATES[i-1].d+50);
    const markers=GATE_MARKERS.filter(m=>m.id===g.id);
    assert.equal(markers.length,g.express?2:1);
    assert.ok(markers.every(m=>m.d===g.d));
    if (g.express) {
      assert.equal(markers[1].lane,GATES[i+1].lane);
      assert.equal(markers[1].safe,true);
      assert.equal(Math.abs(g.lane-markers[1].lane),2);
      const barrier=HAZARDS.find(h=>h.d>g.d);
      assert.equal(barrier.lane,1);
      assert.equal(barrier.d-g.d,24);
      assert.ok(GATES[i+1].d-barrier.d>=43);
    }
    assert.ok(HAZARDS.every(h=>Math.abs(g.d-h.d)>=24));
  }
  // Existing game.mjs visibility bounds, independent of GPU frustum culling.
  let extra=0, visible=0;
  for(let d=0;d<=LENGTH;d+=.5) {
    const markers=GATE_MARKERS.filter(m=>m.d-d>-10&&m.d-d<185);
    extra=Math.max(extra,markers.filter(m=>m.safe).length);
    visible=Math.max(visible,markers.length);
  }
  assert.equal(extra,1);
  assert.ok(visible<=5);
});

test('first three gates have more timing and alignment margin, later timing and position both matter', () => {
  for(const g of GATES.slice(0,3)) {
    const s=sim(g.id,22,g.lane,1.14);
    assert.ok(gateCue(s).ready&&pulse(s));
    assert.equal(s.good,1);
  }
  const s=sim(5,15,1);
  assert.equal(pulse(s),false);
  assert.equal(gateCue(sim(5,1,1,.95)).perfect,false);
  assert.equal(gateCue(sim(5,1,1,.5)).perfect,true);
  assert.equal(gateCue(sim(5,1,1,.5)).apex,false);
  assert.equal(gateCue(sim(5,1,1,.3)).apex,true);
  assert.equal(gateCue(sim(5,3,1,.1)).apex,false);
  assert.equal(gateCue(sim(5,-3.01,1)).ready,false);
});

test('every scoring zone agrees with guide, holds the chosen line, and counts exactly once',()=>{
  for (const g of GATES) for(const lane of [0,1,2]) {
    for(const gap of [-4,-3,0,2,5.5,8,14,18,22,23]) {
      const s=sim(g.id,gap,lane), cue=gateCue(s);
      assert.equal(pulse(s),cue.ready);
      assert.equal(s.perfect,Number(cue.perfect));
      assert.equal(s.apex,Number(cue.apex));
      assert.equal(s.gateIndex,g.id+Number(cue.ready));
      assert.equal(pulse(s),false);
      if(cue.ready&&g.express) {
        assert.equal(s.safe,Number(lane===g.safeLane));
        assert.equal(s.express,Number(lane===g.lane));
        assert.equal(s.choices.length,1);
        assert.equal(gateCue(s).guideLane,lane);
        if(lane===g.lane) {
          const exit=gateCue(s);
          assert.match(exit.label,/^HOLD/);
          assert.equal(exit.guideGap,24+gap);
          assert.equal(exit.hint,g.safeLane===0?'THEN LEFT':'THEN RIGHT');
        }
      }
    }
  }
});

test('fork directions stay legible without color and barrier distance replaces gate distance',()=>{
  for (const id of [3,7,11]) {
    const s=sim(id,24,1);
    const cue=gateCue(s);
    assert.equal(cue.label,'CHOOSE A LINE');
    assert.equal(cue.hint,id===7?'L EXPRESS · R DIRECT':'L DIRECT · R EXPRESS');
  }
  const cue=gateCue(sim(9,43,1));
  assert.equal(cue.label,'CENTER BLOCKED');
  assert.equal(cue.guideGap,15);
  assert.equal(cue.gap,43);
});

test('bank leads lateral motion, coasts on release, and reversing changes direction progressively',()=>{
  const s=advance(start(newRun()),240);
  advance(s,1,{steer:1});
  assert.ok(s.bank>.02&&s.x<.002);
  advance(s,47,{steer:1});
  assert.ok(s.bank>.3&&s.bank<.5&&s.vx>5);
  const x=s.x;
  advance(s,12);
  assert.ok(s.x>x+.3&&s.bank<.1&&s.vx>2);
  advance(s,60);
  assert.ok(s.x>2.3&&s.x<2.8&&Math.abs(s.vx)<.02);
  advance(s,40,{steer:-1});
  assert.ok(s.bank<-.25&&s.vx<-5);
  const before=s.vx;
  advance(s,1,{steer:1});
  assert.ok(s.vx<0&&s.vx>before);
});

test('braking changes traction enough to rescue a late dodge, with no speed teleport',()=>{
  const coast=dodge(false), brake=dodge(true);
  assert.equal(coast.from,brake.from);
  assert.equal(coast.collisions,1);
  assert.equal(brake.collisions,0);
  assert.ok(brake.x>coast.x+.4);
  const s=sim(0,0,1);
  const speed=s.speed;
  pulse(s);
  assert.equal(s.speed,speed);
  advance(s,1);
  assert.ok(s.speed>speed&&s.speed<speed+.05);
  advance(s,120);
  const boosted=s.speed;
  advance(s,24,{brake:true});
  assert.ok(s.speed<boosted-3&&s.speed>boosted-7);
});

test('swept collisions use the barrier crossing, including a near miss and a glancing blow',()=>{
  const h=HAZARDS[0];
  for (const sign of [-1,1]) {
    const s=start(newRun());
    s.x=LANES[h.lane]-.95-sign*.006;
    s.d=h.d-.003;
    s.vx=sign*5;
    s.speed=30;
    s.bank=sign*.33;
    tick(s,1/HZ,{steer:sign});
    assert.equal(s.collisions,sign<0?1:0);
    assert.equal(s.x>LANES[h.lane]-.95,sign>0);
    const hits=s.collisions;
    advance(s,10);
    assert.equal(s.collisions,hits);
  }
});

test('no motion on bad clocks or pause, and one held pulse cannot farm gates',()=>{
  const s=start(newRun());
  for(const dt of [-1,0,NaN,Infinity,'0.02'])tick(s,dt,{steer:1,pulse:true});
  assert.equal(s.elapsed,0);
  tick(s,.5,{steer:Infinity});
  assert.equal(s.steps,14);
  assert.equal(s.x,0);
  advance(s,450,{pulse:true});
  assert.equal(s.perfect+s.good,0);
  const done=trial().s;
  const snapshot=structuredClone(done);
  start(done);
  tick(done,.05,{pulse:true,steer:1});
  assert.deepEqual(done,snapshot);
});

test('all eight direct/express combinations are reachable with discrete controls and no collisions',()=>{
  for (const route of routes) for(const hz of [30,60,120]) {
    const {s,summary}=trial({route,hz});
    assert.equal(s.phase,'finished');
    assert.equal(s.d,LENGTH);
    assert.deepEqual(s.choices,[...route].map(c=>c==='D'?'direct':'express'));
    assert.equal(s.bestCombo,15);
    assert.equal(s.collisions,0);
    assert.equal(s.missed,0);
    assert.ok(s.apex>=12);
    assert.equal(s.splits.length,SPLITS.length);
    assert.ok(s.splits[0]>0&&s.splits[0]<s.splits[1]&&s.splits[1]<s.splits[2]);
    assert.equal(s.splits[2],s.elapsed);
    assert.ok(summary.valid);
    assert.ok(summary.peakMps<=MAX_SPEED&&summary.bankDegrees<29);
  }
});

test('direct beats rushing the crossover, timing and steering precision reward mastery',()=>{
  const careful=trial(), direct=trial({route:'DDD'}), rushed=trial({anticipate:false});
  assert.ok(careful.s.elapsed+1<direct.s.elapsed);
  assert.ok(direct.s.elapsed+1<rushed.s.elapsed);
  assert.ok(rushed.s.collisions>=3);
  assert.ok(direct.summary.inputs<careful.summary.inputs);
  const perfect=trial({pulseAt:4.2}), early=trial({pulseAt:12});
  assert.equal(perfect.s.perfect,15);
  assert.equal(early.s.good,15);
  assert.ok(careful.s.elapsed+.5<perfect.s.elapsed);
  assert.ok(perfect.s.elapsed+2<early.s.elapsed);
});

test('same discrete tape reproduces elapsed time, splits, and all samples across render chunk sizes',()=>{
  for(const route of ['EEE','DDD','EDE']) {
    const {s,tape}=trial({route});
    for(const frameSizes of [[1],[2],[4],[3,7,1,6,9,2,4,11]]) {
      const other=replay(tape,frameSizes);
      assert.equal(other.elapsed,s.elapsed);
      assert.deepEqual(other.splits,s.splits);
      assert.deepEqual(other.samples,s.samples);
      assert.deepEqual(other.choices,s.choices);
      assert.equal(other.collisions,0);
    }
  }
  for(const hz of [30,60,90,120,144]) {
    const s=start(newRun());
    while(s.phase==='running')tick(s,1/hz);
    assert.equal(+s.elapsed.toFixed(3),40.379);
    assert.equal(s.collisions,5);
    assert.ok(validRecord({time:s.elapsed,samples:s.samples}));
  }
});

test('0.1s local samples bracket exact start, line crossing, and reproducible interpolation',()=>{
  const {s,record}=trial();
  assert.deepEqual(s.samples[0],[0,0,0]);
  assert.deepEqual(ghostAt(record,0),{d:0,x:0});
  assert.equal(ghostAt(record,record.time).d,LENGTH);
  assert.equal(ghostAt(record,record.time+.00001),null);
  for(let i=1;i<s.samples.length-1;i++){
    const [t,d,x]=s.samples[i];
    assert.equal(t,i/10);
    assert.deepEqual(ghostAt(record,t),{d,x});
    assert.ok(Math.abs(x)<=EDGE);
  }
  assert.equal(s.samples.at(-1)[0],s.elapsed);
  assert.equal(s.samples.at(-1)[1],LENGTH);
  assert.equal(formatTime(59.999),'1:00.00');
  assert.equal(formatTime(119.999),'2:00.00');
  assert.equal(formatTime(NaN),'--:--.--');
});

test('accept v1 rounding, nonzero start and duplicate endpoint, reject malformed or partial saves',()=>{
  const legacy={time:39.967,samples:[[.02,.24,0],[22,488,-1.7],[39.97,960,.13],[39.97,960,.13]]};
  assert.ok(validRecord(legacy));
  assert.deepEqual(ghostAt(legacy,legacy.time),{d:960,x:.13});
  const base={time:30,samples:[[0,0,0],[15,460,-1.12],[30,960,2.4]]};
  for (const invalid of [null,{},[],{...base,time:NaN},{...base,time:'30'},{...base,time:29.9},
    {...base,samples:new Array(5001)}, ...[
      [0,-5,0],[NaN,80,0],[-.1,200,0],[0,200,0],[15,961,0],
      [15,600,4],[15,600,NaN],[15,600,-Infinity],[15,600,'2'],[15,,0],
      [15,500],[15,500,0,1],null,undefined
    ].map(row=>({...base,samples:[base.samples[0],row,base.samples[2]]})),
    {...base,samples:[[0,0,0],[10,10,1],[9,20,2],[30,960,0]]},
    {...base,samples:[[0,0,0],[30,959,0]]},
    {...base,samples:[[0,0,0],[30,960,0],[30,900,0]]}
  ]) assert.equal(validRecord(invalid),false);
  assert.equal(ghostAt(null,0),null);
  assert.equal(ghostAt(base,NaN),null);
  assert.equal(ghostAt({time:30,samples:[[0,0,0],null]},30),null);
});

test('seeded mixed inputs, edge pressure and long braking stay bounded and fit local storage budget',()=>{
  let seed=1209;
  for(let mode=0;mode<6;mode++) {
    const s=start(newRun());
    for (let i=0;s.phase==='running'&&i<20000;i++) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const steer=mode===0?0:mode===1?10:mode===2?-20:seed%3-1;
      tick(s,(1+seed%10)/120,{steer,brake:mode===0||seed%7===1,pulse:seed%5===1});
      assert.ok(Math.abs(s.x)<=EDGE&&Math.abs(s.bank)<=.5);
      assert.ok(s.speed>=7&&s.speed<=MAX_SPEED);
    }
    const record={time:s.elapsed,samples:s.samples};
    assert.equal(s.phase,'finished');
    assert.equal(s.missed+s.perfect+s.good,GATES.length);
    assert.ok(validRecord(record));
    assert.ok(record.samples.length<=1400&&JSON.stringify(record).length<32768);
  }
});
