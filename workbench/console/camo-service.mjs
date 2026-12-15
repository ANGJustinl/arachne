// Optional source checkout integration. Only the operator chooses the interpreter
// and configuration. A request can never select a script, executable or path.
import {execFile} from 'node:child_process';
import {pipeline} from 'node:stream/promises';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {isAbsolute,join} from 'node:path';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';

const execute=promisify(execFile);
const devScript=fileURLToPath(new URL('../../examples/camo-translator/panel.py',import.meta.url));
let busy=false;

export async function camoRequest(req,url,body,revision,adapter){
  const action=url.pathname.slice('/api/plugins/camo/'.length);
  const upload=action==='check';
  if(req.headers['content-type']!==(upload?'application/zip':'application/json'))
    throw Object.assign(Error('面板请求类型无效'),{status:415});
  const length=Number(req.headers['content-length']);
  if(upload&&(!Number.isSafeInteger(length)||length<=0||length>512*1024**2))
    throw Object.assign(Error('交接包为空或超过 512 MiB'),{status:413});
  const input=upload?Object.fromEntries(url.searchParams):await body(req,8192);
  return camoAction(action,input,revision,adapter,req,length);
}
export async function camoAction(action,input,revision,adapter,req,length=0){
  const python=process.env.ARACHNE_CAMO_PYTHON,settings=process.env.ARACHNE_CAMO_SETTINGS;
  if(!['list','report','check','export'].includes(action))throw Error('未知面板操作');
  if(!python&&action==='list')return {enabled:false};
  if(!python||!isAbsolute(python)||(settings&&!isAbsolute(settings)))throw Error('未配置本地 Camo 适配器');
  if(busy)throw Object.assign(Error('正在处理另一项 Camo 任务'),{status:429});
  const upload=action==='check';
  busy=true;
  let dir;
  try{
    let script=devScript;
    const files=await adapter();
    if(files){
      if(!settings)throw Error('请用 ARACHNE_CAMO_SETTINGS 指定本地配置文件');
      dir=await fs.mkdtemp(join(tmpdir(),'arachne-camo-'));
      for(const name of ['panel.py','bridge.py'])
        await fs.writeFile(join(dir,name),Buffer.from(files[name],'base64'),{flag:'wx',mode:0o600});
      script=join(dir,'panel.py');
    }
    if(upload||action==='export'){
      const n=Number(input.revision);
      if(typeof input.source!=='string'||!/^[\w-]{1,100}$/.test(input.source)||
         !Number.isSafeInteger(n)||n!==revision(input.source))
        throw Object.assign(Error('工程修订已变化，请重新校验'),{status:409});
      input.revision=n;
    }
    const header=Buffer.from(JSON.stringify({...input,action,length})+'\n');
    if(header.length>8192)throw Error('面板参数过长');
    const args=['-X','utf8',script,...(settings?['--settings',settings]:[])];
    const task=execute(python,args,{windowsHide:true,maxBuffer:8*1024*1024,timeout:960000});
    async function* bytes(){
      yield header;
      if(upload)yield* req.iterator({destroyOnReturn:false});
    }
    const sent=pipeline(bytes(),task.child.stdin).catch(e=>e);
    const {stdout}=await task.catch(e=>{
      let message;
      try{message=JSON.parse(e.stdout).error;}catch{}
      throw Error(message||'本地 Camo 适配器启动或执行失败，请检查 Python、依赖及配置');
    });
    if(await sent)throw Error('交接包传输失败');
    return JSON.parse(stdout);
  }finally{
    busy=false;
    if(dir)await fs.rm(dir,{recursive:true,force:true,maxRetries:3});
  }
}

export async function camoCommand(command,{args,doc,slots,preview,current,signal,origin},revision,adapter){
  if(command==='camo.textures')return {slots};
  if(command==='camo.check'){
    const {withTextureContext}=await import('./extension-textures.mjs');
    const source=await camoAction('report',{project:args.project},revision,adapter);
    current();
    return withTextureContext(origin,doc,signal,page=>page.evaluate(async({args,source,preview})=>{
      const {plan,pack}=await import('/camo-bridge.mjs'),host=window.ctx;
      const job=plan(host,source,args.selection,args.full);
      if(preview)return job;
      if(job.shared.length&&!args.shared)throw Error('请先确认共享图层');
      const blob=await pack(host,job,host.signal,()=>{});
      const query=new URLSearchParams({project:args.project,source:host.id,revision:host.revision,normal:args.normal});
      const r=await fetch('/api/plugins/camo/check?'+query,{method:'POST',body:blob});
      const result=await r.json();if(!r.ok)throw Error(result.error);
      return result;
    },{args,source,preview}));
  }
  if(['camo.list','camo.report','camo.export'].includes(command)){
    ensure(!preview,'本机转换不支持预览，请先在面板中校验交接包');
    current();
    return camoAction(command.split('.')[1],{...args,source:doc.id,revision:doc.revision,check_id:args.check},revision,adapter);
  }
  throw Error('未知 Camo 命令');
}
