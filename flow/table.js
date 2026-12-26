// The four-seat table inside the ICE. 1 unit = 10 cm, table top at y = 0, window towards -z, aisle towards +z.
import * as T from "three";
import { drawMap, nextStop, sign } from "./map.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
export const SCALE = .118, ANCHOR = new T.Vector3(-13.25, -2.36, 1.01), WIN = new T.Vector3(0, 4.75, -6.3);
const Y180 = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI);
export function portal(from, to) { // put the outside camera exactly where the inside one is, seen from the landscape
  const p = from.position; to.position.set(ANCHOR.x - p.x * SCALE, ANCHOR.y + p.y * SCALE, ANCHOR.z - p.z * SCALE); to.quaternion.copy(Y180).multiply(from.quaternion);
  to.fov = from.fov; to.aspect = from.aspect; to.updateProjectionMatrix();
}
export function unportal(from, to) { // and the way back: where the outside camera is, in table units
  const p = from.position; to.position.set((ANCHOR.x - p.x) / SCALE, (p.y - ANCHOR.y) / SCALE, (ANCHOR.z - p.z) / SCALE); to.quaternion.copy(Y180).multiply(from.quaternion);
  to.fov = from.fov; to.aspect = from.aspect; to.updateProjectionMatrix();
}
export const windowShape = () => new T.ShapeGeometry(rr(1.36, .84, .17), 10);
const V = (x, y, z) => new T.Vector3(x, y, z);
const mat = (c, r = .7, m = 0) => r >= .54 && !m ? new T.MeshLambertMaterial({ color: c }) : new T.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
function rr(w, h, r, hole) { const s = hole ? new T.Path() : new T.Shape(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2); s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5); return s }
const slab = (w, h, d, r, m, bevel = .03) => new T.Mesh(new T.ExtrudeGeometry(rr(w - bevel * 2, h - bevel * 2, r), { depth: d - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 10 }).translate(0, 0, -d / 2 + bevel), m);
const face = (w, h, r, m) => { const g = new T.ShapeGeometry(rr(w, h, r), 10), p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / w + .5, p.getY(i) / h + .5); return new T.Mesh(g, m) };
const screen = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return { c, x: c.getContext("2d"), t, m: new T.MeshBasicMaterial({ map: t }) } };

