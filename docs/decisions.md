# Architecture Decision Records

Trạng thái: tất cả **[CONFIRMED]** trừ khi ghi khác. Không quay lại các alternative đã loại.

---

## ADR-001 — Room ≠ Meeting, Whiteboard 1–1 Meeting
**Decision:** `Room` lâu dài (join code + link), chứa nhiều `Meeting` (phiên học). `Whiteboard` thuộc Meeting, quan hệ 1–1, meeting mới có thể `cloneFrom: previousMeetingId`. Một whiteboard = một canvas vô hạn, không có page/tab.
**Reason:** Đúng nghiệp vụ "một phòng học nhiều buổi", giữ được lịch sử meeting.
**Alternatives:** gộp Room = Meeting; whiteboard thuộc Room.
**Rejected because:** gộp thì không biểu diễn được nhiều phiên; whiteboard thuộc Room thì không review được từng buổi.
**Status:** CONFIRMED. Đổi = sửa schema, API path, socket room name, LiveKit room name, FE routing, migration dữ liệu.

## ADR-002 — LiveKit room name = `meeting._id.toString()`
**Decision:** Không tạo field riêng lưu tên room LiveKit.
**Reason:** Một nguồn sự thật; webhook parse ngược ra `meetingId` được.
**Alternatives:** field `livekitRoomName` riêng.
**Rejected because:** hai nguồn sẽ lệch, dữ liệu cũ mồ côi khi đổi.
**Status:** CONFIRMED.

## ADR-003 — Whiteboard đồng bộ bằng LWW per-element
**Decision:** Dùng cơ chế sẵn có của Excalidraw: `version` cao hơn thắng; hoà version thì `versionNonce` nhỏ hơn thắng; `isDeleted = true` là tombstone, KHÔNG xoá khỏi mảng.
**Reason:** Xung đột thật (2 người sửa cùng 1 element trong vài trăm ms) rất hiếm trong học nhóm. Hàm merge thuần, test trong vài ms.
**Alternatives:** CRDT (Yjs).
**Rejected because:** thêm runtime + awareness + persistence riêng; khó test; khó trình bày trong báo cáo; Excalidraw bản collab chính thức không dùng CRDT.
**Status:** CONFIRMED. Trình bày CRDT như alternative + limitation trong báo cáo. **Không code đường lui sang CRDT** — kiến trúc không hỗ trợ đổi rẻ (chạm storage format, socket contract, FE reconcile, và cả AI pipeline).

## ADR-004 — Stateless backend từ commit đầu tiên
**Decision:** Không giữ state theo user/room trong RAM process. Session → JWT; socket registry → Redis adapter; whiteboard live → Redis; seq → Redis INCR; presence → Redis Set; rate limit → Redis; upload → object storage; cron → distributed lock.
**Reason:** Yêu cầu bắt buộc của GVHD. Scale mà code không distributed thì vô nghĩa.
**Alternatives:** code single-instance trước, gỡ ra sau.
**Rejected because:** không có công cụ tự động tìm state trong RAM; đổi sync→async lan lên toàn bộ call chain, kéo theo sửa signature + test hàng loạt.
**Status:** CONFIRMED.

## ADR-005 — Socket.IO Redis adapter bắt buộc, không đợi
**Decision:** Bật `@socket.io/redis-adapter` ngay cả khi dev 1 instance.
**Reason:** Multi-instance là requirement chứ không phải giả định.
**Status:** CONFIRMED. *Đây là đảo ngược một quyết định cũ ("chỉ bật khi >1 instance") — không quay lại.*

## ADR-006 — Không dùng sticky session
**Decision:** Client ép `transports: ['websocket']`; NGINX round-robin thuần, **không `ip_hash`**.
**Reason:** Sticky session mâu thuẫn tinh thần stateless, giấu vấn đề thay vì giải quyết, và làm mất kết nối hàng loạt khi auto-scale thu hồi instance.
**Alternatives:** sticky session ở LB để giữ fallback polling.
**Rejected because:** rủi ro mất polling được bù bằng resync theo `seq` — mất kết nối không mất dữ liệu.
**Status:** CONFIRMED.

## ADR-007 — Không dựng integration event bus riêng
**Decision:** Domain event trong process bằng `EventEmitter2`; fan-out cross-instance do Socket.IO Redis adapter lo.
**Reason:** Backend không giữ state trong RAM nên không có cache nào cần invalidate cross-instance.
**Alternatives:** BullMQ / RabbitMQ / Redis Streams.
**Rejected because:** không giải quyết vấn đề có thật, vi phạm nguyên tắc "mỗi công nghệ phải có lý do".
**Status:** CONFIRMED. Nếu sau này cần job nặng thì thêm `EventBusPort` — port đã có chỗ.

## ADR-008 — Không hỗ trợ guest
**Decision:** Mọi user bắt buộc đăng nhập.
**Reason:** Mọi realtime event gắn `userId` thật → audit/presence/permission nhất quán; LiveKit token luôn sinh từ identity đã xác thực; giảm bề mặt tấn công.
**Alternatives:** guest join bằng link.
**Rejected because:** `userId` trở thành nullable ở mọi guard, schema, LiveKit identity → lan rất rộng.
**Status:** CONFIRMED. Nếu sau này thật sự cần, làm bằng User record có flag `isGuest`, **không** làm nullable userId.

## ADR-009 — Quyền theo phiên bằng `Meeting.mode`
Bỏ phần chia mode này, cập nhật lại tất cả tài liệu sau nếu mâu thuẫn.
Phần này không nằm trong scope hiện tại
## ADR-010 — Không có role ADMIN hệ thống
**Decision:** Bỏ chức năng import users. Import/export chỉ áp dụng cho room members (+ export chat/meeting/whiteboard).
**Status:** CONFIRMED.

## ADR-011 — AI pipeline 3 lớp
**Decision:** `LLM (JSON mode) → DSL chỉ nodes+edges KHÔNG toạ độ → Zod validate → elkjs layout → convertToExcalidrawElements() → gán version/versionNonce → merge`.
**Reason:** LLM sinh toạ độ rất tệ — trả thẳng element kèm `x,y,w,h` và arrow binding sẽ chồng chéo, mũi tên lệch, trông như bug.
**Alternatives:** LLM trả thẳng Excalidraw element.
**Rejected because:** kết quả không dùng được; đồng thời khó validate schema.
**Status:** CONFIRMED. **Điểm dễ hỏng:** element do layout engine sinh ra bắt buộc mang `version` + `versionNonce` hợp lệ, nếu không sẽ merge sai hoặc không sync sang client khác.

## ADR-012 — Backend không đặt trên Vercel
**Decision:** Vercel chỉ host Next.js frontend. NestJS + Socket.IO chạy container trên VPS sau NGINX.

## ADR-013 — AWS chỉ dùng cho thí nghiệm E5
**Decision:** Host chính (VPS hoặc Oracle Always Free) chạy backend ×2–3 + NGINX + Redis + LiveKit. AWS chỉ dựng ALB + ASG cho **backend** (không phải SFU), chạy ngắn hạn rồi tắt.
**Reason:** AWS chỉ miễn phí 100 GB egress/tháng ≈ **5 giờ** meeting 10 người. Free tier tài khoản mới hiện là credit có hạn 6 tháng.
**Status:** CONFIRMED. Trước bảo vệ ≥2 tuần phải chuyển sang VPS trả phí — không để buổi bảo vệ phụ thuộc free tier.

## ADR-014 — Whiteboard elements lưu dạng gzip Buffer, hard limit 5.000
**Decision:** `gzip(JSON.stringify(elements))` → `Buffer`. Vượt 5.000 element thì báo lỗi rõ ràng. 5.000 tính element còn hiển thị; tombstone không lưu xuống Mongo (ADR-028).
**Reason:** Trần 16 MB/document của MongoDB; 5.000 element thô ≈ 3–6 MB.
**Trade-off:** không query được bên trong elements — chấp nhận vì hệ thống không bao giờ cần.
**Status:** CONFIRMED. Nêu ở phần Limitations của báo cáo.

## ADR-015 — Guard `lastSeq` chống ghi đè ngược
**Decision:** Mọi lần persist whiteboard dùng update có điều kiện `{ meetingId, lastSeq: { $lt: incomingSeq } }`.
**Reason:** Nhiều instance có thể cùng debounce-persist một board; ghi mù thì bản cũ đè bản mới.
**Status:** CONFIRMED.

## ADR-016 — Backend và frontend dev chạy qua Docker Compose, không chạy song song native
**Decision:** Khi dev, cả hệ thống chạy bằng một lệnh `docker compose up -d --build`: mongo, redis, livekit, backend (`npm run start:dev`, mount `./backend/src`, config từ `env_file: ./backend/.env`) và frontend (`npm run dev`, mount `./frontend/src` + `./backend/src/shared` chỉ đọc cho alias `@shared` của ADR-024, `WATCHPACK_POLLING=true` để hot reload chạy trên Windows). `npm run start:dev` / `npm run dev` native chỉ dùng khi cần breakpoint trong IDE, và không chạy đồng thời với container tương ứng (trùng cổng 3001 / 3000). Sửa `package.json`, file cấu hình hoặc `public/` → chạy lại `--build`.
**Reason:** Đề cương §5.10, §7 ("Frontend, Backend, Database, Redis, Media Server… được đóng gói và quản lý bằng Docker"). Một lệnh cho cả hệ thống, môi trường giống nhau giữa 2 máy của nhóm. Frontend thêm sau (2026-10-27) vì trước đó phải chạy 2 thao tác riêng.
**Phát sinh kỹ thuật:** `[phát sinh kỹ thuật]` Đây là chế độ dev (hot reload). Trang lần đầu compile chậm trong container — đo thật: `/meetings/[id]` (5.574 module, Excalidraw + LiveKit) 118 s lần đầu, 4 s lần sau; hot reload ~25 s. Bản production (`next build` + NGINX + HTTPS) là task deploy riêng.
**Sửa đổi 2026-11-12 — frontend dev chạy native, không chạy trong Docker** `[phát sinh kỹ thuật]`
- **Quyết định mới:** khi dev, Docker chỉ chạy `mongo redis livekit backend` (`docker compose up -d --build mongo redis livekit backend`); frontend chạy `npm run dev` native trên Windows (cổng 3000). Service `frontend` trong `docker-compose.yml` và `frontend/Dockerfile` 
## ADR-017 — Ràng buộc dự án được ép bằng hook, không chỉ nằm trong tài liệu

