#!/bin/bash
# Amazon Linux 2023 x86_64. Bucket T14 và EC2 thuộc cùng tài khoản AWS.
set -euo pipefail
umask 077
export AWS_DEFAULT_REGION=ap-southeast-2 AWS_RETRY_MODE=standard AWS_MAX_ATTEMPTS=8
bucket='russra-t14-syd-7a98dc0'
digest='0645b2f8d5dbfefe3402fd2c299497d6d7a8929a81937ea996ba9dd2d896b7df'
owner=$(aws sts get-caller-identity --query Account --output text)
[[ $owner =~ ^[0-9]{12}$ && $digest =~ ^[0-9a-f]{64}$ ]]
dnf install -y docker
systemctl enable --now docker
work=$(mktemp -d /var/tmp/datn-t14.XXXXXXXX)
cd "$work"
trap 'rm -f -- release.tar backend.tar.gz runtime.env check.cjs; rmdir "$work"' EXIT
aws s3api get-object --bucket "$bucket" --key "t14/$digest.tar" \
  --expected-bucket-owner "$owner" release.tar >/dev/null
echo "$digest  release.tar" | sha256sum -c -
tar -xf release.tar backend.tar.gz runtime.env check.cjs
docker load -i backend.tar.gz
image=datn-app-backend:staging
# Kiểm tra từ chính EC2 mới trước khi cho ALB nhận request.
head -n 2 runtime.env | docker run --rm -i --pull never --memory 128m --read-only \
  --cap-drop ALL --security-opt no-new-privileges --entrypoint node "$image" -e "$(cat check.cjs)"
docker run -d --pull never --name datn-t14-backend --restart unless-stopped \
  --memory 512m --stop-timeout 25 --cap-drop ALL --security-opt no-new-privileges \
  --read-only --tmpfs /tmp:size=16m --log-opt max-size=5m --log-opt max-file=2 \
  --env-file runtime.env -p 3001:3001 "$image"
for i in {1..30}; do
  if curl -fsS -m 4 -o /dev/null http://127.0.0.1:3001/ready 2>/dev/null; then
    echo "T14 ready"
    exit 0
  fi
  sleep 2
done
echo "T14 backend did not become ready" >&2
exit 1
