// Projection probe is injected in memory. The release exposes no test interface.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {unavailable} from '../tools/neutral-browser.mjs';
const dir=realpathSync(path.join(import.meta.dirname,'../dist'));
const origin='http://night-shift.test';
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.glb':'model/gltf-binary','.woff':'font/woff','.png':'image/png'};
const options={skip:unavailable?'Optional Playwright and Chromium are required':false,timeout:60000};
for(const flat of [false,true])test((flat?'2D':'WebGL2')+' keeps a square projection across game-box changes',options,async()=>{
 const {chromium}=createRequire(import.meta.url)('playwright');
 const browser=await chromium.launch({executablePath:process.env.TEST_CHROMIUM,headless:true,
   args:flat?['--disable-webgl']:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const p=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:3,hasTouch:true,isMobile:true,serviceWorkers:'block'});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));
  await p.route('**/*',r=>{
   const url=new URL(r.request().url());
   const file=path.resolve(dir,'.'+decodeURIComponent(url.pathname));
   if(url.origin!==origin||!file.startsWith(dir+path.sep)||!realpathSync(file).startsWith(dir+path.sep))return r.abort();
   let body=readFileSync(file);
   if(url.pathname==='/berlin.mjs')body=Buffer.from(body.toString().replace('  return {size,update,render,sample,',`
    window.lens=()=>{const m=camera.projectionMatrix.elements;return [m[0],m[5]]};
    return {size,update,render,sample,`));
   if(url.pathname==='/berlin-2d.mjs')body=Buffer.from(body.toString().replace(' const horizon=',`
    window.lens=()=>[2*focal/w,2*focal/h];
    const horizon=`));
   return r.fulfill({body,contentType:types[path.extname(file)]});
  });
  await p.addInitScript(()=>{window.requestAnimationFrame=fn=>{window.draw=fn;return 1}});
  await p.goto(origin+'/index.html');
  await p.waitForFunction(()=>document.getElementById('game').dataset.ready==='true',null,{polling:40});
  assert.equal(await p.getAttribute('#game','data-renderer'),flat?'compatibility':'webgl2');
  await p.evaluate(()=>{window.draw(1000);document.getElementById('start').click();window.draw(1100)});
  for(const [width,height,min,max] of [[844,328,100,103],[844,390,90,93],[932,430,90,93],[1536,709,90,93],[568,320,89,91],[390,844,32,49],[1280,720,89,91]]){
   // Change only the box. Wait for delivery before the next animation callback.
   const q=await p.evaluate(([w,h])=>new Promise(resolve=>{
    const box=document.getElementById('game'),canvas=document.getElementById('viewport');
    const obs=new ResizeObserver(()=>{
     obs.disconnect();
     const [sx,sy]=window.lens();
     resolve({aspect:sx*w/(sy*h),angle:Math.atan(1/sx)*360/Math.PI,buffer:[canvas.width,canvas.height]});
    });
    obs.observe(box);
    box.style.width=w+'px';box.style.height=h+'px';
   }),[width,height]);
   assert(Math.abs(q.aspect-1)<1e-6,JSON.stringify(q));
   assert(q.angle>=min&&q.angle<=max,JSON.stringify(q));
   const [w,h]=q.buffer;
   // Both dimensions must be consistent with one ratio, floored to pixels.
   assert(Math.max(w/width,h/height)<Math.min((w+1)/width,(h+1)/height),JSON.stringify(q));
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
