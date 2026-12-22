// GLSL for the water. Everything is raw WebGL2, no library.
// World units: the camera sits 1 unit above the plane y = 0 and looks along +z.

export const quadVS = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

// Height codec. Float targets store (height, previous) directly. The 8 bit
// fallback packs each into two channels, so the ripples work without float targets.
const codec = (packed) => packed
  ? `vec2 rd(sampler2D s,ivec2 p){vec4 c=texelFetch(s,p,0)*255.;return (vec2(c.x*256.+c.y,c.z*256.+c.w)/65535.-.5)*2.;}
     vec4 wr(vec2 v){vec2 q=floor(clamp(v*.5+.5,0.,1.)*65535.+.5);return vec4(floor(q.x/256.),mod(q.x,256.),floor(q.y/256.),mod(q.y,256.))/255.;}
     vec4 wg(vec3 g){return vec4(clamp(g*vec3(.5,.5,.25)+.5,0.,1.),1.);}`
  : `vec2 rd(sampler2D s,ivec2 p){return texelFetch(s,p,0).xy;}
     vec4 wr(vec2 v){return vec4(v,0.,1.);}
     vec4 wg(vec3 g){return vec4(g,1.);}`;

const unpackG = (packed) => packed
  ? `vec3 ug(vec4 c){vec3 g=(c.xyz-.5)/vec3(.5,.5,.25);return g*step(vec3(.006,.006,.012),abs(g));}`
  : `vec3 ug(vec4 c){return c.xyz;}`;

// Wave equation on a 9 point Laplacian, with a little viscosity and an absorbing rim.
export const simFS = (packed, wrap = false) => `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D uS;uniform ivec2 uN;uniform vec4 uDrop[16];uniform int uCount;
out vec4 o;${codec(packed)}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy),m=uN-1;
  #define R(X,Y) rd(uS,${wrap ? 'ivec2(clamp(p.x+(X),0,m.x),(p.y+(Y)+uN.y)%uN.y)' : 'clamp(p+ivec2(X,Y),ivec2(0),m)'})
  vec2 c=R(0,0),e=R(1,0),w=R(-1,0),n=R(0,1),s=R(0,-1);
  vec2 d=R(1,1)+R(-1,1)+R(1,-1)+R(-1,-1);
  vec2 lap=(4.*(e+w+n+s)+d-20.*c)/6.;
  float h=2.*c.x-c.y+.40*lap.x+.018*(lap.x-lap.y);
  vec2 q=(vec2(p)+.5)/vec2(uN);
  vec2 b=smoothstep(vec2(0.),vec2(.07,.05),q)*smoothstep(vec2(0.),vec2(.07,.05),1.-q);
  h*=mix(.95,${wrap ? '.9965' : '.9978'},b.x${wrap ? '' : '*b.y'});
  for(int i=0;i<uCount;i++){
    vec4 k=uDrop[i];vec2 r=(vec2(p)+.5-k.xy)/k.z;${wrap ? 'float hy=float(uN.y)/k.z;r.y-=hy*floor(r.y/hy+.5);' : ''}float l=dot(r,r);
    if(l<9.)h+=k.w*(1.-l)*exp(-l);
  }
  o=wr(vec2(h,c.x));
}`;

// Slopes and curvature in one texture, so the shading pass needs a single filtered read.
export const gradFS = (packed, wrap = false) => `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D uS;uniform ivec2 uN;out vec4 o;${codec(packed)}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy),m=uN-1;
  #define H(X,Y) rd(uS,${wrap ? 'ivec2(clamp(p.x+(X),0,m.x),(p.y+(Y)+uN.y)%uN.y)' : 'clamp(p+ivec2(X,Y),ivec2(0),m)'}).x
  float a=H(-1,1),b=H(0,1),c=H(1,1),d=H(-1,0),e=H(0,0),f=H(1,0),g=H(-1,-1),h=H(0,-1),i=H(1,-1);
  vec2 s=vec2((c+2.*f+i)-(a+2.*d+g),(a+2.*b+c)-(g+2.*h+i))*.125;
  float l=(a+c+g+i+2.*(b+d+f+h)-12.*e)*.25;
  o=wg(vec3(s*14.,l*14.));
}`;

