import {framePlan} from './animation-edit.mjs';
// A single video track. Timecodes are in milliseconds, each cluster starts on
// a keyframe. Encoded time comes from frame numbers, never from render speed.
const bytes=(n,size=1)=>Uint8Array.from({length:size},(_,i)=>Math.floor(n/256**(size-i-1))&255);
function element(id,body){
  const data=typeof body==='string'?new TextEncoder().encode(body):body;
  const length=data instanceof Blob?data.size:data.length;
  let n=1;
  while(length>=128**n-1)n++;
  return new Blob([bytes(id,Math.ceil(id.toString(16).length/2)),bytes(128**n+length,n),data]);
}
const group=(id,...children)=>element(id,new Blob(children));
const num=(id,n)=>element(id,bytes(n,Math.max(1,Math.ceil(n.toString(16).length/2))));
function webm(width,height,fps,count){
  const header=group(0x1a45dfa3,num(0x4286,1),num(0x42f7,1),num(0x42f2,4),num(0x42f3,8),
    element(0x4282,'webm'),num(0x4287,2),num(0x4285,2));
  const duration=new DataView(new ArrayBuffer(8));duration.setFloat64(0,count*1000/fps);
  const info=group(0x1549a966,num(0x2ad7b1,1000000),element(0x4d80,'Arachne'),element(0x5741,'Arachne'),
    element(0x4489,new Uint8Array(duration.buffer)));
  const tracks=group(0x1654ae6b,group(0xae,num(0xd7,1),num(0x73c5,1),num(0x83,1),num(0x23e383,Math.round(1e9/fps)),
    element(0x86,'V_VP8'),group(0xe0,num(0xb0,width),num(0xba,height))));
  const parts=[info,tracks],cues=[];
  let offset=info.size+tracks.size,blocks=[],start=0,written=0;
  function flush(){
    if(!blocks.length)return;
    const cluster=group(0x1f43b675,num(0xe7,start),...blocks);
    parts.push(cluster);cues.push(group(0xbb,num(0xb3,start),group(0xb7,num(0xf7,1),num(0xf1,offset))));
    offset+=cluster.size;blocks=[];
  }
  return {
    output(chunk){
      const time=Math.round(chunk.timestamp/1000),key=chunk.type==='key';
      if(key){flush();start=time;}
      const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);
      blocks.push(element(0xa3,new Blob([bytes(129),bytes(time-start,2),bytes(key?128:0),data])));
      written++;
    },
    finish(){
      flush();
      if(written!==count)throw Error('视频编码丢帧，请改用 PNG 序列');
      return new Blob([header,group(0x18538067,...parts,group(0x1c53bb6b,...cues))],{type:'video/webm'});
    }
  };
}
function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
// Keep interrupted sequences on this device. A revision, camera or render
// setting change gets a different namespace. Never mix two revisions.
async function checkpoint(stamp){
  if(!globalThis.caches)throw Error('浏览器存储不可用，请关闭断点续渲');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stamp));
  const id=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
  const prefix='arachne-sequence-v1-'+JSON.parse(stamp)[0]+'-';
  const name=prefix+id;
  const cache=await caches.open(name);
  const url=n=>new URL('/animation-cache/'+id+'/'+n,location.origin).href;
  return {
    async read(n){return (await cache.match(url(n)))?.blob();},
    async save(n,png){await cache.put(url(n),new Response(png));},
    async clear(){await caches.delete(name);}
  };
}
export async function exportFrames({type,width,height,clip,progress,cancelled,draw,stamp,options={}}){
  const {start,end,fps,count,step}=framePlan(clip,options);
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  let encoder,failure,mux,archive,File,size=0;
  const parts=[];
  const cache=type==='png'&&options.resume?await checkpoint(stamp):null;
  let previous;
  const check=()=>{if(cancelled())throw Error('已停止导出');if(failure)throw failure;};
  try{
    if(type==='webm'){
      const config={codec:'vp8',width,height,framerate:fps,bitrate:Math.max(128000,Math.round(width*height*Math.min(60,fps)*.18))};
      if(!globalThis.VideoEncoder||!(await VideoEncoder.isConfigSupported(config)).supported)
        throw Error('此浏览器不支持 VP8 编码，请使用 PNG 序列');
      mux=webm(width,height,fps,count);
      encoder=new VideoEncoder({output:mux.output,error:e=>{failure=e;}});encoder.configure(config);
    }else{
      const {Zip,ZipPassThrough}=await import('three/addons/libs/fflate.module.js');
      File=ZipPassThrough;
      archive=new Zip((err,data,final)=>{
        if(err){failure=err;return;}
        parts.push(data);size+=data.byteLength;
        if(final)download(new Blob(parts,{type:'application/zip'}),'Arachne-'+start+'-'+end+'.zip');
      });
    }
    for(let i=0;i<count;i++){
      check();
      const n=start+i*step;
      let png=await cache?.read(n);
      progress(i+1,count,png?'已续用':'');
      const repeated=!png&&await draw(n,canvas);
      check();
      if(encoder){
        const timestamp=Math.round(i*1e6/fps);
        const frame=new VideoFrame(canvas,{timestamp,duration:Math.round((i+1)*1e6/fps)-timestamp});
        try{encoder.encode(frame,{keyFrame:i%Math.max(1,Math.round(fps*2))===0});}finally{frame.close();}
        if(encoder.encodeQueueSize>6)await encoder.flush();
      }else{
        if(!png){
          png=repeated&&previous||await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
          if(!png)throw Error('PNG 编码失败');
          previous=png;
          await cache?.save(n,png);
        }
        const file=new File('frame_'+String(n).padStart(6,'0')+'.png');
        archive.add(file);file.push(new Uint8Array(await png.arrayBuffer()),true);
        if(size>1024**3)throw Error('PNG 序列超过 1 GiB，请分段导出');
      }
      if(i%8===0)await new Promise(r=>setTimeout(r,0));
    }
    if(encoder){await encoder.flush();check();download(mux.finish(),'Arachne-'+start+'-'+end+'.webm');}
    else{check();archive.end();check();await cache?.clear();}
  }finally{if(encoder&&encoder.state!=='closed')encoder.close();canvas.width=canvas.height=1;}
}
