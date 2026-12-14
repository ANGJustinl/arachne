// A single lazy, isolated viewport per composition. Use the same Rust pose
// evaluator, PBR maps and capture path as the 3D animation editor.
import {createViewport} from './viewport3d.mjs';
import {sampleAnimation} from './paint-delivery-options.mjs';
import {resolveMotion,animationPaintRequest,readAnimationPaint} from './animation-session.mjs';
import {packCamera} from './animation-view.mjs';

export function compositionViewport(documentState){
  const host=document.createElement('div'),canvas=document.createElement('canvas');
  host.style.cssText='position:fixed;left:-2000px;top:0;width:960px;height:540px;visibility:hidden;pointer-events:none';
  host.inert=true;
  document.body.append(host);
  const controller=new AbortController(),{signal}=controller;
  let problem,ready,capture,fit,paintKey='',lastPose;
  const view=createViewport({host,localUI:true,onStatus:(s,kind)=>{if(kind==='error')problem=s;}});
  const {paint}=documentState();
  const clip=paint.animation&&resolveMotion(paint.animation,paint);
  async function prepare(){
    const doc=documentState();
    await view.loadProject(doc);
    signal.throwIfAborted();
    if(host.dataset.state!=='ready')throw Error(problem||'无法载入三维场景');
    fit=view.readCamera();
    await view.prepareSequenceMaterials((textureSetName,size)=>
      readAnimationPaint(doc.id,animationPaintRequest({...doc,textureSetName},size),size,signal),512);
  }
  async function draw({shot,source},width,height){
    await (ready??=prepare());
    signal.throwIfAborted();
    if(!capture||width!==canvas.width||height!==canvas.height){
      capture?.close();capture=null;
      canvas.width=width;canvas.height=height;
      capture=view.beginAnimationExport(width,height,{},()=>signal.aborted);
      lastPose=null;
    }
    const doc=documentState();
    const at=clip?Math.max(clip.start,Math.min(clip.end,source)):0;
    let pose=clip?sampleAnimation(clip,at):[];
    const id=shot.bookmark;
    if(id||!pose.some(t=>t.kind==='camera')){
      const camera=id==='fit'?fit:id&&id!=='main'?paint.renderBookmarks?.find(b=>b.id===id)?.camera:
        paint.renderCamera??(!id&&fit);
      if(!camera)throw Error('镜头「'+shot.name+'」的摄像机不可用，请重新选择机位');
      pose=pose.filter(t=>t.kind!=='camera');
      pose.push({kind:'camera',target:'view',values:packCamera(camera)});
    }
    const signature=JSON.stringify(pose);
    if(lastPose===signature)return canvas;
    const operations=pose.filter(t=>t.kind==='opacity').map(t=>({id:t.target,opacity:t.values[0]}));
    const body=operations.length?animationPaintRequest(doc,512,operations):'';
    if(body!==paintKey){
      const pixels=body?await readAnimationPaint(doc.id,body,512,signal):null;
      signal.throwIfAborted();
      view.setAnimationPaint(pixels,512);paintKey=body;
    }
    view.animationFrame(pose,false,clip);
    await capture.draw(canvas);
    lastPose=signature;
    return canvas;
  }
  return {draw,dispose(){
    controller.abort();capture?.close();view.dispose();host.remove();
  }};
}
