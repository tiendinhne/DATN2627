import { Injectable } from '@nestjs/common';
import type { Namespace, Socket } from 'socket.io';

export type RoomAccessRevocationReason = 'KICKED' | 'LEFT' | 'DISSOLVED';

@Injectable()
export class RealtimePublisher {
  private namespace?: Namespace;

  setNamespace(namespace: Namespace) {
    this.namespace = namespace;
  }

  // §7.6: instance sắp tắt → báo mọi socket ĐANG nối vào instance này (local: không đi qua Redis adapter
  // sang instance khác). Payload {} theo §9.
  publishServerDraining() {
    this.requireNamespace().local.emit('server:draining', {});
  }

  publishChatMessage(input: {
    seq: number;
    actorId: string;
    roomId: string;
    meetingId: string | null;
    message: unknown;
  }) {
    this.requireNamespace()
      .to(`room:${input.roomId}`)
      .emit('chat:new', {
        v: 1,
        seq: input.seq,
        ts: new Date().toISOString(),
        actorId: input.actorId,
        roomId: input.roomId,
        meetingId: input.meetingId,
        data: { message: input.message },
      });
  }

  publishChatTyping(
    senderSocketId: string,
    input: {
      actorId: string;
      displayName: string;
      roomId: string;
      isTyping: boolean;
    },
  ) {
    this.requireNamespace()
      .volatile.to(`room:${input.roomId}`)
      .except(senderSocketId)
      .emit('chat:typing', {
        v: 1,
        seq: null,
        ts: new Date().toISOString(),
        actorId: input.actorId,
        roomId: input.roomId,
        meetingId: null,
        data: { displayName: input.displayName, isTyping: input.isTyping },
      });
  }

  // Danh sách tin ghim (toàn bộ, client thay nguyên). Có socket → gửi riêng socket vừa room:subscribe;
  // không có → phát tới cả phòng sau khi HOST ghim / bỏ ghim
  publishChatPins(
    input: { actorId: string; roomId: string; items: unknown[] },
    socket?: Socket,
  ) {
    const envelope = {
      v: 1,
      seq: null,
      ts: new Date().toISOString(),
      actorId: input.actorId,
      roomId: input.roomId,
      meetingId: null,
      data: { items: input.items },
    };
    if (socket) socket.emit('chat:pins_changed', envelope);
    else
      this.requireNamespace()
        .to(`room:${input.roomId}`)
        .emit('chat:pins_changed', envelope);
  }

  sendRoomPresenceSnapshot(
    socket: Socket,
    input: { actorId: string; roomId: string; onlineUserIds: string[] },
  ) {
    socket.emit('room:presence_snapshot', {
      v: 1,
      seq: null,
      ts: new Date().toISOString(),
      actorId: input.actorId,
      roomId: input.roomId,
      meetingId: null,
      data: { onlineUserIds: input.onlineUserIds },
    });
  }

  publishRoomPresenceChanged(
    senderSocketId: string | null,
    input: { actorId: string; roomId: string; userId: string; online: boolean },
  ) {
    const channel = this.requireNamespace().to(`room-page:${input.roomId}`);
    const target = senderSocketId ? channel.except(senderSocketId) : channel;
    target.emit('room:presence_changed', {
      v: 1,
      seq: null,
      ts: new Date().toISOString(),
      actorId: input.actorId,
      roomId: input.roomId,
      meetingId: null,
      data: { userId: input.userId, online: input.online },
    });
  }

  sendError(
    socket: Socket,
    payload: { statusCode: number; error: string; message: string | string[] },
  ) {
    socket.emit('error', payload);
  }

  async revokeUser(
    roomId: string,
    userId: string,
    actorId: string,
    reason: 'KICKED' | 'LEFT',
  ) {
    const namespace = this.requireNamespace();
    const userRoom = `user:${userId}`;
    namespace.to(userRoom).emit('room:access_revoked', {
      v: 1,
      seq: null,
      ts: new Date().toISOString(),
      actorId,
      roomId,
      meetingId: null,
      data: { reason },
    });
    // Rời cả kênh chat lẫn kênh trang phòng (presence, room:changed) — server tự cắt, không chờ client
    await namespace.in(userRoom).socketsLeave([`room:${roomId}`, `room-page:${roomId}`]);
  }

