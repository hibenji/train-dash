import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { buildTrain } from "./ice.js";
import { loadMap, apart, drawMap, nextStop, whenTiles } from "./map.js";
import { buildWorld } from "./world.js";
import { buildTable, portal, unportal, windowShape, ANCHOR, SCALE } from "./table.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

const $ = s => document.querySelector(s);
const L = { eth0: "5G router", wlan1: "Train Wi-Fi", android: "Android", iphone: "iPhone" }, K = Object.keys(L);
const COL = ["#2f8dff", "#ff6a1f", "#00d2a4", "#ffb300"];
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const Q = new URLSearchParams(location.search);
const rate = b => b >= 1e6 ? (b / 1e6).toFixed(b >= 1e8 ? 0 : 1) + " Mbps" : Math.round((b || 0) / 1e3) + " kbps";
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x) };
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 };

/* ---------- routes: every path traffic can take, baked into one texture ---------- */
const N = 256, DEV0 = 4, NDEV = 8, FIL0 = 12, NFIL = 20, ROWS = 32;
const X0 = -13.25, XS = 5.2, X1 = 13, GAP = .33;
const TH = [80, 0, 180, 260].map(d => d * Math.PI / 180), FAN = [[5.9, .6], [7.3, -3], [2.1, -2.9], [1.25, .4]]; // all above the train roof
const routeData = new Float32Array(N * ROWS * 4), rowData = new Float32Array(ROWS * 3 * 4);
const tex = (d, w, h) => { const t = new T.DataTexture(d, w, h, T.RGBAFormat, T.FloatType); t.needsUpdate = true; return t };
const routeTex = tex(routeData, N, ROWS), rowTex = tex(rowData, 3, ROWS);
const ANT = [-17.2, .08, 0], UA = .13, US = (XS - X0) / (X1 - X0);
const SZ = -6; // the server stands beside the straight track, not on it
function linkPoint(k, u) { const p = linkPath(k, u); p[2] += SZ * ss(-5, 4.6, p[0]); return p }
function linkPath(k, u) {
  if (k == 1) { // train Wi-Fi: first a hop to the train's own antenna, and only from there to the server
    if (u < UA) { const q = u / UA, v = 1 - q, c = 3 * q * v, z = (a, b, d, e) => a * v ** 3 + c * v * b + c * q * d + e * q ** 3; return [z(X0, -13.5, -16.9, ANT[0]), z(-1.8, .9, 2.2, ANT[1]), z(1.72, 3.4, 1.3, ANT[2])] }
    const t = clamp((u - UA) / (US - UA)), x = u < US ? mix(ANT[0], XS, t) : mix(X0, X1, u), b = Math.pow(Math.max(0, Math.sin(Math.PI * t)), .8), r = .3 * ss(.75, 1, t), a = TH[k] + Math.max(0, x - XS) * 1.35;
    return [x, FAN[k][0] * b + Math.sin(a) * r + .1, FAN[k][1] * b * ss(0, .35, t) + Math.cos(a) * r];
  }
  const x = mix(X0, X1, u), s = clamp((x - X0) / (XS - X0)), b = Math.pow(Math.sin(Math.PI * s), .8), port = 0, wy = -1.9 * (1 - ss(0, .17, s)), wz = 1.72 + .5 * ss(0, .06, s), hold = 1 - ss(.1, .42, s);
  const r = .3 * ss(.75, 1, s), a = TH[k] + Math.max(0, x - XS) * 1.35;
  return [x + (k - 1.5) * .049 * (1 - ss(0, .22, s)), FAN[k][0] * b + Math.sin(a) * r + .1 + wy, FAN[k][1] * b * (1 - hold) + Math.cos(a) * r + port + wz * hold];
}
const fil = Array.from({ length: NFIL }, (_, i) => { // the internet end: strands unravel
  const y = 1 - 2 * (i + .5) / NFIL, a = i * 2.39996, r = Math.sqrt(1 - y * y), d = new T.Vector3(.55 + .75 * Math.abs(Math.cos(a) * r), y, Math.sin(a) * r).normalize();
  return d.multiplyScalar(4.6 + 2.6 * rnd());
});
function setRow(row, f) { for (let i = 0; i < N; i++) { const p = f(i / (N - 1)), o = (row * N + i) * 4; routeData[o] = p[0]; routeData[o + 1] = p[1]; routeData[o + 2] = p[2] } }
for (let k = 0; k < 4; k++) setRow(k, u => linkPoint(k, u));
for (let i = 0; i < NFIL; i++) { const a = linkPoint(i % 4, 1), e = fil[i]; setRow(FIL0 + i, u => { const v = 1 - u, c = 2 * u * v; return [a[0] * v * v + (X1 + 2.4) * c + (X1 + e.x) * u * u, a[1] * v * v + e.y * u * u, a[2] * v * v + SZ * c + (SZ + e.z) * u * u] }) }
/* ---------- renderer ---------- */
const canvas = $("#scene");
let renderer;
try { renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" }) }
catch (e) { document.body.classList.add("nogl"); throw e }
renderer.toneMapping = T.NeutralToneMapping; renderer.toneMappingExposure = 1;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(42, 1, .05, 400);
const composer = new EffectComposer(renderer, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, stencilBuffer: true, samples: Math.min(innerWidth, innerHeight) < 600 ? 0 : 2 })), passOut = new RenderPass(scene, cam), bloom = new UnrealBloomPass(new T.Vector2(256, 256), .62, .6, .4);
composer.addPass(passOut); composer.addPass(bloom); composer.addPass(new OutputPass());
const ctl = new OrbitControls(cam, canvas);
Object.assign(ctl, { enableDamping: true, dampingFactor: .06, minDistance: 3, maxDistance: 60, maxPolarAngle: 1.75, enablePan: false, rotateSpeed: .6 });

const U = { uRoute: { value: routeTex }, uRow: { value: rowTex }, uTime: { value: 0 }, uDist: { value: 0 }, uRes: { value: new T.Vector2(1, 1) }, uFlow: { value: 0 }, uK: { value: 1 } };
const GLSL = `
precision highp float; precision highp sampler2D;
uniform sampler2D uRoute,uRow; uniform float uTime; uniform vec2 uRes; uniform float uK;
vec4 rowv(float r,int c){return texelFetch(uRow,ivec2(c,int(r+.5)),0);}
vec3 route(float r,float u){
  float x=clamp(u,0.,1.)*${N - 1}.; int i=int(min(floor(x),${N - 2}.)),y=int(r+.5);
  vec3 p=mix(texelFetch(uRoute,ivec2(i,y),0).xyz,texelFetch(uRoute,ivec2(i+1,y),0).xyz,x-float(i));
  if(r<3.5){float s=clamp(u/${((XS - X0) / (X1 - X0)).toFixed(4)},0.,1.),w=sin(3.14159*s),k=rowv(r,2).w;
    p.y+=w*(k*(1.+.5*sin(9.42*s))+.14*sin(uTime*.6+r*2.1)); p.z+=w*(k*.4+.16*sin(uTime*.43+r*1.7));}
  return p;}
`;
const add = { transparent: true, depthWrite: false, blending: T.AdditiveBlending };

