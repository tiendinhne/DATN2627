#!/usr/bin/env bash
# T11 — Benchmark LiveKit self-host: máy sinh tải = EC2 app, máy SFU = EC2 LiveKit (tách riêng, §17).
# Chạy từ Git Bash ở gốc repo trên máy quản trị (có SSH key ngoài repo):
#   bash tests/load/t11-sfu.sh <nhãn> <số-lượt> <thời-lượng-s> -- <tham số lk perf load-test>
#   vd: bash tests/load/t11-sfu.sh B1-n4 3 60 -- --video-publishers 4 --audio-publishers 4 --subscribers 4 \
#         --video-resolution medium --video-codec h264 --layout 4x4
# Mỗi lượt: lấy mẫu 1 s CPU/RAM/mạng trên cả 2 máy, kiểm tra không có phòng thật, tạo phòng t11-*,
# chạy lk có timeout, xoá phòng. Kết quả: docs/testing/T11/sfu/<nhãn>/r<k>/{lk.txt,sfu.csv,app.csv,meta.txt}
# Secret chỉ được đọc trên máy app vào biến môi trường của tiến trình lk, không in, không qua tham số.
set -euo pipefail
invalid() { echo "Tham số ngoài cấu hình benchmark T11" >&2; exit 2; }
(( $# >= 6 )) || invalid
label=$1 runs=$2 dur=$3
[[ $4 == -- ]] || { echo "Thiếu --"; exit 1; }
shift 4
first=${T11_FIRST_RUN:-1}
[[ $label =~ ^[a-zA-Z0-9_-]+$ ]] || invalid
for n in "$first" "$runs" "$dur"; do [[ $n =~ ^[1-9][0-9]*$ ]] || invalid; done
if [[ -n ${T11_CHURN:-} ]]; then
  [[ $T11_CHURN =~ ^([1-9][0-9]*)\ ([1-9][0-9]*)$ ]] || invalid
  (( BASH_REMATCH[1] > 5 )) || invalid
fi
# Chỉ chuyển tiếp cặp cờ/giá trị đã kiểm tra qua SSH. Không cho ghi đè đích của lk.
validate_args() {
  while (( $# )); do
    (( $# >= 2 )) || invalid
    case "$1" in
      --audio-publishers|--video-publishers|--subscribers|--num-per-second) [[ $2 =~ ^[1-9][0-9]*$ ]] || invalid ;;
      --video-resolution) [[ $2 =~ ^(low|medium|high)$ ]] || invalid ;;
      --video-codec) [[ $2 == h264 ]] || invalid ;;
      --layout) [[ $2 =~ ^(speaker|3x3|4x4|5x5)$ ]] || invalid ;;
      *) invalid ;;
    esac
    shift 2
  done
}
validate_args "$@"
KEY=${T11_SSH_KEY:-"/j/HK7/ĐỒ ÁN/datn-livekit-staging.pem"}
APP=${T11_APP_IP:-13.239.86.119}   # i-0889aeb4f60154cb8, IP đổi khi stop/start EC2
SFU=${T11_SFU_IP:-16.178.142.60}   # i-098048297071c5ea8
SSH=(ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes -o ConnectTimeout=8 -i "$KEY")

# Lấy mẫu mỗi giây: CPU% (không tính steal), steal%, RAM khả dụng, Mbit vào/ra mỗi khoảng,
# RSS của tiến trình cần theo dõi. Tham số: <instance-id> <số giây> <tên tiến trình>
SAMPLER='set -euo pipefail
test "$(cat /var/lib/cloud/data/instance-id)" = "$1"
secs=$2 proc=$3 IF=$(ip route show default | awk "{print \$5; exit}")
rx() { cat /sys/class/net/$IF/statistics/rx_bytes; }; tx() { cat /sys/class/net/$IF/statistics/tx_bytes; }
read -r _ a b c d e f g h _ < /proc/stat; pt=$((a+b+c+d+e+f+g+h)) pi=$((d+e)) ps=$h prx=$(rx) ptx=$(tx)
echo "time,cpu_pct,steal_pct,mem_avail_mb,rx_mbps,tx_mbps,proc_rss_mb"
for ((k=0; k<secs; k++)); do
  sleep 1
  read -r _ a b c d e f g h _ < /proc/stat; t=$((a+b+c+d+e+f+g+h)) i=$((d+e)) s=$h crx=$(rx) ctx=$(tx)
  mem=$(awk "/MemAvailable/{print int(\$2/1024)}" /proc/meminfo)
  rss=$({ ps -C "$proc" -o rss= || true; } | awk "{s+=\$1} END{print int(s/1024)}")  # chưa có tiến trình → 0
  awk -v ts="$(date -u +%FT%TZ)" -v dt=$((t-pt)) -v di=$((i-pi)) -v ds=$((s-ps)) -v m=$mem \
      -v r=$((crx-prx)) -v x=$((ctx-ptx)) -v rss=$rss \
      "BEGIN{printf \"%s,%.1f,%.1f,%d,%.2f,%.2f,%d\n\", ts, (dt-di-ds)*100/dt, ds*100/dt, m, r*8/1e6, x*8/1e6, rss}"
  pt=$t pi=$i ps=$s prx=$crx ptx=$ctx
done'

# Chạy trên máy app: kiểm tra phòng thật → tạo phòng → lk → xoá phòng. Tham số: <room> <giây> <lk args...>
RUNNER='set -euo pipefail
test "$(cat /var/lib/cloud/data/instance-id)" = i-0889aeb4f60154cb8
cd /opt/datn-app
room=$1 secs=$2; shift 2
val() { sed -n "s/^$1=//p" .env.backend | tr -d "\r\"" | sed "s/^\x27//; s/\x27$//"; }
host=datn2627-rtc.duckdns.org
[[ $(val LIVEKIT_URL) == "https://$host" && $(val LIVEKIT_PUBLIC_URL) == "wss://$host" ]] ||
  { echo "ABORT: chỉ cho phép SFU self-host staging"; exit 4; }
LIVEKIT_API_KEY=$(val LIVEKIT_API_KEY)
LIVEKIT_API_SECRET=$(val LIVEKIT_API_SECRET)
[[ -n $LIVEKIT_API_KEY && -n $LIVEKIT_API_SECRET ]] || exit 4
export LIVEKIT_API_KEY LIVEKIT_API_SECRET LIVEKIT_URL="wss://$host"
# RoomServiceClient chạy trong container backend (đã có SDK + env), chỉ in tên phòng/số người
rooms() { docker compose exec -T backend node -e "
if (process.env.LIVEKIT_URL !== \"https://$host\" || process.env.LIVEKIT_PUBLIC_URL !== \"wss://$host\") {
  console.error(\"ABORT: backend khác SFU self-host staging\"); process.exit(4);
}
const {RoomServiceClient}=require(\"livekit-server-sdk\");
const k=new RoomServiceClient(process.env.LIVEKIT_URL,process.env.LIVEKIT_API_KEY,process.env.LIVEKIT_API_SECRET);
const [op,name]=process.argv.slice(1);
(op===\"list\"?k.listRooms().then(r=>console.log(r.map(x=>x.name+\":\"+x.numParticipants).join(\" \")))
:op===\"create\"?k.createRoom({name,emptyTimeout:30,departureTimeout:5}).then(()=>console.log(\"created\",name))
:k.deleteRoom(name).then(()=>console.log(\"deleted\",name))).catch(e=>{console.error(e.message);process.exit(1)})
" "$@" </dev/null; }
live=$(rooms list)
for r in $live; do [[ $r == t11-* ]] || { echo "ABORT: có phòng không phải t11: ${r%%:*}"; exit 3; }; done
rooms create "$room"
echo "start $(date -u +%FT%TZ) url=$LIVEKIT_URL room=$room args=$*"
# B4 churn (CHURN="<chu kỳ s> <số người>"): mỗi chu kỳ thêm <số người> publisher + subscriber vào phòng,
# ở lại (chu kỳ − 5) s rồi rời. Output churn ghi file riêng, in sau output chính với tiền tố [churnK]
if [[ -n ${CHURN:-} ]]; then
  read -r every count <<< "$CHURN"
  for ((k = 1; k * every < secs; k++)); do
    ( sleep $((k * every)); timeout $((every + 60)) ./.t11-bench/lk perf load-test --legacy-auth --yes --room "$room" \
        --duration "$((every - 5))s" --identity-prefix "churn$k" --video-publishers "$count" --audio-publishers "$count" \
        --subscribers "$count" --video-resolution medium --video-codec h264 --layout 4x4 </dev/null > "/tmp/$room-churn$k.txt" 2>&1 ) &
  done
fi
set +e
timeout $((secs + 90)) ./.t11-bench/lk perf load-test --legacy-auth --yes --room "$room" --duration "${secs}s" "$@" </dev/null 2>&1
code=$?
wait
for f in /tmp/"$room"-churn*.txt; do [[ -e $f ]] && sed "s/^/[$(basename "$f" .txt | sed s/.*-//)] /" "$f" && rm -f "$f"; done
set -e
echo "end $(date -u +%FT%TZ) lk_exit=$code"
unset LIVEKIT_API_KEY LIVEKIT_API_SECRET
rooms delete "$room"
exit "$code"'

# T11_FIRST_RUN: số thứ tự lượt đầu, để chạy bổ sung r4, r5... mà không ghi đè
for ((r = first; r < first + runs; r++)); do
  room="t11-${label,,}-r$r-$(date -u +%H%M%S)"
  dir="docs/testing/T11/sfu/$label/r$r"
  mkdir -p "docs/testing/T11/sfu/$label"
  mkdir "$dir" || { echo "Không thể tạo thư mục mới. Kiểm tra T11_FIRST_RUN."; exit 2; }
  printf 'label=%s run=%s room=%s duration=%ss utc=%s\nlk_args=%s\nlk=3.0.2 livekit-server=v1.13.7 sfu=t3.micro loadgen=t3.small churn=%s\n' \
    "$label" "$r" "$room" "$dur" "$(date -u +%FT%TZ)" "$*" "${T11_CHURN:-none}" > "$dir/meta.txt"
  secs=$((dur + 35))
  "${SSH[@]}" ubuntu@"$SFU" "sudo -n bash -s -- i-098048297071c5ea8 $secs livekit-server" <<< "$SAMPLER" > "$dir/sfu.csv" &
  p1=$!
  "${SSH[@]}" ubuntu@"$APP" "sudo -n bash -s -- i-0889aeb4f60154cb8 $secs lk" <<< "$SAMPLER" > "$dir/app.csv" &
  p2=$!
  sleep 3   # có vài mẫu nền trước khi tham gia
  set +e
  "${SSH[@]}" ubuntu@"$APP" "sudo -n bash -s -- $room $dur $*" <<< "CHURN='${T11_CHURN:-}'"$'\n'"$RUNNER" > "$dir/lk.txt" 2>&1
  code=$?
  set -e
  sample_code=0
  wait "$p1" || sample_code=$?
  wait "$p2" || sample_code=$?
  echo "$label r$r runner_exit=$code $(grep -o 'lk_exit=[0-9]*' "$dir/lk.txt" || echo 'lk_exit=?')"
  [[ $code == 3 ]] && { echo "Dừng: có phòng thật đang hoạt động"; exit 3; }
  (( code == 0 )) || exit "$code"
  (( sample_code == 0 )) || exit "$sample_code"
  sleep 10  # nghỉ cho SFU về trạng thái nền
done
