"""Where the 4G tower in use stands. Reads towers.db (made by tools/build-towers.py from OpenCelliD)."""
import math, os, sqlite3, threading

FAR = 40  # km. A tower further away than this is a wrong entry, or its number is now used somewhere else


class Towers:
    def __init__(self, path):
        self.lock = threading.Lock()
        self.db = sqlite3.connect("file:%s?mode=ro" % path, uri=True, check_same_thread=False) if os.path.exists(path) else None

    def one(self, q, *a):
        if not self.db: return None
        with self.lock: return self.db.execute(q, a).fetchone()

    def blob(self, k):
        """The towers in one tile as gzipped JSON: [[network, number, lat, lon], ...]"""
        r = self.one("SELECT z FROM tile WHERE k=?", k)
        return r[0] if r else None

    def find(self, net, tower, here=None):
        """Estimated place of a tower, and how far it is from here (lat, lon). None if unknown or not believable."""
        r = self.one("SELECT lat, lon, rough FROM tower WHERE net=? AND id=?", net, tower) if net and tower else None
        if not r: return None
        p = {"lat": r[0], "lon": r[1], "rough": r[2], "km": None}
        if here:
            d = math.hypot((r[0] - here[0]) * 111.2, (r[1] - here[1]) * 111.2 * math.cos(math.radians(here[0])))
            if d > FAR: return None
            p["km"] = round(d, 1)
        return p
