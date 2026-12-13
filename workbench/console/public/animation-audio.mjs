// Keep audio bytes out of project history and WASM frame batches.
export function waveform(channels,length,count=2048){
  const peaks=[];
  for(let i=0;i<count;i++){
    let value=0;
    for(const c of channels)for(let j=Math.floor(length*i/count);j<Math.floor(length*(i+1)/count);j++)value=Math.max(value,Math.abs(c[j]));
    peaks.push(Math.min(1,Math.round(value*1000)/1000));
  }
  return peaks;
}
const url=id=>new URL('/animation-audio/'+id,location.origin).href;
export function soundtrack(){
  let ctx,buffer,key,source,level,token=0;
  function context(){return ctx??=new AudioContext();}
  async function load(file,start){
    if(file.size>64*1024*1024)throw Error('音频超过 64 MiB，请先裁剪');
    const bytes=await file.arrayBuffer();
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const id=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
    const audio=await context().decodeAudioData(bytes);
    const peaks=waveform(Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i)),audio.length);
    const store=await caches.open('arachne-soundtrack-v1');
    await store.put(url(id),new Response(file));
    key=id;buffer=audio;
    return {id,name:file.name,peaks,start,volume:.75,muted:false,duration:audio.duration};
  }
  function stop(){token++;source?.stop();source?.disconnect();source=null;level?.disconnect();level=null;}
  async function start(audio,frame,fps,began,until){
    stop();if(!audio||audio.muted)return;
    const n=token,c=context();await c.resume();
    if(audio.id!==key){
      const response=await (await caches.open('arachne-soundtrack-v1')).match(url(audio.id));
      if(!response)throw Error('当前浏览器缺少音频，请重新载入音频文件');
      const decoded=await c.decodeAudioData(await response.arrayBuffer());
      if(n!==token)return;
      buffer=decoded;key=audio.id;
    }
    if(n!==token)return;
    const offset=(frame-audio.start)/fps+(performance.now()-began)/1000;
    const duration=(until+1-audio.start)/fps-Math.max(0,offset);
    if(offset>=buffer.duration||duration<=0)return;
    source=c.createBufferSource();source.buffer=buffer;
    level=c.createGain();level.gain.value=audio.volume;
    source.connect(level).connect(c.destination);
    source.start(c.currentTime+Math.max(0,-offset),Math.max(0,offset),duration);
  }
  return {load,start,stop,dispose(){stop();ctx?.close();buffer=null;}};
}
