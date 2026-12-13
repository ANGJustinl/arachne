import * as T from 'three';

// Bind coordinates use the same Z-up space as the object animation tracks.
const axes=new T.Matrix4().makeRotationX(Math.PI/2);
const inverse=axes.clone().invert();
export const zup=p=>[p.x,-p.z,p.y];
const cached=new WeakMap();
export function owner(mesh){
  for(let n=mesh;n;n=n.parent){
    const o=n.userData.original||n;
    if(n.userData.modelingId!=null||o.userData.modelingObject!=null)return o.userData.modelingLabel||n.name;
  }
}
export function bindMeshes(root,target){
  const meshes=[];
  root.updateMatrixWorld(true);
  root.traverse(n=>{if(n.isMesh&&n.geometry.attributes.position&&owner(n)===target)meshes.push(n);});
  if(!meshes.length)throw Error('找不到绑定网格，请重新选择物体');
  return meshes;
}
export function bindingBounds(root,target){
  const bounds=new T.Box3(),p=new T.Vector3();
  for(const mesh of bindMeshes(root,target)){
    const a=mesh.geometry.attributes.position;
    for(let i=0;i<a.count;i++)bounds.expandByPoint(p.fromBufferAttribute(a,i).applyMatrix4(mesh.matrixWorld).applyMatrix4(axes));
  }
  const head=bounds.getCenter(p).toArray(),size=bounds.getSize(p).toArray();
  const i=size.indexOf(Math.max(...size)),tail=head.slice();
  head[i]-=Math.max(.001,size[i]*.5);tail[i]+=Math.max(.001,size[i]*.5);
  return {head,tail};
}
export function attachBindings(pose,clip){
  if(!clip?.bones?.length&&!clip?.shapes?.length)return pose;
  return pose.map(p=>{
    const binding=(p.kind==='bone'?clip.bones:p.kind==='shape'?clip.shapes:null)?.find(b=>b.id===p.target);
    if(!binding)return p;
    return Object.defineProperty({...p},'binding',{value:binding});
  });
}
function localTransform(matrix,world){
  const mat=new T.Matrix4().set(...matrix.flat(),0,0,0,1);
  return world.clone().invert().multiply(inverse).multiply(mat).multiply(axes).multiply(world);
}
function deform(mesh,offset,items){
  const base=mesh.geometry,position=base.attributes.position;
  let slot=cached.get(mesh);
  if(slot?.base!==base){
    slot?.geometry.dispose();
    const geometry=base.clone();
    slot={base,geometry};cached.set(mesh,slot);
    base.addEventListener('dispose',()=>geometry.dispose());
  }
  const {geometry}=slot;
  const bones=items.filter(p=>p.kind==='bone'&&p.matrix).map(p=>[p.binding,localTransform(p.matrix,mesh.matrixWorld)]);
  const shapes=items.filter(p=>p.kind==='shape'&&p.values[0]);
  const key=JSON.stringify([offset,mesh.matrixWorld.elements,items.map(p=>p.matrix||p.values)]);
  if(slot.key===key&&items.every((p,i)=>p.binding===slot.refs[i]))return geometry;
  slot.key=key;slot.refs=items.map(p=>p.binding);
  const out=geometry.attributes.position,a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),d=new T.Vector3();
  for(let i=0;i<position.count;i++){
    a.fromBufferAttribute(position,i);
    for(const p of shapes){
      const delta=p.binding.deltas?.[i+offset];
      if(delta)a.addScaledVector(d.fromArray(delta),p.values[0]);
    }
    b.set(0,0,0);
    let weight=0;
    for(const [bone,mat] of bones){
      const w=bone.weights?.[i+offset]??bone.weight;
      if(w){b.addScaledVector(c.copy(a).applyMatrix4(mat),w);weight+=w;}
    }
    if(weight>1)b.multiplyScalar(1/weight);else b.addScaledVector(a,1-weight);
    out.setXYZ(i,b.x,b.y,b.z);
  }
  out.needsUpdate=true;
  geometry.computeVertexNormals();geometry.computeBoundingSphere();geometry.computeBoundingBox();
  return geometry;
}
export function withSkin(root,pose,draw){
  if(!root||!pose?.some(p=>p.binding))return draw();
  const byName=new Map(),offsets=new Map(),saved=[];
  for(const p of pose)if(p.binding){
    const name=p.binding.object;
    if(!byName.has(name))byName.set(name,[]);
    byName.get(name).push(p);
  }
  root.updateMatrixWorld(true);
  try{
    root.traverse(mesh=>{
      if(!mesh.isMesh)return;
      const name=owner(mesh),items=byName.get(name);
      if(!items)return;
      const offset=offsets.get(name)||0;
      offsets.set(name,offset+mesh.geometry.attributes.position.count);
      if(!items.some(p=>p.kind==='shape'?p.values[0]:p.matrix?.some((r,j)=>r.some((v,i)=>Math.abs(v-Number(i===j))>1e-9))))return;
      saved.push([mesh,mesh.geometry]);mesh.geometry=deform(mesh,offset,items);
    });
    return draw();
  }finally{for(const [mesh,original] of saved)mesh.geometry=original;}
}

