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
// T10 dùng thêm một tab và chờ quản trị viên rút replica tạm sau tín hiệu WAIT.
const expectDrain = process.argv.includes('--expect-drain');
console.log('Run', run);

async function request(path, { body, token, cookie, status, method = 'POST' } = {}) {
  const response = await fetch(new URL('/api' + path, origin), {
    method,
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
  const { cookie } = await request('/auth/register', {
    body: { username, email: username + '@example.com', displayName: username, password: randomUUID() },
  });
  assert.ok(cookie);
  // Hai tab cùng mở khi cookie chưa kịp xoay vòng.
  const tabs = await Promise.all([1, 2].map(() => request('/auth/refresh', { cookie, status: 200 })));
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
const { data: room } = await request('/rooms', { token: host.token, body: { name: 'Test ' + run } });
await request('/rooms/join', { token: guest.token, body: { code: room.joinCode } });
await request(`/rooms/${room.id}/requests/${guest.id}/approve`, { token: host.token });
const { data: meeting } = await request('/rooms/' + room.id + '/meetings', {
  token: host.token, body: { title: 'Test ' + run },
});
const meetingId = meeting.id;
const clients = expectDrain ? [host, guest, host] : [host, guest];
const sockets = clients.map(({ token }) => io(origin.origin + '/meeting', {
  transports: ['websocket'], forceNew: true, autoConnect: false, auth: { token },
}));
try {
  for (const socket of sockets) {
    socket.on('connect', () => {
      console.log('Socket', sockets.indexOf(socket), socket.id);
      socket.emit('room:subscribe', { roomId: room.id });
      socket.emit('meeting:join', { meetingId });
    });
    const snapshot = receive(socket, 'meeting:snapshot');
    socket.connect();
    await snapshot;
  }
  const [a, b] = sockets;
  const events = Promise.all(sockets.slice(1).map(s => receive(s, 'wb:ops')));
  a.emit('wb:ops', {
    meetingId, elements: [{
      id: run, type: 'rectangle', version: 1, versionNonce: 1,
      isDeleted: false, x: 0, y: 0, width: 100, height: 60,
    }],
  });
  for (const event of await events) assert.equal(event.elements[0].id, run);
  const chat = async (from, content) => {
    // Chờ cả ba tab nhận xong để tin trước không bị tính vào lượt sau.
    const received = Promise.all(sockets.map(s => receive(s, 'chat:new')));
    from.emit('chat:send', { roomId: room.id, clientMsgId: randomUUID(), content });
    for (const event of await received) assert.equal(event.message.content, content);
  };
  await chat(a, run);
  if (expectDrain) {
    // Mỗi kết nối nhận cùng nét vẽ. Replica rút chỉ thông báo cho socket cục bộ.
    await chat(b, run + '-third');
    const drained = [];
    const draining = new Promise(resolve => {
      for (const s of sockets) s.once('server:draining', () => {
        drained.push(s);
        resolve(s);
      });
    });
    console.log('WAIT server:draining');
    const timeout = AbortSignal.timeout(90000);
    const moving = await Promise.race([
      draining,
      once(timeout, 'abort').then(() => { throw Error('Không nhận được server:draining'); }),
    ]);
    const oldIds = sockets.map(s => s.id);
    const [disconnect, state] = await Promise.all([
      once(moving, 'disconnect', { signal: AbortSignal.timeout(20000) }).then(([reason]) => ({ reason, at: performance.now() })),
      once(moving, 'meeting:snapshot', { signal: AbortSignal.timeout(35000) }).then(([msg]) => msg.data),
    ]);
    assert.ok(state.elements.some(element => element.id === run));
    assert.equal(drained.length, 1);
    for (const [i, s] of sockets.entries()) {
      if (s === moving) assert.notEqual(s.id, oldIds[i]);
      else assert.equal(s.id, oldIds[i]);
    }
    console.log('OK reconnect', sockets.indexOf(moving), disconnect.reason, Math.round(performance.now() - disconnect.at), 'ms');
    await chat(moving === b ? a : b, run + '-after');
  } else {
    b.disconnect();
    const snapshot = receive(b, 'meeting:snapshot');
    b.connect();
    assert.ok((await snapshot).elements.some(element => element.id === run));
  }
  const history = await request('/rooms/' + room.id + '/messages', { token: guest.token, method: 'GET' });
  assert.equal(history.data.items.filter(item => item.content === run).length, 1);
  console.log('OK chat và lịch sử');
  console.log('OK WSS /meeting, wb:ops, reconnect và snapshot');
} finally {
  sockets.forEach(socket => socket.disconnect());
  await request('/meetings/' + meetingId + '/end', { token: host.token });
  await request('/rooms/' + room.id + '/members/me', { token: guest.token, method: 'DELETE', status: 204 });
  await request('/rooms/' + room.id + '/dissolve', { token: host.token, status: 204 });
  console.log('OK kết thúc, rời và giải tán phòng');
  for (const { cookie } of [host, guest]) {
    const cleared = await request('/auth/logout', { cookie, status: 204 });
    assert.ok(cleared.cookie?.endsWith('='));
    await request('/auth/refresh', { cookie, status: 401 });
  }
  console.log('OK logout và thu hồi cookie');
}
