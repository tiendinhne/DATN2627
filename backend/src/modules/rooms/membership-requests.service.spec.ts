import { describe, it, expect, vi, afterEach } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { MembershipRequestsService, MAX_ROOM_MEMBERS } from './membership-requests.service.js';
import { REQUEST_TTL_SECONDS } from './schemas/room-request.schema.js';
import { NotificationType, RoomRequestType, RoomRole, RoomStatus } from '../../shared/enums.js';

// Query Mongoose giả: lean/sort/populate/select/limit nối chuỗi, exec() trả result
function query(result: unknown) {
  const chain: any = {
    lean: vi.fn(() => chain),
    sort: vi.fn(() => chain),
    populate: vi.fn(() => chain),
    select: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    exec: vi.fn().mockResolvedValue(result),
  };
  return chain;
}
const q = (result: unknown) => vi.fn((..._args: any[]) => query(result));
const duplicateKeyError = () => Object.assign(new Error('E11000 duplicate key'), { code: 11000 });

const hostId = new Types.ObjectId().toString();
const roomId = new Types.ObjectId().toString();
const targetId = new Types.ObjectId().toString();
const otherId = new Types.ObjectId().toString();

function build() {
  const requestModel = {
    create: vi.fn().mockResolvedValue({}),
    findOne: q(null),
    findOneAndDelete: q(null),
    find: q([]),
    updateOne: q({ modifiedCount: 0 }),
    deleteOne: q({ deletedCount: 1 }),
    countDocuments: q(0),
  };
  const roomModel = { updateOne: q({ modifiedCount: 1 }), findById: q(null) };
  const memberModel = { create: vi.fn().mockResolvedValue([{}]), findOne: q(null) };
  const userModel = { findOne: q(null) };
  // Transaction giả: chạy callback ngay với session giả
  const session = { id: 'session' };
  const connection = { transaction: vi.fn(async (fn: (s: unknown) => unknown) => fn(session)) };
  const access = { assertRoomPermission: vi.fn().mockResolvedValue({ role: RoomRole.HOST }) };
  const notifier = {
    roomChanged: vi.fn().mockResolvedValue(undefined),
    roomChangedTo: vi.fn(),
    send: vi.fn().mockResolvedValue(undefined),
  };
  // Avatar upload: có avatarObjectKey → URL ký; không có → avatarUrl cũ (giống UsersService.resolveAvatarUrls)
  const usersService = {
    resolveAvatarUrls: vi.fn(async (users: Array<{ avatarUrl?: string | null; avatarObjectKey?: string | null }>) =>
      users.map((u) => (u.avatarObjectKey ? `signed:${u.avatarObjectKey}` : (u.avatarUrl ?? null))),
    ),
  };
  const service = new MembershipRequestsService(
    requestModel as any,
    roomModel as any,
    memberModel as any,
    userModel as any,
    connection as any,
    access as any,
    notifier as any,
    usersService as any,
  );
  return { service, requestModel, roomModel, memberModel, userModel, session, connection, access, notifier, usersService };
}

// Lời gọi notifier.send thứ i; text là hàm (tên phòng, tên người làm) → gọi thử để kiểm câu
function sent(notifier: ReturnType<typeof build>['notifier'], i = 0) {
  const input = notifier.send.mock.calls[i][0];
  return { ...input, text: input.text('Nhóm Toán', 'Lan') };
}

// Bản ghi chờ đã claim được (findOneAndDelete trả về)
const claimed = (type: RoomRequestType, invitedBy: string | null = null) =>
  query({ type, invitedBy: invitedBy ? new Types.ObjectId(invitedBy) : null });

