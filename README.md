# Train bonding dashboard

A Raspberry Pi 4 that joins several internet links on a train into one connection, shares it as a Wi-Fi hotspot, and shows what is going on: speed per link, where the train is, its speed limit, and a log of the whole journey.

![Status tab: train speed, speed limit ahead and the state of each link](docs/status.png)

## What it does

- **Bonding:** a 5G router, the train's Wi-Fi and two USB-tethered phones feed one [mqvpn](https://github.com/mqvpn/mqvpn) tunnel to a server.
- **Live status:** traffic, delay and loss for every link, plus a speed test through the tunnel.
- **Train data:** speed, position and next stop from the on-board ICE portal, with an optional USB GPS module.
- **Track data:** current speed limit, the limits ahead and the next tunnel, from an offline OpenStreetMap extract.
- **Mobile tower:** which 4G tower the 5G router uses, roughly where it stands and how far away it is, from an offline OpenCelliD extract for Germany and Austria.
- **Journey log:** one reading every 2 seconds in SQLite, with charts, detected halts and CSV export.
- **3D view:** the traffic flowing between the links, the Pi and the server, with a map that works offline and shows streets and buildings when you zoom in.
- **Settings:** join a Wi-Fi network, change the bonding mode, and manage the hotspot from the browser.

Your browser talks only to the Pi. When you zoom in on the map, the Pi fetches detailed tiles from [OpenFreeMap](https://openfreemap.org/) and keeps them (up to 10 GB). That service can see roughly which area you look at, which is usually where you are. Zoomed out, and for everything else, position data stays on the Pi.

## Screenshots

### Journey

Speed against the speed limit, planned stops, download speed and mobile signal.

![Journey tab: speed, download and signal charts](docs/journey.png)

### 3D view

![3D view of the traffic between the links, the Pi and the server](docs/flow.png)

## Requirements

This is built for one particular setup, so expect to adapt it. `install.sh` installs only the dashboard; the network must already work.

- Raspberry Pi 4 with NetworkManager and Python 3 (the server uses only the standard library)
- An mqvpn client running as `mqvpn-client@train`, and an mqvpn server to connect to
- A NetworkManager hotspot named `hotspot` on `wlan0`, with the Pi at `10.77.0.1`
- Links named `eth0` (5G router), `wlan1` (USB Wi-Fi stick), `android` and `iphone` (USB tethering)
- Optional: a ZTE MC801A router for signal data, with its password in `/etc/train-dash/router-password`, readable only by root
- Optional: a u-blox GPS module on USB

## Install

Read `install.sh` first: it runs as root, changes system files and can restart the hotspot.

```sh
sudo bash install.sh
```

Then open `http://10.77.0.1` on the hotspot, or `http://10.77.0.1/flow` for the 3D view. Logs: `journalctl -u train-dash -f`.

The dashboard runs as root and uses plain HTTP. Keep it on your own network and do not expose it to the internet.

## Development

The 3D page is built from `flow/*.js` into `flow.js`:

```sh
cd flow && npm install && cd ..
./build.sh   # for 64-bit ARM Linux; elsewhere use: cd flow && npm run build
```

| Path | Purpose |
| --- | --- |
| `server.py` | Web server, API and data collection |
| `rail.py`, `router.py`, `towers.py`, `osm.py`, `record.py` | Speed limits, 5G router, 4G towers, detailed map tiles, journey log |
| `index.html` | Dashboard |
| `flow.html`, `flow/` | 3D view and offline map |
| `tools/` | Map data builders, mock server and browser checks |

[CLAUDE.md](CLAUDE.md) has the detailed notes on the train portal, the router and the log.

## Data sources

- Tracks and speed limits (`rail.db`, `limits.json`): © OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/)
- Detailed map: [OpenFreeMap](https://openfreemap.org/) © [OpenMapTiles](https://www.openmaptiles.org/), data from [OpenStreetMap](https://www.openstreetmap.org/copyright)
- 4G towers (`towers.db`): [OpenCelliD](https://opencellid.org/), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- Stations (`stations.tsv`): [Trainline EU stations](https://github.com/trainline-eu/stations), ODbL
- Places (`places.tsv`): [GeoNames](https://www.geonames.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Map (`map.json`): [Natural Earth](https://www.naturalearthdata.com/), public domain

The 3D view uses [three.js](https://threejs.org/) (MIT).
