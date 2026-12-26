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
- `index.html`: dashboard. `flow.html`: page around the 3D scene.
- `flow/main.js`: scene, routes, traffic, camera, labels, live data, map controls. `ice.js`: the ICE 4 and viaduct.
  `world.js`, `sky.js`: landscape. `table.js`: our table inside the coach. `map.js`: the offline map.
- `map.json`, `places.tsv`, `stations.tsv`: map data (Natural Earth, public domain; GeoNames, CC BY 4.0; Trainline EU stations, ODbL).
  `tools/build-map.py` makes `map.json` and `stations.tsv` from their downloads.
- `tools/mock.py`: fake data server on 127.0.0.1:8931, run from this folder (`FIX=1` gives the GPS a fix). It reads the live state first.
- `tools/test-*.cjs`: browser checks with puppeteer-core. They need Chrome and a real graphics chip, so run them on a laptop.

## The network on this Pi
- `wlan0` hotspot, `eth0` 5G router (its page: http://192.168.5.1), `wlan1` USB stick for train Wi-Fi, `android` and `iphone` USB tethering.
- `mqvpn-client@train` is the tunnel, interface `mqvpn0`, config `/etc/mqvpn/client-train.conf` (contains a secret: do not print it).
- `sudo train` lists the commands: status, scan, join a Wi-Fi, login mode on or off.
- Restarting the hotspot or the tunnel, or turning on login mode, cuts off everyone on the hotspot. Ask first.

## Learned the hard way
- Train portal: `https://iceportal.de/api1/rs/status` and `/trip`, only over `wlan1` and only at the address given by the train's own
  DNS server. The public address answers with an empty page. New values come about every 10 s.
  `/trip` has `actualCurrentStop` only while standing at a station, otherwise `actualNextStop`.
- GPS module: u-blox 7 on `/dev/serial/by-id/*u-blox*`, NMEA, once a second. No fix yet as of 26 December 2026.
- The page must load nothing from the internet and must not send the position anywhere.
- Animation time steps must never be negative (`dt` in `frame()`), or the strands blow up at load.
- USB: one phone cable gave "Cannot enable. Maybe the USB cable is bad?" on every port. The Pi supplies about 1.2 A for all ports together.
- When a phone joins or drops, check with `sudo train status` that it returns to the bond.
