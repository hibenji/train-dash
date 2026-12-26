#!/usr/bin/env python3
"""Make towers.db: where the 4G towers stand, estimated from OpenCelliD (CC BY-SA 4.0).
Usage: python3 tools/build-towers.py <download folder> [file with an OpenCelliD access token]
It fetches whole countries, never the train's position. Files already in the folder are used again; delete them to update.
OpenCelliD allows only a few downloads per file and day."""
import csv, gzip, json, math, os, sqlite3, subprocess, sys
from collections import defaultdict
COUNTRIES = {"232": "Austria", "262": "Germany"}
TILE = 10  # tiles per degree; the same as rail.db, and flow/map.js relies on it


def fetch(mcc, path, key):
    # the address goes in through stdin, so the token does not show up in the process list
    url = 'url = "https://opencellid.org/ocid/downloads?token=%s&type=mcc&file=%s.csv.gz"\n' % (key, mcc)
    p = subprocess.run(["curl", "-sSfL", "-m", "600", "-K", "-", "-o", path + ".new"], input=url, text=True, capture_output=True)
    if p.returncode: sys.exit("Download failed: " + p.stderr.replace(key, "KEY"))
    try:
        with gzip.open(path + ".new") as f: f.read(1000)
    except OSError:
        with open(path + ".new", errors="replace") as f: sys.exit("OpenCelliD refused: " + f.read(300).replace(key, "KEY"))
    os.replace(path + ".new", path)


def km(a, b): return math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * math.cos(math.radians(a[0])))


def median(v):
    """Of (value, weight) pairs."""
    v = sorted(v); half, n = sum(w for _, w in v) / 2, 0
    for x, w in v:
        n += w
        if n >= half: return x


def place(cells):
    """One spot for all cells of a tower: (lat, lon, metres the cells typically lie from it). Each cell is only the middle of where
    phones heard it, so cells pointing different ways even each other out. Some entries are plainly wrong and are left out."""
    mid = median([(c[0], c[2]) for c in cells]), median([(c[1], c[2]) for c in cells])
    good = [c for c in cells if km(mid, c) <= 10] or [min(cells, key=lambda c: km(mid, c))]
    n = sum(c[2] for c in good); at = sum(c[0] * c[2] for c in good) / n, sum(c[1] * c[2] for c in good) / n
    rough = median([(km(at, c), 1) for c in good]) if len(good) > 2 else 2
    return at[0], at[1], round(min(5, max(.3, rough)) * 1000)


def main():
    folder = sys.argv[1]; os.makedirs(folder, exist_ok=True); towers = defaultdict(list)
    for mcc, name in COUNTRIES.items():
        path = os.path.join(folder, mcc + ".csv.gz")
        if not os.path.exists(path):
            if len(sys.argv) < 3: sys.exit("%s is missing. Give the file with your access token to download it." % path)
            with open(sys.argv[2]) as f: fetch(mcc, path, f.read().strip())
        n = 0
        with gzip.open(path, "rt") as f:  # radio, mcc, net, area, cell, unit, lon, lat, range, samples, ...
            for r in csv.reader(f):
                if r[0] != "LTE" or r[1] != mcc: continue
                cell = int(r[4]); n += 1
                towers[int(mcc) * 1000 + int(r[2]), cell >> 8].append((float(r[7]), float(r[6]), max(1, min(50, int(r[9])))))
        print(name, n, "4G cells")
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "towers.db"); new = out + ".new"
    if os.path.exists(new): os.remove(new)
    db = sqlite3.connect(new); tiles = defaultdict(list)
    db.execute("CREATE TABLE tower (net INT, id INT, lat REAL, lon REAL, rough INT, PRIMARY KEY (net, id)) WITHOUT ROWID")
    db.execute("CREATE TABLE tile (k INTEGER PRIMARY KEY, z BLOB)")
    for (net, i), cells in sorted(towers.items()):
        la, lo, rough = place(cells); la, lo = round(la, 5), round(lo, 5)
        db.execute("INSERT INTO tower VALUES (?,?,?,?,?)", (net, i, la, lo, rough))
        tiles[int(la * TILE) * 1000 + int(lo * TILE)].append([net, i, la, lo])
    for k, v in tiles.items(): db.execute("INSERT INTO tile VALUES (?,?)", (k, gzip.compress(json.dumps(v, separators=(",", ":")).encode(), 9, mtime=0)))
    db.commit(); db.execute("VACUUM"); db.close(); os.replace(new, out)
    print(len(towers), "towers,", os.path.getsize(out) // 1000, "kB")


if __name__ == "__main__": main()
