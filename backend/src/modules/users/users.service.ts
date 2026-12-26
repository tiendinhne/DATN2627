import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { File, FileStatus } from '../rooms/schemas/file.schema.js';
import type { FileDocument } from '../rooms/schemas/file.schema.js';
import { FilePurpose } from '../../shared/enums.js';
import { OBJECT_STORAGE_PORT } from '../chat/ports/object-storage.port.js';
import type { ObjectStoragePort } from '../chat/ports/object-storage.port.js';
import { User, AuthProvider } from './schemas/user.schema.js';
import type { UserDocument } from './schemas/user.schema.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(File.name) private fileModel: Model<FileDocument>,
    @Inject(OBJECT_STORAGE_PORT) private storage: ObjectStoragePort,
  ) {}

  async findByEmail(email: string) {
    return this.userModel
      .findOne({ email: email.toLowerCase() })
      .select('+password +avatarObjectKey')
      .exec();
  }

  async findByUsername(username: string) {
    return this.userModel
      .findOne({ username })
      .select('+password +avatarObjectKey')
      .exec();
  }

  // Dùng cho login: identifier có thể là email hoặc username
  async findByIdentifier(identifier: string) {
    return this.userModel
      .findOne({
        $or: [{ email: identifier.toLowerCase() }, { username: identifier }],
      })
      .select('+password +avatarObjectKey')
      .exec();
  }

  async findByGoogleId(googleId: string) {
    return this.userModel.findOne({ googleId }).select('+avatarObjectKey').exec();
  }

  async findById(id: string) {
    return this.userModel.findById(id).select('+avatarObjectKey').exec();
  }

  // Kèm hash mật khẩu (mặc định select: false) — chỉ dùng khi đổi mật khẩu
  async findByIdWithPassword(id: string) {
    return this.userModel
      .findById(id)
      .select('+password +avatarObjectKey')
      .exec();
  }

  // Thông tin user trả cho frontend ở GET /auth/me: id thay _id (ràng buộc 2), không lộ password / __v
  async toProfile(user: UserDocument) {
    const avatarUrl = await this.resolveAvatarUrl(user);
    return {
      id: String(user._id),
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      avatarUrl,
      providers: user.providers,
      // Có provider local = có mật khẩu (tài khoản chỉ dùng Google thì chưa có)
      hasPassword: user.providers.includes(AuthProvider.LOCAL),
      createdAt: (user as any).createdAt,
    };
  }

  async resolveAvatarUrl(user: {
    avatarUrl?: string | null;
    avatarObjectKey?: string | null;
  }): Promise<string | null> {
    const [avatarUrl] = await this.resolveAvatarUrls([user]);
    return avatarUrl;
  }

  async resolveAvatarUrls(
    users: Array<{ avatarUrl?: string | null; avatarObjectKey?: string | null }>,
  ): Promise<Array<string | null>> {
    const keys = [
      ...new Set(
        users
          .map((user) => user.avatarObjectKey)
          .filter((key): key is string => Boolean(key)),
      ),
    ];
    const files = keys.length
      ? await this.fileModel
          .find({
            storageKey: { $in: keys },
            purpose: FilePurpose.AVATAR,
            status: FileStatus.READY,
            deletedAt: null,
          })
          .select('storageKey originalName mimeType')
          .lean()
          .exec()
      : [];
    const filesByKey = new Map(files.map((file) => [file.storageKey, file]));

    return Promise.all(
      users.map(async (user) => {
        if (!user.avatarObjectKey) return user.avatarUrl ?? null;

        const file = filesByKey.get(user.avatarObjectKey);
        if (!file) {
          throw new InternalServerErrorException(
            'Không tìm thấy metadata ảnh đại diện',
          );
        }

        return this.storage.createDownloadUrl({
          key: file.storageKey,
          mimeType: file.mimeType,
          fileName: file.originalName,
        });
      }),
    );
  }

  // PATCH /auth/me — đổi tên hiển thị (AuthService.updateProfile gọi)
  async updateDisplayName(id: string, displayName: string) {
    return this.userModel
      .findByIdAndUpdate(
        id,
        { $set: { displayName } },
        { returnDocument: 'after', runValidators: true },
      )
      .select('+avatarObjectKey')
      .exec();
  }

  async updateAvatar(id: string, avatarObjectKey: string) {
    return this.userModel
      .findByIdAndUpdate(
        id,
        { $set: { avatarUrl: null, avatarObjectKey } },
        { returnDocument: 'after', runValidators: true },
      )
      .select('+avatarObjectKey')
      .exec();
  }

  // Lưu hash mật khẩu mới; thêm provider local để tài khoản Google đặt mật khẩu lần đầu đăng nhập được bằng mật khẩu.
  // Kích hoạt luôn: đặt lại mật khẩu phải mở link trong email → đã chứng minh sở hữu email
  async setPassword(userId: string, passwordHash: string) {
    await this.userModel
      .findByIdAndUpdate(userId, {
        $set: { password: passwordHash, isActivated: true },
        $addToSet: { providers: AuthProvider.LOCAL },
      })
      .exec();
  }

  async activate(userId: string) {
    await this.userModel.findByIdAndUpdate(userId, { $set: { isActivated: true } }).exec();
  }

  async createLocalUser(data: {
    email: string;
    username: string;
    displayName: string;
    password: string;
    isActivated: boolean;
  }) {
    const user = new this.userModel({
      email: data.email.toLowerCase(),
      username: data.username,
      displayName: data.displayName,
      password: data.password,
      isActivated: data.isActivated,
      providers: [AuthProvider.LOCAL],
    });
    return user.save();
  }

  async createGoogleUser(data: {
    email: string;
    username: string;
    displayName?: string;
    googleId: string;
    avatarUrl?: string;
  }) {
    const user = new this.userModel({
      email: data.email.toLowerCase(),
      username: data.username,
      displayName: data.displayName || data.username,
      googleId: data.googleId,
      avatarUrl: data.avatarUrl,
      providers: [AuthProvider.GOOGLE],
    });
    return user.save();
  }

  // Khi user đã có tài khoản local, đăng nhập Google lần đầu bằng cùng email -> gắn thêm googleId.
  // dropPassword (tài khoản chưa kích hoạt): mật khẩu có thể do người khác đặt khi đăng ký bằng email này
  // -> xoá mật khẩu và bỏ provider local, chỉ còn đăng nhập bằng Google
  async linkGoogleAccount(
    userId: string,
    googleId: string,
    avatarUrl: string | undefined,
    dropPassword: boolean,
  ): Promise<UserDocument> {
    const fields = { googleId, ...(avatarUrl ? { avatarUrl } : {}) };
    const updated = await this.userModel
      .findByIdAndUpdate(
        userId,
        dropPassword
          ? {
              $set: { ...fields, isActivated: true, providers: [AuthProvider.GOOGLE] },
              $unset: { password: 1 },
            }
          : { $set: fields, $addToSet: { providers: AuthProvider.GOOGLE } },
        { new: true },
      )
      .select('+avatarObjectKey')
      .exec();

    // Về lý thuyết không xảy ra vì userId lấy từ user vừa tìm thấy ngay trước đó,
    // nhưng vẫn xử lý để đảm bảo kiểu dữ liệu trả về không phải null.
    if (!updated) {
      throw new InternalServerErrorException('Không tìm thấy user để liên kết tài khoản Google');
    }
    return updated;
  }

  // Tạo username không trùng khi tạo user mới từ Google (vd: "nguyenvana", "nguyenvana1"...)
  async ensureUniqueUsername(base: string): Promise<string> {
    const cleanBase = base.replace(/[^a-zA-Z0-9_]/g, '') || 'user';
    let candidate = cleanBase;
    let suffix = 0;
    while (await this.userModel.exists({ username: candidate })) {
      suffix += 1;
      candidate = `${cleanBase}${suffix}`;
    }
    return candidate;
  }
}