const common = (packed) => `#version 300 es
precision highp float;precision highp sampler2D;
uniform vec2 uRes;uniform vec4 uCam; // tan(fov/2), aspect, sin pitch, cos pitch
uniform vec3 uDom;                  // half width, near z, far z
uniform float uTime,uAmp;uniform sampler2D uG;uniform vec3 uPage;
uniform vec4 uStone[14];uniform int uStones;
out vec4 o;${unpackG(packed)}
vec3 ray(vec2 n){return vec3(n.x*uCam.y*uCam.x,-uCam.z+n.y*uCam.x*uCam.w,uCam.w+n.y*uCam.x*uCam.z);}
vec2 proj(vec3 p){p.y-=1.;float d=-uCam.z*p.y+uCam.w*p.z;return vec2(p.x/(uCam.y*uCam.x),(uCam.w*p.y+uCam.z*p.z)/uCam.x)/d;}
vec3 ripple(vec2 p){vec2 u=vec2(p.x/uDom.x*.5+.5,(p.y-uDom.y)/(uDom.z-uDom.y));
  if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)return vec3(0.);return ug(texture(uG,u));}
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
uniform highp sampler3D uNoise;
float vn(vec2 p){vec2 i=floor(p),f=p-i;return textureLod(uNoise,vec3((i+f*f*(3.-2.*f)+.5)/32.,.234375),0.).r;}
// thin bright web of focused light
uniform int uWeb; // always 2; a uniform bound keeps the compiler from unrolling
float web(vec2 p,float t){float m=1.;
  for(int i=0;i<uWeb;i++){bool z=i==0;vec4 k=z?vec4(.7,.7,.21,-.17):vec4(.9,.8,-.19,.23);
    vec2 q=p*(z?1.:1.31)+vec2(vn(p*k.x+t*k.z+(z?0.:4.)),vn(p*k.y+t*k.w+(z?9.:2.)))*(z?1.5:-1.4);
    m*=1.-abs(2.*vn(q*(z?1.6:1.7)+t*(z?.33:-.29))-1.);}
  return pow(m,3.2);}
`;

