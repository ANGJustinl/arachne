import {readPath,until,delay} from './ui-flow.mjs';

// Explicit semantic IDs only. No arbitrary selector, eval or file inputs.
// Enumerate on demand: workspace switches replace the entire editor tree.
const stable={
  'paint-layer':'material.paint','fill':'material.fill','add-folder':'material.folder',
  'toggle-layer-search':'material.filter','layer-search':'material.search','layer-channel':'material.channel',
  undo:'history.undo',redo:'history.redo','asset-search':'library.search'
};
const destinations={
  viewport:['modeling','viewport'],texture:['material','textureSets'],material:['material','layers'],timeline:['animation','timeline'],
  motion:['animation','motion'],image:['drawing','imageLayers'],scene:['modeling','scene'],library:['material','library']
};
const visible=e=>!!e?.isConnected&&!e.closest('[hidden],[inert],details:not([open]) > :not(summary)')&&e.getClientRects().length>0&&getComputedStyle(e).visibility==='visible';
const surface=e=>e.closest('.custom-select')?.querySelector('.custom-select-button')??e.closest('.workspace-range-field')??e;
const numeric=e=>e.type==='range'||e.type==='number';
const value=e=>numeric(e)?e.valueAsNumber:e.value;
function description({id,e,face}){
  const attr=name=>e.hasAttribute('aria-'+name)?e.getAttribute('aria-'+name)==='true':undefined;
  const input=e.matches('input,select');
  return {id,label:(e.getAttribute('aria-label')||e.title||face.textContent).trim().slice(0,96),
    type:input?e.type:'button',visible:visible(face),enabled:!e.matches(':disabled,[aria-disabled=true]'),
    pressed:attr('pressed'),expanded:attr('expanded'),selected:attr('selected'),
    value:input?value(e):undefined,options:e.options?[...e.options].slice(0,100).map(o=>o.value):undefined};
}
function catalogue(){
  const items=[];
  function add(id,e){if(e)items.push({id,e,face:surface(e)});}
  for(const [key,id] of Object.entries(stable))add(id,document.getElementById(key));
  const all=q=>document.querySelectorAll(q);
  for(const e of all('[data-area-mode]'))add('workspace.'+e.dataset.areaMode,e);
  for(const e of all('.editor-area[data-editor] [data-flow]'))add(e.dataset.flow,e);
  for(const e of all('.texture-set-row'))add('texture.slot.'+e.getAttribute('aria-label'),e);
  for(const e of all('.motion-tabs [data-tab]'))add('motion.tab.'+e.dataset.tab,e);
  for(const e of all('.editor-area .model-sidebar-handle'))add(e.closest('.editor-area').dataset.editor+'.sidebar',e);
  for(const e of all('[data-scene-object-id] .editor-layer-name'))add('scene.object.'+e.closest('[data-scene-object-id]').dataset.sceneObjectId,e);
  for(const row of all('#layers [data-layer-id]')){
    for(const [op,selector] of Object.entries({select:'.layer-select',visibility:'.layer-visibility',
      opacity:'.layer-inline-opacity input',blend:'.layer-inline-blend select',fold:'.layer-disclosure'}))
      add('material.'+op+'.'+row.dataset.layerId,row.querySelector(selector));
  }
  return items;
}
function unique(entries,id){
  const candidates=entries.filter(c=>c.id===id&&visible(c.face));
  if(candidates.length>1)throw Error('存在多个同名控件，请先最大化目标区域 · '+id);
  return candidates[0];
}
const emit=(e,type)=>e.dispatchEvent(new Event(type,{bubbles:true}));
function validateValue(e,v){
  if(e.matches('select')){
    if(![...e.options].some(o=>o.value===String(v)&&!o.disabled&&!o.hidden))throw Error('无效的选项');
  }else if(e.matches('input')){
    const test=e.cloneNode();test.value=String(v);
    if(!test.checkValidity()||(numeric(test)?test.valueAsNumber!==v:test.value!==v))throw Error('参数超出有效范围');
  }else if(typeof v!=='boolean'||!e.matches('button[aria-expanded],button[aria-pressed]'))throw Error('此控件不可赋值');
}
export function controls({areas,read,busy,previewPending,queue,project},driver){
  const view=()=>{
    const views=[...document.querySelectorAll('.editor-viewport[data-state="ready"]')].filter(visible);
    return views.length===1?areas.editorFor(views[0]):null;
  };
  const snapshot=()=>({project:read()?.id,revision:read()?.revision,workspace:areas.name,
    viewportReady:!!view(),layers:read()?.paint.layers.length,layer:project.layerId,
    slot:project.document?.source.material,selection:project.scene?.selectedIds?.slice()});
  const inFrame=()=>!busy()&&!view()?.viewport?.viewMoving();
  async function verify(path,expected,signal){
    const {id,revision}=read();
    const r=await fetch('/api/projects/'+id,{signal,cache:'no-store'});
    if(!r.ok)throw Error('无法回读工程');
    const saved=await r.json();
    if(saved.revision!==revision||readPath(saved,path)!==expected)throw Error('工程回读与工作台不一致 · '+path);
  }
  async function idle(signal){
    await Promise.race([queue(),new Promise((_,reject)=>{
      if(signal.aborted)reject(signal.reason);
      else signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    })]);
    await until(inFrame,signal);
    await delay(24,signal);
    await until(inFrame,signal);
  }
  async function dispatch(e,op,signal,v){
    signal.throwIfAborted();
    if(!visible(surface(e))||e.matches(':disabled'))throw Error('控件已被替换或不可用');
    if(op==='set'&&e.matches('button')){
      const actual=e.getAttribute('aria-expanded')??e.getAttribute('aria-pressed');
      if(String(v)!==actual)await dispatch(e,'click',signal);
      return;
    }
    if(op==='set'&&e.matches('select')&&surface(e)!==e){
      const trigger=surface(e);
      const option=[...e.options].find(o=>o.value===String(v));
      if(!option)throw Error('选项已变化');
      await dispatch(trigger,'click',signal);
      const menu=document.getElementById(trigger.getAttribute('aria-controls'));
      const choice=document.getElementById(menu?.id+'-option-'+option.index);
      if(!choice||!menu?.contains(choice))throw Error('下拉菜单已关闭');
      choice.scrollIntoView({block:'nearest'});
      await dispatch(choice,'click',signal);
      return;
    }
    if(driver&&e.type!=='color'){
      // The isolated browser test driver sends real OS-style input. A nonce
      // pins this exact instance, never silently retarget a changed control.
      const token=crypto.randomUUID();
      e.dataset.flowHit=token;
      try{await driver({op,token,value:v,scrub:!!e.closest('.workspace-range-field')});}finally{delete e.dataset.flowHit;}
    }else if(op==='click'){
      e.focus({preventScroll:true});e.click();
    }else{
      e.value=String(v);emit(e,'input');emit(e,'change');
    }
  }
  async function locate(step,signal){
    const id=step.target,find=key=>unique(catalogue(),key);
    const scope=id.split('.')[0];
    const [workspace,editor]=Object.hasOwn(destinations,scope)?destinations[scope]:[];
    async function reveal(key){
      const c=await until(()=>find(key),signal);
      await dispatch(c.e,'click',signal);
      await idle(signal);
    }
    if(!find(id)&&workspace){
      if(areas.name!==workspace)await reveal('workspace.'+workspace);
      if(!find(id)&&![...document.querySelectorAll('.editor-area[data-editor="'+editor+'"]')].some(visible)){
        areas.openEditor(editor,{placement:'sidebar'});await idle(signal);
      }
    }
    if(!find(id)&&/^texture\.(number|color|diameter|apply|remove)$/.test(id)&&find('texture.expand')?.e.getAttribute('aria-expanded')==='false')
      await reveal('texture.expand');
    if(!find(id)&&id==='material.search')await reveal('material.filter');
    if(id.startsWith('history.')&&!document.getElementById('undo').closest('details').open){
      const summary=document.getElementById('undo').closest('details').querySelector('summary');
      if(driver)await dispatch(summary,'click',signal);else summary.parentElement.open=true;
    }
    const c=await until(()=>{
      const item=find(id);
      return item&&(step.op==='reveal'||description(item).enabled)?item:null;
    },signal);
    if(step.op==='set'){
      validateValue(c.e,step.value);
      if(c.e.matches('button')&&step.value===false&&id.startsWith('viewport.shading.'))
        throw Error('请选择要启用的着色方式');
    }
    if(step.op==='click'&&!c.e.matches('button,summary'))throw Error('请使用 set 设置控件值');
    c.face.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    return c;
  }
  return {snapshot,locate,idle,view,verify,
    query(prefix=''){return catalogue().filter(c=>c.id.startsWith(prefix)&&visible(c.face)).map(description);},
    read(target,path){
      if(!target){
        if(path.startsWith('paint.'))return readPath(read(),path);
        if(path.startsWith('camera.'))return readPath(view()?.viewport.readCamera(),path.slice(7));
        return readPath(snapshot(),path);
      }
      const item=unique(catalogue(),target);
      return readPath(item?description(item):{visible:false},path);
    },
    async perform(step,c,signal,issue){
      if(document.querySelector('dialog[open]'))throw Error('请先处理对话框');
      if(step.op==='view'){
        if(![...document.querySelectorAll('.editor-area[data-editor="viewport"]')].some(visible)){
          areas.openEditor('viewport');
          await idle(signal);
        }
        const editor=await until(view,signal);
        issue();if(!editor.flowView(step.value))throw Error('视口暂不可操作');
        return;
      }
      if(unique(catalogue(),step.target)?.e!==c.e)throw Error('控件已变化');
      issue();await dispatch(c.e,step.op,signal,step.value);
      if(step.target.startsWith('workspace.')&&areas.name!==step.target.slice(10))throw Error('工作区未切换，请先完成当前编辑');
    },
    async checkpoint(point,signal){
      // Geometry-ready can precede the full-resolution material frame.
      const ready=()=>inFrame()&&!previewPending()&&!view()?.viewport.slotPreviewPending();
      do{
        await until(ready,signal);
        await new Promise((resolve,reject)=>{
          let frame=requestAnimationFrame(()=>{
            frame=requestAnimationFrame(()=>{signal.removeEventListener('abort',stop);resolve();});
          });
          function stop(){cancelAnimationFrame(frame);reject(signal.reason);}
          if(signal.aborted)stop();else signal.addEventListener('abort',stop,{once:true});
        });
        signal.throwIfAborted();
      }while(!ready());
      if(point.revision!==snapshot().revision)throw Error('检查点等待期间工程发生变更');
      point.camera=view()?.viewport.readCamera();
      return driver?.({op:'checkpoint',point});
    }
  };
}

