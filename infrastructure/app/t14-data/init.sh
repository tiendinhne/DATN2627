#!/usr/bin/env bash
# Chạy một lần bằng root, sau khi kiểm tra các security group của EC2 app.
set -euo pipefail
umask 077
cd /opt/datn-t14
test "$EUID" = 0 && test "$(pwd -P)" = /opt/datn-t14 || exit 1
grep -Fxq i-0889aeb4f60154cb8 /var/lib/cloud/data/instance-id
ip -o -4 addr show | grep -F '172.31.35.211/' >/dev/null
test -z "$(ss -H -lnt 'sport = :27018 or sport = :6380')"
dc=(docker compose -f compose.yaml -p datn-t14)
"${dc[@]}" config --quiet
ready() {
  local code
  code=$(curl -sS --max-time 5 --resolve russra.duckdns.org:443:127.0.0.1 -o /dev/null -w '%{http_code}' https://russra.duckdns.org/api/ready)
  [[ $code = 200 ]] && awk -v min="$1" '/^MemAvailable:/ {exit !($2 >= min * 1024)}' /proc/meminfo
}
ready 900
df -Pm /opt | awk 'NR==2 {exit !($4 >= 2048)}'
if [[ ${1:-} == --resume ]]; then
  # Chỉ tiếp tục khi cả hai container T14 đã dừng, giữ nguyên dữ liệu và khóa.
  test "$("${dc[@]}" ps -a --status exited --services | sort)" = $'mongo\nredis'
  mongo_pw=$(sed -nE 's|^MONGO_URI=mongodb://t14:([0-9a-f]{64})@172\.31\.35\.211:27018/.*$|\1|p' private/backend.env)
  test "${#mongo_pw}" = 64
  test -s private/admin
else
  test "$#" = 0
  test ! -e private
  test -z "$(docker ps -aq --filter label=com.docker.compose.project=datn-t14)"
  test -z "$(docker volume ls -q --filter name=^datn-t14_)"
  mkdir -m 700 private
  openssl rand -base64 512 >private/keyfile
  chmod 400 private/keyfile
  chown 999:999 private/keyfile
  openssl rand -hex 32 >private/admin
  mongo_pw=$(openssl rand -hex 32)
  redis_pw=$(openssl rand -hex 32)
  redis_hash=$(printf %s "$redis_pw" | sha256sum | cut -c1-64)
  cat >private/redis.conf <<EOF
protected-mode yes
save ""
appendonly no
maxmemory 24mb
maxmemory-policy noeviction
user default reset on #$redis_hash ~* &* +@all -@admin -flushall -flushdb
EOF
  chmod 444 private/redis.conf
  cat >private/backend.env <<EOF
MONGO_URI=mongodb://t14:$mongo_pw@172.31.35.211:27018/datn_t14?authSource=datn_t14&replicaSet=rs0&directConnection=true
REDIS_URL=redis://default:$redis_pw@172.31.35.211:6380
EOF
fi

# Nếu khởi tạo hoặc kiểm tra thất bại, chỉ dừng project T14. Giữ volume để chẩn đoán.
trap '"${dc[@]}" stop -t 10' EXIT
"${dc[@]}" up -d --pull never --no-build
for i in {1..25}; do
  if "${dc[@]}" exec -T mongo bash -c 'exec 3<>/dev/tcp/127.0.0.1/27018' 2>/dev/null; then break; fi
  sleep 1
done
ready 320
# Localhost exception chỉ dùng để khởi tạo rs0 và tạo tài khoản quản trị đầu tiên.
{ cat private/admin; printf '%s\n' "$mongo_pw"; } |
  "${dc[@]}" exec -T mongo sh -c '
    read -r ADMIN_PW && read -r APP_PW || exit 1
    export ADMIN_PW APP_PW
    exec mongosh --quiet --norc --host 127.0.0.1 --port 27018 --eval "$1"
  ' sh '
    const admin = db.getSiblingDB("admin");
    const host = "ip-172-31-35-211.ap-southeast-2.compute.internal:27018";
    if (!admin.hello().setName) {
      const result = rs.initiate({_id:"rs0", members:[{_id:0, host}]});
      if (result.ok !== 1) throw Error("Cannot initialize rs0");
    }
    for(let i=0; i<40 && !admin.hello().isWritablePrimary; ++i) sleep(500);
    const hello = admin.hello();
    if (!hello.isWritablePrimary || hello.setName !== "rs0" || hello.me !== host) throw Error("Wrong replica set");
    try {
      admin.createUser({user:"t14Admin",pwd:process.env.ADMIN_PW,roles:["userAdminAnyDatabase"]});
    } catch (e) {
      if (e.code !== 13) throw e; // Hết localhost exception khi đã có tài khoản.
    }
    const auth = admin.auth("t14Admin",process.env.ADMIN_PW);
    if (auth !== 1 && auth.ok !== 1) throw Error("Cannot authenticate admin");
    const app = db.getSiblingDB("datn_t14");
    if (!app.getUser("t14")) app.createUser({user:"t14",pwd:process.env.APP_PW,roles:["readWrite"]});
  ' >/dev/null
./check.sh
ready 320
trap - EXIT
echo "T14 initialized; staging readiness 200"
