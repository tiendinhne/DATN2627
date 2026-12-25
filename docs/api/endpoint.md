Tổng hợp các endpoint/api của toàn hệ thống

## Yêu cầu ghi file
Khi code xong module/api. phải thêm chi tiết api đó là gì, request/response ra sau. Dễ đọc dễ hình dung
Phân chia thêm từng nhóm module riêng biệt
Vd: Auth,...

## Health (PROJECT_CONTEXT §7.6)

Công khai, không cần token — load balancer gọi để biết instance còn sống / sẵn sàng. Response chỉ có up / down.

### GET /health
Liveness: process còn chạy. **Không** kiểm Mongo / Redis (Mongo chập chờn không làm LB coi mọi instance là chết).
- `200`: `{ status: "ok" }`

### GET /ready
Readiness: ping Mongo (`admin().ping()`) và Redis (`PING`) song song, mỗi phép tối đa 2 s (Redis sập thì lệnh xếp hàng chờ, Mongo treo có thể chờ ~30 s).
- `200`: `{ status: "ok", mongo: "up", redis: "up" }`
- `503`: `{ status: "error", mongo: "up" | "down", redis: "up" | "down" }` — LB ngừng chuyển request mới vào instance
- `503`: `{ status: "draining" }` — instance đã nhận `SIGTERM`, đang rút kết nối (không ping DB)

### Tắt instance (`SIGTERM`)
`main.ts` tự bắt `SIGTERM`: bật cờ draining (`/ready` → 503) + phát `server:draining {}` tới socket của instance này → chờ 10 s (`DRAIN_MS`) → `app.close()` → thoát. Không dùng `enableShutdownHooks` vì Nest gọi `onModuleDestroy` (đóng Redis) trước `beforeApplicationShutdown`. `docker-compose` đặt `stop_grace_period: 20s` cho backend.

## Auth

Hai loại token (ADR-023):
- **Access token** — JWT 15 phút (`JWT_EXPIRES_IN`), trả trong body, frontend chỉ giữ trong memory, gửi bằng header `Authorization: Bearer <accessToken>`.
- **Refresh token** — 7 ngày, **chỉ nằm trong cookie** `refresh_token` (`HttpOnly; SameSite=Lax; Path=/auth`, thêm `Secure` khi production). Không bao giờ có trong body. Mongo chỉ lưu hash (`refresh_tokens`).

Request đặt / gửi cookie phải có `credentials: 'include'` (CORS đã bật `credentials`).

**User response:** `{ id, email, username, displayName, avatarUrl, provider }`.

### POST /auth/register
Body: `{ email, username (3–30, chữ / số / _), displayName (1–20), password (≥ 6) }`.
- `201`: `{ activationRequired: true, emailSent }`, **không** có token / cookie. Tài khoản chưa kích hoạt, link `/login?activate=<token>` (15 phút) được gửi qua email (ADR-048). `emailSent: false` = tài khoản đã tạo nhưng gửi email lỗi → đăng nhập để gửi lại.
- `201` khi backend chưa cấu hình Brevo: `{ accessToken, user }` + `Set-Cookie: refresh_token=…`, tài khoản dùng được ngay.
- `400`: validate sai, email hoặc username đã dùng.

### POST /auth/login
Body: `{ identifier, password, activationToken? }` — `identifier` là email hoặc username; `activationToken` (64 ký tự hex) lấy từ link kích hoạt trong email.
- `201`: `{ accessToken, user }` + `Set-Cookie: refresh_token=…`. Tài khoản chưa kích hoạt mà `activationToken` đúng → kích hoạt luôn.
- `400`: `activationToken` sai định dạng.
- `401`: sai tài khoản / mật khẩu.
- `403`: đúng mật khẩu nhưng tài khoản chưa kích hoạt, và thiếu / sai `activationToken`. Link cũ còn hạn → nhắc mở email; đã hết hạn → tự gửi link mới.

### POST /auth/refresh
Không body; đọc cookie `refresh_token`. Frontend gọi khi tải trang và trước khi access token hết hạn 60 giây.
- `200`: `{ accessToken, user }` + cookie mới (**xoay vòng**: token cũ bị thu hồi, `replacedByTokenHash` trỏ token mới).
- `200` **không có** `Set-Cookie`: token vừa bị xoay vòng trong 10 giây (2 tab / Strict Mode refresh cùng lúc) → chỉ cấp access token, cookie trình duyệt đã là token mới.
- `401`: không có cookie, sai định dạng, không tồn tại, hết hạn, bị thu hồi do đăng xuất, hoặc bị xoay vòng quá 10 giây.

### POST /auth/logout
Không body; đọc cookie `refresh_token`.
- `204`: thu hồi refresh token (nếu có) + xoá cookie. Gọi lại / không có cookie vẫn `204`. Access token đã cấp vẫn dùng được tới khi hết hạn (≤ 15 phút).

### GET /auth/me
Header `Authorization: Bearer <accessToken>` → `200` **Profile**; `401` token sai / hết hạn.

**Profile:** `{ id, email, username, displayName, avatarUrl, providers, hasPassword, createdAt }` — `providers` ⊂ `['local', 'google']`; `hasPassword = providers` có `local` (`false` = tài khoản chỉ dùng Google, chưa đặt mật khẩu). Trước 2026-11-02 endpoint này trả nguyên document Mongo (`_id`, `__v`).

### POST /auth/password
Đổi mật khẩu, hoặc đặt mật khẩu lần đầu cho tài khoản chỉ dùng Google (ADR-027). Header `Authorization: Bearer <accessToken>`; trình duyệt tự gửi kèm cookie `refresh_token` (endpoint nằm dưới `/auth` vì thế).

| Body | Kiểu | Ràng buộc |
|---|---|---|
| currentPassword | string | Bắt buộc khi tài khoản đã có mật khẩu; bỏ trống khi tài khoản chỉ dùng Google |
| newPassword | string | ≥ 6 ký tự (giống đăng ký) |

- `204`: đã đổi. Mọi refresh token khác của user bị thu hồi (thiết bị khác bị đăng xuất trong ≤ 15 phút); phiên có cookie gửi kèm được giữ. Không có cookie → thu hồi hết. Tài khoản Google đặt lần đầu → `providers` có thêm `local`, đăng nhập được bằng mật khẩu.
- `400`: thiếu / sai mật khẩu hiện tại (`Cần nhập mật khẩu hiện tại`, `Mật khẩu hiện tại không đúng`), `newPassword` không hợp lệ. Dùng 400 chứ không 401 — frontend coi 401 là hết phiên.
- `401`: thiếu / sai access token.

