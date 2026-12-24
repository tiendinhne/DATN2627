import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsIn,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class ListMessagesQueryDto {
  @IsOptional()
  @IsMongoId()
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;

  @IsOptional()
  @IsMongoId()
  meetingId?: string;

  @IsOptional()
  @IsMongoId()
  around?: string;

  // Tab Tài liệu [phát triển thêm]: chỉ lấy tin có ảnh / file (không phải ảnh) / link
  @IsOptional()
  @IsIn(['image', 'file', 'link'])
  kind?: 'image' | 'file' | 'link';

  // Tìm theo tên file — chỉ dùng với kind=image|file (service kiểm)
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  q?: string;
}

// GET /rooms/:roomId/files/:fileId/download-url?download=1 — nút tải xuống ép attachment
export class DownloadUrlQueryDto {
  @IsOptional()
  @IsIn(['1'])
  download?: '1';
}

export class SearchMessagesQueryDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  q!: string;

  @IsOptional()
  @IsIn(['all', 'room', 'meeting'])
  scope: 'all' | 'room' | 'meeting' = 'all';

  @IsOptional()
  @IsMongoId()
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}
