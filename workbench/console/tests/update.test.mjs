import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {generateKeyPairSync,randomBytes,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createTestRun} from './test-run-directory.mjs';
import {boot} from '../update-boot.mjs';
import {buildUpdate} from '../scripts/build-update.mjs';
import {updateCenter} from '../update-center.mjs';
import {atomic,stateFile,state,decode,checkPath,compare,sha} from '../update-format.mjs';
import {offlineIndex,stage,plan,mirror} from '../update-transfer.mjs';

async function fixture(dir){
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const host={version:'0.2.0',platform:'macos-arm64',buildId:randomUUID(),updateKey:publicKey.export({type:'spki',format:'pem'})};
  const resources=path.join(dir,'candidate'),root=path.join(dir,'old');
  const file='workbench/console/server.mjs';
  await fs.mkdir(path.join(root,'workbench/console'),{recursive:true});
  await fs.writeFile(path.join(root,'workspace-paths.json'),randomBytes(90000));
  await fs.writeFile(path.join(root,file),'v1');
  await fs.cp(root,path.join(resources,'workspace'),{recursive:true});
  await fs.writeFile(path.join(resources,'workspace',file),randomBytes(50000));
  const buildId=randomUUID();
  await atomic(path.join(resources,'build-info.json'),{...host,buildId,version:'0.2.1'});
  const {archive,index}=await buildUpdate(resources,dir,'stable',privateKey.export({type:'pkcs8',format:'pem'}),'改进材质绘制');
  const m=decode(index,host,'stable'),signal=new AbortController().signal;
  const source={m,dir,root,progress(){},signal,urls:['https://fixture.invalid']};
  return {archive,index,host,m,source,file,buildId,root};
}

test('signed offline distribution, staging, health commit, rollback and version lock',async()=>{
  await using tmp=await createTestRun('offline-');
  const dir=tmp.path,{host,archive,root,buildId}=await fixture(dir);
  const manager=updateCenter({host,root,dir,version:host.version});
  const offline=()=>manager.action({action:'offline'},f=>fs.copyFile(archive,f));
  await offline();
  while((await manager.status()).busy)await delay(10);
  const result=await manager.status();
  assert.equal(result.pending?.id,buildId,result.message);
  assert.equal(await boot(dir,host,'current'),null);
  assert.equal((await boot(dir,host,'select')).version,'0.2.1');
  assert.equal((await state(dir)).active,'base');
  await boot(dir,host,'confirm');
  assert.equal((await boot(dir,host,'current')).buildId,buildId);
  await manager.action({action:'rollback'});
  assert.equal(await boot(dir,host,'select'),null);
  assert.equal((await state(dir)).locked,true);
  await assert.rejects(offline,/解锁/);
});

test('interrupted Range response resumes from disk, reuses unchanged files and reverts unconfirmed boot',async()=>{
  await using tmp=await createTestRun('range-');
  const dir=tmp.path,{host,source,m,root,archive,buildId}=await fixture(dir);
  const {groups,bytes}=await plan(root,m,source.signal);
  assert.equal(groups.length,1);assert(bytes<m.length/2);
  const body=await fs.readFile(archive),first=groups[0].start;
  const positions=[];
  source.fetcher=async(url,signal,{Range})=>{
    const [,start,end]=Range.match(/(\d+)-(\d+)/).map(Number);
    positions.push(start);
    const bytes=body.subarray(start,positions.length===1?start+901:end+1);
    return new Response(bytes,{status:206,headers:{'Content-Range':'bytes '+start+'-'+end+'/'+body.length}});
  };
  await assert.rejects(stage(source),/下载中断/);
  assert.equal((await state(dir)).active,'base');
  await stage(source);
  assert.deepEqual(positions,[first,first+901]);
  await atomic(stateFile(dir),{active:'base',pending:buildId});
  assert.equal((await boot(dir,host,'select')).buildId,buildId);
  assert.equal(await boot(dir,host,'select'),null);
  assert.equal((await state(dir)).locked,true);
});

