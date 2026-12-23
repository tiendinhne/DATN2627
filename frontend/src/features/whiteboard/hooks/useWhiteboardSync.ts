"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { Collaborator, ExcalidrawImperativeAPI, SocketId } from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { RemoteExcalidrawElement } from "@excalidraw/excalidraw/data/reconcile";
import { MEETING_SOCKET_URL } from "@/services/api";
import { WB_ELEMENT_TYPES, WB_MAX_BATCH_BYTES, WB_MAX_BATCH_ELEMENTS } from "@shared/whiteboard";
import type { AiDiagram } from "@shared/ai";
import type { AiRequestKind } from "@shared/enums";
import { MEETING_REACTIONS } from "@shared/reactions";
import type { MeetingReaction } from "@shared/reactions";
import { buildAiElements } from "../lib/aiDiagram";

// Chu kỳ gửi nét vẽ / con trỏ — throttle, KHÔNG debounce: đang kéo hình vẫn gửi đều (spec §1 câu 7)
const SEND_INTERVAL_MS = 50;
// Con trỏ người khác im quá 5 s thì ẩn
const POINTER_IDLE_MS = 5000;
// Chờ kết quả AI tối đa 40 s (server hết hạn ở 30 s) — quá thì báo lỗi, kết quả tới muộn bị bỏ (spec AI §8.2)
const AI_CLIENT_TIMEOUT_MS = 40_000;
// Cảm xúc hiện ~3 s rồi biến mất; giữ tối đa 20 cái cùng lúc (spec reaction §1)
const REACTION_SHOW_MS = 3000;
const MAX_FLYING_REACTIONS = 20;

type ExcalidrawLib = typeof import("@excalidraw/excalidraw");

// Envelope server gửi xuống (PROJECT_CONTEXT §9) — chỉ đọc field cần
interface Envelope<T> {
  meetingId: string | null;
  data: T;
}

// Con trỏ gửi qua wb:pointer: công cụ (pointer / laser) + nút chuột — Excalidraw cần cả hai để vẽ vệt laser của người khác
interface PointerState {
  x: number;
  y: number;
  tool: "pointer" | "laser";
  button: "down" | "up";
}

// Trạng thái AI của bảng + hàm gửi yêu cầu — WhiteboardCanvas báo lên MeetingWorkspace → AIPanel (spec AI §8.4)
export interface WhiteboardAi {
  status: "idle" | "pending" | "error";
  message: string;
  generate: (prompt: string, kind: AiRequestKind) => void;
}

// Một cảm xúc đang bay trên màn hình
export interface FlyingReaction {
  id: number;
  userId: string;
  displayName: string;
  emoji: MeetingReaction;
}

// Giơ tay + thả cảm xúc (spec reaction §4) — đi chung socket bảng vẽ đã meeting:join, giống AI
export interface MeetingLive {
  raisedHands: string[];
  reactions: FlyingReaction[];
  sendReaction: (emoji: MeetingReaction) => void;
  setHand: (raised: boolean) => void;
}

// Throttle tối giản: lần đầu chạy ngay, các lần gọi trong chu kỳ gộp thành 1 lần chạy cuối chu kỳ
function throttle(fn: () => void, ms: number) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const run = () => {
    last = Date.now();
    timer = null;
    fn();
  };
  const call = () => {
    if (timer) return;
    const wait = ms - (Date.now() - last);
    if (wait <= 0) run();
    else timer = setTimeout(run, wait);
  };
  call.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return call;
}

const encoder = new TextEncoder();
const noop = () => {};

