import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
// Connection chỉ dùng làm kiểu (token do @InjectConnection lo): mongoose là CJS, Node ESM không thấy named export Connection
import type { Connection } from 'mongoose';
import { Model, Types } from 'mongoose';
import { RoomRequest, REQUEST_TTL_SECONDS } from './schemas/room-request.schema.js';
import type { RoomRequestDocument } from './schemas/room-request.schema.js';
import { Room } from './schemas/room.schema.js';
import type { RoomDocument } from './schemas/room.schema.js';
import { RoomMember } from '../room-members/schemas/room-member.schema.js';
import type { RoomMemberDocument } from '../room-members/schemas/room-member.schema.js';
import { User } from '../users/schemas/user.schema.js';
import type { UserDocument } from '../users/schemas/user.schema.js';
import { RoomAccessService } from '../room-members/room-access.service.js';
import { RoomNotifier } from './room-notifier.service.js';
import { UsersService } from '../users/users.service.js';
import { NotificationType, RoomRequestType, RoomRole, RoomStatus } from '../../shared/enums.js';
import { RoomAction } from '../../shared/permissions.js';

// Giới hạn (spec membership §2.2)
export const MAX_ROOM_MEMBERS = 50;
export const MAX_PENDING_REQUESTS = 50;
export const MAX_PENDING_INVITES = 50;

const NOT_FOUND_MESSAGE = 'Yêu cầu không còn tồn tại hoặc đã hết hạn';

const ALREADY_INVITED_MESSAGE = 'Đã mời người này, đang chờ chấp nhận';

// room_requests sau populate — userId / roomId = null nếu user / phòng đã bị xoá
type PopulatedRequest = {
  userId: {
    _id: unknown;
    email?: string;
    displayName?: string;
    avatarUrl?: string | null;
    avatarObjectKey?: string | null;
  } | null;
  type: RoomRequestType;
  createdAt: Date;
};
type PopulatedInvitation = {
  roomId: { _id: unknown; name: string; status: RoomStatus; deletedAt?: Date | null } | null;
  invitedBy: { displayName?: string } | null;
  createdAt: Date;
};

// Lỗi trùng unique index của Mongo
export function isDuplicateKey(err: unknown): boolean {
  return (err as { code?: number })?.code === 11000;
}

// Bản ghi tạo trước mốc này coi như đã hết hạn: TTL monitor của Mongo xoá trễ tới ~60 s (spec §3)
function cutoff(): Date {
  return new Date(Date.now() - REQUEST_TTL_SECONDS * 1000);
}

function assertObjectId(value: string, field: string) {
  if (!Types.ObjectId.isValid(value)) {
    throw new BadRequestException(`${field} không hợp lệ`);
  }
}

// Ném trong callback transaction khi người đó đã là thành viên → transaction abort, xử lý ở ngoài
class AlreadyMemberError extends Error {}

type ClaimedRequest = { invitedBy?: Types.ObjectId | null };

// Yêu cầu vào phòng (nhập mã / link) và lời mời của HOST (spec membership).
// Mọi lần thêm thành viên đi qua admit() — một transaction duy nhất.
@Injectable()
export class MembershipRequestsService {
  constructor(
    @InjectModel(RoomRequest.name) private requestModel: Model<RoomRequestDocument>,
    @InjectModel(Room.name) private roomModel: Model<RoomDocument>,
    @InjectModel(RoomMember.name) private memberModel: Model<RoomMemberDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectConnection() private connection: Connection,
    private access: RoomAccessService,
    private notifier: RoomNotifier,
    // Ký URL avatar đã upload (avatarObjectKey), giống listMembers
    private usersService: UsersService,
  ) {}