### POST /auth/forgot-password
Yêu cầu gửi liên kết đặt lại mật khẩu qua email.

| Body | Kiểu | Ràng buộc |
|---|---|---|
| email | string | email hợp lệ |

- `200`: đã gửi liên kết đến email đăng ký.
- `404`: email chưa được đăng ký (`Email chưa được đăng ký`), không tạo token hoặc gửi mail.
- `400`: email sai định dạng.
- Backend gửi qua Brevo API HTTPS khi `BREVO_API_KEY` và `BREVO_SENDER_EMAIL` được cấu hình.

### POST /auth/reset-password
Đặt mật khẩu mới bằng reset token lấy từ liên kết trong email.

| Body | Kiểu | Ràng buộc |
|---|---|---|
| token | string | 64 ký tự hex |
| newPassword | string | ≥ 6 ký tự |

- `204`: token hợp lệ đã đổi mật khẩu, token reset bị đánh dấu đã dùng, mọi refresh token đăng nhập bị thu hồi. Tài khoản chưa kích hoạt → kích hoạt luôn (đã chứng minh sở hữu email).
- `400`: token sai định dạng / hết hạn / đã dùng; mật khẩu mới không hợp lệ.

Reset token chỉ lưu hash trong Mongo collection `password_reset_tokens`, hết hạn sau 15 phút. Dùng một lần bằng atomic update `{ tokenHash, usedAt: null, expiresAt > now }`.

### POST /auth/validate-reset-password
Frontend gọi ngay khi mở trang reset để xác minh liên kết trước khi hiện form nhập mật khẩu.

Body: `{ token }`.
- `200`: `{ valid: boolean, expiresAt: string | null }`; `expiresAt` là thời điểm ISO 8601. `valid` là `false` nếu token không tồn tại, hết hạn hoặc đã dùng.
- `400`: thiếu token hoặc payload không hợp lệ.

### PATCH /auth/me
Header `Authorization: Bearer <accessToken>`. Body: `{ displayName }` — trim khoảng trắng, 1–20 ký tự.
- `200`: `{ id, email, username, displayName, avatarUrl }` đã cập nhật.
- `400`: tên hiển thị rỗng, quá dài hoặc sai kiểu. `401`: token sai / hết hạn. `404`: tài khoản không còn tồn tại.

### POST /auth/avatar/upload
Tạo presigned URL để tải ảnh đại diện trực tiếp lên Amazon S3.

| Body | Kiểu | Ràng buộc |
|---|---|---|
| originalName | string | 1–255 ký tự |
| mimeType | string | `image/jpeg`, `image/png`, `image/webp` |
| sizeBytes | number | số nguyên 1–5 MiB |

- `200`: `{ fileId, upload: { method: "PUT", url, headers: { "Content-Type": mimeType }, expiresInSeconds: 300 } }`.
- `400`: định dạng hoặc dung lượng không hợp lệ.
- `401`: thiếu/sai access token.

### POST /auth/avatar/:fileId/complete
Xác minh object đã upload bằng `HeadObject`, lưu metadata trong `files`, rồi cập nhật `avatarObjectKey` của user. `avatarUrl` trong response là presigned URL mới; không lưu URL hết hạn vào user document.

- `200`: `{ id, email, username, displayName, avatarUrl }`.
- `400`: `fileId` sai hoặc object chưa upload/metadata không khớp.
- `401`: thiếu/sai access token.
- `404`: file hoặc tài khoản không tồn tại.

Frontend dùng `PUT` đúng URL/MIME/size; bucket private, URL tải ảnh là presigned URL có hạn 15 phút. Mỗi API response có `avatarUrl` sẽ ký URL mới từ `avatarObjectKey` và metadata file; không dùng lại URL đã hết hạn. Avatar Google vẫn dùng URL gốc.

### GET /auth/google, GET /auth/google/callback
Chỉ hoạt động khi có `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`. Callback đặt cookie `refresh_token` rồi chuyển về `<FRONTEND_URL>/auth/callback` **không kèm token trên query** (PROJECT_CONTEXT §16); frontend lấy access token bằng `POST /auth/refresh`.

## Rooms

Mọi endpoint cần header `Authorization: Bearer <accessToken>`. Lỗi validate → 400.
Rời phòng / kick / giải tán: lỗi khi gọi LiveKit **không** đổi mã trả về (vẫn `204`) — chỉ ghi log.

**Room response** (dùng chung cho các endpoint trả về một phòng):
`{ id, name, description, joinCode, ownerId, status, memberCount, createdAt, myRole }` — `myRole` là `HOST` hoặc `MEMBER` của người đang gọi.

### POST /rooms
Tạo phòng. Người tạo thành HOST.

| Body | Kiểu | Ràng buộc |
|---|---|---|
| name | string | bắt buộc, 1–100 ký tự (đã trim) |
| description | string | tuỳ chọn, ≤ 500 ký tự |

Response `201`: room response, `myRole: "HOST"`, `memberCount: 1`.

### POST /rooms/join
Tham gia phòng bằng mã (link `/join/:code` ở frontend gọi cùng API).

| Body | Kiểu | Ràng buộc |
|---|---|---|
| code | string | 8 ký tự A–Z, 2–7 (không phân biệt hoa thường) |

- Response `200` (ADR-042):
  - đã là thành viên → `{ status: "JOINED", room }` (room response);
  - HOST đã mời người này → thành thành viên ngay (transaction), `{ status: "JOINED", room }` với `myRole: "MEMBER"`;
  - còn lại → tạo yêu cầu chờ HOST duyệt, `{ status: "PENDING", room: { id, name } }` (không lộ mã / mô tả). Nhập lại khi đang chờ vẫn `PENDING`, không tạo bản ghi mới, không gia hạn.
- `404`: sai mã **hoặc** phòng đã giải tán (cùng thông báo).
- `409`: phòng đã có 50 yêu cầu chờ duyệt; hoặc (khi đã được mời) phòng đủ 50 thành viên.
- `429`: quá 10 lần/phút mỗi user (Redis `ratelimit:join:{userId}`).

### GET /rooms
Phòng của tôi (chỉ phòng đang hoạt động), mới tham gia trước.

| Query | Kiểu | Mặc định | Ghi chú |
|---|---|---|---|
| page | number | 1 | 1–1000 |
| limit | number | 20 | 1–50 |

