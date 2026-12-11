#!/usr/bin/env bash
# GEN2 seed installer for a fresh Ubuntu 24.04 server (Oracle Always Free
# ARM or any VPS). Usage: sudo bash install.sh seed.example.org
set -euo pipefail
DOMAIN="${1:?usage: install.sh <seed-domain>}"
REPO="${GEN2_REPO:-https://github.com/adnqcr7-code/gen2-internet.git}"

apt-get update
apt-get install -y git curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https
# Node 22
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
# Caddy (automatic HTTPS)
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt-get update && apt-get install -y caddy

id gen2 >/dev/null 2>&1 || useradd --system --home /var/lib/gen2 --shell /usr/sbin/nologin gen2
mkdir -p /var/lib/gen2
chown gen2:gen2 /var/lib/gen2

if [ -d /opt/gen2-internet/.git ]; then
  git -C /opt/gen2-internet pull --ff-only
else
  git clone "$REPO" /opt/gen2-internet
fi
cd /opt/gen2-internet
npm install --no-audit --no-fund
npm run build

echo "GEN2_SELF_URL=https://$DOMAIN" > /etc/gen2-seed.env
cp deploy/seed/gen2-seed.service /etc/systemd/system/
sed "s/seed.example.org/$DOMAIN/" deploy/seed/Caddyfile > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now gen2-seed caddy
sleep 2
curl -fsS "https://$DOMAIN/health" && echo
echo "GEN2 seed live at https://$DOMAIN (empty world, anyone can join)"
