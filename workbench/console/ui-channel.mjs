// One opted-in page per project. Requests live only for the lifetime of both
// connections. Never replay a mutation on EventSource reconnect.
import {randomUUID} from 'node:crypto';
const sessions=new Map();

export async function uiChannel({req,res,id,operation,body,send}){
  const reject=(status,error)=>send(res,status,{error});
  if(!/^[\w-]{1,100}$/.test(id))return reject(400,'工程 ID 无效');
  const session=sessions.get(id);
  if(operation==='connect'&&req.method==='GET'){
    if(session)return reject(409,'另一个窗口已连接');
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
  if(!session)return reject(409,'请在此工程的「窗口 → 操作编排」中连接 CLI');
  if(operation==='run'&&(req.headers.origin||req.headers['x-arachne-client']!=='arachne-cli'))
    return reject(403,'仅供本机 CLI 调用');
  const data=await body(req,operation==='result'?4_000_000:1_200_000);
  if(sessions.get(id)!==session)return reject(409,'连接已变化');
  const emit=value=>session.res.write('data: '+JSON.stringify(value)+'\n\n');
  if(operation==='result'){
    if(data?.token!==session.token||!session.job||session.job.key!==data.key)return reject(409,'回执已失效');
    session.job.finish(data.result);send(res,200,{});return;
  }
  if(operation!=='run')return reject(404,'接口不存在');
  if(data?.action==='cancel'){
    if(!session.job)return reject(409,'当前没有运行中的脚本');
    emit({cancel:session.job.key});send(res,200,{passed:true,requested:true});return;
  }
  if(session.job)return reject(409,'工作台正在执行脚本');
  const key=randomUUID();
  const finish=result=>{
    if(session.job?.key!==key)return;
    clearTimeout(timer);session.job=null;
    if(!res.destroyed)send(res,200,result);
  };
  function abort(){
    if(session.job?.key!==key)return;
    emit({cancel:key});
    finish({passed:false,error:'请求超时或 CLI 断开，请核对最后一步'});
  }
  const timer=setTimeout(abort,600_000);
  session.job={key,finish};
  res.once('close',abort);
  emit({key,request:data});
}
