# T13 — Rà soát và sửa lỗi ứng dụng trên nhánh `staging-ec2`

Ngày 20/12/2026, Claude Code thực hiện theo hướng dẫn T13 của nhóm. Nhãn **[phát sinh kỹ thuật]**: các lỗi dưới đây phát hiện khi rà soát, không có trong đề cương. Chưa commit. Không chạm hạ tầng, AWS, CI/CD, script load, dữ liệu T11, package hay lockfile. Không thử trên AWS hay thiết bị thật.

## Môi trường kiểm thử

- Frontend chạy `npm run dev` native ở cổng 3000. Mọi REST tới `localhost:3001` được mock bằng `page.route`. Socket.IO được giả lập ở mức giao thức Engine.IO v4 bằng `page.routeWebSocket`, gồm handshake, CONNECT namespace `/meeting`, nhận/gửi event, đóng transport như lúc backend thoát và từ chối kết nối như lúc chưa có backend nào nhận.
- **Không dùng backend local**: `backend/.env` đang trỏ MongoDB Atlas dùng chung. LiveKit local gửi webhook về backend đó nên cũng không dùng làm fixture.
- `frontend/node_modules` chưa có `@playwright/test`. `package.json` đã khai báo nhưng thư mục cài từ trước PR #23. Để không đụng package/lockfile, tôi cài `@playwright/test@1.66.1` vào thư mục tạm ngoài repo, chạy bằng Chrome hệ thống (`channel: 'chrome'`) và cấu hình proxy chết, bỏ qua `localhost:3000`. Mọi request chưa mock tới `localhost:3001` đều thất bại, đã kiểm bằng probe cho fetch và WebSocket. Cấu hình này nằm ngoài repo. Muốn chạy lại trong repo, cần `npm install` trong `frontend/` để cài theo lockfile và `npx playwright install chromium`.
- Backend unit test dùng mock, không kết nối DB hay Redis.

## Đã sửa và kiểm chứng

Cả 5 test mới đều **trượt trên code cũ**. Sau khi sửa, chạy lại đúng các test đó và chúng đạt. Riêng test chat còn được kiểm lại bằng cách tạm gỡ dòng sửa: test trượt, khôi phục thì đạt.

### 1. Lỗi tạm thời khi refresh làm mất phiên hợp lệ, đẩy về login và văng khỏi buổi học

| | |
|---|---|
| Tái hiện | (a) Tải trang, lần `POST /auth/refresh` đầu nhận 502. (b) Đang ở trang, đến hạn refresh định kỳ thì nhận 503, như lúc LB/Nginx chưa bỏ backend đang rút (ADR-044 ghi nhận vài 504 sau khi instance thoát). |
| Mong đợi | Cookie refresh vẫn hợp lệ nên giữ phiên và thử lại. Chỉ về login khi backend trả 401. |
| Thực tế | `requestRefresh()` coi mọi lỗi (mạng, 5xx) là `null`, nên token bị xoá. `AuthRouteGuard` thay trang bằng spinner rồi `router.replace('/login?returnUrl=…')`. Nếu đang họp, `MeetingWorkspace` bị unmount và LiveKit ngắt. Test (a) và (b) đều thấy heading "Đăng nhập vào tài khoản". |
| File | [auth.context.tsx](../../frontend/src/context/auth.context.tsx) |
| Ảnh hưởng | Cao khi scale-in/deploy. Người đang học có thể bị đá khỏi buổi học về trang đăng nhập dù phiên còn hạn. |
| Bản sửa | `requestRefresh` ném lỗi khi gặp lỗi mạng hoặc 5xx, vẫn trả `null` với 4xx. Khi tải trang, thử thêm một lần sau 2 giây rồi mới coi là chưa đăng nhập. Refresh định kỳ giữ token hiện tại, vì còn khoảng 60 giây, rồi thử lại mỗi 2 giây cho đến khi nhận 200 hoặc 4xx. Hẹn giờ được dọn khi effect huỷ. Không nới xác thực: 401 vẫn xoá phiên ngay, token không đi qua URL. |

### 2. Nối lại Socket.IO không tải lại dữ liệu, sót thay đổi xảy ra lúc mất kết nối

