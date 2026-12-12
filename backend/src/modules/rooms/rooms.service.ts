import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
// Connection chỉ dùng làm kiểu (token do @InjectConnection lo): mongoose là CJS, Node ESM không thấy named export Connection
import type { Connection } from 'mongoose';
import { Model, Types } from 'mongoose';
import { randomInt } from 'node:crypto';
import { Room } from './schemas/room.schema.js';
import type { RoomDocument } from './schemas/room.schema.js';
import { RoomRequest } from './schemas/room-request.schema.js';
import type { RoomRequestDocument } from './schemas/room-request.schema.js';
import { RoomMember } from '../room-members/schemas/room-member.schema.js';
import type { RoomMemberDocument } from '../room-members/schemas/room-member.schema.js';
import { User } from '../users/schemas/user.schema.js';
import type { UserDocument } from '../users/schemas/user.schema.js';
import { UsersService } from '../users/users.service.js';
import { RoomAccessService } from '../room-members/room-access.service.js';
import { MeetingsService } from '../meetings/meetings.service.js';
import { RedisService } from '../../common/services/redis.service.js';
import { MeetingStatus, NotificationType, RoomRole, RoomStatus } from '../../shared/enums.js';
import { RoomAction } from '../../shared/permissions.js';
import { CreateRoomDto } from './dto/create-room.dto.js';
import { UpdateRoomDto } from './dto/update-room.dto.js';
import { RealtimePublisher } from '../realtime/realtime-publisher.service.js';
import { RoomNotifier } from './room-notifier.service.js';
import { MembershipRequestsService, isDuplicateKey } from './membership-requests.service.js';

// Mã tham gia: 8 ký tự base32, ngẫu nhiên, không tuần tự (§16)
const JOIN_CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const JOIN_CODE_LENGTH = 8;
const JOIN_CODE_MAX_TRIES = 5;

// Chống dò mã: mỗi user tối đa 10 lần nhập mã / 60 giây, đếm trong Redis (§16)
const JOIN_RATE_LIMIT = 10;
const RATE_WINDOW_SECONDS = 60;

export function generateJoinCode(): string {
  let code = '';
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) {
    code += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
  }
  return code;
}

// Room đọc từ Mongo (document hoặc object lean)
type RoomLike = {
  _id: unknown;
  ownerId: unknown;
  name: string;
  description?: string;
  joinCode: string;
  status: RoomStatus;
  memberCount?: number;
  createdAt?: Date;
};

export type RoomResponse = ReturnType<typeof toRoomResponse>;

// room_members sau khi populate('userId', ...) — userId = null nếu user đã bị xoá
type PopulatedMember = {
  userId: {
    _id: unknown;
    email?: string;
    displayName?: string;
    avatarUrl?: string | null;
    avatarObjectKey?: string | null;
  } | null;
  role: RoomRole;
  joinedAt: Date;
};

// Map document → response trả cho client: id thay cho _id (ràng buộc 2)
export function toRoomResponse(room: RoomLike, myRole: RoomRole) {
  return {
    id: String(room._id),
    name: room.name,
    description: room.description ?? '',
    joinCode: room.joinCode,
    ownerId: String(room.ownerId),
    status: room.status,
    memberCount: room.memberCount ?? 0,
    createdAt: room.createdAt,
    myRole,
  };
}

@Injectable()
export class RoomsService {
  private readonly logger = new Logger(RoomsService.name);

  constructor(
    @InjectModel(Room.name) private roomModel: Model<RoomDocument>,
    @InjectModel(RoomMember.name) private memberModel: Model<RoomMemberDocument>,
    private access: RoomAccessService,
    private redis: RedisService,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    // Kick / rời / giải tán ảnh hưởng meeting đang diễn ra (spec meeting §8)
    private meetings: MeetingsService,
    private realtime: RealtimePublisher,
    private usersService: UsersService,
    // room:changed + chuông, dùng chung với MembershipRequestsService
    private notifier: RoomNotifier,
    // Transaction cho mọi thay đổi membership (spec membership §3.5) — Mongo replica set
    @InjectConnection() private connection: Connection,
    @InjectModel(RoomRequest.name) private requestModel: Model<RoomRequestDocument>,
    // Người nhập mã chưa là thành viên → gửi yêu cầu / nhận lời mời (spec membership §3.1)
    private requests: MembershipRequestsService,
  ) {}

