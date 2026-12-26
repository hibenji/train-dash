"""Reads the ZTE MC801A 5G router's own web interface. The password is in /etc/train-dash/router-password."""
import hashlib, http.client, json, os, time, urllib.parse, urllib.request

HOST = "192.168.5.1"
SECRET = "/etc/train-dash/router-password"
# Asked for but always empty on this firmware: CQI, MCS, MIMO layers, 5G cell ID, 5G bandwidth, processor and memory use.
SIGNAL = """network_type,network_provider,rmcc,rmnc,signalbar,simcard_roam,ppp_status,wan_connect_status,
lte_rsrp,lte_rsrq,lte_rssi,lte_snr,lte_rsrp_1,lte_rsrp_2,lte_rsrp_3,lte_rsrp_4,lte_snr_1,lte_snr_2,lte_snr_3,lte_snr_4,lte_pci,
cell_id,enodeb_id,lac_code,tac_code,wan_active_band,wan_active_channel,wan_lte_ca,lte_ca_pcell_band,lte_ca_pcell_bandwidth,lte_ca_pcell_freq,
lte_ca_scell_band,lte_ca_scell_bandwidth,lte_ca_scell_freq,lte_multi_ca_scell_info,lte_multi_ca_scell_sig_info"""
MORE = """Z5g_rsrp,Z5g_rsrq,Z5g_SINR,Z5g_rssi,5g_rx0_rsrp,5g_rx1_rsrp,5g_rx2_rsrp,5g_rx3_rsrp,nr5g_action_band,nr5g_action_channel,nr5g_action_nsa_band,
nr5g_pci,nr5g_cell_id,nr_ca_pcell_band,nr_ca_pcell_freq,nr_multi_ca_scell_info,ngbr_cell_info,realtime_tx_thrpt,realtime_rx_thrpt,realtime_time,
realtime_tx_bytes,realtime_rx_bytes,monthly_rx_bytes,monthly_tx_bytes,monthly_time,total_rx_bytes,total_tx_bytes,peak_rx_bytes,peak_tx_bytes,
pm_sensor_ambient,pm_sensor_mdm,pm_modem_5g,pm_sensor_pa1,therm_pa_level,therm_pa_frl_level,therm_tj_level,tx_power,loginfo"""


class Router:
    def __init__(self):
        self.cookies, self.wait_until, self.bad, self.note = {}, 0, None, None
        self.open = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def ask(self, path, data=None):
        base = "http://%s" % HOST
        r = urllib.request.Request(base + path, urllib.parse.urlencode(data).encode() if data else None,
                                   {"Referer": base + "/index.html", "Cookie": "; ".join("%s=%s" % c for c in self.cookies.items())})
        with self.open.open(r, timeout=5) as f:
            for c in f.headers.get_all("Set-Cookie") or []:
                k, _, v = c.split(";")[0].partition("="); self.cookies[k] = v
            d = json.loads(f.read(200000).decode("utf8", "replace"))
        if not isinstance(d, dict): raise ValueError("unexpected answer")
        return d

    def get(self, names):
        return self.ask("/goform/goform_get_cmd_process?isTest=false&multi_data=1&cmd=" + "".join(names.split()))

    def login(self):
        """Five wrong passwords lock the router, so a refused one is tried again only after the file has changed."""
        try: stamp = os.stat(SECRET).st_mtime
        except OSError: self.note = "no password saved"; return False
        if self.bad == stamp or time.monotonic() < self.wait_until: return False
        with open(SECRET) as f: pw = f.read().strip()
        h = lambda s: hashlib.sha256(s.encode()).hexdigest().upper()
        ld = self.ask("/goform/goform_get_cmd_process?isTest=false&cmd=LD")["LD"]
        # The router allows one login at a time. If somebody opens its page we lose ours; leave them five minutes.
        self.wait_until = time.monotonic() + 300
        res = str(self.ask("/goform/goform_set_cmd_process", {"isTest": "false", "goformId": "LOGIN", "password": h(h(pw) + ld)}).get("result"))
        if res in ("0", "4"): self.note = None; return True
        if res in ("1", "3"): self.bad = stamp; self.note = "wrong password"
        else: self.note = "login refused"
        return False

    def read(self):
        """Everything it knows, as the router names it. Without a login only a few values come back."""
        try:
            d = self.get(MORE)
            if d.get("loginfo") != "ok":
                if self.login(): d = self.get(MORE)
                elif not self.note: self.note = "someone is using the router's own page"
            else: self.note = None
            d.update(self.get(SIGNAL))
        except (OSError, ValueError, KeyError, http.client.HTTPException) as e:
            raise ValueError(str(e))
        return {k: v for k, v in d.items() if v not in ("", None) and k != "loginfo"}


