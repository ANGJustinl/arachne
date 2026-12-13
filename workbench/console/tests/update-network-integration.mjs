// A real loopback TLS origin. The ephemeral CA lives only in this test process.
import https from 'node:https';
import tls from 'node:tls';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createTestRun} from './test-run-directory.mjs';
import {readJson,checkTree} from '../update-format.mjs';
import {discover,stage,plan,offlineIndex} from '../update-transfer.mjs';

await using tmp=await createTestRun('updates-tls-');
const resources=path.resolve(process.argv[2]),bundle=path.resolve(process.argv[3]);
const dir=tmp.path,root=path.join(resources,'workspace');
const host=await readJson(path.join(resources,'build-info.json'));
const index=await offlineIndex(bundle,host,'stable');
const signal=AbortSignal.timeout(180000);
const {groups,bytes}=await plan(root,index,signal);
assert(bytes>8192&&bytes<index.length);
await fs.writeFile(path.join(dir,'local.cnf'),'[req]\ndistinguished_name=dn\nprompt=no\nx509_extensions=ext\n[dn]\nCN=127.0.0.1\n[ext]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=CA:TRUE\n');
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-config','local.cnf','-keyout','key','-out','cert','-days','1'],{cwd:dir,stdio:'pipe'});
const [cert,key]=await Promise.all(['cert','key'].map(name=>fs.readFile(path.join(dir,name))));
tls.setDefaultCACertificates([cert.toString()]);
const offsets=[];let sent=0,broken=true;
const server=https.createServer({key,cert},(req,res)=>{
  if(req.url.startsWith('/bad/')){res.writeHead(503);res.end();return;}
  if(req.url.endsWith('.json')){res.end(index.bytes);return;}
  const [,start,end]=req.headers.range.match(/(\d+)-(\d+)/).map(Number);
  offsets.push(start);
  res.writeHead(206,{'Content-Range':'bytes '+start+'-'+end+'/'+index.length,'Content-Length':end-start+1});
  if(broken&&end-start>=8192){
    broken=false;
    const part=createReadStream(bundle,{start,end:start+4095});
    part.pipe(res,{end:false});sent+=4096;
    part.once('end',()=>setTimeout(()=>res.destroy(),120));return;
  }
  sent+=end-start+1;
  createReadStream(bundle,{start,end}).pipe(res);
});
server.listen(0,'127.0.0.1');await once(server,'listening');
try{
  const url='https://127.0.0.1:'+server.address().port;
  const {m,urls}=await discover(host,{channel:'stable',mirror:url+'/bad',backup:url},signal);
  assert.equal(urls[0],url+'/'+path.basename(bundle));
  const source={m,urls:urls.slice(0,1),dir,root,signal,progress(){}};
  await assert.rejects(stage(source));
  assert.equal(broken,false);
  await stage(source);
  assert(offsets.includes(groups.find(g=>g.end-g.start>8192).start+4096));
  assert.equal(sent,bytes);
  await checkTree(path.join(dir,'slots',m.buildId,'workspace'),m);
  console.log('PASS HTTPS fallback, disconnect, resume and verified stage',sent,'of',m.length,'bytes');
}finally{server.close();server.closeAllConnections();}
