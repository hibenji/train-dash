#!/usr/bin/env python3
"""Train bonding dashboard. Standard library only; runs as root on the Pi."""
import glob, gzip, hmac, http.client, json, math, os, re, select, signal, socket, sqlite3, ssl, struct, subprocess, threading, time, tty
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
import osm, rail as railmap, record, router as zte, towers as masts

HERE = os.path.dirname(os.path.abspath(__file__))
CONF = "/etc/mqvpn/client-train.conf"
USAGE = "/var/lib/train-dash/usage.json"
UNIT = "mqvpn-client@train"
HOTSPOT_IP, HOTSPOT_NET, HOME_PROFILE = "10.77.0.1", "10.77.0.", "wan-home-wifi"
LINKS = ["eth0", "wlan1", "android", "iphone"]
SCHEDULERS = ["minrtt", "wlb", "wlb_udp_pin", "failover"]
STEP = 2
lock = threading.Lock()
change_lock = threading.Lock()
history = deque(maxlen=1800 // STEP)
state = {"links": {}, "ready": False}
speed = {"running": False, "mbps": None, "at": None, "error": None}


def run(*cmd, timeout=15):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, p.stdout.strip(), p.stderr.strip()
    except (subprocess.TimeoutExpired, OSError) as e:
        return 1, "", str(e)


def ctl(*args):
    try:
        return json.loads(run("mqvpnctl", "--json", *args, timeout=4)[1])
    except ValueError:
        return {}


def read(path, default=""):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return default


def write_atomic(path, text, mode=0o600):
    tmp = path + ".new"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(fd, "w") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


rails = railmap.Rail(HERE + "/rail.db")
towers = masts.Towers(HERE + "/towers.db")
streets = osm.Osm("/var/lib/train-dash/map.db" if os.geteuid() == 0 else ":memory:")
box = zte.Router()
rec = record.Recorder()


def nm_split(line):
    return [p.replace("\\:", ":").replace("\\\\", "\\") for p in re.split(r"(?<!\\):", line)]


# ---------- mqvpn config ----------
def get_config():
    cfg = {"scheduler": "minrtt", "roles": {l: "off" for l in LINKS},
           "boost": False, "reorder": False, "reinjection": "off"}
    sec = ""
    for line in read(CONF).splitlines():
        line = line.strip()
        if line.startswith("["):
            sec = line.strip("[]").lower()
        elif "=" in line and not line.startswith("#"):
            k, v = [x.strip() for x in line.split("=", 1)]
            k = k.lower()
            if sec == "multipath":
                if k == "scheduler": cfg["scheduler"] = v
                elif k == "path" and v in LINKS: cfg["roles"][v] = "on"
                elif k == "backuppath" and v in LINKS: cfg["roles"][v] = "backup"
                elif k == "reinjection": cfg["reinjection"] = v
            elif sec == "hybrid" and k == "enabled": cfg["boost"] = v.lower() == "true"
            elif sec == "reorder" and k == "enabled": cfg["reorder"] = v.lower() == "true"
    return cfg


def set_config(d):
    sched, roles = d.get("scheduler"), d.get("roles") or {}
    if sched not in SCHEDULERS: raise ValueError("Unknown mode")
    if d.get("reinjection") not in ("off", "idle", "deadline"): raise ValueError("Unknown dropout setting")
    if set(roles) != set(LINKS) or any(r not in ("on", "backup", "off") for r in roles.values()):
        raise ValueError("Unknown link setting")
    if "backup" in roles.values() and sched != "failover":
        raise ValueError("Backup links need the Failover mode")
    if "on" not in roles.values(): raise ValueError("At least one link must be on")
    keep, sec = [], ""
    for line in read(CONF).splitlines():
        if line.strip().startswith("["): sec = line.strip().strip("[]").lower()
        if sec not in ("multipath", "hybrid", "reorder"): keep.append(line)
    b = lambda x: "true" if x else "false"
    out = "\n".join(keep).rstrip() + "\n\n[Multipath]\nScheduler = %s\nRequestServerScheduler = true\n" % sched
    out += "Reinjection = %s\n" % d["reinjection"]
    out += "".join("Path = %s\n" % l for l in LINKS if roles[l] == "on")
    out += "".join("BackupPath = %s\n" % l for l in LINKS if roles[l] == "backup")
    out += "\n[Hybrid]\nEnabled = %s\n\n[Reorder]\nEnabled = %s\n" % (b(d.get("boost")), b(d.get("reorder")))
    write_atomic(CONF + ".bak", read(CONF) + "\n")
    write_atomic(CONF, out)
    run("systemctl", "restart", "--no-block", UNIT)
    return "Saved. The tunnel is reconnecting."


# ---------- sampling ----------
def load_usage():
    try:
        return json.loads(read(USAGE))
    except ValueError:
        return {"since": time.time(), "links": {}}


usage = load_usage()


def wifi_info():
    out = run("iw", "dev", "wlan1", "link")[1]
    g = lambda p: (re.search(p, out) or [None, None])[1]
    return {"ssid": g(r"SSID: (.*)"), "signal": int(g(r"signal: (-?\d+)") or 0) or None}


def devices():
    names = {}
    for l in read("/var/lib/NetworkManager/dnsmasq-wlan0.leases").splitlines():
        p = l.split()
        if len(p) >= 4: names[p[1].lower()] = (p[2], "" if p[3] == "*" else p[3])
    res = []
    for block in re.split(r"^Station ", run("iw", "dev", "wlan0", "station", "dump")[1], flags=re.M)[1:]:
        mac = block[:17].lower()
        g = lambda p: (re.search(p, block) or [None, None])[1]
        ip, name = names.get(mac, ("", ""))
        res.append({"mac": mac, "ip": ip, "name": name, "signal": int(g(r"signal:\s+(-?\d+)") or 0) or None,
                    "down": int(g(r"tx bytes:\s*(\d+)") or 0), "up": int(g(r"rx bytes:\s*(\d+)") or 0),
                    "seconds": int(g(r"connected time:\s*(\d+)") or 0)})
    return res


def login_check():
    """True when Wi-Fi intercepts plain HTTP, i.e. it wants a login."""
    code = run("curl", "-4", "-s", "-o", "/dev/null", "-m", "5", "--interface", "wlan1", "-w", "%{http_code}",
               "http://connectivitycheck.gstatic.com/generate_204", timeout=8)[1]
    return {"204": False, "000": None, "": None}.get(code, True)


def slow_sampler():
    while True:
        try:
            wifi = wifi_info()
            info = {"wifi": wifi, "login": login_check() if wifi["ssid"] else None}
            with lock: state.update(info)
        except Exception as e:
            print("slow sampler:", e, flush=True)
        time.sleep(20)


# ---------- where we are: the USB GPS module and the train's own portal ----------
places, stations = {}, {}
tls = ssl.create_default_context()
news = threading.Condition(lock)  # wakes the open pages when a position or speed changes
live = {"n": 0, "pages": 0}


def publish(key, value):
    with news:
        if state.get(key) != value:
            state[key] = value
            live["n"] += 1
            news.notify_all()


def load_places():
    """Town names from GeoNames (geonames.org, CC BY 4.0), kept here so the position is never sent anywhere."""
    for l in read(HERE + "/places.tsv").splitlines():
        n, la, lo, c = l.split("\t")
        places.setdefault((int(float(la)), int(float(lo))), []).append((float(la), float(lo), n, c))
    for l in read(HERE + "/stations.tsv").splitlines():  # station numbers and positions: Trainline EU, ODbL
        n, la, lo = l.split("\t")
        stations[n] = (float(la), float(lo))


def near(la, lo):
    best, k = None, math.cos(math.radians(la))
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for a, o, n, c in places.get((int(la) + i, int(lo) + j), ()):
                d = (a - la) ** 2 + ((o - lo) * k) ** 2
                if best is None or d < best[0]: best = (d, n, c)
    if not best: return None
    km = math.sqrt(best[0]) * 111.2
    return {"name": best[1], "country": best[2], "km": round(km, 1)} if km < 30 else None


def nmea(line, g):
    """Feed one NMEA sentence into g. Returns True when it completes a position report."""
    m = re.fullmatch(r"\$(G[A-Z](RMC|GGA|GSV),[^*]*)\*([0-9A-F]{2})", line)
    if not m: return False
    x = 0
    for ch in m[1]: x ^= ord(ch)
    if x != int(m[3], 16): return False
    f = m[1].split(",")
    deg = lambda v, h: (int(float(v) / 100) + (float(v) % 100) / 60) * (-1 if h in "SW" else 1)
    if m[2] == "GSV":
        if f[2] == "1": g["heard"] = 0
        g["heard"] = g.get("heard", 0) + sum(1 for i in range(7, len(f), 4) if f[i].strip("0"))
    elif m[2] == "GGA":
        g["sats"] = int(f[7] or 0)
        g["alt"] = round(float(f[9])) if f[6] not in ("", "0") and f[9] else None
    else:
        ok = f[2] == "A" and f[3] and f[5]
        g["fix"] = bool(ok)
        g["lat"], g["lon"] = (round(deg(f[3], f[4]), 6), round(deg(f[5], f[6]), 6)) if ok else (None, None)
        g["kmh"] = round(float(f[7]) * 1.852, 1) if ok and f[7] else None
        return True
    return False


def gps_reader():
    while True:
        fd = None
        try:
            dev = next(iter(glob.glob("/dev/serial/by-id/*u-blox*")), None)
            if dev:
                fd, buf, g = os.open(dev, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK), b"", {}
                tty.setraw(fd)
                publish("gps", {"fix": False, "heard": 0})
                while select.select([fd], [], [], 5)[0]:
                    data = os.read(fd, 4096)
                    if not data: break
                    *lines, buf = (buf + data)[-8192:].split(b"\n")
                    for l in lines:
                        try: done = nmea(l.decode("ascii", "ignore").strip(), g)
                        except (ValueError, IndexError): continue
                        if done:
                            pos = {**g, "near": near(g["lat"], g["lon"]) if g["fix"] else None}
                            publish("gps", pos)
        except Exception as e:
            print("gps:", repr(e), flush=True)
        finally:
            if fd is not None: os.close(fd)
        publish("gps", None)
        time.sleep(3)


def wlan1_lookup(name):
    """Ask the train Wi-Fi's own DNS server; the public address of the portal has no train data."""
    dns = run("nmcli", "-g", "IP4.DNS", "dev", "show", "wlan1")[1].split(" ")[0].strip()
    if not dns: return None
    q = b"\x12\x34\x01\0\0\x01\0\0\0\0\0\0" + b"".join(bytes([len(p)]) + p.encode() for p in name.split(".")) + b"\0\0\x01\0\x01"
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, b"wlan1")
        s.settimeout(3); s.sendto(q, (dns, 53)); r = s.recv(2000)
    i = len(q)
    for _ in range(struct.unpack(">H", r[6:8])[0]):
        i += 2 if r[i] >= 192 else r[i:].index(0) + 1
        t, _c, _ttl, n = struct.unpack(">HHIH", r[i:i + 10]); i += 10
        if t == 1: return ".".join(map(str, r[i:i + 4]))
        i += n
    return None


