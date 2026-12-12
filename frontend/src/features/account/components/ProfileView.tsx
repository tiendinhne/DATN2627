"use client";

import { Camera, Check, Mail, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "@/context/auth.context";
import { getMyLifetimeMeetingStats } from "@/services/meeting.service";
import { listMyRooms } from "@/services/room.service";
import { getMyProfile } from "@/services/user.service";
import type { MyMeetingStats } from "@/types/backend";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

export function ProfileView() {
  const [saved, setSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const { user, token, updateDisplayName, updateAvatar } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [avatarError, setAvatarError] = useState("");
  const [isAvatarSaving, setIsAvatarSaving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  // Số phòng thật từ GET /rooms; "—" khi chưa tải được
  const [roomCount, setRoomCount] = useState("—");
  const [meetingStats, setMeetingStats] = useState<MyMeetingStats | null>(null);
  // Ngày tạo tài khoản từ GET /auth/me
  const [joinedDate, setJoinedDate] = useState("Chưa có dữ liệu");

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName || user.username || "");
    }
  }, [user]);

  useEffect(() => {
    if (!token) return;
    getMyProfile(token)
      .then((profile) => setJoinedDate(new Date(profile.createdAt).toLocaleDateString("vi-VN")))
      .catch(() => setJoinedDate("Chưa có dữ liệu"));
    listMyRooms(token, 1)
      .then((res) => setRoomCount(`${res.items.length}${res.hasMore ? "+" : ""}`))
      .catch(() => setRoomCount("—"));
    getMyLifetimeMeetingStats(token)
      .then(setMeetingStats)
      .catch((error) => console.error("Lỗi tải thống kê cuộc họp:", error));
  }, [token]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    setSaveError("");
    setIsSaving(true);

    try {
      const normalizedName = displayName.trim();
      await updateDisplayName(normalizedName);
      setDisplayName(normalizedName);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Không thể lưu thay đổi");
    } finally {
      setIsSaving(false);
    }
  };

  const handleAvatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setAvatarError("");
    setIsAvatarSaving(true);
    try {
      await updateAvatar(file);
    } catch (error) {
      setAvatarError(error instanceof Error ? error.message : "Không thể đổi ảnh đại diện");
    } finally {
      setIsAvatarSaving(false);
      event.target.value = "";
    }
  };

  const studyDuration = meetingStats
    ? meetingStats.totalDurationSeconds < 3600
      ? `${Math.floor(meetingStats.totalDurationSeconds / 60)} phút`
      : `${Math.floor(meetingStats.totalDurationSeconds / 3600)} giờ ${Math.floor((meetingStats.totalDurationSeconds % 3600) / 60)} phút`
    : "—";

  return (
    <div className="content-wrap account-page">
      <div className="account-heading">
        <div>
          <p className="eyebrow">TÀI KHOẢN CỦA BẠN</p>
          <h1>Hồ sơ cá nhân</h1>
          <p>Quản lý thông tin hiển thị với các thành viên khác.</p>
        </div>
      </div>
      <div className="account-layout">
        <section className="panel-card profile-card">
          <div className="profile-cover" />
          <div className="profile-identity">
            <div className="profile-avatar">
              {user?.avatarUrl ? (
                <img src={user.avatarUrl} alt="Ảnh đại diện" />
              ) : (
                (user?.displayName || user?.username || "U")
                  .slice(0, 2)
                  .toUpperCase()
              )}
              <button
                aria-label="Đổi ảnh đại diện"
                type="button"
                disabled={isAvatarSaving}
                onClick={() => avatarInputRef.current?.click()}
              >
                <Camera size={15} />
              </button>
              <input
                ref={avatarInputRef}
                className="avatar-file-input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarChange}
              />
            </div>
            <div>
              <h2>{user?.displayName || user?.username || "Chưa cập nhật"}</h2>
              <p>@{user?.username}</p>
            </div>
          </div>
          {avatarError && (
            <p className="avatar-error" role="alert">{avatarError}</p>
          )}
          <div className="profile-facts">
            <div>
              <strong>{roomCount}</strong>
              <span>Phòng học</span>
            </div>
            <div>
              <strong>{meetingStats?.meetingCount ?? "—"}</strong>
              <span>Cuộc họp</span>
            </div>
            <div>
              <strong>{studyDuration}</strong>
              <span>Thời gian học</span>
            </div>
          </div>
        </section>
        <section className="panel-card profile-form-card">
          <div className="section-heading">
            <div>
              <h2>Thông tin cá nhân</h2>
              <p>Cập nhật tên và thông tin liên hệ của bạn</p>
            </div>
          </div>
          <form
            className="profile-form"
            onSubmit={handleSubmit}
          >
            {saveError && (
              <p className="text-sm text-red-600" role="alert">
                {saveError}
              </p>
            )}
            <label>
              <span>
                <UserRound size={15} /> Tên người dùng
              </span>
              <input
                required
                maxLength={20}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                disabled={isSaving}
              />
            </label>
            <label>
              <span>
                <Mail size={15} /> Địa chỉ email
              </span>
              <input
                type="email"
                value={user?.email || ""}
                readOnly
              />
            </label>
            <div className="read-only-row">
              <span>
                <ShieldCheck size={17} />
              </span>
              <p>
                <strong>Ngày tham gia</strong>
                <small>{joinedDate}</small>
              </p>
            </div>
            <div className="form-footer">
              {saved && (
                <span className="saved-message">
                  <Check size={15} /> Đã lưu thay đổi
                </span>
              )}
              <button className="button primary" type="submit" disabled={isSaving}>
                {isSaving ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}

export default ProfileView;
