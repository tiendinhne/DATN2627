import { describe, it, expect, vi, afterEach } from 'vitest';
import { ShutdownService, DRAIN_MS } from './shutdown.service.js';

function build() {
  const publisher = { publishServerDraining: vi.fn() };
  const service = new ShutdownService(publisher as any);
  return { service, publisher };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('ShutdownService', () => {
  it('lúc chạy bình thường: chưa draining', () => {
    const { service } = build();

    expect(service.isDraining()).toBe(false);
  });

  it(`drain(): bật draining + phát server:draining ngay, chờ đủ ${DRAIN_MS} ms mới xong`, async () => {
    vi.useFakeTimers();
    const { service, publisher } = build();
    let done = false;

    const pending = service.drain().then(() => {
      done = true;
    });

    // Ngay khi nhận SIGTERM: /ready phải 503 và client được báo
    expect(service.isDraining()).toBe(true);
    expect(publisher.publishServerDraining).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(DRAIN_MS - 1);
    expect(done).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(done).toBe(true);
  });
});
