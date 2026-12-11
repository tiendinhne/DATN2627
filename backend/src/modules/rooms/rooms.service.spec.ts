import { describe, it, expect, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { RoomsService, generateJoinCode } from './rooms.service.js';
import { NotificationType, RoomRole, RoomStatus } from '../../shared/enums.js';

// Query Mongoose giả: lean/sort/populate/select nối chuỗi, exec() trả result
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

// vi.fn trả về query giả; nhận mọi tham số để test đọc lại bằng mock.calls
const q = (result: unknown) => vi.fn((..._args: any[]) => query(result));

const userId = new Types.ObjectId().toString();
const roomId = new Types.ObjectId().toString();

function fakeRoom(overrides: Record<string, unknown> = {}) {
  return {
    _id: new Types.ObjectId(roomId),
    name: 'Nhóm Toán',
    description: '',
    joinCode: 'ABCDEFGH',
    ownerId: new Types.ObjectId(userId),
    status: RoomStatus.ACTIVE,
    memberCount: 1,
    createdAt: new Date('2026-09-26T00:00:00Z'),
    ...overrides,
  };
}

function build() {
  const roomModel = {
    create: vi.fn(),
    findOne: q(null),
    findById: q(null),
    findOneAndUpdate: q(null),
    updateOne: q({ modifiedCount: 1 }),
    deleteOne: q({ deletedCount: 1 }),
  };
  const memberModel = {
    create: vi.fn().mockResolvedValue({}),
    findOne: q(null),
    find: q([]),
    aggregate: q([]),
    deleteOne: q({ deletedCount: 1 }),
  };
  // Mặc định: là thành viên thường, và có quyền HOST khi hỏi assertRoomPermission
  const access = {
    assertRoomAccess: vi.fn().mockResolvedValue({ role: RoomRole.MEMBER }),
    assertRoomPermission: vi.fn().mockResolvedValue({ role: RoomRole.HOST }),
    listMemberIds: vi.fn().mockResolvedValue(['member-1', 'member-2']),
  };
  const redis = {
    incr: vi.fn().mockResolvedValue(1),
    expire: vi.fn().mockResolvedValue(true),
  };
  const userModel = {
    find: q([]),
    findOne: q(null),
    findById: q(null),
  };
  // Thông báo ở chuông: notify không bao giờ ném (spec notification §4)
  const notifications = { notify: vi.fn().mockResolvedValue(undefined) };
  // Module meeting: hai hàm không bao giờ ném lỗi (spec meeting §8)
  const meetings = {
    removeFromActiveMeeting: vi.fn().mockResolvedValue(undefined),
    endActiveMeetingOfRoom: vi.fn().mockResolvedValue(undefined),
  };
  const realtime = {
    revokeUser: vi.fn().mockResolvedValue(undefined),
    revokeRoom: vi.fn().mockResolvedValue(undefined),
    publishRoomChanged: vi.fn(),
  };
  const usersService = {
    resolveAvatarUrl: vi
      .fn()
      .mockImplementation(async (user) => user.avatarUrl ?? null),
    resolveAvatarUrls: vi
      .fn()
      .mockImplementation(async (users) =>
        users.map((user: { avatarUrl?: string | null }) => user.avatarUrl ?? null),
      ),
  };
  const service = new RoomsService(
    roomModel as any,
    memberModel as any,
    access as any,
    redis as any,
    userModel as any,
    meetings as any,
    realtime as any,
    usersService as any,
    notifications as any,
  );
  return { service, roomModel, memberModel, access, redis, userModel, meetings, realtime, usersService, notifications };
}

// Lỗi trùng unique index của Mongo
const duplicateKeyError = () => Object.assign(new Error('E11000 duplicate key'), { code: 11000 });

describe('searchUsers', () => {
 it('HOST chỉ nhận user khớp đầu email/username, chưa ở phòng, tối đa 10', async () => {
    const { service, access, memberModel, userModel } = build();
    const existingUserId = new Types.ObjectId();
    const match = {
      _id: new Types.ObjectId(),
      email: 'student@example.com',
      username: 'student',
      displayName: 'Student',
      avatarUrl: null,
    };
    const existingMembers = query([{ userId: existingUserId }]);
    const searchResults = query([match]);
    memberModel.find.mockReturnValue(existingMembers);
    userModel.find.mockReturnValue(searchResults);

    const result = await service.searchUsers(userId, roomId, 'stud');

    expect(access.assertRoomPermission).toHaveBeenCalledWith(userId, roomId, 'ADD_MEMBER');
    expect(memberModel.find).toHaveBeenCalledWith({ roomId });
    expect(existingMembers.select).toHaveBeenCalledWith('userId');
    // Tìm theo tiền tố (endpoint.md): regex neo đầu chuỗi bằng ^
    expect(userModel.find).toHaveBeenCalledWith({
      $and: [
        { $or: [{ email: /^stud/i }, { username: /^stud/i }] },
        { _id: { $nin: [existingUserId] } },
      ],
    });
    expect(searchResults.select).toHaveBeenCalledWith(
      'email username displayName avatarUrl +avatarObjectKey',
    );
    expect(searchResults.sort).toHaveBeenCalledWith({ username: 1 });
    expect(searchResults.limit).toHaveBeenCalledWith(10);
    expect(result).toEqual([
      {
        id: String(match._id),
        email: match.email,
        username: match.username,
        displayName: match.displayName,
        avatarUrl: null,
      },
    ]);
  });

  it('coi ký tự regex nhập vào là ký tự thường khi tìm theo tiền tố', async () => {
    const { service, userModel } = build();
    const searchResults = query([]);
    userModel.find.mockReturnValue(searchResults);

    await service.searchUsers(userId, roomId, 's.t');

    expect(userModel.find).toHaveBeenCalledWith({
      $and: [
        { $or: [{ email: /^s\.t/i }, { username: /^s\.t/i }] },
        { _id: { $nin: [] } },
      ],
    });
  });

  it('người không có quyền HOST không được tìm user', async () => {
    const { service, access, memberModel, userModel } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.searchUsers(userId, roomId, 'stu')).rejects.toBeInstanceOf(ForbiddenException);
    expect(memberModel.find).not.toHaveBeenCalled();
    expect(userModel.find).not.toHaveBeenCalled();
  });
});

