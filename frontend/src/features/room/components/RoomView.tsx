"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { io } from "socket.io-client";
import type { LocalUserChoices } from "@livekit/components-react";
import { useAuth } from "@/context/auth.context";
import { Modal } from "@/components/common/Modal";
import { MeetingChat, RoomChat, RoomMaterials } from "@/features/chat";
import { chatService } from "@/features/chat/services/chat.service";
import { MEETING_SOCKET_URL } from "@/services/api";
import {
  approveRequest,
  dissolveRoom,
  getRoom,
  inviteMember,
  kickMember,
  leaveRoom,
  listMembers,
  listRoomRequests,
  removeRequest,
  updateRoom,
} from "@/services/room.service";
import { endMeeting, listMeetings, startMeeting } from "@/services/meeting.service";
import type { Meeting as BackendMeeting, Room as BackendRoom, RoomPendingItem } from "@/types/backend";
import type { Meeting } from "@/types";
import type { RoomDialogType, RoomMember, RoomRole } from "../types";
import { mapBackendMember } from "../services/room.service";
import { mapBackendMeeting } from "@/features/meeting/services/meeting.service";
import { ConfirmDialog } from "./ConfirmDialog";
import { EditRoomDialog } from "./EditRoomDialog";
import { InviteDialog } from "./InviteDialog";
import { MeetingsTab } from "./MeetingsTab";
import { MembersTab } from "./MembersTab";
import { RoomHero } from "./RoomHero";
import { RoomOverviewTab } from "./RoomOverviewTab";
import { RoomSettingsDialog } from "./RoomSettingsDialog";
import { StartMeetingDialog } from "./StartMeetingDialog";

const tabs = ["Tổng quan", "Trò chuyện", "Cuộc họp", "Tài liệu", "Thành viên"];

// Điện thoại / máy tính bảng: tab mới hay bị kẹt ở about:blank → vào cuộc họp ngay trong tab hiện tại
const isTouchDevice = () => window.matchMedia("(pointer: coarse)").matches;

interface RoomViewProps {
  roomId: string;
  onNavigate?: (page: string) => void;
}

