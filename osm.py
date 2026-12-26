"""Detailed map tiles (OpenStreetMap, through OpenFreeMap), fetched when somebody zooms in and then kept on the Pi.
The map service sees which area is looked at. It gets no exact position, and nothing is asked before a page zooms in."""
import gzip, http.client, json, math, os, shutil, sqlite3, threading, time
from urllib.parse import urlsplit

HOST, INFO = "tiles.openfreemap.org", "/planet"
AREA = (45, 5, 55.6, 19.2)       # south, west, north, east: the same limits as in flow/main.js
LOW, HIGH = 9, 14                # zoom levels that exist here
MOST = 10 * 1000 ** 3             # bytes on disk; what was not looked at for longest goes first
FREE = 3 * 1000 ** 3              # keep nothing new with less than this left on the card: the journey log needs the room
OLD = 180 * 86400                # after this a tile is fetched again, if there is a connection


class Osm:
    def __init__(self, path):
        self.lock, self.slots, self.idle, self.busy = threading.Lock(), threading.Semaphore(6), [], {}
        self.base, self.asked, self.down, self.folder = None, 0, 0, os.path.dirname(path) or "."
        try:
            self.db = sqlite3.connect(path, timeout=20, check_same_thread=False)
            self.db.execute("PRAGMA journal_mode=WAL")
            self.db.execute("CREATE TABLE IF NOT EXISTS tile (k INTEGER PRIMARY KEY, got REAL, used REAL, size INT, z BLOB)")
            self.db.execute("CREATE INDEX IF NOT EXISTS tile_used ON tile (used, size)")
            self.size = self.db.execute("SELECT coalesce(sum(size),0) FROM tile").fetchone()[0]
        except sqlite3.Error as e:
            self.db = None; print("map cache:", repr(e), flush=True)

    @staticmethod
    def inside(z, x, y):
        if not LOW <= z <= HIGH: return False
        n = 2 ** z; row = lambda a: (1 - math.asinh(math.tan(math.radians(a))) / math.pi) / 2 * n
        return int((AREA[1] + 180) / 360 * n) - 1 <= x <= int((AREA[3] + 180) / 360 * n) + 1 and int(row(AREA[2])) - 1 <= y <= int(row(AREA[0])) + 1

    def ask(self, path):
        """One request on a connection that is kept open: setting up a new one takes seconds on a train."""
        for again in (True, False):
            with self.lock: c = self.idle.pop() if self.idle else None
            old = c is not None; c = c or http.client.HTTPSConnection(HOST, timeout=12)
            try:
                c.request("GET", path, headers={"Accept-Encoding": "gzip", "User-Agent": "map-cache/1.0"})
                r = c.getresponse(); b = r.read(8000000); shut = r.will_close or not r.isclosed()
            except (OSError, http.client.HTTPException):
                c.close()
                if old and again:  # the server had closed it, and probably the others too
                    with self.lock: rest, self.idle = self.idle, []
                    for x in rest: x.close()
                    continue
                raise
            if shut: c.close()
            else:
                with self.lock: self.idle.append(c)
            return r.status, r.getheader("Content-Encoding") == "gzip", b

    def where(self, fresh=False):
        """The address of the current map; it changes about once a week."""
        if not self.base or fresh or time.time() - self.asked > 86400:
            s, z, b = self.ask(INFO)
            if s != 200: raise ValueError("map service: %s" % s)
            u = urlsplit(json.loads(gzip.decompress(b) if z else b)["tiles"][0])
            if u.hostname != HOST: raise ValueError("map service moved")
            self.base, self.asked = u.path, time.time()
        return self.base

    def fetch(self, z, x, y):
        for fresh in (False, True):
            s, packed, b = self.ask(self.where(fresh).replace("{z}", str(z)).replace("{x}", str(x)).replace("{y}", str(y)))
            if s == 200:
                if packed: gzip.decompress(b)  # a broken answer must not be kept
                return b if packed or not b else gzip.compress(b)
            if s == 204: return b""
        raise ValueError("map service: %s" % s)

    def row(self, k):
        if not self.db: return None
        with self.lock:
            r = self.db.execute("SELECT z, got, used FROM tile WHERE k=?", (k,)).fetchone()
            if r and time.time() - r[2] > 86400: self.db.execute("UPDATE tile SET used=? WHERE k=?", (time.time(), k)); self.db.commit()
        return r

    def keep(self, k, b):
        if not self.db or shutil.disk_usage(self.folder).free < FREE: return
        with self.lock:
            o = self.db.execute("SELECT size FROM tile WHERE k=?", (k,)).fetchone(); t = time.time()
            self.db.execute("INSERT OR REPLACE INTO tile VALUES (?,?,?,?,?)", (k, t, t, len(b), b)); self.size += len(b) - (o[0] if o else 0)
            while self.size > MOST:
                old = self.db.execute("SELECT k, size FROM tile ORDER BY used LIMIT 50").fetchall()
                if not old: break
                self.db.executemany("DELETE FROM tile WHERE k=?", [(r[0],) for r in old]); self.size -= sum(r[1] for r in old)
            self.db.commit()

    def get(self, z, x, y):
        """A tile as gzipped vector tile, b"" if it is empty. None if it is not here and cannot be fetched now."""
        if not self.inside(z, x, y): return None
        k = z << 40 | x << 20 | y
        with self.lock: turn = self.busy.setdefault(k, [threading.Lock(), 0]); turn[1] += 1
        try:
            with turn[0]:  # two pages may want the same tile
                try: r = self.row(k)
                except sqlite3.Error: r = None
                if r and time.time() - r[1] < OLD: return r[0]
                if time.monotonic() < self.down: return r and r[0]
                try:
                    with self.slots: b = self.fetch(z, x, y)
                except (OSError, ValueError, KeyError, EOFError, http.client.HTTPException) as e:
                    self.down = time.monotonic() + 5; print("map:", repr(e)[:200], flush=True)
                    return r and r[0]
                try: self.keep(k, b)
                except sqlite3.Error as e: print("map cache:", repr(e), flush=True)
                return b
        finally:
            with self.lock:
                turn[1] -= 1
                if not turn[1]: self.busy.pop(k, None)
