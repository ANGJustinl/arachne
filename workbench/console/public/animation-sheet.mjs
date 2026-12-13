import {animationCurve} from './paint-delivery-options.mjs';
import {same,labels} from './animation-session.mjs';
const row=25,top=26;
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
export function mountSheet(ctx,s,groups){
  const canvas=document.createElement('canvas'),g=canvas.getContext('2d');
  canvas.tabIndex=0;canvas.className='motion-sheet';canvas.setAttribute('aria-label','关键帧时间轴');
  const footer=document.createElement('div');footer.className='motion-foot';
  ctx.host.append(canvas,footer);
  let graph=false,valueMode=false,component=0,cache=null,scroll=0,drag=null,handles=[],points=[],w,h,left,span,tracks;
  const x=n=>left+9+(n-s.clip.start)*span;
  const inverse=px=>clamp(Math.round((px-left-9)/span)+s.clip.start,s.clip.start,s.clip.end);
  function rect(x,y,w,h,color){g.fillStyle=color;g.fillRect(x,y,w,h);}
  function line(x1,y1,x2,y2,color,width=1){
    g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.lineWidth=width;g.strokeStyle=color;g.stroke();
  }
  function text(value,x,y,color='#c6c7cb'){g.fillStyle=color;g.fillText(value,x,y);}
  function diamond(px,py,active){
    g.save();g.translate(px,py);g.rotate(Math.PI/4);rect(-4,-4,8,8,active?'#ffe091':'#daa04f');g.restore();
  }
  function curve(t){
    const keys=t.keys;
    if(!keys.length)return;
    const low=h-16,high=top+18;
    rect(0,top,left,h,'#262629');
    text('插值曲线',12,top+19);text('100 %',left-48,high+4);text('0 %',left-37,low+3);
    for(const f of [.25,.5,.75])line(left,low+f*(high-low),w,low+f*(high-low),'#343438');
    g.save();g.beginPath();g.rect(left,top,w-left,h-top);g.clip();
    for(let i=0;i<keys.length;i++){
      const a=keys[i],b=keys[i+1],x0=x(a.frame);
      if(b&&b.frame>=s.clip.start&&a.frame<=s.clip.end){
        const dx=x(b.frame)-x0,kind=a.interpolation;
        const [u,v]=drag?.ease&&drag.frame===a.frame?drag.ease:a.ease||[0,1];
        const y1=low+(high-low)*u,y2=low+(high-low)*v;
        g.strokeStyle='#82b8eb';g.lineWidth=2;g.beginPath();g.moveTo(x0,low);
        if(kind==='step'){g.lineTo(x0+dx,low);g.lineTo(x0+dx,high);}
        else if(kind==='linear')g.lineTo(x0+dx,high);
        else if(kind==='in'||kind==='out')g.quadraticCurveTo(x0+dx/2,kind==='in'?low:high,x0+dx,high);
        else g.bezierCurveTo(x0+dx/3,kind==='smooth'?low:y1,x0+2*dx/3,kind==='smooth'?high:y2,x0+dx,high);
        g.stroke();
        if(kind==='bezier'&&a.frame===s.frame){
          for(const [j,py] of [y1,y2].entries()){
            const px=x0+dx*(j+1)/3;
            line(j?x0+dx:x0,j?high:low,px,py,'#e2a868');
            g.fillStyle='#ffc681';g.beginPath();g.arc(px,py,4,0,Math.PI*2);g.fill();
            handles.push({px,py,j,frame:a.frame,low,high,ease:[u,v]});
          }
        }
      }
      diamond(x0,low,a.frame===s.frame);points.push({t,px:x0,py:low,n:a.frame});
    }
    g.restore();
  }
  function valueCurve(t){
    if(!t?.keys.length)return;
    const count=clamp(Math.round(w-left),2,4096);
    const low=h-17,high=top+18;
    if(!cache||cache.t!==t||cache.index!==component||cache.count!==count){
      const series=animationCurve({...s.clip,tracks:[t]},component,count);
      let min=Math.min(...series),max=Math.max(...series);
      if(max-min<.0001){max+=.5;min-=.5;}
      cache={series,min,max,t,index:component,count};
    }
    const {series,min,max}=cache;
    const y=v=>low-(v-min)*(low-high)/(max-min);
    text(groups[t.kind].find(([,i])=>i===component)?.[0]||'',10,high+2);
    for(let i=0;i<=4;i++){
      const v=min+(max-min)*i/4,py=y(v);
      text(String(Number(v.toFixed(3))),left-60,py+4);
      line(left,py,w,py,'#ffffff12');
    }
    g.strokeStyle=['#df7777','#8dce91','#6babeb'][component%3];g.lineWidth=2;g.beginPath();
    for(let i=0;i<count;i++)g.lineTo(left+9+(w-left-18)*i/(count-1),y(series[i]));
    g.stroke();
    for(const k of t.keys){
      if(k.frame<s.clip.start||k.frame>s.clip.end)continue;
      const px=x(k.frame),py=y(k.values[component]);
      points.push({t,px,py,n:k.frame,scalar:(max-min)/(low-high),initial:k.values[component]});
      if(drag?.n===k.frame&&drag.value!=null)diamond(x(drag.next),y(drag.value),true);
      else diamond(px,py,s.frame===k.frame);
    }
  }
  function draw(){
    w=canvas.clientWidth;h=canvas.clientHeight;if(w<5||h<5)return;
    const ratio=devicePixelRatio||1;
    if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
      canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
    }
    g.setTransform(ratio,0,0,ratio,0,0);g.font='12px system-ui';left=Math.min(190,Math.floor(w*.26));
    const {start,end,fps}=s.clip;
    span=Math.max(.001,(w-left-18)/Math.max(1,end-start));
    tracks=s.clip.tracks.slice();if(!s.track())tracks.push({...s.current,keys:[]});
    scroll=clamp(scroll,0,Math.max(0,tracks.length-Math.floor((h-top)/row)));
    handles=[];points=[];
    rect(0,0,w,h,'#202023');rect(0,0,left,h,'#262629');
    if(!graph)tracks.slice(scroll).forEach((t,i)=>{
      const y=top+i*row;if(y>=h)return;
      const active=same(t,s.current);
      rect(0,y,w,row-1,active?'#303e50':i%2?'#29292c':'#242427');
      rect(0,y,left,row-1,active?'#3c5372':'#2c2c2f');
      g.save();g.beginPath();g.rect(0,y,left-6,row);g.clip();
      text(t.keys.length?'◆':'◇',10,y+16,t.keys.length?'#e4b05d':'#aaa');
      text(t.kind==='camera'?'摄像机':s.title(t),29,y+16,active?'#fff':'#c1c3c6');g.restore();
    });
    rect(0,0,w,top,'#2d2d30');
    text(valueMode?'通道数值':graph?'区间进度':'通道',12,17);
    const step=[1,2,5,10,12,20,25,50,100,200,500,1000,2000,5000,10000,20000,50000,100000].find(n=>n*span>55)||100000;
    for(let i=Math.ceil(start/step)*step;i<=end;i+=step){
      const px=Math.round(x(i))+.5;
      line(px,top,px,h,'#ffffff13');line(px,top-6,px,top,'#939496');text(i,px+3,15);
      if(step>=5)for(let j=1;j<=4;j++)line(px-span*j*step/5,top-3,px-span*j*step/5,top,'#69696e');
    }
    if(valueMode)valueCurve(s.track());
    else if(graph)curve(s.track()||{keys:[]});
    else tracks.slice(scroll).forEach((t,i)=>{
      const py=top+i*row+row/2;if(py>h)return;
      const begin=t.keys.length?Math.max(left,x(t.keys[0].frame)):left;
      if(t.keys.length>1)rect(begin,py-2,Math.max(0,x(t.keys.at(-1).frame)-begin),4,'#bd915d56');
      for(const k of t.keys){
        if(k.frame<start||k.frame>end)continue;
        const px=x(k.frame);points.push({px,py,n:k.frame,t});diamond(px,py,same(t,s.current)&&k.frame===s.frame);
      }
    });
    if(!s.clip.tracks.length)text('按 I 插入关键帧',left+20,top+row+21,'#9b9da3');
    const here=drag?.n!=null?drag.next:s.frame,px=x(here);
    line(px,top-3,px,h,'#64a8ff',1.5);line(left,0,left,h,'#151517');
    const bw=16+String(here).length*7,bx=clamp(px-bw/2,left+1,w-bw);
    g.fillStyle='#477cc0';g.beginPath();g.roundRect(bx,2,bw,20,4);g.fill();text(here,bx+8,16,'#fff');
    const hint=valueMode?'拖动关键帧调整帧号和数值':graph?'选中前一帧，设为贝塞尔后拖动手柄':'空格 播放    I 插帧    拖动 移帧';
    footer.textContent=s.missing||labels[s.current.kind]+'   ·   '+((s.frame-start)/fps).toFixed(2)+' s / '+((end-start+1)/fps).toFixed(2)+' s          '+hint;
  }
  canvas.onwheel=e=>{if(!graph){e.preventDefault();scroll+=Math.sign(e.deltaY);draw();}};
  canvas.onpointerdown=e=>{
    if(e.button||s.exporting)return;
    const {offsetX:px,offsetY:py}=e;
    canvas.setPointerCapture(e.pointerId);canvas.focus();s.stop();
    const handle=handles.find(p=>Math.hypot(px-p.px,py-p.py)<9);
    if(handle){drag=handle;return;}
    if(px<left){
      const t=tracks[Math.floor((py-top)/row)+scroll];if(!graph&&t&&py>=top)s.select(t.kind,t.target);return;
    }
    const pt=points.find(p=>Math.hypot(px-p.px,py-p.py)<=8);
    if(pt){s.select(pt.t.kind,pt.t.target);s.seek(pt.n);drag={...pt,next:pt.n};}
    else{drag={};s.seek(inverse(px));}
  };
  canvas.onpointermove=e=>{
    if(!drag)return;
    if(drag.ease){drag.ease[drag.j]=clamp((e.offsetY-drag.low)/(drag.high-drag.low),0,1);draw();}
    else if(drag.n!=null){
      drag.next=inverse(e.offsetX);
      if(drag.scalar){
        const [,,min,max]=groups[s.current.kind].find(([,i])=>i===component);
        drag.value=clamp(drag.initial+(drag.py-e.offsetY)*drag.scalar,min,max);
      }
      draw();
    }
    else s.seek(inverse(e.offsetX));
  };
  canvas.onpointerup=()=>{
    const old=drag;drag=null;
    if(old?.ease)s.changeKey({ease:old.ease});
    if(old?.n!=null&&(old.n!==old.next||old.value!=null)&&s.key()){
      const values=s.key().values.slice();
      if(old.value!=null)values[component]=old.value;
      s.changeKey({frame:old.next,values});
    }
    draw();
  };
  canvas.onpointercancel=()=>{drag=null;draw();};
  const observer=new ResizeObserver(draw);observer.observe(canvas);
  return {component(i){component=i;draw();},mode(v){graph=v!=='sheet';valueMode=v==='graph';draw();},sync:draw,dispose(){observer.disconnect();}};
}
