import type {
  JoinMeetingResponse,
  Meeting,
  MeetingListResponse,
  MeetingSchedule,
  MeetingWhiteboard,
  MyMeetingStats,
  ScheduleListResponse,
} from '@/types/backend';
import { request } from './api';

export const startMeeting = (token: string, roomId: string, title: string) =>
  request<Meeting>(token, `/rooms/${roomId}/meetings`, { method: 'POST', body: JSON.stringify({ title }) });

// 20 buổi gần nhất — theo backend spec §11.2
export const listMeetings = (token: string, roomId: string) =>
  request<MeetingListResponse>(token, `/rooms/${roomId}/meetings?page=1&limit=20`);

export const getMyMeetingStats = (token: string) =>
  request<MyMeetingStats>(token, '/meetings/me/stats');

export const getMyLifetimeMeetingStats = (token: string) =>
  request<MyMeetingStats>(token, '/meetings/me/stats/all-time');

export const joinMeeting = (token: string, meetingId: string) =>
  request<JoinMeetingResponse>(token, `/meetings/${meetingId}/join`, { method: 'POST' });

export const endMeeting = (token: string, meetingId: string) =>
  request<void>(token, `/meetings/${meetingId}/end`, { method: 'POST' });

// Bảng đã lưu của buổi đã kết thúc — 409 nếu buổi còn đang diễn ra
export const getMeetingWhiteboard = (token: string, meetingId: string) =>
  request<MeetingWhiteboard>(token, `/meetings/${meetingId}/whiteboard`);

// Lịch hẹn họp — chỉ HOST tạo / huỷ (backend kiểm quyền). scheduledAt là ISO UTC
export const createSchedule = (
  token: string,
  roomId: string,
  body: { title: string; scheduledAt: string; durationMinutes: number },
) =>
  request<MeetingSchedule>(token, `/rooms/${roomId}/schedules`, { method: 'POST', body: JSON.stringify(body) });

export const listRoomSchedules = (token: string, roomId: string) =>
  request<ScheduleListResponse>(token, `/rooms/${roomId}/schedules`);

export const listUpcomingSchedules = (token: string) =>
  request<ScheduleListResponse>(token, '/schedules/upcoming');

export const deleteSchedule = (token: string, scheduleId: string) =>
  request<void>(token, `/schedules/${scheduleId}`, { method: 'DELETE' });
