import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {approach, centiseconds, ghostResult} from '../dist/experience-math.mjs';

test('clock comparison crosses a minute using displayed hundredths', () => {
  assert.equal(centiseconds('1:02.07'),6207);
  assert.equal(centiseconds('—'),null);
  assert.equal(centiseconds(''),null);
  assert.equal(ghostResult('0:59.98','1:00.01',false).line,'0.03 s behind your ghost.');
  assert.equal(ghostResult('1:00.01','0:59.98',true).line,'0.03 s faster than your ghost.');
});

test('first ghost, tied display, and sub-hundredth improvement are distinct', () => {
  assert.equal(ghostResult('—','0:39.00',true).compare,false);
  assert.match(ghostResult('0:39.00','0:39.00',false).line,/Matched/);
  assert.match(ghostResult('0:39.00','0:39.00',true).line,/less than 0.01/);
});

test('approach meter is clamped, independent from eligibility', () => {
  assert.equal(approach(70,60),0);
  assert.equal(approach(30,60),0.5);
  assert.equal(approach(0,60),1);
  assert.equal(approach(-3,60),1);
  assert.equal(approach(NaN,60),0);
  assert.equal(approach(3,0),0);
});

test('one of each original ID and all data-control/data-lane targets', async () => {
  const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  const required = 'game viewport sound pause loading menu menu-best start race time best combo distance progress gate-dots guide gate-kind gate-distance timing feedback speed speedfill boost-label countdown paused resume restart return-menu finish result-label result-head result-time result-perfect result-express result-combo result-bumps result-ghost again finish-menu'.split(' ');
  for(const id of required) assert.ok(ids.includes(id),id);
  assert.deepEqual([...html.matchAll(/data-control="([^"]+)"/g)].map(m=>m[1]),['left','right','brake','pulse']);
  assert.deepEqual([...html.matchAll(/data-lane="([^"]+)"/g)].map(m=>m[1]),['0','1','2']);
});
