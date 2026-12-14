// Procedural rig fixture. One GLB primitive, independent moving surfaces,
// and explicit landmarks for detecting stray deformation.
import {Document,NodeIO} from '@gltf-transform/core';
import sharp from 'sharp';
import * as T from 'three';

export async function characterHead(){
  const positions=[],indices=[],normals=[],uv=[],zones={};
  const colors=['#f6ead1','#253446','#050e1b','#02ccdb','#ff641e','#fffdf7','#939dac','#a63811'];
  const size=512,texture=Buffer.alloc(size*size*3);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const c=parseInt(colors[Math.floor(y/64)].slice(1),16);
    texture.writeUIntBE(c,3*(y*size+x),3);
  }
  let slots=Array(8).fill(0);
  function piece(name,color,geo){
    geo.computeVertexNormals();
    const {position:a,normal:n,uv:t}=geo.attributes,start=positions.length/3,slot=slots[color]++;
    zones[name]=[start,start+a.count];
    for(let i=0;i<a.count;i++){
      positions.push(a.getX(i),a.getY(i),a.getZ(i));
      normals.push(n.getX(i),n.getY(i),n.getZ(i));
      uv.push(((slot%12)+.04+.92*t.getX(i))/12,(color+(Math.floor(slot/12)+.04+.92*t.getY(i))/4)/8);
    }
    for(let i=0;i<(geo.index?.count??a.count);i++)indices.push(start+(geo.index?.getX(i)??i));
    geo.dispose();
  }
  function ball(name,c,x,y,z,w,h,d,rz=0,levels=16){
    piece(name,c,new T.SphereGeometry(1,levels*2,levels).scale(w,h,d).rotateZ(rz).translate(x,y,z));
  }
  function plate(name,c,y0,y1,fn,width=64,height=20){
    const g=new T.PlaneGeometry(1,1,width,height),a=g.attributes.position;
    for(let i=0;i<a.count;i++){
      const u=a.getX(i)*2,t=a.getY(i)+.5;
      a.setXYZ(i,...fn(u,y0+(y1-y0)*t,t));
    }
    piece(name,c,g);
  }
  // Porcelain shell with a recessed continuous visor and a separate jaw.
  ball('core',1,0,.22,-.13,.83,1.01,.79,0,28);
  ball('neck',1,0,-1.02,-.18,.37,.48,.35);
  ball('collar',4,0,-1.34,-.18,.46,.11,.44);
  ball('base',1,0,-1.45,-.18,.67,.15,.54);
  ball('visor',2,0,.17,.27,.87,.48,.56,0,28);
  plate('brow',0,0,1,(u,_,t)=>{
    const a=u*1.66,phi=t*1.31+.08,side=Math.sin(a);
    return [.91*side*Math.cos(phi),.48+.835*Math.sin(phi)-.10*side*side,.92*Math.cos(a)*Math.cos(phi)-.045];
  });
  ball('crown',0,0,1.224,-.049,.265,.082,.268);
  plate('cheeks',0,-.57,-.11,(u,y,t)=>{
    const a=1.45*u,k=.73+.17*t;
    return [k*Math.sin(a),y+.105*Math.abs(u)+t*.11*u*u,.875*Math.cos(a)-.057+.097*Math.exp(-u*u*110)*t];
  });
  ball('nose',0,0,-.135,.81,.119,.198,.138);
  plate('jaw',0,-.99,-.61,(u,y,t)=>{
    const a=u*1.49,width=.652*Math.sqrt(.16+.84*(1-(1-t)**2));
    return [width*Math.sin(a),y+.13*u*u,.72*Math.cos(a)*(.55+.45*Math.sqrt(1-(1-t)**2))+.045];
  });
  ball('jawCore',1,0,-.59,.047,.624,.359,.623);
  ball('mouth',2,0,-.586,.684,.38,.064,.091);
  for(const s of [-1,1]){
    const suffix=s>0?'.L':'.R',x=s*.365;
    ball('eye'+suffix,5,x,.177,.746,.239,.2,.151);
    ball('iris'+suffix,3,x,.177,.882,.129,.135,.032);
    ball('pupil'+suffix,2,x,.177,.912,.076,.08,.019);
    ball('glint'+suffix,5,x-.04,.221,.929,.023,.023,.011,0,8);
    for(const top of [true,false]){
      plate((top?'lid':'lower')+suffix,0,0,1,(u,_,t)=>{
        const k=Math.sqrt(Math.max(0,1-u*u)),angle=top?.64+1.65*t:-2.21+1.54*t;
        return [x+u*.258,.177+.236*Math.sin(angle)*k,.74+.248*Math.cos(angle)*k];
      },32,8);
    }
    ball('eyebrow'+suffix,4,x,.442,.769,.21,.035,.042,-s*.15);
    for(let j=0;j<3;j++)ball('vent'+j+suffix,1,s*(.422+j*.055),-.33,.69-j*.043,.018,.08,.02,-s*.25,8);
    ball('hinge'+suffix,1,s*.85,.11,-.036,.18,.408,.36);
    ball('ear'+suffix,0,s*.954,.11,-.036,.139,.341,.299);
    ball('ring'+suffix,4,s*1.05,.11,-.036,.069,.226,.204);
    ball('plug'+suffix,1,s*1.103,.11,-.036,.045,.141,.132);
  }
  const doc=new Document(),buffer=doc.createBuffer();
  const attr=(a,type,index=false)=>doc.createAccessor().setType(type).setArray(index?new Uint32Array(a):new Float32Array(a)).setBuffer(buffer);
  const png=await sharp(texture,{raw:{width:size,height:size,channels:3}}).png().toBuffer();
  const tex=doc.createTexture('Enamel').setImage(png).setMimeType('image/png');
  const mat=doc.createMaterial('Enamel').setBaseColorTexture(tex).setRoughnessFactor(.46).setMetallicFactor(.08).setDoubleSided(true);
  const prim=doc.createPrimitive().setAttribute('POSITION',attr(positions,'VEC3')).setAttribute('NORMAL',attr(normals,'VEC3'))
    .setAttribute('TEXCOORD_0',attr(uv,'VEC2')).setIndices(attr(indices,'SCALAR',true)).setMaterial(mat);
  const scene=doc.createScene();doc.getRoot().setDefaultScene(scene);
  scene.addChild(doc.createNode('Iris').setMesh(doc.createMesh('Iris').addPrimitive(prim)));
  return {bytes:await new NodeIO().writeBinary(doc),zones,positions};
}