test('reject malformed paths, downgrades, wrong key, platform, channel, tampered packages and changed slots',async()=>{
  await using tmp=await createTestRun('verify-');
  const dir=tmp.path,{archive,host,source,m,index,file,buildId}=await fixture(dir);
  for(const p of ['../x','C:/temp','/etc','a//b','a\\b','PRN.exe','x.'])assert.throws(()=>checkPath(p));
  assert.throws(()=>mirror('http://example.org'));
  assert(compare('0.2.0-rc.2','0.2.0')<0);assert(compare('0.10.0','0.9.0')>0);
  assert.throws(()=>decode(index,{...host,platform:'windows-x64'}),/平台/);
  assert.throws(()=>decode(index,host,'preview'),/渠道/);
  assert.throws(()=>decode(index.toString().replace('0.2.1','0.3.0'),host),/签名/);
  assert.throws(()=>decode(index,{...host,updateKey:generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'})}),/签名/);
  const pkg=await fs.readFile(archive);
  assert.equal((await offlineIndex(archive,host,'stable')).buildId,buildId);
  const corrupt=Buffer.from(pkg);corrupt[corrupt.length-1]^=1;
  await fs.writeFile(archive,corrupt);
  await assert.rejects(stage({...source,offline:archive}));
  await assert.rejects(stage({...source,fetcher:async()=>{throw Error('offline');}}),/offline/);
  await stage({...source,full:true,fetcher:async()=>new Response(pkg)});
  const slot=path.join(dir,'slots',m.buildId,'workspace',file);
  assert.equal(sha(await fs.readFile(slot)),m.files.find(f=>f.name===file).hash);
  await fs.writeFile(slot,'changed');
  await atomic(stateFile(dir),{active:'base',pending:buildId});
  assert.equal(await boot(dir,host,'select'),null);
  assert.match((await state(dir)).problem,/损坏/);
  await assert.rejects(stage(source),/完整工作台/);
  await stage({...source,full:true,fetcher:async()=>new Response(pkg)});
  assert.equal(sha(await fs.readFile(slot)),m.files.find(f=>f.name===file).hash);
});

test('automatic policy, rollback after launch error, no unattended downgrade',async()=>{
  await using tmp=await createTestRun('policy-');
  const dir=tmp.path,{host,m,root,archive}=await fixture(dir);
  const make=version=>updateCenter({host,root,dir,version,locate:async()=>({m,offline:archive})});
  const service=make('0.2.0');
  await service.action({action:'configure',channel:'stable',mode:'auto',mirror:'',backup:'',locked:false});
  await service.auto();
  const result=await service.status();
  assert.equal(result.busy,false);
  assert.equal(result.pending?.id,m.buildId,result.message);
  const selected=await boot(dir,host,'select');
  assert.equal(selected?.buildId,m.buildId,(await state(dir)).problem);
  assert.equal(await boot(dir,host,'reject'),null);
  assert.equal((await state(dir)).active,'base');
  const newer=make('0.3.0');
  await newer.action({action:'configure',channel:'stable',mode:'manual',mirror:'',backup:'',locked:false});
  await assert.rejects(newer.action({action:'offline'},f=>fs.copyFile(archive,f)),/降级/);
});

test('automatic staging survives brief locks on slot and pending state',async t=>{
  await using tmp=await createTestRun('locks-');
  const dir=tmp.path,{host,m,root,archive}=await fixture(dir);
  const service=updateCenter({host,root,dir,version:host.version,locate:async()=>({m,offline:archive})});
  await service.action({action:'configure',channel:'stable',mode:'auto',mirror:'',backup:'',locked:false});
  const rename=fs.rename,locks=new Map([[path.join(dir,'slots',m.buildId),'EBUSY'],[stateFile(dir),'EPERM']]);
  t.mock.method(fs,'rename',async(from,to)=>{
    if(locks.has(to)&&(to!==stateFile(dir)||JSON.parse(await fs.readFile(from,'utf8')).pending)){
      const code=locks.get(to);
      locks.delete(to);
      throw Object.assign(Error('temporary lock: '+code),{code});
    }
    return rename(from,to);
  });
  await service.auto();
  const result=await service.status();
  assert.equal(result.pending?.id,m.buildId,result.message);
  assert.equal(locks.size,0);
  assert.equal((await boot(dir,host,'select'))?.buildId,m.buildId);
});

test('failed automatic preparation reports the error and permits a retry',async()=>{
  await using tmp=await createTestRun('retry-');
  const dir=tmp.path,{host,m,root,archive}=await fixture(dir);
  let attempts=0;
  const service=updateCenter({host,root,dir,version:host.version,locate:async()=>({m,offline:archive}),
    transfer:async args=>{if(++attempts===1)throw Error('network interrupted');await stage(args);}});
  await service.action({action:'configure',channel:'stable',mode:'auto',mirror:'',backup:'',locked:false});
  await service.auto();
  const result=await service.status();
  assert.equal(result.phase,'error');
  assert.equal(result.message,'network interrupted');
  assert.equal(result.pending,undefined);
  assert.equal(await boot(dir,host,'select'),null);
  await service.auto();
  assert.equal((await service.status()).pending?.id,m.buildId);
});

test('status crossing a completed commit never reports idle with a stale slot',async t=>{
  await using tmp=await createTestRun('snapshot-');
  const dir=tmp.path,{host,m,root,archive}=await fixture(dir);
  const service=updateCenter({host,root,dir,version:host.version,locate:async()=>({m,offline:archive})});
  await service.action({action:'configure',channel:'stable',mode:'auto',mirror:'',backup:'',locked:false});
  const reading=Promise.withResolvers(),resume=Promise.withResolvers(),readdir=fs.readdir;
  t.mock.method(fs,'readdir',async(folder,...args)=>{
    if(folder===path.join(dir,'slots')){
      reading.resolve();
      await resume.promise;
    }
    return readdir(folder,...args);
  });
  const snapshot=service.status();
  await reading.promise;
  try{await service.auto();}finally{resume.resolve();}
  const result=await snapshot;
  assert.equal(result.busy,false);
  assert.equal(result.pending?.id,m.buildId,result.message);
});

test('a failed state replacement keeps the previous state and removes scratch files',async t=>{
  await using tmp=await createTestRun('atomic-');
  const dir=tmp.path,file=stateFile(dir);
  await atomic(file,{active:'base',locked:true});
  const rename=t.mock.method(fs,'rename',async()=>{throw Object.assign(Error('disk full'),{code:'ENOSPC'});});
  await assert.rejects(atomic(file,{active:'base',locked:false}),{code:'ENOSPC'});
  assert.equal(rename.mock.callCount(),1);
  assert.equal((await state(dir)).locked,true);
  assert.deepEqual(await fs.readdir(dir),['state.json']);
});
