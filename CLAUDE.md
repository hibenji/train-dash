# Train bonding dashboard

This Raspberry Pi 4 bonds several internet links (5G router, train Wi-Fi, two USB phones) through an mqvpn
tunnel to a server, shares the result as a Wi-Fi hotspot, and shows a dashboard (`/`) and a 3D page (`/flow`).
Open them on the hotspot: http://10.77.0.1 and http://10.77.0.1/flow

## Edit, build, install
- Source is this folder. The running copy is `/opt/train-dash`; never edit that one.
- 3D page: edit `flow/*.js`, then `./build.sh` (writes `flow.js`; do not edit `flow.js` by hand).
- Install: `sudo bash install.sh`. It restarts only the dashboard, not the tunnel or the hotspot.
- Logs: `journalctl -u train-dash -f`

## Files
- `server.py`: web server and samplers, Python standard library only, runs as root. `/api/state` (polled), `/api/history`,
  `/api/live` (server-sent events: speed and position), POST `/api/<action>` with header `X-Train: 1`.
- `rail.py`: finds our track in `rail.db`, its speed limit, and the next limits and tunnels. `router.py`: reads the 5G router.
  `record.py`: the permanent log. The page gets `/rail/<tile>`, `/api/journey[?trip=]` and, only on the hotspot, `/api/journey.csv[?trip=]`.
- `index.html`: dashboard. `flow.html`: page around the 3D scene.
- `flow/main.js`: scene, routes, traffic, camera, labels, live data, map controls. `ice.js`: the ICE 4 and viaduct.
  `world.js`, `sky.js`: landscape. `table.js`: our table inside the coach. `map.js`: the offline map.
- `map.json`, `places.tsv`, `stations.tsv`: map data (Natural Earth, public domain; GeoNames, CC BY 4.0; Trainline EU stations, ODbL).
  `tools/build-map.py` makes `map.json` and `stations.tsv` from their downloads.
- `rail.db`: tracks with speed limits (OpenStreetMap, the data behind OpenRailwayMap, ODbL), made by `tools/build-rail.py <download folder>`.
  It downloads whole regions, never our position, and can be resumed. Overpass blocks an address for a while after many big requests.
- `limits.json`: the same speed limits thinned out for the zoomed out map, made from `rail.db` by `tools/build-limits.py`. `install.sh` does that when `rail.db` is newer.
- `towers.py`, `towers.db`: where the 4G towers stand (OpenCelliD, CC BY-SA 4.0), made by `tools/build-towers.py <download folder> [token file]`.
  The downloads are in `~/cell-data`. Never print the token. The page gets `/towers/<tile>`, same tiles as `/rail/`.
- `osm.py`: detailed map tiles, `/osm/<z>/<x>/<y>` (zoom 9 to 14), from OpenFreeMap, kept in `/var/lib/train-dash/map.db` (at most 10 GB, longest unused goes first; nothing new is kept with under 3 GB free).
  `flow/tiles.js` decodes and draws them from 1100 pixels per degree; below that, or without a connection and nothing kept, the offline map shows. The credit line on the map is required.
- `tools/mock.py`: fake data server on 127.0.0.1:8931, run from this folder (`FIX=1` gives the GPS a fix). It reads the live state first.
  `tools/trip.json` (a saved answer of the train's `/trip`) is optional and not in Git, because it is a real journey. Without it the mock has no timetable.
- `tools/test-*.cjs`: browser checks with puppeteer-core. They need Chrome and a real graphics chip, so run them on a laptop.

## The log
- `/var/lib/train-dash/journey.db` (SQLite). `sample`: one row every 2 s with position, speed, limit, traffic, delay and loss per link, and mobile signal.
  `raw`: every different answer from the train (`train`, `trip`) and the router (`router`) as JSON. `trip`: one row per train ride.
- Halts on the Journey tab are worked out from `sample` (under 3 km/h for 20 s) and matched to the timetable within 800 m.
- Written every 10 s and on shutdown, never deleted. Roughly 60 MB per day; recording stops when less than 1 GB is free.
- It holds everywhere we have been: do not copy it anywhere without asking.

## The network on this Pi
- `wlan0` hotspot, `eth0` 5G router (its page: http://192.168.5.1), `wlan1` USB stick for train Wi-Fi, `android` and `iphone` USB tethering.
- `mqvpn-client@train` is the tunnel, interface `mqvpn0`, config `/etc/mqvpn/client-train.conf` (contains a secret: do not print it).
- `sudo train` lists the commands: status, scan, join a Wi-Fi, login mode on or off.
- Restarting the hotspot or the tunnel, or turning on login mode, cuts off everyone on the hotspot. Ask first.

## Learned the hard way
- Train portal: `https://iceportal.de/api1/rs/status` and `/trip`, only over `wlan1` and only at the address given by the train's own
  DNS server. The public address answers with an empty page. New values come about every 10 s.
  `/trip` has `actualCurrentStop` only while standing at a station, otherwise `actualNextStop`.
- Router: ZTE MC801A, firmware BD_ATA1MC801AV1.0.0B18, password in `/etc/train-dash/router-password` (root only, not in this folder).
  Login is SHA256(SHA256(password) + LD) in capitals. Five wrong tries lock it, so a refused password is not tried again until the file changes.
  It allows one login: opening its own page logs us out, and we wait five minutes before we log in again.
  `cell_id`, `lte_pci` and `nr5g_pci` are hexadecimal. Speeds are bytes per second. CQI, MIMO layers and 5G cell ID are always empty.
- Towers are looked up by network and tower number (`cell_id >> 8`), not by cell: on 26 December 2026 that found 49 of 52 towers in the log, but only 53 of 103 cells.
  Their places are estimates from where phones heard them, and phones on trains pull them towards the track. Some entries are far off, so anything over 40 km away is dropped.
  With 5G beside 4G this is the 4G anchor; the 5G antenna may stand elsewhere. On 5G standalone nothing is looked up.
- The portal's position is up to 10 s old, so `rail.py` moves on along the track by speed in between.
- GPS module: u-blox 7 on `/dev/serial/by-id/*u-blox*`, NMEA, once a second. No fix yet as of 26 December 2026.
- The page must load nothing from the internet itself, and the position must not be sent anywhere. One exception, chosen by the user on 26 December 2026:
  zoomed in, the Pi (`osm.py`) fetches map tiles from OpenFreeMap, which reveals the area looked at. Do not add others or fetch tiles without a zoom.
- Animation time steps must never be negative (`dt` in `frame()`), or the strands blow up at load.
- USB: one phone cable gave "Cannot enable. Maybe the USB cable is bad?" on every port. The Pi supplies about 1.2 A for all ports together.
- After a phone reconnects, `mqvpnctl status` lists its interface twice: the new path and the old one as `closed`. Do not take just the last.
- When a phone joins or drops, check with `sudo train status` that it returns to the bond.
