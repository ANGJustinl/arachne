import {setGesturePlayback} from './ui-gesture.mjs';
import {playFlow,validateFlow} from './ui-flow.mjs';
import {controls,recordFlow} from './ui-controls.mjs';

export function mountFlow(context){
  const css=document.createElement('link');
  css.rel='stylesheet';css.href=new URL('./ui-session.css',import.meta.url);document.head.append(css);
  const root=document.createElement('aside');
  root.className='flow-dock';root.setAttribute('aria-label','操作编排');
  root.innerHTML=`<header><strong>操作编排</strong><button data-link aria-pressed="false" title="允许本机 CLI 控制此工程，关闭面板即断开">连接 CLI</button>
    <button data-close aria-label="关闭操作编排">×</button></header>
    <nav><button data-rec>录制</button><button data-load>导入</button><input type="file" accept=".json" hidden>
    <button data-save>存脚本</button><button data-video title="选择共享工作台窗口并回放，导出 WebM">录视频</button><button data-play>回放</button><button data-resume hidden>继续</button>
    <button data-teach aria-pressed="true">教学</button><select aria-label="演示速度">
    <option value=".5">0.5×</option><option value="1" selected>1×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></nav>
    <footer><output role="status"></output></footer>`;
  const find=q=>root.querySelector(q),status=find('output'),link=find('[data-link]'),rec=find('[data-rec]'),teach=find('[data-teach]');
  const driver=window.arachneTestInput;
  const host=controls(context,driver);
  let stream,record,script,controller,recovery,lesson=true,currentKey,capturing=false;
  const say=text=>status.textContent=text;
  function sync(){
    link.setAttribute('aria-pressed',String(!!stream));
    link.textContent=stream?'断开 CLI':'连接 CLI';
    rec.textContent=record?'停止录制':'录制';rec.setAttribute('aria-pressed',String(!!record));
    find('[data-video]').hidden=!navigator.mediaDevices?.getDisplayMedia||!window.VideoEncoder;
    find('[data-video]').disabled=capturing||!script||!!record;
    find('[data-save]').disabled=find('[data-play]').disabled=!script||!!record;
    find('[data-resume]').hidden=!recovery||!!record;
    find('[data-load]').disabled=!!record;
    root.hidden=!!controller;
  }
  function disconnect(){
    stream?.close();stream=null;controller?.abort(Error('连接已断开'));sync();
  }
  function close(){
    disconnect();
    if(record){script=record().script;record=null;}
    root.remove();recovery=null;
    window.removeEventListener('pagehide',close);
  }
  function cancel(event){
    if(event.key==='Escape'||(!driver&&event.isTrusted)){
      if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();}
      controller?.abort(Error('用户已中止回放'));
    }
  }
  async function handle(req){
    if(controller)throw Error('正在回放');
    const state=host.snapshot();
    if(req.action==='query')return {passed:true,...state,controls:host.query(req.prefix)};
    if(req.action==='stop'){
      if(!record)throw Error('没有录制中的操作');
      const result=record();record=null;script=result.script;
      say(['已录制 '+script.steps.length+' 步',...result.warnings].join(' · '));sync();
      return {passed:true,...result};
    }
    if(record)throw Error('请先停止录制');
    if(req.action==='record'){
      record=recordFlow(host);recovery=null;
      say('正在录制控件、自由笔触、视角与已支持的拖拽');sync();return {passed:true,...state};
    }
    if(!['run','resume'].includes(req.action))throw Error('未知请求');
    let start=0;
    if(req.action==='resume'){
      if(!recovery||recovery.project!==state.project||recovery.revision!==state.revision||recovery.workspace!==state.workspace)
        throw Error('工作区或工程修订已变化，无法继续');
      start=recovery.start;req=recovery.req;
    }else if(req.revision!=null&&req.revision!==state.revision)throw Error('工程修订不符');
    if(context.editing())throw Error('请先完成当前编辑');
    if(document.hidden||document.querySelector('dialog[open]'))throw Error('请将工作台切至前台并关闭对话框');
    if(!(req.speed>=.1&&req.speed<=8))throw Error('无效的回放速度');
    script=validateFlow(req.script);recovery=null;
    controller=new AbortController();setGesturePlayback(true);sync();
    const {signal}=controller;
    window.addEventListener('keydown',cancel,{capture:true,signal});
    if(!driver){
      for(const type of ['pointerdown','wheel'])window.addEventListener(type,cancel,{capture:true,signal,passive:true});
      document.addEventListener('visibilitychange',()=>{
        if(document.hidden)controller?.abort(Error('工作台已切至后台'));
      },{signal});
    }
    let show;
    try{
      if(req.teach)show=(await import('./ui-presentation.mjs')).presenter(req.speed);
      const result=await playFlow(script,host,{signal,start,show});
      if(result.canResume)recovery={req,start:result.step-1,...result.final};
      say(result.passed?'回放完成 · '+result.trace.length+' 步 · r'+result.final.revision:
        '第 '+result.step+' 步 · '+(result.failed?.target||result.failed?.path||'')+' '+result.error);
      return result;
    }finally{
      setGesturePlayback(false);show?.dispose();controller.abort();controller=null;sync();
    }
  }
  async function request(req){
    try{return await handle(req);}
    catch(error){say(error.message);return {passed:false,error:error.message};}
  }
  link.onclick=()=>{
    if(stream){disconnect();say('CLI 已断开');return;}
    const id=host.snapshot().project,path='/api/projects/'+id+'/ui/';
    const channel=stream=new EventSource(path+'connect');
    let token;
    channel.onerror=()=>{
      if(stream!==channel)return;
      disconnect();say('未连接，请检查其他窗口是否已接管此工程');
    };
    channel.onmessage=async event=>{
      if(channel!==stream||host.snapshot().project!==id)return;
      const message=JSON.parse(event.data);
      if(message.token){token=message.token;say('CLI 已连接 · Esc 中止回放');sync();return;}
      if(message.cancel){if(message.cancel===currentKey)controller?.abort(Error('CLI 已取消'));return;}
      currentKey=message.key;
      const result=await request(message.request);
      if(channel!==stream)return;
      currentKey=null;
      try{
        const r=await fetch(path+'result',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({token,key:message.key,result})});
        if(!r.ok)throw Error('回执未送达');
      }catch{say('回执未送达，请检查工程状态');}
    };
  };
  find('[data-close]').onclick=close;
  rec.onclick=()=>request({action:record?'stop':'record'});
  teach.onclick=()=>{lesson=!lesson;teach.setAttribute('aria-pressed',String(lesson));};
  find('[data-resume]').onclick=()=>request({action:'resume'});
  find('[data-play]').onclick=()=>request({action:'run',script,teach:lesson,speed:+find('select').value});
  find('[data-video]').onclick=async()=>{
    const source=script,origin=host.snapshot();
    capturing=true;sync();
    let media;
    try{
      media=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:24},audio:false,preferCurrentTab:true});
      const {captureLesson}=await import('./ui-video.mjs');
      if(!root.isConnected||host.snapshot().project!==origin.project)return;
      const result=await captureLesson(media,()=>request({action:'run',script:source,
        revision:origin.revision,teach:true,speed:+find('select').value}));
      if(result.passed)say('已导出教学视频 · WebM');
    }catch(e){say(e.name==='NotAllowedError'?'未共享画面，已取消录制':e.message);}
    finally{media?.getTracks().forEach(t=>t.stop());capturing=false;sync();}
  };
  find('[data-save]').onclick=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(script)],{type:'application/json'}));
    a.download='arachne-flow.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  };
  const file=find('input');
  find('[data-load]').onclick=()=>file.click();
  file.onchange=async()=>{
    const data=file.files[0];if(!data)return;
    try{
      if(data.size>1_000_000)throw Error('脚本超过 1 MB');
      script=validateFlow(JSON.parse(await data.text()));recovery=null;
      say(data.name+' · '+script.steps.length+' 步，回放将实际修改工程');sync();
    }catch(error){say(error.message);}finally{file.value='';}
  };
  return {open(){
    if(root.isConnected)return;
    document.body.append(root);sync();say('录制或导入 JSON 脚本 · 回放将实际操作工程 · Esc 中止');
    window.addEventListener('pagehide',close);
  },close,onCommandError(error){controller?.abort(error);}};
}
