"use client";

import { useState } from "react";
import { Video } from "lucide-react";
import { PreJoin, usePersistentUserChoices, type LocalUserChoices } from "@livekit/components-react";
import "@livekit/components-styles";
import { Modal } from "@/components/common/Modal";
import { defaultMeetingTitle } from "@/features/meeting/services/meeting.service";

interface StartMeetingDialogProps {
  onClose: () => void;
  onStart: (title: string, choices: LocalUserChoices) => void;
}

// Host xem trước mic/camera NGAY TRONG hộp thoại, bấm "Bắt đầu ngay" mới tạo buổi học.
// Tránh buổi học đã mở (thành viên nhận thông báo, LiveKit đếm giờ tự đóng) khi host còn đang chỉnh thiết bị.
export function StartMeetingDialog({
  onClose,
  onStart,
}: StartMeetingDialogProps) {
  const [title, setTitle] = useState("");
  // Mặc định bật/tắt lấy từ trang Cài đặt — chỉ đọc, không ghi
  const { userChoices: settingsChoices } = usePersistentUserChoices({ preventSave: true });

  const handleStart = (choices: LocalUserChoices) => {
    onStart(title.trim() || defaultMeetingTitle(), choices);
  };

  return (
    <Modal
      title="Bắt đầu cuộc họp mới"
      subtitle="Tạo một phiên học mới bên trong Room."
      onClose={onClose}
    >
      {/* Không bọc <form>: PreJoin có form riêng, không lồng form trong form */}
      <div className="modal-form">
        <label>
          Tên cuộc họp
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Tên buổi học (bỏ trống: Buổi học + ngày giờ bắt đầu)"
            maxLength={100}
            autoFocus
          />
        </label>
        {/* <div className="meeting-relationship-note">
          <Video size={18} />
          <p>
            <strong>Một bảng vẽ mới sẽ được tạo</strong>
            <span>Chat của phiên học vẫn được lưu trong Room Chat.</span>
          </p>
        </div> */}
        {/* Ẩn ô username của PreJoin bằng CSS .meeting-prejoin (tên lấy từ tài khoản) */}
        <div className="meeting-prejoin start-prejoin" data-lk-theme="default">
          <PreJoin
            defaults={{
              username: "", // ô bị ẩn, onValidate luôn cho qua; tên thật lấy từ token backend
              audioEnabled: settingsChoices.audioEnabled,
              videoEnabled: settingsChoices.videoEnabled,
            }}
            persistUserChoices={false}
            onValidate={() => true}
            onSubmit={handleStart}
            joinLabel="Bắt đầu ngay"
            micLabel="Micro"
            camLabel="Camera"
          />
        </div>
        {/* <div className="dialog-actions">
          <button
            type="button"
            className="button secondary"
            onClick={onClose}
          >
            Hủy
          </button>
        </div> */}
      </div>
    </Modal>
  );
}

export default StartMeetingDialog;
