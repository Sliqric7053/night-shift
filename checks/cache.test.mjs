import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inventory,versioned,verifiedTemplate} from '../tools/version-cache.mjs';

test('the two HTML entries, stylesheet, local modules and Three aliases share one release tag',()=>{
  const files=inventory(),{modules,tag,files:out}=versioned(files);
  assert.deepEqual(verifiedTemplate(),readFileSync('tests/fixtures/v3/dist/index.html'));
  const doc=out.get('index.html').toString();
  const {imports}=JSON.parse(doc.match(/<script type="importmap">([\s\S]+?)<\/script>/)[1]);
  const entries=[...doc.matchAll(/<script type="module" src="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(entries,['./experience.mjs'+tag,'./game.mjs'+tag]);
  assert.ok(doc.includes('rel="stylesheet" href="./style.css'+tag+'"'));
  assert.deepEqual(Object.keys(imports).filter(p=>p.startsWith('./')).sort(),modules.map(path=>'./'+path));
  for(const p of modules)assert.equal(imports['./'+p],'./'+p+tag);
  assert.equal(imports.three,imports['./vendor/three/build/three.module.js']);
  for(const p of ['loaders/GLTFLoader.js','utils/BufferGeometryUtils.js'])
    assert.equal(imports['three/addons/'+p],imports['./vendor/three/examples/jsm/'+p]);
});

test('versioning is repeatable, catches a leaf update and preserves all gameplay bytes',()=>{
  const files=inventory(),a=versioned(files),b=versioned(a.files);
  assert.deepEqual(a,b);
  for(const [p,v] of files)if(p!=='index.html')assert.deepEqual(a.files.get(p),v);
  for(const p of [...a.modules,'style.css','new-visual-module.mjs']){
    const next=new Map(files);
    next.set(p,Buffer.concat([next.get(p)??Buffer.alloc(0),Buffer.from('\n/* test only */\n')]));
    const changed=versioned(next);
    assert.notEqual(changed.tag,a.tag,p);
    assert.ok(changed.files.get('index.html').includes('./'+p+changed.tag),p);
  }
  const altered=new Map(files);
  altered.set('index.html',Buffer.from(files.get('index.html').toString().replace('<body>','<body hidden>')));
  assert.throws(()=>versioned(altered),/Unexpected changes/);
});
