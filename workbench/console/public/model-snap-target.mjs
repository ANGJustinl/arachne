import {BufferGeometry,Float32BufferAttribute,Points,PointsMaterial,Raycaster,Vector2,Vector3} from 'three';
import {queryNearestModelElement} from './uv-selection-geometry.mjs';

export const snapLabels={increment:'增量',vertex:'顶点',edge:'边',midpoint:'边中点',face:'面'};

// Match the visible polygon, not its hidden tessellation diagonals. Filter
// moving aliases before choosing a vertex or a segment, including UV splits.
export function snapHit(kind,hit,topology,blocked,ray,camera,cursor,width,height){
  const mesh=hit.object,{a,b,c}=hit.face,position=mesh.geometry.attributes.position;
  if(kind==='face'){
    if(blocked&&[a,b,c].some(i=>blocked.has(i)))return null;
    return hit.point.clone();
  }
  const polygon=topology?.faces?.get(topology.polygonIds?.[hit.faceIndex]);
  const edge=kind!=='vertex',corners=polygon?.vertices??[a,b,c],segments=polygon?.edges??[a,b,b,c,c,a];
  let candidates=edge?segments:corners;
  if(blocked){
    candidates=[];
    if(edge){
      for(let i=0;i<segments.length;i+=2)
        if(!blocked.has(segments[i])&&!blocked.has(segments[i+1]))candidates.push(segments[i],segments[i+1]);
    }else for(const id of corners)if(!blocked.has(id))candidates.push(id);
  }
  if(!candidates.length)return null;
  const [first,second]=queryNearestModelElement(position,candidates,edge,mesh.matrixWorld,camera,cursor,width,height);
  if(first==null)return null;
  const point=id=>new Vector3().fromBufferAttribute(position,id).applyMatrix4(mesh.matrixWorld);
  const p=point(first);
  if(!edge)return p;
  const q=point(second);
  if(kind==='midpoint')return p.lerp(q,.5);
  // Project onto the actual segment in world space so perspective and
  // nonuniform scale cannot turn a screen-space fraction into a bad fit.
  const out=new Vector3();
  ray.distanceSqToSegment(p,q,undefined,out);
  return out;
}

const probes=[[0,0],[6,0],[-6,0],[0,6],[0,-6],[5,5],[-5,-5],[-5,5],[5,-5]];
export function createGeometrySnap({context,meshes,objects,topology,available,targets,duplicate,decorations}){
  const moving=new Map(),source=[],stationary=[];
  for(const t of targets){
    if(t.vertices)moving.set(meshes[t.mesh],new Set(t.vertices));
    else objects.get(t.id)?.traverse(m=>{if(m.isMesh)moving.set(m,null);});
  }
  for(const m of meshes){
    if(!available(m))continue;
    if(moving.has(m))source.push(m);
    if(duplicate||moving.get(m)!==null)stationary.push(m);
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute([0,0,0],3));
  const marker=new Points(geometry,new PointsMaterial({color:0x70eeed,size:9,sizeAttenuation:false,
    depthTest:false,depthWrite:false,transparent:true,toneMapped:false}));
  marker.visible=false;marker.renderOrder=1000001;marker.name='Snap Target';
  decorations.add(marker);
  const raycaster=new Raycaster(),ndc=new Vector2();
  function find(event,kind,base=false){
    if(!event||!kind||kind==='increment')return null;
    const {left,top,width,height}=context.canvas.getBoundingClientRect();
    const at=new Vector2(event.clientX-left,event.clientY-top);
    if(width<=0||height<=0||at.x<0||at.y<0||at.x>=width||at.y>=height)return null;
    const candidates=base?source:stationary;
    if(!candidates.length)return null;
    const camera=context.getCamera();camera.updateMatrixWorld(true);
    const aim=(dx,dy)=>raycaster.setFromCamera(ndc.set(2*(at.x+dx)/width-1,1-2*(at.y+dy)/height),camera);
    for(const [dx,dy] of probes){
      aim(dx,dy);
      const hits=raycaster.intersectObjects(candidates,false);
      if(dx||dy)aim(0,0);
      for(const hit of hits){
        if(!hit.face)continue;
        const mesh=hit.object,skip=base||duplicate?null:moving.get(mesh);
        const point=snapHit(kind,hit,kind==='face'?null:topology(mesh),skip,raycaster.ray,camera,at,width,height);
        if(point&&point.toArray().every(Number.isFinite))return point;
        // Only look through a face when it belongs to a moving selection.
        if(!skip)return null;
      }
      if(kind==='face'||hits.length)return null;
    }
    return null;
  }
  return {find,show(point,base=false){
    marker.visible=!!point;
    if(point){marker.position.copy(point);marker.material.color.setHex(base?0xffac53:0x70eeed);}
  },dispose(){marker.removeFromParent();geometry.dispose();marker.material.dispose();}};
}