  // POST /rooms — người tạo thành HOST
  async createRoom(userId: string, dto: CreateRoomDto) {
    const room = await this.insertRoomWithUniqueCode(userId, dto);
    try {
      await this.memberModel.create({ roomId: room._id, userId, role: RoomRole.HOST });
    } catch (err) {
      // createRoom chưa dùng transaction (ngoài phạm vi spec membership) → tự xoá room để không bỏ lại room không có HOST.
      // Xoá cũng lỗi thì chỉ ghi log roomId mồ côi, vẫn ném lỗi gốc để không mất nguyên nhân.
      await this.roomModel
        .deleteOne({ _id: room._id })
        .exec()
        .catch((delErr) => this.logger.error(`Không xoá được room mồ côi ${String(room._id)}: ${delErr}`));
      throw err;
    }
    return toRoomResponse(room, RoomRole.HOST);
  }

  // POST /rooms/join — thành viên thì vào luôn; chưa là thành viên thì gửi yêu cầu chờ HOST duyệt,
  // hoặc thành thành viên ngay nếu HOST đã mời (spec membership §3.1)
  async joinRoom(userId: string, code: string) {
    await this.checkRateLimit(
      `ratelimit:join:${userId}`,
      JOIN_RATE_LIMIT,
      'Bạn nhập mã quá nhiều lần, vui lòng đợi 1 phút',
    );

    // Sai mã và phòng đã giải tán trả cùng một lỗi → không lộ phòng nào từng tồn tại
    const room = await this.roomModel
      .findOne({ joinCode: code, status: RoomStatus.ACTIVE, deletedAt: null })
      .lean()
      .exec();
    if (!room) {
      throw new NotFoundException('Mã phòng không đúng hoặc phòng không còn hoạt động');
    }

    const member = await this.memberModel.findOne({ roomId: room._id, userId }).lean().exec();
    if (member) {
      return { status: 'JOINED' as const, room: toRoomResponse(room, member.role) };
    }

    const result = await this.requests.requestToJoin(userId, String(room._id), String(room.ownerId));
    if (result === 'PENDING') {
      // Chưa là thành viên: chỉ cho biết tên phòng, không lộ mã / mô tả
      return { status: 'PENDING' as const, room: { id: String(room._id), name: room.name } };
    }
    return {
      status: 'JOINED' as const,
      room: toRoomResponse({ ...room, memberCount: (room.memberCount ?? 0) + 1 }, RoomRole.MEMBER),
    };
  }

