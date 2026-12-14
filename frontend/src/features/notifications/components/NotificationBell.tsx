"use client";

import { Bell } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { NotificationType } from "@shared/enums";
import { useAuth } from "@/context/auth.context";
import { API_BASE_URL } from "@/services/api";
import {
  listNotifications,
  markNotificationsRead,
  type NotificationItem,
} from "@/services/notification.service";

const LIMIT = 20;
// Không điều hướng: không còn quyền vào phòng / bị từ chối
const NO_LINK = [NotificationType.KICKED, NotificationType.ROOM_DISSOLVED, NotificationType.JOIN_DECLINED];

// Payload từ socket là dữ liệu ngoài → kiểm hình dạng trước khi dùng
function isNotification(value: unknown): value is NotificationItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<NotificationItem>;
  return (
    typeof item.id === "string" &&
    Object.values(NotificationType).includes(item.type as NotificationType) &&
    typeof item.roomId === "string" &&
    typeof item.text === "string" &&
    typeof item.createdAt === "string"
  );
}

// Chuông thông báo ở header (spec notification §5).
// Tải danh sách mỗi lần socket kết nối (lần đầu + sau khi mất mạng) → không sót thông báo tới lúc offline;
// đang online thì nhận ngay qua notification:new (kênh user:{id})
export function NotificationBell() {
  const { token } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const load = () => {
      listNotifications(token)
        .then((res) => {
          if (!active) return;
          setItems(res.items);
          setUnreadCount(res.unreadCount);
          setError("");
        })
        .catch((err: unknown) => {
          if (active) setError(err instanceof Error ? err.message : "Không tải được thông báo.");
        });
    };

    const socket = io(`${API_BASE_URL}/meeting`, { auth: { token }, transports: ["websocket"] });
    socket.on("connect", load);
    socket.on("notification:new", (event: unknown) => {
      const notification = (event as { data?: { notification?: unknown } } | null)?.data?.notification;
      if (!isNotification(notification)) return;
      setItems((current) =>
        [notification, ...current.filter((item) => item.id !== notification.id)].slice(0, LIMIT)
      );
      setUnreadCount((count) => count + 1);
    });

    return () => {
      active = false;
      socket.disconnect();
    };
  }, [token]);

  // Bấm ra ngoài thì đóng panel
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [open]);

  // Mở chuông = đã đọc hết
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && unreadCount > 0 && token) {
      markNotificationsRead(token)
        .then(() => setUnreadCount(0))
        .catch(() => undefined); // lỗi thì giữ số chưa đọc, lần mở sau thử lại
    }
  };

  const openItem = (item: NotificationItem) => {
    if (NO_LINK.includes(item.type)) return;
    setOpen(false);
    // Lời mời: chưa là thành viên → mở /rooms để chấp nhận ở khối "Lời mời vào phòng"
    router.push(item.type === NotificationType.INVITED ? "/rooms" : `/rooms/${item.roomId}`);
  };

  return (
    <div className="notification-bell" ref={boxRef}>
      <button
        className="icon-button notification"
        aria-label={unreadCount > 0 ? `Thông báo, ${unreadCount} chưa đọc` : "Thông báo"}
        aria-expanded={open}
        type="button"
        onClick={toggle}
      >
        <Bell size={19} />
        {unreadCount > 0 && <span>{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>
      {open && (
        <div className="global-search-results notification-panel">
          {error && <p className="global-search-status error">{error}</p>}
          {!error && items.length === 0 && <p className="global-search-status">Chưa có thông báo.</p>}
          {items.map((item) => (
            <button
              className="global-search-result"
              key={item.id}
              type="button"
              onClick={() => openItem(item)}
            >
              <Bell size={15} />
              <span>
                <strong>{item.text}</strong>
                <small>
                  {new Date(item.createdAt).toLocaleString("vi-VN", {
                    hour: "2-digit",
                    minute: "2-digit",
                    day: "2-digit",
                    month: "2-digit",
                  })}
                </small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
