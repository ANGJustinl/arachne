// Convert the legacy Interlace plates to three ordinary, editable scene
// objects. Skip the internal section caps used only by the slice shader.
import * as T from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';

export async function compositionScene({project,assets}){
  const scene=new T.Scene(),mesh=assets.mesh;
  const data=new Float32Array(mesh.buffer,mesh.byteOffset,mesh.length/4);
  const names=['大理石半身像','鎏金奔马','青花瓷瓶'];
  for(const [id,name] of names.entries()){
    const pos=[],norm=[],uv=[];
    for(let i=project.ranges[id];i<project.ranges[id+1];i+=3){
      if(Math.abs(data[i*24+10])>.1)continue;
      for(let j=0;j<3;j++){
        const k=(i+j)*24;
        pos.push(data[k]-id*3,data[k+1],data[k+2]);
        norm.push(data[k+4],data[k+5],data[k+6]);
        uv.push(data[k+8],data[k+9]);
      }
    }
    const geo=new T.BufferGeometry();
    for(const [key,values,n] of [['position',pos,3],['normal',norm,3],['uv',uv,2]]){
      geo.setAttribute(key,new T.Float32BufferAttribute(values,n));
    }
    geo.normalizeNormals();geo.computeBoundingBox();
    const mat=new T.MeshStandardMaterial(id===1?{color:0xe9ad51,metalness:.9,roughness:.25}:{roughness:.36});
    mat.name=['Marble','Gold','Porcelain'][id];
    if(id!==1){
      const image=await createImageBitmap(new Blob([id?assets.paint:assets.marble]));
      mat.map=new T.Texture(image);mat.map.flipY=false;mat.map.colorSpace=T.SRGBColorSpace;
    }
    const obj=new T.Mesh(geo,mat);
    obj.name=name;obj.position.set((id-1)*1.5,-geo.boundingBox.min.y,0);
    scene.add(obj);
  }
  try{return await new GLTFExporter().parseAsync(scene,{binary:true,maxTextureSize:4096});}
  finally{for(const obj of scene.children)obj.material.map?.image.close();}
}
