import { Controller, Get, HttpException, HttpStatus } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
// Connection chỉ dùng làm kiểu (token do @InjectConnection lo): mongoose là CJS, Node ESM không thấy named export Connection
import type { Connection } from 'mongoose';
import { RedisService } from '../../common/services/redis.service.js';
import { ShutdownService } from './shutdown.service.js';

// Mỗi phép ping tối đa 2 s: Mongo treo thì driver có thể chờ ~30 s, Redis sập thì lệnh xếp hàng chờ kết nối lại
export const PING_TIMEOUT_MS = 2000;

type DependencyStatus = 'up' | 'down';

// Chạy ping, quá hạn hoặc lỗi → 'down'
async function probe(ping: () => Promise<unknown>): Promise<DependencyStatus> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('ping timeout')), PING_TIMEOUT_MS);
  });
  try {
    await Promise.race([ping(), timeout]);
    return 'up';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

// PROJECT_CONTEXT §7.6 — load balancer hỏi instance còn sống / sẵn sàng nhận request chưa.
// Không gắn JwtAuthGuard: load balancer gọi không có token; response chỉ có up / down.
@Controller()
export class HealthController {
  constructor(
    @InjectConnection() private connection: Connection,
    private redis: RedisService,
    private shutdown: ShutdownService,
  ) {}

  // GET /health — liveness: process còn chạy. Không kiểm Mongo / Redis, để Mongo chập chờn
  // không làm load balancer coi mọi instance là chết rồi khởi động lại cả loạt
  @Get('health')
  health() {
    return { status: 'ok' };
  }

  // GET /ready — readiness: Mongo + Redis đều trả lời → 200; một bên lỗi → 503, LB ngừng chuyển request vào
  @Get('ready')
  async ready() {
    // Đang tắt (SIGTERM) → báo LB ngừng chuyển request vào ngay, không cần ping
    if (this.shutdown.isDraining()) {
      throw new HttpException({ status: 'draining' }, HttpStatus.SERVICE_UNAVAILABLE);
    }
    const [mongo, redis] = await Promise.all([
      probe(async () => {
        if (!this.connection.db) throw new Error('mongo chưa kết nối');
        return this.connection.db.admin().ping();
      }),
      probe(() => this.redis.ping()),
    ]);
    if (mongo === 'up' && redis === 'up') return { status: 'ok', mongo, redis };
    throw new HttpException({ status: 'error', mongo, redis }, HttpStatus.SERVICE_UNAVAILABLE);
  }
}