export function useWhiteboardSync({
  token,
  meetingId,
  api,
}: {
  token?: string | null;
  meetingId?: string;
  api: ExcalidrawImperativeAPI | null;
}) {
  const [notice, setNotice] = useState("");
  const [aiState, setAiState] = useState<{ status: WhiteboardAi["status"]; message: string }>({
    status: "idle",
    message: "",
  });
  // userId đang giơ tay (server là nguồn sự thật: snapshot + meeting:hand) và cảm xúc đang bay
  const [raisedHands, setRaisedHands] = useState<string[]>([]);
  const [reactions, setReactions] = useState<FlyingReaction[]>([]);
  // Bảng chưa nối socket (chạy local / đang tải) → không gửi được yêu cầu AI
  const notConnected = useCallback(
    () => setAiState({ status: "error", message: "Bảng vẽ chưa kết nối, hãy thử lại." }),
    []
  );
  // Hàm thật gắn vào onChange / onPointerUpdate / AI — đổi mỗi khi socket đổi
  const handlersRef = useRef<{
    onChange: () => void;
    onPointer: (pointer: PointerState) => void;
    generate: (prompt: string, kind: AiRequestKind) => void;
    sendReaction: (emoji: MeetingReaction) => void;
    setHand: (raised: boolean) => void;
  }>({
    onChange: noop,
    onPointer: noop,
    generate: notConnected,
    sendReaction: noop,
    setHand: noop,
  });
  // id → version đã gửi đi hoặc nhận về gần nhất: chỉ gửi phần đổi + chống echo (spec §9)
  const syncedVersions = useRef(new Map<string, number>());
  // Token mới nhất trong ref: refresh token (~14 phút) không làm đóng socket → không gửi meeting:leave (hạ tay), không huỷ AI
  const tokenRef = useRef(token);
  const socketRef = useRef<Socket | null>(null);
  const hasToken = Boolean(token);
  useEffect(() => {
    tokenRef.current = token;
    // Socket bị server từ chối (token cũ hết hạn) thì không tự thử lại → có token mới thì nối lại
    if (token && socketRef.current && !socketRef.current.active) socketRef.current.connect();
  }, [token]);

  useEffect(() => {
    // Chưa có meeting / token / Excalidraw chưa sẵn sàng → bảng chạy local
    if (!api || !hasToken || !meetingId) return;

    let lib: ExcalidrawLib | null = null;
    let disposed = false;
    const synced = syncedVersions.current;
    const warned = new Set<string>();
    const collaborators = new Map<SocketId, Collaborator>();
    const lastSeen = new Map<SocketId, number>();
    let pointer: PointerState | null = null;
    // Server từ chối 403 mọi wb:ops / wb:pointer trước khi join xong → chỉ gửi sau khi nhận snapshot
    let joined = false;
    // Yêu cầu AI đang chờ của tab này (mỗi tab tối đa 1) — biến cục bộ của effect, không phải state server
    let pendingAi: { requestId: string; timer: ReturnType<typeof setTimeout> } | null = null;
    // Cảm xúc đang bay: id tăng dần + hẹn giờ gỡ (biến cục bộ của effect, dọn khi unmount)
    let reactionSeq = 0;
    const reactionTimers = new Set<ReturnType<typeof setTimeout>>();
    const endAi = (status: "idle" | "error", message = "") => {
      if (pendingAi) clearTimeout(pendingAi.timer);
      pendingAi = null;
      setAiState({ status, message });
    };

    // Kết nối sau khi tải xong thư viện → snapshot không bao giờ tới trước reconcileElements
    // auth dạng hàm: socket.io-client gọi lại mỗi lần (re)connect → luôn gửi token mới nhất
    const socket = io(MEETING_SOCKET_URL, {
      auth: (cb) => cb({ token: tokenRef.current }),
      transports: ["websocket"],
      autoConnect: false,
    });

    // Áp element nhận được: reconcile (giữ element mình đang gõ / kéo / vẽ dở) → không vào undo/redo
    const applyRemote = (remote: unknown[]) => {
      if (!lib || remote.length === 0) return;
      let restored: OrderedExcalidrawElement[];
      try {
        restored = lib.restoreElements(remote as OrderedExcalidrawElement[], null) as OrderedExcalidrawElement[];
      } catch {
        // 1 element lỗi không được làm hỏng cả bảng: thử từng cái, bỏ cái ném lỗi
        restored = [];
        for (const item of remote) {
          try {
            restored.push(...(lib.restoreElements([item as OrderedExcalidrawElement], null) as OrderedExcalidrawElement[]));
          } catch {
            setNotice("Bỏ qua một đối tượng bảng vẽ bị lỗi.");
          }
        }
      }
      // Version cũ để hoàn tác nếu updateScene lỗi (đã phải ghi TRƯỚC updateScene để onChange không echo lại)
      const previous = new Map<string, number | undefined>();
      try {
        const elements = lib.reconcileElements(
          api.getSceneElementsIncludingDeleted(),
          restored as RemoteExcalidrawElement[],
          api.getAppState(),
        );
        // Chỉ ghi version của element nhận về đã được áp; element local đang sửa dở giữ nguyên để còn gửi
        const reconciledById = new Map(elements.map((element) => [element.id, element]));
        for (const element of restored) {
          if (reconciledById.get(element.id)?.version === element.version) {
            previous.set(element.id, synced.get(element.id));
            synced.set(element.id, Math.max(synced.get(element.id) ?? 0, element.version));
          }
        }
        api.updateScene({ elements, captureUpdate: lib.CaptureUpdateAction.NEVER });
      } catch (error) {
        // Không áp được → bỏ version đã ghi, phần chưa áp không bị coi là đã đồng bộ
        for (const [id, version] of previous) {
          if (version === undefined) synced.delete(id);
          else synced.set(id, version);
        }
        setNotice("Không áp được dữ liệu bảng vẽ.");
        console.error(error);
      }
    };

    // Gửi element có version mới hơn bản đã đồng bộ, chia batch theo số lượng + byte
    const flush = () => {
      if (!socket.connected || !joined) return; // mất mạng / chưa join: chưa ghi version → snapshot sau reconnect sẽ gửi
      const batches: OrderedExcalidrawElement[][] = [];
      let batch: OrderedExcalidrawElement[] = [];
      let batchBytes = 2; // "[]"
      for (const element of api.getSceneElementsIncludingDeleted()) {
        if (element.version <= (synced.get(element.id) ?? 0)) continue;
        synced.set(element.id, element.version); // ghi lúc gửi, không chờ server
        const bytes = encoder.encode(JSON.stringify(element)).length;
        // Lọc trước khi gửi: loại không đồng bộ (vd embeddable) hoặc quá lớn → chỉ ở máy mình (spec §6, §9)
        if (!WB_ELEMENT_TYPES.includes(element.type) || bytes > WB_MAX_BATCH_BYTES - 2) {
          if (!warned.has(element.id)) {
            warned.add(element.id);
            setNotice("Đối tượng này chỉ hiện trên máy bạn, không đồng bộ.");
          }
          continue;
        }
        if (batch.length > 0 && (batch.length === WB_MAX_BATCH_ELEMENTS || batchBytes + bytes + 1 > WB_MAX_BATCH_BYTES)) {
          batches.push(batch);
          batch = [];
          batchBytes = 2;
        }
        batch.push(element);
        batchBytes += bytes + 1; // + dấu phẩy
      }
      if (batch.length) batches.push(batch);
      for (const elements of batches) socket.emit("wb:ops", { meetingId, elements });
    };

    const scheduleFlush = throttle(flush, SEND_INTERVAL_MS);
    const sendPointer = throttle(() => {
      if (pointer && socket.connected && joined) socket.emit("wb:pointer", { meetingId, ...pointer });
    }, SEND_INTERVAL_MS);
    const showCollaborators = () => api.updateScene({ collaborators: new Map(collaborators) });

    socket.on("connect", () => {
      joined = false;
      socket.emit("meeting:join", { meetingId });
    });
    socket.on("disconnect", () => {
      joined = false;
      // Đang chờ AI mà mất kết nối → kết quả không tới được socket mới (spec AI §9)
      if (pendingAi) endAi("error", "Mất kết nối, hãy thử lại.");
    });
    socket.on("meeting:snapshot", (envelope: Envelope<{ elements: unknown[]; raisedHands?: string[] }>) => {
      if (envelope.meetingId !== meetingId) return;
      setNotice("");
      setRaisedHands(Array.isArray(envelope.data.raisedHands) ? envelope.data.raisedHands : []);
      joined = true; // trước applyRemote / flush để flush không bị chặn
      // Snapshot là sự thật của server — xoá map để phần chỉ có ở máy mình (op đang bay lúc mất kết nối,
      // op bị từ chối tạm thời) được gửi lại ở flush() ngay sau
      synced.clear();
      applyRemote(envelope.data.elements);
      flush(); // gửi phần đã vẽ lúc mất mạng
    });
    socket.on("wb:ops", (envelope: Envelope<{ elements: unknown[] }>) => {
      if (envelope.meetingId === meetingId) applyRemote(envelope.data.elements);
    });
    socket.on(
      "wb:pointer",
      (envelope: Envelope<{ userId: string; displayName: string } & PointerState>) => {
        if (envelope.meetingId !== meetingId) return;
        const id = envelope.data.userId as SocketId;
        collaborators.set(id, {
          id: envelope.data.userId,
          username: envelope.data.displayName,
          // tool + button đúng như máy gửi → Excalidraw tự vẽ vệt laser (laser-trails.ts v0.18.1)
          pointer: { x: envelope.data.x, y: envelope.data.y, tool: envelope.data.tool },
          button: envelope.data.button,
        });
        lastSeen.set(id, Date.now());
        showCollaborators();
      }
    );
    // Giơ / hạ tay (kể cả của chính mình — server phát lại cho người gửi)
    socket.on("meeting:hand", (envelope: Envelope<{ userId: string; raised: boolean }>) => {
      if (envelope.meetingId !== meetingId || typeof envelope.data?.userId !== "string") return;
      const { userId, raised } = envelope.data;
      setRaisedHands((prev) =>
        raised ? (prev.includes(userId) ? prev : [...prev, userId]) : prev.filter((id) => id !== userId)
      );
    });
    // Cảm xúc: dữ liệu ngoài → chỉ nhận emoji trong danh sách, tự gỡ sau 3 s
    socket.on(
      "meeting:reaction",
      (envelope: Envelope<{ userId: string; displayName: string; emoji: MeetingReaction }>) => {
        if (envelope.meetingId !== meetingId || !MEETING_REACTIONS.includes(envelope.data?.emoji)) return;
        const id = ++reactionSeq;
        const item = { id, userId: envelope.data.userId, displayName: envelope.data.displayName, emoji: envelope.data.emoji };
        setReactions((prev) => [...prev.slice(-(MAX_FLYING_REACTIONS - 1)), item]);
        const timer = setTimeout(() => {
          reactionTimers.delete(timer);
          setReactions((prev) => prev.filter((r) => r.id !== id));
        }, REACTION_SHOW_MS);
        reactionTimers.add(timer);
      }
    );
    socket.on("error", (error: { message?: string | string[] }) => {
      const message = Array.isArray(error?.message) ? error.message.join(", ") : error?.message;
      setNotice(message || "Lỗi đồng bộ bảng vẽ.");
      // Server từ chối ai:generate (payload sai, chưa vào buổi học...) chỉ gửi "error", không gửi ai:status
      // → đang chờ AI thì dừng chờ ngay, không bắt user đợi hết 40 s mới báo "quá lâu".
      // "error" không kèm requestId: hiếm khi trùng lỗi của thao tác khác lúc đang chờ — khi đó user tạo lại là được
      if (pendingAi) endAi("error", message || "AI không xử lý được yêu cầu, hãy thử lại.");
    });
    socket.on("connect_error", () => setNotice("Mất kết nối bảng vẽ, đang thử lại..."));

    // AI: gửi yêu cầu trên chính socket bảng vẽ (đã meeting:join) — server chỉ trả về socket này
    const generate = (prompt: string, kind: AiRequestKind) => {
      if (pendingAi) return; // mỗi tab 1 yêu cầu
      // Không để Socket.IO xếp hàng gửi sau khi mất mạng (spec AI §8.2)
      if (!socket.connected || !joined) {
        endAi("error", "Bảng vẽ chưa kết nối, hãy thử lại.");
        return;
      }
      const requestId = crypto.randomUUID();
      pendingAi = {
        requestId,
        timer: setTimeout(() => endAi("error", "AI phản hồi quá lâu, hãy thử lại."), AI_CLIENT_TIMEOUT_MS),
      };
      setAiState({ status: "pending", message: "" });
      socket.emit("ai:generate", { meetingId, requestId, prompt, kind });
    };

    // Kết quả AI: dựng element → chèn 1 lần, giữ element cũ → gửi qua wb:ops như nét vẽ thường
    socket.on("ai:result", (envelope: Envelope<{ requestId: string; diagram: AiDiagram }>) => {
      // Kết quả cũ (đã hết chờ) / của yêu cầu khác → bỏ
      if (!lib || envelope.data.requestId !== pendingAi?.requestId) return;
      try {
        // Dựng xong mới đụng tới bảng: lỗi ở đây thì bảng không đổi (spec AI §8.3)
        const created = buildAiElements(lib, envelope.data.diagram, api.getSceneElementsIncludingDeleted());
        // updateScene thay CẢ mảng → nối element cũ (gồm tombstone); IMMEDIATELY → Ctrl+Z gỡ cả sơ đồ một bước
        api.updateScene({
          elements: [...api.getSceneElementsIncludingDeleted(), ...created],
          captureUpdate: lib.CaptureUpdateAction.IMMEDIATELY,
        });
        scheduleFlush(); // element mới đi qua wb:ops
        api.scrollToContent(created, { fitToContent: true, animate: true });
        endAi("idle");
      } catch (error) {
        console.error(error);
        endAi("error", "Không chèn được sơ đồ vào bảng.");
      }
    });
    socket.on("ai:status", (envelope: Envelope<{ requestId: string; message: string }>) => {
      if (envelope.data.requestId === pendingAi?.requestId) endAi("error", envelope.data.message);
    });

    // Ẩn con trỏ người im lâu
    const idleTimer = setInterval(() => {
      let changed = false;
      for (const [id, at] of lastSeen) {
        if (Date.now() - at > POINTER_IDLE_MS) {
          lastSeen.delete(id);
          collaborators.delete(id);
          changed = true;
        }
      }
      if (changed) showCollaborators();
    }, 1000);

    handlersRef.current = {
      onChange: scheduleFlush,
      onPointer: (next) => {
        pointer = next;
        sendPointer();
      },
      generate,
      // Chỉ gửi khi đã join (server trả 403 nếu chưa); mất mạng thì bỏ, không xếp hàng
      sendReaction: (emoji) => {
        if (socket.connected && joined) socket.emit("meeting:reaction", { meetingId, emoji });
      },
      setHand: (raised) => {
        if (socket.connected && joined) socket.emit("meeting:hand", { meetingId, raised });
      },
    };

    // Next.js SSR: chỉ tải thư viện ở trình duyệt (giống WhiteboardCanvas dùng next/dynamic)
    void import("@excalidraw/excalidraw").then((module) => {
      lib = module;
      if (disposed) return;
      socketRef.current = socket; // chỉ ghi sau khi có thư viện → effect token không nối sớm trước reconcile
      socket.connect();
    });

    return () => {
      disposed = true;
      handlersRef.current = { onChange: noop, onPointer: noop, generate: notConnected, sendReaction: noop, setHand: noop };
      reactionTimers.forEach(clearTimeout);
      setReactions([]);
      setRaisedHands([]);
      if (pendingAi) endAi("idle"); // huỷ hẹn giờ, bỏ yêu cầu đang chờ
      flush(); // gửi nốt phần ≤ 50 ms chưa kịp gửi, trước khi huỷ throttle và rời kênh
      scheduleFlush.cancel();
      sendPointer.cancel();
      clearInterval(idleTimer);
      if (socket.connected) socket.emit("meeting:leave", { meetingId });
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [api, hasToken, meetingId, notConnected]);

  const onChange = useCallback(() => handlersRef.current.onChange(), []);
  const onPointerUpdate = useCallback(
    // Payload onPointerUpdate của Excalidraw 0.18.1: pointer { x, y, tool } + button
    (payload: { pointer: { x: number; y: number; tool: "pointer" | "laser" }; button: "down" | "up" }) =>
      handlersRef.current.onPointer({ ...payload.pointer, button: payload.button }),
    []
  );
  const clearNotice = useCallback(() => setNotice(""), []);
  const generateDiagram = useCallback(
    (prompt: string, kind: AiRequestKind) => handlersRef.current.generate(prompt, kind),
    []
  );
  // useMemo: chỉ tạo object mới khi trạng thái AI đổi — WhiteboardCanvas báo object này lên cha (tránh render lặp)
  const ai = useMemo<WhiteboardAi>(() => ({ ...aiState, generate: generateDiagram }), [aiState, generateDiagram]);
  const sendReaction = useCallback((emoji: MeetingReaction) => handlersRef.current.sendReaction(emoji), []);
  const setHand = useCallback((raised: boolean) => handlersRef.current.setHand(raised), []);
  // Giống ai: chỉ tạo object mới khi danh sách đổi → báo lên MeetingWorkspace không render lặp
  const live = useMemo<MeetingLive>(
    () => ({ raisedHands, reactions, sendReaction, setHand }),
    [raisedHands, reactions, sendReaction, setHand]
  );

  return { onChange, onPointerUpdate, notice, clearNotice, ai, live };
}