// Paint against bind geometry. The overlay captures only brush gestures and
// keeps an uncommitted stroke buffer until Apply.
export function vertexBrush({root,canvas,camera},item,shape,settings){
  const meshes=bindMeshes(root,item.object);
  const layer=document.createElement('canvas');
  layer.className='motion-brush';layer.width=canvas.clientWidth;layer.height=canvas.clientHeight;
  layer.style.pointerEvents='auto';
  for(const event of ['click','pointerdown','pointermove','pointerup','mousedown','mouseup'])
    layer.addEventListener(event,e=>e.stopPropagation());
  const stage=canvas.closest('.editor-viewport-stage')||canvas.parentElement;
  const rect=canvas.getBoundingClientRect(),base=stage.getBoundingClientRect();
  Object.assign(layer.style,{left:(rect.left-base.left)+'px',top:(rect.top-base.top)+'px',width:rect.width+'px',height:rect.height+'px'});
  stage.append(layer);
  const ctx=layer.getContext('2d'),ray=new T.Raycaster(),v=new T.Vector3(),normal=new T.Vector3();
  const edits=structuredClone((shape?item.deltas:item.weights)||{}),points=[];
  camera.updateMatrixWorld(true);
  for(const mesh of meshes){
    const geo=mesh.geometry,attr=geo.attributes.position;
    for(let i=0;i<attr.count;i++){
      const world=v.fromBufferAttribute(attr,i).applyMatrix4(mesh.matrixWorld).clone();
      const p=v.project(camera);
      const dir=geo.attributes.normal?normal.fromBufferAttribute(geo.attributes.normal,i).clone():new T.Vector3(0,1,0);
      points.push({x:(p.x+1)*layer.width/2,y:(1-p.y)*layer.height/2,world,dir});
    }
  }
  let active=false,x=-500,y=-500;
  function redraw(){
    ctx.clearRect(0,0,layer.width,layer.height);
    ctx.globalAlpha=.8;
    for(const [i,p] of points.entries()){
      const w=shape?(edits[i]?1:0):edits[i]??item.weight;
      ctx.fillStyle='hsl('+Math.round((1-w)*220)+' 85% 60%)';
      ctx.fillRect(p.x-1.5,p.y-1.5,3,3);
    }
    ctx.strokeStyle='white';ctx.beginPath();ctx.arc(x,y,settings.radius,0,Math.PI*2);ctx.stroke();
  }
  function paint(e){
    x=e.offsetX;y=e.offsetY;
    if(active){
      ray.setFromCamera(new T.Vector2(2*x/layer.width-1,1-2*y/layer.height),camera);
      const hit=ray.intersectObjects(meshes,false)[0];
      if(hit){
        const radius=hit.point.distanceTo(hit.point.clone().project(camera).add(new T.Vector3(0,2*settings.radius/layer.height,0)).unproject(camera));
        points.forEach(({world,dir},i)=>{
          const w=1-world.distanceTo(hit.point)/Math.max(radius,1e-8);if(w<=0)return;
          if(shape){
            if(e.shiftKey)delete edits[i];
            else edits[i]=dir.clone().multiplyScalar(w*settings.amount).toArray();
          }else{
            const before=edits[i]??item.weight;
            edits[i]=T.MathUtils.lerp(before,e.shiftKey?0:settings.value,Math.min(1,w*2));
          }
        });
      }
    }
    redraw();
  }
  layer.onpointerdown=e=>{if(e.button!==0)return;layer.setPointerCapture(e.pointerId);active=true;paint(e);};
  layer.onpointermove=paint;
  layer.onpointercancel=layer.onpointerup=()=>{active=false;};
  redraw();
  return {edits,close:()=>layer.remove()};
}
