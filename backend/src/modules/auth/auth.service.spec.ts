import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Types } from 'mongoose';
import * as crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { AuthService } from './auth.service.js';

// Query Mongoose giả: lean() nối chuỗi, exec() trả result
function query(result: unknown) {
  const chain: any = {
    lean: vi.fn(() => chain),
    exec: vi.fn().mockResolvedValue(result),
  };
  return chain;
}
const q = (result: unknown) => vi.fn((..._args: any[]) => query(result));

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

const userId = new Types.ObjectId();
const rawToken = 'a'.repeat(64); // refresh token hợp lệ = 64 ký tự hex
const user = {
  _id: userId,
  email: 'a@test.com',
  username: 'a',
  displayName: 'A',
  avatarUrl: null,
  providers: ['local'],
  isActivated: true,
};

// Bản ghi refresh_tokens trong Mongo
function tokenDoc(overrides: Record<string, unknown> = {}) {
  return {
    _id: new Types.ObjectId(),
    userId,
    tokenHash: sha256(rawToken),
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    replacedByTokenHash: null,
    ...overrides,
  };
}

function build(doc: unknown = tokenDoc(), claimed: unknown = { _id: 'x' }) {
  const usersService = {
    findByEmail: vi.fn().mockResolvedValue(null),
    findByUsername: vi.fn().mockResolvedValue(null),
    findByGoogleId: vi.fn().mockResolvedValue(null),
    createLocalUser: vi.fn(async (data) => ({ ...user, ...data })),
    activate: vi.fn().mockResolvedValue(undefined),
    linkGoogleAccount: vi.fn().mockResolvedValue(user),
    findById: vi.fn().mockResolvedValue(user),
    findByIdWithPassword: vi.fn().mockResolvedValue(user),
    setPassword: vi.fn().mockResolvedValue(undefined),
    updateDisplayName: vi.fn().mockResolvedValue({ ...user, displayName: 'Tên mới' }),
    resolveAvatarUrl: vi.fn().mockImplementation(async (account) => account.avatarUrl ?? null),
  };
  const jwtService = { sign: vi.fn(() => 'access.jwt') };
  const refreshTokenModel = {
    findOne: q(doc),
    // Thu hồi có điều kiện revokedAt: null — null nghĩa là request khác đã xoay vòng trước
    findOneAndUpdate: q(claimed),
    create: vi.fn().mockResolvedValue({}),
    updateOne: q({ modifiedCount: 1 }),
    updateMany: q({ modifiedCount: 2 }),
  };
  const passwordResetModel = {
    create: vi.fn().mockResolvedValue({}),
    findOne: q(null),
    updateMany: vi.fn().mockResolvedValue({ modifiedCount: 1 }),
    findOneAndUpdate: vi.fn().mockResolvedValue({ _id: 'reset-1' }),
  };
  const passwordResetMail = {
    isConfigured: vi.fn(() => true),
    sendResetLink: vi.fn().mockResolvedValue(undefined),
    sendActivationLink: vi.fn().mockResolvedValue(undefined),
  };
  // Redis giả có lưu thật: kiểm được token còn hay đã bị xoá
  const redisData = new Map<string, string>();
  const redis = {
    get: vi.fn(async (key: string) => redisData.get(key) ?? null),
    set: vi.fn(async (key: string, value: string, _ttl?: number) => void redisData.set(key, value)),
    del: vi.fn(async (key: string) => Number(redisData.delete(key))),
  };
  const fileModel = {
    create: vi.fn().mockResolvedValue({ _id: new Types.ObjectId(), storageKey: 'chat/avatars/test' }),
    findOne: q(null),
  };
  const storage = {
    createUploadUrl: vi.fn().mockResolvedValue('https://storage.test/upload'),
    createDownloadUrl: vi.fn().mockResolvedValue('https://storage.test/avatar'),
    headObject: vi.fn().mockResolvedValue({ sizeBytes: 100, mimeType: 'image/png' }),
  };
  const service = new AuthService(
    usersService as any,
    jwtService as any,
    refreshTokenModel as any,
    passwordResetModel as any,
    passwordResetMail as any,
    fileModel as any,
    storage as any,
    redis as any,
  );
  return { service, usersService, jwtService, refreshTokenModel, passwordResetModel, passwordResetMail, fileModel, storage, redis, redisData };
}