| | |
|---|---|
| Tái hiện | Thành viên mở trang phòng. Socket bị đóng như lúc backend thoát. Trong khoảng mất kết nối, chủ phòng bắt đầu buổi học. Tương tự, ở `/rooms`, người dùng được duyệt vào phòng mới lúc socket đang mất. |
| Mong đợi | Sau khi nối lại, trang phản ánh đúng dữ liệu: có nút "Tham gia cuộc họp" và có phòng mới. |
| Thực tế | `room:changed` phát vào `user:{id}` trong lúc socket mất kết nối thì không được gửi lại. Client nối lại, đăng ký presence lại nhưng không gọi lại REST nên nút và phòng mới không xuất hiện. `NotificationBell` đã tải lại khi `connect`, còn hai chỗ này thì chưa. |
| File | [RoomView.tsx](../../frontend/src/features/room/components/RoomView.tsx), [useRoomEventsKey.ts](../../frontend/src/features/room/hooks/useRoomEventsKey.ts) |
| Ảnh hưởng | Trung bình. Dữ liệu cũ hiển thị đến lần thay đổi kế tiếp hoặc F5. T10 đo khoảng mất kết nối khoảng 2,35 giây. |
| Bản sửa | Trong handler `connect` của chính socket, các lần sau lần đầu sẽ tăng `reloadKey` (RoomView) hoặc `key` (hook). Event không mang dữ liệu nên client tải lại REST giống lúc nhận `room:changed`. Không dùng `socket.io.on("reconnect")` vì Manager có thể dùng chung qua cache của socket.io-client, listener sẽ không được gỡ. |

### 3. Chat giữ thông báo lỗi kết nối cũ sau khi đã nối lại

| | |
|---|---|
| Tái hiện | Đóng transport. Lần nối lại đầu bị từ chối và nhận `connect_error`. Lần sau nối được. |
| Mong đợi | Kết nối lại thì mất thông báo lỗi. |
| Thực tế | `useRoomChat` đặt `error` khi `connect_error` nhưng không xoá khi `connect`. `MeetingChat` hiện `error` không tự ẩn, nên trong buổi học dòng lỗi đỏ còn mãi dù chat đã chạy. `RoomChat` tự ẩn sau 3 giây. Test trên `RoomChat` vẫn thấy lỗi tồn tại sau khi đã nối lại. |
| File | [useRoomChat.ts](../../frontend/src/features/chat/hooks/useRoomChat.ts) |
| Ảnh hưởng | Thấp, gây hiểu nhầm. Chỉ xảy ra khi lần nối lại đầu thất bại, ví dụ cả cụm tạm không nhận hoặc chỉ có một backend restart. |
| Bản sửa | `setError("")` trong handler `connect`. |

## Đã kiểm tra, chưa thấy lỗi

| Mục | Cách kiểm | Kết quả |
|---|---|---|
| Refresh định kỳ nhận 401 (hết phiên thật) | Playwright | Về `/login?returnUrl=/rooms/<id>` |
| Bấm "Tham gia cuộc họp" | Playwright, mock cả context | Mở tab mới `/meetings/<id>?roomId=…`, tab phòng giữ nguyên |
| Popup bị chặn (`window.open` trả `null`) | Playwright | Mở buổi học ngay trong tab hiện tại |
| Mở trực tiếp URL buổi học khi hết phiên | Playwright | Về login, `returnUrl` giữ cả query `roomId` |
| F5 trang buổi học khi còn phiên | Playwright | Không về login, mỗi lần tải gọi refresh một lần |
| Chat sau khi nối lại | Playwright | Gửi lại `room:subscribe`. Tin đến cả qua socket lẫn lịch sử REST chỉ hiện một lần. `chat:send` đi qua socket mới. Không nhân đôi listener. |
| Đăng xuất | Playwright | Đóng mọi socket, 3 giây sau không có kết nối mới |
| Hai tab refresh đồng thời | Đọc `auth.service.ts` (ân hạn 10 giây, `findOneAndUpdate` có điều kiện) và chạy backend spec | Đúng thiết kế. T10 đã đo trên AWS. |
| Bảng vẽ khi nối lại | Đọc `useWhiteboardSync.ts` | `connect` gửi `meeting:join`. Chỉ gửi `wb:*`, giơ tay, cảm xúc, AI sau khi nhận snapshot (`joined`). Snapshot xoá map version rồi `flush` phần vẽ lúc mất mạng. Listener gắn một lần mỗi effect. Rời trang gửi `meeting:leave` rồi `disconnect`, không tự nối lại. |
| Shutdown | Đọc `main.ts` và `shutdown.service.ts` | `/ready` trả 503 khi rút, giữ nguyên theo ADR-043. `app.close()` đóng engine nên client nhận `transport close` và tự nối lại, khớp T10. |

