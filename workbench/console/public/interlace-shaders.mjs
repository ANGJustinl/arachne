// Shared camera and palette. Offscreen textures use top-left UVs.
const header = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec4 c[10];
#define saturate(x) clamp(x,0.,1.)
const vec3 ink=vec3(.029,.030,.032);
const vec3 ivory=vec3(.963,.933,.854);
const vec3 cobalt=vec3(.075,.19,.78);
const vec3 sky=vec3(.23,.508,.982);
vec3 camera(vec3 p,vec2 a){
 vec3 q=vec3(cos(a.x)*p.x-sin(a.x)*p.z,p.y,sin(a.x)*p.x+cos(a.x)*p.z);
 return vec3(q.x,cos(a.y)*q.y-sin(a.y)*q.z,sin(a.y)*q.y+cos(a.y)*q.z);
}
vec2 turn(vec2 q,float a){return vec2(q.x*cos(a)-q.y*sin(a),q.y*cos(a)+q.x*sin(a));}
float hash1(float u){return fract(sin(u*17.732)*951.337);}
float lineDistance(vec2 xy){
 return xy.y+xy.x*c[1].w-c[3].z;
}
vec3 paper(float m,vec2 p){
 float d=.60-distance(p,vec2(-.185,-.16))*.61;
 if(m==1.)return ink*.82;
 if(m==2.||m==4.)return ivory*(.94+.1*d);
 if(m==3.)return vec3(.041,.09,.382)+vec3(.045,.129,.51)*d;
 if(m==5.)return vec3(.073,.058,.048)+vec3(.21,.14,.105)*d;
 if(m==6.)return vec3(.023,.056,.18)+vec3(.024,.074,.37)*d;
 if(m==7.)return vec3(.83,.208,.068)*(.93+.14*d);
 return ink+vec3(.072,.072,.066)*d;
}
float sat(float x){return saturate(x);}
float peak(float x){return exp(-x*x);}`;
// Interlace: WebGL 2 edition of the original mesh, loom, plate and print passes.
export const full = `#version 300 es
precision highp float;
out vec2 vUV;
uniform bool display;
void main(){
 vec2 st=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 vUV=st;
 gl_Position=vec4(2.*st.x-1.,(display?-1.:1.)*(2.*st.y-1.),0.,1.);
}`;

export const model = `${header}
out vec3 pass_n;
out vec3 pass_p;
out vec3 pass_b;
out vec3 pass_ao;
out vec2 pass_uv;
out vec4 pass_t;
out float pass_cap;
out float pass_part;
layout(location=0) in vec4 source_p;
layout(location=1) in vec4 source_n;
layout(location=2) in vec4 source_uv;
layout(location=3) in vec4 source_b;
layout(location=4) in vec4 source_t;
layout(location=5) in vec4 source_ao;
layout(location=6) in vec3 source_center;
void main(){
 vec3 p=source_p.xyz-vec3(source_p.w*3.,0.,0.);
 vec3 normal=source_n.xyz,tan=source_t.xyz;
 float section=source_n.w,amount=c[6].y,scatter=c[6].z,angle=c[6].x;
 float id=source_p.w;
 if(amount<.0001&&abs(source_uv.z)>.1)p=vec3(6.,8.,-2.);
 if(amount>0.){
  float layer=section-5.;
  float dy=amount*(id==0.?.036:.037);
  float theta=amount*(layer*(id==0.?.14:.22)+.17*sin(2.77*layer));
  p.xz=turn(p.xz,theta);normal.xz=turn(normal.xz,theta);tan.xz=turn(tan.xz,theta);
  p.x+=sin(layer*1.54+.65+c[6].w)*amount*(id==0.?.087:.059);
  if(id==1.){
    p.x+=.159*layer*amount;
    p.y+=.063*layer*amount;
    p.z+=sin(layer*.91)*.20*amount;
  }
  p.y+=layer*dy;
  p.z+=cos(layer*2.32)*amount*.047;
 }
 if(scatter>.001){
  float seed=source_uv.w;
  vec3 center=source_center;
  float rand=hash1(seed+.153);
  float off=scatter*(.1+.98*rand);
  vec3 pp=p-center;
  pp.xy=turn(pp.xy,off*5.);pp.yz=turn(pp.yz,off*9.);
  p=center+pp*(1.-.65*off);
  p.xz=turn(p.xz,center.y*off*4.);
  p+=off*(center*1.4+vec3(hash1(seed+32.)-.64,hash1(seed-14.)-.29,hash1(seed*.815)-.31));
 }
 vec3 q=camera(p-c[2].xyz,c[1].xy);
 vec3 n=camera(normal,c[1].xy),t=camera(tan,c[1].xy);
 q.xy=turn(q.xy,angle);n.xy=turn(n.xy,angle);t.xy=turn(t.xy,angle);
 float w=1.-q.z*c[2].w;
 vec2 coord=q.xy*vec2(1.125,2.)/c[1].z+w*c[3].xy*vec2(1.125,-2.);
 if(id==2.){
  float k=c[8].x;
  vec2 sheet=(source_uv.xy-.5)*vec2(1.125,-2.)*1.842;
  coord=mix(sheet,coord,k);
  w=mix(1.,w,k);
 }
 gl_Position=vec4(coord.x,-coord.y,(1.35-q.z)*.66-w,w);
 pass_n=n;pass_p=q;pass_b=source_b.xyz;pass_ao=source_ao.xyz;pass_uv=source_uv.xy;
 pass_t=vec4(t,source_t.w);pass_cap=source_uv.z;pass_part=source_n.w;
}`;

export const surface = `${header}
in vec3 pass_n;
in vec3 pass_p;
in vec3 pass_b;
in vec3 pass_ao;
in vec2 pass_uv;
in vec4 pass_t;
in float pass_cap;
in float pass_part;
uniform sampler2D normalT,paint,marble;
out vec4 resultColor;
void main(){
 vec2 p=(gl_FragCoord.xy/c[4].xy-.5)*vec2(1.77778,1.);
 float l=lineDistance(p);
 float m=float(l<0.?c[0].z:c[0].w);
 vec3 n=normalize(pass_n),t=normalize(pass_t.xyz-n*dot(pass_t.xyz,n)+1e-7);
 vec3 b=normalize(cross(n,t))*pass_t.w;
 vec3 nr=texture(normalT,pass_uv).xyz*2.-1.;
 vec3 stone=texture(marble,pass_uv).rgb;
 vec3 glaze=texture(paint,pass_uv).rgb;
 vec3 bary=pass_b/max(fwidth(pass_b),vec3(.000001));
 float wire=min(min(bary.x,bary.y),bary.z);
 float scale=c[4].y/1080.;
 float ed=1.-smoothstep(.04*scale,.67*scale+.36,wire);
 float vertexLen=min(min(length(bary.xy),length(bary.yz)),length(bary.xz));
 float vert=1.-smoothstep(1.5*scale,2.3*scale+.3,vertexLen);
 float amt=c[0].y==2.?.4:.85;
 n=normalize(n+t*nr.x*amt+b*nr.y*amt);
 vec3 eye=normalize(vec3(-pass_p.xy*c[2].w,1.-pass_p.z*c[2].w));
 vec3 ref=reflect(-eye,n);
 float facing=sat(dot(eye,n)),fres=pow(1.-facing,3.);
 vec3 light=normalize(vec3(-.88,.95,.41));
 float diff=dot(n,light),rim=dot(n,normalize(vec3(.85,.25,-.55)));
 float ao=sat(pass_ao.x),shade=pow(sat(pass_ao.y),.82);
 float brightness=pow(sat(diff*.81+.18),.72)*shade;
 float wide=peak((ref.x+.67)*3.)*smoothstep(-.8,.00,ref.y)*sat(ref.z+.55);
 float strip=peak((ref.x-.82)*15.)*sat(ref.z*3.+.34)*smoothstep(-.9,-.42,ref.y);
 float sheen=peak((ref.x+.605)*15.)*sat(ref.z*3.+.14)*smoothstep(-.75,-.40,ref.y)*smoothstep(-1.,-.4,-ref.y);
 float band=peak((ref.y-.69)*12.)*smoothstep(-.24,.5,ref.z);
 vec3 v=vec3(.032,.042,.062)+vec3(.176,.175,.17)*pow(ao,2.)+vec3(.89,.84,.73)*brightness*ao+vec3(.6,.66,.8)*pow(sat(rim),2.)*pass_ao.z;
 v+=ao*(wide*.11+fres*.14);
 if(c[0].y==0.)v*=mix(vec3(1.),min(stone*1.68+.24,vec3(1.12)),.65);
 vec3 col=v;
 if(m==1.||m==6.){
  col=mix(paper(m,p)*1.16+(m==1.?.14:.32)*v,ivory*(.39+.58*ao),max(ed*(.57+.38*facing),vert));
 }else if(m==2.){
  col=vec3(.012,.023,.09)+v*vec3(.06,.175,1.09)+vec3(.075,.131,.185)*ao*wide+sky*fres*.19;
 }else if(m==3.){
  float r=peak((ref.y+.53)*6.)*.82+smoothstep(-.18,.27,ref.y)*.805+.145;
  col=mix(vec3(.16,.06,.021),vec3(1.025,.715,.367)*r,ao)+vec3(.95,.92,.848)*(wide*.33+strip*.53+sheen*.38+band*.41)*ao+fres*vec3(.29,.37,.59);
 }else if(m==4.){
  float hatch=sin((p.x*.43+p.y)*712.)*.135+sin((p.y*.82-p.x)*429.)*.08;
  col=mix(vec3(.04,.059,.172),ivory,smoothstep(.08,.61,v.g+hatch))*mix(1.,.62,ed*.45);
 }else if(m==5.){
  float gold=smoothstep(.096,.24,glaze.r-glaze.b);
  col=glaze*(v*.79+.197)+ao*(.13*wide+.12*strip+.19*sheen+.065*band)+fres*.086;
  col=mix(col,col*(.45+1.55*smoothstep(-.3,.42,ref.y))+.27*sheen,gold);
 }else if(m==7.){
  col=ivory*(v+.046);
 }
 if(c[0].y==2.){
  float t=c[4].w;
  float h=p.y+.27*p.x+.025*sin(19.*p.x+4.*t)+.009*sin(p.x*88.+3.*p.y)+.004*cos(p.x*367.);
  float coat=smoothstep(h-.019,h+.019,1.65*smoothstep(23.25,25.58,t)-.82);
  vec3 white=v*.85+.087+wide*.1+sheen*.31;
  col=mix(white,col,coat);
  vec3 map=mix(vec3(.026,.13,.49),ivory,max(ed*.93,vert));
  col=mix(map,col,smoothstep(.12,.97,c[8].x));
 }
 if(m==3.||m==0.||m==5.||m==7.){
  vec3 shoulder=max(col-.77,0.);
  col=min(col,.77)+.258*(1.-exp(-shoulder*3.88));
 }
 if(abs(pass_cap)>.1){
  if(c[0].y==2. && length(pass_p.xz)<.006)discard;
  float g=.66+.28*cos(pass_p.z*14.+pass_p.x*3.);
  col=mix(vec3(.37,.08,.014),vec3(1.0,.65,.186),g*.91)+.17*wide;
  if(c[0].y==0.)col=vec3(.97,.685,.298)*(.56+.52*g);
 }else if(c[6].y>.01&&c[0].y==0. && round(pass_part)==7.){
   col=mix(col,ivory*v,smoothstep(.05,.99,c[6].y));
 }
 resultColor=vec4(col,1.);
}`;

export const cloth = `${header}
out vec3 pass_world;
out vec2 pass_uv;
out float pass_sep;
void main(){
 int n=gl_VertexID/6,i=gl_VertexID%6;
 float t=c[4].w-27.15;
 float a=smoothstep(.2,2.25,t), b=smoothstep(1.82,4.75,t), fly=smoothstep(3.05,5.25,t);
 vec2 coord=(vec2(n%360,n/360)+vec2((i==1||i==3||i==4)?1:0,(i==2||i==4||i==5)?1:0))/vec2(360,216);
 vec2 uv=coord-.5;
 float row=floor(float(n/360)/12.)-8.5;
 float phase=uv.x*10.-uv.y*4.-t*3.;
 float drift=sin(phase)*.14+sin(phase*2.1+uv.y*7.+.8*t)*.051+sin(phase*4.6+7.*uv.y)*.012;
 float sep=fly*(1.+.22*sin(3.*row));
 vec3 q=vec3(uv.x*2.52,uv.y*1.72,c[8].y*drift+.06*cos(uv.y*15.+t+uv.x*9.));
 q.z+=sep*(.27*sin(phase+row)+.48*cos(row*1.65));
 q.y+=.117*cos(uv.x*5.-t*1.3)+.05*sin(phase+uv.y*5.)+row*.039*sep;
 q.x+=sign(row)*(sep*sep*4.37)+.14*sin(t*.87+.4);
 float travel=sign(row)*smoothstep(4.39,5.56,t);
 q=camera(q,vec2(-.75+.8*a+.41*b,.82-.66*a-.41*b));
 q.xy=turn(q.xy,-.28+.46*a-.73*b);
 float w=1.-q.z*.54;
 vec2 st=q.xy*vec2(1.125,2.)/(.40+1.17*a+.36*b);
 st.x+=travel*2.45*w;
 gl_Position=vec4(st.x,-st.y,(1.79-q.z)*.44-w,w);
 pass_world=q;pass_uv=coord;pass_sep=sep;
}`;

export const tapestry = `${header}
in vec3 pass_world;
in vec2 pass_uv;
in float pass_sep;
uniform sampler2D art;
out vec4 resultColor;
void main(){
 vec2 uv=pass_uv;
 vec3 N=normalize(cross(dFdx(pass_world),dFdy(pass_world)));
 if(N.z<0.)N=-N;
 float f=c[4].w-27.1;
 vec3 light=normalize(vec3(-.56+.4*sin(f),.66,.65));
 float l=dot(N,light);
 vec2 pix=uv*vec2(1180.,786.);
 vec2 weave=sin(pix*6.283);
 float textile=dot(weave,vec2(.036,.044))*(1.-smoothstep(.26,.86,length(fwidth(pix))));
 vec3 artC=texture(art,uv).rgb;
 float y=smoothstep(.027,.555,dot(artC,vec3(.28,.6,.12)));
 vec3 dye=mix(vec3(.021,.05,.195),ivory,y);
 float redBand=smoothstep(.45,.58,uv.x+.24*uv.y+.25*cos(uv.y*6.-f)-.75+.27*f);
 dye=mix(dye,mix(vec3(.215,.026,.009),vec3(1.,.415,.136),y),redBand);
 float selvedge=abs(uv.y-.5);
 if(selvedge>.465)dye=(selvedge>.471&&selvedge<.492)?vec3(.78,.18,.065):ivory;
 float edge=abs(fract(uv.y*18.)-.5);
 dye=mix(dye,ivory,smoothstep(.44,.499,edge)*pass_sep);
 vec3 sheen=vec3(.99,.79,.55)*pow(saturate(dot(N,normalize(light+vec3(0.,0.,1.)))),13.);
 resultColor=vec4(dye*(.29+.91*saturate(l)+textile)+.31*sheen+.029,1.);
}`;

export const composite = `${header}
in vec2 vUV;
out vec4 resultColor;
uniform sampler2D scene,mark,brand,art,print,construct,arch,pop,rome,hands,machine,horse,title;
float rand2(vec2 p){
 vec3 h=fract(p.xyx*vec3(.1031,.103,.0973));h+=dot(h,h.yzx+33.33);return fract((h.x+h.y)*h.z);
}
float ramp(float a,float b,float f){return smoothstep(a,b,f);}
float gauss(float a){return exp2(-a*a);}
vec2 place(vec2 p,vec2 anchor,float width,sampler2D map){
 return (p-anchor)*vec2(1.,float(textureSize(map,0).x)/float(textureSize(map,0).y))/width+.5;
}
float mono(vec3 x){return dot(x,vec3(.293,.567,.14));}
float fiber(vec2 pt,float z,float r,float px,float roll){
 float x=pt.x,y=pt.y;
 float sum=0.;
 float theta=x*2.35/r+roll;
 for(float k=0.;k<3.;k++){
  float a=theta+k*2.094395;
  float yc=sin(a)*r*.45;
  float kx=(y-yc)/r;
  float ray=sqrt(max(0.,.373-kx*kx))+.43*cos(a);
  float h=1.-smoothstep(.59-px/r,.59+px/r,abs(kx));
  float hair=.84+.156*sin(94.*kx+x*31./r+sin(a)*16.);
  sum=max(sum,h*hair*sat(.34+ray*.57-kx*.36));
 }
 return sum;
}
float circle(vec2 p,float rad,float dp){return 1.-smoothstep(rad-dp,rad+dp,length(p));}
const vec3 red=vec3(.869,.171,.075);
const vec3 ochre=vec3(.988,.682,.192);
const vec3 lapis=vec3(.052,.147,.583);
float slab(float x,float r,float aa){return 1.-smoothstep(r-aa,r+aa,abs(x));}
float ring(vec2 p,float rad,float w,float dp){return slab(length(p)-rad,w,dp);}
float rect(vec2 p,vec2 h,float dp){return slab(p.x,h.x,dp)*slab(p.y,h.y,dp);}
float repeatLines(float a,float w,float dp){return slab(fract(a+.5)-.5,w,dp);}
vec3 scan(sampler2D tex,vec2 pt,vec2 ctr,float width,float theta){
 vec2 q=turn(pt,theta);
 vec2 f=ctr+q*width*vec2(1.,float(textureSize(tex,0).x)/float(textureSize(tex,0).y));
 return texture(tex,f).rgb;
}
vec3 engraving(sampler2D tex,vec2 pt,float theta,float width,vec3 a,vec3 b){
 vec2 st=turn(pt,theta)*width*vec2(1.,float(textureSize(tex,0).x)/float(textureSize(tex,0).y));
 // Reflect only the interior of the sheet so all plate marks stay outside the crop.
 bool amph=textureSize(tex,0).x==3400;
 vec2 k=amph?vec2(.112,.093):vec2(.348,.262);
 if(amph)st*=.344;
 st=k-abs(fract((st+k)/(k*4.))*k*4.-k*2.);
 float v=mono(texture(tex,(amph?vec2(.524,.283):vec2(.5,.59))+st).rgb);
 return mix(a,b,smoothstep(amph?.118:.147,amph?.752:.842,v));
}
vec3 details(vec2 p,float f,vec3 base,float dp,float amount){
 vec2 q=turn(p,.316);
 float move=sin(f*.024);
 vec3 c=base;
 c=mix(c,red,rect(q-vec2(-.676+.025*move,.07),vec2(.079,.65),dp));
 vec2 u=turn(p-vec2(.72,.2),-.44);
 c=mix(c,ink,rect(u,vec2(.058,.68),dp));
 c=mix(c,ochre,rect(u+vec2(.085,.03),vec2(.008,.74),dp));
 vec2 sl=turn(p,-.93);
 c=mix(c,ink,slab(sl.y+.482,.0012,dp));
 c=mix(c,ivory,slab(sl.y+.49,.001,dp));
 c=mix(c,red,rect(sl-vec2(-.103,-.526),vec2(.286,.018),dp));
 float e=rect(q-vec2(.52,.37),vec2(.36,.058),dp);
 c=mix(c,ivory,e*repeatLines((q.y+.09*q.x)*100.,.123,dp*57.));
 return mix(base,c,amount);
}
vec3 forms(vec2 p,float f,float act,vec4 obj,float dp,sampler2D scene,sampler2D construct,sampler2D arch,sampler2D pop,sampler2D rome){
 vec3 paper=vec3(.934,.89,.795);
 vec2 uv=p*vec2(.5625,1.)+.5;
 vec3 c=ink;
 float d=length(p);
 vec2 s=p;
 vec2 r=p;
 float offset=.015;
 if(act<360.){
   float e=ramp(275.,319.,f);
   float t=ramp(296.,349.,f);
   vec2 center=vec2(.347-.192*t,-.137+.05*e);
   vec2 q=turn(p,.31-.31*t);
   c=mix(ink,paper,ramp(279.,290.,f));
   c=mix(c,lapis,slab(q.y+.275+.19*t,.116,dp)*e);
   c=mix(c,red,circle(p-center,.03+.326*e,dp));
   vec2 u=turn(p,.32-.41*e);
   vec3 detail=engraving(arch,p+vec2(.06*t,.11*t),.18-.37*t,.478,ink,paper);
   c=mix(c,detail,e*slab(u.x-.765+.29*t,.116,dp));
   c=mix(c,ink,rect(u-vec2(.583-.29*t,.14),vec2(.04,.68),dp)*e);
   c=mix(c,ochre,ring(p-center,.062+.352*e,.003,dp));
   c=mix(c,ink,ring(p-center,.118+.328*e,.0015,dp)*e);
   c=mix(c,paper,rect(u+vec2(.615,.03),vec2(.041,.72),dp)*e);
   c=details(p,f,c,dp,e);

 }else if(act<450.){
   float t=ramp(360.,449.,f);
   float u=ramp(362.,391.,f);
   vec3 pr=scan(construct,p,vec2(.475,.51),.475,.16*t-.055);
   c=mix(paper,pr*1.15+.046,u);
   vec2 q=turn(p,.345-.97*t);
   c=mix(c,red,slab(q.y-.414+t*.44,.121,dp)*u);
   c=mix(c,ink,slab(q.y+.16+t*.07,.029,dp)*u);
   vec2 h=p-vec2(.62-.69*t,-.215+.266*t);
   c=mix(c,lapis,circle(h,.66-.31*t,dp)*u);
   vec3 a=engraving(rome,h,.09-.22*t,.399,ink,ivory);
   c=mix(c,a,circle(h,.44-.211*t,dp)*u);
   c=mix(c,ivory,ring(h,.46-.211*t,.002,dp)*u);
   c=mix(c,lapis,ring(h,.66-.31*t,.007,dp)*u);
   c=mix(c,red,smoothstep(-.021,.021,q.y+2.28*ramp(413.,433.,f)-1.14));
   c=mix(c,ink,slab(q.x+.725-.09*t,.065,dp));
   c=mix(c,ochre,slab(q.x+.598-.09*t,.008,dp));
   float amount=ramp(427.,449.,f);
   c=mix(c,ink,circle(p,1.03*amount,dp)*smoothstep(0.,.06,amount));
 }else if(act<540.){
   float t=ramp(461.,507.,f);
   float k=ramp(503.,537.,f);
   vec2 q=turn(p,-.315+.226*t-.14*k);
   vec3 tower=engraving(arch,p,.45-.37*t,.425-.13*k,vec3(.012,.015,.034),vec3(.64,.66,.71));
   c=mix(ink,tower,.89);
   c=mix(c,lapis,slab(q.x-.043,.241+.19*t,dp));
   c=mix(c,paper,circle(p-vec2(.04,0.),.23+.355*t,dp));
   c=mix(c,red,slab(q.y-.61+.26*t,.067,dp));
   c=mix(c,ochre,ring(p-vec2(.04,0.),.29+.36*t,.005,dp));
   c=mix(c,ink,slab(q.x-.49,.039,dp));
   c=mix(c,ink,k*.9);
 }else{
   float t=ramp(540.,628.,f);
   vec2 q=turn(p,.39-.7*t);
   vec3 bg=engraving(rome,p+vec2(.11*t,0.),.4-.6*t,.459,ink,paper);
   vec3 angles=scan(pop,p,vec2(.495,.478),.432,.29-.28*t)*1.18;
   c=act<563.?angles:bg;
   vec2 h=p-vec2(-.35+.55*t,-.06);
   c=mix(c,act<563.?bg:angles,slab(q.x+.47-.74*t,.245,dp));
   c=mix(c,red,circle(h,.387+.125*t,dp));
   c=mix(c,ink,ring(h,.401+.125*t,.01,dp));
   c=mix(c,ivory,ring(h,.465+.125*t,.0028,dp));
   c=details(p,f,c,dp,1.);
 }
 float sh=textureLod(scene,uv-vec2(.012,.018),4.4).a;
 c*=1.-sh*.29;
 return obj.rgb+c*(1.-obj.a);
}
void main(){
 vec2 uv=vUV, p=(uv-.5)*vec2(16./9.,1.);
 float f=c[0].x, dp=1./c[4].y;
 float act=c[7].x;float t=f/30.;
 float dist=lineDistance(p);
 float g=rand2(floor((gl_FragCoord.xy+round(f)*vec2(147.,221.))*(1630.*dp)))-.5;
 vec3 col=ink;
 vec2 anchor=vec2(0.);
 float dotR=c[4].z;vec3 knot=sky;
 float grain=.012;float slope=c[1].w;
 float sec=c[4].w;
 dotR=0.;
 if(act<84.){
   float go=ramp(.12,.87,sec);
   float snap=ramp(.93,1.43,sec);
   float whip=ramp(1.77,2.68,sec);
   float z=.192+.173*go-.082*snap-.173*whip;
   vec2 point=mix(vec2(-.08,.025),vec2(.549,.204),snap);
   point=mix(point,turn(vec2(.237,.109)/z,-.11+.153*go-.35*whip),whip);
   vec2 q=turn(p-point,.11-.153*go+.35*whip);
   vec2 st=vec2(.379,.263)+q*z*vec2(1.,1.101);
   vec3 photo=texture(print,st).rgb;
   float l=smoothstep(.173,.805,mono(photo));
   float f1=length(p-vec2(.67,-.17));
   float plate=circle(p-vec2(.637,.04),.68-.26*go+.39*whip,dp);
   vec3 stock=mix(ivory,red,plate);
   col=mix(ink,stock,l);
   vec2 axis=turn(q,-.019);
   float yy=axis.y+.091*sin(3.42*axis.x)*sin(13.7*sec)*exp(-sec*3.)+.033*sin(4.*axis.x)*sin(13.*max(0.,sec-.88))*exp(-max(0.,sec-.88)*4.);
   float pull=ramp(.023,.48,sec);
   float r=.0035+.002*go+.019*whip;
   float hit=slab(yy,r,dp)*step(axis.x,.0)*ramp(-.02,.02,axis.x+1.3*pull);
   col=mix(col,red,hit);
   col=mix(col,cobalt,circle(q,.013+.011*go+.043*gauss((sec-.45)*9.),dp));
   vec2 spindle=(vec2(.142,.164)-st)*vec2(1.,.91)/z;
   float d=length(spindle);
   float angle=atan(spindle.y,spindle.x);
   float burst=ramp(.91,1.42,sec);
   float sp=fract(angle*4.77465+sec*2.);
   col=mix(col,red,slab(d-.294*burst,.007,dp)*burst);
   col=mix(col,ink,slab(d-.336*burst,.0018,dp)*burst);
   col=mix(col,red,(1.-step(.065,sp))*smoothstep(.21,.216,d)*circle(spindle,.348*burst,dp)*burst);
   col=mix(col,cobalt,circle(spindle,.038*burst,dp));
 }else if(act<173.){
   bool palm=act<128.;
   float u=(sec-(palm?2.10:4.50));
   float position=clamp(u*18.4,0.,46.99);float frame=floor(position);
   vec2 st=vec2(mod(frame,8.),floor(frame*.125));
   vec2 move=palm?vec2(.0,-.074):vec2(.04,.025);
   vec2 local=p*vec2(.528,.848)*(palm?.91-.077*u:.823+.067*u)+.5-move;
   vec2 coord=(st+clamp(local,.003,.997))/vec2(8.,6.);
   float l=palm?texture(hands,coord).r:texture(machine,coord).r;
   vec2 st1=vec2(mod(frame+1.,8.),floor((frame+1.)*.125));
   vec2 point1=(st1+clamp(local,.003,.997))/vec2(8.,6.);
   float lum=palm?texture(hands,point1).r:texture(machine,point1).r;
   l=mix(l,lum,ramp(.08,.92,fract(position)));
   float y=mix(l,smoothstep(.04,.99,l),.29);
   col=mix(ink,palm?ivory:vec3(.975,.842,.61),y);
   if(!palm)col=mix(vec3(.012,.024,.13),col,smoothstep(.01,.36,y));
   float crop=.312+.104*ramp(2.13,4.34,sec)+.118*ramp(5.74,6.53,sec);
   col=mix(ink,col,slab(p.y,crop,dp));
 }else if(act<270.){
  float k=ramp(173.,218.,f);
  vec2 r=turn(p,-.17+.47*k);
  vec3 pr=scan(construct,p,vec2(.501,.474),.45-.079*k,-.23+.33*k);
  vec3 ar=engraving(arch,p,-.21+.56*k,.425-.109*k,ink,ivory);
  col=pr*1.18;
  col=mix(col,ar,circle(p,.074+.593*k,dp));
  col=mix(col,ink,ring(p,.119+.60*k,.0032,dp));
  col=mix(col,red,slab(r.y-.26+.35*k,.049,dp)*ramp(6.80,6.97,sec));
  col=mix(col,ink,slab(r.y-.342+.35*k,.011,dp));
  col=details(p,f,col,dp,ramp(191.,216.,f));
  if(act>=218.){
   float v=ramp(210.,278.,f);
   vec2 h=turn(p,.32-.68*v);
   col=engraving(arch,p,.36-.86*v,.343-.15*v,ink,ivory);
   for(float i=0.;i<5.;i++){
     float dep=float(i)+1.83-3.01*v;
     if(dep>.08){
      vec2 coord=turn(h,.091*float(i))*(dep*.72);
      float edge=max(abs(coord.x)*.71,abs(coord.y));
      float aw=dp*dep;
      col=mix(col,mod(i,2.)==0.?ink:lapis,slab(edge-.47,.077,aw));
      col=mix(col,mod(i,2.)==0.?red:ivory,slab(edge-.409,.017,aw));
      col=mix(col,ivory,slab(edge-.566,.004,aw));
     }
   }
   float l=ramp(222.,239.,f)*(1.-ramp(252.,270.,f));
   col=mix(col,red,slab(h.y+.095,.014,dp)*l);
   col=mix(col,ink,rect(h,vec2(.07,.022)*l,dp)*l);
   col=mix(col,ink,ramp(259.,280.,f)*.25);
   dotR=.015*ramp(8.03,8.36,sec)*(1.-ramp(8.82,9.12,sec));
  }
 }else if(act<360.){
   vec4 obj=texture(scene,uv);
   col=forms(p,f,act,obj,dp,scene,construct,arch,pop,rome);
   if(c[0].z!=c[0].w)col=mix(col,ivory,slab(dist,.00085,dp)*.82*(1.-ramp(12.85,13.40,sec)));
 }else if(act<380.){
   float u=sec-15.47;
   float flight=ramp(.76,2.62,u);
   float step1=ramp(2.44,3.39,u);
   float width=1.26+.094*u-.968*flight+1.53*step1;
   vec2 pt=turn(vec2(-p.x,p.y),.19*flight-.37*step1)+vec2(-.124*u+flight*.96-.048-.29*ramp(2.47,3.53,u),-.014);
   vec2 tile=pt/vec2(width,width*.65);
   vec2 cell=floor(tile+.5);
   vec2 local=fract(tile+.5);
   float frame=floor(10005.+u*19.99-cell.x*2.+cell.y*4.);
   frame=mod(frame,15.);
   vec2 tc=(vec2(mod(frame,5.),floor(frame*.2))+clamp(local,.005,.993))/vec2(5.,3.);
   float y=texture(horse,tc).r;
   float val=smoothstep(.139,.769,y);
   vec3 bg=ivory;
   vec3 fg=ink;
   if(cell.y!=0.||cell.x!=0.){
     float group=mod(15.+cell.x+cell.y*2.,3.);
     bg=group==0.?cobalt:(group==1.?red:ink);
     fg=group==0.?ivory:(group==1.?ink:ochre);
   }
   col=mix(fg,bg,val);
   vec2 edge=min(local,1.-local);
   col=mix(ink,col,smoothstep(.013,.018,min(edge.x,edge.y*.65)));
   vec2 tick=abs(local-.5);
   col=mix(ivory,col,1.-slab(tick.x-.47,.009,dp)*slab(tick.y-.461,.004,dp));
 }else if(act<450.){
   vec4 obj=texture(scene,uv);
   float k=ramp(18.29,21.45,sec);
   vec2 q=p-vec2(-.42+.71*k,-.45);
   vec3 dark=vec3(.062,.044,.022)+vec3(.079,.081,.092)*gauss(length(q)*1.85);
   float beam=gauss(7.*(q.x+.44*q.y))+.37*gauss(14.*(q.x+.44*q.y-.31));
   dark+=vec3(.19,.141,.079)*beam*(.5-.74*p.y);
   col=dark*(1.-obj.a)+obj.rgb;
 }else if(act<540.){
   vec4 obj=texture(scene,uv);
   float lay=ramp(21.7,23.24,sec);
   vec3 cover=mix(vec3(.032,.082,.316),vec3(.031,.113,.497)+.079*gauss(length(p-vec2(.25,-.4))*1.84),lay);
   float sh=textureLod(scene,uv-vec2(.046,.02),5.).a;
   col=cover*(1.-sh*.5)*(1.-obj.a)+obj.rgb;
 }else{
   // Woven strips fly over the same card that remains after their departure.
   float realTime=sec;
   sec+=2.25*ramp(32.78,34.42,sec);
   float titleIn=ramp(30.76,32.5,sec),read=ramp(31.35,35.60,realTime);
   float pinch=ramp(37.18,38.16,sec);
   float sail=ramp(38.12,38.99,sec);
   float settle=ramp(38.84,39.46,sec);
   vec2 uvTitle=p;
   float open=ramp(30.9,32.37,sec-.29*abs(p.x));
   float lift=ramp(37.03,38.19,sec+.38*abs(p.x));
   float distY=abs(p.y);
   float y=distY+lift*.092+(1.-open)*.016;
   vec2 page=vec2(p.x*(1.-.036*lift),sign(p.y)*y);
   float spanT=1.426+.038*read;
   vec2 typeset=place(page,vec2(0.),spanT,title);
   float typeval=texture(title,typeset).r;
   vec3 midnight=vec3(.016,.018,.023);
   float window=gauss(p.y*3.25)*gauss(p.x*1.62);
   col=ink*.84+(midnight-ink*.84)*window;
   vec3 top=ivory;
   vec3 base=vec3(.901,.879,.811);
   vec3 tint=mix(top,base,step(0.,p.y));
   typeval=1.-pow(saturate(1.-typeval),1.38);
   float sheen=gauss((abs(p.x)-.89*titleIn+.033)*12.)*.14;
   col=mix(col,tint+sheen,typeval*open*ramp(.0,.005,distY)*(1.-ramp(.82,1.,lift)));
   // The two rows meet at a horizontal thread. It folds into the native mark.
   float expand=ramp(37.03,37.50,sec);
   float gather=ramp(37.67,38.48,sec);
   float h=.66*expand*(1.-gather);
   float weft=slab(p.y,.00122,dp*.69)*slab(p.x,h,dp*1.2)*expand*(1.-gather);
   col=mix(col,mix(ivory,sky,.13+.79*gauss((abs(p.x)-h)*73.)),weft);
   vec2 ctr=vec2(-.244*settle,0.);
   float span=mix(.334,.168,settle);
   vec2 rel=p-ctr;
   vec2 folded=turn(rel,-.31*(1.-sail));
   folded.y/=max(.002,sail);
   folded.x/=1.+1.36*(1.-sail);
   vec2 ma=place(folded,vec2(0.),span,mark);
   vec4 emblem=texture(mark,ma);
   float wings=emblem.a*(1.-step(.2,emblem.b-emblem.r))*ramp(.002,.084,sail);
   col=mix(col,ivory,wings);
   float word=texture(brand,place(p,vec2(.080,.004),.523,brand)).r;
   col=mix(col,ivory,word*ramp(0.,.056,.69*ramp(39.35,39.93,sec)-p.x-.19));
   float launch=ramp(38.00,38.93,sec);
   anchor=ctr+mix(vec2(0.),vec2(.1964,.355)*span,launch)+vec2(.074,-.007)*sin(launch*3.14159265);
   dotR=.060*span*ramp(37.87,38.46,sec);
   grain=.009;
   if(act<630.){
      vec4 obj=texture(scene,uv);
      float shade=textureLod(scene,uv+vec2(.022,-.015),5.).a;
      col=col*(1.-shade*.55)*(1.-obj.a)+obj.rgb;
   }
 }
 col*=1.-.12*dot(p,p);
 if(dotR>.0001){
  vec2 dx=p-anchor;
  float fill=circle(dx,dotR,dp*.71);
  vec3 bead=knot;
  if(act<84.)bead+=.038*(gauss(length(dx/dotR+vec2(.31,.31))*3.6)-.68*dx.y/dotR);
  col=mix(col,bead,fill);
 }
 col+=grain*g;
 col*=1.-ramp(39.73,40.245,c[4].w);
 resultColor=vec4(saturate(col),c[9].w);
}`;

export const finish = `${header}
in vec2 vUV;
out vec4 resultColor;
uniform sampler2D current,arriving;
uniform vec4 poses[2]; // x, y, scale, angle
uniform vec2 alphas;
uniform float inkAmount;
uniform int transition;
vec2 transformUV(vec2 uv, vec4 pose) {
 vec2 metric=vec2(16./9.,1.);
 return turn((uv-.5-pose.xy)*metric,-pose.w)/pose.z/metric+.5;
}
float rand2(vec2 p){
 vec3 h=fract(p.xyx*vec3(.1031,.103,.0973));h+=dot(h,h.yzx+33.33);return fract((h.x+h.y)*h.z);
}
float ramp(float a,float b,float f){return smoothstep(a,b,f);}
float gauss(float a){return exp2(-a*a);}
float mono(vec3 x){return dot(x,vec3(.293,.567,.14));}
const vec3 red=vec3(.869,.171,.075);
const vec3 ochre=vec3(.988,.682,.192);
const vec3 lapis=vec3(.052,.147,.583);
float slab(float x,float r,float aa){return 1.-smoothstep(r-aa,r+aa,abs(x));}
float noisePaper(vec2 pix){
 vec2 z=fract(pix);
 z=z*z*(3.-2.*z);
 vec2 a=floor(pix);
 return mix(mix(rand2(a),rand2(a+vec2(1.,0.)),z.x),mix(rand2(a+vec2(0.,1.)),rand2(a+1.),z.x),z.y);
}
float engraveWeight(float l,float tone){return smoothstep(tone-.052,tone+.052,l);}
vec3 litho(vec3 color,vec2 p,float tooth,float grain,float scale,float edge,float f){
 vec3 black=vec3(.04,.048,.080);
 vec3 stock=vec3(.983,.944,.841);
 vec3 ocean=vec3(.045,.177,.657);
 vec3 cadmium=vec3(.887,.184,.077);
 vec3 och=vec3(.954,.641,.226);
 float lum=mono(color);
 float chroma=max(color.r,max(color.g,color.b))-min(color.r,min(color.g,color.b));
 float az=smoothstep(.023,.21,color.b-color.r);
 float carmine=smoothstep(.09,.45,color.r-color.g);
 float amber=smoothstep(.072,.43,color.g-color.b)*smoothstep(.14,.51,color.r-color.b);
 float y=lum+.064*tooth+.017*grain;
 float x1=dot(p,vec2(.447,1.))+tooth*.00051+sin(p.x*26.+p.y*8.)*.00052;
 float x2=dot(p,vec2(-.67,1.))+tooth*.00046;
 float a=sin(x1*812.3);
 float b=sin(x2*1194.);
 float s1=.75+.25*sat(scale-.48);
 float mid=smoothstep(.05,.38,y)*(1.-smoothstep(.68,.96,y));
 float tooth1=smoothstep(-.26,.32,a+clamp((y-.36)*2.7,-.82,1.4))-.5;
 float tooth2=smoothstep(-.38,.22,b+clamp((y-.24)*4.,-.55,1.42))-.5;
 float v=y+s1*mid*(.084*tooth1+.054*tooth2)-.032*mid;
 float band=.025+.112*engraveWeight(v,.12)+.136*engraveWeight(v,.237)+.155*engraveWeight(v,.363)+.116*engraveWeight(v,.483)+.174*engraveWeight(v,.623)+.146*engraveWeight(v,.749)+.122*engraveWeight(v,.88);
 vec3 tone=mix(black,stock,saturate(.73*band+.27*v));
 vec3 darkblue=mix(black,ocean,.24+.68*smoothstep(.06,.28,v));
 tone=mix(tone,darkblue,.21*mid*(1.-carmine));
 vec3 blueInk=mix(black,ocean,smoothstep(.035,.248,v+.045*tooth1));
 blueInk=mix(blueInk,stock,smoothstep(.302,.73,v+.056*tooth2)*.85);
 vec3 redInk=mix(black,cadmium,smoothstep(.036,.337,v+.043*tooth1));redInk=mix(redInk,stock,.58*smoothstep(.46,.8,v));
 vec3 goldInk=mix(black,och,smoothstep(.095,.571,v+.067*tooth1));
 goldInk=mix(goldInk,stock,smoothstep(.72,.969,v));
 tone=mix(tone,blueInk,az);
 tone=mix(tone,redInk,carmine);
 tone=mix(tone,goldInk,amber);
 tone+=.052*grain+.063*tooth;
 vec3 ret=mix(color,tone,.76-.16*sat(chroma));
 ret=mix(ret,black,.22*sat(edge*3.7));
 return ret;
}
void main(){
 vec2 size=c[4].xy;
 vec2 uv=vUV;
 vec2 p=(uv-.5)*vec2(1.77777778,1.);
 float f=c[0].x;float at=float(c[7].y);float t=c[7].z;
 vec2 a=uv,b=uv,va=vec2(0.),vb=vec2(0.);float sweep=0.;
 vec3 rgb;
 float amount=0.;
 float clock=c[7].w;
 vec2 frame=p*1270.;
 float fine=rand2(floor(frame))-.5;
 float grain=rand2(floor(frame*.59))-.5;
 float tooth=.54*(noisePaper(frame*.158)-.5)+.32*(noisePaper(frame*.39)-.5)+.14*(noisePaper(frame*.045)-.5);
 float rise=1.-.57*ramp(548.,562.,clock)+.54*ramp(638.,650.,clock);
 float paper=rise*(1.-ramp(920.,974.,clock));
 if(t>=0.){
   float eased=t*t*(3.-2.*t);
   float open=sin(t*3.14159265);
   float radius=length(p);
   float line=p.y+.215*p.x;
   float key=.50;

   float width=.014;
   float pan=0.;
   sweep=.46*6.*t*(1.-t)+.54*30.*t*t*(1.-t)*(1.-t);
   float move=t*t*t*(10.+t*(-15.+6.*t));
   float s=.46*eased+.54*move;
   vec2 dims=vec2(.5625,1.);
   if(at==84.){
     float axis=p.y+.169*p.x+.011*sin(p.x*14.)+.009*tooth;
     float dy=.727*s;
     // The engraved sheet separates along the thread. Each edge keeps its ink.
     a.y-=sign(axis)*dy;
     amount=1.-smoothstep(-.003,.003,abs(axis)-dy+.003*(1.-s));
     b.y+=.012*(1.-s);
   }else if(at==128.){
     a.x+=s;b.x-=1.-s;
     va=vb=vec2(sweep/36.72,0.);
     amount=smoothstep(.998,1.002,a.x);
   }else if(at==173.){
     a.y+=s;b.y-=1.-s;
     va=vb=vec2(0.,sweep/46.8);
     amount=smoothstep(.997,1.003,a.y);
   }else if(at==218.){
     // Track in through the engraving; red and ivory rails run past the lens.
     a=(uv-.5)/(1.+1.17*s)+.5;
     vec2 sq=turn(p,.283);
     float aperture=max(abs(sq.x)*.74,abs(sq.y));
     amount=1.-smoothstep(-.004,.004,aperture+.004-.94*s);
     b=(uv-.5)*(.89+.11*s)+.5;
   }else if(at==270.){
     // Follow the last frame through the gate, keeping the rails in perspective.
     vec2 sq=turn(p,-.28);
     float aperture=max(abs(sq.x)*.71,abs(sq.y));
     a=(uv-.5)/(1.+2.12*s)+.5;
     b=(uv-.5)*(.91+.09*s)+.5;
     amount=1.-smoothstep(-.003,.003,aperture+.003-.945*s);
   }else if(at==315.||at==326.){
     key=.5+(at==315.?1.:-1.)*.63*line;
     width=.066;
     amount=smoothstep(key-width,key+width,(.58*t+.42*eased)*(1.+2.*width)-width);
   }else if(at==360.){
     // A strip of contact prints advances by one frame and carries the bust below.
     float travel=s+.068*sin(3.14159*s)*p.x;
     a.y-=travel;
     va=vb=vec2(0.,-sweep/57.);
     b.y+=1.-travel;
     amount=1.-smoothstep(-.0015,.0015,a.y);
   }else if(at==380.){
     // Continue the gallop to the left; the last column clears the image.
     float travel=s+.098*sin(3.14159*s)*p.y;
     a.x+=travel;
     va=vec2(sweep/51.24,0.);
     b.x-=.086*(1.-s)*uv.x;
     amount=smoothstep(.996,1.,a.x);
   }else if(at==450.){
     // Camera overtakes the horse; the _flat pattern unrolls behind it.
     float travel=s-.104*sin(3.14159*s)*p.y;
     a.x+=travel;
     b.x-=1.-travel;
     va=vb=vec2(sweep/57.84,0.);
     amount=smoothstep(.998,1.002,a.x);
   }else if(at==540.){
     float travel=s+sin(3.14159*s)*(.113*p.x+.022*sin(9.*p.x));
     a.y+=travel;
     va=vec2(0.,sweep/59.4);
     b.y-=(1.-travel)*.27*uv.y;
     amount=smoothstep(.992,1.,a.y);
   }
 }
 if(transition!=0 && t>=0.){
   a=uv;b=uv;va=vb=vec2(0.);
   float eased=smoothstep(0.,1.,t);
   amount=eased;
   if(transition==2)amount=1.-smoothstep(t-.005,t+.005,uv.x);
   if(transition==3){a.x+=eased;b.x-=1.-eased;amount=step(1.,a.x);}
   if(transition==4)amount=1.-smoothstep(t*1.05-.01,t*1.05+.01,length(p));
 }
 a=transformUV(a,poses[0]);b=transformUV(b,poses[1]);
 // Keep the original overscan for transitions. Trim newly exposed borders
 // when a user translates, rotates or shrinks a plate.
 vec2 coverage=alphas;
 if(poses[0]!=vec4(0.,0.,1.,0.) && any(greaterThan(abs(a-.5),vec2(.5))))coverage.x=0.;
 if(poses[1]!=vec4(0.,0.,1.,0.) && any(greaterThan(abs(b-.5),vec2(.5))))coverage.y=0.;
 paper*=inkAmount;
 vec3 c0=(textureLod(current,a,0.).rgb*coverage.x);
 vec3 c1=(textureLod(arriving,b,0.).rgb*coverage.y);
 vec3 original=mix(c0,c1,amount);
 rgb=original;
 if(dot(va,va)>.00000012){
    vec3 exposure=vec3(0.);
    for(float j=-6.;j<=6.;j++){
      float u=float(j)*.031;
      exposure+=mix((textureLod(current,a+u*va,0.).rgb*coverage.x),(textureLod(arriving,b+u*vb,0.).rgb*coverage.y),amount);
    }
    rgb=mix(original,exposure/13.,.84);
 }

 float sec=clock/30.;
 if(sec>2.24 && sec<6.97){
   float attach=ramp(4.12,5.07,sec);
   float tighten=ramp(5.30,6.75,sec);
   float yarn=mix(p.y+.14*p.x+.038*sin(2.8*p.x+3.*sec)+.13-.106*(sec-2.1),p.y-.165*p.x-.284+.273*(sec-4.5),attach);
   float k=ramp(173.,218.,f);
   yarn=mix(yarn,turn(p,-.17+.47*k).y-.26+.35*k,tighten);
   float wt=mix(.0027,.049,tighten);
   float tip=fract(sec*.669+.392);
   float shuttle=slab(yarn,.022,.001)*slab(p.x+1.018-2.036*tip,.068,.001);
   float xx=max(shuttle,slab(yarn,wt,.95/size.y));
   float retrace=ramp(2.26,2.68,sec-.16*p.x)*(1.-ramp(6.80,6.97,sec));
   rgb=mix(rgb,red,xx*retrace);
 }
 if(t>=0. && (at==360.||at==380.||at==450.)){
   float edge=at==360.?a.y:a.x-1.;
   float thin=(at==450.?.004:.009)*sin(t*3.14159);
   rgb=mix(rgb,at==450.?ochre:ink,slab(edge,thin,1./size.y));
 }
 if(paper>.001){
   vec2 delta=vec2(.00061,.00043);
   vec3 shifted=mix((textureLod(current,a+delta,0.).rgb*coverage.x),(textureLod(arriving,b+delta,0.).rgb*coverage.y),amount);
   shifted+=rgb-original;   float dif=mono(rgb)-mono(shifted);
   vec3 lin=litho(rgb,p,tooth,.6*grain+.57*fine,size.y/1080.,abs(dif),clock);
   lin.r+=.18*(shifted.r-rgb.r);
   lin.b+=.071*dif;
   float keep=smoothstep(.32,.6,rgb.b-rgb.r)*smoothstep(.35,.48,rgb.g);
   rgb=mix(rgb,lin,paper*(1.-keep*.96));
 }
 resultColor=vec4(saturate(rgb),1.);
}`;
