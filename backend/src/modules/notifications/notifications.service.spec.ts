import { describe, it, expect, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { NotificationsService } from './notifications.service.js';
import { NotificationType } from '../../shared/enums.js';

// Redis giả trong bộ nhớ test: chỉ các lệnh service dùng (List + String)
function fakeRedis() {
  const lists = new Map<string, string[]>();
  const strings = new Map<string, string>();
  return {
    lists,
    strings,
    lpush: vi.fn(async (key: string, ...values: string[]) => {
      const list = lists.get(key) ?? [];
      list.unshift(...values.reverse());
      lists.set(key, list);
      return list.length;
    }),
    ltrim: vi.fn(async (key: string, start: number, stop: number) => {
      lists.set(key, (lists.get(key) ?? []).slice(start, stop + 1));
    }),
    lrange: vi.fn(async (key: string, start: number, stop: number) => (lists.get(key) ?? []).slice(start, stop + 1)),
    expire: vi.fn(async () => true),
    get: vi.fn(async (key: string) => strings.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      strings.set(key, value);
    }),
  };
}

function build() {
  const redis = fakeRedis();
  const realtime = { publishNotification: vi.fn() };
  const service = new NotificationsService(redis as any, realtime as any);
  return { service, redis, realtime };
}

const base = { actorId: 'host', type: NotificationType.MEETING_STARTED, roomId: 'room-1', text: 'Phòng "A" vừa bắt đầu' };

describe('NotificationsService.notify', () => {
  it('ghi vào list Redis của từng người nhận (kể cả đang offline), TTL 7 ngày, rồi đẩy realtime', async () => {
    const { service, redis, realtime } = build();

    await service.notify({ ...base, userIds: ['a', 'b'] });

    for (const id of ['a', 'b']) {
      const items = redis.lists.get(`notifications:${id}`)!.map((s) => JSON.parse(s));
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ type: base.type, roomId: 'room-1', text: base.text });
      expect(typeof items[0].id).toBe('string');
      expect(typeof items[0].createdAt).toBe('string');
      expect(redis.expire).toHaveBeenCalledWith(`notifications:${id}`, 7 * 24 * 3600);
    }
    expect(realtime.publishNotification).toHaveBeenCalledWith({
      actorId: 'host',
      roomId: 'room-1',
      userIds: ['a', 'b'],
      notification: expect.objectContaining({ type: base.type, text: base.text }),
    });
  });

  it('không gửi cho chính người thực hiện', async () => {
    const { service, redis, realtime } = build();

    await service.notify({ ...base, userIds: ['host', 'a'] });

    expect(redis.lists.has('notifications:host')).toBe(false);
    expect(realtime.publishNotification.mock.calls[0][0].userIds).toEqual(['a']);
  });

  it('chỉ có người thực hiện → không ghi, không phát', async () => {
    const { service, redis, realtime } = build();

    await service.notify({ ...base, userIds: ['host'] });

    expect(redis.lpush).not.toHaveBeenCalled();
    expect(realtime.publishNotification).not.toHaveBeenCalled();
  });

  it('giữ tối đa 20 thông báo mới nhất', async () => {
    const { service, redis } = build();

    for (let i = 0; i < 25; i++) await service.notify({ ...base, text: `t${i}`, userIds: ['a'] });

    const items = redis.lists.get('notifications:a')!.map((s) => JSON.parse(s));
    expect(items).toHaveLength(20);
    expect(items[0].text).toBe('t24');
  });

  it('Redis lỗi → không ném, ghi log (thao tác chính không bị hỏng)', async () => {
    const { service, redis, realtime } = build();
    redis.lpush.mockRejectedValue(new Error('redis down'));
    const logSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await expect(service.notify({ ...base, userIds: ['a'] })).resolves.toBeUndefined();
    expect(realtime.publishNotification).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalled();
    logSpy.mockRestore();
  });
});

describe('NotificationsService.list / markRead', () => {
  it('trả thông báo mới nhất trước; chưa đọc lần nào → tất cả là chưa đọc', async () => {
    const { service } = build();
    await service.notify({ ...base, text: 'cũ', userIds: ['a'] });
    await service.notify({ ...base, text: 'mới', userIds: ['a'] });

    const res = await service.list('a');

    expect(res.items.map((i) => i.text)).toEqual(['mới', 'cũ']);
    expect(res.unreadCount).toBe(2);
  });

  it('markRead → unreadCount 0; thông báo tới sau mốc đọc là chưa đọc', async () => {
    const { service, redis } = build();
    await service.notify({ ...base, userIds: ['a'] });

    await service.markRead('a');
    expect(redis.set).toHaveBeenCalledWith('notifications:a:readAt', expect.any(String), 7 * 24 * 3600);
    expect((await service.list('a')).unreadCount).toBe(0);

    // Mốc đọc lùi về quá khứ để thông báo mới chắc chắn tới sau
    redis.strings.set('notifications:a:readAt', '2000-01-01T00:00:00.000Z');
    await service.notify({ ...base, userIds: ['a'] });
    expect((await service.list('a')).unreadCount).toBe(2);
  });

  it('chưa có thông báo nào → danh sách rỗng', async () => {
    const { service } = build();

    await expect(service.list('nobody')).resolves.toEqual({ items: [], unreadCount: 0 });
  });

  it('phần tử hỏng trong Redis (JSON lỗi / thiếu field / type lạ) bị bỏ qua', async () => {
    const { service, redis } = build();
    await service.notify({ ...base, userIds: ['a'] });
    redis.lists.get('notifications:a')!.push('not-json', JSON.stringify({ id: 'x' }), JSON.stringify({ ...base, id: 'y', createdAt: 'z', type: 'HACK' }));

    const res = await service.list('a');

    expect(res.items).toHaveLength(1);
    expect(res.unreadCount).toBe(1);
  });
});
