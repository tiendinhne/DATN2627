import { describe, it, expect, vi, afterEach } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { MeetingSchedulesService } from './meeting-schedules.service.js';
import { NotificationType, RoomRole, RoomStatus } from '../../shared/enums.js';
import { RoomAction } from '../../shared/permissions.js';

// Query Mongoose giả: select/sort/limit/lean nối chuỗi, exec() trả result
function query(result: unknown) {
  const chain: any = {
    select: vi.fn(() => chain),
    sort: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    lean: vi.fn(() => chain),
    exec: vi.fn().mockResolvedValue(result),
  };
  return chain;
}
const q = (result: unknown) => vi.fn((..._args: any[]) => query(result));

const userId = new Types.ObjectId().toString();
const roomId = new Types.ObjectId().toString();
const scheduleId = new Types.ObjectId().toString();

const room = { _id: new Types.ObjectId(roomId), name: 'Software Engineering', memberCount: 8 };

function fakeSchedule(overrides: Record<string, unknown> = {}) {
  return {
    _id: new Types.ObjectId(scheduleId),
    roomId: new Types.ObjectId(roomId),
    title: 'Họp tiến độ tuần 5',
    scheduledAt: new Date('2030-06-22T07:00:00Z'),
    endsAt: new Date('2030-06-22T07:45:00Z'),
    createdBy: new Types.ObjectId(userId),
    ...overrides,
  };
}

function build() {
  const scheduleModel = {
    create: vi.fn(async (doc: any) => ({ _id: new Types.ObjectId(scheduleId), ...doc })),
    find: q([fakeSchedule()]),
    findById: q(fakeSchedule()),
    deleteOne: q({ deletedCount: 1 }),
    findOneAndUpdate: q(null),
  };
  const roomModel = {
    findById: q(room),
    find: q([room]),
    findOne: q(room),
  };
  const memberModel = {
    find: q([{ roomId: new Types.ObjectId(roomId) }]),
  };
  // Mặc định: là HOST khi hỏi assertRoomPermission, là thành viên khi hỏi assertRoomAccess
  const access = {
    assertRoomAccess: vi.fn().mockResolvedValue({ role: RoomRole.MEMBER }),
    assertRoomPermission: vi.fn().mockResolvedValue({ role: RoomRole.HOST }),
    listMemberIds: vi.fn().mockResolvedValue([userId, 'member-1', 'member-2']),
  };
  // notify thật không bao giờ ném (NotificationsService) — mock chỉ ghi lại lời gọi
  const notifications = { notify: vi.fn().mockResolvedValue(undefined) };
  const service = new MeetingSchedulesService(
    scheduleModel as any,
    roomModel as any,
    memberModel as any,
    access as any,
    notifications as any,
  );
  return { service, scheduleModel, roomModel, memberModel, access, notifications };
}

const validDto = { title: 'Họp tiến độ tuần 5', scheduledAt: '2030-06-22T07:00:00.000Z', durationMinutes: 45 };

afterEach(() => vi.useRealTimers());

