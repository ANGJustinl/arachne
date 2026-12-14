// The Interlace composition profile uses only bundled shaders. Projects
// supply the artwork, geometry, sampled camera tracks and editable keys.
import * as shaders from './interlace-shaders.mjs';
import {layout,sampleKeys,transitions,sourceRange} from './composition-project.mjs';

const plates=['mark','brand','art','print','construct','arch','pop','rome','hands','machine','horse','title'];
const maps=['normal0','normal1','normal2','paint','marble'];
const radians=Math.PI/180;
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const floats=bytes=>new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);

function link(gl,vs,fs){
  const program=gl.createProgram();
  for(const [key,type] of [[vs,gl.VERTEX_SHADER],[fs,gl.FRAGMENT_SHADER]]){
    const stage=gl.createShader(type);
    gl.shaderSource(stage,shaders[key]);
    gl.compileShader(stage);
    if(!gl.getShaderParameter(stage,gl.COMPILE_STATUS))throw Error(key+' '+gl.getShaderInfoLog(stage));
    gl.attachShader(program,stage);
    gl.deleteShader(stage);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  const uniforms=new Map();
  const loc=name=>{
    if(!uniforms.has(name))uniforms.set(name,gl.getUniformLocation(program,name));
    return uniforms.get(name);
  };
  return {loc,bind(values,textures){
    gl.useProgram(program);
    gl.uniform4fv(loc('c[0]'),values);
    let unit=0;
    for(const [name,tex] of Object.entries(textures)){
      gl.activeTexture(gl.TEXTURE0+unit);
      gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.uniform1i(loc(name),unit++);
    }
  }};
}

function geometry(gl,bytes){
  const vertices=floats(bytes),count=vertices.length/24;
  const vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  function upload(data){
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
  }
  upload(vertices);
  for(let i=0;i<6;i++){
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,4,gl.FLOAT,false,96,i*16);
  }
  // One centre per triangle for rigid shard rotation on the GPU.
  const centers=new Float32Array(count*3);
  for(let i=0;i<count;i+=3){
    const base=i*24;
    for(let d=0;d<3;d++){
      const k=base+d;
      const value=(vertices[k]+vertices[k+24]+vertices[k+48])/3-(d?0:3*vertices[base+3]);
      centers[i*3+d]=centers[i*3+d+3]=centers[i*3+d+6]=value;
    }
  }
  upload(centers);
  gl.enableVertexAttribArray(6);
  gl.vertexAttribPointer(6,3,gl.FLOAT,false,0,0);
  gl.bindVertexArray(null);
  return vao;
}

function texture(gl,repeat=false,mip=true){
  const tex=gl.createTexture(),target=gl.TEXTURE_2D;
  gl.bindTexture(target,tex);
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,mip?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
    gl.texParameteri(target,axis,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE);
  return tex;
}

function framebuffer(gl,w,h,scene,samples){
  const target=gl.FRAMEBUFFER,tex=texture(gl,false,scene);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  const result=gl.createFramebuffer();
  gl.bindFramebuffer(target,result);
  gl.framebufferTexture2D(target,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
  const buffers=[];
  function attach(format,attachment){
    const buf=gl.createRenderbuffer();
    buffers.push(buf);
    gl.bindRenderbuffer(gl.RENDERBUFFER,buf);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER,samples,format,w,h);
    gl.framebufferRenderbuffer(target,attachment,gl.RENDERBUFFER,buf);
  }
  const fb=samples?gl.createFramebuffer():result;
  gl.bindFramebuffer(target,fb);
  if(samples)attach(gl.RGBA8,gl.COLOR_ATTACHMENT0);
  if(scene)attach(gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT);
  if(gl.checkFramebufferStatus(target)!==gl.FRAMEBUFFER_COMPLETE)throw Error('无法分配合成帧缓存');
  return {tex,fb,resolve(){
    if(samples){
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,result);
      gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST);
    }
    gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  },dispose(){
    gl.deleteFramebuffer(fb);
    if(samples)gl.deleteFramebuffer(result);
    for(const buf of buffers)gl.deleteRenderbuffer(buf);
    gl.deleteTexture(tex);
  }};
}

function titlePlate(titles){
  const canvas=document.createElement('canvas');
  canvas.width=4096;canvas.height=768;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='black';ctx.fillRect(0,0,4096,768);
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='white';
  for(const [i,line] of titles.entries()){
    ctx.font=i?'italic 98px Baskerville,serif':'154px "Songti SC","SimSun",serif';
    ctx.letterSpacing=i?'1px':'11px';
    ctx.fillText(line,2048,i?524:265,i?3480:3712);
  }
  return canvas;
}