/* strands */
function makeStrands(U, scene) {
  const g = new T.InstancedBufferGeometry(), S = 220, R = 8, p = [], ix = [];
  for (let i = 0; i <= S; i++) for (let j = 0; j <= R; j++) p.push(i / S, Math.cos(j / R * 6.28318), Math.sin(j / R * 6.28318));
  for (let i = 0; i < S; i++) for (let j = 0; j < R; j++) { const a = i * (R + 1) + j, b = a + R + 1; ix.push(a, b, a + 1, b, b + 1, a + 1) }
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setIndex(ix);
  g.setAttribute("row", new T.InstancedBufferAttribute(new Float32Array(ROWS).map((_, i) => i), 1)); g.instanceCount = ROWS;
  const m = new T.Mesh(g, new T.ShaderMaterial({ uniforms: U, ...add, vertexShader: GLSL + `
    attribute float row; varying float vU,vF,vRow; varying vec4 vC; varying vec4 vD; varying vec3 vP;
    void main(){ vU=position.x; vRow=row; vC=rowv(row,1); vD=rowv(row,0); vP=rowv(row,2).xyz;
      vec3 c=route(row,vU),t=normalize(route(row,vU+.004)-route(row,vU-.004)),r=abs(t.y)>.92?vec3(1,0,0):vec3(0,1,0);
      vec3 a=normalize(cross(t,r)+vec3(0.,0.,1e-6)),b=cross(a,t),n=a*position.y+b*position.z; vec3 w=c+n*vP.x*(row<3.5?uK*mix(.3,1.,smoothstep(0.,.1,vU)):1.);
      vF=max(0.,dot(n,normalize(cameraPosition-w))); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
    fragmentShader: `precision highp float; varying float vU,vF,vRow; varying vec4 vC,vD; varying vec3 vP; uniform float uTime;
    uniform float uK; void main(){ if(vP.x<.001||(uK<.35&&vRow>.5&&vRow<1.5&&vU<.13))discard; float core=pow(max(vF,0.),1.6); vec3 c=vC.rgb;
      float w1=pow(.5+.5*sin((vU*3.-vD.w)*18.85),6.),w2=pow(.5+.5*sin((vU*3.+vD.z)*18.85),6.);
      float e=.1+.2*vD.x*w2+.12*vD.y*w1+.12*vD.x;
      if(vRow<3.5){ float g=vC.a*${GAP},d=abs(vU-.32)-g;
        if(d<0.){ if(fract(vU*64.)>.34)discard; c=vec3(.32,.4,.42); e=.3; }
        else e+=vC.a*(1.-step(.999,vC.a))*2.5*exp(-d*60.)+vC.a*.5*exp(-d*50.); }
      gl_FragColor=vec4(clamp(c*e*core*vP.z,0.,8.),1.); }` }));
  m.frustumCulled = false; m.renderOrder = 2; scene.add(m);
}

/* packets: comets stretched along their route */
function makePackets(U, scene, counts) {
  let packets;
  const small = Math.min(innerWidth, innerHeight) < 600, A = [], f = small ? .55 : 1;
  const put = (row, n, d) => { for (let i = 0; i < n * f; i++) A.push(row, rnd(), d, rnd(), rnd(), rnd(), rnd(), rnd()) };
  for (let r = 0; r < ROWS; r++) { const n = counts(r); put(r, n[0], -1); put(r, n[1], 1) }
  const g = new T.InstancedBufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const ib = new T.InstancedInterleavedBuffer(new Float32Array(A), 8);
  g.setAttribute("a", new T.InterleavedBufferAttribute(ib, 4, 0)); g.setAttribute("b", new T.InterleavedBufferAttribute(ib, 4, 4)); g.instanceCount = A.length / 8;
  packets = new T.Mesh(g, new T.ShaderMaterial({ uniforms: U, ...add, side: T.DoubleSide, vertexShader: GLSL + `
    attribute vec4 a,b; varying vec2 vQ; varying vec3 vC;
    void main(){ float row=a.x,d=a.z; vec4 A=rowv(row,0),C=rowv(row,1),P=rowv(row,2);
      float dens=d<0.?A.x:A.y, ph=d<0.?A.z:A.w, link=step(row,3.5);
      float f=fract(a.y+ph*(.82+.36*b.x)), u=d<0.?1.-f:f;
      vQ=position.xy; gl_Position=vec4(2.,2.,2.,1.); vC=vec3(0.);
      if(a.w>dens||P.x<.001)return;
      float g=C.a*${GAP}; if(link>.5&&abs(u-.32)<g)return; if(uK<.35&&row>.5&&row<1.5&&u<.13)return;
      float len=mix(.012,.035,b.y)*(row<3.5?1.:uK<.9?.9:4.)*(d<0.?1.:.7);
      float ang=b.z*6.283+u*9.,rad=sqrt(b.w)*(.06+P.x*2.5)*(row<3.5?mix(.22,1.,smoothstep(0.,.1,u)):.55)*uK;
      vec3 off=vec3(0.,cos(ang),sin(ang))*rad, h=route(row,u)+off, t=route(row,u-d*len)+off;
      float fade=smoothstep(0.,.03,f)*(1.-smoothstep(.96,1.,f)), lost=0.;
      if(d>0.&&link>.5&&b.x<P.y&&u>.3){ float q=(u-.3)*5.; h.y-=q*q*2.2; t.y-=max(0.,q-.12)*max(0.,q-.12)*2.2; fade*=clamp(1.4-q,0.,1.); lost=1.; }
      vec4 ha=projectionMatrix*viewMatrix*vec4(h,1.),ta=projectionMatrix*viewMatrix*vec4(t,1.);
      if(ha.w<.1||ta.w<.1)return;
      vec2 s=(ha.xy/ha.w-ta.xy/ta.w)*uRes; float l=length(s); vec2 dir=l>.01?s/l:vec2(1,0),nrm=vec2(-dir.y,dir.x);
      float px=(d<0.?.03:.02)*(.5+b.y*b.y*1.3)*uRes.y*2.2*uK/ha.w, thin=min(1.,px/1.3); px=clamp(px,1.3,uRes.y*.012);
      vec4 p=mix(ta,ha,position.y); p.xy+=(nrm*position.x*px+dir*(position.y*2.-1.)*px)/uRes*p.w; gl_Position=p;
      vec3 c=mix(C.rgb,vec3(1.),d<0.?.06:.45); c=mix(c,vec3(1.,.16,.12),lost);
      vC=c*fade*thin*P.z*(d<0.?.85:.5); }`,
    fragmentShader: `precision highp float; varying vec2 vQ; varying vec3 vC;
    void main(){ float w=max(0.,1.-vQ.x*vQ.x), t=clamp(vQ.y,0.,1.); gl_FragColor=vec4(clamp(vC*w*w*pow(t+.0001,2.2)*(1.-smoothstep(.86,1.,t)),0.,8.),1.); }` }));
  packets.frustumCulled = false; packets.renderOrder = 3; scene.add(packets);
}

makeStrands(U, scene); makePackets(U, scene, r => r < 4 ? [1250, 560] : r < FIL0 ? [0, 0] : [46, 22]);

buildWorld(scene, U, calm ? .7 : 12);

/* hardware */
scene.add(new T.HemisphereLight(0x9fbdd4, 0x23281f, 1.25));
const key = new T.DirectionalLight(0xffd9b8, 2.2); key.position.set(-6, 10, 8); scene.add(key);
const glowPi = new T.PointLight(0xffffff, 0, 9), glowSrv = new T.PointLight(0xffffff, 0, 12); glowPi.position.set(-13.2, -1.2, 3.6); glowSrv.position.set(3.4, .4, 0); scene.add(glowPi, glowSrv);
const mat = (c, r = .6, m = .1, e = 0) => new T.MeshStandardMaterial({ color: c, roughness: r, metalness: m, emissive: e ? c : 0, emissiveIntensity: e });
const box = (p, w, h, d, m, x = 0, y = 0, z = 0) => { const b = new T.Mesh(new T.BoxGeometry(w, h, d), m); b.position.set(x, y, z); p.add(b); return b };
let piLed;
function piModel() { // Raspberry Pi 4
  const pi = new T.Group();
  const pcb = mat(0x0f5a34, .55), metal = mat(0xb9c2c4, .35, .5), dark = mat(0x15191a, .5), gold = mat(0xd3a33c, .4, .5);
  box(pi, 3.4, .1, 2.24, pcb); box(pi, .85, .58, .62, metal, 1.36, .34, -.78); box(pi, .72, .62, .56, metal, 1.42, .36, .02); box(pi, .72, .62, .56, metal, 1.42, .36, .74);
  for (const z of [.02, .74]) for (const y of [.24, .5]) box(pi, .02, .17, .44, mat(0x1c62c4, .5, 0, .35), 1.79, y, z);
  box(pi, .02, .36, .42, dark, 1.79, .32, -.78);
  box(pi, .62, .1, .62, metal, -.28, .1, -.1); box(pi, .5, .08, .62, dark, .42, .09, -.1); box(pi, .42, .07, .42, dark, .62, .09, .62); box(pi, 2.1, .1, .22, dark, -.42, .1, -.96);
  const pins = new T.InstancedMesh(new T.BoxGeometry(.035, .24, .035), gold, 40), M = new T.Matrix4(); for (let i = 0; i < 40; i++) pins.setMatrixAt(i, M.makeTranslation(-1.41 + (i >> 1) * .104, .2, -1.01 + (i % 2) * .1)); pi.add(pins);
  box(pi, .3, .14, .36, metal, -1.2, .12, 1.0); box(pi, .26, .12, .3, metal, -.55, .11, 1.02); box(pi, .26, .12, .3, metal, 0, .11, 1.02);
  piLed = box(pi, .09, .05, .05, new T.MeshBasicMaterial({ color: 0x33ff66 }), -1.6, .08, .5);
  return pi;
}
const srv = new T.Group(); srv.position.set(6.2, 0, SZ); scene.add(srv);
const srvMat = new T.ShaderMaterial({ uniforms: U, vertexShader: `varying vec2 vUv;varying vec3 vN,vV;void main(){vUv=uv;vN=normal;vec4 w=modelMatrix*vec4(position,1.);vV=cameraPosition-w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
  side: T.DoubleSide, fragmentShader: `precision highp float;varying vec2 vUv;varying vec3 vN,vV;uniform float uTime,uFlow;float h(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}
  void main(){float fr=pow(clamp(1.-abs(dot(normalize(vN),normalize(vV))),0.,1.),3.);vec3 c=vec3(.012,.018,.022)+fr*vec3(.05,.09,.11)+max(0.,dot(vN,normalize(vec3(-.5,.7,.6))))*vec3(.022,.028,.03);
    if(abs(vN.y)<.5){vec2 g=vec2(vUv.x*16.,vUv.y*9.),i=floor(g),f=fract(g);float seam=1.-smoothstep(0.,.06,abs(f.y-.02));c*=1.-.7*seam;
      float on=step(1.-(.06+.75*uFlow),h(i+floor(uTime*(2.+9.*uFlow)+h(i)*7.)));float led=1.-smoothstep(.08,.16,length((f-vec2(.5,.5))*vec2(.55,1.)*1.4));
      float keep=step(.35,h(i*1.7+vec3(vN).xz));c+=led*keep*(on*mix(vec3(.12,.9,.62),vec3(1.,.72,.35),step(.82,h(i+3.)))*1.5+vec3(.01,.03,.03));}
    gl_FragColor=vec4(c,1.);}` });
{ const b = new T.Mesh(new T.BoxGeometry(2, 4.4, 2.6), srvMat); srv.add(b); srv.add(new T.LineSegments(new T.EdgesGeometry(b.geometry), new T.LineBasicMaterial({ color: 0x35515a }))) }

const tips = new T.Points(new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(fil.flatMap(e => [X1 + e.x, e.y, SZ + e.z]), 3)), new T.PointsMaterial({ color: 0xcfe6ea, size: .16, ...add })); scene.add(tips);

const train = buildTrain(scene, U, calm);

/* the table: its own scene, with the landscape showing through the window */
const table = buildTable({ piModel, COL }), cam2 = new T.PerspectiveCamera(46, 1, .05, 200), camP = new T.PerspectiveCamera(46, 1, .05, 400), camTv = new T.PerspectiveCamera(42, 1.6, .05, 400);
camTv.position.set(9.5, 1.6, 27); camTv.lookAt(-1.5, .2, 0);
const passIn = new RenderPass(table.scene, cam2); passIn.clear = false; passIn.clearDepth = true; passIn.enabled = false; composer.insertPass(passIn, 1);
const ctl2 = new OrbitControls(cam2, canvas); Object.assign(ctl2, { enableDamping: true, dampingFactor: .07, minDistance: 1.8, maxDistance: 16.5, minPolarAngle: .45, maxPolarAngle: 1.5, minAzimuthAngle: -.95, maxAzimuthAngle: .95, enablePan: false, rotateSpeed: .45, enabled: false });
const inRoute = new Float32Array(N * ROWS * 4), inRow = new Float32Array(ROWS * 12), U2 = { ...U, uRoute: { value: tex(inRoute, N, ROWS) }, uRow: { value: tex(inRow, 3, ROWS) }, uK: { value: .42 } };
for (const [row, c] of Object.entries(table.curves)) for (let i = 0; i < N; i++) { const p = c.getPoint(i / (N - 1)), o = (row * N + i) * 4; inRoute[o] = p.x; inRoute[o + 1] = p.y; inRoute[o + 2] = p.z }
makeStrands(U2, table.scene); makePackets(U2, table.scene, r => r >= 4 && r <= 6 ? [60, 30] : r > 6 && r < 11 ? [260, 120] : r == 13 ? [60, 30] : r > 10 && r < 18 ? [150, 80] : [0, 0]);
{ // a soft outline marks the window you can enter
  const p = []; for (let i = 0; i <= 48; i++) { const a = i / 48 * 6.2832, q = .34; p.push(ANCHOR.x + Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** q * .8, -1.82 + Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** q * .54, 1.77) }
  const l = new T.Line(new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(p, 3)), new T.LineBasicMaterial({ color: new T.Color(1.6, 1.6, 1.5) })); train.group.add(l); }

/* ---------- live data ---------- */
let S = null, H = [], view = null, demo = Q.has("demo"), fails = 0, prevDev = {}, devRate = {};
const cur = K.map((_, i) => ({ d: 0, u: 0, pd: rnd(), pu: rnd(), brk: 1, w: .02, rtt: 60, loss: 0, foc: 1, pl: 0, plA: 0, plT: 9, on: false, lit: 0 }));
let shown = { links: K.map(() => ({ down: 0, up: 0, rtt: null, on: false, loss: 0, why: "" })), devices: [], seats: {}, title: "Connecting…", sub: "" };
const why = (k, l) => S.config?.roles?.[k] == "off" ? "Turned off" : !l.present ? "Not plugged in" : !l.carrier ? "Not connected" : k == "wlan1" && S.login ? "Needs login" : "Can't reach the server";
let t0 = performance.now() / 1000;
function demoLinks() {
  const t = performance.now() / 1000 - t0, w = (a, b) => .62 + .38 * Math.sin(t / a + b) * Math.sin(t / (a * .37) + b * 2), cyc = t % 48;
  const off = [cyc > 30 && cyc < 37, cyc > 14 && cyc < 21, false, cyc > 40 && cyc < 45];
  return K.map((_, i) => { const o = off[i]; return { down: o ? 0 : [46e6, 8e6, 24e6, 15e6][i] * w(5 + i * 2, i), up: o ? 0 : [7e6, 1.5e6, 4e6, 3e6][i] * w(4 + i, i + 2), rtt: o ? null : [32, 95, 48, 58][i] * (.9 + .2 * w(3, i)), on: !o, loss: [0, 4, .5, 1][i], why: "Dropped out" } });
}
function refresh() {
  let links, title, sub, geo, devices = [];
  if (demo) { links = demoLinks(); devices = [{ name: "Laptop" }, { name: "Laptop 2" }].map((d, i) => ({ ...d, rate: [3e7, 2e7][i] })); title = "Demo traffic"; sub = "Made-up numbers. Turn off Demo to see your own."; const v = 180 + 24 * Math.sin(performance.now() / 9000); geo = { train: { name: "ICE", kmh: v }, gps: { fix: true, kmh: v + Math.sin(performance.now() / 700) }, rail: { limit: 230, next: { limit: 160, km: 7.4 } } } }
  else if (!S) return;
  else {
    const h = view != null && H.length ? H[Math.round(view * (H.length - 1))] : null;
    links = K.map(k => { const l = S.links[k]; return h ? { down: h.d[k], up: h.u[k], rtt: h.r[k], on: h.r[k] != null, loss: 0, why: "Not in use" } : { down: l.down, up: l.up, rtt: l.rtt, on: l.path == "active" || l.path == "standby", loss: l.loss || 0, why: why(k, l) } });
    const n = links.filter(l => l.on).length;
    const pos = p => p ? { lat: p[0], lon: p[1] } : {}, past = h ? H.slice(0, H.indexOf(h) + 1) : H;
    geo = h ? { past: true, train: h.v?.[0] != null ? { name: S.train?.name || "ICE", kmh: h.v[0], ...pos(h.p) } : null, gps: h.v?.[1] != null ? { fix: true, kmh: h.v[1], ...pos(h.g) } : null, rail: h.m ? { limit: h.m } : null } : { train: S.train, gps: S.gps, rail: S.rail };
    geo.cell = h ? h.c : S.router; geo.trip = S.trip; geo.trail = past.map(x => x.p || x.g).filter(Boolean);
    title = h ? "At " + new Date(h.t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : S.portal ? "Login mode: not bonded" : n > 1 ? `Bonded over ${n} links` : n ? `Online over ${K.map((k, i) => links[i].on && L[k]).filter(Boolean)[0]} only` : "No working link";
    sub = fails > 2 ? "No answer from the Pi. Retrying…" : "";
    const tot = links.reduce((a, l) => a + l.down + l.up, 0), D = (S.devices || []).slice(0, NDEV);
    devices = D.map(d => ({ name: d.name || d.ip || "Device", rate: h ? tot / D.length : devRate[d.mac] || 0 }));
  }
  // every hotspot device gets a place on our table: laptops, our own two phones, and up to two more
  const rest = [...devices], take = f => { const i = rest.findIndex(f); return i < 0 ? null : rest.splice(i, 1)[0] }, handheld = d => /phone|pixel|galaxy|android|pad/i.test(d.name);
  const seats = { 14: take(d => /iphone/i.test(d.name)), 15: take(d => /pixel/i.test(d.name)) || take(d => /android/i.test(d.name)), 11: take(d => !handheld(d)), 12: take(d => !handheld(d)), 16: take(() => true), 17: take(() => true) };
  shown = { links, devices, seats, title, sub, geo };
  whereAreWe(geo); mapCard(geo); if (!flight) table.draw(shown, K.map(k => L[k]));
  $("#title").textContent = title; $("#sub").textContent = sub; $("#sub").hidden = !sub;
  $("#down").textContent = rate(links.reduce((a, l) => a + l.down, 0)); $("#up").textContent = rate(links.reduce((a, l) => a + l.up, 0));
  links.forEach((l, i) => { chips[i].val.textContent = l.on ? rate(l.down) : l.why; chips[i].b.classList.toggle("off", !l.on) });
  panel();
}
whenTiles(() => repaint());
/* the map card */
let mapOn = innerWidth >= 1060, mapMode = "us", mapView = {}, seen = null, mapDue = 0, mapMs = 0, mapTouched = -1e9, skip = 0;
function mapCard(geo) {
  const on = mapOn && !demo && focus < 0, e = $("#map"); e.hidden = !on; document.body.classList.toggle("maps", on); $("#mapb").setAttribute("aria-pressed", mapOn && !demo); if (!on) return; $("#ml").hidden = !!seen && seen.z < 230;
  loadMap(refresh); const n = nextStop(geo.past ? null : geo.trip); $("#mt").textContent = n?.title || geo.train?.name || "Where we are"; $("#ms").textContent = n?.sub || ""; $("#ms").hidden = !n?.sub;
  $("#mg").textContent = geo.gps?.lat != null ? "Our GPS module" : geo.gps ? "Our GPS module (no signal yet)" : "Our GPS module (not plugged in)";
  { const c = geo.cell, p = c?.place, a = geo.gps?.lat != null ? geo.gps : geo.train?.lat != null ? geo.train : null, d = p && a && apart(a, p);
    $("#mw").hidden = !c?.tower; $("#mtow").disabled = !p || !a;
    if (c?.tower) $("#mwt").textContent = p ? `${c.operator || "4G"} tower ${d != null ? (d < .3 ? "less than 0.3 km away" : `about ${d < 10 ? d.toFixed(1) : Math.round(d)} km away`) : ""}${p.near ? `${d != null ? "," : ""} near ${p.near.name}` : ""}` : `${c.operator || "4G"} tower ${c.tower}: place not known` }
  paintMap();
}
function paintMap() {
  mapDue = 0; if ($("#map").hidden || !shown.geo) return;
  const c = $("#mapc"), r = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * r), h = Math.round(c.clientHeight * r); if (c.width != w || c.height != h) { c.width = w; c.height = h }
  const t0 = performance.now(); seen = drawMap(c.getContext("2d", { willReadFrequently: true }), { w, h, k: r, buttons: true, detail: true }, shown.geo, mapMode, mapView);
  mapMs = performance.now() - t0; $("#mus").setAttribute("aria-pressed", mapMode == "us"); $("#mfar").setAttribute("aria-pressed", mapMode == "trip"); $("#mtow").setAttribute("aria-pressed", mapMode == "tower");
}
const repaint = () => { mapDue ||= requestAnimationFrame(paintMap) }, setMap = (m, v) => { mapMode = m; mapView = v; mapTouched = performance.now(); repaint() };
/* moving around in the map: x and y are pixels from its middle */
const freeMap = (lat, lon, z) => setMap("free", { lat: clamp(lat, 45, 55.6), lon: clamp(lon, 5, 19.2), z });
function panMap(dx, dy) { if (seen) { freeMap(seen.lat + dy / seen.z, seen.lon - dx / seen.z / Math.cos(seen.lat * Math.PI / 180), seen.z); seen = { ...seen, ...mapView } } }
function zoomMap(f, x = 0, y = 0) {
  if (!seen) return; const z = clamp(seen.z * f, 70, 160000), q = 1 / seen.z - 1 / z;
  // while the map follows the train it keeps following; otherwise the spot under the pointer stays where it is
  if (mapMode == "us") setMap("us", { z }); else freeMap(seen.lat - y * q, seen.lon + x * q / Math.cos(seen.lat * Math.PI / 180), z);
  seen = { ...seen, ...mapView };
}
{ const c = $("#mapc"), P = new Map(), mid = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2] }, grip = () => { const a = [...P.values()]; return a.length > 1 ? [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2, Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1])] : [a[0][0], a[0][1], 0] }; let moved = 0;
  c.addEventListener("pointerdown", e => { if (e.button) return; c.setPointerCapture(e.pointerId); P.set(e.pointerId, mid(e)); moved = 0 });
  c.addEventListener("pointermove", e => { if (!P.has(e.pointerId)) return; const a = grip(); P.set(e.pointerId, mid(e)); const b = grip(), dx = b[0] - a[0], dy = b[1] - a[1]; moved += Math.hypot(dx, dy); if (a[2] > 10 && b[2] > 10) zoomMap(b[2] / a[2], b[0], b[1]); if ((dx || dy) && (mapMode == "free" || moved > (P.size > 1 ? 24 : 4))) panMap(dx, dy) });
  for (const n of ["pointerup", "pointercancel"]) c.addEventListener(n, e => P.delete(e.pointerId));
  c.addEventListener("wheel", e => { e.preventDefault(); zoomMap(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 33 : 1), -240, 240) * (e.ctrlKey ? .01 : .0022)), ...mid(e)) }, { passive: false });
  c.addEventListener("dblclick", e => zoomMap(2, ...mid(e)));
  c.addEventListener("keydown", e => { const m = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key]; if (m) panMap(...m); else if (e.key == "+" || e.key == "=") zoomMap(1.5); else if (e.key == "-") zoomMap(1 / 1.5); else return; e.preventDefault(); e.stopPropagation() }); }
