// Source extension for Arachne 0.2.5. Private host modules are imported only on demand.
import {tilePng,downloadTexture} from './texture-output.mjs';
import {textureLayout,tileMap} from './texture-layout.mjs';

const limit=512*1024**2;
const channels=['color','metallic','roughness','normal'];
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const available=(doc,slot)=>[...new Set([doc.source.material,slot,
  ...Object.keys(doc.paint.textureSets??{}),...Object.keys(doc.paint.textureLayout??{})].filter(Boolean))];

export async function readReport(file){
  if(!file||file.size>64*1024**2)throw Error('请选择不超过 64 MiB 的 prepare-report.json');
  const bytes=await file.arrayBuffer();
  const report=JSON.parse(new TextDecoder().decode(bytes));
  if(!report.vehicle||!Array.isArray(report.slots)||!report.slots.length||
      report.slots.some(s=>typeof s.name!=='string'||!Array.isArray(s.tiles)||
        s.tiles.some(t=>!Number.isInteger(t)||t<1001||t>1999)))throw Error('无法识别准备报告');
  return {report,hash:hex(await crypto.subtle.digest('SHA-256',bytes))};
}

export function plan(doc,source,selection,full){
  const rows=[],taken=new Set(),shared=[];
  for(const [index,s] of source.report.slots.entries()){
    const name=selection[index];
    if(!name)continue;
    if(!s.game_texture||!s.tiles.length)throw Error('材质槽没有游戏贴图绑定或瓦片 · '+s.name);
    if(taken.has(name))throw Error('重复映射纹理集 · '+name);
    taken.add(name);
    const {size,tiles}=textureLayout(doc,name);
    if(s.tiles.length>100)throw Error('当前纹理集超过 100 个瓦片 · '+name);
    const numbers=new Set(s.tiles);
    const extra=tiles.filter(t=>!numbers.has(t.number));
    if(extra.length)throw Error(name+' 包含报告之外的瓦片 '+extra.map(x=>x.number).join('、')+'，请核对 UV 和槽名');
    const base=s.tiles.filter(n=>!tileMap(tiles.find(t=>t.number===n),'color'));
    if(s.tiles.length>1&&base.length)shared.push(name+' · '+base.join('、'));
    rows.push({index,slot:s.name,source:name,size,tiles:s.tiles});
  }
  if(!rows.length)throw Error('请至少选择一个已绑定的材质槽');
  return {format:'camo-arachne/1',project:doc.id,revision:doc.revision,vehicle:source.report.vehicle,
    reportSha256:source.hash,channels:full?channels:['color'],rows,shared};
}

// One channel of one slot in memory, plus the already compressed PNG files.
export async function pack(doc,job,read,signal,progress){
  const {Zip,ZipPassThrough}=await import('three/addons/libs/fflate.module.js');
  const chunks=[];
  let error,total=0;
  const zip=new Zip((err,data)=>{if(err)error=err;else{total+=data.length;chunks.push(data);}});
  function check(){
    signal.throwIfAborted();
    const current=read();
    if(current?.id!==job.project||current?.revision!==job.revision)throw Error('工程或修订已变化，请重新导出');
    if(error)throw error;
    if(total>limit)throw Error('超过 512 MiB，请分批勾选材质槽或降低分辨率');
  }
  function add(name,bytes){
    check();
    const entry=new ZipPassThrough(name);
    zip.add(entry);entry.push(bytes,true);
    check();
  }
  add('manifest.json',new TextEncoder().encode(JSON.stringify(job)));
  for(const row of job.rows){
    const layout=textureLayout(doc,row.source);
    for(const channel of job.channels){
      let fallback;
      for(const number of row.tiles){
        check();
        progress(row.source+' · '+number+' · '+channel);
        const tile=layout.tiles.find(t=>t.number===number);
        const get=()=>tilePng(doc,row.source,number,channel,signal);
        const blob=await (tileMap(tile,channel)?get():(fallback??=get()));
        if(blob.size+total>limit)throw Error('超过 512 MiB，请分批选择材质槽或降低分辨率');
        add('s'+row.index+'/'+channel+'.'+number+'.png',new Uint8Array(await blob.arrayBuffer()));
      }
    }
  }
  const reply=await fetch('/api/projects/'+encodeURIComponent(job.project)+'?fields=revision',{signal,cache:'no-store'});
  if(!reply.ok||(await reply.json()).revision!==job.revision)throw Error('无法确认导出修订，已取消。请刷新工程');
  zip.end();check();
  return new Blob(chunks,{type:'application/zip'});
}