Response `200`: `{ items: (RoomResponse & { hasActiveMeeting: boolean })[], page, limit, hasMore }`. `hasActiveMeeting` phản ánh phòng có meeting đang `ACTIVE` hay không.

### GET /rooms/invitations `[phát sinh kỹ thuật]` (ADR-042)
Lời mời vào phòng còn hạn của tôi, chỉ phòng còn hoạt động, mới nhất trước, tối đa 50.
Response `200`: `{ items: [{ roomId, roomName, invitedByName, createdAt }] }`.

### GET /rooms/search?q=... `[phát sinh kỹ thuật]`
Tìm phòng trong các phòng user là thành viên.

| Query | Kiểu | Ràng buộc |
|---|---|---|
| q | string | trim, 1–100 ký tự |

Response `200`: `{ rooms: [{ id, name }] }`; tối đa 5 kết quả, tìm không phân biệt hoa/thường theo chuỗi con.

### GET /rooms/:roomId
Chi tiết phòng. Quyền: thành viên. Mọi thành viên đều thấy `joinCode` để chia sẻ.
Response `200`: room response. `404` phòng không tồn tại / đã giải tán; `403` không phải thành viên.

### PATCH /rooms/:roomId
Sửa phòng. Quyền: HOST.

| Body | Kiểu | Ràng buộc |
|---|---|---|
| name | string | tuỳ chọn, 1–100 ký tự (đã trim), không nhận `null` |
| description | string | tuỳ chọn, ≤ 500 ký tự, không nhận `null` (gửi `""` để xoá mô tả) |

Phải có ít nhất 1 field (không thì `400`). `403` nếu không phải HOST. Response `200`: room response.

### GET /rooms/:roomId/members
Danh sách thành viên, HOST đứng đầu rồi theo thời gian vào phòng. Quyền: thành viên.
Response `200`: `[{ userId, email, displayName, avatarUrl, role, joinedAt }]`. Với avatar S3, `avatarUrl` được ký mới trong response và sống 15 phút.

### GET /rooms/:roomId/members/search?q=...
Tìm user theo tiền tố email hoặc username để HOST chọn mời vào phòng. Chỉ trả tối đa 10 kết quả và loại user đã là thành viên.

| Query | Kiểu | Ràng buộc |
|---|---|---|
| q | string | trim, 2–100 ký tự |

- Response `200`: `[{ id, email, username, displayName, avatarUrl }]`. Với avatar S3, `avatarUrl` được ký mới trong response và sống 15 phút.
- `400`: query không hợp lệ. `403`: không phải HOST.

### Yêu cầu vào phòng & lời mời `[phát sinh kỹ thuật]` (ADR-042)
Bỏ `POST /rooms/:roomId/members` (thêm thẳng). Bản ghi chờ nằm ở `room_requests`, hết hạn sau 3 ngày. Duyệt / chấp nhận chạy trong Mongo transaction, giới hạn 50 thành viên / phòng. `roomId` / `userId` sai định dạng → `400`. "Không còn" (`404`) = đã bị xử lý ở nơi khác hoặc đã hết hạn.

#### POST /rooms/:roomId/invitations
HOST mời một người **đã có tài khoản** bằng email. Quyền: HOST.

| Body | Kiểu | Ràng buộc |
|---|---|---|
| email | string | email hợp lệ; tự trim + chữ thường |

- Response `201`: `{ status: "INVITED" }`; hoặc `{ status: "JOINED" }` nếu người đó đang xin vào (hai bên đã đồng ý → duyệt luôn).
- `400`: email sai định dạng. `403`: không phải HOST. `404`: email chưa đăng ký tài khoản.
- `409`: người đó đã ở trong phòng · đã mời, đang chờ chấp nhận · phòng đã có 50 lời mời chờ · (khi duyệt luôn) phòng đủ 50 thành viên.

#### GET /rooms/:roomId/requests
HOST xem yêu cầu vào phòng + lời mời đang chờ, mới nhất trước. Quyền: HOST.
Response `200`: `{ items: [{ userId, type, displayName, email, avatarUrl, createdAt }] }`, `type` ∈ `REQUEST` · `INVITE`. `403`: không phải HOST.

#### POST /rooms/:roomId/requests/:userId/approve
HOST duyệt yêu cầu vào phòng. Quyền: HOST.
- Response `204`.
- `403`: không phải HOST. `404`: không còn yêu cầu. `409`: phòng đủ 50 thành viên / phòng không còn hoạt động (yêu cầu được giữ nguyên).

#### DELETE /rooms/:roomId/requests/:userId
HOST từ chối yêu cầu **hoặc** hủy lời mời đã gửi. Quyền: HOST.
- Response `204`. `403`: không phải HOST. `404`: không còn bản ghi.

#### POST /rooms/:roomId/invitations/accept
Người được mời chấp nhận. Quyền: chính người được mời.
- Response `200`: `{ room }` (room response, `myRole: "MEMBER"`).
- `404`: không có lời mời (đã hủy / hết hạn). `409`: phòng đủ 50 thành viên / không còn hoạt động.

#### DELETE /rooms/:roomId/invitations/me
Người được mời từ chối. Response `204`. `404`: không có lời mời.

### DELETE /rooms/:roomId/members/me
Tự rời phòng. Quyền: thành viên không phải HOST.
- Response `204`.
- `400`: HOST gọi — HOST không rời được, chỉ giải tán (ADR-020).
- Đang ở trong buổi học → bị đưa ra khỏi cuộc gọi.

### DELETE /rooms/:roomId/members/:userId
Kick thành viên (xoá khỏi phòng, người đó nhập lại mã vẫn vào được — ADR-020). Quyền: HOST.
- Response `204`.
- `400`: `userId` sai định dạng, hoặc tự kick chính mình.
- `403`: không phải HOST. `404`: người đó không có trong phòng.
- Người bị kick đang ở trong buổi học → bị đưa ra khỏi cuộc gọi; vào lại bằng token cũ cũng bị đưa ra (webhook kiểm thành viên).

### POST /rooms/:roomId/dissolve
Giải tán phòng: `status = DISSOLVED`, `dissolvedAt = now`. Quyền: HOST.
- Response `204`.
- `403`: không phải HOST.
- Sau khi giải tán: mọi endpoint theo `roomId` trả `404`, join bằng mã trả `404`. `room_members` được giữ làm lịch sử.
- Buổi học đang diễn ra kết thúc với `ROOM_DISSOLVED`, mọi người bị ngắt khỏi cuộc gọi.

