import {workspaceIcons} from './workspace-icons.mjs';
import {enhanceSelectMenu,syncSelectMenu} from './paint-select.mjs';
import {createSession,labels,interpolation,same} from './animation-session.mjs';
import {packCamera} from './animation-view.mjs';
import {mountSheet} from './animation-sheet.mjs';

function el(type,cls,text){
  const n=document.createElement(type);if(cls)n.className=cls;if(text)n.textContent=text;return n;
}
function button(name,handler,cls='',text=name){
  const n=el('button',cls,text);n.type='button';n.title=name;n.setAttribute('aria-label',name);n.onclick=handler;return n;
}
function field(parent,name,control){
  const row=el('label','motion-row');row.append(el('span','',name),control);parent.append(row);
  return control;
}
function select(name,entries,value,change){
  const s=el('select');s.setAttribute('aria-label',name);
  for(const [v,title] of entries)s.add(new Option(title,v));
  s.value=value;s.disabled=!entries.length;s.onchange=()=>change(s.value);return s;
}
function num(name,v,min,max,step,handler){
  const n=el('input');n.type='number';n.setAttribute('aria-label',name);n.title=name;
  n.min=min;n.max=max;n.step=step;n.value=Number(v.toFixed(5));
  n.onchange=()=>{
    let x=n.valueAsNumber;
    if(!Number.isFinite(x))x=v;
    x=Math.min(max,Math.max(min,step===1?Math.round(x):x));n.value=x;handler(x);
  };
  return n;
}
const xyz=(name,i,min=-100000,max=100000)=>['X','Y','Z'].map((axis,j)=>[name+' '+axis,i+j,min,max]);
const groups={
  object:[...xyz('位置',0),...xyz('旋转 °',3),...xyz('缩放',6,.0001)],
  camera:[...xyz('位置',0),...xyz('目标',3),['视场角 °',9,5,120],['正交高度',10,.0001,100000]],
  light:[...xyz('位置',0,-12,12),['强度',3,0,20]],
  material:[['粗糙度系数',0,0,1],['金属度系数',1,0,1]],
  opacity:[['不透明度',0,0,1]]
};

function inspector(ctx,s){
  const body=el('div','motion-inspector editor-scroll');ctx.host.append(body);
  const counter=el('span','motion-time');ctx.tools.append(counter);
  let signature='',inputs=[],insert,remove,mode;
  function sync(reason){
    const {kind,target}=s.current;
    counter.textContent='帧 '+s.frame;
    const token=JSON.stringify([kind,target,s.document?.id,s.document?.revision,s.entries(kind).length]);
    if(body.dataset.kind!==kind){body.scrollTop=0;body.dataset.kind=kind;}
    if(token!==signature||reason==='all'){
      signature=token;inputs=[];body.replaceChildren();
      field(body,'动画目标',select('动画目标',Object.entries(labels),kind,k=>s.select(k)));
      if(kind!=='camera')field(body,'名称',select('目标名称',s.entries(kind),target,t=>s.select(kind,t)));
      if(!target||!s.entries(kind).some(([k])=>k===target)){
        body.append(el('p','motion-tip',kind==='light'?'请先在建模区添加自定义灯光':'当前目标不可用'));
        if(s.track())body.append(button('移除失效轨道',()=>s.write({...s.clip,tracks:s.clip.tracks.filter(t=>!same(t,s.current))})));
        body.querySelectorAll('select').forEach(n=>enhanceSelectMenu(n));
        insert=null;return;
      }
      if(kind==='camera'){
        const p=s.document?.paint,shots=p?.renderBookmarks||[];
        const options=[['','读取视口'],...(p?.renderCamera?[[':saved','渲染相机']]:[]),...shots.map(b=>[b.id,b.name])];
        const pick=select('取景机位',options,'',v=>{
          const c=v===':saved'?p.renderCamera:shots.find(o=>o.id===v)?.camera;
          if(c)s.draft(packCamera(c));else s.capture();
        });
        field(body,'取景机位',pick);
        body.append(button('采集当前视角',()=>{s.capture();pick.value='';syncSelectMenu(pick);},'motion-wide'));
      }
      if(kind==='object'&&target!=='*'){
        field(body,'跟随父物体',select('跟随父物体',[['','无'],...s.entries('object').filter(([k])=>k!=='*'&&k!==target)],s.parent,v=>s.setParent(v)));
      }
      body.append(el('h4','',kind==='object'?'相对变换':'关键帧参数'));
      const values=s.values();
      for(const [name,index,min,max] of groups[kind]){
        const n=num(name,values[index],min,max,.01,x=>{
          const v=s.values().slice();v[index]=x;s.draft(v);
        });
        n.dataset.scrubNumber='';n.dataset.scrubSpeed='.01';inputs.push([n,index]);field(body,name,n);
      }
      body.append(el('h4','','关键帧'));
      mode=field(body,'插值方式',select('插值方式',Object.entries(kind==='camera'?{orbit:'环绕目标',...interpolation}:interpolation),s.mode,v=>s.setMode(v)));
      const actions=el('div','motion-actions');
      insert=button('插入关键帧',s.save,'motion-primary');remove=button('删除关键帧',()=>s.changeKey({remove:true}));
      actions.append(insert,remove);body.append(actions);
      const wide=button('创建 360° 转台',()=>{
        if(s.clip.tracks.some(t=>t.kind==='object'&&t.target==='*')&&!confirm('替换整个模型的动画轨道？'))return;
        s.turntable();
      },'motion-wide');
      body.append(wide);
      body.querySelectorAll('select').forEach(n=>enhanceSelectMenu(n));
    }
    if(!insert)return;
    const v=s.values();
    for(const [n,i] of inputs)if(n!==document.activeElement)n.value=Number(v[i].toFixed(5));
    insert.textContent=(s.dirty?'● ':'')+(s.key()?'更新关键帧':'插入关键帧');
    remove.disabled=!s.key();mode.value=s.mode;syncSelectMenu(mode);
  }
  return sync;
}

