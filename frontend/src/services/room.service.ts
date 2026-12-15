import type {
  JoinRoomResponse,
  MyInvitation,
  Room,
  RoomListResponse,
  RoomPendingItem,
  RoomSearchResponse,
  RoomMember,
  RoomUserSearchResult,
} from '@/types/backend';
import { request } from './api';

export const listMyRooms = (token: string, page = 1) =>
  request<RoomListResponse>(token, `/rooms?page=${page}&limit=20`);

export const searchMyRooms = (token: string, query: string) =>
  request<RoomSearchResponse>(
    token,
    `/rooms/search?q=${encodeURIComponent(query)}`,
  );

export const createRoom = (token: string, data: { name: string; description?: string }) =>
  request<Room>(token, '/rooms', { method: 'POST', body: JSON.stringify(data) });

export const joinRoom = (token: string, code: string) =>
  request<JoinRoomResponse>(token, '/rooms/join', { method: 'POST', body: JSON.stringify({ code }) });

export const getRoom = (token: string, roomId: string) =>
  request<Room>(token, `/rooms/${roomId}`);

export const updateRoom = (token: string, roomId: string, data: { name?: string; description?: string }) =>
  request<Room>(token, `/rooms/${roomId}`, { method: 'PATCH', body: JSON.stringify(data) });

export const listMembers = (token: string, roomId: string) =>
  request<RoomMember[]>(token, `/rooms/${roomId}/members`);

export const searchRoomUsers = (token: string, roomId: string, query: string) =>
  request<RoomUserSearchResult[]>(
    token,
    `/rooms/${roomId}/members/search?q=${encodeURIComponent(query)}`,
  );

// HOST mời bằng email (thay cho thêm trực tiếp) — JOINED nếu người đó đang xin vào
export const inviteMember = (token: string, roomId: string, email: string) =>
  request<{ status: 'INVITED' | 'JOINED' }>(token, `/rooms/${roomId}/invitations`, {
    method: 'POST',
    body: JSON.stringify({ email }),
  });

export const listRoomRequests = (token: string, roomId: string) =>
  request<{ items: RoomPendingItem[] }>(token, `/rooms/${roomId}/requests`);

export const approveRequest = (token: string, roomId: string, userId: string) =>
  request<void>(token, `/rooms/${roomId}/requests/${userId}/approve`, { method: 'POST' });

// HOST từ chối yêu cầu hoặc hủy lời mời
export const removeRequest = (token: string, roomId: string, userId: string) =>
  request<void>(token, `/rooms/${roomId}/requests/${userId}`, { method: 'DELETE' });

export const listMyInvitations = (token: string) =>
  request<{ items: MyInvitation[] }>(token, '/rooms/invitations');

export const acceptInvitation = (token: string, roomId: string) =>
  request<{ room: Room }>(token, `/rooms/${roomId}/invitations/accept`, { method: 'POST' });

export const declineInvitation = (token: string, roomId: string) =>
  request<void>(token, `/rooms/${roomId}/invitations/me`, { method: 'DELETE' });

export const kickMember = (token: string, roomId: string, userId: string) =>
  request<void>(token, `/rooms/${roomId}/members/${userId}`, { method: 'DELETE' });

export const leaveRoom = (token: string, roomId: string) =>
  request<void>(token, `/rooms/${roomId}/members/me`, { method: 'DELETE' });

export const dissolveRoom = (token: string, roomId: string) =>
  request<void>(token, `/rooms/${roomId}/dissolve`, { method: 'POST' });