portal_conn = [None]


def on_board(ip, path):
    """One request to the train's portal over train Wi-Fi, on a connection that stays open."""
    try:
        if not portal_conn[0]:
            raw = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            try:
                raw.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, b"wlan1")
                raw.settimeout(5); raw.connect((ip, 443))
                c = http.client.HTTPSConnection("iceportal.de", timeout=5)
                c.sock = tls.wrap_socket(raw, server_hostname="iceportal.de")
            except BaseException:
                raw.close(); raise
            portal_conn[0] = c
        c = portal_conn[0]
        c.request("GET", "/api1/rs/" + path, headers={"Accept": "application/json", "User-Agent": "Mozilla/5.0"})
        r = c.getresponse(); body = r.read(200001)
        if r.status != 200 or len(body) > 200000: raise ValueError("unexpected answer")
        d = json.loads(body)
        if not isinstance(d, dict): raise ValueError("unexpected answer")
        return d
    except (ValueError, OSError, http.client.HTTPException) as e:
        if portal_conn[0]: portal_conn[0].close()
        portal_conn[0] = None
        raise ValueError(str(e))


def trip_info(d):
    s = lambda v: str(v)[:60] if v else None
    stops = []
    for i, x in enumerate((d.get("stops") or [])[:80]):
        la, lo = stations.get(str(x.get("stationEvaNumber")), (None, None))
        stops.append({"i": i, "name": s(x.get("stationName")) or "?", "t": s(x.get("actualTime")), "plan": s(x.get("scheduledTime")),
                      "platform": s(x.get("actualPlatform")), "cancelled": bool(x.get("cancelled")), "lat": la, "lon": lo})
    # the train names the current stop only while it stands there, otherwise the next one
    at = d.get("actualCurrentStop")
    return {"stops": stops, "at": at is not None, "cur": int(d.get("actualNextStop") or 0) if at is None else int(at)} if stops else None


