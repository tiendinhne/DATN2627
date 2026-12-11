import { IsBoolean, IsMongoId } from 'class-validator';

export class ChatTypingDto {
  @IsMongoId()
  roomId!: string;

  @IsBoolean()
  isTyping!: boolean;
}
