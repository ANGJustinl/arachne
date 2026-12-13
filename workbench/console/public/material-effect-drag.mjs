import {applyMaterialLayers} from './uv-selection-geometry.mjs';

export function effectDestination(count,source,target,above,copy){
  return applyMaterialLayers({effectDrop:{count,source,target,above,copy}});
}

// One session lets the inspector and stack exchange drags, but never mixes
// mask generators and color filters, even on the same layer.
export function createEffectDrag({read,canDrag}){
  let session=null,marker=null;
  function clear(){
    marker?.removeAttribute('data-effect-drop');
    marker=null;
  }
  function cancel(){
    session?.row.removeAttribute('data-effect-dragging');
    session=null;
    clear();
  }
  return function bind({row,handle,layer,prop,index,apply}){
    const effects=layer[prop];
    handle.draggable=true;
    handle.ondragstart=event=>{
      if(!event.dataTransfer||handle.disabled||!canDrag(layer)){event.preventDefault();return;}
      event.stopPropagation();
      cancel();
      const doc=read();
      session={row,index,prop,id:layer.id,revision:doc.revision,project:doc.id,slot:doc.textureSetName};
      row.dataset.effectDragging='';
      event.dataTransfer.effectAllowed='copyMove';
      event.dataTransfer.setData('application/x-arachne-stack-effect',layer.id+':'+index);
    };
    handle.ondragend=cancel;
    function plan(event){
      if(!session)return null;
      const doc=read();
      if(!doc||!session.row.isConnected||session.project!==doc.id||session.revision!==doc.revision||
         session.slot!==doc.textureSetName){cancel();return null;}
      if(session.id!==layer.id||session.prop!==prop||!canDrag(layer)){clear();return null;}
      event.stopPropagation();
      const rect=row.getBoundingClientRect(),above=event.clientY<rect.top+rect.height/2;
      const dest=effectDestination(effects.length,session.index,index,above,event.altKey);
      if(dest===null){clear();return null;}
      event.preventDefault();
      if(marker!==row)clear();
      marker=row;row.dataset.effectDrop=above?'above':'below';
      event.dataTransfer.dropEffect=event.altKey?'copy':'move';
      return dest;
    }
    row.ondragover=plan;
    row.ondragleave=event=>{if(marker===row&&!row.contains(event.relatedTarget))clear();};
    row.ondrop=event=>{
      const dest=plan(event);
      if(dest===null)return;
      const next=effects.slice(),from=session.index;
      const effect=event.altKey?{...structuredClone(next[from]),id:crypto.randomUUID()}:next.splice(from,1)[0];
      next.splice(dest,0,effect);
      cancel();
      apply(next);
    };
  };
}
