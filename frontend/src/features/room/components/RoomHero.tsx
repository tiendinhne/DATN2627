"use client";

import {
  ArrowLeft,
  Edit3,
  LogOut,
  MoreHorizontal,
  Settings,
  Trash2,
  Users,
  Video
} from "lucide-react";
import type { RoomRole } from "../types";

interface RoomHeroProps {
  roomName: string;
  description: string;
  role: RoomRole;
  actionsOpen: boolean;
  onToggleActions: () => void;
  onInvite: () => void;
  onStartMeeting: () => void;
  hasActiveMeeting: boolean;
  onJoinMeeting: () => void;
  onEdit: () => void;
  onSettings: () => void;
  onDelete: () => void;
  onLeave: () => void;
  onBack: () => void;
}

export function RoomHero({
  roomName,
  description,
  role,
  actionsOpen,
  onToggleActions,
  onInvite,
  onStartMeeting,
  hasActiveMeeting,
  onJoinMeeting,
  onEdit,
  onSettings,
  onDelete,
  onLeave,
  onBack,
}: RoomHeroProps) {
  return (
    <>
      <button className="back-link" onClick={onBack} type="button">
        <ArrowLeft size={16} /> Quay lại
      </button>

      {/* Thành viên + chưa có buổi học: chỉ còn nút "..." → màn hẹp cho nằm cùng hàng với tên phòng */}
      <section className={role !== "owner" && !hasActiveMeeting ? "room-hero icon-only-actions" : "room-hero"}>
        <div className="room-symbol">
          {roomName?.trim()?.charAt(0).toUpperCase() || "R"}
        </div>
        <div className="min-w-0">
          <div className="room-role-line">
            <p className="eyebrow">
              PHÒNG HỌC · {role === "owner" ? "BẠN LÀ CHỦ PHÒNG" : "BẠN LÀ THÀNH VIÊN"}
            </p>
          </div>
          <h1>{roomName}</h1>
          <p>{description}</p>
        </div>

        <div className="room-owner-actions">
          {role === "owner" && (
            <button className="button secondary" onClick={onInvite} type="button">
              <Users size={17} /> Mời thành viên
            </button>
          )}
          {/* Đang có buổi học → vào buổi đó, không mở hộp thoại tạo mới. Chưa có → chỉ HOST được bắt đầu */}
          {hasActiveMeeting ? (
            <button className="button primary" onClick={onJoinMeeting} type="button">
              <Video size={17} /> Tham gia cuộc họp
            </button>
          ) : (
            role === "owner" && (
              <button className="button primary" onClick={onStartMeeting} type="button">
                <Video size={17} /> Bắt đầu cuộc họp
              </button>
            )
          )}
          <div className="actions-menu-wrap">
            <button
              className="icon-button"
              onClick={onToggleActions}
              aria-label="Thao tác phòng"
              type="button"
            >
              <MoreHorizontal size={19} />
            </button>
            {actionsOpen && (
              <div className="room-actions-menu">
                {/* <p className="room-actions-title">THAO TÁC PHÒNG</p> */}

                {role === "owner" ? (
                  <>
                    <button onClick={onEdit} type="button">
                      <Edit3 size={16} />
                      <span>Chỉnh sửa phòng</span>
                    </button>

                    <button onClick={onInvite} type="button">
                      <Users size={16} />
                      <span>Mời thành viên</span>
                    </button>

                    <button onClick={onSettings} type="button">
                      <Settings size={16} />
                      <span>Cài đặt phòng</span>
                    </button>

                    <div className="room-actions-divider" />

                    <button
                      className="destructive"
                      onClick={onDelete}
                      type="button"
                    >
                      <Trash2 size={16} />
                      <span>Xóa phòng</span>
                    </button>
                  </>
                ) : (
                  <button
                    className="destructive"
                    onClick={onLeave}
                    type="button"
                  >
                    <LogOut size={16} />
                    <span>Rời khỏi phòng</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
}

export default RoomHero;
