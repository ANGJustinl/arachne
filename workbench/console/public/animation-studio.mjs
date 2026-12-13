import {enhanceSelectMenu} from './paint-select.mjs';
import {poseKeys,reflected} from './animation-edit.mjs';
import {same} from './animation-session.mjs';

const sections=[['keys','关键帧'],['rig','绑定'],['shapes','形态'],['nla','动作'],['driver','驱动'],['sound','音频'],['io','交换']];
export function mountStudio(ctx,s,inspector,groups,{button,field,select,num,el}){
  const bar=el('div','motion-tabs'),panel=el('div','motion-inspector motion-studio editor-scroll');
  panel.hidden=true;ctx.host.prepend(bar);ctx.host.append(panel);
  let tab='keys',currentBone,currentShape,currentStrip=0,currentDriver=0,brush,oldClip,oldId,oldTarget;
  let currentAction=0,oldFrame;
  const settings={radius:36,value:1,amount:.015,axis:0,normalize:true,smooth:false,mirror:false};
  const closeBrush=()=>{if(brush){brush.close();brush=null;s.preview();}};
  const visit=key=>{
    closeBrush();tab=key;panel.scrollTop=0;
    for(const child of bar.children)child.setAttribute('aria-pressed',child.dataset.tab===tab);
    inspector.hidden=key!=='keys';panel.hidden=!inspector.hidden;
    if(key==='rig'&&s.clip.bones?.length&&!['bone','ik','object'].includes(s.current.kind))
      s.select('bone',s.clip.bones.find(b=>b.id===currentBone)?.id||s.clip.bones[0].id);
    if(key!=='keys')show();
  };
  for(const [key,label] of sections){
    const b=button('动画 · '+label,()=>visit(key),'',label);
    b.dataset.tab=key;bar.append(b);
  }
  visit('keys');
  const tip=text=>panel.append(el('p','motion-tip',text));
  const heading=text=>panel.append(el('h4','',text));
  const row=(...controls)=>{const r=el('div','motion-controls');r.append(...controls);panel.append(r);};
  const act=(text,fn,primary=false)=>button(text,async()=>{
    try{await fn();}catch(e){s.error(e);}
  },primary?'motion-primary':'');
  const pick=(label,options,value,change)=>field(panel,label,select(label,options,value,change));
  const scalar=(label,value,min,max,step,fn)=>field(panel,label,num(label,value,min,max,step,fn));
  const input=(label,value,fn)=>{
    const n=el('input','');n.type='text';n.setAttribute('aria-label',label);n.value=value;
    n.onchange=()=>fn(n.value.trim());field(panel,label,n);return n;
  };
  const view=()=>{const v=s.getView();if(!v)throw Error('请先载入视口');return v;};
  const save=patch=>s.write({...s.clip,...patch});
  function editTrack(kind,id){s.select(kind,id);visit('keys');}
  function weightTools(){
    pick('笔刷模式',[[0,'绘制'],[1,'平滑']],+settings.smooth,v=>settings.smooth=!!+v);
    pick('自动归一化',[[1,'开启'],[0,'关闭']],+settings.normalize,v=>settings.normalize=!!+v);
    pick('左右镜像',[['off','关闭'],[0,'X 轴'],[1,'Y 轴'],[2,'Z 轴']],settings.mirror?settings.axis:'off',v=>{
      settings.mirror=v!=='off';if(settings.mirror)settings.axis=+v;
    });
  }
  function rig(shape){
    const prop=shape?'shapes':'bones',kind=shape?'shape':'bone',word=shape?'形态键':'骨骼';
    const items=s.clip[prop]||[],objects=s.entries('object').filter(([id])=>id!=='*');
    const active=items.find(o=>o.id===(shape?currentShape:currentBone))||items[0];
    const remember=id=>{if(shape)currentShape=id;else currentBone=id;};
    if(brush){
      heading(active.name);
      tip('在绑定姿态上拖动绘制，按住 Shift 擦除。');
      scalar('半径 px',settings.radius,2,300,1,x=>settings.radius=x);
      if(shape)scalar('法线偏移',settings.amount,-10,10,.001,x=>settings.amount=x);
      else scalar('笔刷权重',settings.value,0,1,.01,x=>settings.value=x);
      if(!shape)weightTools();
      row(act('应用笔触',async()=>{
        const other=!shape&&settings.mirror&&reflected(active,items);
        if(!shape&&settings.mirror&&!other)throw Error('请使用 .L / .R 或左、右命名配对骨骼');
        const data=shape?items.map(o=>o===active?{...o,deltas:brush.edits}:o):brush.weights(items,other);
        if(await save({[prop]:data})){closeBrush();show();}
      },true),act('取消绘制',()=>{closeBrush();show();}));
      return;
    }
    if(!objects.length){tip('请选择有网格的工程');return;}
    let target=s.current.kind==='object'&&s.current.target!=='*'?s.current.target:active?.object||objects[0][0];
    pick('绑定物体',objects,target,id=>target=id);
    row(act('新建'+word,async()=>{
      const id=crypto.randomUUID(),label=objects.find(o=>o[0]===target)[1];
      const item={id,object:target,name:label+' · '+word+' '+(items.filter(o=>o.object===target).length+1)};
      if(shape)item.deltas={};
      else Object.assign(item,view().animationBounds(target),{chain:0,parent:'',weight:1,weights:{}});
      remember(id);
      const values=shape?[0]:[0,0,0,0,0,0],track={kind,target:id,keys:[{frame:s.frame,values,interpolation:'smooth'}]};
      if(await save({[prop]:[...items,item],tracks:[...s.clip.tracks,track]}))s.select(kind,id);
    },true));
    if(!active){tip(shape?'新建后在模型上刷出形变，再为影响值插帧。':'骨骼以零件包围盒的长轴为初始方向。');return;}
    const change=patch=>save({[prop]:items.map(o=>o===active?{...o,...patch}:o)});
    heading(word+'设置');
    pick('当前'+word,items.map(o=>[o.id,o.name]),active.id,id=>{remember(id);s.select(kind,id);show();});
    input(word+'名称',active.name,name=>name&&change({name}));
    tip('绑定于 '+(objects.find(o=>o[0]===active.object)?.[1]||active.object));
    if(!shape){
      pick('父骨骼',[['','无'],...items.slice(0,items.indexOf(active)).map(o=>[o.id,o.name])],active.parent||'',parent=>change({parent}));
      for(const [prop,label] of [['head','头部'],['tail','尾部']]){
        const line=el('div','motion-controls');
        active[prop].forEach((v,i)=>{
          const n=num(label+' '+'XYZ'[i],v,-100000,100000,.001,x=>{
            const p=active[prop].slice();p[i]=x;change({[prop]:p});
          });
          line.append(n);
        });
        field(panel,label+' XYZ',line);
      }
      const ids=new Set(s.joints.has(active.id)?s.joints:[active.id]);
      const pose=(op,all=false)=>s.write(poseKeys(s.clip,s.frame,s.pose,all?new Set(items.map(b=>b.id)):ids,op,settings.axis));
      heading('姿态 · 已选 '+ids.size);
      tip('在视口点选骨骼，Shift 加选。镜像按左 / 右或 .L / .R 配对。');
      row(act('所选插帧',()=>pose('key'),true),act('全部插帧',()=>pose('key',true)));
      pick('姿态镜像轴',[[0,'X'],[1,'Y'],[2,'Z']],settings.axis,v=>settings.axis=+v);
      row(act('镜像姿态',()=>pose('mirror')),act('重置姿态',()=>pose('reset')));
      heading('反向运动学 · IK');
      scalar('IK 链长',active.chain||0,0,16,1,chain=>{
        const tracks=s.clip.tracks.slice();
        if(chain&&!tracks.some(o=>o.kind==='ik'&&o.target===active.id))
          tracks.push({kind:'ik',target:active.id,keys:[{frame:s.frame,values:active.tail,interpolation:'linear'}]});
        save({bones:items.map(o=>o===active?{...o,chain}:o),tracks});
      });
      if(active.chain){
        const mixes=active.mixes||{};
        const frames=Object.keys(mixes).map(Number);
        const a=frames.findLast(n=>n<=s.frame)??frames[0],b=frames.find(n=>n>=s.frame)??frames.at(-1);
        const u=a===b?0:(s.frame-a)/(b-a);
        let mix=frames.length?mixes[a]+(mixes[b]-mixes[a])*u*u*(3-2*u):active.blend??1;
        scalar('IK 影响',mix,0,1,.01,v=>{mix=v;});
        row(act('记录 IK 影响',()=>change({mixes:{...mixes,[s.frame]:mix}})),
          act('应用固定影响',()=>change({mixes:{},blend:mix})));
        tip('0 为 FK，1 为 IK。记录不同帧可平滑切换。固定影响会移除混合关键帧。');
      }
      if(active.chain===2){
        const pole=active.pole||active.head;
        const line=el('div','motion-controls');
        for(const [i,x] of pole.entries())line.append(num('极向目标 '+'XYZ'[i],x,-100000,100000,.001,v=>{
          const p=pole.slice();p[i]=v;change({pole:p});
        }));
        field(panel,'极向目标 XYZ',line);
        const [lo,hi]=active.bend||[0,180];
        scalar('最小弯曲 °',lo,0,hi,.1,v=>change({bend:[v,hi]}));
        scalar('最大弯曲 °',hi,lo,180,.1,v=>change({bend:[lo,v]}));
        row(act('恢复自由弯曲',()=>change({pole:undefined,bend:undefined})));
      }
      row(act('编辑 FK',()=>editTrack('bone',active.id)),...(active.chain?[act('编辑 IK',()=>editTrack('ik',active.id))]:[]));
    }else{
      row(act('编辑形态影响',()=>editTrack(kind,active.id)));
      tip('默认影响为 0。给形态影响插入 0 和 1 两个关键帧，预览从原形到雕刻结果的变化。');
    }
    const data=shape?'deltas':'weights';
    heading((shape?'形态雕刻':'权重绘制')+' · '+Object.keys(active[data]||{}).length+' 顶点');
    scalar('半径 px',settings.radius,2,300,1,x=>settings.radius=x);
    if(shape)scalar('法线偏移',settings.amount,-10,10,.001,x=>settings.amount=x);
    else scalar('笔刷权重',settings.value,0,1,.01,x=>settings.value=x);
    if(!shape){
      row(act(active.weightLocked?'解锁权重':'锁定权重',()=>change({weightLocked:!active.weightLocked})));
      if(!active.weightLocked){
        scalar('默认权重',active.weight,0,1,.01,weight=>change({weight}));
        weightTools();
      }
    }
    const mode=shape?'绘制形态':'绘制权重';
    if(shape||!active.weightLocked)
    row(act(mode,()=>{
      s.stop();const v=view();brush=v.animationBrush(active,shape,settings);
      v.animationTools(null);v.animationFrame(null);show();
    },true),act('清空笔触',()=>change({[data]:{}})));
    row(act('删除'+word,async()=>{
      if(!shape&&items.some(b=>b.parent===active.id))throw Error('请先解除子骨骼的父级');
      if(!confirm('删除「'+active.name+'」及关联的动画？'))return;
      const keep=o=>o.target!==active.id;
      if(await save({[prop]:items.filter(o=>o!==active),tracks:s.clip.tracks.filter(keep),
        actions:(s.clip.actions||[]).filter(o=>keep(o.track)),strips:(s.clip.strips||[]).filter(o=>keep(o.action)),drivers:(s.clip.drivers||[]).filter(o=>keep(o)&&o.source!==active.id)})){
        s.select('object',active.object);
      }
    }));
  }
  function nla(){
    const list=s.clip.strips||[],t=s.track();
    const library=s.clip.actions||[];
    currentAction=Math.max(0,Math.min(currentAction,library.length-1));
    const entry=library[currentAction];
    heading('动作库');
    if(t)row(act('保存当前轨道为动作',()=>{
      const track=structuredClone(t);delete track.parent;
      currentAction=library.length;
      save({actions:[...library,{name:s.title(t)+' · '+(library.length+1),track}]});
    }));
    if(entry){
      pick('库中动作',library.map((a,i)=>[i,a.name]),currentAction,n=>{currentAction=+n;show();});
      input('动作名称',entry.name,name=>name&&save({actions:library.map(a=>a===entry?{...a,name}:a)}));
      row(act('插入动作',()=>{
        const action=structuredClone(entry.track);
        if(t?.kind===action.kind)action.target=t.target;
        let tracks=s.clip.tracks;
        if(!tracks.some(x=>same(x,action)))tracks=[...tracks,{kind:action.kind,target:action.target,keys:[{...action.keys[0],frame:s.frame}]}];
        currentStrip=list.length;
        const length=action.keys.at(-1).frame-action.keys[0].frame+1;
        save({tracks,strips:[...list,{action,name:entry.name,lane:0,start:s.frame,length,repeat:1,influence:1,add:false,muted:false}]});
      },true),act('移除库中动作',()=>save({actions:library.filter(a=>a!==entry)})));
    }
    heading('非线性动画 · NLA');
    if(t){
      tip('当前轨道 · '+s.title(t));
      row(act('从当前轨道创建片段',()=>{
        const action=structuredClone(t);delete action.parent;
        const length=action.keys.at(-1).frame-action.keys[0].frame+1;
        currentStrip=list.length;
        save({strips:[...list,{name:s.title(t)+' · '+(list.length+1),action,start:s.frame,length,repeat:1,influence:1,add:false,muted:false}]});
      },true));
    }else tip('先在摄影表选择已有关键帧的轨道');
    if(!list.length)return;
    currentStrip=Math.min(currentStrip,list.length-1);
    const item=list[currentStrip],patch=p=>save({strips:list.map(o=>o===item?{...o,...p}:o)});
    pick('动作片段',list.map((o,i)=>[i,(o.muted?'○ ':'')+o.name]),currentStrip,n=>{currentStrip=+n;show();});
    input('片段名称',item.name,name=>name&&patch({name}));
    scalar('混合轨道',(item.lane||0)+1,1,32,1,v=>patch({lane:v-1}));
    scalar('淡入帧数',item.fadeIn||0,0,100000,1,fadeIn=>patch({fadeIn}));
    scalar('淡出帧数',item.fadeOut||0,0,100000,1,fadeOut=>patch({fadeOut}));
    scalar('片段起点',item.start,0,100000,1,start=>patch({start}));
    scalar('单次帧数',item.length,1,100001,1,length=>patch({length}));
    scalar('重复次数',item.repeat,1,1000,1,repeat=>patch({repeat}));
    scalar('混合权重',item.influence,0,1,.01,influence=>patch({influence}));
    pick('混合方式',[[0,'替换'],[1,'叠加位移']],+item.add,v=>patch({add:!!+v}));
    row(act(item.muted?'启用片段':'静音片段',()=>patch({muted:!item.muted})),act('复制到当前帧',()=>{
      currentStrip=list.length;save({strips:[...list,{...item,start:s.frame,name:item.name+' 副本'}]});
    }),act('删除片段',()=>save({strips:list.filter(o=>o!==item)})));
    const move=step=>{
      const strips=list.slice();
      strips.splice(currentStrip,1);currentStrip+=step;strips.splice(currentStrip,0,item);
      save({strips});
    };
    if(list.length>1){
      const before=act('上移',()=>move(-1)),after=act('下移',()=>move(1));
      before.disabled=!currentStrip;after.disabled=currentStrip===list.length-1;
      row(before,after);
    }
    tip('从低轨到高轨混合。同轨按列表顺序。高轨淡入时与下方重叠片段交叉过渡。Alt 拖动片段移帧。');
    if(!s.clip.tracks.some(t=>same(t,item.action)))tip('原轨道已移除，片段暂停生效。');
  }
  function drivers(){
    const tracks=s.clip.tracks,list=s.clip.drivers||[];
    if(!tracks.length){tip('先插入关键帧，再设置驱动器。');return;}
    const options=tracks.flatMap((t,j)=>groups[t.kind].map(([label,i])=>[j+'/'+i,s.title(t)+' · '+label]));
    const pickIndex=(kind,target,index)=>tracks.findIndex(t=>t.kind===kind&&t.target===target)+'/'+index;
    const resolve=id=>{const [j,i]=id.split('/').map(Number);return {...tracks[j],index:i};};
    currentDriver=Math.min(currentDriver,list.length);
    const item=list[currentDriver];
    pick('驱动器',[...list.map((o,i)=>[i,(o.muted?'○ ':'')+s.title(o)+' · '+o.expression]),[list.length,'新建驱动器']],currentDriver,v=>{currentDriver=+v;show();});
    let src=item?pickIndex(item.sourceKind,item.source,item.sourceIndex):options[0][0];
    let dst=item?pickIndex(item.kind,item.target,item.index):Math.max(0,tracks.indexOf(s.track()))+'/0';
    let expr=item?.expression||'x';
    pick('输入 x',options,src,v=>src=v);pick('输出通道',options,dst,v=>dst=v);
    input('表达式',expr,v=>expr=v);
    tip('支持 x、frame、time（秒）、pi、sin、cos、abs 和四则运算。例：sin(time * pi) * 30');
    row(act('应用驱动',()=>{
      const from=resolve(src),to=resolve(dst);
      if(!from.kind||!to.kind||to.locked)throw Error('请选择有效输入和未锁定的输出');
      const drivers=list.slice();
      drivers[currentDriver]={kind:to.kind,target:to.target,index:to.index,expression:expr,
        sourceKind:from.kind,source:from.target,sourceIndex:from.index,muted:false};
      save({drivers});
    },true));
    if(item)row(act(item.muted?'启用驱动':'静音驱动',()=>save({drivers:list.map(d=>d===item?{...d,muted:!d.muted}:d)})),
      act('删除驱动',()=>save({drivers:list.filter(d=>d!==item)})));
  }
  function files(text,accept,fn,multiple=false){
    const file=el('input','');file.type='file';file.accept=accept;file.hidden=true;file.multiple=multiple;
    file.setAttribute('aria-label',text+'文件');
    file.onchange=async()=>{
      const files=Array.from(file.files);if(!files.length)return;
      file.value='';
      const revision=s.document.revision,id=s.document.id;
      try{
        const result=await fn(files);
        if(result&&s.document.id===id&&s.document.revision===revision)await save(result);
        else if(result)throw Error('工程已变化，请重新导入');
      }catch(e){s.error(e);}
    };
    panel.append(file);return act(text,()=>file.click(),true);
  }
  function sound(){
    const a=s.clip.audio;
    row(files('载入音频','audio/*',async ([file])=>({audio:await s.audio.load(file,a?.start??s.clip.start)})));
    if(a){
      const patch=p=>save({audio:{...a,...p}});
      heading(a.name+' · '+a.duration.toFixed(2)+' s');
      scalar('音频起点',a.start,-100000,100000,1,start=>patch({start}));
      scalar('音量',a.volume,0,1,.01,volume=>patch({volume}));
      row(act(a.muted?'取消静音':'静音',()=>patch({muted:!a.muted})),act('移除音频',()=>save({audio:undefined})));
    }
    tip('波形随工程保存，原音频缓存在本机浏览器中。仅用于同步预览，视频导出不含音轨。');
  }
  function exchange(){
    heading('交换物体与骨骼动作');
    row(files('导入动画','.glb,.gltf,.fbx,.bin',async files=>{
      const {readMotion}=await import('./animation-exchange.mjs');
      const result=await readMotion(files,s);
      if(!confirm(result.summary))return;
      return result.patch;
    },true));
    const output=(type,full=false)=>async()=>{
      const {writeMotion}=await import('./animation-exchange.mjs');
      const clip=s.clip;
      const blob=await writeMotion(clip,type,full?await view().animationBindData(clip):null);
      const a=el('a','');a.download=(full?'Arachne-rig.':'Arachne-motion.')+type;a.href=URL.createObjectURL(blob);a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    };
    row(act('导出 glTF',output('gltf')),act('导出 FBX',output('fbx')));
    tip('按名称匹配变换通道。导入 glTF 时可同时选择配套的 .bin。');
    heading('交付绑定模型');
    row(act('绑定模型 glTF',output('gltf',true),true),act('绑定模型 FBX',output('fbx',true)));
    tip('包含网格、骨架、蒙皮、形态键和逐帧烘焙的动作。材质贴图和音频需单独交付。');
  }
  function show(){
    panel.replaceChildren();
    if(tab==='rig'||tab==='shapes')rig(tab==='shapes');
    if(tab==='nla')nla();
    if(tab==='driver')drivers();
    if(tab==='sound')sound();
    if(tab==='io')exchange();
    panel.querySelectorAll('select').forEach(n=>enhanceSelectMenu(n));
  }
  return {sync(){
    if(oldId!==s.document?.id){oldId=s.document?.id;currentBone=currentShape=null;currentDriver=currentStrip=0;}
    if(oldClip!==s.clip||oldTarget!==s.current||brush&&(s.playing||s.exporting)||tab==='rig'&&!brush&&!s.playing&&oldFrame!==s.frame){
      oldFrame=s.frame;
      closeBrush();oldClip=s.clip;oldTarget=s.current;
      if(['bone','ik'].includes(oldTarget.kind))currentBone=oldTarget.target;
      if(oldTarget.kind==='shape')currentShape=oldTarget.target;
      if(tab!=='keys')show();
    }
  },dispose:closeBrush};
}
