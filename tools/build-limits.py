#!/usr/bin/env python3
"""Make limits.json from rail.db: all tracks with a speed limit, thinned out for the zoomed out map (OpenStreetMap, ODbL).
Usage: python3 tools/build-limits.py, after tools/build-rail.py. Tracks side by side become one line with the highest limit."""
import gzip, json, math, os, sqlite3
from multiprocessing import Pool
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CLASSES = [80, 120, 160, 200, 999]  # the same as LIMITS in flow/map.js
LA, LO, STEP = 200, 300, 120        # size of a cell and distance of the points put on a track, in 1e-5 degrees
Q = 2000                            # units per degree in the file, as in map.json
ROUGH = 1.2                         # how far a point may lie off the line before it is kept, in those units


def cells(z):
    """The tracks of one tile as (number, class, points): one point for each cell a track passes."""
    out = []
    for w in json.loads(gzip.decompress(z)):
        v = max(w.get(k) or 0 for k in "sfb")
        if not v: continue
        g, a, b, p, old = w["g"], 0, 0, [], None
        for i in range(0, len(g), 2):
            a += g[i]; b += g[i + 1]
            n = max(1, max(abs(a - old[0]), abs(b - old[1])) // STEP + 1) if old else 1
            for j in range(1, n + 1):
                q = (old[0] + (a - old[0]) * j / n, old[1] + (b - old[1]) * j / n) if old else (a, b)
                if not p or (int(q[0] // LA), int(q[1] // LO)) != p[-1][0]: p.append(((int(q[0] // LA), int(q[1] // LO)), q))
            old = (a, b)
        out.append((w["i"], next(i for i, c in enumerate(CLASSES) if v <= c), p))
    return out


def thin(p):
    """Douglas-Peucker: leaves out points that hardly change the line."""
    keep, todo = {0, len(p) - 1}, [(0, len(p) - 1)]
    while todo:
        i, j = todo.pop(); (y0, x0), (y1, x1) = p[i], p[j]; far = ROUGH; at = None; L = math.hypot(y1 - y0, x1 - x0)
        for k in range(i + 1, j):
            y, x = p[k]; d = abs((y1 - y0) * (x0 - x) - (y0 - y) * (x1 - x0)) / L if L else math.hypot(y - y0, x - x0)
            if d > far: far, at = d, k
        if at: keep.add(at); todo += [(i, at), (at, j)]
    return [p[i] for i in sorted(keep)]


def main():
    db = sqlite3.connect("file:%s?mode=ro" % os.path.join(HERE, "rail.db"), uri=True)
    with Pool() as pool: tiles = pool.map(cells, [r[0] for r in db.execute("SELECT z FROM tile ORDER BY k")], 20)
    ways = {}
    for t in tiles:
        for i, c, p in t: ways[i] = (c, p)
    spot, edge = {}, {}
    for c, p in sorted(ways.values(), key=lambda w: -w[0]):  # fast lines first: they decide where a line shared with others lies
        for k, q in p: spot.setdefault(k, (q[0] / 1e5 * Q, q[1] / 1e5 * Q))
        for (a, _), (b, _) in zip(p, p[1:]): edge.setdefault((min(a, b), max(a, b)), c)
    out = []
    for c in range(len(CLASSES)):
        near = {}
        for (a, b), x in edge.items():
            if x == c: near.setdefault(a, set()).add(b); near.setdefault(b, set()).add(a)
        lines = []
        def follow(a, b):
            l = [a]
            while True:
                near[a].discard(b); near[b].discard(a); l.append(b)
                if len(near[b]) != 1: return l
                a, b = b, next(iter(near[b]))
        for only in (True, False):  # start at ends and junctions; what remains are rings
            for a in sorted(near):
                while near[a] and (not only or len(near[a]) != 2): lines.append(follow(a, next(iter(near[a]))))
        flat = []
        for l in lines:
            p = [(round(y), round(x)) for y, x in thin([spot[k] for k in l])]
            if len(p) == 2 and p[0] == p[1]: continue
            flat.append([p[0][1], p[0][0]] + [v for a, b in zip(p, p[1:]) for v in (b[1] - a[1], b[0] - a[0])])
        out.append(flat); print("up to", CLASSES[c], len(flat), "lines", sum(map(len, flat)) // 2, "points")
    path = os.path.join(HERE, "limits.json")
    with open(path + ".new", "w") as f: json.dump(out, f, separators=(",", ":"))
    os.replace(path + ".new", path)
    print(len(ways), "tracks,", os.path.getsize(path) // 1000, "kB,", len(gzip.compress(open(path, "rb").read())) // 1000, "kB gzipped")


if __name__ == "__main__": main()
