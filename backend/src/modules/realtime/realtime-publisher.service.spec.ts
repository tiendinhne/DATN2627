import { describe, expect, it, vi } from 'vitest';
import { RealtimePublisher } from './realtime-publisher.service.js';

describe('RealtimePublisher', () => {
  it('emits a chat message through the shared room envelope', () => {
    const emit = vi.fn();
    const publisher = new RealtimePublisher();
    publisher.setNamespace({ to: vi.fn().mockReturnValue({ emit }) } as any);

    publisher.publishChatMessage({
      seq: 4,
      actorId: 'user-id',
      roomId: 'room-id',
      meetingId: null,
      message: { id: 'message-id' },
    });

    expect(emit).toHaveBeenCalledWith(
      'chat:new',
      expect.objectContaining({
        v: 1,
        seq: 4,
        actorId: 'user-id',
        roomId: 'room-id',
        meetingId: null,
        data: { message: { id: 'message-id' } },
      }),
    );
  });

  it('publishes ephemeral typing through volatile room channel, excluding sender', () => {
    const emit = vi.fn();
    const except = vi.fn().mockReturnValue({ emit });
    const to = vi.fn().mockReturnValue({ except });
    const publisher = new RealtimePublisher();
    publisher.setNamespace({ volatile: { to } } as any);

    publisher.publishChatTyping('socket-1', {
      actorId: 'user-id',
      displayName: 'Student',
      roomId: 'room-id',
      isTyping: true,
    });

    expect(to).toHaveBeenCalledWith('room:room-id');
    expect(except).toHaveBeenCalledWith('socket-1');
    expect(emit).toHaveBeenCalledWith(
      'chat:typing',
      expect.objectContaining({
        v: 1,
        seq: null,
        actorId: 'user-id',
        roomId: 'room-id',
        meetingId: null,
        data: { displayName: 'Student', isTyping: true },
      }),
    );
  });

  it('notifies a removed user and removes their sockets from the room across instances', async () => {
    const emit = vi.fn();
    const socketsLeave = vi.fn().mockResolvedValue(undefined);
    const namespace = {
      to: vi.fn().mockReturnValue({ emit }),
      in: vi.fn().mockReturnValue({ socketsLeave }),
    };
    const publisher = new RealtimePublisher();
    publisher.setNamespace(namespace as any);

    await publisher.revokeUser('room-id', 'user-id', 'host-id', 'KICKED');

    expect(namespace.to).toHaveBeenCalledWith('user:user-id');
    expect(emit).toHaveBeenCalledWith(
      'room:access_revoked',
      expect.objectContaining({
        roomId: 'room-id',
        actorId: 'host-id',
        data: { reason: 'KICKED' },
      }),
    );
    expect(namespace.in).toHaveBeenCalledWith('user:user-id');
    // Rời cả kênh chat lẫn kênh trang phòng (presence, room:changed) — không dựa vào client tự ngắt
    expect(socketsLeave).toHaveBeenCalledWith(['room:room-id', 'room-page:room-id']);
  });

  it('báo giải tán tới kênh user: của mọi thành viên, mọi socket rời cả 2 kênh phòng', async () => {
    const emit = vi.fn();
    const socketsLeave = vi.fn().mockResolvedValue(undefined);
    const namespace = {
      to: vi.fn().mockReturnValue({ emit }),
      in: vi.fn().mockReturnValue({ socketsLeave }),
    };
    const publisher = new RealtimePublisher();
    publisher.setNamespace(namespace as any);

    await publisher.revokeRoom('room-id', 'host-id', ['host-id', 'member-id']);

    expect(namespace.to).toHaveBeenCalledWith(['user:host-id', 'user:member-id']);
    expect(emit).toHaveBeenCalledWith(
      'room:access_revoked',
      expect.objectContaining({ roomId: 'room-id', actorId: 'host-id', data: { reason: 'DISSOLVED' } }),
    );
    expect(namespace.in).toHaveBeenCalledWith(['room:room-id', 'room-page:room-id']);
    expect(socketsLeave).toHaveBeenCalledWith(['room:room-id', 'room-page:room-id']);
  });

  it('publishRoomChanged phát room:changed tới kênh user: của từng thành viên, data rỗng', () => {
    const emit = vi.fn();
    const namespace = { to: vi.fn().mockReturnValue({ emit }) };
    const publisher = new RealtimePublisher();
    publisher.setNamespace(namespace as any);

    publisher.publishRoomChanged({ actorId: null, roomId: 'room-id', userIds: ['a', 'b'] });

    expect(namespace.to).toHaveBeenCalledWith(['user:a', 'user:b']);
    expect(emit).toHaveBeenCalledWith(
      'room:changed',
      expect.objectContaining({ v: 1, seq: null, actorId: null, roomId: 'room-id', meetingId: null, data: {} }),
    );
  });

  it('publishRoomChanged không emit khi phòng không còn thành viên', () => {
    const namespace = { to: vi.fn() };
    const publisher = new RealtimePublisher();
    publisher.setNamespace(namespace as any);

    publisher.publishRoomChanged({ actorId: 'u', roomId: 'room-id', userIds: [] });

    expect(namespace.to).not.toHaveBeenCalled();
  });
});