export const surfaceFS = (packed) => common(packed) + `
uniform sampler2D uName;uniform vec4 uRect; // name texture placement in ndc: x0,y0,x1,y1
uniform float uHasName,uTop,uLit;uniform vec3 uSun; // uLit: how far the name has sunk under the surface
uniform ivec2 uLoop; // bounds the compiler does not unroll
const vec3 FOAM=vec3(.925,.957,.941);
vec3 sky(vec3 d,float soft){
  float el=d.y,az=d.x/max(d.z,.05);
  vec3 c=mix(vec3(.47,.585,.57),vec3(.262,.408,.44),smoothstep(-.01,.1,el));
  c=mix(c,vec3(.17,.30,.335),smoothstep(.08,.62,el));
  float g=exp(-pow((az-uSun.x/uSun.z)*1.5,2.))*exp(-max(el,0.)*13.);
  c+=vec3(.36,.215,.095)*g;
  float h2=.030+.016*sin(az*3.1+1.2)+.009*sin(az*7.7)+.004*sin(az*17.+2.);
  float h1=.012+.012*sin(az*2.3+4.)+.005*sin(az*9.1+1.)+.002*sin(az*23.);
  c=mix(mix(vec3(.315,.455,.475),vec3(.50,.54,.49),g*.7),c,smoothstep(h2-soft,h2+soft,el));
  c=mix(mix(vec3(.225,.36,.385),vec3(.36,.42,.40),g*.6),c,smoothstep(h1-soft,h1+soft,el));
  return c;
}
vec2 swell(vec2 p,float foot,out vec2 slow){
  vec2 g=vec2(0.);slow=vec2(0.);float a=.043,f=2.1,ang=.55,t=uTime;
  for(int i=0;i<uLoop.x;i++){
    vec2 d=vec2(sin(ang),cos(ang));float ph=dot(d,p)*f+t*(.62+.42*sqrt(f));
    float w=exp(sin(ph)-1.),dx=w*cos(ph);
    float keep=1.-smoothstep(.12,.55,foot*f*.32);
    g+=d*dx*a*keep;p+=d*dx*.05/f*2.;
    slow=i==1?g*uAmp:slow;
    a*=.90;f*=1.56;ang+=2.17;
  }
  return g*uAmp;
}
float nm(vec2 n,float lod){vec2 u=(n-uRect.xy)/(uRect.zw-uRect.xy);return textureLod(uName,vec2(u.x,1.-u.y),lod).r;} // the raster has an empty margin
void main(){
  vec2 n=gl_FragCoord.xy/uRes*2.-1.;vec3 r=ray(n),d=normalize(r);vec3 col;
  float hy=uCam.z/uCam.w/uCam.x; // horizon in ndc
  // first the surface, then one look at the sky (straight or mirrored), then the water around it
  bool wet=r.y<-.002;vec3 P=vec3(0.),rp=vec3(0.),R=d;vec2 g=vec2(0.),slow=vec2(0.);float F=0.;
  if(wet){
    float s=-1./r.y;P=vec3(r.x*s,0.,r.z*s);
    float foot=s*s*uCam.x*2./uRes.y;
    rp=ripple(P.xz);
    float patchy=.55+.75*vn(P.xz*.55+vec2(uTime*.03,3.));
    g=swell(P.xz,foot,slow)*patchy+rp.xy;
    vec3 N=normalize(vec3(-g.x,1.,-g.y));
    float cv=clamp(dot(N,-d),0.,1.);
    F=.02+.98*pow(1.-cv,5.);
    R=reflect(d,N);R.y=abs(R.y);
  }
  vec3 refl=sky(R,wet?.02+.05*smoothstep(8.,1.,P.z):.0016);col=refl;
  if(wet){
    // the sun, mirrored by every small facet
    float sd=max(dot(R,uSun),0.);
    float tw=vn(P.xz*vec2(9.,15.)+g*30.+uTime*.5);
    float gl=(pow(sd,1400.)*1.5*smoothstep(.30,.75,tw)+pow(sd,160.)*.20*smoothstep(.1,.9,tw)+pow(sd,22.)*.075)*uAmp;
    vec3 sun=vec3(1.,.80,.60)*gl;
    // looking down into the water
    float dep=.34;
    vec2 gr=slow*.62*uLit+rp.xy/(1.+1.5*length(rp.xy));
    vec2 off=(proj(P+vec3(-gr.x,0.,-gr.y)*dep)-proj(P));
    vec2 Q=P.xz-g*dep*1.6;
    float c=web(Q*2.6,uTime*.9)*exp(-P.z*.30);
    float ring=clamp(-rp.z*1.35,-.5,1.1);
    vec3 body=mix(vec3(.142,.268,.300),vec3(.218,.362,.392),smoothstep(1.,4.6,P.z));
    body*=1.+(c*.62+ring*.55)*uAmp;
    body+=vec3(.05,.085,.08)*smoothstep(.0,.16,length(g))*uAmp;
    vec2 so=n+off*1.6+vec2(-.012,-.036)*uAmp,sk=vec2(.010/uCam.y*1.6,.016);
    float sh=0.;for(int i=0;i<uLoop.y;i++){float k=float(i)*2.4;sh+=nm(so+sk*vec2(cos(k),sin(k))*sqrt(float(i))*.68,3.);}
    sh*=uHasName/float(uLoop.y);
    body*=1.-.34*sh*uLit;
    for(int i=0;i<uStones;i++){vec4 k=uStone[i];float q=length((P.xz-k.xz)*vec2(1.,1.1))/k.w;
      body*=1.-.62*(1.-smoothstep(.35,1.25+k.y*7.,q))*exp(-max(k.y,0.)*3.2);}
    vec3 a=vec3(nm(n+off*.94,0.),nm(n+off,0.),nm(n+off*1.07,0.))*uHasName;
    // letters read as pale slabs lying just under the surface
    float bev=(a.g-nm(n+off+vec2(-.006,.013),2.2))*uLit;
    vec3 slab=FOAM*(1.-.03*uLit+(c*.22+ring*.20)*uLit)+bev*vec3(.10,.09,.07);
    slab*=mix(vec3(1.),vec3(.90,.965,.97),uLit*smoothstep(-.1,-.8,n.y)*.8);
    vec3 under=mix(body,slab,a);
    float keep=mix(1.,.16*uLit,a.g);
    col=mix(under,refl,min(F,.62)*mix(1.,.17*uLit,a.g));
    col+=sun*keep;
    col=mix(col,vec3(.47,.565,.545)+vec3(.20,.12,.05)*exp(-pow((r.x/r.z-uSun.x/uSun.z)*1.5,2.)),smoothstep(9.,70.,P.z)*.62*(1.-mix(1.,.85,uLit)*a.g));
  }
  col*=mix(1.,.83,smoothstep(1.-uTop*1.75,1.-uTop,n.y)); // dusk overhead keeps the navigation readable
  col*=1.-.09*step(uCam.y,.8)*(1.-smoothstep(.14,.27,n.y)); // and the role line on a phone
  col=mix(uPage,col,smoothstep(-1.,-.70,n.y));
  col+=(h21(gl_FragCoord.xy+fract(uTime))-.5)/200.;
  o=vec4(col,1.);
}`;

// ---------- rock
// One stone, ray marched in its own quad. Irregular body, sheared faces, pits and mineral grain.
export const stoneVS = `#version 300 es
uniform vec4 uBox;out vec2 v; // centre and half size in ndc
void main(){v=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;gl_Position=vec4(uBox.xy+v*uBox.zw,0.,1.);}`;

