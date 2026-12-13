import {Matrix4,Vector4} from 'three';
import {knifeScreen} from './uv-selection-geometry.mjs';

function svg(tag,attributes){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);
  return node;
}
const stop=e=>{e.preventDefault();e.stopImmediatePropagation();};
const invalid='切线离开了可见表面，请在同一网格分区内分段切割';

// Each ray query resolves the next *visible* polygon. Hidden triangles never
// enter the operation. Store only edge fractions and triangle rows in history.
export function traceKnife(a,b,query){
  const [x,y]=a,dx=b[0]-x,dy=b[1]-y,length=Math.hypot(dx,dy);
  if(length<.25)throw Error('请选择另一个落刀点');
  const segments=[],epsilon=Math.min(.0001,.04/length);
  for(let at=0;at<1-1e-6;){
    const next=query([x+dx*(at+epsilon),y+dy*(at+epsilon)]);
    if(!next||segments.length>=1024)throw Error(invalid);
    const crossings=knifeScreen({edges:next.edges,cursor:b,start:a});
    const left=crossings.find(p=>Math.abs(p.at-at)<1e-5);
    const right=crossings.find(p=>p.at>at+1e-6);
    if(!left||!right)throw Error('请从一条边切到另一条边，避免重叠或越过遮挡');
    segments.push([next.row,left.anchor,right.anchor]);at=right.at;
  }
  return segments;
}

export function createKnife({canvas,hitAt,topology,available,pointer,finish,notify,consumeFollowup}){
  const events=new AbortController(),{signal}=events;
  const overlay=svg('svg',{class:'model-cut-overlay','aria-hidden':'true'});
  const rect=canvas.getBoundingClientRect(),oldCursor=canvas.style.cursor;
  canvas.parentElement.append(overlay);canvas.style.cursor='crosshair';
  let mesh=null,hover=null,last=pointer,warning='',frame=0;
  const marks=[],legs=[];
  function polygon(event,near=false){
    const {hit,camera,width,height}=hitAt(event,near),object=hit?.object;
    if(!object||!available(object)||mesh&&mesh!==object)return null;
    const data=topology(object);
    const face=data?.faces?.get(data.polygonIds[hit.faceIndex]);
    const {a,b,c}=hit.face,indices=face?.edges?.length?face.edges:[a,b,b,c,c,a];
    const view=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(object.matrixWorld);
    const position=object.geometry.attributes.position,points=new Map(),edges=[];
    function point(i){
      if(!points.has(i)){
        const p=new Vector4(position.getX(i),position.getY(i),position.getZ(i),1).applyMatrix4(view);
        points.set(i,[(p.x/p.w+1)*width/2,(1-p.y/p.w)*height/2,p.w]);
      }
      return points.get(i);
    }
    for(let i=0;i<indices.length;i+=2){
      const j=indices[i],k=indices[i+1];
      edges.push([j,k,point(j),point(k)]);
    }
    return {mesh:object,row:hit.faceIndex,edges};
  }
  function redraw(){
    const nodes=[];
    function line(points,color,opacity){
      nodes.push(svg('polyline',{points:points.map(p=>p.join(',')).join(' '),stroke:color,
        'stroke-width':2,'stroke-linejoin':'round',fill:'none',opacity}));
    }
    if(marks.length>1)line(marks,'#ffac55',1);
    if(marks.length&&hover)line([marks.at(-1),hover.point],'#baff83',.92);
    const dot=([cx,cy],fill,r=3.5)=>nodes.push(svg('circle',{cx,cy,r,fill,stroke:'#171717','stroke-width':1}));
    for(const p of marks)dot(p,'#ffb65a');
    if(hover)dot(hover.point,'#aefe81',5);
    overlay.replaceChildren(...nodes);
  }
  function move(event){
    last=event;hover=null;
    if(event){
      const poly=polygon(event,true);
      if(poly){
        const [hit]=knifeScreen({edges:poly.edges,midpoint:event.shiftKey===true,
          cursor:[event.clientX-rect.left,event.clientY-rect.top]});
        if(hit)hover={...hit,mesh:poly.mesh};
      }
    }
    redraw();
  }
  function place(event){
    move(event);
    if(!hover){warning=invalid;notify();return;}
    if(marks.length){
      try{
        const segments=traceKnife(marks.at(-1),hover.point,([x,y])=>polygon({clientX:x+rect.left,clientY:y+rect.top}));
        if(legs.flat().length+segments.length>4096)throw Error('切线过长，请先确认已有切线');
        legs.push(segments);
      }catch(e){warning=e.message;notify();return;}
    }
    mesh=hover.mesh;marks.push(hover.point);warning='';redraw();notify();
  }
  function confirm(){
    if(!legs.length){warning='请在两条不同的边上各单击一次';notify();return;}
    const primitive=Number(mesh.userData.original.userData.modelingPrimitive?.split(':')[1]);
    if(!Number.isInteger(primitive)){warning=invalid;notify();return;}
    finish({primitive,cuts:legs.flat()});
  }
  const capture={capture:true,signal};
  window.addEventListener('pointermove',e=>{
    stop(e);last=e;
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;move(last);});
  },capture);
  window.addEventListener('pointerdown',e=>{
    stop(e);consumeFollowup('pointerup');
    if(e.button===2){consumeFollowup('contextmenu');finish();}
    else if(e.button===0){if(e.detail===2&&legs.length)confirm();else place(e);}
  },capture);
  window.addEventListener('wheel',stop,{capture:true,passive:false,signal});
  window.addEventListener('keydown',e=>{
    stop(e);
    if(e.key==='Escape')finish();
    else if(e.key==='Enter'&&!e.repeat)confirm();
    else if(e.key==='Backspace'||(e.ctrlKey||e.metaKey)&&e.code==='KeyZ'){
      marks.pop();legs.pop();if(!marks.length)mesh=null;
      warning='';move(last);notify();
    }else if(e.key==='Shift'&&last)move({clientX:last.clientX,clientY:last.clientY,shiftKey:true});
  },capture);
  window.addEventListener('keyup',e=>{
    if(e.key==='Shift'&&last)move({clientX:last.clientX,clientY:last.clientY});
  },capture);
  for(const name of ['blur','resize'])window.addEventListener(name,()=>finish(),{signal});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)finish();},{signal});
  move(pointer);
  return {
    describe:()=>({tool:'knife',label:'切刀 · '+(marks.length?legs.length+' 段 · 继续落刀':'单击边开始')+
      ' · Shift 取中点 · 退格回退 · Enter 确认 · Esc 取消',error:warning}),
    dispose(){events.abort();cancelAnimationFrame(frame);overlay.remove();canvas.style.cursor=oldCursor;}
  };
}
