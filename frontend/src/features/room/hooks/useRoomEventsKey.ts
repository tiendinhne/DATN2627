"use client";

import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { API_BASE_URL } from "@/services/api";

// Nghe thay đổi của mọi phòng user đang tham gia (spec room_events §4).
// Server phát room:changed / room:access_revoked vào kênh user:{id} — socket tự ở kênh này khi kết nối,
// không cần subscribe. Trả về số tăng dần mỗi lần có event: trang đưa số này vào deps của effect
// tải dữ liệu để tải lại (event không mang dữ liệu, quyền vẫn do REST kiểm).
export function useRoomEventsKey(token: string | null) {
  const [key, setKey] = useState(0);

  useEffect(() => {
    if (!token) return;
    const socket = io(`${API_BASE_URL}/meeting`, {
      auth: { token },
      transports: ["websocket"],
    });
    const bump = () => setKey((current) => current + 1);
    // Nối lại (vd backend cũ rút khỏi cụm) → event phát lúc mất kết nối đã bị lỡ → tải lại như có event
    let connectedBefore = false;
    socket.on("connect", () => {
      if (connectedBefore) bump();
      connectedBefore = true;
    });
    socket.on("room:changed", bump);
    socket.on("room:access_revoked", bump);

    return () => {
      socket.disconnect();
    };
  }, [token]);

  return key;
}
