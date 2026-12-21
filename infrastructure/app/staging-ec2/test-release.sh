#!/usr/bin/env bash
# Kiểm thử logic phát hành bằng lệnh giả, không kết nối Docker/SSH hoặc đọc .env thật.
set -euo pipefail
dir=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export APP_DIR="$work/app" CERT_ROOT="$work/cert" LOG="$work/commands"
mkdir -p "$APP_DIR" "$CERT_ROOT/live/datn-app" "$work/new" "$work/bin"
cd "$APP_DIR"
for f in .env.backend compose.override.yaml .mongo-keyfile "$CERT_ROOT"/live/datn-app/{privkey,fullchain}.pem; do
  echo fixture > "$f"
done
printf 'APP_HOST=test.duckdns.org\nAPP_TAG=old\n' > .env
for f in compose.yaml nginx.conf.template; do
  echo old > "$f"
  echo new > "$work/new/$f"
done

cat > "$work/bin/docker" <<'STUB'
#!/usr/bin/env bash
echo "${APP_TAG:-none} $*" >> "$LOG"
case "$*" in
  "image inspect "*) [[ $* != *:missing* ]] ;;
  "container inspect "*) exit 1 ;;
  *" ps -aq backend") printf 'one\ntwo\n' ;;
  *" ps -q --status running backend") printf 'one\ntwo\n' ;;
  *" ps -q --status running "*) echo database ;;
  *" up "*" backend frontend") [[ $APP_TAG != unhealthy ]] ;;
  *" exec -T nginx nginx -t") [[ $APP_TAG != invalidnginx ]] ;;
esac
STUB
cat > "$work/bin/curl" <<'STUB'
#!/usr/bin/env bash
echo "$APP_TAG $*" >> "$LOG"
case "$APP_TAG $*" in
  redirect*login*) echo 302 ;;
  refused*api/ready*) exit 22 ;;
  *) echo 200 ;;
esac
STUB
printf '#!/usr/bin/env bash\nexit 0\n' > "$work/bin/flock"
chmod +x "$work/bin/"*
export PATH="$work/bin:$PATH"
release() { bash -s -- "$@" < "$dir/release.sh"; }
assert_version() {
  grep -Fxq "APP_TAG=$1" .env
  [[ $(cat compose.yaml) == "$1" && $(cat nginx.conf.template) == "$1" ]]
  for f in .env.backend compose.override.yaml .mongo-keyfile; do grep -Fxq fixture "$f"; done
}

release "$work/new" new 2
assert_version new
release --rollback
assert_version old
for tag in unhealthy invalidnginx refused redirect; do
  if release "$work/new" "$tag" 2 > "$work/result" 2>&1; then exit 1; fi
  grep -q 'Restored old' "$work/result"
  assert_version old
done
if release "$work/new" missing 2; then exit 1; fi
assert_version old
release --rollback
assert_version new
mv compose.override.yaml saved-override
if release "$work/new" another 2; then exit 1; fi
mv saved-override compose.override.yaml
assert_version new
if grep -Eq ' up .* (mongo|redis)( |$)| down | volume | prune ' "$LOG"; then exit 1; fi
echo 'OK deploy, rollback, health, nginx, HTTPS, missing image and override'
