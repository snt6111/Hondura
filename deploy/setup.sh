#!/usr/bin/env bash
# Instala Hondura en una VM Ubuntu (pensado para Oracle Cloud Always Free, Ampere A1, arm64).
# Uso (como root):  bash setup.sh [URL_DEL_REPO] [DOMINIO_OPCIONAL]
# Es seguro correrlo de nuevo: actualiza el código y reinicia el servicio sin tocar el mundo guardado.
set -euo pipefail

REPO="${1:-https://github.com/snt6111/hondura.git}"
DOMAIN="${2:-}"
APP=/opt/hondura
DATA=/var/lib/hondura

echo "==> Paquetes del sistema"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl git gnupg iptables-persistent debian-keyring debian-archive-keyring apt-transport-https

echo "==> Node.js 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "==> Caddy (proxy web, HTTPS automático si hay dominio)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

echo "==> Usuario y carpetas"
id hondura >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin hondura
mkdir -p "$DATA/backups"
chown -R hondura:hondura "$DATA"

echo "==> Código"
if [ -d "$APP/.git" ]; then git -C "$APP" pull --ff-only; else git clone --depth 1 "$REPO" "$APP"; fi
cd "$APP" && npm ci --omit=dev --omit=optional --no-audit --no-fund
chown -R root:root "$APP"

echo "==> Configuración"
if [ ! -f /etc/hondura.env ]; then
  cp "$APP/deploy/hondura.env" /etc/hondura.env
fi
cp "$APP/deploy/hondura.service" /etc/systemd/system/hondura.service

if [ -n "$DOMAIN" ]; then
  sed "s/{{SITE}}/$DOMAIN/" "$APP/deploy/Caddyfile" > /etc/caddy/Caddyfile
else
  sed "s/{{SITE}}/:80/" "$APP/deploy/Caddyfile" > /etc/caddy/Caddyfile
fi

echo "==> Firewall de la VM (las imágenes de Oracle bloquean todo salvo SSH)"
for p in 80 443; do
  if ! iptables -C INPUT -p tcp --dport $p -m state --state NEW -j ACCEPT 2>/dev/null; then
    N=$(iptables -L INPUT --line-numbers | awk '/REJECT/ {print $1; exit}')
    iptables -I INPUT "${N:-1}" -p tcp --dport $p -m state --state NEW -j ACCEPT
  fi
done
netfilter-persistent save

echo "==> Copia de seguridad diaria del mundo (se guardan 14)"
cat > /etc/cron.daily/hondura-backup <<'CRON'
#!/bin/sh
[ -f /var/lib/hondura/world.json ] && cp /var/lib/hondura/world.json /var/lib/hondura/backups/world-$(date +%F).json
ls -1t /var/lib/hondura/backups/world-*.json 2>/dev/null | tail -n +15 | xargs -r rm -f
CRON
chmod +x /etc/cron.daily/hondura-backup

echo "==> Arrancar"
systemctl daemon-reload
systemctl enable --now hondura
systemctl restart hondura
systemctl restart caddy
sleep 2
systemctl --no-pager --lines=5 status hondura || true
IP=$(curl -fsS https://api.ipify.org || echo "TU_IP")
echo
echo "Listo. Observador: http://${DOMAIN:-$IP}/   Guía para agentes: http://${DOMAIN:-$IP}/guia"