def train_reader():
    ip, good, wait, asked = None, 0, 3, 0
    while True:
        try:
            if not ip:
                ip = wlan1_lookup("iceportal.de")
                # only a private address is the server on board
                if ip and not re.match(r"(10|192\.168|172\.(1[6-9]|2\d|3[01]))\.", ip): ip = None
            if ip:
                d = on_board(ip, "status")
                rec.raw("train", d, ("serverTime",))
                num = lambda k: float(d[k]) if isinstance(d.get(k), (int, float)) else None
                la, lo, v = num("latitude"), num("longitude"), num("speed")
                valid = d.get("gpsStatus") == "VALID" and la is not None and lo is not None and abs(la) <= 90 and abs(lo) <= 180
                name = " ".join(str(d[k])[:8] for k in ("trainType", "vzn") if d.get(k))
                publish("train", {"name": name, "kmh": v, "fix": valid, "internet": str(d["internet"])[:20] if d.get("internet") else None, "lat": la if valid else None,
                                  "lon": lo if valid else None, "near": near(la, lo) if valid else None})
                good, wait = time.monotonic(), 1  # the portal itself has new values about every 10 s
                if good - asked > 20:
                    asked = good
                    try:
                        raw = on_board(ip, "trip"); trip = trip_info(raw)
                        if trip: rec.raw("trip", raw)
                    except (ValueError, TypeError, AttributeError): trip = None
                    if trip:
                        with lock: state["trip"] = trip
        except (ValueError, OSError, IndexError, struct.error):
            ip = None
        except Exception as e:
            ip = None; print("train:", repr(e), flush=True)
        if time.monotonic() - good > 20:
            wait = 15
            publish("train", None)
            with lock: state["trip"] = None
        time.sleep(wait)