## Meetings

Mọi endpoint REST cần header `Authorization: Bearer <accessToken>`. `roomId` / `meetingId` sai định dạng → `400`. Không gọi được LiveKit → `502` "Không kết nối được máy chủ media" (không đổi trạng thái gì).

**Meeting response** `{ id, roomId, title, status, createdBy, startedAt, endedAt, endReason, peakParticipants, totalParticipants, messageCount, durationSeconds }`. Trường `status` nhận `ACTIVE` hoặc `ENDED`. Trường `endReason` nhận `HOST_ENDED`, `HOST_TIMEOUT` (HOST rời quá hạn khi còn thành viên), `AUTO_EMPTY` (phòng trống hoặc media server dừng), `ROOM_DISSOLVED` hoặc `null`.

Backend dùng `MEETING_AUTO_END_AFTER_MIN` cho cả hạn chờ HOST và phòng trống. Staging đặt 1 phút. Chỉ việc kết nối lại thành công trước hạn mới huỷ đếm ngược. Gọi API lấy token chưa đủ.

### POST /rooms/:roomId/meetings
Bắt đầu buổi học. Quyền: HOST.

| Body | Kiểu | Ràng buộc |
|---|---|---|
| title | string | bắt buộc, 1–100 ký tự (đã trim) — HOST bỏ trống thì frontend gửi "Buổi học dd/MM HH:mm" (giờ lúc bấm) |

- Response `201`: meeting response (`status: ACTIVE`).
- `403`: không phải HOST. `404`: phòng không tồn tại / đã giải tán.
- `409`: phòng đang có buổi học diễn ra. Meeting cũ còn ACTIVE trong DB nhưng room LiveKit đã đóng → tự chốt meeting cũ (`AUTO_EMPTY`) rồi tạo mới, không trả 409.

### GET /rooms/:roomId/meetings
Lịch sử buổi học, mới nhất trước (buổi đang diễn ra đứng đầu). Quyền: thành viên.

| Query | Kiểu | Mặc định | Ghi chú |
|---|---|---|---|
| page | number | 1 | 1–1000 |
| limit | number | 20 | 1–50 |

Response `200`: `{ items: (MeetingResponse & { hasWhiteboard: boolean; whiteboardLastPersistedAt: string | null; onlineParticipants: number })[], page, limit, hasMore }`. `hasWhiteboard` chỉ true khi snapshot có ít nhất một element hiển thị (`elementCount > 0`); `whiteboardLastPersistedAt` là thời điểm snapshot được lưu gần nhất, hoặc `null` nếu chưa có. `onlineParticipants` là số người đang ở trong buổi học, đếm từ set Redis `presence:{meetingId}` (chỉ meeting `ACTIVE`; meeting `ENDED` → `0`). Khi có người vào / rời buổi học server gửi `room:changed`, client gọi lại API này để lấy số mới. `[phát sinh kỹ thuật]` — `totalParticipants` chỉ được ghi khi buổi học kết thúc nên không dùng để hiện số người đang họp được.

### GET /meetings/me/stats
[phát sinh kỹ thuật] Thống kê các cuộc họp user đã tham gia trong tuần lịch hiện tại (Thứ Hai–Chủ Nhật, giờ Việt Nam). Chỉ tính meeting đã kết thúc; tổng thời gian là thời lượng tham gia của user đó.
- Response `200`: `{ meetingCount, totalDurationSeconds }`.

### GET /meetings/me/stats/all-time
[phát sinh kỹ thuật] Thống kê tích lũy các cuộc họp user đã tham gia. Chỉ tính meeting đã kết thúc; tổng thời gian là thời lượng tham gia của user đó.
- Response `200`: `{ meetingCount, totalDurationSeconds }`.

### POST /meetings/:meetingId/join
Vào buổi học — cấp token LiveKit mới mỗi lần gọi. Quyền: thành viên phòng của meeting.

- Response `200`: `{ token, livekitUrl, myRole, meeting }` — `livekitUrl` là địa chỉ LiveKit cho trình duyệt (dev `ws://localhost:7880`); token: `identity = userId`, `name = displayName`, `room = meetingId`, mọi thành viên cùng quyền publish + subscribe, **không** gửi data qua LiveKit (`canPublishData: false`), hạn `LIVEKIT_TOKEN_TTL_HOURS` giờ.
- `403`: không phải thành viên. `404`: meeting không tồn tại / phòng đã giải tán.
- `409`: buổi học đã kết thúc (kể cả khi DB còn ACTIVE nhưng room LiveKit đã đóng — tự chốt meeting).

### POST /meetings/:meetingId/end
Kết thúc buổi học cho mọi người: chốt `ENDED` (`HOST_ENDED`), đóng room LiveKit → mọi người bị ngắt. Quyền: HOST.
- Response `204`. **Idempotent**: buổi đã kết thúc vẫn trả `204` (không ghi đè `endedAt`) — dùng được khi meeting bị kẹt.
- `403`: không phải HOST. `404`: meeting không tồn tại. `502`: không đóng được room LiveKit — bấm lại.

### GET /meetings/:meetingId/whiteboard
Xem lại bảng vẽ của buổi **đã kết thúc** (đề cương §5.8), chỉ để xem. Quyền: mọi thành viên phòng. Frontend: trang `/meetings/:meetingId/board`, Excalidraw `viewModeEnabled`.
- Response `200`: `{ meetingId, elements[], elementCount, lastPersistedAt }` — `elements` là element Excalidraw còn hiển thị (giải nén từ `whiteboards.elementsGzip`, không gồm tombstone). Buổi không ai vẽ → `elements: []`, `lastPersistedAt: null`.
- `400`: `meetingId` sai định dạng. `401`: chưa đăng nhập. `403`: không phải thành viên phòng. `404`: meeting không tồn tại. `409`: buổi học chưa kết thúc (bảng live đi qua `meeting:join`).

### Lịch hẹn họp `[phát triển thêm]` (ADR-046)
Lịch không tạo meeting, không tạo room LiveKit; hẹn / huỷ / nhắc trước 15 phút gửi chuông thông báo (mục Notifications). Đến giờ HOST vẫn bắt đầu bằng `POST /rooms/:roomId/meetings`. Spec: `docs/task/meeting/meeting-schedule-spec-plan.md`.

