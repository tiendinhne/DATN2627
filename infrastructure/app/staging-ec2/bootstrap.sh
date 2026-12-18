#!/usr/bin/env bash
# Chuẩn bị máy app và webroot. Chủ tài khoản tự chạy Certbot sau khi kiểm tra DNS.
set -euo pipefail
host=${1:?hostname}
instance=${2:?instance-id}
[[ "$instance" == i-* && "$instance" != i-098048297071c5ea8 ]]
[[ "$(cat /var/lib/cloud/data/instance-id)" == "$instance" ]]
[[ "$host" =~ ^[a-z0-9][a-z0-9-]*\.duckdns\.org$ ]]
[[ "$host" != datn2627-rtc.duckdns.org && "$host" != datn2627-turn.duckdns.org ]]
token=$(curl -fsS -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 30')
ip=$(curl -fsS -H "X-aws-ec2-metadata-token: $token" http://169.254.169.254/latest/meta-data/public-ipv4)
[[ "$(getent ahostsv4 "$host" | awk '{print $1}' | sort -u)" == "$ip" ]] || echo "Chờ DNS về $ip trước khi chạy Certbot"

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y docker.io docker-compose-v2 certbot
systemctl enable --now docker
install -d -m 0755 /var/www/html /etc/letsencrypt/renewal-hooks/deploy
install -d -m 0700 /opt/datn-app
cd /opt/datn-app
if [[ ! -e .env ]]; then
  (umask 077; printf 'APP_HOST=%s\n' "$host" > .env)
fi
grep -Fxq "APP_HOST=$host" .env
if [[ ! -s /etc/letsencrypt/live/datn-app/fullchain.pem ]]; then
  # Nginx tạm chỉ phục vụ HTTP-01 ở lần đầu. Gia hạn dùng chính Nginx của app.
  if ! docker container inspect datn-acme >/dev/null 2>&1; then
    docker run -d --name datn-acme -p 80:80 -v /var/www/html:/usr/share/nginx/html:ro nginx:1.28.0-alpine
  else
    docker start datn-acme
  fi
fi
cat > /etc/letsencrypt/renewal-hooks/deploy/datn-app <<'HOOK'
#!/bin/sh
set -eu
[ "$RENEWED_LINEAGE" = /etc/letsencrypt/live/datn-app ] || exit 0
cd /opt/datn-app
[ -f compose.yaml ] || exit 0
docker compose exec -T nginx nginx -t
docker compose exec -T nginx nginx -s reload
HOOK
chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/datn-app
systemctl enable --now certbot.timer