export const stoneFS = `#version 300 es
precision highp float;in vec2 v;out vec4 o;
uniform mat3 uRot;     // view space to stone space
uniform vec4 uLook;    // submerged 0..1, opacity, seed, underwater light 0/1
uniform vec4 uMat;     // damp 0..1, angular 0..1, buried height, 1 = write light mask only
uniform vec3 uKey,uUp;
uniform highp sampler3D uNoise;uniform vec4 uCut[7];uniform ivec4 uLoop; // march, planes, shadow, normal
float n3(vec3 x){vec3 i=floor(x),f=x-i;return textureLod(uNoise,(i+f*f*(3.-2.*f)+.5)/32.,0.).r;}
// Low frequencies are analytic, so the silhouette stays smooth.
float lump(vec3 p){vec3 a=p+1.3*sin(p.yzx*1.3+vec3(0.,1.7,3.1));return (sin(a.x*2.1)+sin(a.y*2.4+1.)+sin(a.z*2.2+2.))*.1667;}
const mat3 M=mat3(.00,.80,.60,-.80,.36,-.48,-.60,-.48,.64);
float smax(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return max(a,b)+h*h*k*.25;}
float sd(vec3 p){
  vec3 ax=mix(vec3(1.,.48,.80),vec3(1.,.74,.84),uMat.y),w=p/ax;float k=length(w)-1.,b=mix(.42,.10,uMat.y);
  for(int i=0;i<uLoop.y;i++)k=smax(k,dot(w,uCut[i].xyz)-uCut[i].w,b); // worn fracture planes
  vec3 q=p+uLook.z*1.7;
  return k*.60+lump(q*1.15)*.15+lump(M*q*2.7)*mix(.040,.075,uMat.y)+lump(q.zxy*6.1)*mix(.012,.030,uMat.y);}
float px; // size of a pixel in stone units, to drop grain that cannot be resolved
float keep(float f){return 1.-smoothstep(.22,.62,px*f);}
float relief(vec3 q){
  float h=(n3(M*q*15.)-.5)*.62*keep(15.)+(n3(q*33.)-.5)*.40*keep(33.)+(n3(M*q*71.)-.5)*.22*keep(71.);
  h-=smoothstep(.60,.84,n3(q*11.+7.))*1.05*keep(11.);       // pits
  h-=smoothstep(.66,.86,n3(M*q*27.+3.))*.55*keep(27.);
  return h;}
void main(){
  px=fwidth(v.x)*1.3;
  vec2 q=v*1.3;vec3 ro=uRot*vec3(q,-1.7),rd=uRot*vec3(0.,0.,1.);
  float t=0.,m=9.,tm=0.;for(int i=0;i<uLoop.x;i++){float d=sd(ro+rd*t);if(d<m){m=d;tm=t;}if(d<.0025||t>3.3)break;t+=d*.80;}
  float cover=1.-smoothstep(.0025,.0025+px*.75,m);
  vec3 p=ro+rd*tm;
  float hgt=dot(p,uUp)-uMat.z+(n3(p*9.)-.5)*.07;
  if(uMat.z>-5.)cover*=smoothstep(-.012,.02,hgt);
  if(cover<=.003)discard;
  vec3 N=vec3(0.);for(int i=0;i<uLoop.w;i++){vec3 k=vec3(((i+3)>>1)&1,(i>>1)&1,i&1)*2.-1.;N+=k*sd(p+k*.006);}
  N=normalize(N);vec3 G=N;
  vec3 s=p+uLook.z*2.3,dg=vec3(0.);float r0=0.,b=.011;
  for(int i=0;i<uLoop.w;i++){vec3 k=vec3(i==1,i==2,i==3);float r=relief(s+k*b);r0=i==0?r:r0;dg+=k*(r-r0);}
  N=normalize(N-(dg-N*dot(dg,N))*mix(.42,.60,uMat.y));
  // minerals: a drab groundmass, dark and pale grains, faint iron staining
  float big=n3(s*1.9)*.6+n3(M*s*4.7)*.4,mid=n3(s*12.);
  vec3 c=mix(vec3(.235,.250,.245),vec3(.395,.400,.375),smoothstep(.25,.75,big));
  c=mix(c,c*vec3(1.13,1.01,.84),smoothstep(.55,.82,n3(M*s*2.6+11.))*.42);
  c*=.86+.28*mid;
  vec3 sw=s+.010*vec3(n3(s*47.),n3(s*47.+9.),n3(s*47.+17.));
  float g1=n3(M*sw*52.)*.62+n3(M*M*sw*97.+3.)*.38,g2=n3(M*M*sw*69.+5.)*.6+n3(M*sw*131.+8.)*.4,k1=keep(52.),k2=keep(69.);
  c*=1.-.40*smoothstep(.56,.78,g1)*k1;
  c+=vec3(.150,.147,.134)*smoothstep(.58,.80,g2)*k2;
  c*=.90+.20*n3(s*140.)*keep(140.)+.05;
  // one hairline of quartz, interrupted
  float ln=abs(dot(p,normalize(vec3(.62,.35,.71)))+.10+(n3(s*2.1)-.5)*.34+(n3(s*8.)-.5)*.05);
  c=mix(c,vec3(.56,.555,.51),(1.-smoothstep(.006,.015+px*.5,ln))*smoothstep(.42,.60,n3(s*3.3+9.))*.62);
  c*=mix(1.,.80,uMat.x);
  vec3 K=normalize(uRot*uKey),V=-rd;
  float nl=max(dot(N,K),0.),gl=dot(G,K);
  // cavities and the turned-away side get less sky
  float ao=clamp(.62+r0*.62,.22,1.)*(.60+.40*smoothstep(-.14,.16,sd(p+G*.22)-.06));
  float sh=1.;float st=.05;for(int i=0;i<uLoop.z;i++){float d=sd(p+G*.02+K*st);sh=min(sh,.5+7.*d/st);st+=clamp(d,.03,.16);if(sh<.02||st>1.3)break;}
  sh=smoothstep(0.,1.,clamp(sh,0.,1.))*smoothstep(-.05,.22,gl);
  float rough=mix(nl,sqrt(nl)*.72,.45);                    // dry stone scatters flatly
  float sky=.5+.5*dot(N,uUp);
  vec3 key=mix(vec3(1.95,1.70,1.40),vec3(1.62,1.86,1.77),uLook.w),am=mix(mix(vec3(.24,.32,.34),vec3(.52,.65,.67),sky),mix(vec3(.24,.345,.365),vec3(.52,.69,.71),sky),uLook.w);
  vec3 col=c*(key*rough*sh+am*ao*1.12);
  col+=c*vec3(.20,.17,.13)*max(dot(G,-uUp),0.)*.3;
  float damp=pow(max(dot(N,normalize(K+V)),0.),18.)*sh*uMat.x*.16;
  col+=damp*mix(vec3(1.,.9,.78),vec3(.8,1.,.97),uLook.w);
  if(uMat.z>-5.)col*=mix(.42,1.,smoothstep(-.02,.30,hgt));   // silt and shade where it is bedded
  col=mix(col,vec3(.13,.25,.28)*(.55+.6*sky)+col*.34,uLook.x);
  if(uMat.w>.5){if(cover<.5)discard;o=vec4(0.,0.,0.,.62*smoothstep(-.1,.9,dot(N,uUp))*ao);return;}
  float al=cover*uLook.y;o=vec4(col*al,al);
}`;