  // Gọi từ RoomsService.joinRoom khi người nhập mã CHƯA là thành viên (spec §3.1)
  async requestToJoin(userId: string, roomId: string, ownerId: string): Promise<'PENDING' | 'JOINED'> {
    const existing = await this.findPending(roomId, userId);
    // Đã được mời → hai bên đã đồng ý
    if (existing?.type === RoomRequestType.INVITE) return this.joinByInvitation(userId, roomId);
    // Đang chờ duyệt: trả PENDING, KHÔNG đặt lại createdAt (không gia hạn mãi được)
    if (existing) return 'PENDING';

    await this.assertPendingLimit(
      roomId,
      RoomRequestType.REQUEST,
      MAX_PENDING_REQUESTS,
      'Phòng đang có quá nhiều yêu cầu chờ duyệt',
    );
    const created = await this.insertPending(roomId, userId, RoomRequestType.REQUEST, null);
    // HOST vừa mời đúng lúc mình nhập mã (unique index chặn 1 bên) → hai bên đã đồng ý
    if (created.type === RoomRequestType.INVITE) return this.joinByInvitation(userId, roomId);
    if (created.inserted) {
      this.notifier.roomChangedTo(roomId, userId, [ownerId]);
      await this.notifier.send({
        roomId,
        actorId: userId,
        userIds: [ownerId],
        type: NotificationType.JOIN_REQUESTED,
        text: (roomName, actorName) => `${actorName} xin vào phòng "${roomName}"`,
      });
    }
    return 'PENDING';
  }

  // POST /rooms/:roomId/invitations — HOST mời người đã có tài khoản bằng email (spec §3.2)
  async invite(hostId: string, roomId: string, email: string) {
    await this.access.assertRoomPermission(hostId, roomId, RoomAction.ADD_MEMBER);

    const user = await this.userModel.findOne({ email }).lean().exec();
    if (!user) {
      throw new NotFoundException('Email này chưa đăng ký tài khoản');
    }
    const userId = String(user._id);

    const member = await this.memberModel.findOne({ roomId, userId }).lean().exec();
    if (member) {
      throw new ConflictException('Người này đã ở trong phòng');
    }

    const existing = await this.findPending(roomId, userId);
    // Người đó đang xin vào → hai bên đã đồng ý, duyệt luôn
    if (existing?.type === RoomRequestType.REQUEST) return this.approveFor(hostId, roomId, userId);
    if (existing) {
      throw new ConflictException(ALREADY_INVITED_MESSAGE);
    }

    await this.assertPendingLimit(
      roomId,
      RoomRequestType.INVITE,
      MAX_PENDING_INVITES,
      'Phòng đang có quá nhiều lời mời chờ chấp nhận',
    );
    const created = await this.insertPending(roomId, userId, RoomRequestType.INVITE, hostId);
    // Người đó vừa nhập mã đúng lúc HOST mời → duyệt luôn
    if (created.type === RoomRequestType.REQUEST) return this.approveFor(hostId, roomId, userId);
    if (!created.inserted) {
      throw new ConflictException(ALREADY_INVITED_MESSAGE);
    }

    this.notifier.roomChangedTo(roomId, hostId, [userId]);
    await this.notifier.send({
      roomId,
      actorId: hostId,
      userIds: [userId],
      type: NotificationType.INVITED,
      text: (roomName, actorName) => `${actorName} mời bạn vào phòng "${roomName}"`,
    });
    return { status: 'INVITED' as const };
  }

  // GET /rooms/:roomId/requests — HOST xem yêu cầu + lời mời còn hạn, mới trước
  async listRoomRequests(hostId: string, roomId: string) {
    await this.access.assertRoomPermission(hostId, roomId, RoomAction.ADD_MEMBER);
    const rows = await this.requestModel
      .find({ roomId, createdAt: { $gt: cutoff() } })
      .sort({ createdAt: -1 })
      .limit(MAX_PENDING_REQUESTS + MAX_PENDING_INVITES)
      .populate('userId', 'email displayName avatarUrl +avatarObjectKey')
      .lean()
      .exec();
    const items = (rows as unknown as PopulatedRequest[]).filter((row) => row.userId !== null);
    const avatarUrls = await this.usersService.resolveAvatarUrls(items.map((row) => row.userId!));
    return {
      items: items.map((row, index) => ({
        userId: String(row.userId!._id),
        type: row.type,
        displayName: row.userId!.displayName ?? '',
        email: row.userId!.email ?? '',
        avatarUrl: avatarUrls[index],
        createdAt: row.createdAt,
      })),
    };
  }

  // GET /rooms/invitations — lời mời còn hạn của tôi, chỉ phòng còn hoạt động
  async listMyInvitations(userId: string) {
    const rows = await this.requestModel
      .find({ userId, type: RoomRequestType.INVITE, createdAt: { $gt: cutoff() } })
      .sort({ createdAt: -1 })
      .limit(MAX_PENDING_INVITES)
      .populate('roomId', 'name status deletedAt')
      .populate('invitedBy', 'displayName')
      .lean()
      .exec();
    return {
      items: (rows as unknown as PopulatedInvitation[])
        .filter((row) => row.roomId !== null && row.roomId.status === RoomStatus.ACTIVE && !row.roomId.deletedAt)
        .map((row) => ({
          roomId: String(row.roomId!._id),
          roomName: row.roomId!.name,
          invitedByName: row.invitedBy?.displayName ?? '',
          createdAt: row.createdAt,
        })),
    };
  }

