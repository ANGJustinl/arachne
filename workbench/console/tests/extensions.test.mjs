import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import {createTestRun} from './test-run-directory.mjs';
import {openExtensions} from '../extension-manager.mjs';
import {components,download,makePackage,nativePolicy,releaseExtensions,sourceUrl,stagePackages,unpack} from '../extension-package.mjs';
const root=path.resolve(import.meta.dirname,'..');
const manifest={api:1,id:'demo',version:'1.0.0',permissions:['material.read'],name:'Demo',commands:[{id:'inspect',kind:'inspect',label:'Inspect'}]};

test('AEP rejects bad identities, reserved host methods, undeclared permissions and forged edits',async()=>{
  for(const patch of [{id:'../demo'},{api:2},{permissions:[]},{commands:[{id:'x',label:'host',kind:'host'}]},{executable:'a'}])
    await assert.rejects(nativePolicy({manifest:{...manifest,...patch}}));
  const edit={slot:'Base',id:'x',visible:false};
  await assert.rejects(nativePolicy({manifest,edits:[edit]}));
  const writable={...manifest,permissions:['material.read','material.write']};
  for(const extra of [{op:'remove'},{roughness:2},{color:'blue'}])
    await assert.rejects(nativePolicy({manifest:writable,edits:[{...edit,...extra}]}));
  await assert.rejects(nativePolicy({manifest,command:'inspect',args:{path:'/tmp'}}));
});
test('AEP limits signatures and paths before any code is loaded',async()=>{
  const {privateKey}=generateKeyPairSync('ed25519');
  const raw=await makePackage(manifest,root,[],privateKey);
  assert.equal(unpack(raw).signer.length,64);
  const pkg=JSON.parse(raw);
  assert.throws(()=>unpack(raw.replace('Demo','demo')),/摘要/);
  assert.throws(()=>unpack(JSON.stringify({...pkg,signature:'AA=='})),/签名/);
  await assert.rejects(makePackage(manifest,root,['../package.json']));
  assert.throws(()=>sourceUrl('file:///tmp/x'));
  assert.equal(sourceUrl('github:owner/repo/sample.arcplugin'),'https://github.com/owner/repo/releases/latest/download/sample.arcplugin');
});
test('AEP resumes an interrupted transfer only with the matching entity',async()=>{
  await using run=await createTestRun('extension-transfer-');
  const source='https://example.invalid/demo.arcplugin',signal=new AbortController().signal;
  const partial=async()=>({status:200,headers:new Headers({etag:'"a"'}),body:(async function*(){
    yield Buffer.from('first');throw Error('offline');
  })()});
  await assert.rejects(download(source,run.path,signal,partial),/offline/);
  const resumed=await download(source,run.path,signal,async(url,s,h)=>{
    assert.equal(h.Range,'bytes=5-');assert.equal(h['If-Range'],'"a"');
    return new Response('second',{status:206,headers:{etag:'"a"','content-range':'bytes 5-10/11'}});
  });
  assert.equal(resumed,'firstsecond');
  await assert.rejects(download(source,run.path,signal,partial),/offline/);
  const fresh=await download(source,run.path,signal,async(url,s,h)=>{
    if(h.Range)throw Object.assign(Error('invalid range'),{status:416});
    return new Response('new file');
  });
  assert.equal(fresh,'new file');
});
test('AEP staged grants survive restart, bad upgrades leave the active version untouched',async()=>{
  await using run=await createTestRun('extension-state-');
  const reopen=()=>openExtensions(root,run.path);
  let manager=await reopen();
  const raw=await makePackage(manifest,root,[]);
  await manager.manage({action:'install',package:raw});
  const pending=manager.list().plugins.find(p=>p.id==='demo').pending;
  const grant={action:'approve',id:'demo',token:pending.token};
  await assert.rejects(manager.manage(grant));
  await manager.manage(grant,true);
  manager=await reopen();assert.ok(manager.enabled('demo'));
  await assert.rejects(manager.manage({action:'install',package:raw.replace('Demo','Fail')}));
  await assert.rejects(manager.manage(grant,true));
  assert.equal(manager.get('demo').active.digest,pending.digest);
  await manager.manage({action:'remove',id:'demo'});
  assert.ok(manager.enabled('demo'));
  await manager.manage({action:'remove',id:'demo'},true);
  assert.ok(!(await reopen()).enabled('demo'));
});
test('AEP full and lean staging, independent signed component restore and legacy profiles',async()=>{
  await using run=await createTestRun('extension-stage-');
  const {privateKey}=generateKeyPairSync('ed25519');
  const full=path.join(run.path,'full'),lean=path.join(run.path,'lean');
  for(const dir of [full,lean]){
    await fs.mkdir(path.join(dir,'public'),{recursive:true});
    for(const asset of Object.values(components).flat())await fs.copyFile(path.join(root,'public',asset),path.join(dir,'public',asset));
    await stagePackages(root,dir,{lean:dir===lean,platform:'windows-x64'});
    assert.deepEqual(await fs.readdir(path.join(dir,'public')),[]);
  }
  const bytes=await fs.readFile(path.join(root,'public/composition-studio.mjs'));
  const manager=await openExtensions(full,run.path);
  assert.ok(manager.list().setup);
  const adapter=await manager.camoAdapter();
  for(const name of ['bridge.py','panel.py'])
    assert.deepEqual(Buffer.from(adapter[name],'base64'),await fs.readFile(path.resolve(root,'../../examples/camo-translator',name)));
  assert.deepEqual(await manager.moduleFile('composition-studio.mjs'),bytes);
  const legacy=path.join(run.path,'legacy');await fs.mkdir(legacy);
  await fs.writeFile(path.join(legacy,'workbench-settings.json'),JSON.stringify({settings:{preferences:{studio:{camo:false}}}}));
  const old=await openExtensions(full,legacy);
  assert.equal(old.list().setup,false);assert.ok(old.enabled('video'));
  assert.equal(old.enabled('camo'),false);
  await manager.manage({action:'setup',ids:['camo']},true);
  assert.ok(!manager.enabled('video')&&manager.enabled('camo'));
  const minimal=await openExtensions(lean,path.join(run.path,'new-store'));
  assert.ok(!minimal.enabled('video'));
  assert.match(minimal.list().plugins.find(p=>p.id==='video').download,/arachne-stable-windows-x64-video\.arcplugin$/);
  const switched=await openExtensions(lean,run.path);
  assert.equal(switched.list().plugins.find(p=>p.id==='camo').installed,false);
  assert.deepEqual(await fs.readdir(path.join(lean,'extensions')),['catalog.json']);
  await releaseExtensions(path.join(full,'extensions'),run.path,privateKey,'test');
  const signed=await fs.readFile(path.join(run.path,'test-video.arcplugin'),'utf8');
  await minimal.manage({action:'install',package:signed});
  const p=minimal.list().plugins.find(p=>p.id==='video').pending;
  await minimal.manage({action:'approve',id:'video',token:p.token},true);
  assert.deepEqual(await minimal.moduleFile('composition-studio.mjs'),bytes);
  await minimal.manage({action:'remove',id:'video'},true);
  await assert.rejects(minimal.moduleFile('composition-studio.mjs'));
});
