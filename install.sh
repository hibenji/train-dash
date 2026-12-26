#!/bin/bash
# Run on the Pi as root from this folder.
set -e
# new track data: make the overview for the zoomed out map again, as the owner of this folder
[ limits.json -nt rail.db ] || sudo -u "#$(stat -c %u .)" python3 tools/build-limits.py
install -d /opt/train-dash /var/lib/train-dash
install -m 644 index.html flow.html flow.js places.tsv stations.tsv map.json limits.json rail.db towers.db osm.py rail.py towers.py record.py router.py /opt/train-dash/; install -m 755 server.py /opt/train-dash/
cat > /etc/systemd/system/train-dash.service <<'X'
[Unit]
Description=Train bonding dashboard
After=NetworkManager.service
[Service]
ExecStart=/usr/bin/python3 /opt/train-dash/server.py
Restart=always
RestartSec=2
[Install]
WantedBy=multi-user.target
X
# a missing Wi-Fi dongle must not stop the tunnel either
sed -i 's/^for i in android iphone; do/for i in wlan1 android iphone; do/' /usr/local/sbin/mqvpn-placeholders
if ! grep -q train.lan /etc/NetworkManager/dnsmasq-shared.d/train.conf; then
  echo 'address=/train.lan/10.77.0.1' >> /etc/NetworkManager/dnsmasq-shared.d/train.conf
  nmcli con up hotspot >/dev/null
fi
systemctl daemon-reload; systemctl enable -q train-dash; systemctl restart train-dash

# Both Wi-Fi radios start within milliseconds of each other. Load the dongle's driver
# only after the built-in radio exists, so wlan0/wlan1 can never swap.
echo 'blacklist rtl8xxxu' > /etc/modprobe.d/train-dongle.conf
cat > /etc/systemd/system/train-dongle.service <<'X'
[Unit]
Description=Load the USB Wi-Fi dongle after the built-in radio
Before=NetworkManager.service
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/sh -c 'for i in $(seq 75); do [ -e /sys/class/net/wlan0 ] && break; sleep 0.2; done; exec /usr/sbin/modprobe rtl8xxxu'
[Install]
WantedBy=multi-user.target
X
systemctl daemon-reload; systemctl enable -q train-dongle