export async function camoDialog({read,slot,run}){
  const doc=read(),names=available(doc,slot);
  const dialog=document.createElement('dialog');
  dialog.setAttribute('aria-label','Camo Translator');
  dialog.style.cssText='font:14px/1.55 system-ui;color:#edf0f4;background:#22252b;border:1px solid #555e69;border-radius:12px;padding:22px;width:min(560px,85vw);max-height:80vh;overflow:auto;color-scheme:dark';
  dialog.innerHTML='<strong style="font-size:18px">Camo Translator</strong><p>选择与当前绘制模型配套的 prepare-report.json。请保留原 UV 和材质槽。</p>'+
    '<input type="file" accept=".json"><p data-meta></p><div data-rows></div>'+
    '<p><label><input type="checkbox" data-full> 同时导出金属度、粗糙度和法线</label></p>'+
    '<p data-warning style="color:#f7c587;overflow-wrap:anywhere"></p>'+
    '<label data-accept hidden><input type="checkbox"> 确认这些底色瓦片使用共享图层</label>'+
    '<p role="status" style="overflow-wrap:anywhere;white-space:pre-line"></p>'+
    '<div style="display:flex;gap:12px;justify-content:flex-end"><button type="button" data-cancel>关闭</button>'+
    '<button type="button" data-build disabled>导出交接包</button></div>';
  const get=q=>dialog.querySelector(q),build=get('[data-build]'),cancel=get('[data-cancel]'),
    warning=get('[data-warning]'),accept=get('[data-accept]'),agree=accept.querySelector('input'),
    status=get('[role=status]'),rows=get('[data-rows]'),pick=get('[type=file]'),full=get('[data-full]');
  let source,job,controls=[],controller;
  const update=()=>{
    job=null;build.disabled=true;status.textContent='';warning.textContent='';accept.hidden=true;
    if(!source)return;
    try{
      job=plan(doc,source,controls.map(c=>c.value),full.checked);
      accept.hidden=!job.shared.length;
      if(job.shared.length)warning.textContent='未独立设置底色，将沿用共享图层。'+job.shared.join(' / ');
      build.disabled=!accept.hidden&&!agree.checked;
    }catch(e){status.textContent=e.message;}
  };
  pick.onchange=async()=>{
    source=null;controls=[];rows.replaceChildren();get('[data-meta]').textContent='';agree.checked=false;update();
    if(!pick.files.length)return;
    pick.disabled=true;
    try{
      source=await readReport(pick.files[0]);
      get('[data-meta]').textContent=source.report.vehicle+' · r'+doc.revision+'　选择对应的 Arachne 纹理集';
      for(const s of source.report.slots){
        const line=document.createElement('label'),list=document.createElement('select');
        line.style.cssText='display:flex;justify-content:space-between;gap:12px;margin:9px 0;overflow-wrap:anywhere';
        list.style.cssText='max-width:48%;min-width:130px';
        line.append(document.createTextNode(s.name+' · '+s.tiles.length+' 张'),list);
        rows.append(line);controls.push(list);
        list.disabled=!s.game_texture||!s.tiles.length;
        list.add(new Option(list.disabled?'未绑定或空槽':'跳过',''));
        if(!list.disabled)for(const n of names)list.add(new Option(n,n));
        if(!list.disabled&&names.includes(s.name))list.value=s.name;
        list.onchange=()=>{agree.checked=false;update();};
      }
      update();
    }catch(e){status.textContent=e.message;}
    finally{pick.disabled=false;}
  };
  full.onchange=agree.onchange=update;
  dialog.onclose=()=>{controller?.abort();dialog.remove();};
  cancel.onclick=()=>controller?controller.abort():dialog.close();
  build.onclick=async()=>{
    if(controller||!job||build.disabled)return;
    const snapshot=job;
    controller=new AbortController();
    const buttons=[pick,full,agree,build,...controls].filter(x=>!x.disabled);
    buttons.forEach(x=>x.disabled=true);cancel.textContent='取消';
    try{
      const ok=await run(async()=>{
        try{
          const blob=await pack(doc,snapshot,read,controller.signal,s=>status.textContent=s);
          const key=snapshot.rows.map(x=>x.index).join('-').slice(0,40);
          const name='Camo-r'+snapshot.revision+'-s'+key+'.zip';
          downloadTexture(blob,name);
          status.textContent='已请求下载 '+name+'。保存到工作区的 inbox 目录。';
        }catch(e){status.textContent=e.name==='AbortError'?'已取消':e.message;throw e;}
      });
      if(ok===undefined)status.textContent='工作台忙，请稍后再试';
    }finally{controller=null;buttons.forEach(x=>x.disabled=false);cancel.textContent='关闭';}
  };
  document.body.append(dialog);dialog.showModal();
}