describe('RealtimePublisher whiteboard', () => {
  const input = { actorId: 'user-id', roomId: 'room-id', meetingId: 'meeting-id' };

  it('sendSnapshot gửi riêng socket vừa join, envelope chuẩn', () => {
    const publisher = new RealtimePublisher();
    const socket = { emit: vi.fn() };
    publisher.sendSnapshot(socket as any, { ...input, seq: 7, elements: [{ id: 'a' }], raisedHands: ['u1'] });
    expect(socket.emit).toHaveBeenCalledWith(
      'meeting:snapshot',
      expect.objectContaining({ v: 1, seq: 7, ...input, data: { elements: [{ id: 'a' }], raisedHands: ['u1'] } }),
    );
  });

  it('publishWbOps phát tới kênh meeting, trừ socket người gửi', () => {
    const emit = vi.fn();
    const except = vi.fn().mockReturnValue({ emit });
    const to = vi.fn().mockReturnValue({ except });
    const publisher = new RealtimePublisher();
    publisher.setNamespace({ to } as any);

    publisher.publishWbOps('socket-1', { ...input, seq: 9, elements: [{ id: 'b' }] });

    expect(to).toHaveBeenCalledWith('meeting:meeting-id');
    expect(except).toHaveBeenCalledWith('socket-1');
    expect(emit).toHaveBeenCalledWith(
      'wb:ops',
      expect.objectContaining({ v: 1, seq: 9, ...input, data: { elements: [{ id: 'b' }] } }),
    );
  });

  it('publishWbPointer dùng volatile, seq null, kèm tên hiển thị', () => {
    const emit = vi.fn();
    const except = vi.fn().mockReturnValue({ emit });
    const to = vi.fn().mockReturnValue({ except });
    const publisher = new RealtimePublisher();
    publisher.setNamespace({ volatile: { to } } as any);

    publisher.publishWbPointer('socket-1', { ...input, displayName: 'An', x: 1, y: 2, tool: 'laser', button: 'down' });

    expect(to).toHaveBeenCalledWith('meeting:meeting-id');
    expect(except).toHaveBeenCalledWith('socket-1');
    expect(emit).toHaveBeenCalledWith(
      'wb:pointer',
      expect.objectContaining({
        seq: null,
        data: { userId: 'user-id', displayName: 'An', x: 1, y: 2, tool: 'laser', button: 'down' },
      }),
    );
  });

  it('leaveMeeting ép mọi socket của user rời kênh meeting (mọi instance)', async () => {
    const socketsLeave = vi.fn().mockResolvedValue(undefined);
    const namespace = { in: vi.fn().mockReturnValue({ socketsLeave }) };
    const publisher = new RealtimePublisher();
    publisher.setNamespace(namespace as any);

    await publisher.leaveMeeting('user-id', 'meeting-id');

    expect(namespace.in).toHaveBeenCalledWith('user:user-id');
    expect(socketsLeave).toHaveBeenCalledWith('meeting:meeting-id');
  });

  it('closeMeetingChannel ép mọi socket rời kênh meeting', async () => {
    const socketsLeave = vi.fn().mockResolvedValue(undefined);
    const namespace = { in: vi.fn().mockReturnValue({ socketsLeave }) };
    const publisher = new RealtimePublisher();
    publisher.setNamespace(namespace as any);

    await publisher.closeMeetingChannel('meeting-id');

    expect(namespace.in).toHaveBeenCalledWith('meeting:meeting-id');
    expect(socketsLeave).toHaveBeenCalledWith('meeting:meeting-id');
  });
});

