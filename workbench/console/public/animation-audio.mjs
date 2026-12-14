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
export const audioTracks=clip=>clip.sounds?.length?clip.sounds:clip.audio?[clip.audio]:[];
export const rate=48000;

// Offsets are in the source timeline, independent of export stride.
export function mixBlock(layers,first,count){
  const data=new Float32Array(count*2);
  for(const {buffer,offset,volume} of layers){
    const from=Math.max(0,offset-first),to=Math.min(count,offset+buffer.length-first);
    for(let ch=0;ch<2;ch++){
      const samples=buffer.getChannelData(Math.min(ch,buffer.numberOfChannels-1));
      for(let i=from;i<to;i++)data[ch*count+i]+=samples[i+first-offset]*volume;
    }
  }
  for(let i=0;i<data.length;i++)data[i]=Math.min(1,Math.max(-1,data[i]));
  return data;
}
export function soundtrack(){
  let ctx,token=0;
  const nodes=[],decoded=new Map();
  function context(){return ctx??=new AudioContext({sampleRate:rate});}
  async function load(file,start,{embedded=false}={}){
    if(file.size>64*1024*1024)throw Error('音频超过 64 MiB，请先裁剪');
    const bytes=await file.arrayBuffer();
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const id=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
    const audio=await context().decodeAudioData(bytes);
    const peaks=waveform(Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i)),audio.length);
    if(embedded){
      decoded.clear();
      decoded.set(id,audio);
    }else{
      const store=await caches.open('arachne-soundtrack-v1');
      await store.put(url(id),new Response(file));
    }
    return {id,name:file.name,peaks,start,volume:.75,muted:false,duration:audio.duration};
  }
  async function mix(tracks,start,fps,samples,cancelled=()=>false){
    const layers=[];
    for(const key of decoded.keys())if(!tracks.some(t=>t.id===key))decoded.delete(key);
    for(const t of tracks){
      const offset=Math.round((t.start-start)*rate/fps);
      if(t.muted||!t.volume||offset>=samples||offset+t.duration*rate<=0)continue;
      if(cancelled())break;
      if(!decoded.has(t.id)){
        const response=await (await caches.open('arachne-soundtrack-v1')).match(url(t.id));
        if(!response)throw Error('本机缺少音频，请重新载入或静音 · '+t.name);
        const buffer=await context().decodeAudioData(await response.arrayBuffer());
        if(cancelled())break;
        decoded.set(t.id,buffer);
      }
      layers.push({buffer:decoded.get(t.id),offset,volume:t.volume});
    }
    return layers;
  }
  function stop(){
    token++;
    for(const [source,level] of nodes.splice(0)){source.stop();source.disconnect();level.disconnect();}
  }
  async function start(tracks,frame,fps,began,until){
    stop();if(!tracks.length)return;
    const n=token,c=context();await c.resume();
    const length=(until+1-frame)/fps;
    const layers=await mix(tracks,frame,fps,length*rate,()=>n!==token);
    if(n!==token)return;
    const elapsed=(performance.now()-began)/1000,now=c.currentTime;
    for(const {buffer,offset,volume} of layers){
      const when=Math.max(offset/rate,elapsed),skip=when-offset/rate;
      if(skip>=buffer.duration||when>=length)continue;
      const source=c.createBufferSource(),level=c.createGain();
      source.buffer=buffer;level.gain.value=volume;
      source.connect(level).connect(c.destination);nodes.push([source,level]);
      source.start(now+(when-elapsed),skip,length-when);
    }
  }
  return {load,start,stop,mix,dispose(){stop();ctx?.close();decoded.clear();}};
}
