import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Room } from './schemas/room.schema.js';
import type { RoomDocument } from './schemas/room.schema.js';
import { User } from '../users/schemas/user.schema.js';
import type { UserDocument } from '../users/schemas/user.schema.js';
import { RoomAccessService } from '../room-members/room-access.service.js';
import { RealtimePublisher } from '../realtime/realtime-publisher.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationType } from '../../shared/enums.js';

// Báo tin SAU KHI thao tác phòng đã ghi DB xong: room:changed (ADR-040) + chuông (ADR-041).
// Dùng chung cho RoomsService và MembershipRequestsService.
// KHÔNG BAO GIỜ ném: thao tác chính đã xong, lỗi báo tin chỉ ghi log (spec room_events §2.1, notification §4)
@Injectable()
export class RoomNotifier {
  private readonly logger = new Logger(RoomNotifier.name);

  constructor(
    @InjectModel(Room.name) private roomModel: Model<RoomDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    private access: RoomAccessService,
    private realtime: RealtimePublisher,
    private notifications: NotificationsService,
  ) {}

  // room:changed tới mọi thành viên phòng — client tự gọi lại REST
  async roomChanged(roomId: string, actorId: string) {
    try {
      const userIds = await this.access.listMemberIds(roomId);
      this.realtime.publishRoomChanged({ actorId, roomId, userIds });
    } catch (err) {
      this.logger.error(`Không báo được room:changed cho room ${roomId}: ${err}`);
    }
  }

  // room:changed tới người cụ thể chưa là thành viên (người xin vào / người được mời) — spec membership §5.2
  roomChangedTo(roomId: string, actorId: string, userIds: string[]) {
    try {
      this.realtime.publishRoomChanged({ actorId, roomId, userIds });
    } catch (err) {
      this.logger.error(`Không báo được room:changed cho room ${roomId}: ${err}`);
    }
  }

  // Thông báo ở chuông: đọc lại tên phòng + tên người thực hiện để ghép câu
  async send(input: {
    roomId: string;
    actorId: string;
    userIds: string[];
    type: NotificationType;
    text: (roomName: string, actorName: string) => string;
  }) {
    try {
      const [room, actor] = await Promise.all([
        this.roomModel.findById(input.roomId).select('name').lean().exec(),
        this.userModel.findById(input.actorId).select('displayName').lean().exec(),
      ]);
      await this.notifications.notify({
        userIds: input.userIds,
        actorId: input.actorId,
        type: input.type,
        roomId: input.roomId,
        text: input.text(room?.name ?? '', actor?.displayName || 'Một thành viên'),
      });
    } catch (err) {
      this.logger.error(`Không gửi được thông báo ${input.type} của room ${input.roomId}: ${err}`);
    }
  }
}
