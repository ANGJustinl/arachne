import {evaluateBrushGraph,materialThumbnail} from './paint-library.mjs';
import {workspaceIcons} from './workspace-icons.mjs';
import {compositionKey} from './text-input.mjs';
import {brushLibraryAsset,writeBrushLibraryPreview,writeMaterialSphere} from './uv-selection-geometry.mjs';

export function drawBrushPreview(canvas,settings,tip=null,texture=null){
  canvas.width=200;canvas.height=100;
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(canvas.width,canvas.height);
  writeBrushLibraryPreview(image.data,settings,tip,texture);
  ctx.putImageData(image,0,0);
}

function loadBrushPreview(url,tip){
  const image=new Image();
  return new Promise(resolve=>{
    image.onload=()=>{
      const canvas=document.createElement('canvas'),scale=Math.min(1,96/Math.max(image.naturalWidth,image.naturalHeight));
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const frame=ctx.getImageData(0,0,canvas.width,canvas.height);
      const pixels=brushLibraryAsset(frame.data,tip);
      resolve({width:canvas.width,height:canvas.height,pixels});
    };
    image.onerror=()=>resolve(null);
    image.src=url;
  });
}


function previewImage(url){
  const image=document.createElement('img');
  image.alt='';image.draggable=false;image.loading='lazy';image.decoding='async';image.src=url;
  return image;
}

// Resolve direct PBR inputs through reroutes. Keep complex procedural graphs
// on their swatch fallback rather than evaluating a full project per library tile.
function materialSphere(graph,assetUrl){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  canvas.width=canvas.height=128;
  canvas.className='library-sphere';canvas.setAttribute('aria-label','材质球预览');
  const frame=ctx.createImageData(128,128),maps=[null,null,null,null];
  const nodes=graph?.nodes??[],pbr=nodes.find(n=>n.type==='pbr'),params=pbr?.params??{};
  function input(port,node=pbr){
    for(let i=0;node&&i<nodes.length;i++){
      const link=graph.links.find(l=>l.to.node===node.id&&l.to.port===port);
      node=link&&nodes.find(n=>n.id===link.from.node);
      if(node?.type!=='reroute')return node&&{...node,out:link.from.port};
      port='input';
    }
  }
  const {color,asset}=materialThumbnail(graph);
  const rgb=(input('color')?.params?.color||params.color||color).slice(1).match(/../g).map(c=>parseInt(c,16)/255);
  const base=[...rgb,input('metallic')?.params?.value??params.metallic??0,input('roughness')?.params?.value??params.roughness??.5];
  let x=-.52,y=.7,angle=0,animation=0;
  function draw(){
    animation=0;writeMaterialSphere(frame.data,[...base,x,y,angle],maps);ctx.putImageData(frame,0,0);
  }
  function schedule(){if(!animation)animation=requestAnimationFrame(draw);}
  canvas.onpointermove=event=>{
    if(event.buttons)return;
    const bounds=canvas.getBoundingClientRect();
    x=2*(event.clientX-bounds.left)/bounds.width-1;y=1-2*(event.clientY-bounds.top)/bounds.height;
    angle=x*.24;schedule();
  };
  canvas.onpointerleave=()=>{x=-.52;y=.7;angle=0;schedule();};
  draw();
  ['color','metallic','roughness','normal'].forEach((port,index)=>{
    let node=input(port),component=0,invert=false;
    if(node?.type==='separateColor'){
      component=Math.max(0,['red','green','blue'].indexOf(node.out));
      node=input('color',node);
    }else if(node?.type==='math'&&node.params?.operation==='subtract'&&node.params.a===1){
      node=input('b',node);invert=true;
    }
    if(node?.out==='alpha')component=3;
    const id=node?.type==='image'?node.params.asset:index===0?asset:null;
    if(!id)return;
    const image=new Image();
    image.onload=()=>{
      const surface=document.createElement('canvas');surface.width=surface.height=128;
      const sample=surface.getContext('2d');
      sample.drawImage(image,0,0,128,128);
      const data=sample.getImageData(0,0,128,128).data;
      if(index===1||index===2)for(let i=0;i<data.length;i+=4)data[i]=invert?255-data[i+component]:data[i+component];
      maps[index]=data;schedule();
    };
    image.src=assetUrl(id);
  });
  return canvas;
}

export function resourcePreview(kind,item,assetUrl){
  const preview=document.createElement('div');
  preview.className='library-preview';
  if(kind==='images'){
    preview.append(previewImage(assetUrl(item.image||item.id)));
  }else if(kind==='brushes'){
    const canvas=document.createElement('canvas');
    const settings=evaluateBrushGraph(item.graph);
    drawBrushPreview(canvas,settings);preview.append(canvas);
    if(settings.tipAsset||settings.textureAsset&&settings.grain)void Promise.all([
      settings.tipAsset?loadBrushPreview(assetUrl(settings.tipAsset),true):null,
      settings.textureAsset&&settings.grain?loadBrushPreview(assetUrl(settings.textureAsset),false):null
    ]).then(([tip,texture])=>drawBrushPreview(canvas,settings,tip,texture));
  }else if(kind==='smartMaterials'||kind==='smartMasks'){
    const stack=document.createElement('span');
    stack.className='library-smart-preview';
    stack.style.setProperty('--material-color',item.color||'#808080');
    stack.innerHTML=kind==='smartMasks'?workspaceIcons.mask:workspaceIcons.fillLayer;
    preview.append(stack);
  }else{
    preview.append(materialSphere(item.graph,assetUrl));
  }
  return preview;
}

export function enableResourceSearchKeys(input){
  input.setAttribute('aria-keyshortcuts','ArrowDown');
  input.title='↓ 聚焦第一项搜索结果';
  input.addEventListener('keydown',event=>{
    if(event.key!=='ArrowDown'||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||compositionKey(event))return;
    const area=input.closest('.editor-area');
    if(!area)return;
    const first=Array.from(area.querySelectorAll('button.library-tile:enabled')).find(tile=>tile.getClientRects().length);
    if(!first)return;
    event.preventDefault();
    first.focus();
  });
}

export function enableResourceGridKeys(grid){
  grid.addEventListener('keydown',event=>{
    if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.defaultPrevented)return;
    const current=event.target.closest('button.library-tile');
    const key=event.key;
    if(!current||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(key))return;
    const tiles=[...grid.querySelectorAll('button.library-tile:enabled')];
    const index=tiles.indexOf(current);
    if(index<0)return;
    let next;
    if(key==='Home')next=tiles[0];
    else if(key==='End')next=tiles.at(-1);
    else if(key==='ArrowLeft'||key==='ArrowRight')next=tiles[index+(key==='ArrowLeft'?-1:1)];
    else{
      const direction=key==='ArrowUp'?-1:1;
      const origin=current.getBoundingClientRect(),center=origin.x+origin.width/2;
      const candidates=tiles.map(tile=>({tile,rect:tile.getBoundingClientRect()}))
        .filter(({rect})=>(rect.y-origin.y)*direction>2);
      candidates.sort((a,b)=>(a.rect.y-b.rect.y)*direction||
        Math.abs(a.rect.x+a.rect.width/2-center)-Math.abs(b.rect.x+b.rect.width/2-center));
      next=candidates[0]?.tile;
    }
    event.preventDefault();
    next?.focus();
  });
}

export function revealSelectedResource(grid,focus){
  const selected=grid.querySelector('.library-tile[aria-pressed=true]');
  if(focus)selected?.focus({preventScroll:true});
  selected?.scrollIntoView({block:'nearest',inline:'nearest'});
}
