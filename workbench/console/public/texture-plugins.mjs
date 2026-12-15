import {activeExtension,textureContributions} from './extension-center.mjs';
// Only the host catalog can provide module entry points. Third-party panels
// are mounted by the extension center, never imported into the workbench.
import {textureLayout,tileMap} from './texture-layout.mjs';
import {paintChannels} from './paint-channels.mjs';
import {tilePng,downloadTexture} from './texture-output.mjs';

export function texturePlugins(){return textureContributions();}

// Only expose stable identifiers and channel metadata. Keep the document and its
// writable layer stacks in the host, including the primary (unfocused) material.
export function textureContext({read,slot,run,signal}){
  const doc=read(),{id,revision}=doc;
  const names=Object.freeze([...new Set([doc.source.material,slot,
    ...Object.keys(doc.paint.textureSets??{}),...Object.keys(doc.paint.textureLayout??{})].filter(Boolean))]);
  function current(){
    signal.throwIfAborted();
    const live=read();
    if(live?.id!==id||live?.revision!==revision)throw Error('工程或修订已变化，请重新导出');
  }
  function layout(name){
    current();
    if(!names.includes(name))throw Error('未知纹理集 · '+name);
    const {size,tiles}=textureLayout(doc,name);
    return {size,tiles:tiles.map(t=>({number:t.number,
      channels:paintChannels.filter(key=>tileMap(t,key))}))};
  }
  async function png(name,number,channel,abort){
    current();
    if(!names.includes(name)||!Number.isInteger(number)||number<1001||number>1999||!paintChannels.includes(channel))
      throw Error('纹理集、瓦片或通道无效');
    const combined=abort?AbortSignal.any([signal,abort]):signal;
    combined.throwIfAborted();
    const blob=await tilePng(doc,name,number,channel,combined);
    combined.throwIfAborted();current();
    return blob;
  }
  async function verify(abort){
    current();
    const reply=await fetch('/api/projects/'+encodeURIComponent(id)+'?fields=revision',
      {signal:abort?AbortSignal.any([signal,abort]):signal,cache:'no-store'});
    if(!reply.ok||(await reply.json()).revision!==revision)throw Error('无法确认导出修订，已取消。请刷新工程');
    current();
  }
  return Object.freeze({api:1,id,revision,slot,names,layout,png,current,verify,run,signal,download:downloadTexture});
}

export function mountTexturePlugins(body,host,plugins){
  const section=document.createElement('div');body.append(section);
  let stop;
  function mount(){
    stop?.();section.replaceChildren();
    stop=mountEntries(section,host,plugins??texturePlugins());
  }
  mount();window.addEventListener('arachne-extensions',mount);
  const cancel=()=>stop?.();
  cancel.dispose=()=>{window.removeEventListener('arachne-extensions',mount);cancel();};
  return cancel;
}
function mountEntries(body,host,plugins){
  const ids=new Set();
  let opening=false,active;
  for(const plugin of plugins){
    if(plugin.api!==1||!/^[a-z][a-z0-9-]*$/.test(plugin.id)||ids.has(plugin.id)||
       !plugin.label||typeof plugin.load!=='function')throw Error('无效或重复的纹理插件 · '+plugin.id);
    ids.add(plugin.id);
    const line=document.createElement('div'),button=document.createElement('button');
    line.className='texture-line';button.type='button';button.textContent=plugin.label;
    button.dataset.flow='texture.'+plugin.id;line.append(button);body.append(line);
    button.onclick=async()=>{
      if(document.documentElement.hasAttribute('data-aep')&&!activeExtension(plugin.id)||opening||host.busy()||!host.read())return;
      opening=true;
      active?.abort();
      active=new AbortController();
      const {signal}=active;
      try{
        await host.flush();
        if(signal.aborted||!host.read())return;
        const context=textureContext({...host,slot:host.slot(),signal});
        const module=await plugin.load();
        context.current();
        await module.open(context);
      }catch(error){if(!signal.aborted)host.error(error.message);}
      finally{opening=false;}
    };
  }
  return ()=>active?.abort();
}