**Schedule response** `{ id, roomId, roomName, memberCount, title, scheduledAt, endsAt, durationMinutes, createdBy }`. Thời gian là ISO UTC. "Chưa kết thúc" nghĩa là `endsAt > now`.

#### POST /rooms/:roomId/schedules
Hẹn lịch. Quyền: HOST (`MANAGE_MEETING`).

| Body | Kiểu | Ràng buộc |
|---|---|---|
| title | string | bắt buộc, 1–100 ký tự (đã trim) |
| scheduledAt | string | ISO 8601, phải ở tương lai |
| durationMinutes | number | số nguyên 15–240 |

- Response `201`: schedule response.
- `400`: body sai / giờ bắt đầu đã qua. `403`: không phải HOST. `404`: phòng không tồn tại / đã giải tán.

#### GET /rooms/:roomId/schedules
Lịch chưa kết thúc của phòng, sớm nhất trước, tối đa 20. Quyền: thành viên.
- Response `200`: `{ items: Schedule[] }`.

#### GET /schedules/upcoming
Lịch chưa kết thúc ở mọi phòng còn hoạt động mà user là thành viên, sớm nhất trước, tối đa 5 (mục "Cuộc họp sắp tới" ở dashboard).
- Response `200`: `{ items: Schedule[] }`.

#### DELETE /schedules/:scheduleId
Huỷ lịch (xoá cứng). Quyền: HOST của phòng chứa lịch.
- Response `204`. `400`: `scheduleId` sai định dạng. `403`: không phải HOST. `404`: lịch không tồn tại.

### POST /webhooks/livekit
Webhook của LiveKit (không dành cho client). Không dùng JWT — xác thực bằng chữ ký: header `Authorization` là JWT chứa sha256 của raw body; `Content-Type: application/webhook+json`.

| Mã | Khi nào |
|---|---|
| `200` | xử lý xong, **hoặc** bỏ qua có chủ đích: room không phải meeting (room tạo bằng `lk`), identity không phải userId (bot load-test), không có meeting, event không quan tâm, người không còn là thành viên (đã bị đưa ra khỏi room) |
| `401` | sai / thiếu chữ ký |
| `500` | lỗi bất ngờ (Mongo, Redis, LiveKit API) → LiveKit gửi lại; mọi bước idempotent |

Event xử lý: `participant_joined` (ghi session theo `sid`, presence, `$max` peak; không còn là thành viên / meeting đã kết thúc → `removeParticipant`), `participant_left` + `participant_connection_aborted` (đóng session theo `sid`), `room_finished` (chốt meeting `AUTO_EMPTY` / `ROOM_DISSOLVED` — ADR-022).

## Chat

### GET /rooms/:roomId/messages
Lấy lịch sử chat của room, mới nhất trước.

Header: `Authorization: Bearer <accessToken>`.

| Query | Kiểu | Mặc định | Ghi chú |
|---|---|---|---|
| before | messageId | — | cursor: lấy tin cũ hơn tin này |
| limit | number | 50 | tối đa 100 |
| meetingId | ObjectId | — | có thì chỉ lấy tin của meeting đó; Meeting phải thuộc room |
| around | messageId | — | lấy tối đa `limit` tin quanh tin này để mở từ kết quả tìm kiếm; không dùng chung với `before` |
| kind | `image` \| `file` \| `link` | — | `[phát triển thêm]` (ADR-047) tab Tài liệu: `image` = tin có file ảnh, `file` = tin có file không phải ảnh (chỉ file đã upload xong), `link` = tin có `http://` / `https://` trong nội dung |
| q | string | — | 1–100 ký tự (trim), tìm theo tên file, không phân biệt hoa thường. Chỉ dùng với `kind=image\|file`, khác → `400` |

Quyền: thành viên room.
Response: `{ items: [{ id, roomId, meetingId, meetingTitle?, senderId, senderName, type, content, fileId, file, createdAt }], nextCursor }`. `file` là metadata `{ id, originalName, mimeType, sizeBytes }` hoặc `null`; response không chứa object key hay URL tải xuống.

### GET /rooms/:roomId/messages/search `[phát sinh kỹ thuật]`
Tìm nội dung tin nhắn trong toàn bộ lịch sử Room. Tìm chuỗi con, không phân biệt hoa/thường; không tìm tên file hoặc metadata đính kèm.

| Query | Kiểu | Mặc định | Ghi chú |
|---|---|---|---|
| q | string | bắt buộc | trim, 1–100 ký tự |
| scope | `all` \| `room` \| `meeting` | `all` | lọc tất cả tin, tin chat phòng không gắn meeting, hoặc tin được gửi trong meeting |
| before | messageId | — | cursor để lấy trang kết quả cũ hơn |
| limit | number | 20 | tối đa 50 |

Quyền: thành viên Room. Kết quả mới nhất trước, chỉ trả `id`, `senderName`, `content`, `createdAt`; `nextCursor` dùng để tải thêm kết quả. Gửi `around=<id>` tới `GET /rooms/:roomId/messages` để tải tin nhắn và ngữ cảnh quanh một kết quả.

### POST /rooms/:roomId/uploads
Cấp quyền PUT file trực tiếp lên Object Storage; không gửi nội dung file qua Backend.

Header: `Authorization: Bearer <accessToken>`.

```json
{
  "originalName": "lecture.pdf",
  "mimeType": "application/pdf",
  "sizeBytes": 123456,
  "meetingId": "665e..."
}
```

`meetingId` tuỳ chọn; nếu gửi, Backend kiểm tra Meeting đang ACTIVE, thuộc room và user đang có mặt trong Meeting. MIME và phần mở rộng phải khớp danh sách hỗ trợ: JPEG, PNG, WebP, GIF, PDF, TXT, CSV, DOC/DOCX, XLS/XLSX, PPT/PPTX. Dung lượng 1 byte–20 MiB.

Response `201`:

```json
{
  "file": { "id": "665f...", "originalName": "lecture.pdf", "mimeType": "application/pdf", "sizeBytes": 123456, "status": "PENDING" },
  "upload": { "method": "PUT", "url": "https://storage.example/...", "headers": { "Content-Type": "application/pdf" }, "expiresInSeconds": 300 }
}
```

Frontend dùng `fetch(upload.url, { method: "PUT", headers: upload.headers, body: file })`. Không tự đặt `Content-Length`; trình duyệt lấy kích thước từ `File`. URL chỉ dùng được với đúng MIME/size đã ký. Bucket cần CORS cho origin Frontend và method `PUT`.

