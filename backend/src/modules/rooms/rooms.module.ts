import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PassportModule } from '@nestjs/passport';
import { Room, RoomSchema } from './schemas/room.schema.js';
import { File, FileSchema } from './schemas/file.schema.js';
import { RoomRequest, RoomRequestSchema } from './schemas/room-request.schema.js';
import { RoomMember, RoomMemberSchema } from '../room-members/schemas/room-member.schema.js';
import { RoomMembersModule } from '../room-members/room-members.module.js';
import { MeetingsModule } from '../meetings/meetings.module.js';
import { User, UserSchema } from '../users/schemas/user.schema.js';
import { UsersModule } from '../users/users.module.js';
import { RoomsController } from './rooms.controller.js';
import { RoomsService } from './rooms.service.js';
import { RoomNotifier } from './room-notifier.service.js';
import { MembershipRequestsService } from './membership-requests.service.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Room.name, schema: RoomSchema },
      { name: File.name, schema: FileSchema },
      { name: RoomMember.name, schema: RoomMemberSchema },
      // Tìm user theo email khi HOST thêm thành viên
      { name: User.name, schema: UserSchema },
      // Yêu cầu vào phòng / lời mời đang chờ (spec membership §2.1)
      { name: RoomRequest.name, schema: RoomRequestSchema },
    ]),
    UsersModule,
    // Lấy RoomAccessService để kiểm quyền
    RoomMembersModule,
    // MeetingsService: kick / rời / giải tán ảnh hưởng meeting đang diễn ra
    MeetingsModule,
    RealtimeModule,
    // Chuông thông báo: được thêm / có người vào / bị kick / giải tán
    NotificationsModule,
    // JwtAuthGuard cần AuthModuleOptions trong module dùng nó: Nest 12 không kế thừa @Optional()
    // của AuthGuard('jwt') sang lớp con → thiếu dòng này app không khởi động được
    PassportModule.register({ session: false }),
  ],
  controllers: [RoomsController],
  providers: [RoomsService, RoomNotifier, MembershipRequestsService],
})
export class RoomsModule {}
