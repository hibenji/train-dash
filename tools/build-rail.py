#!/usr/bin/env python3
"""Make rail.db: tracks with their speed limits, from OpenStreetMap (the data behind OpenRailwayMap, ODbL).
Usage: python3 tools/build-rail.py <download folder>. It fetches whole regions, never the train's position, and can be resumed."""
import gzip, json, os, re, sqlite3, subprocess, sys, time
# squares of one degree, latitude: (first, last longitude). Austria and Switzerland with what lies next to them, then only Germany
AREA = {46: (5, 17), 47: (5, 17), 48: (5, 17), 49: (5, 17), 50: (5, 15), 51: (5, 14), 52: (6, 14), 53: (6, 14), 54: (8, 14), 55: (8, 8)}
API = os.environ.get("OVERPASS", "https://overpass-api.de/api/interpreter")  # it blocks you for a while if you ask too much; overpass.private.coffee also works
Q = "[out:json][timeout:60];way[railway=rail][!service](%s,%s,%s,%s);out tags geom qt;"
TILE = 10  # tiles per degree; server.py and flow/map.js use the same number
os.makedirs(sys.argv[1], exist_ok=True)


def ask(la, lo, size=1.0):
    """The tracks in one square; after two failures it is asked for in quarters."""
    for tries in range(2 if size > .3 else 8):
        try:
            # curl, because the server drops many of Python's own connections
            p = subprocess.run(["curl", "-sSf", "-m", "70", "--compressed", "-A", "railway-speed-download/1.0", "--data-urlencode",
                                "data=" + Q % (la, lo, la + size, lo + size), API], capture_output=True)
            if p.returncode: raise ValueError(p.stderr.decode("utf8", "replace").strip())
            d = json.loads(p.stdout)
            if d.get("remark"): raise ValueError(d["remark"])
            time.sleep(4)
            return d["elements"]
        except (OSError, ValueError) as e:
            print("again:", la, lo, size, str(e)[:150], flush=True); time.sleep(15 * (tries + 1))
    if size <= .3: sys.exit("The download did not finish. Run it again to continue.")
    h = size / 2
    return [w for a in (la, la + h) for o in (lo, lo + h) for w in ask(a, o, h)]


def fetch(la, lo):
    path = os.path.join(sys.argv[1], "%d_%d.json.gz" % (la, lo))
    if os.path.exists(path): return path
    ways = ask(la, lo)
    with gzip.open(path + ".new", "wt") as f: json.dump({"elements": ways}, f)
    os.replace(path + ".new", path)
    print(la, lo, len(ways), flush=True)
    return path


def kmh(v):
    m = re.match(r"\s*(\d+)\s*(mph)?", v or "")
    return round(int(m[1]) * (1.609 if m[2] else 1)) if m else None


def main():
    paths = [fetch(la, lo) for la, (a, b) in AREA.items() for lo in range(a, b + 1)]
    if os.path.exists("rail.db.new"): os.remove("rail.db.new")
    db = sqlite3.connect("rail.db.new")
    db.execute("CREATE TABLE tile (k INTEGER PRIMARY KEY, z BLOB)")  # k = latitude * 10 * 1000 + longitude * 10
    n, seen, tiles = 0, set(), {}
    for path in paths:
        with gzip.open(path) as f: ways = json.load(f)["elements"]
        for w in ways:
            if w["id"] in seen: continue
            seen.add(w["id"]); t = w.get("tags", {}); n += 1
            p = [(round(g["lat"] * 1e5), round(g["lon"] * 1e5)) for g in w["geometry"]]
            o = {"i": w["id"], "s": kmh(t.get("maxspeed")), "f": kmh(t.get("maxspeed:forward")), "b": kmh(t.get("maxspeed:backward")),
                 "n": t.get("name"), "r": t.get("ref"), "u": {"main": 1, "branch": 2}.get(t.get("usage")),
                 "t": t.get("tunnel:name") or 1 if t.get("tunnel") not in (None, "no") else None,
                 "br": t.get("bridge:name") or 1 if t.get("bridge") not in (None, "no") else None,
                 "g": [p[0][0], p[0][1]] + [v for a, b in zip(p, p[1:]) for v in (b[0] - a[0], b[1] - a[1])]}
            s = json.dumps({k: v for k, v in o.items() if v is not None}, separators=(",", ":"), ensure_ascii=False)
            keys = set()
            for (a, b), (c, d) in zip(p, p[1:] or p):  # also the tiles a long straight piece only crosses
                m = max(1, max(abs(c - a), abs(d - b)) // 2000)
                keys |= {((a + (c - a) * i // m) * TILE // 100000) * 1000 + (b + (d - b) * i // m) * TILE // 100000 for i in range(m + 1)}
            for k in keys: tiles.setdefault(k, []).append(s)
    for k, l in tiles.items(): db.execute("INSERT INTO tile VALUES (?,?)", (k, gzip.compress(("[" + ",".join(l) + "]").encode(), 9, mtime=0)))
    db.execute("CREATE TABLE about (made TEXT, source TEXT)")
    db.execute("INSERT INTO about VALUES (?,?)", (time.strftime("%Y-%m-%d"), "OpenStreetMap contributors, ODbL"))
    db.commit(); db.execute("VACUUM"); db.close(); os.replace("rail.db.new", "rail.db")
    print(n, "tracks,", len(tiles), "tiles,", os.path.getsize("rail.db"), "bytes")


main()