describe('generateJoinCode', () => {
  it('8 ký tự base32 A–Z, 2–7', () => {
    expect(generateJoinCode()).toMatch(/^[A-Z2-7]{8}$/);
  });
});

describe('createRoom', () => {
  it('tạo room memberCount 1, người tạo thành HOST, response trả id', async () => {
    const { service, roomModel, memberModel } = build();
    const room = fakeRoom();
    roomModel.create.mockResolvedValue(room);

    const res = await service.createRoom(userId, { name: 'Nhóm Toán' });

    expect(roomModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Nhóm Toán', ownerId: userId, memberCount: 1 }),
    );
    expect(memberModel.create).toHaveBeenCalledWith({ roomId: room._id, userId, role: RoomRole.HOST });
    expect(res).toMatchObject({ id: roomId, ownerId: userId, myRole: RoomRole.HOST, memberCount: 1 });
    expect(res).not.toHaveProperty('_id');
  });

  it('joinCode trùng → sinh mã khác rồi thử lại', async () => {
    const { service, roomModel } = build();
    roomModel.create.mockRejectedValueOnce(duplicateKeyError()).mockResolvedValueOnce(fakeRoom());

    await service.createRoom(userId, { name: 'Nhóm Toán' });

    expect(roomModel.create).toHaveBeenCalledTimes(2);
    expect(roomModel.create.mock.calls[1][0].joinCode).toMatch(/^[A-Z2-7]{8}$/);
  });

  it('trùng mã 5 lần liên tiếp → 500', async () => {
    const { service, roomModel } = build();
    roomModel.create.mockRejectedValue(duplicateKeyError());

    await expect(service.createRoom(userId, { name: 'X' })).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(roomModel.create).toHaveBeenCalledTimes(5);
  });

  it('tạo member HOST lỗi → xoá room vừa tạo và ném lại lỗi', async () => {
    const { service, roomModel, memberModel } = build();
    const room = fakeRoom();
    roomModel.create.mockResolvedValue(room);
    memberModel.create.mockRejectedValue(new Error('mongo down'));

    await expect(service.createRoom(userId, { name: 'X' })).rejects.toThrow('mongo down');
    expect(roomModel.deleteOne).toHaveBeenCalledWith({ _id: room._id });
  });
});

