import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {applyProjectRender,sampleAnimation,animationCurve,restoreArchivedPaint} from '../public/paint-delivery-options.mjs';
import {drawPose,animatedLights} from '../public/animation-view.mjs';
import {keyed,blankClip} from '../public/animation-session.mjs';
import {leaves,workspacePreset} from '../public/workspace-state.mjs';

const insert=(clip,target,frame,v)=>keyed(clip,target,{frame,values:v,interpolation:'linear'});
const target={kind:'opacity',target:'paint'};

test('animation workspace has a viewport, outliner, inspector and timeline',()=>{
  assert.deepEqual(leaves(workspacePreset('animation')).map(n=>n.editor),['viewport','timeline','scene','motion']);
});
test('key replacement, saved clip and curve share the sampling kernel',()=>{
  const a=insert(blankClip(),target,11,[.9]);
  const b=insert(insert(a,target,1,[0]),target,11,[1]);
  assert.equal(a.tracks[0].keys[0].values[0],.9);
  assert.deepEqual(b.tracks[0].keys.map(k=>k.frame),[1,11]);
  const paint={base:{color:'#111111',metallic:0,roughness:.5},layers:[],assets:{}};
  applyProjectRender(paint,{op:'animation',clip:b});
  assert.deepEqual(paint.animation,b);
  assert.equal(sampleAnimation(b,6)[0].values[0],.5);
  assert.deepEqual(animationCurve({...b,end:11},0,3),[0,.5,1]);
  assert.deepEqual(restoreArchivedPaint(paint).animation,b);
  assert.throws(()=>applyProjectRender(paint,{op:'animation',clip:{...b,fps:0}}));
  assert.throws(()=>sampleAnimation(insert(b,target,2,[1.1]),2));
  assert.deepEqual(paint.animation,b);
});
test('animated object filters are transient, including on render failure',()=>{
  const root=new T.Group(),a=new T.Group(),b=new T.Group();
  for(const [node,label] of [[a,'a'],[b,'b']]){
    node.userData.modelingObject=1;node.userData.modelingLabel=label;root.add(node);
  }
  const mat={metalness:1,roughness:.7},slots=new Map([['body',[mat]]]);
  const pose=[{kind:'object',target:'a',values:[1,0,0,0,0,0,1,1,1]},
    {kind:'object',target:'b',parent:'a',values:[0,0,2,0,0,0,1,1,1]},
    {kind:'material',target:'body',values:[.2,.4]}];
  assert.throws(()=>drawPose(root,slots,new T.Box3(),pose,()=>{
    assert.deepEqual(b.getWorldPosition(new T.Vector3()).toArray(),[1,2,0]);
    assert.equal(mat.roughness,.2);throw Error('frame cancelled');
  }),/frame cancelled/);
  assert.equal(b.matrixAutoUpdate,true);
  assert.ok(b.matrix.equals(new T.Matrix4()));
  assert.equal(mat.roughness,.7);
  const track=p=>({...p,keys:[{frame:1,values:p.values,interpolation:'linear'}],values:undefined});
  assert.throws(()=>sampleAnimation({...blankClip(),tracks:[track({...pose[0],parent:'b'}),track(pose[1])]},1),/循环/);
});
test('keyed lights preserve the authored lighting and untouched lamps',()=>{
  const source={preset:'custom',lights:[{id:'main',intensity:2},{id:'edge',intensity:4}]};
  const frame=animatedLights(source,[{kind:'light',target:'main',values:[1,2,3,5]}]);
  assert.equal(frame.lights[0].intensity,5);assert.equal(source.lights[0].intensity,2);
  assert.strictEqual(frame.lights[1],source.lights[1]);
});