export function buildTable({ piModel, COL }) {
  const scene = new T.Scene(), add = (o, x = 0, y = 0, z = 0, p = scene) => { o.position.set(x, y, z); p.add(o); return o };
  const rb = (w, h, d, r, m) => new T.Mesh(new RoundedBoxGeometry(w, h, d, 4, r), m);
  /* coach */
  const cream = mat(0x8f918e, .85), wood = mat(0x84664a, .55), rubber = mat(0x101416, .6), metal = mat(0xa9b1b4, .35, .5);
  { const w = rr(72, 26, .1); w.holes = []; for (let i = -2; i <= 2; i++) { const h = rr(11.2, 7, 1.15, true), o = new T.Path(h.getPoints(12).map(p => new T.Vector2(p.x + i * 14.6, p.y + .75))); w.holes.push(o);
      const f = rr(11.9, 7.7, 1.45); f.holes.push(rr(11.1, 6.9, 1.12, true)); add(new T.Mesh(new T.ExtrudeGeometry(f, { depth: .3, bevelEnabled: false, curveSegments: 12 }), rubber), i * 14.6, WIN.y, -6.35);
      add(face(11.2, 7, 1.15, new T.MeshBasicMaterial({ color: 0xffc890, transparent: true, opacity: .022, depthWrite: false })), i * 14.6, WIN.y, -6.75); if (i < 2) add(rb(.9, 11, .35, .15, cream), i * 14.6 + 7.3, 4.6, -6.1) }
    add(new T.Mesh(new T.ExtrudeGeometry(w, { depth: .8, bevelEnabled: false, curveSegments: 12 }), cream), 0, 4, -7.1) }
  add(rb(72, 2.6, .5, .1, wood), 0, -1.6, -6); add(new T.Mesh(new T.BoxGeometry(72, .4, 34), mat(0x232c33, .95)), 0, -7.6, 9);
  add(new T.Mesh(new T.BoxGeometry(72, .5, 34), cream), 0, 17, 9); add(rb(72, .35, 4.6, .15, metal), 0, 12.2, -4);
  const strip = new T.MeshBasicMaterial({ color: new T.Color(1.5, 1.08, .66) }); add(new T.Mesh(new T.BoxGeometry(72, .08, .5), strip), 0, 11.98, -5.2); add(new T.Mesh(new T.BoxGeometry(72, .08, .6), strip), 0, 16.7, 6);
  add(new T.Mesh(new T.BoxGeometry(72, 26, .5), cream), 0, 4, 25); for (const x of [-36, 36]) add(new T.Mesh(new T.BoxGeometry(.5, 26, 34), mat(0x7d807d, .9)), x, 4, 9);
  // seats
  const cloth = mat(0x24446b, .95), cloth2 = mat(0x1a3150, .95), shell = mat(0x3b4247, .6), head = mat(0x8b979f, .8);
  const seat = (x, z, d) => { const g = new T.Group(); add(rb(5.2, 1.5, 4.7, .55, cloth), 0, -3.6, 0, g); const b = new T.Group(); add(rb(1.25, 8.4, 4.7, .55, cloth), 0, 4, 0, b); add(rb(.5, 7.2, 4.1, .24, cloth2), .58, 3.6, 0, b); add(rb(1.05, 2.1, 4.1, .5, head), .35, 7.4, 0, b); for (const s of [-1, 1]) add(rb(1.5, 1.9, .5, .24, head), .7, 7.4, s * 2.1, b); add(rb(.35, 9, 4.9, .17, shell), -.72, 3.9, 0, b); b.rotation.z = .13; add(b, -2.9, -3.8, 0, g);
    add(rb(3.6, .4, .55, .19, shell), -.4, -1.1, 2.45, g); add(rb(1.2, 3.4, 3.4, .2, shell), -.4, -5.8, 0, g); g.rotation.y = d < 0 ? Math.PI : 0; add(g, x, 0, z) };
  for (const z of [-3.55, 1.55]) { seat(-10.4, z, 1); seat(10.4, z, -1); seat(-19.7, z, -1); seat(19.7, z, 1); seat(-27, z, -1); seat(27, z, 1) }
  // across the aisle: more seats and dark windows, seen while flying in
  for (const x of [-19.7, -10.4, 10.4, 19.7]) for (const z of [18, 22.6]) seat(x, z, Math.abs(x) > 15 ? -Math.sign(x) * -1 : -Math.sign(x));
  { const pane = new T.MeshBasicMaterial({ color: 0x16303c }); for (let i = -2; i <= 2; i++) { add(rb(11.9, 7.7, .2, .09, rubber), i * 14.6, WIN.y, 24.7); const p = face(11, 6.8, 1.1, pane); p.rotation.y = Math.PI; add(p, i * 14.6, WIN.y, 24.55); if (i < 2) add(rb(.9, 11, .3, .1, cream), i * 14.6 + 7.3, 4.6, 24.6) }
    add(rb(72, 2.6, .4, .1, wood), 0, -1.6, 24.6); add(rb(72, .35, 4.6, .15, metal), 0, 12.2, 22.4); add(new T.Mesh(new T.BoxGeometry(72, .08, .5), strip), 0, 11.98, 23.6) }
  // table
  const top = mat(0x7d7265, .5); add(rb(9.3, .32, 10.6, .15, top), 0, -.16, -.75); add(rb(9.36, .14, 10.66, .06, shell), 0, -.2, -.75); add(rb(1.6, 7.4, 1.1, .2, shell), 0, -4, -4.4);

  /* us: simple figures, on purpose without faces */
  const people = [];
  const person = (side, cloth, skin, hair, bun) => {
    const g = new T.Group(), up = new T.Group(), C = mat(cloth, .92), S = mat(skin, .75), H = mat(hair, .9), J = mat(0x1d2733, .95);
    const tube = (pts, r, m, p = g) => { const t = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 26, r, 14), m); p.add(t); for (const e of [pts[0], pts[pts.length - 1]]) add(new T.Mesh(new T.SphereGeometry(r, 14, 10), m), e.x, e.y, e.z, p); return t };
    for (const s of [-1, 1]) tube([V(-10.9, -2.2, s * .95), V(-8, -1.85, s * 1.05), V(-6.3, -2, s * 1.1), V(-5.9, -4.4, s * 1.1), V(-5.9, -7, s * 1.1)], .72, J);
    const torso = new T.Mesh(new T.LatheGeometry([[0, -2.7], [1.35, -2.6], [1.62, -1.4], [1.55, 0], [1.72, 1.5], [1.62, 2.4], [1.05, 3.05], [.5, 3.3], [0, 3.32]].map(p => new T.Vector2(...p)), 32), C); torso.scale.set(.74, 1, 1.18); torso.rotation.z = -.12; add(torso, -10.55, .2, 0, up);
    const hood = new T.Mesh(new T.TorusGeometry(.78, .34, 12, 26), C); hood.rotation.set(Math.PI / 2, .35, 0); add(hood, -10.3, 3.3, 0, up);
    const hd = new T.Group(); add(new T.Mesh(new T.CylinderGeometry(.42, .5, 1.2, 16), S), -.1, -1.2, 0, hd); const sk = new T.Mesh(new T.LatheGeometry(new T.SplineCurve([[0, -1.2], [.36, -1.13], [.62, -.86], [.8, -.42], [.94, .1], [.92, .5], [.7, .84], [.36, 1.02], [0, 1.08]].map(p => new T.Vector2(...p))).getPoints(40), 36), S); sk.scale.set(.96, 1, .84); hd.add(sk); const nose = new T.Mesh(new T.SphereGeometry(.15, 14, 12), S); nose.scale.set(1, 1.3, .8); add(nose, .88, -.2, 0, hd);
    const cap = new T.Mesh(new T.SphereGeometry(1.06, 32, 24, 0, 6.284, 0, 1.66), H); cap.scale.set(1.03, 1.18, .94); cap.rotation.z = .85; add(cap, -.07, .1, 0, hd); if (bun) add(new T.Mesh(new T.SphereGeometry(.46, 20, 16), H), -.95, .75, 0, hd);
    for (const s of [-1, 1]) { const e = new T.Mesh(new T.SphereGeometry(.2, 12, 10), S); e.scale.set(.7, 1.1, .4); add(e, -.05, -.12, s * .8, hd) }
    hd.rotation.z = -.2; add(hd, -9.85, 5.05, 0, up); g.add(up);
    const hands = []; for (const s of [-1, 1]) { tube([V(-10.4, 2.6, s * 1.75), V(-9.6, .9, s * 2.15), V(-8.2, .28, s * 2.05), V(-6.2, .36, s * 1.35), V(-4.9, .42, s * .85)], .43, C); const h = new T.Mesh(new T.CapsuleGeometry(.24, .5, 6, 12), S); h.rotation.z = Math.PI / 2 - .12; add(h, -4.35, .4, s * .72, g); hands.push(h) }
    g.rotation.y = side > 0 ? Math.PI : 0; add(g, 0, 0, -3.3); people.push({ up, hd, hands, k: side });
  };
  person(-1, 0x2f6f73, 0xb98d72, 0x2a211c, false); person(1, 0xa64f35, 0xb98d72, 0x5a3b26, true);

  /* laptops */
  const alu = mat(0x8f989d, .35, .6), keys = mat(0x111518, .8), mini = screen(960, 600), wide = new T.WebGLRenderTarget(640, 400, { type: T.HalfFloatType, samples: 0, stencilBuffer: true });
  const lap = (side, m) => { const g = new T.Group(); add(rb(2.5, .15, 3.4, .06, alu), -3.3, .08, 0, g); add(rb(1.15, .03, 2.95, .01, keys), -2.95, .165, 0, g); add(rb(.62, .02, 1.05, .01, mat(0x7c858a, .4, .5)), -4.05, .16, 0, g); g.traverse(o => o.userData.link = side < 0 ? 4 : 5); const s = new T.Group(); add(rb(.08, 2.3, 3.4, .035, alu), 0, 1.15, 0, s); const f = face(3.22, 2.05, .06, m); f.rotation.y = -Math.PI / 2; add(f, -.052, 1.17, 0, s); s.rotation.z = -.3; add(s, -2.08, .12, 0, g); g.rotation.y = side > 0 ? Math.PI : 0; add(g, 0, 0, -3.3); return g };
  const lapL = lap(-1, mini.m), lapR = lap(1, new T.MeshBasicMaterial({ map: wide.texture }));

  /* the bonding kit */
  const PI = V(-.15, 0, 1.75), pi = piModel(); pi.scale.setScalar(.40); pi.rotation.y = -Math.PI / 2; add(pi, PI.x, .1, PI.z); // ports face the aisle
  add(rb(1.1, .06, 1.55, .03, mat(0x20282b, .7)), PI.x, .03, PI.z);
  const port = (z, y) => V(PI.x - z * .4, .1 + y * .4, PI.z + .74);
  const pPix = port(.74, .24), pIph = port(.02, .24), pEth = port(-.78, .32), pDon = port(.74, .5);
  const dongle = new T.Group(); add(rb(.2, .1, .62, .04, mat(0x15191b, .35)), 0, 0, .3, dongle); const dLed = add(new T.Mesh(new T.BoxGeometry(.05, .02, .08), new T.MeshBasicMaterial()), 0, .06, .45, dongle); add(dongle, pDon.x, pDon.y, pDon.z);
  const pGps = port(.02, .5), gps = new T.Group(); add(rb(.24, .13, .5, .05, mat(0x1b2023, .4)), 0, 0, .24, gps); const gLed = add(new T.Mesh(new T.BoxGeometry(.06, .02, .06), new T.MeshBasicMaterial()), 0, .07, .36, gps); add(gps, pGps.x, pGps.y, pGps.z); let gpsOn = null;
  const router = new T.Group(), ROUT = V(3.0, 0, 1.35); // ZTE MC801: white stadium-shaped tower, 182 x 124 x 70 mm
  { const white = mat(0xd4d8d8, .42), s = new T.Shape(); s.absarc(.27, 0, .35, -Math.PI / 2, Math.PI / 2); s.absarc(-.27, 0, .35, Math.PI / 2, Math.PI * 1.5); const b = new T.Mesh(new T.ExtrudeGeometry(s, { depth: 1.66, bevelSize: .07, bevelThickness: .07, bevelOffset: -.07, bevelSegments: 5, curveSegments: 24 }), white); b.rotation.x = -Math.PI / 2; add(b, 0, .1, 0, router);
    const f = new T.Mesh(b.geometry, mat(0x9ba3a5, .5)); f.scale.set(.93, .9, .05); f.rotation.x = -Math.PI / 2; add(f, 0, .01, 0, router);
    const logo = screen(256, 96); logo.x.fillStyle = "#6d7779"; logo.x.font = "700 66px system-ui, sans-serif"; logo.x.textAlign = "center"; logo.x.textBaseline = "middle"; logo.x.fillText("ZTE", 128, 50); logo.t.needsUpdate = true; logo.m.transparent = true; logo.m.color.setScalar(.8); add(new T.Mesh(new T.PlaneGeometry(.4, .15), logo.m), 0, 1.5, .353, router);
    router.leds = [0, 1, 2, 3].map(i => add(new T.Mesh(new T.CircleGeometry(.026, 14), new T.MeshBasicMaterial()), -.165 + i * .11, .52, .354, router)); router.scale.setScalar(1.28); router.rotation.y = -.12; add(router, ROUT.x, 0, ROUT.z) }
  const phone = (w, h, d, r, body, draw) => { const g = new T.Group(), sc = screen(360, Math.round(360 * h / w)); g.add(slab(w, h, d, r, body)); add(face(w - .05, h - .05, r - .02, mat(0x050607, .2)), 0, 0, d / 2 + .002, g); add(face(w - .1, h - .1, r - .04, sc.m), 0, 0, d / 2 + .004, g); g.rotation.order = "YXZ"; g.scale.setScalar(1.28); scene.add(g); return { g, sc, draw } };
  const pix = phone(.727, 1.521, .089, .13, mat(0x6e8fa6, .5)), iph = phone(.716, 1.476, .078, .135, mat(0x2a2d30, .35, .4));
  pix.g.position.set(-2.75, .07, .55); pix.g.rotation.set(-Math.PI / 2, .45, 0); iph.g.position.set(-2.9, .07, 3.0); iph.g.rotation.set(-Math.PI / 2, 1.0, 0);
  const foot = (p, h) => V(0, -h / 2 * 1.28, 0).applyEuler(p.g.rotation).add(p.g.position), pf = foot(pix, 1.53), jf = foot(iph, 1.49);
  const dirp = p => V(0, -1, 0).applyEuler(p.g.rotation);
  const cable = (pts, m, r = .042) => { const c = new T.CatmullRomCurve3(pts, false, "centripetal"); c.mesh = new T.Mesh(new T.TubeGeometry(c, 90, r, 10), m); scene.add(c.mesh); return c };
  const plug = (p, d, m, w = .13) => { const b = rb(w, .09, .32, .03, m); b.position.copy(p).addScaledVector(d, .14); b.lookAt(p.clone().addScaledVector(d, 3)); scene.add(b); return b };
  const wht = mat(0xdfe2e1, .5), blk = mat(0x14181a, .6), yel = mat(0x8f9aa0, .55), out = V(0, 0, 1);
  plug(pEth, out, yel, .2); const usbPix = [plug(pPix, out, blk, .16), plug(pf, dirp(pix), blk)], usbIph = [plug(pIph, out, wht, .16), plug(jf, dirp(iph), wht)];
  const more = [[3.7, 3.75, -.5], [.35, -1.75, .3]].map(([x, z, r]) => { const p = phone(.72, 1.5, .08, .13, mat(0x3a4046, .4, .3)); p.g.position.set(x, .07, z); p.g.rotation.set(-Math.PI / 2, r, 0); p.g.visible = false; return p }); // other phones on the hotspot
  const cPix = cable([pPix.clone().add(V(0, 0, .28)), V(pPix.x - .15, .1, 3.15), V(-1.35, .05, 3.0), V(-1.55, .05, 2.1), pf.clone().addScaledVector(dirp(pix), .6).setY(.06), pf.clone().addScaledVector(dirp(pix), .28)], blk);
  const cIph = cable([pIph.clone().add(V(0, 0, .28)), V(pIph.x + .05, .1, 3.35), V(-.55, .05, 4.05), V(-1.35, .05, 4.1), jf.clone().addScaledVector(dirp(iph), .5).setY(.06), jf.clone().addScaledVector(dirp(iph), .28)], wht);
  const cEth = cable([pEth.clone().add(V(0, 0, .28)), V(pEth.x + .1, .1, 3.3), V(1.35, .06, 3.75), V(2.35, .06, 3.1), V(4.15, .06, 2.4), V(4.25, .06, .9), V(3.3, .2, .45), V(3.0, .3, .92)], yel, .05);
  usbPix.push(cPix.mesh); usbIph.push(cIph.mesh);
  { const cup = new T.Mesh(new T.CylinderGeometry(.42, .31, 1.05, 28), mat(0xe9e4da, .8)); add(cup, 1.55, .53, -.35); add(new T.Mesh(new T.CylinderGeometry(.45, .45, .09, 28), blk), 1.55, 1.08, -.35); const sl = new T.Mesh(new T.CylinderGeometry(.402, .355, .42, 28), mat(0x8d2d25, .8)); add(sl, 1.55, .56, -.35) }

  { // soft contact shadows
    const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 4, 32, 32, 32); g.addColorStop(0, "rgba(0,0,0,.62)"); g.addColorStop(.55, "rgba(0,0,0,.34)"); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    const m = new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false });
    for (const [px, pz, w, h, r] of [[ROUT.x, ROUT.z + .05, 2.5, 1.7, .12], [PI.x, PI.z, 1.9, 2.4, 0], [pix.g.position.x, pix.g.position.z, 1.6, 2.7, -.45], [iph.g.position.x, iph.g.position.z, 1.6, 2.6, -1], [1.55, -.35, 1.3, 1.3, 0], [-3.3, -3.3, 3.7, 4.6, 0], [3.3, -3.3, 3.7, 4.6, 0]]) { const p = new T.Mesh(new T.PlaneGeometry(w, h), m); p.rotation.set(-Math.PI / 2, 0, -r); add(p, px, .012, pz) } }
  // the train's access point on the pillar: the stick talks to this, not to the server
  const AP = V(6.95, 6.1, -5.8), ap = new T.Group(); add(rb(1.25, 1.25, .26, .12, mat(0xd4d8d8, .42)), 0, 0, 0, ap); const ring = add(new T.Mesh(new T.RingGeometry(.25, .31, 32), new T.MeshBasicMaterial()), 0, 0, .135, ap); add(rb(.22, 6, .16, .05, shell), 0, 3.5, -.08, ap); add(ap, AP.x, AP.y, AP.z);
  // the passenger information screen on the other pillar
  const INFO = V(-7.3, 6.1, -5.8), board = new T.Group(), info = screen(512, 640); add(rb(2.5, 3.1, .22, .1, mat(0x14181a, .4)), 0, 0, 0, board); add(face(2.3, 2.875, .08, info.m), 0, 0, .118, board); info.m.color.setScalar(.85); add(board, INFO.x, INFO.y, INFO.z);
  /* light */
  const hemi = new T.HemisphereLight(0xf4efe6, 0x4a5560, 1.25); scene.add(hemi); const sun = new T.DirectionalLight(0xffecd2, 1.2); sun.position.set(5, 12, 11); scene.add(sun);
  const pl = (c, i, x, y, z, d = 40) => { const l = new T.PointLight(c, i, d); l.position.set(x, y, z); scene.add(l); return l };
  pl(0xffe2bf, 48, 0, 11.3, -2.5); const glow = pl(0xffffff, 0, 0, 3.6, -5.6, 14);

  /* where traffic flows in here: row -> curve. u = 0 at the Pi or laptop, 1 at the window */
  const bez = (a, b, c, d) => new T.CubicBezierCurve3(a, b, c, d), win = (x, y) => V(x, WIN.y + y, WIN.z - .5), rt = ROUT.clone().setY(2.3), pixT = pix.g.position.clone().setY(.15), iphT = iph.g.position.clone().setY(.15), dT = dongle.position.clone().add(V(0, .08, .5)), piT = PI.clone().setY(.35);
  const curves = { 4: cEth, 5: cPix, 6: cIph, 7: bez(rt, V(3, 5, 1), V(1.6, 5.4, -2.5), win(.52, 0)), 8: bez(dT, V(pDon.x + .3, 4.2, 3.2), V(3.6, 6.6, -1.5), AP.clone().add(V(0, 0, .16))), 13: new T.LineCurve3(AP.clone().add(V(0, .3, .12)), V(AP.x, 17, AP.z + .12)), 9: bez(pixT, V(-2.7, 3.2, .6), V(-1.4, 4.8, -2.8), win(-.21, 0)), 10: bez(iphT, V(-3, 3.8, 3), V(-1.8, 5.2, -1.8), win(-.62, 0)),
    14: bez(iphT, V(-2.7, 2.3, 3), V(-1.1, 2.3, 2.7), piT), 15: bez(pixT, V(-2.5, 2.1, .7), V(-1, 2.1, 1.3), piT), 16: bez(more[0].g.position.clone().setY(.15), V(3.4, 2.4, 3.8), V(1.2, 2.2, 3), piT), 17: bez(more[1].g.position.clone().setY(.15), V(.3, 1.8, -1.4), V(0, 1.8, .6), piT),
    11: bez(V(-2.9, .35, -3), V(-3.2, 2.8, -.6), V(-1.2, 2.4, 1.2), piT), 12: bez(V(2.9, .35, -3), V(3.2, 2.8, -.6), V(1, 2.4, 1.2), piT) };
  const spots = { eth0: V(ROUT.x, 2.75, ROUT.z), wlan1: dT.clone().add(V(.95, .28, .15)), ap: AP.clone().add(V(0, -1.05, 0)), android: pixT.clone().add(V(-.35, .55, -.55)), iphone: iphT.clone().add(V(.35, .1, 1.05)), pi: PI.clone().add(V(.62, .72, -.55)), lapL: V(-2.1, 2.85, -3.3), lapR: V(2.1, 2.85, -3.3), ex0: V(3.7, .2, 4.9), ex1: V(.35, .5, -2.9), gps: V(-.12, .05, 3.6) };
  const focusOn = { info: [INFO, V(.9, .3, 6)], eth0: [ROUT.clone().setY(1.1), V(1.6, 1.9, 6.2)], wlan1: [V(2.9, 3.0, -1.6), V(-1.3, 2.2, 10)], android: [pixT, V(-.2, 3.4, 3)], iphone: [iphT, V(.2, 3.2, 2.9)], lapL: [V(-1.75, 1.35, -3.3), V(-3.6, 1.5, .95)], lapR: [V(1.75, 1.35, -3.3), V(3.6, 1.5, .95)] };
  const hit = [[router, 0], [dongle, 1], [ap, 1], [pix.g, 2], [iph.g, 3], [pi, 1], [lapL, 4], [lapR, 5], [board, 6]].flatMap(([g, i]) => { const r = []; g.traverse(o => { if (o.isMesh) { o.userData.link = i; r.push(o) } }); return r });

  const fmt = b => b >= 1e6 ? (b / 1e6).toFixed(1) + " Mbps" : Math.round((b || 0) / 1e3) + " kbps", hist = [];
  const phoneScreen = (p, l, col, island, hs) => { if (!l.on && hs) { l = { on: true, down: hs.rate, note: "On the hotspot" }; col = "#3a5560" } const { x, c, t } = p.sc, W = c.width, H = c.height; const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#0b1418"); g.addColorStop(1, l.on ? col : "#1a2226"); x.fillStyle = g; x.fillRect(0, 0, W, H); x.fillStyle = "#000"; if (island) { x.beginPath(); x.roundRect(W / 2 - 55, 22, 110, 32, 16); x.fill() } else { x.beginPath(); x.arc(W / 2, 36, 12, 0, 7); x.fill() }
    x.textAlign = "center"; x.fillStyle = "#fff"; x.font = "300 84px system-ui, sans-serif"; x.fillText(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }), W / 2, 190); x.font = "500 30px system-ui, sans-serif"; x.fillText(l.note || (l.on ? "USB tethering on" : l.why), W / 2, H * .5); x.font = "600 50px system-ui, sans-serif"; x.fillText(l.on ? fmt(l.down) : "", W / 2, H * .5 + 66); t.needsUpdate = true };
  const km = v => v == null ? "–" : String(Math.round(v));
  function drawInfo(geo) {
    gps.visible = !!geo?.gps; gpsOn = geo?.gps?.fix;
    const { x, c, t } = info, W = c.width, a = geo?.train, b = geo?.gps; x.fillStyle = "#101c33"; x.fillRect(0, 0, W, c.height); x.textAlign = "left"; x.fillStyle = "#fff"; x.font = "700 60px system-ui, sans-serif"; x.fillText(a?.name || "ICE", 36, 88, W - 72); x.fillStyle = "#ec0016"; x.fillRect(36, 116, W - 72, 6);
    // like the real screens it alternates: speed, then the map
    if (Date.now() % 20000 > 10000 && (a?.lat != null || b?.lat != null)) { const n = nextStop(geo.past ? null : geo.trip); x.fillStyle = "#fff"; x.font = "600 38px system-ui, sans-serif"; x.fillText(n?.title || "Where we are", 36, 176, W - 72); x.fillStyle = "#a9b8d0"; x.font = "500 32px system-ui, sans-serif"; x.fillText(n?.sub || "", 36, 220, W - 72); drawMap(x, { x: 0, y: 246, w: W, h: 394, k: 2 }, geo); t.needsUpdate = true; return }
    const row = (y, label, o, none) => { x.fillStyle = "#a9b8d0"; x.font = "500 34px system-ui, sans-serif"; x.fillText(label, 36, y); x.fillStyle = "#fff"; x.font = "700 104px system-ui, sans-serif"; const s = km(o?.kmh); x.fillText(s, 36, y + 108); const w = x.measureText(s).width; x.font = "500 44px system-ui, sans-serif"; x.fillText("km/h", 54 + w, y + 108); x.fillStyle = "#d5deec"; x.font = "500 34px system-ui, sans-serif"; x.fillText(o?.near ? "Near " + o.near.name : none, 36, y + 162, W - 72); if (label == "The train says" && o?.kmh != null && geo.rail?.limit) { const m = geo.rail.limit; sign(x, W - 172, y + 2, 38, m); x.fillStyle = "#fff"; x.font = "600 40px system-ui, sans-serif"; x.fillText(Math.round(100 * o.kmh / m) + "%", W - 122, y + 16) } if (o?.lat != null) { x.fillStyle = "#a9b8d0"; x.font = "400 30px system-ui, sans-serif"; x.fillText(o.lat.toFixed(4) + ", " + o.lon.toFixed(4), 36, y + 202) } };
    row(180, "The train says", a, a ? "" : "No data"); row(420, "Our GPS module", b, b?.fix ? "" : b ? "No satellites yet" : "Not plugged in"); t.needsUpdate = true;
  }
  function draw(shown, names) {
    drawInfo(shown.geo);
    const { 14: hi, 15: hp, 16: a, 17: b } = shown.seats; phoneScreen(pix, shown.links[2], "#046b54", false, hp); phoneScreen(iph, shown.links[3], "#8a5c00", true, hi);
    // a phone that uses the hotspot is not on a cable
    usbPix.forEach(o => o.visible = shown.links[2].on || !hp); usbIph.forEach(o => o.visible = shown.links[3].on || !hi); [a, b].forEach((d, i) => { more[i].g.visible = !!d; if (d) phoneScreen(more[i], { on: false }, "", false, d) });
    hist.push(shown.links.map(l => l.down)); if (hist.length > 60) hist.shift();
    const { x, c, t } = mini, W = c.width, H = c.height; x.fillStyle = "#0d1316"; x.fillRect(0, 0, W, H); x.textAlign = "left"; x.fillStyle = "#e9f0ee"; x.font = "650 50px system-ui, sans-serif"; x.fillText(shown.title, 44, 84); x.font = "600 68px system-ui, sans-serif"; x.fillText(fmt(shown.links.reduce((a, l) => a + l.down, 0)), 44, 176);
    const mx = Math.max(1e5, ...hist.map(h => h.reduce((a, b) => a + b))) * 1.1, bw = (W - 88) / 60; hist.forEach((h, i) => { let y = 420; h.forEach((v, k) => { const q = v / mx * 215; x.fillStyle = COL[k]; x.fillRect(44 + (60 - hist.length + i) * bw, y - q, bw - 2, q); y -= q }) });
    shown.links.forEach((l, k) => { const X = 44 + k * 222; x.fillStyle = COL[k]; x.fillRect(X, 468, 18, 18); x.fillStyle = l.on ? "#e9f0ee" : "#7d8d90"; x.font = "500 25px system-ui, sans-serif"; x.fillText(names[k], X + 28, 486); x.font = "400 24px system-ui, sans-serif"; x.fillText(l.on ? fmt(l.down) : "Off", X + 28, 520) }); t.needsUpdate = true;
  }
  return { scene, hemi, curves, spots, focusOn, hit, wide, draw, drawInfo, pi, update(time, links, tint, f) {
    for (const p of people) { const s = p.k * 1.7; p.up.position.y = .035 * Math.sin(time * 1.5 + s); p.up.position.x = .03 * Math.sin(time * .37 + s); p.hd.rotation.y = .16 * Math.sin(time * .31 + s) + .1 * Math.sin(time * .83 + s * 2); p.hd.rotation.z = -.2 + .05 * Math.sin(time * .5 + s); const typing = Math.sin(time * .4 + s * 2) > -.35 ? 1 : 0; p.hands.forEach((h, i) => { h.position.y = .4 + typing * .06 * Math.abs(Math.sin(time * 9 + i * 1.9 + s)); h.position.x = -4.35 + typing * .05 * Math.sin(time * 4.3 + i * 2 + s) }) }
    const r = links[0], bl = Math.sin(time * 9) > -.3; router.leds.forEach((l, i) => l.material.color.set(r.on ? (i == 1 && !bl ? 0x15303a : 0x3fc4ff) : i == 3 ? 0x3fc4ff : 0x4a2020).multiplyScalar(r.on || i == 3 ? 1.8 : 1)); dLed.material.color.set(links[1].on && bl ? 0x55aaff : 0x10202c).multiplyScalar(2);
    gLed.material.color.set(gpsOn ? 0x35ff8a : 0xffa030).multiplyScalar((time * (gpsOn ? 1 : .5)) % 1 < .5 ? 2 : .15);
    ring.material.color.set(links[1].on ? 0xff7a30 : 0x3a2a22).multiplyScalar(links[1].on ? 1.6 : 1); glow.color.setRGB(...tint); glow.intensity = 26 * f;
  } };
}