  // POST /rooms/:roomId/requests/:userId/approve — HOST duyệt yêu cầu vào phòng
  async approveRequest(hostId: string, roomId: string, targetUserId: string) {
    assertObjectId(targetUserId, 'userId');
    await this.access.assertRoomPermission(hostId, roomId, RoomAction.ADD_MEMBER);
    await this.approveFor(hostId, roomId, targetUserId);
  }

  // DELETE /rooms/:roomId/requests/:userId — HOST từ chối yêu cầu hoặc hủy lời mời.
  // Chỉ xoá 1 document → không cần transaction; findOneAndDelete vẫn bảo đảm chỉ 1 bên xử lý
  async removeRequest(hostId: string, roomId: string, targetUserId: string) {
    assertObjectId(targetUserId, 'userId');
    await this.access.assertRoomPermission(hostId, roomId, RoomAction.ADD_MEMBER);
    const removed = await this.requestModel
      .findOneAndDelete({ roomId, userId: targetUserId, createdAt: { $gt: cutoff() } })
      .lean()
      .exec();
    if (!removed) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    // Người xin vào / người được mời tải lại trang /rooms của họ
    this.notifier.roomChangedTo(roomId, hostId, [targetUserId]);
    if (removed.type === RoomRequestType.REQUEST) {
      await this.notifier.send({
        roomId,
        actorId: hostId,
        userIds: [targetUserId],
        type: NotificationType.JOIN_DECLINED,
        text: (roomName) => `Yêu cầu vào phòng "${roomName}" bị từ chối`,
      });
    }
  }

  // POST /rooms/:roomId/invitations/accept — chính người được mời
  async acceptInvitation(userId: string, roomId: string) {
    assertObjectId(roomId, 'roomId');
    await this.joinByInvitation(userId, roomId);
  }

  // DELETE /rooms/:roomId/invitations/me — người được mời từ chối
  async declineInvitation(userId: string, roomId: string) {
    assertObjectId(roomId, 'roomId');
    const removed = await this.requestModel
      .findOneAndDelete({ roomId, userId, type: RoomRequestType.INVITE, createdAt: { $gt: cutoff() } })
      .lean()
      .exec();
    if (!removed) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    // HOST (người mời) tải lại danh sách "Đã mời"
    if (removed.invitedBy) {
      this.notifier.roomChangedTo(roomId, userId, [String(removed.invitedBy)]);
    }
  }

  // Việc đang chờ còn hạn của userId trong phòng (nếu có)
  private findPending(roomId: string, userId: string) {
    return this.requestModel.findOne({ roomId, userId, createdAt: { $gt: cutoff() } }).lean().exec();
  }

  // Chống spam danh sách của HOST (spec §2.2). Đếm rồi mới tạo, không transaction → có thể vượt vài bản ghi
  // khi nhiều người gửi cùng lúc: chấp nhận, đây không phải bất biến dữ liệu (spec §3.1)
  private async assertPendingLimit(roomId: string, type: RoomRequestType, max: number, message: string) {
    const count = await this.requestModel.countDocuments({ roomId, type, createdAt: { $gt: cutoff() } }).exec();
    if (count >= max) {
      throw new ConflictException(message);
    }
  }

  // Tạo bản ghi chờ. Trùng unique {roomId, userId}:
  //  - bản ghi hết hạn chưa bị TTL xoá → ghi đè bằng bản mới;
  //  - còn hạn → trả loại đang có để nơi gọi quyết định (spec §3.1)
  private async insertPending(
    roomId: string,
    userId: string,
    type: RoomRequestType,
    invitedBy: string | null,
  ): Promise<{ inserted: boolean; type: RoomRequestType }> {
    try {
      await this.requestModel.create({ roomId, userId, type, invitedBy });
      return { inserted: true, type };
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
    }
    const overwritten = await this.requestModel
      .updateOne(
        { roomId, userId, createdAt: { $lte: cutoff() } },
        { $set: { type, invitedBy, createdAt: new Date() } },
      )
      .exec();
    if (overwritten.modifiedCount === 1) {
      return { inserted: true, type };
    }
    // Bản ghi đang có vừa bị xử lý giữa hai lệnh → coi như cùng loại mình gửi; lần gọi sau sẽ tạo lại
    const current = await this.findPending(roomId, userId);
    return { inserted: false, type: current?.type ?? type };
  }

