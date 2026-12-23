import { IsBoolean, IsMongoId } from 'class-validator';

// Payload socket chat:pin — pinned: true = ghim, false = bỏ ghim
export class ChatPinDto {
  @IsMongoId()
  roomId!: string;

  @IsMongoId()
  messageId!: string;

  @IsBoolean()
  pinned!: boolean;
}
