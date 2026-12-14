import {blankComposition,duration,layout,parameters,sampleKeys,transitions,encodeComposition,validateComposition} from './composition-project.mjs';
import {createComposition} from './composition-engine.mjs';
import {zipSync} from 'three/addons/libs/fflate.module.js';

const element=(tag,text,cls)=>{
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(cls)node.className=cls;
  return node;
};
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const labels={x:'位置 X',y:'位置 Y',scale:'缩放',rotation:'旋转 °',opacity:'不透明度',
  yaw:'水平环绕 °',tilt:'俯仰 °',split:'切片偏移',scatter:'碎片散开',fold:'UV 卷合偏移',wave:'织物起伏'};
const titles=['原始转场','直接切换','交叉溶解','遮罩擦除','推移','圆形揭示'];
const sourceLabels={print:'版画',hands:'手部序列图',machine:'织机序列图',construct:'构成',arch:'建筑',horse:'奔马序列图',
  marble:'大理石贴图',paint:'瓷瓶贴图',art:'织物画面',mark:'标志',brand:'字标'};

export async function openStudio({project:p,assets}=blankComposition()){
  const dialog=element('dialog');
  dialog.id='composition-studio';
  dialog.setAttribute('aria-label','动画合成');
  // Keep the full-screen editor separate from active paint tools and their
  // global number field/selector enhancement observers.
  const host=element('div');
  const root=host.attachShadow({mode:'open'});
  root.innerHTML=`
    <link rel="stylesheet" href="/composition-studio.css">
    <main>
      <header><img src="/arachne-icon.png" width="26" height="26" alt=""><strong>动画合成</strong>
        <span id="name"></span><span id="spec"></span><i></i>
        <button id="undo">撤销</button><button id="redo">重做</button>
        <button id="save">保存工程副本</button><button id="export" class="primary">导出动画</button>
        <button id="exit" aria-label="关闭动画合成">✕</button>
      </header>
      <div id="preview"><canvas width="960" height="540" aria-label="合成预览"></canvas></div>
      <aside>
        <div id="tabs"><button id="edit">属性</button><button id="sources">素材</button><button id="settings">合成设置</button></div>
        <section></section>
      </aside>
      <div id="sheet">
        <nav><button id="addText">＋ 文字</button><button id="addImage">＋ 图片</button><button id="sound">配乐</button>
          <i></i><button id="first" title="起始帧">|◀</button><button id="prev" title="上一帧">◀</button>
          <button id="play" aria-label="播放或暂停">▶</button><button id="next" title="下一帧">▶</button>
          <input type="number" id="frame" min="1" aria-label="当前帧"><span id="time"></span><i></i>
          <button id="minus" title="缩小时间轴">−</button><button id="fit">适配</button><button id="plus" title="放大时间轴">＋</button>
        </nav>
        <div id="scroll"><div id="timeline"><div id="ruler"></div><div id="tracks"></div><div id="head"></div></div></div>
      </div>
      <footer><span id="status" role="status"></span><i></i><span id="hint">空格 播放　← → 逐帧　I 插帧　Ctrl / ⌘ S 保存副本</span></footer>
    </main>`;
  dialog.append(host);
  dialog.style.cssText='position:fixed;inset:0;width:100vw;height:100dvh;max-width:none;max-height:none;padding:0;border:0;margin:0;background:#151515;border-radius:0';
  const $=id=>root.getElementById(id),canvas=root.querySelector('canvas'),panel=root.querySelector('section');
  const status=text=>{$('status').textContent=text;};
  const engine=await createComposition(p,assets);
  let frame=0,selected=p.shots[0]??p.layers[0],tab='edit',dirty=false,busy=false,playing=false,raf,zoom=1,cancel=false;
  const history=[],future=[];
  const selection=()=>[p.shots.indexOf(selected),p.layers.indexOf(selected)];
  const snapshot=()=>({project:structuredClone(p),selection:selection(),frame,assets:{...assets}});
  const isShot=()=>p.shots.includes(selected);
  const startOf=item=>layout(p).find(s=>s.shot===item)?.start??item?.start??0;
  const local=()=>clamp(frame-startOf(selected),0,isShot()?selected.duration-1:selected.end-selected.start);
  function stop(){
    playing=false;cancelAnimationFrame(raf);engine.stop();$('play').textContent='▶';
  }
  function fail(error){stop();status(error.message||String(error));}
  function guard(fn){
    return async event=>{if(!busy)try{await fn(event);}catch(e){fail(e);}};
  }
  function button(text,fn,cls){
    const el=element('button',text,cls);el.onclick=guard(fn);return el;
  }
  function field(name,control){
    const row=element('label');
    row.append(element('span',name),control);panel.append(row);
    control.setAttribute('aria-label',name);
    return control;
  }
  function input(name,value,fn,type='text',min,max,step=1){
    const el=element('input');
    el.type=type;el.value=value;
    if(type==='number')Object.assign(el,{min,max,step});
    if(type==='text')el.maxLength=256;
    el.onchange=guard(()=>{
      if(!el.checkValidity()||el.value===''&&type==='number'){el.value=value;return;}
      return fn(type==='number'?Number(el.value):el.value);
    });
    return field(name,el);
  }
  function select(name,choices,values,value,fn){
    const el=element('select');
    choices.forEach((s,i)=>el.append(new Option(s,values[i])));
    el.value=value;el.onchange=guard(()=>fn(el.value));return field(name,el);
  }
  function group(name){panel.append(element('h4',name));}
  function actionRow(...items){
    const row=element('div',undefined,'row');row.append(...items);panel.append(row);
  }
  function stopAt(n){
    stop();frame=clamp(Math.round(n),0,duration(p)-1);
    if(tab==='edit'&&(!selected||isShot()))selected=layout(p).find(s=>frame<=s.end)?.shot;
    render();
  }
  function refreshTime(){
    $('frame').value=frame+1;
    $('time').textContent=(frame/p.fps).toFixed(2)+' / '+(duration(p)/p.fps).toFixed(2)+' s';
    $('head').style.left=100*frame/duration(p)+'%';
    engine.draw(frame,canvas);
  }
  function render(){
    const scrollTop=panel.scrollTop;
    $('name').textContent=p.name+(dirty?' *':'');
    $('spec').textContent=p.width+' × '+p.height+'　'+p.fps+' fps';
    $('frame').max=duration(p);
    $('undo').disabled=!history.length;$('redo').disabled=!future.length;
    $('play').textContent=playing?'Ⅱ':'▶';
    for(const key of ['edit','sources','settings'])$(key).classList.toggle('active',key===tab);
    panel.replaceChildren();inspector();panel.scrollTop=scrollTop;
    timeline();refreshTime();
    status(selected?.name??'动画合成');
  }
  async function syncResources(old,prior){
    if(p.profile==='interlace'){
      for(const k of Object.keys(sourceLabels))if(prior[k]!==assets[k])await engine.replace(k,assets[k]);
      if(old.typeset!==p.typeset||old.titles.join('\n')!==p.titles.join('\n'))await engine.updateTitle();
    }
    if(prior.music!==assets.music)await engine.music(assets.music,p.sound);
    await engine.syncImages();
  }
  async function restore(state){
    const old=snapshot();
    for(const k of Object.keys(p))delete p[k];
    Object.assign(p,state.project);
    for(const k of Object.keys(assets))delete assets[k];
    Object.assign(assets,state.assets);
    selected=p.shots[state.selection[0]]??p.layers[state.selection[1]];
    frame=state.frame;
    await syncResources(old.project,old.assets);
  }
  async function change(fn){
    stop();busy=true;
    const old=snapshot();
    try{
      fn();validateComposition(p,assets);
      await syncResources(old.project,old.assets);
      history.push(old);if(history.length>40)history.shift();
      future.length=0;dirty=true;frame=Math.min(frame,duration(p)-1);
    }catch(error){await restore(old);throw error;}
    finally{busy=false;render();}
  }
  async function undo(from,to){
    if(!from.length)return;
    stop();busy=true;
    try{to.push(snapshot());await restore(from.pop());dirty=true;render();}
    finally{busy=false;}
  }
  function addLayer(props){
    return change(()=>{
      selected={start:frame,end:duration(p)-1,mask:'none',blend:'normal',keys:[],...props};
      p.layers.push(selected);tab='edit';
    });
  }
  function choose(accept,fn){
    const source=element('input');source.type='file';source.accept=accept;
    source.onchange=guard(async()=>{
      const file=source.files[0];
      if(!file)return;
      if(file.size>64*1024*1024)throw Error('单个素材不能超过 64 MiB');
      const bytes=new Uint8Array(await file.arrayBuffer());
      return fn(bytes,file.name);
    });
    source.click();
  }
  const imageTypes='image/png,image/jpeg,image/webp';
  function insert(values){
    const pos=local(),keys=selected.keys;
    const key=keys.find(k=>k.frame===pos);
    if(key)Object.assign(key,values);
    else{keys.push({frame:pos,...values});keys.sort((a,b)=>a.frame-b.frame);}
  }
  function inspector(){
    const item=selected;
    if(tab==='output'){
      group('导出动画');
      let type='mp4',start=1,end=duration(p),bitrate=p.profile==='interlace'?40000000:22000000;
      const format=select('格式',['MP4','WebM','PNG 序列'],['mp4','webm','png'],type,v=>type=v);
      const quality=select('视频码率',['节省空间 12 Mbps','标准 22 Mbps','精细纹理 40 Mbps'],
        [12000000,22000000,40000000],bitrate,v=>bitrate=Number(v));
      format.addEventListener('change',()=>quality.disabled=type==='png');
      input('开始帧',start,v=>start=v,'number',1,end);
      input('结束帧',end,v=>end=v,'number',1,end);
      panel.append(element('p',p.width+' × '+p.height+'　'+p.fps+' fps'));
      actionRow(button('返回',()=>{tab='edit';render();}),button('开始导出',()=>output(type,start-1,end-1,bitrate),'primary'));
      return;
    }
    if(tab==='settings'){
      group('合成');
      input('工程名称',p.name,v=>change(()=>p.name=v.trim()||'未命名合成')).maxLength=120;
      if(p.profile==='layers'){
        input('时长（帧）',p.length,v=>change(()=>p.length=v),'number',1,100000);
        input('背景',p.background,v=>change(()=>p.background=v),'color');
      }
      group('音频');
      if(assets.music){
        panel.append(element('p',p.sound));
        input('音量 %',Math.round(p.volume*100),v=>change(()=>p.volume=v/100),'number',0,200);
      }
      actionRow(button(assets.music?'替换配乐':'添加配乐',()=>choose('audio/*',(data,name)=>change(()=>{
        assets.music=data;p.sound=name;
      }))));
      if(assets.license)panel.append(element('p',new TextDecoder().decode(assets.license)));
      return;
    }
    if(tab==='sources'){
      group('替换素材');
      for(const [k,name] of Object.entries(sourceLabels)){
        if(assets[k])field(name,button('替换',()=>choose(imageTypes,b=>change(()=>assets[k]=b))));
      }
      for(const l of p.layers)if(l.asset)field(l.name,button('替换',()=>choose(imageTypes,b=>change(()=>{
        const old=l.asset;l.asset='img_'+crypto.randomUUID();assets[l.asset]=b;delete assets[old];
      }))));
      if(!panel.querySelector('label'))panel.append(element('p','使用时间轴上方的「＋ 图片」添加素材。'));
      if(assets.credits){
        const info=element('details');
        info.append(element('summary','素材来源'),element('p',new TextDecoder().decode(assets.credits)));
        panel.append(info);
      }
      return;
    }
    if(!item){panel.append(element('p','添加文字或图片，在不同帧调整位置、旋转和缩放。'));return;}
    const shot=isShot(),items=shot?p.shots:p.layers,index=items.indexOf(item);
    group(shot?'镜头':'叠加层');
    input('名称',item.name,v=>change(()=>item.name=v.trim()||item.name)).maxLength=120;
    function move(d){
      return change(()=>{
        const n=clamp(index+d,0,items.length-1);
        items.splice(index,1);items.splice(n,0,item);frame=startOf(item);
      });
    }
    actionRow(button(item.hidden?'显示':'隐藏',()=>change(()=>item.hidden=!item.hidden)),
      button(shot?'前移':'下移',()=>move(-1)),button(shot?'后移':'上移',()=>move(1)),
      button('移除',()=>change(()=>{
        if(shot&&items.length===1)throw Error('至少保留一个镜头');
        items.splice(index,1);selected=items[Math.min(index,items.length-1)]??p.shots[0];
        if(item.asset)delete assets[item.asset];
      })));
    if(shot){
      input('时长（帧）',item.duration,v=>change(()=>{
        for(const k of item.keys)k.frame=Math.round(k.frame*(v-1)/Math.max(1,item.duration-1));
        item.keys=item.keys.filter((k,i,a)=>!i||k.frame!==a[i-1].frame);
        item.duration=v;
      }),'number',1,100000);
      if(index)select('入场',titles,transitions,item.transition,v=>change(()=>item.transition=v));
      input('版画质感 %',Math.round(item.ink*100),v=>change(()=>item.ink=v/100),'number',0,100);
      if(item.mode===630||item.mode===540){
        group('片尾排版');
        p.titles.forEach((line,i)=>input(i?'英文':'中文',line,v=>change(()=>{p.titles[i]=v;p.typeset=true;})));
        if(p.typeset)actionRow(button('使用原版字稿',()=>change(()=>p.typeset=false)));
      }
    }else{
      if(!item.asset){
        input('文字',item.text,v=>change(()=>item.text=v));
        input('颜色',item.color,v=>change(()=>item.color=v),'color');
      }
      input('起始帧',item.start+1,v=>change(()=>item.start=v-1),'number',1,item.end+1);
      input('结束帧',item.end+1,v=>change(()=>item.end=v-1),'number',item.start+1,100000);
      select('混合模式',['正常','滤色','正片叠底','叠加'],['normal','screen','multiply','overlay'],item.blend,v=>change(()=>item.blend=v));
      select('动态蒙版',['无','水平擦入','圆形展开'],['none','wipe','circle'],item.mask,v=>change(()=>item.mask=v));
    }
    const values=sampleKeys(item,local());
    group('关键帧');
    const current=item.keys.some(k=>k.frame===local());
    actionRow(button(current?'◇ 删除关键帧':'◆ 插入关键帧',()=>change(()=>{
      if(current)item.keys=item.keys.filter(k=>k.frame!==local());
      else insert(values);
    })),button(item.linear?'线性':'平滑',()=>change(()=>item.linear=!item.linear)));
    const channels=['x','y','scale','rotation','opacity'];
    if([270,315,326,380,450].includes(item.mode))channels.push('yaw','tilt','split','scatter');
    if(item.mode===450)channels.push('fold');
    if(item.mode===540)channels.push('wave');
    for(const k of channels){
      const [lo,hi]=parameters[k];
      input(labels[k],Number(values[k].toFixed(3)),v=>change(()=>insert({...values,[k]:v})),'number',lo,hi,'any');
    }
    panel.append(element('p','调整参数会在当前帧插入关键帧。位置以画幅为单位。'));
  }
  function timeline(){
    const ruler=$('ruler'),tracks=$('tracks'),total=duration(p);
    $('timeline').style.width=100*zoom+'%';
    ruler.replaceChildren();tracks.replaceChildren();
    const tick=Math.max(1,Math.ceil(total/Math.max(1,$('scroll').clientWidth*zoom/80)/p.fps))*p.fps;
    for(let f=0;f<total;f+=tick){
      const mark=element('span',(f/p.fps)+'s');
      mark.style.left=f*100/total+'%';ruler.append(mark);
    }
    function lane(item,start,end,row){
      const node=element('button',item.name,'clip');
      node.type='button';node.dataset.track='true';
      node.title=item.name+'　'+(start+1)+' – '+(end+1);
      node.style.left=start*100/total+'%';
      node.style.width=(end-start+1)*100/total+'%';
      node.classList.toggle('selected',item===selected);
      if(item.hidden)node.classList.add('muted');
      for(const k of item.keys){
        const pin=element('b','◆');
        pin.style.left=k.frame*100/(end-start+1)+'%';node.append(pin);
      }
      node.onpointerdown=e=>{if(!busy&&!e.button){selected=item;tab='edit';}};
      node.onclick=guard(e=>{if(!e.detail){selected=item;tab='edit';stopAt(start);}});
      row.append(node);
    }
    for(const l of [...p.layers].reverse()){
      const row=element('div',undefined,'lane image');
      lane(l,l.start,l.end,row);tracks.append(row);
    }
    if(p.shots.length){
      const row=element('div',undefined,'lane');
      for(const {shot,start,end} of layout(p))lane(shot,start,end,row);
      tracks.append(row);
    }
    if(engine.peaks){
      const wave=element('canvas');wave.width=2048;wave.height=48;
      const ctx=wave.getContext('2d');ctx.fillStyle='#7bc8ab';
      engine.peaks.forEach((v,i)=>ctx.fillRect(i,24-v*24,1,Math.max(1,v*48)));
      wave.style.width=100*engine.audioFrames/total+'%';
      wave.title=p.sound;tracks.append(wave);
    }
  }
  function scrub(e){
    if(busy)return;
    const rect=$('timeline').getBoundingClientRect();
    stopAt(Math.floor((e.clientX-rect.left)*duration(p)/rect.width));
  }
  $('timeline').onpointerdown=e=>{
    if(e.button||busy)return;
    $('timeline').setPointerCapture(e.pointerId);
    scrub(e);
  };
  $('timeline').onpointermove=e=>{if($('timeline').hasPointerCapture(e.pointerId))scrub(e);};
  function setZoom(factor){
    const scroll=$('scroll'),x=frame/duration(p);
    zoom=clamp(factor,1,16);timeline();
    scroll.scrollLeft=scroll.scrollWidth*x-scroll.clientWidth/2;
  }
  function play(){
    if(playing){stopAt(frame);return;}
    if(frame===duration(p)-1)frame=0;
    const began=performance.now(),base=frame;
    playing=true;$('play').textContent='Ⅱ';
    engine.play(frame,began).catch(fail);
    const tick=()=>{
      if(!playing)return;
      try{
        const n=base+Math.floor((performance.now()-began)*p.fps/1000);
        if(n>=duration(p))return stopAt(duration(p)-1);
        if(n!==frame){frame=n;refreshTime();}
        raf=requestAnimationFrame(tick);
      }catch(e){fail(e);}
    };
    tick();
  }
  function lock(value){
    busy=value;
    for(const el of root.querySelectorAll('header,aside,nav,#timeline'))el.inert=value;
  }
  async function save(){
    stop();lock(true);status('正在打包工程…');
    try{
      validateComposition(p,assets);
      const bytes=await encodeComposition(p,assets,zipSync);
      const a=element('a');
      a.href=URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));
      a.download=p.name+'.arcd';root.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      dirty=false;render();status('已请求下载工程副本，请确认文件已保存');
    }finally{lock(false);}
  }
  async function output(type,start,end,bitrate){
    stop();lock(true);cancel=false;
    const abort=element('button','停止导出');
    abort.onclick=()=>{cancel=true;};
    const hint=$('hint');hint.hidden=true;hint.after(abort);
    try{
      await engine.exportVideo({type,start,end,bitrate,cancelled:()=>cancel,progress:(i,n)=>{
        status('正在导出 '+i+' / '+n+'　'+Math.floor(i*100/n)+'%');
      }});
      status('已完成导出');
    }finally{lock(false);abort.remove();hint.hidden=false;}
  }
  function exit(){
    stop();
    if(!dirty||window.confirm('尚有未保存的修改，确定关闭合成吗？'))dialog.close();
  }
  const actions={
    first:()=>stopAt(0),prev:()=>stopAt(frame-1),next:()=>stopAt(frame+1),play,
    undo:()=>undo(history,future),redo:()=>undo(future,history),exit,save,
    plus:()=>setZoom(zoom*1.5),minus:()=>setZoom(zoom/1.5),fit:()=>setZoom(1),
    addText:()=>addLayer({name:'文字',text:'文字',color:'#ffffff'}),
    addImage:()=>choose(imageTypes,(bytes,name)=>{
      const asset='img_'+crypto.randomUUID();
      return change(()=>{
        assets[asset]=bytes;
        selected={start:frame,end:duration(p)-1,name:name.slice(0,120),asset,mask:'none',blend:'normal',keys:[]};
        p.layers.push(selected);tab='edit';
      });
    })
  };
  for(const [key,mode] of Object.entries({edit:'edit',settings:'settings',sources:'sources',sound:'settings',export:'output'}))
    actions[key]=()=>{stop();tab=mode;panel.scrollTop=0;render();};
  for(const [key,fn] of Object.entries(actions))$(key).onclick=guard(fn);
  $('frame').onchange=guard(()=>stopAt(Number($('frame').value)-1));
  const onKey=e=>{
    if(!dialog.open)return;
    const target=e.composedPath()[0];
    if(target.tagName==='INPUT'&&e.key==='Enter'&&!e.isComposing){
      e.preventDefault();e.stopPropagation();target.blur();return;
    }
    const input=['INPUT','TEXTAREA','SELECT'].includes(target.tagName);
    const ctrl=e.ctrlKey||e.metaKey;
    const fn=ctrl&&e.code==='KeyS'?save:input?null:ctrl&&e.code==='KeyZ'?e.shiftKey?actions.redo:actions.undo:
      ({Space:play,ArrowLeft:actions.prev,ArrowRight:actions.next,Home:actions.first,
        KeyI:()=>selected&&change(()=>insert(sampleKeys(selected,local())))})[e.code];
    if(fn){
      e.preventDefault();e.stopPropagation();
      if(input&&fn===save){target.blur();setTimeout(guard(save),0);}
      else void guard(fn)();
    }
  };
  const warn=e=>{if(dirty||busy){e.preventDefault();e.returnValue='';}};
  dialog.oncancel=e=>{e.preventDefault();if(!busy)exit();};
  dialog.onclose=()=>{
    stop();engine.dispose();window.removeEventListener('keydown',onKey,true);
    window.removeEventListener('beforeunload',warn);dialog.remove();
  };
  window.addEventListener('keydown',onKey,true);
  window.addEventListener('beforeunload',warn);
  document.body.append(dialog);dialog.showModal();
  try{render();}catch(e){dialog.close();throw e;}
}
