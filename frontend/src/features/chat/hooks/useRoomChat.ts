"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import { chatService, toChatMessage } from "../services/chat.service";
import type { BackendChatMessage, ChatMessage } from "../types";

type ConnectionState = "connecting" | "connected" | "disconnected" | "unavailable";

interface ChatEnvelope {
  roomId: string;
  data: { message: BackendChatMessage };
}

interface ChatPinsEnvelope {
  roomId: string;
  data: { items: unknown[] };
}

interface ChatTypingEnvelope {
  actorId: string;
  roomId: string;
  data: { displayName: string; isTyping: boolean };
}

function isChatFileMetadata(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const file = value as Partial<NonNullable<BackendChatMessage["file"]>>;
  return (
    typeof file.id === "string" &&
    typeof file.originalName === "string" &&
    typeof file.mimeType === "string" &&
    typeof file.sizeBytes === "number"
  );
}

function isBackendChatMessage(value: unknown): value is BackendChatMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as Partial<BackendChatMessage>;
  return (
    typeof message.id === "string" &&
    typeof message.roomId === "string" &&
    typeof message.senderId === "string" &&
    typeof message.senderName === "string" &&
    typeof message.content === "string" &&
    typeof message.createdAt === "string" &&
    (typeof message.meetingId === "string" || message.meetingId === null) &&
    (message.file === null || isChatFileMetadata(message.file))
  );
}

function getErrorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = error.message;
    if (typeof message === "string") return message;
    if (Array.isArray(message)) return message.join(", ");
  }
  return "Không thể kết nối hoặc gửi tin nhắn.";
}

function mergeMessages(
  current: ChatMessage[],
  incoming: ChatMessage[]
): ChatMessage[] {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return [...messages.values()].sort(
    (left, right) =>
      new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
  );
}

