#!/usr/bin/env bash
# Dùng từ máy build đã xác minh host key của EC2 ứng dụng.
set -euo pipefail
cd "$(dirname "$0")/../../.."
dir=infrastructure/app/staging-ec2
ip=${1:?public IPv4}
instance=${2:?instance ID}
key=${3:?ssh private key path}
count=${4:-2}
mode=${5:---build}
[[ $ip =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]
[[ $instance =~ ^i-[a-f0-9]{17}$ && $instance != i-098048297071c5ea8 ]]
[[ $count =~ ^[1-3]$ && $mode =~ ^--(tested|build|rollback|preflight)$ ]]
ssh_args=(-i "$key" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10)
if [[ -n ${STAGING_KNOWN_HOSTS:-} ]]; then
  test -s "$STAGING_KNOWN_HOSTS"
  ssh_args+=(-o "UserKnownHostsFile=$STAGING_KNOWN_HOSTS" -o GlobalKnownHostsFile=/dev/null)
fi
if [[ -n ${STAGING_CONTROL_SOCKET:-} ]]; then
  test -S "$STAGING_CONTROL_SOCKET"
  ssh_args+=(-o "ControlPath=$STAGING_CONTROL_SOCKET" -o ProxyCommand=false)
fi
target="ubuntu@$ip"
remote() { ssh "${ssh_args[@]}" "$target" "$@"; }
verify="test \"\$(cat /var/lib/cloud/data/instance-id)\" = '$instance' && sudo -n test -s /opt/datn-app/.env.backend"
remote "$verify"
if [[ $mode == --preflight ]]; then
  remote "$verify && sudo -n bash -s" <<'VERIFY'
set -euo pipefail
cd /opt/datn-app
docker compose config --quiet
for service in mongo redis frontend backend nginx; do
  test -n "$(docker compose ps -q --status running "$service")"
done
host=$(sed -n 's/^APP_HOST=//p' .env)
[[ $host == russra.duckdns.org ]]
for path in api/ready login; do
  [[ $(curl --resolve "$host:443:127.0.0.1" --max-time 15 -fsS -o /dev/null -w '%{http_code}' "https://$host/$path") == 200 ]]
done
echo T15_PREFLIGHT_OK
VERIFY
  exit
fi
if [[ $mode == --rollback ]]; then
  remote "$verify && sudo -n bash -s -- --rollback" < "$dir/release.sh"
  exit
fi

tag="$(git rev-parse --short=12 HEAD)-$(date -u +%Y%m%d%H%M%S)"
if [[ $mode == --tested && -n ${TESTED_TAG:-} ]]; then tag=$TESTED_TAG; fi
[[ $tag =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$ && $tag != staging ]]
images=()
for service in backend frontend; do
  image="datn-app-$service:$tag"
  if [[ $mode == --build ]]; then
    docker build --platform linux/amd64 --target "$service" -f "$dir/Dockerfile" -t "$image" .
  elif [[ -z ${TESTED_TAG:-} ]]; then
    docker tag "datn-app-$service:staging" "$image"
  fi
  images+=("$image")
done
if [[ $mode == --build ]]; then
  APP_TAG="$tag" bash "$dir/check.sh"
fi
docker save "${images[@]}" | gzip -1 | remote "$verify && sudo -n docker load"
stage=$(remote "$verify && mktemp -d /tmp/datn-release.XXXXXXXX")
[[ $stage =~ ^/tmp/datn-release\.[a-zA-Z0-9]+$ ]]
trap 'remote "rm -f $stage/compose.yaml $stage/nginx.conf.template && rmdir $stage" || true' EXIT
scp "${ssh_args[@]}" "$dir/compose.yaml" "$dir/nginx.conf.template" "$target:$stage/"
remote "$verify && sudo -n bash -s -- $stage $tag $count" < "$dir/release.sh"
