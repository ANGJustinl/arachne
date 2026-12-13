import {requestMaterial} from './material-preview-requests.mjs';
import {renderChannel} from './paint-live-raster.mjs';
import {liveChannelFormat,rasterLiveChannel} from './uv-selection-geometry.mjs';
import {formatMeasure,sameRegion} from './marking-layer.mjs';

const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
const rectPoints=([l,t,r,b])=>[[l,t],[r,t],[r,b],[l,b]];
const full=[0,0,1,1];
const ink='#ffad60',guide='#8cc1ff';
const shift=(a,b)=>a.map((n,i)=>n-b[i]);
const inside=([x,y],[l,t,r,b])=>x>=l&&x<=r&&y>=t&&y<=b;
const box=[[-1,0],[0,-1],[1,0],[0,1]];

// Keep one strip instead of retaining a second 240 MiB PBR frame in the UI.
async function readBackdrop(stream){
  const side=4096,rows=32,stride=15;
  const reader=stream.getReader(),tile=new Uint8Array(rows*side*stride);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=side;
  const ctx=canvas.getContext('2d'),strip=ctx.createImageData(side,rows);
  const [offset,components,fill]=liveChannelFormat('color',false);
  let top=0,used=0;
  try{
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      let start=0;
      while(start<value.length){
        if(top===side)throw Error('底图尺寸无效');
        const n=Math.min(tile.length-used,value.length-start);
        tile.set(value.subarray(start,start+n),used);used+=n;start+=n;
        if(used===tile.length){
          rasterLiveChannel(strip.data,tile,stride,0,rows*side,offset,components,fill,0,0);
          ctx.putImageData(strip,0,top);top+=rows;used=0;
        }
      }
    }
    if(top!==side)throw Error('底图数据不完整');
    return canvas;
  }catch(e){await reader.cancel().catch(()=>{});throw e;}
  finally{reader.releaseLock();}
}

export function findPanel(islands,point,triangle){
  // A model hit must belong to this bounding rectangle. When UV bounds are
  // nested, prefer the smallest match and never silently pick another slot.
  return islands.findLast(({region})=>inside(point,region)&&(!triangle||
    triangle.every(([x,y])=>inside([x,y],region.map((v,i)=>v+(i<2?-1:1)*1e-6)))));
}

function drawPath(ctx,points,at){
  for(const [i,p] of points.entries()){
    const [x,y]=at(p);
    if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
  }
  ctx.closePath();
}
function fill(ctx,regions,at,color){
  ctx.fillStyle=color;
  for(const region of regions){
    ctx.beginPath();
    for(const ring of region)drawPath(ctx,ring,at);
    ctx.fill('evenodd');
  }
}
function formatSize(size,unit){
  return size.map(v=>formatMeasure(v,2)).join(' × ')+' '+unit;
}

// The texture under the flat proof follows the two real triangle mappings.
function drawPaper(ctx,texture,info,at,physical){
  const [x,y]=at([0,0]),[r,b]=at([1,1]);
  ctx.fillStyle='#d4d3cc';ctx.fillRect(x,y,r-x,b-y);
  if(!texture)return;
  const {surface}=info,[l,t,u,v]=physical&&surface?surface.rect:info.region;
  const source=[l*texture.width,t*texture.height,(u-l)*texture.width,(v-t)*texture.height];
  ctx.save();
  ctx.beginPath();ctx.rect(x,y,r-x,b-y);ctx.clip();
  if(!physical||!surface){
    ctx.drawImage(texture,...source,x,y,r-x,b-y);
  }else{
    const points=surface.corners.map(at);
    for(const i of [1-surface.diagonal,3-surface.diagonal]){
      const a=points[i],p=points[i^1],q=points[3-i];
      ctx.save();
      ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...p);ctx.lineTo(...q);ctx.closePath();ctx.clip();
      ctx.transform(p[0]-a[0],p[1]-a[1],q[0]-a[0],q[1]-a[1],...a);
      if(i===1||i===2){ctx.translate(1,0);ctx.scale(-1,1);}
      if(i>=2){ctx.translate(0,1);ctx.scale(1,-1);}
      ctx.drawImage(texture,...source,0,0,1,1);
      ctx.restore();
    }
  }
  ctx.restore();
}