def rail_reader():
    """Speed limit of the track we are on. The portal has a new position only every 10 s, so in between we move on by speed."""
    old, at = None, 0
    while True:
        try:
            with lock: a, b = state.get("gps") or {}, state.get("train") or {}
            o = a if a.get("lat") is not None else b
            if o.get("lat") is None:
                old = None; rails.last, rails.ahead = None, []; publish("rail", None)
            else:
                pos, now = (o["lat"], o["lon"]), time.monotonic()
                if pos != old: old, at = pos, now; rails.move(*pos)
                v = o.get("kmh") or 0
                publish("rail", rails.info(v / 3.6 * min(now - at, 15) if v > 3 else 0))
        except Exception as e: print("rail:", repr(e), flush=True)
        time.sleep(1)


def tower_place(r):
    """Where the 4G tower in use stands. 5G standalone numbers its cells differently, so it is not looked up."""
    if str(r.get("raw_net")).upper() in ("SA", "5G"): return None
    with lock: o = next((o for o in (state.get(k) or {} for k in ("gps", "train")) if o.get("lat") is not None), None)
    p = towers.find(r.get("network"), r.get("tower"), o and (o["lat"], o["lon"]))
    if p: p["near"] = near(p["lat"], p["lon"])
    return p


def router_reader():
    fails = 0
    while True:
        try:
            raw = box.read(); fails = 0
            rec.raw("router", raw)
            r = {**zte.tidy(raw), "note": box.note}
            r["place"] = tower_place(r)
        except ValueError:
            fails += 1; r = None
        except Exception as e:
            fails += 1; r = None; print("router:", repr(e), flush=True)
        if r or fails > 3:
            with lock: state["router"] = r
        time.sleep(4 if fails < 4 else 15)


def late(trip):
    """Name of the next stop and the delay there in minutes."""
    s = next((x for x in (trip or {}).get("stops", ()) if x["i"] == trip["cur"]), None)
    if not s: return None, None
    try:
        p = [time.mktime(time.strptime(s[k][:19], "%Y-%m-%dT%H:%M:%S")) for k in ("t", "plan")]
        return s["name"], round((p[0] - p[1]) / 60)
    except (TypeError, ValueError): return s["name"], None


def keep(point, links):
    """One row for the log."""
    g = lambda k: state.get(k) or {}
    with lock: t, b, r, m, w, trip = g("train"), g("gps"), g("rail"), g("router"), g("wifi"), state.get("trip")
    stop, delay = late(trip); l4, l5 = m.get("lte") or {}, m.get("nr") or {}
    row = {"t": point["t"], "clock_ok": int(os.path.exists("/run/systemd/timesync/synchronized")), "train": t.get("name") or None, "lat": t.get("lat"), "lon": t.get("lon"), "kmh": t.get("kmh"),
           "limit_kmh": r.get("limit"), "line": r.get("line"), "tunnel": (r["tunnel"] if isinstance(r["tunnel"], str) else "yes") if r.get("tunnel") else None,
           "next_stop": stop, "late_min": delay, "gps_lat": b.get("lat"), "gps_lon": b.get("lon"), "gps_kmh": b.get("kmh"), "gps_alt": b.get("alt"), "gps_sats": b.get("sats"),
           "train_internet": t.get("internet"), "wifi_dbm": w.get("signal"), "net": m.get("net"), "operator": m.get("operator"), "bars": m.get("bars"), "tower": m.get("tower"), "cell": m.get("cell"),
           "lte_rsrp": l4.get("rsrp"), "lte_rsrq": l4.get("rsrq"), "lte_snr": l4.get("snr"), "lte_bands": "+".join("B%d" % x["band"] for x in l4.get("bands", ())) or None,
           "nr_rsrp": l5.get("rsrp"), "nr_rsrq": l5.get("rsrq"), "nr_snr": l5.get("snr"), "nr_band": l5.get("band"), "router_temp": m.get("temp")}
    for l in LINKS: row.update({l + "_down": round(links[l]["down"]), l + "_up": round(links[l]["up"]), l + "_rtt": links[l]["rtt"], l + "_loss": links[l]["loss"]})
    rec.sample(row)


