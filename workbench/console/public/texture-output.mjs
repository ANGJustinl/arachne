import {reduceMaterial} from './uv-selection-geometry.mjs';
import {textureLayout,readTile,tileMap} from './texture-layout.mjs';

export const channels={color:['底色',0,3],metallic:['金属度',3,1],roughness:['粗糙度',4,1],
  normal:['法线',6,3],height:['高度',9,1],emission:['自发光',10,3],alpha:['不透明度',13,1],ao:['环境遮蔽',14,1]};

function toPng(canvas){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('无法写入 PNG')),'image/png'));
}

// Consume the verified native frame in row bands. No full 4K PBR copy in the browser.
async function stackImage(doc,name,ctx,size,channel,signal){
  const resolution=size<=512?512:4096;
  const response=await fetch('/api/projects/'+doc.id+'/paint/live',{signal,method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:doc.revision,
      textureSet:name===doc.source.material?undefined:name,tileBase:true,resolution,format:'pbr8'})});
  if(response.status===204)throw Error('工程已更新，请重新导出');
  if(!response.ok)throw Error((await response.json()).error||'材质合成失败');
  const reader=response.body.getReader(),block=new Uint8Array(32*resolution*15);
  const image=ctx.createImageData(size,32*size/resolution),[,offset,n]=channels[channel];
  let row=0,used=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      for(let i=0;i<value.length;){
        const len=Math.min(block.length-used,value.length-i);
        block.set(value.subarray(i,i+len),used);i+=len;used+=len;
        if(used!==block.length)continue;
        if(row>=size)throw Error('贴图尺寸不符');
        const pixels=reduceMaterial(block,resolution,size,32);
        for(let at=0,k=0;k<pixels.length;k+=15){
          const p=k+offset;
          image.data[at++]=pixels[p];
          image.data[at++]=pixels[n===3?p+1:p];
          image.data[at++]=pixels[n===3?p+2:p];
          image.data[at++]=channel==='color'?pixels[k+13]:255;
        }
        ctx.putImageData(image,0,row);row+=image.height;used=0;
      }
    }
    if(used||row!==size)throw Error('贴图数据不完整');
  }finally{await reader.cancel().catch(()=>{});}
}

export function downloadTexture(blob,file){
  const a=document.createElement('a');
  a.download=file;a.href=URL.createObjectURL(blob);a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}

export async function tilePng(doc,name,number,channel,signal){
  const {size,tiles}=textureLayout(doc,name);
  const map=tileMap(tiles.find(t=>t.number===number),channel);
  if(!map&&size===8192){
    const r=await fetch('/api/projects/'+doc.id+'/paint/texture-export',{method:'POST',signal,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:doc.revision,
        textureSet:name===doc.source.material?undefined:name,channel})});
    if(!r.ok)throw Error((await r.json()).error||'8K 贴图导出失败');
    return r.blob();
  }
  const asset=map?.asset&&doc.paint.assets[map.asset];
  const blob=asset&&await readTile(doc.id,map.asset,signal);
  if(blob&&asset.width===size&&asset.height===size)return blob;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d');
  try{
    if(blob){
      const bitmap=await createImageBitmap(blob,{resizeWidth:size,resizeHeight:size,resizeQuality:'high'});
      try{ctx.drawImage(bitmap,0,0,size,size);}finally{bitmap.close();}
    }else if(map?.color){
      ctx.fillStyle=map.color;ctx.fillRect(0,0,size,size);
    }else await stackImage(doc,name,ctx,size,channel,signal);
    return await toPng(canvas);
  }finally{canvas.width=canvas.height=1;}
}

export async function exportTiles(doc,name,channel,signal,progress){
  const {size,tiles}=textureLayout(doc,name);
  const list=tiles.some(t=>t.number===1001)?tiles:[{number:1001},...tiles];
  const base=name.replace(/[^\p{L}\p{N}_-]/gu,'_')+'_'+channel;
  const parts=[];
  let archive,Entry,total=0,failure,shared;
  if(list.length>1){
    const {Zip,ZipPassThrough}=await import('three/addons/libs/fflate.module.js');
    Entry=ZipPassThrough;
    archive=new Zip((error,data)=>{if(error)failure=error;else{parts.push(data);total+=data.length;}});
  }
  for(const tile of list){
    signal.throwIfAborted();
    progress('正在导出 '+tile.number+' · '+size+' px');
    const get=()=>tilePng(doc,name,tile.number,channel,signal);
    const png=await (tileMap(tile,channel)?get():(shared??=get()));
    const file=base+'.'+tile.number+'.png';
    signal.throwIfAborted();
    if(!archive){downloadTexture(png,file);return;}
    if(total+png.size>512*1024**2)throw Error('瓦片压缩包超过 512 MiB');
    const entry=new Entry(file);archive.add(entry);entry.push(new Uint8Array(await png.arrayBuffer()),true);
    if(failure)throw failure;
  }
  archive.end();if(failure)throw failure;
  signal.throwIfAborted();downloadTexture(new Blob(parts,{type:'application/zip'}),base+'.zip');
}