export function createMarkingPreview({root,project,doc,slot,layer,signal,pick,move,viewChanged,notice}){
  const stage=root.querySelector('.mk-stage'),canvas=stage.querySelector('canvas');
  const model=root.querySelector('.mk-model'),context=canvas.getContext('2d');
  const hint=root.querySelector('.mk-hint'),views=[...root.querySelectorAll('[data-view]')];
  const primary=slot===doc.source.material,stack=primary?(doc.pendingTextureSet?null:doc.paint):doc.paint.textureSets?.[slot];
  const canModel=!!stack&&doc.source.format==='glb';
  const ids={revision:doc.revision,textureSet:primary?doc.textureSetName:slot,resolution:512,format:'pbr8'};
  const path='/api/projects/'+doc.id+'/paint/live';
  let viewport,starting=false,ready=false,view,background,pixels,modelBase;
  let previewAbort,timer,hover,pan=[0,0],zoom=1,drag,frame,guideOn=true;
  let data={targets:[],islands:[],edits:[],current:0},lastDraft,lastColorKey,layout,draftSerial=0;
  const current=()=>data.targets[data.current];
  const pending=root.querySelector('.mk-pending');
  const detail=root.querySelector('[data-detail]');
  const message=text=>{pending.textContent=text;pending.hidden=!text;};
  const schedule=()=>{
    if(frame||signal.aborted||view==='model')return;
    frame=requestAnimationFrame(()=>{frame=0;draw();});
  };
  function reset(){
    pan=[0,0];zoom=1;hover=null;
    if(view==='model')viewport?.fit();
    schedule();
  }
  function setView(next){
    if(next==='model'&&!canModel)next='uv';
    if(next==='flat'&&!current())next='uv';
    view=next;
    root.dataset.view=view;
    for(const b of views){
      b.setAttribute('aria-pressed',String(b.dataset.view===view));
      b.disabled=b.dataset.view==='model'&&!canModel||b.dataset.view==='flat'&&!current();
    }
    model.hidden=view!=='model';canvas.hidden=!model.hidden;
    root.querySelector('[data-guides]').hidden=!model.hidden;
    root.querySelector('[data-frame]').hidden=view!=='uv';
    detail.hidden=view==='model'||!stack;
    hint.textContent=view==='model'?'单击选择表面  ·  中键旋转  ·  滚轮缩放':
      view==='flat'?'拖动图形调整位置  ·  方向键微调  ·  Shift 加速':'单击选择 UV 岛  ·  拖动框选  ·  中键平移  ·  滚轮缩放';
    drag=null;pan=[0,0];zoom=1;hover=null;
    viewport?.setActive(view==='model');
    if(view==='model'){void startModel();preview();}
    else {message('');schedule();}
    viewChanged?.(view);
  }
  function frameSelected(){
    const target=current();if(!target||view!=='uv')return;
    const [l,t,r,b]=target.region;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    const side=Math.min(w,h)-44;
    zoom=clamp(.82*Math.min(w/(r-l),h/(b-t))/side,1,80);
    pan=[(1-l-r)*side*zoom/2,(1-t-b)*side*zoom/2];
    schedule();
  }

  async function request(extra,abort=signal){
    const init={method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...ids,...extra}),signal:abort};
    const result=await (extra.resolution===4096?fetch(path,init):requestMaterial(path,init,2));
    if(!result.ok)throw Error((await result.json()).error||'无法加载贴图');
    if(result.status===204)throw Error('工程已更新，请重新打开参数化图形');
    return result;
  }
  async function live(extra,abort){
    const raw=new Uint8Array(await (await request(extra,abort)).arrayBuffer());
    if(raw.length!==512*512*15)throw Error('未收到完整的材质预览');
    return raw;
  }
  function completeDetail(){
    detail.disabled=true;detail.title='正在使用 4K 底图';detail.textContent='4K';
    detail.setAttribute('aria-pressed','true');
  }
  function baseTexture(bytes,size){
    if(signal.aborted||background?.width>=size)return;
    background=document.createElement('canvas');
    background.width=background.height=size;
    const ctx=background.getContext('2d'),strip=ctx.createImageData(size,128);
    for(let top=0;top<size;top+=128){
      renderChannel(bytes,size,'color',strip.data,top*size);
      ctx.putImageData(strip,0,top);
    }
    if(size===4096)completeDetail();
    schedule();
  }
  // Reuse an existing full-resolution foreground frame when possible.
  const saved=frame=>primary&&frame?.request?.id===doc.id&&frame.request.revision===doc.revision&&
    !frame.request.operation&&!frame.request.inspectMask&&!frame.request.isolatedLayer&&frame.request.textureSet===doc.textureSetName;
  const unsubscribe=project.subscribe(({kind})=>{
    const frame=project.frame;
    if(kind==='frame'&&!layer&&!detail.disabled&&saved(frame)&&frame.request.size===4096)
      baseTexture(frame.pixels,4096);
  });
  const hiddenLayer=layer?{operation:{op:'update',id:layer.id,patch:{opacity:0}}}:{};
  detail.onclick=async()=>{
    detail.disabled=true;detail.textContent='…';
    try{
      const result=await request({...hiddenLayer,resolution:4096});
      const next=await readBackdrop(result.body);
      if(signal.aborted)return;
      background=next;completeDetail();schedule();
    }catch(error){
      if(signal.aborted)return;
      detail.disabled=false;detail.textContent='4K';notice('4K 底图 · '+error.message);
    }
  };
  async function base(){
    if(!stack)return;
    const frame=project.frame;
    if(saved(frame)){
      if(frame.request.size===512)modelBase=frame;
      if(!layer)baseTexture(frame.pixels,frame.request.size);
    }
    // Omit the original when repositioning, so the old mark doesn't show
    // through the draft. Only fetch high resolution on explicit request.
    if(layer||!(background?.width>=512)){
      const bytes=await live(hiddenLayer);
      if(signal.aborted)return;
      baseTexture(bytes,512);
      if(primary&&!layer)modelBase={pixels:bytes,request:{size:512}};
    }
    if(ready&&!pixels)showBase();
  }
  function showBase(){
    if(!ready)return;
    if(modelBase)viewport.showLivePaint(modelBase.pixels,modelBase.request.size,null,{revision:doc.revision});
    if(!primary)viewport.previewSlotEdit(null);
  }
  async function startModel(){
    if(starting||ready||signal.aborted)return;
    starting=true;message('载入模型…');
    try{
      const {createViewport}=await import('./viewport3d.mjs');
      if(signal.aborted)return;
      viewport=createViewport({host:model,localUI:true,onStatus(text,type){
        if(!signal.aborted&&type==='error')notice(text);
      }});
      viewport.setActive(view==='model');
      await viewport.loadProject(doc);
      if(signal.aborted)return;
      if(model.dataset.state!=='ready')throw Error('模型预览暂不可用，已切换至 UV 贴图');
      viewport.setOverlays(false);
      if(!modelBase){
        modelBase={pixels:await live({textureSet:undefined}),request:{size:512}};
        if(signal.aborted)return;
      }
      ready=true;message('');showBase();preview();
    }catch(error){
      if(!signal.aborted){
        if(view==='model')setView('uv');
        notice(error.message);
      }
      viewport?.dispose();viewport=null;
    }finally{starting=false;}
  }
  function preview(){
    clearTimeout(timer);
    previewAbort?.abort();
    const serial=++draftSerial;
    if(!ready||view!=='model'||signal.aborted)return;
    const {edits}=data;
    const key=JSON.stringify(edits);
    if(!edits.length){pixels=null;lastDraft=null;showBase();message('');return;}
    if(key===lastDraft){message('');return;}
    message('更新预览…');
    timer=setTimeout(async()=>{
      if(!primary){
        viewport.previewSlotEdit(edits.map(edit=>({op:'textureSet',name:slot,edit})));
        lastDraft=key;message('');return;
      }
      const controller=previewAbort=new AbortController();
      try{
        const raw=await live({operations:edits},controller.signal);
        if(signal.aborted||serial!==draftSerial)return;
        pixels=raw;
        viewport.showLivePaint(raw,512,null,{revision:doc.revision,draft:true});
        lastDraft=key;message('');
      }catch(error){
        if(controller.signal.aborted||signal.aborted)return;
        message('');notice('模型预览 · '+error.message);
      }
    },155);
  }
  function draw(){
    if(view==='model'||signal.aborted)return;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(w<10||h<10)return;
    const d=Math.min(2.5,window.devicePixelRatio||1);
    if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){
      canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
    }
    const ctx=context,target=current(),flat=view==='flat';
    ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h);
    const size=flat?target?.plan?.panel??target?.mm??target?.px??[1,1]:[1,1];
    const scale=flat?Math.max(.0000001,Math.min((w-120)/size[0],(h-106)/size[1])):Math.max(1,Math.min(w,h)-44);
    const [width,height]=size.map(x=>x*scale*zoom);
    const l=(w-width)/2+pan[0],t=(h-height)/2+pan[1];
    const at=([x,y])=>[l+width*x,t+height*y];
    layout={l,t,width,height,w,h};
    const line=(points,color,dash=[],closed=true,thickness=1)=>{
      ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=thickness;ctx.setLineDash(dash);
      if(closed)drawPath(ctx,points,at);
      else points.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](...at(p)));
      ctx.stroke();ctx.setLineDash([]);
    };
    function label(text,x,y,color='#ccc',bg='#1c1c1cee'){
      ctx.font='12px "Sarasa UI SC",sans-serif';
      ctx.textAlign='center';ctx.textBaseline='middle';
      const width=ctx.measureText(text).width+12;
      ctx.fillStyle=bg;ctx.beginPath();ctx.roundRect(x-width/2,y-10,width,20,4);ctx.fill();
      ctx.fillStyle=color;ctx.fillText(text,x,y);
    }
    if(flat&&target){
      const plan=target.plan;
      drawPaper(ctx,background,target,at,plan?plan.unit==='mm':!!target.mm);
      if(plan){
        fill(ctx,plan.design,at,data.color);
        if(guideOn){
          line([[0,.5],[1,.5]],'#19191966',[4,5],false);
          line([[.5,0],[.5,1]],'#19191966',[4,5],false);
          const [a,b,c,e]=plan.edges.map((n,i)=>n/size[i%2]);
          const extent=[a,b,1-c,1-e];
          line(rectPoints(extent),'#fff9',[3,4]);
          const center=[(extent[0]+extent[2])/2,(extent[1]+extent[3])/2];
          for(let i=0;i<4;i++){
            const axis=i%2,p=[...center],q=[...center];
            p[axis]=extent[i];q[axis]=i<2?0:1;
            line([p,q],'#141414bb',[2,3],false);
            const [x,y]=at(q);
            label(formatMeasure(plan.edges[i]),x+box[i][0]*26,y+box[i][1]*17);
          }
        }
        label(formatSize(plan.size,plan.unit),w/2,19,'#e5e5e5');
      }
    }else{
      ctx.fillStyle='#353535';ctx.fillRect(l,t,width,height);
      if(background)ctx.drawImage(background,l,t,width,height);
      if(guideOn){
        for(const island of data.islands)line(rectPoints(island.region),'#1116');
        if(hover)line(rectPoints(hover.region),guide,[],true,2);
      }
      for(const [i,target] of data.targets.entries()){
        const {stroke,paper}=target.plan||{};
        if(stroke)fill(ctx,stroke.regions??[[stroke.polygon]],at,data.color);
        if(guideOn||!stroke){
          line(rectPoints(target.region),i===data.current?ink:guide,[],true,1.6);
          if(paper&&target.surface)line(paper,'#eee',[4,3]);
          if(data.targets.length>1){
            const [x,y]=at(target.region);label(String(i+1),x+9,y+9,'#171717',i===data.current?ink:guide);
          }
        }
      }
      if(drag?.region)line(rectPoints(drag.region),'#fff',[4,3]);
      if(hover?.label&&guideOn&&!drag)label(hover.label,w/2,19);
    }
  }
  const xy=e=>{const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
  const local=([x,y])=>[(x-layout.l)/layout.width,(y-layout.t)/layout.height];
  canvas.onwheel=e=>{
    if(!layout)return;
    e.preventDefault();
    const before=zoom,point=xy(e);
    zoom=clamp(before*Math.exp(-e.deltaY*.0017),.65,80);
    pan=pan.map((v,i)=>v+(point[i]-(i?layout.h:layout.w)/2-v)*(1-zoom/before));schedule();
  };
  canvas.onpointerdown=e=>{
    if(!layout||e.button>1||drag)return;
    e.preventDefault();canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);
    const start=xy(e),uv=local(start);
    drag={start,uv,pan,panOnly:e.button===1||e.altKey,pointer:e.pointerId,add:e.shiftKey};
    if(view==='flat'&&!drag.panOnly)drag.base=move();
  };
  canvas.onpointermove=e=>{
    if(!layout)return;
    const pos=xy(e),uv=local(pos);
    if(!drag){
      const next=view==='uv'&&findPanel(data.islands,uv);
      if(next!==hover){hover=next;schedule();}
      return;
    }
    if(e.pointerId!==drag.pointer)return;
    const delta=shift(pos,drag.start);
    if(drag.panOnly)pan=drag.pan.map((n,i)=>n+delta[i]);
    else if(view==='flat'&&drag.base)move(drag.base,shift(uv,drag.uv),e.shiftKey);
    else if(view==='uv'&&Math.hypot(...delta)>4){
      drag.region=[Math.min(uv[0],drag.uv[0]),Math.min(uv[1],drag.uv[1]),
        Math.max(uv[0],drag.uv[0]),Math.max(uv[1],drag.uv[1])].map(v=>clamp(v,0,1));
    }
    schedule();
  };
  canvas.onpointerup=e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    const {region,uv,panOnly,add}=drag;drag=null;
    if(!panOnly&&view==='uv'){
      const target=region?{region,label:'框选区域'}:findPanel(data.islands,uv);
      if(target)pick(target,add);else notice('未选中 UV 岛，也可以拖动框选区域');
    }
    schedule();
  };
  canvas.onlostpointercapture=()=>{drag=null;schedule();};
  canvas.onpointerleave=()=>{hover=null;schedule();};
  canvas.onkeydown=e=>{
    if(e.key==='Home'){e.preventDefault();reset();return;}
    if(view==='uv'&&e.key.toLowerCase()==='f'){e.preventDefault();frameSelected();return;}
    const axis=['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'].indexOf(e.key);
    if(axis<0||view!=='flat')return;
    e.preventDefault();const base=move();
    if(base)move(base,box[axis].map((n,i)=>n*(e.shiftKey?10:1)/base.span[i]));
  };
  let down;
  model.addEventListener('pointerdown',e=>{if(e.button===0)down=[e.clientX,e.clientY];},true);
  model.addEventListener('pointerup',e=>{
    if(e.button!==0||!down||!ready)return;
    const start=down;down=null;
    if(Math.hypot(...shift([e.clientX,e.clientY],start))>4)return;
    const hit=viewport.pickTargetUV(e.clientX,e.clientY,true);
    if(!hit)return;
    const name=hit.sourceMaterial??doc.source.material;
    if(name!==slot){notice('点到「'+name+'」，请先切换纹理集，或点选「'+slot+'」');return;}
    const target=findPanel(data.islands,[hit.u,hit.v],hit.triangle);
    if(target)pick(target,e.shiftKey);
    else notice('该表面没有可选的 UV 岛，请在 UV 贴图中框选');
  },true);
  for(const b of views)b.onclick=()=>setView(b.dataset.view);
  root.querySelector('[data-fit]').onclick=reset;
  root.querySelector('[data-frame]').onclick=frameSelected;
  root.querySelector('[data-guides]').onclick=e=>{
    guideOn=!guideOn;e.currentTarget.setAttribute('aria-pressed',String(guideOn));schedule();
  };
  const resize=new ResizeObserver(schedule);resize.observe(canvas);
  signal.addEventListener('abort',()=>{
    previewAbort?.abort();clearTimeout(timer);cancelAnimationFrame(frame);resize.disconnect();viewport?.dispose();
    unsubscribe();background=null;pixels=null;modelBase=null;
  },{once:true});
  void base().catch(error=>{if(!signal.aborted)notice('贴图底图 · '+error.message);});
  return {setView,get view(){return view;},reset,frameSelected,update(next){
    const prior=current();data=next;
    if(view==='flat'&&!current())setView('uv');
    if(view==='flat'&&current()&&!sameRegion(prior?.region,current().region))reset();
    for(const b of views)if(b.dataset.view==='flat')b.disabled=!current();
    if(view==='model'){
      if(lastColorKey!==next.previewKey){lastColorKey=next.previewKey;preview();}
    }else schedule();
  }};
}