function exporter(ctx,s){
  const dialog=el('dialog','motion-export'),header=el('header','','导出动画');
  const body=el('div','motion-inspector'),foot=el('footer','motion-actions');
  const info=el('output','motion-tip');
  const format=field(body,'格式',select('动画格式',[['webm','WebM · VP8'],['png','PNG 序列 · ZIP']],'webm',()=>{}));
  const size=field(body,'输出尺寸',select('动画输出尺寸',['1920×1080','1280×720','1080×1920','1080×1080','640×360'].map(v=>[v,v]),'1920×1080',()=>{}));
  const cancel=button('取消',()=>s.exporting?s.cancel():dialog.close());
  const go=button('开始导出',async()=>{
    const [w,h]=size.value.split('×').map(Number);
    go.disabled=true;format.disabled=size.disabled=true;[size,format].forEach(n=>syncSelectMenu(n));
    try{await s.output(format.value,w,h,(n,count)=>info.textContent='正在导出 '+n+' / '+count);dialog.close();}
    catch(e){info.textContent=e.message;}
    finally{go.disabled=false;format.disabled=size.disabled=false;[size,format].forEach(n=>syncSelectMenu(n));}
  },'motion-primary');
  dialog.oncancel=e=>{if(s.exporting){e.preventDefault();s.cancel();}};
  body.append(info);foot.append(cancel,go);dialog.append(header,body,foot);document.body.append(dialog);
  [size,format].forEach(n=>enhanceSelectMenu(n));
  return {open(){
    s.stop();info.textContent='实时材质 · '+(s.clip.end-s.clip.start+1)+' 帧 · '+s.clip.fps+' fps';dialog.showModal();
  },dispose(){s.cancel();dialog.remove();}};
}

