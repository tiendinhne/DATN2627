#!/usr/bin/env bash
# Chạy trên EC2, cwd=/opt/datn-app. Thư mục ứng viên chỉ chứa file cấu hình ứng dụng.
set -euo pipefail
cd "${APP_DIR:-/opt/datn-app}"
umask 077
exec 9>.release.lock
flock -n 9 || { echo "Another release is running" >&2; exit 1; }

candidate=${1:?release directory or --rollback}
cert=${CERT_ROOT:-/etc/letsencrypt}/live/datn-app
for file in .env .env.backend compose.yaml compose.override.yaml .mongo-keyfile \
            "$cert/fullchain.pem" "$cert/privkey.pem"; do
  test -s "$file" || { echo "Missing $file" >&2; exit 1; }
done
host=$(sed -n 's/^APP_HOST=//p' .env)
[[ $host =~ ^[a-z0-9-]+\.duckdns\.org$ ]]
unset APP_TAG COMPOSE_FILE COMPOSE_PROJECT_NAME BACKEND_ENV
# App đang chạy phải giữ nguyên MongoDB rs0 và Redis trên máy này.
compose=(docker compose -p datn-app -f compose.yaml -f compose.override.yaml)
"${compose[@]}" config --quiet
for db in mongo redis; do
  [[ $("${compose[@]}" ps -q --status running "$db") ]] || { echo "$db is not running" >&2; exit 1; }
done

validate_images() {
  [[ $1 =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$ && $2 =~ ^[1-3]$ ]]
  docker image inspect "datn-app-backend:$1" "datn-app-frontend:$1" >/dev/null
}

mkdir -p releases
if [[ $candidate == --rollback ]]; then
  read -r candidate < releases/previous
  [[ $candidate =~ ^releases/saved\.[a-zA-Z0-9]+$ ]]
  read -r tag count < "$candidate/version"
else
  tag=${2:?image tag}
  count=${3:?replicas}
fi
validate_images "$tag" "$count"
test -s "$candidate/compose.yaml"
test -s "$candidate/nginx.conf.template"

# Bản AWS đầu tiên dùng tag staging khi chưa có APP_TAG.
old=$(sed -n 's/^APP_TAG=//p' .env)
replicas=$("${compose[@]}" ps -aq backend | wc -l | tr -d ' ')
saved=
if [[ -n $old || $replicas != 0 ]]; then
  old=${old:-staging}
  validate_images "$old" "$replicas"
  saved=$(mktemp -d releases/saved.XXXXXXXX)
  cp compose.yaml nginx.conf.template "$saved/"
  printf '%s %s\n' "$old" "$replicas" > "$saved/version"
fi

activate() {
  local source=$1 version=$2 scale=$3 path status
  echo "Activating $version ($scale backend replicas)"
  export APP_TAG="$version"
  install -m 0644 "$source/compose.yaml" compose.yaml
  install -m 0644 "$source/nginx.conf.template" nginx.conf.template
  "${compose[@]}" config --quiet
  "${compose[@]}" up -d --no-deps --wait --wait-timeout 150 --scale backend="$scale" backend frontend
  [[ $("${compose[@]}" ps -q --status running backend | wc -l | tr -d ' ') == "$scale" ]]
  if [[ -z $saved ]] && docker container inspect datn-acme >/dev/null 2>&1; then
    docker rm -f datn-acme
  fi
  "${compose[@]}" up -d --no-deps --force-recreate nginx
  "${compose[@]}" exec -T nginx nginx -t
  for path in api/ready login; do
    status=$(curl --retry 5 --retry-all-errors --retry-delay 2 --max-time 15 -fsS \
      --noproxy '*' --resolve "$host:443:127.0.0.1" "https://$host/$path" -o /dev/null -w '%{http_code}')
    [[ $status == 200 ]] || { echo "$path HTTP $status" >&2; return 1; }
  done
  awk '!/^APP_TAG=/' .env > .env.release
  printf 'APP_TAG=%s\n' "$version" >> .env.release
  mv -f .env.release .env
}

recover() {
  local failure=$?
  trap - EXIT
  if [[ -n $saved ]]; then
    echo "Release failed. Restoring $old from $saved" >&2
    activate "$saved" "$old" "$replicas"
    echo "Restored $old. Release remains failed." >&2
  else
    echo "First install failed. No previous release." >&2
  fi
  exit "$failure"
}

{
  trap recover EXIT
  activate "$candidate" "$tag" "$count"
  if [[ -n $saved ]]; then
    printf '%s\n' "$saved" > releases/previous.tmp
    mv -f releases/previous.tmp releases/previous
  fi
  trap - EXIT
  echo "Healthy release $tag"
} </dev/null
