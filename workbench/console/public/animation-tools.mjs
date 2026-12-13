import * as T from 'three';
import {TransformControls} from 'three/addons/controls/TransformControls.js';
import {animationFrames} from './paint-delivery-options.mjs';
import {drawPose} from './animation-view.mjs';

function target(root,name){
  if(name==='*')return root;
  let found;
  root.traverse(n=>{
    const o=n.userData.original||n;
    if((n.userData.modelingId!=null||o.userData.modelingObject!=null)&&(o.userData.modelingLabel||n.name)===name)found=n;
  });
  return found;
}
function origin(node,root,bounds){
  if(node===root)return bounds.getCenter(new T.Vector3());
  return node.getWorldPosition(new T.Vector3());
}
export function aimPoint(root,bounds,pose,name){
  const obj=target(root,name);
  if(!obj)return null;
  return drawPose(root,new Map(),bounds,pose,()=>origin(obj,root,bounds));
}

// Wire octahedra in joint space. Reuse the buffer when scrubbing.
function rigGuide(){
  const positions=new T.BufferAttribute(new Float32Array(256*12*6),3);
  const colors=new T.BufferAttribute(new Float32Array(positions.array.length),3);
  const geo=new T.BufferGeometry().setAttribute('position',positions).setAttribute('color',colors);
  const lines=new T.LineSegments(geo,new T.LineBasicMaterial({vertexColors:true,depthTest:false,depthWrite:false,transparent:true}));
  lines.frustumCulled=false;lines.renderOrder=998;
  const segments=[];
  function draw({clip,current,pose,joints}){
    segments.length=0;
    const matrices=new Map(pose.filter(p=>p.matrix).map(p=>[p.target,new T.Matrix4().set(...p.matrix.flat(),0,0,0,1)]));
    let index=0;
    for(const b of clip.bones||[]){
      const matrix=matrices.get(b.id);
      if(!matrix)continue;
      const point=v=>new T.Vector3(...v).applyMatrix4(matrix);
      const head=point(b.head),tail=point(b.tail),center=head.clone().lerp(tail,.24);
      const axis=tail.clone().sub(head),radius=axis.length()*.105;
      const side=new T.Vector3().crossVectors(axis,Math.abs(axis.z)<.9*axis.length()?new T.Vector3(0,0,1):new T.Vector3(0,1,0)).setLength(radius);
      const up=new T.Vector3().crossVectors(axis,side).setLength(radius);
      const ring=[side,up,side.clone().negate(),up.clone().negate()].map(p=>p.add(center));
      const color=new T.Color(b.id===current.target?0xffb04a:joints?.has(b.id)?0xffda8c:0x9dbde4);
      const toWorld=p=>new T.Vector3(p.x,p.z,-p.y);
      segments.push([b.id,toWorld(head),toWorld(tail)]);
      ring.forEach((v,i)=>{
        for(const p of [head,v,tail,v,v,ring[(i+1)%4]]){
          positions.setXYZ(index,p.x,p.z,-p.y);colors.setXYZ(index++,color.r,color.g,color.b);
        }
      });
    }
    geo.setDrawRange(0,index);positions.needsUpdate=colors.needsUpdate=true;
  }
  function pick(e,camera,canvas){
    const r=canvas.getBoundingClientRect();
    const project=p=>{
      const v=p.clone().project(camera);
      return new T.Vector3((v.x+1)*r.width/2,(1-v.y)*r.height/2,v.z);
    };
    let best=10,id;
    for(const [key,a,b] of segments){
      const u=project(a),v=project(b);
      if(Math.abs(u.z)>1||Math.abs(v.z)>1)continue;
      const dx=v.x-u.x,dy=v.y-u.y,x=e.clientX-r.left-u.x,y=e.clientY-r.top-u.y;
      const f=T.MathUtils.clamp((x*dx+y*dy)/(dx*dx+dy*dy||1),0,1);
      const d=Math.hypot(x-f*dx,y-f*dy);
      if(d<best){best=d;id=key;}
    }
    return id;
  }
  return {lines,draw,pick,dispose(){geo.dispose();lines.material.dispose();}};
}

