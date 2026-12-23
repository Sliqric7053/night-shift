// Build-time only. Run "node tools/version-cache.mjs --write" on a staging copy.
// With no arguments the command verifies the existing document and manifest.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const sha=data=>createHash('sha256').update(data).digest('hex');
const file=path=>resolve(root,path);
const read=path=>readFileSync(file(path));
const plain=read('tests/fixtures/v3/dist/index.html');
// V3 through V5 use the same entry document. Never silently discard new markup.
assert.equal(sha(plain),'1c4ffed67526ed40c82228a7bb86a243d6d20397c699a063713eaf8afaa814fd');
const manifest=files=>Buffer.from([...files.keys()].sort().map(p=>sha(files.get(p))+'  dist/'+p+'\n').join(''));
const tagPattern=/^\?v=ns6-[0-9a-f]{16}$/;

export function inventory(){
  const files=new Map();
  function visit(dir){
    const base=file('dist/'+dir);
    assert.ok(lstatSync(base).isDirectory(),base);
    for(const name of readdirSync(base).sort()){
      assert.match(name,/^[a-zA-Z0-9._-]+$/);
      const path=dir+name, stat=lstatSync(file('dist/'+path));
      if(stat.isDirectory())visit(path+'/');
      else{
        assert.ok(stat.isFile(),'Expected a regular file at '+path);
        files.set(path,read('dist/'+path));
      }
    }
  }
  visit('');
  return files;
}

function entry(modules,tag){
  assert.match(tag,tagPattern);
  const imports={};
  for(const path of modules)imports['./'+path]='./'+path+tag;
  imports.three=imports['./vendor/three/build/three.module.js'];
  const prefix='vendor/three/examples/jsm/';
  for(const path of modules)if(path.startsWith(prefix)){
    imports['three/addons/'+path.slice(prefix.length)]=imports['./'+path];
  }
  assert.ok(imports.three&&imports['three/addons/loaders/GLTFLoader.js']);
  const map=JSON.stringify({imports},null,2).split('\n').map(line=>'  '+line).join('\n');
  // Script src is resolved by HTML before import-map processing.
  const html=plain.toString()
    .replace(/(src="\.\/(?:experience|game)\.mjs|href="\.\/style\.css)"/g,'$1'+tag+'"')
    .replace(/<script type="importmap">.*?<\/script>/,'<script type="importmap">\n'+map+'\n  </script>');
  return Buffer.from(html);
}

function supportedIndex(html){
  if(plain.equals(html))return;
  const prior=JSON.parse(html.toString().match(/<script type="importmap">([\s\S]+?)<\/script>/)?.[1]??'{}');
  const paths=Object.keys(prior.imports??{}).filter(p=>p.startsWith('./')).map(p=>p.slice(2)).sort();
  const tag=prior.imports?.['./game.mjs']?.slice('./game.mjs'.length)??'';
  assert.ok(tagPattern.test(tag)&&entry(paths,tag).equals(html),'Unexpected changes to the entry document');
}

// Input keys are relative to dist/. The tag covers every original runtime byte,
// including any new renderer module. Excluding our own URL edits avoids a cycle.
export function versioned(files){
  supportedIndex(files.get('index.html'));
  const result=new Map(files);
  result.set('index.html',plain);
  const source=sha(manifest(result)),tag='?v=ns6-'+source.slice(0,16);
  const modules=[...files.keys()].filter(p=>/\.m?js$/.test(p)).sort();
  for(const p of ['game.mjs','experience.mjs','style.css'])assert.ok(files.has(p),p);
  result.set('index.html',entry(modules,tag));
  return {source,tag,modules,files:result,manifest:manifest(result)};
}

// Only a fully verified map may be removed for historical byte comparisons.
export function verifiedTemplate(){
  const files=inventory(),release=versioned(files);
  assert.ok(release.files.get('index.html').equals(files.get('index.html')),'Missing or stale release tag');
  assert.ok(release.manifest.equals(read('RUNTIME-SHA256SUMS')),'Runtime manifest mismatch');
  return Buffer.from(plain);
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);
  assert.ok(args.length===0||(args.length===1&&args[0]==='--write'),'Use --write to regenerate or no arguments to verify');
  const release=versioned(inventory());
  if(args.length){
    const outputs=[['dist/index.html',release.files.get('index.html')],['RUNTIME-SHA256SUMS',release.manifest]];
    for(const [path] of outputs){
      const stat=lstatSync(file(path));
      assert.ok(stat.isFile()&&stat.nlink===1,'Expected a standalone file at '+path);
    }
    for(const [path,data] of outputs)if(!read(path).equals(data))writeFileSync(file(path),data);
  }
  verifiedTemplate();
  console.log(JSON.stringify({source:release.source,tag:release.tag,modules:release.modules.length,
    files:release.files.size,index:sha(release.files.get('index.html')),manifest:sha(release.manifest)},null,2));
}
