"""Which track the train is on, its speed limit, and what comes next. Reads rail.db (made by tools/build-rail.py)."""
import gzip, json, math, os, sqlite3, threading
from collections import OrderedDict

M = 1.112  # metres per 1e-5 degree of latitude
FAR = 30000  # how far to look ahead, in metres


class Track:
    __slots__ = ("id", "p", "fwd", "back", "name", "ref", "use", "tunnel", "bridge")

    def __init__(self, o):
        g, a, b, self.p = o["g"], 0, 0, []
        for i in range(0, len(g), 2):
            a += g[i]; b += g[i + 1]; self.p.append((a, b))
        s = o.get("s")
        self.id, self.fwd, self.back = o["i"], o.get("f", s), o.get("b", s)
        self.name, self.ref, self.use, self.tunnel, self.bridge = o.get("n"), o.get("r"), o.get("u"), o.get("t"), o.get("br")


class Rail:
    def __init__(self, path):
        self.path, self.lock, self.blobs, self.cells = path, threading.Lock(), OrderedDict(), OrderedDict()
        self.db = sqlite3.connect("file:%s?mode=ro" % path, uri=True, check_same_thread=False) if os.path.exists(path) else None
        self.last = None      # last different position: (lat, lon) in 1e-5 degrees
        self.heading = None   # unit vector (north, east), once the train has moved
        self.path_ids = {}    # tracks we expected to pass, from the last look ahead
        self.ahead = []       # [(metres from the last position, track, direction, metres on it, where it starts)]

    def blob(self, k):
        """One tile as gzipped JSON, as the page wants it."""
        if not self.db: return None
        with self.lock: r = self.db.execute("SELECT z FROM tile WHERE k=?", (k,)).fetchone()
        return r[0] if r else None

    def cell(self, k):
        if k in self.cells: self.cells.move_to_end(k); return self.cells[k]
        z = self.blob(k); ways = [Track(o) for o in json.loads(gzip.decompress(z))] if z else []
        at = {}
        for w in ways:
            for i, q in enumerate(w.p): at.setdefault(q, []).append((w, i))
        self.cells[k] = (ways, at)
        if len(self.cells) > 40: self.cells.popitem(last=False)
        return self.cells[k]

    @staticmethod
    def key(a, b): return a // 10000 * 1000 + b // 10000

    def nearby(self, a, b, r=150):
        """Tracks within r metres: (metres, track, piece, share of the piece, unit vector of the piece)."""
        kx, seen, out = math.cos(math.radians(a / 1e5)), set(), []
        da, db = r / M, r / M / kx
        for k in {self.key(int(a + i * da), int(b + j * db)) for i in (-1, 0, 1) for j in (-1, 0, 1)}:
            for w in self.cell(k)[0]:
                if w.id in seen: continue
                seen.add(w.id); best = None
                for i in range(len(w.p) - 1):
                    (a0, b0), (a1, b1) = w.p[i], w.p[i + 1]
                    if min(a0, a1) - da > a or max(a0, a1) + da < a or min(b0, b1) - db > b or max(b0, b1) + db < b: continue
                    y, x, py, px = (a1 - a0) * M, (b1 - b0) * M * kx, (a - a0) * M, (b - b0) * M * kx
                    L = y * y + x * x
                    if not L: continue
                    f = max(0, min(1, (py * y + px * x) / L)); d = math.hypot(py - f * y, px - f * x)
                    if d <= r and (best is None or d < best[0]): best = (d, w, i, f, (y / math.sqrt(L), x / math.sqrt(L)))
                if best: out.append(best)
        return out

    def step(self, track, i, way):
        """At the end of a track: the straightest track that goes on from there."""
        a, b = track.p[i]; kx = math.cos(math.radians(a / 1e5)); best = None
        def turn(p, q, o):
            y, x = (q[0] - p[0]) * M, (q[1] - p[1]) * M * kx; L = math.hypot(y, x) or 1
            return (y / L, x / L) if o is None else (y * o[0] + x * o[1]) / L
        came = turn(track.p[i - way], (a, b), None)
        for w, j in self.cell(self.key(a, b))[1].get((a, b), ()):
            if w.id == track.id: continue
            for d in (1, -1):
                if not 0 <= j + d < len(w.p): continue
                c = turn((a, b), w.p[j + d], came)
                if c < .8: continue
                s = c + (.02 if w.ref == track.ref else 0) + (.01 if w.use == track.use else 0)
                if best is None or s > best[0]: best = (s, w, j, d)
        return best and best[1:]

    def look(self, track, i, f, way):
        """Follow the track ahead from a point on piece i."""
        out, seen, dist = [], set(), 0
        j = i + 1 if way > 0 else i
        p = track.p; here = (p[i][0] + f * (p[i + 1][0] - p[i][0]), p[i][1] + f * (p[i + 1][1] - p[i][1]))
        while dist < FAR and track.id not in seen:
            seen.add(track.id); start, first = dist, here
            while True:
                q = track.p[j]; dist += math.hypot((q[0] - here[0]) * M, (q[1] - here[1]) * M * math.cos(math.radians(q[0] / 1e5)))
                here = q
                if not 0 <= j + way < len(track.p): break
                j += way
            out.append((start, track, way, dist - start, first))
            n = self.step(track, j, way)
            if not n: break
            track, j, way = n; j += way
        return out

    def move(self, lat, lon):
        """Feed a new position. Finds the track again, using where the train was heading and which tracks were expected."""
        a, b = lat * 1e5, lon * 1e5; kx = math.cos(math.radians(lat))
        if self.last:
            y, x = (a - self.last[0]) * M, (b - self.last[1]) * M * kx; d = math.hypot(y, x)
            if d < 25: return  # standing: positions only jitter
            if d > 5000: self.heading, self.path_ids = None, {}
            else: self.heading = (y / d, x / d)
        self.last = (a, b); best = None
        for d, w, i, f, u in self.nearby(a, b):
            along = u[0] * self.heading[0] + u[1] * self.heading[1] if self.heading else 0
            s = d + (90 * (1 - abs(along)) if self.heading else 0) + (0 if w.use == 1 else 8 if w.use else 20)
            if w.id in self.path_ids: s -= 40
            if best is None or s < best[0]: best = (s, w, i, f, 1 if along >= 0 else -1)
        if not best: self.ahead, self.path_ids = [], {}; return
        self.ahead = self.look(*best[1:])
        self.path_ids = {w.id: 1 for m, w, *_ in self.ahead if m < 4000}

    def info(self, metres=0):
        """What applies now, `metres` after the last position (positions come only every 10 s)."""
        if not self.ahead: return None
        n = next((i for i, (m, _, _, l, _) in enumerate(self.ahead) if metres < m + l), len(self.ahead) - 1)
        lim = lambda s: s[1].fwd if s[2] > 0 else s[1].back
        now, rest, sure = self.ahead[n], self.ahead[n + 1:], self.heading is not None
        r = {"limit": lim(now), "line": now[1].name, "ref": now[1].ref, "tunnel": now[1].tunnel, "bridge": now[1].bridge,
             "next": None, "tunnel_left": None, "tunnel_next": None, "profile": []}
        if not sure: return r  # the direction is not known before the train has moved
        away, cur = lambda m: max(0, round((m - metres) / 100) / 10), r["limit"]
        for s in rest:
            if lim(s) is not None and lim(s) != cur: r["next"] = {"limit": lim(s), "km": away(s[0])}; break
        prof = [[0, cur]]
        for s in rest:
            if lim(s) != prof[-1][1]: prof.append([away(s[0]), lim(s), round(s[4][0] / 1e5, 5), round(s[4][1] / 1e5, 5)])
        r["profile"], r["profile_km"] = prof, away(self.ahead[-1][0] + self.ahead[-1][3])
        k = n
        if now[1].tunnel:
            while k + 1 < len(self.ahead) and self.ahead[k + 1][1].tunnel: k += 1
            r["tunnel_left"] = away(self.ahead[k][0] + self.ahead[k][3])
        k += 1
        while k < len(self.ahead) and not self.ahead[k][1].tunnel: k += 1
        if k < len(self.ahead):
            e = k
            while e + 1 < len(self.ahead) and self.ahead[e + 1][1].tunnel: e += 1
            t = next((self.ahead[x][1].tunnel for x in range(k, e + 1) if isinstance(self.ahead[x][1].tunnel, str)), None)
            r["tunnel_next"] = {"name": t, "km": away(self.ahead[k][0]), "long": round((self.ahead[e][0] + self.ahead[e][3] - self.ahead[k][0]) / 100) / 10}
        return r
