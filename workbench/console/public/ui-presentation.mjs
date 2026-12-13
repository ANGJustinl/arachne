import {delay} from './ui-flow.mjs';

// Presentation owns only overlay nodes. In particular, intermediate numeric
// samples never reach oninput/onchange and cannot create extra history.
export function presenter(speed){
  const overlay=document.createElement('div');
  overlay.className='flow-stage';overlay.setAttribute('aria-hidden','true');
  overlay.innerHTML=`<div class="flow-box"></div><div class="flow-pointer">
    <svg width="28" height="31" viewBox="0 0 28 31"><path d="M2 2L24 17L14 18L9 28Z" fill="white" stroke="#181b21" stroke-width="1.6"/></svg>
    <i></i><b hidden></b></div><div class="flow-caption"></div>`;
  document.body.append(overlay);
  const [box,pointer,caption]=overlay.children,number=pointer.lastElementChild;
  let x=innerWidth*.44,y=innerHeight*.46;
  const pos=(a,b)=>'translate('+a+'px,'+b+'px)';
  const ease='cubic-bezier(.3,.05,.24,1)';
  return {
    async before(step,item,signal){
      caption.textContent=step.caption??'';
      number.hidden=box.hidden=true;
      if(!item||step.op==='stroke'||step.op==='drag'&&['keys','objects','layout'].includes(step.value.kind)||step.target==='timeline.scrub')return;
      const r=item.face.getBoundingClientRect(),a=r.x+r.width*.54,b=r.y+r.height*.55;
      const duration=Math.min(550,180+Math.hypot(a-x,b-y)*.33)/speed;
      pointer.style.transform=pos(a,b);
      pointer.animate([{transform:pos(x,y)},{transform:pos(a,b)}],{duration,easing:ease});
      x=a;y=b;
      await delay(duration,signal);
      Object.assign(box.style,{transform:pos(r.x-3,r.y-3),width:r.width+6+'px',height:r.height+6+'px'});
      box.hidden=false;
      if(step.op==='reveal')return;
      pointer.querySelector('i').animate([{transform:'scale(.25)',opacity:1},{transform:'scale(1.4)',opacity:0}],{duration:400/speed});
      if(step.op==='set'&&typeof step.value==='number'&&Number.isFinite(item.e.valueAsNumber)){
        const from=item.e.valueAsNumber,start=performance.now();
        number.hidden=false;
        number.style.left=a>innerWidth-110?'-80px':'21px';
        for(;;){
          const t=Math.min(1,(performance.now()-start)*speed/520);
          const increment=Number(item.e.step)||1;
          const at=from+(step.value-from)*t*t*(3-2*t);
          number.textContent=t===1?step.value:Number((from+Math.round((at-from)/increment)*increment).toFixed(5));
          if(t===1)break;
          await delay(16,signal);
        }
      }else await delay(140/speed,signal);
    },
    async gesture(frames,draw,signal,interpolate=false){
      box.hidden=true;
      const started=performance.now();
      pointer.classList.add('flow-held');
      try{
        for(const [i,t] of frames){
          signal.throwIfAborted();
          if(interpolate&&i===1){
            const [a,b]=draw(i);
            pointer.animate([{transform:pos(x,y)},{transform:pos(a,b)}],{duration:t/speed,easing:ease});
          }
          const remaining=started+t/speed-performance.now();
          if(remaining>0)await delay(remaining,signal);
          const point=draw(i);
          if(!point)continue;
          const [a,b,n]=point;
          x=a;y=b;pointer.style.transform=pos(x,y);
          number.hidden=n===undefined;
          if(!number.hidden){number.textContent=n;number.style.left=a>innerWidth-110?'-80px':'21px';}
        }
      }finally{pointer.classList.remove('flow-held');}
    },
    after(step,signal){
      const hold=step.caption?Math.min(7000,Math.max(950,step.caption.length*90)):
        ['wait','assert','checkpoint','pause'].includes(step.op)?0:440;
      return delay(hold/speed,signal);
    },
    dispose(){overlay.remove();}
  };
}
