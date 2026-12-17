"use client";

import { CalendarDays, MessageSquare, MoreHorizontal, PanelsTopLeft, Users, Video } from "lucide-react";
import { useState } from "react";
import type { Meeting } from "@/types";

interface MeetingsTabProps {
  meetings?: Meeting[];
  onMeeting: (meetingId?: string) => void;
  // Buổi đã kết thúc: mở bảng vẽ đã lưu ở chế độ chỉ xem
  onReview?: (meetingId: string) => void;
  onReviewChat: (meetingId: string, meetingTitle: string) => void;
  onStartMeeting?: () => void;
  isHost?: boolean;
  onEndMeeting?: (meetingId: string) => void;
}

const END_REASON_LABEL: Record<string, string> = {
  HOST_ENDED: "Host kết thúc",
  AUTO_EMPTY: "Tự kết thúc",
  HOST_TIMEOUT: "Host không quay lại kịp",
  ROOM_DISSOLVED: "Phòng giải tán",
};

export function MeetingsTab({
  meetings: propMeetings,
  onMeeting,
  onReview,
  onReviewChat,
  onStartMeeting,
  isHost,
  onEndMeeting,
}: MeetingsTabProps) {
  const [openMeetingMenuId, setOpenMeetingMenuId] = useState<string | null>(null);
  // Chỉ hiện meeting thật từ backend; chưa có thì danh sách rỗng
  const displayMeetings = propMeetings ?? [];
  const activeMeeting = displayMeetings.find((m) => m.status === "Live");
  const historyMeetings = displayMeetings.filter((m) => m.id !== activeMeeting?.id);

  return (
    <section className="panel-card room-meetings-card">
      <div className="section-heading">
        <div>
          <h2>Lịch sử cuộc họp</h2>
          <p>Mỗi cuộc họp có bảng vẽ và nội dung cộng tác riêng</p>
        </div>
        {/* Đang có buổi học → vào buổi đó, không mở hộp thoại tạo mới. Chưa có → chỉ HOST được bắt đầu */}
        {activeMeeting ? (
          <button
            className="button primary"
            onClick={() => onMeeting(activeMeeting.id)}
            type="button"
          >
            <Video size={16} /> Tham gia cuộc họp
          </button>
        ) : (
          isHost && (
            <button
              className="button primary"
              onClick={onStartMeeting || (() => onMeeting())}
              type="button"
            >
              <Video size={16} /> Bắt đầu cuộc họp
            </button>
          )
        )}
      </div>

      {displayMeetings.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 pt-10 pb-16 text-center">
            <CalendarDays size={28} className="mb-1 text-slate-300 dark:text-slate-600" />

            <h3 className="text-base font-semibold text-slate-700 dark:text-slate-100">
              Chưa có cuộc họp nào
            </h3>

            <p className="max-w-sm text-sm text-slate-400 dark:text-slate-400">
              Bắt đầu cuộc họp mới để mọi người cùng tham gia nhé!
            </p>
          </div>

      ) : (
        <div className="meetings-table">
          <div className="meeting-table-head">
            <span>CUỘC HỌP</span>
            <span>THỜI GIAN</span>
            <span>THÀNH VIÊN</span>
            <span>TRẠNG THÁI</span>
            <span />
          </div>
          {displayMeetings.map((meeting) => (
            <div className="meeting-table-row" key={meeting.id}>
              <div>
                <span className="history-icon">
                  <Video size={17} />
                </span>
                <p>
                  <strong>{meeting.title}</strong>
                  <small>
                    {meeting.endReason
                      ? END_REASON_LABEL[meeting.endReason] || "Cuộc họp phòng"
                      : "Cuộc họp phòng"}
                  </small>
                </p>
              </div>
              <p>
                <strong>
                  {meeting.date}, {meeting.time}
                </strong>
                <small>{meeting.duration}</small>
              </p>
              <span>
                <Users size={15} />{" "}
                {meeting.totalParticipants !== undefined
                  ? `${meeting.peakParticipants || 1}/${meeting.totalParticipants}`
                  : meeting.participants}
              </span>
              <span className={`status-pill ${meeting.status.toLowerCase()}`}>
                {meeting.status === "Live"
                  ? "Đang diễn ra"
                  : meeting.status === "Upcoming"
                  ? "Sắp tới"
                  : "Đã kết thúc"}
              </span>
              <div className="meeting-row-actions">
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
                            onReview?.(meeting.id);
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
                          onReviewChat(meeting.id, meeting.title);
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
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default MeetingsTab;
