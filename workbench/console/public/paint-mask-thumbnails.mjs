import {validMaterialStride} from './material-frame.mjs';
import {requestMaterial} from './material-preview-requests.mjs';
import {channelSpecs,liveStride} from './paint-channels.mjs';
import {renderChannel} from './paint-live-raster.mjs';
import {processThumbnailPreview} from './uv-selection-geometry.mjs';
const material=request=>processThumbnailPreview({material:request});
const geometryKeys=new WeakMap();
const thumbnailSize=128;

// Reuse the preview pixels. Hovering never submits a second render job.
function bindMagnifier(panel){
  let timer,preview,current;
  function hide(){
    clearTimeout(timer);
    preview?.remove();preview=null;current=null;
  }
  function show(canvas){
    if(!canvas.isConnected||!canvas.matches(':hover')||!canvas.dataset.drawnThumbnail)return;
    current=canvas;
    preview=document.createElement('div');preview.className='layer-preview-popup';
    const image=document.createElement('canvas'),label=document.createElement('strong'),info=document.createElement('small');
    image.width=image.height=thumbnailSize;
    image.getContext('2d').drawImage(canvas,0,0);
    const mask=canvas.closest('.layer-mask');
    label.textContent=canvas.closest('.layer-row').querySelector('.layer-title').textContent;
    info.textContent=mask?'蒙版 · Alt 单击查看 · Shift 启停':(channelSpecs[canvas.dataset.previewChannel]?.name||'颜色')+' · 拖动排序';
    preview.append(image,label,info);
    document.body.append(preview);
    const r=canvas.getBoundingClientRect(),w=preview.offsetWidth,h=preview.offsetHeight;
    preview.style.left=Math.max(4,r.left>w+10?r.left-w-8:Math.min(innerWidth-w-4,r.right+8))+'px';
    preview.style.top=Math.max(4,Math.min(innerHeight-h-4,(r.top+r.bottom-h)/2))+'px';
  }
  panel.addEventListener('pointerover',event=>{
    if(event.buttons||!event.target.matches('.layer-mask canvas,canvas[data-layer-preview]'))return;
    hide();
    timer=setTimeout(()=>show(event.target),320);
  });
  for(const type of ['pointerout','pointerdown','dragstart'])panel.addEventListener(type,hide);
  document.addEventListener('scroll',hide,{capture:true,passive:true});
  window.addEventListener('blur',hide);
  return canvas=>{
    if(current&&!current.isConnected)hide();
    if(canvas&&canvas.matches(':hover')&&!preview){
      clearTimeout(timer);timer=setTimeout(()=>show(canvas),320);
    }
  };
}

export function planMaterialThumbnails(doc,targets,schedule=false){
  if(!geometryKeys.has(doc))geometryKeys.set(doc,material({geometry:{
    files:doc.source.files,modeling:doc.modeling,surfaceBindings:doc.paint.surfaceBindings
  }}));
  const ids=new Set(targets.map(target=>target.id));
  const layers=doc.paint.layers.filter(layer=>ids.has(layer.id));
  const graphs=Object.fromEntries(layers.filter(layer=>layer.materialId)
    .map(({materialId})=>[materialId,doc.paint.materials?.[materialId]?.graph]));
  return material({plan:{project:doc.id,revision:doc.revision,geometry:geometryKeys.get(doc),layers,graphs,targets,schedule}});
}

