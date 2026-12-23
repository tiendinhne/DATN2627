import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { MeetingGateway } from './meeting.gateway.js';
import { RealtimePublisher } from '../realtime-publisher.service.js';

const userId = '507f1f77bcf86cd799439011';
const roomId = '507f191e810c19729de860ea';
const meetingId = '507f1f77bcf86cd799439099';

function build() {
  const jwt = { verifyAsync: vi.fn().mockResolvedValue({ sub: userId }) };
  const users = {
    findById: vi
      .fn()
      .mockResolvedValue({ _id: userId, displayName: 'Student' }),
  };
  const roomAccess = {
    assertRoomAccess: vi.fn().mockResolvedValue(undefined),
  };
  const redis = {
    smembers: vi.fn().mockResolvedValue([]),
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
    sadd: vi.fn().mockResolvedValue(1),
    srem: vi.fn().mockResolvedValue(1),
    expire: vi.fn().mockResolvedValue(true),
    del: vi.fn().mockResolvedValue(1),
    incr: vi.fn().mockResolvedValue(1),
  };
  const chat = {
    sendMessage: vi.fn().mockResolvedValue({
      created: true,
      message: { id: 'message-id', roomId, content: 'hello' },
    }),
    nextSequence: vi.fn().mockResolvedValue(1),
    listPinned: vi.fn().mockResolvedValue([]),
    setPinned: vi.fn().mockResolvedValue(null),
  };
  const whiteboard = {
    assertCanJoin: vi.fn().mockResolvedValue({ roomId }),
    getSnapshot: vi.fn().mockResolvedValue({ seq: 3, elements: [{ id: 'a' }] }),
    applyOps: vi.fn().mockResolvedValue(null),
    tryPersistInBackground: vi.fn(),
  };
  const ai = { generate: vi.fn() };
  const publisher = new RealtimePublisher();
  const gateway = new MeetingGateway(
    jwt as any,
    users as any,
    roomAccess as any,
    redis as any,
    chat as any,
    publisher,
    whiteboard as any,
    ai as any,
  );
  const emit = vi.fn();
  const except = vi.fn().mockReturnValue({ emit });
  const to = vi.fn().mockReturnValue({ emit, except });
  publisher.setNamespace({ to, volatile: { to } } as any);
  const fetchSockets = vi.fn();
  const nsp = { in: vi.fn().mockReturnValue({ fetchSockets }) };
  // socket.rooms giả: join / leave cập nhật như Socket.IO thật
  const socket = {
    id: 'socket-1',
    rooms: new Set<string>(['socket-1']),
    data: { userId, displayName: 'Student' } as Record<string, any>,
    nsp,
    join: vi.fn(async (channel: string) => {
      socket.rooms.add(channel);
    }),
    leave: vi.fn(async (channel: string) => {
      socket.rooms.delete(channel);
    }),
    emit: vi.fn(),
  };
  fetchSockets.mockResolvedValue([socket]);
  return {
    gateway,
    jwt,
    users,
    roomAccess,
    redis,
    chat,
    whiteboard,
    ai,
    socket,
    fetchSockets,
    emit,
    except,
    to,
  };
}