### POST /rooms/:roomId/uploads/:fileId/complete
Gọi sau khi PUT thành công. Backend dùng `HeadObject` kiểm tra object tồn tại, dung lượng/MIME khớp rồi chuyển metadata từ `PENDING` sang `READY`. Chỉ file `READY` mới được đính kèm hoặc tải xuống. Retry endpoint này là idempotent.

Response `200`: `{ id, originalName, mimeType, sizeBytes, status: "READY" }`.

### GET /rooms/:roomId/files/:fileId/download-url
Kiểm tra thành viên Room và cấp presigned GET URL sống 15 phút cho file `READY`.

Query tuỳ chọn `download=1` `[phát sinh kỹ thuật]` (2026-12-23): ký URL dạng attachment cho mọi loại file — dùng cho nút tải xuống, vì thuộc tính `download` của `<a>` bị trình duyệt bỏ qua với link khác origin (S3). Giá trị khác `1` → `400`.

Response `200`: `{ url, expiresInSeconds: 900 }`. Không có `download=1`: ảnh ký inline (để xem trước), loại file khác attachment. Bucket luôn private.

### Socket.IO chat
Kết nối namespace `/meeting` với `transports: ["websocket"]` và JWT trong `auth.token` (không truyền token trong query). Gửi `room:subscribe { roomId }` trước khi nhận chat; Backend chỉ join socket sau khi xác thực JWT và kiểm tra thành viên Room.

`chat:send` nhận `{ roomId, clientMsgId, content?, fileId?, meetingId? }`. Phải có `content` hoặc `fileId`; `clientMsgId` là UUID để chống tạo trùng khi reconnect. Khi gửi file, upload và gọi `complete` trước; tin nhắn có `type: "FILE"`, ảnh nhận biết bằng `file.mimeType`. Backend kiểm lại quyền Room, quyền Meeting, quyền sở hữu file và trạng thái `READY` trước khi ghi Mongo.

Sau khi lưu thành công, server phát đúng một `chat:new` vào `room:{roomId}`:

```json
{
  "v": 1, "seq": 12, "ts": "2026-10-27T07:00:00.000Z",
  "actorId": "665f...", "roomId": "665d...", "meetingId": null,
  "data": { "message": { "id": "665f...", "type": "FILE", "fileId": "665a...", "file": { "id": "665a...", "originalName": "lecture.pdf", "mimeType": "application/pdf", "sizeBytes": 123456 } } }
}
```

`meetingId` được Backend kiểm tra rồi mới lưu; tin nhắn vẫn thuộc luồng Room. Client lọc theo `meetingId` để hiển thị khung chat Meeting. Sự kiện chỉ mang nội dung tin nhắn và metadata, không mang bytes hay URL tải file. Lỗi quyền/validate phát qua event `error` `{ statusCode, error, message }`.
Khi thành viên rời/bị kick hoặc Room giải tán, server phát `room:access_revoked` (envelope chuẩn, `data.reason` là `LEFT`, `KICKED` hoặc `DISSOLVED`) tới kênh `user:{id}`: rời/kick gửi cho người đó, giải tán gửi cho mọi thành viên. Sau đó server buộc các socket trên mọi Backend instance rời cả `room:{roomId}` lẫn `room-page:{roomId}` qua Redis Adapter. Trang phòng hiện lý do rồi chuyển về `/rooms`.

#### `chat:typing` `[phát sinh kỹ thuật]`
Chỉ dành cho Room Chat. Client gửi `{ roomId, isTyping }` khi bắt đầu/dừng nhập. Backend validate payload, quyền thành viên và socket đã subscribe `room:{roomId}`; sau đó phát envelope `seq: null`, `data: { displayName, isTyping }` ở chế độ volatile đến các socket khác trong room. Không lưu Mongo/Redis. Client tự hết hạn trạng thái sau 5 giây nếu mất event dừng.

#### Ghim tin nhắn: `chat:pin` / `chat:pins_changed` `[phát sinh kỹ thuật]` (ADR-045)
Không có REST. Client → Server `chat:pin { roomId, messageId, pinned }` (`pinned: true` ghim, `false` bỏ ghim). Backend validate payload, chỉ HOST (`RoomAction.PIN_MESSAGE`), tin phải thuộc Room và chưa xoá; tối đa **3** tin / Room — tin thứ 4 trả `error` `{ statusCode: 400, message: "Tối đa 3 tin nhắn được ghim" }`. Ghim lại tin đã ghim / bỏ ghim tin chưa ghim: không lỗi, không phát gì.

Server → Client `chat:pins_changed`: envelope `seq: null`, `meetingId: null`, `data: { items: Message[] }` — **toàn bộ** danh sách ghim (mới ghim trước, cùng dạng `message` của `chat:new`). Gửi:
- riêng socket vừa `room:subscribe` thành công (kể cả reconnect) → client không cần tải danh sách bằng REST;
- tới `room:{roomId}` sau mỗi lần ghim / bỏ ghim có thay đổi.

Client thay nguyên danh sách. Meeting Chat bỏ qua event này.


#### `room:changed` `[phát sinh kỹ thuật]` (ADR-040)
Server → Client, envelope `seq: null`, `meetingId: null`, `data: {}`; `actorId` là người thao tác, hoặc `null` khi hệ thống tự kết thúc buổi học. Gửi tới `user:{id}` của mọi thành viên hiện tại — và của người liên quan chưa là thành viên (người xin vào / được mời, ADR-042) — (socket tự ở kênh này khi kết nối, không cần subscribe), sau khi ghi DB xong (sau commit transaction), khi:

| Thao tác | REST |
|---|---|
| Sửa tên / mô tả phòng | `PATCH /rooms/:roomId` |
| Có thành viên mới: HOST duyệt / người được mời chấp nhận / nhập mã khi đã được mời (người mới cũng nhận) | `POST .../requests/:userId/approve`, `POST .../invitations/accept`, `POST /rooms/:roomId/invitations` (JOINED), `POST /rooms/join` (JOINED) |
| Có yêu cầu vào phòng (chỉ HOST nhận) · lời mời bị từ chối (chỉ HOST) | `POST /rooms/join` (PENDING), `DELETE .../invitations/me` |
| HOST mời / từ chối yêu cầu / hủy lời mời (chỉ người liên quan nhận — chưa là thành viên) | `POST /rooms/:roomId/invitations`, `DELETE .../requests/:userId` |
| Kick / tự rời (gửi cho thành viên còn lại) | `DELETE /rooms/:roomId/members/:userId`, `DELETE /rooms/:roomId/members/me` |
| Bắt đầu buổi học | `POST /rooms/:roomId/meetings` |
| Kết thúc buổi học (HOST hoặc webhook LiveKit; không gửi khi giải tán phòng) | `POST /meetings/:meetingId/end`, webhook |
| Có người vào / rời buổi học — chỉ khi presence Redis thật sự đổi (`SADD` / `SREM` trả 1; webhook gửi lại, tab thứ 2 không gửi). `actorId: null`. Để trang phòng cập nhật `onlineParticipants` `[phát sinh kỹ thuật]` | webhook `participant_joined` / `participant_left` |