describe('RealtimePublisher AI', () => {
  const input = { actorId: 'user-id', roomId: 'room-id', meetingId: 'meeting-id', requestId: 'req-12345678' };

  it('sendAiResult gửi riêng socket người yêu cầu, seq null', () => {
    const publisher = new RealtimePublisher();
    const socket = { emit: vi.fn() };
    const diagram = { nodes: [], edges: [] };

    publisher.sendAiResult(socket as any, { ...input, diagram });

    expect(socket.emit).toHaveBeenCalledWith(
      'ai:result',
      expect.objectContaining({
        v: 1,
        seq: null,
        actorId: 'user-id',
        roomId: 'room-id',
        meetingId: 'meeting-id',
        data: { requestId: 'req-12345678', diagram },
      }),
    );
  });

  it('sendAiStatus gửi riêng socket, status failed kèm code + message', () => {
    const publisher = new RealtimePublisher();
    const socket = { emit: vi.fn() };

    publisher.sendAiStatus(socket as any, { ...input, code: 'TIMEOUT', message: 'AI phản hồi quá lâu, hãy thử lại.' });

    expect(socket.emit).toHaveBeenCalledWith(
      'ai:status',
      expect.objectContaining({
        v: 1,
        seq: null,
        data: { requestId: 'req-12345678', status: 'failed', code: 'TIMEOUT', message: 'AI phản hồi quá lâu, hãy thử lại.' },
      }),
    );
  });
});

describe('RealtimePublisher notification', () => {
  it('publishNotification gửi notification:new tới kênh user: của từng người nhận', () => {
    const emit = vi.fn();
    const namespace = { to: vi.fn().mockReturnValue({ emit }) };
    const publisher = new RealtimePublisher();
    publisher.setNamespace(namespace as any);
    const notification = { id: 'n1', type: 'KICKED', roomId: 'room-id', text: 't', createdAt: 'x' };

    publisher.publishNotification({ actorId: 'host', roomId: 'room-id', userIds: ['a', 'b'], notification });

    expect(namespace.to).toHaveBeenCalledWith(['user:a', 'user:b']);
    expect(emit).toHaveBeenCalledWith(
      'notification:new',
      expect.objectContaining({ v: 1, seq: null, actorId: 'host', roomId: 'room-id', meetingId: null, data: { notification } }),
    );
  });

  it('publishNotification không emit khi không có người nhận', () => {
    const namespace = { to: vi.fn() };
    const publisher = new RealtimePublisher();
    publisher.setNamespace(namespace as any);

    publisher.publishNotification({ actorId: 'u', roomId: 'r', userIds: [], notification: {} });

    expect(namespace.to).not.toHaveBeenCalled();
  });
});

describe('RealtimePublisher server:draining', () => {
  it('chỉ phát tới socket của instance này (local), không qua Redis adapter sang instance khác', () => {
    const emit = vi.fn();
    const namespace = { local: { emit }, emit: vi.fn(), to: vi.fn() };
    const publisher = new RealtimePublisher();
    publisher.setNamespace(namespace as any);

    publisher.publishServerDraining();

    expect(emit).toHaveBeenCalledWith('server:draining', {});
    expect(namespace.emit).not.toHaveBeenCalled();
    expect(namespace.to).not.toHaveBeenCalled();
  });
});