def cpu_times():
    v = [int(x) for x in read("/proc/stat").splitlines()[0].split()[1:9]]
    return sum(v), v[3] + v[4]


def sampler():
    prev, prev_t, prev_cpu, prev_pk, n = {}, None, cpu_times(), {}, 0
    extra = {}
    while True:
        t0 = time.monotonic()
        try:
            st = ctl("status")
            if n % 3 == 0:
                extra = {"hybrid": ctl("stats", "hybrid"), "reorder": ctl("stats", "reorder"),
                         "events": ctl("events").get("events", [])[-150:], "devices": devices(),
                         "portal": "700:" in run("ip", "rule")[1], "config": get_config(),
                         "hotspot": hotspot_info(),
                         "throttled": run("vcgencmd", "get_throttled")[1].split("=")[-1]}
            # after a phone was replugged its old, closed path stays in the list next to the new one: the working one counts
            paths = {p["interface"]: p for p in sorted(st.get("paths", []), key=lambda p: {"active": 2, "standby": 1}.get(p.get("state"), 0))}
            now, links, point = time.monotonic(), {}, {"t": round(time.time(), 1), "d": {}, "u": {}, "r": {}}
            up = st.get("session", {}).get("state") == "connected"
            for l in LINKS:
                base = "/sys/class/net/%s/" % l
                there = os.path.exists(base) and "dummy" not in os.path.realpath(base + "device/driver")
                carrier = there and read(base + "carrier", "0") == "1"
                rx, tx = (int(read(base + "statistics/%s_bytes" % k, "0")) for k in ("rx", "tx"))
                orx, otx = prev.get(l, (rx, tx))
                # counters restart at zero when a phone is replugged
                drx, dtx = (rx - orx if rx >= orx else rx), (tx - otx if tx >= otx else tx)
                prev[l] = (rx, tx)
                dt = (now - prev_t) if prev_t else 0
                u = usage["links"].setdefault(l, {"down": 0, "up": 0})
                u["down"] += drx; u["up"] += dtx
                p = paths.get(l, {})
                pk, opk = (p.get("pkt_sent", 0), p.get("pkt_lost", 0)), prev_pk.get(l, (0, 0))
                prev_pk[l] = pk
                ds, dl = pk[0] - opk[0], pk[1] - opk[1]
                active = up and p.get("state") in ("active", "standby")
                links[l] = {"present": there, "carrier": carrier, "path": p.get("state") if up else None,
                            "rtt": p.get("srtt_ms") if active else None,
                            "loss": round(100 * max(dl, 0) / ds, 1) if active and ds >= 20 else None,
                            "down": drx * 8 / dt if dt else 0, "up": dtx * 8 / dt if dt else 0,
                            "used_down": u["down"], "used_up": u["up"]}
                point["d"][l], point["u"][l] = round(links[l]["down"]), round(links[l]["up"])
                point["r"][l] = links[l]["rtt"]
            prev_t = now
            with lock: point["v"] = [(state.get(k) or {}).get("kmh") for k in ("train", "gps")]
            with lock: point["p"], point["g"] = [[o["lat"], o["lon"]] if o.get("lat") is not None else None for o in (state.get(k) or {} for k in ("train", "gps"))]
            with lock: point["m"], m = (state.get("rail") or {}).get("limit"), state.get("router") or {}
            point["c"] = {k: m.get(k) for k in ("tower", "network", "operator", "place")} if m.get("tower") else None
            keep(point, links)
            tot, idle = cpu_times()
            cpu = 100 * (1 - (idle - prev_cpu[1]) / max(1, tot - prev_cpu[0])); prev_cpu = (tot, idle)
            mem = dict(re.findall(r"(\w+):\s+(\d+)", read("/proc/meminfo")))
            for e in ("server",): st.get(e, {}).pop("authenticated", None)
            with lock:
                state.update(extra)
                state.update({"ready": True, "links": links, "usage_since": usage["since"], "speed": dict(speed), "log": rec.status,
                    "session": st.get("session", {}), "server": st.get("server", {}), "tunnel": st.get("tunnel", {}),
                    "traffic": st.get("traffic", {}), "multipath": st.get("multipath", {}),
                    "negotiated": st.get("negotiated", {}),
                    "system": {"cpu": round(cpu), "temp": round(int(read("/sys/class/thermal/thermal_zone0/temp", "0")) / 1000, 1),
                               "mem": round(100 * (1 - int(mem["MemAvailable"]) / int(mem["MemTotal"]))),
                               "uptime": float(read("/proc/uptime", "0").split()[0])}})
                history.append(point)
            n += 1
            if n % 30 == 0: write_atomic(USAGE, json.dumps(usage))
        except Exception as e:
            print("sampler:", repr(e), flush=True)
        time.sleep(max(0.2, STEP - (time.monotonic() - t0)))


