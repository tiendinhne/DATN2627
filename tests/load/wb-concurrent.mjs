// T11 — B5 nhiều người cùng vẽ + B6 ngắt kết nối 10 s rồi nối lại (webrtc.md §7).
// Chạy (PowerShell, gốc repo, stack benchmark loopback):
//   $env:API_URL='http://127.0.0.1:18091'; node tests/load/wb-concurrent.mjs
// Biến: WBC_SIZES (mặc định '5,10'), WBC_DURATION_S (180), WBC_REPEATS (3).
// Mỗi client sở hữu 1 hình chữ nhật, gửi wb:ops mỗi 50 ms (đúng throttle client) suốt thời lượng.
// Client cuối ngắt 10 s ở giữa lượt rồi nối lại: đo thời gian nhận snapshot, độ cũ của snapshot
// và tỷ lệ nhận op sau khi nối lại. Mỗi lượt tạo tài khoản + phòng + meeting mới.
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';

// Lấy socket.io-client từ frontend/node_modules — không thêm dependency (như wb-latency.mjs)
const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const { io } = require('socket.io-client');

const API = process.env.API_URL || 'http://127.0.0.1:18091';
const SIZES = (process.env.WBC_SIZES || '5,10').split(',').map(Number);
const DURATION_MS = Number(process.env.WBC_DURATION_S || 180) * 1000;
const REPEATS = Number(process.env.WBC_REPEATS || 3);
const TICK_MS = 50;
const OFFLINE_MS = 10_000; // B6: ngắt mạng 10 s
if (!['127.0.0.1', 'localhost'].includes(new URL(API).hostname)) throw Error('Chỉ chạy vào loopback');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

async function api(path, { token, body } = {}) {
  const res = await fetch(API + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw Error(`POST ${path} → ${res.status}`);
  return res.status === 204 ? null : res.json();
}

// N tài khoản giả cùng 1 phòng, người đầu là HOST mở meeting (giống wb-latency.mjs)
async function setup(n) {
  const run = Date.now().toString(36);
  const users = [];
  for (let i = 0; i < n; i++) {
    const username = `wbc_${run}_${i}`;
    const { accessToken, user } = await api('/auth/register', {
      body: { email: `${username}@example.com`, username, displayName: `WBC ${i}`, password: randomUUID() },
    });
    users.push({ token: accessToken, id: user.id });
  }
  const room = await api('/rooms', { token: users[0].token, body: { name: `WBC ${run} N=${n}` } });
  for (const { token, id } of users.slice(1)) {
    await api('/rooms/join', { token, body: { code: room.joinCode } });
    await api(`/rooms/${room.id}/requests/${id}/approve`, { token: users[0].token });
  }
  const meeting = await api(`/rooms/${room.id}/meetings`, { token: users[0].token, body: { title: `WBC N=${n}` } });
  return { tokens: users.map((u) => u.token), meetingId: meeting.id, roomId: room.id };
}

// Kết nối không tự reconnect (B6 tự điều khiển); mỗi lần connect gửi lại meeting:join
function connect(token, meetingId) {
  const socket = io(new URL('/meeting', API).href, { auth: { token }, transports: ['websocket'], reconnection: false });
  socket.on('connect', () => socket.emit('meeting:join', { meetingId }));
  return waitSnapshot(socket).then(() => socket);
}
function waitSnapshot(socket) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Snapshot timeout')), 15000);
    socket.once('meeting:snapshot', (msg) => { clearTimeout(timer); resolve(msg.data); });
  });
}