describe('generateJoinCode — độ ngẫu nhiên', () => {
  it('dùng crypto, không dùng Math.random (đoán được)', () => {
    const spy = vi.spyOn(Math, 'random');
    generateJoinCode();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('2000 mã: đủ cả 32 ký tự (không lệch 1 ở randomInt), không ký tự lạ, không trùng', () => {
    const codes = Array.from({ length: 2000 }, generateJoinCode);
    const chars = new Set(codes.join(''));
    expect([...chars].sort().join('')).toBe('234567ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe('createRoom — case lạ', () => {
  it('dto lọt field lạ (ownerId, joinCode, memberCount, status) → service bỏ qua', async () => {
    const { service, roomModel, memberModel } = build();
    roomModel.create.mockResolvedValue(fakeRoom());
    const dto = {
      name: 'Nhóm Toán',
      ownerId: new Types.ObjectId().toString(),
      joinCode: 'AAAAAAAA',
      memberCount: 999,
      status: RoomStatus.DISSOLVED,
    } as any;

    await service.createRoom(userId, dto);

    const saved = roomModel.create.mock.calls[0][0];
    expect(Object.keys(saved).sort()).toEqual(['description', 'joinCode', 'memberCount', 'name', 'ownerId']);
    expect(saved).toMatchObject({ ownerId: userId, memberCount: 1 });
    expect(saved.joinCode).not.toBe('AAAAAAAA');
    expect(memberModel.create).toHaveBeenCalledWith(expect.objectContaining({ userId, role: RoomRole.HOST }));
  });

  it('response chỉ có đúng 9 field, không lộ __v / deletedAt / meetingCount / updatedAt', async () => {
    const { service, roomModel } = build();
    roomModel.create.mockResolvedValue(
      fakeRoom({ __v: 0, deletedAt: null, dissolvedAt: null, meetingCount: 0, updatedAt: new Date() }),
    );

    const res = await service.createRoom(userId, { name: 'Nhóm Toán' });

    expect(Object.keys(res).sort()).toEqual([
      'createdAt', 'description', 'id', 'joinCode', 'memberCount', 'myRole', 'name', 'ownerId', 'status',
    ]);
    expect(typeof res.id).toBe('string');
    expect(typeof res.ownerId).toBe('string');
  });

  it('description null (IsOptional cho qua) → lưu chuỗi rỗng', async () => {
    const { service, roomModel } = build();
    roomModel.create.mockResolvedValue(fakeRoom());

    await service.createRoom(userId, { name: 'X', description: null } as any);

    expect(roomModel.create.mock.calls[0][0].description).toBe('');
  });

  it('lỗi Mongo khác duplicate key → không thử lại, không tạo member', async () => {
    const { service, roomModel, memberModel } = build();
    roomModel.create.mockRejectedValue(new Error('mongo down'));

    await expect(service.createRoom(userId, { name: 'X' })).rejects.toThrow('mongo down');
    expect(roomModel.create).toHaveBeenCalledTimes(1);
    expect(memberModel.create).not.toHaveBeenCalled();
  });

  it('mỗi lần thử lại dùng một mã mới', async () => {
    const { service, roomModel } = build();
    roomModel.create.mockRejectedValue(duplicateKeyError());

    await service.createRoom(userId, { name: 'X' }).catch(() => undefined);

    const codes = roomModel.create.mock.calls.map((c: any[]) => c[0].joinCode);
    expect(new Set(codes).size).toBe(5);
  });

  it('tạo member lỗi duplicate key → rollback, không hiểu nhầm là trùng joinCode', async () => {
    const { service, roomModel, memberModel } = build();
    roomModel.create.mockResolvedValue(fakeRoom());
    memberModel.create.mockRejectedValue(duplicateKeyError());

    await expect(service.createRoom(userId, { name: 'X' })).rejects.toMatchObject({ code: 11000 });
    expect(roomModel.create).toHaveBeenCalledTimes(1);
    expect(roomModel.deleteOne).toHaveBeenCalledTimes(1);
  });

  it('rollback xoá room cũng lỗi → vẫn ném lỗi gốc, ghi log roomId mồ côi', async () => {
    const { service, roomModel, memberModel } = build();
    roomModel.create.mockResolvedValue(fakeRoom());
    memberModel.create.mockRejectedValue(new Error('mongo down'));
    roomModel.deleteOne.mockReturnValue({ exec: vi.fn().mockRejectedValue(new Error('delete failed')) });
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await expect(service.createRoom(userId, { name: 'X' })).rejects.toThrow('mongo down');
    expect(log).toHaveBeenCalledWith(expect.stringContaining(roomId));
    log.mockRestore();
  });
});

describe('joinRoom', () => {
  it('mã sai hoặc phòng đã giải tán → 404 (query chỉ tìm room ACTIVE)', async () => {
    const { service, roomModel } = build();

    await expect(service.joinRoom(userId, 'ABCDEFGH')).rejects.toBeInstanceOf(NotFoundException);
    expect(roomModel.findOne).toHaveBeenCalledWith({
      joinCode: 'ABCDEFGH',
      status: RoomStatus.ACTIVE,
      deletedAt: null,
    });
  });

  it('thành viên mới → thêm MEMBER, tăng memberCount', async () => {
    const { service, roomModel, memberModel } = build();
    const room = fakeRoom();
    roomModel.findOne.mockReturnValue(query(room));

    const res = await service.joinRoom(userId, 'ABCDEFGH');

    expect(memberModel.create).toHaveBeenCalledWith({ roomId: room._id, userId, role: RoomRole.MEMBER });
    expect(roomModel.updateOne).toHaveBeenCalledWith({ _id: room._id }, { $inc: { memberCount: 1 } });
    expect(res).toMatchObject({ id: roomId, myRole: RoomRole.MEMBER, memberCount: 2 });
  });

  it('đã là thành viên → trả room với role hiện có, không tăng memberCount', async () => {
    const { service, roomModel, memberModel } = build();
    roomModel.findOne.mockReturnValue(query(fakeRoom()));
    memberModel.create.mockRejectedValue(duplicateKeyError());
    memberModel.findOne.mockReturnValue(query({ role: RoomRole.HOST }));

    const res = await service.joinRoom(userId, 'ABCDEFGH');

    expect(res.myRole).toBe(RoomRole.HOST);
    expect(roomModel.updateOne).not.toHaveBeenCalled();
  });

  it('lần thử đầu trong cửa sổ → đặt hạn 60s cho key rate limit', async () => {
    const { service, roomModel, redis } = build();
    roomModel.findOne.mockReturnValue(query(fakeRoom()));

    await service.joinRoom(userId, 'ABCDEFGH');

    expect(redis.incr).toHaveBeenCalledWith(`ratelimit:join:${userId}`);
    expect(redis.expire).toHaveBeenCalledWith(`ratelimit:join:${userId}`, 60);
  });

  it('quá 10 lần/phút → 429, không query room', async () => {
    const { service, roomModel, redis } = build();
    redis.incr.mockResolvedValue(11);

    const err = await service.joinRoom(userId, 'ABCDEFGH').catch((e) => e);

    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(429);
    expect(roomModel.findOne).not.toHaveBeenCalled();
  });
});

describe('listMyRooms', () => {
  it('lọc theo userId dạng ObjectId, lấy dư 1 bản ghi để biết còn trang sau', async () => {
    const { service, memberModel } = build();
    const rows = [1, 2, 3].map(() => ({
      role: RoomRole.MEMBER,
      room: fakeRoom({ _id: new Types.ObjectId() }),
      activeMeetings: [],
    }));
    memberModel.aggregate.mockReturnValue(query(rows));

    const res = await service.listMyRooms(userId, 2, 2);

    const pipeline = memberModel.aggregate.mock.calls[0][0];
    expect(pipeline[0]).toEqual({ $match: { userId: new Types.ObjectId(userId) } });
    expect(pipeline).toContainEqual({ $match: { 'room.status': RoomStatus.ACTIVE, 'room.deletedAt': null } });
    expect(pipeline).toContainEqual({ $skip: 2 });
    expect(pipeline).toContainEqual({ $limit: 3 });
    expect(pipeline).toContainEqual(
      expect.objectContaining({
        $lookup: expect.objectContaining({
          from: 'meetings',
          as: 'activeMeetings',
        }),
      }),
    );
    expect(res).toMatchObject({ page: 2, limit: 2, hasMore: true });
    expect(res.items).toHaveLength(2);
    expect(res.items[0].myRole).toBe(RoomRole.MEMBER);
    expect(res.items[0].hasActiveMeeting).toBe(false);
  });

  it('trang cuối → hasMore false', async () => {
    const { service, memberModel } = build();
    memberModel.aggregate.mockReturnValue(
      query([
        {
          role: RoomRole.HOST,
          room: fakeRoom(),
          activeMeetings: [{ _id: new Types.ObjectId() }],
        },
      ]),
    );

    const res = await service.listMyRooms(userId, 1, 20);

    expect(res.hasMore).toBe(false);
    expect(res.items[0]).toMatchObject({
      id: roomId,
      myRole: RoomRole.HOST,
      hasActiveMeeting: true,
    });
  });
});

describe('searchMyRooms', () => {
  it('returns empty results when the user has no active rooms', async () => {
    const { service, memberModel } = build();
    memberModel.aggregate.mockReturnValue(query([]));

    await expect(
      service.searchMyRooms(userId, 'Toán'),
    ).resolves.toEqual({ rooms: [] });
  });

  it('searches only rooms joined by the user', async () => {
    const { service, memberModel } = build();
    memberModel.aggregate.mockReturnValue(
      query([
        {
          rooms: [{ _id: new Types.ObjectId(roomId), name: 'Nhóm Toán' }],
        },
      ]),
    );

    const result = await service.searchMyRooms(userId, 'Toán');
    const pipeline = memberModel.aggregate.mock.calls[0][0];

    expect(pipeline[0]).toEqual({
      $match: { userId: new Types.ObjectId(userId) },
    });
    expect(result).toEqual({ rooms: [{ id: roomId, name: 'Nhóm Toán' }] });
  });

  it('escapes search text before matching room names', async () => {
    const { service, memberModel } = build();
    memberModel.aggregate.mockReturnValue(query([{ rooms: [] }]));

    await service.searchMyRooms(userId, 'a+b');

    const pipeline = memberModel.aggregate.mock.calls[0][0];
    expect(pipeline[4].$facet.rooms).toContainEqual({
      $match: { 'room.name': { $regex: 'a\\+b', $options: 'i' } },
    });
  });
});

describe('getRoom', () => {
  it('trả room kèm role của người gọi', async () => {
    const { service, roomModel, access } = build();
    roomModel.findById.mockReturnValue(query(fakeRoom()));

    const res = await service.getRoom(userId, roomId);

    expect(access.assertRoomAccess).toHaveBeenCalledWith(userId, roomId);
    expect(res).toMatchObject({ id: roomId, myRole: RoomRole.MEMBER, joinCode: 'ABCDEFGH' });
  });
});

describe('updateRoom', () => {
  it('không có quyền → 403, không ghi DB', async () => {
    const { service, roomModel, access } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.updateRoom(userId, roomId, { name: 'Mới' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(roomModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('body không có field nào → 400', async () => {
    const { service } = build();
    await expect(service.updateRoom(userId, roomId, {})).rejects.toBeInstanceOf(BadRequestException);
  });

  it('chỉ $set field được gửi, trả room đã sửa', async () => {
    const { service, roomModel } = build();
    roomModel.findOneAndUpdate.mockReturnValue(query(fakeRoom({ name: 'Mới' })));

    const res = await service.updateRoom(userId, roomId, { name: 'Mới', description: undefined });

    expect(roomModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: roomId, status: RoomStatus.ACTIVE },
      { $set: { name: 'Mới' } },
      { returnDocument: 'after' },
    );
    expect(res).toMatchObject({ name: 'Mới', myRole: RoomRole.HOST });
  });
});

describe('listMembers', () => {
  it('HOST đứng đầu, map userId/displayName, bỏ bản ghi có user đã bị xoá', async () => {
    const { service, memberModel, usersService } = build();
    const joinedAt = new Date('2026-09-26T00:00:00Z');
    const hostUser = {
      _id: new Types.ObjectId(userId),
      email: 'host@example.com',
      displayName: 'Chủ phòng',
      avatarUrl: 'https://storage.test/expired',
      avatarObjectKey: 'chat/avatars/user/avatar-id',
    };
    const find = query([
      { userId: hostUser, role: RoomRole.HOST, joinedAt },
      { userId: null, role: RoomRole.MEMBER, joinedAt },
    ]);
    memberModel.find.mockReturnValue(find);
    usersService.resolveAvatarUrls.mockResolvedValue(['https://storage.test/fresh']);

    const res = await service.listMembers(userId, roomId);

    expect(memberModel.find).toHaveBeenCalledWith({ roomId });
    expect(find.sort).toHaveBeenCalledWith({ role: 1, joinedAt: 1 });
    expect(find.populate).toHaveBeenCalledWith(
      'userId',
      'email displayName avatarUrl +avatarObjectKey',
    );
    expect(usersService.resolveAvatarUrls).toHaveBeenCalledWith([hostUser]);
    expect(res).toEqual([
      {
        userId,
        email: 'host@example.com',
        displayName: 'Chủ phòng',
        avatarUrl: 'https://storage.test/fresh',
        role: RoomRole.HOST,
        joinedAt,
      },
    ]);
  });
});

describe('addMember', () => {
  const email = 'ban@example.com';
  const newUser = { _id: new Types.ObjectId(), displayName: 'Bạn mới', avatarUrl: null };

  it('MEMBER gọi → 403, không tìm user, không thêm', async () => {
    const { service, access, userModel, memberModel } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.addMember(userId, roomId, email)).rejects.toBeInstanceOf(ForbiddenException);
    expect(userModel.findOne).not.toHaveBeenCalled();
    expect(memberModel.create).not.toHaveBeenCalled();
  });

  it('email chưa đăng ký tài khoản → 404, không thêm', async () => {
    const { service, memberModel } = build();

    await expect(service.addMember(userId, roomId, email)).rejects.toBeInstanceOf(NotFoundException);
    expect(memberModel.create).not.toHaveBeenCalled();
  });

  it('người đó đã ở trong phòng → 409, không tăng memberCount', async () => {
    const { service, userModel, memberModel, roomModel } = build();
    userModel.findOne.mockReturnValue(query(newUser));
    memberModel.create.mockRejectedValue(duplicateKeyError());

    await expect(service.addMember(userId, roomId, email)).rejects.toBeInstanceOf(ConflictException);
    expect(roomModel.updateOne).not.toHaveBeenCalled();
  });

  it('thêm thành công → tạo MEMBER, tăng memberCount 1, trả thông tin thành viên', async () => {
    const { service, access, userModel, memberModel, roomModel } = build();
    const joinedAt = new Date('2026-09-28T00:00:00Z');
    userModel.findOne.mockReturnValue(query(newUser));
    memberModel.create.mockResolvedValue({ role: RoomRole.MEMBER, joinedAt });

    const res = await service.addMember(userId, roomId, email);

    expect(access.assertRoomPermission).toHaveBeenCalledWith(userId, roomId, 'ADD_MEMBER');
    expect(userModel.findOne).toHaveBeenCalledWith({ email });
    expect(memberModel.create).toHaveBeenCalledWith({
      roomId,
      userId: newUser._id,
      role: RoomRole.MEMBER,
      invitedBy: userId,
    });
    expect(roomModel.updateOne).toHaveBeenCalledWith({ _id: roomId }, { $inc: { memberCount: 1 } });
    expect(res).toEqual({
      userId: String(newUser._id),
      displayName: 'Bạn mới',
      avatarUrl: null,
      role: RoomRole.MEMBER,
      joinedAt,
    });
  });
});

describe('kickMember', () => {
  const targetId = new Types.ObjectId().toString();

  it('userId sai định dạng → 400, không kiểm quyền', async () => {
    const { service, access } = build();
    await expect(service.kickMember(userId, roomId, 'abc')).rejects.toBeInstanceOf(BadRequestException);
    expect(access.assertRoomPermission).not.toHaveBeenCalled();
  });

  it('MEMBER gọi → 403, không xoá', async () => {
    const { service, access, memberModel } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.kickMember(userId, roomId, targetId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(memberModel.deleteOne).not.toHaveBeenCalled();
  });

  it('tự kick chính mình (HOST) → 400', async () => {
    const { service, memberModel } = build();
    await expect(service.kickMember(userId, roomId, userId)).rejects.toBeInstanceOf(BadRequestException);
    expect(memberModel.deleteOne).not.toHaveBeenCalled();
  });

  // ObjectId.isValid nhận hex viết hoa, Mongoose ép về cùng ObjectId → phải chặn như tự kick
  it('tự kick bằng id viết hoa → 400, không xoá', async () => {
    const { service, memberModel } = build();
    await expect(service.kickMember(userId, roomId, userId.toUpperCase())).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(memberModel.deleteOne).not.toHaveBeenCalled();
  });

  it('người không có trong phòng → 404, không giảm memberCount', async () => {
    const { service, memberModel, roomModel } = build();
    memberModel.deleteOne.mockReturnValue(query({ deletedCount: 0 }));

    await expect(service.kickMember(userId, roomId, targetId)).rejects.toBeInstanceOf(NotFoundException);
    expect(roomModel.updateOne).not.toHaveBeenCalled();
  });

  it('kick thành công → xoá bản ghi, giảm memberCount 1', async () => {
    const { service, memberModel, roomModel, access, realtime } = build();

    await service.kickMember(userId, roomId, targetId);

    expect(access.assertRoomPermission).toHaveBeenCalledWith(userId, roomId, 'KICK_MEMBER');
    expect(memberModel.deleteOne).toHaveBeenCalledWith({ roomId, userId: targetId });
    expect(roomModel.updateOne).toHaveBeenCalledWith({ _id: roomId }, { $inc: { memberCount: -1 } });
    expect(realtime.revokeUser).toHaveBeenCalledWith(roomId, targetId, userId, 'KICKED');
  });
});

describe('leaveRoom', () => {
  it('HOST → 400, không xoá', async () => {
    const { service, access, memberModel } = build();
    access.assertRoomAccess.mockResolvedValue({ role: RoomRole.HOST });

    await expect(service.leaveRoom(userId, roomId)).rejects.toBeInstanceOf(BadRequestException);
    expect(memberModel.deleteOne).not.toHaveBeenCalled();
  });

  it('MEMBER → xoá bản ghi của mình, giảm memberCount 1', async () => {
    const { service, memberModel, roomModel, realtime } = build();

    await service.leaveRoom(userId, roomId);

    expect(memberModel.deleteOne).toHaveBeenCalledWith({ roomId, userId });
    expect(roomModel.updateOne).toHaveBeenCalledWith({ _id: roomId }, { $inc: { memberCount: -1 } });
    expect(realtime.revokeUser).toHaveBeenCalledWith(roomId, userId, userId, 'LEFT');
  });
});

describe('dissolveRoom', () => {
  it('không phải HOST → 403, không ghi DB', async () => {
    const { service, access, roomModel } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.dissolveRoom(userId, roomId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(roomModel.updateOne).not.toHaveBeenCalled();
  });

  it('HOST → status DISSOLVED + dissolvedAt, giữ nguyên room_members', async () => {
    const { service, access, roomModel, memberModel, realtime } = build();

    await service.dissolveRoom(userId, roomId);

    expect(access.assertRoomPermission).toHaveBeenCalledWith(userId, roomId, 'DISSOLVE_ROOM');
    expect(roomModel.updateOne).toHaveBeenCalledWith(
      { _id: roomId, status: RoomStatus.ACTIVE },
      { $set: { status: RoomStatus.DISSOLVED, dissolvedAt: expect.any(Date) } },
    );
    expect(memberModel.deleteOne).not.toHaveBeenCalled();
    expect(realtime.revokeRoom).toHaveBeenCalledWith(roomId, userId, ['member-1', 'member-2']);
  });
});

describe('tích hợp module meeting', () => {
  const targetId = new Types.ObjectId().toString();

  it('kick thành công → đưa người bị kick ra khỏi meeting đang diễn ra, SAU khi xoá thành viên', async () => {
    const { service, memberModel, meetings } = build();

    await service.kickMember(userId, roomId, targetId);

    expect(meetings.removeFromActiveMeeting).toHaveBeenCalledWith(roomId, targetId);
    expect(memberModel.deleteOne.mock.invocationCallOrder[0]).toBeLessThan(
      meetings.removeFromActiveMeeting.mock.invocationCallOrder[0],
    );
  });

  it('kick người không có trong phòng (404) → không gọi meeting', async () => {
    const { service, memberModel, meetings } = build();
    memberModel.deleteOne.mockReturnValue(query({ deletedCount: 0 }));

    await expect(service.kickMember(userId, roomId, targetId)).rejects.toBeInstanceOf(NotFoundException);
    expect(meetings.removeFromActiveMeeting).not.toHaveBeenCalled();
  });

  it('MEMBER kick (403) → không gọi meeting', async () => {
    const { service, access, meetings } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.kickMember(userId, roomId, targetId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(meetings.removeFromActiveMeeting).not.toHaveBeenCalled();
  });

  it('rời phòng → đưa mình ra khỏi meeting đang diễn ra', async () => {
    const { service, meetings } = build();

    await service.leaveRoom(userId, roomId);

    expect(meetings.removeFromActiveMeeting).toHaveBeenCalledWith(roomId, userId);
  });

  it('rời phòng khi bản ghi đã bị xoá ở request khác → vẫn đưa ra khỏi meeting', async () => {
    const { service, memberModel, meetings } = build();
    memberModel.deleteOne.mockReturnValue(query({ deletedCount: 0 }));

    await service.leaveRoom(userId, roomId);

    expect(meetings.removeFromActiveMeeting).toHaveBeenCalledWith(roomId, userId);
  });

  it('giải tán → kết thúc meeting đang diễn ra, SAU khi đổi status phòng', async () => {
    const { service, roomModel, meetings } = build();

    await service.dissolveRoom(userId, roomId);

    expect(meetings.endActiveMeetingOfRoom).toHaveBeenCalledWith(roomId);
    expect(roomModel.updateOne.mock.invocationCallOrder[0]).toBeLessThan(
      meetings.endActiveMeetingOfRoom.mock.invocationCallOrder[0],
    );
  });

  it('MEMBER giải tán (403) → không gọi meeting', async () => {
    const { service, access, meetings } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.dissolveRoom(userId, roomId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(meetings.endActiveMeetingOfRoom).not.toHaveBeenCalled();
  });
});

describe('room:changed — báo thành viên phòng có thay đổi (spec room_events §2.1)', () => {
  const changed = { actorId: userId, roomId, userIds: ['member-1', 'member-2'] };

  it('sửa tên phòng → phát tới mọi thành viên, SAU khi ghi DB', async () => {
    const { service, roomModel, access, realtime } = build();
    roomModel.findOneAndUpdate.mockReturnValue(query(fakeRoom({ name: 'Mới' })));

    await service.updateRoom(userId, roomId, { name: 'Mới' });

    expect(access.listMemberIds).toHaveBeenCalledWith(roomId);
    expect(realtime.publishRoomChanged).toHaveBeenCalledWith(changed);
    expect(roomModel.findOneAndUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      realtime.publishRoomChanged.mock.invocationCallOrder[0],
    );
  });

  it('sửa phòng lỗi (404) → không phát', async () => {
    const { service, realtime } = build();

    await expect(service.updateRoom(userId, roomId, { name: 'Mới' })).rejects.toBeInstanceOf(NotFoundException);
    expect(realtime.publishRoomChanged).not.toHaveBeenCalled();
  });

  it('vào phòng bằng mã (thành viên mới) → phát', async () => {
    const { service, roomModel, realtime } = build();
    roomModel.findOne.mockReturnValue(query(fakeRoom()));

    await service.joinRoom(userId, 'ABCDEFGH');

    expect(realtime.publishRoomChanged).toHaveBeenCalledWith(changed);
  });

  it('vào phòng khi đã là thành viên → không phát (không có gì đổi)', async () => {
    const { service, roomModel, memberModel, realtime } = build();
    roomModel.findOne.mockReturnValue(query(fakeRoom()));
    memberModel.create.mockRejectedValue(duplicateKeyError());
    memberModel.findOne.mockReturnValue(query({ role: RoomRole.MEMBER }));

    await service.joinRoom(userId, 'ABCDEFGH');

    expect(realtime.publishRoomChanged).not.toHaveBeenCalled();
  });

  it('HOST thêm thành viên → phát (người được thêm nằm trong danh sách thành viên)', async () => {
    const { service, userModel, realtime } = build();
    userModel.findOne.mockReturnValue(query({ _id: new Types.ObjectId(), displayName: 'Bạn', avatarUrl: null }));

    await service.addMember(userId, roomId, 'ban@example.com');

    expect(realtime.publishRoomChanged).toHaveBeenCalledWith(changed);
  });

  it('kick → phát cho thành viên còn lại, SAU khi xoá thành viên', async () => {
    const targetId = new Types.ObjectId().toString();
    const { service, memberModel, realtime } = build();

    await service.kickMember(userId, roomId, targetId);

    expect(realtime.publishRoomChanged).toHaveBeenCalledWith(changed);
    expect(memberModel.deleteOne.mock.invocationCallOrder[0]).toBeLessThan(
      realtime.publishRoomChanged.mock.invocationCallOrder[0],
    );
  });

  it('rời phòng → phát cho thành viên còn lại', async () => {
    const { service, realtime } = build();

    await service.leaveRoom(userId, roomId);

    expect(realtime.publishRoomChanged).toHaveBeenCalledWith(changed);
  });

  it('đọc danh sách thành viên lỗi → không ném, request vẫn thành công, ghi log', async () => {
    const { service, roomModel, access, realtime } = build();
    roomModel.findOneAndUpdate.mockReturnValue(query(fakeRoom({ name: 'Mới' })));
    access.listMemberIds.mockRejectedValue(new Error('mongo down'));
    const logSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await expect(service.updateRoom(userId, roomId, { name: 'Mới' })).resolves.toMatchObject({ name: 'Mới' });
    expect(realtime.publishRoomChanged).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalled();
    logSpy.mockRestore();
  });

  it('giải tán → không phát room:changed (đã có room:access_revoked DISSOLVED)', async () => {
    const { service, realtime } = build();

    await service.dissolveRoom(userId, roomId);

    expect(realtime.publishRoomChanged).not.toHaveBeenCalled();
  });
});

describe('thông báo ở chuông (spec notification §2)', () => {
  const targetId = new Types.ObjectId().toString();

  it('có người vào phòng bằng mã → báo HOST, kèm tên người vào và tên phòng', async () => {
    const { service, roomModel, userModel, notifications } = build();
    const room = fakeRoom({ name: 'Nhóm Toán' });
    roomModel.findOne.mockReturnValue(query(room));
    roomModel.findById.mockReturnValue(query({ name: 'Nhóm Toán' }));
    userModel.findById.mockReturnValue(query({ displayName: 'Lan' }));

    await service.joinRoom(targetId, 'ABCDEFGH');

    expect(notifications.notify).toHaveBeenCalledWith({
      userIds: [userId],
      actorId: targetId,
      type: NotificationType.MEMBER_JOINED,
      roomId,
      text: 'Lan vừa vào phòng "Nhóm Toán"',
    });
  });

  it('vào lại khi đã là thành viên → không báo', async () => {
    const { service, roomModel, memberModel, notifications } = build();
    roomModel.findOne.mockReturnValue(query(fakeRoom()));
    memberModel.create.mockRejectedValue(duplicateKeyError());
    memberModel.findOne.mockReturnValue(query({ role: RoomRole.MEMBER }));

    await service.joinRoom(targetId, 'ABCDEFGH');

    expect(notifications.notify).not.toHaveBeenCalled();
  });

  it('HOST thêm thành viên → báo người được thêm', async () => {
    const { service, roomModel, userModel, notifications } = build();
    const added = new Types.ObjectId();
    userModel.findOne.mockReturnValue(query({ _id: added, displayName: 'Bạn', avatarUrl: null }));
    roomModel.findById.mockReturnValue(query({ name: 'Nhóm Toán' }));

    await service.addMember(userId, roomId, 'ban@example.com');

    expect(notifications.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: [String(added)],
        actorId: userId,
        type: NotificationType.MEMBER_ADDED,
        text: 'Bạn được thêm vào phòng "Nhóm Toán"',
      }),
    );
  });

  it('kick → báo người bị kick', async () => {
    const { service, roomModel, notifications } = build();
    roomModel.findById.mockReturnValue(query({ name: 'Nhóm Toán' }));

    await service.kickMember(userId, roomId, targetId);

    expect(notifications.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: [targetId],
        type: NotificationType.KICKED,
        text: 'Bạn đã bị mời ra khỏi phòng "Nhóm Toán"',
      }),
    );
  });

  it('giải tán → báo mọi thành viên (notify tự bỏ HOST vì là người thực hiện)', async () => {
    const { service, roomModel, notifications } = build();
    roomModel.findById.mockReturnValue(query({ name: 'Nhóm Toán' }));

    await service.dissolveRoom(userId, roomId);

    expect(notifications.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ['member-1', 'member-2'],
        actorId: userId,
        type: NotificationType.ROOM_DISSOLVED,
        text: 'Phòng "Nhóm Toán" đã bị giải tán',
      }),
    );
  });

  it('đọc tên phòng lỗi → không ném, thao tác chính vẫn thành công', async () => {
    const { service, roomModel, notifications } = build();
    const failing = query(null);
    failing.exec = vi.fn().mockRejectedValue(new Error('mongo down'));
    roomModel.findById.mockReturnValue(failing);
    const logSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await expect(service.kickMember(userId, roomId, targetId)).resolves.toBeUndefined();
    expect(notifications.notify).not.toHaveBeenCalled();
    logSpy.mockRestore();
  });
});
