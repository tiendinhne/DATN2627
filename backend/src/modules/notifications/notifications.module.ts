import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

// Thông báo ở chuông — lưu Redis (RedisModule global), đẩy qua RealtimePublisher (spec notification)
@Module({
  imports: [
    RealtimeModule,
    // JwtAuthGuard cần AuthModuleOptions trong module dùng nó (bài học Task 10 module room)
    PassportModule.register({ session: false }),
  ],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  // RoomsModule, MeetingsModule gọi notify
  exports: [NotificationsService],
})
export class NotificationsModule {}
