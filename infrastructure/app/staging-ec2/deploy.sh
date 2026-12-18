#!/usr/bin/env bash
# Chạy bằng Bash từ máy build, sau khi đã xác minh host key và cài .env.backend trên EC2.
set -euo pipefail
cd "$(dirname "$0")/../../.."
dir=infrastructure/app/staging-ec2
ip=${1:?public IPv4}
instance=${2:?instance ID}
key=${3:?ssh private key path}
count=${4:-2}
[[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]
[[ "$instance" =~ ^i-[a-f0-9]{17}$ && "$instance" != i-098048297071c5ea8 ]]
[[ "$count" =~ ^[1-3]$ ]]
ssh_args=(-i "$key" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10)
if [[ -n ${STAGING_KNOWN_HOSTS:-} ]]; then
  ssh_args+=(-o "UserKnownHostsFile=$STAGING_KNOWN_HOSTS")
fi
target="ubuntu@$ip"
ssh "${ssh_args[@]}" "$target" "test \"\$(cat /var/lib/cloud/data/instance-id)\" = '$instance' && sudo -n test -s /opt/datn-app/.env.backend"

tag="$(git rev-parse --short HEAD)-$(date -u +%Y%m%d%H%M%S)"
images=()
for service in backend frontend; do
  image="datn-app-$service:$tag"
  if [[ ${5:-} == --tested ]]; then
    docker tag "datn-app-$service:staging" "$image"
  else
    docker build --platform linux/amd64 --target "$service" -f "$dir/Dockerfile" -t "$image" .
  fi
  images+=("$image")
done
docker save "${images[@]}" | gzip -1 | ssh "${ssh_args[@]}" "$target" 'sudo -n docker load'
scp "${ssh_args[@]}" "$dir/compose.yaml" "$dir/nginx.conf.template" "$target:"
ssh "${ssh_args[@]}" "$target" "sudo -n bash -se -- $tag $count" <<'REMOTE'
set -euo pipefail
cd /opt/datn-app
test -s /etc/letsencrypt/live/datn-app/fullchain.pem
test -s /etc/letsencrypt/live/datn-app/privkey.pem
install -m 0644 /home/ubuntu/{compose.yaml,nginx.conf.template} .
export APP_TAG="$1"
docker compose config --quiet
docker compose up -d --wait --wait-timeout 150 --scale backend="$2" backend frontend </dev/null
# Đọc lại template kể cả khi Compose thấy image Nginx không đổi.
if docker container inspect datn-acme >/dev/null 2>&1; then
  docker rm -f datn-acme
fi
docker compose up -d --no-deps --force-recreate nginx </dev/null
docker compose exec -T nginx nginx -t </dev/null
host=$(sed -n 's/^APP_HOST=//p' .env)
for path in api/ready login; do
  curl --retry 5 --retry-all-errors --retry-delay 2 --max-time 15 --fail --silent --show-error \
    --resolve "$host:443:127.0.0.1" "https://$host/$path" -o /dev/null
done
sed -i '/^APP_TAG=/d' .env
printf 'APP_TAG=%s\n' "$APP_TAG" >> .env
docker compose ps
REMOTE
