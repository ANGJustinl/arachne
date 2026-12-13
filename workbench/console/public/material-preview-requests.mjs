// The compositor serializes material work. Bound the requests from all
// editors together and leave a server slot free for direct click probes.
// Full-size detail and 2D previews have independent workers.
export function materialScheduler(send,limit=3){
  let active=0;
  const pending=[];
  function pump(){
    while(pending.length&&active<limit){
      const task=pending.shift();
      task.started=true;active++;
      // Start immediately so the live view owns the transport in this turn.
      // Once headers arrive, streaming belongs to the original caller.
      try{Promise.resolve(send(task.url,task.init)).then(task.done,task.failed);}
      catch(error){task.failed(error);}
    }
  }
  return function request(url,init,priority=0){
    return new Promise((resolve,reject)=>{
      const {signal}=init;
      if(signal?.aborted){reject(signal.reason);return;}
      let settled=false;
      const task={url,init,priority,started:false};
      function settle(complete,value){
        if(settled)return;
        settled=true;signal?.removeEventListener('abort',cancel);
        if(task.started)active--;
        else pending.splice(pending.indexOf(task),1);
        complete(value);
        pump();
      }
      const cancel=()=>settle(reject,signal.reason??new DOMException('已取消','AbortError'));
      task.done=value=>settle(resolve,value);
      task.failed=error=>settle(reject,error);
      const at=pending.findIndex(t=>priority>t.priority);
      pending.splice(at<0?pending.length:at,0,task);
      signal?.addEventListener('abort',cancel,{once:true});
      pump();
    });
  };
}
export const requestMaterial=materialScheduler((url,init)=>fetch(url,init));
