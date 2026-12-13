import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {animationFrames,sampleAnimation,applyProjectRender} from '../public/paint-delivery-options.mjs';
import {poseKeys,snapFrame,framePlan,simplifyChannel} from '../public/animation-edit.mjs';
import {weightStroke} from '../public/animation-skin.mjs';
import {bindData} from '../public/animation-rig-data.mjs';
import {writeMotion} from '../public/animation-exchange.mjs';

const key=(frame,...values)=>({frame,values,interpolation:'linear'});
const upper={id:'L',name:'Arm.L',object:'a',head:[0,0,0],tail:[1,0,0],weight:1};
const lower={id:'R',name:'Arm.R',parent:'L',object:'b',head:[1,0,0],tail:[2,0,0],chain:2,weight:1};
const clip={start:1,end:25,fps:24,bones:[upper,lower],tracks:[
  {kind:'ik',target:'R',keys:[key(1,1,0,0)]}
]};
const near=(a,b)=>assert(Math.abs(a-b)<1e-6,a+' != '+b);
test('two-bone pole, bend limits and keyed IK / FK preserve segment lengths',()=>{
  const pose=(frame,patch={})=>sampleAnimation({...clip,bones:[upper,{...lower,pole:[0,1,0],...patch}]},frame);
  const point=(p,x)=>p.find(v=>v.kind==='bone'&&v.target==='R').matrix.map(r=>r[0]*x+r[3]);
  near(point(pose(1),1)[1],Math.sqrt(.75));
  near(point(pose(1,{pole:[0,-1,0]}),1)[1],-Math.sqrt(.75));
  near(point(pose(1,{bend:[0,90]}),2)[0],Math.sqrt(2));
  const mix={mixes:{1:0,9:1}};
  near(point(pose(1,mix),2)[0],2);near(point(pose(9,mix),2)[0],1);
  near(point(pose(5,mix),2)[0],Math.sqrt(3));
  assert.throws(()=>pose(1,{bend:[100,80]}));
});
test('pose operations use a snapshot and reject locked mirror destinations',()=>{
  const pose=[{kind:'bone',target:'L',values:[.5,1,2,3,4,5]}],ids=new Set(['L']);
  const next=poseKeys(clip,3,pose,ids,'mirror');
  assert.deepEqual(next.tracks[1].keys[0].values,[-.5,1,2,3,-4,-5]);
  assert.equal(clip.tracks.length,1);
  next.tracks[1].locked=true;
  assert.throws(()=>poseKeys(next,3,pose,ids,'mirror'),/解锁/);
  const reset=poseKeys(clip,4,pose,new Set(['L','R']),'reset');
  assert.deepEqual(reset.tracks.at(-1).keys[0].values,[0,0,0,0,0,0]);
});
test('cycle and noise sample identically in skipped frames and individual previews',()=>{
  const t={kind:'opacity',target:'layer',keys:[key(1,0),key(3,1)],modifiers:{0:{cycle:true}}};
  const c={...clip,tracks:[t]};
  near(sampleAnimation(c,4)[0].values[0],.5);
  t.modifiers[0].noise=.2;
  assert.deepEqual(animationFrames(c,4,6,3),Array.from({length:6},(_,i)=>sampleAnimation(c,4+3*i)));
  assert.notEqual(sampleAnimation(c,4)[0].values[0],.5);
  assert.deepEqual(framePlan(c,{start:2,end:7,step:2}),{start:2,end:7,step:2,fps:12,count:3});
  assert.throws(()=>framePlan(c,{end:26}));
});
test('snap and simplify preserve unrelated components, holds and handles',()=>{
  const t={keys:[key(1,0,0),key(2,1,5),key(3,2,6),{...key(4,3,7),interpolation:'step'}]};
  assert.deepEqual(simplifyChannel(t,0,0)[1].channels,[1]);
  assert.equal(simplifyChannel(t,0,0)[2],t.keys[2]);
  assert.equal(snapFrame(4,{...clip,markers:[{frame:5}]},'markers',1,2),5);
  assert.equal(snapFrame(4,clip,'seconds',1,0),1);
});
test('action library survives project validation and overlapping lanes fade in priority order',()=>{
  const track=x=>({kind:'opacity',target:'a',keys:[key(1,x)]});
  const strip=(lane,value)=>({name:'Test',lane,start:1,length:9,repeat:1,influence:1,muted:false,add:false,action:track(value)});
  const c={...clip,tracks:[track(0)],actions:[{name:'fade',track:track(1)}],
    strips:[{...strip(2,1),fadeIn:4,fadeOut:4},strip(1,.2)]};
  const paint={base:{color:'#111111',metallic:0,roughness:.5},layers:[],assets:[]};
  applyProjectRender(paint,{op:'animation',clip:c});
  assert.equal(paint.animation.actions[0].name,'fade');
  [1,3,5,7,9].forEach((f,i)=>near(sampleAnimation(c,f)[0].values[0],[.2,.6,1,.6,.2][i]));
});
test('mirrored weights normalize against locked groups without changing source data',()=>{
  const bones=[upper,{...lower,object:'a'},{id:'fixed',object:'a',weight:.2,weightLocked:true}];
  const next=weightStroke(bones,upper,{0:.5},true,{bone:lower,edits:{1:.6}});
  near(next[1].weights[0],.3);near(next[0].weights[1],.2);assert.deepEqual(next[2].weights,{});
  assert.equal(bones[0].weights,undefined);
  assert.throws(()=>weightStroke(bones,bones[2],{0:0},true));
});
for(const format of ['gltf','fbx'])test(format+' exports geometry, skin and morph channels',async()=>{
  globalThis.ProgressEvent??=class extends Event {};
  const mesh=new T.Mesh(new T.BoxGeometry());mesh.name='a';mesh.userData.modelingObject=0;
  const c={...clip,bones:[upper],shapes:[{name:'Dent',id:'s',object:'a',deltas:{0:[.1,0,0]}}],
    tracks:[{kind:'shape',target:'s',keys:[key(1,0),key(25,1)]}]};
  const file=await writeMotion(c,format,bindData(mesh,c));
  let scene;
  if(format==='gltf'){
    const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
    scene=(await new GLTFLoader().parseAsync(await file.arrayBuffer(),'')).scene;
  }else{
    const {FBXLoader}=await import('three/addons/loaders/FBXLoader.js');
    scene=new FBXLoader().parse(await file.arrayBuffer(),'');
  }
  const output=scene.getObjectByProperty('isSkinnedMesh',true);
  assert.equal(output.skeleton.bones.length,1);assert.equal(output.morphTargetInfluences.length,1);
  near(output.geometry.attributes.skinWeight.getX(0),1);
});
