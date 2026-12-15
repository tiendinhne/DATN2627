import { describe, it, expect, vi, afterEach } from 'vitest';
import { HttpException, HttpStatus } from '@nestjs/common';
import { HealthController, PING_TIMEOUT_MS } from './health.controller.js';

// Mongo + Redis giả: mỗi test quyết định ping thành công / lỗi / treo
function build(
  opts: { mongo?: () => Promise<unknown>; redis?: () => Promise<unknown>; noDb?: boolean; draining?: boolean } = {},
) {
  const mongoPing = vi.fn(opts.mongo ?? (async () => ({ ok: 1 })));
  const redisPing = vi.fn(opts.redis ?? (async () => 'PONG'));
  const connection = opts.noDb ? { db: undefined } : { db: { admin: () => ({ ping: mongoPing }) } };
  const redis = { ping: redisPing };
  const shutdown = { isDraining: () => opts.draining ?? false };
  const controller = new HealthController(connection as any, redis as any, shutdown as any);
  return { controller, mongoPing, redisPing };
}

// Bắt HttpException để kiểm status + body
async function readyError(controller: HealthController) {
  try {
    await controller.ready();
  } catch (err) {
    if (err instanceof HttpException) return { status: err.getStatus(), body: err.getResponse() };
    throw err;
  }
  throw new Error('ready() không ném lỗi');
}

afterEach(() => {
  vi.useRealTimers();
});

describe('HealthController', () => {
  it('GET /health: process sống → ok, không đụng Mongo / Redis', () => {
    const { controller, mongoPing, redisPing } = build();

    expect(controller.health()).toEqual({ status: 'ok' });
    expect(mongoPing).not.toHaveBeenCalled();
    expect(redisPing).not.toHaveBeenCalled();
  });

  it('GET /ready: Mongo + Redis đều lên → 200 ok', async () => {
    const { controller, mongoPing, redisPing } = build();

    await expect(controller.ready()).resolves.toEqual({ status: 'ok', mongo: 'up', redis: 'up' });
    expect(mongoPing).toHaveBeenCalledOnce();
    expect(redisPing).toHaveBeenCalledOnce();
  });

  it('GET /ready: Mongo lỗi → 503, chỉ báo up / down', async () => {
    const { controller } = build({ mongo: async () => { throw new Error('mongo down'); } });

    expect(await readyError(controller)).toEqual({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      body: { status: 'error', mongo: 'down', redis: 'up' },
    });
  });

  it('GET /ready: chưa có kết nối Mongo (connection.db rỗng) → mongo down', async () => {
    const { controller } = build({ noDb: true });

    expect(await readyError(controller)).toEqual({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      body: { status: 'error', mongo: 'down', redis: 'up' },
    });
  });

  it('GET /ready: Redis lỗi → 503', async () => {
    const { controller } = build({ redis: async () => { throw new Error('redis down'); } });

    expect(await readyError(controller)).toEqual({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      body: { status: 'error', mongo: 'up', redis: 'down' },
    });
  });

  it('GET /ready: instance đang tắt (SIGTERM) → 503 draining ngay, không ping DB', async () => {
    const { controller, mongoPing, redisPing } = build({ draining: true });

    expect(await readyError(controller)).toEqual({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      body: { status: 'draining' },
    });
    expect(mongoPing).not.toHaveBeenCalled();
    expect(redisPing).not.toHaveBeenCalled();
  });

  it(`GET /ready: ping treo quá ${PING_TIMEOUT_MS} ms → tính là down (Redis sập thì lệnh xếp hàng chờ, không báo lỗi ngay)`, async () => {
    vi.useFakeTimers();
    const { controller } = build({ redis: () => new Promise(() => {}) });

    const pending = readyError(controller);
    await vi.advanceTimersByTimeAsync(PING_TIMEOUT_MS);

    expect(await pending).toEqual({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      body: { status: 'error', mongo: 'up', redis: 'down' },
    });
  });
});
