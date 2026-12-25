"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  Clock3,
  Plus,
  PlusCircle,
  Sparkles,
  UserPlus,
  Users,
  Video,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/common/Modal";
import { useAuth } from '@/context/auth.context';
import { getMyMeetingStats, listUpcomingSchedules } from "@/services/meeting.service";
import { createRoom, joinRoom, listMyRooms } from "@/services/room.service";
import type { MeetingSchedule, MyMeetingStats, Room as BackendRoom } from "@/types/backend";
import { useRoomEventsKey } from "@/features/room/hooks/useRoomEventsKey";
import { ScheduleList, ScheduleMeetingDialog } from "@/features/room/components/MeetingSchedules";
import { useNow } from "./hooks/useNow";
import { getGreeting, formatEyebrow } from "./utils/greeting";

const ROOM_COLORS = ["#5667e9", "#e0534b", "#10b981", "#8b5cf6", "#f59e0b"];

export function DashboardView({
  onNavigate,
}: {
  onNavigate?: (page: string) => void;
}) {
  const router = useRouter();
  const { user, token, isLoading } = useAuth();
  const now = useNow();

  const [modal, setModal] = useState<"create" | "join" | null>(null);
  const [rooms, setRooms] = useState<BackendRoom[]>([]);
  const [weeklyStats, setWeeklyStats] = useState<MyMeetingStats | null>(null);
  const [isFetchingRooms, setIsFetchingRooms] = useState(false);
  const [modalError, setModalError] = useState("");
  const [modalBusy, setModalBusy] = useState(false);

  // Form states
  const [createName, setCreateName] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [joinCode, setJoinCode] = useState("");
  // Thông báo sau khi gửi yêu cầu vào phòng (chờ HOST duyệt)
  const [notice, setNotice] = useState("");
  // Lịch hẹn họp sắp tới; tăng scheduleKey → tải lại sau khi hẹn / huỷ
  const [schedules, setSchedules] = useState<MeetingSchedule[]>([]);
  const [scheduleKey, setScheduleKey] = useState(0);
  const [scheduleOpen, setScheduleOpen] = useState(false);

  // Tăng mỗi khi có phòng thay đổi (room:changed / room:access_revoked) → 2 effect dưới tải lại
  const roomEventsKey = useRoomEventsKey(token);

  // Nhớ trang vừa xem → nút "Quay lại" trong phòng về đúng trang này
  useEffect(() => {
    sessionStorage.setItem("roomBackTo", "/dashboard");
  }, []);

  // Load danh sách phòng thật từ backend
  useEffect(() => {
    if (!token) return;
    setIsFetchingRooms(true);
    listMyRooms(token, 1)
      .then((res) => {
        setRooms(res.items);
      })
      .catch((err) => {
        console.error("Lỗi tải danh sách phòng:", err);
      })
      .finally(() => {
        setIsFetchingRooms(false);
      });
  }, [token, roomEventsKey]);

  useEffect(() => {
    if (!token) return;
    getMyMeetingStats(token)
      .then(setWeeklyStats)
      .catch((err) => {
        console.error("Lỗi tải thống kê cuộc họp:", err);
      });
  }, [token, roomEventsKey]);

  useEffect(() => {
    if (!token) return;
    listUpcomingSchedules(token)
      .then((res) => setSchedules(res.items))
      .catch((err) => {
        console.error("Lỗi tải lịch họp:", err);
      });
  }, [token, roomEventsKey, scheduleKey]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-center">
          <div className="mb-4 inline-block animate-spin rounded-full border-4 border-purple-600 border-t-transparent" />
          <p className="text-gray-600 dark:text-gray-300">Đang tải...</p>
        </div>
      </div>
    );
  }

  if (!user || !token) {
    return null;
  }

  const displayName = user.displayName || user.username || "bạn";
  const weeklyDuration = weeklyStats
    ? weeklyStats.totalDurationSeconds < 3600
      ? `${Math.floor(weeklyStats.totalDurationSeconds / 60)} phút`
      : `${Math.floor(weeklyStats.totalDurationSeconds / 3600)} giờ ${Math.floor((weeklyStats.totalDurationSeconds % 3600) / 60)} phút`
    : "—";

  // Chỉ HOST hẹn / huỷ lịch (backend kiểm lại). Lấy từ trang đầu danh sách phòng (20 phòng)
  const hostRooms = rooms.filter((room) => room.myRole === "HOST");

  const navigateToRoom = (roomId: string) => {
    if (onNavigate) {
      onNavigate("room");
    } else {
      router.push(`/rooms/${roomId}`);
    }
  };

  const navigateToRooms = () => {
    if (onNavigate) {
      onNavigate("rooms");
    } else {
      router.push("/rooms");
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setModalError("");
    setModalBusy(true);

    try {
      const newRoom = await createRoom(token, {
        name: createName.trim(),
        description: createDescription.trim() || undefined,
      });
      setModal(null);
      setCreateName("");
      setCreateDescription("");
      router.push(`/rooms/${newRoom.id}`);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Tạo phòng thất bại");
    } finally {
      setModalBusy(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setModalError("");
    setModalBusy(true);

    try {
      const result = await joinRoom(token, joinCode.trim().toUpperCase());
      setModal(null);
      setJoinCode("");
      if (result.status === "JOINED") {
        router.push(`/rooms/${result.room.id}`);
        return;
      }
      // Chưa là thành viên → đã gửi yêu cầu, chờ HOST duyệt (spec membership §6)
      setNotice(`Đã gửi yêu cầu vào phòng "${result.room.name}", chờ host duyệt`);
      window.setTimeout(() => setNotice(""), 2800);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Tham gia phòng thất bại");
    } finally {
      setModalBusy(false);
    }
  };

  return (
    <div className="content-wrap">
      {notice && (
        <div className="room-toast" role="status">
          <span><Check size={16} /></span>
          {notice}
          <button onClick={() => setNotice("")} type="button" aria-label="Đóng">
            <X size={15} />
          </button>
        </div>
      )}
      <section className="welcome-row">
        <div>
          <p className="eyebrow">{formatEyebrow(now)}</p>
          <h1>{getGreeting(now)}, {displayName}</h1>
          <p>Sẵn sàng để học và tạo nên những điều tuyệt vời cùng nhau?</p>
        </div>
        <div className="quick-actions">
          <button
            className="button secondary"
            onClick={() => {
              setModalError("");
              setModal("join");
            }}
            type="button"
          >
            <Users size={18} /> Tham gia phòng
          </button>
          <button
            className="button primary"
            onClick={() => {
              setModalError("");
              setModal("create");
            }}
            type="button"
          >
            <Plus size={18} /> Tạo phòng mới
          </button>
        </div>
      </section>

      <section className="stats-grid">
        <div className="stat-card">
          <span className="stat-icon indigo">
            <Users size={21} />
          </span>
          <div>
            <p>Phòng của tôi</p>
            <strong>{rooms.length}</strong>
            <small>Đang hoạt động</small>
          </div>
        </div>
        <div className="stat-card">
          <span className="stat-icon green">
            <Video size={21} />
          </span>
          <div>
            <p>Cuộc họp</p>
            <strong>{weeklyStats?.meetingCount ?? "—"}</strong>
            <small>Tuần này</small>
          </div>
        </div>
        <div className="stat-card">
          <span className="stat-icon orange">
            <Clock3 size={21} />
          </span>
          <div>
            <p>Thời gian học</p>
            <strong>{weeklyDuration}</strong>
            <small>Tuần này</small>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="section-heading">
          <div>
            <h2>Phòng gần đây</h2>
            <p>Tiếp tục học tập cùng nhóm của bạn</p>
          </div>
          <button className="text-button" type="button" onClick={navigateToRooms}>
            Xem tất cả <ArrowRight size={16} />
          </button>
        </div>
        {/* Chỉ hiện 2 hàng phòng (số phòng theo số cột màn hình, CSS .recent-rooms-grid) */}
        <div className="rooms-grid recent-rooms-grid">
          {rooms.length > 0 ? (
            rooms.map((room, index) => {
              const color = ROOM_COLORS[index % ROOM_COLORS.length];
              return (
                <article className="room-card" key={room.id}>
                  <div className="room-banner" style={{ backgroundColor: color }}>
                    <h3>{room.name}</h3>
                    {room.status === "ACTIVE" && room.hasActiveMeeting && (
                      <div className="live-pill">
                        <span className="pulse-dot" /> ĐANG HỌP
                      </div>
                    )}
                  </div>
                  <div className="room-body" onClick={() => navigateToRoom(room.id)}>
                    <p>{room.description || "Phòng học nhóm cộng tác trực tuyến."}</p>
                    <div className="room-meta">
                      <span>
                        <Users size={15} /> {room.memberCount || 1} thành viên
                      </span>
                      <span>Mã: {room.joinCode}</span>
                    </div>
                    <button
                      className="open-room"
                      type="button"
                    >
                      Mở phòng <ArrowRight size={16} />
                    </button>
                  </div>
                </article>
              );
            })
          ) : isFetchingRooms ? (
            <div className="p-8 text-center text-slate-500">Đang tải danh sách phòng...</div>
          ) : (
            <div className="col-span-full flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-6 py-12 text-center dark:border-slate-700 dark:bg-[#1f242e]">
              <div
                aria-hidden="true"
                className="flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400"
              >
                <Users size={32} />
              </div>

              <div className="space-y-2">
                <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
                  Chưa có phòng học nào
                </h3>
                <p className="mx-auto max-w-md text-sm leading-6 text-slate-500 dark:text-slate-400">
                  Bắt đầu học tập cùng bạn bè bằng cách tạo một phòng mới
                  hoặc tham gia phòng đã có.
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-2 text-sm">
                <button
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                  onClick={() => {
                    setModalError("");
                    setModal("create");
                  }}
                  type="button"
                >
                  <PlusCircle size={16} aria-hidden="true" />
                  Tạo phòng mới
                </button>
                <button
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  onClick={() => {
                    setModalError("");
                    setModal("join");
                  }}
                  type="button"
                >
                  <UserPlus size={16} aria-hidden="true" />
                  Tham gia phòng
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="meetings-panel">
        <div className="section-heading">
          <div>
            <h2>Cuộc họp sắp tới</h2>
            <p>Lịch học nhóm của bạn</p>
          </div>
          {hostRooms.length > 0 && (
            <button
              className="icon-button"
              onClick={() => setScheduleOpen(true)}
              type="button"
              aria-label="Hẹn lịch họp"
            >
              <CalendarDays size={18} />
            </button>
          )}
        </div>
        <ScheduleList
          token={token}
          schedules={schedules}
          showRoom
          canCancel={(schedule) => hostRooms.some((room) => room.id === schedule.roomId)}
          onJoin={(schedule) => router.push(`/rooms/${schedule.roomId}`)}
          onChanged={() => setScheduleKey((key) => key + 1)}
        />
      </section>

      {scheduleOpen && (
        <ScheduleMeetingDialog
          token={token}
          rooms={hostRooms}
          onClose={() => setScheduleOpen(false)}
          onCreated={() => setScheduleKey((key) => key + 1)}
        />
      )}

      {modal && (
        <Modal
          title={modal === "create" ? "Tạo phòng học mới" : "Tham gia phòng"}
          subtitle={
            modal === "create"
              ? "Tạo không gian cộng tác cho nhóm của bạn."
              : "Nhập mã được chia sẻ bởi chủ phòng (8 ký tự)."
          }
          onClose={() => {
            setModal(null);
            setModalError("");
          }}
        >
          <form
            className="modal-form"
            onSubmit={modal === "create" ? handleCreateRoom : handleJoinRoom}
          >
            {modalError && (
              <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600">
                {modalError}
              </div>
            )}
            {modal === "create" ? (
              <>
                <label>
                  Tên phòng
                  <input
                    required
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder="Ví dụ: Đồ án tốt nghiệp"
                    maxLength={100}
                    autoFocus
                    disabled={modalBusy}
                  />
                </label>
                <label>
                  Mô tả
                  <textarea
                    value={createDescription}
                    onChange={(e) => setCreateDescription(e.target.value)}
                    placeholder="Phòng dùng để học và cộng tác..."
                    maxLength={500}
                    disabled={modalBusy}
                  />
                </label>
              </>
            ) : (
              <label>
                Mã phòng
                <input
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="VD: ABCD2345"
                  maxLength={8}
                  style={{ textTransform: "uppercase", letterSpacing: "2px" }}
                  autoFocus
                  disabled={modalBusy}
                />
              </label>
            )}
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setModal(null);
                  setModalError("");
                }}
                disabled={modalBusy}
              >
                Hủy
              </button>
              <button className="button primary" type="submit" disabled={modalBusy}>
                {modalBusy ? (
                  "Đang xử lý..."
                ) : (
                  <>
                    {modal === "create" ? <Sparkles size={17} /> : null}
                    {modal === "create" ? "Tạo phòng" : "Tham gia"}
                  </>
                )}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

export default DashboardView;
