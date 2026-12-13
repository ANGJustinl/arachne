import {Box3,Matrix4,Vector3} from 'three';
import {showArrangeDialog} from './arrange-dialog.mjs';
import {extendModelVertexBounds} from './uv-selection-geometry.mjs';
import {protectItemTransform} from './model-item-transform.mjs';

const differs=(a,b)=>a.elements.some((n,i)=>Math.abs(n-b.elements[i])>1e-9);
const idOf=node=>node.userData.modelingId;
const unit=new Matrix4();

function intervals(node){
  const bounds=new Box3();
  // Sample real vertices, not the corners of an object's local bounding box.
  // Rotated or tapered objects would otherwise leave a visible gap.
  node.traverseVisible(part=>{
    if(!part.isMesh)return;
    const position=part.geometry.attributes.position,indices=part.geometry.index?.array;
    if(indices)extendModelVertexBounds(bounds,position,indices,part.matrixWorld);
    else{
      const point=new Vector3();
      for(let i=0;i<position.count;i++)bounds.expandByPoint(point.fromBufferAttribute(position,i).applyMatrix4(part.matrixWorld));
    }
  });
  if(bounds.isEmpty())throw Error('所选物体没有可见网格');
  const {min:a,max:b}=bounds;
  return [[a.x,b.x],[-b.z,-a.z],[a.y,b.y]];
}
function step(node,matrix){
  return {targets:[{id:idOf(node)}],matrix:matrix.toArray()};
}

// Children inherit one move from their selected ancestor. No model buffers
// are copied, and no history entry is created until the user confirms.
export function arrangeObjects({host,nodes,active,locks,redraw,valid,commit,signal,focus,cursor,ground}){
  const entries=nodes.map(node=>{
    const start=node.matrix.clone(),parent=node.parent.matrixWorld.clone();
    if(Math.abs(parent.determinant())<1e-14)throw Error('父物体变换不可逆');
    return {node,start,world:node.matrixWorld.clone(),inverse:parent.invert(),bounds:intervals(node),mask:locks(idOf(node))};
  });
  const index=entries.findIndex(({node})=>{
    for(let p=active;p;p=p.parent)if(node===p)return true;
    return false;
  });
  let steps=[];
  const restore=()=>{
    if(!valid())return;
    for(const row of entries)row.node.matrix.copy(row.start);
    steps=[];redraw();
  };
  const preview=(axis,moves)=>{
    if(!valid())throw Error('选区已改变，请重新打开对齐工具');
    const proposed=entries.map(({node,start,mask,world,inverse},i)=>{
      const d=moves[i];
      const delta=new Matrix4().makeTranslation(axis===0?d:0,axis===2?d:0,axis===1?-d:0);
      const next=inverse.clone().multiply(delta).multiply(world);
      if(mask&7&&differs(next,protectItemTransform(start,next.clone(),mask&7,'XYZ')))
        throw Error('物体位置已锁定，请先解锁相应的轴');
      return {node,next,delta};
    });
    steps=[];
    for(const {node,next,delta} of proposed){
      node.matrix.copy(next);if(differs(delta,unit))steps.push(step(node,delta));
    }
    redraw();
  };
  if(ground){
    preview(2,entries.map(e=>-e.bounds[2][0]));
    return commit(steps);
  }
  showArrangeDialog({host,signal,focus,kind:'物体',bounds:entries.map(e=>e.bounds),active:index,cursor,
    preview,restore,commit:()=>commit(steps)});
}

// Compose a list of ordinary world-delta steps in hierarchy order and save
// it as one editor command. Working on temporary matrices keeps cancellation
// and failed saves atomic, including a selection spanning parent and child.
export function clearObjectTransforms(root,nodes,kind,locks,order){
  const selected=new Set(nodes),steps=[];
  function visit(node,parent){
    let local=node.matrix;
    if(selected.has(node)){
      const next=local.clone();
      if(kind==='position')next.setPosition(0,0,0);
      else{
        const scale=new Vector3().setFromMatrixScale(local);
        if(local.determinant()<0)scale.x*=-1;
        if(Math.min(...scale.toArray().map(Math.abs))<1e-10)throw Error('物体变换不可逆');
        if(kind==='rotation')next.makeScale(scale.x,scale.y,scale.z).copyPosition(local);
        else if(kind==='scale')next.scale(new Vector3(1/scale.x,1/scale.y,1/scale.z));
        else throw Error('请指定要清除的变换分量');
      }
      const mask=locks(idOf(node));if(mask)protectItemTransform(local,next,mask,order);
      if(differs(local,next)){
        const world=parent.clone().multiply(local);
        if(Math.abs(world.determinant())<1e-14)throw Error('物体变换不可逆');
        const delta=parent.clone().multiply(next).multiply(world.invert());
        steps.push(step(node,delta));local=next;
      }
    }
    const frame=parent.clone().multiply(local);
    for(const child of node.children)visit(child,frame);
  }
  visit(root,root.parent?.matrixWorld??unit);
  return steps;
}
