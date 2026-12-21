#!/usr/bin/env bash
# Dùng một kết nối SSH đã xác minh cho cả docker load, scp và kích hoạt phiên bản.
set -euo pipefail
cd "$(dirname "$0")/../../.."
[[ $INSTANCE_ID == i-0889aeb4f60154cb8 && $APP_IP =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]
case "$OPERATION" in
  deploy)
    [[ $TESTED_TAG == "ci-$(git rev-parse --short=12 HEAD)-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" ]]
    mode=--tested ;;
  rollback) mode=--rollback ;;
  preflight) mode=--preflight ;;
  *) exit 2 ;;
esac

umask 077
tmp=$(mktemp -d)
export STAGING_KNOWN_HOSTS="$tmp/known" STAGING_CONTROL_SOCKET="$tmp/control"
cleanup() {
  ssh -S "$STAGING_CONTROL_SOCKET" -O exit "ubuntu@$APP_IP" 2>/dev/null || true
  rm -f "$tmp/key" "$tmp/key.pub" "$tmp/known" "$tmp/control"
  rmdir "$tmp"
}
trap cleanup EXIT
printf '%s\n' "$SSH_HOST_KEY" > "$STAGING_KNOWN_HOSTS"
ssh-keygen -F "$APP_IP" -f "$STAGING_KNOWN_HOSTS" >/dev/null
ssh-keygen -q -t ed25519 -N '' -C datn-t15-deploy -f "$tmp/key"
result=$(aws ec2-instance-connect send-ssh-public-key --instance-id "$INSTANCE_ID" \
  --instance-os-user ubuntu --ssh-public-key "file://$tmp/key.pub" --query Success --output text)
[[ $result == True ]]
ssh -M -S "$STAGING_CONTROL_SOCKET" -fNT -i "$tmp/key" \
  -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=35 \
  -o "UserKnownHostsFile=$STAGING_KNOWN_HOSTS" -o GlobalKnownHostsFile=/dev/null \
  -o "ProxyCommand=aws ssm start-session --target $INSTANCE_ID --document-name AWS-StartSSHSession --parameters portNumber=22" \
  "ubuntu@$APP_IP"
bash infrastructure/app/staging-ec2/deploy.sh "$APP_IP" "$INSTANCE_ID" "$tmp/key" 2 "$mode"
