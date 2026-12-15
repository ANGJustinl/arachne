import {openExtensions} from './extension-manager.mjs';
import {executeExtension} from './extension-runtime.mjs';
import {ensure} from './update-format.mjs';

export async function extensionService({root,data,origin,read,revision,body,send,notify}){
  const manager=await openExtensions(root,data);
  const busy=new Map();
  async function host(command,context){
    if(command==='video.inspect')return context.doc.composition??null;
    if(command.startsWith('camo.')){
      const {camoCommand}=await import('./camo-service.mjs');
      return camoCommand(command,context,revision,manager.camoAdapter);
    }
    throw Error('未注册的宿主命令');
  }
  async function handle(req,res){
    ensure(req.method==='POST'&&req.headers['content-type']?.split(';')[0]==='application/json','请用本机工作台或 CLI 操作');
    const ui=req.headers.origin==='http://'+req.headers.host&&req.headers['x-arachne-panel']==='extensions';
    ensure(ui||(!req.headers.origin&&req.headers['x-arachne-client']==='arachne-cli'),'请从插件中心操作');
    const abort=new AbortController(),{signal}=abort;
    res.once('close',()=>{if(!res.writableEnded)abort.abort();});
    const input=await body(req,40*1024*1024);
    if(input.action==='panel'){
      const entry=manager.get(input.id)?.active;
      ensure(ui&&entry&&entry.digest===input.packageDigest&&manager.enabled(input.id)&&entry.manifest.panel,'面板未启用');
      const pkg=await manager.bytes(entry);
      return send(res,200,{html:Buffer.from(pkg.files[entry.manifest.panel],'base64').toString('utf8')});
    }
    if(input.action==='run'){
      const id=String(input.command).split('.')[0];
      ensure(!busy.has(id),'插件任务正在运行');
      busy.set(id,abort);
      try{
        const result=await executeExtension(manager,input,{read,host,signal,origin,
          notify:(...args)=>notify(req,...args)});
        if(!res.destroyed)send(res,200,result);
      }finally{busy.delete(id);}
      return;
    }
    if(input.action==='cancel'){
      busy.get(input.id)?.abort();return send(res,200,{cancelled:busy.has(input.id)});
    }
    if(!['list','inspect'].includes(input.action))ensure(!busy.has(input.id),'请先停止插件任务');
    const result=await manager.manage(input,ui,signal);
    if(!res.destroyed)send(res,200,result);
  }
  return {handle,enabled:manager.enabled,moduleFile:manager.moduleFile,camoAdapter:manager.camoAdapter};
}
