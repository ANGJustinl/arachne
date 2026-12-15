// AEP packages are inert until approved. Files have flat portable names.
// The signature covers the exact UTF-8 payload, including all entry bytes.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createPublicKey,sign,verify} from 'node:crypto';
import {spawn} from 'node:child_process';
import {RELEASE_TAG} from './public/app-version.mjs';
import {asset,ensure,sha,readJson} from './update-format.mjs';
import {request} from './update-transfer.mjs';
import {paintToolsExecutable} from './paint-tools.mjs';

export const limit=32*1024**2;
export const components={
  video:['composition-studio.mjs','composition-engine.mjs','composition-scene.mjs','composition-viewport.mjs',
    'composition-studio.css','interlace-renderer.mjs','interlace-shaders.mjs'],
  camo:['camo-bridge.mjs']
};
export function portable(name){
  return typeof name==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,100}$/.test(name)&&!name.endsWith('.')&&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(name);
}
export async function makePackage(manifest,folder,names,key){
  const files=Object.create(null);
  for(const name of names){
    const file=path.join(typeof folder==='string'?folder:folder(name),name);
    ensure(portable(name)&&(await fs.lstat(file)).isFile(),'插件仅支持普通文件');
    files[name]=(await fs.readFile(file)).toString('base64');
  }
  const payload=JSON.stringify({manifest,files}),digest=sha(payload);
  const signed=key?{key:createPublicKey(key).export({format:'pem',type:'spki'}),signature:sign(null,Buffer.from(payload),key).toString('base64')}:{};
  const bytes=JSON.stringify({payload,digest,...signed});
  ensure(Buffer.byteLength(bytes)<=limit,'插件包超过 32 MiB');
  return bytes;
}
export function unpack(bytes){
  ensure(Buffer.byteLength(bytes)<=limit,'插件包超过 32 MiB');
  const {payload,digest,key,signature}=JSON.parse(bytes);
  ensure(typeof payload==='string'&&digest===sha(payload),'插件摘要不符');
  let signer=null;
  if(key!==undefined||signature!==undefined){
    ensure(typeof key==='string'&&typeof signature==='string','插件签名不完整');
    const pub=createPublicKey(key);
    ensure(pub.asymmetricKeyType==='ed25519'&&verify(null,Buffer.from(payload),pub,Buffer.from(signature,'base64')),'插件签名无效');
    signer=sha(pub.export({format:'der',type:'spki'}));
  }
  const {manifest,files}=JSON.parse(payload);
  ensure(files&&typeof files==='object'&&!Array.isArray(files)&&Object.keys(files).length<=128,'插件文件列表无效');
  const seen=new Set();
  for(const [name,b64] of Object.entries(files)){
    ensure(portable(name)&&!seen.has(name.toLowerCase())&&typeof b64==='string'&&
      Buffer.from(b64,'base64').toString('base64')===b64,'插件文件名或数据无效');
    seen.add(name.toLowerCase());
  }
  for(const entry of [manifest.executable,manifest.panel])if(entry!=null)
    ensure(portable(entry)&&Object.hasOwn(files,entry),'找不到插件入口');
  if(manifest.panel)ensure(files[manifest.panel].length<=1024*1024,'面板文件过大');
  return {digest,signer,manifest,files};
}
export function nativePolicy(input,signal){
  return new Promise((resolve,reject)=>{
    const child=spawn(paintToolsExecutable(),['aep'],{windowsHide:true,signal});
    let text='',err='';
    child.stdout.setEncoding('utf8').on('data',s=>text+=s);
    child.stderr.setEncoding('utf8').on('data',s=>err+=s);
    child.on('error',reject);
    child.on('close',code=>{
      if(code!==0)return reject(Error(err.trim()||'插件验证失败'));
      try{resolve(JSON.parse(text));}catch(e){reject(e);}
    });
    child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(input));
  });
}
export function sourceUrl(value){
  const m=/^github:([\w.-]+)\/([\w.-]+)\/([\w.-]+)$/.exec(value);
  const url=new URL(m?'https://github.com/'+m[1]+'/'+m[2]+'/releases/latest/download/'+m[3]:value);
  ensure(url.protocol==='https:'&&!url.username&&!url.password&&!url.hash,'请输入 HTTPS 链接或 github:作者/仓库/文件');
  return url.href;
}
// Partial packages are reusable only with a strong ETag. No HTTP response
// becomes active before package validation and explicit local approval.
export async function download(source,dir,signal,fetcher=request){
  const url=sourceUrl(source);
  await fs.mkdir(dir,{recursive:true,mode:0o700});
  const file=path.join(dir,sha(url)+'.partial'),tag=file+'.etag';
  const etag=await fs.readFile(tag,'utf8').catch(()=>'');
  let start=/^"[^"\r\n]+"$/.test(etag)?(await fs.stat(file).catch(()=>null))?.size||0:0;
  let res;
  if(start){
    res=await fetcher(url,signal,{Range:'bytes='+start+'-','If-Range':etag}).catch(e=>{
      if(e.status!==416)throw e;
    });
    if(res&&res.status!==200&&!(res.status===206&&res.headers.get('etag')===etag&&
        res.headers.get('content-range')?.startsWith('bytes '+start+'-'))){
      await res.body?.cancel();res=null;
    }
  }
  if(!res)res=await fetcher(url,signal,{});
  if(res.status===200)start=0;
  else ensure(start&&res.status===206,'续传响应不匹配');
  let total=start;
  const out=await fs.open(file,start?'a':'w',0o600);
  try{
    await fs.writeFile(tag,res.headers.get('etag')||'');
    for await(const bytes of res.body){
      total+=bytes.length;ensure(total<=limit,'插件包过大');
      await out.writeFile(bytes);
    }
  }finally{await out.close();}
  const data=await fs.readFile(file,'utf8');
  await fs.rm(file,{force:true});await fs.rm(tag,{force:true});
  return data;
}
export async function bundled(root,id,key){
  const manifest=await readJson(path.join(root,'extensions',id,'manifest.json'));
  const files=id==='camo'?[...components[id],'panel.py','bridge.py']:components[id];
  return makePackage(manifest,name=>path.resolve(root,name.endsWith('.py')?'../../examples/camo-translator':'public'),files,key);
}
export async function stagePackages(root,target,{lean=false,key,platform}={}){
  ensure(path.resolve(root)!==path.resolve(target),'需要独立的打包目录');
  const out=path.join(target,'extensions');
  await fs.mkdir(out,{recursive:true});
  const index={};
  for(const [id,files] of Object.entries(components)){
    const data=await bundled(root,id,key);
    const {manifest,digest,signer}=unpack(data);
    const url=platform?'https://github.com/AvroraCL/arachne/releases/download/'+RELEASE_TAG+'/'+asset('stable',platform)+'-'+id+'.arcplugin':undefined;
    index[id]={manifest,digest,signer,url};
    const output=path.join(out,id+'.arcplugin');
    if(lean)await fs.rm(output,{force:true});
    else await fs.writeFile(output,data);
    for(const name of files)await fs.rm(path.join(target,'public',name),{force:true});
  }
  await fs.writeFile(path.join(out,'catalog.json'),JSON.stringify(index));
}
// The desktop update signature covers the complete bundled catalog and packages.
// A separately distributed add-on gets its own signature using the same release key.
export async function releaseExtensions(folder,output,key,prefix){
  const catalog=await readJson(path.join(folder,'catalog.json')).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(!catalog)return;
  const index=[];
  for(const [id,offer] of Object.entries(catalog)){
    ensure(Object.hasOwn(components,id));
    const file=path.join(folder,id+'.arcplugin');
    const raw=await fs.readFile(file,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;});
    if(!raw)continue;
    const pkg=unpack(raw);ensure(pkg.digest===offer.digest);
    const {payload,digest}=JSON.parse(raw);
    const signed={payload,digest,key:createPublicKey(key).export({type:'spki',format:'pem'}),
      signature:sign(null,Buffer.from(payload),key).toString('base64')};
    const name=prefix+'-'+id+'.arcplugin';
    await fs.writeFile(path.join(output,name),JSON.stringify(signed),{flag:'wx'});
    index.push({id,name:pkg.manifest.name,version:pkg.manifest.version,digest,
      url:'https://github.com/AvroraCL/arachne/releases/latest/download/'+name});
  }
  if(index.length)await fs.writeFile(path.join(output,prefix+'-extensions.json'),JSON.stringify(index),{flag:'wx'});
}