Event không mang dữ liệu: client gọi lại REST (trang phòng: phòng + thành viên + buổi học; `/rooms`: danh sách phòng; dashboard: danh sách phòng + thống kê tuần). Lỗi khi phát chỉ ghi log, không làm REST thất bại.

#### Room-page presence `[phát sinh kỹ thuật]`
Trang phòng dùng kết nối Socket.IO riêng, không dùng kênh chat hay `meeting:join` để xác định presence. Các event chỉ phản ánh user đang mở trang phòng; chúng không cập nhật attendance của Meeting (attendance vẫn do webhook LiveKit quyết định).

| Client → Server | Payload | Xử lý |
|---|---|---|
| `room:presence:subscribe` | `{ roomId }` | Kiểm tra thành viên, join `room-page:{roomId}`, trả snapshot |
| `room:presence:heartbeat` | `{ roomId }` | Kiểm tra quyền và gia hạn TTL; chỉ hợp lệ sau subscribe |
| `room:presence:unsubscribe` | `{ roomId }` | Rời kênh; chỉ báo offline khi user không còn socket trang phòng nào |

| Server → Client | `data` | Gửi tới |
|---|---|---|
| `room:presence_snapshot` | `{ onlineUserIds[] }`, `seq: null` | Riêng socket vừa subscribe |
| `room:presence_changed` | `{ userId, online }`, `seq: null` | `room-page:{roomId}` trừ socket gửi |

Heartbeat mỗi 20 giây gia hạn TTL 60 giây cho user trong Redis. Snapshot loại bỏ user có TTL hết hạn; khi disconnect/unsubscribe, chỉ socket cuối cùng của user mới xoá trạng thái online. Reconnect subscribe lại để lấy snapshot mới. `room:access_revoked` làm client đóng presence socket; server cũng tự đưa socket của người bị thu hồi ra khỏi `room-page:{roomId}`.

### Socket.IO whiteboard
Cùng namespace `/meeting`. Spec: `docs/task/whiteboard/whiteboard_sync_spec.md` §3.

| Client → Server | Payload | Lỗi (`error`) |
|---|---|---|
| `meeting:join` | `{ meetingId }` | 400 sai định dạng · 404 không có meeting · 403 không phải thành viên · 409 meeting đã kết thúc |
| `meeting:leave` | `{ meetingId }` | 400 |
| `wb:ops` | `{ meetingId, elements[] }` — 1–100 element, ≤ 512 KB; mỗi element có `id`, `type` (rectangle, diamond, ellipse, arrow, line, freedraw, text, frame), `version` ≥ 1, `versionNonce`, `isDeleted` | 400 sai / trùng `id` trong batch / vượt 5.000 đối tượng · 403 chưa join · 409 buổi học đã kết thúc |
| `wb:pointer` | `{ meetingId, x, y, tool, button }` — x, y ±1e7; `tool` ∈ `pointer` · `laser`; `button` ∈ `down` · `up` | 400 · 403 |
| `meeting:reaction` | `{ meetingId, emoji }` — `emoji` ∈ 👍 👏 😂 ❤️ 🎉 😮 | 400 · 403 chưa join · 429 quá 5 lần / 10 s |
| `meeting:hand` | `{ meetingId, raised: boolean }` — chỉ giơ / hạ tay của chính mình | 400 · 403 chưa join · 429 quá 5 lần / 10 s |

| Server → Client | `data` | Gửi tới |
|---|---|---|
| `meeting:snapshot` | `{ elements[], raisedHands[] }` (gồm tombstone; `raisedHands` = userId đang giơ tay), `seq` hiện tại hoặc `null` | riêng socket vừa join |
| `wb:ops` | `{ elements[] }` — chỉ element thắng LWW | kênh `meeting:{id}` trừ người gửi |
| `wb:pointer` | `{ userId, displayName, x, y, tool, button }`, `seq: null`, volatile | kênh `meeting:{id}` trừ người gửi |
| `meeting:reaction` | `{ userId, displayName, emoji }`, `seq: null`, volatile, không lưu | kênh `meeting:{id}` kể cả người gửi |
| `meeting:hand` | `{ userId, raised }`, `seq: null` | kênh `meeting:{id}` kể cả người gửi; `meeting:leave` tự hạ tay (mất kết nối thì không) |

Kick / rời phòng / meeting kết thúc → server ép socket rời kênh `meeting:{id}` trên mọi instance; `wb:*` sau đó trả 403.

### Socket.IO AI
Cùng namespace `/meeting`, cùng kết nối whiteboard (socket phải đã `meeting:join`). Spec: `docs/task/AI/ai_module_spec.md` §3.

| Client → Server | Payload | Lỗi (`error`) |
|---|---|---|
| `ai:generate` | `{ meetingId, requestId, prompt, kind }` — `requestId` khớp `^[A-Za-z0-9-]{8,64}$` (client dùng `crypto.randomUUID()`), `prompt` 3–1000 ký tự sau khi cắt khoảng trắng, `kind` ∈ `FLOWCHART` · `MINDMAP` · `DIAGRAM` | 400 sai payload · 403 chưa join meeting |

| Server → Client | `data` | Gửi tới |
|---|---|---|
| `ai:result` | `{ requestId, diagram: { nodes[], edges[] } }` — node: `id, label, shape, x, y, width, height`; cạnh: `from, to, label?, points[]` | riêng socket gửi yêu cầu |
| `ai:status` | `{ requestId, status: 'failed', code, message }` — `code` ∈ `RATE_LIMITED` · `TIMEOUT` · `INVALID_OUTPUT` · `PROVIDER_ERROR` | riêng socket gửi yêu cầu |

