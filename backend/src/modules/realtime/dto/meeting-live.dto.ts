import { IsBoolean, IsIn, IsMongoId } from 'class-validator';
import { MEETING_REACTIONS } from '../../../shared/reactions.js';
import type { MeetingReaction } from '../../../shared/reactions.js';

// meeting:reaction — chỉ nhận 1 trong 6 emoji cố định (spec reaction §2)
export class MeetingReactionDto {
  @IsMongoId()
  meetingId!: string;

  @IsIn(MEETING_REACTIONS)
  emoji!: MeetingReaction;
}

// meeting:hand — giơ / hạ tay của chính mình
export class MeetingHandDto {
  @IsMongoId()
  meetingId!: string;

  @IsBoolean()
  raised!: boolean;
}
