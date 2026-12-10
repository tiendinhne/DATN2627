# Spec — Yêu cầu vào phòng & Lời mời (Membership Request & Invitation)

Nhánh `feature/notification` (làm tiếp sau PreJoin) · 2026-12-10 · user duyệt thiết kế 3 phần trong chat. ADR-042 (sẽ viết khi code).

**Truy vết:** đề cương §5.4 "tham gia phòng thông qua mã hoặc đường dẫn và quản lý các hoạt động trong phòng theo quyền được cấp… Chủ phòng có quyền quản lý thành viên". Việc **duyệt** khi vào bằng mã và **chấp nhận** lời mời là `[phát sinh kỹ thuật]` theo yêu cầu user (2026-12-09), đề cương không nói cụ thể cách vào phòng có cần duyệt hay không. Transaction + replica set là `[phát sinh kỹ thuật]` để giữ đúng giới hạn thành viên khi nhiều request đồng thời trên nhiều instance (P5, P9).

## 1. Quyết định user đã chốt

| # | Quyết định |
|---|---|
| Q1 | **Mọi phòng luôn cần duyệt.** Vào bằng mã / link → tạo yêu cầu, không vào thẳng. Không có cài đặt bật/tắt |
| Q2 | Lưu ở **collection mới `room_requests`**, không thêm `status` vào `room_members` (tránh sót filter ở mọi truy vấn quyền) |
| Q3 | Yêu cầu / lời mời **hết hạn sau 3 ngày** (TTL index) |
| Q4 | Chuyển Mongo sang **single-node replica set**; **mọi thao tác đổi membership** (Approve, Accept, Join, Kick, Leave) chạy trong **transaction** |
| Q5 | Emit socket / chuông **sau commit**. Outbox Pattern để Future work, không làm trong MVP |
| Q6 | Thêm thành viên trực tiếp bằng email bị **thay** bằng lời mời |
| — | Không thêm trạng thái `DISSOLVING` (lý do §3.5) |

## 2. Dữ liệu

### 2.1 Collection `room_requests` (mới)

| Field | Kiểu | Ghi chú |
|---|---|---|
| `roomId` | ObjectId → `rooms` | |
| `userId` | ObjectId → `users` | người xin vào / người được mời |
| `type` | `RoomRequestType` = `REQUEST` \| `INVITE` | enum trong `shared/enums.ts` |
| `invitedBy` | ObjectId \| null | chỉ có với `INVITE` |
| `createdAt` | Date | mốc hết hạn |

Index:
- `{ roomId: 1, userId: 1 }` **unique** — mỗi người tối đa 1 việc đang chờ / phòng
- `{ roomId: 1, type: 1 }` — danh sách cho HOST + đếm giới hạn
- `{ userId: 1, type: 1 }` — "lời mời của tôi"
- `{ createdAt: 1 }` **TTL** `expireAfterSeconds: 259200` (3 ngày)

Không lưu bản ghi đã xử lý (duyệt / từ chối / hủy = xoá). Không có lịch sử.

### 2.2 Hằng số (backend, module rooms)

| Hằng | Giá trị |
|---|---|
| `MAX_ROOM_MEMBERS` | 50 thành viên / phòng (gồm HOST) |
| `MAX_PENDING_REQUESTS` | 50 yêu cầu đang chờ / phòng |
| `MAX_PENDING_INVITES` | 50 lời mời đang chờ / phòng |
| `REQUEST_TTL_SECONDS` | 259200 (3 ngày) |

Phòng hiện có nhiều hơn 50 thành viên (dữ liệu dev cũ) vẫn hoạt động; chỉ không thêm được người mới.

## 3. Quy tắc nghiệp vụ

`cutoff = now - 3 ngày`. Bản ghi có `createdAt <= cutoff` coi như **không tồn tại** ở mọi truy vấn (TTL monitor chạy ~60 s/lần nên bản ghi hết hạn có thể còn sót).

### 3.1 Vào bằng mã / link — `POST /rooms/join`

Giữ rate limit hiện có (`ratelimit:join:{userId}`). Sai mã / phòng đã giải tán → 404 như cũ.

1. Đã là thành viên → `JOINED` (như cũ, không đổi gì).
2. Có `INVITE` còn hạn cho user này → hai bên đã đồng ý → **transaction "thành thành viên"** (§3.4) với bản ghi INVITE → `JOINED`.
3. Có `REQUEST` còn hạn → `PENDING` (idempotent, **không** đặt lại `createdAt`).
4. Không có gì → kiểm `MAX_PENDING_REQUESTS` (đếm REQUEST còn hạn của phòng; đủ → 409 "Phòng đang có quá nhiều yêu cầu chờ duyệt") → insert REQUEST → `PENDING`, chuông `JOIN_REQUESTED` + `room:changed` tới HOST.
   - Insert gặp E11000: đọc bản ghi đang có. Hết hạn mà chưa bị TTL xoá → ghi đè (`updateOne` filter `createdAt <= cutoff`, set `type`, `invitedBy: null`, `createdAt: now`). Còn hạn: là `INVITE` (host vừa mời cùng lúc) → bước 2; là `REQUEST` → `PENDING`.