  // Giải tán: báo qua kênh user: của mọi thành viên (trang phòng, /rooms, dashboard đều ở kênh này),
  // rồi ép mọi socket rời kênh chat + kênh trang phòng
  async revokeRoom(roomId: string, actorId: string, userIds: string[]) {
    const namespace = this.requireNamespace();
    const channels = [`room:${roomId}`, `room-page:${roomId}`];
    if (userIds.length > 0) {
      namespace.to(userIds.map((id) => `user:${id}`)).emit('room:access_revoked', {
        v: 1,
        seq: null,
        ts: new Date().toISOString(),
        actorId,
        roomId,
        meetingId: null,
        data: { reason: 'DISSOLVED' satisfies RoomAccessRevocationReason },
      });
    }
    await namespace.in(channels).socketsLeave(channels);
  }

  // Phòng vừa đổi (tên, thành viên, buổi học) → báo mọi thành viên qua kênh user:{id}.
  // Không kèm dữ liệu: client tự gọi lại REST, quyền vẫn do REST kiểm (spec room_events §2.1).
  // actorId null = hệ thống (vd webhook LiveKit tự kết thúc buổi học)
  publishRoomChanged(input: { actorId: string | null; roomId: string; userIds: string[] }) {
    if (input.userIds.length === 0) return;
    this.requireNamespace()
      .to(input.userIds.map((id) => `user:${id}`))
      .emit('room:changed', {
        v: 1,
        seq: null,
        ts: new Date().toISOString(),
        actorId: input.actorId,
        roomId: input.roomId,
        meetingId: null,
        data: {},
      });
  }

  // Thông báo ở chuông: gửi ngay cho người đang online qua kênh user:{id}.
  // Người offline không mất — NotificationsService đã ghi vào Redis trước khi gọi hàm này (spec notification §4)
  publishNotification(input: { actorId: string | null; roomId: string; userIds: string[]; notification: unknown }) {
    if (input.userIds.length === 0) return;
    this.requireNamespace()
      .to(input.userIds.map((id) => `user:${id}`))
      .emit('notification:new', {
        v: 1,
        seq: null,
        ts: new Date().toISOString(),
        actorId: input.actorId,
        roomId: input.roomId,
        meetingId: null,
        data: { notification: input.notification },
      });
  }

  // Whiteboard: snapshot gửi riêng socket vừa meeting:join (spec whiteboard §3.2)
  sendSnapshot(
    socket: Socket,
    input: {
      seq: number | null;
      actorId: string;
      roomId: string;
      meetingId: string;
      elements: unknown[];
      // userId đang giơ tay — người vào sau / F5 vẫn thấy đúng (spec reaction §2)
      raisedHands: string[];
    },
  ) {
    socket.emit('meeting:snapshot', {
      v: 1,
      seq: input.seq,
      ts: new Date().toISOString(),
      actorId: input.actorId,
      roomId: input.roomId,
      meetingId: input.meetingId,
      data: { elements: input.elements, raisedHands: input.raisedHands },
    });
  }

  // Thả cảm xúc: volatile (mạng chậm thì bỏ), tới cả kênh meeting kể cả người gửi, không lưu (spec reaction §2)
  publishReaction(input: { actorId: string; displayName: string; roomId: string; meetingId: string; emoji: string }) {
    this.requireNamespace()
      .volatile.to(`meeting:${input.meetingId}`)
      .emit('meeting:reaction', {
        v: 1,
        seq: null,
        ts: new Date().toISOString(),
        actorId: input.actorId,
        roomId: input.roomId,
        meetingId: input.meetingId,
        data: { userId: input.actorId, displayName: input.displayName, emoji: input.emoji },
      });
  }