describe('MeetingSchedulesService.create', () => {
  it('HOST tạo lịch → lưu endsAt = scheduledAt + thời lượng, response có id không có _id', async () => {
    const { service, scheduleModel, access } = build();

    const res = await service.create(userId, roomId, validDto);

    expect(access.assertRoomPermission).toHaveBeenCalledWith(userId, roomId, RoomAction.MANAGE_MEETING);
    const saved = scheduleModel.create.mock.calls[0][0];
    expect(saved.endsAt.toISOString()).toBe('2030-06-22T07:45:00.000Z');
    expect(res).toMatchObject({
      id: scheduleId,
      roomId,
      roomName: 'Software Engineering',
      memberCount: 8,
      title: 'Họp tiến độ tuần 5',
      durationMinutes: 45,
      createdBy: userId,
    });
    expect(res).not.toHaveProperty('_id');
  });

  it('không phải HOST → lỗi quyền, không lưu', async () => {
    const { service, scheduleModel, access } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.create(userId, roomId, validDto)).rejects.toBeInstanceOf(ForbiddenException);
    expect(scheduleModel.create).not.toHaveBeenCalled();
  });

  it('giờ bắt đầu đã qua → 400, không lưu', async () => {
    const { service, scheduleModel } = build();

    await expect(
      service.create(userId, roomId, { ...validDto, scheduledAt: '2020-01-01T00:00:00.000Z' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(scheduleModel.create).not.toHaveBeenCalled();
  });
});

describe('MeetingSchedulesService.create — thông báo', () => {
  it('báo cho thành viên phòng (trừ HOST) với giờ Việt Nam UTC+7', async () => {
    const { service, notifications, access } = build();

    await service.create(userId, roomId, validDto);

    expect(access.listMemberIds).toHaveBeenCalledWith(roomId);
    expect(notifications.notify).toHaveBeenCalledWith({
      userIds: [userId, 'member-1', 'member-2'],
      actorId: userId, // notify tự bỏ người thực hiện
      type: NotificationType.MEETING_SCHEDULED,
      roomId,
      // 07:00Z = 14:00 giờ Việt Nam
      text: 'Phòng "Software Engineering" có lịch họp "Họp tiến độ tuần 5" lúc 14:00 22/06',
    });
  });

  it('lịch bắt đầu trong vòng 15 phút → đánh dấu đã nhắc (thông báo tạo lịch là đủ)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-06-22T06:50:00Z'));
    const { service, scheduleModel } = build();

    await service.create(userId, roomId, validDto);

    expect(scheduleModel.create.mock.calls[0][0].remindedAt).toEqual(new Date('2030-06-22T06:50:00Z'));
  });

  it('lịch còn xa → chưa đánh dấu nhắc', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-06-01T00:00:00Z'));
    const { service, scheduleModel } = build();

    await service.create(userId, roomId, validDto);

    expect(scheduleModel.create.mock.calls[0][0].remindedAt).toBeNull();
  });

  it('gửi thông báo lỗi → vẫn tạo lịch thành công', async () => {
    const { service, access } = build();
    access.listMemberIds.mockRejectedValue(new Error('mongo down'));

    await expect(service.create(userId, roomId, validDto)).resolves.toMatchObject({ id: scheduleId });
  });
});

