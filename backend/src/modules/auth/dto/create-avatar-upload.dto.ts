import { Type } from 'class-transformer';
import { IsIn, IsInt, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024;
export const AVATAR_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export class CreateAvatarUploadDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  originalName!: string;

  @IsString()
  @IsIn(AVATAR_MIME_TYPES)
  mimeType!: (typeof AVATAR_MIME_TYPES)[number];

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_AVATAR_SIZE_BYTES)
  sizeBytes!: number;
}