## ADR-018 — Room lâu dài, kết thúc phiên chỉ kết thúc meeting
**Decision:** Kết thúc phiên học chỉ đặt `meeting.status = ENDED`; room vẫn `ACTIVE` tới khi host giải tán.
**Reason:** Đề cương §6.1 (một phòng mở nhiều meeting, lưu lịch sử). Câu "phòng chuyển sang trạng thái kết thúc" ở §6.6 được hiểu là meeting kết thúc — user chốt 2026-09-23.
**Status:** CONFIRMED.

## ADR-019 — Chat thuộc room, meeting chỉ là tag
**Decision:** `messages.roomId` là khoá sở hữu; `meetingId` tuỳ chọn, chỉ server gắn sau khi xác minh. Realtime phát một lần tới `room:{roomId}`, khung chat meeting lọc theo `meetingId`.
**Reason:** Đề cương §6.3 — tin trong họp vẫn nằm trong luồng chat chung của room, người ngoài họp đọc được.
**Alternatives:** chat chỉ trong meeting; phát riêng hai kênh room/meeting.
**Rejected because:** trái §6.3; phát hai kênh phải khử trùng cho người ở cả hai nơi.
**Status:** CONFIRMED.

## ADR-020 — Mỗi room một HOST cố định, kick = xoá thành viên
**Decision:** Người tạo là HOST duy nhất, không chuyển host. Kick = xoá bản ghi `room_members` (vào lại được bằng mã), bỏ `isBanned`. HOST không rời phòng, chỉ giải tán. Quyền HOST tra bảng `shared/permissions.ts`.
**Reason:** Đề cương §5.4 (chủ phòng quản lý thành viên, kết thúc phòng); `docs/rule/role.md` ("Call API delete member"). Chỉ có 2 role → "đổi role" không có ý nghĩa. Chuyển host phải ghi 3 document mà Mongo standalone không có transaction.
**Alternatives:** kick = ban (`isBanned`); có chuyển host.
**Rejected because:** không có UI gỡ ban → trạng thái chết; chuyển host lỗi giữa chừng có thể để lại 2 HOST.
**Status:** CONFIRMED — user chốt 2026-09-26.

## ADR-021 — Chỉ dùng npm; backend và frontend là hai dự án npm độc lập `[phát sinh kỹ thuật]`
**Decision:** Cả project chỉ dùng npm. Bỏ npm workspace ở gốc repo → backend có đúng một lockfile `backend/package-lock.json`, dùng chung cho máy dev và Docker; frontend dùng `frontend/package-lock.json`. Ba `package.json` (gốc, backend, frontend) khai báo `"packageManager": "npm@<bản npm>"` để công cụ tự dò (vd CLI shadcn) chọn npm. Cài backend: `npm install --legacy-peer-deps` (cùng cờ với Dockerfile). File pnpm (`backend/pnpm-lock.yaml`, `frontend/pnpm-lock.yaml`, `frontend/pnpm-workspace.yaml`) giữ lại nhưng **không dùng, không cập nhật**. `.npmrc` ở gốc để nguyên — hiện không có tác dụng (dòng bị bọc ngoặc kép, `npm config get legacy-peer-deps` = `false`).
**Reason:** Không có trong đề cương — phát sinh khi làm Task 9 module room (CLI shadcn tự chọn pnpm vì thấy `pnpm-lock.yaml`). Chạy thử 2026-09-27 trên bản sao (đồ bỏ): lint/test/build như nhau ở hai công cụ (backend 58/58 cả hai); pnpm chỉ nhanh hơn khi cài lại (frontend 30,8 s so với 87,5 s). Vấn đề thật là **dùng lẫn**: `class-transformer` thêm bằng pnpm nên cả hai lockfile npm của backend thiếu package → `npm ci` fail; Docker cài từ `backend/package-lock.json` cũ ra `@nestjs/platform-socket.io` 12.1.0, máy dev 12.0.3. Workspace khiến backend có hai lockfile (gốc cho máy dev, `backend/` cho Docker), mỗi lần thêm package chỉ một file được cập nhật. Setup có sẵn (CLAUDE.md, Dockerfile, repo khởi tạo) đều là npm.
**Alternatives:** chuyển hẳn sang pnpm; giữ workspace và cho Docker build từ gốc repo bằng lockfile gốc; giữ cả hai lockfile npm, cập nhật tay.
**Rejected because:** pnpm phải sửa Dockerfile, workspace, CLAUDE.md và cấu hình `allowBuilds` (clone mới chạy `pnpm install` lỗi `ERR_PNPM_IGNORED_BUILDS`), lợi ích tốc độ không ảnh hưởng đồ án; build Docker từ gốc phải đổi cấu hình của ADR-016; cập nhật tay hai lockfile dễ quên — chính là lỗi đang có.
**Status:** CONFIRMED — user chốt 2026-09-27. Thực hiện ở Task 9a (`docs/task/room/room_module_plan.md`); tới khi làm xong, repo vẫn ở hiện trạng cũ.

## ADR-022 — Tự kết thúc buổi học khi HOST vắng quá hạn hoặc phòng trống
**Quyết định** (cập nhật 2026-12-18). `MEETING_AUTO_END_AFTER_MIN` đặt thời gian chờ cho cả hai trường hợp. Staging dùng 1 phút. LiveKit vẫn dùng `emptyTimeout` và `departureTimeout` để đóng phòng trống. `room_finished` chốt `AUTO_EMPTY` hoặc `ROOM_DISSOLVED` nếu đã giải tán.
Sau khi HOST đã vào và rời kết nối cuối, backend lưu `hostReturnDeadline` và `hostCheckAt` trong Mongo. HOST kết nối lại trước hạn thì huỷ hẹn. Nếu hết hạn mà còn thành viên, backend chốt `HOST_TIMEOUT`, lưu bảng và thống kê rồi đóng phòng LiveKit cho tất cả. Lý do là bộ đếm phòng trống của LiveKit không chạy khi còn người.
Mỗi 2 giây, các replica dùng `findOneAndUpdate` để nhận từng meeting đến hạn, đẩy `hostCheckAt` thêm 15 giây để có thể thử lại sau lỗi. Job kiểm tra người tham gia trên LiveKit và chỉ chuyển `ACTIVE → ENDED` khi hạn trong Mongo vẫn khớp. Lỗi truy vấn LiveKit giữ nguyên trạng thái. Lỗi đóng phòng sau khi ghi `ENDED` được thử lại.
Nếu mất `room_finished`, API bắt đầu hoặc vào buổi học vẫn kiểm tra sự tồn tại của phòng LiveKit. Chỉ chốt khi xác nhận phòng đã đóng. Nếu truy vấn lỗi thì trả 502.
**Trạng thái** Đã xác nhận ngày 2026-12-18. Xem `docs/task/meeting/meeting_module_spec.md` §6, §7, §9.

## ADR-023 — Refresh token trong cookie httpOnly, xoay vòng có ân hạn 10 giây; access token giữ trong memory
**Decision:** Refresh token (7 ngày) chỉ nằm trong cookie `refresh_token` — `HttpOnly; SameSite=Lax; Path=/auth`, `Secure` khi production — không có trong body. `POST /auth/refresh` xoay vòng mỗi lần dùng: thu hồi có điều kiện `{ _id, revokedAt: null }` (2 request cùng lúc chỉ 1 cái thắng), ghi `replacedByTokenHash`, cấp token mới. Token **bị xoay vòng** trong 10 giây vẫn được nhận nhưng chỉ cấp access token, không đổi cookie; token bị thu hồi do đăng xuất thì không có ân hạn. `POST /auth/logout` thu hồi + xoá cookie. Access token (15 phút) frontend chỉ giữ trong memory; tải trang thì gọi `/auth/refresh`, hẹn giờ làm mới trước khi hết hạn 60 giây và kiểm lại khi tab được mở lại. Google callback chỉ đặt cookie, không đưa token lên query string.
**Reason:** Đúng PROJECT_CONTEXT §5 (refresh trong cookie httpOnly, access token trong memory) và §16 (access token ngắn + refresh rotation, lưu hash trong Mongo; không trả token qua query string). Lưu hash trong Mongo → verify được ở mọi instance (stateless, §7.1). Trước đây access token 15 phút không có cách làm mới → sau 15 phút mọi request 401 và bị đăng xuất, Socket.IO (bước gateway) cũng không kết nối lại được.
**Truy vết:** đề cương §2 và §5.4 ("Xây dựng chức năng đăng ký, đăng nhập và quản lý tài khoản người dùng"), §6.1 ("Sau khi xác thực thành công…"), §7 Backend ("xác thực người dùng"), §7 Hạ tầng (NGINX xử lý HTTPS — cookie `Secure` khi production). Đề cương không quy định cách giữ phiên đăng nhập; refresh token / cookie / xoay vòng là chi tiết kỹ thuật theo PROJECT_CONTEXT §5, §16.
**Phát sinh kỹ thuật:** `[phát sinh kỹ thuật]` (1) `SameSite=Lax` + `Path=/auth`, không `Domain` — thay `SameSite=None; Domain=.<domain>` của §5: frontend và backend cùng site (`localhost:3000/3001` khi dev, `app.` / `api.<domain>` khi deploy) nên Lax đủ và chặt hơn; chỉ backend đọc cookie nên không cần `Domain`. (2) Ân hạn 10 giây: trang phòng + trang cuộc gọi hay mở ở 2 tab, và dev Strict Mode gọi refresh 2 lần khi tải trang → cùng gửi một cookie; không có ân hạn thì request tới sau bị 401 và đăng xuất.
**Alternatives:** không xoay vòng (refresh token dùng lại tới khi hết hạn); xoay vòng + phát hiện dùng lại (thu hồi cả chuỗi); access token giữ ở localStorage.
**Rejected because:** không xoay vòng trái §16; thu hồi cả chuỗi khi thấy dùng lại sẽ đăng xuất người dùng mỗi lần 2 tab refresh cùng lúc; localStorage trái §5 (JS độc đọc được).
**Status:** CONFIRMED — user chốt 2026-10-11 (access token chuyển sang memory). Chi tiết: `docs/api/endpoint.md` mục Auth.