$("#min").onclick = () => zoomMap(1.7); $("#mout").onclick = () => zoomMap(1 / 1.7); $("#mus").onclick = () => setMap("us", {}); $("#mfar").onclick = () => setMap("trip", {}); $("#mtow").onclick = () => setMap("tower", {});
$("#mapb").onclick = () => { if (demo) return toast("The map shows your real position. Turn off Demo to see it."); mapOn = !mapOn; if (mapOn && focus >= 0) setFocus(-1); refresh() };
$("#mbig").onclick = () => { $("#mbig").textContent = $("#map").classList.toggle("big") ? "Smaller" : "Bigger"; refresh() };
addEventListener("resize", () => refresh());
const kmh = v => v == null ? "–" : Math.round(v) + " km/h";
function whereAreWe({ train: a, gps: b, rail: r, past }) { // both answers side by side: the train's portal and our own GPS module
  $("#where").hidden = !a && !b;
  const put = (i, o, none) => { const at = o?.lat != null; $("#v" + i).textContent = kmh(o?.kmh); $("#n" + i).textContent = o?.near ? "Near " + o.near.name : none; $("#c" + i).textContent = at ? o.lat.toFixed(4) + ", " + o.lon.toFixed(4) : "" };
  put(0, a, a || past ? "" : "Not on a train's Wi-Fi"); put(1, b, past || b?.fix ? "" : b ? b.heard ? `Finding satellites (${b.heard} heard)` : "No satellite signal yet" : "Not plugged in");
  const v = a?.kmh ?? b?.kmh, m = r?.limit && v != null ? r.limit : null, pc = m && Math.round(100 * v / m);
  $("#lim").hidden = $("#meter").hidden = !m; if (m) { $("#sign").textContent = m; $("#share").textContent = `${pc}% of the limit`; $("#meter i").style.width = Math.min(100, pc) + "%" }
  $("#next").textContent = r?.tunnel ? "In " + (r.tunnel === 1 ? "a tunnel" : r.tunnel) : r?.next ? `${r.next.limit} km/h ${r.next.km ? "in " + r.next.km + " km" : "now"}` : "";
  train.sign((a?.name || "ICE") + (v == null ? "" : "  " + kmh(v)));
}
async function poll() {
  if (document.hidden) return;
  try {
    const g = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(6000) }); if (!r.ok) throw Error(); return r.json() };
    const s = await g("/api/state"); if (!s.ready) return;
    if (!H.length || s.last.t - H[H.length - 1].t > 5) H = await g("/api/history"); else if (s.last.t > H[H.length - 1].t) H.push(s.last);
    H = H.slice(-900);
    for (const d of s.devices || []) { const p = prevDev[d.mac], b = d.down + d.up; if (!p) prevDev[d.mac] = { b, t: s.now }; else if (b != p.b || s.now - p.t > 9) { devRate[d.mac] = Math.max(0, b - p.b) * 8 / Math.max(1, s.now - p.t); prevDev[d.mac] = { b, t: s.now } } }
    S = s; fails = 0;
  } catch (e) { fails++ }
  if (S || demo) refresh(); else if (fails > 1) { $("#title").textContent = "No answer from the Pi"; }
}