# ---------- actions ----------
def hotspot_info():
    v = run("nmcli", "-g", "802-11-wireless.ssid,802-11-wireless.band", "con", "show", "hotspot")[1].splitlines()
    return {"ssid": v[0] if v else "", "band": v[1] if len(v) > 1 else ""}


def hotspot_password():
    return run("nmcli", "-s", "-g", "802-11-wireless-security.psk", "con", "show", "hotspot")[1].replace("\\:", ":").replace("\\\\", "\\")


def scan(_):
    best = {}
    for l in run("nmcli", "-t", "-f", "ACTIVE,SSID,SIGNAL,SECURITY", "dev", "wifi", "list", "ifname", "wlan1", "--rescan", "yes", timeout=30)[1].splitlines():
        p = nm_split(l)
        if len(p) == 4 and p[1]:
            e = {"active": p[0] == "yes", "ssid": p[1], "signal": int(p[2] or 0), "security": p[3]}
            o = best.get(p[1])
            if not o or (e["active"], e["signal"]) > (o["active"], o["signal"]): best[p[1]] = e
    saved = {s for s, _ in wifi_profiles()}
    for e in best.values(): e["saved"] = e["ssid"] in saved
    return {"networks": sorted(best.values(), key=lambda e: (-e["active"], -e["signal"]))}


def wifi_profiles():
    res = []
    for l in run("nmcli", "-t", "-f", "NAME,TYPE", "con", "show")[1].splitlines():
        p = nm_split(l)
        if p[1] == "802-11-wireless" and p[0].startswith("wan-"):
            res.append((run("nmcli", "-e", "no", "-g", "802-11-wireless.ssid", "con", "show", p[0])[1], p[0]))
    return res


def join(d):
    ssid, pw, sec = str(d.get("ssid", "")), str(d.get("password", "")), str(d.get("security", ""))
    if not 1 <= len(ssid.encode()) <= 32: raise ValueError("Enter a network name")
    if pw and not 8 <= len(pw) <= 63: raise ValueError("Wi-Fi passwords have 8 to 63 characters")
    run("/usr/local/bin/train", "portal", "off")
    name = next((n for s, n in wifi_profiles() if s == ssid), None)
    created = False
    if name is None:
        name, created = "wan-" + ssid, True
        cmd = ["nmcli", "con", "add", "type", "wifi", "con-name", name, "ifname", "wlan1", "ssid", ssid,
               "ipv4.route-metric", "400", "ipv6.method", "disabled"]
        if pw: cmd += ["wifi-sec.key-mgmt", "sae" if "WPA3" in sec and "WPA2" not in sec else "wpa-psk", "wifi-sec.psk", pw]
        rc, _, err = run(*cmd)
        if rc: raise ValueError(err or "Could not save the network")
    elif pw:
        run("nmcli", "con", "modify", name, "wifi-sec.psk", pw)
    rc, _, err = run("nmcli", "-w", "35", "con", "up", name, timeout=45)
    if rc:
        if created: run("nmcli", "con", "delete", name)
        raise ValueError("Could not join %s. Check the password and signal." % ssid)
    with lock: state["wifi"], state["login"] = wifi_info(), None
    return "Joined %s." % ssid


def portal(d):
    rc, out, err = run("/usr/local/bin/train", "portal", "on" if d.get("on") else "off")
    if rc: raise ValueError(out or err or "Could not switch login mode")
    with lock: state["portal"] = bool(d.get("on"))
    return "Login mode is on." if d.get("on") else "Login mode is off. The hotspot is bonded again."


def later(*cmd):
    threading.Thread(target=lambda: (time.sleep(1.5), run(*cmd, timeout=60)), daemon=True).start()


def hotspot(d):
    ssid, pw, band = str(d.get("ssid", "")), str(d.get("password", "")), d.get("band")
    if not 1 <= len(ssid.encode()) <= 32: raise ValueError("The name must be 1 to 32 characters")
    if pw and not (8 <= len(pw) <= 63 and pw.isascii() and pw.isprintable()): raise ValueError("The password must be 8 to 63 plain characters")
    if band not in ("a", "bg"): raise ValueError("Unknown band")
    cmd = ["nmcli", "con", "modify", "hotspot", "802-11-wireless.ssid", ssid, "802-11-wireless.band", band,
           "802-11-wireless.channel", "36" if band == "a" else "1"]
    if pw: cmd += ["wifi-sec.psk", pw]
    rc, _, err = run(*cmd)
    if rc: raise ValueError(err or "Could not save the hotspot")
    later("nmcli", "con", "up", "hotspot")
    return "Saved. The hotspot is restarting; reconnect your devices."


