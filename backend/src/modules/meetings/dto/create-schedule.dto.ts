import { Transform } from 'class-transformer';
import { IsISO8601, IsInt, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

// Bỏ khoảng trắng 2 đầu trước khi validate (tên toàn dấu cách = rỗng)
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

// POST /rooms/:roomId/schedules — "phải ở tương lai" kiểm trong service (cần so với giờ hiện tại)
export class CreateScheduleDto {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Tên lịch họp không được để trống' })
  @MaxLength(100, { message: 'Tên lịch họp tối đa 100 ký tự' })
  title!: string;

  // Frontend gửi ISO UTC (toISOString) — backend không xử lý múi giờ
  @IsISO8601({ strict: true }, { message: 'Thời gian bắt đầu không hợp lệ' })
  scheduledAt!: string;

  @IsInt({ message: 'Thời lượng phải là số phút' })
  @Min(15, { message: 'Thời lượng tối thiểu 15 phút' })
  @Max(240, { message: 'Thời lượng tối đa 240 phút' })
  durationMinutes!: number;
}
