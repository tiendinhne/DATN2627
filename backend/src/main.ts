import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import { AppModule } from './app.module.js';
import { DRAIN_MS, ShutdownService } from './modules/health/shutdown.service.js';

class RedisIoAdapter extends IoAdapter {
  private adapterConstructor: ReturnType<typeof createAdapter>;

  async connectToRedis(): Promise<void> {
    const pubClient = createClient({ url: process.env.REDIS_URL || 'redis://redis:6379' });
    const subClient = pubClient.duplicate();

    await Promise.all([pubClient.connect(), subClient.connect()]);

    this.adapterConstructor = createAdapter(pubClient, subClient);
  }

  createIOServer(port: number, options?: any) {
    const server = super.createIOServer(port, options);
    server.adapter(this.adapterConstructor);
    return server;
  }
}

async function bootstrap() {
  // rawBody: giữ body gốc để verify chữ ký webhook LiveKit (spec §4.4)
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  // LiveKit gửi webhook với Content-Type application/webhook+json — parser JSON mặc định bỏ qua loại này.
  // Phải liệt kê cả application/json: thấy đã có middleware tên "jsonParser" thì Nest KHÔNG đăng ký
  // parser JSON mặc định nữa (ExpressAdapter.registerParserMiddleware) → thiếu dòng này mọi REST mất body
  app.useBodyParser('json', { type: ['application/json', 'application/webhook+json'] });

  app.enableCors({
    origin: (process.env.FRONTEND_URL || 'http://localhost:3000').split(','),
    credentials: true,
  });

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

  const redisIoAdapter = new RedisIoAdapter(app);
  await redisIoAdapter.connectToRedis();
  app.useWebSocketAdapter(redisIoAdapter);

  const port = process.env.PORT || 3001;
  // Nghe đúng cổng PORT (Render đặt PORT; dev .env = 3001)
  await app.listen(port, '0.0.0.0');
  console.log(`Backend is running on: ${await app.getUrl()}`);
  console.log(`WebSocket server listening on port ${port}`);

  // §7.6 Graceful shutdown. Tự bắt SIGTERM, KHÔNG dùng enableShutdownHooks: Nest gọi onModuleDestroy (đóng Redis)
  // TRƯỚC beforeApplicationShutdown → phải rút kết nối xong (Redis vẫn chạy) rồi mới app.close().
  // process.exit: client pub/sub của Redis adapter (tạo ở trên) không do Nest đóng, còn mở thì process không thoát.
  // once: SIGTERM lần 2 không còn listener → Node mặc định tắt ngay (cố ý, để có đường tắt khẩn).
  process.once('SIGTERM', () => {
    console.log(`SIGTERM: đang rút kết nối ${DRAIN_MS} ms trước khi tắt`);
    let exitCode = 0;
    void app
      .get(ShutdownService)
      .drain()
      .then(() => app.close())
      .catch((err) => {
        // Lỗi khi tắt không được che thành "thoát thành công"
        exitCode = 1;
        console.error('Lỗi khi tắt backend:', err);
      })
      .finally(() => process.exit(exitCode));
  });
}
bootstrap();
