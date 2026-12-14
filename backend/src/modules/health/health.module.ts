import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { ShutdownService } from './shutdown.service.js';
import { RealtimeModule } from '../realtime/realtime.module.js';

// RedisService từ RedisModule (global), Connection từ MongooseModule.forRoot, RealtimePublisher từ RealtimeModule.
// ShutdownService export để main.ts gọi khi nhận SIGTERM.
@Module({
  imports: [RealtimeModule],
  controllers: [HealthController],
  providers: [ShutdownService],
  exports: [ShutdownService],
})
export class HealthModule {}
