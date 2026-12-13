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

export function motionTools({scene,canvas,getCamera,navigate,request}){
  const group=new T.Group(),pivot=new T.Object3D();
  group.userData.modelingDecorations=true;group.add(pivot);scene.add(group);
  const controls=new TransformControls(getCamera(),canvas);
  controls.setSize(.78);controls.attach(pivot);group.add(controls.getHelper());
  const line=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xffb653,depthTest:false}));
  line.renderOrder=999;group.add(line);
  let spec,center,prior,object,oldClip,oldRoot,oldTarget;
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
      const show=!!root&&!!(isObject&&tool||trail&&(isObject||current?.kind==='camera'));
      group.visible=show;
      controls.enabled=false;controls.getHelper().visible=false;
      if(!show){controls.axis=null;return;}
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
      navigate(true);controls.dispose();group.removeFromParent();
      line.geometry.dispose();line.material.dispose();
    }
  };
}