describe('MeetingGateway chat events', () => {
  it('authenticates the JWT in the Socket.IO handshake before connecting', async () => {
    const { gateway, jwt, users } = build();
    let middleware!: (socket: any, next: (error?: Error) => void) => void;
    gateway.afterInit({
      use: (fn: typeof middleware) => (middleware = fn),
    } as any);
    const socket = { handshake: { auth: { token: 'access-token' } }, data: {} };

    await new Promise<void>((resolve, reject) => {
      middleware(socket, (error) => (error ? reject(error) : resolve()));
    });

    expect(jwt.verifyAsync).toHaveBeenCalledWith('access-token');
    expect(users.findById).toHaveBeenCalledWith(userId);
    expect(socket.data).toEqual({ userId, displayName: 'Student' });
  });

  it('only subscribes a socket after room access has been checked', async () => {
    const { gateway, roomAccess, socket } = build();

    await gateway.handleRoomSubscribe(socket as any, { roomId });

    expect(roomAccess.assertRoomAccess).toHaveBeenCalledWith(userId, roomId);
    expect(socket.join).toHaveBeenCalledWith(`room:${roomId}`);
  });

  it('gửi danh sách tin ghim riêng cho socket vừa subscribe', async () => {
    const { gateway, chat, socket } = build();
    chat.listPinned.mockResolvedValue([{ id: 'm1' }]);

    await gateway.handleRoomSubscribe(socket as any, { roomId });

    expect(chat.listPinned).toHaveBeenCalledWith(roomId);
    expect(socket.emit).toHaveBeenCalledWith(
      'chat:pins_changed',
      expect.objectContaining({
        seq: null,
        roomId,
        meetingId: null,
        data: { items: [{ id: 'm1' }] },
      }),
    );
  });

  it('không gửi tin ghim khi không có quyền vào phòng', async () => {
    const { gateway, roomAccess, chat, socket } = build();
    roomAccess.assertRoomAccess.mockRejectedValue(new ForbiddenException());

    await gateway.handleRoomSubscribe(socket as any, { roomId });

    expect(chat.listPinned).not.toHaveBeenCalled();
    expect(socket.emit).not.toHaveBeenCalledWith('chat:pins_changed', expect.anything());
  });

  it('chat:pin: phát toàn bộ danh sách ghim mới tới cả phòng', async () => {
    const { gateway, chat, socket, to, emit } = build();
    const messageId = '507f1f77bcf86cd799439055';
    chat.setPinned.mockResolvedValue([{ id: messageId }]);

    await gateway.handleChatPin(socket as any, { roomId, messageId, pinned: true });

    expect(chat.setPinned).toHaveBeenCalledWith(userId, { roomId, messageId, pinned: true });
    expect(to).toHaveBeenCalledWith(`room:${roomId}`);
    expect(emit).toHaveBeenCalledWith(
      'chat:pins_changed',
      expect.objectContaining({
        seq: null,
        actorId: userId,
        roomId,
        meetingId: null,
        data: { items: [{ id: messageId }] },
      }),
    );
  });

  it('chat:pin: không đổi gì (null) thì không phát', async () => {
    const { gateway, socket, emit } = build();

    await gateway.handleChatPin(socket as any, {
      roomId,
      messageId: '507f1f77bcf86cd799439055',
      pinned: true,
    });

    expect(emit).not.toHaveBeenCalled();
  });

  it('chat:pin: payload sai hoặc không có quyền thì báo lỗi, không phát', async () => {
    const { gateway, chat, socket, emit } = build();

    await gateway.handleChatPin(socket as any, { roomId, messageId: 'x', pinned: 'yes' });
    expect(chat.setPinned).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 400 }));

    chat.setPinned.mockRejectedValue(new ForbiddenException());
    await gateway.handleChatPin(socket as any, {
      roomId,
      messageId: '507f1f77bcf86cd799439055',
      pinned: true,
    });
    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 403 }));
    expect(emit).not.toHaveBeenCalled();
  });

  it('subscribes room-page presence, sends a snapshot, and broadcasts the first online transition', async () => {
    const { gateway, roomAccess, redis, socket, emit, except, to } = build();

    await gateway.handleRoomPresenceSubscribe(socket as any, { roomId });

    expect(roomAccess.assertRoomAccess).toHaveBeenCalledWith(userId, roomId);
    expect(socket.join).toHaveBeenCalledWith(`room-page:${roomId}`);
    expect(redis.sadd).toHaveBeenCalledWith(`room-presence:${roomId}`, userId);
    expect(redis.expire).toHaveBeenCalledWith(`room-presence:${roomId}`, 60);
    expect(socket.emit).toHaveBeenCalledWith(
      'room:presence_snapshot',
      expect.objectContaining({
        v: 1,
        seq: null,
        actorId: userId,
        roomId,
        meetingId: null,
        data: { onlineUserIds: [userId] },
      }),
    );
    expect(to).toHaveBeenCalledWith(`room-page:${roomId}`);
    expect(except).toHaveBeenCalledWith(socket.id);
    expect(emit).toHaveBeenCalledWith(
      'room:presence_changed',
      expect.objectContaining({
        v: 1,
        seq: null,
        actorId: userId,
        roomId,
        meetingId: null,
        data: { userId, online: true },
      }),
    );
  });

  it('does not rebroadcast online when another socket adds the user concurrently', async () => {
    const { gateway, redis, socket, emit } = build();
    redis.sadd.mockResolvedValue(0);

    await gateway.handleRoomPresenceSubscribe(socket as any, { roomId });

    expect(socket.emit).toHaveBeenCalledWith(
      'room:presence_snapshot',
      expect.objectContaining({ data: { onlineUserIds: [userId] } }),
    );
    expect(emit).not.toHaveBeenCalledWith(
      'room:presence_changed',
      expect.anything(),
    );
  });

  it('does not mark a user offline while another room-page socket remains', async () => {
    const { gateway, redis, socket, fetchSockets, emit } = build();
    socket.data.presenceRoomIds = [roomId];
    redis.smembers.mockResolvedValue([userId]);
    fetchSockets.mockResolvedValue([{ data: { userId } }]);

    await gateway.handleRoomPresenceUnsubscribe(socket as any, { roomId });

    expect(socket.leave).toHaveBeenCalledWith(`room-page:${roomId}`);
    expect(redis.srem).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalledWith('room:presence_changed', expect.anything());
  });

  it('refreshes room-page presence on an authorized heartbeat', async () => {
    const { gateway, roomAccess, redis, socket, emit } = build();
    socket.rooms.add(`room-page:${roomId}`);
    socket.data.presenceRoomIds = [roomId];
    redis.smembers.mockResolvedValue([userId]);
    redis.get.mockResolvedValue('1');

    await gateway.handleRoomPresenceHeartbeat(socket as any, { roomId });

    expect(roomAccess.assertRoomAccess).toHaveBeenCalledWith(userId, roomId);
    expect(redis.set).toHaveBeenCalledWith(
      `room-presence:${roomId}:user:${userId}`,
      '1',
      60,
    );
    expect(redis.expire).toHaveBeenCalledWith(`room-presence:${roomId}`, 60);
    expect(emit).not.toHaveBeenCalledWith(
      'room:presence_changed',
      expect.anything(),
    );
  });

  it('removes a disconnected user after their last room-page socket leaves', async () => {
    const { gateway, redis, socket, fetchSockets, emit } = build();
    socket.data.presenceRoomIds = [roomId];
    redis.smembers.mockResolvedValue([userId]);
    fetchSockets.mockResolvedValue([]);

    await gateway.handleDisconnect(socket as any);

    expect(redis.srem).toHaveBeenCalledWith(`room-presence:${roomId}`, userId);
    expect(redis.del).toHaveBeenCalledWith(
      `room-presence:${roomId}:user:${userId}`,
    );
    expect(emit).toHaveBeenCalledWith(
      'room:presence_changed',
      expect.objectContaining({ data: { userId, online: false } }),
    );
  });

  it('Redis lỗi khi dọn presence (vd đã quit lúc tắt) → không ném ra ngoài, phòng sau vẫn được dọn', async () => {
    // Nest gọi handleDisconnect không await / catch → lỗi lọt ra là unhandled rejection, Node 20 tắt process exit 1
    const { gateway, redis, socket, fetchSockets } = build();
    const otherRoomId = '507f1f77bcf86cd799439099';
    socket.data.presenceRoomIds = [roomId, otherRoomId];
    fetchSockets.mockResolvedValue([]);
    redis.srem.mockRejectedValueOnce(new Error('The client is closed'));

    await expect(gateway.handleDisconnect(socket as any)).resolves.toBeUndefined();

    expect(redis.srem).toHaveBeenCalledWith(`room-presence:${otherRoomId}`, userId);
  });

  it('emits persisted messages to the room with the standard envelope', async () => {
    const { gateway, chat, emit, socket } = build();

    await gateway.handleChatSend(socket as any, {
      roomId,
      clientMsgId: '4bf92f30-7f38-4d71-9e7c-8f3b18d4f1b3',
      content: 'hello',
    });

    expect(chat.sendMessage).toHaveBeenCalledWith(
      userId,
      'Student',
      expect.objectContaining({ roomId, content: 'hello' }),
    );
    expect(emit).toHaveBeenCalledWith(
      'chat:new',
      expect.objectContaining({
        v: 1,
        seq: 1,
        actorId: userId,
        roomId,
        data: { message: expect.objectContaining({ id: 'message-id' }) },
      }),
    );
  });

  it('chat:send gửi liền nhau trên 1 kết nối → lưu + phát đúng thứ tự gửi (tin trước lưu chậm vẫn đứng trước)', async () => {
    const { gateway, chat, emit, socket } = build();
    const saved: string[] = [];
    // Tin m1 lưu chậm 20 ms, m2 lưu ngay — không xếp hàng thì m2 sẽ được lưu / phát trước
    chat.sendMessage.mockImplementation(async (_userId: string, _name: string, dto: { content: string }) => {
      if (dto.content === 'm1') await new Promise((resolve) => setTimeout(resolve, 20));
      saved.push(dto.content);
      return { created: true, message: { id: dto.content, roomId, content: dto.content } };
    });
    const send = (content: string) =>
      gateway.handleChatSend(socket as any, { roomId, clientMsgId: crypto.randomUUID(), content });

    await Promise.all([send('m1'), send('m2')]);

    expect(saved).toEqual(['m1', 'm2']);
    const published = emit.mock.calls.filter(([event]) => event === 'chat:new').map(([, envelope]) => envelope.data.message.id);
    expect(published).toEqual(['m1', 'm2']);
  });

  it('chat:send tin trước lỗi → tin sau vẫn được xử lý', async () => {
    const { gateway, chat, socket } = build();
    chat.sendMessage.mockRejectedValueOnce(new ForbiddenException());

    await Promise.all([
      gateway.handleChatSend(socket as any, { roomId, clientMsgId: crypto.randomUUID(), content: 'm1' }),
      gateway.handleChatSend(socket as any, { roomId, clientMsgId: crypto.randomUUID(), content: 'm2' }),
    ]);

    expect(chat.sendMessage).toHaveBeenCalledTimes(2);
    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 403 }));
  });

  it('does not send invalid payloads to the chat service', async () => {
    const { gateway, chat, socket } = build();

    await gateway.handleChatSend(socket as any, {
      roomId,
      content: 'missing client message id',
    });

    expect(chat.sendMessage).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith(
      'error',
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('publishes typing only for an authorized room subscription', async () => {
    const { gateway, roomAccess, socket, to, except, emit } = build();
    socket.rooms.add(`room:${roomId}`);

    await gateway.handleChatTyping(socket as any, { roomId, isTyping: true });

    expect(roomAccess.assertRoomAccess).toHaveBeenCalledWith(userId, roomId);
    expect(to).toHaveBeenCalledWith(`room:${roomId}`);
    expect(except).toHaveBeenCalledWith(socket.id);
    expect(emit).toHaveBeenCalledWith(
      'chat:typing',
      expect.objectContaining({
        seq: null,
        actorId: userId,
        roomId,
        meetingId: null,
        data: { displayName: 'Student', isTyping: true },
      }),
    );
  });

  it('rejects typing from a socket that did not subscribe to the room', async () => {
    const { gateway, roomAccess, socket, emit } = build();

    await gateway.handleChatTyping(socket as any, { roomId, isTyping: true });

    expect(roomAccess.assertRoomAccess).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalledWith('chat:typing', expect.anything());
    expect(socket.emit).toHaveBeenCalledWith(
      'error',
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('does not publish typing when room permission is denied', async () => {
    const { gateway, roomAccess, socket, emit } = build();
    socket.rooms.add(`room:${roomId}`);
    roomAccess.assertRoomAccess.mockRejectedValue(new ForbiddenException());

    await gateway.handleChatTyping(socket as any, { roomId, isTyping: true });

    expect(emit).not.toHaveBeenCalledWith('chat:typing', expect.anything());
    expect(socket.emit).toHaveBeenCalledWith(
      'error',
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('rejects invalid typing payloads', async () => {
    const { gateway, socket, emit } = build();
    socket.rooms.add(`room:${roomId}`);

    await gateway.handleChatTyping(socket as any, {
      roomId,
      isTyping: 'yes',
    });

    expect(emit).not.toHaveBeenCalledWith('chat:typing', expect.anything());
    expect(socket.emit).toHaveBeenCalledWith(
      'error',
      expect.objectContaining({ statusCode: 400 }),
    );
  });
});

// Element hợp lệ tối thiểu
const element = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  type: 'rectangle',
  version: 1,
  versionNonce: 7,
  isDeleted: false,
  ...overrides,
});

// Socket đã meeting:join thành công
async function joined() {
  const ctx = build();
  await ctx.gateway.handleMeetingJoin(ctx.socket as any, { meetingId });
  ctx.socket.emit.mockClear();
  return ctx;
}

describe('MeetingGateway whiteboard events', () => {
  it('meeting:join kiểm quyền, vào kênh TRƯỚC rồi mới đọc snapshot, gửi snapshot riêng socket', async () => {
    const { gateway, whiteboard, socket } = build();

    await gateway.handleMeetingJoin(socket as any, { meetingId });

    expect(whiteboard.assertCanJoin).toHaveBeenCalledWith(userId, meetingId);
    expect(socket.join).toHaveBeenCalledWith(`meeting:${meetingId}`);
    expect(socket.join.mock.invocationCallOrder[0]).toBeLessThan(
      whiteboard.getSnapshot.mock.invocationCallOrder[0],
    );
    expect(socket.emit).toHaveBeenCalledWith(
      'meeting:snapshot',
      expect.objectContaining({ v: 1, seq: 3, roomId, meetingId, data: { elements: [{ id: 'a' }], raisedHands: [] } }),
    );
  });

  it('meeting:join: getSnapshot lỗi → rời kênh rồi ném lại (không ở trong kênh mà thiếu snapshot)', async () => {
    const { gateway, whiteboard, socket } = build();
    whiteboard.getSnapshot.mockRejectedValue(new Error('redis down'));

    await expect(gateway.handleMeetingJoin(socket as any, { meetingId })).rejects.toThrow('redis down');

    expect(socket.leave).toHaveBeenCalledWith(`meeting:${meetingId}`);
  });

  it('meeting:join không có quyền → error 403, không vào kênh', async () => {
    const { gateway, whiteboard, socket } = build();
    whiteboard.assertCanJoin.mockRejectedValue(new ForbiddenException('Không phải thành viên'));

    await gateway.handleMeetingJoin(socket as any, { meetingId });

    expect(socket.join).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 403 }));
  });

  it('meeting:join meetingId sai định dạng → 400, không kiểm quyền', async () => {
    const { gateway, whiteboard, socket } = build();

    await gateway.handleMeetingJoin(socket as any, { meetingId: 'abc' });

    expect(whiteboard.assertCanJoin).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 400 }));
  });

  it('wb:ops khi chưa join → 403, không chạy Lua', async () => {
    const { gateway, whiteboard, socket } = build();

    await gateway.handleWhiteboardOps(socket as any, { meetingId, elements: [element('a')] });

    expect(whiteboard.applyOps).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 403 }));
  });

  it('wb:ops có 1 element sai → 400, không chạy Lua', async () => {
    const { gateway, whiteboard, socket } = await joined();

    await gateway.handleWhiteboardOps(socket as any, {
      meetingId,
      elements: [element('a'), element('b', { type: 'embeddable' })],
    });

    expect(whiteboard.applyOps).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 400 }));
  });

  it('wb:ops chỉ phát element thắng tới kênh meeting, trừ người gửi, rồi thử lưu nền', async () => {
    const { gateway, whiteboard, socket, to, except, emit } = await joined();
    const a = element('a');
    const b = element('b');
    whiteboard.applyOps.mockResolvedValue({ seq: 9, winners: [b] });

    await gateway.handleWhiteboardOps(socket as any, { meetingId, elements: [a, b] });

    expect(whiteboard.applyOps).toHaveBeenCalledWith(meetingId, [a, b]);
    expect(to).toHaveBeenCalledWith(`meeting:${meetingId}`);
    expect(except).toHaveBeenCalledWith('socket-1');
    expect(emit).toHaveBeenCalledWith(
      'wb:ops',
      expect.objectContaining({ seq: 9, actorId: userId, roomId, meetingId, data: { elements: [b] } }),
    );
    expect(whiteboard.tryPersistInBackground).toHaveBeenCalledWith(meetingId);
  });

  it('wb:ops không element nào thắng → không phát, không lưu', async () => {
    const { gateway, whiteboard, socket, emit } = await joined();
    whiteboard.applyOps.mockResolvedValue(null);

    await gateway.handleWhiteboardOps(socket as any, { meetingId, elements: [element('a')] });

    expect(emit).not.toHaveBeenCalledWith('wb:ops', expect.anything());
    expect(whiteboard.tryPersistInBackground).not.toHaveBeenCalled();
  });

  it('bị ép rời kênh (kick / meeting kết thúc) → wb:ops sau đó bị 403', async () => {
    const { gateway, whiteboard, socket } = await joined();
    socket.rooms.delete(`meeting:${meetingId}`);

    await gateway.handleWhiteboardOps(socket as any, { meetingId, elements: [element('a')] });

    expect(whiteboard.applyOps).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 403 }));
  });

  it('wb:pointer phát volatile kèm tên hiển thị, công cụ + nút chuột (laser), seq null', async () => {
    const { gateway, socket, except, emit } = await joined();

    await gateway.handleWhiteboardPointer(socket as any, { meetingId, x: 10, y: -5.5, tool: 'laser', button: 'down' });

    expect(except).toHaveBeenCalledWith('socket-1');
    expect(emit).toHaveBeenCalledWith(
      'wb:pointer',
      expect.objectContaining({
        seq: null,
        data: { userId, displayName: 'Student', x: 10, y: -5.5, tool: 'laser', button: 'down' },
      }),
    );
  });

  it.each<[string, Record<string, unknown>]>([
    ['toạ độ ngoài ±1e7', { x: 1e9 }],
    ['tool lạ', { tool: 'pen' }],
    ['button lạ', { button: 'left' }],
    ['thiếu tool', { tool: undefined }],
  ])('wb:pointer %s → 400', async (_name, patch) => {
    const { gateway, socket } = await joined();

    await gateway.handleWhiteboardPointer(socket as any, { meetingId, x: 0, y: 0, tool: 'pointer', button: 'up', ...patch });

    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 400 }));
  });

  it('meeting:leave rời kênh', async () => {
    const { gateway, socket } = await joined();

    await gateway.handleMeetingLeave(socket as any, { meetingId });

    expect(socket.leave).toHaveBeenCalledWith(`meeting:${meetingId}`);
    expect(socket.rooms.has(`meeting:${meetingId}`)).toBe(false);
  });
});