// ---------- the bed, drawn once and kept. Alpha stores how much moving light each point takes.
export const bedBakeFS = (packed) => common(packed) + `
uniform int uTaps,uNine;
float tn(vec2 p){vec2 i=floor(p),f=p-i;return textureLod(uNoise,(vec3(i+f*f*(3.-2.*f),7.)+.5)/32.,0.).r;}
float fbm(vec2 p){return tn(p)*.5+tn(p*2.03+7.)*.27+tn(p*4.1+3.)*.15+tn(p*8.3+1.)*.08;}
// distance ratio to one pebble: below 1 is inside. Outline bent by a few harmonics.
float pebble(vec2 c,float k,float R,out vec2 dir){
  float a=k*6.283,sq=1.12+.62*fract(k*13.7);mat2 r=mat2(cos(a),-sin(a),sin(a),cos(a));vec2 l=r*c;l.y*=sq;
  float an=atan(l.y,l.x),rr=R*(1.+.10*sin(an*2.+k*40.)+.075*sin(an*3.+k*71.)+.045*sin(an*5.+k*23.)+.02*sin(an*9.+k*90.));
  dir=l*r;dir/=max(length(dir),1e-4);return length(l)/rr;}
// The largest ones keep a free cell between them, so they never touch.
bool far(vec2 c,float R1){vec2 e=mod(c,2.);return (R1<.45||R1>.55)&&e.x+e.y>.5;}
// Pebbles overlap like a real pile: the one with the higher rank lies whole on top and shades the rest.
void layer(inout vec3 col,inout float up,vec2 p,float fill,float seed,float foot,float R0,float R1){
  vec2 i=floor(p),f=fract(p);float best=-1.,m=9.,id=0.;vec2 dir=vec2(0.),rel=vec2(0.);
  for(int j=0;j<uNine;j++){vec2 g=vec2(j%3-1,j/3-1),c=i+g+seed;float k=h21(c),rank=h21(c+17.3);
    if(h21(c+31.7)>fill||far(i+g,R1)||rank<best)continue;
    vec2 q=f-g-.5-.27*vec2(sin(k*50.),cos(k*81.)),d;float e=pebble(q,k,mix(R0,R1,h21(c+7.1)),d);
    if(e<1.){best=rank;m=e;id=k;dir=d;rel=q;}}
  float shade=1.;
  for(int j=0;j<uNine;j++){vec2 g=vec2(j%3-1,j/3-1),c=i+g+seed;float k=h21(c),rank=h21(c+17.3);
    if(h21(c+31.7)>fill||far(i+g,R1)||rank<=best)continue;
    vec2 q=f-g-.5-.27*vec2(sin(k*50.),cos(k*81.)),d;float R=mix(R0,R1,h21(c+7.1));
    shade*=mix(1.,.36+.64*smoothstep(.86,1.42,pebble(q+vec2(-.42,.26)*R,k,R,d)),1.);
    shade*=.62+.38*smoothstep(.98,1.16,pebble(q,k,R,d));}
  if(best<0.){col*=shade;up*=.4+.6*shade;return;}
  float fine=1.-smoothstep(.10,.5,foot*30.),h=sqrt(max(1.-m*m,0.));
  vec2 tilt=(vec2(fract(id*37.),fract(id*91.))-.5)*.55;
  vec2 w=rel*9.+id*60.;
  vec2 rough=vec2(0.);for(int j=0;j<uNine/2;j++){float k=float(j&1)*2.-1.;bool y=j>1;float v=fbm(w+(y?vec2(5.)+vec2(.13,-.13)*k:vec2(.13*k)))*k;rough+=y?vec2(0.,v):vec2(v,0.);}
  rough=(rough*1.5+vec2(tn(w*5.)-.5,tn(w*5.+40.)-.5)*.42*fine);
  vec3 n=normalize(vec3(dir*pow(m,2.6)*1.25+tilt+rough,.42+h*.75).xzy);
  float t=fract(id*7.31);
  vec3 a=t<.34?vec3(.205,.225,.225):t<.62?vec3(.300,.312,.295):t<.84?vec3(.345,.330,.285):vec3(.255,.225,.200);
  a*=.80+.42*fbm(w*.7+3.);
  mat2 r1=mat2(.80,.60,-.60,.80),r2=mat2(.28,.96,-.96,.28);vec2 wg=w+.10*vec2(tn(w*7.),tn(w*7.+20.));
  a*=1.-.34*smoothstep(.54,.80,tn(r1*wg*6.3+9.)*.6+tn(r2*wg*12.7)*.4)*fine;
  a+=vec3(.095,.094,.085)*smoothstep(.57,.80,tn(r2*wg*8.1+2.)*.6+tn(r1*wg*15.7+4.)*.4)*fine;
  if(fract(id*19.)>.80)a=mix(a,a*1.42,smoothstep(.55,.8,sin(dot(rel,vec2(cos(id*9.),sin(id*9.)))*46./(R1*2.)+fbm(w)*4.)*.5+.5)*.5);
  float nl=max(dot(n,normalize(vec3(-.42,.78,.34))),0.);
  col=a*(vec3(1.10,1.30,1.25)*nl*nl*.55+vec3(1.10,1.30,1.25)*nl*.42+vec3(.40,.58,.61)*(.45+.55*n.y))*shade*mix(.55,1.,smoothstep(1.,.80,m));
  up=clamp(n.y*nl*1.5,0.,1.)*shade;}
vec4 ground(vec2 frag){
  vec2 n=frag/uRes*2.-1.;vec3 r=ray(n);if(r.y>=-.01)return vec4(uPage,0.);
  float s=-1./r.y;vec2 q=vec2(r.x,r.z)*s;float foot=s*s*uCam.x*2./uRes.y;q+=(vec2(tn(q*3.),tn(q*3.+8.))-.5)*.05;
  float gr=1.-smoothstep(.15,.6,foot*90.);
  vec3 col=mix(vec3(.175,.275,.290),vec3(.255,.345,.345),fbm(q*2.2+3.))*(.84+.32*mix(.5,tn(q*150.),gr)+.12*tn(q*40.));
  float up=.85;
  const vec4 L[4]=vec4[4](vec4(31.,.86,.26,.50),vec4(15.,.62,.24,.50),vec4(8.8,.88,.30,.62),vec4(3.5,.72,.22,.42));
  for(int i=0;i<uNine/2;i++){vec4 l=L[i];layer(col,up,q*l.x,l.y,3.+float(i)*57.,foot*l.x,l.z,l.w);}
  return vec4(col,up);}
void main(){
  vec4 c=vec4(0.);for(int i=0;i<uTaps;i++){float k=float(i)+.5;c+=ground(gl_FragCoord.xy+vec2(fract(k*.7549)-.5,fract(k*.5698)-.5));}
  o=c/float(uTaps);}`;

