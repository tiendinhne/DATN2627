"use client";

import { useState } from "react";
import { ArrowRight, CalendarDays, CalendarPlus, Clock3, MoreHorizontal, Trash2 } from "lucide-react";
import { Modal } from "@/components/common/Modal";
import { createSchedule, deleteSchedule } from "@/services/meeting.service";
import type { MeetingSchedule } from "@/types/backend";
import { ConfirmDialog } from "./ConfirmDialog";

// Lịch hẹn họp [phát triển thêm] — dùng chung cho dashboard và tab Cuộc họp của phòng.
// Quyền tạo / huỷ do backend kiểm (chỉ HOST); ở đây chỉ ẩn / hiện nút.

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

// 45 → "45 phút", 90 → "1 giờ 30 phút"
function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} phút`;
  return rest === 0 ? `${hours} giờ` : `${hours} giờ ${rest} phút`;
}

// Date → giá trị cho <input type="datetime-local"> theo giờ trình duyệt ("2026-12-24T09:00")
function toLocalInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

interface ScheduleListProps {
  token: string;
  schedules: MeetingSchedule[];
  // Dashboard hiện tên phòng; trong phòng thì không cần
  showRoom?: boolean;
  // HOST của phòng chứa lịch mới thấy nút huỷ
  canCancel: (schedule: MeetingSchedule) => boolean;
  onJoin?: (schedule: MeetingSchedule) => void;
  // Gọi sau khi huỷ thành công → nơi dùng tải lại danh sách
  onChanged: () => void;
}

export function ScheduleList({ token, schedules, showRoom, canCancel, onJoin, onChanged }: ScheduleListProps) {
  const [confirming, setConfirming] = useState<MeetingSchedule | null>(null);
  const [error, setError] = useState("");
  // Lịch đang mở menu "..." (chỉ dùng ở màn hẹp)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const handleCancel = async () => {
    if (!confirming) return;
    setError("");
    try {
      await deleteSchedule(token, confirming.id);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Huỷ lịch thất bại");
    } finally {
      setConfirming(null);
    }
  };

  return (
    <div className="meeting-list">
      {error && <p className="pt-3 text-sm text-red-600">{error}</p>}
      {schedules.length === 0 ? (
        // Cùng kiểu với "Chưa có cuộc họp nào" ở MeetingsTab
        <div className="flex flex-col items-center justify-center gap-2 pt-10 pb-12 text-center">
          <CalendarDays size={28} className="mb-1 text-slate-300 dark:text-slate-600" />
          <h3 className="text-base font-semibold text-slate-700 dark:text-slate-100">
            Chưa có lịch họp sắp tới
          </h3>
          <p className="max-w-sm text-sm text-slate-400 dark:text-slate-400">
            Các buổi họp được hẹn trước sẽ hiện ở đây.
          </p>
        </div>
      ) : (
        schedules.map((schedule) => {
          const start = new Date(schedule.scheduledAt);
          return (
            <div className="meeting-row" key={schedule.id}>
              <div className="date-tile">
                <strong>{start.getDate()}</strong>
                <span>THÁNG {start.getMonth() + 1}</span>
              </div>
              <div className="meeting-info">
                <h3>{schedule.title}</h3>
                {showRoom && <p>{schedule.roomName}</p>}
              </div>
              <div className="meeting-time">
                <Clock3 size={16} />
                <span>
                  {start.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                </span>
                <small>{formatDuration(schedule.durationMinutes)}</small>
              </div>
              {/* Màn rộng: nút xoá + Tham gia. Màn hẹp (≤760px) ẩn đi, dùng menu "..." bên dưới */}
              <div className="schedule-actions">
                {canCancel(schedule) && (
                  <button
                    className="icon-button"
                    onClick={() => setConfirming(schedule)}
                    type="button"
                    aria-label={`Huỷ lịch ${schedule.title}`}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
                {onJoin && (
                  <button className="button small secondary" onClick={() => onJoin(schedule)} type="button">
                    Tham gia
                  </button>
                )}
              </div>
              {(canCancel(schedule) || onJoin) && (
                <div className="actions-menu-wrap schedule-actions-more">
                  <button
                    className="icon-button"
                    aria-label={`Thao tác lịch ${schedule.title}`}
                    aria-expanded={openMenuId === schedule.id}
                    onClick={() => setOpenMenuId((current) => (current === schedule.id ? null : schedule.id))}
                    type="button"
                  >
                    <MoreHorizontal size={18} />
                  </button>
                  {openMenuId === schedule.id && (
                    // Không có dòng tiêu đề để menu thấp, nằm gọn trong hàng lịch
                    <div className="room-actions-menu schedule-menu">
                      {onJoin && (
                        <button
                          onClick={() => {
                            setOpenMenuId(null);
                            onJoin(schedule);
                          }}
                          type="button"
                        >
                          <ArrowRight size={16} />
                          <span>Tham gia</span>
                        </button>
                      )}
                      {canCancel(schedule) && (
                        <button
                          className="destructive"
                          onClick={() => {
                            setOpenMenuId(null);
                            setConfirming(schedule);
                          }}
                          type="button"
                        >
                          <Trash2 size={16} />
                          <span>Huỷ lịch</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}

      {confirming && (
        <ConfirmDialog
          title="Huỷ lịch họp?"
          description={`"${confirming.title}" sẽ bị xoá khỏi lịch của mọi thành viên.`}
          notes={["Không ảnh hưởng tới các cuộc họp đã diễn ra."]}
          action="Huỷ lịch"
          onClose={() => setConfirming(null)}
          onConfirm={handleCancel}
        />
      )}
    </div>
  );
}

interface ScheduleMeetingDialogProps {
  token: string;
  // Các phòng user là HOST. Trong trang phòng chỉ có 1 phòng → ô chọn bị khoá
  rooms: { id: string; name: string }[];
  onClose: () => void;
  onCreated: () => void;
}

export function ScheduleMeetingDialog({ token, rooms, onClose, onCreated }: ScheduleMeetingDialogProps) {
  // Mặc định: đầu giờ kế tiếp, 60 phút
  const nextHour = new Date();
  nextHour.setHours(nextHour.getHours() + 1, 0, 0, 0);

  const [roomId, setRoomId] = useState(rooms[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [startAt, setStartAt] = useState(toLocalInput(nextHour));
  const [duration, setDuration] = useState(60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await createSchedule(token, roomId, {
        title: title.trim(),
        // Giờ trình duyệt → ISO UTC; backend kiểm "phải ở tương lai"
        scheduledAt: new Date(startAt).toISOString(),
        durationMinutes: duration,
      });
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Hẹn lịch thất bại");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Hẹn lịch họp" subtitle="Thành viên trong phòng sẽ thấy lịch này ở trang chủ." onClose={onClose}>
      <form className="modal-form" onSubmit={handleSubmit}>
        {error && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600">{error}</div>
        )}
        <label>
          Phòng
          <select
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
            disabled={busy || rooms.length === 1}
            required
          >
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tên cuộc họp
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ví dụ: Họp tiến độ tuần 5"
            maxLength={100}
            autoFocus
            disabled={busy}
          />
        </label>
        <label>
          Thời gian bắt đầu
          <input
            required
            type="datetime-local"
            value={startAt}
            min={toLocalInput(new Date())}
            onChange={(e) => setStartAt(e.target.value)}
            disabled={busy}
          />
        </label>
        <label>
          Thời lượng
          <select value={duration} onChange={(e) => setDuration(Number(e.target.value))} disabled={busy}>
            {DURATIONS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {formatDuration(minutes)}
              </option>
            ))}
          </select>
        </label>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" className="button secondary" onClick={onClose} disabled={busy}>
            Hủy
          </button>
          <button className="button primary" type="submit" disabled={busy || !roomId}>
            {busy ? "Đang xử lý..." : (<><CalendarPlus size={17} /> Hẹn lịch</>)}
          </button>
        </div>
      </form>
    </Modal>
  );
}
