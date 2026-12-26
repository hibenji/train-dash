// Detailed map: OpenStreetMap vector tiles in the OpenMapTiles scheme, which the Pi fetches when needed and keeps.
// Each tile becomes a few Path2D objects once; after that drawing it at any size is cheap.
const dec = new TextDecoder();
class Pbf { // just enough protocol buffers for vector tiles
  constructor(b, p = 0, e = b.length) { this.b = b; this.p = p; this.e = e }
  int() { let r = 0, m = 1, x; do { x = this.b[this.p++]; r += (x & 127) * m; m *= 128 } while (x > 127); return r }
  sub() { const n = this.int(), s = new Pbf(this.b, this.p, this.p + n); this.p += n; return s }
  str() { const s = this.sub(); return dec.decode(this.b.subarray(s.p, s.e)) }
  skip(t) { if (t == 0) this.int(); else if (t == 1) this.p += 8; else if (t == 2) { const n = this.int(); this.p += n } else if (t == 5) this.p += 4; else throw Error("tile") }
  each(f) { while (this.p < this.e) { const t = this.int(), at = this.p; f(t >> 3, this); if (this.p == at) this.skip(t & 7) } }
}
const value = s => { let v = null; s.each((n, r) => { if (n == 1) v = r.str(); else if (n == 4 || n == 5) v = r.int(); else if (n == 6) { const x = r.int(); v = x % 2 ? -(x + 1) / 2 : x / 2 } else if (n == 7) v = !!r.int() }); return v };
/* calls f(layer name, properties, geometry type, lines) for each thing in the tile; lines are flat [x, y, ...], 4096 to a side */
function read(buf, layers, f) {
  new Pbf(new Uint8Array(buf)).each((n, r) => {
    if (n != 3) return; let name = "", size = 4096; const keys = [], vals = [], feats = [];
    r.sub().each((n, r) => { if (n == 1) name = r.str(); else if (n == 2) feats.push(r.sub()); else if (n == 3) keys.push(r.str()); else if (n == 4) vals.push(value(r.sub())); else if (n == 5) size = r.int() });
    if (!layers.has(name)) return; const q = 4096 / size;
    for (const s of feats) {
      const o = {}, L = []; let type = 0, geo = null;
      s.each((n, r) => { if (n == 2) { const t = r.sub(); while (t.p < t.e) { const k = t.int(); o[keys[k]] = vals[t.int()] } } else if (n == 3) type = r.int(); else if (n == 4) geo = r.sub() });
      if (!geo) continue; let x = 0, y = 0, a = null;
      while (geo.p < geo.e) { const c = geo.int(), id = c & 7; let m = c >> 3; if (id == 7) { if (a) a.push(a[0], a[1]); continue }
        while (m--) { const u = geo.int(), v = geo.int(); x += u % 2 ? -(u + 1) / 2 : u / 2; y += v % 2 ? -(v + 1) / 2 : v / 2; if (id == 1) L.push(a = []); a.push(x * q, y * q) } }
      f(name, o, type, L);
    }
  });
}
const BACK = "#101c20";
/* drawn in this order: [name, fill, or line colour, width in pixels at zoom 14, smallest zoom, dashes] */
const STYLE = [["town", "#18262b"], ["green", "#14281f"], ["wood", "#12301f"], ["water", "#1f5273"], ["stream", "#1f5273", 1.6], ["house", "#2a3a40"],
  ["path", "#3c4c50", .8, 14, [4, 3]], ["service", "#2f3f44", 1.2, 13.5], ["minor", "#3b4d53", 2.2, 12], ["mid", "#4b5f65", 3, 10], ["main", "#5f757b", 3.8], ["fast", "#7f8a72", 4.6], ["tram", "#6b7f86", 1, 13], ["rail", "#87989c", 1.6], ["border", "#93a5a8", 1.3, 0, [5, 4]]];