  // GET /rooms — phòng của tôi (chỉ phòng ACTIVE), mới tham gia trước
  async listMyRooms(userId: string, page: number, limit: number) {
    const rows = await this.memberModel
      .aggregate([
        // aggregate không tự ép kiểu như find → phải đổi sang ObjectId
        { $match: { userId: new Types.ObjectId(userId) } },
        { $sort: { joinedAt: -1 } },
        { $lookup: { from: 'rooms', localField: 'roomId', foreignField: '_id', as: 'room' } },
        { $unwind: '$room' },
        { $match: { 'room.status': RoomStatus.ACTIVE, 'room.deletedAt': null } },
        { $skip: (page - 1) * limit },
        // Lấy dư 1 bản ghi để biết còn trang sau, khỏi phải đếm tổng
        { $limit: limit + 1 },
        {
          $lookup: {
            from: 'meetings',
            let: { roomId: '$room._id' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ['$roomId', '$$roomId'] },
                      { $eq: ['$status', MeetingStatus.ACTIVE] },
                    ],
                  },
                },
              },
              { $limit: 1 },
            ],
            as: 'activeMeetings',
          },
        },
      ])
      .exec();

    return {
      items: rows.slice(0, limit).map((row) => ({
        ...toRoomResponse(row.room, row.role),
        hasActiveMeeting: Boolean(row.activeMeetings?.length),
      })),
      page,
      limit,
      hasMore: rows.length > limit,
    };
  }

  async searchMyRooms(userId: string, query: string) {
    const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const [matches] = await this.memberModel
      .aggregate([
        { $match: { userId: new Types.ObjectId(userId) } },
        {
          $lookup: {
            from: 'rooms',
            localField: 'roomId',
            foreignField: '_id',
            as: 'room',
          },
        },
        { $unwind: '$room' },
        {
          $match: {
            'room.status': RoomStatus.ACTIVE,
            'room.deletedAt': null,
          },
        },
        {
          $facet: {
            rooms: [
              {
                $match: {
                  'room.name': { $regex: escapedQuery, $options: 'i' },
                },
              },
              { $sort: { 'room.name': 1 } },
              { $limit: 5 },
              { $project: { _id: '$room._id', name: '$room.name' } },
            ],
          },
        },
      ])
      .exec();

    if (!matches) return { rooms: [] };

    return {
      rooms: matches.rooms.map((room: { _id: Types.ObjectId; name: string }) => ({
        id: String(room._id),
        name: room.name,
      })),
    };
  }

  // GET /rooms/:roomId — chỉ thành viên
  async getRoom(userId: string, roomId: string) {
    const member = await this.access.assertRoomAccess(userId, roomId);
    const room = await this.roomModel.findById(roomId).lean().exec();
    if (!room) {
      throw new NotFoundException('Room không tồn tại');
    }
    return toRoomResponse(room, member.role);
  }

  // PATCH /rooms/:roomId — chỉ HOST
  async updateRoom(userId: string, roomId: string, dto: UpdateRoomDto) {
    const member = await this.access.assertRoomPermission(userId, roomId, RoomAction.UPDATE_ROOM);

    // Chỉ $set field thật sự được gửi (tránh ghi đè bằng undefined)
    const update: { name?: string; description?: string } = {};
    if (dto.name !== undefined) update.name = dto.name;
    if (dto.description !== undefined) update.description = dto.description;
    if (Object.keys(update).length === 0) {
      throw new BadRequestException('Cần gửi ít nhất một trường để sửa');
    }

    const room = await this.roomModel
      .findOneAndUpdate({ _id: roomId, status: RoomStatus.ACTIVE }, { $set: update }, { returnDocument: 'after' })
      .lean()
      .exec();
    if (!room) {
      throw new NotFoundException('Room không tồn tại');
    }
    await this.notifier.roomChanged(roomId, userId);
    return toRoomResponse(room, member.role);
  }

  // GET /rooms/:roomId/members — chỉ thành viên, không phân trang (phòng học nhóm nhỏ)
  async listMembers(userId: string, roomId: string) {
    await this.access.assertRoomAccess(userId, roomId);
    const members = (await this.findMembersWithUser(
      roomId,
      'email displayName avatarUrl +avatarObjectKey',
    )).filter((member) => member.userId !== null);
    const avatarUrls = await this.usersService.resolveAvatarUrls(
      members.map((member) => member.userId!),
    );

    return members.map((m, index) => ({
      userId: String(m.userId!._id),
      email: m.userId!.email ?? '',
      displayName: m.userId!.displayName ?? '',
      avatarUrl: avatarUrls[index],
      role: m.role,
      joinedAt: m.joinedAt,
    }));
  }

  // GET /rooms/:roomId/members/search — tìm trong email/username, bỏ user đã ở trong phòng
  async searchUsers(hostId: string, roomId: string, query: string) {
    await this.access.assertRoomPermission(hostId, roomId, RoomAction.ADD_MEMBER);

    const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const existingMembers = await this.memberModel
      .find({ roomId })
      .select('userId')
      .lean()
      .exec();
    const users = await this.userModel
      .find({
        $and: [
          {
            $or: [
              { email: new RegExp(`^${escapedQuery}`, 'i') },
              { username: new RegExp(`^${escapedQuery}`, 'i') },
            ],
          },
          { _id: { $nin: existingMembers.map((member) => member.userId) } },
        ],
      })
      .select('email username displayName avatarUrl +avatarObjectKey')
      .sort({ username: 1 })
      .limit(10)
      .lean()
      .exec();

    const avatarUrls = await this.usersService.resolveAvatarUrls(users);
    return users.map((user, index) => ({
      id: String(user._id),
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: avatarUrls[index],
    }));
  }

  // DELETE /rooms/:roomId/members/:userId — chỉ HOST. Kick = xoá bản ghi, không ban (ADR-020)
  async kickMember(hostId: string, roomId: string, targetUserId: string) {
    if (!Types.ObjectId.isValid(targetUserId)) {
      throw new BadRequestException('userId không hợp lệ');
    }
    await this.access.assertRoomPermission(hostId, roomId, RoomAction.KICK_MEMBER);

    // Phòng chỉ có 1 HOST là chính mình → chặn tự kick cũng là chặn kick HOST.
    // So sánh ObjectId, không so chuỗi: id viết hoa vẫn là cùng một user khi Mongoose query
    if (new Types.ObjectId(targetUserId).equals(hostId)) {
      throw new BadRequestException('Không thể tự mời mình ra khỏi phòng');
    }

    const removed = await this.removeMember(roomId, targetUserId);
    if (!removed) {
      throw new NotFoundException('Người này không có trong phòng');
    }
    // Đưa ra khỏi cuộc gọi đang diễn ra — hàm không ném lỗi, kick vẫn 204
    await this.meetings.removeFromActiveMeeting(roomId, targetUserId);
    await this.realtime.revokeUser(roomId, targetUserId, hostId, 'KICKED');
    // Thành viên còn lại tải lại danh sách (người bị kick đã nhận room:access_revoked)
    await this.notifier.roomChanged(roomId, hostId);
    await this.notifier.send({
      roomId,
      actorId: hostId,
      userIds: [targetUserId],
      type: NotificationType.KICKED,
      text: (roomName) => `Bạn đã bị mời ra khỏi phòng "${roomName}"`,
    });
  }

  // DELETE /rooms/:roomId/members/me — MEMBER tự rời. HOST không rời được, chỉ giải tán (ADR-020)
  async leaveRoom(userId: string, roomId: string) {
    const member = await this.access.assertRoomAccess(userId, roomId);
    if (member.role === RoomRole.HOST) {
      throw new BadRequestException('Host không thể rời phòng, hãy giải tán phòng');
    }
    // Không xoá được (vừa rời/bị kick ở request khác) vẫn coi là đã rời → 204
    await this.removeMember(roomId, userId);
    // Rời phòng thì rời luôn cuộc gọi đang diễn ra
    await this.meetings.removeFromActiveMeeting(roomId, userId);
    await this.realtime.revokeUser(roomId, userId, userId, 'LEFT');
    await this.notifier.roomChanged(roomId, userId);
  }

  // POST /rooms/:roomId/dissolve — chỉ HOST. Giữ room_members làm lịch sử.
  // Sau đó assertRoomAccess trả 404 cho mọi truy cập, join bằng mã cũng 404.
  async dissolveRoom(hostId: string, roomId: string) {
    await this.access.assertRoomPermission(hostId, roomId, RoomAction.DISSOLVE_ROOM);
    // Lọc status ACTIVE: 2 request giải tán cùng lúc thì request sau không ghi đè dissolvedAt
    await this.roomModel
      .updateOne(
        { _id: roomId, status: RoomStatus.ACTIVE },
        { $set: { status: RoomStatus.DISSOLVED, dissolvedAt: new Date() } },
      )
      .exec();
    // Bước đổi status ở trên là chốt chặn: mọi transaction thêm thành viên đòi status ACTIVE trên cùng document
    // → không cần trạng thái DISSOLVING (spec membership §3.5). Yêu cầu / lời mời đang chờ hết ý nghĩa → xoá
    await this.requestModel.deleteMany({ roomId }).exec();
    // Kết thúc meeting đang diễn ra (ROOM_DISSOLVED) + đóng room LiveKit — hàm không ném lỗi
    await this.meetings.endActiveMeetingOfRoom(roomId);
    // room_members được giữ khi giải tán → vẫn lấy được danh sách để báo từng người
    const memberIds = await this.access.listMemberIds(roomId);
    await this.realtime.revokeRoom(roomId, hostId, memberIds);
    await this.notifier.send({
      roomId,
      actorId: hostId,
      userIds: memberIds,
      type: NotificationType.ROOM_DISSOLVED,
      text: (roomName) => `Phòng "${roomName}" đã bị giải tán`,
    });
  }

  // Xoá thành viên + giảm memberCount trong 1 transaction (spec membership §3.5):
  // crash giữa 2 lệnh không làm lệch memberCount — giới hạn 50 thành viên dựa vào con số này.
  // Chỉ giảm khi thật sự xoá được → kick và tự rời cùng lúc không trừ 2 lần
  private async removeMember(roomId: string, userId: string) {
    return this.connection.transaction(async (session) => {
      const result = await this.memberModel.deleteOne({ roomId, userId }, { session }).exec();
      if (result.deletedCount !== 1) {
        return false;
      }
      await this.roomModel.updateOne({ _id: roomId }, { $inc: { memberCount: -1 } }, { session }).exec();
      return true;
    });
  }

  // Thành viên kèm thông tin user. Sort role tăng dần → 'HOST' < 'MEMBER' nên HOST đứng đầu
  private async findMembersWithUser(roomId: string, userFields: string) {
    const members = await this.memberModel
      .find({ roomId })
      .sort({ role: 1, joinedAt: 1 })
      .populate('userId', userFields)
      .lean()
      .exec();
    return members as unknown as PopulatedMember[];
  }

  // Sinh mã và insert; trùng mã (unique index) thì sinh lại, tối đa JOIN_CODE_MAX_TRIES lần
  private async insertRoomWithUniqueCode(userId: string, dto: CreateRoomDto) {
    for (let i = 0; i < JOIN_CODE_MAX_TRIES; i++) {
      try {
        return await this.roomModel.create({
          name: dto.name,
          description: dto.description ?? '',
          ownerId: userId,
          joinCode: generateJoinCode(),
          memberCount: 1,
        });
      } catch (err) {
        if (!isDuplicateKey(err)) throw err;
      }
    }
    throw new InternalServerErrorException('Không sinh được mã phòng, vui lòng thử lại');
  }

  // Đếm số lần gọi trong cửa sổ 60s bằng Redis — đúng cả khi request rơi vào instance khác
  private async checkRateLimit(key: string, limit: number, message: string) {
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, RATE_WINDOW_SECONDS);
    }
    if (count > limit) {
      throw new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}
