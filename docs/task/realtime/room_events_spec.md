# Spec — Event thay đổi phòng (`room:changed`) + sửa `room:access_revoked`

Nhánh `fix/event` · 2026-12-08 · user duyệt thiết kế trong chat (3 câu hỏi phạm vi, mục §1).

## 0. Vấn đề

Đây là phần **còn thiếu và đang sai** trong cách backend phát event, không phải lỗi môi trường. Lúc kiểm thì chat và presence vẫn tới client trong khoảng 200 ms.

1. **Thiếu:** đổi tên/mô tả phòng, có người vào phòng hoặc được thêm, kick, rời phòng, bắt đầu hoặc kết thúc buổi học → backend chỉ ghi DB, **không phát event**. Người khác phải load lại mới thấy, cả ở trang phòng, `/rooms` và dashboard.
2. **Sai — giải tán phòng:** `revokeRoom` phát `room:access_revoked` vào kênh chat `room:{roomId}`. Socket của trang phòng (`RoomView`) chỉ ở `room-page:{roomId}` và `user:{id}` → trang phòng không nhận được.
3. **Sai — kick/rời:** server chỉ ép socket rời `room:{roomId}`, không rời `room-page:{roomId}`. Người bị kick vẫn nhận presence của phòng cho tới khi client tự ngắt, tức là đang dựa vào client (trái ràng buộc 4).
4. **UI:** `RoomView` nhận `room:access_revoked` chỉ ngắt socket, không báo gì, người dùng vẫn ở lại trang phòng.
5. **Tài liệu lệch code:** §9 có `meeting:member_changed`, `meeting:ended` nhưng không có code. Trang meeting đã biết lúc kết thúc hay lúc bị kick nhờ LiveKit `DisconnectReason` (`ROOM_DELETED`, `PARTICIPANT_REMOVED`).

## 1. Quyết định (user chốt 2026-12-08)

| Câu hỏi | Chốt |
|---|---|
| Trang nào tự cập nhật | Trang phòng **và** `/rooms` **và** dashboard |
| `meeting:ended` / `meeting:member_changed` trong §9 | Xoá khỏi §9, ghi ADR: kênh media (LiveKit) đã đảm nhận |
| UI khi bị thu hồi quyền | Báo lý do (KICKED / LEFT / DISSOLVED) rồi về `/rooms` |

Truy vết: đề cương §7 và §8 — "WebSocket đảm nhiệm việc trao đổi dữ liệu thời gian thực như tin nhắn, **trạng thái thành viên** và các sự kiện cộng tác". Cách làm cụ thể (báo rồi client tự tải lại) là `[phát sinh kỹ thuật]`, ghi ở ADR-040.

## 2. Contract

### 2.1. `room:changed` (mới, Server → Client)

Envelope chuẩn §9, `seq: null`, `meetingId: null`, `data: {}`. `actorId` là người gây ra thay đổi, hoặc `null` khi hệ thống tự kết thúc buổi học (webhook `room_finished`).

- **Kênh:** `user:{userId}` của **mọi thành viên hiện tại** của phòng. Gateway cho mọi socket vào `user:{userId}` lúc connect, nên trang phòng, `/rooms` và dashboard đều nhận được mà không phải subscribe thêm.
- **Ý nghĩa:** "phòng `roomId` vừa thay đổi". Event **không mang dữ liệu**: client tự gọi lại REST, nên quyền vẫn do REST kiểm và không phải viết thêm logic quyền ở event.
- **Phát khi** (sau khi ghi DB xong):

| Thao tác | Nơi phát | Ghi chú |
|---|---|---|
| Sửa tên / mô tả phòng | `RoomsService.updateRoom` | |
| Vào phòng bằng mã | `RoomsService.joinRoom` | chỉ khi thật sự tạo member mới (không phát khi đã là thành viên) |
| HOST thêm thành viên | `RoomsService.addMember` | người được thêm cũng nhận → `/rooms` của họ hiện phòng mới |
| Kick | `RoomsService.kickMember` | thành viên còn lại nhận `room:changed`; người bị kick nhận `room:access_revoked` |
| Rời phòng | `RoomsService.leaveRoom` | như kick |
| Bắt đầu buổi học | `MeetingsService.startMeeting` | |
| Kết thúc buổi học | `MeetingsService.endMeeting` | chỉ khi `updateOne` thật sự đổi ACTIVE → ENDED (`modifiedCount === 1`), phát **sau** `finalize` để số liệu đã chốt; **không** phát khi `reason = ROOM_DISSOLVED` (ngay sau đó là `room:access_revoked`) |

