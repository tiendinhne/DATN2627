// Kiểu dữ liệu khớp response của backend (docs/api/endpoint.md)
export type RoomRole = 'HOST' | 'MEMBER';

export interface Room {
  id: string;
  name: string;
  description: string;
  joinCode: string;
  ownerId: string;
  status: 'ACTIVE' | 'DISSOLVED';
  memberCount: number;
  createdAt: string;
  myRole: RoomRole;
  hasActiveMeeting?: boolean;
}

export interface RoomListResponse {
  items: Room[];
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface RoomSearchResponse {
  rooms: Array<{ id: string; name: string }>;
}

// POST /rooms/join (spec membership §5.1): thành viên → JOINED; chưa là thành viên → PENDING chờ HOST duyệt
export type JoinRoomResponse =
  | { status: 'JOINED'; room: Room }
  | { status: 'PENDING'; room: { id: string; name: string } };

export type RoomRequestType = 'REQUEST' | 'INVITE';

// GET /rooms/:roomId/requests — HOST xem yêu cầu vào phòng / lời mời đang chờ
export interface RoomPendingItem {
  userId: string;
  type: RoomRequestType;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  createdAt: string;
}

// GET /rooms/invitations — lời mời vào phòng của tôi
export interface MyInvitation {
  roomId: string;
  roomName: string;
  invitedByName: string;
  createdAt: string;
}

export interface RoomMember {
  userId: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: RoomRole;
  joinedAt: string;
}

export interface RoomUserSearchResult {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export type MeetingStatus = 'ACTIVE' | 'ENDED';
export type EndReason = 'HOST_ENDED' | 'HOST_TIMEOUT' | 'AUTO_EMPTY' | 'ROOM_DISSOLVED';

export interface Meeting {
  id: string;
  roomId: string;
  title: string;
  status: MeetingStatus;
  createdBy: string;
  startedAt: string;
  endedAt: string | null;
  endReason: EndReason | null;
  peakParticipants: number;
  totalParticipants: number;
  messageCount: number;
  durationSeconds: number;
  hasWhiteboard?: boolean;
  whiteboardLastPersistedAt?: string | null;
  // Chỉ có trong GET /rooms/:roomId/meetings: số người đang ở trong buổi học ACTIVE (meeting đã kết thúc → 0)
  onlineParticipants?: number;
}

export interface MeetingListResponse {
  items: Meeting[];
  page: number;
  limit: number;
  hasMore: boolean;
}

// Lịch hẹn họp — GET /schedules/upcoming, GET /rooms/:roomId/schedules
export interface MeetingSchedule {
  id: string;
  roomId: string;
  roomName: string;
  memberCount: number;
  title: string;
  scheduledAt: string;
  endsAt: string;
  durationMinutes: number;
  createdBy: string;
}

export interface ScheduleListResponse {
  items: MeetingSchedule[];
}

export interface MyMeetingStats {
  meetingCount: number;
  totalDurationSeconds: number;
}

export interface JoinMeetingResponse {
  token: string;
  livekitUrl: string;
  myRole: RoomRole;
  meeting: Meeting;
}

// GET /meetings/:meetingId/whiteboard — bảng đã lưu của buổi đã kết thúc (element Excalidraw, chỉ để xem)
export interface MeetingWhiteboard {
  meetingId: string;
  elements: unknown[];
  elementCount: number;
  lastPersistedAt: string | null;
}

// GET /auth/me (docs/api/endpoint.md)
export interface MyProfile {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  providers: ('local' | 'google')[];
  hasPassword: boolean; // false = tài khoản chỉ dùng Google, chưa đặt mật khẩu
  createdAt: string;
}