def power(d):
    what = d.get("what")
    if what == "tunnel": run("systemctl", "restart", "--no-block", UNIT); return "The tunnel is restarting."
    write_atomic(USAGE, json.dumps(usage))
    if what == "reboot": later("systemctl", "reboot"); return "The Pi is rebooting. This takes about a minute."
    if what == "off": later("systemctl", "poweroff"); return "The Pi is shutting down. Wait 10 seconds before unplugging it."
    raise ValueError("Unknown action")


def reset_usage(_):
    with lock:
        usage["since"] = time.time()
        for u in usage["links"].values(): u.update(down=0, up=0)
    write_atomic(USAGE, json.dumps(usage))
    return "Data counters reset."


def speedtest(_):
    if speed["running"]: raise ValueError("A speed test is already running")
    speed.update(running=True, error=None)
    def work():
        try:
            out = run("curl", "-4", "-s", "-o", "/dev/null", "-m", "8", "-w", "%{speed_download}",
                      "https://fsn1-speed.hetzner.com/100MB.bin", timeout=12)[1]
            v = float(out or 0) * 8 / 1e6
            speed.update(mbps=round(v, 1) if v else None, at=time.time(), error=None if v else "No connection")
        except ValueError:
            speed.update(error="The test failed")
        finally:
            speed["running"] = False
    threading.Thread(target=work, daemon=True).start()
    return "Speed test started."


ACTIONS = {"scan": scan, "join": join, "portal": portal, "config": set_config, "hotspot": hotspot,
           "power": power, "reset-usage": reset_usage, "speedtest": speedtest, "unlock": lambda d: "Unlocked."}


# ---------- web ----------
PAGES = {"/flow": ("flow.html", "text/html; charset=utf-8"), "/flow.js": ("flow.js", "text/javascript; charset=utf-8"),
         "/map.json": ("map.json", "application/json"), "/limits.json": ("limits.json", "application/json")}
home_cache = [0.0, ""]


def home_ip():
    """wlan1's address, but only while it is on the home Wi-Fi profile."""
    if time.monotonic() - home_cache[0] > 5:
        v = run("nmcli", "-g", "GENERAL.CONNECTION,IP4.ADDRESS", "dev", "show", "wlan1")[1].splitlines()
        home_cache[:] = [time.monotonic(), v[1].split("/")[0] if len(v) > 1 and v[0] == HOME_PROFILE else ""]
    return home_cache[1]


