"use client";

import {
  CalendarDays,
  Copy,
  FileText,
  MessageSquare,
  MoreHorizontal,
  PanelsTopLeft,
  Radio,
  Video,
} from "lucide-react";
import { useState } from "react";
import type { Meeting } from "@/types";
import type { RoomRole } from "../types";

interface RoomOverviewTabProps {
  role: RoomRole;
  roomInfo?: {
    joinCode?: string;
    ownerName?: string;
    memberCount?: number;
    createdAt?: string;
  };
  activeMeeting?: {
    id: string;
    title: string;
    participantCount?: number;
  } | null;
  recentMeetings?: Meeting[];
  latestMessageAt?: string | null;
  onJoinMeeting: (meetingId?: string) => void;
  onReviewMeeting: (meetingId: string) => void;
  onReviewMeetingChat: (meetingId: string, meetingTitle: string) => void;
  onEndMeeting: () => void;
  onShowAllMeetings: () => void;
}

export function RoomOverviewTab({
  role,
  roomInfo,
  activeMeeting,
  recentMeetings,
  latestMessageAt,
  onJoinMeeting,
  onReviewMeeting,
  onReviewMeetingChat,
  onEndMeeting,
  onShowAllMeetings,
}: RoomOverviewTabProps) {
  const [copied, setCopied] = useState(false);
  const [openMeetingMenuId, setOpenMeetingMenuId] = useState<string | null>(null);

  const joinCode = roomInfo?.joinCode || "—";
  // Backend trả meetings mới nhất trước; tổng quan chỉ hiện tối đa 4 meeting.
  const displayMeetings = (recentMeetings ?? []).slice(0, 4);
  const latestMeetingAt = recentMeetings?.[0]?.startedAt ?? null;
  const latestBoardAt =
    recentMeetings
      ?.map((meeting) => meeting.whiteboardLastPersistedAt)
      .filter((timestamp): timestamp is string => Boolean(timestamp))
      .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] ?? null;
  const formatActivityTime = (timestamp: string | null | undefined) => {
    if (!timestamp) return "Chưa có hoạt động";
    const time = new Date(timestamp).getTime();
    if (!Number.isFinite(time)) return "Chưa có hoạt động";
    const elapsedMinutes = Math.floor((Date.now() - time) / 60_000);
    if (elapsedMinutes < 1) return "Vừa xong";
    if (elapsedMinutes < 60) return `${elapsedMinutes} phút trước`;
    const elapsedHours = Math.floor(elapsedMinutes / 60);
    if (elapsedHours < 24) return `${elapsedHours} giờ trước`;
    const elapsedDays = Math.floor(elapsedHours / 24);
    if (elapsedDays < 7) return `${elapsedDays} ngày trước`;
    return new Date(time).toLocaleString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(joinCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="room-layout">
      <div className="space-y-5">
        {activeMeeting ? (
          <section className="live-meeting-card">
            <div className="live-visual">
              <div className="live-rings">
                <Video size={27} />
              </div>
            </div>
            <div className="flex-1">
              <div className="live-label">
                <Radio size={13} /> ĐANG DIỄN RA
              </div>
              <h2>{activeMeeting.title}</h2>
              <p>
                {/* Số người đang ở trong buổi học — 0 khi mọi người đã rời (buổi học tự kết thúc sau 3 phút) */}
                {activeMeeting.participantCount
                  ? `${activeMeeting.participantCount} người đang trong buổi học`
                  : "Chưa có ai trong buổi học"}
              </p>
            </div>
            <div className="live-actions">
              <button
                className="button white"
                onClick={() => onJoinMeeting(activeMeeting.id)}
                type="button"
              >
                Tham gia ngay <Video size={17} />
              </button>
              {role === "owner" && (
                <button
                  className="button end-meeting-button"
                  onClick={onEndMeeting}
                  type="button"
                >
                  Kết thúc
                </button>
              )}
            </div>
          </section>
        ) : (
          <section className="live-meeting-card" style={{ opacity: 0.9 }}>
            <div className="live-visual">
              <div className="live-rings">
                <Video size={27} />
              </div>
            </div>
            <div className="flex-1">
              <div className="live-label">
                <Radio size={13} /> PHÒNG TRỰC TUYẾN
              </div>
              <h2>Chưa có cuộc họp nào đang diễn ra</h2>
              <p>Chủ phòng có thể bấm Bắt đầu cuộc họp để tạo phiên học mới.</p>
            </div>
            <div className="live-actions">
              {role === "owner" && (
                <button
                  className="button white"
                  onClick={() => onJoinMeeting()}
                  type="button"
                >
                  Bắt đầu ngay <Video size={17} />
                </button>
              )}
            </div>
          </section>
        )}

        <section className="panel-card">
          <div className="section-heading">
            <div>
              <h2>Cuộc họp gần đây</h2>
              <p>Whiteboard được lưu riêng theo từng cuộc họp</p>
            </div>
            <button className="text-button" onClick={onShowAllMeetings} type="button">
              Xem tất cả
            </button>
          </div>
           {displayMeetings.length === 0 ? (
         <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
            <CalendarDays size={20} />
          </div>
          <p className="text-sm text-slate-400">
            Chưa có cuộc họp nào gần đây.
          </p>
          </div>
          ) : (
            displayMeetings.map((meeting) => (
              <div className="history-row" key={meeting.id}>
                <button
                  className="history-row-main"
                  onClick={() =>
                    meeting.status === "Completed"
                      ? onReviewMeeting(meeting.id)
                      : onJoinMeeting(meeting.id)
                  }
                  disabled={meeting.status === "Completed" && !meeting.hasWhiteboard}
                  type="button"
                >
                  <span className="history-icon">
                    <Video size={18} />
                  </span>
                  <span className="flex-1 text-left">
                    <strong>{meeting.title}</strong>
                    <small>
                      {meeting.date} · {meeting.duration}
                    </small>
                  </span>
                  <span
                    className={`board-badge${meeting.hasWhiteboard ? "" : " empty"}`}
                  >
                    {meeting.hasWhiteboard && <FileText size={14} />}
                    {meeting.hasWhiteboard ? "Có bảng vẽ" : "Không có bảng vẽ"}
                  </span>
                </button>
                <div className="actions-menu-wrap">
                  <button
                    className="icon-button"
                    aria-label={`Thao tác cuộc họp ${meeting.title}`}
                    aria-expanded={openMeetingMenuId === meeting.id}
                    onClick={() =>
                      setOpenMeetingMenuId((current) =>
                        current === meeting.id ? null : meeting.id,
                      )
                    }
                    type="button"
                  >
                    <MoreHorizontal size={19} />
                  </button>
                  {openMeetingMenuId === meeting.id && (
                    <div className="room-actions-menu meeting-history-menu">
                      <p>CUỘC HỌP</p>
                      {meeting.status === "Completed" && meeting.hasWhiteboard && (
                        <button
                          onClick={() => {
                            setOpenMeetingMenuId(null);
                            onReviewMeeting(meeting.id);
                          }}
                          type="button"
                        >
                          <PanelsTopLeft size={16} />
                          <span>Xem bảng vẽ</span>
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setOpenMeetingMenuId(null);
                          onReviewMeetingChat(meeting.id, meeting.title);
                        }}
                        type="button"
                      >
                        <MessageSquare size={16} />
                        <span>Xem tin nhắn</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      </div>

      <aside className="space-y-5">
        <section className="panel-card info-card">
          <h2>Thông tin phòng</h2>
          <dl>
            <div>
              <dt>Chủ phòng</dt>
              <dd>
                {/* <span className="mini-avatar">AN</span> */}
                {roomInfo?.ownerName || "Chủ phòng"}
              </dd>
            </div>
            <div>
              <dt>Thành viên</dt>
              <dd>{roomInfo?.memberCount || 1} người</dd>
            </div>
            <div>
              <dt>Ngày tạo</dt>
              <dd>{roomInfo?.createdAt || "Gần đây"}</dd>
            </div>
          </dl>
          <div className="room-code">
            <span>
              <small>MÃ PHÒNG</small>
              <strong>{joinCode}</strong>
            </span>
            <button
              className="icon-button"
              onClick={handleCopyCode}
              type="button"
              aria-label="Sao chép mã phòng"
            >
              <Copy size={17} />
            </button>
          </div>
        </section>

        <section className="panel-card">
          <div className="section-heading compact">
            <div>
              <h2>Hoạt động gần đây</h2>
            </div>
          </div>
          <div className="activity">
            <span className="activity-icon">
              <MessageSquare size={16} />
            </span>
            <p>
              <strong>Tin nhắn mới nhất</strong> trong phòng
              <small>{formatActivityTime(latestMessageAt)}</small>
            </p>
          </div>
          <div className="activity">
            <span className="activity-icon purple">
              <FileText size={16} />
            </span>
            <p>
              Bảng vẽ được cập nhật gần nhất
              <small>{formatActivityTime(latestBoardAt)}</small>
            </p>
          </div>
          <div className="activity">
            <span className="activity-icon green">
              <CalendarDays size={16} />
            </span>
            <p>
              Cuộc họp gần nhất bắt đầu
              <small>{formatActivityTime(latestMeetingAt)}</small>
            </p>
          </div>
        </section>
      </aside>
    </div>
  );
}

export default RoomOverviewTab;