export async function interlaceRenderer(assets){
  const screen=document.createElement('canvas');
  const gl=screen.getContext('webgl2',{antialias:false,alpha:false,depth:false,preserveDrawingBuffer:true});
  if(!gl)throw Error('动画合成需要 WebGL 2');
  let targets,width,height,aa;
  const dispose=()=>gl.getExtension('WEBGL_lose_context')?.loseContext();
  try{
    const model=link(gl,'model','surface'),loom=link(gl,'cloth','tapestry');
    const composite=link(gl,'full','composite'),finish=link(gl,'full','finish');
    const vao=geometry(gl,assets.mesh);
    const textures={},art={};
    const aniso=gl.getExtension('EXT_texture_filter_anisotropic');
    async function replace(name,source){
      if(!plates.includes(name)&&!maps.includes(name))throw Error('未知素材');
      const bitmap=source instanceof Uint8Array?await createImageBitmap(new Blob([source]),{
        premultiplyAlpha:'none',colorSpaceConversion:'none'
      }):source;
      try{
        const max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
        if(bitmap.width>max||bitmap.height>max)throw Error('素材尺寸超过 GPU 限制 '+name);
        const tex=texture(gl,maps.includes(name));
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);
        gl.generateMipmap(gl.TEXTURE_2D);
        if(aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
        if(gl.getError()!==gl.NO_ERROR){gl.deleteTexture(tex);throw Error('上传贴图失败 '+name);}
        if(textures[name])gl.deleteTexture(textures[name]);
        textures[name]=tex;
        if(plates.includes(name))art[name]=tex;
      }finally{bitmap.close?.();}
    }
    for(const name of [...plates,...maps])await replace(name,assets[name]);
    function resize(w,h,samples){
      if(width===w&&height===h&&samples===aa)return;
      for(const target of targets??[])target.dispose();
      screen.width=width=w;screen.height=height=h;aa=samples;
      targets=[framebuffer(gl,w,h,true,samples),framebuffer(gl,w,h,false,0),framebuffer(gl,w,h,false,0)];
      gl.viewport(0,0,w,h);
    }
    function plate(c,dst,first,ranges){
      const scene=targets[0],id=c[1];
      if(id>=0){
        gl.bindFramebuffer(gl.FRAMEBUFFER,scene.fb);
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        if(id===3){
          loom.bind(c,{art:art.art});
          gl.drawArrays(gl.TRIANGLES,0,360*216*6);
        }else{
          model.bind(c,{normalT:textures['normal'+id],paint:textures.paint,marble:textures.marble});
          gl.bindVertexArray(vao);
          gl.drawArrays(gl.TRIANGLES,ranges[id],ranges[id+1]-ranges[id]);
          gl.bindVertexArray(null);
        }
        gl.disable(gl.DEPTH_TEST);
        scene.resolve();
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,dst.fb);
      if(!first)gl.enable(gl.BLEND);
      composite.bind(c,{scene:scene.tex,...art});
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.disable(gl.BLEND);
    }
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ZERO);
    const maxSamples=gl.getParameter(gl.MAX_SAMPLES);
    function render(project,frame,w,h,quality=false){
      if(gl.isContextLost())throw Error('GPU 上下文已丢失，请重新打开工程');
      resize(w,h,quality?Math.min(4,maxSamples):0);
      const list=layout(project),index=list.findIndex(t=>frame<=t.end);
      const values=entry=>floats(assets['motion'+entry.shot.mode]);
      const position=entry=>sourceRange(entry.shot)[0]-entry.shot.first+(frame-entry.start)*entry.rate;
      const active=[list[index]];
      let progress;
      for(const i of [index,index+1]){
        if(!list[i]||!i)continue;
        const next=list[i],prev=list[i-1],style=next.shot.transition;
        if(style==='cut')continue;
        const before=style==='original'?Math.round((sourceRange(next.shot)[0]-next.shot.first)/next.rate):15;
        const after=style==='original'?Math.max(0,Math.round((values(prev).length/40-sourceRange(prev.shot)[1]+prev.shot.first)/prev.rate)):15;
        const from=next.start-Math.min(before,Math.floor(prev.shot.duration/2));
        const until=next.start+Math.min(after,Math.floor(next.shot.duration/2));
        if(frame>=from&&frame<until){
          progress=(frame-from)/Math.max(1,until-from-1);
          active.splice(0,1,prev,next);break;
        }
      }
      const poses=[],alphas=[],states=[];
      for(const [i,entry] of active.entries()){
        const {shot,start}=entry,track=values(entry);
        const motion=sampleKeys(shot,frame-start);
        poses.push(motion.x,motion.y,motion.scale,motion.rotation*radians);
        alphas.push(shot.hidden?0:motion.opacity);
        const count=quality&&shot.mode!==630?3:1;
        for(let j=0;j<count;j++){
          const t=clamp(position(entry)+((j+.5)/count-.5)*.74*entry.rate,0,track.length/40-1);
          const k=Math.floor(t)*40,c=track.slice(k,k+40);
          if(t%1)for(let f=0;f<=32;f++){
            if(f===0||f>=4&&f<28||f===32)c[f]+=(t%1)*(track[k+40+f]-c[f]);
          }
          c[4]+=motion.yaw*radians;c[5]+=motion.tilt*radians;
          c[16]=w;c[17]=h;c[25]=clamp(c[25]+motion.split,0,1);
          c[26]=motion.scatter;c[32]=clamp(c[32]+motion.fold,0,1);
          c[33]=motion.wave;c[39]=1/(1+j);
          if(j===Math.floor(count/2))states.push(c);
          plate(c,targets[i+1],j===0,project.ranges);
        }
      }
      const c=states[0],next=active[1],style=next?.shot.transition??'cut';
      if(!next){c[30]=-1;poses.push(...poses);alphas.push(alphas[0]);}
      else{
        c[29]=next.shot.mode;
        if(style!=='original')c[30]=progress;
        else if(c[30]<0)c[30]=states[1][30];
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      finish.bind(c,{current:targets[1].tex,arriving:targets[next?2:1].tex});
      gl.uniform1i(finish.loc('display'),1);
      gl.uniform1i(finish.loc('transition'),Math.max(0,transitions.indexOf(style)-1));
      gl.uniform4fv(finish.loc('poses[0]'),poses);
      gl.uniform2fv(finish.loc('alphas'),alphas);
      gl.uniform1f(finish.loc('inkAmount'),active[0].shot.ink+(next?clamp(c[30],0,1)*(next.shot.ink-active[0].shot.ink):0));
      gl.drawArrays(gl.TRIANGLES,0,3);
      if(gl.getError()!==gl.NO_ERROR)throw Error('合成失败，帧 '+(frame+1));
      return screen;
    }
    return {render,replace,dispose,updateTitle:titles=>replace('title',titlePlate(titles))};
  }catch(error){dispose();throw error;}
}
