// T11 — Đo thông lượng REST qua Nginx: GET /rooms có xác thực (đọc MongoDB).
// Chạy (PowerShell, gốc repo, CHỈ vào stack benchmark loopback):
//   $env:API_URL='http://127.0.0.1:18091'; node tests/load/rest-bench.mjs
// Biến: REST_CONCURRENCY (mặc định 50), REST_DURATION_S (20), REST_WARMUP_S (5), REST_REPEATS (3).
// Mỗi lượt in 1 dòng JSON: thời điểm UTC, số yêu cầu, rps, p50/p95/max, mã HTTP, lỗi/timeout.
import { randomUUID } from 'node:crypto';

const API = process.env.API_URL || 'http://127.0.0.1:18091';
const CONCURRENCY = Number(process.env.REST_CONCURRENCY || 50);
const DURATION_S = Number(process.env.REST_DURATION_S || 20);
const WARMUP_S = Number(process.env.REST_WARMUP_S || 5);
const REPEATS = Number(process.env.REST_REPEATS || 3);
const TIMEOUT_MS = 5000;
// Chặn chạy nhầm vào web thật: chỉ cho loopback
if (!['127.0.0.1', 'localhost'].includes(new URL(API).hostname)) throw Error('Chỉ chạy vào loopback');

async function post(path, body, token) {
  const res = await fetch(API + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error(`POST ${path} → ${res.status}`);
  return res.json();
}

// 1 tài khoản giả + 3 phòng để GET /rooms trả dữ liệu thật từ MongoDB
const username = 'rest_' + Date.now().toString(36);
const { accessToken: token } = await post('/auth/register', {
  username, email: username + '@example.com', displayName: username, password: randomUUID(),
});
for (let i = 0; i < 3; i++) await post('/rooms', { name: `REST ${username} ${i}` }, token);

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

// CONCURRENCY worker gọi liên tục tới khi hết giờ; record=false là warm-up
async function load(seconds, record) {
  const latencies = [];
  const status = {};
  let errors = 0;
  const end = performance.now() + seconds * 1000;
  const worker = async () => {
    while (performance.now() < end) {
      const t0 = performance.now();
      try {
        const res = await fetch(API + '/rooms', {
          headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        await res.arrayBuffer();
        if (record) {
          status[res.status] = (status[res.status] || 0) + 1;
          if (res.status === 200) latencies.push(performance.now() - t0);
        }
      } catch {
        if (record) errors++; // timeout hoặc lỗi kết nối
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { latencies, status, errors };
}

await load(WARMUP_S, false);
for (let round = 1; round <= REPEATS; round++) {
  const startedAt = new Date().toISOString();
  const start = performance.now();
  const { latencies, status, errors } = await load(DURATION_S, true);
  const elapsedS = (performance.now() - start) / 1000;
  const endedAt = new Date().toISOString();
  latencies.sort((a, b) => a - b);
  const total = Object.values(status).reduce((a, b) => a + b, 0) + errors;
  console.log(JSON.stringify({
    round, startedAt, endedAt, concurrency: CONCURRENCY, durationS: DURATION_S, elapsedS,
    total, ok: latencies.length, errors, status,
    errorRate: +((total - latencies.length) / total).toFixed(4),
    rps: +(latencies.length / elapsedS).toFixed(1),
    p50_ms: latencies.length ? +percentile(latencies, 50).toFixed(1) : null,
    p95_ms: latencies.length ? +percentile(latencies, 95).toFixed(1) : null,
    max_ms: latencies.length ? +latencies.at(-1).toFixed(1) : null,
  }));
  await new Promise(r => setTimeout(r, 2000)); // nghỉ giữa các lượt
}
