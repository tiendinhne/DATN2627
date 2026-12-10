import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
// Field tham chiếu dùng SchemaTypes.ObjectId: Types.ObjectId bị @nestjs/mongoose biến thành Mixed (không ép kiểu)
import { Document, SchemaTypes, Types } from 'mongoose';
import { RoomRequestType } from '../../../shared/enums.js';

// Hết hạn sau 3 ngày (spec membership §2.2): TTL index, Mongo tự xoá → không cần cron / distributed lock
export const REQUEST_TTL_SECONDS = 3 * 24 * 60 * 60;

export type RoomRequestDocument = RoomRequest & Document;

// Việc đang chờ: người dùng xin vào (REQUEST) hoặc HOST mời (INVITE).
// Xử lý xong (duyệt / từ chối / hủy / chấp nhận) = xoá bản ghi, không giữ lịch sử
@Schema({ collection: 'room_requests' })
export class RoomRequest {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Room', required: true })
  roomId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ type: String, enum: RoomRequestType, required: true })
  type!: RoomRequestType;

  // Chỉ có với INVITE: HOST đã mời
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  invitedBy?: Types.ObjectId | null;

  // Mốc hết hạn (TTL). Nhập mã lại khi đang chờ KHÔNG đặt lại → không gia hạn mãi được
  @Prop({ type: Date, default: () => new Date() })
  createdAt!: Date;
}

export const RoomRequestSchema = SchemaFactory.createForClass(RoomRequest);

// Mỗi người tối đa 1 việc đang chờ / phòng — cũng là chốt chặn race "nhập mã đúng lúc HOST mời"
RoomRequestSchema.index({ roomId: 1, userId: 1 }, { unique: true });
RoomRequestSchema.index({ roomId: 1, type: 1 });
RoomRequestSchema.index({ userId: 1, type: 1 });
RoomRequestSchema.index({ createdAt: 1 }, { expireAfterSeconds: REQUEST_TTL_SECONDS });