async function runOnce(n, round) {
  const { tokens, meetingId, roomId } = await setup(n);
  const sockets = [];
  try {
    for (const token of tokens) sockets.push(await connect(token, meetingId));
    const last = n - 1; // client sẽ bị ngắt 10 s
    const sentAt = Array.from({ length: n }, () => []); // thời điểm gửi từng op của mỗi client
    const version = Array(n).fill(0);
    const latencies = [];
    const received = Array(n).fill(0);
    const errors = {}; // đếm lỗi server trả về theo 'statusCode message'
    let afterReconnect = 0; // op client cuối nhận sau khi có snapshot mới
    let snapshotAt = Infinity;

    sockets.forEach((socket, i) => {
      socket.on('error', (e) => { const k = `${e?.statusCode} ${e?.message}`; errors[k] = (errors[k] || 0) + 1; });
      socket.on('wb:ops', (msg) => {
        const t = msg.data.elements[0]?.customData?.sentAt;
        if (typeof t !== 'number') return;
        latencies.push(Date.now() - t);
        received[i]++;
        if (i === last && t > snapshotAt) afterReconnect++;
      });
    });

    // Mỗi client gửi element riêng c{i}, version tăng dần mỗi 50 ms
    const started = Date.now();
    let rejoining = false; // như frontend: client vừa nối lại chỉ gửi op sau khi nhận snapshot
    const senders = sockets.map((socket, i) => (async () => {
      while (Date.now() - started < DURATION_MS) {
        if (socket.connected && !(i === last && rejoining)) {
          version[i]++;
          const now = Date.now();
          sentAt[i].push(now);
          socket.emit('wb:ops', { meetingId, elements: [{
            id: `c${i}`, type: 'rectangle', version: version[i], versionNonce: version[i], isDeleted: false,
            x: version[i], y: i * 80, width: 100, height: 60, customData: { sentAt: now },
          }] });
        }
        await sleep(TICK_MS);
      }
    })());

    // B6: giữa lượt, ngắt client cuối 10 s rồi nối lại
    await sleep(DURATION_MS / 2);
    rejoining = true;
    sockets[last].disconnect();
    await sleep(OFFLINE_MS);
    const snapshotPromise = waitSnapshot(sockets[last]);
    const reconnectStart = Date.now();
    sockets[last].connect();
    const snapshot = await snapshotPromise;
    snapshotAt = Date.now();
    rejoining = false;
    const reconnectMs = snapshotAt - reconnectStart;
    // Độ cũ: version client khác đã gửi trước lúc bắt đầu nối lại trừ version trong snapshot
    const versions = Object.fromEntries(snapshot.elements.map((e) => [e.id, e.version]));
    const stale = [];
    let missing = 0;
    for (let i = 0; i < last; i++) {
      const sentBefore = sentAt[i].filter((t) => t < reconnectStart).length;
      if (versions[`c${i}`] === undefined) missing++;
      else stale.push(Math.max(0, sentBefore - versions[`c${i}`]));
    }

    await Promise.all(senders);
    await sleep(1000); // chờ gói cuối
    const connectedAtEnd = sockets.every((s) => s.connected);

    // Tỷ lệ nhận chỉ tính N−1 client không bị ngắt (client cuối có số đo riêng afterReconnectRate):
    // op của client s phải tới mọi client 0..last−1 trừ chính s
    const sentTotal = sentAt.reduce((a, s) => a + s.length, 0);
    const expected = sentAt.reduce((a, s, i) => a + s.length * (i < last ? last - 1 : last), 0);
    const receivedTotal = received.slice(0, last).reduce((a, b) => a + b, 0);
    const expectedAfter = sentAt.slice(0, last).reduce((a, s) => a + s.filter((t) => t > snapshotAt).length, 0);
    latencies.sort((a, b) => a - b);
    return {
      N: n, round, startedAt: new Date(started).toISOString(), durationS: DURATION_MS / 1000,
      sent: sentTotal, expected, received: receivedTotal,
      deliveryRate: +(receivedTotal / expected).toFixed(4),
      p50_ms: percentile(latencies, 50), p95_ms: percentile(latencies, 95), p99_ms: percentile(latencies, 99),
      max_ms: latencies.at(-1),
      reconnect_ms: reconnectMs, snapshotMissing: missing, snapshotStaleMaxVersions: Math.max(0, ...stale),
      afterReconnectRate: +(afterReconnect / expectedAfter).toFixed(4),
      socketErrors: errors, connectedAtEnd,
    };
  } finally {
    for (const socket of sockets) socket.disconnect();
    await api(`/meetings/${meetingId}/end`, { token: tokens[0] });
    await api(`/rooms/${roomId}/dissolve`, { token: tokens[0] });
  }
}

for (const n of SIZES) {
  for (let round = 1; round <= REPEATS; round++) console.log(JSON.stringify(await runOnce(n, round)));
}