describe('MeetingSchedulesService.listByRoom', () => {
  it('thành viên xem được lịch chưa kết thúc của phòng, sớm nhất trước', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-06-01T00:00:00Z'));
    const { service, scheduleModel, access } = build();

    const res = await service.listByRoom(userId, roomId);

    expect(access.assertRoomAccess).toHaveBeenCalledWith(userId, roomId);
    const filter = scheduleModel.find.mock.calls[0][0];
    expect(filter.roomId).toBe(roomId);
    expect(filter.endsAt.$gt.toISOString()).toBe('2030-06-01T00:00:00.000Z');
    const chain = scheduleModel.find.mock.results[0].value;
    expect(chain.sort).toHaveBeenCalledWith({ scheduledAt: 1 });
    expect(res.items[0]).toMatchObject({ id: scheduleId, durationMinutes: 45, roomName: 'Software Engineering' });
  });

  it('không phải thành viên → lỗi quyền, không đọc lịch', async () => {
    const { service, scheduleModel, access } = build();
    access.assertRoomAccess.mockRejectedValue(new ForbiddenException());

    await expect(service.listByRoom(userId, roomId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(scheduleModel.find).not.toHaveBeenCalled();
  });
});

describe('MeetingSchedulesService.listUpcoming', () => {
  it('chỉ lấy lịch ở các phòng còn hoạt động mà user là thành viên, tối đa 5', async () => {
    const { service, scheduleModel, roomModel, memberModel } = build();

    const res = await service.listUpcoming(userId);

    expect(memberModel.find.mock.calls[0][0]).toEqual({ userId });
    const roomFilter = roomModel.find.mock.calls[0][0];
    expect(roomFilter).toMatchObject({ status: RoomStatus.ACTIVE, deletedAt: null });
    expect(roomFilter._id.$in.map(String)).toEqual([roomId]);
    const scheduleFilter = scheduleModel.find.mock.calls[0][0];
    expect(scheduleFilter.roomId.$in.map(String)).toEqual([roomId]);
    expect(scheduleModel.find.mock.results[0].value.limit).toHaveBeenCalledWith(5);
    expect(res.items[0]).toMatchObject({ id: scheduleId, roomName: 'Software Engineering', memberCount: 8 });
  });

  it('không thuộc phòng nào còn hoạt động → danh sách rỗng, không đọc lịch', async () => {
    const { service, scheduleModel, roomModel } = build();
    roomModel.find = q([]);

    const res = await service.listUpcoming(userId);

    expect(res.items).toEqual([]);
    expect(scheduleModel.find).not.toHaveBeenCalled();
  });
});

describe('MeetingSchedulesService.remove', () => {
  it('HOST của phòng chứa lịch → xoá', async () => {
    const { service, scheduleModel, access } = build();

    await service.remove(userId, scheduleId);

    expect(access.assertRoomPermission).toHaveBeenCalledWith(userId, roomId, RoomAction.MANAGE_MEETING);
    expect(scheduleModel.deleteOne).toHaveBeenCalledWith({ _id: scheduleId });
  });

  it('huỷ xong → báo cho thành viên phòng', async () => {
    const { service, notifications } = build();

    await service.remove(userId, scheduleId);

    expect(notifications.notify).toHaveBeenCalledWith({
      userIds: [userId, 'member-1', 'member-2'],
      actorId: userId,
      type: NotificationType.MEETING_SCHEDULE_CANCELLED,
      roomId,
      text: 'Lịch họp "Họp tiến độ tuần 5" lúc 14:00 22/06 của phòng "Software Engineering" đã bị huỷ',
    });
  });

  it('không phải HOST → lỗi quyền, không xoá', async () => {
    const { service, scheduleModel, access } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.remove(userId, scheduleId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(scheduleModel.deleteOne).not.toHaveBeenCalled();
  });

  it('scheduleId không hợp lệ → 400', async () => {
    const { service } = build();
    await expect(service.remove(userId, 'abc')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('không tìm thấy lịch → 404', async () => {
    const { service, scheduleModel } = build();
    scheduleModel.findById = q(null);

    await expect(service.remove(userId, scheduleId)).rejects.toBeInstanceOf(NotFoundException);
    expect(scheduleModel.deleteOne).not.toHaveBeenCalled();
  });
});

describe('MeetingSchedulesService.sendReminders', () => {
  it('nhận từng lịch sắp tới bằng findOneAndUpdate (1 instance / lịch) rồi nhắc mọi thành viên, kể cả HOST', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-06-22T06:46:00Z'));
    const { service, scheduleModel, notifications } = build();
    // Lần 1 nhận được 1 lịch, lần 2 hết lịch
    scheduleModel.findOneAndUpdate = vi
      .fn()
      .mockReturnValueOnce(query(fakeSchedule()))
      .mockReturnValueOnce(query(null));

    await service.sendReminders();

    const [filter, update] = scheduleModel.findOneAndUpdate.mock.calls[0];
    expect(filter.remindedAt).toBeNull();
    expect(filter.scheduledAt.$gt).toEqual(new Date('2030-06-22T06:46:00Z'));
    expect(filter.scheduledAt.$lte).toEqual(new Date('2030-06-22T07:01:00Z'));
    expect(update).toEqual({ $set: { remindedAt: new Date('2030-06-22T06:46:00Z') } });
    expect(notifications.notify).toHaveBeenCalledWith({
      userIds: [userId, 'member-1', 'member-2'],
      actorId: null,
      type: NotificationType.MEETING_REMINDER,
      roomId,
      text: 'Sắp tới giờ họp "Họp tiến độ tuần 5" của phòng "Software Engineering" — bắt đầu lúc 14:00',
    });
  });

  it('phòng đã giải tán → không nhắc', async () => {
    const { service, scheduleModel, roomModel, notifications } = build();
    scheduleModel.findOneAndUpdate = vi
      .fn()
      .mockReturnValueOnce(query(fakeSchedule()))
      .mockReturnValueOnce(query(null));
    roomModel.findOne = q(null);

    await service.sendReminders();

    expect(notifications.notify).not.toHaveBeenCalled();
  });

  it('không có lịch nào tới giờ nhắc → không gửi gì', async () => {
    const { service, notifications } = build();

    await service.sendReminders();

    expect(notifications.notify).not.toHaveBeenCalled();
  });
});