/* speed and position are pushed by the Pi; the regular poll above stays as a fallback */
let es = null;
function listen() {
  if (document.hidden) { es?.close(); es = null; return } if (es) return;
  es = new EventSource("/api/live");
  es.onmessage = e => { if (!S) return; const d = JSON.parse(e.data); S.train = d.train; S.gps = d.gps; S.rail = d.rail; if (demo || view != null || !shown.geo) return; Object.assign(shown.geo, d); whereAreWe(shown.geo); mapCard(shown.geo); if (!flight) table.drawInfo(shown.geo) };
  es.onerror = () => { if (es?.readyState == 2) { es = null; setTimeout(listen, 5000) } };
}
document.addEventListener("visibilitychange", listen);

/* ---------- interface ---------- */
let focus = -1, hover = -1, sound = false, ac = null;
const chips = K.map((k, i) => { const b = document.createElement("button"), s = document.createElement("i"), n = document.createElement("span"), v = document.createElement("b"); s.style.background = COL[i]; n.textContent = L[k]; v.textContent = "–"; b.append(s, n, v); b.setAttribute("aria-pressed", "false"); b.onclick = () => setFocus(focus == i ? -1 : i); $("#chips").append(b); return { b, val: v } });
const labels = [...K, "pi", "srv", "net"].map((k, i) => { const e = document.createElement("div"); e.className = "lab"; e.textContent = L[k] || { pi: "Our table", srv: "benjilious2", net: "Internet" }[k]; $("#labels").append(e); return e });

