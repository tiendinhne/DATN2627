import type { Room } from "@/types";

export type { Room };

export type RoomRole = "owner" | "member";

export interface RoomMember {
  userId?: string;
  name: string;
  email: string;
  initials: string;
  role: "Chủ phòng" | "Thành viên";
  online?: boolean;
  color: string;
  joinedDate?: string;
  avatarUrl?: string | null;
}

export type RoomDialogType =
  | "edit"
  | "invite"
  | "start"
  | "end"
  | "delete"
  | "remove"
  | "leave"
  | "settings"
  | null;
