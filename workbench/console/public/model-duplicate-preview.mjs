import * as THREE from 'three';

// A moveable preview without mutating the source, material maps or undo stack.
// Reuse object geometry. A face copy needs a private index for its triangles.
export function duplicatePreview(context,meshes,ownerOf,operation,decorations){
  const group=new THREE.Group(),owned=[];
  const ids=new Set(operation.nodes??[operation.node]);
  group.matrixAutoUpdate=false;
  let highlighted;
  for(const mesh of meshes){
    const id=ownerOf(mesh)?.userData.modelingId;
    if(!ids.has(id))continue;
    let geometry=mesh.geometry;
    if(operation.parts){
      const primitive=Number(mesh.userData.original.userData.modelingPrimitive?.split(':')[1]);
      const part=operation.parts.find(p=>p.primitive===primitive);
      if(!part)continue;
      const indices=[];
      for(const tri of part.selected)for(let k=tri*3;k<tri*3+3;k++)indices.push(geometry.index?geometry.index.getX(k):k);
      geometry=geometry.clone();owned.push(geometry);
      geometry.clearGroups();geometry.setIndex(indices);geometry.setDrawRange(0,indices.length);
      highlighted??=new THREE.MeshBasicMaterial({color:0xffac53,transparent:true,opacity:.78,depthWrite:false,
        side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-1});
    }
    const copy=new THREE.Mesh(geometry,highlighted??mesh.material);
    copy.matrix.copy(mesh.matrixWorld);copy.matrixAutoUpdate=false;
    copy.layers.mask=mesh.layers.mask;copy.castShadow=mesh.castShadow;copy.receiveShadow=mesh.receiveShadow;
    group.add(copy);
  }
  if(!group.children.length)throw Error('请先选择网格或面');
  context.scene.add(group);
  if(!highlighted)context.setObjectOutline?.([group],decorations,group);
  return {
    update(delta){
      group.matrix.copy(delta);group.matrixWorldNeedsUpdate=true;
      group.updateMatrixWorld(true);
    },
    dispose(){
      group.removeFromParent();highlighted?.dispose();
      for(const geo of owned)geo.dispose();
    }
  };
}
