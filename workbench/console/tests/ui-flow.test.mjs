import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateFlow,readPath,until} from '../public/ui-flow.mjs';

const flow=(...steps)=>({version:1,steps});

test('shipped M-01 workflow is valid, including state readback',async()=>{
  const file=new URL('../../../examples/ui/m01.json',import.meta.url);
  const script=validateFlow(JSON.parse(await readFile(file,'utf8')));
  assert.ok(script.steps.some(s=>s.op==='assert'&&s.path.startsWith('paint.')));
  assert.ok(script.steps.some(s=>s.op==='checkpoint'));
});

test('reject malformed or unsafe steps before executing the first operation',()=>{
  for(const invalid of [
    {op:'eval',value:'alert(1)'},{op:'click',target:'material.fill',x:40},
    {op:'set',target:'texture.size',value:{}},{op:'pause',ms:-1},
    {op:'view',value:{eye:[1,2,3]}},{op:'checkpoint',name:'../foo'},
    {op:'assert',path:'paint.constructor.name',equals:'Object'},
    {op:'wait',path:'revision',equals:1,timeout:Infinity},
    {op:'click',target:'history.undo',writes:2}
  ])assert.throws(()=>validateFlow(flow({op:'click',target:'history.undo'},invalid)),/第 2 步/);
  const point={op:'checkpoint',name:'初始'};
  assert.throws(()=>validateFlow(flow(point,point)),/重名/);
  assert.throws(()=>validateFlow({version:2,steps:[point]}));
});

test('reads own properties and preserves zero, false and null',()=>{
  const state={layers:[{count:0,active:false,label:null}]};
  assert.equal(readPath(state,'layers.0.count'),0);
  assert.equal(readPath(state,'layers.0.active'),false);
  assert.equal(readPath(state,'layers.0.label'),null);
  assert.equal(readPath(state,'layers.0.toString'),undefined);
});

test('wait responds to cancellation and deadlines',async()=>{
  const controller=new AbortController();
  const pending=until(()=>false,controller.signal);
  controller.abort(Error('cancel'));
  await assert.rejects(pending,/cancel/);
  await assert.rejects(until(()=>false,AbortSignal.timeout(8)),{name:'TimeoutError'});
});

// The existing Windows job builds the native tools and installs Chromium
// before npm test. Reuse its diagnostics artifact for this bundled fixture.
if(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_WORKFLOW==='Windows desktop'){
  test('M-01 workbench, Rust CLI, recording and recovery',{timeout:240000},async()=>{
    const {spawn}=await import('node:child_process');
    const {once}=await import('node:events');
    const {fileURLToPath}=await import('node:url');
    const {join}=await import('node:path');
    const out=join(process.env.RUNNER_TEMP,'arachne-screenshots','ui-flow');
    const child=spawn(process.execPath,['scripts/ui-run.mjs','--verify','--out',out],{
      cwd:fileURLToPath(new URL('../',import.meta.url)),stdio:'inherit',windowsHide:true,timeout:225000
    });
    const [code]=await once(child,'exit');
    assert.equal(code,0,'See ui-flow/report.json in windows-workbench-screenshots');
  });
}