const ROAD = { motorway: "fast", trunk: "fast", primary: "main", secondary: "main", tertiary: "mid", minor: "minor", service: "service", track: "path", path: "path", rail: "rail", transit: "tram" };
const LAYERS = new Set(["water", "waterway", "landcover", "landuse", "building", "transportation", "transportation_name", "boundary", "place"]);
function build(buf) {
  const P = {}, places = [], roads = [];
  const put = (k, L, close) => { const p = P[k] ||= new Path2D(); for (const a of L) { p.moveTo(a[0], a[1]); for (let i = 2; i < a.length; i += 2) p.lineTo(a[i], a[i + 1]); if (close) p.closePath() } };
  if (buf.byteLength) read(buf, LAYERS, (l, o, type, L) => {
    if (l == "place") { if (type == 1 && o.name && !/country|state|continent|province/.test(o.class)) places.push({ t: o.name, c: o.class, r: o.rank || 99, x: L[0][0], y: L[0][1] }) }
    else if (l == "transportation_name") { if (type == 2 && (o.name || o.ref) && o.class != "path") { let a = L[0]; for (const b of L) if (b.length > a.length) a = b; let d = 0; for (let i = 2; i < a.length; i += 2) d += Math.hypot(a[i] - a[i - 2], a[i + 1] - a[i - 1]); roads.push({ t: o.name || o.ref, a, d, big: /motorway|trunk|primary|secondary/.test(o.class) }) } }
    else if (type == 3) { if (l == "transportation" || l == "boundary") return; put(l == "water" ? "water" : l == "building" ? "house" : l == "landcover" ? o.class == "wood" ? "wood" : o.class == "grass" ? "green" : "other" : /residential|suburb|neighbourhood|commercial|industrial|retail|quarter/.test(o.class) ? "town" : /cemetery|park|pitch|playground/.test(o.class) ? "green" : "other", L, true) }
    else if (type == 2) { if (l == "waterway") put("stream", L); else if (l == "boundary") { if (o.admin_level == 2 && !o.maritime) put("border", L) } else if (l == "transportation") { const k = ROAD[o.class]; if (k && !(k == "rail" && o.service)) put(k, L) } }
  });
  roads.sort((a, b) => b.big - a.big || b.d - a.d); places.sort((a, b) => a.r - b.r); return { P, places, roads: roads.slice(0, 120) };
}
const cache = new Map(), queue = []; let asking = 0, wanted = new Set();
function pump(done) {
  while (asking < 5 && queue.length) {
    const k = queue.shift(), t = cache.get(k); if (!t) continue; if (!wanted.has(k)) { cache.delete(k); continue } // already moved on
    asking++; fetch("/osm/" + k).then(r => { if (!r.ok) throw 0; return r.arrayBuffer() }).then(b => { t.d = build(b); done() })
      .catch(() => { t.bad = true; setTimeout(() => { if (cache.get(k) == t) cache.delete(k); done() }, 8000) }).finally(() => { asking--; pump(done) });
  }
}
const lonOf = (x, n) => x / n * 360 - 180, latOf = (y, n) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
const colOf = (o, n) => Math.floor((o + 180) / 360 * n), rowOf = (a, n) => Math.floor((1 - Math.asinh(Math.tan(a * Math.PI / 180)) / Math.PI) / 2 * n);
/* Draws what is there and asks for the rest. X, Y turn degrees into pixels, s is pixels per degree of latitude, k the size of a pixel.
   Returns { full, places, roads }: full means no gap is left; the names are in pixels, for the caller to place. */
export function drawTiles(c, { X, Y, s, k, w, h, west, east, south, north, lat }, done) {
  const exact = Math.log2(s / k * Math.cos(lat * Math.PI / 180) * 360 / 400), z = Math.max(9, Math.min(14, Math.floor(exact))), n = 2 ** z, own = [], under = new Map(); let full = true;
  wanted = new Set();
  for (let x = colOf(west, n); x <= colOf(east, n); x++) for (let y = rowOf(north, n); y <= rowOf(south, n); y++) {
    const id = `${z}/${x}/${y}`; wanted.add(id); let t = cache.get(id);
    if (t) { cache.delete(id); cache.set(id, t) } else { cache.set(id, t = {}); queue.push(id) }
    if (t.d) { own.push({ d: t.d, z, x, y }); continue }
    let up = null; for (let i = 1; z - i >= 9 && !up; i++) { const p = `${z - i}/${x >> i}/${y >> i}`, q = cache.get(p); if (q?.d) up = under.get(p) || { d: q.d, z: z - i, x: x >> i, y: y >> i }, under.set(p, up) } // a coarser one until it comes
    if (!up) full = false;
  }
  for (const k of cache.keys()) { if (cache.size <= 90) break; if (!wanted.has(k)) cache.delete(k) }
  pump(done);
  const names = { full, places: [], roads: [] }, grow = Math.max(.45, Math.min(5, 2 ** ((exact - 14) * .6)));
  for (const G of [[...under.values()].sort((a, b) => a.z - b.z), own]) {
    for (const t of G) { const n = 2 ** t.z; t.x0 = X(lonOf(t.x, n)); t.y0 = Y(latOf(t.y, n)); t.kx = (X(lonOf(t.x + 1, n)) - t.x0) / 4096; t.ky = (Y(latOf(t.y + 1, n)) - t.y0) / 4096; c.fillStyle = BACK; c.fillRect(t.x0 - .5, t.y0 - .5, t.kx * 4096 + 1, t.ky * 4096 + 1) }
    for (const [name, col, wd, from = 0, dash] of STYLE) { if (exact < from) continue;
      for (const t of G) { const p = t.d.P[name]; if (!p) continue; c.save(); c.beginPath(); c.rect(t.x0 - .5, t.y0 - .5, t.kx * 4096 + 1, t.ky * 4096 + 1); c.clip(); c.translate(t.x0, t.y0); c.scale(t.kx, t.ky);
        if (wd) { c.strokeStyle = col; c.lineWidth = Math.max(.6, wd * (name == "border" ? 1 : grow)) * k / t.kx; if (dash) c.setLineDash(dash.map(d => d * k / t.kx)); c.stroke(p) } else { c.fillStyle = col; c.fill(p) } c.restore() } }
  }
  for (const t of own) { const at = (x, y) => [t.x0 + x * t.kx, t.y0 + y * t.ky], see = p => p[0] > 0 && p[0] < X(east) && p[1] > Y(north) && p[1] < Y(south);
    for (const p of t.d.places) if (p.x >= 0 && p.x < 4096 && p.y >= 0 && p.y < 4096) { const q = at(p.x, p.y); if (see(q)) names.places.push({ t: p.t, c: p.c, r: p.r, x: q[0], y: q[1] }) }
    if (exact >= 13.5) for (const r of t.d.roads) { let best = null; const a = r.a; for (let i = 2; i < a.length; i += 2) { const p = at(a[i - 2], a[i - 1]), q = at(a[i], a[i + 1]), m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (see(m) && (!best || l > best.l)) best = { l, x: m[0], y: m[1], turn: Math.atan2(q[1] - p[1], q[0] - p[0]) } } if (best) names.roads.push({ t: r.t, ...best }) } }
  names.places.sort((a, b) => a.r - b.r); names.roads.sort((a, b) => b.l - a.l); return names;
}