const motionIcons={
  first:'<path d="M4 4v12"/><path d="M15 4.5 7 10l8 5.5Z" fill="currentColor"/>',
  prev:'<path d="M6 6 2 10l4 4"/><path d="m13 5-5 5 5 5 5-5Z" fill="currentColor"/>',
  play:'<path d="M5 3.5v13L16 10Z" fill="currentColor"/>',
  pause:'<path d="M6 5v10m8-10v10" stroke-width="3.5"/>',
  loop:'<path d="m12 2 3 3-3 3M15 5H6a4 4 0 0 0-4 4v2m6 7-3-3 3-3m-3 3h9a4 4 0 0 0 4-4V9"/>',
  add:'<path d="m8 3 6 7-6 7-6-7Z" fill="currentColor" fill-opacity=".2"/><path d="M14 5h5m-2.5-2.5v5"/>',
  remove:'<path d="m8 3 6 7-6 7-6-7Z"/><path d="M14 5h5"/>'
};
function glyph(icon){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 20 20');svg.setAttribute('aria-hidden','true');
  svg.innerHTML=motionIcons[icon];
  return svg;
}
function timeline(ctx,s){
  const bar=el('div','motion-bar'),exp=exporter(ctx,s);
  const sheet=mountSheet(ctx,s,groups);
  const view=select('时间轴视图',[['sheet','摄影表'],['graph','曲线编辑器'],['ease','插值曲线']],'sheet',v=>{sheet.mode(v);sync('mode');});
  function icon(name,key,fn,reverse=false){
    const b=button(name,fn,'motion-icon','');
    b.append(glyph(key));if(reverse)b.classList.add('motion-flip');return b;
  }
  const play=icon('播放或暂停','play',s.play),loop=icon('循环播放','loop',s.toggleLoop);
  play.title='播放或暂停 · 空格';
  const now=num('当前帧',1,0,100000,1,s.seek);
  const component=select('曲线通道',[],0,v=>sheet.component(Number(v)));
  const edit=el('div','motion-edit'),transport=el('div','motion-transport'),range=el('div','motion-range');
  const add=icon('插入或更新关键帧 · I','add',s.save);
  const remove=icon('删除当前关键帧','remove',()=>s.changeKey({remove:true}));
  edit.append(view,component,add,remove);
  transport.append(icon('起始帧','first',()=>s.seek(s.clip.start)),icon('上一关键帧','prev',()=>s.jump(-1)),play,
    icon('下一关键帧','prev',()=>s.jump(1),true),icon('结束帧','first',()=>s.seek(s.clip.end),true),loop,now);
  bar.append(edit,transport,range);
  const fields=[];
  for(const [key,label,min,max] of [['start','开始',0,100000],['end','结束',0,100000],['fps','帧率',1,120]]){
    const input=num(label,s.clip[key],min,max,1,v=>{
      if(key==='start'&&v>s.clip.end||key==='end'&&v<s.clip.start){input.value=s.clip[key];ctx.error(Error('开始帧不能大于结束帧'));return;}
      s.write({...s.clip,[key]:v});
    });
    const row=el('label','',label);row.append(input);fields.push([input,key]);range.append(row);
  }
  const output=button('导出动画',exp.open,'motion-output','');
  output.innerHTML=workspaceIcons.download;output.append(el('span','','导出动画'));
  range.append(output);ctx.tools.append(bar);
  function sync(reason){
    now.value=s.frame;
    const symbol=s.playing?'pause':'play';
    if(play.dataset.icon!==symbol){play.replaceChildren(glyph(symbol));play.dataset.icon=symbol;}
    loop.setAttribute('aria-pressed',s.loop);
    add.disabled=!s.current.target;remove.disabled=!s.key();
    for(const [n,key] of fields)n.value=s.clip[key];
    const valueMode=view.value==='graph';
    const holder=component.closest('.custom-select')||component;
    holder.hidden=!valueMode;
    if(component.dataset.kind!==s.current.kind){
      component.dataset.kind=s.current.kind;
      component.replaceChildren(...groups[s.current.kind].map(([name,i])=>new Option(name,i)));
      component.disabled=false;syncSelectMenu(component);sheet.component(0);
    }
    sheet.sync(reason);
  }
  sync.dispose=()=>{exp.dispose();sheet.dispose();};
  return sync;
}

export function registerAnimation(registry,bridge){
  let session;
  for(const [name,mount] of [['timeline',timeline],['motion',inspector]])registry.register(name,ctx=>{
    if(!session||session.disposed)session=createSession(ctx.project,bridge.animationViewport,ctx.error);
    const s=session,update=mount(ctx,s),detach=s.attach(update);
    update('all');
    return {kind:name,sync:s.sync,isEditing:()=>s.exporting,dispose(){update.dispose?.();detach();}};
  });
  return {ready(){session?.sync();}};
}