describe('approveRequest — transaction "thành thành viên" (spec §3.4)', () => {
  afterEach(() => vi.useRealTimers());

  it('userId sai định dạng → 400, không kiểm quyền', async () => {
    const { service, access } = build();

    await expect(service.approveRequest(hostId, roomId, 'abc')).rejects.toBeInstanceOf(BadRequestException);
    expect(access.assertRoomPermission).not.toHaveBeenCalled();
  });

  it('MEMBER gọi → 403, không mở transaction', async () => {
    const { service, access, connection } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.approveRequest(hostId, roomId, targetId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(access.assertRoomPermission).toHaveBeenCalledWith(hostId, roomId, 'ADD_MEMBER');
    expect(connection.transaction).not.toHaveBeenCalled();
  });

  it('không còn yêu cầu (đã xử lý ở tab khác / hết hạn) → 404, không giữ chỗ, không tạo thành viên', async () => {
    const { service, roomModel, memberModel, notifier } = build();

    await expect(service.approveRequest(hostId, roomId, targetId)).rejects.toBeInstanceOf(NotFoundException);
    expect(roomModel.updateOne).not.toHaveBeenCalled();
    expect(memberModel.create).not.toHaveBeenCalled();
    expect(notifier.send).not.toHaveBeenCalled();
  });

  it('claim chỉ lấy bản ghi còn hạn: createdAt > now − 3 ngày, trong session', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T00:00:00Z'));
    const { service, requestModel, session } = build();

    await service.approveRequest(hostId, roomId, targetId).catch(() => undefined);

    expect(requestModel.findOneAndDelete).toHaveBeenCalledWith(
      {
        roomId,
        userId: targetId,
        type: RoomRequestType.REQUEST,
        createdAt: { $gt: new Date(Date.now() - REQUEST_TTL_SECONDS * 1000) },
      },
      { session },
    );
  });

  it('thành công → giữ chỗ (ACTIVE, < 50) + tạo MEMBER cùng session; báo SAU khi transaction xong', async () => {
    const { service, requestModel, roomModel, memberModel, session, connection, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));
    // Trong callback transaction tuyệt đối chưa được báo tin (callback có thể chạy lại khi retry)
    connection.transaction.mockImplementation(async (fn: (s: unknown) => unknown) => {
      const result = await fn(session);
      expect(notifier.roomChanged).not.toHaveBeenCalled();
      expect(notifier.send).not.toHaveBeenCalled();
      return result;
    });

    await service.approveRequest(hostId, roomId, targetId);

    expect(connection.transaction).toHaveBeenCalledTimes(1);
    expect(roomModel.updateOne).toHaveBeenCalledWith(
      { _id: roomId, status: RoomStatus.ACTIVE, deletedAt: null, memberCount: { $lt: MAX_ROOM_MEMBERS } },
      { $inc: { memberCount: 1 } },
      { session },
    );
    expect(memberModel.create).toHaveBeenCalledWith(
      [{ roomId, userId: targetId, role: RoomRole.MEMBER, invitedBy: null }],
      { session },
    );
    expect(notifier.roomChanged).toHaveBeenCalledWith(roomId, hostId);
    expect(sent(notifier)).toMatchObject({
      roomId,
      actorId: hostId,
      userIds: [targetId],
      type: NotificationType.JOIN_APPROVED,
      text: 'Bạn đã được duyệt vào phòng "Nhóm Toán"',
    });
  });

  it('phòng đủ 50 → 409 "đã đủ", không tạo thành viên, không báo', async () => {
    const { service, requestModel, roomModel, memberModel, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));
    roomModel.updateOne.mockReturnValue(query({ modifiedCount: 0 }));
    roomModel.findById.mockReturnValue(query({ status: RoomStatus.ACTIVE, deletedAt: null }));

    const err = await service.approveRequest(hostId, roomId, targetId).catch((e) => e);

    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Phòng đã đủ 50 thành viên');
    expect(memberModel.create).not.toHaveBeenCalled();
    expect(notifier.send).not.toHaveBeenCalled();
  });

  it('phòng vừa bị giải tán → 409 "Phòng không còn hoạt động"', async () => {
    const { service, requestModel, roomModel } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));
    roomModel.updateOne.mockReturnValue(query({ modifiedCount: 0 }));
    roomModel.findById.mockReturnValue(query({ status: RoomStatus.DISSOLVED, deletedAt: null }));

    const err = await service.approveRequest(hostId, roomId, targetId).catch((e) => e);

    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Phòng không còn hoạt động');
  });

  it('đã là thành viên qua đường khác (E11000) → không lỗi, xoá bản ghi chờ còn sót, không báo', async () => {
    const { service, requestModel, memberModel, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));
    memberModel.create.mockRejectedValue(duplicateKeyError());

    await expect(service.approveRequest(hostId, roomId, targetId)).resolves.toBeUndefined();
    expect(requestModel.deleteOne).toHaveBeenCalledWith({ roomId, userId: targetId });
    expect(notifier.send).not.toHaveBeenCalled();
  });

  it('lỗi Mongo khác khi tạo thành viên → ném lại (transaction abort), không xoá bản ghi chờ', async () => {
    const { service, requestModel, memberModel } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));
    memberModel.create.mockRejectedValue(new Error('mongo down'));

    await expect(service.approveRequest(hostId, roomId, targetId)).rejects.toThrow('mongo down');
    expect(requestModel.deleteOne).not.toHaveBeenCalled();
  });
});