export function recordFlow(host){
  const abort=new AbortController(),steps=[],warnings=new Set();
  const listen=(event,fn)=>document.addEventListener(event,fn,{capture:true,signal:abort.signal});
  function push(step){
    if(steps.length>=1000){warnings.add('超过 1000 步，后续操作未录制');return;}
    steps.push(step);
  }
  push({op:'click',target:'workspace.'+host.snapshot().workspace});
  const camera=()=>host.view()?.viewport.readCamera();
  let last=camera();
  function capture(){
    const pose=camera();
    if(pose&&last&&JSON.stringify(last)!==JSON.stringify(pose)){
      if(steps.at(-1)?.op==='view')steps.pop();
      push({op:'view',value:pose});
    }
    last=pose;
  }
  function handle(event){
    const el=event.target;
    if(el.closest('.flow-dock'))return;
    const item=catalogue().find(c=>c.e===el||c.e.contains(el));
    if(!item){
      if(el.closest('.workspace-range-editor,.custom-select-menu,.custom-select-button'))return;
      if(el.closest('.editor-area button:not(.custom-select-button),.editor-area input:not([type=file])'))warnings.add('部分控件尚未注册');
      return;
    }
    const {e,id}=item;
    if(event.type==='click'&&e.matches('button')){
      if(event.shiftKey||event.altKey||event.metaKey||event.ctrlKey){warnings.add('组合键点击未录制');return;}
      capture();
      if(['texture.expand','material.filter','viewport.overlays','timeline.loop','timeline.auto','timeline.trail'].includes(id)){
        const state=e.getAttribute('aria-expanded')??e.getAttribute('aria-pressed');
        push({op:'set',target:id,value:state!=='true'});
      }else push({op:'click',target:id});
      if(id.startsWith('workspace.'))last=null;
    }else if(event.type!=='click'&&e.matches('input,select')){
      if(event.type==='input'&&e.type!=='search')return;
      if(!e.checkValidity())return;
      capture();
      if(e.type==='search'&&steps.at(-1)?.target===id)steps.pop();
      push({op:'set',target:id,value:value(e)});
    }
  }
  for(const event of ['click','change','input'])listen(event,handle);
  listen('viewport-interaction',event=>{if(event.detail.active)last=camera();else capture();});
  listen('wheel',event=>{if(event.target.closest('.editor-viewport'))last??=camera();});
  listen('pointerdown',event=>{
    if(event.button===0&&event.target.matches('.editor-area canvas'))warnings.add('画布笔触与拾取不在录制范围内');
  });
  listen('keydown',event=>{
    if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='z'&&!event.target.matches('input,textarea')){
      capture();push({op:'click',target:event.shiftKey?'history.redo':'history.undo'});
    }
  });
  return ()=>{abort.abort();capture();return {script:{version:1,steps},warnings:[...warnings]};};
}
