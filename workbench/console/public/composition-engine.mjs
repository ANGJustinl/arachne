import {exportFrames} from './animation-export.mjs';
import {soundtrack} from './animation-audio.mjs';
import {duration,sampleKeys,validateComposition} from './composition-project.mjs';

function drawLayer(ctx,item,frame,bitmap){
  if(item.hidden||frame<item.start||frame>item.end)return;
  const {width:w,height:h}=ctx.canvas;
  const local=frame-item.start,p=sampleKeys(item,local);
  const progress=(local+1)/(item.end-item.start+1);
  ctx.save();
  ctx.globalCompositeOperation=item.blend==='normal'?'source-over':item.blend;
  ctx.globalAlpha=p.opacity;
  ctx.translate(w*(.5+p.x),h*(.5+p.y));
  ctx.rotate(p.rotation*Math.PI/180);
  ctx.scale(p.scale,p.scale);
  if(item.mask!=='none'){
    ctx.beginPath();
    if(item.mask==='circle')ctx.arc(0,0,Math.hypot(w,h)*.5*progress,0,Math.PI*2);
    else ctx.rect(-w/2,-h/2,w*progress,h);
    ctx.clip();
  }
  if(bitmap){
    const scale=Math.min(w/bitmap.width,h/bitmap.height);
    const width=bitmap.width*scale,height=bitmap.height*scale;
    ctx.drawImage(bitmap,-width/2,-height/2,width,height);
  }else{
    ctx.fillStyle=item.color;
    ctx.font='500 '+h*.08+'px system-ui,sans-serif';
    ctx.textBaseline='middle';ctx.textAlign='center';
    ctx.fillText(item.text,0,0,w*.95);
  }
  ctx.restore();
}

export async function createComposition(project,assets){
  validateComposition(project,assets);
  const bitmaps=new Map(),audio=soundtrack();
  let renderer,track;
  const dispose=()=>{
    renderer?.dispose();audio.dispose();
    for(const bitmap of bitmaps.values())bitmap.close();
    bitmaps.clear();
  };
  async function loadImage(name){
    if(!bitmaps.has(name))bitmaps.set(name,await createImageBitmap(new Blob([assets[name]])));
  }
  async function music(bytes,name){
    if(!bytes){track=undefined;return;}
    track=await audio.load(new File([bytes],name),0,{embedded:true});
  }
  try{
    if(project.profile==='interlace'){
      const {interlaceRenderer}=await import('./interlace-renderer.mjs');
      renderer=await interlaceRenderer(assets);
      if(project.typeset)await renderer.updateTitle(project.titles);
    }
    for(const item of project.layers)if(item.asset)await loadImage(item.asset);
    if(assets.music)await music(assets.music,project.sound);
  }catch(error){dispose();throw error;}
  function draw(frame,canvas,quality=false){
    const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d',{alpha:false});
    if(renderer)ctx.drawImage(renderer.render(project,frame,w,h,quality),0,0);
    else{ctx.fillStyle=project.background;ctx.fillRect(0,0,w,h);}
    for(const item of project.layers)drawLayer(ctx,item,frame,bitmaps.get(item.asset));
    return false;
  }
  const tracks=()=>track?[{...track,volume:project.volume}]:[];
  return {draw,dispose,music,
    async syncImages(){
      for(const [name,bitmap] of bitmaps)if(!assets[name]){
        bitmap.close();bitmaps.delete(name);
      }
      for(const layer of project.layers)if(layer.asset)await loadImage(layer.asset);
    },
    get audioFrames(){return track?Math.round(track.duration*project.fps):0;},
    get peaks(){return track?.peaks;},
    replace:(key,source)=>renderer.replace(key,source),
    updateTitle:()=>project.typeset?renderer.updateTitle(project.titles):renderer.replace('title',assets.title),
    play:(frame,began)=>audio.start(tracks(),frame,project.fps,began,duration(project)-1),
    stop:audio.stop,
    async exportVideo({start=0,end=duration(project)-1,type='mp4',bitrate,progress=()=>{},cancelled=()=>false}={}){
      const {width,height,fps}=project;
      validateComposition(project,assets);
      await exportFrames({type,width,height,clip:{start:0,end:duration(project)-1,fps,sounds:tracks()},
        draw:(frame,canvas)=>draw(frame,canvas,true),audio,progress,cancelled,options:{
          start,end,bitrate,credits:assets.license?new TextDecoder().decode(assets.license):undefined,sound:!!track&&project.volume>0
        }});
    }
  };
}
