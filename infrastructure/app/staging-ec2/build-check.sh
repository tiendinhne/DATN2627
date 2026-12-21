#!/usr/bin/env bash
# Dùng chung cho push, kiểm tra thủ công và máy build được phép triển khai.
set -euo pipefail
cd "$(dirname "$0")/../../.."
dir=infrastructure/app/staging-ec2
for file in "$dir"/*.sh; do bash -n "$file"; done
if [[ -f $dir/test_upload_env.py ]]; then python3 -B "$dir/test_upload_env.py"; fi
bash "$dir/test-release.sh"
npm ci --prefix frontend --no-audit --no-fund
export APP_TAG="ci-$(git rev-parse --short=12 HEAD)-${GITHUB_RUN_ID:-$$}-${GITHUB_RUN_ATTEMPT:-1}"
for service in backend frontend; do
  docker build --platform linux/amd64 --target "$service" -f "$dir/Dockerfile" \
    -t "datn-app-$service:$APP_TAG" .
done
bash "$dir/check.sh"
if [[ -n ${GITHUB_ENV:-} ]]; then
  printf 'TESTED_TAG=%s\n' "$APP_TAG" >> "$GITHUB_ENV"
fi
printf 'Verified images: %s\n' "$APP_TAG"
