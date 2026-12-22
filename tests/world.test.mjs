import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {frame,zone} from '../dist/route.mjs';
import {LENGTH,GATES,HAZARDS,LANES,EDGE} from '../dist/race-core.mjs';
function gltf(name){
 const bytes=readFileSync(new URL('../dist/assets/'+name+'.glb',import.meta.url));
 assert.equal(bytes.subarray(0,4).toString(),'glTF');assert.equal(bytes.readUInt32LE(4),2);
 assert.equal(bytes.readUInt32LE(8),bytes.length);
 const size=bytes.readUInt32LE(12);
 const json=JSON.parse(bytes.subarray(20,20+size).toString());
 const bin=bytes.subarray(28+size);
 assert.equal(json.buffers.length,1);assert(!json.buffers[0].uri);assert(!json.images);
 for(let view of json.bufferViews)assert((view.byteOffset||0)+view.byteLength<=bin.length);
 let triangles=0;
 for(const mesh of json.meshes){
  assert.equal(mesh.primitives.length,1);
  const p=mesh.primitives[0];
  const count=json.accessors[p.attributes.POSITION].count;
  for(const key of ['NORMAL','COLOR_0','TEXCOORD_0'])assert.equal(json.accessors[p.attributes[key]].count,count);
  const indices=json.accessors[p.indices],v=json.bufferViews[indices.bufferView];
  triangles+=indices.count/3;
  for(let i=0;i<indices.count;i++){
   const k=(v.byteOffset||0)+(indices.byteOffset||0)+i*(indices.componentType===5123?2:4);
   const id=indices.componentType===5123?bin.readUInt16LE(k):bin.readUInt32LE(k);
   assert(id<count)
  }
 }
 return {names:json.nodes.map(n=>n.name),bytes:bytes.length,triangles}
}
test('Blender exports use one local indexed primitive per batch within the load budget',()=>{
 const district=gltf('district'),courier=gltf('courier'),spire=gltf('spire');
 assert(district.bytes+courier.bytes+spire.bytes<720000);
 assert(district.triangles<4200);assert(courier.triangles<8000);
 for(const name of ['Bahn','IronArch','Train','Gate','Hazard','Finish'])assert(district.names.includes(name));
 for(const name of ['BackWheel','FrontWheel','Pilot','UpperR','LowerL','CrankL','ShoeR'])assert(courier.names.includes(name));
 assert(spire.names.includes('Fernsehturm'))
});
test('Centreline integrates distance with bounded curvature and slope at all lanes',()=>{
 let last=frame(-10),max=0,turns=0,yaw=0;
 const zones=new Set();
 for(let d=-9;d<=LENGTH+120;d++){
  const p=frame(d),len=Math.hypot(p.x-last.x,p.y-last.y,p.z-last.z);
  assert(Math.abs(len-1)<1e-6);
  assert(Math.abs(p.grade)<=.106);
  const delta=p.yaw-last.yaw;max=Math.max(max,Math.abs(delta));
  if(Math.abs(delta)>1e-6&&Math.sign(delta)!==yaw){yaw=Math.sign(delta);turns++}
  for(const x of [-EDGE,...LANES,EDGE]){
   const q=frame(d,x);assert(Math.abs(Math.hypot(q.x-p.x,q.z-p.z)-Math.abs(x))<1e-6);assert.equal(p.y,q.y)
  }
  zones.add(zone(d));last=p
 }
 assert(max<.021);assert(turns>=7);assert.equal(zones.size,6)
});
test('Checkpoints have positive forward depth, a 1.1 m line and road contact',()=>{
 for(const g of [...GATES,...HAZARDS]){
  const p=frame(g.d,LANES[g.lane]),a=frame(g.d-22);
  assert((p.x-a.x)*Math.sin(a.yaw)-(p.z-a.z)*Math.cos(a.yaw)>19);
  assert(Math.abs(LANES[g.lane])+1.1<4.06);assert.equal(p.y,frame(g.d).y)
 }
});

