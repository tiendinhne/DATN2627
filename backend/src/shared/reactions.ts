// Cảm xúc được phép thả trong buổi học — dùng chung backend (validate) + frontend (nút bấm), import qua @shared/reactions (ADR-024)
// Chỉ hằng số (spec docs/task/reaction/reaction_spec.md §1)
export const MEETING_REACTIONS = ['👍', '👏', '😂', '❤️', '🎉', '😮'] as const;

export type MeetingReaction = (typeof MEETING_REACTIONS)[number];