// Contact shadow of a resting stone, multiplied onto the kept bed.
export const bedShadeFS = (packed) => common(packed) + `
void main(){vec3 r=ray(gl_FragCoord.xy/uRes*2.-1.);float k=1.;
  if(r.y<-.01){vec2 q=vec2(r.x,r.z)*(-1./r.y);
    for(int i=0;i<uStones;i++){vec4 s=uStone[i];
      vec2 v=(q-s.xz-vec2(.20,-.16)*s.w)/s.w;float e=length(v*vec2(.92,1.1));k*=mix(1.,.36,1.-smoothstep(.50,1.45,e));
      k*=mix(1.,.45,1.-smoothstep(.7,1.12,length((q-s.xz)/s.w)));}}
  o=vec4(vec3(k),k);}`;

// Per frame: the kept bed, lit by whatever happens on the surface above.
export const bedFS = (packed) => common(packed) + `
uniform vec3 uPuff;uniform sampler2D uBed;uniform float uText;uniform vec4 uNote; // a calm patch behind the closing note, in ndc
void main(){
  vec2 n=gl_FragCoord.xy/uRes*2.-1.;vec3 r=ray(n);vec3 col=uPage;
  float tall=step(uCam.y,.8);
  float tx=mix(1.-smoothstep(-.30,.30,n.x),smoothstep(uText-.36,uText-.10,n.y),tall);
  vec2 nn=(n-uNote.xy)/max(uNote.zw,.001);float note=1.-smoothstep(1.0,1.6,pow(dot(nn*nn,nn*nn),.25));
  if(r.y<-.01){
    float s=-1./r.y;vec3 P=vec3(r.x*s,0.,r.z*s);vec3 rp=ripple(P.xz);vec2 q=P.xz;
    vec4 b=texelFetch(uBed,ivec2(gl_FragCoord.xy),0);
    float c=web(q*2.1+rp.xy*.35,uTime*1.05),fall=exp(-max(P.z-1.2,0.)*.42);
    float glow=(c*1.15+clamp(-rp.z*2.6,-.45,1.9))*fall*mix(1.,.20,tx)*(1.-.9*note);
    col=b.rgb*(1.+glow*1.15*b.a)+vec3(.050,.066,.060)*max(glow,0.)*b.a;
    for(int i=0;i<uStones;i++){vec4 k=uStone[i];float e=length((q-k.xz-vec2(.2,-.16)*k.w)/k.w*vec2(1.,1.12));
      col*=1.-.70*(1.-smoothstep(.55,1.35+max(k.y,0.)*3.,e))*exp(-max(k.y,0.)*2.2);}
    float pd=length(q-uPuff.xy),pr=.05+.34*(1.-exp(-uPuff.z*2.4));
    col+=vec3(.10,.125,.12)*smoothstep(pr,pr*.35,pd)*exp(-uPuff.z*1.5)*(.5+.8*vn(q*14.+uPuff.z));
    col=mix(uPage,col*vec3(.94,1.05,1.07)+vec3(.004,.016,.020),exp(-pow(P.z*.235,2.2)));
  }
  col*=mix(1.,.62,tx);col=mix(col,uPage*.62,.76*note);
  float sx=n.x+n.y*.32;
  col+=(1.-.7*tx)*vec3(.05,.085,.08)*pow(vn(vec2(sx*3.2+uTime*.05,uTime*.06)),2.)*smoothstep(-.6,.9,n.y)*(1.-smoothstep(.5,1.,n.y));
  col=mix(col,uPage,smoothstep(.55,1.,n.y));
  col+=(h21(gl_FragCoord.xy+fract(uTime))-.5)/200.;
  o=vec4(col,1.);
}`;

