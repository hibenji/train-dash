// An ICE 4 running along a viaduct, built from code: no model files, so it works offline.
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { SKY_GLSL, NOISE_GLSL } from "./sky.js";
export const NOSE = -1.5, ROOF = -.3, FLOOR = -4.55, DECK = -5.1, W = 1.74, CAR = 30;

const pw = (v, e) => Math.sign(v) * Math.abs(v) ** e;
// smooth curve through [x, y] points that never overshoots
const curve = P => { const n = P.length, m = P.map((p, i) => { if (!i || i == n - 1) return 0; const a = (p[1] - P[i - 1][1]) / (p[0] - P[i - 1][0]), b = (P[i + 1][1] - p[1]) / (P[i + 1][0] - p[0]); return a * b <= 0 ? 0 : 2 * a * b / (a + b) });
  return x => { if (x >= P[n - 1][0]) return P[n - 1][1]; let i = 0; while (x > P[i + 1][0]) i++; const h = P[i + 1][0] - P[i][0], t = (x - P[i][0]) / h, u = 1 - t; return P[i][1] * (1 + 2 * t) * u * u + m[i] * h * t * u * u + P[i + 1][1] * t * t * (3 - 2 * t) - m[i + 1] * h * t * t * u } };
// the ICE 4 face: a blunt coupler hatch with a ledge above it, then a steep front and a sloping windscreen
const TOP = curve([[0, -3.65], [.03, -3.27], [.1, -3.06], [.2, -2.97], [.36, -2.93], [.52, -2.66], [.9, -2.08], [1.7, -1.36], [2.5, -.82], [3.4, -.5], [4.6, -.34], [6, ROOF]]);
const BOT = curve([[0, -3.65], [.03, -4.02], [.12, -4.28], [.35, -4.46], [1, FLOOR]]), WID = curve([[0, 0], [.02, .42], [.07, .6], [.18, .71], [.45, .795], [1, .865], [2, .94], [3.2, .982], [4.6, 1]]);
function loft(from, to, nose) { // rings along the car; d = distance behind the nose tip
  const R = nose ? 96 : 56, S = nose ? 190 : 24, p = [], ix = [], ds = [];
  for (let i = 0; i <= S; i++) {
    const s = i / S, d = nose ? (s < .85 ? 7.2 * (s / .85) ** 2.4 : 7.2 + (to - 7.2) * (s - .85) / .15) : from + (to - from) * s;
    const mid = nose ? FLOOR + 1.25 - .35 * (1 - Math.min(1, d / 3)) ** 2 : FLOOR + 1.25, top = nose ? TOP(d) : ROOF, bot = nose ? BOT(d) : FLOOR, w = nose ? WID(d) : 1;
    for (let j = 0; j <= R; j++) { const a = -Math.PI / 2 + j / R * 2 * Math.PI, sn = pw(Math.sin(a), sn0(a)), cs = pw(Math.cos(a), .62); p.push(NOSE - d, sn > 0 ? mid + (top - mid) * sn : mid + (mid - bot) * sn, W * w * cs * (1 - .1 * Math.max(0, sn) ** 2)); ds.push(d) }
  }
  for (let i = 0; i < S; i++) for (let j = 0; j < R; j++) { const a = i * (R + 1) + j, b = a + R + 1; ix.push(a, b, a + 1, b, b + 1, a + 1) }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setAttribute("d", new T.Float32BufferAttribute(ds, 1)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
const sn0 = a => Math.sin(a) > 0 ? .74 : .5;

const LIGHT = `${SKY_GLSL}
vec3 skyc(vec3 r){vec3 c=skyb(r);return mix(c,vec3(.026,.032,.020),smoothstep(.01,-.05,r.y));}
const vec3 SUN=vec3(.62,.24,-.74);`;
const paint = u => new T.ShaderMaterial({ uniforms: u, side: T.DoubleSide, vertexShader: `attribute float d;varying float D;varying vec3 P,N;void main(){D=d;P=(modelMatrix*vec4(position,1.)).xyz;N=normal;gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}`,
  fragmentShader: `precision highp float;varying float D;varying vec3 P,N;uniform float uTime,uFlow;uniform vec3 uTint;uniform sampler2D uDb;${LIGHT}${NOISE_GLSL}
  float seg(vec2 p,vec2 a,vec2 b){vec2 q=p-a,e=b-a;return length(q-e*clamp(dot(q,e)/dot(e,e),0.,1.));}
  float h(float n){return fract(sin(n*91.7)*4375.5);} float bx(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
  float in_(float s){float w=max(fwidth(s),.004);return 1.-smoothstep(-w,w,s);}
  void main(){ vec3 n=normalize(N),V=normalize(cameraPosition-P); if(dot(n,V)<0.)n=-n;
    float c=floor(D/${CAR}.),x=D-c*${CAR}., first=1.-step(.5,c), side=smoothstep(.35,.6,abs(n.z)), y=P.y, az=abs(P.z), face=first*smoothstep(.2,.4,n.x)*step(x,4.6);
    vec3 alb=vec3(.80,.81,.80); float gloss=.2; vec3 em=vec3(0.);
    float body=1.-first*smoothstep(3.2,1.8,x); // everything behind the face
    alb=mix(alb,vec3(.50,.52,.525),smoothstep(-3.55,-4.2,y)*body); alb*=1.-.45*in_(abs(y+3.98)-.010)*body; alb=mix(alb,vec3(.10,.11,.115),in_(y+4.40));
    float sy=-2.86-.74*first*(1.-smoothstep(.2,5.4,x)); // the red stripe sweeps down and runs across the front
    float red=in_(abs(y-sy)-.125)*(1.-first*side*in_(abs(x-6.42-(y+2.86)*.35)-.88)); alb=mix(alb,vec3(.95,.008,.022),red); gloss*=1.-.7*red;
    // one long dark window band with lit windows behind it
    float a0=mix(.7,6.9,first), b0=a0+2.12,band=in_(bx(vec2(x-(b0+27.15)*.5,y+1.82),vec2((27.15-b0)*.5,.6),.09))*side;
    alb=mix(alb,vec3(.012,.016,.02),band); gloss=mix(gloss,.75,band);
    float wx=x-a0-.55,i=floor(wx/1.72),f=fract(wx/1.72)*1.72-.86, ok=step(1.72,wx)*step(i*1.72+a0+.55+1.72,27.2);
    float win=in_(bx(vec2(f,y+1.82),vec2(.68,.42),.14))*side*ok, k=h(i+c*40.+floor(P.z)*7.);
    // look into the coach: ceiling lights, far wall, seats and people move against each other as you pass
    if(win>.001){ vec3 rd=-V; float iz=max(.12,abs(rd.z)),lx=-rd.x/iz,ly=rd.y/iz; vec2 o=vec2(x,y); float cz=2.7; vec2 bk=o+vec2(lx,ly)*cz;
      vec3 wm=mix(vec3(1.,.80,.58),vec3(1.,.87,.70),h(i*3.1+c)),ic=wm*.30*(.8+.3*smoothstep(-2.6,-1.2,bk.y)); float bf=abs(fract((bk.x-a0-.55)/1.72)-.5)*1.72; ic=mix(ic,vec3(.085,.09,.09),.8*in_(bx(vec2(bf,bk.y+1.82),vec2(.62,.40),.14)));
      if(ly>0.){float t=(-1.06-y)/ly; if(t<cz){ic=wm*.42+wm*1.5*in_(abs(t-1.35)-.16)+wm*.5*in_(abs(t-.35)-.10);}} else if(ly<0.){float t=(-3.5-y)/ly; if(t<cz)ic=vec3(.05,.055,.065);}
      for(int j=1;j>=0;j--){ float J=float(j); vec2 s1=o+vec2(lx,ly)*(.42+1.5*J); float sx=(s1.x-a0-.55)/.86,si=floor(sx),sf=(fract(sx)-.5)*.86; float se=in_(bx(vec2(sf,s1.y+2.52),vec2(.24,.56),.10))*mix(1.,.5,J),hr=in_(bx(vec2(sf,s1.y+2.02),vec2(.20,.085),.06))*mix(1.,.4,J),pr=(1.-J)*step(.55,h(si*7.7+c*3.+J*31.));
        float hd=pr*in_(length((vec2(sf-.16,s1.y+1.86))*vec2(1.1,1.))-.105),bd=pr*in_(bx(vec2(sf-.17,s1.y+2.3),vec2(.15,.3),.13)); vec3 sc=mix(vec3(.035,.085,.17),vec3(.09,.05,.05),step(.8,h(si*2.3+J)));
        ic=mix(ic,mix(vec3(.10,.03,.03),vec3(.04,.10,.09),h(si+4.))*wm,bd); ic=mix(ic,vec3(.30,.17,.11)*wm,hd); ic=mix(ic,vec3(.03,.075,.16)*wm*1.3,se); ic=mix(ic,vec3(.17,.19,.21)*wm,hr); }
      em+=win*ic*mix(1.,1.3,k); gloss=mix(gloss,.5,win); }
    float wf=side*ok*(in_(bx(vec2(f,y+1.82),vec2(.72,.46),.17))-win); alb=mix(alb,vec3(.02,.022,.024),wf);
    float dx=min(abs(x-mix(1.75,7.95,first)),abs(x-28.1)), door=in_(abs(bx(vec2(dx,y+2.5),vec2(.56,1.42),.16))-.018)*side; alb*=1.-.75*door;
    float dw=in_(bx(vec2(dx,y+1.95),vec2(.27,.52),.12))*side; alb=mix(alb,vec3(.012,.016,.02),dw); gloss=mix(gloss,.6,dw); em+=dw*vec3(1.,.8,.58)*.30*smoothstep(-2.6,-1.4,y);
    float hnd=in_(bx(vec2(dx-.42,y+2.75),vec2(.018,.2),.015))*side; alb=mix(alb,vec3(.05,.055,.06),hnd);
    // panel joints, skirt flaps, bolts of dirt low down and streaks behind the bogies
    float pj=in_(abs(fract(x/4.3+.12)-.5)*4.3-.006)*side*step(y,-3.0)*body+in_(abs(fract(x/2.15)-.5)*2.15-.008)*step(y,-3.98)*body; alb*=1.-.45*min(1.,pj);
    float vb=abs(fract(x/7.4+.32)-.5)*7.4, vent=in_(bx(vec2(vb-.42,y+3.74),vec2(.3,.17),.02))*side*body*step(9.,x+c*30.); alb*=1.-vent*(.35+.4*smoothstep(-.3,.3,sin(y*85.)));
    float grime=smoothstep(-3.2,-4.5,y)*(.35+.65*ns(vec2(x*1.3,y*5.)))+.25*smoothstep(.55,.9,ns(vec2(x*.5,y*9.)))*smoothstep(-2.8,-4.,y); grime*=mix(.25,.8,body); alb=mix(alb,vec3(.115,.10,.08),.48*grime); gloss*=1.-.7*grime;
    // the face, drawn as seen from the front: hatch, windscreen panel, silver flanks, lights, logo
    float seam=face*(in_(abs(y-sy+.150)-.012)*step(az,1.32)+in_(abs(y+2.945)-.014)*step(az,1.42))+first*side*in_(abs(x-.62-(y+3.6)*.12)-.010)*step(y,-2.95); alb*=1.-.7*min(1.,seam);
    float slot=face*in_(bx(vec2(P.z,y+3.92),vec2(.085,.15),.02)); alb=mix(alb,vec3(.006),slot); gloss*=1.-slot;
    vec2 fp=vec2(az,y); float pw_=.74+.17*(y+2.08)/1.36;
    float fl=face*in_(max(max(az-pw_-.26,-(y+2.08)),y+.80)); alb=mix(alb,vec3(.40,.42,.435),fl); // flanks
    float ws=face*in_(max(max(az-pw_,-(y+2.10)),y+.72)-.03); alb=mix(alb,vec3(.006,.009,.016),ws); gloss=mix(gloss,.38,ws);
    float gl=face*in_(bx(vec2(az/(.60+.10*(y+1.5)),(y+1.52)),vec2(1.,.42),.12)); alb=mix(alb,vec3(.018,.028,.040),gl); gloss=mix(gloss,.85,gl); em+=gl*vec3(.010,.016,.022);
    float gr=face*in_(abs(bx(vec2(az/(.60+.10*(y+1.5)),(y+1.52)),vec2(1.,.42),.12))-.012); alb=mix(alb,vec3(.05,.055,.06),gr);
    float wp=face*(in_(seg(vec2(P.z,y),vec2(-.10,-2.02),vec2(-.40,-1.72))-.022)+in_(seg(vec2(P.z,y),vec2(-.36,-1.82),vec2(-.40,-1.18))-.014)); alb=mix(alb,vec3(.004),min(1.,wp)); gloss*=1.-.9*min(1.,wp); // wiper
    float tl=length(vec2(P.z,(y+.90)*1.25)); em+=face*(in_(tl-.062)*vec3(1.7,1.6,1.4)+in_(abs(tl-.085)-.014)*vec3(.12)); // top lamp
    vec2 hp=vec2(az-1.0-(y+2.50)*.30,y+2.50); float hl=face*in_(bx(hp,vec2(.155,.30),.05)),hr2=face*in_(abs(bx(hp,vec2(.155,.30),.05))-.014);
    alb=mix(alb,vec3(.16,.175,.19),hl); gloss=mix(gloss,.5,hl); alb=mix(alb,vec3(.30,.31,.32),hr2);
    float l1=length(hp-vec2(0.,-.14)),l2=length(hp-vec2(0.,.12)); alb=mix(alb,vec3(.02),hl*(in_(l1-.125)+in_(l2-.125)));
    em+=hl*(in_(l1-.088)*vec3(2.5,2.45,2.3)+in_(l2-.088)*vec3(1.1,1.15,1.2)+(exp(-l1*l1*60.)+.5*exp(-l2*l2*60.))*vec3(.16));
    vec2 vp=vec2(az-1.0-(y+2.50)*.30,y+2.09); float vt=face*in_(bx(vp,vec2(.165,.085),.015)); alb=mix(alb,vec3(.42,.44,.45)*(.12+.88*smoothstep(-.2,.4,sin(vp.x*95.))),vt);
    vec2 du=vec2(-P.z/.52+.5,(y+2.52)/.27+.5); vec4 db=texture2D(uDb,du); alb=mix(alb,db.rgb,db.a*face*step(abs(du.x-.5),.5)*step(abs(du.y-.5),.5));
    // angular cab side window
    float fe=y>-2.12?4.95+(y+2.12)*1.12:4.95-(y+2.12)*.9, cs_=max(max((fe-x)*.7,x-7.16),abs(y+1.82)-.6), cw=first*side*in_(cs_-.0); alb=mix(alb,vec3(.010,.014,.018),cw); gloss=mix(gloss,.7,cw);
    alb=mix(alb,vec3(.05,.055,.06),cw*in_(abs(x-6.3)-.025)); em+=cw*vec3(1.,.8,.58)*.035*smoothstep(-2.4,-1.4,y);
    alb*=1.-.6*in_(abs(y+.86)-.008)*side; // roof seam
    alb=mix(alb,vec3(.56,.575,.58),smoothstep(-.80,-.62,y)*(1.-first*smoothstep(9.,6.,x))); // light grey roof
    float fr=pow(clamp(1.-dot(n,V),0.,1.),4.);
    vec3 lit=vec3(.15,.20,.255)*(.62+.45*n.y)+max(0.,dot(n,SUN))*vec3(.50,.25,.13)+max(0.,dot(n,normalize(vec3(-.35,.62,.70))))*vec3(.20,.24,.29);
    lit*=.55+.45*smoothstep(-4.9,-3.4,y);
    vec3 q=vec3(-9.,1.2,0.)-P; lit+=uTint*uFlow*(max(0.,dot(n,normalize(q)))*2.2/(5.+dot(q,q)));
    vec3 q2=vec3(1.,2.6,.5)-P; lit+=uTint*uFlow*(max(0.,dot(n,normalize(q2)))*2.2/(8.+dot(q2,q2)));
    lit+=vec3(1.,.72,.42)*.12*smoothstep(-3.4,-4.5,y);
    vec3 col=alb*lit+skyc(reflect(-V,n))*(gloss*.55+fr*.8)+em;
    gl_FragColor=vec4(clamp(col,0.,8.),1.); }` });

export function buildTrain(scene, U, calm) {
  const u = { uTime: U.uTime, uDist: U.uDist, uFlow: U.uFlow, uTint: { value: new T.Vector3(1, 1, 1) } }, g = new T.Group(); scene.add(g);
  { const c = document.createElement("canvas"); c.width = 256; c.height = 132; const x = c.getContext("2d"); x.beginPath(); x.roundRect(5, 5, 246, 122, 24); x.fillStyle = "#f6f6f6"; x.fill(); x.lineWidth = 12; x.strokeStyle = "#ec0016"; x.stroke(); x.fillStyle = "#ec0016"; x.font = "800 104px Helvetica, Arial, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("DB", 128, 71, 190); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; u.uDb = { value: t } }
  const body = paint(u); g.add(new T.Mesh(loft(0, CAR - .25, true), body)); g.add(new T.Mesh(loft(CAR + .3, CAR * 2 - .25), body), new T.Mesh(loft(CAR * 2 + .3, CAR * 3), body));
  const dark = new T.MeshStandardMaterial({ color: 0x0c1012, roughness: .7, metalness: .3 }), steel = new T.MeshStandardMaterial({ color: 0x59666b, roughness: .35, metalness: .6 });
  const put = (w, h, d, m, x, y, z) => { const b = new T.Mesh(new T.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); return b };
  for (const c of [1, 2]) put(1.2, 3.7, 2.9, dark, NOSE - CAR * c, -2.55, 0); // gangways
  const wheels = new T.InstancedMesh(new T.CylinderGeometry(.5, .5, .13, 32).rotateX(Math.PI / 2), steel, 24), M = new T.Matrix4(); let wi = 0;
  const BG = [5.6, 24.6, 35, 55, 65, 85], many = (geo, m, spots) => { const o = new T.InstancedMesh(geo, m, BG.length * spots.length); let k = 0; for (const d of BG) for (const [x, y, z] of spots) o.setMatrixAt(k++, M.makeTranslation(NOSE - d + x, y, z)); g.add(o) };
  for (const d of BG) for (const o of [-1.45, 1.45]) for (const z of [-.86, .86]) wheels.setMatrixAt(wi++, M.makeTranslation(NOSE - d + o, DECK + .56, z)); g.add(wheels);
  { const frame = new T.MeshStandardMaterial({ color: 0x23282a, roughness: .75, metalness: .25 }), ax = [-1.45, 1.45], zz = [-1.18, 1.18], pairs = ax.flatMap(x => zz.map(z => [x, z]));
    many(new RoundedBoxGeometry(3.7, .24, .2, 2, .07), frame, zz.map(z => [0, DECK + .80, z])); many(new T.BoxGeometry(.5, .22, 2.3), frame, [[0, DECK + .74, 0]]); // side frames and cross beam
    many(new RoundedBoxGeometry(.46, .42, .22, 2, .08), frame, pairs.map(([x, z]) => [x, DECK + .56, z])); // axle boxes
    many(new T.CylinderGeometry(.13, .13, .34, 12), steel, pairs.map(([x, z]) => [x * .76, DECK + 1.02, z])); many(new T.CylinderGeometry(.22, .25, .3, 16), dark, zz.map(z => [0, DECK + 1.04, z])); // springs
    many(new T.CylinderGeometry(.05, .05, 1.5, 8).rotateZ(Math.PI / 2 + .08), steel, zz.map(z => [.95, DECK + .98, z * 1.08])); // yaw dampers
    many(new T.CylinderGeometry(.09, .09, 1.7, 10).rotateX(Math.PI / 2), steel, ax.map(x => [x, DECK + .56, 0])); many(new T.CylinderGeometry(.33, .33, .1, 24).rotateX(Math.PI / 2), steel, ax.flatMap(x => [-.4, .4].map(z => [x, DECK + .56, z])));
    for (const [a, b] of [[8.6, 21.5], [38, 52], [68, 82]]) put(b - a, .34, 2.5, frame, NOSE - (a + b) / 2, FLOOR + .02, 0); // equipment under the floor
    const pl = new T.Mesh(new T.CylinderGeometry(1.0, .92, .3, 28, 1, false, 0, Math.PI), frame); pl.position.set(NOSE - 2.2, FLOOR + .02, 0); pl.scale.set(1.3, 1, 1); g.add(pl); } // snow plough
  // lettering
  const cv = document.createElement("canvas"); cv.width = 256; cv.height = 128; const cx = cv.getContext("2d"); cx.font = "800 112px Helvetica, Arial, sans-serif"; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillStyle = "#6f777d"; cx.fillText("ICE", 128, 68);
  const lt = new T.CanvasTexture(cv); lt.colorSpace = T.SRGBColorSpace; lt.anisotropy = 8; const lm = new T.MeshBasicMaterial({ map: lt, transparent: true, color: 0xa8a8a8, depthWrite: false });
  for (const s of [1, -1]) for (const d of [6.4]) { const l = new T.Mesh(new T.PlaneGeometry(1.4, .7), lm); l.position.set(NOSE - d, -2.93, s * (W + .012)); if (s < 0) l.rotation.y = Math.PI; g.add(l) }
  // mount for the Pi, roof gear, pantograph on the second car
  put(.9, .12, .7, dark, -17.2, ROOF + .04, 0); { const d = new T.Mesh(new T.SphereGeometry(.3, 20, 12, 0, 6.284, 0, 1.571), dark); d.scale.set(1.15, .9, .8); d.position.set(-17.2, ROOF + .08, 0); g.add(d) } // the train's own mobile antenna
  { const cover = new T.MeshStandardMaterial({ color: 0xa9adad, roughness: .6, metalness: .1 }), grille = new T.MeshStandardMaterial({ color: 0x1a1e1f, roughness: .8 }), fin = new T.InstancedMesh(new T.BoxGeometry(.05, .05, 1.0), cover, 60); let k = 0;
    for (const d of [21, 44.5, 54.5, 66, 80]) { const b = new T.Mesh(new RoundedBoxGeometry(4.6, .26, 1.9, 3, .12), cover); b.position.set(NOSE - d, ROOF - .02, 0); g.add(b); for (const o of [-1.2, 1.2]) { put(1.5, .03, 1.1, grille, NOSE - d + o, ROOF + .11, 0); for (let i = 0; i < 6; i++) fin.setMatrixAt(k++, M.makeTranslation(NOSE - d + o - .6 + i * .24, ROOF + .13, 0)) } } g.add(fin);
    for (const [d, h] of [[9.2, .32], [12.4, .22]]) { const a = new T.Mesh(new T.CylinderGeometry(.03, .11, h, 10), dark); a.position.set(NOSE - d, ROOF + h / 2 - .03, 0); a.scale.set(1.8, 1, .6); g.add(a) }
    for (const x of [-.7, .7]) for (const z of [-.5, .5]) { const c = new T.Mesh(new T.CylinderGeometry(.07, .09, .3, 12), new T.MeshStandardMaterial({ color: 0x6b3a28, roughness: .4 })); c.position.set(NOSE - 36 + x, ROOF + .1, z); g.add(c) } }
  // orange display beside the doors: train number and speed
  const sg = document.createElement("canvas"); sg.width = 384; sg.height = 72; const sx = sg.getContext("2d"), st = new T.CanvasTexture(sg); st.colorSpace = T.SRGBColorSpace; st.anisotropy = 8; let said = null;
  const sign = text => { if (text == said) return; said = text; sx.fillStyle = "#050505"; sx.fillRect(0, 0, 384, 72); sx.fillStyle = "#ff9a1f"; sx.font = "600 38px ui-monospace, monospace"; sx.textAlign = "center"; sx.textBaseline = "middle"; sx.fillText(text, 192, 38, 364); st.needsUpdate = true }; sign("ICE");
  { const m = new T.MeshBasicMaterial({ map: st }); for (const s of [1, -1]) for (const d of [9.75, 33]) { const l = new T.Mesh(new T.PlaneGeometry(1.15, .215), m); l.position.set(NOSE - d, -2.62, s * (W + .012)); if (s < 0) l.rotation.y = Math.PI; g.add(l) } }
  { const bar = (a, b, r = .045) => { const v = b.clone().sub(a), m = new T.Mesh(new T.CylinderGeometry(r, r, v.length(), 8), steel); m.position.copy(a).addScaledVector(v, .5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize()); g.add(m) }, V = (x, y, z) => new T.Vector3(NOSE - 36 + x, y, z);
    put(1.7, .1, 1.3, dark, NOSE - 36, ROOF + .28, 0); bar(V(.7, -.15, 0), V(-1, .75, 0), .07); bar(V(-1, .75, -.05), V(.45, 1.62, -.5)); bar(V(-1, .75, .05), V(.45, 1.62, .5)); bar(V(.45, 1.66, -.95), V(.45, 1.66, .95), .05) }
  // headlight beams
  const bm = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, vertexShader: `varying float k;varying vec3 n,v;void main(){k=uv.y;vec4 w=modelMatrix*vec4(position,1.);n=normalize(mat3(modelMatrix)*normal);v=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}`, fragmentShader: `precision highp float;varying float k;varying vec3 n,v;void main(){float e=pow(abs(dot(normalize(n),normalize(v))),2.);gl_FragColor=vec4(vec3(.62,.8,1.)*pow(clamp(k,0.,1.),2.6)*e*.09,1.);}` });
  for (const z of [-1, 1]) { const c = new T.Mesh(new T.CylinderGeometry(.12, 1.7, 15, 28, 1, true).translate(0, -7.5, 0).rotateZ(Math.PI / 2), bm); c.position.set(NOSE - .6, -2.62, z); c.rotation.set(0, z * -.02 + .05, -.075); c.renderOrder = 4; g.add(c) }

  // viaduct deck: a straight strip, with sleepers, rails and lamps rushing past
  { const A = -92, B = 62, S = 150, prof = [[-2.7, -.9], [-2.7, .34], [-2.45, .34], [-2.45, 0], [2.45, 0], [2.45, .34], [2.7, .34], [2.7, -.9], [1.2, -1.5], [-1.2, -1.5], [-2.7, -.9]], p = [], q = [], ix = [];
    for (let j = 0; j < prof.length - 1; j++) { const b = p.length / 3; for (let i = 0; i <= S; i++) { const x = A + (B - A) * i / S; for (const e of [prof[j], prof[j + 1]]) { p.push(x, DECK + e[1], e[0]); q.push(x, e[0], j) } if (i < S) { const o = b + i * 2; ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2) } } }
    const gg = new T.BufferGeometry(); gg.setAttribute("position", new T.Float32BufferAttribute(p, 3)); gg.setAttribute("q", new T.Float32BufferAttribute(q, 3)); gg.setIndex(ix); gg.computeVertexNormals();
    const m = new T.Mesh(gg, new T.ShaderMaterial({ uniforms: u, side: T.DoubleSide, transparent: true, vertexShader: `attribute vec3 q;varying vec3 Q,P,N;void main(){Q=q;P=position;N=normal;gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}`,
      fragmentShader: `precision highp float;varying vec3 Q,P,N;uniform float uDist,uFlow;uniform vec3 uTint;${LIGHT}${NOISE_GLSL}
      float ln(float d,float w){float f=max(fwidth(d),.002);return 1.-smoothstep(w-f,w+f,abs(d));}
      void main(){ vec3 n=normalize(N),V=normalize(cameraPosition-P);if(dot(n,V)<0.)n=-n; float s=Q.x+mod(uDist,720.); vec3 a=vec3(.24,.235,.22)*(.78+.3*ns(vec2(s*.35,P.y*2.+Q.y))+.16*ns(vec2(s*2.,P.y*6.))); a*=1.-.34*smoothstep(.55,.95,ns(vec2(s*1.7,P.y*.35)))*step(P.y,-5.05);
        vec3 em=vec3(0.); float top=step(2.5,Q.z)*step(Q.z,3.5);
        if(top>.5){ float w=fwidth(s),k=1.-smoothstep(.15,.5,w); a=vec3(.125,.122,.115)*(.8+.4*ns(vec2(s*2.4,Q.y*3.))); float sl=smoothstep(.2,.26,abs(fract(s/.72)-.5)); a=mix(a,mix(vec3(.15,.147,.14),vec3(.225,.22,.21),1.-sl),k*step(abs(Q.y),1.45));
          float r=ln(abs(Q.y)-.86,.05); a=mix(a,vec3(.35,.4,.42),r); em+=r*skyc(reflect(-V,n))*.8;
          float spill=exp(-pow((abs(Q.y)-2.)*1.7,2.))*smoothstep(-94.,-90.,P.x)*(1.-smoothstep(-6.,-2.5,P.x)); em+=vec3(1.,.66,.36)*.075*spill;
          em+=vec3(.5,.66,.85)*.17*(1.-smoothstep(0.,17.,P.x+1.5))*step(-1.5,P.x)*exp(-Q.y*Q.y*.35); }
        else { a*=1.-.3*ln(fract(s/9.)-.5,.006); float lamp=fract(s/12.)*12.-6.; if(Q.z<2.5||Q.z>4.5) em+=vec3(1.,.72,.4)*1.6*smoothstep(.12,.05,length(vec2(lamp,(P.y+${(-DECK - .12).toFixed(2)})*1.3)))+vec3(1.,.6,.3)*.045*exp(-lamp*lamp*.5); }
        vec3 lit=vec3(.15,.205,.27)*(.62+.42*n.y)+max(0.,dot(n,SUN))*vec3(.40,.20,.10)+max(0.,dot(n,normalize(vec3(-.35,.62,.70))))*vec3(.13,.16,.19); lit*=1.-.45*top*exp(-Q.y*Q.y*.28)*smoothstep(-1.,-3.,P.x);
        vec3 c=a*lit*1.35+em; float far=1.-smoothstep(20.,58.,P.x); gl_FragColor=vec4(c,far); }` }));
    m.renderOrder = 0; scene.add(m) }
  const pm = new T.MeshStandardMaterial({ color: 0x6e6d68, roughness: .95 }), NP = 9, NM = 5, piers = new T.InstancedMesh(new T.LatheGeometry([[1.25, -13], [.92, -4.2], [.9, -2.6], [1.02, -2.1], [1.5, -1.62], [1.5, -1.35]].map(p => new T.Vector2(p[0], p[1])), 20).scale(.72, 1, 1).translate(0, DECK, 0), pm, NP);
  const mast = []; const mastM = new T.MeshStandardMaterial({ color: 0x4b585d, roughness: .6, metalness: .4 });
  for (let i = 0; i < NM; i++) { const k = new T.Group(), b = (w, h, d, x, y, z) => { const o = new T.Mesh(new T.BoxGeometry(w, h, d), mastM); o.position.set(x, y, z); k.add(o); return o }; b(.16, 8.4, .16, 0, 4.2, -2.95); b(.06, .06, 3.2, 0, 7.5, -1.4); b(.05, .05, 2.6, 0, 6.85, -1.65); const st = b(.04, .04, 3.1, 0, 7.75, -1.5); st.rotation.x = -.22; scene.add(k); mast.push(k) }
  piers.frustumCulled = false; scene.add(piers);
  { const L = []; for (const [y, z] of [[1.42, 0], [2.6, 0]]) for (let i = 0; i < 60; i++) for (const e of [0, 1]) { const x = -92 + (i + e) * 2.3; L.push(x, y, z) } const w = new T.LineSegments(new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(L, 3)), new T.LineBasicMaterial({ color: 0x33454b, transparent: true, opacity: .55 })); w.frustumCulled = false; scene.add(w) }
  // slipstream
  { const n = 150, a = []; for (let i = 0; i < n; i++) { const an = Math.random() * 6.283, r = 2.6 + 4.5 * Math.random() ** 1.6, x = Math.random(), l = .6 + 2.4 * Math.random(); for (const e of [0, 1]) a.push(x, Math.sin(an) * r * .8 - 1.8, Math.cos(an) * r, e * l) }
    const gg = new T.BufferGeometry(); gg.setAttribute("position", new T.Float32BufferAttribute(new Float32Array(n * 6), 3)); gg.setAttribute("s", new T.Float32BufferAttribute(a, 4));
    const l = new T.LineSegments(gg, new T.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, blending: T.AdditiveBlending, vertexShader: `attribute vec4 s;uniform float uDist;varying float a;void main(){float x=fract(s.x-uDist*${(2.2 / 60).toFixed(4)});a=smoothstep(0.,.2,x)*(1.-smoothstep(.75,1.,x))*(s.w>0.?0.:1.);gl_Position=projectionMatrix*viewMatrix*vec4(-48.+x*60.+s.w,s.y,s.z,1.);}`, fragmentShader: `precision highp float;varying float a;void main(){gl_FragColor=vec4(vec3(.3,.42,.46)*a*.15,1.);}` }));
    l.frustumCulled = false; l.visible = !calm; scene.add(l) }
  const mod = (a, n) => ((a % n) + n) % n;
  return { group: g, sign, update(tint) {
    const s = U.uDist.value; u.uTint.value.set(...tint);
    for (let i = 0; i < NP; i++) { const x = 50 - mod(s + i * 16, NP * 16); piers.setMatrixAt(i, M.makeTranslation(x, 0, 0)) } piers.instanceMatrix.needsUpdate = true;
    mast.forEach((k, i) => { const x = 44 - mod(s + i * 27 + 9, NM * 27); k.position.set(x, DECK, 0) });
  } };
}
