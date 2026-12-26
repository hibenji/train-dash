// The country outside: hills, fields, woods, a river, villages and a motorway beside the line, at dusk.
// Heights are worked out on the graphics chip, so trees and houses always stand exactly on the ground.
import * as T from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SKY_GLSL, NOISE_GLSL } from "./sky.js";

export function buildWorld(scene, U, speed) {
  const small = Math.min(innerWidth, innerHeight) < 600, V120 = 120;
  const uniforms = { uTime: U.uTime, uDist: U.uDist };
  const LAND = `${NOISE_GLSL}
    uniform float uTime,uDist; const float WATER=-14.15;
    float go(){return uDist;}
    float zR(float x){return -25.+7.*sin(x*.019)+4.*sin(x*.047+1.);}
    float zA(float x){return 17.5+2.*sin(x*.016);}
    vec2 vil(float x){float c=floor(x/${V120}.);float o=mod(c,2.);return vec2((c+.5)*${V120}.+(h2(vec2(c,3.))-.5)*30.,o<.5?-47.:43.);}
    float woods(vec2 q){return ns(q*.034+31.)+.35*(ns(q*.11)-.5)+.10*smoothstep(35.,80.,abs(q.y));}
    float land(vec2 p){ vec2 q=vec2(p.x+go(),p.y); float d=abs(p.y);
      float n=ns(q*.05)*.62+ns(q*.115+7.)*.27+ns(q*.27)*.11, v=smoothstep(6.,46.,d), side=mix(1.,.36,smoothstep(-8.,14.,p.y));
      float h=-13.5+n*(2.4+19.*v*side)+16.*n*smoothstep(55.,115.,-p.y)+7.*n*smoothstep(50.,100.,p.y);
      h=mix(-14.8,h,smoothstep(2.2,9.5,abs(q.y-zR(q.x))));
      h=mix(-12.6+.35*sin(q.x*.03),h,smoothstep(3.4,9.,abs(q.y-zA(q.x))));
      vec2 c=vil(q.x); return mix(c.y<0.?-8.6:-11.4,h,smoothstep(9.,24.,length((q-c)*vec2(.8,1.)))); }`;
  const LIT = `${SKY_GLSL}
    const vec3 SUN=vec3(.62,.24,-.74);
    vec3 light(vec3 n){return vec3(.30,.41,.54)*(.55+.45*n.y)+max(0.,dot(n,SUN))*vec3(.92,.47,.23)+max(0.,dot(n,vec3(-.35,.62,.70)))*vec3(.17,.21,.26);}
    vec3 haze(vec3 c,vec3 P){vec3 d=P-cameraPosition;float l=length(d),f=1.-exp(-pow(l/112.,2.));f=max(f,smoothstep(88.,126.,length(P.xz)));f=clamp(f+.16*smoothstep(-10.,-14.,P.y)*smoothstep(15.,60.,l),0.,1.);return mix(c,skyb(d/l),f);}`;
  const mesh = (g, m) => { const o = new T.Mesh(g, m); o.frustumCulled = false; scene.add(o); return o };

  /* ground */
  { const W = 260, D = 250, nx = small ? 170 : 260, nz = small ? 120 : 200, cell = W / nx;
    const g = new T.PlaneGeometry(W, D, nx, nz).rotateX(-Math.PI / 2).translate(0, 0, -13);
    const m = mesh(g, new T.ShaderMaterial({ uniforms, vertexShader: `${LAND} varying vec3 P,N; varying vec2 Q; varying float H,F;
      void main(){ vec3 p=position; p.x-=mod(go(),${cell.toFixed(6)}); float h=land(p.xz),e=.8; N=normalize(vec3(h-land(p.xz+vec2(e,0)),e,h-land(p.xz+vec2(0,e))));
        H=h; Q=vec2(p.x+go(),p.z); F=woods(Q); p.y=max(h,WATER); P=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: `precision highp float; ${LAND}${LIT} varying vec3 P,N; varying vec2 Q; varying float H,F;
      void main(){ vec3 n=normalize(N),V=normalize(cameraPosition-P); float px=length(fwidth(Q));
        // fields: strips of different crops with tractor lines and hedges between them
        vec2 w=Q+vec2(ns(Q*.06)*7.,ns(Q*.06+9.)*7.); w=mat2(.94,.34,-.34,.94)*w; float row=floor(w.y/13.); vec2 f=vec2((w.x+h2(vec2(row,1.))*40.)/(17.+9.*h2(vec2(row,5.))),w.y/13.),id=floor(f),t=fract(f);
        float k=h2(id+.5),k2=h2(id+7.); vec3 a=k<.34?vec3(.062,.098,.034):k<.56?vec3(.185,.140,.066):k<.74?vec3(.088,.062,.042):k<.9?vec3(.088,.128,.040):vec3(.13,.13,.06);
        float dir=k2>.5?w.x:w.y; a*=1.+.10*sin(dir*7.)*(1.-smoothstep(.10,.4,px))+.18*(ns(Q*.9)-.5)+.25*(ns(Q*.22)-.5);
        vec2 ed=min(t,1.-t)*vec2(20.,13.); float hedge=1.-smoothstep(.25,.55+px,min(ed.x,ed.y)); a=mix(a,vec3(.022,.034,.016),hedge*.85);
        float gr=ns(Q*2.1)*(1.-smoothstep(.2,.9,px)); a*=.9+.2*gr;
        float wood=smoothstep(.575,.60,F+.03*(ns(Q*.8)-.5)); a=mix(a,vec3(.020,.032,.017)*(.7+.6*ns(Q*.75)),wood);
        vec2 vc=vil(Q.x); float vd=length((Q-vc)*vec2(.8,1.)); a=mix(a,vec3(.075,.085,.045),(1.-smoothstep(10.,14.,vd))*.9);
        float dt=abs(P.z); a=mix(vec3(.060,.072,.036)*(.8+.4*ns(Q*.7)),a,smoothstep(3.5,8.,dt)); a*=mix(.5,1.,smoothstep(.5,5.5,dt)); // rough grass and shade below the viaduct
        // motorway
        float az=Q.y-zA(Q.x),aa=abs(az),lw=max(.05,px*.7); float road=1.-smoothstep(2.65,2.75+px,aa); vec3 rc=vec3(.040,.043,.047)*(.9+.2*ns(Q*vec2(.5,4.)));
        float mark=(1.-smoothstep(.0,lw,abs(aa-2.45)))+(1.-smoothstep(0.,lw,abs(aa-1.42)))*step(.5,fract(Q.x/2.4))+(1.-smoothstep(0.,lw,abs(aa-.38))); rc+=vec3(.26)*min(1.,mark)*min(1.,.09/lw); rc=mix(rc,vec3(.06,.085,.035),1.-smoothstep(.22,.3+px*.5,aa));
        a=mix(a,rc,road);
        vec3 c=a*light(n)*1.15; vec3 em=vec3(1.,.62,.3)*.05*exp(-vd*vd/70.); c+=a*em*9.;
        // river
        float wet=smoothstep(.05,-.05,H-WATER); float bank=smoothstep(.75,.1,H-WATER)*(1.-wet); c*=1.-.45*bank;
        if(wet>0.){ float rp=1.-smoothstep(.15,.8,px); vec3 wn=normalize(vec3((ns(Q*vec2(1.6,3.)+uTime*.5)-.5)*.16*rp,1.,(ns(Q*vec2(1.6,3.)+19.-uTime*.4)-.5)*.16*rp)); vec3 r=reflect(-V,wn); r.y=abs(r.y); float fr=.05+.95*pow(1.-max(0.,dot(wn,V)),4.);
          c=mix(c,mix(vec3(.008,.017,.020),skyb(r)*1.05,clamp(fr+.12,0.,1.)),wet); }
        gl_FragColor=vec4(haze(c,P),1.); }` })); m.renderOrder = -1; }

  /* things standing on the ground: a = place, size and seed of each copy */
  const inst = (g, n, f) => { const G = new T.InstancedBufferGeometry(); G.index = g.index; for (const k in g.attributes) G.setAttribute(k, g.attributes[k]); const a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set(f(i), i * 4); G.setAttribute("a", new T.InstancedBufferAttribute(a, 4)); G.instanceCount = n; return G };
  let sd = 11; const R = () => (sd = sd * 48271 % 2147483647) / 2147483647;
  const tag = (g, v) => { g.setAttribute("part", new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1)); g.deleteAttribute("uv"); return g };

  /* trees */
  const treeMat = new T.ShaderMaterial({ uniforms, side: T.DoubleSide, vertexShader: `${LAND} attribute vec4 a; attribute float part; varying vec3 P,N; varying vec3 C;
    void main(){ gl_Position=vec4(2.,2.,2.,1.); P=N=C=vec3(0.); float L=250., x=mod(a.x-go(),L)-L*.5; vec2 p=vec2(x,a.y),q=vec2(x+go(),a.y);
      float se=fract(a.w*17.3),f=woods(q),d=abs(p.y); float cd=length(p-cameraPosition.xz); if(cd>118.||cd<9.)return;
      float keep=f>.585?1.:step(.955,a.w); vec2 vc=vil(q.x); if(length((q-vc)*vec2(.8,1.))<12.)keep=step(.9,a.w)*.7;
      keep*=smoothstep(8.5,12.,d)*step(5.,abs(q.y-zA(q.x)))*step(4.6,abs(q.y-zR(q.x))); if(keep<.02)return;
      float s=a.z*keep*smoothstep(9.,14.,cd), an=a.w*43.; vec3 l=position; l.xz=mat2(cos(an),sin(an),-sin(an),cos(an))*l.xz; vec3 nn=normal; nn.xz=mat2(cos(an),sin(an),-sin(an),cos(an))*nn.xz;
      l*=vec3(1.)+.22*(fract(sin(dot(position,vec3(12.9,78.2,37.7))+an)*437.5)-.5)*step(.5,part);
      P=vec3(x,land(p)-.1,a.y)+l*s*vec3(1.,.85+.4*se,1.); N=nn; float up=clamp(position.y/2.2,0.,1.);
      C=part<.5?vec3(.05,.038,.028):mix(vec3(.024,.044,.024),part<1.5?vec3(.034,.062,.034):vec3(.070,.080,.030),se)*(.45+.85*up);
      gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); }`,
    fragmentShader: `precision highp float; ${LIT} varying vec3 P,N,C; void main(){vec3 n=normalize(N);gl_FragColor=vec4(haze(C*light(n)*1.25,P),1.);}` });
  const cone = (r, h, y) => tag(new T.ConeGeometry(r, h, 7, 1, true).translate(0, y + h / 2, 0), 1), trunk = (r, h) => tag(new T.CylinderGeometry(r * .7, r, h, 5, 1, true).translate(0, h / 2, 0), 0);
  const spruce = mergeGeometries([trunk(.07, .5), cone(.62, 1.05, .3), cone(.5, .95, .85), cone(.34, .9, 1.4)]);
  const blob = (r, x, y, z) => { const g = mergeVertices((g => { g.deleteAttribute("uv"); g.deleteAttribute("normal"); return g })(new T.IcosahedronGeometry(r, 1))); g.setAttribute("normal", new T.BufferAttribute(g.attributes.position.array.map(v => v / r), 3)); g.setAttribute("part", new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(2), 1)); return g.translate(x, y, z) };
  const oak = mergeGeometries([trunk(.09, .9), blob(.62, 0, 1.35, 0), blob(.42, .42, 1.1, .15), blob(.4, -.36, 1.2, -.2)]);
  const place = () => { const z = -125 + 215 * R(); return [250 * R(), z, 1.0 + .95 * R(), R()] };
  mesh(inst(spruce, small ? 1500 : 5000, place), treeMat); mesh(inst(oak, small ? 500 : 1600, place), treeMat);

  /* villages: steep roofs, lit windows, a church in the middle */
  const house = (w, h, d, rf, over = .12) => { const b = tag(new T.BoxGeometry(w, h + 1.5, d).translate(0, h / 2 - .75, 0).toNonIndexed(), 0), x = w / 2 + over, z = d / 2 + over, y = h - .05, t = h + rf, p = [-x, y, z, x, y, z, x, t, 0, -x, y, z, x, t, 0, -x, t, 0, x, y, -z, -x, y, -z, -x, t, 0, x, y, -z, -x, t, 0, x, t, 0], g = [-x + over, y, z, -x + over, t, 0, -x + over, y, -z, x - over, y, z, x - over, y, -z, x - over, t, 0];
    const mk = (a, v) => { const o = new T.BufferGeometry(); o.setAttribute("position", new T.Float32BufferAttribute(a, 3)); o.computeVertexNormals(); o.setAttribute("part", new T.Float32BufferAttribute(new Float32Array(a.length / 3).fill(v), 1)); return o }; return mergeGeometries([b, mk(p, 1), mk(g, 0)]) };
  const homeMat = new T.ShaderMaterial({ uniforms, side: T.DoubleSide, vertexShader: `${LAND} attribute vec4 a; attribute float part; varying vec3 P,N,O; varying float K,S;
    void main(){ gl_Position=vec4(2.,2.,2.,1.); P=N=O=vec3(0.); K=part; S=a.w; float L=360., j=floor(a.z), x0=mod(j*${V120}.+60.-go()+L*.5,L)-L*.5, c=vil(x0+go()).x-go(); vec2 p=vec2(c+a.x,vil(x0+go()).y+a.y); if(abs(p.x)>125.)return;
      float an=floor(a.w*4.)*1.5708+(a.w-.5)*.7,sc=.85+.4*fract(a.w*9.7); mat2 m=mat2(cos(an),sin(an),-sin(an),cos(an)); vec3 l=position*sc; l.xz=m*l.xz; N=normal; N.xz=m*N.xz; O=position; P=vec3(p.x,land(p),p.y)+l; gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); }`,
    fragmentShader: `precision highp float; ${NOISE_GLSL}${LIT} varying vec3 P,N,O; varying float K,S; void main(){ vec3 n=normalize(N); if(dot(n,cameraPosition-P)<0.)n=-n; vec3 a=mix(vec3(.30,.28,.25),vec3(.24,.19,.14),fract(S*5.3)),em=vec3(0.);
      if(K>.5&&K<1.5){a=mix(vec3(.12,.045,.030),vec3(.050,.050,.055),step(.62,fract(S*7.7)));a*=.85+.3*fract(O.y*7.);}
      else if(K<.5){ float u=abs(O.x)>abs(O.z)*1.15?O.z:O.x; vec2 g=vec2(u*1.9+.5,O.y*1.25),i=floor(g),f=abs(fract(g)-.5); float w=step(f.x,.2)*step(f.y,.27)*step(0.,O.y); float on=step(.52,h2(i+S*91.+floor(n.xz*3.)*5.)); a=mix(a,vec3(.03,.04,.05),w); em=w*on*mix(vec3(1.,.55,.22),vec3(1.,.76,.48),h2(i+S*13.))*1.15; }
      gl_FragColor=vec4(haze(a*light(n)*1.1+em,P),1.); }` });
  const nH = small ? 17 : 30; mesh(inst(house(1.7, 1.25, 1.35, 1.0), nH * 3, i => { const r = 3.2 + 9 * Math.sqrt(R()), t = i * 2.4; return [Math.cos(t) * r * 1.2, Math.sin(t) * r, Math.floor(i / nH) + .5, R()] }), homeMat);
  const spire = tag(new T.ConeGeometry(.62, 2.6, 4, 1, true).rotateY(Math.PI / 4).translate(1.5, 5.1, 0).toNonIndexed(), 1); spire.computeVertexNormals();
  mesh(inst(mergeGeometries([house(3, 1.5, 1.5, 1.2), tag(new T.BoxGeometry(.85, 5.2, .85).translate(1.5, 1.25, 0).toNonIndexed(), 0), spire]), 3, i => [0, 0, i + .5, .1]), homeMat);

  /* street lamps: warm points in every village */
  { const n = 14 * 3, p = [], v = []; for (let i = 0; i < n; i++) { const t = i * 1.9, r = 2.5 + 9 * R(); p.push(Math.cos(t) * r * 1.2, Math.sin(t) * r, Math.floor(i / 14)); }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); const o = new T.Points(g, new T.ShaderMaterial({ uniforms: { ...uniforms, uRes: U.uRes }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, vertexShader: `${LAND} uniform vec2 uRes; varying float A; void main(){ float L=360., x0=mod(position.z*${V120}.+60.-go()+L*.5,L)-L*.5; vec2 vc=vil(x0+go()),p=vec2(vc.x-go()+position.x,vc.y+position.y); vec3 P=vec3(p.x,land(p)+1.25,p.y); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); A=exp(-pow(distance(P,cameraPosition)/85.,2.))*(1.-smoothstep(95.,122.,abs(p.x))); gl_PointSize=clamp(uRes.y*1.5/gl_Position.w,2.,26.); }`,
      fragmentShader: `precision highp float; varying float A; void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(vec3(1.,.62,.28)*A*(exp(-d*d*14.)*1.8+.16*max(0.,1.-d)),1.);}` })); o.frustumCulled = false; scene.add(o); }

  /* cars on the motorway */
  { const body = mergeGeometries([new T.BoxGeometry(1.5, .28, .62).translate(0, .28, 0), new T.BoxGeometry(.8, .24, .54).translate(-.08, .53, 0)]); body.deleteAttribute("uv");
    mesh(inst(body, small ? 16 : 34, i => [260 * R(), i % 2 ? 1 : -1, R() < .45 ? .85 : 1.95, R()]), new T.ShaderMaterial({ uniforms, vertexShader: `${LAND} attribute vec4 a; varying vec3 P,N,O; varying float S; void main(){ float v=(a.z>1.5?.42:.62)*${speed.toFixed(1)}, x=mod(a.x+a.y*v*uTime-go(),260.)-130.; float q=x+go(),z=zA(q)+a.y*a.z; O=position; S=a.w; vec3 l=position; l.x*=a.y; l.z*=a.y; N=normal*vec3(a.y,1.,a.y); P=vec3(x,land(vec2(x,z)),z)+l*(a.w>.85?vec3(2.1,2.3,1.25):vec3(1.)); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); }`,
      fragmentShader: `precision highp float; ${LIT} varying vec3 P,N,O; varying float S; void main(){ vec3 a=S<.3?vec3(.02):S<.55?vec3(.3,.31,.32):S<.7?vec3(.20,.02,.02):S<.85?vec3(.03,.06,.13):vec3(.34); if(O.y>.43&&S<.85)a=vec3(.012,.015,.018); vec3 c=a*light(normalize(N)); float e=step(.14,abs(O.z))*step(O.y,.36)*step(.2,O.y); if(O.x>.748)c+=e*vec3(3.4,3.2,2.7); if(O.x<-.748)c+=e*vec3(1.7,.05,.03); gl_FragColor=vec4(haze(c,P),1.); }` })); }

  /* sky with clouds and far ridges */
  const sky = new T.Mesh(new T.SphereGeometry(200, 32, 24), new T.ShaderMaterial({ uniforms, side: T.BackSide, depthWrite: false, vertexShader: `varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}`,
    fragmentShader: `precision highp float; ${NOISE_GLSL}${SKY_GLSL} varying vec3 d; uniform float uTime; float h(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
    void main(){ vec3 n=normalize(d); float y=n.y; vec3 c=skyb(n);
      if(y>.0){ vec3 q=n*150.,f=fract(q)-.5; float st=step(.9972,h(floor(q)))*(1.-smoothstep(0.,.2,length(f)))*smoothstep(.12,.5,y);
        vec2 p=n.xz/(y+.16)*1.5+vec2(uTime*.012,0.); float cl=ns(p*vec2(.8,1.5))*.52+ns(p*vec2(1.9,3.6)+5.)*.28+ns(p*vec2(4.6,8.))*.14+ns(p*vec2(11.,17.))*.06; float cv=smoothstep(.50,.74,cl)*smoothstep(.015,.13,y);
        float s=max(0.,dot(normalize(n.xz),vec2(.7071,-.7071))); vec3 under=mix(vec3(.045,.066,.088),vec3(.34,.115,.055),pow(s+1e-4,2.)*exp(-y*2.6)); under*=.7+.6*smoothstep(.75,.5,cl);
        c+=st*vec3(.5,.57,.66)*(1.-cv); c=mix(c,under,cv*.72); }
      float az=atan(n.z,n.x); for(int i=0;i<2;i++){ float I=float(i),r=.052-.022*I+.045*ns(vec2(az*(5.+4.*I)+I*9.+uTime*.0015*(1.+I),I*7.))+.012*ns(vec2(az*23.+I*3.,2.)); if(y<r) c=mix(c,skyb(normalize(vec3(n.x,.0,n.z)))*(.62+.16*I),smoothstep(r,r-.004,y)*smoothstep(-.03,.03,y)); }
      gl_FragColor=vec4(c,1.); }` }));
  sky.renderOrder = -2; sky.frustumCulled = false; scene.add(sky);
}
