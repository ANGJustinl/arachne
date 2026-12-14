// One opted-in page per project. Requests live only for the lifetime of both
// connections. Never replay a mutation on EventSource reconnect.
import {randomUUID} from 'node:crypto';
const sessions=new Map(),tickets=new Map();
const ttl=120_000;
function revoke(id){
  clearTimeout(tickets.get(id)?.timer);
  tickets.delete(id);
}

export async function uiChannel({req,res,id,operation,body,send}){
  const reject=(status,error)=>send(res,status,{error});
  if(!/^[\w-]{1,100}$/.test(id))return reject(400,'工程 ID 无效');
  const session=sessions.get(id);
  if(operation==='connect'&&req.method==='GET'){
    if(session)return reject(409,'另一个窗口已连接');
    const ticket=tickets.get(id);
    if(!ticket||ticket.expires<=Date.now()||new URL(req.url,'http://localhost').searchParams.get('ticket')!==ticket.value)
      return reject(403,'协作链接无效或已过期');
    revoke(id);
    const current={res,token:randomUUID()};
    sessions.set(id,current);
    res.once('close',()=>{
      if(sessions.get(id)===current)sessions.delete(id);
      current.job?.finish({passed:false,error:'工作台已断开，请检查工程状态'});
    });
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});
    res.write('data: '+JSON.stringify({token:current.token})+'\n\n');
    return;
  }
  if(req.method!=='POST')return reject(405,'仅支持 POST');
  if(operation!=='result'&&(req.headers.origin||req.headers['x-arachne-client']!=='arachne-cli'))
    return reject(403,'仅供本机 CLI 调用');
  const data=await body(req,operation==='result'?4_000_000:1_200_000);
  if(sessions.get(id)!==session)return reject(409,'连接已变化');
  if(operation==='status'){
    const waiting=(tickets.get(id)?.expires??0)>Date.now();
    const state=session?.job?.cancelTimer?'cancelling':session?.job?'busy':session?'connected':waiting?'waiting':'disconnected';
    send(res,200,{passed:true,project:id,status:state,connected:!!session});return;
  }
  if(operation==='invite'){
    if(session)return reject(409,'已有 AI 工作台，请先查询或断开');
    revoke(id);
    const value=randomUUID(),timer=setTimeout(()=>revoke(id),ttl);
    timer.unref();
    tickets.set(id,{value,timer,expires:Date.now()+ttl});
    send(res,200,{ticket:value,expiresInMs:ttl});return;
  }
  if(operation==='disconnect'){
    // A suspended tab may never acknowledge cancel. Explicitly revoke the
    // session and fail the pending request without claiming edits were undone.
    const interrupted=!!session?.job;
    if(interrupted){
      session.res.write('data: '+JSON.stringify({cancel:session.job.key})+'\n\n');
      session.job.finish({passed:false,error:'CLI 已断开，操作可能已写入，请核对工程修订'});
    }
    revoke(id);
    if(session){
      sessions.delete(id);
      session.res.end('data: {"disconnect":true}\n\n');
    }
    send(res,200,{passed:true,project:id,disconnected:true,...(interrupted?{interrupted:true,warning:'请核对最后一次修改'}:{})});return;
  }
  if(!session)return reject(409,'请执行 arachne ui connect 并打开返回的本机链接');
  const emit=value=>session.res.write('data: '+JSON.stringify(value)+'\n\n');
  if(operation==='result'){
    if(data?.token!==session.token||!session.job||session.job.key!==data.key)return reject(409,'回执已失效');
    session.job.finish(data.result);send(res,200,{});return;
  }
  if(operation!=='run')return reject(404,'接口不存在');
  if(data?.action==='cancel'){
    if(!session.job)return reject(409,'当前没有运行中的脚本');
    const job=session.job;
    if(!job.cancelTimer){
      emit({cancel:job.key});
      job.cancelTimer=setTimeout(()=>{
        if(session.job!==job||sessions.get(id)!==session)return;
        job.finish({passed:false,error:'工作台未确认取消，连接已断开，请核对最后一次修改'});
        sessions.delete(id);
        session.res.end('data: {"disconnect":true}\n\n');
      },5000);
    }
    send(res,200,{passed:true,requested:true});return;
  }
  if(session.job)return reject(409,'工作台正在执行脚本');
  const key=randomUUID();
  const finish=result=>{
    if(session.job?.key!==key)return;
    clearTimeout(timer);clearTimeout(session.job.cancelTimer);session.job=null;
    if(!res.destroyed)send(res,200,result);
  };
  function abort(){
    if(session.job?.key!==key)return;
    emit({cancel:key});
    finish({passed:false,error:'请求超时或 CLI 断开，请核对最后一步'});
    if(sessions.get(id)===session){
      sessions.delete(id);
      session.res.end('data: {"disconnect":true}\n\n');
    }
  }
  const timer=setTimeout(abort,data?.action==='query'?15_000:600_000);
  session.job={key,finish};
  res.once('close',abort);
  emit({key,request:data});
}
