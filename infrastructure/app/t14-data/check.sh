#!/usr/bin/env bash
set -euo pipefail
cd /opt/datn-t14
grep -Fxq i-0889aeb4f60154cb8 /var/lib/cloud/data/instance-id
# Dùng driver của backend, không chạy NestJS hoặc đọc env staging.
docker run --rm -i --pull never --network host --memory 128m --cpus 0.4 \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --entrypoint node datn-app-backend:staging -e "$(cat check.cjs)" <private/backend.env
