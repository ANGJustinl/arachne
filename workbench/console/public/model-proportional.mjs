import {createContextActions,chromeButton} from './area-chrome.mjs';

export const falloffs=['平滑','线性','尖锐','根号','球形','恒定'];
export const radiusLabel=r=>!r?'自动':r>=1?+(r.toPrecision(4))+' m':+(r*1000).toPrecision(4)+' mm';
export function createModelProportional({saved,onChange,focus,error}){
  const state={enabled:saved?.enabled===true,connected:saved?.connected===true,
    curve:Number.isInteger(saved?.curve)&&falloffs[saved.curve]?saved.curve:0,
    radius:Number.isFinite(saved?.radius)&&saved.radius>=0&&saved.radius<=10000?saved.radius:0};
  const root=document.createElement('div');root.className='model-snapping model-proportional';
  const menu=createContextActions('比例编辑设置',error,'model-command-list');
  const button=chromeButton(document.createElement('button'),'proportional','比例编辑');
  const options=document.createElement('button');
  button.type=options.type='button';
  options.setAttribute('aria-label','比例编辑设置');
  button.onclick=toggle;
  options.onclick=()=>{
    const rect=options.getBoundingClientRect();
    menu.open({clientX:rect.left,clientY:rect.bottom},'比例编辑设置',items());
  };
  menu.bindTrigger(options);root.append(button,options);
  function sync(){
    button.setAttribute('aria-pressed',String(state.enabled));
    button.title='比例编辑 · O · 变换中滚轮调半径';
    options.title=falloffs[state.curve]+' · '+radiusLabel(state.radius)+(state.connected?' · 仅相连':'');
  }
  function change(patch){
    Object.assign(state,patch);sync();onChange();focus();
  }
  function toggle(){if(!button.disabled)change({enabled:!state.enabled});}
  const check=enabled=>enabled?'snapCheck':'';
  function items(){
    return [{label:'仅相连',icon:check(state.connected),run:()=>change({connected:!state.connected,enabled:true})},
      {label:'影响半径 · '+radiusLabel(state.radius),icon:'proportional',
        children:[0,.005,.01,.025,.05,.1,.25,.5,1,2,5,10].map(radius=>({
          label:radiusLabel(radius),icon:check(radius===state.radius),run:()=>change({radius,enabled:true})
        }))},null,...falloffs.map((label,curve)=>({label,icon:check(curve===state.curve),
        run:()=>change({curve,enabled:true})}))];
  }
  sync();
  return {root,toggle,items,read:()=>({...state}),close:menu.close,dispose:menu.dispose,
    remember(radius){state.radius=radius;sync();onChange();},
    sync(show,busy){root.hidden=!show;button.disabled=options.disabled=busy;}};
}