Giới hạn pending đếm rồi insert không nằm trong transaction → có thể vượt vài bản ghi khi nhiều người gửi cùng lúc. Chấp nhận: đây là chống spam, không phải bất biến dữ liệu (khác `MAX_ROOM_MEMBERS`).

### 3.2 HOST mời bằng email — `POST /rooms/:roomId/invitations`

Quyền `RoomAction.ADD_MEMBER`. Email chưa đăng ký → 404 như cũ.

1. Đã là thành viên → 409 "Người này đã ở trong phòng".
2. Có `REQUEST` còn hạn của người đó → **transaction "thành thành viên"** với bản ghi REQUEST → `JOINED`, chuông `JOIN_APPROVED` cho người đó.
3. Có `INVITE` còn hạn → 409 "Đã mời người này, đang chờ chấp nhận".
4. Không có → kiểm `MAX_PENDING_INVITES` → insert INVITE (`invitedBy = hostId`) → `INVITED`, chuông `INVITED` + `room:changed` tới người được mời. E11000 xử lý giống §3.1 (hết hạn → ghi đè; còn hạn → theo loại).

### 3.3 Xử lý

| Thao tác | Ai | Bản ghi được claim |
|---|---|---|
| Duyệt yêu cầu | HOST (`ADD_MEMBER`) | `REQUEST` của `:userId` |
| Từ chối yêu cầu / Hủy lời mời | HOST (`ADD_MEMBER`) | `REQUEST` hoặc `INVITE` của `:userId` (`findOneAndDelete`, không transaction — chỉ 1 document) |
| Chấp nhận lời mời | chính người được mời (`userId` = người gọi) | `INVITE` của người gọi |
| Từ chối lời mời | chính người được mời | `INVITE` của người gọi (`findOneAndDelete`) |

Không tìm thấy (hết hạn / đã xử lý ở tab khác) → 404 "Yêu cầu không còn tồn tại hoặc đã hết hạn".

### 3.4 Transaction "thành thành viên"

`connection.transaction(async (session) => …)` (Mongoose 9: gọi `session.withTransaction`, tự retry `TransientTransactionError` / `UnknownTransactionCommitResult`). **Mọi** thao tác truyền `{ session }` rõ ràng (không bật `transactionAsyncLocalStorage` toàn cục).

1. **Claim:** `room_requests.findOneAndDelete({ roomId, userId, type, createdAt: { $gt: cutoff } })` → `null` → 404.
2. **Giữ chỗ:** `rooms.updateOne({ _id: roomId, status: ACTIVE, deletedAt: null, memberCount: { $lt: MAX_ROOM_MEMBERS } }, { $inc: { memberCount: 1 } })` → `modifiedCount 0` → đọc lại phòng: không ACTIVE → 409 "Phòng không còn hoạt động", còn lại → 409 "Phòng đã đủ 50 thành viên". Ném lỗi → transaction abort → bản ghi request **được giữ lại**.
3. **Tạo thành viên:** `room_members.create([{ roomId, userId, role: MEMBER, invitedBy }], { session })`. E11000 (đã là thành viên qua đường khác) → ném lỗi riêng → abort; ngoài transaction xoá bản ghi request và trả `JOINED` (idempotent).

**Sau commit** (không bao giờ trong callback — callback có thể chạy lại): `room:changed` tới mọi thành viên (gồm người mới), chuông theo bảng §5.2. Lỗi ở bước này chỉ ghi log (như ADR-040).

### 3.5 Kick, Leave, Dissolve

- **Kick / Leave:** `room_members.deleteOne({ roomId, userId }, { session })` + `rooms.updateOne({ _id: roomId }, { $inc: { memberCount: -1 } }, { session })` trong một transaction → `memberCount` không lệch khi crash giữa hai lệnh. Side effect (đá khỏi meeting, `revokeUser`, `room:changed`, chuông) sau commit như hiện tại. Contract REST không đổi.
- **Dissolve:** giữ thứ tự hiện tại — **bước đầu tiên** là `updateOne({ _id, status: ACTIVE }, { status: DISSOLVED, dissolvedAt })`; thêm `room_requests.deleteMany({ roomId })` ngay sau đó.
- **Vì sao không cần `DISSOLVING`:** mọi transaction thêm thành viên ghi vào **cùng document `rooms`** với điều kiện `status: ACTIVE` (§3.4 bước 2). Mongo tuần tự hoá hai lần ghi bằng write conflict: giải tán thắng → transaction retry, thấy `DISSOLVED` → 409; thêm thành viên thắng → giải tán chạy sau, `listMemberIds` đã gồm người mới → người đó cũng bị revoke + nhận thông báo. Trạng thái trung gian chỉ thêm một chỗ có thể kẹt nếu crash giữa hai bước.
- `createRoom` (tạo phòng + HOST) giữ nguyên: đã có xử lý xoá phòng mồ côi, ngoài phạm vi.

