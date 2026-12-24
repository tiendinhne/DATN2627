export enum RoomStatus {
  ACTIVE = 'ACTIVE',
  DISSOLVED = 'DISSOLVED',
}

// Bản ghi chờ trong room_requests (spec membership §2.1): người dùng xin vào, hoặc HOST mời
export enum RoomRequestType {
  REQUEST = 'REQUEST',
  INVITE = 'INVITE',
}

export enum RoomRole {
  HOST = 'HOST',
  MEMBER = 'MEMBER',
}

export enum MeetingStatus {
  ACTIVE = 'ACTIVE',
  ENDED = 'ENDED',
}

export enum EndReason {
  HOST_ENDED = 'HOST_ENDED',
  AUTO_EMPTY = 'AUTO_EMPTY',
  HOST_TIMEOUT = 'HOST_TIMEOUT',
  ROOM_DISSOLVED = 'ROOM_DISSOLVED',
}

export enum MessageType {
  TEXT = 'TEXT',
  FILE = 'FILE',
  SYSTEM = 'SYSTEM',
}

export enum FilePurpose {
  CHAT_ATTACHMENT = 'CHAT_ATTACHMENT',
  AVATAR = 'AVATAR',
  WHITEBOARD_IMAGE = 'WHITEBOARD_IMAGE',
}

// Loại nội dung AI sinh ra (đề cương §4.2)
export enum AiRequestKind {
  DIAGRAM = 'DIAGRAM',
  MINDMAP = 'MINDMAP',
  FLOWCHART = 'FLOWCHART',
}

// Kết quả một lần gọi AI — dùng để thống kê trong báo cáo (đề cương §5.9)
export enum AiRequestStatus {
  SUCCESS = 'SUCCESS',
  PROVIDER_ERROR = 'PROVIDER_ERROR',
  INVALID_OUTPUT = 'INVALID_OUTPUT', // output AI không qua validate
  TIMEOUT = 'TIMEOUT',
  RATE_LIMITED = 'RATE_LIMITED',
}

// Loại thông báo ở chuông (spec notification §2) — frontend dùng để biết có mở được phòng không
export enum NotificationType {
  MEETING_STARTED = 'MEETING_STARTED',
  KICKED = 'KICKED',
  ROOM_DISSOLVED = 'ROOM_DISSOLVED',
  JOIN_REQUESTED = 'JOIN_REQUESTED',
  JOIN_APPROVED = 'JOIN_APPROVED',
  JOIN_DECLINED = 'JOIN_DECLINED',
  INVITED = 'INVITED',
  INVITE_ACCEPTED = 'INVITE_ACCEPTED',
  // Lịch hẹn họp [phát triển thêm] (ADR-046): hẹn mới / huỷ / nhắc trước giờ họp
  MEETING_SCHEDULED = 'MEETING_SCHEDULED',
  MEETING_SCHEDULE_CANCELLED = 'MEETING_SCHEDULE_CANCELLED',
  MEETING_REMINDER = 'MEETING_REMINDER',
}
