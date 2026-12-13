import path from 'node:path';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createPublicKey} from 'node:crypto';
import {ensure,readJson} from '../update-format.mjs';
import {buildUpdate} from './build-update.mjs';
import {APP_VERSION} from '../public/app-version.mjs';

const out=path.resolve(process.env.ARACHNE_PACKAGE_OUTPUT_DIR);
const mac=process.platform==='darwin';
ensure(mac&&process.arch==='arm64'||process.platform==='win32'&&process.arch==='x64','不支持此桌面平台');
if(process.argv[2]==='build'){
  ensure(createPublicKey(process.env.ARACHNE_UPDATE_PUBLIC_KEY).asymmetricKeyType==='ed25519','请配置 Ed25519 公钥');
  if(mac){
    const {registry}=await import('playwright-core/lib/server/registry/index');
    process.env.ARACHNE_PACKAGE_BROWSER??=path.dirname(registry.findExecutable('chromium-headless-shell').executablePath());
  }
  execFileSync(process.execPath,['scripts/package-'+(mac?'macos':'windows')+'.mjs'],{stdio:'inherit'});
}else if(process.argv[2]==='sign'){
  const roots=(await fs.readdir(out,{withFileTypes:true})).filter(d=>d.isDirectory());
  ensure(roots.length===1,'需要独立的候选目录');
  const resources=path.join(out,roots[0].name,mac?'阿拉克涅.app/Contents/Resources':'resources');
  const host=await readJson(path.join(resources,'build-info.json'));
  ensure(host.version===APP_VERSION&&host.sourceCommit===process.env.GITHUB_SHA,'候选版本与源码不一致');
  const {archive}=await buildUpdate(resources,out,process.env.UPDATE_CHANNEL,process.env.ARACHNE_UPDATE_PRIVATE_KEY,process.env.UPDATE_NOTES);
  console.log('待人工审核',archive);
}else throw Error('请选择 build 或 sign');
