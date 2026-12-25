import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Inject } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { RedisService } from '../../common/services/redis.service.js';
import { UsersService } from '../users/users.service.js';
import { RefreshToken } from './schemas/refresh-token.schema.js';
import { RegisterDto } from './dto/register.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import type { UserDocument } from '../users/schemas/user.schema.js';
import { PasswordResetToken } from './schemas/password-reset-token.schema.js';
import {
  PASSWORD_RESET_MAIL,
  type PasswordResetMailPort,
} from './ports/password-reset-mail.port.js';
import type { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import type { ResetPasswordDto } from './dto/reset-password.dto.js';
import { Model, Types } from 'mongoose';
import { File, FileStatus } from '../rooms/schemas/file.schema.js';
import type { FileDocument } from '../rooms/schemas/file.schema.js';
import { FilePurpose } from '../../shared/enums.js';
import { OBJECT_STORAGE_PORT } from '../chat/ports/object-storage.port.js';
import type { ObjectStoragePort } from '../chat/ports/object-storage.port.js';
import {
  AVATAR_MIME_TYPES,
  MAX_AVATAR_SIZE_BYTES,
  type CreateAvatarUploadDto,
} from './dto/create-avatar-upload.dto.js';

// Refresh token sống 7 ngày; controller dùng cùng giá trị cho maxAge của cookie
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Token vừa bị xoay vòng vẫn được nhận trong 10 giây: 2 tab (trang phòng + trang cuộc gọi)
// làm mới cùng lúc bằng cùng một cookie → tab tới sau không bị đăng xuất
const ROTATION_GRACE_MS = 10_000;
// Refresh token = 32 byte ngẫu nhiên dạng hex → kiểm định dạng trước khi đụng DB (ràng buộc 3)
const REFRESH_TOKEN_FORMAT = /^[a-f0-9]{64}$/;
const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000;
// Mỗi tài khoản được nhập sai mật khẩu 5 lần trong 15 phút (§16)
const LOGIN_ATTEMPT_LIMIT = 5;
const LOGIN_WINDOW_SECONDS = 15 * 60;
// Link kích hoạt tài khoản sống 15 phút, bằng link đặt lại mật khẩu
const ACTIVATION_TTL_SECONDS = 15 * 60;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    @InjectModel(RefreshToken.name) private refreshTokenModel: Model<RefreshToken>,
    @InjectModel(PasswordResetToken.name)
    private passwordResetTokenModel: Model<PasswordResetToken>,
    @Inject(PASSWORD_RESET_MAIL) private passwordResetMail: PasswordResetMailPort,
    @InjectModel(File.name) private fileModel: Model<FileDocument>,
    @Inject(OBJECT_STORAGE_PORT) private storage: ObjectStoragePort,
    private redis: RedisService,
  ) {}

  async register(dto: RegisterDto) {
    const existingEmail = await this.usersService.findByEmail(dto.email);
    if (existingEmail) {
      throw new BadRequestException('Email đã được sử dụng');
    }
    const existingUsername = await this.usersService.findByUsername(dto.username);
    if (existingUsername) {
      throw new BadRequestException('Username đã được sử dụng');
    }

    // Chưa cấu hình gửi email (vd stack benchmark) → không gửi được link → cho dùng ngay
    const needsActivation = this.passwordResetMail.isConfigured();
    const hashedPassword = await bcrypt.hash(dto.password, 10);
    const user = await this.usersService.createLocalUser({
      email: dto.email,
      username: dto.username,
      displayName: dto.displayName,
      password: hashedPassword,
      isActivated: !needsActivation,
    });

    // refreshToken null → controller không đặt cookie: phải kích hoạt rồi mới đăng nhập được
    if (needsActivation) {
      return { activationRequired: true, emailSent: await this.sendActivation(user), refreshToken: null };
    }
    return this.buildAuthResponse(user);
  }

  // Được LocalStrategy gọi để kiểm tra username/email + password
  async validateLocalUser(identifier: string, password: string): Promise<UserDocument | null> {
    const user = await this.usersService.findByIdentifier(identifier);

    // Không tìm thấy user, hoặc user đó chỉ đăng ký qua Google (không có password)
    if (!user || !user.password) {
      return null;
    }

    // Đếm trong Redis TRƯỚC khi so mật khẩu: gửi nhiều request cùng lúc cũng không vượt được giới hạn
    const key = this.loginAttemptKey(user._id.toString());
    const attempts = await this.redis.incr(key);
    if (attempts === 1) {
      await this.redis.expire(key, LOGIN_WINDOW_SECONDS);
    }
    if (attempts > LOGIN_ATTEMPT_LIMIT) {
      throw new HttpException(
        'Bạn đã nhập sai quá nhiều lần, vui lòng thử lại sau 15 phút',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return null;

    await this.redis.del(key); // đăng nhập đúng → đếm lại từ đầu

    return user;
  }

  // Mật khẩu / Google đã được strategy kiểm. activationToken có khi mở link kích hoạt trong email
  async login(user: UserDocument, activationToken?: string) {
    if (!user.isActivated) {
      await this.activate(user, activationToken);
    }
    return this.buildAuthResponse(user);
  }

  // Token khớp → kích hoạt. Không khớp → 403; link cũ hết hạn thì gửi link mới (tối đa 1 email / 15 phút)
  private async activate(user: UserDocument, token?: string) {
    const userId = this.getUserId(user);
    const savedHash = await this.redis.get(this.activationKey(userId));
    if (token && savedHash === this.hashToken(token)) {
      await this.usersService.activate(userId);
      await this.redis.del(this.activationKey(userId));
      return;
    }

    if (savedHash) {
      throw new ForbiddenException(
        'Tài khoản chưa được kích hoạt. Hãy mở liên kết trong email mới nhất chúng tôi đã gửi',
      );
    }
    throw new ForbiddenException(
      (await this.sendActivation(user))
        ? 'Tài khoản chưa được kích hoạt. Liên kết kích hoạt mới đã được gửi đến email của bạn'
        : 'Tài khoản chưa được kích hoạt và chưa gửi được email. Vui lòng đăng nhập lại sau ít phút',
    );
  }

  // Lưu hash token ở Redis (dùng chung mọi backend) rồi gửi link. Trả false nếu gửi email lỗi
  private async sendActivation(user: UserDocument): Promise<boolean> {
    const key = this.activationKey(this.getUserId(user));
    const { token, tokenHash } = this.newRefreshToken();
    await this.redis.set(key, tokenHash, ACTIVATION_TTL_SECONDS);
    try {
      await this.passwordResetMail.sendActivationLink(user.email, token);
      return true;
    } catch (err) {
      // Xoá token để lần đăng nhập sau gửi lại ngay, không phải chờ hết 15 phút
      await this.redis.del(key);
      this.logger.error(`Gửi email kích hoạt thất bại: ${err instanceof Error ? err.message : err}`);
      return false;
    }
  }

  async updateProfile(userId: string, displayName: string) {
    const user = await this.usersService.updateDisplayName(userId, displayName);
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    return {
      id: this.getUserId(user),
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: await this.usersService.resolveAvatarUrl(user),
    };
  }

  async createAvatarUpload(userId: string, dto: CreateAvatarUploadDto) {
    const user = await this.usersService.findById(userId);
    if (!user) throw new NotFoundException('Không tìm thấy tài khoản');

    if (
      dto.sizeBytes < 1 ||
      dto.sizeBytes > MAX_AVATAR_SIZE_BYTES ||
      !Number.isInteger(dto.sizeBytes)
    ) {
      throw new BadRequestException('Ảnh đại diện tối đa 5 MiB');
    }
    if (!(AVATAR_MIME_TYPES as readonly string[]).includes(dto.mimeType)) {
      throw new BadRequestException('Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP');
    }

    const fileName = dto.originalName.trim().split(/[\\/]/).pop() ?? '';
    const extension = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
    const allowedExtensions: Record<string, string[]> = {
      'image/jpeg': ['.jpg', '.jpeg'],
      'image/png': ['.png'],
      'image/webp': ['.webp'],
    };
    if (!allowedExtensions[dto.mimeType]?.includes(extension)) {
      throw new BadRequestException('Đuôi file không khớp với định dạng ảnh');
    }

    // Dùng prefix chat/* để khớp IAM least-privilege hiện tại (PutObject/GetObject).
    const storageKey = `chat/avatars/${userId}/${crypto.randomUUID()}`;
    const uploadUrl = await this.storage.createUploadUrl({
      key: storageKey,
      mimeType: dto.mimeType,
      sizeBytes: dto.sizeBytes,
    });
    const file = await this.fileModel.create({
      storageKey,
      originalName: fileName,
      mimeType: dto.mimeType,
      sizeBytes: dto.sizeBytes,
      purpose: FilePurpose.AVATAR,
      uploaderId: new Types.ObjectId(userId),
      status: FileStatus.PENDING,
    });

    return {
      fileId: String(file._id),
      upload: {
        method: 'PUT',
        url: uploadUrl,
        headers: { 'Content-Type': dto.mimeType },
        expiresInSeconds: 300,
      },
    };
  }

  async completeAvatarUpload(userId: string, fileId: string) {
    if (!Types.ObjectId.isValid(fileId)) {
      throw new BadRequestException('fileId không hợp lệ');
    }

    const file = await this.fileModel
      .findOne({
        _id: fileId,
        uploaderId: userId,
        purpose: FilePurpose.AVATAR,
        deletedAt: null,
      })
      .exec();
    if (!file) throw new NotFoundException('Ảnh đại diện không tồn tại');

    const stored = await this.storage.headObject(file.storageKey);
    if (!stored) {
      throw new BadRequestException('Ảnh chưa được tải lên Object Storage');
    }
    if (
      stored.sizeBytes !== file.sizeBytes ||
      stored.mimeType !== file.mimeType
    ) {
      throw new BadRequestException(
        'Dung lượng hoặc MIME type của ảnh không khớp',
      );
    }

    file.status = FileStatus.READY;
    await file.save();

    const avatarUrl = await this.storage.createDownloadUrl({
      key: file.storageKey,
      mimeType: file.mimeType,
      fileName: file.originalName,
    });
    const user = await this.usersService.updateAvatar(userId, file.storageKey);
    if (!user) throw new NotFoundException('Không tìm thấy tài khoản');

    return {
      id: this.getUserId(user),
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      avatarUrl,
    };
  }

  // Được GoogleStrategy gọi sau khi Google xác thực thành công
  async validateGoogleUser(data: {
    googleId: string;
    email?: string;
    displayName: string;
    avatarUrl?: string;
  }): Promise<UserDocument> {
    if (!data.email) {
      throw new UnauthorizedException('Không lấy được email từ tài khoản Google');
    }

    // Trường hợp 1: đã từng đăng nhập Google trước đó
    const existingByGoogleId = await this.usersService.findByGoogleId(data.googleId);
    if (existingByGoogleId) return existingByGoogleId;

    // Trường hợp 2: email đã đăng ký local trước đó -> liên kết Google vào tài khoản này
    const existingByEmail = await this.usersService.findByEmail(data.email);
    if (existingByEmail) {
      return this.usersService.linkGoogleAccount(
        existingByEmail.id,
        data.googleId,
        data.avatarUrl,
        !existingByEmail.isActivated, // chưa kích hoạt → bỏ mật khẩu cũ
      );
    }

    // Trường hợp 3: user hoàn toàn mới -> tạo tài khoản chỉ dùng Google, không có password
    const uniqueUsername = await this.usersService.ensureUniqueUsername(
      data.displayName.toLowerCase(),
    );

    return this.usersService.createGoogleUser({
      email: data.email,
      username: uniqueUsername,
      displayName: data.displayName,
      googleId: data.googleId,
      avatarUrl: data.avatarUrl,
    });
  }

  // POST /auth/refresh — đổi refresh token (cookie) lấy access token mới, xoay vòng refresh token.
  // refreshToken trả về = null khi chỉ cấp access token (ân hạn) → controller giữ nguyên cookie.
  async refresh(rawToken: string | undefined) {
    if (!rawToken || !REFRESH_TOKEN_FORMAT.test(rawToken)) {
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ');
    }

    const doc = await this.refreshTokenModel.findOne({ tokenHash: this.hashToken(rawToken) }).lean().exec();
    // TTL index của Mongo xoá token hết hạn chậm tới ~60 giây → vẫn tự kiểm expiresAt
    if (!doc || doc.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Phiên đăng nhập đã hết hạn');
    }

    if (doc.revokedAt) {
      // Chỉ token bị XOAY VÒNG (có replacedByTokenHash) mới được ân hạn; token bị đăng xuất thì không
      const recentlyRotated =
        doc.replacedByTokenHash && Date.now() - doc.revokedAt.getTime() <= ROTATION_GRACE_MS;
      if (!recentlyRotated) {
        throw new UnauthorizedException('Phiên đăng nhập đã bị thu hồi');
      }
    }

    const user = await this.usersService.findById(doc.userId.toString());
    if (!user) {
      throw new UnauthorizedException('Tài khoản không còn tồn tại');
    }

    // Ân hạn: tab khác vừa xoay vòng → cookie trình duyệt đã là token mới, chỉ cấp access token
    if (doc.revokedAt) {
      return { ...(await this.issueAccessToken(user)), refreshToken: null };
    }

    // Xoay vòng: thu hồi có điều kiện revokedAt: null → 2 request cùng lúc chỉ 1 cái thắng
    const next = this.newRefreshToken();
    const claimed = await this.refreshTokenModel
      .findOneAndUpdate(
        { _id: doc._id, revokedAt: null },
        { $set: { revokedAt: new Date(), replacedByTokenHash: next.tokenHash } },
      )
      .lean()
      .exec();
    if (!claimed) {
      // Thua cuộc đua: đọc lại để biết ai thu hồi. Request refresh khác xoay vòng (có replacedByTokenHash)
      // → ân hạn; logout thu hồi (không có replacedByTokenHash) → 401, không cấp access token
      const latest = await this.refreshTokenModel.findOne({ _id: doc._id }).lean().exec();
      if (!latest?.replacedByTokenHash) {
        throw new UnauthorizedException('Phiên đăng nhập đã bị thu hồi');
      }
      return { ...(await this.issueAccessToken(user)), refreshToken: null };
    }

    await this.refreshTokenModel.create({
      userId: doc.userId,
      tokenHash: next.tokenHash,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    });
    return { ...(await this.issueAccessToken(user)), refreshToken: next.token };
  }

  // POST /auth/logout — thu hồi refresh token đang dùng. Không có / sai định dạng → bỏ qua (idempotent)
  async logout(rawToken: string | undefined) {
    if (!rawToken || !REFRESH_TOKEN_FORMAT.test(rawToken)) return;
    const tokenHash = this.hashToken(rawToken);
    const res = await this.refreshTokenModel
      .updateOne({ tokenHash, revokedAt: null }, { $set: { revokedAt: new Date() } })
      .exec();
    if (res.modifiedCount > 0) return;

    // Đua refresh/logout: refresh vừa xoay vòng token này sang token mới (cookie mới có thể về trình duyệt
    // SAU khi logout xoá cookie) → thu hồi luôn token thay thế. Chỉ trong 10 s ân hạn, khớp refresh().
    // Còn một khe rất nhỏ: logout chạy giữa lúc refresh thu hồi token cũ và lúc tạo token mới.
    const doc = await this.refreshTokenModel.findOne({ tokenHash }).lean().exec();
    if (doc?.revokedAt && doc.replacedByTokenHash && Date.now() - doc.revokedAt.getTime() <= ROTATION_GRACE_MS) {
      await this.refreshTokenModel
        .updateOne({ tokenHash: doc.replacedByTokenHash, revokedAt: null }, { $set: { revokedAt: new Date() } })
        .exec();
    }
  }

  // POST /auth/password — đổi mật khẩu (ADR-027). Tài khoản đã có mật khẩu phải nhập đúng mật khẩu hiện tại;
  // tài khoản chỉ dùng Google được đặt mật khẩu lần đầu. Xong thì thu hồi mọi phiên khác, giữ phiên hiện tại
  // (rawToken = cookie refresh của request này). Lỗi mật khẩu trả 400, không 401 — 401 frontend hiểu là hết phiên.
  async changePassword(userId: string, dto: ChangePasswordDto, rawToken: string | undefined) {
    const user = await this.usersService.findByIdWithPassword(userId);
    if (!user) {
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ');
    }

    if (user.password) {
      if (!dto.currentPassword) {
        throw new BadRequestException('Cần nhập mật khẩu hiện tại');
      }
      if (!(await bcrypt.compare(dto.currentPassword, user.password))) {
        throw new BadRequestException('Mật khẩu hiện tại không đúng');
      }
    }

    await this.usersService.setPassword(userId, await bcrypt.hash(dto.newPassword, 10));

    // Thu hồi mọi refresh token còn sống của user, trừ token của phiên đang đổi mật khẩu.
    // Không có cookie hợp lệ → không biết phiên hiện tại → thu hồi hết (phiên này hết khi access token hết hạn)
    const keepCurrent =
      rawToken && REFRESH_TOKEN_FORMAT.test(rawToken) ? { tokenHash: { $ne: this.hashToken(rawToken) } } : {};
    await this.refreshTokenModel
      .updateMany({ userId, revokedAt: null, ...keepCurrent }, { $set: { revokedAt: new Date() } })
      .exec();
  }

  async requestPasswordReset(dto: ForgotPasswordDto) {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      throw new NotFoundException('Email chưa được đăng ký');
    }

    const { token, tokenHash } = this.newRefreshToken();
    await this.passwordResetTokenModel.create({
      userId: this.getUserId(user),
      tokenHash,
      expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
      usedAt: null,
    });
    await this.passwordResetMail.sendResetLink(user.email, token);
  }

  async resetPassword(dto: ResetPasswordDto) {
    if (!REFRESH_TOKEN_FORMAT.test(dto.token)) {
      throw new BadRequestException('Liên kết khôi phục không hợp lệ hoặc đã hết hạn');
    }

    const claimed = await this.passwordResetTokenModel.findOneAndUpdate(
      {
        tokenHash: this.hashToken(dto.token),
        usedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { usedAt: new Date() } },
      { new: true },
    );
    if (!claimed) {
      throw new BadRequestException('Liên kết khôi phục không hợp lệ hoặc đã hết hạn');
    }

    const userId = claimed.userId.toString();
    await this.usersService.setPassword(userId, await bcrypt.hash(dto.newPassword, 10));
    await this.passwordResetTokenModel
      .updateMany({ userId, usedAt: null }, { $set: { usedAt: new Date() } });
    await this.refreshTokenModel
      .updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
    await this.redis.del(this.loginAttemptKey(userId)); // đang bị khoá thì đăng nhập lại được ngay
  }

  async getPasswordResetTokenExpiry(token: string): Promise<Date | null> {
    if (!REFRESH_TOKEN_FORMAT.test(token)) return null;

    const resetToken = await this.passwordResetTokenModel
      .findOne({
        tokenHash: this.hashToken(token),
        usedAt: null,
        expiresAt: { $gt: new Date() },
      })
      .lean()
      .exec();

    return resetToken?.expiresAt ?? null;
  }

  private async buildAuthResponse(user: UserDocument) {
    const refreshToken = await this.generateRefreshToken(this.getUserId(user));
    return { ...(await this.issueAccessToken(user)), refreshToken };
  }

  // Access token (JWT 15 phút) + thông tin user trả cho frontend
  private async issueAccessToken(user: UserDocument) {
    const userId = this.getUserId(user);
    const avatarUrl = await this.usersService.resolveAvatarUrl(user);
    const payload = {
      sub: userId,
      email: user.email,
      username: user.username,
      provider: user.providers,
    };
    return {
      accessToken: this.jwtService.sign(payload),
      user: {
        id: userId,
        email: user.email,
        username: user.username,
        displayName: user.displayName,
        avatarUrl,
        provider: user.providers,
      },
    };
  }

  private async generateRefreshToken(userId: string): Promise<string> {
    const { token, tokenHash } = this.newRefreshToken();
    await this.refreshTokenModel.create({
      userId,
      tokenHash,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    });
    return token;
  }

  // Token gốc chỉ gửi cho trình duyệt (cookie); Mongo chỉ lưu hash
  private newRefreshToken() {
    const token = crypto.randomBytes(32).toString('hex');
    return { token, tokenHash: this.hashToken(token) };
  }

  private loginAttemptKey(userId: string): string {
    return `ratelimit:login:${userId}`;
  }

  private activationKey(userId: string): string {
    return `auth:activation:${userId}`;
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private getUserId(user: UserDocument): string {
    return (user as any)._id.toString();
  }
}
