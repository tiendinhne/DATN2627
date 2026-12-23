import { expect, test, type BrowserContext, type Page, type Route, type WebSocketRoute } from '@playwright/test';

// T13 — phiên đăng nhập và nối lại Socket.IO khi một backend rời cụm.
// Không cần backend: REST mock bằng page.route, Socket.IO giả lập ở mức giao thức Engine.IO v4
// bằng page.routeWebSocket. REST chưa mock trả 404; mọi WebSocket /socket.io/ đều đi vào bản giả lập.

const API = 'http://localhost:3001';
const ROOM_ID = '64b000000000000000000001';
const USER = {
  id: '64b0000000000000000000aa',
  email: 'member@example.com',
  username: 'member',
  displayName: 'Thành viên',
};

const corsHeaders = {
  'access-control-allow-origin': 'http://localhost:3000',
  'access-control-allow-credentials': 'true',
  'content-type': 'application/json',
};

// JWT giả chỉ để frontend đọc exp và hẹn giờ refresh (frontend không kiểm chữ ký)
function fakeJwt(expiresInSeconds: number) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: USER.id, exp })}.sig`;
}

async function fulfillJson(route: Route, body: unknown, status = 200) {
  await route.fulfill({ status, headers: corsHeaders, body: JSON.stringify(body) });
}

function meeting(status: 'ACTIVE' | 'ENDED') {
  return {
    id: '64b0000000000000000000d1',
    roomId: ROOM_ID,
    title: 'Buổi học thử',
    status,
    createdBy: '64b0000000000000000000bb',
    startedAt: '2026-12-20T00:00:00.000Z',
    endedAt: status === 'ACTIVE' ? null : '2026-12-20T00:30:00.000Z',
    endReason: null,
    peakParticipants: 1,
    totalParticipants: 1,
    messageCount: 0,
    durationSeconds: 0,
    onlineParticipants: status === 'ACTIVE' ? 1 : 0,
  };
}

// Trạng thái mock có thể đổi giữa chừng để mô phỏng thay đổi xảy ra lúc socket đang mất kết nối
interface ApiState {
  refresh: (call: number) => { status: number; body?: unknown };
  refreshCalls: number;
  meetingActive: boolean;
  roomNames: string[];
  roomListCalls: number;
  roomDetailCalls: number;
  history: unknown[];
}

// target = page (một tab) hoặc context (cả tab mở thêm, vd tab buổi học)
async function mockApi(target: Page | BrowserContext, overrides: Partial<ApiState> = {}) {
  const state: ApiState = {
    refresh: () => ({ status: 200, body: { accessToken: 'test-access-token', user: USER } }),
    refreshCalls: 0,
    meetingActive: false,
    roomNames: ['Phòng kiểm thử'],
    roomListCalls: 0,
    roomDetailCalls: 0,
    history: [],
    ...overrides,
  };
  const room = (name: string, index: number) => ({
    id: index === 0 ? ROOM_ID : `64b00000000000000000000${index + 1}`,
    name,
    description: 'Phòng dùng cho kiểm thử reconnect.',
    joinCode: `ROOM000${index}`,
    ownerId: '64b0000000000000000000bb',
    status: 'ACTIVE',
    memberCount: 2,
    createdAt: '2026-12-19T00:00:00.000Z',
    myRole: 'MEMBER',
  });

  await target.route(`${API}/**`, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const method = request.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: corsHeaders });

    if (pathname === '/auth/refresh') {
      state.refreshCalls += 1;
      const { status, body } = state.refresh(state.refreshCalls);
      return fulfillJson(route, body ?? { message: `HTTP ${status}` }, status);
    }
    if (pathname === '/auth/logout') return route.fulfill({ status: 204, headers: corsHeaders });
    if (pathname === '/rooms' && method === 'GET') {
      state.roomListCalls += 1;
      return fulfillJson(route, { items: state.roomNames.map(room), page: 1, limit: 20, hasMore: false });
    }
    if (pathname === `/rooms/${ROOM_ID}`) {
      state.roomDetailCalls += 1;
      return fulfillJson(route, room(state.roomNames[0], 0));
    }
    if (pathname === `/rooms/${ROOM_ID}/members`) {
      return fulfillJson(route, [
        { userId: USER.id, email: USER.email, displayName: USER.displayName, avatarUrl: null, role: 'MEMBER', joinedAt: '2026-12-19T00:00:00.000Z' },
      ]);
    }
    if (pathname === `/rooms/${ROOM_ID}/meetings`) {
      return fulfillJson(route, {
        items: state.meetingActive ? [meeting('ACTIVE')] : [],
        page: 1,
        limit: 20,
        hasMore: false,
      });
    }
    if (pathname === `/rooms/${ROOM_ID}/messages`) {
      return fulfillJson(route, { items: [...state.history].reverse(), nextCursor: null });
    }
    // Không có LiveKit trong bài test → buổi học trả 409, trang họp hiện màn "Không thể vào cuộc họp"
    if (pathname.startsWith('/meetings/') && pathname.endsWith('/join')) {
      return fulfillJson(route, { message: 'Buổi học đã kết thúc' }, 409);
    }
    if (pathname === '/notifications') return fulfillJson(route, { items: [], unreadCount: 0 });
    if (pathname.endsWith('/invitations') || pathname.endsWith('/requests')) return fulfillJson(route, { items: [] });
    if (pathname === '/meetings/me/stats') return fulfillJson(route, { meetingCount: 0, totalDurationSeconds: 0 });
    return fulfillJson(route, { message: `Chưa mock ${method} ${pathname}` }, 404);
  });
  return state;
}

// Giả lập server Socket.IO namespace /meeting: handshake Engine.IO, CONNECT, ghi lại event client gửi lên.
// down = true → mô phỏng không còn backend nào nhận: trả gói Engine.IO sai định dạng, client báo
// connect_error ("server error") rồi tự thử lại — giống lúc kết nối bị từ chối, không chạm backend thật.
class FakeSocketServer {
  sockets: WebSocketRoute[] = [];
  received: Array<{ event: string; data: unknown }> = [];
  connections = 0;
  down = false;

  async install(target: Page | BrowserContext) {
    await target.routeWebSocket(
      (url) => url.host === 'localhost:3001' && url.pathname.startsWith('/socket.io/'),
      (ws) => {
        if (this.down) {
          ws.send('x');
          return;
        }
        this.connections += 1;
        this.sockets.push(ws);
        ws.onMessage((raw) => {
          const message = String(raw);
          if (message.startsWith('40/meeting')) {
            ws.send(`40/meeting,${JSON.stringify({ sid: `sid-${this.connections}-${Math.random()}` })}`);
          } else if (message.startsWith('42/meeting,')) {
            const [event, data] = JSON.parse(message.slice('42/meeting,'.length));
            this.received.push({ event, data });
          }
        });
        ws.onClose(() => {
          this.sockets = this.sockets.filter((socket) => socket !== ws);
        });
        ws.send('0{"sid":"engine","upgrades":[],"pingInterval":25000,"pingTimeout":60000,"maxPayload":1000000}');
      },
    );
  }

  count(event: string) {
    return this.received.filter((item) => item.event === event).length;
  }

  emit(event: string, data: unknown) {
    for (const ws of this.sockets) ws.send(`42/meeting,${JSON.stringify([event, data])}`);
  }

  // Mô phỏng backend đang giữ kết nối thoát: đóng transport, client tự nối lại (reason "transport close")
  async dropAll() {
    const sockets = [...this.sockets];
    this.sockets = [];
    await Promise.all(sockets.map((ws) => ws.close({ code: 1001, reason: 'server shutting down' })));
  }
}

test.describe('Phiên đăng nhập khi backend lỗi tạm thời', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Tải trang gặp 502 ở lần refresh đầu vẫn vào được, không về login', async ({ page }) => {
    const server = new FakeSocketServer();
    await server.install(page);
    const api = await mockApi(page, {
      refresh: (call) =>
        call === 1
          ? { status: 502 }
          : { status: 200, body: { accessToken: 'test-access-token', user: USER } },
    });

    await page.goto(`/rooms/${ROOM_ID}`);

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Phòng kiểm thử');
    expect(page.url()).not.toContain('/login');
    expect(api.refreshCalls).toBeGreaterThanOrEqual(2);
  });

  test('Refresh định kỳ gặp 503 thì thử lại, giữ phiên', async ({ page }) => {
    const server = new FakeSocketServer();
    await server.install(page);
    const visited: string[] = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) visited.push(frame.url());
    });
    // Lần 1: token còn 30 s (< 60 s) → hẹn refresh ngay. Lần 2: 503 như lúc LB chưa kịp bỏ backend đang rút.
    const api = await mockApi(page, {
      refresh: (call) =>
        call === 1
          ? { status: 200, body: { accessToken: fakeJwt(30), user: USER } }
          : call === 2
            ? { status: 503 }
            : { status: 200, body: { accessToken: fakeJwt(900), user: USER } },
    });

    await page.goto(`/rooms/${ROOM_ID}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Phòng kiểm thử');
    await expect.poll(() => api.refreshCalls, { timeout: 15_000 }).toBeGreaterThanOrEqual(3);

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Phòng kiểm thử');
    expect(visited.some((url) => url.includes('/login'))).toBe(false);
  });

  test('Refresh định kỳ trả 401 (phiên hết hạn thật) thì về login kèm returnUrl', async ({ page }) => {
    const server = new FakeSocketServer();
    await server.install(page);
    await mockApi(page, {
      refresh: (call) =>
        call === 1
          ? { status: 200, body: { accessToken: fakeJwt(30), user: USER } }
          : { status: 401, body: { message: 'Phiên đăng nhập đã hết hạn' } },
    });

    await page.goto(`/rooms/${ROOM_ID}`);

    await expect(page).toHaveURL(/\/login\?returnUrl=/, { timeout: 10_000 });
    expect(new URL(page.url()).searchParams.get('returnUrl')).toBe(`/rooms/${ROOM_ID}`);
  });
});

test.describe('Mở buổi học ở tab riêng', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const meetingPath = `/meetings/64b0000000000000000000d1?roomId=${ROOM_ID}`;

  test('Tham gia mở buổi học ở tab mới, tab phòng giữ nguyên', async ({ page, context }) => {
    const server = new FakeSocketServer();
    await server.install(context);
    await mockApi(context, { meetingActive: true });

    await page.goto(`/rooms/${ROOM_ID}`);
    const popupPromise = context.waitForEvent('page');
    await page.getByRole('button', { name: 'Tham gia cuộc họp' }).click();
    const popup = await popupPromise;

    await expect(popup).toHaveURL(new RegExp(`${meetingPath.replace('?', '\\?')}$`), { timeout: 15_000 });
    await expect(popup.getByText('Không thể vào cuộc họp')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/rooms/${ROOM_ID}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Phòng kiểm thử');
  });

  test('Trình duyệt chặn popup thì mở buổi học ngay tab hiện tại', async ({ page }) => {
    await page.addInitScript(() => {
      window.open = () => null;
    });
    const server = new FakeSocketServer();
    await server.install(page);
    await mockApi(page, { meetingActive: true });

    await page.goto(`/rooms/${ROOM_ID}`);
    await page.getByRole('button', { name: 'Tham gia cuộc họp' }).click();

    await expect(page).toHaveURL(new RegExp(`${meetingPath.replace('?', '\\?')}$`));
  });

  test('Mở trực tiếp URL buổi học khi hết phiên → login giữ returnUrl', async ({ page }) => {
    await mockApi(page, { refresh: () => ({ status: 401, body: { message: 'Phiên đăng nhập không hợp lệ' } }) });

    await page.goto(meetingPath);

    await expect(page).toHaveURL(/\/login\?returnUrl=/);
    expect(new URL(page.url()).searchParams.get('returnUrl')).toBe(meetingPath);
  });

  test('Tải lại trang buổi học khi còn phiên thì không về login', async ({ page }) => {
    const server = new FakeSocketServer();
    await server.install(page);
    const api = await mockApi(page);

    await page.goto(meetingPath);
    await expect(page.getByText('Không thể vào cuộc họp')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Không thể vào cuộc họp')).toBeVisible();

    expect(page.url()).not.toContain('/login');
    expect(api.refreshCalls).toBe(2);
  });
});

test.describe('Nối lại Socket.IO sau khi backend rời cụm', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Trang phòng tải lại dữ liệu sau khi nối lại, không sót buổi học bắt đầu lúc mất kết nối', async ({ page }) => {
    const server = new FakeSocketServer();
    await server.install(page);
    const api = await mockApi(page);

    await page.goto(`/rooms/${ROOM_ID}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Phòng kiểm thử');
    await expect.poll(() => server.count('room:presence:subscribe')).toBe(1);
    await expect(page.getByRole('button', { name: 'Tham gia cuộc họp' })).toHaveCount(0);

    // Chủ phòng bắt đầu buổi học đúng lúc socket của thành viên đang mất → room:changed không tới được
    api.meetingActive = true;
    await server.dropAll();

    await expect.poll(() => server.count('room:presence:subscribe'), { timeout: 10_000 }).toBe(2);
    await expect(page.getByRole('button', { name: 'Tham gia cuộc họp' })).toBeVisible({ timeout: 5_000 });
  });

  test('Danh sách phòng tải lại sau khi nối lại', async ({ page }) => {
    const server = new FakeSocketServer();
    await server.install(page);
    const api = await mockApi(page);

    await page.goto('/rooms');
    await expect(page.getByText('Phòng kiểm thử').first()).toBeVisible();
    await expect.poll(() => server.connections).toBeGreaterThanOrEqual(1);
    const connectionsBefore = server.connections;

    // Được duyệt vào phòng mới lúc socket đang mất → room:changed không tới được
    api.roomNames = ['Phòng kiểm thử', 'Phòng vừa được duyệt'];
    await server.dropAll();

    await expect.poll(() => server.connections, { timeout: 10_000 }).toBeGreaterThan(connectionsBefore);
    await expect(page.getByText('Phòng vừa được duyệt')).toBeVisible({ timeout: 5_000 });
  });

  test('Chat xoá lỗi kết nối cũ khi đã nối lại thành công', async ({ page }) => {
    // Bỏ ngẫu nhiên trong backoff của socket.io-client → lần thử lại sau 1 s, rồi 2 s
    await page.addInitScript(() => {
      Math.random = () => 0;
    });
    const server = new FakeSocketServer();
    await server.install(page);
    await mockApi(page);

    await page.goto(`/rooms/${ROOM_ID}`);
    await page.getByRole('button', { name: 'Trò chuyện', exact: true }).click();
    // 2 socket cùng gửi room:subscribe: RoomView (chấm đỏ tab Trò chuyện, từ PR #29) + chat
    await expect.poll(() => server.count('room:subscribe')).toBe(2);

    // Không còn backend nào nhận: lần nối lại đầu thất bại → chat báo lỗi
    server.down = true;
    await server.dropAll();
    const alert = page.getByRole('alert').filter({ hasText: 'server error' });
    await expect(alert).toBeVisible({ timeout: 5_000 });

    // Backend khác sẵn sàng → lần thử sau nối được, đăng ký lại phòng
    server.down = false;
    await expect.poll(() => server.count('room:subscribe'), { timeout: 10_000, intervals: [50] }).toBe(4);
    await expect(alert).toBeHidden({ timeout: 500 });
  });

  test('Chat sau khi nối lại: nhận và gửi được, không nhân đôi tin', async ({ page }) => {
    const server = new FakeSocketServer();
    await server.install(page);
    const api = await mockApi(page);

    await page.goto(`/rooms/${ROOM_ID}`);
    await page.getByRole('button', { name: 'Trò chuyện', exact: true }).click();
    // 2 socket (RoomView + chat) mỗi socket subscribe 1 lần; nối lại thì cả 2 subscribe lại → 4
    await expect.poll(() => server.count('room:subscribe')).toBe(2);

    await server.dropAll();
    await expect.poll(() => server.count('room:subscribe'), { timeout: 10_000 }).toBe(4);

    // Tin mới tới qua socket, đồng thời đã nằm trong lịch sử REST (tải lại khi connect) → vẫn chỉ hiện 1 lần
    const message = {
      id: '64b0000000000000000000c1',
      roomId: ROOM_ID,
      meetingId: null,
      senderId: '64b0000000000000000000bb',
      senderName: 'Chủ phòng',
      content: 'Tin sau khi nối lại',
      file: null,
      createdAt: new Date().toISOString(),
    };
    api.history = [message];
    server.emit('chat:new', { v: 1, seq: 1, roomId: ROOM_ID, meetingId: null, data: { message } });
    await expect(page.getByText('Tin sau khi nối lại')).toHaveCount(1);

    await page.getByPlaceholder(/Nhập tin nhắn/).fill('Gửi sau khi nối lại');
    await page.getByPlaceholder(/Nhập tin nhắn/).press('Enter');
    await expect.poll(() => server.count('chat:send')).toBe(1);
    expect(server.received.find((item) => item.event === 'chat:send')?.data).toMatchObject({
      roomId: ROOM_ID,
      content: 'Gửi sau khi nối lại',
    });
  });

  test('Đăng xuất thì đóng socket và không tự nối lại', async ({ page }) => {
    const server = new FakeSocketServer();
    await server.install(page);
    await mockApi(page);

    await page.goto(`/rooms/${ROOM_ID}`);
    await page.getByRole('button', { name: 'Trò chuyện', exact: true }).click();
    // 2 socket (RoomView + chat) đều subscribe
    await expect.poll(() => server.count('room:subscribe')).toBe(2);

    await page.getByRole('button', { name: 'Đăng xuất' }).first().click();
    await page.getByRole('button', { name: 'Đăng xuất' }).last().click();
    await expect(page).toHaveURL('http://localhost:3000/');
    await expect.poll(() => server.sockets.length).toBe(0);

    const connectionsAfterLogout = server.connections;
    await page.waitForTimeout(3_000);
    expect(server.connections).toBe(connectionsAfterLogout);
  });
});
