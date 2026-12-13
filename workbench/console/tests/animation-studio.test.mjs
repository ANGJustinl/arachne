import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {readMotion,writeMotion} from '../public/animation-exchange.mjs';
import {sampleAnimation,applyProjectRender,restoreArchivedPaint} from '../public/paint-delivery-options.mjs';
import {attachBindings,withSkin} from '../public/animation-skin.mjs';
import {waveform} from '../public/animation-audio.mjs';

const track=(kind,target,...data)=>({kind,target,keys:data.map((values,i)=>({frame:1+i*3,values,interpolation:'linear'}))});
const rig={
  start:1,end:4,fps:24,
  bones:[{id:'B',name:'扫描仪 · 骨骼',object:'Lidar',head:[0,0,0],tail:[1,0,0],weight:1,weights:{0:.5}}],
  shapes:[{id:'S',name:'Expand',object:'Lidar',deltas:{0:[2,0,0]}}],
  tracks:[track('bone','B',[0,0,0,0,0,0],[.4,.8,1,25,30,40]),track('shape','S',[0],[1])]
};

test('sparse sculpt precedes skinning and the bind mesh survives a failed draw',()=>{
  const root=new T.Group(),mesh=new T.Mesh(new T.BoxGeometry());
  root.add(mesh);mesh.userData.modelingObject=1;mesh.userData.modelingLabel='Lidar';
  const base=mesh.geometry,x=base.attributes.position.getX(0);
  const clip={...rig,tracks:[track('bone','B',[1,0,0,0,0,0]),track('shape','S',[1])]};
  const pose=attachBindings(sampleAnimation(clip,1),clip);
  assert.throws(()=>withSkin(root,pose,()=>{
    assert.equal(mesh.geometry.attributes.position.getX(0),x+2.5);
    throw Error('draw failed');
  }),/draw failed/);
  assert.equal(mesh.geometry,base);
  assert.equal(base.attributes.position.getX(0),x);
});

test('audio peaks cover all channels and the project round-trips sparse bindings',()=>{
  const peaks=waveform([[0,.2,.9,0],[.6,0,0,.5]],4,2);
  assert.deepEqual(peaks,[.6,.9]);
  const audio={name:'beat.wav',start:1,peaks,volume:1,duration:1,muted:false,id:'f'.repeat(64)};
  const paint={base:{color:'#111111',metallic:0,roughness:.5},layers:[],assets:[]};
  applyProjectRender(paint,{op:'animation',clip:{...rig,audio}});
  const restored=restoreArchivedPaint(paint).animation;
  assert.deepEqual(restored.audio,audio);
  assert.deepEqual(restored.bones[0].weights,rig.bones[0].weights);
  assert.deepEqual(restored.shapes,rig.shapes);
});

for(const type of ['fbx','gltf'])test(type+' baked motion preserves units, axes and matching tracks',async t=>{
  if(!globalThis.ProgressEvent){
    globalThis.ProgressEvent=class extends Event {};
    t.after(()=>delete globalThis.ProgressEvent);
  }
  const obj=track('object','Lidar',[0,0,0,0,0,0,1,1,1],[.1,.4,1,35,20,42,1,2,3]);
  const clip={...rig,tracks:[...rig.tracks,obj]};
  const file=new File([await writeMotion(clip,type)],'motion.'+type);
  const s={clip,frame:1,entries:k=>k==='object'?[['Lidar','激光扫描仪']]:[['B',rig.bones[0].name]]};
  const {patch}=await readMotion([file],s);
  assert.equal(patch.tracks.length,3);
  for(const original of clip.tracks){
    const after=patch.tracks.find(v=>v.target===original.target);
    if(original.kind==='shape'){assert.deepEqual(after,original);continue;}
    assert.equal(after.keys.length,4);
    for(let frame=1;frame<=4;frame++){
      const expected=sampleAnimation(clip,frame).find(p=>p.target===original.target);
      after.keys[frame-1].values.forEach((v,i)=>assert(Math.abs(v-expected.values[i])<1e-4,frame+' '+v+' '+expected.values[i]));
    }
  }
  obj.locked=true;
  const locked=await readMotion([file],s);
  assert.equal(locked.patch.tracks.find(v=>v.target==='Lidar'),obj);
});
