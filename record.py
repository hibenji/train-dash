"""Keeps everything on disk: one row every two seconds, plus each different raw answer from the train and the router."""
import json, math, os, shutil, sqlite3, threading, time

DIR = "/var/lib/train-dash"
DB = DIR + "/journey.db"
LINKS = ["eth0", "wlan1", "android", "iphone"]
COLS = (["t REAL PRIMARY KEY", "clock_ok INT", "train TEXT", "lat REAL", "lon REAL", "kmh REAL", "limit_kmh INT", "line TEXT", "tunnel TEXT",
         "next_stop TEXT", "late_min INT", "gps_lat REAL", "gps_lon REAL", "gps_kmh REAL", "gps_alt REAL", "gps_sats INT",
         "train_internet TEXT", "wifi_dbm INT"]
        + ["%s_%s" % (l, c) for l in LINKS for c in ("down REAL", "up REAL", "rtt REAL", "loss REAL")]
        + ["net TEXT", "operator TEXT", "bars INT", "tower INT", "cell INT", "lte_rsrp REAL", "lte_rsrq REAL", "lte_snr REAL", "lte_bands TEXT",
           "nr_rsrp REAL", "nr_rsrq REAL", "nr_snr REAL", "nr_band TEXT", "router_temp REAL"])
NAMES = [c.split()[0] for c in COLS]
FREE = 1 << 30  # stop recording with less than this left on the card


def setup(path=DB):
    db = sqlite3.connect(path, timeout=20)
    db.execute("PRAGMA journal_mode=WAL"); db.execute("PRAGMA synchronous=FULL")
    db.execute("CREATE TABLE IF NOT EXISTS sample (%s)" % ", ".join(COLS))
    have = {r[1] for r in db.execute("PRAGMA table_info(sample)")}
    for c in COLS:  # a newer version may record more
        if c.split()[0] not in have: db.execute("ALTER TABLE sample ADD COLUMN " + c)
    db.execute("CREATE TABLE IF NOT EXISTS raw (t REAL, source TEXT, data TEXT)")
    db.execute("CREATE INDEX IF NOT EXISTS raw_t ON raw (source, t)")
    db.execute("CREATE TABLE IF NOT EXISTS trip (id INTEGER PRIMARY KEY, train TEXT, start REAL, end REAL)")
    db.commit()
    return db


class Recorder:
    def __init__(self):
        self.rows, self.raws, self.last, self.lock, self.disk = [], [], {}, threading.Lock(), threading.Lock()
        self.status = {"ok": False, "rows": 0, "bytes": 0, "since": None, "error": None}

    def sample(self, row):
        with self.lock:
            if len(self.rows) < 20000: self.rows.append([row.get(k) for k in NAMES])

    def raw(self, source, data, ignore=()):
        """Only answers that differ from the one before are kept."""
        same = json.dumps({k: v for k, v in data.items() if k not in ignore}, sort_keys=True)
        with self.lock:
            if self.last.get(source) == same: return
            self.last[source] = same
            if len(self.raws) < 5000: self.raws.append((time.time(), source, json.dumps(data, separators=(",", ":"), ensure_ascii=False)))

    def flush(self):
        with self.disk:
            with self.lock: rows, raws = self.rows[:], self.raws[:]
            try:
                if shutil.disk_usage(DIR).free < FREE: raise OSError("the memory card is almost full")
                db = setup()
                try:
                    with db:
                        db.executemany("INSERT OR REPLACE INTO sample (%s) VALUES (%s)" % (",".join(NAMES), ",".join("?" * len(NAMES))), rows)
                        db.executemany("INSERT INTO raw VALUES (?,?,?)", raws)
                        self.trips(db, rows)
                    n, since = db.execute("SELECT count(*), min(t) FROM sample").fetchone() if not self.status["rows"] else (self.status["rows"] + len(rows), self.status["since"])
                finally: db.close()
                with self.lock: del self.rows[:len(rows)], self.raws[:len(raws)]
                size = sum(os.path.getsize(DB + x) for x in ("", "-wal") if os.path.exists(DB + x))
                self.status = {"ok": True, "rows": n, "bytes": size, "since": since, "error": None}
            except (sqlite3.Error, OSError) as e:
                self.status = {**self.status, "ok": False, "error": str(e)}
                print("record:", repr(e), flush=True)

    def trips(self, db, rows):
        """A trip is the same train without a gap of three hours."""
        t_, n_ = NAMES.index("t"), NAMES.index("train")
        for r in rows:
            if not r[n_]: continue
            o = db.execute("SELECT id FROM trip WHERE train=? AND end>? AND start<? ORDER BY end DESC LIMIT 1", (r[n_], r[t_] - 10800, r[t_] + 10800)).fetchone()
            if o: db.execute("UPDATE trip SET end=max(end,?), start=min(start,?) WHERE id=?", (r[t_], r[t_], o[0]))
            else: db.execute("INSERT INTO trip (train,start,end) VALUES (?,?,?)", (r[n_], r[t_], r[t_]))

    def loop(self):
        while True:
            self.flush(); time.sleep(10)