describe('AuthService.avatar', () => {
  it('tạo presigned upload cho ảnh hợp lệ', async () => {
    const { service, fileModel, storage } = build();

    await expect(service.createAvatarUpload(userId.toString(), {
      originalName: 'avatar.png',
      mimeType: 'image/png',
      sizeBytes: 100,
    })).resolves.toMatchObject({
      upload: {
        method: 'PUT',
        url: 'https://storage.test/upload',
        headers: { 'Content-Type': 'image/png' },
      },
    });
    expect(fileModel.create).toHaveBeenCalledWith(expect.objectContaining({
      originalName: 'avatar.png',
      mimeType: 'image/png',
      sizeBytes: 100,
      purpose: 'AVATAR',
      status: 'PENDING',
    }));
    expect(storage.createUploadUrl).toHaveBeenCalled();
  });

  it('từ chối ảnh vượt 5 MiB hoặc MIME không hợp lệ', async () => {
    const { service, storage } = build();

    await expect(service.createAvatarUpload(userId.toString(), {
      originalName: 'avatar.png',
      mimeType: 'image/png',
      sizeBytes: 5 * 1024 * 1024 + 1,
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.createAvatarUpload(userId.toString(), {
      originalName: 'avatar.gif',
      mimeType: 'image/gif',
      sizeBytes: 100,
    } as any)).rejects.toBeInstanceOf(BadRequestException);
    expect(storage.createUploadUrl).not.toHaveBeenCalled();
  });

  it('từ chối hoàn tất khi object không khớp metadata', async () => {
    const fileId = new Types.ObjectId();
    const { service, fileModel, storage } = build();
    fileModel.findOne = vi.fn().mockReturnValue({
      exec: vi.fn().mockResolvedValue({
        _id: fileId,
        storageKey: 'chat/avatars/test',
        originalName: 'avatar.png',
        mimeType: 'image/png',
        sizeBytes: 101,
        status: 'PENDING',
        save: vi.fn().mockResolvedValue(undefined),
      }),
    });
    storage.headObject.mockResolvedValue({ sizeBytes: 100, mimeType: 'image/png' });

    await expect(service.completeAvatarUpload(userId.toString(), fileId.toString()))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('AuthService.updateProfile', () => {
  it('updates the authenticated user displayName and returns public user fields', async () => {
    const { service, usersService } = build();

    await expect(service.updateProfile(userId.toString(), 'Tên mới')).resolves.toEqual({
      id: userId.toString(),
      email: user.email,
      username: user.username,
      displayName: 'Tên mới',
      avatarUrl: user.avatarUrl,
    });
    expect(usersService.updateDisplayName).toHaveBeenCalledWith(userId.toString(), 'Tên mới');
  });

  it('returns not found if the user no longer exists', async () => {
    const { service, usersService } = build();
    usersService.updateDisplayName.mockResolvedValue(null);

    await expect(service.updateProfile(userId.toString(), 'Tên mới')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('AuthService.refresh', () => {
  it('không có cookie → 401, không đọc DB', async () => {
    const { service, refreshTokenModel } = build();
    await expect(service.refresh(undefined)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(refreshTokenModel.findOne).not.toHaveBeenCalled();
  });

  it('cookie sai định dạng → 401, không đọc DB', async () => {
    const { service, refreshTokenModel } = build();
    await expect(service.refresh('abc')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(refreshTokenModel.findOne).not.toHaveBeenCalled();
  });

  it('không tìm thấy token → 401', async () => {
    const { service } = build(null);
    await expect(service.refresh(rawToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('token hết hạn → 401', async () => {
    const { service } = build(tokenDoc({ expiresAt: new Date(Date.now() - 1000) }));
    await expect(service.refresh(rawToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('hợp lệ → xoay vòng: thu hồi token cũ, lưu token mới, trả access token + refresh token mới', async () => {
    const doc = tokenDoc();
    const { service, refreshTokenModel } = build(doc);

    const res = await service.refresh(rawToken);

    expect(refreshTokenModel.findOne).toHaveBeenCalledWith({ tokenHash: sha256(rawToken) });
    expect(res.accessToken).toBe('access.jwt');
    expect(res.user).toMatchObject({ id: userId.toString(), displayName: 'A' });
    expect(res.refreshToken).toMatch(/^[a-f0-9]{64}$/);
    expect(res.refreshToken).not.toBe(rawToken);

    const newHash = sha256(res.refreshToken as string);
    // Thu hồi có điều kiện → 2 request cùng lúc chỉ 1 cái xoay vòng được
    const [filter, update] = refreshTokenModel.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: doc._id, revokedAt: null });
    expect(update.$set.replacedByTokenHash).toBe(newHash);
    expect(update.$set.revokedAt).toBeInstanceOf(Date);
    // Token mới cùng user, chỉ lưu hash
    expect(refreshTokenModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: doc.userId, tokenHash: newHash }),
    );
  });

  it('token vừa bị xoay vòng trong 10 giây (tab khác refresh cùng lúc) → chỉ trả access token, không cấp refresh mới', async () => {
    const { service, refreshTokenModel } = build(
      tokenDoc({ revokedAt: new Date(Date.now() - 3000), replacedByTokenHash: 'h' }),
    );

    const res = await service.refresh(rawToken);

    expect(res.accessToken).toBe('access.jwt');
    expect(res.refreshToken).toBeNull();
    expect(refreshTokenModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(refreshTokenModel.create).not.toHaveBeenCalled();
  });

  it('token bị xoay vòng quá 10 giây → 401', async () => {
    const { service } = build(tokenDoc({ revokedAt: new Date(Date.now() - 11_000), replacedByTokenHash: 'h' }));
    await expect(service.refresh(rawToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('token bị thu hồi do đăng xuất (không có replacedByTokenHash) dù mới 1 giây → 401, kể cả khi logout chen giữa lúc refresh', async () => {
    const { service } = build(tokenDoc({ revokedAt: new Date(Date.now() - 1000) }));
    await expect(service.refresh(rawToken)).rejects.toBeInstanceOf(UnauthorizedException);

    // Đua: refresh đọc token lúc còn sống, logout thu hồi trước khi refresh giành được → đọc lại thấy
    // không có replacedByTokenHash → 401, không cấp access token
    const race = build(tokenDoc(), null);
    race.refreshTokenModel.findOne
      .mockReturnValueOnce(query(tokenDoc()))
      .mockReturnValueOnce(query(tokenDoc({ revokedAt: new Date() })));
    await expect(race.service.refresh(rawToken)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(race.jwtService.sign).not.toHaveBeenCalled();
  });

  it('thua cuộc đua xoay vòng (request khác vừa thu hồi) → chỉ trả access token, không cấp refresh mới', async () => {
    const { service, refreshTokenModel } = build(tokenDoc(), null);
    // Đọc lần 2 (sau khi thua): request kia đã xoay vòng → có replacedByTokenHash
    refreshTokenModel.findOne
      .mockReturnValueOnce(query(tokenDoc()))
      .mockReturnValueOnce(query(tokenDoc({ revokedAt: new Date(), replacedByTokenHash: 'h' })));

    const res = await service.refresh(rawToken);

    expect(res.accessToken).toBe('access.jwt');
    expect(res.refreshToken).toBeNull();
    expect(refreshTokenModel.create).not.toHaveBeenCalled();
  });

  it('user không còn tồn tại → 401, không xoay vòng', async () => {
    const { service, usersService, refreshTokenModel } = build();
    usersService.findById.mockResolvedValue(null);
    await expect(service.refresh(rawToken)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(refreshTokenModel.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('AuthService.logout', () => {
  it('thu hồi token đang dùng (chỉ khi chưa bị thu hồi); token vừa xoay vòng trong 10 s thì thu hồi luôn token thay thế', async () => {
    const { service, refreshTokenModel } = build();
    await service.logout(rawToken);
    const [filter, update] = refreshTokenModel.updateOne.mock.calls[0];
    expect(filter).toEqual({ tokenHash: sha256(rawToken), revokedAt: null });
    expect(update.$set.revokedAt).toBeInstanceOf(Date);
    expect(refreshTokenModel.updateOne).toHaveBeenCalledTimes(1);

    // Đua refresh/logout: refresh xoay vòng T1 → T2 ngay trước khi logout (gửi T1) tới
    // → T1 đã bị thu hồi (modifiedCount 0) → thu hồi luôn T2
    const race = build(tokenDoc({ revokedAt: new Date(Date.now() - 1000), replacedByTokenHash: 'next-hash' }));
    race.refreshTokenModel.updateOne = q({ modifiedCount: 0 });
    await race.service.logout(rawToken);
    expect(race.refreshTokenModel.updateOne).toHaveBeenCalledTimes(2);
    const [raceFilter, raceUpdate] = race.refreshTokenModel.updateOne.mock.calls[1];
    expect(raceFilter).toEqual({ tokenHash: 'next-hash', revokedAt: null });
    expect(raceUpdate.$set.revokedAt).toBeInstanceOf(Date);

    // T1 bị xoay vòng quá 10 s (token cũ lộ ra) → không đụng tới token thay thế của phiên hiện tại
    const old = build(tokenDoc({ revokedAt: new Date(Date.now() - 11_000), replacedByTokenHash: 'next-hash' }));
    old.refreshTokenModel.updateOne = q({ modifiedCount: 0 });
    await old.service.logout(rawToken);
    expect(old.refreshTokenModel.updateOne).toHaveBeenCalledTimes(1);
  });

  it('không có cookie / sai định dạng → không làm gì, không ném lỗi', async () => {
    const { service, refreshTokenModel } = build();
    await service.logout(undefined);
    await service.logout('abc');
    expect(refreshTokenModel.updateOne).not.toHaveBeenCalled();
  });
});

describe('AuthService.changePassword', () => {
  // User trong DB kèm hash mật khẩu (findByIdWithPassword select +password). password undefined = chỉ dùng Google
  async function buildFor(oldPassword: string | undefined, providers = ['local']) {
    const ctx = build();
    const dbUser = { ...user, providers, password: oldPassword ? await bcrypt.hash(oldPassword, 4) : undefined };
    ctx.usersService.findByIdWithPassword.mockResolvedValue(dbUser);
    return ctx;
  }

  it('đã có mật khẩu mà thiếu mật khẩu hiện tại → 400, không đổi gì', async () => {
    const { service, usersService, refreshTokenModel } = await buildFor('old-pass');
    await expect(
      service.changePassword(userId.toString(), { newPassword: 'new-pass' }, rawToken),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(usersService.setPassword).not.toHaveBeenCalled();
    expect(refreshTokenModel.updateMany).not.toHaveBeenCalled();
  });

  it('mật khẩu hiện tại sai → 400, không đổi gì', async () => {
    const { service, usersService, refreshTokenModel } = await buildFor('old-pass');
    await expect(
      service.changePassword(userId.toString(), { currentPassword: 'sai', newPassword: 'new-pass' }, rawToken),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(usersService.setPassword).not.toHaveBeenCalled();
    expect(refreshTokenModel.updateMany).not.toHaveBeenCalled();
  });

  it('đúng mật khẩu hiện tại → lưu hash mới, thu hồi mọi phiên khác, giữ phiên hiện tại', async () => {
    const { service, usersService, refreshTokenModel } = await buildFor('old-pass');

    await service.changePassword(userId.toString(), { currentPassword: 'old-pass', newPassword: 'new-pass' }, rawToken);

    const [id, hash] = usersService.setPassword.mock.calls[0];
    expect(id).toBe(userId.toString());
    expect(await bcrypt.compare('new-pass', hash)).toBe(true);
    const [filter, update] = refreshTokenModel.updateMany.mock.calls[0];
    expect(filter).toEqual({ userId: userId.toString(), revokedAt: null, tokenHash: { $ne: sha256(rawToken) } });
    expect(update.$set.revokedAt).toBeInstanceOf(Date);
  });

  it('tài khoản Google chưa có mật khẩu → đặt mật khẩu không cần mật khẩu cũ', async () => {
    const { service, usersService } = await buildFor(undefined, ['google']);

    await service.changePassword(userId.toString(), { newPassword: 'new-pass' }, rawToken);

    const [, hash] = usersService.setPassword.mock.calls[0];
    expect(await bcrypt.compare('new-pass', hash)).toBe(true);
  });

  it('không có cookie refresh (không biết phiên hiện tại) → thu hồi mọi phiên', async () => {
    const { service, refreshTokenModel } = await buildFor('old-pass');

    await service.changePassword(userId.toString(), { currentPassword: 'old-pass', newPassword: 'new-pass' }, undefined);

    const [filter] = refreshTokenModel.updateMany.mock.calls[0];
    expect(filter).toEqual({ userId: userId.toString(), revokedAt: null });
  });

  it('user không còn tồn tại → 401', async () => {
    const { service, usersService } = build();
    usersService.findByIdWithPassword.mockResolvedValue(null);
    await expect(
      service.changePassword(userId.toString(), { newPassword: 'new-pass' }, rawToken),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('AuthService — kích hoạt tài khoản', () => {
  const dto = { email: 'a@test.com', username: 'a', displayName: 'A', password: '123456' };
  const inactive = { ...user, isActivated: false } as any;
  const key = `auth:activation:${userId}`;

  it('đăng ký → tạo tài khoản chưa kích hoạt, gửi link, không cấp phiên', async () => {
    const { service, usersService, passwordResetMail, refreshTokenModel, redis } = build();

    await expect(service.register(dto)).resolves.toEqual({
      activationRequired: true,
      emailSent: true,
      refreshToken: null,
    });

    expect(usersService.createLocalUser).toHaveBeenCalledWith(expect.objectContaining({ isActivated: false }));
    const [email, token] = passwordResetMail.sendActivationLink.mock.calls[0];
    expect(email).toBe('a@test.com');
    // Redis chỉ giữ hash, tự hết hạn sau 15 phút
    expect(redis.set).toHaveBeenCalledWith(key, sha256(token), 15 * 60);
    expect(refreshTokenModel.create).not.toHaveBeenCalled();
  });

  it('chưa cấu hình gửi email → tài khoản dùng được ngay, cấp phiên như cũ', async () => {
    const { service, usersService, passwordResetMail } = build();
    passwordResetMail.isConfigured.mockReturnValue(false);

    await expect(service.register(dto)).resolves.toMatchObject({
      accessToken: 'access.jwt',
      refreshToken: expect.stringMatching(/^[a-f0-9]{64}$/),
    });

    expect(usersService.createLocalUser).toHaveBeenCalledWith(expect.objectContaining({ isActivated: true }));
    expect(passwordResetMail.sendActivationLink).not.toHaveBeenCalled();
  });

  it('gửi email lỗi → báo emailSent false và xoá token, lần đăng nhập sau gửi lại ngay', async () => {
    const { service, passwordResetMail, redisData } = build();
    passwordResetMail.sendActivationLink.mockRejectedValueOnce(new Error('HTTP 500'));

    await expect(service.register(dto)).resolves.toMatchObject({ emailSent: false });
    expect(redisData.has(key)).toBe(false);

    await expect(service.login(inactive)).rejects.toBeInstanceOf(ForbiddenException);
    expect(passwordResetMail.sendActivationLink).toHaveBeenCalledTimes(2);
    expect(redisData.has(key)).toBe(true);
  });

  it('đăng nhập kèm đúng token → kích hoạt, xoá token, cấp phiên', async () => {
    const { service, usersService, redisData } = build();
    const token = 'e'.repeat(64);
    redisData.set(key, sha256(token));

    await expect(service.login(inactive, token)).resolves.toMatchObject({ accessToken: 'access.jwt' });

    expect(usersService.activate).toHaveBeenCalledWith(userId.toString());
    expect(redisData.has(key)).toBe(false);
  });

  it.each([
    ['không kèm token', undefined],
    ['kèm token sai', 'f'.repeat(64)],
  ])('link còn hạn, đăng nhập %s → 403, không kích hoạt, không gửi thêm email', async (_case, token) => {
    const { service, usersService, passwordResetMail, refreshTokenModel, redisData } = build();
    redisData.set(key, sha256('e'.repeat(64)));

    await expect(service.login(inactive, token)).rejects.toBeInstanceOf(ForbiddenException);

    expect(usersService.activate).not.toHaveBeenCalled();
    expect(passwordResetMail.sendActivationLink).not.toHaveBeenCalled();
    expect(refreshTokenModel.create).not.toHaveBeenCalled();
  });

  it('link hết hạn → 403 và gửi link mới, token cũ không dùng được', async () => {
    const { service, usersService, passwordResetMail } = build();

    await expect(service.login(inactive, 'e'.repeat(64))).rejects.toBeInstanceOf(ForbiddenException);

    expect(usersService.activate).not.toHaveBeenCalled();
    expect(passwordResetMail.sendActivationLink).toHaveBeenCalledOnce();
  });

  it('tài khoản đã kích hoạt bấm lại link cũ → đăng nhập bình thường', async () => {
    const { service, usersService } = build();

    await expect(service.login(user as any, 'e'.repeat(64))).resolves.toMatchObject({ accessToken: 'access.jwt' });
    expect(usersService.activate).not.toHaveBeenCalled();
  });

  it.each([
    ['chưa kích hoạt → bỏ mật khẩu cũ', false, true],
    ['đã kích hoạt → giữ mật khẩu', true, false],
  ])('Google trùng email với tài khoản %s', async (_case, isActivated, dropPassword) => {
    const { service, usersService } = build();
    usersService.findByEmail.mockResolvedValue({ ...user, id: userId.toString(), isActivated });

    await service.validateGoogleUser({ googleId: 'g1', email: 'a@test.com', displayName: 'A', avatarUrl: 'pic' });

    expect(usersService.linkGoogleAccount).toHaveBeenCalledWith(userId.toString(), 'g1', 'pic', dropPassword);
  });
});

describe('AuthService.password reset', () => {
  it('trả thời điểm hết hạn của token reset còn hiệu lực', async () => {
    const { service, passwordResetModel } = build();
    const token = 'd'.repeat(64);

    await expect(service.getPasswordResetTokenExpiry('bad')).resolves.toBeNull();
    expect(passwordResetModel.findOne).not.toHaveBeenCalled();

    const expiresAt = new Date(Date.now() + 60_000);
    passwordResetModel.findOne.mockImplementation(
      q({ _id: 'reset-1', expiresAt, usedAt: null }),
    );
    await expect(service.getPasswordResetTokenExpiry(token)).resolves.toBe(expiresAt);
    expect(passwordResetModel.findOne).toHaveBeenCalledWith({
      tokenHash: sha256(token),
      usedAt: null,
      expiresAt: { $gt: expect.any(Date) },
    });

    passwordResetModel.findOne.mockImplementation(q(null));
    await expect(service.getPasswordResetTokenExpiry(token)).resolves.toBeNull();
  });

  it('email không tồn tại → 404; không tạo token và không gửi mail', async () => {
    const { service, usersService, passwordResetModel, passwordResetMail } = build();
    usersService.findByEmail.mockResolvedValue(null);

    await expect(
      service.requestPasswordReset({ email: 'missing@test.com' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(passwordResetModel.create).not.toHaveBeenCalled();
    expect(passwordResetMail.sendResetLink).not.toHaveBeenCalled();

    usersService.findByEmail.mockResolvedValue({ ...user, password: 'hash' });
    await service.requestPasswordReset({ email: 'a@test.com' });

    const created = passwordResetModel.create.mock.calls[0][0];
    expect(created.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(created.tokenHash).not.toMatch(/^a+$/);
    expect(created.expiresAt).toBeInstanceOf(Date);
    expect(passwordResetMail.sendResetLink).toHaveBeenCalledWith(
      'a@test.com',
      expect.stringMatching(/^[a-f0-9]{64}$/),
    );
  });

  it('đặt lại mật khẩu: token hợp lệ đổi hash, thu hồi token và phiên đăng nhập', async () => {
    const { service, usersService, passwordResetModel, refreshTokenModel } = build();
    passwordResetModel.findOneAndUpdate.mockResolvedValue({
      _id: 'reset-1',
      userId,
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
    });

    await service.resetPassword({ token: 'b'.repeat(64), newPassword: 'new-pass' });

    expect(usersService.setPassword).toHaveBeenCalledWith(
      userId.toString(),
      expect.stringMatching(/^\$2[aby]\$/),
    );
    expect(passwordResetModel.updateMany).toHaveBeenCalledWith(
      { userId: userId.toString(), usedAt: null },
      { $set: { usedAt: expect.any(Date) } },
    );
    expect(refreshTokenModel.updateMany).toHaveBeenCalledWith(
      { userId: userId.toString(), revokedAt: null },
      { $set: { revokedAt: expect.any(Date) } },
    );
  });

  it('token sai định dạng hoặc đã hết hạn/dùng rồi → 400', async () => {
    const { service, passwordResetModel, usersService } = build();

    await expect(
      service.resetPassword({ token: 'bad', newPassword: 'new-pass' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    passwordResetModel.findOneAndUpdate.mockResolvedValue(null);
    await expect(
      service.resetPassword({ token: 'c'.repeat(64), newPassword: 'new-pass' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(usersService.setPassword).not.toHaveBeenCalled();
  });
});
