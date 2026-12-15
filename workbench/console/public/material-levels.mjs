import {pbrStride} from './material-frame.mjs';
import {requestMaterial} from './material-preview-requests.mjs';
import {materialHistogram} from './uv-selection-geometry.mjs';
import {channelSpecs} from './paint-channels.mjs';

const scalar=['metallic','roughness','height','alpha','ao'];
const labels={color:'颜色 RGB',red:'红色 R',green:'绿色 G',blue:'蓝色 B'};
const rgb=Object.keys(labels);
export const levelLabel=(name='color')=>labels[name]||channelSpecs[name]?.name||name;
export function levelChannels(layer,current){
  return [...rgb,...scalar,'emission'].flatMap(key=>{
    const active=layer.channels?.[rgb.includes(key)?'color':key];
    return active||key===current?[[key,levelLabel(key)+(active?'':'（已关闭）')]]:[];
  });
}
export const anchorChannels=[['coverage','颜色覆盖范围'],['luminance','颜色亮度'],['mask','蒙版灰度'],
  ...scalar.map(key=>[key,levelLabel(key)])];

// Request the stack up to, but excluding, this effect. This is an isolated
// preview, so its histogram includes the blend against the project's base.
const cache=new Map();
function load(doc,layer,prop,index){
  const mask=prop==='maskEffects',key=JSON.stringify([doc.id,doc.revision,doc.source.material,layer.id,prop,index]);
  if(cache.has(key))return cache.get(key);
  const body={revision:doc.revision,textureSet:doc.textureSetName,resolution:256,format:'pbr8',uvGuide:true,
    operation:{op:'update',id:layer.id,patch:{[prop]:layer[prop].slice(0,index)}},
    ...(mask?{inspectMask:layer.id}:{isolatedLayer:layer.id})};
  const result=requestMaterial('/api/projects/'+doc.id+'/paint/live',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(async response=>{
    if(!response.ok||response.status===204)throw Error('直方图未更新');
    const buffer=await response.arrayBuffer();
    if(buffer.byteLength!==256*256*pbrStride)throw Error('预览尺寸无效');
    return buffer;
  }).catch(error=>{cache.delete(key);throw error;});
  if(cache.size>=6)cache.delete(cache.keys().next().value);
  cache.set(key,result);
  return result;
}
const componentOffsets={red:0,green:1,blue:2,mask:0};
function plot(canvas,buffer,channel,effect){
  const spec=channelSpecs[channel],count=spec?.type==='color'?3:1;
  const bins=materialHistogram(buffer,spec?.offset??componentOffsets[channel],count,spec?.srgb??rgb.includes(channel));
  const peak=Math.max(...bins);
  if(!peak)throw Error('当前 UV 没有可用采样');
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#393939';
  for(const x of [64,128,192])ctx.fillRect(x,0,1,80);
  ctx.fillStyle=({red:'#df7772',green:'#75bc8c',blue:'#72a0db'})[channel]||'#94a5b9';
  for(const [x,n] of bins.entries()){
    const h=77*Math.log1p(n)/Math.log1p(peak);
    ctx.fillRect(x,80-h,1,h);
  }
  ctx.strokeStyle='#efefef';ctx.lineWidth=1.2;ctx.beginPath();
  for(let i=0;i<256;i++){
    const t=Math.max(0,Math.min(1,(i/255-effect.black)/(effect.white-effect.black)));
    const v=(effect.outBlack??0)+((effect.outWhite??1)-(effect.outBlack??0))*t**(1/effect.gamma);
    ctx.lineTo(i,79-v*78);
  }
  ctx.stroke();
  canvas.dataset.ready='true';
}

export function levelsHistogram(doc,layer,prop,index){
  const effect=layer[prop][index],channel=prop==='maskEffects'?'mask':effect.channel||'color';
  const panel=document.createElement('div'),canvas=document.createElement('canvas'),title=document.createElement('small');
  panel.className='material-levels';
  title.textContent=(channel==='mask'?'蒙版':'图层独显')+' · 输入直方图';
  canvas.width=256;canvas.height=80;canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',title.textContent);
  panel.append(title,canvas);
  const observer=new IntersectionObserver(entries=>{
    if(!entries.some(e=>e.isIntersecting))return;
    observer.disconnect();
    load(doc,layer,prop,index).then(buffer=>{
      if(panel.isConnected)plot(canvas,buffer,channel,effect);
    }).catch(error=>{title.textContent=error.message;canvas.hidden=true;});
  });
  observer.observe(panel);
  return panel;
}
