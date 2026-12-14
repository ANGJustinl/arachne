// One local build for Apple Silicon and Windows x64. No release credentials or uploads.
import {execFileSync} from 'node:child_process';
import {createPublicKey} from 'node:crypto';
import {existsSync} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {registry} from 'playwright-core/lib/server/registry/index';
import {APP_VERSION} from '../public/app-version.mjs';
import {digest,ensure,readJson} from '../update-format.mjs';
import {windowsSigning} from './windows-signing.mjs';
import metadata from '../release-support/windows/app.json' with {type:'json'};

ensure(process.platform==='darwin'&&process.arch==='arm64','双平台打包需要 Apple Silicon Mac');
const root=path.resolve(import.meta.dirname,'..');
const env={...process.env};
delete env.ARACHNE_UPDATE_PRIVATE_KEY;
const run=(cmd,args)=>execFileSync(cmd,args,{cwd:root,env,stdio:'inherit'});
const script=file=>run(process.execPath,['scripts/'+file+'.mjs']);
const parent=path.resolve(env.ARACHNE_PACKAGE_OUTPUT_DIR||path.join(root,'release'));
if(env.ARACHNE_UPDATE_PUBLIC_KEY){
  const key=createPublicKey(env.ARACHNE_UPDATE_PUBLIC_KEY);
  ensure(key.asymmetricKeyType==='ed25519'&&key.export({format:'pem',type:'spki'}).trim()===
    env.ARACHNE_UPDATE_PUBLIC_KEY.trim().replaceAll('\r\n','\n'),'请只提供 Ed25519 更新公钥');
  env.ARACHNE_UPDATE_PUBLIC_KEY=key.export({format:'pem',type:'spki'}).trim();
}else console.warn('未提供更新公钥，此次测试包将禁用在线更新');
if(!windowsSigning(env))console.warn('未提供 Windows 代码签名证书，将生成未签名测试包');
run(env.ARACHNE_MAKENSIS||'makensis',['-VERSION']);
if(!env.ARACHNE_WINDOWS_PAINT_KERNEL)run('cargo',['xwin','--version']);
if(!env.ARACHNE_PACKAGE_BROWSER){
  const browser=registry.findExecutable('chromium-headless-shell').executablePath();
  if(!existsSync(browser))run(process.execPath,['node_modules/playwright-core/cli.js','install','--only-shell','chromium']);
  env.ARACHNE_PACKAGE_BROWSER=path.dirname(browser);
}
if(!existsSync(path.join(root,'oidn/lib/libOpenImageDenoise.dylib')))script('install-oidn');
await fs.mkdir(parent,{recursive:true});
const out=await fs.mkdtemp(path.join(parent,'desktop-'+APP_VERSION+'-'));
env.ARACHNE_PACKAGE_OUTPUT_DIR=out;
console.log('本次构建目录',out);
script('package-windows');
script('package-windows-installer');
script('package-macos');

const win=metadata.productName+'-'+APP_VERSION+'-windows-x64';
const files=['Arachne-'+APP_VERSION+'-macos-arm64.zip',win+'.zip',win+'-setup.exe'];
for(const name of files){
  const file=path.join(out,name);
  const checksum=(await fs.readFile(file+'.sha256','utf8')).trim();
  ensure(checksum===(await digest(file))+'  '+name,'文件校验失败 '+name);
}
const commit=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
for(const [platform,folder] of [['macos-arm64',APP_VERSION+'/阿拉克涅.app/Contents/Resources'],['windows-x64',win+'/resources']]){
  const meta=await readJson(path.join(out,folder,'build-info.json'));
  ensure(meta.platform===platform&&meta.sourceCommit===commit&&meta.version===APP_VERSION&&
    meta.updateKey===(env.ARACHNE_UPDATE_PUBLIC_KEY||null),'两个平台的版本、提交或更新公钥不一致');
}
console.log('双平台校验通过',commit);
for(const file of files)console.log(path.join(out,file));
