import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PassportModule } from '@nestjs/passport';
import { Meeting, MeetingSchema } from './schemas/meeting.schema.js';
import { MeetingParticipant, MeetingParticipantSchema } from './schemas/meeting-participant.schema.js';
import { Room, RoomSchema } from '../rooms/schemas/room.schema.js';
import { MeetingSchedule, MeetingScheduleSchema } from './schemas/meeting-schedule.schema.js';
import { RoomMember, RoomMemberSchema } from '../room-members/schemas/room-member.schema.js';
import { MeetingSchedulesController } from './meeting-schedules.controller.js';
import { MeetingSchedulesService } from './meeting-schedules.service.js';
import { RoomMembersModule } from '../room-members/room-members.module.js';
import { WhiteboardModule } from '../whiteboard/whiteboard.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { MeetingsController } from './meetings.controller.js';
import { MediaWebhookController } from './media-webhook.controller.js';
import { MeetingsService } from './meetings.service.js';
import { MEDIA_PORT } from './ports/media.port.js';
import { LivekitMediaAdapter } from './adapters/livekit-media.adapter.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Meeting.name, schema: MeetingSchema },
      { name: MeetingParticipant.name, schema: MeetingParticipantSchema },
      // Room: $inc meetingCount, đọc status khi hệ thống tự kết thúc meeting
      { name: Room.name, schema: RoomSchema },
      // Lịch hẹn họp; RoomMember để tìm các phòng của user (GET /schedules/upcoming)
      { name: MeetingSchedule.name, schema: MeetingScheduleSchema },
      { name: RoomMember.name, schema: RoomMemberSchema },
    ]),
    // RoomAccessService để kiểm quyền
    RoomMembersModule,
    // Lưu bản cuối whiteboard khi kết thúc meeting
    WhiteboardModule,
    // Đóng kênh whiteboard / ép rời kênh khi kick (RealtimePublisher)
    RealtimeModule,
    // Chuông thông báo "buổi học bắt đầu"
    NotificationsModule,
    // JwtAuthGuard cần AuthModuleOptions trong module dùng nó (bài học Task 10 module room)
    PassportModule.register({ session: false }),
  ],
  controllers: [MeetingsController, MediaWebhookController, MeetingSchedulesController],
  // Port "media" cài bằng LiveKit — đổi vendor chỉ đổi useClass (ràng buộc 9)
  providers: [MeetingsService, MeetingSchedulesService, { provide: MEDIA_PORT, useClass: LivekitMediaAdapter }],
  // RoomsService gọi khi kick / rời / giải tán (Task 7)
  exports: [MeetingsService],
})
export class MeetingsModule {}
