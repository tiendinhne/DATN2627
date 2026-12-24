"use client";

import { useState } from "react";
import {
  Bot,
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  PhoneOff,
  Shapes,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import { useLocalParticipant } from "@livekit/components-react";
import { MEETING_REACTIONS } from "@shared/reactions";
import type { MeetingLive } from "@/features/whiteboard";

interface MeetingControlsProps {
  muted: boolean;
  camera: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onOpenChat: () => void;
  onOpenPeople: () => void;
  onHangup: () => void;
}

export function MeetingControls({
  muted,
  camera,
  onToggleMic,
  onToggleCamera,
  onOpenChat,
  onOpenPeople,
  onHangup,
}: MeetingControlsProps) {
  return (
    <footer className="meeting-controls">
      <div className="control-group">
        <button
          className={muted ? "danger" : ""}
          onClick={onToggleMic}
          type="button"
        >
          {muted ? <MicOff size={20} /> : <Mic size={20} />}
          <span>Mic</span>
        </button>
        <button
          className={!camera ? "danger" : ""}
          onClick={onToggleCamera}
          type="button"
        >
          {camera ? <Video size={20} /> : <VideoOff size={20} />}
          <span>Camera</span>
        </button>
        <button type="button">
          <MonitorUp size={20} />
          <span>Chia sẻ</span>
        </button>
      </div>
      <div className="control-group">
        <button onClick={onOpenChat} type="button">
          <MessageSquare size={20} />
          <span>Trò chuyện</span>
        </button>
        <button onClick={onOpenPeople} type="button">
          <Users size={20} />
          <span>Thành viên</span>
        </button>
        <button type="button">
          <Shapes size={20} />
          <span>Công cụ</span>
        </button>
      </div>
      <button className="hangup" onClick={onHangup} type="button">
        <PhoneOff size={20} />
        <span>Rời cuộc họp</span>
      </button>
    </footer>
  );
}

export function LiveMeetingControls({
  live,
  viewMode,
  onChangeViewMode,
  hasUnreadChat,
  onOpenChat,
  onOpenPeople,
  onOpenAi,
  onHangup,
}: {
  // Giơ tay + cảm xúc; null khi bảng vẽ chưa nối socket → nút bị khoá
  live: MeetingLive | null;
  viewMode: "auto" | "grid";
  onChangeViewMode: (viewMode: "auto" | "grid") => void;
  // Có tin nhắn mới chưa xem → chấm đỏ ở nút Trò chuyện (màn hẹp: ở nút Thêm + mục trong menu)
  hasUnreadChat: boolean;
  onOpenChat: () => void;
  onOpenPeople: () => void;
  onOpenAi: () => void;
  onHangup: () => void;
}) {
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } =
    useLocalParticipant();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [panelMenuOpen, setPanelMenuOpen] = useState(false);
  // Identity LiveKit = userId → biết mình đang giơ tay hay không (server là nguồn sự thật)
  const handRaised = Boolean(live?.raisedHands.includes(localParticipant.identity));

  const toggleMic = async () => {
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } catch (err) {
      console.warn("Lỗi bật/tắt micro:", err);
    }
  };

  const toggleCamera = async () => {
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled);
    } catch (err) {
      console.warn("Lỗi bật/tắt camera:", err);
    }
  };

  const toggleScreen = async () => {
    try {
      await localParticipant.setScreenShareEnabled(!isScreenShareEnabled);
    } catch (err) {
      console.warn("Lỗi chia sẻ màn hình:", err);
    }
  };

  const closePanelMenu = () => {
    setPanelMenuOpen(false);
    setPickerOpen(false);
    setToolsOpen(false);
  };

  return (
    <footer className="meeting-controls">
      <div className="control-group">
        <button
          className={!isMicrophoneEnabled ? "danger" : ""}
          onClick={toggleMic}
          type="button"
          title={isMicrophoneEnabled ? "Tắt micro" : "Bật micro"}
        >
          {isMicrophoneEnabled ? <Mic size={20} /> : <MicOff size={20} />}
          <span>Mic</span>
        </button>
        <button
          className={!isCameraEnabled ? "danger" : ""}
          onClick={toggleCamera}
          type="button"
          title={isCameraEnabled ? "Tắt camera" : "Bật camera"}
        >
          {isCameraEnabled ? <Video size={20} /> : <VideoOff size={20} />}
          <span>Camera</span>
        </button>
        <button
          className={`meeting-share-button ${isScreenShareEnabled ? "active" : ""}`}
          onClick={toggleScreen}
          type="button"
          title={isScreenShareEnabled ? "Dừng chia sẻ màn hình" : "Chia sẻ màn hình"}
        >
          <MonitorUp size={20} />
          <span>Chia sẻ</span>
        </button>
        <button
          className={`meeting-hand-button ${handRaised ? "active" : ""}`}
          disabled={!live}
          onClick={() => live?.setHand(!handRaised)}
          type="button"
          title={handRaised ? "Hạ tay" : "Giơ tay"}
          aria-pressed={handRaised}
        >
          <Hand size={20} />
          <span>{handRaised ? "Hạ tay" : "Giơ tay"}</span>
        </button>
        <div className="reaction-picker-wrap meeting-reaction-picker">
          <button
            className={pickerOpen ? "active" : ""}
            disabled={!live}
            onClick={() => setPickerOpen((open) => !open)}
            type="button"
            title="Thả cảm xúc"
            aria-expanded={pickerOpen}
          >
            <span className="reaction-icon">😊</span>
            <span>Cảm xúc</span>
          </button>
          {pickerOpen && live && (
            <div className="reaction-picker">
              {MEETING_REACTIONS.map((emoji) => (
                <button key={emoji} onClick={() => live.sendReaction(emoji)} type="button" aria-label={`Thả ${emoji}`}>
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="meeting-panel-more">
          <button
            className="meeting-panel-more-button"
            aria-controls="meeting-panel-menu"
            aria-expanded={panelMenuOpen}
            aria-haspopup="true"
            onClick={() => {
              if (panelMenuOpen) {
                closePanelMenu();
              } else {
                setPanelMenuOpen(true);
              }
            }}
            type="button"
            title="Tùy chọn cuộc họp"
          >
            <span className="unread-icon">
              <MoreHorizontal size={20} />
              {hasUnreadChat && <span className="unread-icon-dot" aria-label="Có tin nhắn mới" />}
            </span>
            <span>Thêm</span>
          </button>
          {panelMenuOpen && (
            <div
              id="meeting-panel-menu"
              className="meeting-panel-menu"
              role="group"
              aria-label="Mở bảng tiện ích"
            >
              <button
                onClick={() => {
                  onOpenChat();
                  closePanelMenu();
                }}
                type="button"
              >
                <span className="unread-icon">
                  <MessageSquare size={16} />
                  {hasUnreadChat && <span className="unread-icon-dot" aria-label="Có tin nhắn mới" />}
                </span> 
                Trò chuyện
              </button>
              <button
                onClick={() => {
                  onOpenPeople();
                  closePanelMenu();
                }}
                type="button"
              >
                <Users size={16} /> Thành viên
              </button>
              <button
                onClick={() => {
                  onOpenAi();
                  closePanelMenu();
                }}
                type="button"
              >
                <Bot size={16} /> AI hỗ trợ
              </button>
              <button
                className={isScreenShareEnabled ? "active" : ""}
                aria-pressed={isScreenShareEnabled}
                onClick={() => {
                  void toggleScreen();
                  closePanelMenu();
                }}
                type="button"
              >
                <MonitorUp size={16} />
                {isScreenShareEnabled ? "Dừng chia sẻ màn hình" : "Chia sẻ màn hình"}
              </button>
              <button
                className={handRaised ? "active" : ""}
                disabled={!live}
                onClick={() => {
                  live?.setHand(!handRaised);
                  closePanelMenu();
                }}
                type="button"
                title={handRaised ? "Hạ tay" : "Giơ tay"}
                aria-pressed={handRaised}
              >
                <Hand size={16} />
                {handRaised ? "Hạ tay" : "Giơ tay"}
              </button>
              <div className="reaction-picker-wrap meeting-menu-reactions">
                <button
                  className={pickerOpen ? "active" : ""}
                  disabled={!live}
                  onClick={() => setPickerOpen((open) => !open)}
                  type="button"
                  title="Thả cảm xúc"
                  aria-expanded={pickerOpen}
                >
                  <span className="reaction-icon">😊</span>
                  Cảm xúc
                </button>
                {pickerOpen && live && (
                  <div className="reaction-picker">
                    {MEETING_REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        onClick={() => {
                          live.sendReaction(emoji);
                          closePanelMenu();
                        }}
                        type="button"
                        aria-label={`Thả ${emoji}`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                className={toolsOpen ? "active" : ""}
                aria-expanded={toolsOpen}
                onClick={() => {
                  setToolsOpen((open) => !open);
                  setPickerOpen(false);
                }}
                type="button"
              >
                <Shapes size={16} />
                Công cụ
              </button>
              {toolsOpen && (
                <div
                  className="meeting-panel-tools-menu"
                  role="group"
                  aria-label="Điều chỉnh màn hình"
                >
                  <strong>Điều chỉnh màn hình</strong>
                  <button
                    className={viewMode === "grid" ? "active" : ""}
                    aria-pressed={viewMode === "grid"}
                    onClick={() => {
                      onChangeViewMode("grid");
                      closePanelMenu();
                    }}
                    type="button"
                  >
                    Lưới
                  </button>
                  <button
                    className={viewMode === "auto" ? "active" : ""}
                    aria-pressed={viewMode === "auto"}
                    onClick={() => {
                      onChangeViewMode("auto");
                      closePanelMenu();
                    }}
                    type="button"
                  >
                    Tự động
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="control-group">
        <button onClick={onOpenChat} type="button">
          <span className="unread-icon">
            <MessageSquare size={20} />
            {hasUnreadChat && <span className="unread-icon-dot" aria-label="Có tin nhắn mới" />}
          </span>
          <span>Trò chuyện</span>
        </button>
        <button onClick={onOpenPeople} type="button">
          <Users size={20} />
          <span>Thành viên</span>
        </button>
        <div className="meeting-tools">
          <button
            className="meeting-tools-button"
            aria-controls="meeting-tools-menu"
            aria-expanded={toolsOpen}
            aria-haspopup="true"
            onClick={() => setToolsOpen((open) => !open)}
            type="button"
          >
            <Shapes size={20} />
            <span>Công cụ</span>
          </button>
          {toolsOpen && (
            <div
              id="meeting-tools-menu"
              className="meeting-tools-menu"
              role="group"
              aria-label="Điều chỉnh màn hình"
            >
              <strong>Điều chỉnh màn hình</strong>
              <button
                className={viewMode === "grid" ? "active" : ""}
                aria-pressed={viewMode === "grid"}
                onClick={() => {
                  onChangeViewMode("grid");
                  setToolsOpen(false);
                }}
                type="button"
              >
                Lưới
              </button>
              <button
                className={viewMode === "auto" ? "active" : ""}
                aria-pressed={viewMode === "auto"}
                onClick={() => {
                  onChangeViewMode("auto");
                  setToolsOpen(false);
                }}
                type="button"
              >
                Tự động
              </button>
            </div>
          )}
        </div>
      </div>
      <button className="hangup" onClick={onHangup} type="button">
        <PhoneOff size={20} />
        <span>Rời cuộc họp</span>
      </button>
    </footer>
  );
}

export default MeetingControls;