- **Không bao giờ làm hỏng request:** lỗi khi đọc danh sách thành viên hoặc khi emit chỉ ghi log. Thao tác chính đã thành công thì REST vẫn trả 2xx.

### 2.2. `room:access_revoked` (sửa kênh)

Payload giữ nguyên: `data: { reason: 'LEFT' | 'KICKED' | 'DISSOLVED' }`.

- **KICKED / LEFT:** vẫn phát tới `user:{userId}`. Socket của user đó rời **cả** `room:{roomId}` lẫn `room-page:{roomId}`.
- **DISSOLVED:** phát tới `user:{id}` của **mọi thành viên** (thay cho kênh `room:{roomId}`). Mọi socket trong `room:{roomId}` hoặc `room-page:{roomId}` rời cả hai kênh. `room_members` được giữ khi giải tán (ADR-020), nên danh sách thành viên vẫn đọc được sau đó.

### 2.3. Xoá khỏi §9

`meeting:member_changed`, `meeting:ended`. Lý do ghi ở ADR-040: kết thúc buổi học và kick khỏi call đi qua kênh media (LiveKit đóng room hoặc remove participant → client nhận `DisconnectReason`). Đây đã là tín hiệu tin cậy, lặp lại qua Socket.IO là trộn hai kênh (P2).

## 3. Backend

- `RoomAccessService.listMemberIds(roomId): Promise<string[]>` — `find({ roomId }).select('userId')`, có index `roomId`. Dùng chung cho cả hai service vì đều đã inject `access`.
- `RealtimePublisher` giữ vai trò "chỉ phát", **không đọc DB**:
  - `publishRoomChanged({ actorId, roomId, userIds })` → `to(userIds.map(id => 'user:' + id)).emit('room:changed', …)`. Mảng rỗng thì không emit.
  - `revokeUser(...)` → `socketsLeave([room:…, room-page:…])`.
  - `revokeRoom(roomId, actorId, userIds)` → emit tới `user:` của các id, rồi `in([room:…, room-page:…]).socketsLeave([room:…, room-page:…])`.
- `RoomsService` và `MeetingsService` mỗi bên thêm `private async notifyRoomChanged(roomId, actorId)`: lấy id qua `access.listMemberIds`, gọi publisher, bọc try/catch rồi `logger.error`.
- `dissolveRoom` lấy `listMemberIds` rồi truyền vào `revokeRoom`.

**Nhiều instance:** emit tới `user:*` đi qua Redis adapter có sẵn → socket ở instance nào cũng nhận. Không giữ state trong RAM.

**2, 10, 20 user:** mỗi thay đổi tốn 1 truy vấn `room_members` (theo index) cộng 1 lần emit nhiều kênh. Socket.IO tự gộp, mỗi socket chỉ nhận 1 lần dù ở nhiều kênh. Mỗi client đang mở trang gọi lại 1–3 REST, phòng 20 người thì khoảng 20–60 request cho mỗi thay đổi, chấp nhận được ở quy mô đồ án.

## 4. Frontend

- Hook `features/room/hooks/useRoomEventsKey.ts`: mở 1 socket `/meeting`, nghe `room:changed` và `room:access_revoked`, trả về một số tăng dần sau mỗi event. Trang đưa số này vào deps của effect tải dữ liệu.
  - `RoomListView`: thêm vào deps của `loadRooms`.
  - `DashboardView`: thêm vào deps của 2 effect (danh sách phòng, thống kê tuần).
- `RoomView` **không** dùng hook mà gắn thêm listener vào socket presence có sẵn, vì socket này đã ở `user:{id}`:
  - `room:changed` có `roomId` khớp → tăng `reloadKey`, tức tải lại phòng, thành viên và buổi học.
  - `room:access_revoked` có `roomId` khớp → hiện toast theo lý do, ngắt socket, khoảng 1,5 s sau chuyển về `/rooms`.

## 5. Ngoài phạm vi

- Cập nhật số người đang trong call ở trang phòng khi có người vào/ra meeting (webhook LiveKit). Không nằm trong yêu cầu.
- Lấy dữ liệu từ event thay cho gọi lại REST.
- Gỡ user bị kick khỏi Redis set presence ngay lập tức (vẫn hết hạn sau TTL 60 s như cũ).