## Chưa kiểm chứng

- **Luồng 3, màn hình hẹp**: không có fixture buổi học local. Trang họp cần LiveKit thật, còn LiveKit local gửi webhook về backend dùng Atlas. Phân tích code:
  - Ở ≤1020 px, `globals.css` ẩn `.video-rail` (`display: none`). Ở chế độ Tự động, camera người khác không được hiển thị, adaptiveStream tạm dừng track nên kích thước 0 × 0 và số khung không tăng trong khi audio vẫn tăng. Điều này khớp quan sát T08 ca 18: **video bị ẩn do layout, không phải mất kết nối**.
  - Có thể chuyển sang Lưới qua Thêm → Công cụ → Lưới. Nhóm nút thứ hai bị ẩn nhưng menu "Thêm" vẫn hiện. Trên thiết bị không hover, nút ghim luôn hiện (`@media (hover: none)`).
  - Ghim luồng chia sẻ khi đang ở Lưới chỉ lưu lựa chọn. Phải quay về Tự động mới thấy luồng được ghim. Đây là thiết kế đã ghi ở mục "Chế độ Lưới/Tự động" ngày 14/12, chưa chứng minh là lỗi nên giữ nguyên.
- Lỗi chat cũ trong `MeetingChat` khi đang họp: bản sửa nằm ở hook dùng chung và đã kiểm qua `RoomChat`, chưa thấy trực tiếp trong buổi học.
- Chủ phòng bắt đầu buổi học qua hộp thoại có PreJoin camera, popup trên điện thoại thật, phiên hết hạn trên AWS.

## Quan sát chưa sửa, cần thảo luận

1. `MeetingWorkspace` gọi lại `POST /meetings/:id/join` mỗi lần access token đổi (khoảng 14 phút) vì `token` nằm trong deps. LiveKit đã kết nối nên `Room.connect` bỏ qua, giao diện không đổi. Mỗi lần gọi, backend vẫn hỏi LiveKit `roomExists`. Nếu LiveKit trả "không có room" thì buổi học bị chốt ENDED (spec §9.1).
2. `NotificationBell`, `useRoomEventsKey` và socket presence của `RoomView` tạo socket mới mỗi lần refresh token. Trong lúc đó trạng thái online chớp tắt, RoomView tải lại REST. Bug 4 (14/12) mới sửa phần chat và bảng vẽ.
3. Bộ e2e chạy trên `next dev` dễ trượt khi route phải compile lại. Log ghi `/register` compile 12,5 giây và 32,3 giây, lâu hơn timeout 5 giây của `navigation.spec.ts`. Chạy riêng hoặc sau khi làm nóng route thì đạt 15/15. Nên chạy e2e trên server đã làm nóng hoặc `next start`.

## Lệnh đã chạy