  // Giơ / hạ tay: trạng thái nên không volatile, tới cả kênh meeting kể cả người gửi
  publishHand(input: { actorId: string; roomId: string; meetingId: string; raised: boolean }) {
    this.requireNamespace()
      .to(`meeting:${input.meetingId}`)
      .emit('meeting:hand', {
        v: 1,
        seq: null,
        ts: new Date().toISOString(),
        actorId: input.actorId,
        roomId: input.roomId,
        meetingId: input.meetingId,
        data: { userId: input.actorId, raised: input.raised },
      });
  }

  // Whiteboard: element thắng tới mọi người trong meeting trừ người gửi — qua Redis adapter tới mọi instance
  publishWbOps(
    senderSocketId: string,
    input: { seq: number; actorId: string; roomId: string; meetingId: string; elements: unknown[] },
  ) {
    this.requireNamespace()
      .to(`meeting:${input.meetingId}`)
      .except(senderSocketId)
      .emit('wb:ops', {
        v: 1,
        seq: input.seq,
        ts: new Date().toISOString(),
        actorId: input.actorId,
        roomId: input.roomId,
        meetingId: input.meetingId,
        data: { elements: input.elements },
      });
  }

  // Whiteboard: con trỏ / laser — volatile (gói cũ bỏ, không xếp hàng), không seq, không lưu
  publishWbPointer(
    senderSocketId: string,
    input: {
      actorId: string;
      displayName: string;
      roomId: string;
      meetingId: string;
      x: number;
      y: number;
      tool: 'pointer' | 'laser';
      button: 'down' | 'up';
    },
  ) {
    this.requireNamespace()
      .volatile.to(`meeting:${input.meetingId}`)
      .except(senderSocketId)
      .emit('wb:pointer', {
        v: 1,
        seq: null,
        ts: new Date().toISOString(),
        actorId: input.actorId,
        roomId: input.roomId,
        meetingId: input.meetingId,
        data: {
          userId: input.actorId,
          displayName: input.displayName,
          x: input.x,
          y: input.y,
          tool: input.tool,
          button: input.button,
        },
      });
  }

  // Kick / rời phòng: ép socket của user rời kênh whiteboard của meeting đang diễn ra (spec §3.3)
  async leaveMeeting(userId: string, meetingId: string) {
    await this.requireNamespace().in(`user:${userId}`).socketsLeave(`meeting:${meetingId}`);
  }

  // Meeting kết thúc: ép mọi socket rời kênh. Qua redis-adapter lệnh này chỉ publish, socket rời SAU đó —
  // KHÔNG đồng bộ; chặn cứng op muộn là key wb:closed (409 từ Lua), không phải việc rời kênh (spec §3.3, §13.1)
  async closeMeetingChannel(meetingId: string) {
    const channel = `meeting:${meetingId}`;
    await this.requireNamespace().in(channel).socketsLeave(channel);
  }

  // AI: kết quả chỉ gửi riêng socket người yêu cầu — sơ đồ tới người khác qua wb:ops khi client chèn (spec AI §3.2)
  sendAiResult(
    socket: Socket,
    input: { actorId: string; roomId: string; meetingId: string; requestId: string; diagram: unknown },
  ) {
    socket.emit('ai:result', {
      v: 1,
      seq: null,
      ts: new Date().toISOString(),
      actorId: input.actorId,
      roomId: input.roomId,
      meetingId: input.meetingId,
      data: { requestId: input.requestId, diagram: input.diagram },
    });
  }

  // AI thất bại: code là AiRequestStatus (trừ SUCCESS), message là câu hiển thị cho người dùng
  sendAiStatus(
    socket: Socket,
    input: { actorId: string; roomId: string; meetingId: string; requestId: string; code: string; message: string },
  ) {
    socket.emit('ai:status', {
      v: 1,
      seq: null,
      ts: new Date().toISOString(),
      actorId: input.actorId,
      roomId: input.roomId,
      meetingId: input.meetingId,
      data: { requestId: input.requestId, status: 'failed', code: input.code, message: input.message },
    });
  }

  private requireNamespace(): Namespace {
    if (!this.namespace)
      throw new Error('Socket.IO namespace chưa được khởi tạo');
    return this.namespace;
  }
}