const inLab = Object.fromEntries(Object.entries({ eth0: "ZTE MC801", wlan1: "Wi-Fi stick", ap: "Train Wi-Fi", ant: "Train antenna", android: "Pixel 8a", iphone: "iPhone 15", pi: "Raspberry Pi", lapL: "Laptop", lapR: "Laptop", ex0: "Phone", ex1: "Phone", gps: "GPS module" }).map(([k, t]) => { const e = document.createElement("div"); e.className = "lab"; e.textContent = t; $("#labels").append(e); return [k, e] }));
function panel() {
  const p = $("#panel"); p.hidden = focus < 0; if (focus < 0) return void (shown.geo && mapCard(shown.geo)); const l = shown.links[focus];
  $("#pname").textContent = L[K[focus]]; $("#pstate").textContent = l.on ? "In use" : l.why;
  const tot = shown.links.reduce((a, x) => a + x.down, 0);
  const o = { Download: rate(l.down), Upload: rate(l.up), "Response time": l.rtt ? Math.round(l.rtt) + " ms" : "–", "Upload loss": l.on ? l.loss + "%" : "–", "Share of download": tot > 1e4 ? Math.round(100 * l.down / tot) + "%" : "–" };
  $("#map").hidden = true; $("#pdata").replaceChildren(...Object.entries(o).flatMap(([a, b]) => { const x = document.createElement("dt"), y = document.createElement("dd"); x.textContent = a; y.textContent = b; return [x, y] }));
}
function setFocus(i) { if (moving) return; if (ride) endRide(); focus = i; chips.forEach((c, j) => c.b.setAttribute("aria-pressed", j == i)); panel(); if (i >= 0 && inside) { const t = table.focusOn[K[i]][0].clone(), o = table.focusOn[K[i]][1], far = innerWidth < innerHeight ? 1.5 : 1; if (far > 1 && i == 1) t.setY(.6); fly(t.clone().addScaledVector(o, far), t, 1.4) } else if (i >= 0) { pluck(i, 1); const p = at(i, .42); fly(new T.Vector3(p.x - 2.5, p.y + (p.y > 0 ? 2.6 : 1.2), p.z + (p.z > -2 ? 12 : -12)), p, 1.6) } else home(1.6) }
const v3 = new T.Vector3();
function at(row, u, out = new T.Vector3()) { const x = clamp(u) * (N - 1), i = Math.min(Math.floor(x), N - 2), f = x - i, o = (row * N + i) * 4; return out.set(mix(routeData[o], routeData[o + 4], f), mix(routeData[o + 1], routeData[o + 5], f), mix(routeData[o + 2], routeData[o + 6], f)) }
function pluck(i, a) { const c = cur[i]; c.plA = a * .7; c.plT = 0; if (sound && ac) { const t = ac.currentTime, g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.16 * a, t + .006); g.gain.exponentialRampToValueAtTime(.0004, t + 2.4); g.connect(ac.destination); [1, 2.003, 3.01].forEach((m, j) => { const o = ac.createOscillator(), h = ac.createGain(); o.frequency.value = [196, 246.94, 293.66, 392][i] * m; o.type = "sine"; h.gain.value = [1, .35, .12][j]; o.connect(h).connect(g); o.start(t); o.stop(t + 2.5) }) } }
let tween = null, ride = null, idle = 0, inside = false, moving = false, armed = true, act = { cam, ctl }, flight = null;
let aim = false; ctl.minDistance = 1.2;
function fly(p, t, d) { tween = { p0: act.cam.position.clone(), t0: act.ctl.target.clone(), p, t: t.clone(), s: 0, d: calm ? .01 : d } }
function homePose() { const a = innerWidth / innerHeight; if (inside) return a < .85 ? [new T.Vector3(1.3, 7.6, 13.2), new T.Vector3(.95, 2.6, -.6)] : [new T.Vector3(1.7, 6.8, 13.2), new T.Vector3(.1, 2.1, -1.4)]; if (a < .85) { const k = clamp(.55 / a, .85, 1.6); return [new T.Vector3(13 * k, 7 * k, 38 * k), new T.Vector3(-8.6, -1.2, 0)] } const d = Math.max(33, 58 / a); return [new T.Vector3(.2 + d * .3, d * .15, d * .94), new T.Vector3(.2, -.3, 0)] }
function home(d) { const [p, t] = homePose(); fly(p, t, d) }
// Seen from outside, the coach is drawn only where our window is (stencil). Close up the window fills the screen,
// so switching to the inside view there changes nothing on screen: one continuous shot, no cut.
const WINP = new T.Vector3(-13.25, -1.82, 1.75), inMats = new Set(), hole = new T.Mesh(windowShape(), new T.ShaderMaterial({ uniforms: { uP: { value: 0 } }, colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilZPass: T.ReplaceStencilOp,
  vertexShader: "void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: "uniform float uP;void main(){if(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))>=uP)discard;gl_FragColor=vec4(1.);}" }));
hole.position.copy(WINP).setZ(1.762); hole.visible = false; train.group.add(hole);
table.scene.traverse(o => o.material && [].concat(o.material).forEach(m => { inMats.add(m); m.stencilRef = 1; m.stencilFunc = T.EqualStencilFunc; m.stencilWrite = true }));
let peek = false, warm = 0;
function swap(on) {
  armed = false; inside = on; act = on ? { cam: cam2, ctl: ctl2 } : { cam, ctl }; passOut.camera = on ? camP : cam; train.group.visible = !on; tween = null; inMats.forEach(m => m.stencilWrite = !on);
  document.body.classList.toggle("inside", on); $("#table").textContent = on ? "Leave table" : "Our table"; hover = -1;
}
function portalView() { // every frame: how much of the coach shows, and the look of the light on the way in
  const near = cam.position.distanceTo(WINP), front = cam.position.z > 1.8; peek = !inside && front && near < 10;
  if (peek) unportal(cam, cam2); hole.visible = peek; hole.material.uniforms.uP.value = 1 - ss(4.8, 7.5, near); passIn.enabled = inside || peek || warm == 1;
  const b = inside ? 1 : front ? 1 - ss(1, 7, near) : 0; U.uK.value = mix(1, .3, b); bloom.threshold = mix(.4, .8, b); bloom.strength = mix(.62, .5, b); table.hemi.intensity = mix(3.6, 1.25, ss(-13, 7, cam2.position.z));
}
const lookQ = (p, t) => new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(p, t, new T.Vector3(0, 1, 0))), D1 = .9;
function goTable(on, pose) {
  if (moving || on == inside) return Promise.resolve(); if (ride) { ride = null; document.body.classList.remove("riding"); $("#ride").textContent = "Ride a packet" }
  focus = -1; chips.forEach(c => c.b.setAttribute("aria-pressed", false)); panel(); moving = true; tween = null; hover = -1; ctl.enabled = ctl2.enabled = false;
  const was = inside; inside = on; const [p, t] = pose || homePose(); inside = was;
  const o = on ? { p: cam.position.clone(), q: cam.quaternion.clone(), f: cam.fov } : { p, q: lookQ(p, t), f: 42 }, i = on ? { p, q: lookQ(p, t), f: FOV2() } : { p: cam2.position.clone(), q: cam2.quaternion.clone(), f: cam2.fov };
  const off = o.p.clone().sub(WINP), d0 = off.length(), a = .55 * clamp(Math.log(d0 / D1) / 3.3, .1, 1), eu = new T.Euler().setFromQuaternion(i.q, "YXZ");
  return new Promise(done => { flight = { on, o, i, t, off: off.divideScalar(d0), d0, a, eu, s: 0, dur: calm ? .01 : (on ? 4.4 : 3.8) * (a + .45), done } });
}
const fd = new T.Vector3(), fq = new T.Quaternion(), fe = new T.Euler();
function fly2(dt) {
  const F = flight; F.s = Math.min(1, F.s + dt / F.dur); const h = F.s * F.s * (3 - 2 * F.s), e = F.on ? h : 1 - h;
  if (e < F.a) { // outside: straight at the window, slowing with distance so it grows evenly
    const s = e / F.a, k = ss(0, .75, s), d = D1 * (F.d0 / D1) ** (1 - s); fd.copy(F.off).lerp(v3.set(0, .02, 1), k); if (F.off.z < .3) fd.y += Math.sin(Math.PI * k) * .9; fd.normalize();
    cam.position.copy(WINP).addScaledVector(fd, d); fq.copy(lookQ(cam.position, WINP)); cam.quaternion.slerpQuaternions(F.o.q, fq, ss(0, .5, s)); cam.fov = mix(F.o.f, 42, k); cam.updateProjectionMatrix(); if (inside) swap(false);
  } else { // through the glass, over the table, turning round in the aisle
    const b = (e - F.a) / (1 - F.a), k = ss(.28, 1, b); cam2.position.set(F.i.p.x * b * b, mix(4.73, F.i.p.y, ss(.1, 1, b)), mix(-13.9, F.i.p.z, b));
    fe.set(mix(-.02, F.eu.x, k), mix(Math.PI, F.eu.y, k), 0, "YXZ"); cam2.quaternion.setFromEuler(fe); cam2.fov = mix(42, F.i.f, k); cam2.aspect = cam.aspect; cam2.updateProjectionMatrix();
    const now = cam2.position.z > -11.5; if (now != inside) swap(now); portal(cam2, inside ? camP : cam);
  }
  if (F.s >= 1) { flight = null; moving = false; idle = 0; act.ctl.target.copy(F.on ? F.t : F.t); ctl.enabled = !inside; ctl2.enabled = inside; F.done() }
}
$("#table").onclick = () => goTable(!inside);
function startRide() { if (moving) return; if (inside) return void goTable(false).then(startRide); let b = focus; if (b < 0 || !shown.links[b].on) { b = -1; shown.links.forEach((l, i) => { if (l.on && (b < 0 || l.down > shown.links[b].down)) b = i }) } if (b < 0) { toast("No link is in use to ride along."); return } focus = -1; chips.forEach(c => c.b.setAttribute("aria-pressed", false)); panel(); tween = null; ride = { row: b, s: 0, p: cam.position.clone(), q: cam.quaternion.clone() }; document.body.classList.add("riding"); $("#ride").textContent = "Stop ride"; toast(`Riding a packet over ${L[K[b]]}. Tap anywhere to stop.`) }
function endRide() { if (!ride) return; ride = null; document.body.classList.remove("riding"); $("#ride").textContent = "Ride a packet"; ctl.target.copy(at(0, .3)); cam.fov = 42; cam.updateProjectionMatrix(); home(2) }
function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(t.h); t.h = setTimeout(() => t.classList.remove("on"), 4500) }
$("#ride").onclick = e => { e.stopPropagation(); ride ? endRide() : startRide() };
const trainView = () => { if (moving) return; const n = innerWidth < innerHeight, p = n ? new T.Vector3(11, -1.4, 13) : new T.Vector3(7, -2.5, 6.2), t = new T.Vector3(-5, n ? -1.5 : -1.7, 0); if (inside) return void goTable(false, [p, t]); setFocus(-1); fly(p, t, 2.4) };
$("#train").onclick = trainView; $("#reset").onclick = () => setFocus(-1); $("#pclose").onclick = () => setFocus(-1);
const demoUI = () => { $("#demo").setAttribute("aria-pressed", demo); $("#time").classList.toggle("dis", demo); $("#slider").disabled = demo };
$("#demo").onclick = () => { demo = !demo; demoUI(); if (!demo && !S) { $("#title").textContent = "Connecting…"; $("#sub").hidden = true } refresh() }; demoUI();
$("#sound").onclick = e => { sound = !sound; ac ||= new AudioContext(); ac.resume(); e.target.setAttribute("aria-pressed", sound); if (sound) { pluck(0, .6); toast("Sweep across the strands to play them.") } };
$("#slider").oninput = e => { view = +e.target.value >= 1000 ? null : e.target.value / 1000; $("#live").setAttribute("aria-pressed", view == null); refresh() };
$("#live").onclick = () => { view = null; $("#slider").value = 1000; $("#live").setAttribute("aria-pressed", true); refresh() };
addEventListener("keydown", e => { if (e.key == "Escape") ride ? endRide() : focus < 0 && inside ? goTable(false) : setFocus(-1) });
let last = null, downAt = null;
const wv = new T.Vector3();
// pointer distance to our window on screen, 1 = its edge
function winHit(x, y) { wv.copy(WINP).project(cam); if (wv.z > 1) return 99; const R = Math.max(30, .62 * innerHeight / (2 * Math.tan(cam.fov * Math.PI / 360) * cam.position.distanceTo(WINP))), px = (wv.x * .5 + .5) * innerWidth, py = (.5 - wv.y * .5) * innerHeight; return Math.hypot(px - x, py - y) / R }
const ray = new T.Raycaster(), m2 = new T.Vector2();
function pick(x, y) { if (inside) { ray.setFromCamera(m2.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2), cam2); const h = ray.intersectObjects(table.hit, false)[0]; return h ? h.object.userData.link : -1 } let b = -1, bd = 20; for (let k = 0; k < 4; k++) for (let i = 1; i < 44; i++) { at(k, i / 68, v3).project(cam); if (v3.z > 1) continue; const d = Math.hypot((v3.x * .5 + .5) * innerWidth - x, (.5 - v3.y * .5) * innerHeight - y); if (d < bd) { bd = d; b = k } } return b }
canvas.addEventListener("pointermove", e => { idle = 0; if (e.buttons) aim = false; if (ride) return; const h = pick(e.clientX, e.clientY); if (h != hover) { const v = last ? Math.hypot(e.clientX - last[0], e.clientY - last[1]) : 5; if (h >= 0 && !e.buttons && !inside) pluck(h, clamp(v / 40, .25, 1)); hover = h; canvas.style.cursor = h >= 0 ? "pointer" : "grab" } last = [e.clientX, e.clientY] });
canvas.addEventListener("pointerdown", e => { idle = 0; downAt = [e.clientX, e.clientY]; if (ride) { endRide(); downAt = null } else if (!moving) tween = null });
canvas.addEventListener("pointerup", e => { if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return; const h = pick(e.clientX, e.clientY); if (!inside) { const r = labels[4].getBoundingClientRect(), c = 6; if (winHit(e.clientX, e.clientY) < 1 || (e.clientX > r.left - c && e.clientX < r.right + c && e.clientY > r.top - c && e.clientY < r.bottom + c)) return void goTable(true) } if (h > 3) { setFocus(-1); const [t, o] = table.focusOn[["lapL", "lapR", "info"][h - 4]]; fly(t.clone().addScaledVector(o, innerWidth < innerHeight ? 1.35 : 1), t, 1.6); return } if (h >= 0) setFocus(h); else if (focus >= 0) setFocus(-1); hover = -1 });
canvas.addEventListener("wheel", e => { idle = 0; if (moving) return; if (inside && e.deltaY > 0 && !tween && focus < 0 && cam2.position.distanceTo(ctl2.target) > 16.2) return void goTable(false); aim = !inside && e.deltaY < 0 && (aim || winHit(e.clientX, e.clientY) < 3); if (aim) ctl.target.lerp(WINP, .16); tween = null }, { passive: true });