Envelope `seq: null`. Sơ đồ tới thành viên khác qua `wb:ops` sau khi trình duyệt người yêu cầu chèn vào bảng. Giới hạn: 5 lượt/người/phút, 20 lượt/meeting/giờ; cả hệ thống 12 lần gọi Gemini/phút, 450/ngày.

### Cấu hình Object Storage
Tạo bucket Amazon S3 riêng và đặt `AWS_REGION` cùng `S3_BUCKET` trong `backend/.env` (giá trị thật phụ thuộc AWS account; không dùng các placeholder trong `.env.example`). Bucket phải private. Adapter dùng AWS SDK for JavaScript v3 với credential provider chain mặc định; không cấu hình endpoint hay key/secret trong source.

- **Development:** khi chạy bằng Compose, đặt `AWS_ACCESS_KEY_ID` và `AWS_SECRET_ACCESS_KEY` (cùng `AWS_SESSION_TOKEN` nếu là credentials tạm thời) trong file `.env` ở root repo; Compose chỉ chuyển chúng vào container Backend, không chuyển sang LiveKit. File `.env` bị gitignore, không commit. Chỉ dùng credentials giới hạn quyền trong bucket test.
- **Production trên AWS:** ưu tiên IAM Role/Task Role gắn với workload, không truyền access key tĩnh. Cấp tối thiểu `s3:PutObject` và `s3:GetObject` trên `arn:aws:s3:::<bucket>/chat/*`; avatar lưu dưới prefix `chat/avatars/*`, cùng bucket policy này. Không cấp quyền public hoặc `ListBucket` nếu không cần.
- Cấu hình CORS của bucket cho đúng Frontend origin, methods `PUT` và `GET`, allowed header `Content-Type`. Ví dụ development dùng `http://localhost:3000`; production thay bằng origin HTTPS thực tế. Không bật public access.

Docker Compose không khởi chạy dịch vụ lưu trữ local; Backend gọi Amazon S3 trực tiếp. File đã upload vào MinIO trước đây không tự được sao chép sang S3, và dữ liệu/bucket cũ không bị xóa bởi thay đổi này. Nếu có file cần giữ, phải lập kế hoạch copy sang bucket S3 và cập nhật metadata trước khi ngừng nguồn cũ.

### Tích hợp Frontend nhanh
Frontend hiện cần `socket.io-client` để kết nối (chưa thêm dependency ở task Backend này). Dùng access token đang giữ trong memory:

```ts
const socket = io(`${API_URL}/meeting`, {
  transports: ['websocket'],
  auth: { token: accessToken },
});
socket.emit('room:subscribe', { roomId });
socket.on('chat:new', ({ data }) => addMessage(data.message));
socket.on('room:access_revoked', () => leaveRoomView());
```

Khi gửi file: gọi API tạo upload → PUT `File` vào `upload.url` với `upload.headers` → gọi API `complete` → gửi `chat:send` kèm `fileId` và `clientMsgId: crypto.randomUUID()`. Khi render ảnh/tải file, gọi `download-url` theo `fileId` rồi dùng `url` trả về; URL hết hạn sau 15 phút nên chỉ yêu cầu khi cần hiển thị/tải.

## Notifications `[phát sinh kỹ thuật]` (ADR-041)

Chuông thông báo, lưu ở Redis (không có collection Mongo). Header `Authorization: Bearer <accessToken>`; chỉ đọc thông báo của chính mình (userId lấy từ JWT). Không có body / query.

### GET /notifications
`200 { items: { id, type, roomId, text, createdAt }[], unreadCount }`, mới nhất trước, tối đa 20. `type` ∈ `MEETING_STARTED` · `KICKED` · `ROOM_DISSOLVED` · `JOIN_REQUESTED` · `JOIN_APPROVED` · `JOIN_DECLINED` · `INVITED` · `INVITE_ACCEPTED` · `MEETING_SCHEDULED` · `MEETING_SCHEDULE_CANCELLED` · `MEETING_REMINDER` (`shared/enums.ts`; `MEMBER_ADDED` / `MEMBER_JOINED` đã bỏ theo ADR-042, thông báo cũ còn trong Redis vẫn hiện vì đã lưu sẵn `text`). `unreadCount` là số thông báo tạo sau lần đọc cuối. Thông báo được giữ 7 ngày kể từ thông báo mới nhất. `401` khi không có token.

### POST /notifications/read
`204`: đánh dấu mọi thông báo hiện có là đã đọc. Frontend gọi khi mở chuông.

### Socket.IO `notification:new`
Envelope `seq: null`, `meetingId: null`, `data: { notification }`. Gửi tới `user:{id}` của người nhận (socket tự ở kênh này khi kết nối). Người offline không nhận event, nhưng thông báo đã nằm trong Redis nên mở web là `GET /notifications` thấy. Client tải lại danh sách mỗi lần socket kết nối, kể cả kết nối lại sau khi mất mạng.

| Khi | Ai nhận (trừ người thực hiện) |
|---|---|
| `POST /rooms/:roomId/meetings` | mọi thành viên — `MEETING_STARTED` |
| `POST /rooms/join` (tạo yêu cầu mới) | HOST — `JOIN_REQUESTED` |
| `POST .../requests/:userId/approve`, hoặc HOST mời người đang xin vào | người xin vào — `JOIN_APPROVED` |
| `DELETE .../requests/:userId` (từ chối yêu cầu) | người xin vào — `JOIN_DECLINED` |
| `POST /rooms/:roomId/invitations` (tạo lời mời) | người được mời — `INVITED` |
| `POST .../invitations/accept`, hoặc nhập mã khi đã được mời | HOST đã mời — `INVITE_ACCEPTED` |
| `DELETE /rooms/:roomId/members/:userId` | người bị kick — `KICKED` |
| `POST /rooms/:roomId/dissolve` | mọi thành viên — `ROOM_DISSOLVED` |
| `POST /rooms/:roomId/schedules` | mọi thành viên — `MEETING_SCHEDULED` `[phát triển thêm]` (ADR-046) |
| `DELETE /schedules/:scheduleId` | mọi thành viên — `MEETING_SCHEDULE_CANCELLED` `[phát triển thêm]` |
| Job mỗi phút: lịch bắt đầu trong 15 phút tới | mọi thành viên **kể cả HOST** — `MEETING_REMINDER` `[phát triển thêm]` |

Lỗi khi lưu hoặc phát thông báo chỉ ghi log, không làm REST gốc thất bại.
