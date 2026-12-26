"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  MessageCircle,
  Paperclip,
  Pin,
  PinOff,
  Search,
  Send,
  Video,
  X,
} from "lucide-react";
import { useRoomChat } from "../hooks/useRoomChat";
import {
  chatService,
  CHAT_FILE_ACCEPT,
  validateChatFile,
} from "../services/chat.service";
import type { ChatSearchResult } from "../types";
import { ChatFileAttachment } from "./ChatFileAttachment";
import { ChatMessageText } from "./ChatMessageText";
import { ChatPendingAttachment } from "./ChatPendingAttachment";

interface RoomChatProps {
  roomId: string;
  token: string | null;
  currentUserId?: string;
  // Chỉ để ẩn/hiện nút ghim — backend mới là nơi kiểm quyền HOST
  isHost?: boolean;
}

type RoomChatFilter = "all" | "room" | "meeting";

// Khớp giới hạn ở backend (ChatService.MAX_PINNED_MESSAGES)
const MAX_PINNED_MESSAGES = 3;

export function RoomChat({ roomId, token, currentUserId, isHost = false }: RoomChatProps) {
  const [inputText, setInputText] = useState("");
  const [messageFilter, setMessageFilter] = useState<RoomChatFilter>("all");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [showError, setShowError] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ChatSearchResult[]>([]);
  const [searchCursor, setSearchCursor] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageListRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingJumpIdRef = useRef<string | null>(null);
  const searchRequestIdRef = useRef(0);
  const {
    messages,
    error,
    connectionState,
    isUploading,
    typingUsers,
    pinnedMessages,
    setTyping,
    setPinned,
    sendMessage,
    sendFile,
    loadMessagesAround,
  } = useRoomChat({
    roomId,
    token,
    currentUserId,
    typingEnabled: true,
    pinsEnabled: true,
  });
  const pinnedIds = new Set(pinnedMessages.map((message) => message.id));
  const pinsFull = pinnedMessages.length >= MAX_PINNED_MESSAGES;
  const visibleMessages = messages.filter((message) => {
    if (messageFilter === "all") return true;
    return messageFilter === "meeting"
      ? message.meetingId !== null
      : message.meetingId === null;
  });
  const galleryImages = visibleMessages.flatMap((message) =>
    message.file?.mimeType.startsWith("image/") ? [message.file] : [],
  );

  useEffect(
    () => () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    },
    [],
  );

  useEffect(() => {
    const messageList = messageListRef.current;
    if (!messageList) return;

    if (pendingJumpIdRef.current) {
      const target = messageList.querySelector<HTMLElement>(
        `[data-message-id="${pendingJumpIdRef.current}"]`,
      );
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        pendingJumpIdRef.current = null;
        return;
      }
    }

    messageList.scrollTop = messageList.scrollHeight;
  }, [messages]);

  useEffect(() => {
    const requestId = ++searchRequestIdRef.current;
    const query = searchQuery.trim();
    if (!searchOpen || !token || !query) {
      setSearchResults([]);
      setSearchCursor(null);
      setSearchError("");
      setIsSearching(false);
      return;
    }

    setSearchResults([]);
    setSearchCursor(null);
    setSearchError("");
    setIsSearching(true);
    const timer = setTimeout(() => {
      chatService
        .searchRoomMessages(token, roomId, query, undefined, messageFilter)
        .then((page) => {
          if (requestId !== searchRequestIdRef.current) return;
          setSearchResults(page.items);
          setSearchCursor(page.nextCursor);
        })
        .catch((searchFailure: unknown) => {
          if (requestId !== searchRequestIdRef.current) return;
          setSearchError(
            searchFailure instanceof Error
              ? searchFailure.message
              : "Không thể tìm tin nhắn.",
          );
        })
        .finally(() => {
          if (requestId === searchRequestIdRef.current) {
            setIsSearching(false);
          }
        });
    }, 300);

    return () => {
      clearTimeout(timer);
      if (requestId === searchRequestIdRef.current) {
        searchRequestIdRef.current += 1;
      }
    };
  }, [searchOpen, searchQuery, token, roomId, messageFilter]);

  useEffect(() => {
    if (!error && !fileError) {
      setShowError(false);
      return;
    }

    setShowError(true);

    const timer = setTimeout(() => {
      setShowError(false);
      setFileError("");
    }, 3000);

    return () => clearTimeout(timer);
  }, [error, fileError]);

  const handleSendMessage = async (event: FormEvent) => {
    event.preventDefault();
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    setTyping(false);
    const text = inputText.trim();
    if (selectedFile) {
      if (await sendFile(selectedFile, text)) {
        setSelectedFile(null);
        setInputText("");
        setFileError("");
      }
      return;
    }
    if (text && sendMessage(text)) setInputText("");
  };

  const handleInputChange = (value: string) => {
    setInputText(value);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);

    if (!value.trim()) {
      setTyping(false);
      typingTimeoutRef.current = null;
      return;
    }

    setTyping(true);
    typingTimeoutRef.current = setTimeout(() => {
      setTyping(false);
      typingTimeoutRef.current = null;
    }, 2000);
  };

  const handleLoadMoreSearchResults = async () => {
    const query = searchQuery.trim();
    if (!token || !query || !searchCursor || isSearching) return;

    const requestId = ++searchRequestIdRef.current;
    setIsSearching(true);
    setSearchError("");
    try {
      const page = await chatService.searchRoomMessages(
        token,
        roomId,
        query,
        searchCursor,
        messageFilter,
      );
      if (requestId !== searchRequestIdRef.current) return;
      setSearchResults((current) => [...current, ...page.items]);
      setSearchCursor(page.nextCursor);
    } catch (searchFailure: unknown) {
      if (requestId === searchRequestIdRef.current) {
        setSearchError(
          searchFailure instanceof Error
            ? searchFailure.message
            : "Không thể tìm tin nhắn.",
        );
      }
    } finally {
      if (requestId === searchRequestIdRef.current) {
        setIsSearching(false);
      }
    }
  };

  const handleOpenSearchResult = async (result: ChatSearchResult) => {
    pendingJumpIdRef.current = result.id;
    setHighlightedMessageId(result.id);
    try {
      await loadMessagesAround(result.id);
      setSearchOpen(false);
      setSearchQuery("");
    } catch (searchFailure: unknown) {
      pendingJumpIdRef.current = null;
      setSearchError(
        searchFailure instanceof Error
          ? searchFailure.message
          : "Không thể mở tin nhắn.",
      );
    }
  };

  // Bấm tin ghim → tải đoạn chat quanh tin đó rồi cuộn tới (dùng lại cơ chế "around" của tìm kiếm)
  const handleOpenPinned = async (messageId: string) => {
    pendingJumpIdRef.current = messageId;
    setHighlightedMessageId(messageId);
    try {
      await loadMessagesAround(messageId);
    } catch {
      pendingJumpIdRef.current = null;
    }
  };

  return (
    <section className="panel-card room-chat-card">
      <div className="room-chat-header">
        <div>
          <h2>Trò chuyện trong phòng</h2>
          <p>
            {connectionState === "connected"
              ? "Đã kết nối · Tin nhắn được lưu lại sau cuộc họp"
              : connectionState === "connecting"
                ? "Đang kết nối..."
                : "Chưa kết nối chat"}
          </p>
        </div>
        <button
          className="icon-button"
          aria-label={searchOpen ? "Đóng tìm kiếm" : "Tìm tin nhắn"}
          type="button"
          onClick={() => {
            setSearchOpen((open) => !open);
            setSearchQuery("");
            setSearchError("");
          }}
        >
          {searchOpen ? <X size={17} /> : <Search size={17} />}
        </button>
      </div>
      {searchOpen && (
        <div className="room-chat-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            autoFocus
            aria-label="Tìm trong tin nhắn của phòng"
            placeholder="Tìm tin nhắn trong phòng..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
          {searchQuery.trim() && (
            <div className="room-chat-search-results">
              {isSearching && (
                <p className="room-chat-search-status">Đang tìm tin nhắn...</p>
              )}
              {searchError && (
                <p className="room-chat-search-status error">{searchError}</p>
              )}
              {!isSearching &&
                !searchError &&
                searchResults.length === 0 &&
                searchQuery.trim().length > 0 && (
                  <p className="room-chat-search-status">
                    Không tìm thấy tin nhắn phù hợp.
                  </p>
                )}
              {searchResults.map((result) => (
                <button
                  className="room-chat-search-result"
                  key={result.id}
                  type="button"
                  onClick={() => void handleOpenSearchResult(result)}
                >
                  <span>
                    <strong>{result.senderName}</strong>
                    <time>
                      {new Date(result.createdAt).toLocaleString("vi-VN", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </span>
                  <small>{result.content}</small>
                </button>
              ))}
              {searchCursor && !isSearching && (
                <button
                  className="room-chat-search-more"
                  type="button"
                  onClick={() => void handleLoadMoreSearchResults()}
                >
                  Tải thêm kết quả
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <div className="room-chat-filters" role="group" aria-label="Lọc tin nhắn">
        {(
          [
            ["all", "Tất cả"],
            ["room", "Chat phòng"],
            ["meeting", "Cuộc họp"],
          ] as const
        ).map(([filter, label]) => (
          <button
            key={filter}
            className={`room-chat-filter${messageFilter === filter ? " active" : ""}`}
            type="button"
            aria-pressed={messageFilter === filter}
            onClick={() => setMessageFilter(filter)}
          >
            {label}
          </button>
        ))}
      </div>
      {pinnedMessages.length > 0 && (
        <div className="room-chat-pins" aria-label="Tin đã ghim">
          {pinnedMessages.map((message) => (
            <div className="room-chat-pin" key={message.id}>
              <Pin size={13} aria-hidden="true" />
              <button type="button" onClick={() => void handleOpenPinned(message.id)}>
                <strong>{message.name}:</strong>{" "}
                {message.text || message.file?.originalName || "Tin nhắn"}
              </button>
              {isHost && (
                <button
                  type="button"
                  className="room-chat-pin-remove"
                  aria-label="Bỏ ghim"
                  title="Bỏ ghim"
                  onClick={() => setPinned(message.id, false)}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="room-chat-list" ref={messageListRef}>
        {visibleMessages.length === 0 ? (
         <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-16 text-center">
          <MessageCircle size={22} className="text-slate-300" />
          <p className="text-sm text-slate-400">
            {messages.length === 0
              ? "Chưa có tin nhắn trong phòng."
              : "Không có tin nhắn phù hợp với bộ lọc."}
          </p>
        </div>
        ) : (
          visibleMessages.map((message, index) => {
            const previousMessage = visibleMessages[index - 1];
            const messageCreatedAt = new Date(message.createdAt);
            const timeSincePrevious = previousMessage
              ? messageCreatedAt.getTime() -
                new Date(previousMessage.createdAt).getTime()
              : Infinity;
            const startsNewDay =
              !previousMessage ||
              messageCreatedAt.toDateString() !==
                new Date(previousMessage.createdAt).toDateString();
            const dateLabel = messageCreatedAt.toLocaleDateString("vi-VN", {
              day: "numeric",
              month: "long",
              year: "numeric",
            });
            const isFollowUp =
              previousMessage?.senderId === message.senderId &&
              timeSincePrevious >= 0 &&
              timeSincePrevious <= 2 * 60 * 1000;
            const startsMeetingGroup =
              Boolean(message.meeting) &&
              previousMessage?.meetingId !== message.meetingId;

            return (
              <Fragment key={message.id}>
                {(startsNewDay || (startsMeetingGroup && message.meeting)) && (
                  <div className={`chat-day${startsMeetingGroup ? " has-meeting" : ""}`}>
                    {startsNewDay && !startsMeetingGroup && (
                      <span className="chat-day-label">
                        {dateLabel}
                      </span>
                    )}
                    {startsMeetingGroup && message.meeting && (
                      <span className="meeting-message-badge">
                        <Video size={15} />
                        <span className="meeting-message-date">{dateLabel}</span>
                        <span className="meeting-message-separator" aria-hidden="true">·</span>
                        <span className="meeting-message-title">
                          {message.meeting}
                        </span>
                      </span>
                    )}
                  </div>
                )}
                <article
                  data-message-id={message.id}
                  className={`room-message${message.isOwn ? " own" : ""}${isFollowUp ? " follow-up" : ""}${message.id === highlightedMessageId ? " search-hit" : ""}`}
                >
                  {!message.isOwn && !isFollowUp && (
                    <span className={`room-message-avatar ${message.color}`}>
                      {message.initials}
                    </span>
                  )}
                  <div>
                    {!message.isOwn && !isFollowUp && (
                      <p>
                        <strong>{message.name}</strong>
                      </p>
                    )}
                    {/* Bong bóng + nút ghim chung một hàng → nút nằm sát cạnh tin nhắn */}
                    <div className="room-message-row">
                      <div
                        className={`room-message-bubble${message.file && !message.text ? " file-only" : ""}`}
                      >
                        {message.text && (
                          <ChatMessageText text={message.text} />
                        )}
                        {message.file && (
                          <ChatFileAttachment
                            token={token}
                            roomId={roomId}
                            file={message.file}
                            galleryImages={galleryImages}
                          />
                        )}
                        <time className="chat-message-time">{message.time}</time>
                      </div>
                      {/* Nút ghim chỉ hiện với HOST, khi di chuột vào hàng tin nhắn */}
                      {isHost && (
                        <button
                          type="button"
                          className="room-message-pin"
                          disabled={!pinnedIds.has(message.id) && pinsFull}
                          aria-label={pinnedIds.has(message.id) ? "Bỏ ghim tin nhắn" : "Ghim tin nhắn"}
                          title={
                            pinnedIds.has(message.id)
                              ? "Bỏ ghim"
                              : pinsFull
                                ? `Tối đa ${MAX_PINNED_MESSAGES} tin nhắn được ghim`
                                : "Ghim tin nhắn"
                          }
                          onClick={() => setPinned(message.id, !pinnedIds.has(message.id))}
                        >
                          {pinnedIds.has(message.id) ? <PinOff size={14} /> : <Pin size={14} />}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              </Fragment>
            );
          })
        )}
      </div>
      {typingUsers.length > 0 && (
        <p className="mx-6 -mt-2 mb-2 text-[9px] text-slate-400" aria-live="polite">
          {typingUsers.map((user) => user.displayName).join(", ")} đang nhập...
        </p>
      )}
      {showError && (error || fileError) && (
        <div
          role="alert"
          className="mx-4 mb-2 flex items-center gap-2 rounded-lg border border-red-100 bg-red-50 px-3 py-2"
        >
          <AlertCircle size={16} className="shrink-0 text-red-500" />
          <p className="min-w-0 flex-1 text-xs font-medium text-red-700">
            {fileError || error}
          </p>
        </div>
      )}
      <form className="room-chat-input" onSubmit={handleSendMessage}>
        <input
          ref={fileInputRef}
          type="file"
          accept={CHAT_FILE_ACCEPT}
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            try {
              validateChatFile(file);
              setSelectedFile(file);
              setFileError("");
            } catch (validationError) {
              setFileError(
                validationError instanceof Error
                  ? validationError.message
                  : "File không hợp lệ."
              );
            }
          }}
        />
        <button
          className="chat-attach-button"
          type="button"
          aria-label="Đính kèm file hoặc hình ảnh"
          title="Đính kèm file hoặc hình ảnh (tối đa 20 MiB)"
          onClick={() => fileInputRef.current?.click()}
          disabled={connectionState !== "connected" || isUploading}
        >
          <Paperclip size={17} />
        </button>
        <div
          className={`room-chat-compose${selectedFile ? " has-pending-file" : ""}`}
        >
          {selectedFile && (
            <ChatPendingAttachment
              file={selectedFile}
              disabled={isUploading}
              onRemove={() => setSelectedFile(null)}
            />
          )}
          <textarea
            rows={1}
            placeholder="Nhập tin nhắn cho phòng..."
            aria-label="Tin nhắn"
            value={inputText}
            onChange={(event) => handleInputChange(event.target.value)}
            // Ô nhiều dòng để dán văn bản / markdown không mất xuống dòng
            // Enter gửi, Shift+Enter xuống dòng (isComposing: đang gõ dấu bằng bộ gõ thì bỏ qua)
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (!isUploading) event.currentTarget.form?.requestSubmit();
            }}
            onBlur={() => {
              if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
              typingTimeoutRef.current = null;
              setTyping(false);
            }}
            disabled={connectionState !== "connected"}
            maxLength={2000}
          />
        </div>
        {isUploading && <span className="chat-upload-status">Đang tải file...</span>}
        <button
          className="button primary"
          aria-label="Gửi tin nhắn"
          type="submit"
          disabled={
            connectionState !== "connected" ||
            isUploading ||
            (!inputText.trim() && !selectedFile)
          }
        >
          <Send size={17} />
        </button>
      </form>
    </section>
  );
}

export default RoomChat;