describe('MeetingGateway ai:generate', () => {
  const requestId = '4bf92f30-7f38-4d71-9e7c-8f3b18d4f1b3';
  const payload = { meetingId, requestId, prompt: 'Quy trình đăng nhập', kind: 'FLOWCHART' };
  const diagram = { nodes: [], edges: [] };

  it('chưa vào meeting → 403, không gọi AI', async () => {
    const { gateway, ai, socket } = build();

    await gateway.handleAiGenerate(socket as any, payload);

    expect(ai.generate).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 403 }));
  });

  it.each<[string, Record<string, unknown>]>([
    ['kind lạ', { ...payload, kind: 'TABLE' }],
    ['prompt dưới 3 ký tự sau khi cắt khoảng trắng', { ...payload, prompt: '  ab  ' }],
    ['prompt quá 1000 ký tự', { ...payload, prompt: 'a'.repeat(1001) }],
    ['requestId có ký tự lạ', { ...payload, requestId: 'abc def ghi' }],
    ['thừa field', { ...payload, model: 'gemini-pro' }],
  ])('payload sai (%s) → 400, không gọi AI', async (_name, data) => {
    const { gateway, ai, socket } = await joined();

    await gateway.handleAiGenerate(socket as any, data);

    expect(ai.generate).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 400 }));
  });

  it('thành công → gọi AI với prompt đã cắt khoảng trắng; ai:result chỉ tới socket gửi, seq null', async () => {
    const { gateway, ai, socket, to } = await joined();
    ai.generate.mockResolvedValue({ ok: true, diagram });

    await gateway.handleAiGenerate(socket as any, { ...payload, prompt: '  Quy trình đăng nhập  ' });

    expect(ai.generate).toHaveBeenCalledWith({
      userId,
      roomId,
      meetingId,
      requestId,
      prompt: 'Quy trình đăng nhập',
      kind: 'FLOWCHART',
    });
    expect(socket.emit).toHaveBeenCalledWith(
      'ai:result',
      expect.objectContaining({ v: 1, seq: null, actorId: userId, roomId, meetingId, data: { requestId, diagram } }),
    );
    expect(to).not.toHaveBeenCalled();
  });

  it('thất bại → ai:status failed kèm code + message, chỉ tới socket gửi', async () => {
    const { gateway, ai, socket, to } = await joined();
    ai.generate.mockResolvedValue({ ok: false, code: 'TIMEOUT', message: 'AI phản hồi quá lâu, hãy thử lại.' });

    await gateway.handleAiGenerate(socket as any, payload);

    expect(socket.emit).toHaveBeenCalledWith(
      'ai:status',
      expect.objectContaining({
        seq: null,
        data: { requestId, status: 'failed', code: 'TIMEOUT', message: 'AI phản hồi quá lâu, hãy thử lại.' },
      }),
    );
    expect(to).not.toHaveBeenCalled();
  });
});