export function createMaskThumbnails({context,canRun}){
  const pixelsByKey=new Map();let syncTimer=null,retryTimer=null,running=null,suspended=false;
  const panel=document.getElementById('layers'),scrollport=panel?.closest('.dock-content');
  const updateHover=bindMagnifier(panel);
  const nodes=()=>Array.from(panel?.querySelectorAll('.layer-mask canvas,.layer-thumb canvas[data-layer-preview]')||[]);
  const keyFor=canvas=>canvas.dataset.thumbnailKey||canvas.dataset.maskThumbnail;
  function applyCanvas(canvas,key,pixels,state){
    canvas.parentElement.dataset.thumbnailState=state;
    canvas.title=state==='failed'?'缩略图未更新；选择图层查看内容':'';
    if(pixels&&canvas.dataset.drawnThumbnail!==key){
      canvas.getContext('2d').putImageData(pixels,0,0);
      canvas.dataset.drawnThumbnail=key;
      updateHover(canvas);
    }
  }
  function apply(key,pixels,state){
    for(const canvas of nodes())if(keyFor(canvas)===key)applyCanvas(canvas,key,pixels,state);
  }
  function nearPanel(canvas,bounds){
    const rect=canvas.getBoundingClientRect();
    if(!rect.width||!rect.height)return false;
    const top=Math.max(0,bounds?.top??0),bottom=Math.min(innerHeight,bounds?.bottom??innerHeight);
    // The layer list scrolls within its dock. Preload one nearby row for scrolling.
    return rect.bottom>=top-32&&rect.top<=bottom+32;
  }
  function pause(){if(running){running.paused=true;running.controller.abort();}}
  async function pump(){
    if(suspended)return;
    clearTimeout(retryTimer);
    const next=material({take:{allowed:canRun()}});
    if(!next)return;
    if(next.wait){retryTimer=setTimeout(pump,150);return;}
    const item=next.item,{key}=item;
    const request=running={controller:new AbortController(),paused:false};
    let result='discarded';
    try{
      const doc=context();
      if(doc?.id!==item.project||doc.revision!==item.revision||!doc.paint.layers.some(l=>l.id===item.id))return;
      const response=await requestMaterial(`/api/projects/${item.project}/paint/live`,{method:'POST',signal:request.controller.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:item.revision,textureSet:doc.textureSetName,resolution:256,format:'pbr8',
          ...(item.mask?{inspectMask:item.id}:{isolatedLayer:item.id,rawLayer:true})})});
      // The project poll will schedule the new revision; no false error badge.
      if(response.status===204)return;
      if(!response.ok)throw Error('缩略图未更新');
      const pixels=new Uint8Array(await response.arrayBuffer());if(!validMaterialStride(liveStride(pixels,256)))throw Error('缩略图尺寸无效');
      const source=document.createElement('canvas');source.width=source.height=256;
      const sourceContext=source.getContext('2d'),image=sourceContext.createImageData(256,256);
      renderChannel(pixels,256,item.channel,image.data);
      sourceContext.putImageData(image,0,0);
      const small=document.createElement('canvas');small.width=small.height=thumbnailSize;
      const smallContext=small.getContext('2d');smallContext.drawImage(source,0,0,thumbnailSize,thumbnailSize);
      const thumbnail=smallContext.getImageData(0,0,thumbnailSize,thumbnailSize);
      pixelsByKey.set(key,thumbnail);
      result='ready';
      apply(key,thumbnail,'ready');
    }catch(error){
      if(error.name==='AbortError'){
        if(request.paused)result='paused';
      }else apply(key,null,'failed');
    }finally{
      const retired=material({finish:{key,result}});
      if(retired)pixelsByKey.delete(retired);
      running=null;
      void pump();
    }
  }
  function sync(){
    updateHover();
    if(suspended)return;
    clearTimeout(syncTimer);
    syncTimer=setTimeout(()=>{
      try{
        const doc=context();if(!doc){material('clear');pause();return;}
        const bounds=scrollport?.getBoundingClientRect(),visible=new Map(),targets=[];
        for(const canvas of nodes()){
          if(!nearPanel(canvas,bounds))continue;
          const id=canvas.closest('.layer-row').dataset.layerId,mask=!canvas.hasAttribute('data-layer-preview');
          const slot=(mask?'mask:':'layer:')+id;
          visible.set(slot,canvas);
          targets.push({id,mask,channel:canvas.dataset.layerPreview});
        }
        const {entries,cancel}=planMaterialThumbnails(doc,targets,true);
        for(const {id,mask,channel,key,ready} of entries){
          const canvas=visible.get((mask?'mask:':'layer:')+id);
          if(canvas.dataset.previewChannel!==channel&&canvas.dataset.drawnThumbnail){
            canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
            delete canvas.dataset.drawnThumbnail;
          }
          canvas.dataset.previewChannel=channel;
          canvas.dataset.thumbnailKey=key;
          if(mask)canvas.dataset.maskThumbnail=key;
          if(ready)applyCanvas(canvas,key,pixelsByKey.get(key),'ready');
          else canvas.parentElement.dataset.thumbnailState='loading';
        }
        if(cancel)running?.controller.abort();
        void pump();
      }catch{for(const canvas of nodes())canvas.parentElement.dataset.thumbnailState='failed';}
    },120);
  }
  document.addEventListener('scroll',sync,{capture:true,passive:true});
  // Hidden modeling docks have no visible thumbnail boxes. Schedule them again
  // when the layer panel appears or changes size, even without a new revision.
  if(panel){
    const observer=new ResizeObserver(sync);
    observer.observe(panel);
    if(scrollport)observer.observe(scrollport);
  }
  window.addEventListener('pagehide',()=>{
    suspended=true;
    material('clear');
    clearTimeout(syncTimer);
    clearTimeout(retryTimer);
    running?.controller.abort();
  });
  window.addEventListener('pageshow',()=>{suspended=false;sync();});
  return {sync,pause};
}
