# Ghim tin nhắn trong Room Chat

## Spec

### Truy vết

- Đề cương §6.3 nêu WebSocket đồng bộ tin nhắn trong luồng chat chung của Room; không nói tới ghim tin nhắn.
- Ghim tin nhắn là `[phát sinh kỹ thuật]` — yêu cầu trực tiếp của nhóm (2026-12-23), không có trong văn bản GVHD.
- Đã chốt với nhóm: ghim **chung cả phòng**, **chỉ HOST** ghim/bỏ ghim, tối đa **3** tin, ghim tin thứ 4 thì **từ chối**.

### Phạm vi

- Chỉ hiển thị và thao tác ở tab Chat của trang Room (`RoomChat`). Meeting Chat không đổi.
- Tin ghim được là mọi tin chưa xoá của Room, kể cả tin gắn meeting (vì chúng cũng nằm trong luồng chat Room, ADR-019).
- Không thêm dependency, không thêm collection mới.

### Schema (`messages`)

- Thêm `pinnedAt: Date | null` (default `null`) và `pinnedBy: ObjectId | null` (default `null`).
- Thêm partial index `{ roomId: 1, pinnedAt: -1 }` chỉ cho tin có `pinnedAt` — đọc danh sách ghim và đếm số ghim của Room.

### Quyền

- Thêm `RoomAction.PIN_MESSAGE` vào `shared/permissions.ts`, chỉ `RoomRole.HOST` (§15 — bảng tra dữ liệu).
- Backend kiểm bằng `RoomAccessService.assertRoomPermission`. Frontend chỉ ẩn nút ghim với thành viên thường.

### Tải danh sách ghim — không có REST

- Sau khi `room:subscribe` thành công, server gửi riêng socket đó `chat:pins_changed` với danh sách ghim hiện tại (giống `meeting:snapshot`).
- Client tự `room:subscribe` lại mỗi lần reconnect nên luôn nhận danh sách mới, không cần code tải lại.
- Vì sao không REST: REST tốn thêm một vòng HTTP (nginx + verify JWT + guard) mỗi lần mở tab và mỗi lần reconnect; socket gửi ngay trên kết nối đã mở, sau bước kiểm quyền subscribe vốn đã có. Đổi lại Meeting Chat (cũng subscribe) nhận danh sách và bỏ qua — 1 query qua partial index gần như rỗng.

### Realtime contract (§9)

- Client → Server `chat:pin`: `{ roomId, messageId, pinned }` (`pinned: boolean` — `true` ghim, `false` bỏ ghim).
  - Validate payload (DTO class-validator), kiểm HOST, tin phải thuộc Room và chưa xoá.
  - Ghim khi đã đủ 3 → lỗi `error` với `message: "Tối đa 3 tin nhắn được ghim"`. Ghim lại tin đã ghim / bỏ ghim tin chưa ghim → không lỗi, không đổi gì (idempotent).
- Server → Client `chat:pins_changed`: envelope chuẩn, `seq: null`, `meetingId: null`, `data: { items: Message[] }` — **toàn bộ** danh sách ghim hiện tại (mới ghim trước, tối đa 3). Phát tới `room:{roomId}` qua `RealtimePublisher` khi ghim/bỏ ghim, và gửi riêng socket vừa `room:subscribe`. Client thay nguyên danh sách nên không cần thứ tự / chống trùng.
- Vì sao qua Socket.IO chứ không REST: `RealtimeModule` đã import `ChatModule`, nên `ChatService` không thể gọi publisher mà không tạo vòng import. Gateway đã có sẵn cả `ChatService` lẫn publisher (giống `chat:send`).

### Giới hạn 3 khi bấm đồng thời

- Mỗi Room chỉ có một HOST (ADR-020) nên hiếm khi có hai lệnh ghim cùng lúc, nhưng HOST có thể mở hai tab.
- Cách xử lý: ghim xong thì đếm lại; nếu > 3 thì gỡ ghim tin vừa ghim và báo lỗi. Không cần lock Redis.

### Nhiều user / nhiều instance

- Trạng thái ghim nằm trong Mongo, không giữ trong bộ nhớ instance (ràng buộc 5).
- `chat:pins_changed` đi qua Redis adapter nên mọi instance đều nhận. 20 thành viên thì mỗi lần ghim là 1 lần ghi Mongo + 1 broadcast tới kênh Room.

### Giao diện

- Thanh "Tin đã ghim" ở đầu danh sách tin nhắn, mỗi tin một dòng (tên người gửi + nội dung rút gọn, hoặc tên file). Bấm một dòng → nhảy tới tin đó (dùng lại cơ chế `around` đang có cho tìm kiếm).
- HOST thấy nút ghim / bỏ ghim khi hover một tin, và nút bỏ ghim trên thanh tin ghim. Đủ 3 tin thì nút ghim bị vô hiệu kèm tooltip.

## Plan

1. `shared/permissions.ts`: thêm `PIN_MESSAGE` (HOST). Test: cập nhật `permissions.spec.ts`.
2. `message.schema.ts`: thêm `pinnedAt`, `pinnedBy`, partial index.
3. `ChatService`: `listPinned(userId, roomId)` và `setPinned(userId, dto)` (kiểm quyền, kiểm tin, giới hạn 3, đếm lại). Test trước trong `chat.service.spec.ts`: thành viên thường bị chặn, tin không thuộc Room, ghim thứ 4 bị từ chối, idempotent, tin đã xoá.
4. DTO `chat-pin.dto.ts` + handler `chat:pin` trong `meeting.gateway.ts`; `room:subscribe` gửi thêm danh sách ghim cho socket vừa vào; `publishChatPins` trong `RealtimePublisher`. Test gateway: payload sai, không có quyền, phát đúng kênh.
5. (bỏ — không có REST)
6. Frontend: `useRoomChat` nghe `chat:pins_changed`, thêm hàm `setPinned`. `RoomChat` nhận `isHost`, hiển thị thanh tin ghim + nút ghim. `RoomView` truyền `isHost={role === "owner"}`.
7. Tài liệu: PROJECT_CONTEXT §9, mục realtime trong `docs/api/endpoint.md`, `docs/database/DB_DESIGN.md`, ADR-045, `docs/progress.md`.
8. Kiểm tra: `npx vitest run` (backend), `npm run build` (frontend), thử 2 tab (HOST + thành viên) với `--scale backend=2`.

## Tiêu chí hoàn thành

- HOST ghim một tin → mọi thành viên đang mở tab chat thấy tin đó trên thanh ghim, kể cả khi socket nằm ở instance khác.
- Thành viên thường không thấy nút ghim; gửi `chat:pin` thủ công thì bị từ chối.
- Ghim tin thứ 4 bị từ chối với thông báo rõ ràng; danh sách vẫn là 3.
- Tải lại trang hoặc reconnect vẫn thấy đúng danh sách ghim.
