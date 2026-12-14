import test from 'node:test';
import assert from 'node:assert/strict';
import {unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';
import {blankComposition,encodeComposition,openComposition,isComposition,validateComposition,
  layout,duration,sampleKeys} from '../public/composition-project.mjs';

const layer=()=>({name:'字稿',text:'交织',color:'#ffffff',start:0,end:149,mask:'circle',blend:'normal',
  keys:[{frame:0,x:0},{frame:30,rotation:45},{frame:120,x:1}]});

test('portable composition preserves editable layers, attribution and embedded media',async()=>{
  const {project,assets}=blankComposition();
  project.layers.push(layer());
  assets.license=new TextEncoder().encode('署名文字');
  assets.music=Uint8Array.of(1,2,3,4);
  const blob=new Blob([await encodeComposition(project,assets,zipSync)]);
  assert.equal(await isComposition(blob),true);
  assert.deepEqual(await openComposition(blob,unzipSync),{project,assets});
  assert.equal(await isComposition(new Blob([zipSync({'project.json':assets.music})])),false);
  assert.equal(duration(project),300);
});

test('composition import rejects altered or missing media, path entries and unsupported versions',async()=>{
  const {project,assets}=blankComposition();
  assets.music=Uint8Array.of(1,2,3);
  const entries=unzipSync(await encodeComposition(project,assets,zipSync));
  const read=patch=>openComposition(new Blob([zipSync(patch,{level:0})]),unzipSync);
  entries.music[0]^=1;
  await assert.rejects(read(entries),/素材校验/);
  await assert.rejects(read({...entries,'.._bad':entries.music}),/文件名/);
  delete entries.music;
  await assert.rejects(read(entries),/素材清单/);
  project.version++;
  assert.throws(()=>validateComposition(project,assets),/格式版本/);
});

test('clip timing is contiguous even after trims and a one-frame shot',()=>{
  const shots=[{start:80,end:139,duration:30},{start:140,end:140,duration:1},{start:141,end:149,duration:18}];
  const project={profile:'interlace',shots};
  assert.deepEqual(layout(project).map(s=>[s.start,s.end,s.rate]),[[0,29,2],[30,30,1],[31,48,.5]]);
  assert.equal(duration(project),49);
  shots.reverse();
  assert.equal(layout(project)[1].start,18);
});

test('keyframes interpolate per channel, support easing and hold the endpoints',()=>{
  const item=layer();
  assert.equal(sampleKeys(item,30).x,.15625);
  assert.equal(sampleKeys(item,30).rotation,45);
  item.linear=true;
  assert.equal(sampleKeys(item,30).x,.25);
  assert.equal(sampleKeys(item,-10).x,0);
  assert.equal(sampleKeys(item,130).x,1);
  assert.equal(sampleKeys(item,90).opacity,1);
});

test('invalid keys and missing or invalid media references cannot be saved',async()=>{
  const {project,assets}=blankComposition();
  const item=layer();project.layers.push(item);
  item.keys[1].frame=0;
  assert.throws(()=>validateComposition(project,assets),/关键帧/);
  item.keys=[{frame:0,scale:Infinity}];
  await assert.rejects(encodeComposition(project,assets,zipSync),/关键帧/);
  item.keys=[];item.asset='img_1';
  assert.throws(()=>validateComposition(project,assets),/素材/);
  item.asset='../img_1';
  assert.throws(()=>validateComposition(project,assets),/图层资源/);
});

test('film layout is an editable standard workspace and preserves the 3D animation preset',async()=>{
  const {workspacePreset,leaves,validateLayout,splitArea,changeEditor,editorNames}=await import('../public/workspace-state.mjs');
  const film=workspacePreset('composition');
  assert.deepEqual(leaves(validateLayout(film)).map(a=>a.editor),['composite','sequence','library','motion']);
  assert.equal(editorNames.composite,'合成预览');
  assert.equal(editorNames.sequence,'视频序列');
  const bigger=changeEditor(splitArea(film,'preview','x',.5,'second'),'second','sequence');
  assert.equal(leaves(validateLayout(bigger)).filter(a=>a.editor==='sequence').length,2);
  assert.deepEqual(leaves(workspacePreset('animation')).map(a=>a.editor),['viewport','timeline','scene','motion']);
});

test('live scene cameras, mixed rates, one-frame holds and overlays survive archive edits',async()=>{
  const {sceneSample,sceneShot}=await import('../public/composition-project.mjs');
  const {project:p,assets}=blankComposition();
  const shot=sceneShot({start:1,end:120,fps:24},p.fps);
  p.shots=[shot,{...shot,name:'近景',bookmark:'cam',start:60,end:60,duration:30}];
  p.layers.push(layer());
  assert.equal(duration(p),330);
  assert.equal(sceneSample(p,0).source,1);
  assert.equal(sceneSample(p,1).source,1.4);
  assert.equal(sceneSample(p,299).source,120);
  assert.equal(sceneSample(p,300).shot.bookmark,'cam');
  assert.equal(sceneSample(p,329).source,60);
  assert.equal(sceneSample(p,330),undefined);
  const blob=new Blob([await encodeComposition(p,assets,zipSync)]);
  assert.deepEqual(await openComposition(blob,unzipSync),{project:p,assets});
  p.shots.reverse();
  assert.equal(sceneSample(p,30).source,1);
  p.shots=[];
  assert.equal(duration(p),p.length);
});

test('scene shots reject malformed cameras, special effects and invalid timing',async()=>{
  const {sceneShot}=await import('../public/composition-project.mjs');
  const {project:p,assets}=blankComposition();
  for(const patch of [{scene:false},{bookmark:{}},{duration:0},{start:121},{end:1.5},{mode:0},{asset:'img_a'}]){
    p.shots=[{...sceneShot(null,60),...patch}];
    assert.throws(()=>validateComposition(p,assets));
  }
});
