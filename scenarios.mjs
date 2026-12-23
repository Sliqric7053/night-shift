// 120 Hz button edges only. A row applies before its named step.
// The six bend fixtures contain synthetic input edges only.
import {readFileSync} from 'node:fs';
import {trial} from './trials.mjs';
import * as core from './dist/race-core.mjs';
const {HZ}=core;
const standard=trial().tape.map(([i,s,p])=>[i,s,p,0]);
const ref=n=>JSON.parse(readFileSync(new URL('./tests/fixtures/bend/'+n+'-inputs.json',import.meta.url))).tape;
export const bend=Object.fromEntries(['clean','close','graze','hit','unbraked','recovery'].map(n=>[n,ref(n)]));
bend.direct=trial({route:'DDD'}).tape.map(([i,s,p])=>[i,s,p,0]);
const prefix=end=>standard.filter(([i])=>i<end);
// Ride the same clean line up to each deliberate mistake. Cover the first
// five obstacles, including a wrong cut, missed transfers and a missed fork.
export const first=[
  {d:90,side:-1,tape:[...prefix(276),[276,1,0,0],[324,0,0,0]]},
  {d:160,side:1,tape:prefix(528)},
  {d:224,side:1,tape:prefix(732)},
  {d:280,side:1,tape:[...prefix(840),[840,-1,0,0],[884,0,0,0]]},
  {d:355,side:1,tape:prefix(1140)},
];

export function ride(tape,{to=960,onFrame=()=>{},api=core}={}){
 const s=api.start(api.newRun());
 let j=0,steer=0,brake=0;
 while(s.phase==='running'&&s.d<to&&s.steps<18000){
   let pulse=0;
   if(tape[j]?.[0]===s.steps) [,steer,pulse,brake=0]=tape[j++];
   api.tick(s,1/HZ,{steer,brake,pulse});
   onFrame(s,{steer,brake:!!brake,pulse:!!pulse});
 }
 return s;
}

// Replay the contact tape up to each possible intervention, then replace all
// future commands by one signed steering input held to the timing plane.
export function sweep({tape,d,side},from=0){
 const rows=[];
 const end=ride(tape,{to:d,onFrame:(s)=>{
   if(s.steps<from||s.d>=d||s.d<d-45||core.nextHazard(s)?.d!==d)return;
   const row={step:s.steps,d:s.d};
   for(const brake of [false,true]){
     const a=structuredClone(s);
     while(a.d<d)core.tick(a,1/HZ,{steer:side,brake});
     const {kind,clearance,side:exitSide}=a.lastPass;
     row[brake?'braked':'free']={kind,clearance,exitSide};
   }
   rows.push(row);
 }});
 const last=key=>{
   const i=rows.findLastIndex(r=>r[key].kind==='clear'&&r[key].exitSide===side);
   if(i<0) return null;
   const r=rows[i],next=rows[i+1];
   return {step:r.step,d:r.d,clearance:r[key].clearance,next:next?.[key],timeToContact:end.lastPass.t-r.step/HZ};
 };
 return {target:d,side,pass:end.lastPass,free:last('free'),braked:last('braked'),rows};
}
