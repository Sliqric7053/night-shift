import test from 'node:test';
import assert from 'node:assert/strict';
import {compareWarnings,unavailable} from '../tools/neutral-browser.mjs';

const options={skip:unavailable?'Optional Playwright and Chromium are required':false,timeout:120000};
for(const [mode,renderer] of [['tiny','webgl2'],['2d','compatibility']]){
 for(const [profile,start] of [['hit',1675],['unbraked',1678],['graze',1686]])test(renderer+' '+profile+' removes only superseded route directions and shows actual impact',options,async()=>{
  const [a,b]=await compareWarnings(profile,mode==='2d');
  for(const t of [a,b]){
   assert(t.pass);assert.equal(t.meta.renderer,renderer);assert.equal(t.rows.length,30);
   assert.deepEqual(t.errors,[]);assert.deepEqual(t.warnings,[]);
  }
  assert.deepEqual(a.input,b.input);
  const suppressed=[];
  for(let k=0;k<a.rows.length;k++){
   const {feedbackDom:before,feedbackPaint:oldPaint,...ar}=a.rows[k];
   const {feedbackDom:now,feedbackPaint:newPaint,...br}=b.rows[k];
   assert.deepEqual(ar,br);assert.equal(ar.steps,1668+k);
   assert.equal(oldPaint,before);assert.equal(newPaint,now);
   if(before===now)continue;
   assert.equal(before,'EXPRESS · HOLD LEFT');assert.equal(now,'');
   assert.equal(br.target,'Caution');assert.equal(br.signal,'EXPRESS · BLOCK AHEAD');
   assert.equal(br.hint,'WATCH BLOCK');assert.deepEqual(br.glyph,[]);
   assert.equal(br.projected.action,'none');assert.equal(br.projected.side,0);
   suppressed.push(br.steps);
  }
  assert.deepEqual(suppressed,Array.from({length:1691-start},(_,i)=>start+i));
  assert.match(b.rows.at(-1).feedbackDom,profile==='graze'?/^BUMP · GRAZE/:/^BUMP · HIT/);
 });
}
