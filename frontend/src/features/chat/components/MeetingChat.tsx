"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { MessageCircle, MessageSquare, Paperclip, Send, Smile } from "lucide-react";
import { useRoomChat } from "../hooks/useRoomChat";
import {
  CHAT_FILE_ACCEPT,
  validateChatFile,
} from "../services/chat.service";
import { ChatFileAttachment } from "./ChatFileAttachment";
import { ChatMessageText } from "./ChatMessageText";
import { ChatPendingAttachment } from "./ChatPendingAttachment";

interface MeetingChatProps {
  roomId?: string;
  meetingId?: string;
  token: string | null;
  currentUserId?: string;
  readOnly?: boolean;
  // Có tin mới của người khác → MeetingWorkspace bật chấm đỏ
  onIncoming?: () => void;
}

export function MeetingChat({
  roomId,
  meetingId,
  token,
  currentUserId,
  readOnly = false,
  onIncoming,
}: MeetingChatProps) {
  const [input, setInput] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageListRef = useRef<HTMLDivElement>(null);
  const {
    messages,
    error,
    isLoadingHistory,
    connectionState,
    isUploading,
    sendMessage,
    sendFile,
  } = useRoomChat({
    roomId,
    meetingId,
    token,
    currentUserId,
    readOnly,
    onIncoming,
  });
  const galleryImages = messages.flatMap((message) =>
    message.file?.mimeType.startsWith("image/") ? [message.file] : [],
  );

  useEffect(() => {
    const messageList = messageListRef.current;
    if (messageList) messageList.scrollTop = messageList.scrollHeight;
  }, [messages]);

  const handleSend = async (event: FormEvent) => {
    event.preventDefault();
    const text = input.trim();
    if (selectedFile) {
      if (await sendFile(selectedFile, text)) {
        setSelectedFile(null);
        setInput("");
        setFileError("");
      }
      return;
    }
    if (text && sendMessage(text)) setInput("");
  };

  return (
    <div className="chat-panel">
      <div className="chat-context">
        <MessageSquare size={16} />
        <p>
          {readOnly
            ? "Lịch sử tin nhắn trong cuộc họp."
            : (
                <>
                  Tin nhắn này cũng sẽ xuất hiện trong <strong>Room Chat</strong>.
                </>
              )}
        </p>
      </div>
      {!readOnly && (
        <p className="px-3 text-xs text-slate-400" role="status">
          {connectionState === "connected"
            ? ""
            : connectionState === "connecting"
              ? "Đang kết nối..."
              : "Chưa kết nối chat"}
        </p>
      )}
      {(error || fileError) && (
        <p className="px-3 text-xs text-red-400" role="alert">
          {fileError || error}
        </p>
      )}
      <div className="chat-messages" ref={messageListRef}>
        {messages.length === 0 ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 py-6 text-center">
          <MessageCircle size={22} className="text-slate-300" />
          <p className="text-sm text-slate-400">
            {isLoadingHistory
              ? "Đang tải tin nhắn..."
              : messages.length === 0
                ? "Chưa có tin nhắn trong cuộc họp."
                : "Không có tin nhắn phù hợp với bộ lọc."}
          </p>
        </div>
        ) : (
          messages.map((message, index) => {
            const previousMessage = messages[index - 1];
            const timeSincePrevious = previousMessage
              ? new Date(message.createdAt).getTime() -
                new Date(previousMessage.createdAt).getTime()
              : Infinity;
            const startsNewDay =
              !previousMessage ||
              new Date(message.createdAt).toDateString() !==
                new Date(previousMessage.createdAt).toDateString();
            const isFollowUp =
              previousMessage?.senderId === message.senderId &&
              timeSincePrevious >= 0 &&
              timeSincePrevious <= 2 * 60 * 1000;

            return (
              <Fragment key={message.id}>
                {startsNewDay && (
                  <div className="chat-day">
                    <span>
                      {new Date(message.createdAt).toLocaleDateString(
                        "vi-VN",
                        {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        }
                      )}
                    </span>
                  </div>
                )}
                <div
                  className={`message${message.isOwn ? " own" : ""}${isFollowUp ? " follow-up" : ""}`}
                >
                  {!message.isOwn && !isFollowUp && (
                    <span className={`message-avatar ${message.color}`}>
                      {message.initials}
                    </span>
                  )}
                  <div>
                    {!message.isOwn && !isFollowUp && (
                      <p>
                        <strong>{message.name}</strong>
                      </p>
                    )}
                    <div
                      className={`room-message-bubble${message.file && !message.text ? " file-only" : ""}`}
                    >
                      {message.text && (
                        <ChatMessageText text={message.text} />
                      )}
                      {message.file && roomId && (
                        <ChatFileAttachment
                          token={token}
                          roomId={roomId}
                          file={message.file}
                          galleryImages={galleryImages}
                        />
                      )}
                      <time className="chat-message-time">{message.time}</time>
                    </div>
                  </div>
                </div>
              </Fragment>
            );
          })
        )}
      </div>
      {!readOnly && (
        <form className="chat-input" onSubmit={handleSend}>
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
          <div>
            <button
              type="button"
              className="chat-attach-button"
              aria-label="Đính kèm file hoặc hình ảnh"
              title="Đính kèm file hoặc hình ảnh (tối đa 20 MiB)"
              onClick={() => fileInputRef.current?.click()}
              disabled={connectionState !== "connected" || isUploading}
            >
              <Paperclip size={17} />
            </button>
            <textarea
              rows={1}
              placeholder="Nhập tin nhắn..."
              value={input}
              onChange={(event) => setInput(event.target.value)}
              // Ô nhiều dòng để dán văn bản / markdown không mất xuống dòng
              // Enter gửi, Shift+Enter xuống dòng (isComposing: đang gõ dấu bằng bộ gõ thì bỏ qua)
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (!isUploading) event.currentTarget.form?.requestSubmit();
              }}
              disabled={connectionState !== "connected"}
              maxLength={2000}
            />
            {selectedFile && (
              <ChatPendingAttachment
                file={selectedFile}
                disabled={isUploading}
                onRemove={() => setSelectedFile(null)}
              />
            )}
          </div>
          {isUploading && <span className="chat-upload-status">Đang tải file...</span>}
          <button
            className="send"
            type="submit"
            aria-label="Gửi"
            disabled={
              connectionState !== "connected" ||
              isUploading ||
              (!input.trim() && !selectedFile)
            }
          >
            <Send size={17} />
          </button>
        </form>
      )}
    </div>
  );
}

export default MeetingChat;