describe('removeRequest — HOST từ chối yêu cầu / hủy lời mời', () => {
  it('từ chối REQUEST → xoá, báo người xin vào (room:changed + chuông JOIN_DECLINED)', async () => {
    const { service, requestModel, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(query({ type: RoomRequestType.REQUEST }));

    await service.removeRequest(hostId, roomId, targetId);

    expect(requestModel.findOneAndDelete).toHaveBeenCalledWith({
      roomId,
      userId: targetId,
      createdAt: { $gt: expect.any(Date) },
    });
    expect(notifier.roomChangedTo).toHaveBeenCalledWith(roomId, hostId, [targetId]);
    expect(sent(notifier)).toMatchObject({
      userIds: [targetId],
      type: NotificationType.JOIN_DECLINED,
      text: 'Yêu cầu vào phòng "Nhóm Toán" bị từ chối',
    });
  });

  it('hủy INVITE → báo người được mời tải lại, không gửi chuông', async () => {
    const { service, requestModel, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(query({ type: RoomRequestType.INVITE }));

    await service.removeRequest(hostId, roomId, targetId);

    expect(notifier.roomChangedTo).toHaveBeenCalledWith(roomId, hostId, [targetId]);
    expect(notifier.send).not.toHaveBeenCalled();
  });

  it('không còn bản ghi → 404', async () => {
    const { service } = build();

    await expect(service.removeRequest(hostId, roomId, targetId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('MEMBER → 403, không xoá', async () => {
    const { service, access, requestModel } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.removeRequest(hostId, roomId, targetId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(requestModel.findOneAndDelete).not.toHaveBeenCalled();
  });
});

describe('acceptInvitation / declineInvitation — người được mời', () => {
  it('roomId sai định dạng → 400', async () => {
    const { service } = build();

    await expect(service.acceptInvitation(targetId, 'abc')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.declineInvitation(targetId, 'abc')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('chấp nhận → transaction với INVITE của CHÍNH người gọi, báo HOST đã chấp nhận', async () => {
    const { service, requestModel, session, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.INVITE, hostId));

    await service.acceptInvitation(targetId, roomId);

    expect(requestModel.findOneAndDelete).toHaveBeenCalledWith(
      { roomId, userId: targetId, type: RoomRequestType.INVITE, createdAt: { $gt: expect.any(Date) } },
      { session },
    );
    expect(notifier.roomChanged).toHaveBeenCalledWith(roomId, targetId);
    expect(sent(notifier)).toMatchObject({
      actorId: targetId,
      userIds: [hostId],
      type: NotificationType.INVITE_ACCEPTED,
      text: 'Lan đã chấp nhận lời mời vào phòng "Nhóm Toán"',
    });
  });

  it('không có lời mời (đã hủy / hết hạn / mời người khác) → 404', async () => {
    const { service } = build();

    await expect(service.acceptInvitation(targetId, roomId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('từ chối → xoá INVITE của chính mình, báo HOST tải lại', async () => {
    const { service, requestModel, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(query({ type: RoomRequestType.INVITE, invitedBy: new Types.ObjectId(hostId) }));

    await service.declineInvitation(targetId, roomId);

    expect(requestModel.findOneAndDelete).toHaveBeenCalledWith({
      roomId,
      userId: targetId,
      type: RoomRequestType.INVITE,
      createdAt: { $gt: expect.any(Date) },
    });
    expect(notifier.roomChangedTo).toHaveBeenCalledWith(roomId, targetId, [hostId]);
  });

  it('từ chối khi không có lời mời → 404', async () => {
    const { service } = build();

    await expect(service.declineInvitation(targetId, roomId)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('requestToJoin — nhập mã / mở link khi chưa là thành viên (spec §3.1)', () => {
  const userId = targetId;

  it('chưa có gì → tạo REQUEST, báo HOST (room:changed + chuông JOIN_REQUESTED), trả PENDING', async () => {
    const { service, requestModel, notifier } = build();

    const res = await service.requestToJoin(userId, roomId, hostId);

    expect(res).toBe('PENDING');
    expect(requestModel.countDocuments).toHaveBeenCalledWith({
      roomId,
      type: RoomRequestType.REQUEST,
      createdAt: { $gt: expect.any(Date) },
    });
    expect(requestModel.create).toHaveBeenCalledWith({
      roomId,
      userId,
      type: RoomRequestType.REQUEST,
      invitedBy: null,
    });
    expect(notifier.roomChangedTo).toHaveBeenCalledWith(roomId, userId, [hostId]);
    expect(sent(notifier)).toMatchObject({
      actorId: userId,
      userIds: [hostId],
      type: NotificationType.JOIN_REQUESTED,
      text: 'Lan xin vào phòng "Nhóm Toán"',
    });
  });

  it('đang chờ duyệt → PENDING, không tạo mới, không đặt lại createdAt, không báo lại', async () => {
    const { service, requestModel, notifier } = build();
    requestModel.findOne.mockReturnValue(query({ type: RoomRequestType.REQUEST }));

    const res = await service.requestToJoin(userId, roomId, hostId);

    expect(res).toBe('PENDING');
    expect(requestModel.create).not.toHaveBeenCalled();
    expect(requestModel.updateOne).not.toHaveBeenCalled();
    expect(notifier.send).not.toHaveBeenCalled();
  });

  it('đã được HOST mời → thành thành viên ngay (transaction INVITE), báo HOST, trả JOINED', async () => {
    const { service, requestModel, memberModel, notifier } = build();
    requestModel.findOne.mockReturnValue(query({ type: RoomRequestType.INVITE }));
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.INVITE, hostId));

    const res = await service.requestToJoin(userId, roomId, hostId);

    expect(res).toBe('JOINED');
    expect(memberModel.create).toHaveBeenCalledTimes(1);
    expect(requestModel.create).not.toHaveBeenCalled();
    expect(sent(notifier)).toMatchObject({ userIds: [hostId], type: NotificationType.INVITE_ACCEPTED });
  });

  it('phòng đã có 50 yêu cầu chờ → 409, không tạo', async () => {
    const { service, requestModel } = build();
    requestModel.countDocuments.mockReturnValue(query(50));

    await expect(service.requestToJoin(userId, roomId, hostId)).rejects.toBeInstanceOf(ConflictException);
    expect(requestModel.create).not.toHaveBeenCalled();
  });

  it('trùng unique vì bản ghi hết hạn chưa bị TTL xoá → ghi đè thành yêu cầu mới, báo HOST', async () => {
    const { service, requestModel, notifier } = build();
    requestModel.create.mockRejectedValue(duplicateKeyError());
    requestModel.updateOne.mockReturnValue(query({ modifiedCount: 1 }));

    const res = await service.requestToJoin(userId, roomId, hostId);

    expect(res).toBe('PENDING');
    expect(requestModel.updateOne).toHaveBeenCalledWith(
      { roomId, userId, createdAt: { $lte: expect.any(Date) } },
      { $set: { type: RoomRequestType.REQUEST, invitedBy: null, createdAt: expect.any(Date) } },
    );
    expect(notifier.send).toHaveBeenCalledTimes(1);
  });

  it('trùng unique vì HOST vừa mời cùng lúc → thành thành viên (JOINED)', async () => {
    const { service, requestModel, memberModel } = build();
    requestModel.findOne
      .mockReturnValueOnce(query(null)) // lúc kiểm trước khi tạo: chưa có gì
      .mockReturnValueOnce(query({ type: RoomRequestType.INVITE })); // sau khi tạo trùng: là lời mời của HOST
    requestModel.create.mockRejectedValue(duplicateKeyError());
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.INVITE, hostId));

    const res = await service.requestToJoin(userId, roomId, hostId);

    expect(res).toBe('JOINED');
    expect(memberModel.create).toHaveBeenCalledTimes(1);
  });
});

describe('invite — HOST mời bằng email (spec §3.2)', () => {
  const email = 'minh@example.com';
  const invitee = { _id: new Types.ObjectId(targetId), displayName: 'Minh' };

  it('MEMBER gọi → 403, không tìm user', async () => {
    const { service, access, userModel } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.invite(hostId, roomId, email)).rejects.toBeInstanceOf(ForbiddenException);
    expect(userModel.findOne).not.toHaveBeenCalled();
  });

  it('email chưa đăng ký → 404, không tạo', async () => {
    const { service, requestModel } = build();

    await expect(service.invite(hostId, roomId, email)).rejects.toBeInstanceOf(NotFoundException);
    expect(requestModel.create).not.toHaveBeenCalled();
  });

  it('người đó đã là thành viên → 409, không tạo', async () => {
    const { service, userModel, memberModel, requestModel } = build();
    userModel.findOne.mockReturnValue(query(invitee));
    memberModel.findOne.mockReturnValue(query({ role: RoomRole.MEMBER }));

    const err = await service.invite(hostId, roomId, email).catch((e) => e);

    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Người này đã ở trong phòng');
    expect(memberModel.findOne).toHaveBeenCalledWith({ roomId, userId: targetId });
    expect(requestModel.create).not.toHaveBeenCalled();
  });

  it('đã mời, đang chờ → 409', async () => {
    const { service, userModel, requestModel } = build();
    userModel.findOne.mockReturnValue(query(invitee));
    requestModel.findOne.mockReturnValue(query({ type: RoomRequestType.INVITE }));

    const err = await service.invite(hostId, roomId, email).catch((e) => e);

    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Đã mời người này, đang chờ chấp nhận');
  });

  it('người đó đang xin vào → duyệt luôn (transaction REQUEST), trả JOINED', async () => {
    const { service, userModel, requestModel, memberModel, notifier } = build();
    userModel.findOne.mockReturnValue(query(invitee));
    requestModel.findOne.mockReturnValue(query({ type: RoomRequestType.REQUEST }));
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));

    const res = await service.invite(hostId, roomId, email);

    expect(res).toEqual({ status: 'JOINED' });
    expect(memberModel.create).toHaveBeenCalledTimes(1);
    expect(sent(notifier)).toMatchObject({ actorId: hostId, userIds: [targetId], type: NotificationType.JOIN_APPROVED });
  });

  it('bình thường → tạo INVITE (invitedBy = HOST), báo người được mời, trả INVITED', async () => {
    const { service, userModel, requestModel, notifier } = build();
    userModel.findOne.mockReturnValue(query(invitee));

    const res = await service.invite(hostId, roomId, email);

    expect(res).toEqual({ status: 'INVITED' });
    expect(userModel.findOne).toHaveBeenCalledWith({ email });
    expect(requestModel.create).toHaveBeenCalledWith({
      roomId,
      userId: targetId,
      type: RoomRequestType.INVITE,
      invitedBy: hostId,
    });
    expect(notifier.roomChangedTo).toHaveBeenCalledWith(roomId, hostId, [targetId]);
    expect(sent(notifier)).toMatchObject({
      actorId: hostId,
      userIds: [targetId],
      type: NotificationType.INVITED,
      text: 'Lan mời bạn vào phòng "Nhóm Toán"',
    });
  });

  it('phòng đã có 50 lời mời chờ → 409, không tạo', async () => {
    const { service, userModel, requestModel } = build();
    userModel.findOne.mockReturnValue(query(invitee));
    requestModel.countDocuments.mockReturnValue(query(50));

    await expect(service.invite(hostId, roomId, email)).rejects.toBeInstanceOf(ConflictException);
    expect(requestModel.countDocuments).toHaveBeenCalledWith({
      roomId,
      type: RoomRequestType.INVITE,
      createdAt: { $gt: expect.any(Date) },
    });
    expect(requestModel.create).not.toHaveBeenCalled();
  });
});

describe('listRoomRequests / listMyInvitations', () => {
  const createdAt = new Date('2026-12-09T00:00:00Z');

  it('MEMBER xem danh sách chờ của phòng → 403', async () => {
    const { service, access } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.listRoomRequests(hostId, roomId)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('HOST: yêu cầu + lời mời còn hạn, mới trước, bỏ user đã bị xoá', async () => {
    const { service, requestModel } = build();
    const rows = query([
      {
        userId: { _id: new Types.ObjectId(targetId), email: 'lan@x.dev', displayName: 'Lan', avatarUrl: null },
        type: RoomRequestType.REQUEST,
        createdAt,
      },
      {
        userId: { _id: new Types.ObjectId(otherId), email: 'minh@x.dev', displayName: 'Minh', avatarUrl: null, avatarObjectKey: 'avatars/minh.png' },
        type: RoomRequestType.INVITE,
        createdAt,
      },
      { userId: null, type: RoomRequestType.INVITE, createdAt },
    ]);
    requestModel.find.mockReturnValue(rows);

    const res = await service.listRoomRequests(hostId, roomId);

    expect(requestModel.find).toHaveBeenCalledWith({ roomId, createdAt: { $gt: expect.any(Date) } });
    expect(rows.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(rows.limit).toHaveBeenCalledWith(100);
    expect(rows.populate).toHaveBeenCalledWith('userId', 'email displayName avatarUrl +avatarObjectKey');
    expect(res).toEqual({
      items: [
        { userId: targetId, type: RoomRequestType.REQUEST, displayName: 'Lan', email: 'lan@x.dev', avatarUrl: null, createdAt },
        { userId: otherId, type: RoomRequestType.INVITE, displayName: 'Minh', email: 'minh@x.dev', avatarUrl: 'signed:avatars/minh.png', createdAt },
      ],
    });
  });

  it('lời mời của tôi: chỉ còn hạn, bỏ phòng đã giải tán / đã xoá', async () => {
    const { service, requestModel } = build();
    const rows = query([
      {
        roomId: { _id: new Types.ObjectId(roomId), name: 'Nhóm Toán', status: RoomStatus.ACTIVE, deletedAt: null },
        invitedBy: { displayName: 'Minh' },
        createdAt,
      },
      {
        roomId: { _id: new Types.ObjectId(), name: 'Cũ', status: RoomStatus.DISSOLVED, deletedAt: null },
        invitedBy: { displayName: 'Minh' },
        createdAt,
      },
      { roomId: null, invitedBy: null, createdAt },
    ]);
    requestModel.find.mockReturnValue(rows);

    const res = await service.listMyInvitations(targetId);

    expect(requestModel.find).toHaveBeenCalledWith({
      userId: targetId,
      type: RoomRequestType.INVITE,
      createdAt: { $gt: expect.any(Date) },
    });
    expect(res).toEqual({ items: [{ roomId, roomName: 'Nhóm Toán', invitedByName: 'Minh', createdAt }] });
  });
});
