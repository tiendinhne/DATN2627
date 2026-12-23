# T11 — Chạy toàn bộ benchmark cục bộ cho 1 mức replica trên stack riêng datn-t11-48219.
# Chạy từ gốc repo:  powershell -File tests/load/t11-local.ps1 -Replicas 1   (rồi -Replicas 2)
# Kết quả: docs/testing/T11/local/backend-<N>/ — JSONL từng script, stderr, đếm upstream Nginx, docker stats.
param(
  [Parameter(Mandatory)][ValidateSet(1, 2)][int]$Replicas,
  [int]$WbcDurationS = 180,
  # Chạy lại riêng từng phần: rest, wb, wbc (mặc định cả ba)
  [ValidateSet('rest', 'wb', 'wbc')][string[]]$Steps = @('rest', 'wb', 'wbc')
)
$ErrorActionPreference = 'Stop'
$stack = @('compose', '-p', 'datn-t11-48219', '-f', 'tests/load/compose.bench.yaml')
$out = "docs/testing/T11/local/backend-$Replicas"
$outputs = @{rest = @('rest-c10', 'rest-c50'); wb = @('wb-latency'); wbc = @('wb-concurrent')}
foreach ($step in $Steps) {
  foreach ($name in $outputs[$step]) {
    foreach ($file in @("$name.jsonl", "$name.stderr.txt", "upstream-$name.txt")) {
      if (Test-Path -LiteralPath "$out/$file") { throw "T11 output already exists: $out/$file" }
    }
  }
}
New-Item -ItemType Directory -Force $out | Out-Null
$env:API_URL = 'http://127.0.0.1:18091'

# 1. Scale đúng số replica, chờ healthy + DNS Nginx cập nhật (resolve valid=1s)
docker @stack up --pull never -d --wait --wait-timeout 110 --scale backend=$Replicas
if ($LASTEXITCODE) { throw 'compose up thất bại' }
Start-Sleep -Seconds 5
Invoke-RestMethod "$env:API_URL/ready" | Out-Null
$backends = docker @stack ps --format '{{.Name}}' backend
if (@($backends).Count -ne $Replicas) { throw "Số backend khác $Replicas" }

# Thông tin môi trường (không có secret)
@{
  replicas = $Replicas
  startedAt = (Get-Date).ToUniversalTime().ToString('o')
  backendImage = (docker image inspect datn-app-backend:staging --format '{{.Id}}')
  dockerCpus = (docker info --format '{{.NCPU}}')
  dockerMemBytes = (docker info --format '{{.MemTotal}}')
  node = (node --version)
  containers = @(docker @stack ps --format '{{.Name}} {{.Image}} {{.Status}}')
  steps = $Steps
} | ConvertTo-Json | Set-Content -Encoding utf8 "$out/meta-$((Get-Date).ToUniversalTime().ToString('HHmmss')).json"

# 2. Lấy mẫu CPU/RAM các container của stack khoảng mỗi 2–3 s trong suốt lượt chạy
$statsFile = (Resolve-Path $out).Path + '\docker-stats.csv'
$sampler = Start-Job -ArgumentList $statsFile -ScriptBlock {
  param($file)
  if (-not (Test-Path $file)) { 'time,name,cpu,mem' | Set-Content -Encoding ascii $file }  # nối thêm khi chạy lại
  while ($true) {
    $t = (Get-Date).ToUniversalTime().ToString('o')
    docker stats --no-stream --format '{{.Name}},{{.CPUPerc}},{{.MemUsage}}' |
      Where-Object { $_ -like 'datn-t11-48219-*' } |
      ForEach-Object { "$t,$_" } | Add-Content -Encoding ascii $file
  }
}

# Chạy 1 script node, stdout/stderr ra file riêng, trả mã thoát
function Invoke-Bench($name, $script, $argList = @()) {
  $p = Start-Process node -ArgumentList (@($script) + $argList) -NoNewWindow -Wait -PassThru `
    -RedirectStandardOutput "$out/$name.jsonl" -RedirectStandardError "$out/$name.stderr.txt"
  "$name exit=$($p.ExitCode)" | Add-Content -Encoding ascii "$out/exit-codes.txt"
  Write-Host "$name exit=$($p.ExitCode)"
}

# Đếm request theo upstream trong log Nginx cho một khoảng thời gian
function Save-Upstream($name, $since) {
  docker @stack logs --no-log-prefix --since $since nginx 2>&1 |
    Select-String -Pattern 'upstream=(\S+)' | ForEach-Object { $_.Matches[0].Groups[1].Value } |
    Group-Object | ForEach-Object { "$($_.Count) $($_.Name)" } | Set-Content -Encoding ascii "$out/upstream-$name.txt"
}

try {
  # 3. A — REST: concurrency 10 và 50, mỗi mức 3 lượt 20 s
  if ($Steps -contains 'rest') { foreach ($c in 10, 50) {
    $env:REST_CONCURRENCY = "$c"; $env:REST_DURATION_S = '20'; $env:REST_WARMUP_S = '5'; $env:REST_REPEATS = '3'
    $since = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    Invoke-Bench "rest-c$c" 'tests/load/rest-bench.mjs'
    Save-Upstream "rest-c$c" $since
  } }
  # 4. B — một người vẽ, N−1 người nhận (N = 2, 10, 20; 3 lần)
  if ($Steps -contains 'wb') {
  $env:WB_SIZES = '2,10,20'; $env:WB_REPEATS = '3'
  $since = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  Invoke-Bench 'wb-latency' 'tests/load/wb-latency.mjs' @('--jsonl', '--dissolve')
  Save-Upstream 'wb-latency' $since
  }
  # 5. B5 + B6 — 5 và 10 người cùng vẽ, client cuối ngắt 10 s
  if ($Steps -contains 'wbc') {
  $env:WBC_SIZES = '5,10'; $env:WBC_DURATION_S = "$WbcDurationS"; $env:WBC_REPEATS = '3'
  $since = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  Invoke-Bench 'wb-concurrent' 'tests/load/wb-concurrent.mjs'
  Save-Upstream 'wb-concurrent' $since
  }
} finally {
  Stop-Job $sampler; Remove-Job $sampler
  "finishedAt $((Get-Date).ToUniversalTime().ToString('o'))" | Add-Content -Encoding ascii "$out/exit-codes.txt"
}
