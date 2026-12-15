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
    socket.on("room:changed", bump);
    socket.on("room:access_revoked", bump);

    return () => {
      socket.disconnect();
    };
  }, [token]);

  return key;
}
