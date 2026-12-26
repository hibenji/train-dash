// The map. Zoomed out it is offline: Natural Earth lines and GeoNames towns, served by the Pi. Zoomed in, detail comes from tiles.js.
import { drawTiles } from "./tiles.js";
const Q = 2000; // map units per degree
let M = null, asked = false, wide = null; // wide: all speed limits, thinned out, for when the exact tiles would be too many
const widths = new Map(); // measuring text is slow, so every name is measured once
export function loadMap(done) {
  if (asked) return; asked = true;
  fetch("/map.json").then(r => { if (!r.ok) throw 0; return r.json() }).then(d => {
    for (const k of ["rail", "border", "river", "lake", "coast", "urban"]) d[k] = unpack(d[k]);
    M = d; done();
  }).catch(() => { asked = false });
  fetch("/limits.json").then(r => { if (!r.ok) throw 0; return r.json() }).then(d => { wide = d.map(unpack); done() }).catch(() => {}); // the map works without it
}
const unpack = L => L.map(a => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < a.length; i += 2) { if (i) { a[i] += a[i - 2]; a[i + 1] += a[i - 1] } x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); y0 = Math.min(y0, a[i + 1]); y1 = Math.max(y1, a[i + 1]) } return { a, x0, y0, x1, y1 } });
/* tracks with their speed limits (OpenStreetMap, ODbL), in tiles of a tenth of a degree */
const tiles = new Map(), want = []; let onTile = null, asking = 0, due = 0;
export const whenTiles = f => { onTile = f };
const redraw = () => { due ||= setTimeout(() => { due = 0; onTile?.() }, 200) }; // once for many tiles
function tile(k) {
  let t = tiles.get(k); if (t) { tiles.delete(k); tiles.set(k, t); return t.ways }
  tiles.set(k, { ways: null }); want.push(k); if (tiles.size > 300) tiles.delete(tiles.keys().next().value); fetchTiles(); return null;
}
function fetchTiles() {
  while (asking < 6 && want.length) {
    const k = want.pop(), t = tiles.get(k); if (!t) continue; asking++;
    fetch("/rail/" + k).then(r => { if (!r.ok) throw 0; return r.json() }).then(d => {
      for (const w of d) { const g = w.g; for (let i = 2; i < g.length; i++) g[i] += g[i - 2]; w.v = Math.max(w.s || 0, w.f || 0, w.b || 0) }
      t.ways = d; redraw();
    }).catch(() => setTimeout(() => tiles.delete(k), 5000)).finally(() => { asking--; fetchTiles() });
  }
}
/* 4G towers (OpenCelliD, CC BY-SA), in tiles of the same size: [network, number, lat, lon] */
const mastTiles = new Map();
function masts(k) {
  if (mastTiles.has(k)) return mastTiles.get(k) || [];
  mastTiles.set(k, null); if (mastTiles.size > 600) mastTiles.delete(mastTiles.keys().next().value);
  fetch("/towers/" + k).then(r => { if (!r.ok) throw 0; return r.json() }).then(d => { mastTiles.set(k, d); redraw() }).catch(() => setTimeout(() => mastTiles.delete(k), 5000));
  return [];
}
const LIMITS = [[80, "#6d5a35"], [120, "#a37b2c"], [160, "#d79b22"], [200, "#ffc03d"], [999, "#fff0b8"]];
export function sign(c, x, y, r, v) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = "#fff"; c.fill(); c.lineWidth = r * .24; c.strokeStyle = "#e0202f"; c.beginPath(); c.arc(x, y, r * .88, 0, 7); c.stroke(); c.fillStyle = "#111"; c.font = `700 ${r * (v > 99 ? .74 : .92)}px system-ui, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(v, x, y + r * .06); c.textAlign = "left"; c.textBaseline = "alphabetic" }
export const TRAIN = "#ff3b4e", GPS = "#35e58a", TOWER = "#c3a6ff";
export const apart = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos(a.lat * Math.PI / 180)); // km
/* c: 2D context, box: where to draw, k: size of text and lines. mode: "us" follows the train, "trip" shows the whole route, "tower" the train and its 4G tower,
   "free" shows view.lat, view.lon; view.z is the zoom in pixels per degree. Returns what is shown, or nothing if it could not draw. */
export function drawMap(c, { x: bx = 0, y: by = 0, w, h, k = 1, buttons, detail }, { train, gps, trail = [], trip, rail, past, cell }, mode = "us", view = {}) {
  let far = mode == "trip";
  const stops = (trip?.stops || []).filter(s => s.lat != null), here = train?.lat != null ? train : gps?.lat != null ? gps : null, mast = cell?.place;
  if (mode == "tower" && !(mast && here)) mode = "us";
  c.save(); c.beginPath(); c.rect(bx, by, w, h); c.clip(); c.fillStyle = "#0d181c"; c.fillRect(bx, by, w, h);
  const note = t => { c.fillStyle = "#93a5a8"; c.font = `${14 * k}px system-ui, sans-serif`; c.textAlign = "center"; c.fillText(t, bx + w / 2, by + h / 2); c.restore() };
  if (!M) return note("Loading map…"); if (!here && mode != "free" && !(far && stops.length)) return note("No position yet");
  let la, lo, s; // centre in degrees, pixels per degree of latitude
  if (mode == "free") { la = view.lat; lo = view.lon; s = view.z * k; far = view.z < 230 }
  else if (far && stops.length > 1) { const A = stops.concat(here || []), a = A.map(p => p.lat), o = A.map(p => p.lon), a0 = Math.min(...a), a1 = Math.max(...a), o0 = Math.min(...o), o1 = Math.max(...o); la = (a0 + a1) / 2; lo = (o0 + o1) / 2; s = Math.min(h * .78 / Math.max(.2, a1 - a0), w * .76 / Math.max(.2, (o1 - o0) * Math.cos(la * Math.PI / 180))) }
  else if (mode == "tower") { la = (here.lat + mast.lat) / 2; lo = (here.lon + mast.lon) / 2; const q = Math.cos(la * Math.PI / 180); s = Math.min(24000 * k, h * .5 / Math.max(.004, Math.abs(here.lat - mast.lat)), w * .5 / Math.max(.004, Math.abs(here.lon - mast.lon) * q)); far = s / k < 230 }
  else { la = here.lat; lo = here.lon; s = view.z ? view.z * k : Math.max(w, h) / 380 * 520; far = s / k < 230 }
  const cx = Math.cos(la * Math.PI / 180), X = o => bx + w / 2 + (o - lo) * cx * s, Y = a => by + h / 2 - (a - la) * s, x0 = (lo - w / 2 / s / cx) * Q, x1 = (lo + w / 2 / s / cx) * Q, y0 = (la - h / 2 / s) * Q, y1 = (la + h / 2 / s) * Q;
  const trace = L => { c.beginPath(); for (const l of L) { if (l.x1 < x0 || l.x0 > x1 || l.y1 < y0 || l.y0 > y1) continue; const a = l.a; for (let i = 0; i < a.length; i += 2) c[i ? "lineTo" : "moveTo"](X(a[i] / Q), Y(a[i + 1] / Q)) } };
  const line = (L, col, wd, dash = []) => { trace(L); c.strokeStyle = col; c.lineWidth = wd * k; c.setLineDash(dash.map(d => d * k)); c.stroke(); c.setLineDash([]) };
  c.lineJoin = c.lineCap = "round"; trace(M.urban); c.fillStyle = "#213036"; c.fill("evenodd"); line(M.river, "#1f5273", 1.3); trace(M.lake); c.fillStyle = "#1f5273"; c.fill("evenodd"); line(M.coast, "#2c6a92", 1.2); line(M.rail, "#4a5d62", far ? .7 : 1.2);
  const fine = detail && s / k >= 1100 ? drawTiles(c, { X, Y, s, k, w, h, west: x0 / Q, east: x1 / Q, south: y0 / Q, north: y1 / Q, lat: la }, redraw) : null, close = fine ? Math.max(1, Math.min(2.2, s / k / 20000)) : 1;
  const t0 = Math.floor((la - h / 2 / s) * 10), t1 = Math.floor((la + h / 2 / s) * 10), o0 = Math.floor((lo - w / 2 / s / cx) * 10), o1 = Math.floor((lo + w / 2 / s / cx) * 10);
  const few = !far && (t1 - t0 + 1) * (o1 - o0 + 1) <= 130, got = []; let gaps = !few;
  if (few) for (let i = t0; i <= t1; i++) for (let j = o0; j <= o1; j++) { const t = tile(i * 1000 + j); if (t) got.push(t); else gaps = true }
  if (wide && gaps && s / k < 3000) wide.forEach((L, n) => line(L, LIMITS[n][1], Math.max(.6, Math.min(1, s / k / 300)) * (n > 2 ? 2 : 1.4)));
  if (few) {
    const by = LIMITS.map(() => []), done = new Set(); for (const t of got) for (const w of t) if (w.v && !done.has(w.i)) { done.add(w.i); by[LIMITS.findIndex(l => w.v <= l[0])].push(w.g) }
    by.forEach((L, n) => { c.beginPath(); for (const g of L) for (let i = 0; i < g.length; i += 2) c[i ? "lineTo" : "moveTo"](X(g[i + 1] / 1e5), Y(g[i] / 1e5)); c.strokeStyle = LIMITS[n][1]; c.lineWidth = (n > 2 ? 2 : 1.5) * close * k; c.stroke() });
  }
  if (!fine?.full) line(M.border, "#93a5a8", 1.1, [5, 4]);
  // towers of the network we are on
  if (!far && cell?.network && (t1 - t0 + 1) * (o1 - o0 + 1) <= 130) { const r = Math.min(4, 1 + s / k / 1500) * k; c.beginPath(); for (let i = t0; i <= t1; i++) for (let j = o0; j <= o1; j++) for (const m of masts(i * 1000 + j)) if (m[0] == cell.network && m[1] != cell.tower) { const x = X(m[3]), y = Y(m[2]); c.moveTo(x + r, y); c.arc(x, y, r, 0, 7) } c.fillStyle = "rgba(195,166,255,.6)"; c.fill() }
  // the trip: stops already passed are dim
  const cur = trip?.cur ?? 0, P = stops.map(p => [X(p.lon), Y(p.lat)]), path = (A, col, wd) => { if (A.length < 2) return; c.beginPath(); A.forEach((p, i) => c[i ? "lineTo" : "moveTo"](p[0], p[1])); c.strokeStyle = col; c.lineWidth = wd * k; c.stroke() };
  const n = stops.findIndex(p => p.i >= cur), at = here && [X(here.lon), Y(here.lat)];
  if (stops.length && at && n >= 0) { path([...P.slice(0, n), at], "rgba(233,240,238,.28)", 2); path([at, ...P.slice(n)], "rgba(233,240,238,.7)", 2) }
  path(trail.map(p => [X(p[1]), Y(p[0])]), "rgba(255,59,78,.75)", 3);
  const signs = [], taken = [[bx, by + h - (fine ? 42 : 30) * k, bx + w * .34, by + h], ...(fine ? [[bx, by + h - 16 * k, bx + w, by + h]] : [])], free = (a, b, u, v) => a > bx + 2 && u < bx + w - 2 && b > by + 2 && v < by + h - 2 && !taken.some(r => a < r[2] && u > r[0] && b < r[3] && v > r[1]);
  if (buttons) taken.push([bx + w - 50 * k, by, bx + w, by + 92 * k]);
  if (at) taken.push([at[0] - 11 * k, at[1] - 11 * k, at[0] + 11 * k, at[1] + 11 * k]);
  // our limit beside the train, and a sign at each place ahead where it changes
  if (!far && rail && !past) { const S = []; if (at && rail.limit) S.push([at[0], at[1], rail.limit, 11]); for (const p of (rail.profile || []).slice(1)) if (p[1]) S.push([X(p[3]), Y(p[2]), p[1], 8]);
    let lx = 1e9, ly = 0; for (const [x, y, v, r0] of S) { if (Math.hypot(x - lx, y - ly) < 30 * k) continue; lx = x; ly = y; const r = r0 * k; for (const [a, b] of [[x + r + 9 * k, y - r - 5 * k], [x - r - 9 * k, y - r - 5 * k], [x + r + 9 * k, y + r + 5 * k], [x - r - 9 * k, y + r + 5 * k]]) if (free(a - r, b - r, a + r, b + r)) { taken.push([a - r, b - r, a + r, b + r]); signs.push([a, b, r, v]); break } } }
  const label = (t, x, y, col, size, bold) => { c.font = `${bold ? 600 : 400} ${size * k}px system-ui, sans-serif`; const id = c.font + t; let tw = widths.get(id); if (tw == null) widths.set(id, tw = c.measureText(t).width); const th = size * k; for (const [a, b] of [[x + 7 * k, y - th / 2], [x - 7 * k - tw, y - th / 2], [x - tw / 2, y - th - 6 * k], [x - tw / 2, y + 6 * k]]) if (free(a - 2, b - 1, a + tw + 2, b + th + 1)) { taken.push([a - 4 * k, b - 2 * k, a + tw + 4 * k, b + th + 2 * k]); c.textAlign = "left"; c.textBaseline = "top"; c.lineWidth = 3 * k; c.strokeStyle = "#0d181c"; c.strokeText(t, a, b); c.fillStyle = col; c.fillText(t, a, b); return true } return false };
  stops.forEach((p, i) => { c.beginPath(); c.arc(P[i][0], P[i][1], (p.i == cur ? 4.5 : 3) * k, 0, 7); c.fillStyle = "#0d181c"; c.fill(); c.strokeStyle = p.i < cur ? "#7d8d90" : "#fff"; c.lineWidth = 1.8 * k; c.stroke() });
  [...stops.keys()].sort((a, b) => (stops[b].i == cur) - (stops[a].i == cur) || (b == stops.length - 1) - (a == stops.length - 1) || (/Hbf/.test(stops[b].name)) - (/Hbf/.test(stops[a].name)) || a - b).forEach(i => label(stops[i].name.replace(/ Hbf$/, ""), P[i][0], P[i][1], stops[i].i < cur ? "#a9b8ba" : "#fff", 12, stops[i].i == cur));
  if (fine?.full) {
    let m = 0; const had = new Set(stops.map(p => p.name)); for (const p of fine.places) { if (m > 5 + w * h / k / k / 9000) break; if (had.has(p.t) || !free(p.x, p.y, p.x + 1, p.y + 1)) continue; if (label(p.t, p.x, p.y, /city|town/.test(p.c) ? "#dfe8e6" : "#a9b8ba", /city|town/.test(p.c) ? 13 : 11)) { m++; had.add(p.t) } }
    // street names lie along the street
    c.font = `400 ${10.5 * k}px system-ui, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; m = 0;
    for (const r of fine.roads) { if (m > 40) break; if (had.has(r.t)) continue; let tw = widths.get(c.font + r.t); if (tw == null) widths.set(c.font + r.t, tw = c.measureText(r.t).width); if (r.l < tw * .75) continue; const a = Math.abs(Math.cos(r.turn)), b = Math.abs(Math.sin(r.turn)), u = (tw * a + 12 * k * b) / 2, v = (tw * b + 12 * k * a) / 2; if (!free(r.x - u, r.y - v, r.x + u, r.y + v)) continue;
      taken.push([r.x - u, r.y - v, r.x + u, r.y + v]); had.add(r.t); m++; c.save(); c.translate(r.x, r.y); c.rotate(Math.cos(r.turn) < 0 ? r.turn + Math.PI : r.turn); c.lineWidth = 3 * k; c.strokeStyle = "#101c20"; c.strokeText(r.t, 0, 0); c.fillStyle = "#9fb0b3"; c.fillText(r.t, 0, 0); c.restore() }
  } else if (mode != "trip") { let m = 0, tries = 0; const most = 5 + w * h / k / k / 16000; for (const [t, o, a, pop] of M.town) { if (m > most || tries > 160) break; if (o < x0 || o > x1 || a < y0 || a > y1 || stops.some(p => Math.abs(p.lat * Q - a) < 60 && Math.abs(p.lon * Q - o) < 90)) continue; tries++; const x = X(o / Q), y = Y(a / Q); if (!free(x, y, x + 1, y + 1)) continue; if (label(t, x, y, "#93a5a8", 11)) { m++; c.beginPath(); c.arc(x, y, 1.8 * k, 0, 7); c.fillStyle = "#93a5a8"; c.fill() } } }
  // the tower in use: where it probably stands, and a line to it from the train
  if (mast) { const x = X(mast.lon), y = Y(mast.lat), R = mast.rough / 111200 * s; c.strokeStyle = c.fillStyle = TOWER;
    if (R > 9 * k) { c.globalAlpha = .13; c.beginPath(); c.arc(x, y, R, 0, 7); c.fill(); c.globalAlpha = 1 }
    if (at) { c.beginPath(); c.moveTo(...at); c.lineTo(x, y); c.lineWidth = 1.8 * k; c.setLineDash([5 * k, 5 * k]); c.stroke(); c.setLineDash([]) }
    c.beginPath(); c.moveTo(x - 4 * k, y + 7 * k); c.lineTo(x, y - 4 * k); c.lineTo(x + 4 * k, y + 7 * k); c.moveTo(x - 2.4 * k, y + 3 * k); c.lineTo(x + 2.4 * k, y + 3 * k);
    for (const r of [4.5, 8]) { c.moveTo(x + r * k * Math.cos(.7), y - 5 * k + r * k * Math.sin(.7)); c.arc(x, y - 5 * k, r * k, .7, -.7, true); c.moveTo(x - r * k * Math.cos(.7), y - 5 * k - r * k * Math.sin(.7)); c.arc(x, y - 5 * k, r * k, Math.PI + .7, Math.PI - .7, true) }
    c.strokeStyle = "#0d181c"; c.lineWidth = 5 * k; c.stroke(); c.strokeStyle = TOWER; c.lineWidth = 1.9 * k; c.stroke(); c.beginPath(); c.arc(x, y - 5 * k, 2 * k, 0, 7); c.fill() }
  // both positions: a filled dot for the train's own answer, a ring for our module, so you see both even on top of each other
  if (train?.lat != null) { c.beginPath(); c.arc(X(train.lon), Y(train.lat), 5.5 * k, 0, 7); c.fillStyle = TRAIN; c.fill(); c.lineWidth = 1.6 * k; c.strokeStyle = "#fff"; c.stroke() }
  if (gps?.lat != null) { c.beginPath(); c.arc(X(gps.lon), Y(gps.lat), 9.5 * k, 0, 7); c.lineWidth = 2.6 * k; c.strokeStyle = GPS; c.stroke() }
  for (const a of signs) sign(c, ...a);
  { const px = s / 111.2, km = [.01, .02, .05, .1, .2, .5, 1, 2, 5, 10, 20, 50, 100, 200].filter(v => v * px < w * .3).pop() || .01, a = bx + 10 * k, b = by + h - (fine ? 21 : 9) * k; c.strokeStyle = c.fillStyle = "#b4c4c6"; c.lineWidth = 1.5 * k; c.beginPath(); c.moveTo(a, b - 4 * k); c.lineTo(a, b); c.lineTo(a + km * px, b); c.lineTo(a + km * px, b - 4 * k); c.stroke(); c.font = `${11 * k}px system-ui, sans-serif`; c.textAlign = "left"; c.textBaseline = "alphabetic"; c.fillText(km < 1 ? Math.round(km * 1000) + " m" : km + " km", a + 5 * k, b - 5 * k) }
  if (fine) { const t = "OpenFreeMap © OpenMapTiles  Data from OpenStreetMap"; c.font = `${8.5 * k}px system-ui, sans-serif`; c.textAlign = "right"; c.textBaseline = "alphabetic"; c.lineWidth = 2.5 * k; c.strokeStyle = "#0d181c"; c.strokeText(t, bx + w - 5 * k, by + h - 5 * k); c.fillStyle = "#93a5a8"; c.fillText(t, bx + w - 5 * k, by + h - 5 * k) }
  c.restore(); return { lat: la, lon: lo, z: s / k };
}
/* "Next: Bad Gastein" and "12:27, platform 1" */
export function nextStop(trip) {
  const s = trip?.stops?.[trip.cur]; if (!s) return null;
  const t = s.t ? new Date(s.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "", late = s.t && s.plan ? Math.round((new Date(s.t) - new Date(s.plan)) / 6e4) : 0;
  return { title: (trip.at ? "At " : "Next: ") + s.name, sub: s.cancelled ? "Cancelled" : [t + (late > 0 ? ` (${late} min late)` : ""), s.platform && "platform " + s.platform].filter(Boolean).join(", ") };
}
