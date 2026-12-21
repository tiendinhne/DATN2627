#!/usr/bin/env bash
# Chỉ chuẩn bị bản thử cục bộ trên EC2 app. Không tải lên S3.
set -euo pipefail
umask 077
cd /opt/datn-t14
[[ $EUID == 0 && $(pwd -P) == /opt/datn-t14 ]]
grep -Fxq i-0889aeb4f60154cb8 /var/lib/cloud/data/instance-id
image=datn-app-backend:staging
expected=sha256:fdf27ca652cbb130c16f9c3b2f4ffdbbdac2a9ddf2a3e7b5aecfddd18614d5fc
[[ $(docker image inspect -f '{{.Id}}' "$image") == "$expected" ]]
for n in 1 2; do
  [[ $(docker inspect -f '{{.Image}}' "datn-app-backend-$n") == "$expected" ]]
done
[[ ! -e release && ! -e release.tar ]]
[[ $(wc -l <private/backend.env) == 2 ]]
grep -Eq '^MONGO_URI=mongodb://t14:[0-9a-f]{64}@172\.31\.35\.211:27018/datn_t14\?authSource=datn_t14&replicaSet=rs0&directConnection=true$' private/backend.env
grep -Eq '^REDIS_URL=redis://default:[0-9a-f]{64}@172\.31\.35\.211:6380$' private/backend.env
ready() {
  [[ $(curl -sS --max-time 5 --resolve russra.duckdns.org:443:127.0.0.1 -o /dev/null -w '%{http_code}' https://russra.duckdns.org/api/ready) == 200 ]]
}
ready
awk '/^MemAvailable:/ {exit !($2 >= 640*1024)}' /proc/meminfo
df -Pm /opt | awk 'NR==2 {exit !($4 >= 1024)}'
work=$(mktemp -d /opt/datn-t14/build.XXXXXXXX)
cp private/backend.env "$work/runtime.env"
cat >>"$work/runtime.env" <<EOF
NODE_ENV=production
PORT=3001
FRONTEND_URL=https://russra.duckdns.org
JWT_SECRET=$(openssl rand -hex 32)
JWT_EXPIRES_IN=15m
AWS_REGION=ap-southeast-2
AWS_EC2_METADATA_DISABLED=true
S3_BUCKET=t14-disabled.invalid
GEMINI_API_KEY=disabled
AI_TIMEOUT_MS=15000
LIVEKIT_URL=http://127.0.0.1:1
LIVEKIT_PUBLIC_URL=wss://t14.invalid
LIVEKIT_API_KEY=disabled
LIVEKIT_API_SECRET=$(openssl rand -hex 32)
LIVEKIT_TOKEN_TTL_HOURS=1
MEETING_AUTO_END_AFTER_MIN=10
EOF
cp check.cjs "$work/"
# Chỉ dừng đúng container tạm được tạo dưới đây.
cid=$(docker run --pull never -d --rm --memory 320m --cpus 0.5 --stop-timeout 25 \
  --cap-drop ALL --security-opt no-new-privileges --read-only --tmpfs /tmp:size=16m \
  --env-file "$work/runtime.env" -p 127.0.0.1::3001 "$expected")
trap 'docker stop "$cid" >/dev/null 2>&1 || true' EXIT
url="http://$(docker port "$cid" 3001/tcp)"
for i in {1..25}; do
  if curl -fsS -o /dev/null --max-time 3 "$url/ready" 2>/dev/null; then break; fi
  ready
  sleep 1
done
for path in health ready; do
  [[ $(curl -sS --max-time 4 -o /dev/null -w '%{http_code}' "$url/$path") == 200 ]]
  echo "T14 /$path HTTP 200"
done
docker stop "$cid" >/dev/null
trap - EXIT
ready
docker image save "$image" | gzip -1 >"$work/backend.tar.gz"
[[ $(docker image inspect -f '{{.Id}}' "$image") == "$expected" ]]
tar -C "$work" -cf "$work/release.tar" backend.tar.gz runtime.env check.cjs
mv "$work" release
mv release/release.tar release.tar
sha256sum release.tar
du -h release.tar