// Mechanical panels are rigid. Explicit groups here exercise authored weights
// independently of the proximity solver, which is tested on the untuned shell.
export function faceAction(zones){
  const bone=(id,name,head,tail,parent='head')=>({id,name,object:'Iris',head,tail,parent,chain:0,weight:0,weights:{}});
  const head=bone('head','头部',[0,0,-.46],[0,0,1.12],'');
  const jaw=bone('jaw','下颌',[0,-.08,-.53],[0,-.71,-.87]);
  const lids=[1,-1].map(s=>bone('lid'+(s>0?'.L':'.R'),s>0?'上眼皮.L':'上眼皮.R',
    [s*.365,-.74,.177],[s*.365,-.93,.32]));
  const base=bone('neck','颈座',[0,.18,-1.52],[0,.18,-.63],'');
  const bones=[base,head,jaw,...lids];
  for(const [name,[start,end]] of Object.entries(zones)){
    const group=bones.find(b=>b.id===name)||(['neck','collar','base'].includes(name)?base:name==='jawCore'?jaw:head);
    for(let i=start;i<end;i++)group.weights[i]=1;
  }
  const turns=(target,axis,times)=>({target,kind:'bone',keys:times.map(([frame,n])=>{
    const values=[0,0,0,0,0,0];values[axis]=n;return {frame,values,interpolation:'smooth'};
  })});
  return {start:1,end:96,fps:24,bones,tracks:[
    turns('head',5,[[1,0],[45,0],[63,32],[83,-22],[96,0]]),
    turns('jaw',3,[[1,0],[22,0],[32,16],[44,0]]),
    ...lids.map(b=>turns(b.id,3,[[1,0],[9,0],[13,78],[18,0],[69,0],[72,78],[77,0]]))
  ]};
}
