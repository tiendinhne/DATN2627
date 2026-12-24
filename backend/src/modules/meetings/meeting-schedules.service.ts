import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model, Types } from 'mongoose';
import { MeetingSchedule } from './schemas/meeting-schedule.schema.js';
import type { MeetingScheduleDocument } from './schemas/meeting-schedule.schema.js';
import { Room } from '../rooms/schemas/room.schema.js';
import type { RoomDocument } from '../rooms/schemas/room.schema.js';
import { RoomMember } from '../room-members/schemas/room-member.schema.js';
import type { RoomMemberDocument } from '../room-members/schemas/room-member.schema.js';
import { RoomAccessService } from '../room-members/room-access.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationType, RoomStatus } from '../../shared/enums.js';
import { RoomAction } from '../../shared/permissions.js';
import { CreateScheduleDto } from './dto/create-schedule.dto.js';

// Số lịch tối đa trả về: tab Cuộc họp của phòng / mục "Cuộc họp sắp tới" ở dashboard
const ROOM_LIMIT = 20;
const UPCOMING_LIMIT = 5;
// Nhắc trước giờ họp bao lâu
const REMIND_BEFORE_MS = 15 * 60 * 1000;

// "14:00 22/06" theo giờ Việt Nam. [phát sinh kỹ thuật] text thông báo tạo sẵn ở backend
// (lưu Redis, trình duyệt hiện nguyên văn) nên phải in theo UTC+7 cố định — giống getMyStats
function formatVietnamTime(date: Date) {
  const vn = new Date(new Date(date).getTime() + 7 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())} ${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}`;
}

type ScheduleLike = {
  _id: unknown;
  roomId: unknown;
  title: string;
  scheduledAt: Date;
  endsAt: Date;
  createdBy: unknown;
};
type RoomInfo = { name?: string; memberCount?: number } | null | undefined;

// Map document → response: id thay cho _id (ràng buộc 2). Kèm tên phòng + số thành viên cho dashboard
function toScheduleResponse(s: ScheduleLike, room: RoomInfo) {
  return {
    id: String(s._id),
    roomId: String(s.roomId),
    roomName: room?.name ?? '',
    memberCount: room?.memberCount ?? 0,
    title: s.title,
    scheduledAt: s.scheduledAt,
    endsAt: s.endsAt,
    durationMinutes: Math.round((new Date(s.endsAt).getTime() - new Date(s.scheduledAt).getTime()) / 60000),
    createdBy: String(s.createdBy),
  };
}

// Lịch hẹn họp [phát triển thêm] — CRUD thuần, chỉ đọc / ghi Mongo (không giữ state trong instance)
@Injectable()
export class MeetingSchedulesService {
  private readonly logger = new Logger(MeetingSchedulesService.name);

  constructor(
    @InjectModel(MeetingSchedule.name) private scheduleModel: Model<MeetingScheduleDocument>,
    @InjectModel(Room.name) private roomModel: Model<RoomDocument>,
    @InjectModel(RoomMember.name) private memberModel: Model<RoomMemberDocument>,
    private access: RoomAccessService,
    private notifications: NotificationsService,
  ) {}

  // POST /rooms/:roomId/schedules — chỉ HOST
  async create(userId: string, roomId: string, dto: CreateScheduleDto) {
    await this.access.assertRoomPermission(userId, roomId, RoomAction.MANAGE_MEETING);

    const scheduledAt = new Date(dto.scheduledAt);
    if (scheduledAt.getTime() <= Date.now()) {
      throw new BadRequestException('Thời gian bắt đầu phải ở tương lai');
    }
    const endsAt = new Date(scheduledAt.getTime() + dto.durationMinutes * 60 * 1000);
    // Bắt đầu trong vòng 15 phút → coi như đã nhắc, thông báo "có lịch mới" là đủ
    const remindedAt = scheduledAt.getTime() - Date.now() <= REMIND_BEFORE_MS ? new Date() : null;

    const schedule = await this.scheduleModel.create({
      roomId,
      title: dto.title,
      scheduledAt,
      endsAt,
      createdBy: userId,
      remindedAt,
    });
    const room = await this.roomModel.findById(roomId).select('name memberCount').lean().exec();
    await this.notifyRoom(
      roomId,
      userId,
      NotificationType.MEETING_SCHEDULED,
      `Phòng "${room?.name ?? ''}" có lịch họp "${dto.title}" lúc ${formatVietnamTime(scheduledAt)}`,
    );
    return toScheduleResponse(schedule, room);
  }

  // GET /rooms/:roomId/schedules — thành viên xem lịch chưa kết thúc của phòng
  async listByRoom(userId: string, roomId: string) {
    await this.access.assertRoomAccess(userId, roomId);

    const room = await this.roomModel.findById(roomId).select('name memberCount').lean().exec();
    const schedules = await this.scheduleModel
      .find({ roomId, endsAt: { $gt: new Date() } })
      .sort({ scheduledAt: 1 })
      .limit(ROOM_LIMIT)
      .lean()
      .exec();
    return { items: schedules.map((s) => toScheduleResponse(s, room)) };
  }

  // GET /schedules/upcoming — lịch sắp tới ở mọi phòng còn hoạt động mà user là thành viên
  async listUpcoming(userId: string) {
    const memberships = await this.memberModel.find({ userId }).select('roomId').lean().exec();
    // Phòng đã giải tán / đã xoá vẫn còn room_members (ADR-020) → lọc lại theo status
    const rooms = await this.roomModel
      .find({ _id: { $in: memberships.map((m) => m.roomId) }, status: RoomStatus.ACTIVE, deletedAt: null })
      .select('name memberCount')
      .lean()
      .exec();
    if (rooms.length === 0) return { items: [] };

    const schedules = await this.scheduleModel
      .find({ roomId: { $in: rooms.map((r) => r._id) }, endsAt: { $gt: new Date() } })
      .sort({ scheduledAt: 1 })
      .limit(UPCOMING_LIMIT)
      .lean()
      .exec();
    return {
      items: schedules.map((s) =>
        toScheduleResponse(s, rooms.find((r) => String(r._id) === String(s.roomId))),
      ),
    };
  }

  // DELETE /schedules/:scheduleId — chỉ HOST của phòng chứa lịch
  async remove(userId: string, scheduleId: string) {
    if (!Types.ObjectId.isValid(scheduleId)) {
      throw new BadRequestException('scheduleId không hợp lệ');
    }
    const schedule = await this.scheduleModel.findById(scheduleId).lean().exec();
    if (!schedule) {
      throw new NotFoundException('Lịch họp không tồn tại');
    }

    const roomId = String(schedule.roomId);
    await this.access.assertRoomPermission(userId, roomId, RoomAction.MANAGE_MEETING);
    await this.scheduleModel.deleteOne({ _id: scheduleId }).exec();

    const room = await this.roomModel.findById(roomId).select('name').lean().exec();
    await this.notifyRoom(
      roomId,
      userId,
      NotificationType.MEETING_SCHEDULE_CANCELLED,
      `Lịch họp "${schedule.title}" lúc ${formatVietnamTime(schedule.scheduledAt)} của phòng "${room?.name ?? ''}" đã bị huỷ`,
    );
  }

  // Mỗi phút: nhắc các lịch sắp bắt đầu trong 15 phút tới.
  // Chạy trên mọi instance; findOneAndUpdate set remindedAt nguyên tử → mỗi lịch chỉ 1 instance nhận (§7.5).
  // Nhận xong mới gửi: lỗi giữa chừng thì lịch đó mất nhắc, không bị nhắc 2 lần
  @Cron('0 * * * * *', { waitForCompletion: true })
  async sendReminders() {
    // Tối đa 20 lịch / lần chạy, còn thì phút sau làm tiếp
    for (let i = 0; i < 20; i++) {
      const now = new Date();
      const schedule = await this.scheduleModel
        .findOneAndUpdate(
          { remindedAt: null, scheduledAt: { $gt: now, $lte: new Date(now.getTime() + REMIND_BEFORE_MS) } },
          { $set: { remindedAt: now } },
          { sort: { scheduledAt: 1 }, timestamps: false },
        )
        .lean()
        .exec();
      if (!schedule) return;

      const roomId = String(schedule.roomId);
      // Phòng đã giải tán / xoá → không nhắc
      const room = await this.roomModel
        .findOne({ _id: roomId, status: RoomStatus.ACTIVE, deletedAt: null })
        .select('name')
        .lean()
        .exec();
      if (!room) continue;
      // actorId null: nhắc cả HOST
      await this.notifyRoom(
        roomId,
        null,
        NotificationType.MEETING_REMINDER,
        `Sắp tới giờ họp "${schedule.title}" của phòng "${room.name}" — bắt đầu lúc ${formatVietnamTime(schedule.scheduledAt).slice(0, 5)}`,
      );
    }
  }

  // Gửi chuông cho mọi thành viên phòng (notify tự bỏ actorId).
  // KHÔNG ném — thao tác chính đã xong, lỗi chỉ ghi log
  private async notifyRoom(roomId: string, actorId: string | null, type: NotificationType, text: string) {
    try {
      const userIds = await this.access.listMemberIds(roomId);
      await this.notifications.notify({ userIds, actorId, type, roomId, text });
    } catch (err) {
      this.logger.error(`Không gửi được thông báo ${type} của room ${roomId}: ${err}`);
    }
  }
}