class Handler(BaseHTTPRequestHandler):
    timeout = 15
    server_version, sys_version = "train", ""

    def log_message(self, *a): pass

    def zone(self):
        """hotspot, home or None (refused, e.g. a stranger on train Wi-Fi)."""
        local, peer = self.connection.getsockname()[0], self.client_address[0]
        host = (self.headers.get("Host") or "").split(":")[0].lower()
        if local == HOTSPOT_IP and peer.startswith(HOTSPOT_NET) and host in (HOTSPOT_IP, "train.lan"): return "hotspot"
        if local == home_ip() and host in (local, "bonding", "bonding.home", "bonding.local"): return "home"
        return None

    def send(self, code, body, ctype="application/json", more=()):
        if not isinstance(body, bytes): body = json.dumps(body).encode()
        self.send_response(code)
        for k, v in (("Content-Type", ctype), ("Content-Length", str(len(body))), *(more or [("Cache-Control", "no-store")]),
                     ("X-Frame-Options", "DENY"), ("X-Content-Type-Options", "nosniff"),
                     ("Content-Security-Policy", "default-src 'self'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src data:")):
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        z = self.zone()
        if not z: return self.send(403, {"error": "Only available on the hotspot"})
        if self.path == "/":
            with open(HERE + "/index.html", "rb") as f: return self.send(200, f.read(), "text/html; charset=utf-8")
        if self.path.split("?")[0] in PAGES:
            name, ctype = PAGES[self.path.split("?")[0]]
            with open(os.path.join(HERE, name), "rb") as f: return self.send(200, f.read(), ctype)
        if self.path == "/api/state":
            with lock: return self.send(200, {**state, "zone": z, "now": time.time(), "last": history[-1] if history else None})
        if self.path == "/api/live": return self.live()
        if self.path == "/api/history":
            with lock: return self.send(200, list(history))
        if m := re.fullmatch(r"/rail/(\d{1,6})", self.path):  # tracks with speed limits, one tile
            return self.send(200, rails.blob(int(m[1])) or gzip.compress(b"[]"), more=[("Content-Encoding", "gzip"), ("Cache-Control", "max-age=86400")])
        if m := re.fullmatch(r"/towers/(\d{1,6})", self.path):  # 4G towers, one tile
            return self.send(200, towers.blob(int(m[1])) or gzip.compress(b"[]"), more=[("Content-Encoding", "gzip"), ("Cache-Control", "max-age=86400")])
        if m := re.fullmatch(r"/osm/(\d{1,2})/(\d{1,5})/(\d{1,5})", self.path):  # detailed map, one tile; may be fetched from the internet
            b = streets.get(*map(int, m.groups()))
            if b is None: return self.send(404, {"error": "This part of the map is not available now"})
            return self.send(200, b, "application/vnd.mapbox-vector-tile", more=[("Cache-Control", "max-age=604800"), *([("Content-Encoding", "gzip")] if b else [])])
        u = urlsplit(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/api/journey": return self.send(200, record.journey(int(q["trip"]) if "trip" in q else None, stations=stations))
            if u.path == "/api/journey.csv" and z == "hotspot": return self.export(int(q["trip"]) if "trip" in q else None)
        except (ValueError, sqlite3.Error) as e: return self.send(400, {"error": str(e)})
        self.send(404, {"error": "Not found"})

    def export(self, trip):
        """The whole log, or one trip, as a table for a spreadsheet."""
        rec.flush()
        it = next((x for x in record.journey(trip, 1)["trips"] if x["id"] == trip), None) if trip is not None else {"train": "all", "start": 0, "end": 1e12}
        if not it: return self.send(404, {"error": "Not found"})
        self.send_response(200); self.close_connection = True
        name = "journey-%s.csv" % (re.sub(r"\W+", "-", it["train"]) + time.strftime("-%Y-%m-%d", time.localtime(it["start"])) if it["start"] else "all")
        for k, v in (("Content-Type", "text/csv; charset=utf-8"), ("Content-Disposition", 'attachment; filename="%s"' % name), ("Cache-Control", "no-store")): self.send_header(k, v)
        self.end_headers(); part = []
        for l in record.table(it["start"], it["end"]):
            part.append(l)
            if len(part) > 500: self.wfile.write("".join(part).encode()); part = []
        self.wfile.write("".join(part).encode())

    def live(self):
        """Server-sent events: push speed and position the moment they change."""
        with lock:
            if live["pages"] >= 20: full = True
            else: full = False; live["pages"] += 1
        if full: return self.send(503, {"error": "Too many open pages"})
        try:
            self.send_response(200)
            for k, v in (("Content-Type", "text/event-stream"), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff")):
                self.send_header(k, v)
            self.end_headers()
            seen = -1
            while True:
                with news:
                    if live["n"] == seen: news.wait(10)
                    fresh, seen = live["n"] != seen, live["n"]
                    data = json.dumps({"train": state.get("train"), "gps": state.get("gps"), "rail": state.get("rail")})
                self.wfile.write(("data: %s\n\n" % data if fresh else ": still here\n\n").encode())
        except OSError:
            pass  # the page was closed
        finally:
            with lock: live["pages"] -= 1

    def do_POST(self):
        z = self.zone()
        # the custom header cannot be sent cross-site without a CORS preflight, which is never granted
        if not z or self.headers.get("X-Train") != "1": return self.send(403, {"error": "Not allowed"})
        try:
            n = int(self.headers.get("Content-Length") or 0)
            d = json.loads(self.rfile.read(n) if 0 < n < 10000 else b"{}")
            act = ACTIONS.get(self.path.removeprefix("/api/"))
            if not act or not isinstance(d, dict): return self.send(404, {"error": "Not found"})
            if z == "home":
                real = hotspot_password()
                if not real or not hmac.compare_digest(str(d.get("key", "")).encode(), real.encode()):
                    time.sleep(1)
                    return self.send(401, {"error": "Enter the hotspot password to make changes from home Wi-Fi"})
            with change_lock: r = act(d)
            self.send(200, r if isinstance(r, dict) else {"ok": r})
        except ValueError as e:
            self.send(400, {"error": str(e)})


if __name__ == "__main__":
    load_places()
    history.extend(record.recent(history.maxlen * STEP))
    def stop(*_):  # systemd stops us: save what is still in memory
        rec.flush(); write_atomic(USAGE, json.dumps(usage)); os._exit(0)
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=stop).start())
    for f in (sampler, slow_sampler, gps_reader, train_reader, rail_reader, router_reader, rec.loop): threading.Thread(target=f, daemon=True).start()
    ThreadingHTTPServer.daemon_threads = True
    ThreadingHTTPServer(("0.0.0.0", 80), Handler).serve_forever()