  // Duyệt REQUEST của userId: HOST bấm duyệt, hoặc HOST mời người đang xin vào
  private async approveFor(hostId: string, roomId: string, userId: string) {
    const request = await this.admit(roomId, userId, RoomRequestType.REQUEST);
    if (request) {
      await this.notifier.roomChanged(roomId, hostId);
      await this.notifier.send({
        roomId,
        actorId: hostId,
        userIds: [userId],
        type: NotificationType.JOIN_APPROVED,
        text: (roomName) => `Bạn đã được duyệt vào phòng "${roomName}"`,
      });
    }
    return { status: 'JOINED' as const };
  }

  // Nhận INVITE của userId: người được mời bấm chấp nhận, hoặc nhập mã khi đã được mời
  private async joinByInvitation(userId: string, roomId: string) {
    const request = await this.admit(roomId, userId, RoomRequestType.INVITE);
    if (request) {
      await this.notifier.roomChanged(roomId, userId);
      await this.notifier.send({
        roomId,
        actorId: userId,
        userIds: request.invitedBy ? [String(request.invitedBy)] : [],
        type: NotificationType.INVITE_ACCEPTED,
        text: (roomName, actorName) => `${actorName} đã chấp nhận lời mời vào phòng "${roomName}"`,
      });
    }
    return 'JOINED' as const;
  }

  // Transaction "thành thành viên" (spec §3.4): claim bản ghi chờ → giữ chỗ → tạo member.
  // Bất kỳ bước nào lỗi → abort, bản ghi chờ còn nguyên. Side effect do nơi gọi làm SAU khi hàm này trả về.
  // Trả bản ghi đã claim; null nếu người đó đã là thành viên (không có gì để báo).
  private async admit(roomId: string, userId: string, type: RoomRequestType): Promise<ClaimedRequest | null> {
    try {
      return await this.connection.transaction(async (session) => {
        // 1. Claim: ai xoá được thì người đó xử lý — 2 tab / 2 instance bấm cùng lúc chỉ 1 bên qua
        const request = await this.requestModel
          .findOneAndDelete({ roomId, userId, type, createdAt: { $gt: cutoff() } }, { session })
          .lean()
          .exec();
        if (!request) {
          throw new NotFoundException(NOT_FOUND_MESSAGE);
        }

        // 2. Giữ chỗ: điều kiện ACTIVE + còn chỗ nằm ngay trong lệnh ghi → 2 transaction tranh chỗ cuối,
        //    hoặc đụng lệnh giải tán, bị Mongo tuần tự hoá bằng write conflict (spec §3.5, §3.6)
        const seat = await this.roomModel
          .updateOne(
            { _id: roomId, status: RoomStatus.ACTIVE, deletedAt: null, memberCount: { $lt: MAX_ROOM_MEMBERS } },
            { $inc: { memberCount: 1 } },
            { session },
          )
          .exec();
        if (seat.modifiedCount !== 1) {
          const room = await this.roomModel.findById(roomId, 'status deletedAt', { session }).lean().exec();
          const active = room?.status === RoomStatus.ACTIVE && !room.deletedAt;
          throw new ConflictException(
            active ? `Phòng đã đủ ${MAX_ROOM_MEMBERS} thành viên` : 'Phòng không còn hoạt động',
          );
        }

        // 3. Tạo thành viên. Trùng unique {roomId, userId} = đã vào bằng đường khác
        try {
          await this.memberModel.create(
            [{ roomId, userId, role: RoomRole.MEMBER, invitedBy: request.invitedBy ?? null }],
            { session },
          );
        } catch (err) {
          if (isDuplicateKey(err)) throw new AlreadyMemberError();
          throw err;
        }
        return request;
      });
    } catch (err) {
      if (!(err instanceof AlreadyMemberError)) throw err;
      // Transaction đã abort (bản ghi chờ được trả lại) → xoá nó, coi như đã vào (spec §3.4 bước 3)
      await this.requestModel.deleteOne({ roomId, userId }).exec();
      return null;
    }
  }
}
