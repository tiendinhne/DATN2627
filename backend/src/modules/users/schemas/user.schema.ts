import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type UserDocument = User & Document;

export enum AuthProvider {
  LOCAL = 'local',
  GOOGLE = 'google',
}

@Schema({ timestamps: true, collection: 'users' })
export class User {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ required: true, unique: true, trim: true })
  username!: string;

  @Prop({ required: true, trim: true, maxlength: 60 })
  displayName!: string;

  @Prop({ required: false, select: false })
  password?: string;

  @Prop({ required: false, unique: true, sparse: true })
  googleId?: string;

  @Prop({ type: String, required: false, default: null })
  avatarUrl?: string | null;

  // Key S3 nội bộ; không rò ra response, URL xem ảnh luôn được ký lại theo thời hạn.
  @Prop({ type: String, required: false, select: false, default: null })
  avatarObjectKey?: string | null;

  @Prop({ type: Date, required: false, default: null })
  lastLoginAt?: Date | null;

  @Prop({ type: [String], enum: AuthProvider, default: [AuthProvider.LOCAL] })
  providers!: AuthProvider[];

  // false = mới đăng ký, chưa mở link trong email. Mặc định true: tài khoản cũ (không có field này)
  // và tài khoản Google đăng nhập được ngay, không cần migration
  @Prop({ type: Boolean, default: true })
  isActivated!: boolean;
}

export const UserSchema = SchemaFactory.createForClass(User);