### 3.6 Race condition

| Tình huống | Kết quả |
|---|---|
| HOST bấm duyệt 2 lần / 2 tab | 1 lần claim được, lần kia 404 |
| 2 lần duyệt tranh chỗ cuối cùng | write conflict trên `rooms` → transaction retry → `$lt` không khớp → 409 "đã đủ" |
| User nhập mã đúng lúc HOST mời | unique `{roomId, userId}` → 1 insert thắng, bên thua thấy loại ngược → transaction "thành thành viên" |
| Duyệt / chấp nhận đúng lúc giải tán | §3.5 |
| Chấp nhận lời mời đúng lúc HOST hủy | tranh `findOneAndDelete`, 1 bên 404 |
| Đã là thành viên qua đường khác | E11000 ở bước 3 → abort → xoá request → `JOINED` |
| Duyệt đúng lúc TTL xoá | claim không thấy → 404 |
| Kick đúng lúc người đó rời | 1 `deleteOne` có `deletedCount 1`, bên kia 404 như hiện tại; `memberCount` chỉ giảm 1 lần (cùng transaction với delete) |

## 4. Hạ tầng — single-node replica set

- `docker-compose.yml` service `mongo`: `command: ["--replSet", "rs0", "--bind_ip_all"]`; healthcheck khởi tạo một lần rồi ping:
  `try { rs.status().ok } catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] }).ok }`. Backend `depends_on: mongo: condition: service_healthy`.
- `MONGO_URI` trong Docker: `mongodb://mongo:27017/online-group-learning?replicaSet=rs0`. Backend native (`npm run start:dev`): `mongodb://localhost:27018/online-group-learning?directConnection=true` (member host `mongo:27017` không phân giải được từ Windows). Cập nhật `.env.example`.
- Volume `mongo-data` giữ nguyên, dữ liệu cũ dùng tiếp.
- **Limitations (ghi vào báo cáo):** single-node replica set chỉ để có transaction, **không** có HA / failover — Mongo vẫn là single point of failure, giống Redis (§7.5). Production thật cần ≥3 member.

## 5. Contract

### 5.1 REST

| Method + path | Quyền | Body / query | Response |
|---|---|---|---|
| `POST /rooms/join` | đăng nhập | `{ code }` (DTO cũ) | **Đổi:** `200 { status: "JOINED", room }` \| `200 { status: "PENDING", room: { id, name } }` |
| `GET /rooms/invitations` | đăng nhập | — | `200 { items: [{ roomId, roomName, invitedByName, createdAt }] }` — chỉ còn hạn, phòng ACTIVE, mới trước |
| `GET /rooms/:roomId/requests` | HOST | — | `200 { items: [{ userId, type, displayName, email, avatarUrl, createdAt }] }` — chỉ còn hạn, mới trước |
| `POST /rooms/:roomId/requests/:userId/approve` | HOST | — | `204` |
| `DELETE /rooms/:roomId/requests/:userId` | HOST | — | `204` (từ chối REQUEST hoặc hủy INVITE) |
| `POST /rooms/:roomId/invitations` | HOST | `{ email }` (dùng lại DTO thêm thành viên) | `201 { status: "INVITED" }` \| `201 { status: "JOINED" }` |
| `POST /rooms/:roomId/invitations/accept` | người được mời | — | `200 { room }` |
| `DELETE /rooms/:roomId/invitations/me` | người được mời | — | `204` |
| ~~`POST /rooms/:roomId/members`~~ | — | — | **Bỏ** (thay bằng invitations) |

`:roomId`, `:userId` validate ObjectId (400). Route tĩnh `/rooms/invitations` khai báo trước `/rooms/:roomId` (như `/rooms/search`). Lỗi theo format chung §14. Response dùng `id` / `roomId` / `userId`, không `_id`.

### 5.2 Realtime — không thêm tên event

`room:changed` (ADR-040) mở rộng người nhận: gửi cả tới **người liên quan chưa là thành viên** qua `user:{id}`. `NotificationType`: thêm `JOIN_REQUESTED`, `JOIN_APPROVED`, `JOIN_DECLINED`, `INVITED`, `INVITE_ACCEPTED`; bỏ `MEMBER_ADDED`, `MEMBER_JOINED` (thông báo cũ trong Redis vẫn hiện vì lưu sẵn `text`).

