// Exercise an actual installed supervisor with disposable keys. Never edit the
// original installation, publish a test signature, or sign a broken runtime
// with the project's production key.
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createTestRun} from './test-run-directory.mjs';
import {compare,readJson} from '../update-format.mjs';
import {buildUpdate} from '../scripts/build-update.mjs';

const base=path.resolve(process.argv[2]),candidate=path.resolve(process.argv[3]);
const original=await readJson(path.join(base,'build-info.json'));
const next=await readJson(path.join(candidate,'build-info.json'));
const windows=process.platform==='win32';
assert.equal(next.platform,windows?'windows-x64':'macos-arm64');
assert.equal(original.platform,next.platform);
assert(compare(next.version,original.version)>0);
await using tmp=await createTestRun('upgrade-rehearsal-');
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const updateKey=publicKey.export({type:'spki',format:'pem'}).trim();
const resources=path.join(tmp.path,windows?'resources':'Resources');
const source=path.join(tmp.path,'candidate');
await fs.cp(base,resources,{recursive:true});
if(windows)await fs.cp(path.resolve(base,'../bin'),path.join(tmp.path,'bin'),{recursive:true});
await fs.cp(path.join(candidate,'workspace'),path.join(source,'workspace'),{recursive:true});
const stamp=(folder,info)=>fs.writeFile(path.join(folder,'build-info.json'),JSON.stringify({...info,updateKey}));
await stamp(resources,original);
await stamp(source,next);
const good=await buildUpdate(source,path.join(tmp.path,'valid'),'stable',privateKey,'Upgrade rehearsal');
const native=windows?'arachne_paint.dll':'libarachne_paint.dylib';
await fs.writeFile(path.join(source,'workspace/workbench/console',native),'invalid runtime');
await stamp(source,{...next,buildId:randomUUID()});
const bad=await buildUpdate(source,path.join(tmp.path,'broken'),'stable',privateKey,'Recovery rehearsal');
for(const args of [['update-network-integration.mjs'],['update-desktop-integration.mjs',bad.archive]]){
  const [file,...optional]=args;
  execFileSync(process.execPath,[path.join(import.meta.dirname,file),resources,good.archive,...optional],
    {stdio:'inherit',timeout:300000});
}
