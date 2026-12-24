# Spec — Thông báo (chuông) qua Redis, không thêm DB

Nhánh `feature/notification` (tách từ `fix/event` `af6558e`) · 2026-12-09 · user duyệt thiết kế trong chat. `[phát sinh kỹ thuật]`: đề cương chỉ nhắc "thành viên nhận được thông báo về việc kết thúc phiên học" (§6.6, đã có qua LiveKit + `room:changed`). Chuông thông báo là yêu cầu của user, không có trong đề cương. ADR-041.

## 1. Ràng buộc user chốt

- **Không thêm DB / collection Mongo mới.** Lưu bằng Redis có sẵn (volume `redis-data`, restart vẫn giữ).
- **Đơn giản** như các app thường làm: chuông, số chưa đọc, danh sách gần nhất.
- **Người offline vẫn nhận:** thông báo nằm trong Redis, khi họ online thì tải lên.

## 2. Loại thông báo

Không gửi cho chính người thực hiện thao tác.

| `type` (`shared/enums.ts` `NotificationType`) | Khi nào | Gửi cho | Nội dung |
|---|---|---|---|
| `MEETING_STARTED` | `MeetingsService.startMeeting` thành công | mọi thành viên trừ người bắt đầu | `Phòng "{room}" vừa bắt đầu buổi học "{title}"` |
| `MEMBER_ADDED` | `RoomsService.addMember` thành công | người được thêm | `Bạn được thêm vào phòng "{room}"` |
| `MEMBER_JOINED` | `RoomsService.joinRoom` tạo member mới | HOST (`room.ownerId`) | `{displayName} vừa vào phòng "{room}"` |
| `KICKED` | `RoomsService.kickMember` thành công | người bị kick | `Bạn đã bị mời ra khỏi phòng "{room}"` |
| `ROOM_DISSOLVED` | `RoomsService.dissolveRoom` | mọi thành viên trừ HOST | `Phòng "{room}" đã bị giải tán` |
| `MEETING_SCHEDULED` `[phát triển thêm]` | `MeetingSchedulesService.create` | mọi thành viên trừ HOST | `Phòng "{room}" có lịch họp "{title}" lúc {HH:mm dd/MM}` |
| `MEETING_SCHEDULE_CANCELLED` `[phát triển thêm]` | `MeetingSchedulesService.remove` | mọi thành viên trừ HOST | `Lịch họp "{title}" lúc {HH:mm dd/MM} của phòng "{room}" đã bị huỷ` |
| `MEETING_REMINDER` `[phát triển thêm]` | job `sendReminders` (mỗi phút), lịch bắt đầu trong 15 phút tới | mọi thành viên kể cả HOST | `Sắp tới giờ họp "{title}" của phòng "{room}" — bắt đầu lúc {HH:mm}` |

Giờ trong text lịch họp in theo UTC+7 cố định (text tạo sẵn ở backend, trình duyệt hiện nguyên văn) — `[phát sinh kỹ thuật]`, ADR-046.

Không thông báo khi đổi tên phòng, khi có người tự rời, hay khi kết thúc buổi học, để tránh nhiễu. Những thay đổi này trang vẫn tự cập nhật qua `room:changed` (ADR-040).

## 3. Lưu trữ Redis

| Key | Kiểu | TTL | Nội dung |
|---|---|---|---|
| `notifications:{userId}` | List (JSON, mới nhất ở đầu) | 7 ngày, gia hạn mỗi lần có thông báo mới | tối đa 20 phần tử (`LPUSH` → `LTRIM 0 19` → `EXPIRE`) |
| `notifications:{userId}:readAt` | String (ISO time) | 7 ngày | mốc đã đọc |

Phần tử: `{ id (uuid), type, roomId, text, createdAt (ISO) }`. Số chưa đọc là số phần tử có `createdAt > readAt`, hoặc tất cả nếu chưa có `readAt`.

## 4. Contract

- **REST** (JWT): `GET /notifications` → `200 { items, unreadCount }`, items mới nhất trước, tối đa 20; `POST /notifications/read` → `204`, đặt `readAt = now`. Không có body/query, nên không có DTO. Phần tử JSON hỏng trong Redis thì bỏ qua (validate dữ liệu đọc từ Redis).
- **Socket.IO** Server → Client `notification:new`: envelope chuẩn `seq: null`, `meetingId: null`, `actorId` là người thao tác, `roomId`, `data: { notification }`. Gửi tới `user:{id}` của từng người nhận, đi qua `RealtimePublisher.publishNotification`.
- **Không làm hỏng request:** lỗi Redis hay lỗi emit chỉ ghi log. `NotificationsService.notify` không bao giờ ném lỗi.

**Nhiều instance:** dữ liệu ở Redis, emit qua Redis adapter, nên request rơi vào instance nào cũng đúng. **20 user:** buổi học bắt đầu trong phòng 20 người thì có 19 × (LPUSH + LTRIM + EXPIRE) cộng 1 emit, không đáng kể.

## 5. Frontend

- `services/notification.service.ts`: `listNotifications`, `markNotificationsRead` (dùng `request`).
- `features/notifications/components/NotificationBell.tsx` thay nút chuông tĩnh trong `AppShell`:
  - Khi có token: tải danh sách và mở 1 socket nghe `notification:new` (thêm vào đầu, giữ 20, tăng số chưa đọc).
  - Có số chưa đọc thì hiện badge. Bỏ chấm đỏ đang hiện cố định.
  - Bấm chuông thì mở hoặc đóng panel. Khi mở mà có chưa đọc thì gọi `POST /notifications/read` và đưa số về 0.
  - Bấm một thông báo thì mở `/rooms/{roomId}`, trừ `KICKED` và `ROOM_DISSOLVED` (không còn quyền vào).
  - Panel dùng lại class `.global-search-*` có sẵn, chỉ thêm vài dòng CSS để đặt vị trí.

## 6. Ngoài phạm vi

Đánh dấu đã đọc từng cái, xoá thông báo, phân trang, cài đặt tắt thông báo, push ngoài trình duyệt.