| Thao tác | `room:changed` tới | Chuông |
|---|---|---|
| Gửi yêu cầu | HOST | `JOIN_REQUESTED` → HOST: `{name} xin vào phòng "{room}"` |
| HOST duyệt | mọi thành viên (gồm người mới) | `JOIN_APPROVED` → người xin: `Bạn đã được duyệt vào phòng "{room}"` |
| HOST từ chối | người xin | `JOIN_DECLINED` → người xin: `Yêu cầu vào phòng "{room}" bị từ chối` |
| HOST mời | người được mời | `INVITED` → người được mời: `{host} mời bạn vào phòng "{room}"` |
| Người được mời chấp nhận | mọi thành viên (gồm người mới) | `INVITE_ACCEPTED` → HOST: `{name} đã chấp nhận lời mời vào phòng "{room}"` |
| Người được mời từ chối | HOST | — |
| HOST hủy lời mời | người được mời | — |
| Nhập mã khi đã có lời mời / mời khi đã có yêu cầu | mọi thành viên | như "duyệt" / "chấp nhận" tương ứng |

Không tự gửi cho chính người thao tác (giữ quy tắc `notify`).

## 6. Frontend

- **Nhập mã** (`RoomListView`): `JOINED` → vào phòng; `PENDING` → toast "Đã gửi yêu cầu vào phòng "X", chờ host duyệt", ở lại `/rooms`.
- **Link** (`/join/[code]`): `PENDING` → màn "Đang chờ host duyệt phòng X" + nút "Về danh sách phòng".
- **`/rooms`:** khối "Lời mời vào phòng" phía trên danh sách (ẩn khi rỗng): tên phòng, người mời, nút **Chấp nhận** (→ vào phòng) / **Từ chối**. Tải lại theo `useRoomEventsKey`.
- **Trang phòng → tab Thành viên (chỉ HOST):** khối "Chờ duyệt" (**Duyệt** / **Từ chối**) và "Đã mời" (**Hủy lời mời**) trên danh sách thành viên; nhãn tab kèm số chờ duyệt. Tải lại theo `reloadKey` khi `room:changed`.
- **`InviteDialog`:** gọi `POST /rooms/:roomId/invitations`; chữ "thêm" → "mời"; toast "Đã gửi lời mời" hoặc "Đã thêm vào phòng" (`JOINED`); lỗi 409 hiện trong dialog.
- **`NotificationBell`:** `INVITED` → `/rooms`; `JOIN_REQUESTED`, `JOIN_APPROVED`, `INVITE_ACCEPTED` → `/rooms/{roomId}`; `JOIN_DECLINED`, `KICKED`, `ROOM_DISSOLVED` → không điều hướng.
- Lỗi 404 / 409 khi bấm nút → toast đúng message backend rồi tải lại danh sách.

## 7. Kiểm thử

- **Backend, test trước** (`rooms.service.spec.ts` + file spec mới nếu tách service): 4 nhánh của join; 4 nhánh của mời; duyệt / từ chối / hủy / chấp nhận / từ chối lời mời; giữ chỗ thất bại → abort, request còn; E11000 member → `JOINED`; hết hạn (filter `cutoff`) → 404; ghi đè bản ghi hết hạn chưa bị TTL xoá; giới hạn pending; side effect chỉ gọi sau khi transaction xong; kick / leave dùng transaction; dissolve xoá requests; quyền (MEMBER gọi API HOST → 403, người khác chấp nhận lời mời của người khác → 404).
- **Chạy thật** (Docker, replica set thật, script đồ bỏ): 2 request duyệt đồng thời tranh chỗ cuối → đúng 1 thành công, `memberCount` = số `room_members`; nhập mã cùng lúc HOST mời → thành viên, không còn bản ghi treo; giải tán cùng lúc duyệt → không có thành viên mới sau `dissolvedAt` mà không nhận DISSOLVED; event `room:changed` + chuông tới đúng người.
- **Frontend:** `tsc --noEmit` + `next lint`; user kiểm trên trình duyệt.
- `/check` trước khi báo xong.

## 8. Tài liệu cần cập nhật khi code

`DB_DESIGN.md` (C.11 `room_requests`, enum), `endpoint.md`, PROJECT_CONTEXT §9 (`room:changed` người nhận) + §7.1 (transaction) + Limitations, ADR-042 (duyệt / lời mời, transaction + replica set, không `DISSOLVING`, Outbox để sau), `progress.md`.

## 9. Ngoài phạm vi

Người xin tự rút yêu cầu (hết hạn sau 3 ngày); cấm (ban); lịch sử yêu cầu; cài đặt bật/tắt duyệt; Outbox Pattern; import thành viên (task riêng — khi làm sẽ tạo lời mời theo luồng này); replica set nhiều node.
