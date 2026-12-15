import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RedisService } from '../../common/services/redis.service.js';
import { RealtimePublisher } from '../realtime/realtime-publisher.service.js';
import { NotificationType } from '../../shared/enums.js';

// Giữ 20 thông báo mới nhất, hết hạn sau 7 ngày không có thông báo mới (spec notification §3)
const NOTIFICATION_LIMIT = 20;
const NOTIFICATION_TTL_SECONDS = 7 * 24 * 3600;
const listKey = (userId: string) => `notifications:${userId}`;
const readAtKey = (userId: string) => `notifications:${userId}:readAt`;

export type NotificationItem = {
  id: string;
  type: NotificationType;
  roomId: string;
  text: string;
  createdAt: string; // ISO — so sánh chuỗi được với readAt vì cùng định dạng
};

// Dữ liệu đọc từ Redis cũng phải kiểm (ràng buộc 3) — phần tử hỏng thì bỏ qua
function parseItem(raw: string): NotificationItem | null {
  try {
    const item = JSON.parse(raw);
    const ok =
      typeof item?.id === 'string' &&
      Object.values(NotificationType).includes(item.type) &&
      typeof item.roomId === 'string' &&
      typeof item.text === 'string' &&
      typeof item.createdAt === 'string';
    return ok ? item : null;
  } catch {
    return null;
  }
}

// Thông báo ở chuông — lưu Redis (không thêm collection Mongo), đẩy realtime qua kênh user:{id}.
// Người offline vẫn thấy vì đọc lại từ Redis khi họ mở web
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private redis: RedisService,
    private realtime: RealtimePublisher,
  ) {}

  // KHÔNG BAO GIỜ ném — gọi sau khi thao tác chính đã ghi DB xong, lỗi chỉ ghi log.
  // Không gửi cho chính người thực hiện (actorId)
  async notify(input: {
    userIds: string[];
    actorId: string | null;
    type: NotificationType;
    roomId: string;
    text: string;
  }) {
    const userIds = input.userIds.filter((id) => id !== input.actorId);
    if (userIds.length === 0) return;

    const notification: NotificationItem = {
      id: randomUUID(),
      type: input.type,
      roomId: input.roomId,
      text: input.text,
      createdAt: new Date().toISOString(),
    };
    try {
      const json = JSON.stringify(notification);
      // Ghi cho mọi người nhận, kể cả đang offline — họ mở web sau sẽ GET thấy
      for (const userId of userIds) {
        await this.redis.lpush(listKey(userId), json);
        await this.redis.ltrim(listKey(userId), 0, NOTIFICATION_LIMIT - 1);
        await this.redis.expire(listKey(userId), NOTIFICATION_TTL_SECONDS);
      }
      // Người đang online nhận ngay
      this.realtime.publishNotification({ actorId: input.actorId, roomId: input.roomId, userIds, notification });
    } catch (err) {
      this.logger.error(`Không gửi được thông báo ${input.type} của room ${input.roomId}: ${err}`);
    }
  }

  // GET /notifications — mới nhất trước; chưa đọc = tạo sau mốc readAt
  async list(userId: string) {
    const raw = await this.redis.lrange(listKey(userId), 0, NOTIFICATION_LIMIT - 1);
    const items = raw.map(parseItem).filter((item): item is NotificationItem => item !== null);
    const readAt = await this.redis.get(readAtKey(userId));
    const unreadCount = items.filter((item) => !readAt || item.createdAt > readAt).length;
    return { items, unreadCount };
  }

  // POST /notifications/read — mở chuông = đã đọc hết
  async markRead(userId: string) {
    await this.redis.set(readAtKey(userId), new Date().toISOString(), NOTIFICATION_TTL_SECONDS);
  }
}