export function useRoomChat({
  token,
  roomId,
  currentUserId,
  meetingId,
  typingEnabled = false,
  pinsEnabled = false,
  readOnly = false,
  onIncoming,
}: {
  token: string | null;
  roomId?: string;
  currentUserId?: string;
  meetingId?: string;
  typingEnabled?: boolean;
  // Tin ghim chỉ dùng ở Room Chat (Meeting Chat bỏ qua chat:pins_changed)
  pinsEnabled?: boolean;
  readOnly?: boolean;
  // Gọi khi nhận tin realtime của người khác (Meeting dùng để bật chấm đỏ)
  onIncoming?: () => void;
}) {
  // Ref → handler socket luôn gọi bản mới nhất mà không phải nối lại socket
  const onIncomingRef = useRef(onIncoming);
  onIncomingRef.current = onIncoming;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pinnedMessages, setPinnedMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState("");
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("unavailable");
  const [isUploading, setIsUploading] = useState(false);
  const [typingUsers, setTypingUsers] = useState<
    Array<{ userId: string; displayName: string }>
  >([]);
  const socketRef = useRef<Socket | null>(null);
  const uploadInProgressRef = useRef(false);
  const typingTimersRef = useRef(
    new Map<string, ReturnType<typeof setTimeout>>(),
  );
  const isTypingRef = useRef(false);
  const lastTypingSentAtRef = useRef(0);
  // Token mới nhất trong ref: refresh token (~14 phút) không làm đóng / mở lại socket chat
  const tokenRef = useRef(token);
  const hasToken = Boolean(token);
  useEffect(() => {
    tokenRef.current = token;
    // Socket bị server từ chối (token cũ hết hạn) thì không tự thử lại → có token mới thì nối lại
    if (token && socketRef.current && !socketRef.current.active) socketRef.current.connect();
  }, [token]);

  useEffect(() => {
    if (!hasToken || !roomId || !/^[a-f\d]{24}$/i.test(roomId)) {
      setMessages([]);
      setError("");
      setIsLoadingHistory(false);
      setConnectionState("unavailable");
      setTypingUsers([]);
      setPinnedMessages([]);
      return;
    }

    let cancelled = false;
    setMessages([]);
    setPinnedMessages([]);
    setError("");
    setIsLoadingHistory(readOnly);

    if (readOnly) {
      chatService
        // Token lấy từ ref (deps dùng hasToken, không theo từng lần refresh token)
        .getRoomMessages(tokenRef.current ?? "", roomId, currentUserId ?? "", meetingId)
        .then((history) => {
          if (!cancelled) setMessages(history);
        })
        .catch((historyError: unknown) => {
          if (!cancelled) setError(getErrorMessage(historyError));
        })
        .finally(() => {
          if (!cancelled) setIsLoadingHistory(false);
        });

      return () => {
        cancelled = true;
      };
    }

    setConnectionState("connecting");

    const socket = chatService.connect(() => tokenRef.current);
    socketRef.current = socket;

    const loadHistory = () => {
      const authToken = tokenRef.current;
      if (!authToken) return;
      chatService
        .getRoomMessages(authToken, roomId, currentUserId ?? "", meetingId)
        .then((history) => {
          if (!cancelled) {
            setMessages((current) => mergeMessages(current, history));
          }
        })
        .catch((historyError: unknown) => {
          if (!cancelled) setError(getErrorMessage(historyError));
        });
    };

    socket.on("connect", () => {
      socket.emit("room:subscribe", { roomId });
      setConnectionState("connected");
      setError(""); // nối lại thành công → bỏ lỗi kết nối cũ (vd "websocket error" lúc backend rút)
      loadHistory();
    });
    socket.on("disconnect", () => {
      setConnectionState("disconnected");
      isTypingRef.current = false;
    });
    socket.on("connect_error", (connectError: unknown) => {
      setConnectionState("disconnected");
      setError(getErrorMessage(connectError));
    });
    socket.on("error", (socketError: unknown) => {
      setError(getErrorMessage(socketError));
    });
    socket.on("chat:new", (event: unknown) => {
      if (!event || typeof event !== "object") return;
      const envelope = event as Partial<ChatEnvelope>;
      const message = envelope.data?.message;
      if (
        envelope.roomId !== roomId ||
        !isBackendChatMessage(message) ||
        message.roomId !== roomId ||
        (meetingId !== undefined && message.meetingId !== meetingId)
      ) {
        return;
      }

      setMessages((current) =>
        mergeMessages(current, [
          toChatMessage(message, currentUserId ?? ""),
        ])
      );
      if (message.senderId !== currentUserId) onIncomingRef.current?.();
    });

    // Server gửi toàn bộ danh sách ghim: lúc room:subscribe (kể cả reconnect) và sau mỗi lần HOST ghim / bỏ ghim
    if (pinsEnabled) {
      socket.on("chat:pins_changed", (event: unknown) => {
        if (!event || typeof event !== "object") return;
        const envelope = event as Partial<ChatPinsEnvelope>;
        const items = envelope.data?.items;
        if (envelope.roomId !== roomId || !Array.isArray(items)) return;
        setPinnedMessages(
          items
            .filter(isBackendChatMessage)
            .filter((message) => message.roomId === roomId)
            .map((message) => toChatMessage(message, currentUserId ?? "")),
        );
      });
    }

    const clearTypingUsers = () => {
      for (const timer of typingTimersRef.current.values()) clearTimeout(timer);
      typingTimersRef.current.clear();
      setTypingUsers([]);
    };

    socket.on("disconnect", clearTypingUsers);
    if (typingEnabled) {
      socket.on("chat:typing", (event: unknown) => {
        if (!event || typeof event !== "object") return;
        const envelope = event as Partial<ChatTypingEnvelope>;
        const data = envelope.data;
        if (
          envelope.roomId !== roomId ||
          typeof envelope.actorId !== "string" ||
          envelope.actorId === currentUserId ||
          !data ||
          typeof data.displayName !== "string" ||
          typeof data.isTyping !== "boolean"
        ) {
          return;
        }

        const userId = envelope.actorId;
        const previousTimer = typingTimersRef.current.get(userId);
        if (previousTimer) clearTimeout(previousTimer);

        if (data.isTyping) {
          setTypingUsers((current) => [
            ...current.filter((user) => user.userId !== userId),
            { userId, displayName: data.displayName },
          ]);
          typingTimersRef.current.set(
            userId,
            setTimeout(() => {
              typingTimersRef.current.delete(userId);
              setTypingUsers((current) =>
                current.filter((user) => user.userId !== userId),
              );
            }, 5000),
          );
        } else {
          typingTimersRef.current.delete(userId);
          setTypingUsers((current) =>
            current.filter((user) => user.userId !== userId),
          );
        }
      });
    }

    loadHistory();

    return () => {
      cancelled = true;
      if (typingTimersRef.current.size) clearTypingUsers();
      if (socket.connected && isTypingRef.current && roomId && typingEnabled) {
        socket.emit("chat:typing", { roomId, isTyping: false });
      }
      isTypingRef.current = false;
      if (socket.connected) socket.emit("room:unsubscribe", { roomId });
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [hasToken, roomId, currentUserId, meetingId, typingEnabled, pinsEnabled, readOnly]);

  // Ghim / bỏ ghim — backend kiểm HOST + tối đa 3 tin; lỗi về qua event "error"
  const setPinned = useCallback(
    (messageId: string, pinned: boolean) => {
      const socket = socketRef.current;
      if (!socket?.connected || !roomId) {
        setError("Chat chưa kết nối. Vui lòng thử lại.");
        return;
      }
      socket.emit("chat:pin", { roomId, messageId, pinned });
    },
    [roomId],
  );

  const setTyping = useCallback(
    (isTyping: boolean) => {
      const socket = socketRef.current;
      if (!typingEnabled || !socket?.connected || !roomId) return;

      const now = Date.now();
      if (isTyping) {
        if (isTypingRef.current && now - lastTypingSentAtRef.current < 2000) {
          return;
        }
        isTypingRef.current = true;
        lastTypingSentAtRef.current = now;
      } else {
        if (!isTypingRef.current) return;
        isTypingRef.current = false;
      }
      socket.emit("chat:typing", { roomId, isTyping });
    },
    [roomId, typingEnabled],
  );

  const sendMessage = useCallback(
    (content: string) => {
      const socket = socketRef.current;
      if (!socket?.connected || !roomId) {
        setError("Chat chưa kết nối. Vui lòng thử lại.");
        return false;
      }

      setError("");
      chatService.sendMessage(socket, {
        roomId,
        content,
        ...(meetingId ? { meetingId } : {}),
      });
      return true;
    },
    [roomId, meetingId]
  );

  const sendFile = useCallback(
    async (file: File, content = "") => {
      if (!token || !roomId || !socketRef.current?.connected) {
        setError("Chat chưa kết nối. Vui lòng thử lại.");
        return false;
      }
      if (uploadInProgressRef.current) return false;

      uploadInProgressRef.current = true;
      setIsUploading(true);
      setError("");
      try {
        const uploadedFile = await chatService.uploadFile(
          token,
          roomId,
          file,
          meetingId
        );
        const socket = socketRef.current;
        if (!socket?.connected) {
          throw new Error("File đã tải lên nhưng chat bị ngắt kết nối. Hãy gửi lại.");
        }

        chatService.sendMessage(socket, {
          roomId,
          content: content.trim(),
          fileId: uploadedFile.id,
          ...(meetingId ? { meetingId } : {}),
        });
        return true;
      } catch (uploadError: unknown) {
        setError(getErrorMessage(uploadError));
        return false;
      } finally {
        uploadInProgressRef.current = false;
        setIsUploading(false);
      }
    },
    [token, roomId, meetingId]
  );

  const loadMessagesAround = useCallback(
    async (messageId: string) => {
      if (!token || !roomId) {
        throw new Error("Chat chưa sẵn sàng để mở tin nhắn.");
      }

      const context = await chatService.getRoomMessages(
        token,
        roomId,
        currentUserId ?? "",
        meetingId,
        messageId,
      );
      setMessages(context);
      setError("");
    },
    [token, roomId, currentUserId, meetingId]
  );

  return {
    messages,
    error,
    isLoadingHistory,
    connectionState,
    isUploading,
    typingUsers,
    pinnedMessages,
    setTyping,
    setPinned,
    sendMessage,
    sendFile,
    loadMessagesAround,
  };
}
