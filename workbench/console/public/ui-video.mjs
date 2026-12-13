import {webm} from './animation-export.mjs';

// Capture rate need not equal playback rate. Keep real presentation timestamps
// even when a long WebGL frame stalls the compositor.
export async function lessonEncoder(width,height,fps=24){
  const config={codec:'vp8',width,height,framerate:fps,bitrate:7000000,latencyMode:'realtime'};
  if(!globalThis.VideoEncoder||!(await VideoEncoder.isConfigSupported(config)).supported)throw Error('浏览器不支持 VP8');
  let error,last=-1,size=0;
  const chunks=[],encoder=new VideoEncoder({output(c){
    size+=c.byteLength;
    if(size>256*1024*1024)error=Error('视频超过 256 MiB，请分段录制');
    else chunks.push(c);
  },error:e=>{error=e;}});
  encoder.configure(config);
  return {
    async add(source,time){
      if(error)throw error;
      const i=Math.round(time*fps/1000);
      if(i<=last)return;
      const frame=new VideoFrame(source,{timestamp:Math.round(i*1e6/fps)});
      try{encoder.encode(frame,{keyFrame:last<0||Math.floor(last/(2*fps))!==Math.floor(i/(2*fps))});}
      finally{frame.close();}
      last=i;
      if(encoder.encodeQueueSize>5)await encoder.flush();
    },
    close(){if(encoder.state!=='closed')encoder.close();},
    async finish(){
      try{await encoder.flush();}finally{this.close();}
      if(error||!chunks.length)throw error||Error('没有可用的视频帧');
      const mux=webm(width,height,fps,chunks.length,[],last+1);
      for(const c of chunks)mux.output(c);
      const a=document.createElement('a');
      a.href=URL.createObjectURL(mux.finish());a.download='lesson.webm';a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      return a.href;
    }
  };
}
