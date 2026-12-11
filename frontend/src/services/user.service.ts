import type { MyProfile } from '@/types/backend';
import { request } from './api';

// Thông tin tài khoản của người đang đăng nhập (createdAt, hasPassword…). Đổi tên: useAuth().updateDisplayName
export const getMyProfile = (token: string) => request<MyProfile>(token, '/auth/me');

// Đổi mật khẩu / đặt lần đầu (tài khoản Google bỏ trống currentPassword). Gửi kèm cookie refresh
// (request có credentials: 'include') → backend giữ phiên này, đăng xuất các phiên khác (ADR-027)
export const changePassword = (token: string, data: { currentPassword?: string; newPassword: string }) =>
  request<void>(token, '/auth/password', { method: 'POST', body: JSON.stringify(data) });

export interface AvatarUploadResponse {
  fileId: string;
  upload: {
    method: 'PUT';
    url: string;
    headers: { 'Content-Type': string };
    expiresInSeconds: number;
  };
}

export interface UpdatedAvatarProfile {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string;
}

export const createAvatarUpload = (
  token: string,
  data: { originalName: string; mimeType: string; sizeBytes: number },
) =>
  request<AvatarUploadResponse>(token, '/auth/avatar/upload', {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const completeAvatarUpload = (token: string, fileId: string) =>
  request<UpdatedAvatarProfile>(token, `/auth/avatar/${encodeURIComponent(fileId)}/complete`, {
    method: 'POST',
  });
