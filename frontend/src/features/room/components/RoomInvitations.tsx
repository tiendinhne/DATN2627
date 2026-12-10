"use client";

import { useEffect, useState } from "react";
import { Check, MailOpen, X } from "lucide-react";
import { acceptInvitation, declineInvitation, listMyInvitations } from "@/services/room.service";
import type { MyInvitation } from "@/types/backend";

// Khối "Lời mời vào phòng" trên trang /rooms (spec membership §6). Ẩn khi không có lời mời.
// reloadKey tăng khi có room:changed (HOST mời / hủy) → tải lại
export function RoomInvitations({
  token,
  reloadKey,
  onAccepted,
}: {
  token: string;
  reloadKey: number;
  onAccepted: (roomId: string) => void;
}) {
  const [items, setItems] = useState<MyInvitation[]>([]);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [localKey, setLocalKey] = useState(0);

  useEffect(() => {
    let active = true;
    listMyInvitations(token)
      .then((res) => {
        if (active) setItems(res.items);
      })
      .catch(() => {
        if (active) setItems([]);
      });
    return () => {
      active = false;
    };
  }, [token, reloadKey, localKey]);

  if (items.length === 0) return null;

  const handle = async (roomId: string, accept: boolean) => {
    setBusyRoomId(roomId);
    setError("");
    try {
      if (accept) {
        await acceptInvitation(token, roomId);
        onAccepted(roomId);
        return;
      }
      await declineInvitation(token, roomId);
    } catch (err) {
      // 404: lời mời đã bị hủy / hết hạn; 409: phòng đã đủ hoặc đã giải tán
      setError(err instanceof Error ? err.message : "Không xử lý được lời mời");
    } finally {
      setBusyRoomId(null);
      setLocalKey((k) => k + 1);
    }
  };

  return (
    <section className="panel-card invitations-card">
      <div className="section-heading">
        <div>
          <h2>Lời mời vào phòng</h2>
          <p>{items.length} lời mời đang chờ bạn</p>
        </div>
      </div>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      {items.map((item) => (
        <div className="pending-row" key={item.roomId}>
          <MailOpen size={18} />
          <div className="member-info">
            <strong>{item.roomName}</strong>
            <span>{item.invitedByName ? `${item.invitedByName} mời bạn` : "Bạn được mời"}</span>
          </div>
          <div className="pending-actions">
            <button
              className="button primary small"
              disabled={busyRoomId === item.roomId}
              onClick={() => handle(item.roomId, true)}
              type="button"
            >
              <Check size={14} /> Chấp nhận
            </button>
            <button
              className="button secondary small"
              disabled={busyRoomId === item.roomId}
              onClick={() => handle(item.roomId, false)}
              type="button"
            >
              <X size={14} /> Từ chối
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

export default RoomInvitations;