export function RoomView({
  roomId,
  onNavigate,
}: RoomViewProps) {
  const router = useRouter();
  const { token, user, isLoading: isAuthLoading } = useAuth();

  const [tab, setTab] = useState("Tổng quan");
  // Chấm đỏ ở tab Trò chuyện: có tin mới của người khác khi đang ở tab khác (chỉ trong lúc mở trang, không lưu)
  const [hasUnreadChat, setHasUnreadChat] = useState(false);
  const tabRef = useRef(tab);
  useEffect(() => {
    tabRef.current = tab;
    if (tab === "Trò chuyện") setHasUnreadChat(false);
  }, [tab]);
  const [backendRoom, setBackendRoom] = useState<BackendRoom | null>(null);
  // Giá trị rỗng tới khi GET /rooms/:id trả về — không hiện dữ liệu mẫu
  const [roomName, setRoomName] = useState("");
  const [description, setDescription] = useState("");
  // Mặc định thành viên thường: chưa tải xong thì không hiện nút của chủ phòng
  const [role, setRole] = useState<RoomRole>("member");
  const [joinCode, setJoinCode] = useState("—");
  const [ownerName, setOwnerName] = useState("Chủ phòng");
  const [memberCount, setMemberCount] = useState(1);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string> | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [latestMessageAt, setLatestMessageAt] = useState<string | null>(null);
  const [activeBackendMeeting, setActiveBackendMeeting] = useState<BackendMeeting | null>(null);

  const [actionsOpen, setActionsOpen] = useState(false);
  const [dialog, setDialog] = useState<RoomDialogType>(null);
  const [chatHistoryMeeting, setChatHistoryMeeting] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{ name: string; userId?: string }>({ name: "" });
  const [removedMembers, setRemovedMembers] = useState<string[]>([]);
  const [toast, setToast] = useState("");
  const [toastType, setToastType] = useState<"success" | "error">("success");
  const [copied, setCopied] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // HOST: yêu cầu vào phòng + lời mời đang chờ
  const [pending, setPending] = useState<RoomPendingItem[]>([]);

  const reload = () => setReloadKey((k) => k + 1);

  const notify = (message: string, type: "success" | "error" = "success") => {
    setDialog(null);
    setActionsOpen(false);
    setToast(message);
    setToastType(type);
    window.setTimeout(() => setToast(""), 2800);
  };

  const handleBackToDashboard = () => {
    if (onNavigate) {
      onNavigate("dashboard");
    } else {
      router.push("/dashboard");
    }
  };

  // Nút "Quay lại": về Tổng quan hoặc danh sách phòng, tuỳ trang nào vừa xem trước khi vào phòng
  const handleBack = () => {
    if (sessionStorage.getItem("roomBackTo") === "/rooms") {
      router.push("/rooms");
    } else {
      handleBackToDashboard();
    }
  };

  // Fetch dữ liệu phòng, thành viên, và cuộc họp từ backend
  useEffect(() => {
    if (!token || !roomId) return;

    // Lấy thông tin phòng
    getRoom(token, roomId)
      .then((roomData) => {
        setBackendRoom(roomData);
        setRoomName(roomData.name);
        setDescription(roomData.description || "");
        setJoinCode(roomData.joinCode);
        setRole(roomData.myRole === "HOST" ? "owner" : "member");
        setMemberCount(roomData.memberCount || 1);
        // Chỉ HOST tải danh sách chờ (thành viên thường gọi sẽ bị backend trả 403)
        if (roomData.myRole === "HOST") {
          listRoomRequests(token, roomId)
            .then((res) => setPending(res.items))
            .catch(() => setPending([]));
        }
      })
      .catch((err) => {
        console.warn("Không tải được chi tiết phòng từ backend:", err.message);
      });

    // Lấy thành viên
    listMembers(token, roomId)
      .then((memberData) => {
        const mapped = memberData.map(mapBackendMember);
        setMembers(mapped);
        const host = mapped.find((m) => m.role === "Chủ phòng");
        if (host) setOwnerName(host.name);
      })
      .catch((err) => {
        console.warn("Không tải được thành viên từ backend:", err.message);
      });

    // Lấy cuộc họp
    listMeetings(token, roomId)
      .then((meetingList) => {
        const mapped = meetingList.items.map(mapBackendMeeting);
        setMeetings(mapped);
        const active = meetingList.items.find((m) => m.status === "ACTIVE");
        setActiveBackendMeeting(active || null);
      })
      .catch((err) => {
        console.warn("Không tải được cuộc họp từ backend:", err.message);
      });
  }, [token, roomId, reloadKey]);

  useEffect(() => {
    if (!token || !roomId || tab !== "Tổng quan") return;

    let active = true;
    chatService
      .getLatestRoomMessageAt(token, roomId)
      .then((createdAt) => {
        if (active) setLatestMessageAt(createdAt);
      })
      .catch((err) => {
        console.warn("Không tải được thời gian tin nhắn mới nhất:", err.message);
      });

    return () => {
      active = false;
    };
  }, [token, roomId, tab, reloadKey]);

  useEffect(() => {
    if (!token || !roomId) {
      setOnlineUserIds(null);
      return;
    }

    setOnlineUserIds(null);
    const socket = io(MEETING_SOCKET_URL, {
      auth: { token },
      transports: ["websocket"],
    });
    const pendingChanges = new Map<string, boolean>();
    let hasSnapshot = false;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let revokedTimer: ReturnType<typeof setTimeout> | null = null;

    socket.on("connect", () => {
      // Tải lại REST ở MỌI lần connect, kể cả lần đầu: REST chạy song song với socket nên room:changed
      // phát trước khi socket vào kênh (lần đầu, hoặc lúc nối lại khi backend cũ rút) sẽ bị lỡ.
      // Khe hở chỉ thu hẹp còn rất nhỏ (REST và subscribe gửi gần như cùng lúc), không bịt hoàn toàn.
      setReloadKey((k) => k + 1);
      hasSnapshot = false;
      pendingChanges.clear();
      setOnlineUserIds(null);
      socket.emit("room:presence:subscribe", { roomId });
      // Vào kênh room:{roomId} để nghe chat:new cho chấm đỏ tab Trò chuyện
      socket.emit("room:subscribe", { roomId });
      if (heartbeat) clearInterval(heartbeat);
      heartbeat = setInterval(() => {
        socket.emit("room:presence:heartbeat", { roomId });
      }, 20_000);
    });
    socket.on("disconnect", () => {
      if (heartbeat) clearInterval(heartbeat);
      heartbeat = null;
      setOnlineUserIds(null);
    });
    socket.on("room:presence_snapshot", (event: unknown) => {
      if (!event || typeof event !== "object") return;
      const envelope = event as {
        roomId?: unknown;
        data?: { onlineUserIds?: unknown };
      };
      if (
        envelope.roomId !== roomId ||
        !Array.isArray(envelope.data?.onlineUserIds) ||
        !envelope.data.onlineUserIds.every((id) => typeof id === "string")
      ) {
        return;
      }
      const onlineIds = new Set(envelope.data.onlineUserIds);
      for (const [userId, online] of pendingChanges) {
        if (online) onlineIds.add(userId);
        else onlineIds.delete(userId);
      }
      pendingChanges.clear();
      hasSnapshot = true;
      setOnlineUserIds(onlineIds);
    });
    socket.on("room:presence_changed", (event: unknown) => {
      if (!event || typeof event !== "object") return;
      const envelope = event as {
        roomId?: unknown;
        data?: { userId?: unknown; online?: unknown };
      };
      const { userId, online } = envelope.data ?? {};
      if (
        envelope.roomId !== roomId ||
        typeof userId !== "string" ||
        typeof online !== "boolean"
      ) {
        return;
      }
      if (!hasSnapshot) {
        pendingChanges.set(userId, online);
        return;
      }
      setOnlineUserIds((current) => {
        if (!current) return current;
        const next = new Set(current);
        if (online) next.add(userId);
        else next.delete(userId);
        return next;
      });
    });
    // Phòng vừa đổi (tên, thành viên, buổi học) → tải lại cả 3 phần. Socket này đã ở kênh user:{id}
    // nên nhận được mà không cần subscribe thêm (spec room_events §4)
    socket.on("room:changed", (event: unknown) => {
      if (!event || typeof event !== "object") return;
      const envelope = event as { roomId?: unknown };
      if (envelope.roomId === roomId) setReloadKey((k) => k + 1);
    });
    // Tin mới của người khác khi không ở tab Trò chuyện → bật chấm đỏ
    socket.on("chat:new", (event: unknown) => {
      if (!event || typeof event !== "object") return;
      const envelope = event as { roomId?: unknown; actorId?: unknown };
      if (
        envelope.roomId === roomId &&
        envelope.actorId !== user?.id &&
        tabRef.current !== "Trò chuyện"
      ) {
        setHasUnreadChat(true);
      }
    });
    // Bị kick / tự rời / phòng giải tán → báo lý do rồi về danh sách phòng
    socket.on("room:access_revoked", (event: unknown) => {
      if (!event || typeof event !== "object") return;
      const envelope = event as { roomId?: unknown; data?: { reason?: unknown } };
      if (envelope.roomId !== roomId) return;
      socket.disconnect();
      const reason = envelope.data?.reason;
      setToast(
        reason === "KICKED"
          ? "Bạn đã bị mời ra khỏi phòng"
          : reason === "DISSOLVED"
            ? "Phòng đã bị giải tán"
            : "Bạn đã rời phòng"
      );
      setToastType(reason === "LEFT" ? "success" : "error");
      revokedTimer = setTimeout(() => router.push("/rooms"), 1500);
    });

    return () => {
      if (heartbeat) clearInterval(heartbeat);
      if (revokedTimer) clearTimeout(revokedTimer);
      if (socket.connected) {
        socket.emit("room:presence:unsubscribe", { roomId });
        socket.emit("room:unsubscribe", { roomId });
      }
      socket.disconnect();
    };
  }, [token, roomId, router, user?.id]);

  // Bắt đầu cuộc họp mới
  const handleStartMeeting = async (titleInput: string, choices: LocalUserChoices) => {
    setDialog(null);
    const meetingTitle = titleInput || `Họp tiến độ ${new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`;

    if (token && roomId && backendRoom) {
      // Mở tab trống NGAY lúc bấm (trước await) — mở sau khi gọi API thì trình duyệt hay chặn popup
      const meetingTab = isTouchDevice() ? null : window.open("", "_blank");
      try {
        const newMeeting = await startMeeting(token, roomId, meetingTitle);
        // Host đã xem trước trong hộp thoại → truyền lựa chọn qua URL để trang meeting vào thẳng, không hiện PreJoin lần 2
        const query = new URLSearchParams({
          roomId,
          mic: choices.audioEnabled ? "1" : "0",
          cam: choices.videoEnabled ? "1" : "0",
          micId: choices.audioDeviceId,
          camId: choices.videoDeviceId,
        });
        const url = `/meetings/${newMeeting.id}?${query.toString()}`;
        if (meetingTab) {
          // Đặt tên tab theo meetingId → bấm "Tham gia" sau này quay về đúng tab này
          meetingTab.name = `meeting-${newMeeting.id}`;
          meetingTab.location.href = url;
        } else {
          router.push(url); // thiết bị cảm ứng hoặc trình duyệt chặn tab mới → mở ngay tab này
        }
        return;
      } catch (err) {
        meetingTab?.close();
        notify(
          err instanceof Error ? err.message : "Không thể bắt đầu cuộc họp",
          "error",
        );
        reload();
        return;
      }
    }

    // Chưa tải xong phòng / chưa đăng nhập → không có meeting thật để mở
    notify("Phòng chưa tải xong, thử lại sau giây lát", "error");
  };

  // Mở buổi học ở tab mới, tên tab theo meetingId: bấm lại thì quay về tab đang mở,
  // không mở tab thứ 2 (LiveKit sẽ đá 1 tab vì trùng user) và không tải lại tab đang họp
  const openMeetingTab = (meetingId: string) => {
    const url = `/meetings/${meetingId}?roomId=${encodeURIComponent(roomId)}`;
    const tab = isTouchDevice() ? null : window.open("", `meeting-${meetingId}`);
    if (!tab) {
      router.push(url); // thiết bị cảm ứng hoặc trình duyệt chặn tab mới → mở ngay tab này
      return;
    }
    // Tab mới tạo còn trống → mới điều hướng; tab đã có buổi học thì chỉ đưa lên trước
    if (tab.location.href === "about:blank") tab.location.href = url;
    tab.focus();
  };

  // Tham gia cuộc họp đã có
  const handleJoinExistingMeeting = (meetingId?: string) => {
    if (meetingId) {
      openMeetingTab(meetingId);
    } else if (activeBackendMeeting) {
      openMeetingTab(activeBackendMeeting.id);
    } else {
      setDialog("start");
    }
  };

  // Cập nhật thông tin phòng
  const handleSaveRoom = async (name: string, details: string) => {
    if (token && roomId && backendRoom) {
      try {
        await updateRoom(token, roomId, { name, description: details });
        setRoomName(name);
        setDescription(details);
        notify("Phòng đã được cập nhật thành công.");
        reload();
        return;
      } catch (err) {
        notify(err instanceof Error ? err.message : "Lỗi khi lưu thông tin phòng");
        return;
      }
    }
    setRoomName(name);
    setDescription(details);
    notify("Phòng đã được cập nhật thành công.");
  };

  // Mời bằng email (spec membership §3.2). Lỗi ném lại để InviteDialog hiện ngay trong hộp thoại
  const handleInviteMember = async (email: string) => {
    if (!token) return;
    const result = await inviteMember(token, roomId, email);
    notify(result.status === "JOINED" ? `Đã thêm ${email} vào phòng.` : `Đã gửi lời mời tới ${email}.`);
    reload();
  };

  // HOST duyệt yêu cầu / từ chối yêu cầu / hủy lời mời. 404, 409 → báo đúng lỗi backend rồi tải lại
  const handlePendingAction = async (item: RoomPendingItem, approve: boolean) => {
    if (!token) return;
    const name = item.displayName || item.email;
    try {
      if (approve) {
        await approveRequest(token, roomId, item.userId);
        notify(`Đã duyệt ${name} vào phòng.`);
      } else {
        await removeRequest(token, roomId, item.userId);
        notify(item.type === "INVITE" ? `Đã hủy lời mời ${name}.` : `Đã từ chối ${name}.`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Không thực hiện được", "error");
    } finally {
      reload();
    }
  };

  const pendingRequestCount = pending.filter((item) => item.type === "REQUEST").length;

  // Kick thành viên
  const handleRemoveMember = async () => {
    const { name, userId } = removeTarget;
    if (token && roomId && userId) {
      try {
        await kickMember(token, roomId, userId);
        setRemovedMembers((current) => [...current, name, userId]);
        notify(`${name} đã được xóa khỏi phòng.`);
        reload();
        return;
      } catch (err) {
        notify(err instanceof Error ? err.message : "Lỗi khi xóa thành viên");
        return;
      }
    }
    setRemovedMembers((current) => [...current, name]);
    notify(`${name} đã được xóa khỏi phòng.`);
  };

  // Kết thúc cuộc họp
  const handleEndMeeting = async () => {
    if (token && activeBackendMeeting) {
      try {
        await endMeeting(token, activeBackendMeeting.id);
        notify("Cuộc họp đã kết thúc. Bảng vẽ đã được lưu.");
        setActiveBackendMeeting(null);
        reload();
        return;
      } catch (err) {
        notify(err instanceof Error ? err.message : "Lỗi khi kết thúc cuộc họp");
        return;
      }
    }
    notify("Cuộc họp đã kết thúc. Bảng vẽ đã được lưu.");
  };

  // Xóa / giải tán phòng
  const handleDeleteRoom = async () => {
    if (token && roomId && backendRoom) {
      try {
        await dissolveRoom(token, roomId);
        handleBackToDashboard();
        return;
      } catch (err) {
        notify(err instanceof Error ? err.message : "Lỗi khi giải tán phòng");
        return;
      }
    }
    handleBackToDashboard();
  };

  // Rời phòng
  const handleLeaveRoom = async () => {
    if (token && roomId && backendRoom) {
      try {
        await leaveRoom(token, roomId);
        handleBackToDashboard();
        return;
      } catch (err) {
        notify(err instanceof Error ? err.message : "Lỗi khi rời phòng");
        return;
      }
    }
    handleBackToDashboard();
  };

  return (
    <div className="content-wrap room-page">
      <RoomHero
        roomName={roomName}
        description={description}
        role={role}
        actionsOpen={actionsOpen}
        onToggleActions={() => setActionsOpen(!actionsOpen)}
        onInvite={() => setDialog("invite")}
        onStartMeeting={() => setDialog("start")}
        hasActiveMeeting={activeBackendMeeting !== null}
        onJoinMeeting={() => handleJoinExistingMeeting()}
        onEdit={() => setDialog("edit")}
        onSettings={() => setDialog("settings")}
        onDelete={() => setDialog("delete")}
        onLeave={() => setDialog("leave")}
        onBack={handleBack}
      />

      <nav className="tabs">
        {tabs.map((item) => (
          <button
            key={item}
            className={tab === item ? "active" : ""}
            onClick={() => setTab(item)}
            type="button"
          >
            {item === "Thành viên" && pendingRequestCount > 0 ? `${item} · ${pendingRequestCount} chờ duyệt` : item}
            {item === "Trò chuyện" && hasUnreadChat && (
              <span className="tab-unread-dot" aria-label="Có tin nhắn mới" />
            )}
          </button>
        ))}
      </nav>

      {tab === "Tổng quan" && (
        <RoomOverviewTab
          role={role}
          roomInfo={{
            joinCode,
            ownerName,
            memberCount,
            createdAt: backendRoom ? new Date(backendRoom.createdAt).toLocaleDateString("vi-VN") : "—",
          }}
          activeMeeting={
            activeBackendMeeting
              ? {
                  id: activeBackendMeeting.id,
                  title: activeBackendMeeting.title,
                  participantCount: activeBackendMeeting.onlineParticipants ?? 0,
                }
              : null
          }
          recentMeetings={meetings}
          latestMessageAt={latestMessageAt}
          onJoinMeeting={handleJoinExistingMeeting}
          onReviewMeeting={(meetingId) =>
            router.push(`/meetings/${meetingId}/board?roomId=${encodeURIComponent(roomId)}`)
          }
          onReviewMeetingChat={(meetingId, title) =>
            setChatHistoryMeeting({ id: meetingId, title })
          }
          onEndMeeting={() => setDialog("end")}
          onShowAllMeetings={() => setTab("Cuộc họp")}
        />
      )}

      {tab === "Trò chuyện" && (
        <RoomChat
          roomId={roomId}
          token={token}
          currentUserId={user?.id}
          isHost={role === "owner"}
        />
      )}

      {tab === "Cuộc họp" && token && (
        <MeetingsTab
          token={token}
          roomId={roomId}
          roomName={roomName}
          meetings={meetings}
          onMeeting={handleJoinExistingMeeting}
          onReview={(meetingId) =>
            router.push(`/meetings/${meetingId}/board?roomId=${encodeURIComponent(roomId)}`)
          }
          onReviewChat={(meetingId, title) =>
            setChatHistoryMeeting({ id: meetingId, title })
          }
          onStartMeeting={() => setDialog("start")}
          isHost={role === "owner"}
          onEndMeeting={() => setDialog("end")}
        />
      )}

      {/* Ảnh / file / link đã gửi trong chat [phát triển thêm] */}
      {tab === "Tài liệu" && token && (
        <RoomMaterials
          token={token}
          roomId={roomId}
          currentUserId={user?.id}
        />
      )}

      {tab === "Thành viên" && (
        <MembersTab
          members={
            onlineUserIds === null
              ? members
              : members.map((member) => ({
                  ...member,
                  online: member.userId
                    ? onlineUserIds.has(member.userId)
                    : false,
                }))
          }
          removedMembers={removedMembers}
          canManage={role === "owner"}
          onInvite={() => setDialog("invite")}
          onRemove={(name, userId) => {
            setRemoveTarget({ name, userId });
            setDialog("remove");
          }}
          pending={pending}
          onApprove={(item) => handlePendingAction(item, true)}
          onRemovePending={(item) => handlePendingAction(item, false)}
        />
      )}

      {dialog === "edit" && (
        <EditRoomDialog
          roomName={roomName}
          description={description}
          onClose={() => setDialog(null)}
          onSave={handleSaveRoom}
        />
      )}

      {dialog === "settings" && (
        <RoomSettingsDialog
          roomName={roomName}
          description={description}
          members={members}
          // Ưu tiên số từ danh sách thành viên đã tải; chưa tải được thì dùng memberCount của phòng
          memberCount={members.length || memberCount}
          onlineCount={
            onlineUserIds === null
              ? null
              : members.filter(
                  (member) => member.userId && onlineUserIds.has(member.userId),
                ).length
          }
          onClose={() => setDialog(null)}
          onSave={handleSaveRoom}
          onDelete={() => setDialog("delete")}
        />
      )}

      {dialog === "invite" && (
        <InviteDialog
          copied={copied}
          joinCode={joinCode}
          roomId={roomId}
          onCopy={() => {
            navigator.clipboard?.writeText(joinCode);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
          }}
          onClose={() => setDialog(null)}
          onInvite={handleInviteMember}
        />
      )}

      {dialog === "start" && (
        <StartMeetingDialog
          onClose={() => setDialog(null)}
          onStart={handleStartMeeting}
        />
      )}

      {dialog === "end" && (
        <ConfirmDialog
          title="Kết thúc cuộc họp?"
          description={`Bạn có chắc muốn kết thúc "${activeBackendMeeting?.title || "Cuộc họp"}" cho tất cả người tham gia?`}
          notes={[
            "Bảng vẽ sẽ được lưu tự động.",
            "Lịch sử chat vẫn còn trong Room Chat.",
            "Room tiếp tục hoạt động bình thường.",
          ]}
          action="Kết thúc cuộc họp"
          onClose={() => setDialog(null)}
          onConfirm={handleEndMeeting}
        />
      )}

      {dialog === "remove" && (
        <ConfirmDialog
          title="Xóa thành viên?"
          description={`Bạn có chắc muốn xóa ${removeTarget.name} khỏi phòng này?`}
          notes={[
            "Thành viên sẽ không thể truy cập phòng, cuộc họp và tài nguyên.",
            "Bạn có thể mời lại họ sau.",
          ]}
          action="Xóa thành viên"
          onClose={() => setDialog(null)}
          onConfirm={handleRemoveMember}
        />
      )}

      {dialog === "delete" && (
        <ConfirmDialog
          title="Xóa phòng vĩnh viễn?"
          description={`Bạn đang xóa "${roomName}". Hành động này không thể hoàn tác.`}
          notes={[
            "Toàn bộ thành viên sẽ mất quyền truy cập.",
            "Lịch sử chat, cuộc họp và bảng vẽ sẽ bị xóa.",
            "Đây không phải là kết thúc một cuộc họp.",
          ]}
          action="Xóa phòng"
          onClose={() => setDialog(null)}
          onConfirm={handleDeleteRoom}
        />
      )}

      {dialog === "leave" && (
        <ConfirmDialog
          title="Rời khỏi phòng?"
          description={`Bạn có chắc muốn rời "${roomName}"?`}
          notes={[
            "Bạn sẽ không còn truy cập được cuộc họp, chat và tài nguyên.",
            "Chủ phòng có thể mời bạn tham gia lại sau.",
          ]}
          action="Rời khỏi phòng"
          onClose={() => setDialog(null)}
          onConfirm={handleLeaveRoom}
        />
      )}

      {chatHistoryMeeting && (
        <Modal
          title="Tin nhắn cuộc họp"
          subtitle={chatHistoryMeeting.title}
          onClose={() => setChatHistoryMeeting(null)}
        >
          <div className="meeting-chat-history">
            <MeetingChat
              roomId={roomId}
              meetingId={chatHistoryMeeting.id}
              token={token}
              currentUserId={user?.id}
              readOnly
            />
          </div>
        </Modal>
      )}

      {toast && (
        <div className={`room-toast${toastType === "error" ? " error" : ""}`}>
          <span>
            {toastType === "error" ? (
              <AlertCircle size={16} />
            ) : (
              <Check size={16} />
            )}
          </span>
          {toast}
          <button onClick={() => setToast("")} type="button" aria-label="Đóng">
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

export default RoomView;
