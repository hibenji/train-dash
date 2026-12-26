// An offline map: Natural Earth lines and GeoNames towns, served by the Pi. Nothing about the position leaves it.
const Q = 2000; // map units per degree
let M = null, asked = false;
const widths = new Map(); // measuring text is slow, so every name is measured once
export function loadMap(done) {
  if (asked) return; asked = true;
  fetch("/map.json").then(r => { if (!r.ok) throw 0; return r.json() }).then(d => {
    for (const k of ["rail", "border", "river", "lake", "coast", "urban"]) d[k] = d[k].map(a => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < a.length; i += 2) { if (i) { a[i] += a[i - 2]; a[i + 1] += a[i - 1] } x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); y0 = Math.min(y0, a[i + 1]); y1 = Math.max(y1, a[i + 1]) } return { a, x0, y0, x1, y1 } });
    M = d; done();
  }).catch(() => { asked = false });
}
export const TRAIN = "#ff3b4e", GPS = "#35e58a";
/* c: 2D context, box: where to draw, k: size of text and lines. mode: "us" follows the train, "trip" shows the whole route,
   "free" shows view.lat, view.lon; view.z is the zoom in pixels per degree. Returns what is shown, or nothing if it could not draw. */
export function drawMap(c, { x: bx = 0, y: by = 0, w, h, k = 1, buttons }, { train, gps, trail = [], trip }, mode = "us", view = {}) {
  let far = mode == "trip";
  const stops = (trip?.stops || []).filter(s => s.lat != null), here = train?.lat != null ? train : gps?.lat != null ? gps : null;
  c.save(); c.beginPath(); c.rect(bx, by, w, h); c.clip(); c.fillStyle = "#0d181c"; c.fillRect(bx, by, w, h);
  const note = t => { c.fillStyle = "#93a5a8"; c.font = `${14 * k}px system-ui, sans-serif`; c.textAlign = "center"; c.fillText(t, bx + w / 2, by + h / 2); c.restore() };
  if (!M) return note("Loading map…"); if (!here && mode != "free" && !(far && stops.length)) return note("No position yet");
  let la, lo, s; // centre in degrees, pixels per degree of latitude
  if (mode == "free") { la = view.lat; lo = view.lon; s = view.z * k; far = view.z < 230 }
  else if (far && stops.length > 1) { const A = stops.concat(here || []), a = A.map(p => p.lat), o = A.map(p => p.lon), a0 = Math.min(...a), a1 = Math.max(...a), o0 = Math.min(...o), o1 = Math.max(...o); la = (a0 + a1) / 2; lo = (o0 + o1) / 2; s = Math.min(h * .78 / Math.max(.2, a1 - a0), w * .76 / Math.max(.2, (o1 - o0) * Math.cos(la * Math.PI / 180))) }
  else { la = here.lat; lo = here.lon; s = view.z ? view.z * k : Math.max(w, h) / 380 * 520; far = s / k < 230 }
  const cx = Math.cos(la * Math.PI / 180), X = o => bx + w / 2 + (o - lo) * cx * s, Y = a => by + h / 2 - (a - la) * s, x0 = (lo - w / 2 / s / cx) * Q, x1 = (lo + w / 2 / s / cx) * Q, y0 = (la - h / 2 / s) * Q, y1 = (la + h / 2 / s) * Q;
  const trace = L => { c.beginPath(); for (const l of L) { if (l.x1 < x0 || l.x0 > x1 || l.y1 < y0 || l.y0 > y1) continue; const a = l.a; for (let i = 0; i < a.length; i += 2) c[i ? "lineTo" : "moveTo"](X(a[i] / Q), Y(a[i + 1] / Q)) } };
  const line = (L, col, wd, dash = []) => { trace(L); c.strokeStyle = col; c.lineWidth = wd * k; c.setLineDash(dash.map(d => d * k)); c.stroke(); c.setLineDash([]) };
  c.lineJoin = c.lineCap = "round"; trace(M.urban); c.fillStyle = "#213036"; c.fill("evenodd"); line(M.river, "#1f5273", 1.3); trace(M.lake); c.fillStyle = "#1f5273"; c.fill("evenodd"); line(M.coast, "#2c6a92", 1.2); line(M.rail, "#4a5d62", far ? .7 : 1.2); line(M.border, "#93a5a8", 1.1, [5, 4]);
  // the trip: stops already passed are dim
  const cur = trip?.cur ?? 0, P = stops.map(p => [X(p.lon), Y(p.lat)]), path = (A, col, wd) => { if (A.length < 2) return; c.beginPath(); A.forEach((p, i) => c[i ? "lineTo" : "moveTo"](p[0], p[1])); c.strokeStyle = col; c.lineWidth = wd * k; c.stroke() };
  const n = stops.findIndex(p => p.i >= cur), at = here && [X(here.lon), Y(here.lat)];
  if (stops.length && at && n >= 0) { path([...P.slice(0, n), at], "rgba(233,240,238,.28)", 2); path([at, ...P.slice(n)], "rgba(233,240,238,.7)", 2) }
  path(trail.map(p => [X(p[1]), Y(p[0])]), "rgba(255,59,78,.75)", 3);
  const taken = [[bx, by + h - 30 * k, bx + w * .34, by + h]], free = (a, b, u, v) => a > bx + 2 && u < bx + w - 2 && b > by + 2 && v < by + h - 2 && !taken.some(r => a < r[2] && u > r[0] && b < r[3] && v > r[1]);
  if (buttons) taken.push([bx + w - 50 * k, by, bx + w, by + 92 * k]);
  if (at) taken.push([at[0] - 11 * k, at[1] - 11 * k, at[0] + 11 * k, at[1] + 11 * k]);
  const label = (t, x, y, col, size, bold) => { c.font = `${bold ? 600 : 400} ${size * k}px system-ui, sans-serif`; const id = c.font + t; let tw = widths.get(id); if (tw == null) widths.set(id, tw = c.measureText(t).width); const th = size * k; for (const [a, b] of [[x + 7 * k, y - th / 2], [x - 7 * k - tw, y - th / 2], [x - tw / 2, y - th - 6 * k], [x - tw / 2, y + 6 * k]]) if (free(a - 2, b - 1, a + tw + 2, b + th + 1)) { taken.push([a - 4 * k, b - 2 * k, a + tw + 4 * k, b + th + 2 * k]); c.textAlign = "left"; c.textBaseline = "top"; c.lineWidth = 3 * k; c.strokeStyle = "#0d181c"; c.strokeText(t, a, b); c.fillStyle = col; c.fillText(t, a, b); return true } return false };
  stops.forEach((p, i) => { c.beginPath(); c.arc(P[i][0], P[i][1], (p.i == cur ? 4.5 : 3) * k, 0, 7); c.fillStyle = "#0d181c"; c.fill(); c.strokeStyle = p.i < cur ? "#7d8d90" : "#fff"; c.lineWidth = 1.8 * k; c.stroke() });
  [...stops.keys()].sort((a, b) => (stops[b].i == cur) - (stops[a].i == cur) || (b == stops.length - 1) - (a == stops.length - 1) || (/Hbf/.test(stops[b].name)) - (/Hbf/.test(stops[a].name)) || a - b).forEach(i => label(stops[i].name.replace(/ Hbf$/, ""), P[i][0], P[i][1], stops[i].i < cur ? "#a9b8ba" : "#fff", 12, stops[i].i == cur));
  if (mode != "trip") { let m = 0, tries = 0; const most = 5 + w * h / k / k / 16000; for (const [t, o, a, pop] of M.town) { if (m > most || tries > 160) break; if (o < x0 || o > x1 || a < y0 || a > y1 || stops.some(p => Math.abs(p.lat * Q - a) < 60 && Math.abs(p.lon * Q - o) < 90)) continue; tries++; const x = X(o / Q), y = Y(a / Q); if (!free(x, y, x + 1, y + 1)) continue; if (label(t, x, y, "#93a5a8", 11)) { m++; c.beginPath(); c.arc(x, y, 1.8 * k, 0, 7); c.fillStyle = "#93a5a8"; c.fill() } } }
  // both positions: a filled dot for the train's own answer, a ring for our module, so you see both even on top of each other
  if (train?.lat != null) { c.beginPath(); c.arc(X(train.lon), Y(train.lat), 5.5 * k, 0, 7); c.fillStyle = TRAIN; c.fill(); c.lineWidth = 1.6 * k; c.strokeStyle = "#fff"; c.stroke() }
  if (gps?.lat != null) { c.beginPath(); c.arc(X(gps.lon), Y(gps.lat), 9.5 * k, 0, 7); c.lineWidth = 2.6 * k; c.strokeStyle = GPS; c.stroke() }
  { const px = s / 111.2, km = [.2, .5, 1, 2, 5, 10, 20, 50, 100, 200].filter(v => v * px < w * .3).pop() || .2, a = bx + 10 * k, b = by + h - 9 * k; c.strokeStyle = c.fillStyle = "#b4c4c6"; c.lineWidth = 1.5 * k; c.beginPath(); c.moveTo(a, b - 4 * k); c.lineTo(a, b); c.lineTo(a + km * px, b); c.lineTo(a + km * px, b - 4 * k); c.stroke(); c.font = `${11 * k}px system-ui, sans-serif`; c.textAlign = "left"; c.textBaseline = "alphabetic"; c.fillText(km < 1 ? km * 1000 + " m" : km + " km", a + 5 * k, b - 5 * k) }
  c.restore(); return { lat: la, lon: lo, z: s / k };
}
/* "Next: Bad Gastein" and "12:27, platform 1" */
export function nextStop(trip) {
  const s = trip?.stops?.[trip.cur]; if (!s) return null;
  const t = s.t ? new Date(s.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "", late = s.t && s.plan ? Math.round((new Date(s.t) - new Date(s.plan)) / 6e4) : 0;
  return { title: (trip.at ? "At " : "Next: ") + s.name, sub: s.cancelled ? "Cancelled" : [t + (late > 0 ? ` (${late} min late)` : ""), s.platform && "platform " + s.platform].filter(Boolean).join(", ") };
}
