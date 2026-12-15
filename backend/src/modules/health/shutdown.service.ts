import { Injectable } from '@nestjs/common';
import { RealtimePublisher } from '../realtime/realtime-publisher.service.js';

// Thời gian rút kết nối sau SIGTERM (§7.6): đủ cho thao tác đang chạy xong. docker-compose stop_grace_period phải lớn hơn.
export const DRAIN_MS = 10_000;

// §7.6 Graceful shutdown. Cờ draining là trạng thái của CHÍNH process đang tắt (không theo user / room)
// nên không vi phạm ràng buộc stateless.
@Injectable()
export class ShutdownService {
  private draining = false;

  constructor(private publisher: RealtimePublisher) {}

  isDraining() {
    return this.draining;
  }

  // Gọi từ main.ts khi nhận SIGTERM, TRƯỚC app.close(): bật cờ (/ready → 503), báo client, rồi chờ DRAIN_MS
  async drain(): Promise<void> {
    this.draining = true;
    this.publisher.publishServerDraining();
    await new Promise<void>((resolve) => setTimeout(resolve, DRAIN_MS));
  }
}
