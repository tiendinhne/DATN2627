import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { UsersService } from './users.service.js';

function query(result: unknown) {
  const chain: any = {
    select: vi.fn(() => chain),
    lean: vi.fn(() => chain),
    exec: vi.fn().mockResolvedValue(result),
  };
  return chain;
}

function build(userModel: Record<string, unknown> = {}) {
  const fileModel = { find: vi.fn(() => query([])) };
  const storage = {
    createDownloadUrl: vi.fn().mockResolvedValue('https://storage.test/fresh-avatar'),
  };
  return {
    service: new UsersService(userModel as any, fileModel as any, storage as any),
    fileModel,
    storage,
  };
}

describe('UsersService.updateDisplayName', () => {
  it('updates only displayName and returns the updated user', async () => {
    const updatedUser = { _id: 'user-id', displayName: 'Tên mới' };
    const updateQuery = query(updatedUser);
    const userModel = {
      findByIdAndUpdate: vi.fn(() => updateQuery),
    };
    const { service } = build(userModel);

    const result = await service.updateDisplayName('user-id', 'Tên mới');

    expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith(
      'user-id',
      { $set: { displayName: 'Tên mới' } },
      { returnDocument: 'after', runValidators: true },
    );
    expect(updateQuery.exec).toHaveBeenCalledOnce();
    expect(result).toBe(updatedUser);
  });

  it('returns null if the user does not exist', async () => {
    const userModel = {
      findByIdAndUpdate: vi.fn(() => query(null)),
    };
    const { service } = build(userModel);

    await expect(service.updateDisplayName('missing-id', 'Tên mới')).resolves.toBeNull();
  });
});

describe('UsersService.updateAvatar', () => {
  it('stores the object key and clears the expiring presigned URL', async () => {
    const updatedUser = { _id: userId, avatarUrl: null };
    const userModel = {
      findByIdAndUpdate: vi.fn(() => query(updatedUser)),
    };
    const { service } = build(userModel);
    const storageKey = 'chat/avatars/user/avatar-id';

    await service.updateAvatar(userId.toString(), storageKey);

    expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith(
      userId.toString(),
      { $set: { avatarUrl: null, avatarObjectKey: storageKey } },
      { returnDocument: 'after', runValidators: true },
    );
  });
});

// GET /auth/me trả toProfile; đổi mật khẩu dùng setPassword (ADR-027)
const userId = new Types.ObjectId();
const createdAt = new Date('2026-10-01T00:00:00.000Z');
const userDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: userId,
  email: 'a@test.com',
  username: 'a',
  displayName: 'A',
  avatarUrl: null,
  providers: ['local'],
  createdAt,
  __v: 0,
  ...overrides,
});

describe('UsersService.toProfile', () => {
  it('trả id (không _id, không __v), kèm createdAt và hasPassword', async () => {
    const { service } = build();
    await expect(service.toProfile(userDoc() as any)).resolves.toEqual({
      id: userId.toString(),
      email: 'a@test.com',
      username: 'a',
      displayName: 'A',
      avatarUrl: null,
      providers: ['local'],
      hasPassword: true,
      createdAt,
    });
  });

  it('tài khoản chỉ dùng Google → hasPassword false', async () => {
    const { service } = build();
    await expect(
      service.toProfile(userDoc({ providers: ['google'] }) as any),
    ).resolves.toMatchObject({ hasPassword: false });
  });
});

describe('UsersService.resolveAvatarUrl', () => {
  it('tạo URL S3 mới từ object key thay vì dùng URL cũ đã hết hạn', async () => {
    const storageKey = 'chat/avatars/user/avatar-id';
    const file = {
      storageKey,
      mimeType: 'image/png',
      originalName: 'avatar.png',
    };
    const fileQuery = query([file]);
    const fileModel = { find: vi.fn(() => fileQuery) };
    const { storage } = build();
    const service = new UsersService({} as any, fileModel as any, storage as any);

    await expect(
      service.resolveAvatarUrl({
        avatarUrl: 'https://storage.test/expired',
        avatarObjectKey: storageKey,
      }),
    ).resolves.toBe('https://storage.test/fresh-avatar');
    expect(fileModel.find).toHaveBeenCalledWith({
      storageKey: { $in: [storageKey] },
      purpose: 'AVATAR',
      status: 'READY',
      deletedAt: null,
    });
    expect(storage.createDownloadUrl).toHaveBeenCalledWith({
      key: storageKey,
      mimeType: 'image/png',
      fileName: 'avatar.png',
    });
  });

  it('keeps external Google avatar URLs without signing them', async () => {
    const { service, fileModel, storage } = build();

    await expect(
      service.resolveAvatarUrl({ avatarUrl: 'https://google.test/avatar.png' }),
    ).resolves.toBe('https://google.test/avatar.png');
    expect(fileModel.find).not.toHaveBeenCalled();
    expect(storage.createDownloadUrl).not.toHaveBeenCalled();
  });
});

describe('UsersService.linkGoogleAccount', () => {
  it('tài khoản chưa kích hoạt: xoá mật khẩu, bỏ provider local, kích hoạt', async () => {
    const userModel = { findByIdAndUpdate: vi.fn((..._args: any[]) => query(userDoc())) };
    const { service } = build(userModel);

    await service.linkGoogleAccount(userId.toString(), 'g1', undefined, true);

    expect(userModel.findByIdAndUpdate.mock.calls[0][1]).toEqual({
      $set: { googleId: 'g1', isActivated: true, providers: ['google'] },
      $unset: { password: 1 },
    });
  });

  it('tài khoản đã kích hoạt: giữ mật khẩu, thêm provider google', async () => {
    const userModel = { findByIdAndUpdate: vi.fn((..._args: any[]) => query(userDoc())) };
    const { service } = build(userModel);

    await service.linkGoogleAccount(userId.toString(), 'g1', 'pic', false);

    expect(userModel.findByIdAndUpdate.mock.calls[0][1]).toEqual({
      $set: { googleId: 'g1', avatarUrl: 'pic' },
      $addToSet: { providers: 'google' },
    });
  });
});

describe('UsersService.setPassword', () => {
  it('lưu hash, kích hoạt tài khoản và thêm provider local (tài khoản Google đặt mật khẩu lần đầu đăng nhập được bằng mật khẩu)', async () => {
    const userModel = { findByIdAndUpdate: vi.fn(() => query(userDoc())) };
    const { service } = build(userModel);

    await service.setPassword(userId.toString(), 'hash-moi');

    expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith(userId.toString(), {
      $set: { password: 'hash-moi', isActivated: true },
      $addToSet: { providers: 'local' },
    });
  });
});