// ---------- under the surface: the long middle of the page. Works in css pixels of the page.
export const deepFS = (packed) => `#version 300 es
precision highp float;precision highp sampler2D;
uniform vec2 uView;uniform float uScale,uTop,uLong,uTime;uniform sampler2D uG;uniform vec2 uCell,uGrid;
uniform vec4 uShade[3];uniform vec3 uC[4];
out vec4 o;${unpackG(packed)}
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
uniform highp sampler3D uNoise;
float vn(vec2 p){vec2 i=floor(p),f=p-i;return textureLod(uNoise,vec3((i+f*f*(3.-2.*f)+.5)/32.,.234375),0.).r;}
float web(vec2 p,float t){
  vec2 q=p+vec2(vn(p*.7+t*.21),vn(p*.7-t*.17+9.))*1.5;float a=1.-abs(2.*vn(q*1.6+t*.33)-1.);
  q=p*1.31-vec2(vn(p*.9-t*.19+4.),vn(p*.8+t*.23+2.))*1.4;float b=1.-abs(2.*vn(q*1.7-t*.29)-1.);
  return pow(a*b,3.2);}
void main(){
  vec2 s=vec2(gl_FragCoord.x,uView.y*uScale-gl_FragCoord.y)/uScale; // css px, y down
  float Y=s.y+uTop,d=clamp(Y/uLong,0.,1.);
  float edge=smoothstep(0.,300.,Y)*smoothstep(0.,300.,uLong-Y);
  vec3 col=d<.30?mix(uC[0],uC[1],d/.30):d<.62?mix(uC[1],uC[2],(d-.30)/.32):mix(uC[2],uC[3],(d-.62)/.38);
  vec3 g=ug(texture(uG,vec2(s.x/uCell.x/uGrid.x,Y/uCell.y/uGrid.y)));
  // shafts lean with the low sun and lose strength with depth
  float W=max(uView.x,700.),u=(s.x+s.y*.42+g.x*70.)/W-uTop*.00006;
  float beam=vn(vec2(u*4.6+uTime*.030,uTime*.07))*vn(vec2(u*11.-uTime*.045,3.+uTime*.05));
  beam=smoothstep(.20,.80,beam)*exp(-d*2.6)*(1.-.62*s.y/uView.y)*smoothstep(-.1,.75,u);
  col+=vec3(.120,.150,.125)*beam*edge;
  float net=web(vec2(s.x,Y*1.9)/330.+g.xy*.5,uTime*.55)*exp(-d*3.6);
  col+=vec3(.070,.110,.105)*net*edge;
  // the rings
  float lit=dot(g.xy,vec2(-.45,-.90));
  col+=(vec3(.40,.46,.42)*max(lit,0.)-vec3(.10,.13,.13)*max(-lit,0.))*edge*.62;
  col+=vec3(.16,.21,.20)*clamp(-g.z*.9,-.25,1.)*edge*.55;
  for(int i=0;i<3;i++){vec4 k=uShade[i];if(k.w<=0.)continue;vec2 v=(s-k.xy)/vec2(k.z,k.z*.30);col*=1.-k.w*exp(-dot(v,v));}
  col+=(h21(gl_FragCoord.xy+fract(uTime))-.5)/170.;
  o=vec4(col,1.);}`;

