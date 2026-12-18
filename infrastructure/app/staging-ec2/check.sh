#!/usr/bin/env bash
# Linux, Docker Compose >= 2.30, Node 22 và npm ci ở frontend.
set -euo pipefail
cd "$(dirname "$0")/../../.."
dir=infrastructure/app/staging-ec2
work=$(mktemp -d)
export APP_HOST=127.0.0.1 APP_TAG=staging BACKEND_ENV="$work/.env.backend"
export CERT_ROOT="$work" ACME_ROOT="$work/acme"
export HTTP_BIND=127.0.0.1:18082 HTTPS_BIND=127.0.0.1:18443
mkdir -p "$work"/{live/datn-app,archive/datn-app,acme}
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost \
  -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' \
  -keyout "$work/live/datn-app/privkey.pem" -out "$work/live/datn-app/fullchain.pem"
cat > "$BACKEND_ENV" <<'ENV'
MONGO_URI=mongodb://mongo:27017/check?replicaSet=rs0
JWT_SECRET=local-test-only-no-real-accounts-12345
JWT_EXPIRES_IN=15m
AWS_REGION=ap-southeast-2
S3_BUCKET=test-bucket
GEMINI_API_KEY=test
AI_TIMEOUT_MS=15000
LIVEKIT_URL=http://livekit:7880
LIVEKIT_PUBLIC_URL=wss://example.invalid
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=local-test-only-no-real-accounts-12345
LIVEKIT_TOKEN_TTL_HOURS=6
MEETING_AUTO_END_AFTER_MIN=3
ENV
cat > "$work/check.yaml" <<'YAML'
services:
  mongo:
    image: mongo:7
    command: ["--replSet", "rs0", "--bind_ip_all"]
    healthcheck:
      test: ["CMD", "mongosh", "--quiet", "--eval", "try { rs.status() } catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] }) }; quit(db.hello().isWritablePrimary ? 0 : 1)"]
      interval: 5s
      timeout: 10s
      retries: 12
  livekit:
    image: livekit/livekit-server:v1.13.7
    command: ["--bind", "0.0.0.0", "--keys", "devkey: local-test-only-no-real-accounts-12345"]
YAML
stack=(docker compose -p "datn-check-$$-$RANDOM" -f "$dir/compose.yaml" -f "$work/check.yaml")
cleanup() {
  "${stack[@]}" down -v
  rm -rf -- "$work"
}
trap cleanup EXIT
"${stack[@]}" up -d --wait mongo redis livekit
"${stack[@]}" up -d --wait --wait-timeout 150 --scale backend=2
export NODE_EXTRA_CA_CERTS="$work/live/datn-app/fullchain.pem"
curl -fsS --retry-connrefused --retry 5 --cacert "$NODE_EXTRA_CA_CERTS" https://127.0.0.1:18443/login -o /dev/null
node tests/load/staging-session.mjs https://127.0.0.1:18443 --create-test-users
sleep 1
"${stack[@]}" logs --no-log-prefix nginx | awk '/101 GET \/socket.io\// {print $5}' | sort -u > "$work/targets"
cat "$work/targets"
test "$(wc -l < "$work/targets")" -eq 2
