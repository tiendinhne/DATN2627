#!/usr/bin/env bash
# Chạy thủ công bằng root trên máy app. Không in URI hoặc mật khẩu.
set -euo pipefail
cd /opt/datn-app
test -s .mongo-admin
test -s compose.override.yaml
umask 077
install -d -m 0700 backups
archive=backups/datn-staging-$(date -u +%Y%m%dT%H%M%SZ).archive.gz
set -C
docker compose exec -T mongo sh -ec '
 umask 077
 config=$(mktemp /dev/shm/dump.XXXXXX)
 trap "unlink $config" EXIT
 read -r pw
 printf "password: \"%s\"\n" "$pw" > "$config"
 mongodump --config="$config" --username=stagingAdmin --authenticationDatabase=admin --db=datn_staging --archive --gzip --quiet
' < .mongo-admin > "$archive"
test -s "$archive"
gzip -t "$archive"
stat -c "%n %a %s bytes" "$archive"
sha256sum "$archive" > "$archive.sha256"
sha256sum -c "$archive.sha256"
