# Trạng thái đang nhập trong Room Chat

## Spec

### Truy vết

- Đề cương §6.3 nêu WebSocket đồng bộ tin nhắn và trạng thái thành viên; không mô tả riêng typing.
- PROJECT_CONTEXT §6 xác định typing là dữ liệu ephemeral, không lưu.
- Tên event và payload bên dưới là `[phát sinh kỹ thuật]`, cụ thể hóa trạng thái ephemeral theo PROJECT_CONTEXT §6, §9.

### Phạm vi

- Chỉ áp dụng cho Room Chat. Meeting Chat không phát và không hiển thị trạng thái này.
- Không lưu trạng thái ở MongoDB hoặc Redis.
- Không thêm dependency hoặc Socket.IO channel mới.

### Realtime contract

- Client → Server `chat:typing`: `{ roomId, isTyping }`.
- Server xác thực payload, quyền thành viên Room và socket đã subscribe `room:{roomId}`.
- Server → Client `chat:typing`: envelope chuẩn, `seq: null`, `meetingId: null`, `data: { displayName, isTyping }`; phát volatile tới các socket khác trong `room:{roomId}` qua `RealtimePublisher`.
- Client chỉ hiển thị typing của user khác. Trạng thái cũ tự hết hạn phía client sau 5 giây nếu mất event dừng.

### Hành vi giao diện

- Room Chat phát trạng thái bắt đầu khi user có nội dung trong ô nhập; phát dừng khi ô trống, gửi tin, rời ô hoặc component unmount.
- Khi tiếp tục gõ, client gửi lại định kỳ để gia hạn trạng thái hiển thị.
- Hiển thị tên thành viên đang nhập dưới danh sách tin nhắn.

## Plan

1. Thêm DTO và handler gateway; xác thực room access + channel membership.
2. Thêm publisher event volatile với envelope chuẩn, không emit trực tiếp ngoài publisher.
3. Mở rộng `useRoomChat` theo cờ bật typing; chỉ Room Chat bật, xử lý debounce/expiry/disconnect.
4. Thêm trạng thái dưới khung tin nhắn và cập nhật PROJECT_CONTEXT §9 cùng API docs.
5. Test gateway/publisher; chạy test realtime, backend build và frontend type-check.

## Tiêu chí hoàn thành

- Thành viên khác trong cùng room thấy tên người đang nhập rồi trạng thái biến mất khi dừng.
- User không thấy chính mình; Meeting Chat không phát/hiện event typing.
- Payload sai hoặc socket chưa subscribe không được phát; event không ghi DB/Redis.
