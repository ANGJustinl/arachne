import fs from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

// Use the same browser decoder on all three platforms. Include the whole UI,
// and highlight changed pixels in pink on a dimmed copy of the actual frame.
export async function compareShot(page,png,baseline){
  const result=await page.evaluate(async files=>{
    const [a,b]=await Promise.all(files.map(async file=>createImageBitmap(await (await fetch('data:image/png;base64,'+file)).blob())));
    const {width,height}=a;
    if(b.width!==width||b.height!==height)throw Error('基准图尺寸不一致');
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const c=canvas.getContext('2d',{willReadFrequently:true});
    const pixels=bmp=>{
      c.drawImage(bmp,0,0);bmp.close();
      return c.getImageData(0,0,width,height);
    };
    const image=pixels(a),actual=image.data,expected=pixels(b).data;
    let n=0;
    for(let i=0;i<actual.length;i+=4){
      if(Math.max(...[0,1,2,3].map(k=>Math.abs(actual[i+k]-expected[i+k])))>12){
        n++;actual.set([255,36,106,255],i);
      }else for(let j=0;j<3;j++)actual[i+j]*=.35;
    }
    c.putImageData(image,0,0);
    return {ratio:n/(width*height),diff:canvas.toDataURL().split(',')[1]};
  },[png,baseline].map(b=>b.toString('base64')));
  return {ratio:result.ratio,diff:Buffer.from(result.diff,'base64')};
}

// Capture the browser compositor, including menus, WebGL and the presenter.
// Use elapsed timestamps (not the number of screenshots) on slow machines.
export async function startMovie(page,filename){
  const fps=24;
  await page.evaluate(async fps=>{
    const {lessonEncoder}=await import('/ui-video.mjs');
    const encoder=await lessonEncoder(innerWidth,innerHeight,fps);

    window.flowVideo=async(frame,time)=>{
      if(frame){
        const bitmap=await createImageBitmap(await (await fetch('data:image/jpeg;base64,'+frame)).blob());
        try{await encoder.add(bitmap,time);}finally{bitmap.close();}
      }else{
        window.lessonSource=await encoder.finish();delete window.flowVideo;
      }
    };
  },fps);
  let stopped=false,failed;
  const start=performance.now();
  const work=(async()=>{
    while(!stopped&&!page.isClosed()){
      const now=performance.now(),frame=await page.screenshot({type:'jpeg',quality:92});
      await page.evaluate(([image,time])=>window.flowVideo(image,time),[frame.toString('base64'),now-start]);
      await delay(Math.max(0,1000/fps-(performance.now()-now)));
    }
  })().catch(e=>{failed=e;});
  return async()=>{
    stopped=true;await work;
    if(failed)throw failed;
    const [download]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>window.flowVideo())]);
    await download.saveAs(filename);
    const clip=await page.evaluate(async()=>{
      const video=document.createElement('video');
      video.src=window.lessonSource;
      await new Promise((ok,fail)=>{
        video.onloadedmetadata=ok;video.onerror=()=>fail(Error('视频无法解码'));
      });
      if(!Number.isFinite(video.duration)||video.duration<=0)throw Error('无效的视频时长');
      const c=document.createElement('canvas');c.width=video.videoWidth;c.height=video.videoHeight;
      const frames=[];
      for(const ratio of [.33,.63,.92]){
        await new Promise((ok,fail)=>{
          video.onseeked=ok;video.onerror=()=>fail(Error('视频无法定位'));
          video.currentTime=video.duration*ratio;
        });
        c.getContext('2d').drawImage(video,0,0);frames.push(c.toDataURL('image/jpeg',.9).split(',')[1]);
      }
      return {duration:video.duration,frames};
    });
    console.log('视频解码通过',clip.duration,'秒');
    for(const [i,data] of clip.frames.entries())await fs.writeFile(filename+'.'+i+'.jpg',Buffer.from(data,'base64'));
  };
}
