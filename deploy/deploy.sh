#!/usr/bin/env bash
# Sends the code to the server and restarts the radar. Never touches .env or data there.
# Usage: bash deploy/deploy.sh [ssh host]
set -euo pipefail
cd "$(dirname "$0")/.."
host="${1:-radar-oracle}"

# The browser app is built here; the server only gets the finished files.
npm run build

tar -czf - src dist config.yaml sources.yaml package.json package-lock.json deploy |
  ssh "$host" 'set -e; sudo rm -rf /tmp/radar-new; mkdir /tmp/radar-new; tar -xzf - -C /tmp/radar-new'
ssh "$host" 'bash -s' <<'REMOTE'
set -euo pipefail
app=/opt/news-radar
sudo install -d -o root -g radar -m 750 "$app"
sudo install -d -o radar -g radar -m 700 "$app/data"
# Libraries are installed beside the running copy, so a failure here changes nothing.
cd /tmp/radar-new
# The SQLite library ships ready-made for this machine; without this npm would try to compile it.
npm ci --ignore-scripts --omit=dev --no-audit --no-fund --loglevel=error
node -e "new (require('better-sqlite3'))(':memory:').exec('CREATE VIRTUAL TABLE t USING fts5(x)')"
sudo chown -R root:radar /tmp/radar-new
sudo chmod -R u=rwX,g=rX,o= /tmp/radar-new
sudo systemctl stop news-radar 2>/dev/null || true
for part in src dist config.yaml sources.yaml package.json package-lock.json deploy node_modules; do
  sudo rm -rf "${app:?}/$part"
  sudo mv "/tmp/radar-new/$part" "$app/$part"
done
sudo rm -rf /tmp/radar-new
# Root looks the files up, because nobody else may read this folder.
sudo find "$app/deploy" \( -name "*.service" -o -name "*.timer" \) -exec install -m 644 -t /etc/systemd/system {} +
sudo systemctl daemon-reload
if sudo test -f "$app/.env"; then
  sudo systemctl enable --now news-radar
  sleep 5
  systemctl is-active news-radar
else
  echo "Chưa có $app/.env nên chưa bật radar."
fi
REMOTE