// Fine matter hanging in the water, positioned entirely on the GPU.
export const moteVS = `#version 300 es
uniform vec2 uView;uniform float uScale,uTop,uLong,uTime;out float k;
float h(float n){return fract(sin(n*91.7)*4371.3);}
void main(){float i=float(gl_VertexID),z=.25+.75*h(i+.3);
  float x=fract(h(i)+uTime*.0035*(h(i+5.)-.35)+sin(uTime*.11+i)*.006),y=fract(h(i+9.)+uTime*.0022*z-uTop*z*.55/uView.y);
  float Y=y*uView.y+uTop,e=smoothstep(40.,300.,Y)*smoothstep(40.,300.,uLong-Y);
  gl_Position=vec4(x*2.-1.,1.-y*2.,0.,1.);gl_PointSize=(1.1+2.5*z*z)*uScale;
  k=e*(.10+.34*z)*(.72+.28*sin(uTime*.5+i*3.));}`;
export const moteFS = `#version 300 es
precision mediump float;in float k;out vec4 o;
void main(){vec2 p=gl_PointCoord*2.-1.;float a=k*smoothstep(1.,.1,length(p));o=vec4(vec3(.74,.86,.82)*a,a);}`;

export const dropVS = `#version 300 es
layout(location=0) in vec4 a;out float k;void main(){gl_Position=vec4(a.xy,0.,1.);gl_PointSize=max(a.z,1.);k=a.w;}`;
export const dropFS = `#version 300 es
precision mediump float;in float k;out vec4 o;
void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p);if(r>1.)discard;
  float h=smoothstep(.55,0.,dot(p-vec2(-.3,-.35),p-vec2(-.3,-.35)));float a=k*(1.-r*r)*.85;
  o=vec4(mix(vec3(.60,.73,.735),vec3(1.,.95,.88),h)*a,a);}`;