export function motionTools({scene,canvas,getCamera,navigate,request}){
  const group=new T.Group(),pivot=new T.Object3D();
  group.userData.modelingDecorations=true;group.add(pivot);scene.add(group);
  const controls=new TransformControls(getCamera(),canvas);
  controls.setSize(.78);controls.attach(pivot);group.add(controls.getHelper());
  const line=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xffb653,depthTest:false}));
  const rig=rigGuide();
  line.renderOrder=999;group.add(line,rig.lines);
  let spec,center,prior,object,oldClip,oldRoot,oldTarget;
  // Pick on the stage before the viewport's capture-phase box selection.
  const stage=canvas.closest('.editor-viewport-stage')||canvas;
  const pick=e=>{
    if(e.target!==canvas||!spec||!group.visible||!rig.lines.visible||controls.axis||e.button!==0||e.altKey)return;
    const id=rig.pick(e,getCamera(),canvas);
    if(id){e.stopImmediatePropagation();e.preventDefault();spec.pickBone(id,e.shiftKey);}
  };
  stage.addEventListener('pointerdown',pick,true);
  const update=done=>{
    if(!spec||!prior)return;
    const p=pivot.position.clone().sub(center),r=pivot.rotation,s=pivot.scale,k=180/Math.PI;
    const v=[p.x,-p.z,p.y,r.x*k,-r.z*k,r.y*k,s.x,s.z,s.y];
    const i={translate:0,rotate:3,scale:6}[spec.tool];
    const next=prior.slice(),indices=[];
    for(let j=i;j<i+3;j++){
      const x=j>=6?Math.max(.0001,v[j]):v[j];
      if(Math.abs(x-prior[j])>1e-7){next[j]=x;indices.push(j);}
    }
    spec.update(next,indices,done);
  };
  controls.addEventListener('dragging-changed',e=>{
    navigate(!e.value);
    if(e.value)prior=spec?.values.slice();
    else{update(true);prior=null;}
  });
  controls.addEventListener('objectChange',()=>update(false));
  controls.addEventListener('change',request);
  return {
    busy:()=>controls.enabled&&(controls.dragging||!!controls.axis),
    sync(next,root,bounds){
      if(controls.dragging&&next)return;
      if(controls.dragging&&!next){prior=null;controls.dragging=false;navigate(true);}
      spec=next;
      const {current,clip,values,tool,trail}=spec||{};
      const isObject=current?.kind==='object';
      const isJoint=current?.kind==='bone'||current?.kind==='ik';
      const show=!!root&&!!(isJoint||isObject&&tool||trail&&(isObject||current?.kind==='camera'));
      group.visible=show;
      controls.enabled=false;controls.getHelper().visible=false;
      if(!show){controls.axis=null;return;}
      rig.lines.visible=isJoint;
      if(isJoint){
        line.visible=false;oldClip=null;rig.draw(spec);
        if(current.kind==='ik'&&tool==='translate'){
          controls.camera=getCamera();controls.setMode('translate');controls.setSpace('world');
          center=new T.Vector3();pivot.position.set(values[0],values[2],-values[1]);
          pivot.rotation.set(0,0,0);pivot.scale.setScalar(1);
          controls.enabled=true;controls.getHelper().visible=true;
        }else controls.axis=null;
        return;
      }
      const id=current.kind+'|'+current.target;
      const refresh=oldTarget!==id||oldRoot!==root||oldClip!==clip;
      if(refresh)object=isObject?target(root,current.target):null;
      if(object&&tool){
        controls.camera=getCamera();controls.setMode(tool);controls.setSpace(tool==='translate'?'world':'local');
        center=origin(object,root,bounds);
        const v=values,d=Math.PI/180;
        pivot.position.copy(center).add(new T.Vector3(v[0],v[2],-v[1]));
        pivot.rotation.set(v[3]*d,v[5]*d,-v[4]*d,'YZX');
        pivot.scale.set(v[6],v[8],v[7]);
        controls.enabled=true;controls.getHelper().visible=true;
      }
      line.visible=trail;
      if(!trail){oldClip=null;return;}
      if(!refresh)return;
      oldTarget=id;oldRoot=root;oldClip=clip;
      const count=Math.min(96,clip.end-clip.start+1),points=[];
      const frames=animationFrames(clip,clip.start,count,(clip.end-clip.start)/Math.max(1,count-1));
      for(const pose of frames){
        const t=pose.find(o=>o.kind===current.kind&&o.target===current.target);
        if(!t)continue;
        if(isObject&&object){
          const p=origin(object,root,bounds);
          if(t.parent||pose.some(o=>o.kind==='object'&&o.target==='*'&&object!==root))
            points.push(drawPose(root,new Map(),bounds,pose,()=>origin(object,root,bounds)));
          else points.push(p.add(new T.Vector3(t.values[0],t.values[2],-t.values[1])));
        }else if(!isObject)points.push(new T.Vector3().fromArray(t.values));
      }
      line.geometry.dispose();line.geometry=new T.BufferGeometry().setFromPoints(points);
      line.visible=points.length>1;
    },
    dispose(){
      stage.removeEventListener('pointerdown',pick,true);
      navigate(true);rig.dispose();controls.dispose();group.removeFromParent();
      line.geometry.dispose();line.material.dispose();
    }
  };
}