def num(v, lo=-1e18, hi=1e18):
    try: v = float(v)
    except (TypeError, ValueError): return None
    return (int(v) if v == int(v) else v) if lo <= v <= hi else None


def hexa(v):
    try: return int(v, 16)
    except (TypeError, ValueError): return None


def tidy(d):
    """The same values with plain names and numbers, for the page and the log."""
    n = lambda k, lo=-200, hi=200: num(d.get(k), lo, hi)
    kind, cell = d.get("network_type", ""), hexa(d.get("cell_id"))
    if cell and cell >= 0xFFFFFFF: cell = None  # all ones: the router does not know it
    has5 = kind.upper() in ("ENDC", "SA", "5G", "LTE-NSA", "NSA")
    r = {"net": {"ENDC": "5G", "LTE-NSA": "4G", "SA": "5G standalone", "LTE": "4G", "LTE_A": "4G+"}.get(kind.upper(), kind) or None,
         "raw_net": kind or None, "operator": d.get("network_provider"), "country": num(d.get("rmcc")),
         "network": num(d.get("rmcc")) * 1000 + num(d.get("rmnc")) if num(d.get("rmcc")) and num(d.get("rmnc")) is not None else None, "roaming": d.get("simcard_roam") not in (None, "Home"),
         "bars": n("signalbar"), "tower": cell >> 8 if cell else None, "sector": cell & 255 if cell else None, "cell": cell,
         "online": "connected" in d.get("ppp_status", "") and "dis" not in d.get("ppp_status", ""),
         "lte": {"rsrp": n("lte_rsrp", -160, -20), "rsrq": n("lte_rsrq", -50, 20), "snr": n("lte_snr", -40, 60), "pci": hexa(d.get("lte_pci")),
                 "ant": [n("lte_rsrp_%d" % i, -160, -20) for i in (1, 2, 3, 4)], "ant_snr": [n("lte_snr_%d" % i, -40, 60) for i in (1, 2, 3, 4)],
                 "bands": []},
         "nr": None, "near": [], "down": (num(d.get("realtime_rx_thrpt"), 0) or 0) * 8, "up": (num(d.get("realtime_tx_thrpt"), 0) or 0) * 8,
         "month": (num(d.get("monthly_rx_bytes"), 0) or 0) + (num(d.get("monthly_tx_bytes"), 0) or 0),
         "temp": n("pm_sensor_mdm", 1, 130), "temp5": n("pm_modem_5g", 1, 130), "case": n("pm_sensor_ambient", 1, 130),
         "hot": any((n(k) or 0) > 0 for k in ("therm_pa_level", "therm_pa_frl_level", "therm_tj_level"))}
    if n("lte_ca_pcell_band"): r["lte"]["bands"].append({"band": n("lte_ca_pcell_band"), "mhz": n("lte_ca_pcell_bandwidth")})
    # number, PCI, state (1 set up, 2 active), band, channel, MHz
    for x in d.get("lte_multi_ca_scell_info", "").split(";"):
        f = x.split(",")
        if len(f) >= 6 and num(f[3]) and f[2] == "2": r["lte"]["bands"].append({"band": num(f[3]), "mhz": num(f[5])})
    if has5 and n("Z5g_rsrp", -160, -20) is not None:
        r["nr"] = {"rsrp": n("Z5g_rsrp", -160, -20), "rsrq": n("Z5g_rsrq", -50, 20), "snr": n("Z5g_SINR", -40, 60), "pci": hexa(d.get("nr5g_pci")),
                   "band": d.get("nr5g_action_band"), "ant": [n("5g_rx%d_rsrp" % i, -160, -20) for i in range(4)]}
    for x in d.get("ngbr_cell_info", "").split(";")[:12]:
        f = [num(v) for v in x.split(",")]
        if len(f) >= 4 and f[3] is not None: r["near"].append({"channel": f[0], "pci": f[1], "rsrq": f[2], "rsrp": f[3]})
    return r
