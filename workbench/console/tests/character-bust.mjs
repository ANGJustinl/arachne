// A-01. Original parametric portrait for testing continuous neck/shoulder
// weights and simultaneous facial blend shapes on a textured GLB.
import {Document,NodeIO} from '@gltf-transform/core';
import sharp from 'sharp';
import * as T from 'three';

export async function characterBust(){
  const colors=['ffdfca','162237','194255','286779','4db3b5','fff7e9','ed582f','803b46',
    '432432','ffd681','fda185','fffefe','0d1627','00979d','afeedb','b8cbd2'];
  const size=1024,texture=Buffer.alloc(size*size*3),slots=colors.map(()=>0);
  for(let i=0;i<colors.length;i++)texture.fill(Buffer.from(colors[i],'hex'),i*size*192,(i+1)*size*192);
  const positions=[],normals=[],uv=[],indices=[],zones={},weights={body:{},head:{},left:{},right:{}};
  const smile={},blink={},open={},clamp=x=>Math.max(0,Math.min(1,x)),sq=x=>Math.sqrt(Math.max(0,x));
  function piece(name,c,g,region='head',shape){
    g.computeVertexNormals();
    const {position:a,normal:n,uv:t}=g.attributes,start=positions.length/3,slot=slots[c]++;
    if(slot>=32)throw Error('atlas full');
    zones[name]=[start,start+a.count];
    for(let i=0;i<a.count;i++){
      const x=a.getX(i),y=a.getY(i),z=a.getZ(i),k=start+i;
      positions.push(x,y,z);normals.push(n.getX(i),n.getY(i),n.getZ(i));
      uv.push(((slot%8)+.05+.9*t.getX(i))/8,(c+(Math.floor(slot/8)+.15+.7*t.getY(i))/4)/16);
      const h=region==='head'?1:region==='neck'?clamp((y+.87)/.77):0;
      const w=region==='arm'?clamp((Math.abs(x)-.38)/.58)*clamp((y+2.15)/.6):region==='sleeve'?1:0;
      if(h>0)weights.head[k]=h;
      if(w>0)weights[x>0?'left':'right'][k]=w;
      if(h+w<1)weights.body[k]=1-h-w;
      shape?.(k,x,y,z,t.getX(i)*2-1,t.getY(i));
    }
    for(let i=0;i<g.index.count;i++)indices.push(start+g.index.getX(i));
    g.dispose();
  }
  function patch(name,c,fn,m=24,n=6,region,shape){
    const g=new T.PlaneGeometry(1,1,m,n),a=g.attributes.position;
    for(let i=0;i<a.count;i++)a.setXYZ(i,...fn(a.getX(i)*2,a.getY(i)+.5));
    piece(name,c,g,region,shape);
  }
  const oval=(name,c,x,y,z,a,b,d,angle=0,region,shape)=>
    piece(name,c,new T.SphereGeometry(1,24,14).scale(a,b,d).rotateZ(angle).translate(x,y,z),region,shape);
  const lathe=(name,c,rows,region)=>patch(name,c,(u,t)=>{
    const [y,r,d,z=0]=rows[Math.round(t*(rows.length-1))],a=u*Math.PI;
    return [r*Math.sin(a),y,z+d*Math.cos(a)];
  },56,rows.length-1,region);
  const r=y=>sq(1-((y-.53)/.89)**2);
  const width=y=>.73*r(y)*(1-.24*clamp((.48-y)/.8));
  const front=(x,y)=>.06+.69*r(y)*sq(1-(x/Math.max(.001,width(y)))**2)+.17*clamp((.37-y)/.65);
  patch('face',0,(u,t)=>{
    const y=.53-.89*Math.cos(Math.PI*t),a=Math.PI*u,x=width(y)*Math.sin(a);
    const z=.06+.69*r(y)*Math.cos(a)+.17*clamp((.37-y)/.65);
    return [x,y,z+.071*Math.exp(-((x/.061)**2+((y-.198)/.095)**2))];
  },80,52,'head',(k,x,y,z)=>{
    if(z>.2&&y<.16)open[k]=[0,-.048*clamp((.16-y)/.32),0];
    if(y<.42&&y>-.2&&z>.36)smile[k]=[0,.019*Math.exp(-(((Math.abs(x)-.26)/.17)**2+((y-.13)/.18)**2)),0];
  });
  lathe('neck',0,[[-.94,.36,.28],[-.78,.256,.22],[-.61,.224,.206],[-.47,.219,.2],[-.26,.23,.23],[.05,.32,.31]],'neck');
  lathe('jacket',1,[[-1.89,0,0],[-1.89,.81,.45],[-1.64,.86,.48],[-1.33,.94,.47],[-1.11,1.01,.39],[-.98,.96,.36],[-.9,.8,.32],[-.82,.49,.3],[-.75,.3,.27]],'arm');
  lathe('collar',5,[[-.92,.52,.35],[-.77,.36,.292],[-.56,.326,.28],[-.53,.312,.27],[-.54,.22,.205]],'body');
  lathe('trim',6,[[-.63,.343,.293],[-.582,.336,.292]],'body');
  lathe('neck-seal',12,[[-.54,.298,.26],[-.49,.287,.247],[-.50,.219,.2]],'body');
  patch('zip',15,(u,t)=>[u*.016,-1.87+t*.94,.506-.115*t**3],4,12,'body');
  oval('badge',6,0,-.98,.388,.093,.1,.038,0,'body');
  oval('stud',9,0,-.98,.425,.042,.045,.018,0,'body');
  // Bob cap and tapered, swept locks.
  patch('bob',2,(u,t)=>{
    const a=u*Math.PI,phi=(1-t)*(1.09+1.53*clamp((Math.abs(a)-.65)/.8));
    return [.84*Math.sin(phi)*Math.sin(a),.56+.99*Math.cos(phi),-.055+.90*Math.sin(phi)*Math.cos(a)];
  },68,24);
  for(const side of [-1,1]){
    const s=side,L=s>0?'.L':'.R';
    oval('sleeve'+L,5,s*1.021,-1.43,0,.347,.69,.342,s*.16,'sleeve');
    oval('pad'+L,3,s*1.025,-1.19,0,.346,.413,.358,s*.16,'sleeve');
    oval('patch'+L,6,s*1.085,-1.19,.339,.124,.135,.024,s*.15,'sleeve');
    oval('pin'+L,5,s*1.085,-1.19,.36,.045,.047,.012,0,'sleeve');
    // Flexible seam between the torso and the sleeve.
    oval('seam'+L,1,s*.844,-1.284,0,.26,.423,.3,s*.16,'arm');
    patch('lapel'+L,3,(u,t)=>[s*(.49*(1-t)+.052+t*.027+u*(.12-.08*t)),-.848-.58*t,.325+.18*Math.sin(t*1.48)-.055*(1-t)*u],6,14,'arm');
    oval('ear'+L,0,s*.68,.319,.056,.113,.18,.098);
    oval('earring'+L,9,s*.74,.132,.187,.032,.09,.036);
    patch('side'+L,2,(u,t)=>{
      const a=1.04+(u+1)*.87,r=.79-.24*t**6-.084*(1-t)**5;
      return [s*r*Math.sin(a),-.47+1.62*t+.10*Math.cos(3*a)*(1-t),-.06+.84*Math.cos(a)];
    },26,18);
    for(let j=0;j<5;j++){
      patch('lock'+L+j,j%2?2:3,(u,t)=>{
        const v=1-t,x=.64+.041*j+.039*u+.115*Math.sin(v*2.8)-.06*v*v-.24*t**5;
        return [s*x,1.13-v*(1.68-.057*j-.17*u*u)+.04*u,.43-.165*j+.059*(1-u*u)-.105*t**3];
      },10,18);
    }
    // Rounded almond eyes, including lash edges independent of iris color.
    const eyelid=(x)=>.358+.013*((Math.abs(x)-.29)/.19)**2+.022*(Math.abs(x)-.29);
    const shut=(k,x,y,z)=>{const h=eyelid(x);blink[k]=[0,h-y,front(x,h)-front(x,y)];};
    function eye(name,c,radius,dy,height,z,dx=0){
      patch(name+L,c,(u,t)=>{
        const x=s*(.289+radius*u)+dx,y=.408+dy+height*sq(1-u*u)*(t*2-1)+.018*u*radius/.19;
        return [x,y,front(x,y)+z];
      },30,8,'head',shut);
    }
    eye('white',11,.19,0,.098,.009);
    eye('iris',1,.086,0,.097,.018);
    eye('sea',13,.072,-.004,.083,.026);
    eye('pupil',12,.041,.011,.062,.034);
    eye('shine',11,.024,.046,.022,.044,-.029);
    eye('spark',14,.012,-.043,.013,.042,.036);
    patch('lashes'+L,12,(u,t)=>{
      const x=s*(.292+.202*u),y=.403+.102*sq(1-u*u)+.023*u+.028*t*(1+.46*u);
      return [x,y,front(x,y)+.048];
    },36,3,'head',(k,x,y,z,u,t)=>{
      const h=eyelid(x)+.023*t;blink[k]=[0,h-y,front(x,h)-front(x,y)];
    });
    patch('brow'+L,1,(u,t)=>{
      const x=s*(.302+u*.175),y=.61+.039*(1-u*u)+.029*t*(1-u*.54);
      return [x,y,front(x,y)+.015];
    });
    for(let j=0;j<3;j++)oval('freckle'+L+j,10,s*(.354+j*.047),.218+.013*(j%2),front(.354+j*.047,.218)+.01,.012,.008,.009);
  }
  for(let j=-4;j<=4;j++){
    patch('fringe'+j,[2,3,2,3,3,2,3,2,3][j+4],(u,t)=>{
      const a=(j*.222+u*.151)*(.95+.05*t)+.25*t-.095*Math.sin(t*Math.PI);
      const phi=.18+(1-t)*(1.12+.067*Math.sin(j*1.4)+.085*Math.abs(j)-.14*u*u-.06*u);
      const r=.919+.038*(1-u*u)+.003*j;
      return [.862*Math.sin(phi)*Math.sin(a),.56+1.023*Math.cos(phi),-.04+r*Math.sin(phi)*Math.cos(a)];
    },12,22);
  }
  for(let j=0;j<2;j++)oval('clip'+j,6,.586,.91-.089*j,.665,.127,.026,.027,-.32);
  patch('mouth',7,(u,t)=>{
    const x=.134*u,y=.039+.009*u*u+.013*(t-.5)*(1-u*u);
    return [x,y,front(x,y)+.012];
  },30,6,'head',(k,x,y,z,u,t)=>{
    const dx=.044*u,h=.049*u*u-.006;
    smile[k]=[dx,h,front(x+dx,y+h)-front(x,y)+.012];
    const dy=-.128*(1-t)*sq(1-u*u)+.015*t;
    open[k]=[0,dy,front(x,y+dy)-front(x,y)+.028];
  });
  const doc=new Document(),buffer=doc.createBuffer();
  const attr=(a,type,index=false)=>doc.createAccessor().setType(type).setArray(index?new Uint32Array(a):new Float32Array(a)).setBuffer(buffer);
  const png=await sharp(texture,{raw:{width:size,height:size,channels:3}}).png().toBuffer();
  const tex=doc.createTexture('Aoi').setImage(png).setMimeType('image/png');
  const mat=doc.createMaterial('Aoi').setBaseColorTexture(tex).setRoughnessFactor(.74).setDoubleSided(true);
  const prim=doc.createPrimitive().setAttribute('POSITION',attr(positions,'VEC3')).setAttribute('NORMAL',attr(normals,'VEC3'))
    .setAttribute('TEXCOORD_0',attr(uv,'VEC2')).setIndices(attr(indices,'SCALAR',true)).setMaterial(mat);
  const scene=doc.createScene();doc.getRoot().setDefaultScene(scene);
  scene.addChild(doc.createNode('Aoi').setMesh(doc.createMesh('Aoi').addPrimitive(prim)));
  const bone=(id,name,head,tail,collection='upper')=>({id,name,object:'Aoi',head,tail,armature:'aoi',collection,
    parent:id==='body'?'':'body',weight:0,weights:weights[id],local:true});
  const bones=[bone('body','躯干',[0,0,-1.8],[0,0,-.84]),bone('head','颈部',[0,0,-.55],[0,0,.88],'face'),
    bone('left','肩.L',[.32,0,-1.04],[1,0,-1.04]),bone('right','肩.R',[-.32,0,-1.04],[-1,0,-1.04])];
  const shapes=[['blink','眨眼',blink],['smile','微笑',smile],['open','张嘴',open]].map(([id,name,deltas])=>({object:'Aoi',id,name,deltas}));
  const track=(kind,target,values)=>({kind,target,keys:values.map(([frame,...values])=>({frame,values,interpolation:'smooth'}))});
  const rotate=(id,j,values)=>({...track('bone',id,values.map(([frame,v])=>[frame,...Array.from({length:6},(_,i)=>i===j?v:0)])),
    limits:[[-32,32],[-45,45],[-30,30]]});
  const clip={start:1,end:120,fps:24,armatures:[{id:'aoi',name:'葵',collections:[{id:'face',name:'头颈'},{id:'upper',name:'上身'}]}],
    bones,shapes,tracks:[
      track('camera','view',[[1,0,.08,6.16,0,-.26,0,0,1,0,36,4,0]]),
      rotate('body',5,[[1,0]]),rotate('head',4,[[1,0],[48,0],[69,33],[88,-16],[118,0]]),
      rotate('left',3,[[1,0],[75,0],[94,18],[116,0]]),rotate('right',3,[[1,0]]),
      track('shape','smile',[[1,0],[10,0],[27,1],[36,0],[83,0],[96,1],[118,0]]),
      track('shape','blink',[[1,0],[9,0],[13,1],[17,0],[76,0],[79,1],[84,0]]),
      track('shape','open',[[1,0],[36,0],[43,1],[52,0]])]};
  return {bytes:await new NodeIO().writeBinary(doc),positions,zones,clip};
}
