import { Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { NotificationsService } from './notifications.service.js';

// Chuông thông báo — chỉ đọc / đánh dấu đã đọc của chính mình (userId lấy từ JWT, không nhận từ client)
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private notifications: NotificationsService) {}

  // GET /notifications → { items, unreadCount }, tối đa 20, mới nhất trước
  @Get()
  list(@Req() req: any) {
    return this.notifications.list(req.user.id);
  }

  // POST /notifications/read → 204, mọi thông báo hiện có thành đã đọc
  @Post('read')
  @HttpCode(204)
  markRead(@Req() req: any) {
    return this.notifications.markRead(req.user.id);
  }
}
