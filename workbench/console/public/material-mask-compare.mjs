import {requestMaterial} from './material-preview-requests.mjs';
import {renderChannel} from './paint-live-raster.mjs';
import {channelSpecs} from './paint-channels.mjs';

// Both renders are transient operations at a single revision. The slider
// just clips the upper canvas, so dragging never queues more renders.
export async function compareMaterialMask(doc,layer){
  const dialog=document.createElement('dialog'),controller=new AbortController();
  dialog.className='paint-form-dialog mask-comparison';
  dialog.setAttribute('aria-label','蒙版对比');
  dialog.innerHTML=`<header><h2>蒙版对比</h2><button type="button">关闭</button></header>
    <div class="paint-form-content">
      <strong></strong>
      <div class="mask-compare-channels"></div>
      <div class="mask-compare-split">
        <canvas width="512" height="512" aria-label="停用蒙版"></canvas>
        <canvas width="512" height="512" aria-label="启用蒙版"></canvas>
        <input type="range" data-native-range min="0" max="100" value="50" aria-label="对比分界">
      </div>
      <output role="status">正在生成对比预览…</output>
    </div>`;
  const stage=dialog.querySelector('.mask-compare-split'),slider=stage.querySelector('input');
  const status=dialog.querySelector('output'),channels=dialog.querySelector('.mask-compare-channels');
  dialog.querySelector('strong').textContent=layer.name;
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.onclose=()=>{controller.abort();dialog.remove();};
  slider.oninput=()=>stage.style.setProperty('--divider',slider.value+'%');
  document.body.append(dialog);
  dialog.showModal();
  async function render(maskEnabled){
    const body={revision:doc.revision,textureSet:doc.textureSetName,resolution:512,format:'pbr8',uvGuide:true,
      operation:{op:'update',id:layer.id,patch:{maskEnabled}}};
    const res=await requestMaterial('/api/projects/'+doc.id+'/paint/live',{method:'POST',signal:controller.signal,
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!res.ok||res.status===204)throw Error('预览不可用，请确认图层未锁定且工程未变化');
    return new Uint8Array(await res.arrayBuffer());
  }
  try{
    const buffers=await Promise.all([render(false),render(true)]);
    const show=key=>{
      for(const button of channels.children)button.setAttribute('aria-pressed',String(button.dataset.key===key));
      stage.querySelectorAll('canvas').forEach((canvas,i)=>{
        const rgba=renderChannel(buffers[i],512,key);
        canvas.getContext('2d').putImageData(new ImageData(rgba,512,512),0,0);
      });
      status.textContent='左侧停用蒙版 · 右侧启用蒙版　拖动分界线对比';
    };
    for(const [key,spec] of Object.entries(channelSpecs)){
      if(layer.channels&&!layer.channels[key])continue;
      const button=document.createElement('button');
      button.type='button';button.dataset.key=key;button.textContent=spec.name;
      button.onclick=()=>show(key);
      channels.append(button);
    }
    show(channels.firstChild?.dataset.key||'color');
  }catch(error){
    if(!controller.signal.aborted)status.textContent=error.message;
  }
}