## ADR-024 — Code dùng chung frontend / backend nằm ở `backend/src/shared`, frontend import qua alias `@shared/*` `[phát sinh kỹ thuật]`
**Decision:** `backend/src/shared/` là nơi duy nhất cho những thứ PROJECT_CONTEXT §19.2 bắt dùng chung: enum, bảng quyền, (khi làm realtime) tên event + envelope §9, luật LWW. Frontend không chép lại mà import qua alias `@shared/*` → `../backend/src/shared/*` (`frontend/tsconfig.json`), kèm `resolve.extensionAlias` `.js → [.ts, .js]` trong `frontend/next.config.ts` — backend là ESM nên import tương đối ghi đuôi `.js` (ràng buộc #1), webpack không tự hiểu đuôi đó trỏ sang file `.ts`. Trong `shared/` chỉ có TypeScript thuần: không dependency, không I/O, không decorator NestJS / class-validator / Mongoose.
**Reason:** PROJECT_CONTEXT §15, §19.2 yêu cầu dùng chung, không copy thủ công hai phía. Nhưng ADR-021 chốt backend / frontend là 2 project npm độc lập, và Docker backend build với `context: ./backend`, chỉ mount `./backend/src` (ADR-016) → thư mục nằm ngoài `backend/` không vào được container. Giữ ở `backend/src/shared` (đã có, backend đang import ở 13 chỗ) thì backend và Docker không đổi gì; frontend chỉ thêm 2 cấu hình.
**Truy vết:** đề cương không quy định cách tổ chức code; yêu cầu dùng chung đến từ PROJECT_CONTEXT §15 (permission là dữ liệu, dùng chung backend và frontend) và §19.2.
**Alternatives:** thư mục `shared/` ở gốc repo hoặc `infrastructure/share` (user tạo thử 2026-10-22, còn rỗng — đã xoá); package riêng / npm workspace (như nhánh cũ `feature/auth_v1`); chép tay sang frontend.
**Rejected because:** thư mục ngoài `backend/` phải sửa `docker-compose.yml` (context + volume), Dockerfile, `rootDir` tsconfig backend và 13 dòng import; `infrastructure/` là chỗ cấu hình deploy, không phải code; workspace trái ADR-021; chép tay trái §19.2 — và frontend hiện đã lệch theo kiểu đó (`types/backend.ts` viết lại `RoomRole`, ~15 chỗ gõ chuỗi `"HOST"` / `"ACTIVE"`).
**Giới hạn biết trước:** (1) `extensionAlias` là cấu hình webpack — `next dev` / `next build` hiện dùng webpack; nếu chuyển sang Turbopack phải kiểm lại. (2) Khi build frontend trong Docker lúc deploy, build context phải chứa cả `backend/src/shared` (vd context là gốc repo).
**Status:** CONFIRMED — user chốt 2026-10-22.

## ADR-025 — Upload Chat trực tiếp lên S3-compatible Object Storage `[phát sinh kỹ thuật]`
**Status:** SUPERSEDED by ADR-026.
**Decision:** File Chat dùng presigned PUT/GET qua adapter `object-storage`; Backend chỉ lưu metadata, trạng thái upload và object key trong Mongo. MinIO dùng khi dev, S3-compatible (ví dụ R2) dùng khi deploy; bucket private. Upload được xác nhận bằng `HeadObject` trước khi tin nhắn có thể tham chiếu file. Giới hạn 20 MiB và chỉ nhận MIME/đuôi file nằm trong allowlist. Socket.IO Redis adapter gỡ các socket khỏi kênh Room khi user rời/bị kick hoặc Room giải tán.
**Reason:** Đáp ứng yêu cầu stateless §7.1, file không đi qua RAM/ổ đĩa Backend, đồng thời quyền Room được kiểm tra cả khi cấp URL upload, xác nhận và cấp URL tải xuống.
**Truy vết:** đề cương §6.3 yêu cầu đính kèm nội dung trong Chat Room; yêu cầu lưu file bên ngoài/kiểm quyền chi tiết là `[phát sinh kỹ thuật]` theo PROJECT_CONTEXT §7.1 và yêu cầu triển khai Chat.
**Alternatives:** gửi file qua Socket.IO hoặc Backend; bucket public.
**Rejected because:** gửi qua Backend tạo tải và rủi ro lưu file ở instance; bucket public bỏ qua quyền Room.
**Status:** CONFIRMED — user duyệt thiết kế 2026-10-27.

## ADR-026 — Dùng Amazon S3 cho file Chat
**Decision:** Thay MinIO/R2 bằng Amazon S3; adapter hiện có dùng AWS SDK for JavaScript v3 để ký PUT/GET và xác minh upload qua `HeadObject`. Backend chỉ lưu metadata và object key trong MongoDB; presigned URL chỉ được cấp theo yêu cầu sau khi kiểm tra quyền Room. Adapter dùng credential provider chain mặc định của SDK, ưu tiên IAM Role/Task Role trên AWS. Bucket private, region và tên bucket được cấu hình ngoài source.
**Reason:** Image MinIO Community đã dùng trong Compose không còn được pull; mục tiêu hiện tại yêu cầu Amazon S3. Dùng S3 trực tiếp cũng bỏ service lưu trữ cục bộ và credentials tĩnh khỏi cấu hình Compose.
**Truy vết:** Luồng upload file Chat gắn với yêu cầu đính kèm trong đề cương §6.3; lựa chọn Amazon S3 và IAM Role là quyết định triển khai `[phát sinh kỹ thuật]`, không ghi nhận là yêu cầu của đề cương.
**Alternatives:** tiếp tục MinIO, tự build MinIO Community, hoặc dùng S3-compatible provider.
**Rejected because:** yêu cầu task hiện tại là Amazon S3 và image MinIO không pull được ở môi trường phát triển.
**Status:** CONFIRMED — user yêu cầu chuyển sang Amazon S3 2026-10-27.

## ADR-027 — Đổi mật khẩu thu hồi các phiên khác; tài khoản Google được đặt mật khẩu lần đầu
**Decision:** `POST /auth/password { currentPassword?, newPassword }`. Tài khoản đã có mật khẩu phải nhập đúng mật khẩu hiện tại (sai / thiếu → `400`, không `401` vì frontend coi 401 là hết phiên). Tài khoản chỉ dùng Google (không có mật khẩu) được đặt mật khẩu lần đầu không cần mật khẩu cũ; xong thêm `local` vào `providers` → đăng nhập được bằng cả Google lẫn mật khẩu. Đổi xong thu hồi mọi refresh token còn sống của user **trừ** token trong cookie của request đang đổi (`tokenHash: { $ne }`); không có cookie → thu hồi hết. Endpoint đặt dưới `/auth` vì cookie `refresh_token` có `Path=/auth` (ADR-023) — ở `/users/*` trình duyệt không gửi cookie, không biết phiên hiện tại. Đổi tên ở `PATCH /auth/me` (An làm, merge 2026-11-02); `GET /auth/me` trả Profile qua `toProfile` (`id` không `_id`, kèm `createdAt`, `hasPassword`) — trước đó trả nguyên document Mongo.
**Reason:** Đổi mật khẩu thường vì nghi lộ → phiên của người giữ mật khẩu cũ phải chết; phiên đang thao tác thì giữ để người dùng không bị đá ra. User chốt 2026-11-02: (1) tài khoản Google được đặt mật khẩu lần đầu, (2) đăng xuất các phiên khác.
**Truy vết:** đề cương §3.2 và §5.4 ("Xây dựng chức năng đăng ký, đăng nhập và **quản lý tài khoản người dùng**"). Đề cương không nói chi tiết đổi mật khẩu; thu hồi phiên, đặt mật khẩu cho tài khoản Google là `[phát sinh kỹ thuật]` — xuất phát từ `docs/task/small_task.md` #1.
**Alternatives:** từ chối đổi mật khẩu với tài khoản Google; giữ nguyên mọi phiên sau khi đổi; đặt endpoint ở `/users/me/password`.
**Rejected because:** từ chối → user Google không có cách đăng nhập bằng mật khẩu (user chọn cho đặt); giữ phiên → mật khẩu lộ thì phiên kẻ gian vẫn sống tới 7 ngày; `/users/*` không nhận được cookie `Path=/auth` → không giữ được phiên hiện tại.
**Giới hạn biết trước:** thiết bị khác chỉ bị đăng xuất khi access token (≤ 15 phút) hết hạn và refresh bị `401`, không tức thì.
**Status:** CONFIRMED — user chốt 2026-11-02.

## ADR-028 — Live state whiteboard = Redis Hash + script Lua `wb-apply` `[phát sinh kỹ thuật]`
**Decision:** `wb:{meetingId}` là Hash `elementId → JSON`. Mỗi `wb:ops` chạy 1 script Lua atomic: so LWW từng element (luật `shouldDiscardRemoteElement` của Excalidraw 0.18.1, dấu `<`), đếm element còn hiển thị (`wb:alive:{id}`), kiểm giới hạn 5.000 còn hiển thị / 20.000 tổng **trước khi ghi** (batch không thêm gì luôn qua; batch trùng `id` bị validate từ chối trước khi vào script), `INCR` seq. Server Lua trước rồi mới phát. Client dùng `reconcileElements` của Excalidraw (cùng luật + giữ element đang gõ / kéo / vẽ dở). Tombstone giữ ở Redis (snapshot cần), không xuống Mongo. Client lọc type theo `backend/src/shared/whiteboard.ts`, server từ chối cả batch nếu có element sai. Snapshot (HGETALL không có thứ tự) và bản lưu Mongo được sắp theo fractional index (`index`, hoà thì `id`) vì `restoreElements` coi thứ tự mảng là z-order. Giới hạn đã biết: không có trần byte cho cả board và không rate limit (spec §13.10).
**Reason:** String gzip + đọc–merge–ghi mất op khi 2 instance ghi cùng board; WATCH/MULTI retry liên tục ở ~130 op/s/board. Lua chạy tuần tự trong Redis → atomic, 1 round-trip (<1 ms cùng host). Không viết hàm LWW TS ở `shared/` vì không ai gọi (server dùng Lua, client dùng Excalidraw) — lệch câu "dùng chung một bản" của PROJECT_CONTEXT §10.
**Alternatives:** String gzip + WATCH/MULTI; Hash + WATCH/MULTI; server chỉ relay như `excalidraw-room`; phát trước rồi ghi Redis nền.
**Rejected because:** WATCH xung đột cả key → retry; relay không có snapshot / validate / lưu server (trái §9, §14, đề cương §5.8); phát trước thì giới hạn 5.000 bị từ chối sau khi mọi người đã thấy.
**Status:** CONFIRMED — user chốt 2026-11-03. Chi tiết: `docs/task/whiteboard/whiteboard_sync_spec.md` §1, §4.

## ADR-029 — Bỏ ring buffer / replay; join và reconnect luôn nhận full snapshot `[phát sinh kỹ thuật]`
**Decision:** Bỏ `wb:ops:{meetingId}` (ring buffer 500 op), event `wb:resync`, `lastSeq` trong `meeting:join`. Server luôn trả `meeting:snapshot` từ Hash.
**Reason:** Đề cương không yêu cầu; bớt 1 key, 1 event, 1 nhánh logic. Board học nhóm nhỏ, tải lại cả board khi reconnect chấp nhận được.
**Alternatives:** giữ ring buffer + replay diff theo `lastSeq`.
**Rejected because:** thêm code cho lợi ích chỉ thấy với board rất lớn.
**Status:** CONFIRMED — user chốt 2026-11-02.

## ADR-030 — Lưu whiteboard xuống Mongo bằng `SET NX PX 15000`, bản cuối ở `endMeeting` `[phát sinh kỹ thuật]`
**Decision:** Sau mỗi op có element thắng: `SET wb:persist-lock:{id} 1 NX PX 15000`; instance giành được khoá đọc Hash + seq trong 1 `MULTI`, ghi gzip element chưa xoá với guard `lastSeq` (ADR-015), E11000 → bỏ qua. `endMeeting` (mọi đường kết thúc) ép socket rời kênh, rồi `finalizeBoard`: `SET wb:closed:{id}` → ghi bản cuối → xoá 3 key Redis (`wb:closed` ở lại 24 h); Redis rỗng thì không ghi. Lua từ chối mọi op khi có `wb:closed` (409). Persist gặp E11000 thì thử lại 1 lần không upsert.
**Reason:** `setTimeout` debounce nằm trong RAM 1 instance → vi phạm stateless (ràng buộc #5), instance chết là mất timer. Không cần cron / lock nhả bằng Lua (cùng lý do ADR-022). Cờ `wb:closed` cần vì `socketsLeave` qua `@socket.io/redis-adapter` là bất đồng bộ (chỉ publish; socket rời kênh khi message pub/sub quay về) nên op muộn vẫn có thể tới Lua sau bản đọc cuối, và op sau `DEL` sẽ tạo lại key với seq từ 1 — sau này có thể đè bản cuối. Redis chạy tuần tự nên đặt cờ trước khi đọc là chặn đúng trên mọi instance. RPO: Mongo chậm tối đa ~15 s khi đang vẽ; 15 s cuối nằm ở Redis tới khi kết thúc.
**Alternatives:** debounce 15 s + ép 60 s bằng timer (PROJECT_CONTEXT §11 cũ); cron + distributed lock.
**Rejected because:** timer RAM không stateless; cron thêm job + lock cho cùng kết quả.
**Status:** CONFIRMED — user chốt 2026-11-02.

## ADR-031 — Client gửi op bằng throttle 50 ms, chống echo bằng map version `[phát sinh kỹ thuật]`
**Decision:** `onChange` → throttle 50 ms (chạy ngay lần đầu + cuối chu kỳ) → gửi element có `version` lớn hơn map `id → version đã gửi / nhận`. Map ghi version lúc gửi; lúc nhận chỉ ghi khi `reconcileElements` thật sự áp element từ xa (không ghi khi Excalidraw giữ bản local đang kéo / resize). Client chỉ gửi `wb:ops` / `wb:pointer` sau khi đã nhận `meeting:snapshot` của kết nối hiện tại (cờ `joined`, đặt lại khi connect / disconnect), vì server trả 403 khi join chưa xong. Con trỏ throttle 50 ms, phát `volatile`.
**Reason:** Debounce chỉ gửi khi người dùng dừng tay → kéo hình liên tục người khác không thấy gì tới khi thả (user ưu tiên độ trễ realtime). Cờ `isApplyingRemote` hỏng khi `onChange` chạy sau lúc tắt cờ; Excalidraw cũng chống echo bằng version.
**Alternatives:** debounce ~150 ms + cờ `isApplyingRemote` (PROJECT_CONTEXT §10 cũ).
**Rejected because:** độ trễ khi kéo / vẽ liên tục.
**Status:** CONFIRMED — user chốt 2026-11-03. Băng thông nét vẽ tay dài đo ở `tests/load/wb-latency.mjs` kịch bản B.

## ADR-032 — Nhánh `dev` / `main` + CI GitHub Actions; frontend deploy trên Vercel
**Decision:** 2 nhánh dài hạn: `dev` (default branch, nơi gom code) và `main` (= production, không đổi tên). Luồng: `feature/*` → PR vào `dev` → PR `dev` → `main`, merge bằng merge commit (không squash, để 2 nhánh không lệch lịch sử). Cả 2 nhánh bật branch protection: bắt buộc PR, 1 người duyệt, job CI `backend` + `frontend` phải xanh. `.github/workflows/ci.yml` chạy khi có PR vào `dev` / `main`: backend `npm ci --legacy-peer-deps` → lint → `vitest run` → build (Node 20); frontend `npm ci` → `next build` (Node 22, checkout cả repo vì `@shared`). "Team check" trên `dev` = CI xanh + người kia review + pull `dev` chạy `docker compose up` trên máy mình — **không dựng staging**. Phần deploy (CD) làm sau khi có VPS + domain: backend build image → GHCR → SSH vào VPS chạy compose production; frontend do Vercel tự deploy nhánh `main`.
**Reason:** Đề cương §8 "Hạ tầng và triển khai": *GitHub Actions … CI/CD cơ bản, bao gồm kiểm thử, xây dựng Docker Image và triển khai ứng dụng lên máy chủ*. Repo public nên branch protection có trên gói GitHub Free. Không staging vì VPS đồ án không đủ RAM chạy 2 bộ Mongo / Redis / LiveKit, và LiveKit staging phải dùng dải UDP riêng.
**Phát sinh kỹ thuật:** `[phát sinh kỹ thuật]` Frontend trên Vercel (theo ADR-012) — đề cương §8 ghi "Một Cloud VM/VPS được sử dụng để triển khai các thành phần của hệ thống"; user chốt 2026-11-10, nên hỏi lại GVHD. Hệ quả cần xử lý lúc deploy: (1) frontend phải dùng domain riêng `app.<domain>` trên Vercel, không dùng `*.vercel.app` — khác site với `api.<domain>` thì cookie `refresh_token` `SameSite=Lax` (ADR auth) không được gửi; (2) `NEXT_PUBLIC_API_URL` bị gắn cứng lúc `next build` → đặt trong env Vercel; (3) Vercel Root Directory = `frontend` phải cho đọc file ngoài thư mục gốc vì `@shared` (ADR-024).
**Alternatives:** đổi tên `main` → `production`; staging `dev.<domain>` trên cùng VPS; frontend chạy container trên VPS.
**Rejected because:** đổi tên phải sửa mọi bản clone / worktree mà không thêm gì; staging tốn gấp đôi tài nguyên; frontend trên VPS — user chọn Vercel.
**Status:** CONFIRMED — user chốt 2026-11-10. CI xong; CD chờ VPS + domain.

## ADR-033 — Element sơ đồ AI dựng ở trình duyệt người yêu cầu, đồng bộ qua `wb:ops` `[phát sinh kỹ thuật]`
**Decision:** Backend dừng ở DSL đã có toạ độ (Gemini → Zod → elkjs) và chỉ trả `ai:result` cho socket người yêu cầu. Trình duyệt người đó gọi `convertToExcalidrawElements` (Excalidraw 0.18.1) đúng 1 lần mỗi `requestId`, chèn bằng `updateScene` (giữ mọi element cũ, `CaptureUpdateAction.IMMEDIATELY`), rồi element mới đi qua `wb:ops` như nét vẽ thường. Không có luồng broadcast riêng cho AI.
**Reason:** `convertToExcalidrawElements` đo chữ bằng canvas (`element/textMeasurements.ts`, `document.createElement("canvas")`); import gói trong Node thuần lỗi — không chạy ở backend. Dựng ở 1 trình duyệt → mọi client cùng `id` / `version` / `versionNonce`; tái dùng LWW + Lua + lưu Mongo đã test.
**Alternatives:** backend tự viết JSON element rồi merge + broadcast (đúng chữ PROJECT_CONTEXT §12 cũ); backend chỉ trả DSL, trình duyệt chạy cả elkjs.
**Rejected because:** tự viết JSON element là đoán cấu trúc nội bộ của Excalidraw (không có hàm chính thức chạy được trong Node); chạy elkjs ở trình duyệt thêm dependency frontend.
**Giới hạn đã biết:** backend không đo chữ → chiều cao node là ước lượng (`CHAR_PX`, chốt bằng đo thật); người yêu cầu rớt mạng trước khi chèn thì mất kết quả; 2 sơ đồ chèn gần như cùng lúc có thể chồng nhau.
**Status:** CONFIRMED — user chốt 2026-11-11. Spec: `docs/task/AI/ai_module_spec.md` §1 câu 3–5.

## ADR-034 — Gemini `gemini-3.5-flash-lite` free tier; trần toàn hệ thống; thử lại cả 5xx `[phát sinh kỹ thuật]`
**Decision:** Gemini API REST v1beta gọi bằng `fetch` (không SDK), model `gemini-3.5-flash-lite`, project free tier không bật billing. Rate limit Redis: 5 lượt/người/phút, 20 lượt/meeting/giờ (§12) + 12 lần gọi Gemini/phút và 450/ngày cho cả hệ thống. Thử lại đúng 1 lần khi output hỏng, Gemini 5xx hoặc lỗi mạng; hạn 30 s cho cả request. Nhãn dài hơn 80 ký tự cắt còn 79 + "…"; tối đa 80 cạnh.
**Reason:** Quota free tier tính theo project, chung cho mọi user / instance / lúc dev (AI Studio, 2026-11-11): flash-lite 15 RPM / 500 RPD; các bản Flash 5 RPM / 20 RPD. Đo thật: ~2 s/request, không tốn token suy nghĩ, JSON mode + `responseSchema` (`enum`, `maxItems`) chạy đúng. Ngày 2026-11-11 gặp `503 "high demand"`, gọi lại ngay thì được. Đề cương §7 chỉ ghi "Generative AI API"; `docs/task/AI/ai.md` yêu cầu API free.
**Alternatives:** `gemini-3.8-flash` / `gemini-3.6-flash`; SDK chính thức của Google; từ chối cả sơ đồ khi có nhãn quá dài.
**Rejected because:** 20 request/ngày không đủ dev + demo; SDK thêm dependency; từ chối tốn thêm 1 lượt Gemini chỉ vì 1 nhãn.
**Lưu ý báo cáo:** ở free tier, Google dùng nội dung gửi lên để cải thiện sản phẩm (trang giá Gemini API).
**Status:** CONFIRMED — user chốt 2026-11-11 / 2026-11-12. Spec: `docs/task/AI/ai_module_spec.md` §1 câu 1, 10–12.
**Sửa đổi 2026-12-21 — model dự phòng `[phát sinh kỹ thuật]`:** model chính trả 503 / 429 → adapter gọi ngay `gemini-3-flash-preview` (cùng hạn 30 s, cùng schema); lỗi khác không chuyển. Mọi lần gọi gửi `thinkingConfig.thinkingLevel: 'minimal'` (mặc định của flash-lite; Gemini 3 Flash mặc định `high`). `ai_requests.model` ghi model thật sự trả lời → đếm được số lần dùng dự phòng.
- *Lý do (đo thật 2026-12-21):* khoảng 5/10 lần gọi `gemini-3.5-flash-lite` bị 503 "high demand"; thử lại ngay vẫn 503 → user thấy "Dịch vụ AI đang lỗi" / "AI phản hồi quá lâu". Cùng lúc `3.1-flash-lite`, `3.6-flash` cũng 503, `2.5-flash-lite` đã ngừng cho user mới (404); `gemini-3-flash-preview` trả 200. Với thinking mặc định nó hết hạn 30 s; với `minimal` 3 lần đo 2,2–6,9 s, đủ schema.
- *Giới hạn:* bản Flash free tier chỉ 5 RPM / 20 RPD (dòng Reason trên) → dự phòng chỉ cứu được lúc model chính quá tải ngắn, không thay được model chính. Bản `preview` có thể bị Google ngừng → khi đó đổi hằng `GEMINI_FALLBACK_MODEL`. Trần 12 lần/phút của hệ thống đếm theo lượt service gọi adapter, không đếm riêng lần gọi dự phòng (quota tính riêng theo model).
- *User chọn hướng này 2026-12-21* (thay vì chỉ chờ trước khi thử lại / nâng timeout).

## ADR-035 — Presence riêng cho trang Room, không phải Meeting `[phát sinh kỹ thuật]`
**Decision:** Presence “đang hoạt động” nghĩa là user có Socket.IO connection đã subscribe `room-page:{roomId}`. Dùng Redis Set theo room và TTL riêng theo user (60 giây), gia hạn bằng heartbeat mỗi 20 giây; khi unsubscribe/disconnect chỉ đánh offline nếu không còn socket nào của user trong room-page channel. Snapshot và thay đổi dùng envelope chuẩn qua `RealtimePublisher`.
**Reason:** Người dùng yêu cầu hiển thị hoạt động realtime trong danh sách thành viên. Đề cương yêu cầu presence nhưng xác định attendance Meeting qua LiveKit; dedicated room-page channel giữ hai khái niệm riêng và tránh coi chat/meeting socket là đang mở trang Room. Redis/TTL giúp trạng thái nhất quán giữa nhiều backend instance và dọn kết nối chết.
**Alternatives:** dùng `room:subscribe` (chat); dùng Socket.IO để cập nhật meeting attendance; lưu presence trong RAM.
**Rejected because:** chat socket không đồng nghĩa đang xem trang Room; meeting attendance chỉ webhook LiveKit được phép cập nhật; RAM vi phạm stateless và không đồng bộ instance.
**Status:** CONFIRMED — user chấp thuận thiết kế trong task realtime presence. Contract: `docs/PROJECT_CONTEXT.md` §9 và `docs/api/endpoint.md` mục Socket.IO.

## ADR-036 — Tìm tin nhắn bằng chuỗi con trong Room `[phát sinh kỹ thuật]`
**Decision:** Tìm không phân biệt hoa/thường bằng regex đã escape trên `messages.content`, giới hạn truy vấn 1–100 ký tự; backend trả 20 kết quả mới nhất mỗi trang (tối đa 50). Kết quả dùng cursor `before`; mở tin dùng `around` để lấy cửa sổ ngữ cảnh quanh message.
**Reason:** Người dùng yêu cầu tìm tin nhắn như Zalo trong toàn bộ lịch sử Room. Regex literal cho phép tìm chuỗi con tiếng Việt mà không thực thi regex do người dùng cung cấp; giới hạn query và room scope giữ implementation phù hợp quy mô đồ án.
**Alternatives:** MongoDB text index hoặc Atlas Search.
**Rejected because:** text index tìm theo từ/ngôn ngữ, không đúng yêu cầu chuỗi con tiếng Việt; Atlas Search thêm cấu hình/hạ tầng không cần thiết cho quy mô hiện tại.
**Status:** CONFIRMED — user chọn tìm toàn bộ lịch sử phòng và mở tin nhắn từ kết quả. API: `docs/api/endpoint.md` mục Chat.

## ADR-037 — Tìm kiếm toàn cục phòng và cuộc họp `[phát sinh kỹ thuật]`
**Decision:** Header tìm kiếm dùng `GET /rooms/search?q=...` để tìm tên phòng và tiêu đề cuộc họp trong các phòng user là thành viên; trả tối đa 5 kết quả mỗi loại.
**Reason:** Người dùng yêu cầu tìm kiếm phòng học và cuộc họp. Một endpoint server-side giữ kết quả trong phạm vi quyền thành viên và tránh gọi riêng API cho từng phòng.
**Alternatives:** tải danh sách phòng rồi gọi API meeting cho từng phòng; chỉ lọc dữ liệu đã tải ở frontend.
**Rejected because:** tạo nhiều request và không bao phủ đầy đủ lịch sử cuộc họp.
**Status:** CONFIRMED — user duyệt phạm vi toàn bộ phòng của mình và các cuộc họp trong đó. API: `docs/api/endpoint.md` mục GET /rooms/search.

## ADR-038 — Chỉ báo bảng vẽ có nội dung `[phát sinh kỹ thuật]`
**Decision:** Lịch sử meeting trả `hasWhiteboard: true` khi snapshot đã lưu có `elementCount > 0`; bảng được xóa sạch được xem là không có nội dung.
**Reason:** Người dùng yêu cầu phân biệt buổi họp có và không có bảng vẽ; truy vấn số element lưu sẵn tránh tải toàn bộ snapshot cho danh sách meeting.
**Alternatives:** xem mọi snapshot, kể cả rỗng, là có bảng; gọi API xem bảng cho từng meeting.
**Rejected because:** snapshot rỗng không có nội dung để xem lại; gọi từng API tốn request và tải dư dữ liệu.
**Status:** CONFIRMED — user chọn chỉ hiển thị “Có bảng vẽ” khi snapshot có ít nhất một element. API: `docs/api/endpoint.md` mục GET /rooms/:roomId/meetings.

## ADR-039 — Giới hạn tìm kiếm toàn cục ở phòng học `[phát sinh kỹ thuật]`
**Decision:** Header tìm kiếm chỉ tìm tên phòng user tham gia; không tìm meeting.
**Reason:** Người dùng yêu cầu chỉ cần tìm phòng, không cần tìm cuộc họp.
**Alternatives:** giữ tìm kiếm meeting cùng phòng.
**Rejected because:** meeting search không cần thiết với nhu cầu hiện tại.
**Status:** CONFIRMED — thay thế phần tìm meeting trong ADR-037; API trả tối đa 5 phòng tại `docs/api/endpoint.md` mục GET /rooms/search.

## ADR-040 — Quên mật khẩu bằng reset-link Brevo API, token hash một lần `[phát sinh kỹ thuật]`
**Decision:** `POST /auth/forgot-password` trả `404 Email chưa được đăng ký` khi email không tồn tại. Khi tài khoản tồn tại, backend tạo reset token ngẫu nhiên 32 byte, lưu SHA-256 hash + hạn 15 phút trong Mongo, gửi token qua Brevo transactional email API trên HTTPS. Cấu hình bằng `BREVO_API_KEY` và `BREVO_SENDER_EMAIL`. `POST /auth/validate-reset-password` cho frontend kiểm tra token khi mở trang; `POST /auth/reset-password` dùng atomic update để claim token, đổi mật khẩu rồi thu hồi mọi refresh token.
**Reason:** Chức năng quên mật khẩu được thêm theo nhu cầu thực tế của tài khoản. Email không tồn tại phải được xác nhận rõ cho người dùng thay vì tráo response giả. Reset token không lưu plaintext, dùng một lần và thu hồi phiên đăng nhập cũ khi đổi mật khẩu.
**Alternatives:** OTP email; trả reset-link trực tiếp trong API; localStorage giữ phiên đăng nhập cũ.
**Rejected because:** OTP không có ở yêu cầu UI hiện tại (dự án đã có copy “liên kết”), trả token trong API làm rò rỉ qua log/history, và giữ phiên cũ sau đổi mật khẩu làm tài khoản bị truy cập tiếp.
**Status:** CONFIRMED — gửi bằng Brevo API HTTPS để chạy được trên Render Free (không hỗ trợ SMTP outbound); API ở `docs/api/endpoint.md` mục Auth.

## ADR-041 — Trạng thái đang nhập chỉ ở Room Chat `[phát sinh kỹ thuật]`
**Decision:** Room Chat gửi `chat:typing { roomId, isTyping }`; Backend kiểm tra quyền Room + socket đã subscribe rồi phát envelope volatile tới các socket khác trong `room:{roomId}`. Event không có `seq`, không lưu Mongo/Redis. Frontend gửi trạng thái bắt đầu tối đa mỗi 2 giây, phát dừng sau 2 giây không nhập/gửi tin/rời ô; trạng thái nhận tự hết hạn sau 5 giây. Meeting Chat không dùng event này.
**Reason:** PROJECT_CONTEXT §6 đã xác định typing là ephemeral. Không lưu state giúp không phát sinh đồng bộ giữa backend instances; Socket.IO Redis adapter chuyển tiếp event volatile giữa instances.
**Truy vết:** đề cương §6.3 nêu WebSocket đồng bộ tin nhắn và trạng thái thành viên nhưng không mô tả typing. Cụ thể hóa typing ở Room Chat là `[phát sinh kỹ thuật]`, dựa trên PROJECT_CONTEXT §6 và yêu cầu hiển thị trạng thái nhập.
**Alternatives:** lưu typing trong Redis với TTL; hiển thị cả trong Meeting Chat.
**Rejected because:** Redis không cần cho trạng thái UI ngắn hạn khi event được fan-out qua adapter; người dùng chốt chỉ Room Chat.
**Status:** CONFIRMED — scope Room Chat; spec/plan: `docs/task/chat/typing-indicator-spec-plan.md`.
## ADR-040 — `room:changed` báo thay đổi phòng qua kênh `user:{id}`; bỏ `meeting:ended` / `meeting:member_changed` khỏi §9 `[phát sinh kỹ thuật]`
**Decision:** Khi sửa phòng, có người vào / được thêm / bị kick / rời phòng, bắt đầu hoặc kết thúc buổi học, server phát `room:changed` (`data: {}`) tới kênh `user:{id}` của mọi thành viên. Client nhận event thì gọi lại REST. `room:access_revoked` cũng gửi qua `user:{id}` (giải tán: mọi thành viên), và server ép socket rời cả `room:{roomId}` lẫn `room-page:{roomId}`. Xoá `meeting:ended` và `meeting:member_changed` khỏi PROJECT_CONTEXT §9.
**Reason:** User báo trang phòng, `/rooms` và dashboard phải tải lại mới thấy thay đổi (2026-12-08). Đề cương §7, §8 giao WebSocket việc đồng bộ "trạng thái thành viên". Gateway đã cho mọi socket vào `user:{id}` lúc kết nối, nên cả 3 trang nhận được mà không cần subscribe thêm. Event không mang dữ liệu nên quyền vẫn do REST kiểm. Đi qua Redis adapter có sẵn nên đúng khi chạy nhiều instance. Hai event meeting chưa từng có code: kết thúc buổi học và kick khỏi call đã báo qua kênh media (LiveKit `DisconnectReason` `ROOM_DELETED` / `PARTICIPANT_REMOVED`), lặp lại qua Socket.IO là trộn hai kênh (P2).
**Alternatives:** (1) phát vào `room-page:{roomId}` (chỉ trang phòng nhận); (2) event mang dữ liệu đã đổi (tên mới, member mới); (3) socket subscribe kênh của từng phòng khi mở `/rooms`; (4) code `meeting:ended` / `meeting:member_changed`.
**Rejected because:** (1) user chọn cập nhật cả `/rooms` và dashboard; (2) mỗi loại thay đổi cần một payload và một lần kiểm quyền riêng, client phải gộp state; (3) phải subscribe lại khi danh sách phòng đổi, và thêm event mới; (4) trùng tín hiệu LiveKit đang dùng.
**Status:** CONFIRMED — user chốt 3 câu hỏi phạm vi 2026-12-08. Spec / plan: `docs/task/realtime/room_events_spec.md`, `room_events_plan.md`. Contract: PROJECT_CONTEXT §9, `docs/api/endpoint.md` mục Socket.IO.
**Sửa đổi 2026-12-14:** thêm lúc phát — có người vào / rời buổi học (webhook LiveKit), `actorId: null`, chỉ khi set `presence:{meetingId}` thật sự đổi (`SADD` / `SREM` trả 1). Để banner trang phòng hiện đúng `onlineParticipants` (đọc lại `GET /rooms/:roomId/meetings`). Đánh đổi user chấp nhận: mỗi lần vào / rời, mọi thành viên đang mở trang phòng tải lại 3 API (20 người vào gần như cùng lúc → mỗi trang tải lại ~20 lần). Phương án khác đã cân nhắc: chỉ tải lại khi quay về tab phòng (`visibilitychange`) — nhỏ hơn nhưng người đang xem sẵn trang không thấy số nhảy; event riêng mang số người — đổi contract §9, phải làm đủ spec.

## ADR-041 — Chuông thông báo lưu ở Redis, không thêm collection Mongo `[phát sinh kỹ thuật]`
**Decision:** Thông báo (buổi học bắt đầu, được thêm vào phòng, có người vào phòng, bị mời ra, phòng giải tán) được ghi vào List Redis `notifications:{userId}` (20 phần tử, TTL 7 ngày) cho mọi người nhận, rồi đẩy qua `notification:new` tới `user:{id}` bằng `RealtimePublisher`. Mốc đã đọc lưu ở `notifications:{userId}:readAt`. REST `GET /notifications`, `POST /notifications/read`. Không gửi cho người thực hiện.
**Reason:** User muốn chuông "như các app bình thường, đừng phức tạp", **không thêm DB mới** (2026-12-09), và người offline lúc sự việc xảy ra vẫn phải thấy khi họ online. Redis đã có trong stack và có volume, kênh `user:{id}` + publisher đã có (ADR-040). Dữ liệu nằm ở Redis nên đúng khi chạy nhiều instance. Đề cương §6.6 chỉ yêu cầu báo kết thúc phiên học (đã có), nên chuông là phần thêm theo yêu cầu user.
**Alternatives:** (1) collection Mongo `notifications`; (2) chỉ realtime, danh sách giữ ở `localStorage`; (3) suy ra thông báo từ `meetings` / `room_members` có sẵn.
**Rejected because:** (1) user không muốn thêm DB; (2) người offline mất thông báo, không đồng bộ giữa các trình duyệt; (3) không suy ra được kick (bản ghi member đã bị xoá), truy vấn nhiều phòng phức tạp hơn.
**Status:** CONFIRMED — user duyệt thiết kế 2026-12-09. Spec / plan: `docs/task/notification/notification_{spec,plan}.md`. Contract: PROJECT_CONTEXT §9, `docs/api/endpoint.md` mục Notifications, DB_DESIGN phần E.

## ADR-042 — Vào phòng cần duyệt, thêm thành viên bằng lời mời; membership đổi trong Mongo transaction `[phát sinh kỹ thuật]`

**Decision:** Nhập mã / link tạo yêu cầu chờ HOST duyệt; HOST mời bằng email, người được mời phải chấp nhận. Lưu ở collection `room_requests` (TTL 3 ngày). Mọi thay đổi membership (duyệt, chấp nhận, nhập mã khi đã được mời, kick, rời) chạy trong Mongo transaction; Mongo chuyển sang single-node replica set. Giới hạn 50 thành viên / phòng, giữ chỗ bằng `updateOne` có điều kiện `status: ACTIVE, memberCount < 50` trong transaction.
**Reason:** user yêu cầu (2026-12-09). Transaction giữ `memberCount` đúng khi nhiều request đồng thời trên nhiều instance (P5, P9). Đổi status DISSOLVED là bước đầu của giải tán và mọi transaction thêm thành viên ghi cùng document `rooms` → write conflict tuần tự hoá, không cần trạng thái `DISSOLVING`.
**Alternatives:** thêm `status` vào `room_members`; lưu Redis; không transaction (chỉ lệnh atomic từng document); trạng thái `DISSOLVING`.
**Rejected because:** `status` trong `room_members` buộc mọi truy vấn quyền phải lọc thêm, sót một chỗ là lỗ hổng; Redis mất dữ liệu thì mất lời mời; không transaction thì crash giữa các lệnh làm lệch `memberCount`; `DISSOLVING` thêm chỗ kẹt khi crash mà không chặn thêm trường hợp nào.
**Limitations:** single-node replica set không có HA; event sau commit có thể mất khi crash — Outbox Pattern để sau. Đổi TTL phải `collMod`.
**Status:** CONFIRMED — user duyệt thiết kế (spec) và quyết định replica set + transaction cho mọi thay đổi membership. Spec / plan: `docs/task/membership/membership_request_{spec,plan}.md`. Contract: `docs/api/endpoint.md` mục Rooms, PROJECT_CONTEXT §7.8 / §9, DB_DESIGN C.11.

## ADR-043 — Graceful shutdown: tự bắt `SIGTERM` trong `main.ts`, không dùng `enableShutdownHooks` `[phát sinh kỹ thuật]`
**Decision:** `main.ts` `process.once('SIGTERM')` → `ShutdownService.drain()` (cờ draining → `/ready` 503, `server:draining` tới socket của instance này qua `namespace.local`, chờ 10 s) → `app.close()` → `process.exit` (0, hoặc 1 nếu lỗi khi tắt). Ngừng nhận kết nối mới giao cho load balancer qua `/ready`. `handleDisconnect` bắt lỗi từng phòng khi dọn presence.
**Reason:** `@nestjs/core` đang cài gọi `callDestroyHook()` (`onModuleDestroy` — `RedisService` quit) **trước** `callBeforeShutdownHook()` → rút kết nối trong `beforeApplicationShutdown` thì Redis đã đóng suốt 10 s. Sau `app.close()`, Socket.IO đóng (`dispose()`) lúc Redis đã quit → `handleDisconnect` (Nest gọi không `await` / `catch`) reject → unhandled rejection, Node 20 thoát exit 1 — tái hiện thật trên Docker trước khi sửa.
**Alternatives:** `enableShutdownHooks` + `beforeApplicationShutdown`; chặn handshake mới trong middleware lúc draining; đóng Socket.IO trước khi Redis quit để dọn presence đầy đủ.
**Rejected because:** (1) Redis đóng trước khi rút; (2) client Socket.IO không tự reconnect khi middleware từ chối → phải sửa frontend; (3) thêm logic sắp thứ tự đóng chỉ để dọn presence sớm hơn TTL 60 s.
**Limitations:** NGINX OSS không đọc `/ready` chủ động (chỉ health check thụ động) → xem PROJECT_CONTEXT §7.6. `SIGTERM` lần 2 tắt process ngay (cố ý). Presence của socket trên instance tắt hết hạn theo TTL thay vì báo offline ngay.
**Status:** CONFIRMED — sửa theo review A6 (2026-12-14). Contract: PROJECT_CONTEXT §7.6, §9; `docs/api/endpoint.md` mục Health.

## ADR-044 — NGINX load balancer trước nhiều backend instance (dev: Docker Compose) `[phát sinh kỹ thuật]`
**Decision:** Thêm service `nginx` (`nginx:1.28.0-alpine`) nghe cổng **3001** của máy; backend bỏ `container_name` + `ports`, scale bằng `docker compose up -d --scale backend=N` (**mặc định 1**, theo quyết định của user). Config `infrastructure/nginx/conf.d/default.conf`: `resolver 127.0.0.11 valid=1s ipv6=off`; `upstream { zone; server backend:3001 resolve max_fails=1 fail_timeout=5s; }`; round-robin, không sticky (ADR-006); header WebSocket; `proxy_connect_timeout 1s`; `proxy_next_upstream error timeout` (mặc định không thử lại POST đã gửi); access log có `$upstream_addr`. Backend có `healthcheck` gọi `/ready` (`127.0.0.1` — `localhost` trong alpine ra `::1`), nginx `depends_on: service_healthy`.
**Reason (đo trên bản thử đồ bỏ, 2026-12-14):** DNS Docker trả TTL 600 s → không `valid` thì 75 s vẫn chưa thấy instance mới; `valid=5s` thấy sau 3,9–5,6 s. NGINX lên trước khi DNS có `backend` → `could not be resolved (2: Server failure)`, 502 khoảng 31–34 s → cần `depends_on: service_healthy` (đo: 200 ngay khi `up` xong). DNS Docker **giữ IP** của container đang tắt suốt 10 s rút, chỉ bỏ 0,6–1,7 s sau khi process thoát → NGINX còn nối vào IP chết vài giây: `valid=5s` + `connect_timeout 2s` gặp 6 lỗi 504/5 lần dừng; `valid=1s` + `1s` còn 1/3. Cổng 3001: không phải đổi `.env` frontend, callback đã đăng ký với Google, `livekit.yaml`.
**Kết quả trên project (script đồ bỏ, 2 lần, 15/15 PASS mỗi lần):** scale 1→2 dưới tải: 0 lỗi; NGINX dùng instance mới 1,4–2,1 s sau khi healthy; 40 GET chia 20/20; 2 socket ở 2 instance nhận `meeting:hand` / `meeting:reaction` của nhau (Redis adapter); `docker stop` instance của 1 socket: `server:draining` ngay, bị ngắt sau ~10,3 s, tự nối lại 1 lần vào instance còn lại, snapshot còn tay giơ, exit 0; REST trong lúc dừng 296 + 303 request, 0 lỗi.
**Alternatives:** upstream ghi cứng `backend1`, `backend2`; Traefik (tự phát hiện container); `deploy.replicas: 2` mặc định; backend trả 503 cho mọi request khi đang rút + `proxy_next_upstream http_503`.
**Rejected because:** ghi cứng không scale được bằng một tham số (E1/E2 cần 1, 2, 3 instance); Traefik thêm thành phần ngoài đề cương (đề cương ghi NGINX); 2 instance mặc định tốn RAM gấp đôi khi dev (ADR-016); trả 503 khi rút là đổi ADR-043 vừa chốt.
**Limitations:** NGINX bản miễn phí chỉ health check thụ động — không đọc `/ready` (đó là việc của ALB ở E5). Vẫn có thể có vài 504 ngay sau khi instance thoát (gặp ở bản thử, chưa gặp trên project); chưa tìm được tài liệu giải thích vì sao NGINX thử lại đúng IP chết. Scale từ 0 lên vẫn chịu ~30 s 502. Instance mới mất 57–120 s để healthy vì `nest start:dev` compile. Debug native phải `docker compose stop nginx backend` trước (trùng cổng 3001). Lệnh `docker logs backend-dev` cũ không còn: dùng `docker compose logs -f backend`; các plan cũ trong `docs/task/*` giữ nguyên tên cũ (lịch sử).
**Status:** CONFIRMED (2026-12-14).

## ADR-045 — Ghim tin nhắn Room Chat: field trên `messages`, ghim qua `chat:pin`, danh sách gửi kèm `room:subscribe` `[phát sinh kỹ thuật]`
**Decision:** Thêm `pinnedAt` / `pinnedBy` vào `messages` + partial index `{ roomId: 1, pinnedAt: -1 }` (`pinnedAt: { $type: 'date' }`). Chỉ HOST ghim (`RoomAction.PIN_MESSAGE`), tối đa 3 tin / Room, tin thứ 4 bị từ chối. Ghim / bỏ ghim qua socket `chat:pin { roomId, messageId, pinned }`; server phát `chat:pins_changed` (toàn bộ danh sách) tới `room:{roomId}`. Danh sách ban đầu gửi riêng socket ngay sau `room:subscribe` — **không có REST**. Vượt 3 do bấm đồng thời: ghim xong đếm lại, vượt thì gỡ tin vừa ghim.
**Reason:** Ghim là của chung cả phòng nên phải lưu (reload, reconnect, người vào sau, ràng buộc stateless). Field trên tin nhắn thay vì collection riêng: không thêm join, xoá mềm tin thì tự mất khỏi danh sách ghim. Ghim qua gateway vì `RealtimeModule` đã import `ChatModule` — `ChatService` gọi publisher sẽ tạo vòng import. Gửi danh sách lúc subscribe thay REST: bớt một vòng HTTP (nginx + JWT + guard) mỗi lần mở tab và mỗi lần reconnect; client đã tự subscribe lại khi reconnect nên không cần code tải lại.
**Truy vết:** đề cương §6.3 chỉ nêu luồng chat chung của Room, không nói tới ghim. Yêu cầu trực tiếp của nhóm (2026-12-23): chung cả phòng, chỉ HOST, tối đa 3, đầy thì từ chối.
**Alternatives:** ghim riêng từng người (localStorage); REST `GET /rooms/:roomId/messages/pinned`; collection `pinned_messages`; lock Redis cho giới hạn 3.
**Rejected because:** ghim riêng không đúng yêu cầu "chung cả phòng"; REST tốn thêm request mà không có lợi gì; collection riêng thêm join cho 3 dòng; mỗi Room chỉ một HOST (ADR-020) nên đua chỉ xảy ra khi HOST mở 2 tab — đếm lại là đủ, không cần lock.
**Limitations:** Meeting Chat cũng `room:subscribe` nên mỗi lần vào meeting tốn thêm 1 query (qua index gần như rỗng) cho danh sách bị bỏ qua. Hai lệnh ghim đúng cùng lúc khi còn 1 chỗ có thể cùng bị gỡ (người dùng bấm lại).
**Status:** CONFIRMED (2026-12-23); spec/plan: `docs/task/chat/pinned-messages-spec-plan.md`.

## ADR-046 — Hẹn lịch họp: collection riêng `meeting_schedules`, chỉ hiển thị, REST không realtime `[phát triển thêm]`
**Decision:** Thêm collection `meeting_schedules` (`roomId`, `title`, `scheduledAt`, `endsAt`, `createdBy`) + index `{ roomId: 1, endsAt: 1 }`. Chỉ HOST tạo / huỷ (dùng lại `RoomAction.MANAGE_MEETING`). 4 REST: `POST /rooms/:roomId/schedules`, `GET /rooms/:roomId/schedules`, `GET /schedules/upcoming`, `DELETE /schedules/:scheduleId`. Lịch không tạo meeting, không tạo room LiveKit — đến giờ HOST vẫn bấm "Bắt đầu cuộc họp". Hiển thị ở dashboard ("Cuộc họp sắp tới") và tab Cuộc họp của phòng; hẹn được ở cả hai nơi.
**Reason:** Vòng đời `meetings` (unique partial index ACTIVE, `startedAt` mặc định, job kiểm HOST, webhook LiveKit) giả định meeting đã có room LiveKit; thêm trạng thái `SCHEDULED` sẽ phải sửa tất cả chỗ đó. Collection riêng không đụng code meeting đang chạy. Lưu sẵn `endsAt` để lọc "chưa kết thúc" bằng index thay vì tính `scheduledAt + duration` trong query. Không realtime vì lịch không cần tức thời; mọi thứ ở Mongo nên đúng với nhiều instance.
**Truy vết:** đề cương §6.3 chỉ nêu "một phòng mở nhiều buổi meeting" và "lịch sử meeting"; không có hẹn lịch. Yêu cầu trực tiếp của nhóm (2026-12-23): chỉ HOST, có huỷ lịch, hiện ở dashboard và trong phòng. Nhãn `[phát triển thêm]` do nhóm chọn.
**Sửa đổi 2026-12-23 (nhóm yêu cầu):** thêm chuông thông báo (ADR-041) khi hẹn lịch (`MEETING_SCHEDULED`), huỷ lịch (`MEETING_SCHEDULE_CANCELLED`) và nhắc trước 15 phút (`MEETING_REMINDER`, gửi cả HOST). Nhắc bằng `@Cron` mỗi phút trên mọi instance; field `remindedAt` + `findOneAndUpdate` nguyên tử để mỗi lịch chỉ 1 instance nhắc (cùng cách job kiểm HOST, §7.5) — không cần lock Redis. Nhận lịch trước rồi mới gửi: lỗi giữa chừng → mất nhắc lịch đó, không bao giờ nhắc 2 lần. Lịch tạo khi chỉ còn ≤ 15 phút → set `remindedAt` ngay, thông báo hẹn lịch là đủ. `[phát sinh kỹ thuật]` text thông báo tạo sẵn ở backend nên giờ in theo UTC+7 cố định (giống `getMyStats`); người dùng ở múi giờ khác thấy giờ Việt Nam.
**Alternatives:** thêm `MeetingStatus.SCHEDULED` vào `meetings`; phát `room:changed` khi có lịch mới; job nhắc dùng lock Redis; frontend tự đổi giờ trong text.
**Rejected because:** `SCHEDULED` đụng unique index + job + webhook của meeting; realtime danh sách lịch ngoài phạm vi yêu cầu; `remindedAt` trong Mongo đã đủ nguyên tử nên lock Redis thừa; text thông báo là chuỗi chung cho mọi loại (ADR-041), thêm field thời gian riêng phải đổi format thông báo.
**Limitations:** Thành viên khác chỉ thấy lịch mới khi tải lại. Dashboard xác định "phòng tôi là HOST" từ trang đầu `GET /rooms` (20 phòng) — HOST của phòng thứ 21 trở đi không hẹn / huỷ được từ dashboard (vẫn làm được trong phòng). Không chặn hai lịch trùng giờ. Server tắt đúng lúc cần nhắc → lịch đã qua giờ bắt đầu thì không nhắc bù. Dashboard / tab không tự tải lại khi nhận thông báo lịch.
**Status:** CONFIRMED (2026-12-23); spec/plan: `docs/task/meeting/meeting-schedule-spec-plan.md`.

## ADR-047 — Tab Tài liệu của phòng: lọc trên `GET /rooms/:roomId/messages` (`kind`, `q`), không thêm collection `[phát triển thêm]`
**Decision:** Tab "Tài liệu" trong phòng hiện ảnh / file / link đã gửi trong chat, tìm được theo tên file. Backend thêm query `kind=image|file|link` và `q` vào endpoint lịch sử chat có sẵn. `image` / `file`: tìm trước trong `files` (cùng `roomId`, `CHAT_ATTACHMENT`, `READY`, `mimeType` ảnh / không ảnh, `originalName` chứa `q`) rồi lấy tin có `fileId $in` danh sách đó. `link`: regex `https?://` trên `content`; frontend tự tách link. Thêm index `files { roomId: 1, createdAt: -1 }`. Frontend dùng lại `ChatFileAttachment` (ảnh xem trước, trình xem ảnh, nút tải).
**Reason:** Dùng lại phân trang (`before`), lọc `meetingId`, kiểm quyền thành viên và map file metadata đã có — không thêm endpoint, không đổi schema `messages`. Lọc `files` trước dễ đọc hơn aggregate `$lookup`; tin đã xoá tự bị loại vì vẫn lọc `messages.deletedAt`.
**Truy vết:** đề cương §5.8 chỉ nêu "lưu trữ nội dung trao đổi". Yêu cầu trực tiếp của nhóm (2026-12-24): tab chứa ảnh, file, link + lọc theo buổi họp + tìm theo tên file. **Sửa đổi 2026-12-24:** bỏ ô lọc theo buổi họp ở frontend theo yêu cầu nhóm (backend vẫn nhận `meetingId` như trước, chỉ frontend không gửi).
**Alternatives:** endpoint riêng `GET /rooms/:roomId/files`; lưu `mimeType` / cờ `hasLink` vào `messages`; aggregate `$lookup`.
**Rejected because:** endpoint riêng lặp lại phân trang + quyền; thêm field vào `messages` phải migrate tin cũ; `$lookup` khó đọc hơn mà không cần ở quy mô đồ án.
**Limitations:** `link` quét regex mọi tin của phòng (không dùng được index cho `content`). `$in` theo danh sách file của phòng — phòng có rất nhiều file thì danh sách dài. Mỗi ảnh nhỏ xin 1 presigned URL (như chat).
**Status:** CONFIRMED (2026-12-24).

## ADR-048 — Kích hoạt tài khoản qua email ngay trong bước đăng nhập `[phát sinh kỹ thuật]`
**Decision:** Đăng ký tạo tài khoản `isActivated: false`, không cấp phiên, gửi email link `/login?activate=<token>`. `POST /auth/login` nhận thêm `activationToken`: đúng mật khẩu và đúng token → kích hoạt rồi cấp phiên; chưa kích hoạt → `403`. Hash token lưu ở Redis `auth:activation:{userId}`, TTL 15 phút; hết hạn thì lần đăng nhập sau tự gửi link mới, gửi email lỗi thì xoá token để gửi lại ngay. Đặt lại mật khẩu cũng kích hoạt tài khoản. Google trùng email với tài khoản chưa kích hoạt → kích hoạt, xoá mật khẩu và bỏ `local` khỏi `providers`. Chưa cấu hình Brevo → tài khoản dùng được ngay.
**Reason:** Trước đây đăng ký không xác minh email, nên ai cũng tạo được tài khoản bằng email của người khác. Sau khi kích hoạt người dùng vẫn phải đăng nhập, nên gộp vào `POST /auth/login` không thêm bước nào và không cần API mới. Token ở Redis tự hết hạn, dùng chung mọi backend. Xoá mật khẩu khi gắn Google vì mật khẩu đó có thể do người khác đặt trước.
**Truy vết:** đề cương §5.4 chỉ nêu "đăng ký, đăng nhập và quản lý tài khoản người dùng", không nêu kích hoạt.
**Alternatives:** API kích hoạt và API gửi lại email riêng; collection token như `password_reset_tokens`; JWT làm token kích hoạt.
**Rejected because:** API riêng thêm endpoint mà người dùng vẫn phải đăng nhập; collection thừa vì token chỉ sống 15 phút; JWT ký cùng `JWT_SECRET` sẽ bị `JwtStrategy` nhận như access token.
**Limitations:** Đăng ký từ link mời `/join/<mã>` phải mở lại link sau khi kích hoạt. Tài khoản không bao giờ kích hoạt vẫn giữ email và username (chủ email lấy lại bằng "Quên mật khẩu"). Script `tests/load/*` chỉ tự đăng ký được khi backend không cấu hình Brevo.
**Status:** CONFIRMED (2026-12-26). `isActivated` mặc định `true` nên tài khoản cũ không cần migration.
