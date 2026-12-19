import type { Page, Route } from '@playwright/test';

const corsHeaders = {
  'access-control-allow-origin': 'http://localhost:3000',
  'access-control-allow-credentials': 'true',
  'content-type': 'application/json',
};

const room = {
  id: 'room-1',
  name: 'Phòng kiểm thử',
  description: 'Phòng dùng để kiểm tra responsive.',
  joinCode: 'ROOM0001',
  ownerId: 'user-1',
  status: 'ACTIVE',
  memberCount: 1,
  createdAt: '2026-12-19T00:00:00.000Z',
  myRole: 'HOST' as const,
};

const joinedRoom = {
  ...room,
  id: 'room-2',
  name: 'Phòng đã tham gia',
  joinCode: 'JOIN0002',
};

async function fulfillJson(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    headers: corsHeaders,
    body: JSON.stringify(body),
  });
}

export async function mockAuthenticatedRoomApi(
  page: Page,
  role: 'HOST' | 'MEMBER' = 'HOST',
) {
  let roomDetail = { ...room, myRole: role };

  await page.route('http://localhost:3001/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();

    if (url.pathname === '/auth/refresh' && method === 'POST') {
      await fulfillJson(route, {
        accessToken: 'test-access-token',
        user: {
          id: 'user-1',
          email: 'host@example.com',
          username: 'host',
          displayName: 'Chủ phòng',
        },
      });
      return;
    }

    if (url.pathname === '/rooms' && method === 'GET') {
      await fulfillJson(route, {
        items: [],
        page: 1,
        limit: 20,
        hasMore: false,
      });
      return;
    }

    if (url.pathname === '/rooms' && method === 'POST') {
      const data = request.postDataJSON() as {
        name: string;
        description?: string;
      };
      roomDetail = {
        ...room,
        name: data.name,
        description: data.description || '',
      };
      await fulfillJson(route, roomDetail);
      return;
    }

    if (url.pathname === '/rooms/join' && method === 'POST') {
      await fulfillJson(route, { status: 'JOINED', room: joinedRoom });
      return;
    }

    if (url.pathname === '/rooms/room-1' && method === 'GET') {
      await fulfillJson(route, roomDetail);
      return;
    }

    if (url.pathname === '/rooms/room-2' && method === 'GET') {
      await fulfillJson(route, joinedRoom);
      return;
    }

    if (
      url.pathname === '/rooms/room-1/members/search' &&
      method === 'GET'
    ) {
      await fulfillJson(route, [
        {
          id: 'user-2',
          email: 'member@example.com',
          username: 'member',
          displayName: 'Thành viên Test',
          avatarUrl: null,
        },
      ]);
      return;
    }

    if (
      url.pathname === '/rooms/room-1/invitations' &&
      method === 'POST'
    ) {
      await fulfillJson(route, { status: 'JOINED' });
      return;
    }

    if (url.pathname === '/rooms/room-1/dissolve' && method === 'POST') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }

    if (
      url.pathname === '/rooms/room-1/members/me' &&
      method === 'DELETE'
    ) {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }

    if (
      url.pathname === '/rooms/room-1/members' &&
      method === 'GET'
    ) {
      await fulfillJson(route, [
        {
          userId: 'user-1',
          email: 'host@example.com',
          displayName: 'Chủ phòng',
          avatarUrl: null,
          role,
          joinedAt: '2026-12-19T00:00:00.000Z',
        },
      ]);
      return;
    }

    if (
      url.pathname === '/rooms/room-1/meetings' &&
      method === 'GET'
    ) {
      await fulfillJson(route, {
        items: [],
        page: 1,
        limit: 20,
        hasMore: false,
      });
      return;
    }

    if (
      url.pathname === '/rooms/room-1/requests' &&
      method === 'GET'
    ) {
      await fulfillJson(route, { items: [] });
      return;
    }

    if (
      url.pathname === '/rooms/room-1/messages' &&
      method === 'GET'
    ) {
      await fulfillJson(route, { items: [], nextCursor: null });
      return;
    }

    if (url.pathname === '/rooms/room-2/members' && method === 'GET') {
      await fulfillJson(route, [
        {
          userId: 'user-1',
          email: 'host@example.com',
          displayName: 'Chủ phòng',
          avatarUrl: null,
          role: 'HOST',
          joinedAt: '2026-12-19T00:00:00.000Z',
        },
      ]);
      return;
    }

    if (url.pathname === '/rooms/room-2/meetings' && method === 'GET') {
      await fulfillJson(route, {
        items: [],
        page: 1,
        limit: 20,
        hasMore: false,
      });
      return;
    }

    if (url.pathname === '/rooms/room-2/requests' && method === 'GET') {
      await fulfillJson(route, { items: [] });
      return;
    }

    if (url.pathname === '/rooms/room-2/messages' && method === 'GET') {
      await fulfillJson(route, { items: [], nextCursor: null });
      return;
    }

    if (url.pathname === '/rooms/invitations' && method === 'GET') {
      await fulfillJson(route, { items: [] });
      return;
    }

    if (url.pathname === '/notifications' && method === 'GET') {
      await fulfillJson(route, { items: [], unreadCount: 0 });
      return;
    }

    if (url.pathname === '/meetings/me/stats' && method === 'GET') {
      await fulfillJson(route, {
        meetingCount: 0,
        totalDurationSeconds: 0,
      });
      return;
    }

    await fulfillJson(
      route,
      { message: `Unmocked API: ${method} ${url.pathname}` },
      404,
    );
  });
}
