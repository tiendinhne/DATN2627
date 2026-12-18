// Chỉ chạy trên môi trường kiểm thử riêng. Script tạo hai tài khoản và một phòng.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { once } from 'node:events';

const { io } = createRequire(new URL('../../frontend/package.json', import.meta.url))('socket.io-client');
const origin = new URL(process.argv[2]);
assert.equal(origin.protocol, 'https:');
assert.equal(process.argv[3], '--create-test-users', 'Cần xác nhận tạo dữ liệu kiểm thử');
const run = randomUUID().slice(0, 8);

async function post(path, { body, token, cookie, status } = {}) {
  const response = await fetch(new URL('/api' + path, origin), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(cookie && { Cookie: cookie }),
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(status ? response.status === status : response.ok, path + ' HTTP ' + response.status);
  const header = response.headers.get('set-cookie');
  if (header) {
    for (const flag of ['Path=/api/auth', 'HttpOnly', 'Secure', 'SameSite=Lax']) {
      assert.ok(header.split('; ').includes(flag), path + ' thiếu ' + flag);
    }
  }
  return {
    cookie: header?.split(';')[0],
    data: response.status === 204 ? null : await response.json(),
  };
}

async function register(suffix) {
  const username = 'test_' + run + suffix;
  const { cookie } = await post('/auth/register', {
    body: { username, email: username + '@example.com', displayName: username, password: randomUUID() },
  });
  assert.ok(cookie);
  // Hai tab cùng mở khi cookie chưa kịp xoay vòng.
  const tabs = await Promise.all([1, 2].map(() => post('/auth/refresh', { cookie, status: 200 })));
  assert.ok(tabs.every(tab => tab.data.accessToken));
  assert.equal(tabs[0].data.user.id, tabs[1].data.user.id);
  assert.equal(tabs.filter(tab => tab.cookie).length, 1);
  return { id: tabs[0].data.user.id, token: tabs[0].data.accessToken, cookie: tabs.find(tab => tab.cookie).cookie };
}

function receive(socket, event) {
  return once(socket, event, { signal: AbortSignal.timeout(15000) }).then(([msg]) => msg.data);
}

const host = await register('a');
const guest = await register('b');
console.log('OK HTTPS, cookie /api/auth, refresh song song');
const { data: room } = await post('/rooms', { token: host.token, body: { name: 'Test ' + run } });
await post('/rooms/join', { token: guest.token, body: { code: room.joinCode } });
await post(`/rooms/${room.id}/requests/${guest.id}/approve`, { token: host.token });
const { data: meeting } = await post('/rooms/' + room.id + '/meetings', {
  token: host.token, body: { title: 'Test ' + run },
});
const meetingId = meeting.id;
const sockets = [host, guest].map(({ token }) => io(origin.origin + '/meeting', {
  transports: ['websocket'], forceNew: true, autoConnect: false, auth: { token },
}));
try {
  for (const socket of sockets) {
    socket.on('connect', () => socket.emit('meeting:join', { meetingId }));
    const snapshot = receive(socket, 'meeting:snapshot');
    socket.connect();
    await snapshot;
  }
  const [a, b] = sockets;
  const event = receive(b, 'wb:ops');
  a.emit('wb:ops', {
    meetingId, elements: [{
      id: run, type: 'rectangle', version: 1, versionNonce: 1,
      isDeleted: false, x: 0, y: 0, width: 100, height: 60,
    }],
  });
  assert.equal((await event).elements[0].id, run);
  b.disconnect();
  const snapshot = receive(b, 'meeting:snapshot');
  b.connect();
  assert.ok((await snapshot).elements.some(element => element.id === run));
  console.log('OK WSS /meeting, wb:ops, reconnect và snapshot');
} finally {
  sockets.forEach(socket => socket.disconnect());
  await post('/meetings/' + meetingId + '/end', { token: host.token });
}
for (const { cookie } of [host, guest]) {
  const cleared = await post('/auth/logout', { cookie, status: 204 });
  assert.ok(cleared.cookie?.endsWith('='));
  await post('/auth/refresh', { cookie, status: 401 });
}
console.log('OK logout và thu hồi cookie');
