import test from 'node:test';
import assert from 'node:assert/strict';
import { GATES, validRecord } from '../dist/race-core.mjs';
import { gateGap } from '../dist/route-cues.mjs';
import { trial } from '../trials.mjs';

const best=trial().record;
const other=trial({route:'DDD'}).record;

function crossing(rows,d) {
  const i=rows.findIndex(row=>row[1]>=d);
  const [t,x]=rows[i-1], [u,y]=rows[i];
  return t+(u-t)*(d-x)/(y-x);
}

test('gate gaps use elapsed crossing times for every gate and both directions',()=>{
  for(const [player,reference] of [[other,best],[best,other],[best,best]]) {
    for(const {id,d} of GATES) {
      const delta=crossing(player.samples,d)-crossing(reference.samples,d);
      const gap=gateGap(player.samples,reference,id);
      const magnitude=Math.abs(delta).toFixed(2);
      assert.equal(gap.number,id+1);
      assert.equal(gap.seconds,magnitude);
      assert.equal(gap.side,+magnitude===0?'Even':delta<0?'Ahead':'Behind');
      assert.equal(gap.value,(+magnitude===0?'':delta<0?'−':'+')+magnitude+' s');
    }
  }
});
test('hundredth-second gaps and rounded ties retain direction without negative zero',()=>{
  for (const [offset,result] of [[-.004,'0.00 s'],[0,'0.00 s'],[.004,'0.00 s'],[-.02,'−0.02 s'],[.02,'+0.02 s']]) {
    const rows=best.samples.map(([t,d,x])=>[t+offset,d,x]);
    assert.equal(gateGap(rows,best,2).value,result);
  }
});
test('no estimate before crossing, without ghost, or with corrupt or coarse records',()=>{
  const rows=best.samples, sparse=rows.filter((r,i)=>i%2===0||i===rows.length-1);
  const coarse={...best,samples:sparse};
  assert.equal(validRecord(coarse),true);
  for(const {id,d} of GATES) {
    assert.equal(gateGap(rows.filter(r=>r[1]<d),best,id),null);
    assert.equal(gateGap(rows,coarse,id),null);
    assert.equal(gateGap(sparse,best,id),null);
  }
  for(const bad of [null,undefined,{},NaN,{samples:rows,time:220}])assert.equal(gateGap(rows,bad,0),null);
  assert.equal(gateGap(rows,best,16),null);
});
test('the comparison does not change either trajectory',()=>{
  const original=JSON.stringify([best,other]);
  for(const g of GATES)gateGap(other.samples,best,g.id);
  assert.equal(JSON.stringify([best,other]),original);
});