| Lệnh | Kết quả |
|---|---|
| `playwright test session-reconnect` trên code cũ | 3 đạt, 5 trượt đúng lý do (bug 1a, 1b, 2 trang phòng, 2 danh sách, 3) |
| Cùng lệnh sau khi sửa, `--repeat-each=2` | 24/24 đạt (12 test, gồm 4 test tab buổi học bổ sung) |
| Test chat khi tạm gỡ bản sửa / khôi phục | trượt / đạt |
| Spec bản cuối (mock "từ chối kết nối" bằng gói Engine.IO lỗi), `--repeat-each=2` | 23/24. Test 401 trượt 1 lần do `/login` đang compile lại ngay sau khi file vừa đổi, ảnh chụp thấy chỉ báo compile của Next. Chạy riêng `--repeat-each=5` đạt 5/5. |
| Toàn bộ e2e (40 test, bản cuối) sau khi làm nóng route | 40/40 đạt. Hai lần chạy trước đó có 1 test trượt do compile như mục 3 ở trên. |
| `npx tsc --noEmit` (frontend) | 0 lỗi trong `src/`. Lỗi còn lại đều do thiếu `@playwright/test` trong `node_modules`, có từ trước, ở cả file test cũ. File test mới đạt `tsc --strict` với type từ thư mục tạm. |
| `npx next lint --file …` (5 file sửa/thêm) | 0 lỗi, 1 cảnh báo có sẵn ở `useRoomChat.ts:254` |
| `npm --prefix backend test -- src/modules/auth src/modules/realtime src/modules/health` | 8 file, 121/121 đạt. Backend không sửa. |
| `git diff --check -- frontend` | Đạt |

## File do T13 thay đổi

- `frontend/src/context/auth.context.tsx`
- `frontend/src/features/room/components/RoomView.tsx`
- `frontend/src/features/room/hooks/useRoomEventsKey.ts`
- `frontend/src/features/chat/hooks/useRoomChat.ts`
- `frontend/tests/session-reconnect.spec.ts` (mới, 12 test)
- `docs/testing/T13-app.md` (mới), một mục trong `docs/progress.md`

## Ảnh hưởng T14

- Không đổi hợp đồng HTTP, Socket.IO, shutdown, cấu hình, build hay dependency. `/ready` vẫn trả 503 khi rút.
- Khi ALB rút target, `/auth/refresh` gặp 5xx sẽ được client thử lại sau 2 giây thay vì đăng xuất. Lỗi 5xx do hạ tầng không còn làm mất phiên, nhưng vẫn nên ghi lại số 5xx trong thí nghiệm.
- Mỗi lần socket nối lại, trang phòng gọi lại 4 REST: phòng, thành viên, buổi học và tin mới nhất ở tab Tổng quan. HOST gọi thêm danh sách chờ. Trang danh sách phòng gọi 1 REST, dashboard gọi 2. Khi scale-in, các client của instance bị rút sẽ cùng tạo một đợt request. Ví dụ 20 người ở trang phòng tạo khoảng 80 GET. Nên tính vào phép đo T14.

## Prompt bàn giao cho Codex review

```text
Review T13 trên nhánh staging-ec2 (chưa commit). Chỉ đọc và chạy test cục bộ có mock;
không commit/push/reset/stash, không chạm AWS/infra/CI, không dùng backend local
(backend/.env trỏ Atlas dùng chung).

Đọc docs/testing/T13-app.md trước. Phạm vi review là 4 file frontend:
- frontend/src/context/auth.context.tsx: requestRefresh ném lỗi khi gặp lỗi mạng/5xx, trả null khi 4xx;
  khi tải trang thử thêm 1 lần sau 2 s; refresh định kỳ thử lại mỗi 2 s, dọn hẹn giờ khi effect huỷ.
  Câu hỏi: còn đường nào khiến phiên hợp lệ bị xoá, hoặc phiên hết hạn (401) không bị xoá?
  Retry vô hạn mỗi 2 s khi backend sập lâu có chấp nhận được với đồ án không?
- RoomView.tsx và useRoomEventsKey.ts: tải lại REST ở mỗi lần `connect` sau lần đầu.
  Câu hỏi: có trường hợp nào tải lại lặp vô hạn hay bỏ sót không (token đổi → socket mới
  thì connectedBefore reset về false)?
- useRoomChat.ts: setError("") trong handler connect.
Test: frontend/tests/session-reconnect.spec.ts (12 test; mock REST bằng page.route,
giả lập Socket.IO Engine.IO v4 bằng routeWebSocket). Cần `npm install` trong frontend
(cài @playwright/test theo lockfile) + `npx playwright install chromium`, frontend dev ở :3000,
và bảo đảm không có request nào tới backend thật (test đã mock toàn bộ :3001).
Đối chiếu mục "Ảnh hưởng T14" (đợt REST khi nối lại) với kế hoạch đo T14.
Ghi kết quả review dạng câu hỏi kèm bằng chứng (file:dòng).
```