let dpr = Math.min(devicePixelRatio || 1, 2);
const FOV2 = () => innerWidth < innerHeight ? 83 : 50;
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); composer.setPixelRatio(dpr); composer.setSize(w, h); U.uRes.value.set(w * dpr / 2, h * dpr / 2); cam.aspect = w / h; cam.updateProjectionMatrix(); cam2.aspect = w / h; cam2.fov = FOV2(); cam2.updateProjectionMatrix() }
addEventListener("resize", () => { resize(); if (focus < 0 && !ride) home(.6) }); resize();

/* ---------- frame ---------- */
const C = COL.map(c => new T.Color(c)), density = b => clamp(Math.log10(1 + b / 4e3) / Math.log10(1 + 6e7 / 4e3));
const setR = (r, c, a, b, d, e) => { const o = (r * 3 + c) * 4; rowData[o] = a; rowData[o + 1] = b; rowData[o + 2] = d; rowData[o + 3] = e };
function flows(dt) {
  let tot = 0, devD = 0; const ease = 1 - Math.exp(-dt * 2.2);
  cur.forEach((c, i) => {
    const l = shown.links[i], f = ride ? (ride.row == i ? 1 : .55) : focus < 0 ? (hover < 0 || hover > 3 || hover == i ? 1 : .6) : focus == i ? 1.15 : .22;
    c.d = mix(c.d, l.on ? density(l.down) : 0, ease); c.u = mix(c.u, l.on ? density(l.up) : 0, ease); c.foc = mix(c.foc, f, ease * 2 > 1 ? 1 : ease * 2);
    c.rtt = mix(c.rtt, l.rtt || c.rtt, ease); c.loss = mix(c.loss, clamp(l.loss / 100 * 2.5), ease);
    if (l.on && !c.on) { c.lit = 1; pluckSilent(i) } if (!l.on && c.on) pluckSilent(i); c.on = l.on; c.lit = Math.max(0, c.lit - dt * .8);
    c.brk = l.on ? Math.max(0, c.brk - dt * .9) : Math.min(1, c.brk + dt * 1.3);
    const trip = clamp(c.rtt / 2 * .15, 1.3, 9) * (calm ? 2.5 : 1); // one-way time, slowed 150x
    c.pd = (c.pd + dt / trip) % 1000; c.pu = (c.pu + dt / trip) % 1000;
    c.plT += dt; c.pl = c.plA * Math.exp(-2.4 * c.plT) * Math.cos(20 * c.plT);
    const w = .03 + .13 * Math.max(c.d, c.u * .7); c.w = mix(c.w, w, ease);
    setR(i, 0, c.d, c.u, c.pd, c.pu); const k = 1 + c.lit * 2; setR(i, 1, C[i].r * k, C[i].g * k, C[i].b * k, c.brk < .001 ? 0 : ss(0, 1, c.brk)); setR(i, 2, c.w, c.loss, c.foc, c.pl);
    tot += l.down + l.up; devD += c.d * .25;
  });
  const m = cur.reduce((a, c) => a + c.d + .001, 0), tint = [0, 1, 2].map(j => cur.reduce((a, c, i) => a + [C[i].r, C[i].g, C[i].b][j] * (c.d + .001), 0) / m), ph = U.uTime.value * .45, dim = focus >= 0 ? .4 : 1;
  for (let i = 0; i < NFIL; i++) { const c = cur[i % 4], r = FIL0 + i, k = c.brk > .5 ? .16 : 1; setR(r, 0, c.d, c.u, ph * .8 + i * .37, ph * .8 + i * .37); setR(r, 1, C[i % 4].r * k + (1 - k) * .05, C[i % 4].g * k + (1 - k) * .06, C[i % 4].b * k + (1 - k) * .07, 0); setR(r, 2, .012 + .02 * c.d, 0, Math.max(.3, c.foc), 0) }
  rowTex.needsUpdate = true; train.update(tint); const f = clamp(m / 4); U.uFlow.value = f;
  for (const g of [glowPi, glowSrv]) { g.color.setRGB(...tint); g.intensity = 14 * f }
  table.update(U.uTime.value, shown.links, tint, f);
  if (inside || peek || warm == 1) {
    const set = (r, d, u, pd, pu, c, w, z) => { let o = r * 12; inRow.set([d, u, pd, pu, c[0], c[1], c[2], 0, w, 0, z, 0], o) };
    cur.forEach((c, i) => { const col = [C[i].r, C[i].g, C[i].b], z = Math.max(.12, c.foc), on = c.brk < .5 ? 1 : 0, r = [7, 8, 9, 10][i]; set(r, c.d, c.u, c.pd * .8, c.pu * .8, col, on * (.012 + .05 * Math.max(c.d, c.u)), z); if (i == 1) set(13, c.d, c.u, c.pd * .8, c.pu * .8, col, on * (.02 + .05 * Math.max(c.d, c.u)), z); else set([4, 0, 5, 6][i], c.d, c.u, c.pu * 1.2, c.pd * 1.2, col, on * .055, z) });
    // laptops and phones -> Pi over the hotspot
    [11, 12, 14, 15, 16, 17].forEach((r, i) => { const d = shown.seats[r], q = d ? density(d.rate) : 0; set(r, q, q * .7, ph + i * .4, ph + i * .4, [.75, .9, .95], d ? .02 + .02 * q : 0, dim) });
    // on a cable the download runs from the gadget to the Pi, the same way as on its link
    U2.uRow.value.needsUpdate = true;
  }
  piLed.material.color.setRGB(.1, Math.sin(U.uTime.value * (4 + 20 * f)) > 0 ? 1.6 : .25, .2);
}
const pluckSilent = i => { cur[i].plA = .8; cur[i].plT = 0 };
const A = new T.Vector3(), B = new T.Vector3(), mtx = new T.Matrix4(), qt = new T.Quaternion(), UP = new T.Vector3(0, 1, 0);
function camera(dt) {
  if (flight) return fly2(dt);
  if (ride) {
    ride.s += dt / (calm ? 40 : 17); const s = Math.min(1, ride.s); if (s >= .985) return void goTable(true); // a packet's journey ends at the table
    // internet filament -> braid -> server -> link -> Pi
    const g = x => { x = clamp(x); return x < .14 ? at(FIL0 + ride.row, 1 - x / .14, new T.Vector3()) : at(ride.row, 1 - (x - .14) / .86, new T.Vector3()) };
    const e = s * .97; A.copy(g(e)); B.copy(g(e + .045)); const ap = ss(.8, .97, s); A.y += .5 * (1 - ap); B.y += .28 * (1 - ap); A.z += .75 * ap; if (ap > 0) B.lerp(v3.set(-13.25, -1.85, 1.5), ap); mtx.lookAt(A, B, UP); qt.setFromRotationMatrix(mtx);
    const k = ss(0, .09, s); cam.position.lerpVectors(ride.p, A, k); cam.quaternion.slerpQuaternions(ride.q, qt, k); cam.fov = mix(42, 74, k); cam.updateProjectionMatrix(); return;
  }
  if (tween) { tween.s = Math.min(1, tween.s + dt / tween.d); const k = tween.s < .5 ? 4 * tween.s ** 3 : 1 - (-2 * tween.s + 2) ** 3 / 2; act.cam.position.lerpVectors(tween.p0, tween.p, k); act.ctl.target.lerpVectors(tween.t0, tween.t, k); if (tween.s >= 1) tween = null }
  idle += dt; if (inside) { ctl2.maxAzimuthAngle = .95 + .5 * (1 - ss(5, 8, cam2.position.distanceTo(ctl2.target))); ctl2.minAzimuthAngle = -ctl2.maxAzimuthAngle; ctl2.update(dt); portal(cam2, camP); return }
  const near = cam.position.distanceTo(WINP); if (near > 7) armed = true; if (armed && !moving && !tween && !ride && near < 4.2 && cam.position.z > 1.9) goTable(true);
  ctl.autoRotate = !calm && idle > 6 && !tween; ctl.autoRotateSpeed = .35 * ss(6, 10, idle) * (Math.sin(U.uTime.value * .05) > 0 ? 1 : -1); ctl.update(dt);
}
function place(e, p, show, dy = 0) { v3.copy(p).project(act.cam); const ok = show && v3.z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05; e.style.opacity = ok ? 1 : 0; if (ok) e.style.transform = `translate(${((v3.x * .5 + .5) * innerWidth).toFixed(1)}px,${((.5 - v3.y * .5) * innerHeight + dy).toFixed(1)}px) translate(-50%,-50%)` }
const pAnt = new T.Vector3(-18.6, .55, 0), pPi = new T.Vector3(-13.25, -2.62, 1.9), pSrv = new T.Vector3(6.2, 2.9, SZ), pNet = new T.Vector3(X1 + 3.4, 6.2, SZ);
function overlay() {
  const r = !ride && !inside && !moving;
  for (const k in inLab) { const e = inLab[k], i = k == "ap" || k == "ant" ? 1 : K.indexOf(k); if (k == "ant") place(e, pAnt, r && (focus < 0 || focus == 1)); else place(e, table.spots[k], inside && !moving && (focus < 0 || i == focus) && (k != "ex0" || shown.seats[16]) && (k != "ex1" || shown.seats[17]) && (k != "gps" || shown.geo?.gps)); if (i >= 0) e.classList.toggle("off", !shown.links[i].on && !(k == "iphone" && shown.seats[14]) && !(k == "android" && shown.seats[15])) }
  if (inside) { [["lapL", 11], ["lapR", 12], ["ex0", 16], ["ex1", 17]].forEach(([k, i]) => { const n = shown.seats[i]?.name || "Laptop"; if (inLab[k].textContent != n) inLab[k].textContent = n }) }
  for (let k = 0; k < 4; k++) { at(k, .42, A); A.y += .55; place(labels[k], A, r && (focus < 0 || focus == k)); labels[k].classList.toggle("off", !shown.links[k].on) }
  place(labels[4], pPi, r); place(labels[5], pSrv, r); place(labels[6], pNet, r);

}
let pace = 1, tick = 0, prev = performance.now(), slow = 0, frames = 0, acc = 0;
function frame(now) {
  requestAnimationFrame(frame); const raw = (now - prev) / 1000, dt = clamp(raw, 0, .05); prev = now; U.uTime.value += dt;
  { const v = shown.geo ? shown.geo.train?.kmh ?? shown.geo.gps?.kmh : null, k = v == null ? 1 : Math.min(2.2, (v / 100) ** .7); pace += (k - pace) * (1 - Math.exp(-dt * .8)); U.uDist.value += dt * pace * (calm ? .7 : 12) } // the country passes at the real speed (a gentler scale, so it stays watchable)
  // draw the hidden coach once right after loading, so nothing has to be prepared when you fly in
  if (warm < 2 && (warm || ++tick > 3)) { warm++; tick = 0; table.scene.traverse(o => { if (warm == 1) { o.userData.fc = o.frustumCulled; o.frustumCulled = false } else o.frustumCulled = o.userData.fc }) }
  camera(dt); portalView(); flows(dt); overlay();
  if ((inside || peek || warm == 1) && !flight && tick++ % 6 == 0) { // the right laptop shows this very page, live
    const rx = U.uRes.value.x, ry = U.uRes.value.y, k = U.uK.value, tv = train.group.visible, hv = hole.visible; train.group.visible = true; hole.visible = false; U.uK.value = 1; U.uRes.value.set(360, 225); renderer.setRenderTarget(table.wide); renderer.clear(); renderer.render(scene, camTv); renderer.setRenderTarget(null); U.uRes.value.set(rx, ry); U.uK.value = k; train.group.visible = tv; hole.visible = hv;
  }
  // while the map is being moved it goes first: the scene behind it draws every fourth frame
  if (performance.now() - mapTouched < 150 && ++skip % 4) return;
  composer.render();
  // keep it smooth on phones: lower the resolution first, then drop the glow
  if (raw < .5) { acc += raw; if (++frames == 45) { const ms = acc / 45 * 1000; if (ms > 26 && !Q.has("hq")) { if (dpr > 1) { dpr = Math.max(1, dpr - .35); resize() } else if (++slow > 2 && ms > 34) bloom.enabled = false } else slow = 0; frames = 0; acc = 0 } }
}
{ const [p, t] = homePose(); if (calm || Q.has("still")) { cam.position.copy(p); ctl.target.copy(t) } else { cam.position.set(5.5, -3.9, 3.6); ctl.target.set(-4, -2.6, 0); fly(p, t, 5) } }
if (demo) refresh(); poll(); listen(); setInterval(poll, 2000); setInterval(() => demo && refresh(), 250); requestAnimationFrame(frame);
window.__flow = { map: () => ({ mode: mapMode, ms: mapMs, ...seen }), ctl, hole, flight: () => flight, peek: () => peek, passOut, passIn, bloom, table, composer, goTable, inside: () => inside, cam2, ctl2, trainView, setFocus, startRide, cam, ride: () => ride, dpr: () => dpr };
