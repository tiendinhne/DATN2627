# Giơ tay + thả cảm xúc trong buổi học — spec

`[phát sinh kỹ thuật]` — user yêu cầu (2026-12-10, mục B3 khi rà soát chức năng), làm bản đơn giản. Không có trong đề cương; thuộc phần realtime collaboration (đề cương §5.5 "tương tác trong phiên học").

## 1. Quyết định đã chốt

| # | Quyết định |
|---|---|
| 1 | Thả cảm xúc: 6 emoji cố định `👍 👏 😂 ❤️ 🎉 😮`, chỉ chuyển tiếp (volatile), **không lưu**. Hiện ~3 s rồi biến mất |
| 2 | Giơ tay: lưu Redis Set `hand:{meetingId}` (TTL 24h) → vào sau / F5 / rơi sang instance khác vẫn thấy đúng |
| 3 | Chỉ người giơ tay tự hạ tay. Không có "HOST hạ tay người khác", không xếp thứ tự |
| 4 | Đi chung socket `/meeting` mà bảng vẽ đã `meeting:join` (giống `ai:generate`) — không mở socket mới, không join lần 2 |
| 5 | Chống spam: mỗi user tối đa **5 lần / 10 s** cho mỗi loại (reaction, hand) — Redis `INCR` + `EXPIRE`, quá thì `429` |
| 6 | Media vẫn qua LiveKit; giơ tay / cảm xúc là application data → Socket.IO (ràng buộc 7) |

## 2. Contract (bổ sung PROJECT_CONTEXT §9)

Client → Server (phải `meeting:join` trước, không thì `403`; payload sai → `400`; quá giới hạn → `429`, qua event `error`):

| Event | Payload |
|---|---|
| `meeting:reaction` | `{ meetingId: MongoId, emoji: một trong 6 emoji }` |
| `meeting:hand` | `{ meetingId: MongoId, raised: boolean }` |

Server → Client (envelope chuẩn, `seq: null`), tới kênh `meeting:{meetingId}` **kể cả người gửi**:

| Event | `data` | Ghi chú |
|---|---|---|
| `meeting:reaction` | `{ userId, displayName, emoji }` | `volatile` — mạng chậm thì bỏ, không xếp hàng |
| `meeting:hand` | `{ userId, raised }` | không volatile (là trạng thái) |
| `meeting:snapshot` | thêm `raisedHands: string[]` | danh sách userId đang giơ tay, gửi kèm snapshot bảng vẽ |

## 3. Quy tắc

- `meeting:hand raised=true` → `SADD hand:{meetingId} userId` + `EXPIRE 24h`; `false` → `SREM`. Phát event sau khi ghi Redis.
- `meeting:leave` (rời trang buổi học) → tự hạ tay nếu đang giơ (`SREM`, có xoá mới phát).
- Đóng tab đột ngột (không có `meeting:leave`) → tay vẫn nằm trong Set; frontend chỉ vẽ ✋ trên ô của người **đang có mặt trong LiveKit**, nên không hiện. Mất mạng rồi nối lại **không** hạ tay.
- 20 người cùng thả cảm xúc: tối đa 20 × 5 / 10 s = 10 event/s tới mỗi client, volatile → chấp nhận được.

## 4. Frontend

- `useWhiteboardSync` nghe 3 event trên, giữ `raisedHands` + danh sách cảm xúc đang bay; trả `sendReaction(emoji)`, `setHand(raised)`. `WhiteboardCanvas` báo lên `MeetingWorkspace` (giống AI).
- Thanh điều khiển: nút ✋ (bật/tắt) + nút 😊 mở hàng 6 emoji.
- `VideoRail`: ✋ trên ô camera của người đang giơ tay. Cảm xúc bay lên ở góc dưới khu vực chính, kèm tên người gửi.

## 5. Kiểm thử

- Gateway (test trước): sai payload 400, chưa join 403, quá giới hạn 429, reaction phát volatile, hand ghi Redis rồi phát, leave hạ tay, snapshot có `raisedHands`.
- Frontend: `tsc` + `lint`; user thử trên trình duyệt với 2 tài khoản.

## 6. Ngoài phạm vi

Lưu lịch sử cảm xúc, thống kê, HOST hạ tay người khác, hàng đợi phát biểu.
