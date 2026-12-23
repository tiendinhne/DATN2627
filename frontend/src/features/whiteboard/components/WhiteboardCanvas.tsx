"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
// CSS bắt buộc của Excalidraw (README của thư viện)
import "@excalidraw/excalidraw/index.css";
import { useWhiteboardSync } from "../hooks/useWhiteboardSync";
import type { MeetingLive, WhiteboardAi } from "../hooks/useWhiteboardSync";

// Excalidraw dùng window/canvas nên chỉ render ở client → tắt SSR (cách Excalidraw hướng dẫn cho Next.js)
const Excalidraw = dynamic(
  async () => (await import("@excalidraw/excalidraw")).Excalidraw,
  { ssr: false }
);

// Tắt chèn ảnh (nút, dán, kéo thả) — ảnh làm ở spec sau. Hằng ngoài component để không tạo object mới mỗi render
const UI_OPTIONS = { tools: { image: false } };

interface WhiteboardCanvasProps {
  dark?: boolean;
  // Ẩn chứ không gỡ khỏi cây khi đang ghim nội dung khác — gỡ ra là mất kết nối đồng bộ
  hidden?: boolean;
  // Có token + meetingId → đồng bộ realtime; thiếu → chạy local
  token?: string | null;
  meetingId?: string;
  // Báo trạng thái AI + hàm tạo sơ đồ lên MeetingWorkspace — AIPanel nằm ở panel bên, ngoài canvas (spec AI §8.4)
  onAiChange?: (ai: WhiteboardAi) => void;
  // Giơ tay + cảm xúc đi chung socket bảng vẽ → báo lên MeetingWorkspace (spec reaction §4)
  onLiveChange?: (live: MeetingLive) => void;
  // Có onOpen = ô xem trước ở chế độ lưới: chỉ xem, không vẽ; bấm vào thì mở bảng vẽ để vẽ
  onOpen?: () => void;
}

// Không đặt langCode="vi-VN": Excalidraw 0.18.1 mới dịch 49% tiếng Việt, dưới ngưỡng 85% nên tự rơi về tiếng Anh
export function WhiteboardCanvas({
  dark = false,
  hidden = false,
  token,
  meetingId,
  onAiChange,
  onLiveChange,
  onOpen,
}: WhiteboardCanvasProps) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const { onChange, onPointerUpdate, notice, clearNotice, ai, live } = useWhiteboardSync({ token, meetingId, api });

  // ai chỉ đổi khi trạng thái đổi (useMemo trong hook) → không render lặp
  useEffect(() => {
    onAiChange?.(ai);
  }, [ai, onAiChange]);

  useEffect(() => {
    onLiveChange?.(live);
  }, [live, onLiveChange]);

  // Thông báo đồng bộ bảng vẽ hiện bằng toast có sẵn của Excalidraw (tự tắt sau 5 s, có nút đóng).
  // Hiện xong thì xoá notice → cùng một thông báo lặp lại (vd mỗi lần thử nối lại) vẫn hiện lại được
  useEffect(() => {
    if (!api || !notice) return;
    api.setToast({ message: notice, closable: true });
    clearNotice();
  }, [api, notice, clearNotice]);

  // Menu của Excalidraw giới hạn chiều cao theo cả màn hình (100vh - 150px) → nhúng trong khung
  // nhỏ hơn màn hình thì menu tràn xuống dưới và bị cắt. Đo chiều cao khung bảng vẽ, đưa vào
  // biến CSS --wb-height để globals.css giới hạn menu theo khung (tự đo lại khi đổi cỡ cửa sổ/mở panel)
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(() => {
      box.style.setProperty("--wb-height", `${box.clientHeight}px`);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="whiteboard" hidden={hidden} ref={boxRef}>
      <Excalidraw
        excalidrawAPI={setApi}
        theme={dark ? "dark" : "light"}
        onChange={onChange}
        onPointerUpdate={onPointerUpdate}
        isCollaborating={Boolean(meetingId)}
        // AI của đồ án là module riêng → tắt hộp thoại text-to-diagram / magicframe của Excalidraw
        aiEnabled={false}
        UIOptions={UI_OPTIONS}
        // Ô xem trước: chế độ xem của Excalidraw (ẩn thanh công cụ, không sửa được); vẫn nhận đồng bộ realtime
        viewModeEnabled={Boolean(onOpen)}
      />
      {onOpen && (
        // Lớp phủ trong suốt chặn thao tác trên ô nhỏ; bấm → mở bảng vẽ (MeetingWorkspace chuyển về giao diện mặc định)
        <button
          type="button"
          onClick={onOpen}
          aria-label="Mở bảng vẽ để vẽ"
          className="absolute inset-0 z-50 flex cursor-pointer items-end justify-center bg-transparent p-3"
        >
          <span className="rounded-full bg-slate-900/80 px-3 py-1 text-xs font-medium text-white">
            Bấm để mở bảng vẽ
          </span>
        </button>
      )}
    </div>
  );
}

export default WhiteboardCanvas;
