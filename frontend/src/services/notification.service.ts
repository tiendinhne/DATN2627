import { NotificationType } from "@shared/enums";
import { request } from "./api";

// Một thông báo ở chuông (spec notification §3) — backend lưu trong Redis, tối đa 20 cái
export interface NotificationItem {
  id: string;
  type: NotificationType;
  roomId: string;
  text: string;
  createdAt: string;
}

// GET /notifications — mới nhất trước, kèm số chưa đọc
export const listNotifications = (token: string) =>
  request<{ items: NotificationItem[]; unreadCount: number }>(token, "/notifications");

// POST /notifications/read — mở chuông = đã đọc hết
export const markNotificationsRead = (token: string) =>
  request<void>(token, "/notifications/read", { method: "POST" });