def recent(seconds):
    """The last half hour in the form the pages use, so a restart does not empty the charts."""
    try:
        db = setup(); db.row_factory = sqlite3.Row
        rows = db.execute("SELECT * FROM sample WHERE t>? ORDER BY t", (time.time() - seconds,)).fetchall(); db.close()
    except sqlite3.Error as e: print("record:", repr(e), flush=True); return []
    two = lambda a, b: None if a is None else [a, b]
    return [{"t": r["t"], "d": {l: r[l + "_down"] or 0 for l in LINKS}, "u": {l: r[l + "_up"] or 0 for l in LINKS}, "r": {l: r[l + "_rtt"] for l in LINKS},
             "v": [r["kmh"], r["gps_kmh"]], "p": two(r["lat"], r["lon"]), "g": two(r["gps_lat"], r["gps_lon"]), "m": r["limit_kmh"]} for r in rows]


def metres(a, b, c, d): return 111200 * math.hypot(a - c, (b - d) * math.cos(math.radians(a)))


def halts(db, start, end, stations):
    """Every time the train stood still for 20 s or more, and whether that was at a stop of its timetable."""
    out, cur = [], None
    for t, v, la, lo in db.execute("SELECT t, kmh, lat, lon FROM sample WHERE t BETWEEN ? AND ? AND kmh IS NOT NULL ORDER BY t", (start, end)):
        if v >= 3: cur = None; continue
        if cur and t - cur["end"] < 600: cur["end"] = t  # also across a short hole in the recording
        else: cur = {"start": t, "end": t, "lat": None, "lon": None}; out.append(cur)
        if la is not None: cur["lat"], cur["lon"] = la, lo
    r = db.execute("SELECT data FROM raw WHERE source='trip' AND t BETWEEN ? AND ? ORDER BY t DESC LIMIT 1", (start, end + 60)).fetchone()
    stops = [(x, *stations[str(x.get("stationEvaNumber"))]) for x in (json.loads(r[0]).get("stops") or [] if r else []) if str(x.get("stationEvaNumber")) in stations]
    res = []
    for h in out:
        if h["end"] - h["start"] < 20: continue
        h.update(name=None, planned=None if not stops or h["lat"] is None else False, due=None)
        if h["lat"] is not None and stops:
            d, x = min(((metres(h["lat"], h["lon"], la, lo), x) for x, la, lo in stops), key=lambda p: p[0])
            if d < 800: h.update(name=x.get("stationName"), planned=not x.get("cancelled"), due=x.get("scheduledTime"))
        res.append(h)
    return res


def journey(trip=None, points=600, stations=None):
    """One trip, thinned out for the charts, and the list of all trips."""
    db = setup(); db.row_factory = sqlite3.Row
    try:
        trips = [dict(r) for r in db.execute("SELECT * FROM trip ORDER BY start DESC LIMIT 100")]
        it = next((x for x in trips if trip is None or x["id"] == trip), None)
        if not it: return {"trips": trips, "trip": None, "points": []}
        step = max(2, (it["end"] - it["start"]) / points)
        q = """SELECT min(t) t, avg(kmh) v, max(kmh) top, max(limit_kmh) m, avg(lat) lat, avg(lon) lon, max(tunnel IS NOT NULL) tun, avg(lte_rsrp) lte, avg(nr_rsrp) nr,
               avg(eth0_down+wlan1_down+android_down+iphone_down) d, avg(eth0_up+wlan1_up+android_up+iphone_up) u, avg(eth0_rtt) r0, avg(wlan1_rtt) r1,
               max(net) net, avg(wifi_dbm) wifi FROM sample WHERE t BETWEEN ? AND ? GROUP BY CAST((t-?)/? AS INT) ORDER BY 1"""
        pts = [{k: round(r[k], 5) if isinstance(r[k], float) else r[k] for k in r.keys()} for r in db.execute(q, (it["start"], it["end"], it["start"], step))]
        s = db.execute("""SELECT max(kmh) top, avg(CASE WHEN kmh>5 THEN kmh END) moving, sum(kmh)*2/3600 km, avg(CASE WHEN kmh>5 AND limit_kmh>0 THEN 100.0*kmh/limit_kmh END) share,
               avg(CASE WHEN net LIKE '5G%' THEN 100.0 WHEN net IS NOT NULL THEN 0 END) five, count(DISTINCT tower) towers, max(eth0_down+wlan1_down+android_down+iphone_down) fast
               FROM sample WHERE t BETWEEN ? AND ?""", (it["start"], it["end"])).fetchone()
        return {"trips": trips, "trip": it, "step": step, "points": pts, "sum": dict(s), "halts": halts(db, it["start"], it["end"], stations or {})}
    finally: db.close()


def table(start, end):
    """CSV lines."""
    db = setup()
    try:
        yield ",".join(NAMES) + "\n"
        cell = lambda v: "" if v is None else '"%s"' % v.replace('"', '""') if isinstance(v, str) else str(v)
        for r in db.execute("SELECT %s FROM sample WHERE t BETWEEN ? AND ? ORDER BY t" % ",".join(NAMES), (start, end)): yield ",".join(map(cell, r)) + "\n"
    finally: db.close()
