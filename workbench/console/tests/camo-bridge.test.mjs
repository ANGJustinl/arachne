import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {unzipSync} from 'three/addons/libs/fflate.module.js';
import {pack,plan,readReport} from '../public/camo-bridge.mjs';

const report={vehicle:'swatch_demo',slots:[{name:'Swatch',game_texture:'swatch_c',tiles:[1001,1002]}]};
const fixture=()=>{
  const tiles=[1001,1002].map(number=>({number,asset:'color.'+number,maps:Object.fromEntries(
    ['metallic','normal','roughness'].map(ch=>[ch,{asset:ch+'.'+number}]))}));
  const assets=Object.fromEntries(tiles.flatMap(t=>[t.asset,...Object.values(t.maps).map(m=>m.asset)])
    .map(id=>[id,{width:512,height:512}]));
  return {id:'mock-swatches',revision:7,source:{material:'Swatch'},
    paint:{textureSets:{},textureLayout:{Swatch:{size:512,tiles}},assets}};
};
const inputs={report,hash:'test'};
test('Camo checks the input report and names shared tiles',async()=>{
  const raw=JSON.stringify(report);
  const input=await readReport(new Blob([raw]));
  assert.equal(input.hash,createHash('sha256').update(raw).digest('hex'));
  const doc=fixture();
  assert.deepEqual(plan(doc,input,['Swatch'],false).channels,['color']);
  delete doc.paint.textureLayout.Swatch.tiles[1].asset;
  assert.deepEqual(plan(doc,input,['Swatch'],false).shared,['Swatch · 1002']);
  doc.paint.textureLayout.Swatch.tiles.push({number:1003});
  assert.throws(()=>plan(doc,input,['Swatch'],false),/报告之外/);
  await assert.rejects(readReport(new Blob(['{}'])),/准备报告/);
});
test('Camo keeps both UDIMs and all four maps in one revision',async t=>{
  const doc=fixture();
  const job=plan(doc,inputs,['Swatch'],true);
  t.mock.method(globalThis,'fetch',async url=>url.endsWith('fields=revision')?
    Response.json({revision:7}):new Response(url.split('/').at(-1)));
  const data=await pack(doc,job,()=>doc,new AbortController().signal,()=>{});
  const entries=unzipSync(new Uint8Array(await data.arrayBuffer()));
  assert.equal(Object.keys(entries).length,9);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(entries['manifest.json'])),job);
  for(const ch of job.channels)for(const n of [1001,1002]){
    assert.equal(new TextDecoder().decode(entries['s0/'+ch+'.'+n+'.png']),ch+'.'+n);
  }
});
test('Camo refuses local and server revision drift and honors cancellation',async t=>{
  const doc=fixture(),job=plan(doc,inputs,['Swatch'],false);
  const run=(read,signal=new AbortController().signal)=>pack(doc,job,read,signal,()=>{});
  t.mock.method(globalThis,'fetch',async url=>url.endsWith('fields=revision')?
    Response.json({revision:8}):new Response('test'));
  await assert.rejects(run(()=>({...doc,revision:8})),/修订/);
  await assert.rejects(run(()=>doc),/修订/);
  await assert.rejects(run(()=>doc,AbortSignal.abort()),{name:'AbortError'});
});
