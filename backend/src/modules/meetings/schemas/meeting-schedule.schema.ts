import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
// Field tham chiếu dùng SchemaTypes.ObjectId: Types.ObjectId bị @nestjs/mongoose biến thành Mixed (không ép kiểu)
import { Document, SchemaTypes, Types } from 'mongoose';

export type MeetingScheduleDocument = MeetingSchedule & Document;

// Lịch hẹn họp [phát triển thêm] — chỉ để hiển thị, không tạo meeting / room LiveKit
// (spec docs/task/meeting/meeting-schedule-spec-plan.md)
@Schema({ timestamps: true, collection: 'meeting_schedules' })
export class MeetingSchedule {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Room', required: true })
  roomId!: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: 100 })
  title!: string;

  // Giờ bắt đầu (UTC)
  @Prop({ type: Date, required: true })
  scheduledAt!: Date;

  // = scheduledAt + thời lượng. Lưu sẵn để lọc "chưa kết thúc" (endsAt > now) bằng index
  @Prop({ type: Date, required: true })
  endsAt!: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  createdBy!: Types.ObjectId;

  // Lúc đã gửi thông báo nhắc trước giờ họp; null = chưa nhắc.
  // Job nhắc set field này bằng findOneAndUpdate → mỗi lịch chỉ 1 instance nhắc
  @Prop({ type: Date, default: null })
  remindedAt?: Date | null;
}

export const MeetingScheduleSchema = SchemaFactory.createForClass(MeetingSchedule);

// Cả lịch của 1 phòng lẫn lịch sắp tới của user đều lọc roomId + endsAt > now
MeetingScheduleSchema.index({ roomId: 1, endsAt: 1 });
// Job nhắc: tìm lịch chưa nhắc sắp bắt đầu
MeetingScheduleSchema.index({ remindedAt: 1, scheduledAt: 1 });
