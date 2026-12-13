import * as THREE from 'three';
import {textureLayout,udimAt,readTile} from './texture-layout.mjs';
import {updateTextureUsage} from './texture-resources.mjs';

const pageSide=512,cell=128;
function pageTexture(canvas){
  const map=new THREE.CanvasTexture(canvas);
  map.flipY=false;map.colorSpace=THREE.SRGBColorSpace;
  map.generateMipmaps=false;map.minFilter=THREE.LinearFilter;
  return map;
}
function surface(size){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;return canvas;
}
// The small overview stays resident. A single high-detail window follows the
// pointer across materials. Configured maps replace color only, preserving PBR.
export function materialPager(host,request,hitAt){
  const entries=new Map(),hooks=new WeakMap();
  let doc,focus,timer,point,stamp='',disposed=false,zoom=0;
  const detail={value:null};
  function dropFocus(){
    if(focus?.owner.region)focus.owner.region.value.w=-1;
    focus?.controller.abort();focus=null;
    detail.value?.dispose();detail.value=null;delete host.dataset.texturePage;
  }
  function remove(name){
    const old=entries.get(name);
    if(!old)return;
    if(focus?.owner===old)dropFocus();
    old.controller.abort();old.atlas?.dispose();entries.delete(name);
  }
  function usage(){
    const textures=[],sources=[];
    for(const entry of entries.values()){
      if(entry.atlas)textures.push(entry.atlas);
      for(const map of Object.values(entry.maps||{}))textures.push(map);
      if(entry.pixels)sources.push(entry.pixels);
    }
    if(detail.value)textures.push(detail.value);
    updateTextureUsage(entries,entries.size?{textures,sources}:null);
  }
  async function overview(entry){
    const {tiles,atlas,cols,controller}=entry;
    const ctx=atlas.image.getContext('2d');
    for(const [i,t] of tiles.entries()){
      if(controller.signal.aborted)return;
      const x=i%cols*cell,y=Math.floor(i/cols)*cell;
      if(t.color){ctx.fillStyle=t.color;ctx.fillRect(x,y,cell,cell);}
      else{
        const blob=await readTile(doc.id,t.asset,controller.signal,true);
        const bmp=await createImageBitmap(blob);
        try{if(controller.signal.aborted)return;ctx.drawImage(bmp,x,y,cell,cell);}
        finally{bmp.close();}
      }
      atlas.needsUpdate=true;
    }
    request();
  }
  function sync(next){
    doc=next;
    const slots=new Set([doc.source.material,...Object.keys(doc.paint.textureSets||{}),...Object.keys(doc.paint.textureLayout||{})]);
    for(const name of entries.keys())if(!slots.has(name))remove(name);
    for(const name of slots){
      const layout=textureLayout(doc,name),key=JSON.stringify([doc.id,layout]);
      const old=entries.get(name);
      if(old?.key===key)continue;
      const {tiles}=layout,cols=Math.ceil(Math.sqrt(tiles.length));
      remove(name);
      const entry={key,...layout,cols,maps:old?.maps,pixels:old?.pixels,raw:old?.raw,controller:new AbortController()};
      entries.set(name,entry);
      if(cols){
        entry.atlas=pageTexture(surface(cols*cell));
        overview(entry).catch(e=>{if(!entry.controller.signal.aborted)console.warn(e.message);});
      }
      stamp='';
    }
    usage();
  }
  function source(name,maps,pixels,side){
    const e=entries.get(name);if(!e)return;
    e.maps=maps;e.pixels=pixels;
    e.raw=pixels&&side>maps?.color?.image.width?{pixels,side}:null;
    if(focus?.owner===e)dropFocus();
    stamp='';usage();
  }
  function bind(material,name,enabled){
    const entry=entries.get(name);
    const page=enabled&&entry&&(entry.tiles.length||entry.raw)?entry:null;
    let hook=hooks.get(material);
    if(!hook&&!page)return;
    if(!hook){
      const compile=material.onBeforeCompile,key=material.customProgramCacheKey.call(material);
      // Three may reuse a program when only the image on a tile changes.
      // Keep the uniform wrappers stable across replacements and undo.
      hook={region:{value:null},atlas:{value:null}};hooks.set(material,hook);
      material.customProgramCacheKey=()=>key+'|pages:'+(hook.page?.tiles.map(t=>t.number).join(',')??'off');
      material.onBeforeCompile=function(shader,renderer){
        compile.call(this,shader,renderer);
        const owner=hook.page;if(!owner)return;
        const {tiles,cols}=owner;
        shader.uniforms.pageRegion=hook.region;
        shader.uniforms.pageDetail=detail;
        let declarations='varying vec2 tileUV;\nuniform vec4 pageRegion;\nuniform sampler2D pageDetail;\n';
        let fragment='vec2 localUV = vec2(fract(tileUV.x), 1.0-fract(1.0-tileUV.y));\n'+
          'float tileNo=1001.0+floor(tileUV.x)+10.0*floor(1.0-tileUV.y);\n'+
          'if(tileUV.x<0.0||tileUV.x>=10.0)tileNo=-2.0;\n';
        if(tiles.length){
          declarations+='uniform sampler2D pageOverview;\n';
          shader.uniforms.pageOverview=hook.atlas;
          fragment+='float cellNo=-1.0;\n'+tiles.map((t,i)=>'if(tileNo=='+t.number+'.0)cellNo='+i+'.0;').join('\n')+
            '\nif(cellNo>=0.0){vec2 cellXY=vec2(mod(cellNo,'+cols+'.0),floor(cellNo/'+cols+'.0));'+
            'diffuseColor.rgb=texture2D(pageOverview,(cellXY+clamp(localUV,0.004,0.996))/'+cols+'.0).rgb;}\n';
        }
        fragment+='vec2 pageXY=(localUV-pageRegion.xy)/pageRegion.z;\n'+
          'if(tileNo==pageRegion.w&&all(greaterThanEqual(pageXY,vec2(0.0)))&&all(lessThanEqual(pageXY,vec2(1.0)))){'+
          'vec2 fade=smoothstep(vec2(0.0),vec2(0.035),min(pageXY,1.0-pageXY));'+
          'diffuseColor.rgb=mix(diffuseColor.rgb,texture2D(pageDetail,pageXY).rgb,fade.x*fade.y);}\n';
        shader.vertexShader='varying vec2 tileUV;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\ntileUV=uv;');
        shader.fragmentShader=declarations+shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\n'+fragment);
      };
    }
    if(page)page.region??={value:new THREE.Vector4(0,0,1,-1)};
    hook.region.value=page?.region.value??null;
    hook.atlas.value=page?.atlas??null;
    hook.page=page;
  }
  function clear(){
    clearTimeout(timer);stamp='';dropFocus();
    for(const name of entries.keys())remove(name);
    usage();
  }
  function reset(){
    dropFocus();usage();request();
  }
  async function refine(){
    if(disposed||!doc||!entries.size)return;
    const rect=host.getBoundingClientRect();
    const hit=hitAt(...(point||[rect.left+rect.width/2,rect.top+rect.height/2]));
    const tile=hit&&udimAt(hit.u,hit.v),owner=entries.get(hit?.sourceMaterial||doc.source.material);
    const item=tile&&owner?.tiles.find(t=>t.number===tile.number);
    const raw=!item&&tile?.number===1001?owner?.raw:null;
    if(!owner?.region||!tile||(!item?.asset&&!raw)){if(focus)reset();return;}
    const side=raw?.side||owner.size;
    const edge=Math.min(side,pageSide),step=edge/2;
    const offset=v=>Math.max(0,Math.min(side-edge,Math.round((v*side-step)/step)*step));
    const x=offset(tile.u),y=offset(tile.v),key=[tile.number,x,y].join('/');
    if(focus?.owner===owner&&focus.key===key)return;
    reset();
    const job=focus={owner,key,controller:new AbortController()};
    const canvas=surface(edge),ctx=canvas.getContext('2d');
    if(raw){
      const image=ctx.createImageData(edge,edge),stride=raw.pixels.length/(side*side);
      for(let j=0,d=0;j<edge;j++){
        for(let i=0,k=((y+j)*side+x)*stride;i<edge;i++,k+=stride){
          image.data[d++]=raw.pixels[k];image.data[d++]=raw.pixels[k+1];image.data[d++]=raw.pixels[k+2];image.data[d++]=255;
        }
      }
      ctx.putImageData(image,0,0);
    }else{
      const blob=await readTile(doc.id,item.asset,job.controller.signal);
      const asset=doc.paint.assets[item.asset],sx=asset.width/side,sy=asset.height/side;
      const bmp=await createImageBitmap(blob,Math.floor(x*sx),Math.floor(y*sy),Math.max(1,Math.round(edge*sx)),Math.max(1,Math.round(edge*sy)),
        {resizeWidth:edge,resizeHeight:edge,resizeQuality:'high'});
      try{if(focus!==job)return;ctx.drawImage(bmp,0,0);}finally{bmp.close();}
    }
    if(focus!==job||disposed)return;
    detail.value=pageTexture(canvas);host.dataset.texturePage=key;
    owner.region.value.set(x/side,y/side,edge/side,tile.number);
    usage();request();
  }
  function schedule(){
    clearTimeout(timer);
    if(zoom<680){if(focus)reset();return;}
    if([...entries.values()].some(e=>e.atlas||e.raw))
      timer=setTimeout(()=>refine().catch(e=>{if(e.name!=='AbortError'){reset();console.warn(e.message);}}),130);
  }
  function move(e){point=[e.clientX,e.clientY];schedule();}
  function leave(){point=null;schedule();}
  host.addEventListener('pointermove',move);host.addEventListener('pointerleave',leave);
  return {sync,source,bind,clear,
    camera(key,projected){if(key===stamp)return;stamp=key;zoom=projected;schedule();},
    dispose(){disposed=true;clear();host.removeEventListener('pointermove',move);host.removeEventListener('pointerleave',leave);}
  };
}