describe('MeetingGateway giơ tay + thả cảm xúc (spec reaction)', () => {
  it('meeting:join gửi kèm danh sách đang giơ tay trong snapshot', async () => {
    const { gateway, redis, socket } = build();
    redis.smembers.mockResolvedValue(['u2', 'u3']);

    await gateway.handleMeetingJoin(socket as any, { meetingId });

    expect(redis.smembers).toHaveBeenCalledWith(`hand:${meetingId}`);
    expect(socket.emit).toHaveBeenCalledWith(
      'meeting:snapshot',
      expect.objectContaining({ data: { elements: [{ id: 'a' }], raisedHands: ['u2', 'u3'] } }),
    );
  });

  it('meeting:reaction khi chưa join → 403, không phát', async () => {
    const { gateway, socket, emit } = build();

    await gateway.handleMeetingReaction(socket as any, { meetingId, emoji: '👍' });

    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 403 }));
    expect(emit).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, unknown>]>([
    ['emoji ngoài danh sách', { emoji: '💩' }],
    ['emoji là chuỗi dài', { emoji: '👍'.repeat(50) }],
    ['thiếu emoji', { emoji: undefined }],
    ['field lạ', { html: '<b>x</b>' }],
  ])('meeting:reaction %s → 400', async (_name, patch) => {
    const { gateway, socket, emit } = await joined();

    await gateway.handleMeetingReaction(socket as any, { meetingId, emoji: '👍', ...patch });

    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 400 }));
    expect(emit).not.toHaveBeenCalled();
  });

  it('meeting:reaction phát volatile tới cả kênh meeting (kể cả người gửi), kèm tên, seq null, không lưu', async () => {
    const { gateway, socket, redis, to, except, emit } = await joined();

    await gateway.handleMeetingReaction(socket as any, { meetingId, emoji: '❤️' });

    expect(redis.incr).toHaveBeenCalledWith(`ratelimit:reaction:${userId}`);
    expect(redis.expire).toHaveBeenCalledWith(`ratelimit:reaction:${userId}`, 10);
    expect(to).toHaveBeenCalledWith(`meeting:${meetingId}`);
    expect(except).not.toHaveBeenCalled();
    expect(redis.sadd).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(
      'meeting:reaction',
      expect.objectContaining({
        v: 1,
        seq: null,
        actorId: userId,
        roomId,
        meetingId,
        data: { userId, displayName: 'Student', emoji: '❤️' },
      }),
    );
  });

  it('meeting:reaction quá 5 lần / 10 s → 429, không phát', async () => {
    const { gateway, socket, redis, emit } = await joined();
    redis.incr.mockResolvedValue(6);

    await gateway.handleMeetingReaction(socket as any, { meetingId, emoji: '👍' });

    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 429 }));
    expect(emit).not.toHaveBeenCalled();
  });

  it('meeting:hand raised=true → SADD + EXPIRE 24h rồi mới phát tới cả kênh', async () => {
    const { gateway, socket, redis, emit } = await joined();

    await gateway.handleMeetingHand(socket as any, { meetingId, raised: true });

    expect(redis.incr).toHaveBeenCalledWith(`ratelimit:hand:${userId}`);
    expect(redis.sadd).toHaveBeenCalledWith(`hand:${meetingId}`, userId);
    expect(redis.expire).toHaveBeenCalledWith(`hand:${meetingId}`, 86400);
    expect(redis.sadd.mock.invocationCallOrder[0]).toBeLessThan(emit.mock.invocationCallOrder[0]);
    expect(emit).toHaveBeenCalledWith(
      'meeting:hand',
      expect.objectContaining({ seq: null, actorId: userId, meetingId, data: { userId, raised: true } }),
    );
  });

  it('meeting:hand raised=false → SREM rồi phát', async () => {
    const { gateway, socket, redis, emit } = await joined();

    await gateway.handleMeetingHand(socket as any, { meetingId, raised: false });

    expect(redis.srem).toHaveBeenCalledWith(`hand:${meetingId}`, userId);
    expect(emit).toHaveBeenCalledWith('meeting:hand', expect.objectContaining({ data: { userId, raised: false } }));
  });

  it.each<[string, Record<string, unknown>]>([
    ['raised là chuỗi', { raised: 'true' }],
    ['thiếu raised', { raised: undefined }],
    ['meetingId sai', { meetingId: 'abc' }],
  ])('meeting:hand %s → 400, không ghi Redis', async (_name, patch) => {
    const { gateway, socket, redis } = await joined();

    await gateway.handleMeetingHand(socket as any, { meetingId, raised: true, ...patch });

    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 400 }));
    expect(redis.sadd).not.toHaveBeenCalled();
  });

  it('meeting:hand khi chưa join → 403, không ghi Redis', async () => {
    const { gateway, socket, redis } = build();

    await gateway.handleMeetingHand(socket as any, { meetingId, raised: true });

    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 403 }));
    expect(redis.sadd).not.toHaveBeenCalled();
  });

  it('meeting:hand quá 5 lần / 10 s → 429, không ghi Redis', async () => {
    const { gateway, socket, redis } = await joined();
    redis.incr.mockResolvedValue(6);

    await gateway.handleMeetingHand(socket as any, { meetingId, raised: true });

    expect(socket.emit).toHaveBeenCalledWith('error', expect.objectContaining({ statusCode: 429 }));
    expect(redis.sadd).not.toHaveBeenCalled();
  });

  it('meeting:leave đang giơ tay → hạ tay + báo mọi người', async () => {
    const { gateway, socket, redis, emit } = await joined();

    await gateway.handleMeetingLeave(socket as any, { meetingId });

    expect(redis.srem).toHaveBeenCalledWith(`hand:${meetingId}`, userId);
    expect(emit).toHaveBeenCalledWith('meeting:hand', expect.objectContaining({ data: { userId, raised: false } }));
  });

  it('meeting:leave không giơ tay → không phát', async () => {
    const { gateway, socket, redis, emit } = await joined();
    redis.srem.mockResolvedValue(0);

    await gateway.handleMeetingLeave(socket as any, { meetingId });

    expect(emit).not.toHaveBeenCalledWith('meeting:hand', expect.anything());
  });
});
