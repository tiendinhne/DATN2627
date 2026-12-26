progress.md được cập nhật sau mỗi task. Ghi task đã xong, commit nào, quyết định nảy sinh trong lúc code và chỗ nào lệch khỏi tài liệu. Phiên sau chỉ cần đọc file này.

## 2026-12-26 — Kích hoạt tài khoản qua email sau khi đăng ký [phát sinh kỹ thuật]

- **Đã làm:** nhánh `feat/account-activation` từ `dev` (`94fe05a`), chưa commit. Đăng ký không tự đăng nhập nữa; mở link trong email rồi đăng nhập là kích hoạt. Không thêm endpoint, không thêm collection. Chi tiết ở ADR-048 và `docs/api/endpoint.md` mục Auth.
  - Backend: `users.isActivated`; `AuthService.register` / `login`; `LoginDto.activationToken`; port email thêm `isConfigured`, `sendActivationLink` (hai loại email dùng chung một khung HTML).
  - Frontend: `RegisterForm` có màn hình "Kiểm tra hộp thư của bạn"; `LoginForm` đọc `?activate=` và gửi kèm khi đăng nhập.
- **Quyết định lúc duyệt:** gắn Google vào tài khoản chưa kích hoạt thì bỏ luôn `local` khỏi `providers`, vì `hasPassword` tính từ `providers`; gửi email lỗi thì xoá token ở Redis để lần đăng nhập sau gửi lại ngay.
- **Kiểm tra:** 19 test mới và 1 test cũ sửa lại, viết trước khi code: 15 trượt, 5 đạt sẵn (4 ca DTO, 1 ca tài khoản đã kích hoạt). Backend `npx vitest run` 570/570, lint và `npm run build` sạch; frontend `npm run build` sạch, Playwright 40/40 trên bản production. Chạy thật 12 kịch bản với 2 backend + Mongo + Redis (chặn lời gọi Brevo để đọc email): đăng ký ở backend A kích hoạt ở backend B, token sai / hết hạn, Brevo lỗi, tài khoản cũ không có `isActivated`, đặt lại mật khẩu, gắn Google. Thử cả luồng trên trình duyệt.
- **Lệch khỏi tài liệu:** `DB_DESIGN.md` C.1 `users` chưa có `isActivated` (mục này đã thiếu sẵn `username`, `googleId`, `providers`) và Phần E chưa có key `auth:activation:{userId}`.
- **Còn lại:** chưa thử với Brevo và Google OAuth thật. `tests/load/staging-session.mjs` không tự đăng ký được trên server có Brevo.

## 2026-12-24 — Sửa README và architecture.md cho khớp staging (trước khi gắn `v1.0.0`) [phát sinh kỹ thuật]

- Code đã chốt ở `dev` `8e50e6d` / `staging-ec2` `304a033` (đang chạy trên EC2). Chỉ sửa tài liệu, không đổi code.
- `README.md`: cách chạy theo ADR-016 (backend + dịch vụ trong Docker, frontend `npm run dev` native, Nginx cổng 3001), lệnh test, tóm tắt staging và CI/CD, vai trò 3 nhánh, mục lục tài liệu. Bỏ câu "sửa `backend/src` tự reload", vì backend trong Docker thường phải restart mới nạp code.
- `docs/architecture/architecture.md`:
  - §1 vẽ lại topology staging thật: một tên miền, Nginx trước frontend và 2 backend, Redis và MongoDB rs0 cùng máy, EC2 LiveKit riêng với Nginx stream SNI cho RTC và TURN/TLS 443. Thay sơ đồ Vercel, `api.`, 3 backend của kế hoạch ban đầu, có ghi chú phần lệch.
  - §2 bỏ chữ "(Vercel)".
  - §4 sửa module map theo mã thật: không có `config/env.schema.ts`, module `files/` và `whiteboard/domain|ports`. Object storage nằm ở `chat/ports|adapters`, auth có port email Brevo, có `notifications/`.
  - §6 chuyển `Message` sang Room (chat theo room) và thêm `MeetingSchedule`.

## 2026-12-24 — Sửa test UI làm CI `staging-ec2` đỏ sau PR #29 [phát sinh kỹ thuật]

- **Triệu chứng:** CI `staging-ec2` (push `d54f4d5`, `ef6ed57`) đỏ ở bước "Test staging UI on the production build", nên không deploy được (job `release` cần CI xanh). CI của `dev` không chạy bước này nên PR #29 vẫn xanh.
- **Nguyên nhân:** PR #29 cho `RoomView` gửi thêm `room:subscribe` (chấm đỏ tab Trò chuyện), nên trang phòng có 2 socket cùng subscribe. 3 test chat trong `session-reconnect.spec.ts` vẫn đếm 1 (nối lại: 2). Là test cũ, không phải lỗi app.
- **Đã làm:** nhánh `fix/e2e-room-subscribe-count` từ `dev` (`c53f81a`), chỉ sửa test: đếm 2 (nối lại: 4). Kiểm như CI: `next build` + `next start` + 4 spec → 36/36 (trước khi sửa: 33 đạt, 3 trượt `Expected 1, Received 2`).
- **Rà soát bảo mật trước deploy** (chỉ đọc): không có lỗi mới; 4 điểm cũ (rate limit auth, forgot-password 404, không validate env, thiếu security header) và `npm audit` (toàn loại DoS, không critical) để ở phần hạn chế, chủ dự án quyết định không chạy `npm audit fix`.

## 2026-12-24 — Đồng bộ báo cáo kiểm thử T08–T15 và script đo từ `staging-ec2` sang `dev` [phát sinh kỹ thuật]

- **Đã làm:** nhánh `docs/sync-staging-tests` tách từ `dev` (`9a693a5`), commit `bcd0bf8`, PR vào `dev`. `staging-ec2` đã merge `dev` ở `d54f4d5`. Lấy từ `staging-ec2`: `docs/testing/T08-aws.md`, `T10-aws.md`, `T11-benchmark.md`, `T11/charts/*`, `T11/summary.{json,md}`, `T13-app.md`, `T14-aws.md`, `T14/*`, `T15-cicd.md`, các script `tests/load/` (T10/T11), và các mục T08–T15 trong file này (ghép trước các mục 22–23/12 của `dev`, không mất dòng nào).
- **Không đưa sang:** `infrastructure/` (staging-ec2, t14-asg, t14-data, livekit/staging-ec2), `.github/workflows/staging-ec2.yml`, `.gitignore`. Đây là cấu hình riêng của `staging-ec2`.
- **Quyết định:** giữ dữ liệu đo thô T11 (`docs/testing/T11/local/`, `sfu/`, commit `20fa09c`) trong git trên `dev`. Đã kiểm tra: chạy lại `t11-summarize.py` trên dữ liệu này cho ra `summary.json`, `summary.md` giống hệt bản trên `staging-ec2` (chỉ khác ký tự xuống dòng) và 6 chart giống hệt từng byte. `staging-ec2` bỏ hai dòng ignore T11 trong `.gitignore` cho khớp.
- **Lệch:** 41 link tương đối tới `infrastructure/` (trong file này, T10, T14, T14/README, T15) đổi thành link GitHub tới nhánh `staging-ec2`, vì `dev` không có thư mục đó.

## 2026-12-23 — Nút tải xuống ảnh trong chat tải luôn; chấm đỏ tab Trò chuyện [phát sinh kỹ thuật]

- **Tải xuống ảnh:** trước đây bấm tải xuống ảnh thì mở link ảnh, vì URL ký `inline` và `<a download>` bị bỏ qua với link khác origin (S3). Thêm query `download=1` cho `GET /rooms/:roomId/files/:fileId/download-url` (`DownloadUrlQueryDto`, chỉ nhận `1`) → adapter ký `attachment`. Port `ObjectStoragePort.createDownloadUrl` thêm `download?` (avatar không đổi). Frontend: `getDownloadUrl(..., true)` cho nút tải xuống; ảnh xem trước giữ inline. Chọn cách này thay vì tải blob ở frontend: không nạp cả file vào RAM, có thanh tiến trình của trình duyệt, không phụ thuộc CORS GET của bucket ở từng môi trường.
- **Chấm đỏ tab Trò chuyện:** socket trang phòng (`RoomView`) `room:subscribe` thêm để nghe `chat:new`; tin của người khác khi đang ở tab khác → chấm đỏ, mở tab thì tắt. Chỉ tính tin đến lúc trang đang mở (không lưu mốc đã đọc).
- **Kiểm tra:** 4 test mới (1 service, 3 adapter — ký presigned offline bằng credential giả), 2 test `download = true` trượt trước khi code. Backend 534/534, build sạch; frontend `tsc --noEmit` sạch. Chưa thử trên trình duyệt.

## 2026-12-23 — Ghim tin nhắn Room Chat (tối đa 3, chỉ HOST) [phát sinh kỹ thuật]

- **Đã làm:** nhánh `fix/21Dec`, commit `c0e3c96` (gộp chung với các mục cùng ngày). Backend container phải `docker compose restart backend` mới chạy code mới (watch không bắt được thay đổi trên Windows). Spec/plan: `docs/task/chat/pinned-messages-spec-plan.md`, ADR-045.
  - Backend: `RoomAction.PIN_MESSAGE` (HOST); `messages.pinnedAt` / `pinnedBy` + partial index `{ roomId, pinnedAt }`; `ChatService.listPinned` / `setPinned` (kiểm HOST, tin thuộc Room và chưa xoá, tối đa 3, đếm lại sau khi ghim để chặn 2 tab bấm cùng lúc); DTO `ChatPinDto`; gateway `chat:pin`, `room:subscribe` gửi kèm danh sách ghim; `RealtimePublisher.publishChatPins`.
  - Frontend: `useRoomChat` thêm cờ `pinsEnabled`, state `pinnedMessages`, hàm `setPinned`; `RoomChat` có thanh "Tin đã ghim" (bấm để nhảy tới tin, dùng lại `around`), nút ghim khi hover (chỉ HOST, đủ 3 thì vô hiệu); `RoomView` truyền `isHost`. CSS có chế độ night.
- **Quyết định lúc thiết kế:** bỏ REST `GET /messages/pinned` đã định ban đầu, gửi danh sách ngay sau `room:subscribe` (ít hơn 1 vòng HTTP mỗi lần mở tab / reconnect). Ghim đi qua gateway vì `RealtimeModule` đã import `ChatModule`, `ChatService` gọi publisher sẽ tạo vòng import.
- **Tài liệu:** PROJECT_CONTEXT §9, `docs/api/endpoint.md` (mục Socket.IO chat), `docs/database/DB_DESIGN.md` C.7 + bảng index, ADR-045.
- **Kiểm tra:** 12 test mới (8 service, 4 gateway — gồm 2 test cho `room:subscribe`) đã trượt trước khi code. Sau khi code: backend `npx vitest run` 530/530, `npm run build` sạch; frontend `tsc --noEmit` sạch, `npm run build` qua. **Chưa thử trên trình duyệt**, chưa thử với `--scale backend=2`.

## 2026-12-23 — Chỉnh giao diện meeting [phát sinh kỹ thuật]

- **Đã làm:** nhánh `fix/21Dec`, commit `c0e3c96`. Thêm sau: menu cuộc họp ở hàng cuối xổ lên trên (`:last-child`). Chỉ frontend (`MeetingWorkspace.tsx`, `VideoRail.tsx`, `globals.css`), không đổi API / schema / realtime.
  - Kéo đổi độ rộng panel bên phải (278px → 45% màn hình, tối đa 560px) và video-rail (150px → 35%, tối đa 420px). Độ rộng không lưu.
  - Video-rail chia cột theo độ rộng, ô 4:3; ≤3 track thì một cột. Chiều cao ô tối đa 35vh (rail) / 70vh (lưới).
  - `chat-context` trong panel meeting luôn dùng màu tối (panel luôn nền tối).
  - ≤760px: panel mở thì `meeting-body` chừa `padding-right: 250px`, stage không bị che; ≤480px không chừa.
  - Ở chế độ lưới bấm ghim một ô → về chế độ tự động.
  - Nút `destructive-outline` có style night.
  - Đã thêm rồi gỡ nút ẩn/hiện bảng vẽ theo yêu cầu — không còn trong code.
- **Kiểm tra:** `tsc --noEmit` sạch. Chưa xem trên trình duyệt.

## 2026-12-22 — Sửa 2 trong 4 ca còn lại của T13 (đua refresh/logout, khe hở khi socket kết nối) [phát sinh kỹ thuật]

- **Đã làm:** nhánh `fix/21Dec`, chưa commit. Ban đầu làm trên `fix/logout-refresh-race` tách từ `dev`, sau đó chuyển sang `fix/21Dec` theo yêu cầu. Bốn ca đến từ lượt review T13 của Codex (xem mục T15 ngày 21/12 trên `staging-ec2`).
- **Ca 1 (đua refresh/logout):** trước đây phiên thật có thể còn sống sau khi logout. Thứ tự là refresh xoay vòng T1 sang T2, logout tới sau nhưng chỉ thu hồi T1 (đã bị thu hồi), và nếu cookie T2 về trình duyệt sau `clearCookie` thì F5 lại vào được. Đã sửa cả hai phía:
  - Backend `logout`: nếu không thu hồi được gì và token vừa bị xoay vòng trong 10 s (`ROTATION_GRACE_MS`, cùng điều kiện với `refresh`) thì thu hồi luôn `replacedByTokenHash`. Token xoay vòng đã quá 10 s thì không đụng tới token thay thế, để ai giữ token cũ cũng không đá được phiên hiện tại.
  - Backend `refresh`: ở nhánh thua cuộc đua, đọc lại doc. Chỉ cho ân hạn khi có `replacedByTokenHash` (do refresh khác xoay vòng). Nếu token bị logout thu hồi thì trả 401, không cấp access token.
  - Frontend `auth.context.tsx`: refresh định kỳ bỏ qua kết quả về sau khi effect đã dọn (`stopped`). Logout đặt `token = null` làm effect dọn, nên access token mới (sống 15 phút, không thu hồi được) không được áp lại vào tab. Dùng `stopped` chứ không dùng state `loggedOut` vì closure sẽ đọc phải giá trị cũ.
  - Còn một khe rất nhỏ chưa bịt: logout chạy đúng lúc refresh đã thu hồi T1 nhưng chưa tạo T2. Ghi chú ngay trong code.
- **Ca 3 (bỏ lỡ sự kiện khi socket kết nối):** `RoomView.tsx` và `useRoomEventsKey.ts` tải lại REST ở mọi lần `connect`, kể cả lần đầu. Trước đây chỉ tải lại từ lần thứ hai. Mỗi lần mở trang tốn thêm 1 lượt REST (trang phòng khoảng 3–4 GET). Khe hở chỉ **thu hẹp còn rất nhỏ**, không bịt hoàn toàn, vì REST và `room:presence:subscribe` gửi gần như cùng lúc.
- **Hạn chế đã biết, chưa sửa:**
  - Ca 2: F5 lúc backend gián đoạn hơn khoảng 2 s thì bị đẩy về `/login`. Cookie vẫn còn, F5 lại là vào được. `release.sh` của T15 tạo lại backend, frontend rồi `--force-recreate nginx`, nên deploy vốn có một khoảng gián đoạn. Cần đo khoảng này ở lần deploy sau rồi mới chọn số lần thử.
  - Ca 4: bị thu hồi quyền lúc offline thì khi nối lại REST trả 403, `RoomView` chỉ `console.warn` và người dùng ở lại trang. Mọi thao tác mới vẫn bị backend chặn.
- **Test:**
  - Backend: 3 tình huống mới (refresh thua cuộc đua vì logout → 401; logout trong 10 s thu hồi token thay thế; logout quá 10 s thì không) được **gộp vào 2 test có sẵn**, không thêm test mới. Lý do: giữ tổng 512 test như báo cáo đã ghi. Lúc còn tách riêng, 2 tình huống đã trượt trước khi sửa. Sau khi gộp thì chưa chạy lại theo yêu cầu của chủ dự án. Test "thua cuộc đua" cũ được thêm mock lần đọc lại có `replacedByTokenHash`, vì "request khác xoay vòng" vốn có nghĩa như vậy.
  - Kết quả lúc còn tách riêng: backend 515/515, `tsc -p tsconfig.build.json` sạch. `tsc -p tsconfig.json` có 15 dòng lỗi ở `whiteboard.lua.spec.ts` và `test/app.e2e-spec.ts`, có sẵn trên `dev`. Frontend `tsc` sạch, `next lint` không có lỗi mới. Playwright e2e đạt 40/40 trên dev server đã làm nóng.
  - Lần chạy đầu có trượt do trang `/` và `/register` biên dịch lần đầu quá 5 s, không phải lỗi code. Không có test e2e nào phải sửa.

## 2026-12-21 — T15 deploy thật qua GitHub Actions [phát sinh kỹ thuật]

- [Run #50730716001](https://github.com/tiendinhne/DATN2627/actions/runs/50730716001) thành công trên `staging-ec2` tại commit `bf79bb7`. Sau CI và phê duyệt, runner build, thử rồi chuyển cùng hai image qua SSM. Lúc 05:00:26 UTC, EC2 báo `Healthy release ci-bf79bb770976-50730716001-1`, hai backend. HTTPS công khai `/api/ready` và `/login` trả 200 cả trước và sau khi phát hành. Chưa kết luận về gián đoạn trong lúc thay container.
- T13 chưa đưa lên nhánh. Các dòng `Healthy release old/new` đầu log thuộc kiểm thử mô phỏng. Chưa rollback thật trong lượt deploy này.

## 2026-12-21 — T15 runner GitHub và AWS SSM [phát sinh kỹ thuật]

- Commit `bf79bb7` trên `staging-ec2` dùng GitHub-hosted runner, OIDC, SSH qua SSM và khóa tạm EC2 Instance Connect. Không cần đăng ký runner riêng hoặc lưu private key trên GitHub. T13 giữ riêng.
- [CI của bf79bb7](https://github.com/tiendinhne/DATN2627/actions/runs/50728745875) đạt. Sau khi chủ dự án duyệt, [preflight](https://github.com/tiendinhne/DATN2627/actions/runs/50728776238) đạt và log có `T15_PREFLIGHT_OK`. OIDC, SSM, SSH tạm, Compose và hai endpoint HTTPS trên máy app đều qua kiểm tra. Chưa chạy deploy hay rollback thật.

## 2026-12-21 — T15 CI/CD staging EC2 [phát sinh kỹ thuật]

- [Quy trình T15](testing/T15-cicd.md) chạy CI cho PR và kiểm tra Docker trên push staging. Phát hành và rollback bằng thao tác thủ công có giới hạn nhánh, environment và runner. Dùng EC2 app cố định, hai backend, Next.js, Nginx và dịch vụ dữ liệu hiện có. Không tạo lại tài nguyên T14.
- [Script khôi phục](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/release.sh) lưu phiên bản trước, kiểm tra trạng thái backend và HTTPS. Nếu kích hoạt lỗi, thử phục hồi và vẫn trả lỗi cho pipeline. Đã mô phỏng thành công các nhánh lỗi và rollback thủ công. Không thay đổi Render, Vercel, LiveKit hay DB đang chạy.
- Hai workflow qua actionlint 1.7.12. Backend lint và 121/121 test auth, realtime, health đạt. TypeScript hai phía và smoke test Docker với hai backend đạt. Đã dọn stack tạm.
- Đã push riêng T15 ở commit `c0cf03b` trên `staging-ec2`. [GitHub Actions #50724924397](https://github.com/tiendinhne/DATN2627/actions/runs/50724924397) thành công lúc 04:05:45 UTC ngày 21/12. Backend, frontend và verify đều đạt. Release bị bỏ qua đúng thiết kế. T13 vẫn ở local, không nằm trong lượt CI này. Nhánh mặc định thực tế là `dev`, chưa đưa workflow thủ công lên đó và chưa deploy EC2.
- Chủ dự án đã merge [PR #25](https://github.com/tiendinhne/DATN2627/pull/25) vào `dev` tại `ec9d5fd`. Đã bật workflow thủ công, tạo GitHub Environment `staging-ec2` và xác minh giới hạn nhánh cùng tên, reviewer `tiendinhne` và ba biến công khai. Chưa thêm khóa riêng, chưa đăng ký runner và chưa phát hành lên EC2.
- T13 còn bốn trường hợp khi review cục bộ gồm phản hồi refresh đến sau logout, hai lần 503 lúc tải trang, bỏ lỡ cập nhật khi socket kết nối lần đầu thất bại và hiển thị dữ liệu cũ khi quyền thành viên bị thu hồi lúc offline. Giữ riêng để xử lý sau, không đổi ứng dụng trong T15.

## 2026-12-20 — T14.11 đã dọn tài nguyên thử [phát sinh kỹ thuật]

- Sau khi đặt nhóm về 0, [CloudShell](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-cleanup.py) gặp `DeleteTargetGroup ResourceInUse` lần đầu. Chủ dự án chạy lại thành công với `T14_CLEANUP_OK`. Bản trong repo bổ sung chờ khi ELB còn giữ liên kết. Đã kiểm thử mô phỏng tình huống này.
- [Hậu kiểm máy app](testing/T14/cleanup-app.txt) xác nhận đã gỡ dữ liệu và file thử, chỉ còn security group staging. Hai backend khỏe, web trả 200. Đã xóa URL PUT tạm hết hạn trên máy quản trị và giữ [bằng chứng đo](testing/T14/README.md). Nhánh `staging-ec2`, chưa commit.

## 2026-12-20 — T14.9–T14.10 xác nhận AWS Auto Scaling [phát sinh kỹ thuật]

- [Báo cáo và log T14](testing/T14/README.md) xác nhận nhóm backend NestJS tự tăng và giảm 1 → 2 → 1 qua ALB nội bộ. Dùng nhóm tạo qua Console và hai policy Step Scaling. Không triển khai thêm stack CloudFormation.
- Phát tải 11 phút, 1.236/1.236 yêu cầu `/health` hợp lệ. Sau alarm tăng máy 130 giây, lần đầu quan sát được hai target Healthy. Sau alarm giảm máy, chỉ máy mới còn Healthy. Hậu kiểm thấy một IP backend kết nối MongoDB và Redis thử, web staging trả 200. Chưa xác nhận thời điểm máy cũ tắt hẳn.
- Đã [dọn tài nguyên thử](testing/T14-aws.md#5-bằng-chứng-và-dọn-tài-nguyên) sau khi lưu bằng chứng.

## 2026-12-20 — T14.8 target đầu tiên Healthy [phát sinh kỹ thuật]

- Chủ dự án triển khai thủ công và xác nhận target Healthy. Sau khi cập nhật My IP, SSH đã vào đúng máy app. Lúc 15:39:33 UTC, cả hai địa chỉ của ALB trả HTTP 200 cho `/health` và `/ready`. Web staging trả 200 cho `/api/ready`. Hai IP là hai địa chỉ của ALB. Số backend phải đối chiếu với ASG và Target Group.
- Đã chuẩn bị [t14-scale.py](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-scale.py) để gắn hai policy Step Scaling vào ASG đã có. Đã mô phỏng kiểm tra trạng thái đầu vào, tạo policy, chạy lại và quan sát thay đổi số máy. Chờ kết quả thật của T14.9 và T14.10. Không chạy script tạo stack mới.

## 2026-12-20 — T14.6–T14.10 chuẩn bị triển khai tự động [phát sinh kỹ thuật]

- Theo yêu cầu làm nhanh, bỏ qua dự toán chi tiết. [Script CloudShell](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14.py) tạo stack CloudFormation riêng gồm Target Group (hoặc dùng lại nhóm trống phù hợp), ALB nội bộ, ASG 1–2 máy, hai alarm CloudWatch và hai policy Step Scaling. [Script phát tải](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-load.py) chỉ chạy từ EC2 app tới ALB nội bộ T14. Xem [hướng dẫn và ngưỡng demo](testing/T14-aws.md).
- Kiểm tra giả lập đạt khi chưa có và khi đã có Target Group. Đã thử chặn SG sai, sai user data, đích ngoài hai subnet và nhiều lỗi HTTP liên tiếp. Chưa xác minh stack thật. Máy quản trị chỉ có profile `eb-cli` cũ, cần CloudShell của project Sydney. SSH tới EC2 app bị timeout hai lần. Chờ DNS và trạng thái target để chạy thử.

## 2026-12-20 — T14.5 chuẩn bị backend cho Launch Template [phát sinh kỹ thuật]

- Đã xác minh hai security group của máy app qua IMDSv2 sau khi gắn nhóm dữ liệu. MongoDB thử, Redis thử và web đều qua kiểm tra lại. Kết nối từ máy khác chờ EC2 đầu tiên.
- [Đã đóng gói backend T14](testing/T14-aws.md) từ image đang chạy, không dùng cấu hình ứng dụng thật. Thử trên loopback với dữ liệu T14 đạt HTTP 200 ở cả hai endpoint sức khỏe. Đã dừng container tạm. Hai dịch vụ dữ liệu thử vẫn chạy.
- Chủ dự án xác nhận đã tạo role `datn-t14-backend-role` theo [policy đọc bộ cài](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/read-release.json). Chưa kiểm chứng quyền đọc thực tế từ máy mới.
- Theo phê duyệt của chủ dự án, đã chuyển 77.414.400 byte từ EC2 app vào bucket `russra-t14-syd-7a98dc0` qua [quyền PUT tạm thời](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-authorize.py). [Script tải lên](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/upload-release.py) xác nhận HTTP 200, SHA-256 khớp và SSE-S3. Không cấp quyền ghi cho role ASG.
- Chủ dự án đã gửi ID Launch Template `lt-00327ba7494edd286`. Chưa đối chiếu phiên bản và [user-data.sh](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/user-data.sh) trên AWS. T14.6 tạo Target Group trống. Chưa ghi nhận EC2 thử mới, ALB hoặc ASG. Nhánh `staging-ec2`, chưa commit.

## 2026-12-20 — T14.4 dữ liệu thử Auto Scaling [phát sinh kỹ thuật]

- Nhánh `staging-ec2`, chưa commit. Đã chạy [bộ dữ liệu T14](testing/T14-aws.md) trong `/opt/datn-t14` trên EC2 app theo xác nhận của chủ dự án. Tách riêng project, mạng, volume và thông tin xác thực. MongoDB rs0 và Redis giới hạn tổng 576 MiB. Không đổi cấu hình staging hoặc dùng DB thật để thử.
- Kiểm tra tại máy app hai lần đạt transaction, chia sẻ key, pub/sub và từ chối ẩn danh. Web staging trả 200 sau khởi động. RAM khả dụng 824–836 MiB khi tải nhẹ. Cần kiểm tra từ EC2 backend khi có máy thử, chưa có ALB hoặc ASG.

## 2026-12-20 — T13 rà soát ứng dụng [phát sinh kỹ thuật]

- Nhánh `staging-ec2`, chưa commit. [Báo cáo T13](testing/T13-app.md). Claude Code sửa 3 lỗi frontend. Refresh gặp lỗi mạng/5xx không còn xoá phiên hợp lệ mà thử lại. Trang phòng và danh sách phòng tải lại REST sau khi Socket.IO nối lại. Chat xoá lỗi kết nối cũ khi đã nối lại. Không đổi hợp đồng HTTP, Socket.IO, shutdown hay cấu hình.
- Thêm `frontend/tests/session-reconnect.spec.ts` (12 test, mock REST và giả lập Socket.IO). Các test lỗi trượt trước khi sửa. Toàn bộ e2e đạt 40/40 trên dev server đã làm nóng, backend auth/realtime/health đạt 121/121. Chỉ kiểm cục bộ, không thử AWS hay thiết bị thật.
- Chưa kiểm chứng màn hình hẹp (T08 ca 18) vì không có fixture LiveKit local an toàn. Theo code, video ẩn ở ≤1020 px là do layout, không phải mất kết nối. Mỗi lần nối lại, trang phòng gọi thêm 4 REST, cần tính vào phép đo T14.

## 2026-12-20 — Lộ trình T13–T16 trên nhánh `staging-ec2` [phát sinh kỹ thuật]

| Task | Nội dung | Trạng thái |
|---|---|---|
| T13 | Rà soát ứng dụng và xử lý lỗi tồn đọng | Có [báo cáo cục bộ của Claude Code](testing/T13-app.md) |
| T14 | AWS Auto Scaling và Application Load Balancer | [Đã xác nhận 1 → 2 → 1 và dọn tài nguyên thử](testing/T14/README.md). |
| T15 | Hoàn thiện CI/CD | [Deploy qua SSM thành công](https://github.com/tiendinhne/DATN2627/actions/runs/50730716001). Rollback đã kiểm thử mô phỏng. |
| T16 | Rà soát bảo mật và chi phí | Chưa bắt đầu |

- T14 tập trung vào backend NestJS, giữ LiveKit self-host trên EC2 riêng. [T10](testing/T10-aws.md) đã kiểm chứng tăng giảm số container thủ công trên một EC2. Trước khi tạo tài nguyên mới, kiểm tra giới hạn tài khoản và dự toán chi phí. Khi thử Auto Scaling, ghi nhận số máy thay đổi theo tải và trạng thái các kết nối khi rút máy.
- T15 dùng [CI](../.github/workflows/ci.yml) cho pull request vào `dev`, `main`, `staging-ec2` và [workflow staging](../.github/workflows/staging-ec2.yml) kiểm tra mỗi push lên `staging-ec2`. Deploy và rollback chỉ chạy khi được chọn.
- T16 rà soát quyền truy cập, secret, cổng mạng, chi phí thực tế và tài nguyên thử nghiệm còn hoạt động.

## 2026-12-20 — T12 bỏ qua QA trên thiết bị thật [phát sinh kỹ thuật]

- Theo yêu cầu của nhóm, bỏ qua T12 và giữ LiveKit self-host trên EC2. Chưa xác minh chất lượng cuộc gọi, chia sẻ màn hình và phục hồi media sau khi chuyển mạng trên thiết bị thật.
- Bước tiếp theo là T13, rà soát các lỗi ứng dụng còn tồn đọng. Nhánh `staging-ec2`, chưa commit.

## 2026-12-20 — T11.1 rà soát kết quả benchmark [phát sinh kỹ thuật]

- Nhánh `staging-ec2`, chưa commit. Đã hiệu chỉnh [báo cáo](testing/T11-benchmark.md), [bảng tổng hợp](testing/T11/summary.md), JSON và biểu đồ từ 250 tệp gốc. Đối chiếu SHA-256 trước và sau khớp. Không chạy lại tải hoặc thay đổi staging.
- REST dùng thời gian thực đến khi xử lý hết yêu cầu. Bảng vẽ tách trung bình p95 từng lượt khỏi p95 cao nhất. SFU tính Mbps theo khoảng lấy mẫu thực, đếm gói mất bằng số nguyên, kiểm tra cả mã thoát CLI và từng đợt vào/ra của B4.
- Script chặn ghi đè kết quả. Bài SFU chỉ cho phép hostname self-host staging ở cả file env và container, từ chối tham số đổi đích. Đã kiểm tra bằng cấu hình giả, thử lỗi CLI và B4 trong thư mục tạm, tái tạo đúng hai tệp tổng hợp và sáu SVG.
- **Quyết định** giữ LiveKit self-host trên EC2. Không cần tạo project Cloud cho bước này.

## 2026-12-20 — T11 benchmark backend, bảng vẽ và LiveKit SFU [GVHD-verbal] [phát sinh kỹ thuật]

- Nhánh `staging-ec2`, chưa commit. Claude Code tiếp nhận từ bàn giao Codex. [Báo cáo T11](testing/T11-benchmark.md), bảng tự sinh ở `docs/testing/T11/`; dữ liệu thô `T11/local/`, `T11/sfu/` chỉ lưu trên máy, không commit. Script mới trong `tests/load/`: `rest-bench.mjs`, `wb-concurrent.mjs` (B5/B6), `t11-local.ps1`, `t11-sfu.sh`, `t11-summarize.py`; `wb-latency.mjs` giữ bản Codex sửa. Không thêm dependency, biểu đồ SVG bằng thư viện chuẩn Python.
- Tầng ứng dụng trên laptop có 55.980/55.980 phản hồi HTTP 200. Nginx chia gần đều. Với 50 yêu cầu đồng thời ở phiên đối chứng, một replica đạt 181,4 ± 8,9 rps và hai replica đạt 180,1 ± 39,2 rps. Chưa xác định điểm nghẽn. Bảng vẽ ghi nhận đủ số lượt nhận kỳ vọng. Khi một người vẽ, p95 trung bình cao nhất là 49 ms, đỉnh từng lượt là 59 ms. Khi 10 người cùng vẽ, hai mốc là 174,7 và 247 ms.
- SFU t3.micro, máy sinh tải t3.small, LiveKit CLI 3.0.2. Có 41/49 lượt đạt, tổng cộng một gói mất dù CLI hiển thị 0%. B1 đạt 20 publisher + 20 subscriber ở một lượt, dừng vì RAM khả dụng xuống 81 MiB. B2 một nguồn 720p và 30 subscriber đạt 3/3. B3 audio N=20 đạt 3/3, N=30 đạt 0/3. Tám lượt có lỗi kết nối chưa rõ nguyên nhân. Đây là số lượt thử, chưa thể suy ra tỷ lệ lỗi người dùng hay công suất tối đa.
- Quyết định lúc làm: dùng H264 vì `lk` đếm mất gói bằng depacketizer H264 (handoff gợi ý vp8); B1 mô phỏng bằng N publisher + N subscriber vì publisher của `lk` không subscribe; chỉ số tài nguyên chỉ tính trên lượt đạt. Script B5 bản đầu gửi op trước khi join xong (server trả 403 đúng thiết kế) → sửa theo hành vi frontend, chạy lại, giữ dữ liệu bản lỗi.
- Chưa đo: jitter, thời gian join, nối lại media sau mất mạng, screen share thật, replica trên máy riêng, CPU credit (cần CloudWatch). Staging sau thử: 2 backend khỏe, không còn phòng `t11-*`, đã dừng capture trên SFU và dừng stack benchmark cục bộ. Còn `/opt/datn-app/.t11-bench` (CLI) trên máy app. Bộ đếm interface SFU ghi nhận khoảng 8,34 GB hai chiều trong các khoảng lấy mẫu.

## 2026-12-20 — T11 chuẩn bị benchmark [phát sinh kỹ thuật]

- Viết bàn giao cho Claude Code theo yêu cầu của nhóm. Chưa chạy tải, chưa có số đo T11. Không chuyển Cloud. Đã kiểm tra SSH hai EC2, tải và xác minh CLI 3.0.2 trên máy app. Cú pháp là `lk perf load-test`.
- Đã dựng stack Docker test riêng `datn-t11-48219` với một backend, Nginx loopback 18091. Script bảng vẽ có thêm ba lần lặp tùy chọn, JSONL, số mẫu kỳ vọng và giải tán phòng. Đã kiểm tra cú pháp, chưa xác minh bài thử từ đầu tới cuối. Chưa commit.

## 2026-12-19 — Chuẩn bị hai cấu hình LiveKit [phát sinh kỹ thuật]

- Nhánh `staging-ec2`, chưa commit. Giữ LiveKit EC2 đến khi xong T11 để đo khả năng chịu tải của một SFU. Chưa chuyển AWS sang Cloud, chưa thay đổi Render hay cấu hình đang chạy.
- [Script triển khai](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/upload-env.py) giữ hostname EC2 mặc định, hỗ trợ chỉ định hostname project Cloud, kiểm tra offline và tạo file chờ chỉ thay bốn biến media. [Hướng dẫn](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/README.md). Bốn nhóm kiểm thử với dữ liệu giả đạt. Chưa gọi Cloud hay xác minh webhook Cloud thực tế.

## 2026-12-19 — T10 kiểm thử horizontal scaling trên AWS [GVHD-verbal]

- Nhánh `staging-ec2`, chưa commit. [Báo cáo T10 và hướng dẫn tái hiện](testing/T10-aws.md). Tăng thủ công từ 2 lên 3 backend trên cùng EC2 rồi về 2. Ba đợt 30 lần gọi HTTPS qua Nginx đều trả 200, lần lượt chia 15/15, 10/10/10 và 15/15.
- Sửa cấu hình T09. MongoDB standalone từ chối transaction với mã 20. Đã sao lưu, chuyển volume hiện có sang `rs0` một node dùng keyfile, cập nhật URI và healthcheck. Duyệt và rời phòng thành công.
- Ba socket nằm ở ba replica theo log. Sau SIGTERM ở bản thứ ba, một socket nối lại trên bản thứ hai, nhận snapshot sau 2,351 giây kể từ lúc mất kết nối. Hai socket khác giữ nguyên. Chat và refresh chéo replica đạt. Ba lần /ready trả 503 do Nginx vẫn chuyển tới backend đang rút.
- Đã dọn container tạm, đóng ba phòng, thu hồi các phiên thử, giữ tài khoản và lịch sử thử trong staging. Hai backend, MongoDB và Redis khỏe. Chưa đo thông lượng, chưa triển khai Auto Scaling nhiều EC2. Tiếp theo là T11 đo tải.

## 2026-12-19 — T08 kiểm thử và T09 tách MongoDB staging [phát sinh kỹ thuật]

- Nhánh `staging-ec2`, chưa commit. [Báo cáo T08](testing/T08-aws.md) ghi kiểm thử trên AWS trước khi tách dữ liệu. Backend local đạt 512/512. Còn kiểm thử bằng điện thoại thật, Google, thư đặt lại mật khẩu và chế độ Lưới.
- Theo lựa chọn của chủ dự án, giữ nguyên Atlas cho Render và chép dữ liệu sang MongoDB 8.0 standalone trong Docker trên EC2 app Sydney. Đối chiếu BSON và index trước chuyển đổi, 12 collection, 157 bản ghi ứng dụng, 56 index. Không chép 228 refresh token, không có mã đặt lại mật khẩu. Tạo khóa JWT riêng cho AWS. Dữ liệu thay đổi sau thời điểm sao chép độc lập, tệp S3 cũ vẫn dùng chung.
- Hai backend dùng `datn_staging` trên mạng Docker nội bộ. Đăng ký ở replica 1 và đăng nhập ở replica 2 đều trả 201. Mỗi replica dùng được token bên kia để đọc danh sách phòng, trả 200. Đã dọn tài khoản và hai token thử. HTTPS login 200, readiness Mongo và Redis up. Không công bố 27017, đọc thiếu xác thực bị từ chối.
- [Vận hành MongoDB](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/README.md) có cấu hình override và lệnh sao lưu thủ công. Đã kiểm tra gzip và SHA-256 của hai bản sao cùng ổ. Chưa thử khôi phục hoặc sao lưu ngoài máy. Cần kiểm tra tải và bộ nhớ khi chạy nhiều phòng, máy app vẫn là điểm lỗi chung.

## 2026-12-20 — Trang Trợ giúp (/support)
- **Đã làm:** nhánh `fea/support-page` (tách từ `dev`). Thêm trang tĩnh `frontend/src/app/support/page.tsx` nằm trong `AppShell`, gồm 4 bước bắt đầu nhanh và 7 câu hỏi thường gặp. Phần hỏi đáp dùng `<details>` có sẵn của HTML nên không cần JS. Trang chỉ có một liên kết quay lại `/dashboard`. Nút “Tìm hiểu thêm” trong khối “Cần trợ giúp?” ở sidebar chuyển tới `/support`. Thêm `/support` vào `protectedRoots` vì trang nằm trong AppShell và cần đăng nhập.
- **Tái sử dụng:** các class có sẵn `content-wrap`, `back-link`, `welcome-row`, `eyebrow`, `section-block`, `section-heading`, `panel-card`, `help-icon`. Không thêm CSS hoặc dependency. Giao diện tối đi theo `.dark-app`.
- **Nguồn gốc:** `[phát sinh kỹ thuật]` — yêu cầu UI bổ sung. Không đổi API, schema hoặc realtime contract.
- **Kiểm tra:** `npx tsc --noEmit` không có lỗi trong `src/`. Lỗi còn lại chỉ nằm ở test Playwright vì `node_modules` mượn của nhánh khác chưa có `@playwright/test`. `next lint` trên 3 file đã sửa không có lỗi, chỉ còn cảnh báo `<img>` có sẵn trong AppShell. Chưa xem trên trình duyệt.
- **Commit:** chưa commit.

## 2026-12-18 — Kết thúc buổi học khi HOST vắng quá hạn

- Nhánh `fix/meeting-host-timeout` dùng `MEETING_AUTO_END_AFTER_MIN=1` cho cả thời gian chờ HOST quay lại và thời gian phòng trống. Quy tắc mới áp dụng từ webhook ghi nhận HOST rời kết nối cuối. Khi còn thành viên, lịch sử hiển thị lý do `HOST_TIMEOUT`.
- Hạn và lịch thử lại lưu trên MongoDB. Job kiểm tra mỗi 2 giây, đối chiếu LiveKit và so khớp hạn khi chốt. HOST kết nối lại trước hạn sẽ huỷ hẹn. Cập nhật ADR-022, đặc tả, tài liệu API và schema.
- Đã thử bằng hai ngữ cảnh Nest trong cùng tiến trình với MongoDB tạm và LiveKit giả lập. Phòng còn thành viên nhận đúng một lệnh đóng sau 61,4 giây. Phòng có HOST quay lại vẫn mở. Cần xác nhận trên Render và EC2 sau khi triển khai bản sửa.

- Kiểm tra local đạt 512/512 test backend, build và lint backend, TypeScript frontend.

## 2026-12-18 — LiveKit staging trên EC2

- Nhánh `staging-ec2` có cấu hình cho một node EC2, Nginx, TURN tích hợp và webhook của backend Render tại `infrastructure/livekit/staging-ec2/`. LiveKit v1.13.7 quảng bá TURN/TLS trên 443. Staging dùng Nginx stream định tuyến theo SNI đến 5349 nội bộ cho TURN và 8443 cho HTTPS/WSS.
- Đã chạy LiveKit v1.13.7 trên EC2 `t3.micro` ở Sydney (`ap-southeast-2`). Certbot cấp chứng chỉ cho `datn2627-rtc.duckdns.org` và `datn2627-turn.duckdns.org`. Nginx trả HTTP 200 qua HTTPS. Đã bật timer gia hạn và hook nạp lại chứng chỉ.
- Chrome trên máy phát triển đã kết nối hai client qua WSS, phát video canvas và giải mã thành công ở bên nhận qua cả TURN/UDP và TURN/TLS. Đã đóng các phòng thử. Certbot đã chạy thử gia hạn thành công.
- Sau khi deploy lại backend Render trên `test/deploy_free_all`, cả `/ready` và HTTPS LiveKit trả 200. Đã thử lại với hai client Chrome qua TURN/TLS. Render trả 200 cho cả 8 webhook của phòng thử, gồm mở/đóng phòng, hai lượt vào/rời và phát/dừng video. Phòng này được tạo trực tiếp trên LiveKit. Còn cần thử tạo và tham gia buổi học từ giao diện Vercel để xác nhận luồng cấp token và cập nhật dữ liệu meeting.

## 2026-12-16 — Chuyển email reset password sang Brevo API HTTPS
- **Đã làm:** thay adapter Nodemailer/SMTP bằng lời gọi Brevo transactional email API qua HTTPS; giữ nguyên port, nội dung liên kết reset và thời hạn token. Gỡ `nodemailer` và `@types/nodemailer` vì không còn sử dụng.
- **Nguồn gốc:** `[phát sinh kỹ thuật]` — người dùng chọn Brevo để chạy trên Render Free; Render Free chặn SMTP outbound, nên adapter dùng API HTTPS. Không đổi endpoint, schema hoặc luồng token.
- **Cấu hình:** dùng `BREVO_API_KEY` và `BREVO_SENDER_EMAIL`; cập nhật `backend/.env.example`. Trên Render cần thêm hai biến này và deploy backend.
- **Tài liệu:** cập nhật ADR-040 và phần Auth trong `docs/api/endpoint.md`.
- **Kiểm tra:** `npm test -- src/modules/auth` 40/40 pass; `npm run build`, `npm run lint` và `git diff --check` pass. Chưa thử gửi email thật vì chưa có API key và sender đã xác minh.
- **Commit:** chưa commit.

## 2026-12-14 — Sửa 4 bug: đăng ký tên rỗng, thứ tự chat, returnUrl khi đăng ký, socket ngắt khi refresh token
- **Bug 1 — `POST /auth/register` với `displayName` toàn khoảng trắng → 500.** Nguyên nhân: `RegisterDto` không trim nên `"    "` qua validate, Mongoose báo `required` → 500. Sửa: thêm `@Transform(trim)` giống `UpdateProfileDto` (giữ 1–20 ký tự) → 400 “Display name không được để trống”. Thêm `register.dto.spec.ts`.
- **Bug 2 — tin chat gửi nhanh bị đảo thứ tự.** Nguyên nhân: Socket.IO chạy các event của cùng socket song song, `handleChatSend` nhiều `await` nên tin sau có thể lưu / lấy `seq` trước tin trước. Sửa: xếp hàng `chat:send` theo kết nối bằng promise chain trên `socket.data.chatQueue` (state của kết nối như `meetingRoomIds`, không phải Map module-level → không vi phạm ràng buộc stateless); tin trước lỗi thì tin sau vẫn chạy. `[phát sinh kỹ thuật]` — chỉ bảo đảm thứ tự trong một kết nối, giữa các user khác nhau vẫn theo thứ tự server nhận.
- **Bug 3 — user mới mở link mời `/join/:code` đăng ký xong không vào phòng.** Nguyên nhân: nút chuyển login → register bỏ `returnUrl`, `RegisterForm` đăng ký xong luôn về `/dashboard`. Sửa: `LoginForm`, `RegisterForm`, `AuthLayout` (nút “Quay lại đăng nhập”) giữ `returnUrl` khi chuyển trang; `RegisterForm` đăng ký xong đi tới `safeReturnUrl(returnUrl)` (dùng lại hàm có sẵn).
- **Bug 4 — mỗi lần refresh access token (~14 phút) socket chat và bảng vẽ đóng / mở lại** (chat mất tin cũ đã tải, bảng vẽ gửi `meeting:leave` → hạ tay, huỷ AI đang chờ). Nguyên nhân: `token` nằm trong deps của effect tạo socket trong `useRoomChat` và `useWhiteboardSync`. Sửa: giữ token trong `tokenRef`, deps dùng `hasToken`; socket dùng `auth` dạng hàm (socket.io-client 4.8.4 gọi lại mỗi lần (re)connect) để luôn gửi token mới nhất; `loadHistory` lấy token từ ref. Socket bị server từ chối vì token cũ hết hạn thì không tự thử lại → effect theo `token` gọi `socket.connect()` khi có token mới. Logout (token → null) vẫn đóng socket. Không đụng LiveKit.
- **Kiểm tra:** backend `npx vitest run src/modules/auth src/modules/realtime src/modules/chat` 124 test pass (có 2 test mới thứ tự `chat:send` + 4 test `RegisterDto`; test thứ tự fail `['m2','m1']` trước khi sửa); `npm run build` pass. Rebuild container backend, chạy script gọi API thật qua nginx: register `displayName` khoảng trắng → 400; gửi m1..m8 liên tiếp 3 lần → nhận và DB đều đúng m1..m8 (seq 1..8). Frontend `npx tsc --noEmit` pass, `npm run lint` không lỗi (chỉ cảnh báo có sẵn); `git diff --check` pass. Bug 3, 4 chưa thử bằng trình duyệt.
- **Commit:** `ace0a4f`. Merge `origin/dev` (2026-12-14): xung đột `useRoomChat.ts` — giữ `readOnly` của dev, deps dùng `hasToken`, nhánh `readOnly` lấy token từ `tokenRef`.

## 2026-12-14 — Menu cuộc họp: xem bảng vẽ và tin nhắn
- **Đã làm:** nút `…` ở cuộc họp gần đây mở menu xem bảng vẽ (khi có bản vẽ) hoặc xem tin nhắn; tin nhắn được lọc theo meeting và chỉ đọc, tải bằng REST không mở thêm Socket.IO connection. Cuộc họp không có bảng vẽ vẫn cho xem tin nhắn.
- **Nguồn gốc:** `[phát sinh kỹ thuật]` — cải thiện tra cứu nội dung cuộc họp, tái sử dụng API chat hiện có; không thêm endpoint.
- **Kiểm tra:** VS Code Problems không có lỗi ở các file đã sửa; `git diff --check` pass. Build/typecheck không chạy theo lựa chọn của người dùng.
- **Commit:** chưa commit.

## 2026-12-14 — Chế độ Lưới/Tự động trong meeting
- **Đã làm:** menu Công cụ có Lưới và Tự động. Tự động giữ bố cục hiện tại; Lưới ẩn rail/topbar và chia `board-area` thành tối đa 4 cột (4×3 trên màn rộng, giảm cột theo chiều hẹp), gồm camera, màn hình chia sẻ và bảng vẽ. Nội dung ghim được giữ lại để khôi phục khi quay về Tự động; hàng dư cuộn dọc.
- **Sửa lỗi hiển thị:** cho wrapper nội dung ghim thành flex column để video spotlight lấp đầy `board-area`.
- **Responsive meeting:** ở ≤1020px, panel đóng mặc định; Chat/Thành viên/AI và bật/tắt chia sẻ màn hình nằm trong nút Thêm (…); desktop giữ nút riêng.
- **Nguồn gốc:** `[phát sinh kỹ thuật]` — yêu cầu UX bổ sung, không thay đổi API, schema hoặc realtime contract.
- **Kiểm tra:** `npx tsc --noEmit`, `npm run build` và `git diff --check` pass; build có cảnh báo lint sẵn có ở file khác.
- **Commit:** chưa commit.

## 2026-12-11 — Hiển thị thời gian hoạt động gần đây
- **Đã làm:** thẻ tổng quan phòng hiển thị thời gian tương đối của tin nhắn mới nhất, lần lưu bảng vẽ gần nhất và cuộc họp gần nhất; chưa có dữ liệu thì hiện “Chưa có hoạt động”.
- **Nguồn gốc:** `[phát sinh kỹ thuật]` — đề cương §5.6 và §6 mô tả chat, bảng vẽ, cuộc họp nhưng chưa quy định thẻ tổng quan hoặc thời gian hoạt động.
- **Tài liệu:** endpoint danh sách cuộc họp trả thêm `whiteboardLastPersistedAt`.
- **Kiểm tra:** 85 test meetings/whiteboard pass; backend build, frontend build và `git diff --check` pass. Frontend build có các cảnh báo lint sẵn có ở file khác.
- **Commit:** chưa commit.

## 2026-12-11 — Sửa avatar S3 hết hạn
- **Nguyên nhân:** `avatarUrl` lưu trong user là presigned URL chỉ sống 15 phút; URL người dùng gửi đã quá hạn.
- **Đã làm:** chỉ lưu `avatarObjectKey` cho avatar S3; ký URL mới khi trả auth profile/login/refresh và API danh sách/tìm kiếm/thêm thành viên. Avatar Google không đổi.
- **Tài liệu:** cập nhật quy tắc `avatarUrl` trong `docs/api/endpoint.md`; response contract không đổi.
- **Kiểm tra:** 88 test auth/users/rooms pass; backend build pass.
- **Commit:** chưa commit.

## 2026-12-11 — Xem trước ảnh trong chat
- **Đã làm:** nhấn ảnh đính kèm trước khi gửi hoặc ảnh trong tin nhắn đã gửi để mở ảnh lớn toàn màn hình; ảnh được căn giữa, giữ nguyên tỉ lệ và không bị cắt trên lớp blur phía sau. Nút đóng nằm ở góc phải trên cùng; dialog có nút/phím chuyển ảnh trước-sau trong danh sách tin nhắn đang tải và ẩn khỏi layout chat khi chưa mở. Đóng bằng nút, nhấn nền hoặc phím Escape. Áp dụng cho Room Chat và Meeting Chat.
- **Nguồn gốc:** `[phát sinh kỹ thuật]` — tài liệu hiện tại không quy định thao tác xem ảnh lớn; bổ sung UX cho chức năng gửi ảnh đã có.
- **Kiểm tra:** `npx tsc --noEmit`, `npm run build` và `git diff --check` pass; build có các cảnh báo lint sẵn có ở file khác.
- **Commit:** chưa commit.

## 2026-12-11 — Thêm thay đổi ảnh đại diện
- **Đã xong:** thêm presigned upload avatar trên Amazon S3 private (`POST /auth/avatar/upload`, `POST /auth/avatar/:fileId/complete`), lưu metadata `FilePurpose.AVATAR`, lưu `avatarObjectKey` nội bộ và trả presigned `avatarUrl` sau xác nhận. Frontend trang hồ sơ có nút camera, hidden file input, preview `<img>` và cập nhật `AuthContext`.
- **Quyết định:** chỉ nhận JPEG/PNG/WebP tối đa 5 MiB; bucket giữ private theo ADR-025/ADR-026, không thêm dependency.
- **Sửa lỗi 2026-12-11:** xác nhận bằng presigned PUT thật rằng lỗi `403` là IAM thiếu `s3:PutObject` cho prefix `avatars/*`. Đổi key sang `chat/avatars/*` để khớp quyền bucket `chat/*` đã cấu hình; CORS S3 của `http://localhost:3000` cho `PUT`, `GET`, `HEAD` và `Content-Type` đã pass `OPTIONS`. Frontend bắt riêng `TypeError Failed to fetch` và báo lỗi CORS/S3 thay vì thông báo chung.
- **Sửa hiển thị 2026-12-11:** binding ảnh đại diện vào `.avatar` của header, `.member-avatar` trong danh sách thành viên và kết quả tìm kiếm mời thành viên; không có `avatarUrl` thì giữ initials và màu nền cũ.
- **Tài liệu:** thêm 2 endpoint vào `docs/api/endpoint.md`.
- **Commit:** chưa commit.

## 2026-12-11 — Trạng thái đang nhập trong Room Chat
- **Đã làm:** thêm `chat:typing { roomId, isTyping }`; gateway validate payload, kiểm thành viên + room subscription; publisher phát volatile envelope `seq: null` tới thành viên khác. Room Chat gửi start/stop, lặp tối đa 2 giây khi đang gõ và tự dừng sau 2 giây idle/gửi/rời ô; trạng thái nhận tự hết hạn sau 5 giây. Meeting Chat không đổi.
- **Tài liệu:** spec/plan tại `docs/task/chat/typing-indicator-spec-plan.md`; cập nhật realtime contract §9, API docs và ADR-041. Đánh dấu `[phát sinh kỹ thuật]` vì đề cương §6.3 không quy định typing event; PROJECT_CONTEXT §6 xác định typing là ephemeral.
- **Kiểm tra:** backend gateway + publisher 47 tests pass; backend build pass; frontend `tsc --noEmit` pass; `git diff --check` pass.
- **Commit:** chưa commit.


Code hiện có (cập nhật 2026-12-08, theo `dev` `514b301`)
Phần	Trạng thái
Auth (đăng ký, đăng nhập local, Google OAuth, /auth/me)	Chạy được; refresh token cookie httpOnly xoay vòng, access token chỉ trong memory (2026-10-12)
9 schema Mongoose + index	Đã có, đúng theo DB_DESIGN.md
Rooms, room-members	REST đầy đủ + frontend (chạy thật qua Docker 2026-10-01); vào phòng cần HOST duyệt, thêm thành viên bằng lời mời, membership đổi trong Mongo transaction (ADR-042); presence realtime trang phòng (ADR-035); tìm phòng ở header (ADR-039). **Import/export thành viên: hoãn, chưa làm** (`[GVHD-verbal]`, phải làm trước bảo vệ)
Meetings + LiveKit	Port `media` + adapter LiveKit, token, webhook, kick/rời/giải tán; chạy thật 11 kịch bản (2026-10-08); thống kê theo tuần trên dashboard
Chat	Text, ảnh, file (S3); tìm tin nhắn trong phòng + lọc chat phòng / cuộc họp (ADR-036)
Whiteboard	Đồng bộ realtime (Redis Hash + Lua, lưu Mongo, 2026-11-03); laser realtime; xem lại bảng buổi đã kết thúc; chỉ báo "Có bảng vẽ" (ADR-038)
AI (`ai-assistant`)	Gemini + elkjs vẽ sơ đồ, rate limit nhiều tầng; chạy E2E với Gemini thật (2026-11-12)
Socket gateway /meeting	Có JWT, validate payload, chat, whiteboard, AI, presence trang phòng
health	Thư mục `modules/health` chỉ có `dto/`, `schemas/` — chưa có controller
Frontend	Đủ trang cho auth, dashboard, room, meeting (LiveKit + Excalidraw đồng bộ + AI panel), xem lại bảng, tài khoản
CI	GitHub Actions cho PR vào `dev` / `main` (ADR-032); chưa có CD
Chưa có	≥2 backend instance + load balancer (compose chưa có service `nginx`); TURN; deploy VPS + domain + HTTPS; thí nghiệm E1 vs E2; benchmark theo số participant / instance (mới đo whiteboard 1 instance)

---

### 2026-09-21 — Setup cấu hình Claude Code cho dự án

- **Đã xong:**
  - `CLAUDE.md` viết lại phân tầng: 10 ràng buộc cứng kiểm chứng được, bảng tra "task nào đọc § nào", khối "Quy trình & skill", mục "Chỗ code đang lệch khỏi tài liệu". Thêm `backend/CLAUDE.md`, bổ sung `frontend/CLAUDE.md`.
  - 6 slash command: `/ctx` (trích section từ PROJECT_CONTEXT thay vì nạp cả file), `/task`, `/check`, `/progress`, `/scale-check`, `/api`.
  - 2 hook: `check-rules.mjs` (PostToolUse — chặn 2 lỗi, cảnh báo 4 lỗi) và `session-start.mjs` (nạp progress.md đầu mỗi phiên).
  - 9 subagent viết lại theo stack thật, thêm `realtime-specialist`, `ai-whiteboard-specialist`, `devops-benchmark`.
  - Dọn `.claude/settings.local.json` (bỏ 2 chuỗi PowerShell hardcode `JWT_SECRET`), thay bằng `scripts/dev.ps1`.
- **Commit:** chưa commit.
- **Quyết định nảy sinh:**
  - ADR-017 — ép ràng buộc bằng hook thay vì chỉ ghi trong tài liệu; tách tầng ép luật (soi code) khỏi tầng quy trình (skill/plugin) để đổi công cụ không làm mất ràng buộc.
  - **Lệnh npm phải chạy bằng PowerShell, không bằng Bash.** Node cài qua nvm4w (`C:\nvm4w\nodejs`)
- **Lệch khỏi tài liệu:** phát hiện 4 chỗ, đã ghi vào mục "Chỗ code đang lệch khỏi tài liệu" trong `CLAUDE.md`:
  1. `shared/` mới chỉ có ở `backend/src/shared/`, §19.2 yêu cầu dùng chung cả hai phía — chưa chốt cách chia sẻ sang frontend.
  2. `frontend/src/app/` rỗng, trùng vai trò với `frontend/app/` đang dùng thật.
  3. Gateway `/meeting` chưa auth, chưa validate payload — vi phạm §14 và §9.
  4. `docker-compose.yml` chưa có `livekit`, `minio`, và chưa có nginx làm load balancer (cần cho tiêu chí ≥2 instance).
- **Kết quả `/check` (chạy thật, 2026-09-21):**

  | Bước | Kết quả |
  |---|---|
  | backend lint | ✅ pass — 2 warning: `UseGuards`, `HttpCode` import thừa ở `meeting.gateway.ts:3` |
  | backend test | ⚠ chưa có test nào (`No test files found`, pattern `**/*.spec.ts`) |
  | backend build | ✅ pass |
  | frontend lint | ❌ 2 error ở `src/context/auth.context.tsx`: `setState` gọi đồng bộ trong effect (dòng 35), và `fetchCurrentUser` dùng trước khi khai báo (dòng 36) |
  | frontend build | ❌ `/auth/callback` dùng `useSearchParams()` mà không bọc `Suspense` → prerender fail |

  Cả 5 vấn đề đều **có sẵn từ trước**, không phải do setup gây ra.

- **Còn dở:** chưa commit; 3 bước `/check` đang fail (xem bảng trên) — cần sửa trước khi làm tính năng mới; skill riêng cho "thêm socket event mới" đã bàn nhưng hoãn lại.

## 24-9-2026
chỉnh sửa phần meeting.mode ( Bỏ ra khỏi scope) chỉ còn meeting đơn thuần.
Cập nhật lại các role * đọc file rule/role.md
{ Đây là chỉnh tay từ tôi chưa qua rà soát của claude}

## 25-9-2026 — Bỏ `Meeting.mode` khỏi code + rà soát tài liệu
- **Xong:** task `docs/task/database/remove_meeting_mode.md`.
  - Code: xoá `enum MeetingMode`, `RoomRole.CO_HOST`, `RoomRole.VIEWER` (`shared/enums.ts`); xoá field `mode` trong `meeting.schema.ts`.
  - Docs: bỏ mode + CO_HOST/VIEWER ở `DB_DESIGN.md` (§C.0, §C.5, index room_members), `webrtc.md` §2 (`toLiveKitGrant(role)`), `whiteboard.md` §6, `PROJECT_CONTEXT.md` §15.
- **Kiểm tra:** `npm run build` (backend) không lỗi; grep `MeetingMode|LECTURE|DISCUSSION|CO_HOST|VIEWER` trong `backend/src` → không còn.
- **Truy vết:** `docs/DATN_decuong.md` chỉ nêu "chủ phòng" và "thành viên", không có chế độ giảng bài → khớp với HOST/MEMBER, không cần nhãn `[GVHD-verbal]`.
- **Chưa làm:** `enums.ts` vẫn ở `backend/src/shared`, chưa chuyển sang thư mục `shared/` dùng chung (DB_DESIGN đã ghi chú).

## 2026-09-25 — Chat thuộc room + collection `ai_requests` (S1: schema, enum, quyền, tài liệu)

- **Xong:** plan `docs/task/database/2026-09-23-chat-room-scope-ai-requests-design.md`, task 1–4.
  - Task 1 — `9010da6`: `message.schema.ts` đổi `roomId` thành khoá sở hữu chính, `meetingId` thành tag tuỳ chọn (`default: null`); đổi index sang `{roomId, createdAt}`, `{roomId, clientMsgId}` unique, `{meetingId, createdAt}` partial (chỉ tin có tag).
  - Task 2 — `536ef6a`: thêm collection `ai_requests` (`backend/src/modules/ai-assistant/schemas/ai-request.schema.ts`) + 2 enum `AiRequestKind`, `AiRequestStatus` trong `shared/enums.ts`, đăng ký schema trong `ai-assistant.module.ts`. Insert-only, không PENDING/update, không TTL.
  - Task 3 — `3b55226`: `RoomAccessService` (`assertRoomAccess`, `assertMeetingTag`) dùng chung cho `room:subscribe`, `chat:send`, REST history; luôn đọc Mongo/Redis, không cache. Thêm `RedisModule` global. 9 unit test (`room-access.service.spec.ts`) test trước.
  - Fix review — `2e0cbf2`: `assertMeetingTag` trả 400 khi `roomId` sai định dạng (trước chỉ check `meetingId`), tránh Mongoose CastError → 500.
  - Task 4 — commit tài liệu này: cập nhật `DB_DESIGN.md` (§B.1, §B.2, §C.0, §C.7, +§C.10 `ai_requests`, Phần D), `PROJECT_CONTEXT.md` §9 (kênh `room:{roomId}`, envelope thêm `roomId`, event `room:subscribe`/`room:unsubscribe`, `chat:send` đổi payload), `docs/api/endpoint.md` (thêm `GET /rooms/:roomId/messages` — thiết kế, chưa code), `docs/decisions.md` (ADR-018 room lâu dài, ADR-019 chat thuộc room).
- **Lệch khỏi spec ban đầu (đã duyệt, ghi ở Changelog spec v1.1):**
  - `assertMeetingTag` trả 400 (không phải 403) khi `meetingId` hoặc `roomId` sai định dạng.
  - Thêm `backend/src/common/redis.module.ts` (`@Global`) — `RedisService` trước chỉ khai báo ở `AppModule`, module con không inject được.
- **Kiểm tra:** `room-access.service.spec.ts` — **9/9 test pass** (`npm test -- room-access.service.spec.ts`, PowerShell).
- **Chưa chạy được:** app chưa boot qua `docker compose up` (Docker Desktop không chạy lúc code) — DI của `RoomAccessService`/`RedisModule` mới xác minh bằng `npm run build` + đọc code tĩnh, chưa xác minh bằng chạy container thật.
- **Còn dở (ngoài phạm vi S1, để lại task sau):** chat gateway (`room:subscribe`, `chat:send`, emit `chat:new`), REST `GET /rooms/:roomId/messages` theo spec mục 4, helper tên kênh Socket.IO, emit qua publisher chung.
- **Lưu ý cho task sau (từ final review):**
  - `assertMeetingTag` dựa vào Redis `presence:{meetingId}` — hiện chưa có code ghi set này (chờ webhook LiveKit). Task chat gateway phải quyết định khi tag bị từ chối: từ chối tin hay lưu tin không tag; và webhook LiveKit phải làm trước khi demo chat trong meeting.
  - Lần boot đầu bằng Docker: kiểm `REDIS_URL` có trong `backend/.env` (default của `redis.service.ts` là `localhost`, của `main.ts` là `redis`) và log có `Redis connected` + `Nest application successfully started`.
  - Khi viết query lịch sử chat theo `meetingId`: kiểm `.explain()` xem partial index `{meetingId, createdAt}` có được dùng; nếu không, thêm `meetingId: { $type: 'objectId' }` vào query.

## 2026-09-26 — Module room: Task 0 (thiết kế + spec)

- **Xong:** spec `docs/task/room/room_module_spec.md` — chốt 7 câu hỏi mở của `room_module_tasks.md`, 9 endpoint, bảng quyền, danh sách test.
- **Commit:** chưa commit (user yêu cầu không commit).
- **Quyết định (user chốt 2026-09-26):**
  - Không làm "đổi role"/chuyển host; HOST không được rời phòng, chỉ giải tán.
  - Kick = xoá bản ghi `room_members`, được vào lại bằng mã; bỏ field `isBanned` (sửa schema, `RoomAccessService`, test, DB_DESIGN khi làm Task 1/5).
  - Có `PATCH /rooms/:roomId` sửa tên/mô tả (chỉ HOST) — thêm so với task list, gộp vào Task 4.
  - Giữ `rooms.deletedAt`, không dùng.
  - Bảng quyền ở `backend/src/shared/permissions.ts`; cách frontend import chốt ở Task 9.
- **Để lại task sau:** thu hồi socket khi kick/rời (chat gateway); kết thúc meeting ACTIVE khi giải tán (module meeting); chi tiết import/export (Task 8).
- **Chưa cập nhật:** `docs/decisions.md`, `docs/api/endpoint.md`, `DB_DESIGN.md` — cập nhật khi code từng task (Task 10).
- **Plan:** `docs/task/room/room_module_plan.md` — Task 1–10, thứ tự 1→7, 9, 8, 10. Chi tiết import/export (Task 8) chốt trong plan. Chưa bắt đầu code.

## 2026-09-26 — Module room: Task 1 (bảng quyền + `assertRoomPermission` + bỏ `isBanned`)

- **Xong:** `backend/src/shared/permissions.ts` (`RoomAction` 6 hành động chỉ HOST, `ROOM_PERMISSIONS`, `can()`); `RoomAccessService.assertRoomPermission(userId, roomId, action)` = `assertRoomAccess` → `can()` → 403; bỏ `isBanned` khỏi schema `room_members`, query `assertRoomAccess`, test. Docs: `DB_DESIGN.md` §C.4, `endpoint.md` (GET messages), `decisions.md` ADR-020.
- **Commit:** `feat: bảng quyền room và assertRoomPermission, bỏ isBanned` (user duyệt đầu phiên Task 2).
- **Test:** `permissions.spec.ts` 2/2 pass. `room-access.service.spec.ts` đã chạy ở bước "fail trước" (4 fail đúng dự kiến / 8 pass). `npm test` toàn bộ lúc làm Task 1 bị auto-mode classifier chặn; chạy lại đầu phiên Task 2: **14/14 pass** (permissions 2 + room-access 12). `npm run build` pass.
- **Lệch khỏi plan:** sửa thêm `PROJECT_CONTEXT.md` §9 dòng Auth — bỏ "không bị ban" khỏi mô tả `assertRoomAccess` (plan không liệt kê, nhưng để lại thì mâu thuẫn với ADR-020).
- **Task sau cần biết:** interface `assertRoomPermission` đúng như plan (trả về member lean) → Task 2–8 không cần sửa. Các document `room_members` cũ trong DB có thể còn field `isBanned` — `.lean()` vẫn trả field đó nhưng không code nào đọc, không cần migrate.

## 2026-09-26 — Module room: Task 2 (tạo phòng `POST /rooms`)

- **Xong:** `rooms/dto/create-room.dto.ts` (trim, name 1–100, description ≤500); `rooms.service.ts` (`generateJoinCode` 8 ký tự base32 bằng `crypto.randomInt`, `toRoomResponse` map `_id → id`, `RoomsService.createRoom` — trùng `joinCode` sinh lại tối đa 5 lần rồi 500, tạo member HOST lỗi thì xoá room vừa tạo); `rooms.controller.ts` (`POST /rooms`, `JwtAuthGuard`); `rooms.module.ts` đăng ký controller/service, model `RoomMember`, import `RoomMembersModule`. Docs: `endpoint.md` thêm mục `## Rooms` + `POST /rooms`.
- **Commit:** `e633438 feat: tạo phòng với join code ngẫu nhiên` (user duyệt).
- **Test:** `rooms.service.spec.ts` fail trước (không tìm thấy module) → 5/5 pass. Sau đó user yêu cầu thêm test case lạ tìm lỗ hổng: +9 test service (crypto thay `Math.random`, đủ 32 ký tự, mass assignment, response không lộ field, lỗi khác duplicate không retry, …) + `dto/create-room.dto.spec.ts` 6 test qua `ValidationPipe` cùng cấu hình `main.ts` (field lạ, NoSQL injection `{$ne}`, mảng, khoảng trắng Unicode, biên 100/101, `__proto__`). `npm test` toàn bộ **34/34 pass** (permissions 2 + room-access 12 + rooms.service 14 + create-room.dto 6). `npm run build` pass.
- **Lỗ hổng tìm được (user chốt 2026-09-26):**
  - Rollback xoá room cũng lỗi → lỗi gốc bị lỗi xoá đè, room mồ côi không để lại dấu vết. **Đã sửa:** `deleteOne(...).catch()` ghi `Logger.error` kèm roomId, vẫn ném lỗi gốc.
  - Emoji: class-validator `MaxLength` đếm 1 emoji = 1, Mongoose `maxlength` đếm `.length` (= 2, emoji có `️` = 3) → tên/mô tả nhiều emoji qua DTO nhưng Mongo từ chối → **500**. **Không sửa** (user: tên phòng không dùng emoji), đã bỏ test. `UpdateRoomDto` (Task 4) cũng dính lỗi này.
  - Tên chỉ gồm ký tự vô hình (`​`) được nhận. **Không sửa** (chỉ là chuyện hiển thị), đã bỏ test.
- **Lệch khỏi plan:** thêm `Logger` + `.catch()` ở rollback của `createRoom` (bản nháp plan gọi `deleteOne` trần). Thêm `dto/create-room.dto.spec.ts` dù Global Constraints ghi "không test DTO" — user yêu cầu.
- **Chưa chạy được:** chưa gọi `POST /rooms` qua app thật (Docker) — để Task 10.
- **Task sau cần biết:** interface đúng như plan (`RoomsService(roomModel, memberModel, access, redis)`, `toRoomResponse`, helper test `query/q/fakeRoom/build/duplicateKeyError`) → Task 3–8 không cần sửa. `redis` đã inject nhưng chưa dùng (Task 3 dùng cho rate limit). `isDuplicateKey` là hàm module-level không export — Task 3 gọi trực tiếp trong cùng file.

## 2026-09-26 — Module room: Task 3 (tham gia phòng `POST /rooms/join`)

- **Xong:** `rooms/dto/join-room.dto.ts` (trim + uppercase, `/^[A-Z2-7]{8}$/`); `RoomsService.joinRoom` (rate limit → tìm room `{ joinCode, status: ACTIVE, deletedAt: null }` → sai mã/đã giải tán cùng 404 → insert MEMBER, trùng unique `{roomId, userId}` thì trả role hiện có, không tăng count → thành công `$inc memberCount: 1`); `private checkRateLimit(key, limit, message)` (Redis `INCR`, lần đầu `EXPIRE 60`, > limit → 429); route `POST /rooms/join` (`@HttpCode(200)`). Docs: `endpoint.md` thêm `POST /rooms/join`.
- **Commit:** `803fe2f feat: tham gia phòng bằng mã, rate limit trong Redis` (user duyệt).
- **Test:** 5 test `joinRoom` fail trước (`service.joinRoom is not a function`) → pass. `rooms.service.spec.ts` 19/19 (plan ghi 10/10 vì chưa tính 9 test "case lạ" Task 2 thêm). `npm test` toàn bộ **39/39 pass** (permissions 2 + room-access 12 + rooms.service 19 + create-room.dto 6). `npm run build` pass.
- **Lệch khỏi plan:** import `@nestjs/common` ở service/spec giữ thêm `Logger` (plan viết trước khi Task 2 dùng `Logger`). `checkRateLimit` đặt cuối class (sau `insertRoomWithUniqueCode`, gom các hàm private) thay vì ngay sau `joinRoom` — chữ ký không đổi.
- **Giới hạn biết trước (chưa sửa, không đổi hành vi):** `INCR` và `EXPIRE` là 2 lệnh riêng — nếu `EXPIRE` lỗi/instance chết đúng giữa 2 lệnh thì key không có hạn, user bị 429 mãi sau 10 lần. Xác suất rất thấp; sửa được bằng `MULTI` hoặc kiểm `TTL` nếu cần.
- **Chưa chạy được:** chưa gọi `POST /rooms/join` qua app thật (Docker) — để Task 10.
- **Task sau cần biết:** interface đúng như plan (`joinRoom(userId, code)`, `checkRateLimit(key, limit, message)`, hằng `RATE_WINDOW_SECONDS` để Task 8 thêm hằng số bên dưới) → Task 4–8 không cần sửa. Task 4 "thêm method sau `joinRoom`, trước `checkRateLimit`" → đặt giữa `joinRoom` và `insertRoomWithUniqueCode`.

## 2026-09-26 — Module room: Task 4 (xem + sửa phòng: `GET /rooms`, `GET /rooms/:roomId`, `PATCH /rooms/:roomId`, `GET /rooms/:roomId/members`)

- **Xong:** `rooms/dto/list-rooms-query.dto.ts` (page 1–1000, limit 1–50, mặc định 1/20); `rooms/dto/update-room.dto.ts` (name 1–100 trim, description ≤500, cả hai tuỳ chọn nhưng không nhận `null`); `RoomsService.listMyRooms` (một aggregate trên `room_members`: `$match userId` ObjectId → `$sort joinedAt -1` → `$lookup rooms` → lọc ACTIVE → `$skip`/`$limit limit+1` để tính `hasMore`), `getRoom` (`assertRoomAccess` → room + `myRole`), `updateRoom` (`assertRoomPermission(UPDATE_ROOM)` → chỉ `$set` field được gửi, rỗng → 400 → `findOneAndUpdate` room ACTIVE, `returnDocument: 'after'`), `listMembers` (`assertRoomAccess` → populate user, HOST đứng đầu, bỏ bản ghi user đã bị xoá), `private findMembersWithUser(roomId, userFields)` + type `PopulatedMember`. 4 route trong `rooms.controller.ts`. Docs: `endpoint.md` thêm 4 endpoint.
- **Commit:** `08bd764 feat: xem danh sách, chi tiết, thành viên và sửa phòng` (user duyệt). Commit này gộp luôn dòng hash commit Task 3 ở trên (user chốt).
- **Test:** 7 test service fail trước (`service.listMyRooms is not a function` …) → pass. Thêm `dto/update-room.dto.spec.ts` 2 test (user yêu cầu): đã kiểm bằng cách tạm đổi DTO về `@IsOptional` của plan → 2 test fail đúng ("promise resolved instead of rejecting") → khôi phục → pass. `rooms.service.spec.ts` 26/26. `npm test` toàn bộ **48/48 pass** (permissions 2 + room-access 12 + rooms.service 26 + create-room.dto 6 + update-room.dto 2). `npm run build` pass. Thêm 2 lần chạy test dùng xong bỏ (đã xoá file) kiểm DTO qua `ValidationPipe`: `{}` / chỉ `name` / `description: ""` qua được; query rỗng → `page 1, limit 20`; `page=1e20|1001|0|abc|1.5`, `limit=51` → 400.
- **Lỗ hổng tìm được lúc review plan (user chốt 2026-09-26):**
  - `PATCH {"name": null}`: `@IsOptional` bỏ qua mọi validator khi giá trị là `null`, còn `findOneAndUpdate` không chạy validator của schema → tên phòng trong DB thành `null`. **Đã sửa ở DTO:** đổi `@IsOptional()` → `@ValidateIf((_, value) => value !== undefined)` ở cả 2 field → `null` bị `@IsString` chặn, trả 400. Service giữ `!== undefined` như plan. Không dùng `runValidators: true` (lỗi Mongoose → 500) và không đổi service sang `!= null` (lặng lẽ bỏ qua input sai). `CreateRoomDto` không dính vì service đã có `description ?? ''`.
  - `GET /rooms?page=1e20`: `Number('1e20')` vẫn qua `@IsInt` → `$skip = 2e21` → Mongo báo "Cannot represent as a 64-bit integer" (đã thử trên `mongo-dev`) → 500. **Đã sửa:** thêm `@Max(1000)` cho `page` → 400. Ghi vào `endpoint.md`.
- **Lệch khỏi plan:** 2 sửa ở trên (DTO khác bản nháp, thêm file `update-room.dto.spec.ts`). Import `@nestjs/common` ở service/spec giữ thêm `Logger`. Code service/controller còn lại đúng bản nháp.
- **Sửa ghi chú Task 2:** progress Task 2 viết "`UpdateRoomDto` (Task 4) cũng dính lỗi emoji" — thực tế PATCH **không** trả 500 vì `findOneAndUpdate` không chạy validator `maxlength` của schema; tên nhiều emoji qua DTO sẽ được lưu dù `.length` > 100. Không sửa (user đã chốt tên phòng không dùng emoji).
- **Chưa chạy được:** chưa gọi 4 endpoint qua app thật (Docker) — để Task 10.
- **Task sau cần biết:** interface đúng như plan (`listMyRooms`, `getRoom`, `updateRoom`, `listMembers`, `findMembersWithUser(roomId, userFields)`, `PopulatedMember` không export) → Task 5–10 không cần sửa. Các method mới nằm giữa `joinRoom` và `insertRoomWithUniqueCode`. DTO tuỳ chọn mà ghi thẳng vào DB bằng update query thì dùng `@ValidateIf(v !== undefined)`, không dùng `@IsOptional`.

## 2026-09-26 — Module room: Task 5 (kick thành viên `DELETE /rooms/:roomId/members/:userId`)

- **Xong:** `RoomsService.kickMember(hostId, roomId, targetUserId)` (`userId` sai định dạng → 400 trước khi kiểm quyền → `assertRoomPermission(KICK_MEMBER)` → tự kick → 400 → `removeMember` không xoá được → 404); `private removeMember(roomId, userId)` (`deleteOne`, chỉ `$inc memberCount: -1` khi `deletedCount === 1` → 2 request kick cùng lúc chỉ trừ 1 lần; trả `boolean`, Task 6 dùng lại). Route `DELETE :roomId/members/:userId` (`@HttpCode(204)`). Docs: `endpoint.md` thêm mục kick.
- **Commit:** `6bfbdf9 feat: HOST kick thành viên khỏi phòng` (user duyệt).
- **Test:** 6 test `kickMember` fail trước (`service.kickMember is not a function`) → pass. `rooms.service.spec.ts` 32/32 (plan ghi 22/22 vì chưa tính test Task 2–4 thêm). `npm test` toàn bộ **54/54 pass** (permissions 2 + room-access 12 + rooms.service 32 + create-room.dto 6 + update-room.dto 2). `npm run build` pass (exit 0).
- **Lỗ hổng tìm được lúc review plan (user chốt 2026-09-26):** bản nháp chặn tự kick bằng `targetUserId === hostId`, nhưng `Types.ObjectId.isValid` nhận hex **viết hoa** và Mongoose ép về cùng ObjectId (đã thử: `q.cast()` ra đúng id HOST) → HOST gửi id của mình viết hoa sẽ lọt qua, `deleteOne` xoá bản ghi HOST → phòng không còn HOST, không ai sửa/kick/giải tán được. **Đã sửa:** so sánh `new Types.ObjectId(targetUserId).equals(hostId)`. Thêm test "tự kick bằng id viết hoa → 400, không xoá" — đã kiểm: với code nháp `===` test này fail ("promise resolved instead of rejecting"), 5 test gốc pass; sau khi sửa pass.
- **Lệch khỏi plan:** dòng so sánh tự kick ở trên + thêm 1 test (6 thay vì 5). Phần còn lại đúng bản nháp.
- **Chưa chạy được:** chưa gọi endpoint qua app thật (Docker) — để Task 10.
- **Task sau cần biết:** interface đúng như plan (`kickMember`, `removeMember(roomId, userId): Promise<boolean>`) → Task 6 không cần sửa. `kickMember`/`removeMember` nằm giữa `listMembers` và `findMembersWithUser`. Route `kick` là method cuối controller — Task 6 chèn `leave` **ngay trước** nó; tới lúc đó `DELETE /rooms/:roomId/members/me` đang rơi vào `kick` và trả 400 "userId không hợp lệ". Task 6 plan ghi "PASS 24/24" → thực tế sẽ là 34/34. So sánh userId lấy từ URL với userId khác thì dùng `ObjectId.equals`, không so chuỗi.

## 2026-09-26 — Module room: Task 6 (rời phòng `DELETE /rooms/:roomId/members/me`)

- **Xong:** `RoomsService.leaveRoom(userId, roomId)` (`assertRoomAccess` → HOST → 400 "Host không thể rời phòng, hãy giải tán phòng" → `removeMember`; không xoá được vì request khác vừa rời/kick thì vẫn 204, không trừ count lần 2). Route `DELETE :roomId/members/me` (`@HttpCode(204)`) khai báo **ngay trước** `kick`. Docs: `endpoint.md` thêm mục rời phòng (trước mục kick).
- **Commit:** `b711a89 delete /me user out room` (user commit). Sửa luôn dòng Commit của Task 2, 4, 5 ở trên từ "chưa commit" sang hash thật (`e633438`, `08bd764`, `6bfbdf9`).
- **Test:** 2 test `leaveRoom` fail trước (`service.leaveRoom is not a function`) → pass. `rooms.service.spec.ts` 34/34 (plan ghi 24/24 vì chưa tính test Task 2–5 thêm). `npm test` toàn bộ **56/56 pass** (permissions 2 + room-access 12 + rooms.service 34 + create-room.dto 6 + update-room.dto 2). `npm run build` pass (exit 0). Thêm 1 lần chạy test dùng xong bỏ (đã xoá file) kiểm thứ tự route qua Express thật (`@nestjs/testing` + `supertest`, service giả, guard giả): `DELETE /rooms/R1/members/me` → 204, gọi `leaveRoom('U1','R1')`; `DELETE /rooms/R1/members/abc123` → gọi `kickMember` đúng 1 lần.
- **Lệch khỏi plan:** thêm 1 dòng ghi chú trong `leaveRoom` giải thích vì sao bỏ qua kết quả `removeMember`. Code/test/route còn lại đúng bản nháp. Không tìm thấy lỗ hổng khi review: role lấy từ DB qua `assertRoomAccess` (không so userId trên URL nên không dính lỗi viết hoa của Task 5); không phải thành viên → 403 từ `assertRoomAccess`.
- **Chưa chạy được:** chưa gọi endpoint qua app thật (Docker) — để Task 10.
- **Task sau cần biết:** interface đúng như plan (`leaveRoom(userId, roomId): Promise<void>`) → Task 7 không cần sửa. `leaveRoom` nằm giữa `kickMember` và `removeMember` → Task 7 thêm `dissolveRoom` "sau `leaveRoom`" = trước `removeMember`. Task 7 plan ghi "PASS 26/26" → thực tế sẽ là 36/36.

## 2026-09-26 — Module room: Task 7 (giải tán phòng `POST /rooms/:roomId/dissolve`)

- **Xong:** `RoomsService.dissolveRoom(hostId, roomId)` (`assertRoomPermission(DISSOLVE_ROOM)` → `updateOne({ _id, status: ACTIVE }, { $set: { status: DISSOLVED, dissolvedAt: now } })`, giữ nguyên `room_members`, `TODO(module meeting)` kết thúc meeting ACTIVE). Route `POST :roomId/dissolve` (`@HttpCode(204)`) là method cuối controller. Docs: `endpoint.md` thêm mục giải tán (sau mục kick).
- **Commit:** `e65d9bc feat: HOST giải tán phòng` (user duyệt). Sửa luôn dòng Commit của Task 6 ở trên sang `b711a89`.
- **Test:** 2 test `dissolveRoom` fail trước (`service.dissolveRoom is not a function`) → pass. `rooms.service.spec.ts` 36/36 (plan ghi 26/26 vì chưa tính test Task 2–5 thêm). `npm test` toàn bộ **58/58 pass** (permissions 2 + room-access 12 + rooms.service 36 + create-room.dto 6 + update-room.dto 2). `npm run build` pass (exit 0).
- **Lệch khỏi plan:** thêm 1 dòng ghi chú trong `dissolveRoom` giải thích vì sao lọc `status: ACTIVE`; `endpoint.md` thêm dòng `403: không phải HOST` cho giống các mục khác. Code/test/route còn lại đúng bản nháp. Không tìm thấy lỗ hổng khi review: role lấy từ DB qua `assertRoomPermission`; `roomId` sai định dạng → 400 từ `assertRoomAccess`; 2 request giải tán cùng lúc → request sau `updateOne` khớp 0 bản ghi, vẫn 204, không ghi đè `dissolvedAt`; `POST join` (1 đoạn) không đụng `POST :roomId/dissolve` (2 đoạn).
- **Giới hạn biết trước (không đổi hành vi):** user đang ở giữa `joinRoom` (đã tìm thấy room ACTIVE) đúng lúc HOST giải tán thì vẫn tạo được bản ghi `room_members` + `$inc memberCount` trên phòng đã giải tán. Vô hại: `assertRoomAccess` và `listMyRooms` đều lọc ACTIVE nên phòng không hiện ra, không truy cập được.
- **Chưa chạy được:** chưa gọi endpoint qua app thật (Docker) — để Task 10.
- **Task sau cần biết:** interface đúng như plan (`dissolveRoom(hostId, roomId): Promise<void>`) → Task 8–10 không cần sửa. `dissolveRoom` nằm giữa `leaveRoom` và `removeMember` → Task 8 "thêm vào class (sau `dissolveRoom`)" = trước `removeMember`. Route `dissolve` là method cuối controller. Thứ tự tiếp theo là **Task 9** (frontend) rồi mới Task 8. Task 8 plan ghi "PASS 34/34" → thực tế sẽ là 44/44.

## 2026-09-27 — Module room: Task 9 (review plan — chưa code, dừng theo yêu cầu user)

- **Trạng thái:** chưa viết code. Review plan Task 9 → user chốt 5 quyết định, sinh thêm **Task 9a** (thống nhất npm) và **Task 9b** (cài shadcn), mỗi task một phiên riêng, làm trước Task 9. User chọn dừng phiên này sau khi cập nhật tài liệu.
- **Kiểm đầu phiên:** git status sạch; `npm test` backend **58/58 pass** (5 file).
- **Quyết định (user chốt 2026-09-27):**
  1. **Dùng shadcn/ui** — task `chore` riêng (9b), commit riêng. Chỉ add `button input textarea card badge alert`; Task 8 tự add `dialog`. Vẫn dùng `confirm()` của trình duyệt.
  2. **Nút HOST ẩn/hiện theo `myRole`**, chưa import `shared/permissions.ts` — lệch §15 tạm thời. User dự định đưa frontend vào Docker để cả project chạy bằng `docker compose` → lúc đó build context gốc repo, chuyển sang bảng quyền dùng chung.
  3. **`safeReturnUrl` dùng `new URL(value, window.location.origin)` + so origin** thay cho kiểm chuỗi `startsWith` của bản nháp.
  4. **Test `safeReturnUrl` bằng script Node tạm, dùng xong xoá** (frontend chưa có công cụ test; không thêm vitest). Skill TDD và ràng buộc "không test UI, không thêm dependency" mâu thuẫn → user chọn cách này.
  5. **Chỉ dùng npm, bỏ npm workspace ở gốc — ADR-021** (`docs/decisions.md`). Backend thành dự án npm độc lập, một lockfile `backend/package-lock.json` cho cả máy dev lẫn Docker; 3 `package.json` khai báo `packageManager: npm@10.9.2`. File pnpm giữ nguyên, không dùng. `.npmrc` để nguyên. Làm ở Task 9a.
- **Rà soát package manager + chạy thử (2026-09-27, bản sao trong scratchpad, đồ bỏ — đã xoá):**
  - Hiện trạng: gốc repo là npm workspace chứa `backend`; `backend/node_modules` do **pnpm** tạo (symlink) → `npm test` 58/58 đầu phiên thực ra chạy trên package pnpm cài; gốc có `node_modules` npm; `frontend/node_modules` npm, còn sót `.pnpm/`. File pnpm (`backend/pnpm-lock.yaml`, `frontend/pnpm-lock.yaml`, `frontend/pnpm-workspace.yaml`) và `.npmrc` vào repo ở commit `a0ce5e8`. `.npmrc` viết `"legacy-peer-deps=true"` có ngoặc kép → `npm config get legacy-peer-deps` = `false`.
  - Frontend: `npm ci` lạnh 121,1 s ✅ / cài lại 87,5 s ✅; `pnpm install --frozen-lockfile` lạnh 132,4 s ❌ `ERR_PNPM_IGNORED_BUILDS` (`pnpm-workspace.yaml` còn giá trị mẫu `unrs-resolver: set this to true or false`) / cài lại 30,8 s ✅ sau khi đặt `true`. Lint + build ra **giống hệt** ở hai công cụ.
  - Backend: `npm ci` ❌ — `backend/package-lock.json` thiếu 6 package (`@nestjs/platform-socket.io`, `class-transformer`, `class-validator`, `@types/validator`, `libphonenumber-js`, `validator`); `npm ci --dry-run` ở gốc ❌ thiếu `class-transformer` (thêm bằng pnpm ở `a0ce5e8` nên chỉ `pnpm-lock.yaml` có). `npm install --legacy-peer-deps` (y Dockerfile) 52,8 s ✅ nhưng ra `@nestjs/platform-socket.io` **12.1.0** (máy dev 12.0.3). `pnpm install --frozen-lockfile` 90,9 s ✅. Test **58/58** cả hai (64,8 s / 64,2 s), build pass cả hai.
- **Lỗi có sẵn phát hiện khi chạy thử (không liên quan package manager, chưa sửa):**
  - **Frontend `npm run build` đang fail**: `useSearchParams() should be wrapped in a suspense boundary at page "/auth/callback"`. Task 9 Step 5 sửa đúng chỗ này — trước đó (Task 9a, 9b) build frontend sẽ fail lỗi này.
  - `npm run lint` frontend: 2 lỗi ở `src/context/auth.context.tsx` (setState đồng bộ trong effect; dùng biến trước khi khai báo) + 3 cảnh báo.
  - `@nestjs/cli` kéo `@angular-devkit/*` 22.x yêu cầu Node `^22.22.3 || ^24.15.0 || >=26`; máy đang Node 22.16.0, `backend/Dockerfile` dùng `node:20-alpine` → hiện chỉ là cảnh báo `EBADENGINE`, cài/test/build vẫn qua.
- **Lỗ hổng tìm được lúc review plan:** `safeReturnUrl` bản nháp bị vượt qua bằng `/login?returnUrl=/%09/evil.com` — trình duyệt tự bỏ tab/xuống dòng trong URL. Script tạm (chạy với `node --experimental-strip-types`) cho bản nháp: `FAIL "/\t/evil.com" -> /	/evil.com`, `FAIL "/\n/evil.com"` → `2 FAIL`; bản `new URL`: 9/9 `ALL PASS` (null, đường dẫn hợp lệ, `?query#hash`, `//`, `/\`, tab, xuống dòng, `https://evil.com`, `javascript:`). Mới thử trên file ở scratchpad, chưa tạo file trong repo.
- **Sửa plan (`docs/task/room/room_module_plan.md`, bị gitignore):** thêm Task 9a (thống nhất npm) + Task 9b (cài shadcn); thay khối "cần user duyệt" của Task 9 bằng 4 quyết định đã chốt; Step 3 Task 9 thành script kiểm → thấy fail với bản nháp → bản `new URL`; Task 8 thêm ghi chú dùng `Dialog` shadcn + file `dialog.tsx`; Task 10 Step 4 bỏ dòng "không dùng shadcn"; Global Constraints (dependency, npm), thứ tự làm (`7 → 9a → 9b → 9 → 8 → 10`), File map cập nhật theo.
- **Docs khác:** `docs/decisions.md` thêm ADR-021.
- **Commit:** không có code. Đổi `docs/progress.md`, `docs/decisions.md` (chờ user).
- **Task sau cần biết:**
  - **Task 9a trước.** Bỏ workspace, sinh lại `backend/package-lock.json`, thêm `packageManager`, xoá `node_modules` cũ (có bản pnpm) rồi cài lại bằng npm. Nhắn bạn cùng nhóm (workspace do Hiếu An tạo) cách cài lại sau khi pull.
  - **Task 9b:** CLI shadcn chọn npm nhờ field `packageManager` (đã đọc mã nguồn shadcn 4.21.0: có field thì ưu tiên hơn lockfile). Kiểm sau khi chạy: `package-lock.json` đổi, `pnpm-lock.yaml` không đổi.
  - `shadcn init` viết lại `app/globals.css`; kiểm `components.json` trỏ `app/globals.css` (không phải `src/app/`, có thư mục rỗng `src/app/.gitkeep`).
  - Task 9: bản nháp trang ở plan là Tailwind thuần → đổi sang component shadcn, giữ nguyên logic.
  - Next 16 trong `frontend/node_modules/next/dist/docs/`: `useParams` chỉ cần Suspense khi bật `cacheComponents` (hiện `next.config.ts` không bật); `useSearchParams` ở trang prerender nên bọc Suspense → plan đọc `window.location.search` thay thế là hợp lý.

## 2026-09-27 — Module room: Task 9a (thống nhất npm, backend thành dự án npm độc lập — ADR-021)

- **Xong:** `package.json` gốc bỏ `workspaces` + 5 script (`install:all`, `build`, `start`, `start:dev`, `test`), thêm `"packageManager": "npm@10.9.2"`; `git rm package-lock.json` (gốc); thêm `"packageManager": "npm@10.9.2"` sau `"private": true,` ở `backend/package.json`, `frontend/package.json`; xoá `node_modules` ở gốc, `backend/` (bản pnpm, có `.pnpm/`), `frontend/` (còn sót `.pnpm/`) — kho `J:\.pnpm-store` không đụng. Cài lại backend bằng `npm install --legacy-peer-deps` → `backend/package-lock.json` +60 dòng, không xoá dòng nào: đúng 6 package còn thiếu (`@nestjs/platform-socket.io` 12.1.0, `class-transformer` 0.5.1, `class-validator` 0.14.4, `@types/validator` 13.15.10, `libphonenumber-js` 1.13.14, `validator` 13.15.35).
- **Commit:** `chore: thống nhất npm, backend thành dự án npm độc lập` (user duyệt). Sửa luôn dòng Commit của Task 7 ở trên sang `e65d9bc`.
- **Kiểm đầu phiên:** git status sạch; `npm test` backend **58/58 pass** (chạy trên `node_modules` pnpm cũ); `npm --version` = 10.9.2; container `backend-dev` đang chạy nhưng chỉ mount `./backend/src` (không khoá `node_modules`); 6 tiến trình node đều là MongoDB MCP chạy từ npm cache.
- **Kiểm sau khi làm (backend):** `npm install --legacy-peer-deps` exit 0, 52,8 s, không sinh `package-lock.json` / `node_modules` ở gốc. Xoá `node_modules` → `npm ci --legacy-peer-deps` exit 0, 35,4 s → lockfile khớp. `Test-Path node_modules/.pnpm` = `False`. `@nestjs/platform-socket.io` **12.1.0** (máy dev trước đó 12.0.3, nay bằng bản Docker nhận). `npm test` **58/58 pass** (5 file). `npm run build` exit 0. Cảnh báo `EBADENGINE` của `@angular-devkit/*` 22.x vẫn còn như lúc rà soát.
- **Phạm vi:** `git status` chỉ có `package.json`, `package-lock.json` (gốc, deleted), `backend/package.json`, `backend/package-lock.json`, `frontend/package.json`. File pnpm, `.npmrc`, `Dockerfile`, `docker-compose.yml`, `src/` không đổi. Không file nào khác trong repo gọi script workspace ở gốc (`scripts/dev.ps1` chạy `npm` thẳng trong `backend/`, `frontend/`; `.github/` rỗng).
- **Kiểm frontend (Step 6 — user chạy tay vì auto-mode classifier chặn `npm ci`):** `npm ci` → "added 364 packages … found 0 vulnerabilities" (~1 phút); `Test-Path node_modules/.pnpm` = `False`. `npm run lint` → `✖ 5 problems (2 errors, 3 warnings)`, đúng các lỗi có sẵn: 2 error ở `src/context/auth.context.tsx` (35:7 `react-hooks/set-state-in-effect`, 36:7 `react-hooks/immutability`), warning `router` không dùng ở `app/page.tsx`, 2 warning `window.location.href` ở `auth.context.tsx:102` và `auth.service.ts:25`. `npm run build` → compile + TypeScript qua, chỉ fail lỗi có sẵn `useSearchParams() should be wrapped in a suspense boundary at page "/auth/callback"`.
  - **Vì sao build fail (systematic-debugging, chỉ điều tra, không sửa):** `app/auth/callback/page.tsx` là client component gọi `useSearchParams()` không bọc `<Suspense>`, trang này được prerender tĩnh → Next 16 báo lỗi khi build production (`node_modules/next/dist/docs/.../use-search-params.md` dòng 180–181: lúc `next dev` trang render theo yêu cầu nên không lỗi → vì vậy chưa ai thấy). File không đổi từ commit `a0ce5e8` (trước Task 9a); diff frontend của Task 9a chỉ có 1 dòng `packageManager` → **không do Task 9a**. Task 9 Step 5 thay trang này, đọc `window.location.search` trong `useEffect` thay cho `useSearchParams` → hết lỗi.
- **Kiểm Docker (Step 7 — user chạy tay vì auto-mode classifier chặn):** `docker compose build backend` build xong, không lỗi (user báo).
- **Lệch khỏi plan:** không lệch nội dung. Step 6 và Step 7 do user chạy tay.
- **Task sau cần biết:**
  - **Task 9b Step 1:** `frontend/package.json` đã có `packageManager`; `frontend/node_modules` đã cài lại bằng `npm ci` (user chạy).
  - Lệnh cài backend từ nay: `Set-Location backend; npm install --legacy-peer-deps`. `CLAUDE.md` mục "Lệnh" vẫn ghi `npm install` (không cờ) — chưa sửa, ngoài phạm vi Task 9a.
  - **Nhắn bạn cùng nhóm sau khi pull:** xoá `node_modules` ở gốc và `backend/` (`cmd /c "rmdir /s /q node_modules"`), rồi `Set-Location backend; npm install --legacy-peer-deps`; frontend `npm ci`; không dùng pnpm.

## 2026-09-27 — Module room: Task 9b (cài shadcn/ui)

- **Xong:** `npx shadcn@4.21.0 init -d -b radix` → `frontend/components.json` (`style: radix-nova`, `tailwind.css: app/globals.css` — đúng, không phải `src/app/`; `aliases.ui: @/components/ui`, `aliases.utils: @/lib/utils`), `src/lib/utils.ts` (`export { cn } from "cn"`), viết lại `app/globals.css`. `npx shadcn@4.21.0 add button input textarea card badge alert` → 6 file trong `src/components/ui/` (`button.tsx` do `init` tạo, `add` bỏ qua vì giống hệt). Dependency CLI tự cài: `class-variance-authority` 0.7.1, `cn` 0.4.0, `lucide-react` 1.48.0, `radix-ui` 1.6.7, `shadcn` 4.21.0, `tw-animate-css` 1.4.0. Không sửa trang nào, `layout.tsx` không đổi.
- **Commit:** gộp chung một commit với Task 9 (user chốt 2026-09-28): `feat: frontend module room — cài shadcn/ui, danh sách, tạo, nhập mã, link join, chi tiết phòng`.
- **Kiểm đầu phiên:** git status sạch; `npm test` backend **58/58 pass** (5 file); `frontend/package.json` có `packageManager: npm@10.9.2`, không có `node_modules/.pnpm`.
- **CLI dùng npm:** có — `package-lock.json` đổi, `pnpm-lock.yaml` / `pnpm-workspace.yaml` **không** đổi. (`pnpm --version` trong `frontend` giờ báo `ERR_PNPM_OTHER_PM_EXPECTED` — chính pnpm cũng tôn trọng field `packageManager`.) `npm ls --depth=0` exit 0; 6 package wasm (`@emnapi/*`, `@img/sharp-wasm32`, `@napi-rs/wasm-runtime`, `@tybys/wasm-util`) hiện `extraneous` nhưng mục của chúng trong lockfile giống hệt bản trước Task 9b → không do task này.
- **`globals.css` đổi gì:** thêm `@import "tw-animate-css"`, `@import "shadcn/tailwind.css"`, `@custom-variant dark (&:is(.dark *))`, bộ biến màu oklch (`--primary`, `--muted`, `--border`, …, `.dark`), `--radius-*`, `@layer base` (`* border-border outline-ring/50`, `body bg-background text-foreground`, `html font-sans`). Bẫy font đúng như dự đoán: CLI ghi `--font-sans: var(--font-sans)` (tự trỏ vòng) → **đã sửa** về `var(--font-geist-sans)`; `--font-mono` CLI giữ đúng `var(--font-geist-mono)`; `--font-heading: var(--font-sans)` giữ nguyên.
- **Ảnh hưởng tới trang cũ (ghi lại, không sửa trang):** (1) font đổi từ Arial sang Geist — CSS cũ có `body { font-family: Arial, … }` đè lên Geist, nay bỏ; (2) mất dark mode tự động theo hệ điều hành (`@media (prefers-color-scheme: dark)` bị thay bằng class `.dark`, chưa ai gắn) → trang luôn nền sáng; (3) `* { border-border }` không đổi gì vì mọi class `border` ở trang cũ đều có màu riêng.
- **Lint** (`npm run lint`): `✖ 5 problems (2 errors, 3 warnings)` — đúng 5 lỗi có sẵn như Task 9a (`auth.context.tsx` 35:7, 36:7; warning `app/page.tsx` 9:9, `auth.context.tsx:102`, `auth.service.ts:25`), không có lỗi ở file CLI sinh.
- **Build frontend** (`npm run build`): `✓ Compiled successfully`, `Finished TypeScript` → chỉ fail đúng lỗi có sẵn `useSearchParams() should be wrapped in a suspense boundary at page "/auth/callback"` (Task 9 Step 5 sửa). Không có lỗi từ `globals.css` / `src/components/ui`.
- **Dev** (`npm run dev`, không mở được trình duyệt → dùng `curl`): `/login`, `/dashboard`, `/` đều **200**, log không lỗi; CSS đã biên dịch có `--font-sans: var(--font-geist-sans)`, `<html>` vẫn gắn class biến font Geist. Chưa nhìn bằng mắt.
- **Backend:** không đổi. `npm run build` exit 0.
- **Lệch khỏi plan:**
  - `init -d -b radix` thay cho `init -d`: đọc mã nguồn shadcn 4.21.0, `-d` = `--template=next --preset=base-nova` và đặt `base = options.base || "base"` → **Base UI**, không phải Radix như plan ghi. Thêm `-b radix` để giữ đúng ý plan (Radix), các mặc định khác giữ nguyên (preset `nova`: Lucide / Geist / neutral). Đã sửa ghi chú Step 2 trong plan.
  - Ghim `shadcn@4.21.0` thay cho `@latest` — cùng bản (`npm view shadcn version` = 4.21.0 lúc làm), là bản đã đọc mã nguồn.
  - CLI cài `cn` (package chính chủ shadcn, repo `shadcn-ui/cn`, "drop-in replacement for clsx + tailwind-merge") thay cho `clsx` + `tailwind-merge` như plan dự đoán. Interface `cn()` từ `@/lib/utils` không đổi.
- **Task sau cần biết:**
  - Component theo **Radix** (`asChild` trên `Button` dùng được, `Slot` từ `radix-ui`). Export: `Button, buttonVariants`; `Input`; `Textarea`; `Card, CardHeader, CardFooter, CardTitle, CardAction, CardDescription, CardContent`; `Badge, badgeVariants`; `Alert, AlertTitle, AlertDescription, AlertAction`.
  - Task 8 `npx shadcn@latest add dialog` sẽ theo `components.json` (`radix-nova`) → vẫn Radix. Kiểm lại `pnpm-lock.yaml` không đổi như Step 4.
  - Dark mode giờ chỉ bật bằng class `.dark` trên `<html>` — Task 9 không cần làm dark mode.

## 2026-09-27/28 — Module room: Task 9 (frontend: danh sách, tạo, nhập mã, link `/join/:code`, chi tiết phòng)

- **Xong:** `src/types/room.ts`; `src/services/room.service.ts` (`request<T>` + 9 hàm gọi API); `src/lib/return-url.ts` (`safeReturnUrl`); trang `app/rooms/page.tsx`, `app/rooms/[roomId]/page.tsx` (có `reloadKey` + `run(action, after)` cho Task 8), `app/join/[code]/page.tsx` — dùng `Card`/`Button`/`Input`/`Textarea`/`Badge`/`Alert` của shadcn, logic/state/gọi API giữ đúng bản nháp. Sửa `app/login/page.tsx` (đọc `returnUrl`, cất vào `sessionStorage` trước khi sang Google), `app/auth/callback/page.tsx` (đọc query trong `useEffect`, `window.location.replace(returnUrl)`), `app/dashboard/page.tsx` (link "Phòng của tôi") — 3 trang này không chuyển sang shadcn.
- **Commit:** gộp chung một commit với Task 9b (user chốt 2026-09-28): `feat: frontend module room — cài shadcn/ui, danh sách, tạo, nhập mã, link join, chi tiết phòng`.
- **Quy trình:** user yêu cầu thêm skill TDD + requesting-code-review giữa chừng. TDD mâu thuẫn với CLAUDE.md/quyết định 4 (không test page UI, không thêm dependency) → hỏi user → **user bỏ TDD**, giữ script tạm như plan. Code review: 1 subagent review riêng các file Task 9 → 1 Critical + 1 Important (đã sửa, bên dưới) + 6 Minor (không sửa, ghi lại).
- **Kiểm `safeReturnUrl` (script tạm ở scratchpad, đã xoá):**
  - Bản nháp cũ (`startsWith`): `FAIL "/\t/evil.com" -> /	/evil.com`, `FAIL "/\n/evil.com"` → `2 FAIL` (đúng dự kiến plan).
  - Bản `new URL` + so origin của plan: 9/9 `ALL PASS`.
  - **Code review tìm ra lỗ hổng mới — bản `new URL` của plan vẫn bị vượt qua:** `"/.//evil.com"`, `"/join/..//evil.com"`, `"/./\evil.com"` → cùng origin nhưng `pathname = "//evil.com"` → hàm trả `//evil.com` → `router.push('//evil.com')` ở login = sang `http://evil.com/` ngay sau khi đăng nhập bằng mật khẩu (đã kiểm bằng Node: `new URL('//evil.com', 'http://localhost:3000/login').href` = `http://evil.com/`). Luồng Google không dính vì callback gọi `safeReturnUrl` lần nữa. Thêm 3 case vào script → `3 FAIL` → **sửa:** thêm điều kiện `!url.pathname.startsWith('//')` → **12/12 `ALL PASS`**. Ghi chú "9/9 ALL PASS" ở mục Task 9 (review plan) phía trên là chưa đủ case.
- **Sửa theo code review — Google login mất `returnUrl` khi chạy dev:** App Router bật Strict Mode mặc định (không có `reactStrictMode` trong `next.config.ts`) → effect của callback chạy 2 lần liền; lần 1 đọc `/join/X` rồi `removeItem`, lần 2 đọc `null` → `location.replace('/dashboard')` đè lên. **Sửa:** bỏ dòng `sessionStorage.removeItem('returnUrl')` (để lại vô hại: nút Google ở `/login` là nơi duy nhất bắt đầu OAuth và luôn ghi đè trước khi chuyển; `loginWithGoogle` trong `auth.service.ts` không ai gọi). Chưa kiểm bằng trình duyệt — để Task 10.
- **Minor từ code review (không sửa, ngoài bản nháp):** (1) effect danh sách/chi tiết không bỏ response cũ — bấm "Trang sau" 2 lần nhanh có thể hiện dữ liệu trang 2 khi `page` = 3; (2) lỗi danh sách không tự xoá khi tải lại thành công; (3) phòng bị giải tán / bị kick trong lúc đang xem → vẫn hiện dữ liệu cũ kèm thông báo lỗi; (4) `navigator.clipboard` không có trên origin HTTP không bảo mật (vd mở bằng IP LAN) → nút sao chép không làm gì, không có phản hồi "đã chép"; (5) dev Strict Mode gọi `joinRoom` 2 lần ở `/join/[code]` → tốn 2/10 lượt rate limit, dữ liệu vẫn đúng (API idempotent); (6) form sửa phòng không có label.
- **Đã kiểm, không phải lỗ hổng:** `roomId` từ `useParams` ghép thẳng vào đường dẫn API — Next 16 giữ tham số ở dạng đã encode (`canonicalizeURLPart` = `encodeURIComponent(decodeURIComponent(part))` trong `node_modules/next/dist/client/route-params.js`), trình duyệt tự chuẩn hoá `%2E%2E` → không đổi được đường dẫn API. Đã thử thêm `encodeURIComponent` rồi bỏ lại (thừa).
- **Lint** (`npm run lint`): `✖ 5 problems (2 errors, 3 warnings)` — đúng 5 lỗi có sẵn ở `app/page.tsx`, `src/context/auth.context.tsx`, `src/services/auth.service.ts`; không có lỗi ở file Task 9.
- **Build** (`npm run build`): exit 0 — **lỗi có sẵn `/auth/callback` (`useSearchParams`) đã hết**. Route: `○ /rooms`, `ƒ /rooms/[roomId]`, `ƒ /join/[code]`.
- **Backend:** không đổi. `npm test` **58/58 pass** (5 file).
- **Lệch khỏi tài liệu:** nút HOST ẩn/hiện theo `room.myRole === 'HOST'`, chưa import `shared/permissions.ts` → **lệch §15 tạm thời** (quyết định 2, user chốt 2026-09-27): chuyển sang bảng quyền dùng chung khi đưa frontend vào Docker với build context ở gốc repo.
- **Lệch khỏi plan:** điều kiện `!url.pathname.startsWith('//')` trong `safeReturnUrl` + 3 case mới trong script; callback bỏ `removeItem`. Đã sửa plan Step 3a/3c và Step 5 cho khớp. Còn lại đúng bản nháp (chỉ đổi UI sang shadcn).
- **Chưa chạy được:** chưa mở trình duyệt thử các trang / luồng `returnUrl` với backend thật — để Task 10.
- **Task sau cần biết:**
  - Task 8: `run(action, after)`, `reload()`, `notice`/`setNotice` (hiện chưa có chỗ nào đặt giá trị khác rỗng — dành cho kết quả import) nằm trong `app/rooms/[roomId]/page.tsx`. Chưa có `dialog` — Task 8 tự `add`.
  - Task 10 chạy tay cần thử: `/join/:code` khi chưa đăng nhập → login mật khẩu và Google đều quay lại đúng phòng; `/login?returnUrl=/.//evil.com` → về `/dashboard`.
  - `useProtectedRoute` vẫn đẩy sang `/login` không kèm `returnUrl` → mở link `/rooms/<id>` khi chưa đăng nhập thì đăng nhập xong về `/dashboard` (plan chỉ yêu cầu `returnUrl` cho `/join`).

## 2026-09-28 — Module room: Task 8a (HOST thêm 1 thành viên bằng email `POST /rooms/:roomId/members`)

- **Vì sao có task này:** user chốt 2026-09-28 — plan Task 8 nhảy thẳng vào import hàng loạt (dryRun, review, CSV) trong khi chưa có API thêm 1 thành viên; import là bản hàng loạt của thao tác này. Trace: đề cương §5.4 "Chủ phòng có quyền quản lý thành viên", `role.md` "Quản lý / kick member". Không cần spec/plan riêng (thêm endpoint vào module có sẵn — CLAUDE.md), thiết kế user duyệt trong chat.
- **Xong:**
  - Backend: `RoomAction.ADD_MEMBER` trong `shared/permissions.ts`; `rooms/dto/add-member.dto.ts` (trim + chữ thường, `@IsEmail`); `RoomsService.addMember(hostId, roomId, email)` — `assertRoomPermission(ADD_MEMBER)` → tìm user theo email, không có → 404 "Email này chưa đăng ký tài khoản" → tạo `room_members` MEMBER với `invitedBy = hostId` → trùng unique `{roomId, userId}` → 409 "Người này đã ở trong phòng" (2 request thêm cùng lúc cũng chỉ 1 cái qua) → `$inc memberCount: 1` → 201 `{ userId, displayName, avatarUrl, role, joinedAt }`. Constructor `RoomsService` thêm `userModel` ở cuối; `rooms.module.ts` đăng ký model `User`. Route `POST :roomId/members`.
  - Frontend: `addMember()` trong `room.service.ts`; trang chi tiết phòng — HOST thấy ô email + nút "Thêm" trong khung "Thành viên", thêm xong xoá ô nhập và `reload()`.
  - Docs: `endpoint.md` thêm mục `POST /rooms/:roomId/members`. Plan: thêm mục Task 8a, thứ tự `… → 9 → 8a → 8 → 10`, ghi chú đầu Task 8.
- **Commit:** `feat: HOST thêm thành viên vào phòng bằng email` (user duyệt 2026-09-28).
- **Test (TDD):** 4 test `addMember` viết trước → fail đúng (`service.addMember is not a function`, 36 test cũ vẫn pass) → viết code → pass. `npm test` toàn bộ **62/62 pass** (permissions 2 + room-access 12 + rooms.service 40 + create-room.dto 6 + update-room.dto 2). `npm run build` backend exit 0. Frontend: `npm run lint` chỉ còn 5 lỗi có sẵn (không có ở file sửa); `npm run build` exit 0.
- **Quyết định nảy sinh lúc code:**
  - Tìm user bằng `userModel` inject thẳng, không dùng `UsersService.findByEmail` vì hàm đó `select('+password')`.
  - Ghi `invitedBy = hostId` — field có sẵn trong schema, DB_DESIGN ghi "dùng cho import hàng loạt"; thêm đơn lẻ cũng là "ai thêm người này", bỏ trống thì mất thông tin.
  - Không thêm rate limit và thông báo "đã thêm" (không nằm trong thiết kế đã duyệt). Biết trước: HOST có thể dùng API này để dò email nào đã có tài khoản (404 vs 409/201) — giống bước review của import sẽ có; nếu cần chặn thì thêm `checkRateLimit` như join.
- **Chưa chạy được:** chưa gọi endpoint qua app thật / chưa bấm thử trên trình duyệt — để Task 10.
- **Task sau cần biết:**
  - **Task 8 phải chốt lại thiết kế với user trước khi làm:** user muốn import gọn, dùng lại logic `addMember`. Thiết kế cũ trong plan (dryRun + `bulkWrite` upsert + rate limit) viết trước Task 8a. Phần constructor/`User` model/helper `userModel` của Task 8 đã làm ở 8a (ghi ở đầu Task 8 trong plan).
  - `addMember` nằm giữa `listMembers` và `kickMember` trong service; route `addMember` ngay sau `GET :roomId/members` trong controller.

## 2026-09-28 — Module room: hoãn Task 8 (import / export thành viên)

- **Quyết định (user chốt 2026-09-28):** import/export thành viên bằng file **để làm sau**, trước mắt dùng "thêm thành viên bằng email" (Task 8a). **Chỉ hoãn, không bỏ** — là yêu cầu `[GVHD-verbal]` (PROJECT_CONTEXT §13), §3 để trong phạm vi, `role.md` có dòng "Import members / Export" → phải làm trước khi bảo vệ.
- **Rà ảnh hưởng khi hoãn:** không ảnh hưởng DB hay code khác.
  - DB: không cần collection/field mới; import sau này dùng lại unique `{roomId, userId}`, `invitedBy` (8a đã ghi), `memberCount`; export chỉ đọc `users` + `room_members` → dữ liệu tạo ra từ giờ không phải migrate.
  - Backend: route dự kiến `POST :roomId/members/import`, `GET :roomId/members/export` không đè route hiện có; `userModel` + model `User` có sẵn từ 8a; `IMPORT_MEMBERS`/`EXPORT_MEMBERS` giữ trong bảng quyền (chưa dùng, vô hại).
  - Không module nào phụ thuộc (đã grep `docs/task`, code chat/meeting/whiteboard/AI).
- **Đã làm theo quyết định:**
  - Xoá state `notice` ở `app/rooms/[roomId]/page.tsx` (chỉ để hiện kết quả import, luôn rỗng khi chưa có import) — ghi chú "Task 8 dùng `notice`/`setNotice`" ở mục Task 9 phía trên không còn đúng; làm import thì thêm lại.
  - Plan: thứ tự thành `… → 9 → 8a → 10`, Task 8 đánh dấu **HOÃN** kèm kết quả rà ảnh hưởng; Task 10 Step 3 mục 3–4 đổi từ kiểm Import/Export sang kiểm ô "Thêm" thành viên.
- **Commit:** không commit (user chọn 2026-09-28) — `docs/progress.md` + `frontend/app/rooms/[roomId]/page.tsx` cố ý để lại trong working tree, phiên Task 10 thấy git status không sạch là do 2 file này.
- **Task sau cần biết:** task tiếp theo của module room là **Task 10** (chạy thật qua Docker + chốt tài liệu). Khi quay lại import/export: dùng lại logic `addMember`; cân nhắc làm CSV export chung với export chat/meeting/whiteboard (ADR-010).

## 2026-10-01 — Module room: Task 10 (chạy thật qua Docker) — **dừng giữa chừng ở Step 2**

- **Kiểm đầu phiên:** git status chỉ có 2 file cố ý để lại từ phiên hoãn Task 8 (`docs/progress.md`, `frontend/app/rooms/[roomId]/page.tsx`) — không đụng tới. `npm test` backend **62/62 pass** (5 file).
- **Step 1 — lần đầu boot: app KHÔNG khởi động.** `docker compose up -d --build` → `UnknownDependenciesException: Nest can't resolve dependencies of the JwtAuthGuard (?). Please make sure that the argument AuthModuleOptions at index [0] is available in the RoomsModule module.`
  - **Nguyên nhân gốc:** `@nestjs/core` 12.0.3 `injector.js` — `reflectConstructorParams` dùng `Reflect.getMetadata` (kế thừa → `JwtAuthGuard` nhận `[AuthModuleOptions]` từ `MixinAuthGuard`), còn `reflectOptionalParams` dùng `Reflect.getOwnMetadata` (không kế thừa → mất `@Optional()` của lớp cha). Đã kiểm trên `dist/`: paramtypes = `['AuthModuleOptions']`, optional của `JwtAuthGuard` = `undefined`, của lớp cha = `[0]`. `AuthController` chạy được vì `AuthModule` có `PassportModule.register(...)`; `RoomsModule` thì không.
  - **Đã sửa:** `rooms.module.ts` import `PassportModule.register({ session: false })` (cùng option với `AuthModule`; đúng thông báo của thư viện "import PassportModule in each place where AuthGuard() is being used"). Module sau dùng `JwtAuthGuard` (chat REST, meeting) cũng phải thêm dòng này.
  - Sau khi sửa, log: `Mapped {/rooms, POST}` … `Mapped {/rooms/:roomId/dissolve, POST}` (10 route), `[RedisService] Redis connected`, `Nest application successfully started`, `Backend is running on: http://127.0.0.1:3001` → **Step 1 đạt**.
- **Step 2 — smoke test API: FAIL.** Output (nguyên văn, rút gọn phần lặp):
  ```
  --- register: h.user.id= m.user.id= tokenH=False tokenM=False
  --- 1. POST /rooms (HOST)        → id 6abe6c21c2611e8f97b71ada, joinCode 6M2O6RDY, memberCount 1, myRole HOST   ✅
  --- 2. POST /rooms/join (6m2o6rdy) → memberCount 2, myRole MEMBER   ✅
  --- 3. GET /rooms (MEMBER)       → page=1 limit=20 hasMore=False items=0   ❌ (phải có phòng vừa vào)
  --- 4. GET /rooms/:id/members (HOST) → 403 {"message":"Bạn không phải thành viên room này"}   ❌
  --- 5. POST dissolve (MEMBER)    → Forbidden   (đúng mã nhưng sai lý do — xem dưới)
  --- 6. DELETE members/:userId    → 404 "Cannot DELETE /rooms/6abe…ada/members/"   ❌ (userId rỗng)
  --- 7. GET /rooms/:id (MEMBER)   → Forbidden
  --- 8. POST dissolve (HOST)      → 403 "Bạn không phải thành viên room này"   ❌
  --- 9. GET /rooms/:id (HOST)     → Forbidden   ❌ (phải NotFound)
  ```
  - **Lỗi 1 — script trong plan:** biến PowerShell **không phân biệt hoa thường** → `$H = @{…}` ghi đè `$h`, `$M` ghi đè `$m` → `$h.user.id` rỗng (dòng 6). Token vẫn đúng vì lấy trước khi bị ghi đè. **Đã sửa plan:** header đổi tên `$hAuth`/`$mAuth`.
  - **Lỗi 2 — schema (nguyên nhân dòng 3, 4, 8, 9):** mongosh cho thấy `rooms.ownerId` và `room_members.userId` lưu dạng **string** (`'6abe6c21c2611e8f97b71ad6'`), `roomId` lưu ObjectId (vì code truyền sẵn `room._id`). `RoomMemberSchema.path('userId').instance` = **`Mixed`** (cả `roomId`, `invitedBy`, `rooms.ownerId`). Nguyên nhân: `@nestjs/mongoose` 12 `DefinitionsFactory.inspectTypeDefinition` coi `Types.ObjectId` (class BSON) là class schema lồng nhau → `{}` → Mixed → không ép kiểu. `assertRoomAccess` query `roomId` string ≠ ObjectId đã lưu → 403; `listMyRooms` `$match { userId: ObjectId }` ≠ string đã lưu → 0 item. Thử `@Prop({ type: Schema.Types.ObjectId })` → `ObjectId`, lưu đúng kiểu. Chỉ có 1 bản mongoose (9.10.1) — không phải trùng package. Unit test không bắt được vì model bị mock.
  - **Phạm vi lỗi 2:** 23 field / 9 file schema (ai-request 3, refresh-token 1, message 4, meeting-participant 2, meeting 3, room-member 3, file 3, room 1, whiteboard 3). Dữ liệu dev lưu sai kiểu: `rooms` 1, `room_members` 2 (`userId`), `refresh_tokens` 3; collection khác rỗng; `users` 7.
- **Quyết định (user chốt 2026-10-01):**
  1. **Dừng Task 10.** Sửa schema tách thành **Task 10a** (`fix:`) ở phiên riêng, xong làm lại Task 10 từ Step 1. Phạm vi (cả 9 file hay chỉ module room) chốt đầu phiên 10a.
  2. Dữ liệu dev: **xoá** `rooms`, `room_members`, `refresh_tokens` — làm trong Task 10a **sau khi** sửa schema (xoá trước thì thao tác trong lúc chờ vẫn ghi sai kiểu). Chưa xoá ở phiên này.
  3. Test: **không** thêm spec schema (CLAUDE.md); smoke test Step 2 là bước tái hiện.
- **Step 3–5:** chưa làm (frontend chạy tay, chốt tài liệu, commit).
- **Kiểm cuối phiên (sau khi sửa `rooms.module.ts`):** `npm test` → `Test Files 5 passed (5)`, `Tests 62 passed (62)`; `npm run build` → exit 0.
- **Lệch khỏi plan:** sửa code backend trong Task 10 (plan chỉ ghi sửa docs) — `rooms.module.ts` thêm `PassportModule`; sửa script Step 2. Plan: thêm Task 10a, thứ tự `… → 8a → 10 (dừng) → 10a → 10`, ghi chú đầu Task 10.
- **Commit:** `bbff68b fix: RoomsModule import PassportModule để JwtAuthGuard khởi động được`.
- **Task sau cần biết:**
  - Task 10a: danh sách field + cách sửa + bước kiểm ghi ở plan. Import `Schema` của mongoose trùng tên decorator `Schema` của `@nestjs/mongoose` → đặt alias.
  - Ghi chú Task 5 ở trên ("Mongoose ép về cùng ObjectId … `q.cast()`") đúng với schema ObjectId thật, **không đúng** với code lúc đó (path là Mixed). Code chặn tự kick dùng `new Types.ObjectId(targetUserId).equals(hostId)` nên vẫn đúng; sau 10a nên chạy lại case id viết hoa trong smoke test tay.
  - Container `backend-dev` đang chạy bản đã sửa `rooms.module.ts`.

## 2026-10-01 — Module room: Task 10a (`fix` — field tham chiếu Mixed → ObjectId)

- **Kiểm đầu phiên:** git status chỉ có 3 file cố ý để lại từ phiên hoãn Task 8 + phiên Task 10 (`rooms.module.ts`, `docs/progress.md`, `app/rooms/[roomId]/page.tsx`) — không đụng tới. `npm test` **62/62 pass**.
- **Tìm cách sửa gọn (user yêu cầu nghĩ đơn giản trước):** không có cách sửa một chỗ — `@nestjs/mongoose` 12.0.0 là bản mới nhất (`npm view`), `DefinitionsFactory` không có tuỳ chọn nào; mongoose tự hiểu `Types.ObjectId` nhưng `@nestjs/mongoose` đổi nó thành `{}` trước khi tới mongoose. Cách chuẩn (docs NestJS, StackOverflow/blog): `type: mongoose.Schema.Types.ObjectId`. Chọn dạng gọn nhất: `SchemaTypes.ObjectId` — named export của mongoose (`SchemaTypes === Schema.Types`, có khai báo TS) → không cần alias.
- **Phạm vi (user chốt 2026-10-01):** cả 9 file, 23 field.
- **Đã làm:**
  - 9 file schema: import `{ Document, SchemaTypes, Types }` + 1 dòng ghi chú lý do; `type: Types.ObjectId` → `type: SchemaTypes.ObjectId`. Kiểu TS field giữ `Types.ObjectId`. Không đổi service/test/DTO (mọi chỗ so sánh field tham chiếu đã bọc `String(...)`; auth chỉ ghi `refresh_tokens`, không đọc theo `userId`).
  - `docs/database/DB_DESIGN.md`: 23 mẫu code đổi tương tự + 1 ghi chú đầu Phần C `[phát sinh kỹ thuật]` để module sau không chép lại lỗi.
- **Kiểm (output thật):**
  - Script đồ bỏ đọc `schema.paths` từ `dist/`: **trước** 23/23 field `Mixed`; **sau** 23/23 `ObjectId` (AiRequest 3, RefreshToken 1, Message 4, MeetingParticipant 2, Meeting 3, RoomMember 3, File 3, Room 1, Whiteboard 3).
  - `npm test` → `Test Files 5 passed (5)`, `Tests 62 passed (62)`; `npm run build` → exit 0.
  - `docker compose up -d --build` → 10 route `/rooms` mapped, `Redis connected`, `Nest application successfully started`.
  - Smoke test Task 10 Step 2 — **9/9 đúng**: 1. tạo phòng `myRole HOST` · 2. join mã viết thường → `memberCount 2`, `MEMBER` · 3. `GET /rooms` (MEMBER) `items=1` (trước: 0) · 4. members: HOST đứng đầu (trước: 403) · 5. MEMBER giải tán → 403 "Bạn không có quyền thực hiện thao tác này" (trước: 403 sai lý do "không phải thành viên") · 6. kick → 204 · 7. MEMBER bị kick xem phòng → 403 · 8. HOST giải tán → OK (trước: 403) · 9. xem phòng đã giải tán → 404 (trước: 403).
  - mongosh (chỉ đọc) trên phòng vừa tạo: `ownerId`, `room_members.roomId`, `room_members.userId` đều `ObjectId`.
  - Case id viết hoa (ghi chú Task 5): HOST tự kick bằng id viết hoa → 400 "Không thể tự mời mình ra khỏi phòng", HOST còn nguyên; HOST kick MEMBER bằng id viết hoa → 204, MEMBER bị xoá (Mongoose giờ ép kiểu đúng) → ghi chú Task 5 nay đúng với code.
- **Lệch khỏi plan:**
  - `SchemaTypes.ObjectId` thay cho alias `Schema as MongooseSchema` (cùng hành vi).
  - Thêm sửa `DB_DESIGN.md` (plan không ghi).
  - **Chưa xoá dữ liệu dev** `rooms`/`room_members`/`refresh_tokens`: auto-mode chặn lệnh `deleteMany` → để user tự chạy. Còn 1 room, 2 room_members, 3 refresh_tokens kiểu string (cũ) + dữ liệu smoke test mới (đúng kiểu, phòng đã giải tán). Vì vậy kiểm mongosh làm trên bản ghi phòng mới, không đếm cả collection.
- **Commit:** `ff59027 fix: field tham chiếu trong schema lưu đúng ObjectId`.
- **Task sau cần biết:**
  - Làm lại **Task 10 từ Step 1**. Đầu phiên kiểm dữ liệu cũ đã xoá chưa (lệnh ở dưới).
  - Schema mới (chat, meeting, whiteboard, AI đã có sẵn schema đã sửa) — field tham chiếu viết `type: SchemaTypes.ObjectId`, không `Types.ObjectId`. Unit test mock model không bắt được lỗi này; chỉ app thật / đọc `schema.path(x).instance` mới thấy.
  - Lệnh xoá dữ liệu dev cho user (PowerShell, gốc repo): `docker exec mongo-dev mongosh online-group-learning --quiet --eval "printjson({ rooms: db.rooms.deleteMany({}).deletedCount, room_members: db.room_members.deleteMany({}).deletedCount, refresh_tokens: db.refresh_tokens.deleteMany({}).deletedCount })"`

## 2026-10-01 — Module room: Task 10 (làm lại sau Task 10a) — xong

- **Kiểm Task 10a đầu phiên:** không còn `type: Types.ObjectId` trong `backend/src`; script đồ bỏ đọc `schema.paths` trên `dist/` vừa build → field có `ref`: `{ ObjectId: 23 }`. `npm test` **62/62**, `npm run build` exit 0. Dữ liệu dev cũ **chưa xoá** (còn `rooms.ownerId` string 1, `room_members.userId` string 2, `refresh_tokens.userId` string 3) → xoá theo quyết định user 2026-10-01: `{ rooms: 3, room_members: 4, refresh_tokens: 7 }`; `users` giữ nguyên.
- **Step 1:** `docker compose up -d --build` → 10 route `/rooms` mapped, `[RedisService] Redis connected`, `Nest application successfully started`, `Backend is running on: http://127.0.0.1:3001`.
- **Step 2 — smoke test: 9/9 đúng** (script plan đã sửa `$hAuth`/`$mAuth`). Output:
  ```
  --- 0. register: h.user.id=6abe7cfeb3c55a2bb208d34a m.user.id=6abe7cfeb3c55a2bb208d34c
  --- 1. POST /rooms (HOST)          → id 6abe7cfeb3c55a2bb208d34e, joinCode CUMRVWNG, ownerId …d34a, status ACTIVE, memberCount 1, myRole HOST
  --- 2. POST /rooms/join (cumrvwng)  → memberCount 2, myRole MEMBER
  --- 3. GET /rooms (MEMBER)          → page=1 limit=20 hasMore=False items=1 (Nhom test, MEMBER, 2)
  --- 4. GET /rooms/:id/members (HOST) → …d34a Host HOST 15:32:14.716Z / …d34c Member MEMBER 15:32:14.802Z
  --- 5. POST dissolve (MEMBER)      → 403 {"message":"Bạn không có quyền thực hiện thao tác này"}
  --- 6. DELETE members/…d34c (HOST) → ok (204)
  --- 7. GET /rooms/:id (MEMBER)      → 403 {"message":"Bạn không phải thành viên room này"}
  --- 8. POST dissolve (HOST)        → ok (204)
  --- 9. GET /rooms/:id (HOST)        → 404 {"message":"Room không tồn tại"}
  ```
  mongosh (chỉ đọc) phòng vừa tạo: `ownerId`, `room_members.roomId/userId` đều `ObjectId`; `status DISSOLVED`, có `dissolvedAt`. Cả DB: 0 bản ghi string ở `room_members.userId`, `rooms.ownerId`, `refresh_tokens.userId`.
- **Kiểm thêm API của Step 3 mục 4 (thêm thành viên):** thêm `"  M…@TEST.com "` → MEMBER; thêm lại → `409 "Người này đã ở trong phòng"`; email chưa đăng ký → `404 "Email này chưa đăng ký tài khoản"`; MEMBER thêm người → `403`; `memberCount` 2.
- **Dev server frontend cũ hỏng (không phải lỗi code):** tiến trình `next dev` user mở lúc 21:02 (pid 9420) trả **404 cho mọi route lồng 2 cấp** — `/auth/callback`, `/join/[code]`, `/rooms/[roomId]`; manifest dev chỉ có `/dashboard`, `/login`, `/rooms`. File type nó sinh (`.next/dev/types/routes.d.ts`, `validator.ts`) thiếu route + có rác ở cuối (ghi nội dung ngắn hơn đè lên mà không cắt file) → `npm run build` frontend fail TS1109/TS1128 trong `.next/dev/types` (vì `tsconfig` include thư mục này). Không có symlink, ổ J: NTFS. **Tắt + chạy lại `npm run dev` (không xoá cache, user cho phép) → cả 5 route 200**, file type sinh lại đủ 8 route, build frontend exit 0. Chưa rõ vì sao tiến trình cũ bỏ sót route — gặp lại thì tắt `next dev` chạy lại.
- **Sửa lỗi đăng ký thiếu `displayName` (user báo khi test tay; ngoài phạm vi room, cần để test Step 3):** `RegisterDto` bắt buộc `displayName` 1–20 ký tự từ `a2e5cd4` (2026-09-16), form `/register` (`a0ce5e8`, 2026-09-19) chưa từng có ô này, chỉ gửi `{ email, username, password }` → mọi lần đăng ký qua UI bị 400 `["Display name tối đa 20 ký tự","Display name không được để trống","displayName must be a string"]`. Smoke test không bắt được vì gửi thẳng `displayName`.
  - **User duyệt hướng sửa frontend** (giữ nguyên API): `app/register/page.tsx` thêm ô "Tên hiển thị" (`required`, `maxLength={20}`); `src/context/auth.context.tsx` `register(email, username, displayName, password)` gửi thêm `displayName`. `register()` trong `src/services/auth.service.ts` không ai import → để nguyên.
  - Kiểm: đăng ký qua API với body UTF-8 `"Nguyễn Văn Ánh"` → có `accessToken`, Mongo lưu đúng tên có dấu (lần thử đầu ra `Nguy?n Van A` là do Git Bash đổi mã tham số curl, không phải backend). `npm run lint` frontend: đúng 5 lỗi có sẵn (`auth.context.tsx` 35:7, 36:7; 3 warning), không lỗi mới. `npm run build` frontend exit 0.
  - **User chốt giữ cả `username` và `displayName`** (không gộp): `username` để đăng nhập (`identifier`), unique, chỉ `a-zA-Z0-9_`; `displayName` để hiển thị, có dấu, được trùng.
- **Step 3 — chạy tay trên trình duyệt:** user test, báo **"các api ok"** (2026-10-01). Không kiểm được **đăng nhập Google** (và `returnUrl` qua Google): `backend/.env` không có `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` → `GoogleStrategy` không đăng ký.
- **Kiểm cuối:** backend `npm test` → `Test Files 5 passed (5)`, `Tests 62 passed (62)`; backend `npm run build` exit 0; frontend `npm run build` exit 0 (9 route: `○ /`, `/_not-found`, `/auth/callback`, `/dashboard`, `/login`, `/register`, `/rooms`; `ƒ /join/[code]`, `/rooms/[roomId]`).
- **`docs/api/endpoint.md`:** không đổi — mã trả về chạy thật khớp tài liệu.

### Tổng kết module room (Task 1–10)

| Task | Commit |
|---|---|
| 1 bảng quyền + `assertRoomPermission`, bỏ `isBanned` | `60b6944` |
| 2 tạo phòng | `e633438` |
| 3 tham gia bằng mã + rate limit Redis | `803fe2f` |
| 4 xem / sửa phòng, danh sách thành viên | `08bd764` |
| 5 kick | `6bfbdf9` |
| 6 rời phòng | `b711a89` |
| 7 giải tán | `e65d9bc` |
| 9a thống nhất npm (ADR-021) | `8c1db97` (docs), `c25581a` |
| 9b + 9 shadcn + frontend room | `774291a` |
| 8a HOST thêm thành viên bằng email | `316c249` |
| 10 sửa boot (`PassportModule`) | `bbff68b` |
| 10a field tham chiếu Mixed → ObjectId | `ff59027` |
| 10 sửa form đăng ký + progress | chưa commit (chờ user) |
| 8 import / export thành viên | **HOÃN** — phải làm trước bảo vệ (`[GVHD-verbal]` §13) |

- **Lệch khỏi tài liệu:** frontend ẩn/hiện nút HOST theo `myRole`, không import bảng quyền `shared/` → **lệch §15 tạm thời**; chuyển sang bảng dùng chung khi đưa frontend vào Docker (build context gốc repo).
- **Sửa ngoài phạm vi room nhưng cần cho luồng join / test:** callback Google đổi sang `window.location.replace` (trước đó AuthProvider không đọc được token sau khi chuyển trang); login đọc `returnUrl`; form đăng ký gửi `displayName` (ở trên).
- **Để lại task sau:**
  - Thu hồi socket khi kick / rời phòng — chat gateway (`TODO(chat gateway)` trong `rooms.service.ts`).
  - Kết thúc meeting ACTIVE khi giải tán — module meeting (`TODO(module meeting)`).
  - Import / export thành viên (Task 8, hoãn); mời qua email (spec §6).
  - Kiểm đăng nhập Google + `returnUrl` khi có credentials.
  - Module nào dùng `JwtAuthGuard` phải import `PassportModule.register({ session: false })`; schema mới viết `type: SchemaTypes.ObjectId`.
  - `/auth/register` chưa có trong `docs/api/endpoint.md`; `register()` trong `frontend/src/services/auth.service.ts` là code chết (thiếu `displayName`).

## 2026-10-05 — Module meeting: Task 0 (thiết kế + spec)

- **Xong:** spec `docs/task/meeting/meeting_module_spec.md` — 10 câu hỏi đã chốt, hạ tầng LiveKit dev, cấu trúc port/adapter (`MediaPort`), 4 REST + webhook, xử lý webhook idempotent theo `sid`, `endMeeting`/`finalize`, 5 đường tự hồi phục, tích hợp kick/rời/giải tán, frontend (trang room + trang meeting), test, 11 kịch bản kiểm với LiveKit thật, giới hạn, danh sách tài liệu cần sửa.
- **Commit:** `docs: spec module meeting + LiveKit, đưa docs/task vào git` (kèm bỏ dòng `docs/task` khỏi `.gitignore`, commit toàn bộ `docs/task/` — user chốt 2026-10-05).
- **Quyết định (user chốt 2026-10-04 / 05):**
  - Bỏ `ACTING_HOST` khỏi `architecture.md` (trái ADR-020).
  - Kick / rời phòng → `removeParticipant` + webhook `participant_joined` kiểm membership (LiveKit tự host không thu hồi token).
  - TURN để bước deploy; audio-only để bước benchmark.
  - 4 dependency: `livekit-server-sdk`; `livekit-client`, `@livekit/components-react`, `@livekit/components-styles`.
  - Tự kết thúc meeting bằng `emptyTimeout`/`departureTimeout` của LiveKit + `room_finished` (ADR-022 sẽ viết, `[phát sinh kỹ thuật]`, lệch PROJECT_CONTEXT §7.5).
  - ADR ghi vào `docs/decisions.md`; sửa dòng 3 bảng nguồn trong `CLAUDE.md` (đang trỏ `docs/adr/` không tồn tại).
  - Grant: một hằng số `MEMBER_GRANT` (không bảng theo role); peak ghi Mongo `$max`, bỏ key `presence:peak`.
- **Đã đối chiếu mã nguồn LiveKit (không đoán):** `livekit/livekit` `pkg/telemetry/events.go` (joined gửi khi `ParticipantActive`; left **hoặc** connection_aborted theo `IsConnected()`); `livekit/protocol` (`RoomEndReason`, `room_end_reason` = 13; webhook xếp hàng theo resource, `MaxAge` 30 s); `components-js` `useLiveKitRoom.ts` (listener gỡ trước `disconnect` khi unmount; effect kết nối gọi lại `room.connect` mỗi khi deps đổi); `client-sdk-js` `Room.connect` (chỉ chặn `Connected` + `connectFuture`, không chặn `Reconnecting`), `defaults.ts` (camera mặc định h720, simulcast bật).
- **Lệch khỏi tài liệu (sửa trong plan, spec §15):** PROJECT_CONTEXT §7.5, §15; `architecture.md` §4–§6; `webrtc.md` §2–§5; DB_DESIGN dòng 46, C.6, dòng 254/506, Phần E; `CLAUDE.md` dòng 3.
- **Phát hiện phụ:** `CLAUDE.md` nhắc `/check` nhưng repo không có `.claude/commands/` → kiểm bằng `npm test` / `build` / `lint` như các task trước.
- **Spec sửa theo review (commit `8ce2d14`, user duyệt):** `roomExists` lỗi → 502, không chốt meeting; Zod kiểm env trong constructor adapter (`npm test` không cần biến LiveKit); `webhook.urls` = `host.docker.internal:3001` cho cả backend container lẫn native.
- **Plan:** `docs/task/meeting/meeting_module_plan.md` — Task 1–10 (1 hạ tầng + spike LiveKit thật, 2 tài liệu, 3 adapter, 4–7 backend, 8–9 frontend, 10 chạy thật 11 kịch bản), mỗi session một task, thứ tự 1→10. Số test mong đợi: 62 → 75 → 90 → 101 → 113 → 128. API `livekit-server-sdk` / `@livekit/components-react` trong plan đã đối chiếu docs (context7); chỗ chưa chắc (mã lỗi "không tìm thấy", tuỳ chọn timeout, `roomEndReason`) để Task 1 đo rồi sửa plan. Chưa bắt đầu code.

## 2026-10-06 — Module meeting: Task 1 (hạ tầng LiveKit + spike)

- **Xong:** service `livekit` trong `docker-compose.yml`; `infrastructure/livekit/livekit.yaml`; `LIVEKIT_URL` của backend → `http://livekit:7880`; 6 biến LiveKit trong `backend/.env.example`; `backend/.env` thêm `LIVEKIT_PUBLIC_URL`, đổi `LIVEKIT_URL` sang `http://`; cài `livekit-server-sdk` `^2.19.1`. Chạy thật LiveKit + 2 trình duyệt + webhook (spike đã xoá, không commit).
- **Test:** `npm test` 62 passed (không đổi, task này không thêm test); `npm run build` backend OK. Backend container chạy lại, log `Nest application successfully started`.
- **Commit:** `6353ee4` `chore: LiveKit dev trong Docker Compose, cài livekit-server-sdk`.
- **Phiên bản ghim:** `livekit/livekit-server:v1.13.7` (tag mới nhất lúc đo; image có shell, binary `/livekit-server`).
- **Khai báo key một chỗ: cách A** — `entrypoint` của service ghép `LIVEKIT_KEYS="$LIVEKIT_API_KEY: $LIVEKIT_API_SECRET"` từ `env_file: backend/.env`. Tên key trong `livekit.yaml` (`webhook.api_key: devkey`) phải trùng `LIVEKIT_API_KEY`.
- **Đo được (spec §3.3):**
  - Hai trình duyệt (Chrome, camera giả) vào cùng room: cả hai `TrackSubscribed audio + video` từ người kia; webhook có `participant_joined` kèm `sid` (`PA_…`) cho từng người. ICE chạy ngay với `node_ip: 127.0.0.1`, không phải sửa gì.
  - Lỗi "không tìm thấy" của SDK: `ServerError` với `code: 'not_found'`, `status: 404` (`deleteRoom` room lạ, `removeParticipant` room lạ / người lạ). `listRooms(['room lạ'])` **không lỗi**, trả `[]`. LiveKit không chạy: `TypeError: fetch failed` (không có `code`/`status`) → `roomExists` ném lỗi, đúng spec §4.2. **`isNotFound` ở Task 3 (`code === 'not_found'` / `status === 404`) đúng, không phải sửa plan.**
  - Timeout request: có — `new RoomServiceClient(host, key, secret, { requestTimeout })`, **đơn vị giây** → Task 3 đặt `requestTimeout: 5`.
  - `roomEndReason` có trong webhook và SDK đọc ra: room trống → `room_finished` đúng 60 s sau `participant_left` cuối, `roomEndReason=2` (`ROOM_END_IDLE_TIMEOUT`); `deleteRoom` khi có người → `participant_left` rồi `room_finished` `roomEndReason=1` (`API_DELETE`), lý do đóng participant `SERVICE_REQUEST_DELETE_ROOM`. `room_started` có `roomEndReason=0`.
  - Chữ ký sai (`Authorization: abc`) → `WebhookReceiver.receive` ném `Invalid Compact JWS` → 401.
  - **Khoảng gửi lại webhook** (backend luôn trả 500): **5 lần thử trong ~15 s** (t = 0, +1, +3, +7, +15 s), rồi `giving up after 5 attempt(s)`. LiveKit dùng `webhook/resource_url_notifier.go` (ResourceURLNotifier) — khớp ước tính trong spec §3.3.6. Cửa sổ tự hồi phục thật sự chỉ ~15 s: webhook lỡ khi backend sập lâu hơn thế **không được gửi lại** → phải dựa vào đường tự hồi phục (spec §9).
- **Lệch khỏi plan:**
  - Trang `lk-test.html` thêm tự kết nối khi URL có `#<token>`, và tôi mở Chrome bằng `--use-fake-ui-for-media-stream` để chạy không cần thao tác tay (đồ bỏ).
  - Step 12 `requestTimeout` tìm thấy trong `ClientOptions.d.ts` (không cần sửa plan).
  - `backend/.env` thực tế chưa có `LIVEKIT_PUBLIC_URL` và `LIVEKIT_URL` là `ws://` → đã sửa theo Step 5. Secret dài 32 ký tự (đạt ≥ 32).
- **Task sau cần biết:**
  - Webhook tới `host.docker.internal:3001` đã kiểm với tiến trình **chạy trên host** (spike). Đường tới backend **container** (cổng publish 3001) chưa kiểm bằng webhook thật vì endpoint chưa có (hiện 404) → Task 6 Step 7 kiểm cả hai chế độ.
  - Khởi động lại container LiveKit làm mất room trong RAM (spec §3.4).
  - Frontend `lk-test.html` ở Task 6/10: tạo lại từ Phụ lục A (đã xoá).
  - `npm install` báo 1 vulnerability mức high (chưa xem, chưa chạy `npm audit fix`).

## 2026-10-06 — Module meeting: Task 2 (sửa tài liệu thiết kế theo spec §15)

- **Xong (chỉ tài liệu, không code):**
  - `CLAUDE.md` dòng 3 bảng nguồn: `docs/adr/*.md` → `docs/decisions.md` (spec câu 6).
  - `docs/decisions.md`: thêm **ADR-022** — tự kết thúc meeting bằng `emptyTimeout`/`departureTimeout` của LiveKit + webhook `room_finished`, `[phát sinh kỹ thuật]`, loại phương án cron + lock (§7.5).
  - `architecture.md`: §4 tên file module `meetings`; §5 `participant.left` hết "check rỗng → auto-end", thêm dòng `room.finished`, ghi chú `room.dissolved` / kick / rời hiện gọi thẳng `MeetingsService` `[phát sinh kỹ thuật]`; §6 lifecycle trỏ ADR-022, **xoá dòng `ACTING_HOST`**.
  - `PROJECT_CONTEXT.md`: §7.5 auto-end không dùng job (ADR-022), giữ quy tắc lock cho job khác; §15 thêm dòng `MEMBER_GRANT`.
  - `webrtc.md`: §2 token flow (`name`, `MEMBER_GRANT`, `LIVEKIT_TOKEN_TTL_HOURS`, response `{ token, livekitUrl, myRole, meeting }`); §3 webhook flow (raw body, 401, idempotent theo `sid`, peak `$max` Mongo, realtime để bước gateway, thêm `participant_connection_aborted`); §4 ghi chú dev Docker Desktop Windows.
- **Kiểm Step 6:** `Select-String ... -Pattern 'ACTING_HOST|toLiveKitGrant|docs/adr|check rỗng'` → không in gì.
- **Test:** `npm test` 62 passed (không đổi); `npm run build` backend OK. Line ending CRLF của các file giữ nguyên, `git diff --check` sạch.
- **Commit:** `b47c6e3` (user commit chung với Task 3).
- **Lệch khỏi plan:**
  - PROJECT_CONTEXT §7.5: ngoài câu plan thay, đổi luôn ví dụ `SET lock:auto-end-meetings ...` → `SET lock:<tên-job> ...` — để nguyên thì mâu thuẫn với câu "auto-end không dùng job" ngay phía trên.
  - ADR-022 không thêm câu "endedAt dư departureTimeout" vì Task 1 đã xác nhận `roomEndReason` có trong webhook.
  - Sửa dòng **Commit** của mục Task 1 thành `6353ee4` (lúc ghi còn "chưa").
- **Task sau cần biết:**
  - Còn ghi chú cũ chưa sửa, đúng lịch plan: `DB_DESIGN.md` dòng 254, 506 (index "job auto-end"), dòng 533 (`presence:peak`) → Task 6; `webrtc.md` §5 (đánh dấu đã làm / chưa làm) → Task 10; `webrtc.md` dòng 3 vẫn ghi "[PLANNED] — chưa có code".
  - `architecture.md` §4 vẫn liệt kê `DistributedLockService` trong `common/redis/` — không đụng (lock vẫn giữ cho job khác, spec không yêu cầu sửa).

## 2026-10-06 — Module meeting: Task 3 (`MediaPort` + adapter LiveKit)

- **Làm cùng session với Task 2** (user yêu cầu, Task 2 chỉ là tài liệu). Lúc bắt đầu Task 3 git status chưa sạch: còn thay đổi tài liệu của Task 2 chưa commit; Task 3 chỉ tạo file mới trong `backend/src/modules/meetings/` nên không đụng nhau.
- **Xong:**
  - `backend/src/modules/meetings/ports/media.port.ts`: `MEDIA_PORT`, `interface MediaPort` (6 hàm), `type MediaEvent` (4 dạng).
  - `backend/src/modules/meetings/adapters/livekit-media.adapter.ts`: `LivekitMediaAdapter` (Zod kiểm env trong constructor), hàm thuần `livekitEnvSchema`, `computeEndedAt`, `isNotFound`, `toMediaEvent`; hằng `MEMBER_GRANT`.
  - `livekit-media.adapter.spec.ts`: 13 test (env 4, `computeEndedAt` 3, `isNotFound` 2, `toMediaEvent` 4). Viết test trước, chạy thấy fail (chưa có file adapter), rồi mới viết code.
  - Chưa đăng ký vào `MeetingsModule` (Task 4) → app khởi động như cũ.
- **Test:** adapter spec 13 passed; `npm test` **75 passed** (62 → 75); `npm run build` exit 0. Thêm (ngoài plan): `npx tsc --noEmit -p tsconfig.json` không lỗi nào trong `modules/meetings` (chỉ còn lỗi có sẵn `test/app.e2e-spec.ts` thiếu `supertest/types`); `npx oxlint src/modules/meetings` exit 0.
- **Commit:** `b47c6e3` `feat: MediaPort và adapter LiveKit (token, room, webhook) gồm ports/ và adapters/` (user commit, gồm cả tài liệu Task 2).
- **Đối chiếu `.d.ts` của SDK đã cài (`livekit-server-sdk` 2.19.1, zod 3.25.76):** `CreateOptions` có `departureTimeout` (không phải nâng SDK); `ClientOptions.requestTimeout` đơn vị giây; `WebhookEvent.createdAt: bigint`, `roomEndReason: RoomEndReason` (`API_DELETE = 1`, `IDLE_TIMEOUT = 2`); `WebhookEvent` gán được vào `LkWebhookEvent` không cần ép kiểu.
- **Lệch khỏi plan:** `RoomServiceClient` truyền tham số thứ 4 `{ requestTimeout: 5 }` qua hằng `REQUEST_TIMEOUT_SEC` — plan ghi "nếu Task 1 thấy có tuỳ chọn timeout thì thêm", Task 1 đã thấy. Comment `isNotFound` ghi hình dạng lỗi đo ở Task 1. Không đổi interface.
- **Task sau cần biết:**
  - Task 4 đăng ký `{ provide: MEDIA_PORT, useClass: LivekitMediaAdapter }`; service inject bằng `@Inject(MEDIA_PORT)` + `import type { MediaPort }` (Global Constraints, `isolatedModules`).
  - Khi đăng ký adapter, container backend **phải có đủ 6 biến LiveKit** (`backend/.env` đã có từ Task 1) — thiếu thì app không khởi động (đúng fail-fast).
  - `toMediaEvent` không kiểm `roomName` / `identity` có phải ObjectId — việc đó ở service (Task 6, spec §6.2).

## 2026-10-06 — Module meeting: Task 4 (`MeetingsService` — bắt đầu, lịch sử, `endMeeting` / `finalize`)

- **Làm cùng session với Task 2, 3** (user yêu cầu). Task 2 + 3 user đã commit chung `b47c6e3`.
- **Xong:**
  - `meetings.service.ts`: `startMeeting` (HOST; LiveKit trước Mongo sau; tự hồi phục khi meeting ACTIVE mà room LiveKit đã đóng; `roomExists` lỗi → 502 không chốt gì; trùng index → `closeRoom` + 409; `$inc meetingCount`), `listMeetings` (lấy dư 1 để tính `hasMore`), `endMeeting` (update có điều kiện `status: ACTIVE`, `endedAt ≥ startedAt`) + `finalize` (đóng session mở, tính lại `totalDurationSeconds`, `totalParticipants`, `durationSeconds`, `DEL presence`), `toMeetingResponse`, `systemEndReason`, `viaMedia`.
  - `meetings.controller.ts`: `POST` / `GET /rooms/:roomId/meetings`. DTO `start-meeting.dto.ts`, `list-meetings-query.dto.ts`.
  - `meetings.module.ts`: thêm model `Room`, `RoomMembersModule`, `PassportModule`, controller, service, `{ provide: MEDIA_PORT, useClass: LivekitMediaAdapter }`; export `MeetingsService`.
  - `docs/api/endpoint.md`: nhóm **Meetings** (2 endpoint của task này) giữa Rooms và Chat.
- **Test:** viết `meetings.service.spec.ts` trước, chạy thấy fail (chưa có service), rồi mới viết code → 15 passed. `npm test` **90 passed** (75 → 90); `npm run build` exit 0; `tsc --noEmit` không lỗi mới (chỉ lỗi có sẵn `test/app.e2e-spec.ts`); `oxlint src/modules/meetings` 0 lỗi, 1 warning `failingQuery` chưa dùng — giữ nguyên vì là code test của plan, Task 6/7 dùng.
- **Chạy thật:** `docker compose up -d --build backend` → log `Mapped {/rooms/:roomId/meetings, POST}`, `Mapped {/rooms/:roomId/meetings, GET}`, `Nest application successfully started` (adapter đọc đủ 6 biến LiveKit). Phụ lục B — B1 dòng 1–4:
  ```
  # 1. MEMBER bắt đầu buổi học → 403
  403
  # 2. HOST bắt đầu → có id, status ACTIVE
  6ac504bdb7810c05010c6e85 Buoi 1 ACTIVE
  # 3. HOST bắt đầu lần 2 → 409
  409
  # 4. Lịch sử (MEMBER) → 1 dòng ACTIVE
  6ac504bdb7810c05010c6e85 Buoi 1 ACTIVE
  ```
  Kiểm thêm: response có đủ 12 field, không có `_id`; `listRooms` từ trong container backend → room LiveKit `6ac504bdb7810c05010c6e85` có thật, `emptyTimeout: 180`, `departureTimeout: 180`.
- **Commit:** `1613082` (user commit chung với Task 5).
- **Lệch khỏi plan:** không lệch code. Chỉ chạy `docker compose up -d --build backend` (thay vì cả stack) để không đụng container LiveKit — kết quả như nhau vì compose chỉ tạo lại service đổi.
- **Task sau cần biết:**
  - Meeting smoke `6ac504bdb7810c05010c6e85` (room `6ac504bdb7810c05010c6e82`) còn ACTIVE trong Mongo dev: room LiveKit trống tự đóng sau 180 s, nhưng `POST /webhooks/livekit` chưa có (Task 6) → `room_finished` nhận 404 → LiveKit bỏ. Dữ liệu rác vô hại; HOST bắt đầu buổi mới ở room đó sẽ đi đường tự hồi phục.
  - Task 5 thêm vào `MeetingsController` (`join`, `end`) — `@Controller()` không prefix, route viết đủ `meetings/:meetingId/...`.

## 2026-10-06 — Module meeting: Task 5 (vào meeting bằng token + HOST kết thúc)

- **Làm cùng session với Task 2–4** (user yêu cầu). Task 4 **chưa commit** lúc bắt đầu → diff Task 4 + 5 chung một working tree (cùng sửa `meetings.service.ts`, spec, controller, `endpoint.md`).
- **Xong:**
  - `meetings.service.ts`: `joinMeeting` (tìm meeting → `assertRoomAccess` → ENDED 409 → `roomExists` false thì tự hồi phục + 409, lỗi thì 502 → `createJoinToken` → `{ token, livekitUrl, myRole, meeting }`), `endByHost` (`assertRoomPermission MANAGE_MEETING` → `endMeeting HOST_ENDED` → `closeRoom`, lỗi 502; idempotent), private `findMeeting` (400 / 404).
  - `meetings.controller.ts`: `POST /meetings/:meetingId/join` (200), `POST /meetings/:meetingId/end` (204).
  - `docs/api/endpoint.md`: thêm 2 endpoint vào nhóm Meetings.
- **Test:** thêm 11 test vào `meetings.service.spec.ts` trước, chạy thấy 11 fail / 15 pass, rồi mới viết code → 26 passed. `npm test` **101 passed** (90 → 101); `npm run build` exit 0; `tsc --noEmit` không lỗi mới; `oxlint` 0 lỗi (vẫn 1 warning `failingQuery`, Task 6/7 dùng).
- **Đối chiếu trước khi code:** `JwtStrategy.validate` trả document User; `User.displayName` bắt buộc, ≤ 60 ký tự (khớp `MeetingParticipant.displayName`) → `req.user.displayName` luôn có.
- **Chạy thật:** `docker compose up -d --build backend` → log có thêm `Mapped {/meetings/:meetingId/join, POST}`, `Mapped {/meetings/:meetingId/end, POST}`, `Nest application successfully started`. Phụ lục B — B1 toàn bộ:
  ```
  # 1. MEMBER bắt đầu → 403            403
  # 2. HOST bắt đầu → ACTIVE           6ac507f61d778de28bf0f43b Buoi 1 ACTIVE
  # 3. HOST bắt đầu lần 2 → 409         409
  # 4. Lịch sử → 1 dòng ACTIVE          6ac507f61d778de28bf0f43b Buoi 1 ACTIVE
  # 5. MEMBER vào                       ws://localhost:7880 / MEMBER / token 359 ký tự
  # 6. MEMBER kết thúc → 403            403
  # 7. HOST kết thúc → OK; bấm lại → OK OK / OK
  # 8. MEMBER vào lại → 409             409
  # 9. Lịch sử → ENDED, HOST_ENDED      Buoi 1 ENDED HOST_ENDED 11
  ```
  Dòng 5 = container backend gọi được LiveKit qua `http://livekit:7880` (`roomExists`).
- **Kiểm thêm (ngoài plan) — `finalize` lần đầu chạy trên Mongo thật:** script đồ bỏ chèn tay vào Mongo 1 `meeting_participants` (session 1 đã đóng 1 s, session 2 còn mở) + `SADD presence:{id}` — giả dữ liệu webhook Task 6 sẽ ghi — rồi HOST kết thúc. Kết quả đọc thẳng Mongo / Redis:
  - Meeting: `ENDED`, `HOST_ENDED`, `endedBy` lưu đúng ObjectId, `durationSeconds 11` = `endedAt − startedAt`, `totalParticipants 1`.
  - `updateMany` + `arrayFilters`: session 1 giữ `leftAt` cũ, session 2 `leftAt` = `endedAt`; `totalDurationSeconds 9` = 1 + 8 (đúng giá trị tính tay).
  - Bấm kết thúc lần 2: `endedAt` không đổi (`14:38:57.920Z` cả hai lần).
  - Key `presence:{id}` đã xoá (`EXISTS` 1 → 0).
  - LiveKit: `listRooms` sau `/end` → `[]`; lần bấm 2 gọi `DeleteRoom` room đã mất → `isNotFound` nuốt lỗi → vẫn 204 (kiểm được với LiveKit thật).
- **Commit:** `1613082` `feat: bắt đầu / vào / kết thúc buổi học bằng LiveKit, lịch sử buổi học` (user commit, gồm cả Task 4).
- **Lệch khỏi plan:** không lệch code. `docker compose up -d --build backend` thay vì cả stack (như Task 4).
- **Task sau cần biết:**
  - Dữ liệu thử trong Mongo dev: meeting `6ac507f61d778de28bf0f43b` có 1 `meeting_participants` chèn tay (session có field `sid` — schema chưa có tới Task 6). Vô hại.
  - Log LiveKit có `sent webhook room_finished` tới `host.docker.internal` lúc HOST kết thúc — backend chưa có route (Task 6), chưa xem backend trả mã gì.

## 2026-10-06 — Module meeting: Task 6 (webhook LiveKit — `meeting_participants`, presence, tự kết thúc)

- **Làm cùng session với Task 2–5** (user yêu cầu). Task 4 + 5 user đã commit `1613082`; bắt đầu Task 6 git status sạch, `npm test` 101 passed.
- **Xong:**
  - `meetings.service.ts`: `handleMediaEvent` (bỏ qua `ignored` / room không phải ObjectId 24 hex / không có meeting / identity không phải userId; `room_finished` → `endMeeting` lý do hệ thống), `onParticipantJoined` (meeting ENDED hoặc không còn thành viên → `removeParticipant`; lỗi không phải `HttpException` → ném 500; upsert participant, `$push` session theo `sid`, `SADD` + `EXPIRE 86400`, `$max peakParticipants`), `onParticipantLeft` (đóng session theo `sid` bằng `arrayFilters`; hết session mở → `SREM`).
  - `media-webhook.controller.ts` (`POST /webhooks/livekit`, không JWT, 200 / 401 / 500); đăng ký trong `meetings.module.ts`.
  - `meeting-participant.schema.ts`: `ParticipantSession.sid` (bắt buộc). `redis.service.ts`: `scard`. `main.ts`: `rawBody` + parser `application/webhook+json`.
  - `docs/database/DB_DESIGN.md`: dòng 46 (peak `$max`), C.5 comment thống kê, index `{status, startedAt}` (dòng 254 + bảng tổng hợp), C.6 `sid` + đoạn Idempotent, Phần E bỏ `presence:peak`. `docs/api/endpoint.md`: `POST /webhooks/livekit`.
- **Test:** thêm 12 test vào `meetings.service.spec.ts` trước → 12 fail / 26 pass → viết code → 38 passed. `npm test` **113 passed** (101 → 113); `npm run build` exit 0; `tsc --noEmit` không lỗi mới; `oxlint` (meetings, `main.ts`, `redis.service.ts`) sạch — warning `failingQuery` hết vì test Task 6 đã dùng.
- **LỖI TRONG PLAN — `main.ts` (đã sửa, đo bằng request thật):** code plan `app.useBodyParser('json', { type: 'application/webhook+json' })` làm **mất body JSON của mọi route REST**. Nguyên nhân (đọc `@nestjs/platform-express` 12.0.3 `ExpressAdapter`): `useBodyParser` gọi trước `init()` đăng ký middleware tên `jsonParser`; lúc `init()`, `registerParserMiddleware` thấy `isMiddlewareApplied('jsonParser')` → **bỏ qua parser JSON mặc định** (`application/json`). Đo: build container với code plan → `POST /auth/register` body hợp lệ trả `400` (mọi field báo thiếu). Unit test + build không bắt được (113 passed). Sửa 1 dòng: `type: ['application/json', 'application/webhook+json']` — parser của mình thay luôn parser mặc định, cùng tuỳ chọn (limit mặc định, `verify` lưu rawBody). Sau sửa: register `OK`, webhook không chữ ký `401`.
- **Chạy thật — chế độ container:** log `Mapped {/webhooks/livekit, POST}`.
  1. `curl` không chữ ký → `401`.
  2. B1 dòng 1–5: 403 / ACTIVE / 409 / 1 dòng ACTIVE / `ws://localhost:7880 MEMBER token 359`.
  3. Sau khi MEMBER vào (Chrome): `meeting_participants` 1 bản ghi `displayName 'Member'`, `roleAtJoin 'MEMBER'`, 1 session `sid 'PA_AEoVgTohDBYg'`, `leftAt: null`; `presence:{id}` = `[userId MEMBER]`, TTL 86371; meeting `ACTIVE`, `peakParticipants: 1`.
  4. Tắt Chrome → session `leftAt 15:18:29` (LiveKit báo rời ~20 s sau khi tắt đột ngột — chờ client kết nối lại); presence đã xoá (`EXISTS 0`).
  5. Room trống → LiveKit `room closed` 15:21:29.118 (đúng 180 s) → `room_finished` → meeting `ENDED`, `AUTO_EMPTY`, `endedAt 15:18:29` = `leftAt` của MEMBER (**lệch 0 s** — `roomEndReason` IDLE_TIMEOUT thật), `totalParticipants 1`, `durationSeconds 84`, `totalDurationSeconds` MEMBER 67 (= 15:18:29 − 15:17:22).
  - Thêm: meeting `6ac50f4913eb08e65b1e423e` (lần vào thất bại, xem dưới) cũng tự chốt `AUTO_EMPTY` qua `room_finished`, `endedAt` = lúc kết nối hỏng rời room.
- **Sự cố hạ tầng lúc chạy thật — LiveKit vào room chậm 14 s (đã điều tra, chưa rõ gốc):** lần vào đầu, client hết hạn chờ signal 15 s (`room connection has timed out (signal)`). Bằng chứng: LiveKit log `starting RTC session` chậm 14 s sau khi client mở WebSocket; 3 lần thử `startConnection` (mã nguồn v1.13.7 `rtcservice.go`: thử lại với timeout 3 / 4 / 5 s) đều treo trước `StartSession`; IPv4 / IPv6 tới `localhost:7880` đều ~1 ms (loại giả thuyết mạng). Log Task 1 cũng có dấu hiệu tương tự (2 trình duyệt cùng "starting RTC session" cách nhau 2 ms, chậm 12,8 s — lúc đó chưa vượt 15 s nên không lộ). **Khởi động lại container LiveKit (đã chạy 8 giờ) → vào được ngay (signal 0,6–1,3 s)**, kiểm cả log level `debug` lẫn `info`. Không tìm được gốc trong phạm vi task; ghi để Task 9/10 để ý (nếu lặp lại: `docker compose restart livekit`, bật `logging.level: debug` để xem).
- **Commit:** `2e1385a` `feat: webhook LiveKit ghi người tham gia, presence, tự kết thúc meeting` (user cho phép 2026-10-06; kèm ghi chú sửa `main.ts` trong plan Task 6 Step 6).
- **Lệch khỏi plan:**
  - `main.ts`: sửa như trên (lỗi kỹ thuật, giữ đúng hành vi plan muốn).
  - Step 7 không đặt `lk-test.html` vào `frontend/public` + `npm run dev`: dùng Phụ lục A (thêm tự kết nối khi URL có `#<token>`, như Task 1) trong scratchpad, mở bằng **Chrome headless** `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream` qua `file://` (spec §13 cho phép). "Đóng tab" = tắt tiến trình Chrome. Không có file nào trong repo phải dọn.
  - Tạm đổi `infrastructure/livekit/livekit.yaml` `logging.level` → `debug` để điều tra, **đã trả về `info`** (`git diff` rỗng).
  - `docker compose up -d --build backend` thay vì cả stack (như Task 4, 5).
- **Task sau cần biết:**
  - Task 7 (`removeFromActiveMeeting`, `endActiveMeetingOfRoom`) dùng lại `endMeeting`, `media.removeParticipant`, `media.closeRoom`; webhook `participant_joined` đã chặn người không còn là thành viên (spec §1 câu 2).
  - Khởi động lại LiveKit lúc 15:17 và 15:22 → mọi room cũ trong RAM mất; meeting thử `6ac5121613eb08e65b1e4250` (MEMBER đã rời) sẽ tự chốt `AUTO_EMPTY` sau 3 phút.
  - Dữ liệu thử trong Mongo dev: các meeting `6ac50f49…`, `6ac510ef…`, `6ac51216…` + user `h*/m*/probe*@test.com`.

## 2026-10-07 — Module meeting: Task 7 (kick / rời / giải tán phòng → đưa ra khỏi call, kết thúc meeting)

- **Bắt đầu:** git status sạch (Task 6 đã commit `2e1385a`), `npm test` 113 passed.
- **Xong:**
  - `meetings.service.ts`: `removeFromActiveMeeting(roomId, userId)` (có meeting ACTIVE → `removeParticipant`), `endActiveMeetingOfRoom(roomId)` (tìm meeting ACTIVE → (a) `endMeeting ROOM_DISSOLVED` → (b) `closeRoom`, mỗi bước try/catch riêng, (a) lỗi vẫn chạy (b)). Cả hai **không bao giờ ném lỗi**, chỉ ghi log (spec §8).
  - `rooms.service.ts`: constructor thêm tham số thứ 6 `meetings: MeetingsService`; `kickMember` gọi `removeFromActiveMeeting` **sau** khi xoá thành viên thành công; `leaveRoom` luôn gọi (kể cả khi `deleteOne` xoá 0 bản ghi); `dissolveRoom` gọi `endActiveMeetingOfRoom` sau `updateOne` DISSOLVED (thay `TODO(module meeting)`). `rooms.module.ts` import `MeetingsModule`.
  - `docs/api/endpoint.md` nhóm Rooms: lỗi LiveKit không đổi mã `204`; rời / kick → bị đưa ra khỏi cuộc gọi; giải tán → `ROOM_DISSOLVED` (bỏ dòng "Chưa làm").
- **Test:** 8 test meetings viết trước → 8 fail (`is not a function`) / 38 pass → code → 46 passed. 7 test rooms viết trước → 4 fail / 43 pass (3 test "không gọi meeting" pass sẵn) → code → pass. `npm test` **128 passed** (113 → 128); `npm run build` exit 0; `tsc --noEmit` không lỗi mới (chỉ lỗi có sẵn `test/app.e2e-spec.ts`); `oxlint src/modules/meetings src/modules/rooms` exit 0.
- **Chạy thật — container:** `docker compose up -d --build backend` → `MeetingsModule dependencies initialized`, `RoomsModule dependencies initialized`, `Nest application successfully started` (không lỗi DI vòng). Phụ lục B — B1 + B2:
  ```
  # 1–9 (B1)                                     403 / ACTIVE / 409 / 1 dòng ACTIVE / ws://localhost:7880 MEMBER 359 / 403 / OK OK / 409 / ENDED HOST_ENDED
  # 10. kick MEMBER (không ở trong room LiveKit) OK
  # 11. HOST giải tán                            OK
  # 12. meeting vừa tạo                          status 'ENDED', endReason 'ROOM_DISSOLVED', endedAt 13:46:31.133Z
  # 13. log backend                              không có dòng lỗi
  ```
  Log LiveKit: dòng 10 `RemoveParticipant` → `404` (adapter nuốt "không tìm thấy", kick vẫn 204); dòng 11 `DeleteRoom` `200` (`API_DELETE`) sau khi Mongo đã chốt, `room_finished` gửi tới backend.
- **Chạy thật thêm (ngoài plan) — người đang Ở TRONG call** (B2 chỉ thử khi MEMBER không ở trong call; đường này mock không kiểm được). 3 Chrome headless (camera giả) mở trang `lk-test.html` đồ bỏ trong scratchpad (Phụ lục A + tự kết nối khi URL có `#<token>`, in `RoomEvent.Disconnected` ra console). HOST + Member1 + Member2 cùng vào: presence 3, `peakParticipants 3`.
  1. **HOST kick Member1** → `204`; Member1 bị ngắt `reason=4 PARTICIPANT_REMOVED`; webhook `participant_left` → session `leftAt 13:50:55`, ra khỏi presence.
  2. **Member1 vào lại bằng token LiveKit cũ** (bật cam + mic) → `Connected`, **1,9 s** sau bị ngắt `PARTICIPANT_REMOVED`; Mongo không có session mới, presence không có Member1 (spec §13 kịch bản 10 — code Task 6).
  3. **Member2 tự rời phòng** → `204`; bị ngắt `PARTICIPANT_REMOVED` ngay khi request trả về; session đóng, ra khỏi presence; `GET /rooms/:id` → `403`.
  4. **HOST giải tán khi còn trong call** → `204`; HOST bị ngắt `reason=5 ROOM_DELETED`. Meeting `ENDED`, `ROOM_DISSOLVED`, `endedBy null`, `endedAt 13:59:11.116` (sau `dissolvedAt 13:59:11.073`), `totalParticipants 3`, `durationSeconds 620` (= endedAt − startedAt). Session HOST được `finalize` đóng bằng `endedAt`; `totalDurationSeconds` 600 / 104 / 267 (đúng tính tay). Key `presence:{id}` đã xoá. `room_finished` tới sau không ghi đè `endedAt`. Sau đó join → `404`, bắt đầu buổi mới → `404`.
  - Log backend suốt đợt chạy: không có dòng WARN / ERROR. Chrome headless đã tắt hết; không có file nào trong repo phải dọn.
- **Commit:** `56f68b9` — gộp chung một commit với Task 8 + 9 (user chốt 2026-10-08: "commit 1 lần").
- **Lệch khỏi plan:**
  - Log của 2 hàm mới in thêm id cho đủ spec §8 ("ghi log kèm `roomId`, `meetingId`, `userId`"): `removeFromActiveMeeting` giữ `meetingId` trong biến (`'?'` khi Mongo lỗi trước lúc biết id); log bước (a), (b) của `endActiveMeetingOfRoom` in thêm `roomId`. Hành vi không đổi. Đã chú thích dưới Step 3 trong plan.
  - `docker compose up -d --build backend` thay vì cả stack (như Task 4–6).
- **Task sau cần biết:**
  - Spec §12.1 ghi "kick lỗi (400 / 403 / 404) → không gọi meeting"; plan chỉ test 403 / 404. Đường 400 (userId sai / tự kick) `throw` trước `removeMember` nên không thể gọi meeting — không thêm test (giữ đúng bộ test của plan).
  - Kick bằng `userId` **viết hoa** (chỉ khi gửi request tay; frontend luôn gửi id thường): Mongo vẫn xoá đúng thành viên, nhưng identity LiveKit phân biệt hoa thường → `removeParticipant` báo "không tìm thấy" (bị nuốt) → người đó còn trong call tới khi tự thoát (như giới hạn spec §14.1; vào lại vẫn bị webhook chặn). Chưa sửa — ngoài plan.
  - Spec §13 kịch bản 10 mong log backend có dòng "không phải thành viên → removeParticipant", nhưng `onParticipantJoined` (Task 6) không ghi log ở nhánh này; plan Task 10 Step 5 chỉ kiểm "không có lỗi" → Task 10 kiểm bằng log LiveKit (`participant closing … SERVICE_REQUEST_REMOVE_PARTICIPANT`, `RemoveParticipant` 200) hoặc thêm 1 dòng log.
  - Độ trễ request có gọi LiveKit — **chưa rõ gốc**, không do code Task 7: lần gọi đầu sau vài phút backend nghỉ có lúc chậm (join 1,18 s so với 50–120 ms các lần sau; rời phòng 1,8 s, trong đó ~1 s nằm giữa lúc ghi Mongo và lúc LiveKit nhận `RemoveParticipant`), có lúc không (giải tán 0,39 s). DNS `livekit` trong container 17–71 ms → không phải DNS. Bước benchmark đo join latency (`webrtc.md` §7) nên tách lần gọi đầu.
  - Dữ liệu thử trong Mongo dev: phòng `6ac64d32…` (B2), `6ac64dc1…` (chạy thật) đã giải tán; user `h*/m*/rth*/rtm*/rtn*@test.com`.

## 2026-10-07 — Module meeting: Task 8 (frontend — khu "Buổi học" ở trang phòng)

- **Bắt đầu:** Task 7 chưa commit (user: "không cần commit") → git status không sạch, Task 8 chỉ sửa `frontend/` nên không đụng nhau. Backend `npm test` 128 passed (chạy lại cuối task — backend không đổi).
- **Xong:**
  - `src/services/room.service.ts`: `export` hàm `request` (dùng lại, không tạo helper mới — spec §11.1).
  - `src/types/meeting.ts`: `Meeting`, `MeetingListResponse`, `JoinMeetingResponse`, `MeetingStatus`, `EndReason` — đã đối chiếu `toMeetingResponse` / `joinMeeting` backend (đủ 12 field).
  - `src/services/meeting.service.ts`: `startMeeting`, `listMeetings` (20 buổi gần nhất), `joinMeeting`, `endMeeting`.
  - `src/features/meetings/meeting-section.tsx`: `MeetingSection` — `items[0]` ACTIVE → tên + **Tham gia** (+ **Kết thúc** cho HOST, có `confirm`); không có buổi ACTIVE → HOST thấy ô tên (không bắt buộc — bỏ trống thì tên "Buổi học dd/MM HH:mm" theo giờ **lúc bấm**, xem "Sửa sau review" dưới) + **Bắt đầu** → chuyển thẳng `/meetings/<id>`; lỗi (409…) → hiện lỗi + tải lại danh sách; lịch sử có thời lượng, tối đa / tổng số người, nhãn lý do kết thúc.
  - `app/rooms/[roomId]/page.tsx`: gắn `<MeetingSection>` giữa khối "Mời người khác vào phòng" và "Thành viên".
- **Kiểm:** frontend `npm run build` exit 0; `npm run lint` 5 problems (2 errors, 3 warnings) — **đúng y các lỗi có sẵn** trước khi sửa (`auth.context.tsx` 35:7, 36:7, 103:5; `auth.service.ts` 25:3; `app/page.tsx` 9:9), không lỗi mới. Không viết unit test (page UI — CLAUDE.md).
- **Sự cố môi trường (đã xử lý, không phải code):** build gốc **trước khi sửa** đã fail `TS1005` / `TS1128` trong `.next/dev/types/routes.d.ts` + `validator.ts` — file do `next dev` tự sinh (2026-10-06 13:58), bị lặp phần đuôi (ghi đè nội dung ngắn hơn mà không cắt), danh sách route còn thiếu `/rooms/[roomId]`. Xoá `.next/dev/types` (gitignore, `next dev` tự sinh lại) → build gốc exit 0. Gốc chưa rõ; nghi `next dev` và `next build` (hoặc 2 dev server) cùng ghi một lúc → task này chỉ build khi đã tắt dev server.
- **Chạy thật (Step 6) — tự động bằng 2 Chrome headless** (2 profile = 2 localStorage), điều khiển qua DevTools Protocol bằng script đồ bỏ trong scratchpad (chỉ dùng `fetch` / `WebSocket` có sẵn của Node 22, không thêm package); đăng nhập = đặt `accessToken` vào localStorage; bấm nút thật, đọc DOM, đọc Mongo, chụp màn hình để xem giao diện. Backend + LiveKit trong Docker, `npm run dev`. Kết quả lần chạy cuối (bản **trước** "Sửa sau review" — dòng 6.1 đầu tiên là hành vi cũ "điền sẵn"):
  ```
  PASS  6.1 ô tên điền sẵn "Buổi học dd/MM HH:mm" theo giờ máy   ["Buổi học 07/10 21:45" / máy "Buổi học 07/10 21:45"]
  PASS  6.1 thứ tự khối: Mời người khác → Buổi học → Thành viên
  PASS  6.1 Bắt đầu → chuyển sang /meetings/<id>   [6ac65af6a9f21d32c13423c0]
  PASS  6.1 trang /meetings/<id> chưa có → 404 (đúng ở task này)
  PASS  6.1 Mongo lưu đúng tên đã điền, ACTIVE
  PASS  6.1 HOST: tên buổi + "Đang diễn ra từ" / link Tham gia → /meetings/<id> / có Kết thúc, không còn ô Bắt đầu
  PASS  6.2 MEMBER: thấy buổi đang diễn ra + Tham gia; không có Kết thúc, không có ô Bắt đầu
  PASS  6.3 có hộp xác nhận "Kết thúc buổi học? Mọi người trong cuộc gọi sẽ bị ngắt."
  PASS  6.3 buổi học xuống lịch sử, nhãn "Host kết thúc"; ô Bắt đầu hiện lại; Mongo ENDED HOST_ENDED
        lịch sử: Buổi học 07/10 21:45 · 21:45:11 7/10/2026 · 0 phút · tối đa 0 / tổng 0 người · Host kết thúc
  PASS  MEMBER (không có buổi ACTIVE): "Chưa có buổi học nào đang diễn ra." + lịch sử
  PASS  409: (buổi bắt đầu qua API khi trang HOST còn ô Bắt đầu) hiện lỗi "Phòng đang có buổi học diễn ra",
        danh sách tải lại thấy buổi đang diễn ra, vẫn ở trang phòng; bấm Kết thúc xoá lỗi cũ
  PASS  6.4 bấm 2 lần → đúng 1 buổi ACTIVE, chỉ tạo thêm 1 buổi   [ACTIVE=1, thêm 1] — trang chuyển sang /meetings/<id>
  console error/warning + exception — HOST: 0, MEMBER: 0
  ALL PASS
  ```
  - 6.4 có **2 request song song thật**: log LiveKit 14:45:43.821 / .845 hai `CreateRoom` (`…c5`, `…c4`) rồi `DeleteRoom …c4` — request thứ hai qua được bước kiểm ACTIVE, bị unique partial index chặn ở `Meeting.create` → `closeRoom` room thừa → 409 (đúng spec §5.2 bước 4).
  - Thêm (ngoài plan): buổi của 6.4 không ai vào → LiveKit tự đóng sau 180 s → `AUTO_EMPTY`, `endedAt` = `startedAt` (thời lượng 0, spec §7.2) → trang MEMBER hiện nhãn **"Tự kết thúc"**. Nhãn "Phòng giải tán" không xem được trên UI (phòng giải tán thì trang phòng trả 404).
  - Ảnh chụp đã xem: khối Buổi học khi chưa có buổi / đang diễn ra (HOST có Kết thúc, MEMBER không) / lỗi 409 / lịch sử — bố cục đúng, cùng kiểu card với trang phòng.
- **Sửa sau review — tên buổi học (user chốt 2026-10-07):**
  - Lỗi của bản plan: `useState(defaultTitle)` tính giờ **một lần lúc khối Buổi học hiện ra** → để trang phòng mở lâu rồi mới bấm Bắt đầu (kể cả lần đầu, hoặc sau khi bấm Kết thúc ngay trên trang) thì tên mang giờ lúc mở trang. Chỉ sai tên hiển thị; `startedAt` do server ghi vẫn đúng.
  - User hỏi tên có quan trọng không (Google Meet không đặt tên) → đề cương không yêu cầu tên (chỉ "Lịch sử meeting sẽ được lưu lại trong phòng"); `title` chỉ để hiển thị. User chọn **giữ ô để đặt tên riêng**.
  - Sửa `meeting-section.tsx`: `useState('')`, bỏ `required`, thêm `placeholder="Tên buổi học (bỏ trống: Buổi học + ngày giờ bắt đầu)"`; `start()` gửi `title.trim() || defaultTitle()` → bỏ trống / chỉ dấu cách thì tên tính **lúc bấm**. Gợi ý không ghi giờ cụ thể vì giờ trong gợi ý cũng sẽ cũ như lỗi đang sửa. Backend, API, schema không đổi.
  - Tài liệu sửa theo: spec §5.2 + §11.2 (`[user chốt 2026-10-07]`), `endpoint.md` (dòng `title`), comment `start-meeting.dto.ts`, ghi chú dưới Step 3 Task 8 trong plan.
  - Kiểm: frontend build exit 0, lint 5 problems có sẵn (không lỗi mới); backend `npm test` 128 passed, build exit 0. Chạy thật (Chrome headless):
    ```
    PASS  ô tên để trống, có gợi ý, không bắt buộc   [{"value":"","placeholder":"Tên buổi học (bỏ trống: Buổi học + ngày giờ bắt đầu)","required":false}]
          trang mở lúc 22:54:31, chờ 30 s sang phút mới rồi mới bấm
    PASS  không gõ gì → tên theo giờ lúc bấm, không phải giờ mở trang   ["Buổi học 07/10 22:55" / lúc mở "Buổi học 07/10 22:54" / lúc bấm "Buổi học 07/10 22:55"]
    PASS  gõ tên riêng → lưu đúng tên (đã bỏ khoảng trắng 2 đầu)   [Ôn thi chương 3]
    PASS  chỉ gõ dấu cách → tên mặc định theo giờ lúc bấm, không lỗi 400   [Buổi học 07/10 22:55]
    console error/warning + exception: 0
    ALL PASS
    ```
  - Trục trặc của script test (không phải code app): (1) dùng lại profile Chrome cũ còn token hết hạn → `AuthProvider` gọi `/auth/me` bị 401 và `removeItem` xoá luôn token mới đặt → trang đá về `/login`; sửa script dùng profile mới mỗi lần. (2) Một lần `fetch failed` ở client Node khi gọi `POST /meetings/:id/end` (backend vẫn chạy bình thường) — nghi kết nối keep-alive bị server đóng, **chưa xác nhận**; thêm thử lại 1 lần, lần chạy cuối không gặp lại. Buổi bị bỏ dở lúc đó tự kết thúc `AUTO_EMPTY` sau đúng 180 s.
- **Commit:** `56f68b9` — gộp chung một commit với Task 7 + 9 (user chốt 2026-10-08).
- **Lệch khỏi plan:**
  - Code đúng như plan; chỉ thêm 1 dòng ghi chú trên `export async function request` (lý do export).
  - Step 6 (chạy tay 2 profile Chrome) làm tự động bằng Chrome headless + CDP thay vì bấm tay; kiểm thêm đường 409, MEMBER khi không có buổi ACTIVE, nhãn `AUTO_EMPTY`.
- **Task sau cần biết:**
  - Task 9 tạo `app/meetings/[meetingId]/page.tsx` — hiện `/meetings/<id>` là 404 (đúng). Dùng `joinMeeting` / `endMeeting` / kiểu `JoinMeetingResponse` từ Task 8.
  - Nếu `next build` báo lỗi TS trong `.next/dev/types/*`: xoá `.next/dev/types` rồi build lại; không chạy `next build` khi `next dev` đang chạy.
  - **Phiên đăng nhập frontend chỉ sống 15 phút** (`JWT_EXPIRES_IN=15m`; backend có schema `refresh-token` nhưng không có endpoint làm mới, frontend không làm mới token — PROJECT_CONTEXT thiết kế "access 15m + refresh rotation" nhưng chưa làm). Ảnh hưởng Task 9 / 10: HOST ở trong cuộc gọi > 15 phút bấm "Kết thúc buổi học" sẽ nhận 401 (cuộc gọi LiveKit vẫn chạy vì token LiveKit 6h); tải lại trang thì bị đưa về `/login`. Có sẵn từ module auth, ngoài phạm vi module meeting — cần quyết khi test kịch bản dài.
  - Container backend chạy `nest start --watch` nhưng **không thấy file đổi từ ổ Windows** (sửa `start-meeting.dto.ts` không làm backend khởi động lại) → sửa code backend vẫn phải `docker compose up -d --build backend` như Task 4–7.
  - Dữ liệu thử trong Mongo dev: 4 phòng "Phong UI Task 8", 3 phòng "Phong UI ten buoi hoc", user `uih*/uim*/uit*@test.com`; mọi buổi thử đã ENDED.

## 2026-10-07/08 — Module meeting: Task 9 (frontend — trang cuộc gọi `/meetings/[meetingId]`)

- **Bắt đầu:** Task 7 + 8 chưa commit (user: "không cần commit") → git status không sạch; Task 9 chỉ tạo file mới trong `frontend/` + sửa `package.json` / lock nên không đụng nhau. Backend `npm test` 128 passed.
- **Xong:**
  - Cài 3 package đã duyệt: `livekit-client` `^2.22.3`, `@livekit/components-react` `^2.9.24`, `@livekit/components-styles` `^1.2.0` (`npm install`, **không lỗi peer dependency**, không cần `--legacy-peer-deps`).
  - `src/features/meetings/meeting-stage.tsx`: `MeetingStage` — `useTracks` (camera có placeholder + màn hình chia sẻ) → `GridLayout` / `ParticipantTile`, `ControlBar controls={{ chat: false }}`, `RoomAudioRenderer`. Đúng như plan.
  - `app/meetings/[meetingId]/page.tsx`: gọi `joinMeeting` có cờ huỷ, chỉ render `<LiveKitRoom>` khi có token; `ROOM_OPTIONS` cấp module (adaptiveStream, dynacast, quay 360p); 4 callback `useCallback` deps cố định, cờ "đã kết nối" trong `useRef`; thông báo theo `DisconnectReason`; banner lỗi thiết bị; HOST có "Kết thúc buổi học". Theo plan + 2 chỗ sửa dưới.
- **Đối chiếu mã thật trước khi tin plan:** `LiveKitRoomProps` (`.d.ts` 2.9.24) khớp mọi prop plan dùng. `src/hooks/useLiveKitRoom.ts` bản đã cài **giống phân tích spec §11.4**: effect gắn listener khai báo trước effect `disconnect` khi unmount; effect kết nối deps `[connect, token, JSON.stringify(connectOptions), room, onError, serverUrl, simulateParticipants]`; `Room` tạo trong effect. `ControlBar`: nút chat chỉ hiện khi `canPublishData && controls.chat`. Docs Next 16 trong `node_modules/next/dist/docs` (theo `frontend/AGENTS.md`): `useParams` dùng trong client component, import CSS của package được ở bất kỳ đâu trong `app/`.
- **LỖI TRONG PLAN 1 — lỗi thiết bị thành màn hình chặn (đã sửa, đo trước / sau):** `useLiveKitRoom` bật cam / mic ở `RoomEvent.SignalConnected` — trước khi chờ ICE và trước `Connected` (`livekit-client` `Room.ts` dòng 1090 → 1119 → 1139); `LocalParticipant.setTrackEnabled` gặp lỗi `getUserMedia` thì phát `MediaDevicesError` **rồi ném lại** → `Promise.all` reject → `onError(e)`. ⇒ Chặn quyền camera: `onError` chạy khi `connectedRef` còn `false` → code plan hiện màn hình "Không kết nối được buổi học". Đo bằng Chrome headless chặn camera, giữ micro:
  ```
  # code plan (tạm bỏ dòng sửa)
  MEMBER sau 8 s: "Không kết nối được buổi học: Client initiated disconnect  Vào lại  ← Về phòng"   ô=0
  FAIL  MEMBER thấy banner lỗi camera / FAIL vẫn ở trong cuộc gọi / FAIL HOST thấy ô MEMBER + nghe micro MEMBER
  # sau khi sửa
  MEMBER sau 8 s: "Không bật được camera: trình duyệt chưa được cấp quyền. Bạn vẫn nghe và xem được mọi người; …"   ô=2
  PASS ×3   ALL PASS
  ```
  Sửa 1 dòng đầu `onError`: `if (err instanceof DOMException) return;` — lỗi `getUserMedia` (`NotAllowedError`, `NotFoundError`, `NotReadableError`) là `DOMException`; lỗi kết nối của LiveKit là `ConnectionError` / `Error` thường → vẫn chặn như spec. (`MediaDeviceFailure.getFailure` không dùng được để phân biệt: trả `Other` cho mọi `Error`.) Giữ đúng hành vi spec §11.5; ghi chú dưới Step 3 Task 9 trong plan + 1 dòng ở spec §11.5.
- **LỖI TRONG PLAN 2 — tên buổi học không nhìn thấy (đã sửa):** `data-lk-theme="default"` ở div ngoài → CSS `[data-lk-theme]{ color: var(--lk-fg) }` làm `<h1>` tên buổi học chữ trắng trên nền trắng (thấy trên ảnh chụp, DOM vẫn có chữ). Chuyển `data-lk-theme` xuống `<LiveKitRoom>` (nhận HTML attribute, tự có nền tối `.lk-room-container`). Kiểm: màu chữ `<h1>` `lab(2.75 0 0)` trên nền `lab(100 0 0)`, vùng cuộc gọi `rgb(17, 17, 17)`.
- **Kiểm (code cuối):**
  ```
  frontend  npm run build   ✓ Compiled successfully · Finished TypeScript · route ƒ /meetings/[meetingId] · exit 0
  frontend  npm run lint    ✖ 5 problems (2 errors, 3 warnings) — đúng y lỗi có sẵn: auth.context.tsx 35:7, 36:7, 103:5; auth.service.ts 25:3; app/page.tsx 9:9
  backend   npm test        Test Files 7 passed (7) · Tests 128 passed (128)
  backend   npm run build   nest build · exit 0
  ```
  Không viết unit test (page UI — CLAUDE.md). Build chỉ chạy khi đã tắt `next dev`.
- **Chạy thật (Step 5) — tự động bằng Chrome headless + DevTools Protocol** (script đồ bỏ trong scratchpad, chỉ `fetch` / `WebSocket` của Node 22 như Task 8): mỗi bên 1 Chrome (camera / mic giả), đăng nhập = đặt `accessToken`; HOST bấm **Bắt đầu** ở trang phòng, MEMBER bấm **Tham gia**; đọc DOM, Mongo, Redis, chụp ảnh. Backend + LiveKit trong Docker, `npm run dev` (Strict Mode). Lần chạy cuối (code cuối):
  ```
  PASS  hai bên thấy nhau: mỗi trang 2 ô camera có hình   [Host T9:640x360, Member T9:640x360]
  PASS  hai bên nghe nhau: mỗi trang có <audio> track micro của người kia đang chạy   [HOST=1 MEMBER=1]
  PASS  thanh điều khiển không có nút chat   [Microphone | Camera | Share screen | Leave]
  PASS  HOST có nút "Kết thúc buổi học", MEMBER không có
  PASS  tên buổi học ở header nhìn thấy được; vùng cuộc gọi vẫn nền tối theo theme LiveKit
  PASS  Strict Mode (npm run dev): ở yên 5 s vẫn trong cuộc gọi, không bị đá về trang phòng
  PASS  Mongo: 2 participant, mỗi người đúng 1 session có sid, leftAt null
  PASS  Redis presence 2 userId · PASS peakParticipants = 2
  PASS  MEMBER chia sẻ màn hình → HOST thấy ô màn hình có hình   [960x540; nút MEMBER đổi thành "Stop screen share"]
  PASS  MEMBER bấm Rời → về trang phòng, không hiện "Mất kết nối"
  PASS  Mongo: session MEMBER có leftAt · PASS presence chỉ còn HOST · PASS HOST vẫn trong cuộc gọi, còn 1 ô
  PASS  MEMBER vào lại khi camera bị chặn → banner "Không bật được camera: trình duyệt chưa được cấp quyền…"
  PASS  MEMBER vẫn ở trong cuộc gọi, vẫn xem camera HOST · HOST thấy ô MEMBER (placeholder) + nghe micro MEMBER
  PASS  Mongo: MEMBER có session thứ 2 (vào lại)
  PASS  có hộp xác nhận "Kết thúc buổi học cho mọi người?"
  PASS  HOST bấm Kết thúc buổi học → cả hai thấy "Buổi học đã kết thúc" (không có nút "Vào lại")
  PASS  Mongo: ENDED, HOST_ENDED, totalParticipants 2, durationSeconds 85 · mọi session đã đóng · key presence đã xoá
  ALL PASS
  ```
  - Console 2 trang: chỉ có **warning**, không có error / exception: `Item with key lk-user-choices does not exist in local storage` (ControlBar đọc lựa chọn thiết bị đã lưu, lần đầu chưa có), `could not createOffer with closed peer connection` (lúc room bị xoá), `error waiting for media permissons` + `NotAllowedError` (trình duyệt chặn camera — đúng).
  - Ảnh chụp đã xem: lưới 3 ô (2 camera + ô "Member T9's screen"), thanh điều khiển Microphone / Camera / Share screen / Leave; banner lỗi camera + ô placeholder; màn hình "Buổi học đã kết thúc" + "← Về phòng".
  - Strict Mode: API `join` bị gọi **2 lần** mỗi lần vào (thấy ở Network) nhưng LiveKit chỉ có **1** `starting RTC session` / người, Mongo 1 session — đúng spec §11.4.
- **Đo thời gian vào (dev + headless, 3 lần đo, chỉ để tham khảo):** MEMBER bấm Tham gia → thấy 2 ô có hình: 12,3 s / 9,6 s / 7,0 s. Tách theo Network + log LiveKit: API `join` xong sau ~1,1–1,5 s (backend nhanh: `ListRooms` 1–8 ms); ICE + publish sau khi LiveKit nhận phiên ~2–3 s. **Mỗi lần có một khoảng ~3–4 s "chết" ở chỗ khác nhau:** lần 2 và 4 nằm **phía trình duyệt** giữa lúc nhận token và lúc tạo WebSocket tới LiveKit (+1,45 → +5,03 s; +1,09 → +3,88 s — trong `Room.connect` không thấy chỗ nào chờ lâu như vậy: không phải LiveKit Cloud nên bỏ region, backoff chỉ áp dụng sau lần lỗi); lần 3 nằm ở **đường trả response** của request `join` thứ 2 (`ListRooms` 2 ms lúc 07:43:59.3, trình duyệt nhận response lúc ≈07:44:02.6). Gốc **chưa rõ** — giống hiện tượng chậm Task 6 / 7 đã ghi; không do code Task 9.
- **Sự cố lúc chạy (không phải code app):**
  1. Cờ `--use-fake-ui-for-media-stream` tự đồng ý mọi quyền, **đè** `Browser.setPermission(camera: denied)` → lần thử đầu tiền điều kiện FAIL (camera vẫn bật được), kết quả vô hiệu. Sửa script: người bị chặn camera dùng Chrome **không** có cờ đó, cấp micro qua `Browser.grantPermissions(['audioCapture'])`, chặn camera.
  2. **Máy ngủ giữa một lần chạy** (log 2026-10-07 16:15 UTC → 2026-10-08 07:38 UTC): thức dậy thì token LiveKit (6 h) đã hết hạn → client tự kết nối lại bị `401 invalid authorization token: token is expired`, room đóng. Buổi đó tự chốt `AUTO_EMPTY`, `durationSeconds 54921` (gồm cả lúc ngủ). Bỏ lần chạy đó, chạy lại.
  3. Một lần (không lặp lại ở lần sau): Chrome mới mở trang phòng thì bị đưa về `/login` — 2 request `GET /auth/me` (Strict Mode) không thấy hoàn tất, `AuthProvider` xoá token. Backend không có dòng lỗi. Đây là hành vi có sẵn của `auth.context.tsx` (`/auth/me` lỗi / không OK → đăng xuất); script lúc đó chưa ghi mã HTTP nên chưa biết là 401 hay lỗi mạng — giống "fetch failed" không rõ gốc ở Task 8.
- **`npm install`:** cảnh báo `EBADENGINE` — `machina@7.0.1` (dependency của `livekit-client`) đòi Node ≥ 22.22, máy đang 22.16 (chỉ cảnh báo; build, chạy thật đều ổn). `npm audit` báo 13 vulnerability — **đều có sẵn** (next, shadcn, eslint-config-next, sharp…), không cái nào từ 3 gói LiveKit. Chưa chạy `npm audit fix`.
- **Commit:** `56f68b9` `feat: đưa người ra khỏi cuộc gọi khi kick / rời / giải tán phòng, khu buổi học và trang cuộc gọi LiveKit` — một commit chung cho Task 7 + 8 + 9 (user chốt 2026-10-08: "commit 1 lần").
- **Lệch khỏi plan:**
  - 2 chỗ sửa code ở trên (lỗi kỹ thuật, giữ hành vi spec); ghi chú dưới Step 3 Task 9 trong plan.
  - Step 5 (chạy tay 2 profile Chrome) làm tự động bằng Chrome headless + CDP; kiểm thêm: tên buổi học nhìn thấy được, Mongo / Redis sau mỗi bước, lỗi thiết bị (một phần kịch bản 11 Task 10), nút xác nhận kết thúc.
- **Task sau cần biết (Task 10):**
  - Kịch bản 11 tự động bằng headless: **không** dùng `--use-fake-ui-for-media-stream` cho trình duyệt cần chặn quyền (xem sự cố 1). Chặn bằng biểu tượng khoá ở Chrome thường thì không bị.
  - Kịch bản 9 "console không có lỗi đỏ": sẽ thấy các warning vàng ở trên (`lk-user-choices`…) — không phải lỗi.
  - Khoảng chậm ~3–4 s lúc vào: bước tạm bật `setLogLevel('debug')` ở kịch bản 11 cho mốc thời gian `connecting` → mở WebSocket, xem khoảng chậm phía trình duyệt nằm ở đâu; bước benchmark đo join latency nên đo trên `next build` + `next start`, không trên `npm run dev`.
  - Tắt sleep của máy khi chạy kịch bản dài (kịch bản 5, 7 chờ 3 phút+): máy ngủ làm token LiveKit hết hạn và cuộc gọi đứt.
  - `frontend/AGENTS.md` (do `next dev` sinh) không bị đổi trong task này.
  - Dữ liệu thử trong Mongo dev: 8 phòng "Phong T9 …", user `t9h*/t9m*@test.com`; mọi buổi thử đã ENDED.

## 2026-10-08 — Module meeting: Task 10 (chạy thật 11 kịch bản + chốt tài liệu)

- **Bắt đầu (Step 1):** git status sạch (Task 7–9 đã commit `56f68b9`). Backend `npm test` 128 passed, `npm run build` exit 0; frontend `npm run build` exit 0 (route `ƒ /meetings/[meetingId]`), `npm run lint` 5 problems — đúng y lỗi có sẵn. `docker compose up -d --build` → backend dựng lại từ code đã commit, log `Mapped` đủ 5 route meeting + `Nest application successfully started`; 4 container `backend-dev`, `livekit-dev` (đã chạy 23 giờ), `mongo-dev`, `redis-dev` đều `running`. `npm run dev` (Strict Mode).
- **Cách chạy:** tự động bằng Chrome headless (camera / mic giả) điều khiển qua DevTools Protocol, script đồ bỏ trong scratchpad (chỉ `fetch` / `WebSocket` của Node 22, như Task 8–9). Mỗi bên một tiến trình Chrome = một tài khoản (HOST "Host T10", MEMBER "Member T10"); "tab khác" của HOST = tab thứ 2 cùng trình duyệt. Bấm nút thật trên UI (Bắt đầu, Tham gia, Share screen, Leave, Mời ra, Thêm, Giải tán phòng, Kết thúc buổi học — hộp `confirm` được bấm đồng ý). Sau mỗi kịch bản chạy nguyên **3 lệnh kiểm của Step 1**. Kiểm kỹ hơn plan: "thấy" = mỗi ô camera có **khung hình mới trong 2 s** (`getVideoPlaybackQuality`); "nghe" = đo **biên độ đỉnh** luồng audio nhận về bằng Web Audio. Trong lúc chạy bật một tiến trình **tạm** chặn máy ngủ (`SetThreadExecutionState`, hết tác dụng khi tắt tiến trình — đã tắt) vì Task 9 máy ngủ làm hỏng một lần chạy.
- **Kết quả: 11/11 kịch bản PASS.**

| # | Kịch bản | Kết quả đo được |
|---|---|---|
| 1 | HOST bắt đầu, cả hai vào, MEMBER chia sẻ màn hình | 2 ô camera mỗi trang, 41–43 khung / 2 s; audio đỉnh HOST 1 / MEMBER 0,025; thanh điều khiển `Microphone`, `Camera`, `Share screen`, `Leave` (không chat); ô "Member T10's screen" 960×540 có khung hình mới. Mongo 2 participant, mỗi người 1 session `PA_…`, `leftAt: null`; presence 2 userId; `peakParticipants: 2` |
| 2 | MEMBER bấm Rời | về trang phòng, không "Mất kết nối"; session MEMBER `leftAt 09:52:41`; presence còn HOST |
| 3 | MEMBER vào lại; HOST (tab trang phòng) bấm **Mời ra** | hộp xác nhận "Mời Member T10 ra khỏi phòng?"; MEMBER thấy "Bạn đã bị mời ra khỏi buổi học" **1,6 s** sau khi HOST bấm (lần chạy trước 0,99 s), không có nút "Vào lại"; mở lại URL → "Bạn không phải thành viên room này" (`join` 403); MEMBER 2 session đều đóng; HOST vẫn trong call |
| 4 | HOST thêm lại MEMBER (ô "Thêm"), MEMBER vào, HOST bấm **Kết thúc buổi học** | cả hai thấy "Buổi học đã kết thúc" sau 1,8 s; `ENDED`, `HOST_ENDED`, `durationSeconds 179` = endedAt − startedAt, khớp thời gian thật **180,3 s** từ lúc bấm Bắt đầu tới lúc bấm Kết thúc; `totalParticipants 2`; mọi session có `leftAt`; presence đã xoá |
| 5 | Buổi mới, cả hai vào rồi Rời, chờ | LiveKit gửi `room_finished` lúc 09:58:04.671 (181 s sau người cuối rời); `AUTO_EMPTY`; `endedAt 09:55:03.000` = `leftAt` muộn nhất `09:55:03.000` → **lệch 0,000 s** |
| 6 | Buổi mới, MEMBER trong call; HOST (tab trang phòng) **Giải tán phòng** | MEMBER thấy "Buổi học đã kết thúc" sau 1,95 s, tab cuộc gọi của HOST cũng thấy; tab trang phòng về `/rooms`; `ENDED`, `ROOM_DISSOLVED`, `endedBy: null`; presence rỗng; mở lại URL → "Room không tồn tại" (`join` 404) |
| 7 | Dừng backend → mọi người Rời → chờ 3 phút 30 s → bật backend | thử **cả 2 đường tự hồi phục** trên 2 phòng chạy song song (bên dưới) — đều PASS |
| 8 | `curl` webhook không chữ ký | `401`; thêm: header `Authorization: abc` → `401` |
| 9 | MEMBER mở thẳng URL cuộc gọi (Strict Mode), ở yên 30 s | không bị đá ra (kiểm mỗi 5 s × 6); sau 30 s vẫn thấy + nghe; Mongo MEMBER **1 session**; WebSocket LiveKit mở 1 lần, LiveKit `starting RTC session` 1 lần; console 0 error. `disconnecting on onmount` chỉ xuất hiện khi rời trang (kiểm ở kịch bản 11, có log debug) |
| 10 | Kick rồi vào lại bằng **token cũ** (`lk-test.html` Phụ lục A) | `Connected` 10:17:07.096 → `Disconnected, reason = 4 PARTICIPANT_REMOVED` 10:17:07.337 = **241 ms**; Mongo không có session mới sau lúc kick; log backend không lỗi |
| 11 | HOST bị chặn quyền camera, vào sau MEMBER; tạm bật `setLogLevel('debug')` | banner "Không bật được camera: trình duyệt chưa được cấp quyền. Bạn vẫn nghe và xem được mọi người; có thể bật lại ở thanh điều khiển."; vẫn trong call, xem camera MEMBER (41 khung / 2 s), nghe MEMBER (đỉnh 0,178), MEMBER nghe HOST (đỉnh 1); console **đúng 1** `connecting`, **0** `already connected to room`; `disconnecting on onmount` 0 dòng khi đang trong call, 1 dòng sau khi rời |

- **Lệnh kiểm — kịch bản 1** (`$id = '6ac7676cd0a53cb58e11acfe'`, rút gọn `_id`):
  ```
  > db.meetings.findOne       { status: 'ACTIVE', endedAt: null, endReason: null, peakParticipants: 2, totalParticipants: 0, durationSeconds: 0, startedAt: ISODate('2026-10-08T09:50:37.264Z') }
  > db.meeting_participants.find
    Host T10   HOST    sessions [ { sid: 'PA_rygsvczUfr49', joinedAt: 09:50:47.000Z, leftAt: null } ]  totalDurationSeconds 0
    Member T10 MEMBER  sessions [ { sid: 'PA_ds7Atx5SySP4', joinedAt: 09:50:49.000Z, leftAt: null } ]  totalDurationSeconds 0
  > SMEMBERS presence:6ac7676cd0a53cb58e11acfe
    6ac7667cd0a53cb58e11acf0
    6ac7667cd0a53cb58e11acf2
  ```
- **Lệnh kiểm — kịch bản 4** (cùng buổi):
  ```
  > db.meetings.findOne       { status: 'ENDED', endedAt: ISODate('2026-10-08T09:53:37.214Z'), endReason: 'HOST_ENDED', peakParticipants: 2, totalParticipants: 2, durationSeconds: 179, startedAt: ISODate('2026-10-08T09:50:37.264Z') }
  > db.meeting_participants.find
    Host T10   HOST    [ PA_rygsvczUfr49 09:50:47 → 09:53:37.214 ]                                   totalDurationSeconds 170
    Member T10 MEMBER  [ PA_ds7Atx5SySP4 09:50:49 → 09:52:41 (Rời), PA_bVSJM7nbPHVu 09:53:00 → 09:53:08 (bị kick),
                         PA_ZMVr2eFWitD2 09:53:34 → 09:53:37.214 (finalize đóng) ]                    totalDurationSeconds 123
  > SMEMBERS presence:6ac7676cd0a53cb58e11acfe
    (rỗng)
  ```
  Tính tay: HOST 170,2 s → 170; MEMBER 112 + 8 + 3,2 = 123,2 → 123 — khớp.
- **Kịch bản 7 chi tiết** (phòng B: HOST + MEMBER, `$id = '6ac769aed0a53cb58e11ad15'`; phòng B2: chỉ HOST, `$id2 = '6ac769c1d0a53cb58e11ad17'`):
  - `docker compose stop backend` 10:00:39 → mọi người bấm Rời 10:00:54 (cuộc gọi vẫn chạy khi backend dừng — media không qua backend).
  - Log LiveKit: `track_unpublished` gửi thất bại (`failed to send webhook` 10:01:09, 10:01:24 — mỗi lần ~15 s thử lại); **`participant_left` của cả 3 người bị `dropped webhook` lúc 10:01:24** — xếp hàng sau các event cùng resource đang thử lại, quá `MaxAge` 30 s thì bỏ (đúng phân tích spec §6.2). `room closed` cả 2 room lúc **10:03:54** (180 s sau khi rời); `room_finished` `failed to send webhook` lúc 10:04:09 (sau ~15 s thử) rồi bỏ.
  - `docker compose start backend` 10:04:27 (lên sau 48 s). Lệnh kiểm phòng B: vẫn `ACTIVE`, 2 session `leftAt: null`, presence còn 2 userId — đúng (mất cả `participant_left` lẫn `room_finished`).
  - **Đường 1 — Tham gia (UI):** HOST tải lại trang phòng B → vẫn thấy buổi đang diễn ra + Tham gia → bấm → "Buổi học đã kết thúc" (`join` 409, lúc 10:05:42.773). Lệnh kiểm: `ENDED`, `AUTO_EMPTY`, `endedAt 10:05:44.758` = lúc phát hiện, `durationSeconds 329` (thời gian dùng thật chỉ ~39 s — giới hạn spec §14 mục 3); `finalize` đóng cả 2 session bằng `endedAt` (`totalDurationSeconds` 320 / 318), presence đã xoá. Sau đó HOST bấm **Bắt đầu** → tạo được buổi mới `6ac76be1…`.
  - **Đường 2 — Bắt đầu (API):** UI chỉ hiện Tham gia khi Mongo còn ACTIVE, nên gọi thẳng `POST /rooms/:roomId/meetings` cho phòng B2 khi meeting cũ còn kẹt → `201` buổi mới `6ac76bf7…` (không 409); meeting cũ `ENDED`, `AUTO_EMPTY`, `endedAt 10:09:59.880` (gọi API lúc 10:09:59.843).
- **Kịch bản 10 — log LiveKit** (thay cho dòng log backend "không phải thành viên → removeParticipant" mà spec §13 mong — `onParticipantJoined` không ghi log ở nhánh này, plan Task 10 không cho viết code mới):
  ```
  10:17:06.987Z participant active   participant 6ac7667cd0a53cb58e11acf2 (MEMBER đã bị kick, token cũ)
  10:17:07.196Z participant closing  participant 6ac7667cd0a53cb58e11acf2
  10:17:07.197Z API RoomService.RemoveParticipant  participant 6ac7667cd0a53cb58e11acf2  duration 3.2ms
  ```
- **Tìm ra gốc độ trễ ~3,5 s lúc vào cuộc gọi** (Task 9 ghi "chưa rõ gốc"): log debug kịch bản 11 — `connecting` +4243 ms, `connection state changed: disconnected -> connecting` +4356 ms, **`signal lifecycle: new -> connecting` +7876 ms**, WebSocket tạo +7912 ms → khoảng chậm nằm trong `livekit-client` trước khi mở signal. Mã nguồn bản đã cài: `RTCEngine.join` gọi `configure()` (tạo `RTCPeerConnection`) + `createInitialOffer()` trước signal (offer đi kèm join request). Đo riêng trong Chrome headless mới mở: **`new RTCPeerConnection()` lần đầu 3 419 ms**, `createOffer` lần đầu 588 ms; lần 2–5 chỉ 4–6 ms và 24–28 ms. ⇒ chi phí khởi tạo WebRTC lần đầu của tiến trình trình duyệt trên máy dev này, không do code app / LiveKit server; mỗi lần thử mở Chrome mới nên lần nào cũng gặp.
- **Hiện tượng thật gặp lúc chạy (ngoài module meeting, chưa rõ gốc):** request tới backend cổng 3001 **thỉnh thoảng thất bại**:
  - Kịch bản 7: Chrome của HOST tải lại trang phòng thì bị đưa về `/login` — `AuthProvider` (`auth.context.tsx`) gọi `/auth/me` lỗi / không OK là **đăng xuất luôn** (hành vi có sẵn của module auth). Lần chạy này chưa ghi được mã lỗi.
  - Cuối kịch bản 7: Node `fetch failed` khi gọi `POST /meetings/:id/end` — request không tới backend (meeting vẫn ACTIVE; room trống tự chốt `AUTO_EMPTY` sau 180 s).
  - Đã gặp trước đó: Task 8 (Node `fetch failed`), Task 9 lần chạy 3 (bị đưa về `/login`).
  - Thử tái hiện: tải lại trang phòng 10 lần liên tiếp → `/auth/me` đều 200; 60 request Node (30 cách nhau ~5 s đúng ngưỡng keep-alive Node, 30 liên tiếp) → 0 lỗi. Không có rate limit chung ở backend; log backend không có dòng lỗi.
  - Thêm: request `DELETE …/members/:userId` (kick, kịch bản 10) bị Chrome báo `net::ERR_ABORTED canceled=true` dù kick đã có hiệu lực (MEMBER bị đưa ra, mất quyền vào) — chưa kiểm tab của HOST có hiện lỗi không; nhiều khả năng do code không đọc body của response 204, **chưa xác nhận**.
- **Console:** chỉ có warning `lk-user-choices does not exist in local storage` (lần đầu), `could not createOffer with closed peer connection` (lúc room bị xoá), `NotAllowedError` (kịch bản 11 — đúng). 0 error ở mọi trang của app. Trang đồ bỏ `lk-test.html` có 6 error `DataChannel … closed unexpectedly` khi bị server ngắt (trang dùng `new Room()` mặc định có data channel) — không phải trang của app.
- **Không kiểm được:** spec §13 kịch bản 11 nhánh "mở camera ở trình duyệt kia trước" (`DeviceInUse`) — camera giả của Chrome dùng chung được giữa các trình duyệt nên không tạo được lỗi này.
- **Tài liệu (Step 7):** `docs/architecture/webrtc.md` dòng 3 → `[MỘT PHẦN ĐÃ LÀM]`; §5 đánh dấu simulcast / dynacast / adaptive stream / quay 360p / phân trang ✅, audio-only ⏳ (đã đối chiếu `livekit-client` 2.22.3: `publishDefaults.simulcast: true`, quay mặc định h720 → `ROOM_OPTIONS` đổi 360p; `GridLayout` phân trang theo `maxTiles`). Plan: ghi chú dưới Step 6 — bản 2.9.24 **có** export `setLogLevel` (câu trong ngoặc của plan không còn đúng). Điền commit `56f68b9` vào mục Task 7, 8, 9.
- **Kiểm cuối (Step 8):** `git status --short` → chỉ `docs/architecture/webrtc.md`, `docs/progress.md`, `docs/task/meeting/meeting_module_plan.md` (ghi chú `setLogLevel`). `git diff frontend/app` rỗng sau khi gỡ 2 dòng `setLogLevel` tạm; `frontend/public/lk-test.html` đã xoá. Backend `npm test` **128 passed (128)**. Dev server, Chrome headless, tiến trình chặn ngủ đã tắt hết.
- **Lệch khỏi plan:**
  - Chạy tự động (Chrome headless + CDP) thay cho bấm tay 2 profile Chrome; kiểm thêm khung hình / biên độ audio, mã HTTP từng request, thời gian bị đá.
  - Kịch bản 7 thử cả 2 đường tự hồi phục trên 2 phòng song song (plan: một trong hai).
  - Kịch bản 10: kiểm "removeParticipant" bằng log LiveKit thay cho dòng log backend (spec §13 mong có, code không ghi) — chưa thêm dòng log vì plan Task 10 không cho viết code mới.
  - Lần chạy đầu kịch bản 1–4 có 1 FAIL do **script đo sai** (lấy mốc trước khi tải trang phòng; Next dev biên dịch trang lần đầu 8,9 s) — sửa script, chạy lại 27/27 PASS. Lần chạy đầu kịch bản 7 có 2 FAIL: regex lọc log của script sai + bị đưa về `/login` (ở trên) → chạy nốt phần còn lại, đều PASS.
- **Dữ liệu thử trong Mongo dev:** 4 phòng "Phong T10 …" (A đã giải tán), user `t10h*/t10m*@test.com`; 11 buổi thử đều `ENDED`.
- **Commit:** chưa — chờ user cho phép.

### Tổng kết module meeting (Task 0–10)

| Task | Commit |
|---|---|
| 0 spec + đưa `docs/task` vào git | `c8550f9`, sửa theo review `8ce2d14` |
| 1 LiveKit dev trong Docker Compose + spike | `6353ee4` |
| 2 sửa tài liệu theo spec §15 (ADR-022) + 3 `MediaPort` / adapter LiveKit | `b47c6e3` |
| 4 bắt đầu / lịch sử / `endMeeting` + 5 vào (token) / HOST kết thúc | `1613082` |
| 6 webhook LiveKit — participants, presence, tự kết thúc | `2e1385a` |
| 7 kick / rời / giải tán → ra khỏi call + 8 khu "Buổi học" + 9 trang cuộc gọi | `56f68b9` |
| 10 chạy thật 11 kịch bản + chốt tài liệu | `b83fc5a` (message "meeting is ok" — không theo quy ước `<type>:`, đã push nên giữ nguyên) |

- **Đã chứng minh bằng chạy thật:** HOST bắt đầu / kết thúc; thành viên vào cuộc gọi audio / video / chia sẻ màn hình qua LiveKit (SFU); token do backend cấp, webhook có chữ ký (sai → 401); tự kết thúc khi trống với `endedAt` chính xác (lệch 0 s); kick / rời / giải tán đưa người ra khỏi call; người bị kick vào lại bằng token cũ bị đá trong ~0,24 s; mất webhook vẫn tự hồi phục; Strict Mode chỉ 1 kết nối; lỗi thiết bị không chặn cuộc gọi.
- **Lệch khỏi tài liệu (đã ghi trong ADR / spec):** tự kết thúc bằng timeout LiveKit + `room_finished` thay cho job cron + lock (ADR-022, lệch PROJECT_CONTEXT §7.5); kick / rời / giải tán gọi thẳng `MeetingsService`, chưa qua event (`[phát sinh kỹ thuật]`, `architecture.md` §5); audio-only hoãn tới benchmark (lệch `webrtc.md` §5 "bật ngay từ đầu").
- **Giới hạn gặp thật** (spec §14 — đưa vào báo cáo): người bị kick vào lại bằng token cũ còn trong call ~0,24 s (mục 2); meeting tự hồi phục có `endedAt` = lúc phát hiện, kịch bản 7 dư ~4 phút 50 giây (mục 3); backend dừng quá ~30 s thì `participant_left` bị LiveKit bỏ hẳn → presence / session để `finalize` dọn (mục 4); dev chỉ thử được trên cùng máy, chưa có TURN (mục 5, 6).
- **Để lại task sau:**
  - Socket `meeting:started` / `meeting:ended` / `meeting:member_changed` / `meeting:snapshot` → bước Realtime gateway (trang phòng hiện chưa tự cập nhật; thông báo kết thúc mới tới người đang trong call — spec §14 mục 8).
  - TURN + config LiveKit lúc deploy (domain, chứng chỉ, `network_mode: host`, `webhook.urls` trỏ NGINX) → bước deploy.
  - Audio-only + benchmark B1–B6 (`webrtc.md` §7); đo join latency bằng `next build` + `next start`, tách lần tạo `RTCPeerConnection` đầu tiên (~3,4 s trên máy dev).
  - Whiteboard tạo / clone khi bắt đầu meeting, lưu khi kết thúc (đề cương §6.6) → module whiteboard; `messageCount` khi có chat.
  - (Tuỳ chọn) 1 dòng log ở nhánh "không còn là thành viên → removeParticipant" trong `onParticipantJoined` cho khớp spec §13 kịch bản 10.
  - Module auth: `AuthProvider` đăng xuất khi `/auth/me` lỗi bất kỳ (kể cả lỗi mạng thoáng qua) + phiên chỉ 15 phút, chưa có refresh token → HOST ở trong call lâu bấm "Kết thúc buổi học" sẽ bị 401 (progress Task 8). Lỗi request thỉnh thoảng thất bại tới cổng 3001 chưa rõ gốc (ở trên).
  - Kick bằng `userId` viết hoa (chỉ khi gọi API tay) không đưa được người ra khỏi call (progress Task 7).

## 2026-10-11/12 — Auth: refresh token (cookie httpOnly, xoay vòng) + access token trong memory

- **Vì sao làm:** kiểm module meeting xong thấy `JWT_EXPIRES_IN=15m` mà không có cách làm mới (backend sinh refresh token + lưu hash nhưng không endpoint nào dùng; frontend bỏ qua nó) → sau 15 phút mọi request 401, `AuthProvider` đăng xuất; Socket.IO ở bước gateway cũng sẽ dính. User chọn làm trước bước Realtime gateway. Loại task "thêm endpoint vào module đã có" → thiết kế ngắn, user duyệt, không spec.
- **Nhánh:** `feature/auth-refresh` tạo từ `feature/meeting` (`b83fc5a`).
- **Quyết định (user chốt 2026-10-11):** access token chuyển sang **memory** (đúng PROJECT_CONTEXT §5), không giữ localStorage. ADR-023.
- **Xong:**
  - Backend `auth.service.ts`: `refresh(rawToken)` — kiểm định dạng 64 hex → tìm theo hash → hết hạn / không có → 401 → token bị xoay vòng ≤ 10 s thì chỉ cấp access token, còn lại bị thu hồi → 401 → user không còn → 401 → xoay vòng bằng `findOneAndUpdate({ _id, revokedAt: null })`, thua cuộc đua thì coi như ân hạn. `logout(rawToken)` thu hồi có điều kiện. Tách `issueAccessToken`, `newRefreshToken`, `hashToken`; hằng `REFRESH_TOKEN_TTL_MS` (7 ngày).
  - Backend `auth.controller.ts`: register / login đặt cookie `refresh_token` (`HttpOnly; SameSite=Lax; Path=/auth`, `Secure` khi `NODE_ENV=production`), **bỏ `refreshToken` khỏi body**; thêm `POST /auth/refresh`, `POST /auth/logout`; Google callback đặt cookie và chuyển về `/auth/callback` **không còn token trên query** (§16). Đọc cookie bằng tách header `Cookie` (không cài `cookie-parser`).
  - Frontend `auth.context.tsx`: bỏ localStorage; tải trang gọi `/auth/refresh`; hẹn giờ làm mới trước hạn 60 s (đọc `exp` của JWT) + kiểm lại khi tab mở lại (`visibilitychange`); login / register / refresh / logout gửi `credentials: 'include'`; `logout` thành async, gọi backend. `app/auth/callback/page.tsx` bỏ đọc token query. `app/dashboard/page.tsx` chờ `logout()`, sửa câu "lưu trong localStorage". `app/meetings/[meetingId]/page.tsx`: effect gọi API vào meeting đổi deps `[token, …]` → `[hasToken, …]`, đọc token qua `tokenRef` — **nếu không, mỗi lần làm mới token (~14 phút) sẽ gọi lại API vào meeting → đổi token LiveKit → `<LiveKitRoom>` kết nối lại**.
  - Docs: `endpoint.md` thêm mục **Auth** (6 endpoint); `decisions.md` ADR-023.
- **Test (TDD):** `auth.service.spec.ts` 12 test viết trước → fail đúng (`service.refresh is not a function` × 12) → code → 12/12 pass. Toàn bộ backend **140/140** (8 file). Backend `npm run build` exit 0. Frontend `npm run lint` **0 error, 3 warning** (3 warning có sẵn; 2 error có sẵn ở `auth.context.tsx` 35:7, 36:7 hết vì đoạn đó được viết lại; lần đầu có 1 error mới `set-state-in-effect` khi gọi hàm async có setState trong effect → tách `requestRefresh()` thuần + `applySession` trong `.then`). Frontend `npm run build` exit 0.
- **Chạy thật (Docker, backend dựng lại từ code mới — log `Mapped {/auth/refresh, POST}`, `{/auth/logout, POST}`):**
  - `curl`: register `201` + `Set-Cookie: refresh_token=<64 hex>; Max-Age=604800; Path=/auth; …; HttpOnly; SameSite=Lax`, body không có `refreshToken` · refresh → `200`, cookie mới khác cookie cũ · access token mới: `/auth/me` 200, `/rooms` 200 · dùng lại cookie cũ sau ~1 s → `200` không `Set-Cookie` (ân hạn) · sau 11 s → `401` "Phiên đăng nhập đã bị thu hồi" · **2 refresh đồng thời** cùng cookie → cả hai `200`, chỉ 1 có `Set-Cookie` · không cookie / cookie rác → `401` · logout → `204` + `Set-Cookie: refresh_token=; Expires=Thu, 01 Jan 1970` · refresh bằng cookie vừa logout (trong 10 s) → `401` · logout lần 2 → `204` · login → cookie, body không `refreshToken` · CORS preflight `/auth/refresh` từ `localhost:3000` → `Allow-Credentials: true`.
  - mongosh `refresh_tokens` của user thử: cookie1 `revokedAt` + `replacedBy = hash(cookie2)` → cookie2 `replacedBy = hash(cookie3)` → cookie3 bị logout (`replacedBy: null`) → token của lần login sau `revokedAt: null`; `userId` kiểu `ObjectId`; hạn 7,00 ngày.
  - **Chrome headless + DevTools Protocol** (script đồ bỏ, đã xoá; tạm đặt `JWT_EXPIRES_IN=2m` để timer chạy sau ~60 s, **đã trả về `15m`**, container kiểm lại `15m`): đăng nhập bằng form → `/dashboard`, `localStorage.accessToken = null`, cookie `httpOnly=true sameSite=Lax path=/auth`, `document.cookie = ""` · F5 → vẫn `/dashboard`, Strict Mode gọi `/auth/refresh` **2 lần cùng lúc, cả hai 200** · trang cuộc gọi: 1 lần `join`, 1 WebSocket LiveKit, 0 lỗi console tới lúc vào xong · **timer tự làm mới** (`POST /auth/refresh → 200` ~60 s sau khi vào trang) → `join` thêm **0**, WebSocket LiveKit thêm **0**, vẫn trong cuộc gọi, không thông báo ngắt · đăng xuất → `POST /auth/logout 204`, cookie mất, về `/login`; mở lại `/dashboard` → refresh `401` ×2 → `/login`.
- **Lần chạy đầu fail do script** (không phải code): bấm submit trước khi React hydrate (Next dev biên dịch `/login` lần đầu ~30 s, script chỉ chờ 6 s) → form submit kiểu HTML → vẫn ở `/login`. Sửa script chờ input có `__reactProps` → pass. Kiểm "có khối Access Token" sai lần 2 do CSS `uppercase` (innerText = "ACCESS TOKEN") → sửa so khớp không phân biệt hoa thường.
- **Gặp thật, ngoài phạm vi (chưa sửa):** console có `Error while running updatePages(): Error: Element not part of the array: <userId>_camera_placeholder not in <userId>_camera_TR_…` từ `GridLayout` của `@livekit/components-react` **khi rời trang cuộc gọi lúc còn đang kết nối** (điều hướng thẳng sang trang khác). Đã tách: chạy lại không chờ timer (không có lần làm mới nào) vẫn ra đúng lỗi này lúc rời trang → **không do refresh**. Progress Task 10 ghi 0 error có lẽ vì kịch bản rời bằng nút Leave (ngắt kết nối trước rồi mới chuyển trang) — chưa kiểm.
- **Không kiểm được:** luồng Google (chưa có credentials); `visibilitychange` sau khi máy ngủ (headless không mô phỏng được).
- **Lệch khỏi tài liệu:** `SameSite=Lax; Path=/auth` không `Domain` thay `SameSite=None; Domain=.<domain>` của §5 `[phát sinh kỹ thuật]` (ADR-023).
- **Giới hạn biết trước:** đăng xuất ở một tab → tab khác vẫn dùng access token đang có tới khi hết hạn (≤ 15 phút), lần làm mới tiếp theo bị 401 → về `/login`. Token bị xoay vòng còn dùng được trong 10 s (chỉ để lấy access token).
- **Commit:** chưa — chờ user.

- **Task sau cần biết:** gateway Socket.IO lấy `token` từ `useAuth()` (memory) khi kết nối; token đổi mỗi ~14 phút — socket đang mở không cần kết nối lại, chỉ lần kết nối lại sau đó dùng token mới. Effect nào phụ thuộc `token` mà gọi API có side effect (như vào meeting) thì làm như trang cuộc gọi (`hasToken` + ref).

## 2026-10-17 — Xem tất cả phòng đã tham gia

- **Đã xong:** Nút “Xem tất cả” trên dashboard mở `/rooms`, nơi hiển thị tất cả phòng người dùng tham gia bằng kiểu thẻ phòng đã có. Trang tải hết các trang API có `hasMore`; mỗi thẻ mở đúng trang chi tiết phòng. Route `/rooms` không còn chuyển hướng tự động sang phòng đầu tiên.
- **Kiểm tra:** ESLint các file sửa đổi pass. `next build` biên dịch thành công nhưng kiểm tra type dừng ở lỗi có sẵn `src/lib/utils.ts:1` (`Cannot find module 'cn'`); `tsc --noEmit` gặp cùng lỗi. `npm exec eslint` ban đầu không nhận `.eslintrc.json` do ESLint 9 mặc định flat config; chạy với `ESLINT_USE_FLAT_CONFIG=false` pass.
- **Quyết định:** không có; không đổi giao diện thẻ phòng hiện tại.
- **Lệch khỏi tài liệu:** không.
- **Commit:** chưa commit.

## 2026-10-17 — Tìm và mời thành viên theo email/username

- **Đã xong:** Thêm API tìm user cho HOST theo tiền tố email/username, giới hạn 10 kết quả và loại thành viên hiện tại; modal mời tìm sau 300 ms, cho chọn kết quả rồi thêm user đã chọn ngay bằng endpoint thành viên hiện có.
- **Quyết định:** theo xác nhận của user, chọn người sẽ thêm vào phòng ngay, không tạo lời mời chờ chấp nhận.
- **Tài liệu:** cập nhật `docs/api/endpoint.md`.
- **Kiểm tra:** backend `rooms.service.spec.ts` 50/50 pass; `npm run build` pass; backend lint pass với 2 warning có sẵn ở `meeting.gateway.ts`. Frontend lint các file sửa đổi pass. Frontend type-check còn dừng ở lỗi sẵn có `src/lib/utils.ts:1` (`Cannot find module 'cn'`). Backend dependencies được khôi phục từ lockfile để chạy test.
- **Lệch khỏi tài liệu:** không.
- **Commit:** chưa commit.

## 2026-10-18 — Ghim nội dung trong meeting (chỉ phía người dùng)

- **Đã xong:** Thêm ghim/bỏ ghim camera người tham gia, màn hình đang share và whiteboard. Nội dung ghim hiển thị ở vùng chính; lựa chọn được lưu trong React state trên client hiện tại, không gửi backend. Preview demo cũng hỗ trợ ghim tile người tham gia.
- **Kiểm tra:** ESLint cho `MeetingWorkspace.tsx` và `VideoRail.tsx` pass; `git diff --check` pass. `npm run build` bị chặn bởi lỗi lint có sẵn tại `RoomOverviewTab.tsx:102` (dấu ngoặc kép JSX chưa escape). `tsc --noEmit` không báo lỗi mới ở code ghim; còn các lỗi sẵn có trong LiveKit dependencies, `EndMeetingModal` và `src/lib/utils.ts`.
- **Quyết định:** một nội dung được ghim tại một thời điểm; ghim local-only theo yêu cầu.
- **Lệch khỏi tài liệu:** không thay đổi backend/realtime contract.
- **Commit:** chưa commit.

## 2026-10-22 — Nhúng Excalidraw vào meeting (local, chưa đồng bộ)

- **Nhánh:** `feature/whiteboard` tạo từ `main` (`afdbd2e`).
- **Phạm vi (user chốt 2026-10-22):** chỉ thay bảng vẽ giả bằng Excalidraw thật, chạy local; chưa đồng bộ, chưa lưu, không đụng backend / realtime contract. Đồng bộ + nền socket + lưu Redis/Mongo để task sau. Thiết kế ngắn trong chat, user duyệt, không spec (phạm vi chỉ còn thay 1 component frontend).
- **Đã xong:**
  - Thêm dependency `@excalidraw/excalidraw` `^0.18.1` (bản mới nhất, peer React 17–19) — user đồng ý.
  - `WhiteboardCanvas.tsx`: bỏ sơ đồ / con trỏ / zoom giả; render `Excalidraw` qua `next/dynamic` `ssr: false` + `@excalidraw/excalidraw/index.css` (cách README Excalidraw hướng dẫn cho Next.js); `theme` theo dark/light của meeting; thêm prop `hidden`.
  - `MeetingWorkspace.tsx` (bản LiveKit + bản preview): luôn render bảng vẽ, ẩn bằng `hidden` khi ghim camera / màn hình / người tham gia. Trước đây bảng bị gỡ khỏi cây khi ghim → với bảng thật, bỏ ghim là mất nét vẽ.
  - Xoá `WhiteboardToolbar.tsx`, type `WhiteboardTool`, CSS chỉ mock dùng (`.whiteboard-toolbar`, `.diagram-*`, `.cursor-*`, `.zoom-control`, nền chấm của `.whiteboard`) — grep xác nhận không chỗ nào khác dùng. Excalidraw có sẵn toolbar, zoom, undo/redo.
- **Đọc repo Excalidraw để chuẩn bị bước đồng bộ** (`excalidraw-app/collab/Collab.tsx`, `Portal.tsx`, `packages/excalidraw/data/reconcile.ts`):
  - `reconcileElements` export sẵn: LWW đúng ADR-003 (version cao thắng; hoà → `versionNonce` nhỏ thắng) + giữ element local đang sửa (editing / resizing / newElement) + sắp lại fractional index.
  - Chống echo: nhớ `getSceneVersion()` (tổng version) lần gửi / nhận cuối, `onChange` chỉ gửi khi lớn hơn; chỉ gửi element có `version` > bản đã gửi (map `broadcastedElementVersions`); mỗi 20 s gửi lại toàn scene để tự sửa lệch.
  - Element đã xoá chỉ sync trong 1 ngày (`DELETED_ELEMENT_TIMEOUT`), element vô hình không sync. Con trỏ: `onPointerUpdate` throttle → `updateScene({ collaborators })`.
- **Kiểm tra (chạy thật):**
  - `npm run lint`: chỉ 2 error có sẵn `RoomOverviewTab.tsx:102`. `npm run build`: `Compiled successfully in 81s`, rồi dừng ở bước lint vì đúng lỗi đó. `tsc --noEmit`: 3 lỗi, trùng y baseline chạy trên code gốc (`git stash`) — `EndMeetingModal.tsx(14)`, `MeetingWorkspace.tsx(326)` (`meetingTitle`), `src/lib/utils.ts(1)` (`cn`) → 0 lỗi mới. `git diff --check` sạch.
  - Chrome headless + DevTools Protocol trên `/meeting` (preview, không cần backend; script đồ bỏ ở scratchpad, không vào repo): Excalidraw hiện sau ~2,6–4,6 s từ lúc tải lại (dev) · vẽ hình chữ nhật + mũi tên + chữ "Xin chào nhóm" → hiện đúng trên ảnh chụp · ghim người tham gia → `.whiteboard` `hidden`, `display: none` · bỏ ghim → hiện lại 1012×722, nét vẽ còn nguyên · `studyspace_theme=dark` → `.excalidraw.theme--dark`. Console: 0 exception; chỉ `favicon.ico` 404 và `/auth/refresh` `ERR_CONNECTION_REFUSED` (backend không chạy).
- **Gặp thật:** `langCode="vi-VN"` (có trong thiết kế đã duyệt) không có tác dụng — Excalidraw 0.18.1 chỉ bật ngôn ngữ dịch ≥ 85% (`VT=85` trong bundle), tiếng Việt mới 49% → giao diện Excalidraw giữ tiếng Anh. Đã bỏ prop, ghi chú lý do trong code.
- **npm audit:** 9 → 22 cảnh báo; 13 mới đều là phụ thuộc bắc cầu của Excalidraw (`nanoid`, `sass`→`chokidar`, `@excalidraw/mermaid-to-excalidraw`→`mermaid` / `katex` / `langium` / `chevrotain` / `lodash-es`). 0.18.1 là bản mới nhất → không nâng được; chưa xử lý.
- **Không kiểm trên trình duyệt:** trang cuộc gọi thật `/meetings/:id` (cần backend + LiveKit + đăng nhập) — đoạn sửa ở đó giống hệt bản preview, mới qua lint / type.
- **Lệch khỏi tài liệu:** không đổi backend / realtime contract. Ghi chú `docs/task/whiteboard/add_exacaldraw.md` ("đã npm install") trước đó không đúng — package chưa có trong `package.json` lẫn `node_modules`; đã sửa ghi chú.
- **Mâu thuẫn tài liệu phát hiện, chưa xử lý (để bước đồng bộ quyết):**
  1. `whiteboard.md` §6 có quyền `DRAW_WHITEBOARD` / `DELETE_OTHERS_ELEMENT` / `CLEAR_BOARD`; `role.md` + `shared/permissions.ts`: MEMBER làm được hết → chỉ cần là thành viên.
  2. PROJECT_CONTEXT §10, §19.2 "`lww-merge` ở `shared/`, client và server dùng chung một bản"; nhưng frontend / backend là 2 project npm độc lập (ADR-021), frontend không import được `backend/src/shared`.
  3. `whiteboard.md` §3 chống echo bằng cờ `isApplyingRemote`; Excalidraw chính thức so `getSceneVersion`.
- **Commit:** chưa — chờ user.
- **Task sau cần biết:** bước đồng bộ cần nền socket trước (JWT handshake, `meeting:join` kiểm thành viên, publisher envelope) — gateway `/meeting` hiện chỉ ghi log; frontend chưa có `socket.io-client`. `WhiteboardCanvas` chưa giữ `excalidrawAPI` / `onChange` — thêm khi làm đồng bộ.

## 2026-10-22 — Frontend dùng chung `backend/src/shared` qua alias `@shared/*` (ADR-024)

- **Vì sao:** user tạo `infrastructure/share` để làm chỗ code dùng chung, hỏi nên để gì trong đó. Thư mục ngoài `backend/` không vào được container backend (build `context: ./backend`, chỉ mount `./backend/src`) → user chọn hướng giữ nguồn ở `backend/src/shared`, frontend import qua alias. Giải quyết mâu thuẫn số 2 ghi ở mục trên (phần "dùng chung được không"; việc `lww-merge` để bước đồng bộ).
- **Đã xong:** `frontend/tsconfig.json` thêm `"@shared/*": ["../backend/src/shared/*"]`; `frontend/next.config.ts` thêm `webpack` → `resolve.extensionAlias` `.js → [.ts, .js]`. Xoá `infrastructure/share` (rỗng). ADR-024. Backend, Docker không đổi.
- **Nên đưa vào shared (trả lời user, chưa làm):** enum (`RoomRole`, `RoomStatus`, `MeetingStatus`, `EndReason`…), bảng quyền `ROOM_PERMISSIONS` + `can()` (đã có); tên event + envelope realtime §9, luật LWW chỉ đọc `id / version / versionNonce / isDeleted`, hằng giới hạn (5.000 element, cỡ payload…) — thêm khi làm đồng bộ. Không đưa schema Mongoose, DTO class-validator, code NestJS / React.
- **Kiểm tra (chạy thật, trang đồ bỏ `src/app/shared-check/page.tsx` import `@shared/enums` + `@shared/permissions`, đã xoá):**
  - Chỉ thêm alias tsconfig: `tsc --noEmit` hiểu (vẫn đúng 3 lỗi có sẵn) nhưng `next build --no-lint` **fail** `../backend/src/shared/permissions.ts — Module not found: Can't resolve './enums.js'` → webpack không tự đổi `.js` sang `.ts`.
  - Thêm `extensionAlias`: `next build --no-lint` → `Compiled successfully in 92s`, rồi dừng ở bước kiểm type vì lỗi có sẵn `EndMeetingModal.tsx:14`. `next dev`: `GET /shared-check 200`, HTML có `{"host":true,"member":false}` — khớp bảng quyền backend. Chạy lại script Chrome headless trên `/meeting`: Excalidraw vẽ / ẩn khi ghim / giữ nét / theme tối như trước, console chỉ favicon 404 + `/auth/refresh` (backend tắt).
- **Chưa làm (cần user quyết riêng):** chuyển frontend sang dùng `@shared` — `types/backend.ts` đang viết lại `RoomRole`, ~15 chỗ gõ chuỗi `"HOST"` / `"ACTIVE"` / `AUTO_EMPTY`. Lưu ý (đã thử bằng `tsc --strict`): so sánh `role === "HOST"` với `role: RoomRole` vẫn hợp lệ; nhưng **gán** chuỗi vào kiểu enum lỗi `TS2322: Type '"HOST"' is not assignable to type 'RoomRole'` → chỗ nào tạo giá trị (mock data, khai báo kiểu response) phải dùng `RoomRole.HOST`.
- **Lệch khỏi tài liệu:** PROJECT_CONTEXT §19.2 ghi `shared/` (không nói vị trí) — vị trí thật `backend/src/shared` theo ADR-024.
- **Commit:** chưa — chờ user.

## 2026-10-25 — Bỏ lockfile thừa (chỉ dùng npm, ADR-021)

- **Đã xong:** xoá `package-lock.json` ở gốc repo (sinh do `npm install` chạy nhầm ở gốc trong commit `e8d84c8`; `package.json` gốc không có dependency, gốc không có `node_modules`) và `frontend/pnpm-lock.yaml`; bỏ dòng `"npm:pnpm"` trong `frontend/.mise.toml` để không sinh lại lock pnpm.
- **Kiểm tra (chạy thật):** `npm run build` (frontend) không còn cảnh báo "multiple lockfiles / inferred your workspace root"; build vẫn dừng ở lỗi có sẵn `RoomOverviewTab.tsx:102` (chưa sửa, chờ user duyệt). Không thứ gì đọc 2 file đã xoá: CI chỉ `echo`/`ls`, Docker chỉ build `backend/`.
- **Lệch khỏi tài liệu:** không.
- **Commit:** chưa — chờ user.

## 2026-10-25 — Sửa lỗi build frontend

- **Đã xong:** `EndMeetingModal` khai báo prop `meetingTitle?: string` (component đã dùng, `MeetingWorkspace` đã truyền, chỉ thiếu trong interface); xoá `src/lib/utils.ts` (import package `cn` đã gỡ, không file nào dùng); `RoomOverviewTab.tsx:102` bỏ dấu `"` chưa escape (user sửa).
- **Kiểm tra (chạy thật):** `tsc --noEmit` 0 lỗi; `npm run build` exit 0, 14 trang.
- **Lệch khỏi tài liệu:** không.
- **Commit:** chưa — chờ user.

## 2026-10-25 — Test `searchUsers` khớp cách tìm theo tiền tố

- **Đã xong:** 2 test `searchUsers` trong `rooms.service.spec.ts` (thêm ở `afdbd2e`) mong đợi regex "chứa chuỗi" (`/dent@exam/i`, `/s\.t/i`), trong khi code và `docs/api/endpoint.md` tìm theo tiền tố (`^`). User chốt **tiền tố** → sửa test: input `stud` → `/^stud/i`, `s.t` → `/^s\.t/i`, đổi tên test "khi tìm giữa chuỗi" → "khi tìm theo tiền tố". Không đổi code service.
- **Kiểm tra (chạy thật):** tạm bỏ `^` trong service → 2 test fail đúng chỗ regex (chứng minh test bắt được nếu ai đổi về "chứa chuỗi"); khôi phục → backend `vitest run` 8 file, 143/143 pass.
- **Lệch khỏi tài liệu:** không.
- **Commit:** chưa — chờ user.

## 2026-10-27 — Backend Chat text, ảnh và file đính kèm

- **Đã xong:** Chat có lịch sử REST theo cursor; gửi text/file qua `chat:send`; upload/download trực tiếp qua presigned URL S3-compatible. Backend kiểm tra JWT, quyền Room/Meeting, MIME + phần mở rộng + dung lượng (tối đa 20 MiB), xác nhận upload bằng `HeadObject`, và chỉ trả metadata qua Socket.IO. Metadata `File` có trạng thái `PENDING`/`READY`; file chưa `READY` không thể gửi hoặc tải.
- **Realtime/stateless:** namespace `/meeting` xác thực JWT ngay tại handshake; `room:subscribe` kiểm membership. Event dùng Redis `INCR` và Redis Adapter; publisher tập trung phát envelope. Khi rời/kick/giải tán Room, các socket được thu hồi trên mọi instance.
- **Object Storage (cấu hình tại thời điểm hoàn thành task; đã thay bằng Amazon S3 ở entry kế tiếp):** thêm adapter S3-compatible, MinIO cho dev (Compose, cổng 9000/9001) và hỗ trợ cấu hình R2/S3. Bucket private; URL PUT 5 phút, GET 15 phút; nội dung file không đi qua RAM/ổ đĩa Backend. Không lưu credentials trong source; cấu hình trong `.env`.
- **Tài liệu:** cập nhật endpoint Chat, schema File, PROJECT_CONTEXT, ADR-025 và hướng dẫn MinIO/R2 ở `docs/api/endpoint.md`.
- **Kiểm tra (chạy thật):** `npm run build` pass; `npm run lint` pass; `npm test` pass 13 file / 171 test; `docker compose config --quiet` pass với env test tạm (đã xoá). `npm audit --omit=dev` còn báo 5 high ở các dependency sẵn có `body-parser`, `multer`/Nest và `zod`; không nâng phiên bản ngoài scope.
- **Cấu hình lúc đó (đã hết hiệu lực sau ADR-026):** tạo `infrastructure/.env.minio` từ file `.example`, đặt credentials trùng với `backend/.env`, tạo bucket private và bật CORS cho origin Frontend.
- **Lệch khỏi tài liệu:** thêm giới hạn 20 MiB/allowlist MIME và trạng thái `READY` là quyết định kỹ thuật phát sinh, ghi tại ADR-025.
- **Commit:** chưa — chờ user.

## 2026-10-27 — Chuyển Chat file storage sang Amazon S3

- **Đã xong:** Adapter dùng AWS SDK v3 với `AWS_REGION`, `S3_BUCKET` và credential provider chain mặc định; tiếp tục hỗ trợ presigned PUT/GET và kiểm tra upload bằng `HeadObject`. MongoDB chỉ lưu metadata/object key, không lưu URL.
- **Đã bỏ:** service/image/volume MinIO trong Docker Compose, endpoint nội bộ và cấu hình credentials MinIO; xóa file cấu hình MinIO mẫu. Không xóa bucket hoặc object storage data.
- **Cấu hình còn thiếu theo AWS account:** tên bucket và region thật chưa được cung cấp, nên vẫn là placeholder trong `.env.example`. Production nên cấp IAM Role/Task Role; Compose local truyền credentials từ root `.env` chỉ vào Backend.
- **Tài liệu:** cập nhật hướng dẫn AWS S3, IAM least privilege, bucket CORS và lưu ý object cũ trong MinIO không tự migrate; ADR-026 supersedes ADR-025.
- **Kiểm tra:** `npm run build`, `npm run lint`, `npm test` (13 file/171 test), `docker compose config --quiet` và `git diff --check` đều pass.
- **Commit:** chưa — chờ user.

## 2026-10-30 — Kết nối Chat hiện có vào Frontend

- **Đã làm:** Thay dữ liệu giả ở Room Chat và Meeting Chat bằng lịch sử qua `GET /rooms/:roomId/messages` và luồng Socket.IO `/meeting` (`room:subscribe`, `chat:send`, `chat:new`). Chat họp chỉ hiển thị tin của meeting hiện tại; tin vẫn lưu theo Room. Thêm trạng thái kết nối/lỗi và chặn gửi khi socket chưa kết nối.
- **Dependency:** thêm `socket.io-client` vào frontend (đã được user duyệt).
- **Tài liệu:** endpoint đã có trong `docs/api/endpoint.md`; không đổi API/backend contract.
- **Kiểm tra:** ESLint các file frontend sửa đổi pass; `git diff --check` pass. `npm run build` biên dịch JS thành công nhưng dừng ở type-check của dependency có sẵn `@livekit/components-core/src/components/chat.ts:141` (`Uint8Array<ArrayBufferLike>` không tương thích `BlobPart`); `tsc --noEmit` cũng báo thêm lỗi trong các file nguồn LiveKit khác, không báo lỗi từ file chat vừa sửa. Chưa xác minh gửi/nhận trên trình duyệt với backend chạy thật.
- **Lệch khỏi tài liệu:** không.
- **Commit:** chưa — chờ user.

## 2026-10-30 — Sửa Socket.IO trả 404 ở frontend

- **Nguyên nhân:** `RedisIoAdapter` được khởi tạo không truyền Nest app. `IoAdapter` không có HTTP server để gắn Socket.IO vào; gateway đã đăng ký nhưng `/socket.io` trên cổng 3001 trả `404`.
- **Đã sửa:** khởi tạo `new RedisIoAdapter(app)` để Socket.IO dùng HTTP server của Nest.
- **Kiểm tra:** `docker compose up -d --build backend` dựng lại và khởi động container; Socket.IO client dùng WebSocket tới `/meeting` nhận lỗi `Thiếu access token` từ middleware xác thực (chứng minh kết nối đã tới namespace, không còn lỗi handshake/404); `npm run build` backend pass; gateway tests 4/4 pass.
- **Commit:** chưa — chờ user.

## 2026-10-30 — Thêm gửi file và hình ảnh trong Chat

- **Đã làm:** thêm nút đính kèm ở Room Chat và Meeting Chat; frontend xác thực MIME/dung lượng tối đa 20 MiB, xin presigned URL, PUT trực tiếp lên S3, gọi complete rồi gửi `fileId` qua `chat:send`. Tệp trong cuộc họp mang `meetingId`; chat hiển thị thumbnail ảnh và nút mở/tải file qua download URL có kiểm tra quyền.
- **Tài liệu:** dùng lại upload/download API và giới hạn đã ghi trong `docs/api/endpoint.md`; không đổi backend.
- **Kiểm tra:** `npm run lint` pass, không warning/error ESLint; `git diff --check` pass. `npm run build` biên dịch thành công nhưng dừng ở lỗi type-check có sẵn trong `@livekit/components-core/src/components/chat.ts:141` (`Uint8Array<ArrayBufferLike>` không tương thích `BlobPart`); không có chẩn đoán từ file chat vừa sửa. Chưa kiểm thử upload thực trên trình duyệt/S3.
- **Lệch khỏi tài liệu:** không.
- **Commit:** chưa — chờ user.

## 2026-10-30 — Dùng backend/.env cho AWS credentials trong Compose

- **Đã sửa:** xoá các biến AWS được nội suy từ `.env` gốc ở `docker-compose.yml`. Backend dùng `env_file: ./backend/.env` thống nhất cho AWS credentials, region và bucket; không còn giá trị rỗng từ Compose override credentials.
- **Kiểm tra:** `docker compose config --quiet` và `git diff --check` pass. Đã recreate `backend`; kiểm tra chỉ sự hiện diện (không đọc/in giá trị) xác nhận access key, secret key, region và bucket đã vào container; `Nest application successfully started`, Redis kết nối.
- **Commit:** chưa — chờ user.



## 2026-10-27 — Khôi phục ADR-023: access token chỉ giữ trong memory (branch `fix/localstorage`)

- **Vì sao:** commit `afdbd2e` (merge giao diện mới) đưa access token trở lại `localStorage` — trái ADR-023 / PROJECT_CONTEXT §5. Thêm nhánh dự phòng: `/auth/refresh` thất bại → lấy token cũ trong `localStorage` gọi `/auth/me` → **đăng xuất rồi F5 vẫn còn đăng nhập** (token đã thu hồi refresh vẫn dùng tới khi hết hạn 15 phút).
- **Đã xong:**
  - `context/auth.context.tsx`: bỏ mọi đọc / ghi `localStorage` và nhánh dự phòng `/auth/me`; tải trang chỉ gọi `/auth/refresh` như ADR-023. Giữ cải tiến của `afdbd2e`: `export` kiểu, gộp message lỗi dạng mảng, `if (!expiresAt) return`. Đưa lại comment giải thích ADR.
  - `app/auth/callback/page.tsx`: bỏ đoạn đọc `?token=` (backend không còn gửi token lên query từ ADR-023).
  - `features/room|meeting/services/*.service.ts`: xoá `getToken()` đọc `localStorage` và object `roomService` / `meetingService` (không component nào gọi), giữ hàm đổi dữ liệu (`mapBackendMember`, `mapBackendRoom`, `mapBackendMeeting`, `getInitials`…). Xoá `features/dashboard/services/dashboard.service.ts` (chỉ có object không ai dùng) + dòng export trong `index.ts`. Component lấy token từ `useAuth()` như trước.
  - `localStorage` còn lại duy nhất: theme sáng / tối (`ThemeContext`), không phải dữ liệu đăng nhập.
- **Kiểm tra (chạy thật):** script Chrome headless + DevTools Protocol (đồ bỏ ở scratchpad, không vào repo), backend Docker thật, đăng nhập qua form:
  - Trước khi sửa: 3 FAIL — có `accessToken` trong `localStorage` sau đăng nhập và sau F5; đăng xuất (`POST /auth/logout`) rồi F5 vẫn ở `/dashboard`.
  - Sau khi sửa: 5/5 PASS — đăng nhập vào `/dashboard`, `localStorage` không có token (cả sau F5), F5 vẫn đăng nhập, đăng xuất rồi F5 → `/login`.
  - `tsc --noEmit` 0 lỗi; `npm run build` exit 0, 14 trang.
- **Chưa kiểm:** đăng nhập Google (cần credential thật).
- **Lệch khỏi tài liệu:** không — code quay về đúng ADR-023.
- **Commit:** chưa — chờ user.

## 2026-10-27 — Frontend chạy trong Docker Compose (branch `chore/fe-docker`, ADR-016 mở rộng)

- **Vì sao:** trước phải chạy 2 thao tác (Docker cho backend, `npm run dev` cho frontend). Đề cương §5.10, §7: Frontend cũng được đóng gói, quản lý bằng Docker. User chọn chế độ dev (hot reload); bản production để task deploy.
- **Đã xong:** `frontend/Dockerfile` (`node:22-alpine`, `npm ci`, `npm run dev`), `frontend/.dockerignore` (`node_modules`, `.next`, `.git`, `*.log`); service `frontend` trong `docker-compose.yml` (user thêm): cổng 3000, `WATCHPACK_POLLING=true`, mount `./frontend/src` và `./backend/src/shared:ro` (alias `@shared`, ADR-024), `depends_on: backend`. ADR-016 viết đủ nội dung (trước chỉ có tiêu đề) + mở rộng sang frontend. README rút còn 2 bước.
- **Kiểm tra (chạy thật):**
  - `docker compose up -d --build` → 5 container Up; frontend `Ready in 10.3s`; backend `Found 0 errors`, started.
  - Lần đầu: mongo bị đánh `unhealthy` (healthcheck `mongosh` quá 5 s) khi máy đang build 2 image — mongo vẫn chạy (log slow query), đợi hết tải thì `healthy`, `up` lại được. Chưa đổi healthcheck.
  - CPU lúc khởi động: backend 340–488 %, frontend 160 % (compile); chạy ổn: ~6 % mỗi container. VM Docker có 3,3 GB RAM.
  - `/`, `/login`, `/dashboard`, `/rooms` → 200 (lần đầu 5–27 s); `/meetings/[id]` → 200, lần đầu 139 s (compile 118 s, 5.574 module), lần 2 → 4 s.
  - Script Chrome headless ADR-023 trên frontend trong container: 5/5 PASS (đăng nhập, không token trong `localStorage`, F5 còn đăng nhập, đăng xuất + F5 → `/login`) → trình duyệt gọi được backend, cookie refresh chạy.
  - Hot reload: sửa `<h1>` trong `LoginForm.tsx` → trang `/login` có nội dung mới sau ~25 s (compile 19,4 s); đã hoàn tác.
- **Lệch khỏi tài liệu:** không. `CLAUDE.md` (mục Lệnh + ghi chú ADR-016) đã cập nhật theo yêu cầu user: một lệnh compose cho cả hệ thống; lệnh native chỉ cho test / debug.
- **Commit:** chưa — chờ user.

## 2026-10-30 — Hiển thị xem trước ảnh đính kèm

- **Đã sửa:** ảnh có thẻ xem trước inline với trạng thái đang tải/lỗi, tên và dung lượng; bấm ảnh để mở, nút tải riêng. Các file khác giữ thẻ file hiện có.
- **Kiểm tra:** `npm run lint` frontend pass, không warning/error ESLint; `git diff --check` pass.
- **Quyết định:** dùng presigned download URL hiện có; không thêm API/dependency.
- **Lệch khỏi tài liệu:** không.
- **Commit:** chưa — chờ user.

## 2026-10-30 — Xem trước ảnh trước khi gửi chat

- **Đã sửa:** sau khi chọn ảnh, khung soạn thảo hiển thị thumbnail cùng tên/dung lượng trước khi upload; bỏ/chọn ảnh khác sẽ giải phóng URL preview cũ. File thường tiếp tục hiển thị dạng tên/dung lượng.
- **Kiểm tra:** `npm run lint` frontend pass, không warning/error ESLint; `git diff --check` pass.
- **Quyết định:** preview dùng object URL cục bộ; không upload ảnh cho tới khi bấm Gửi.
- **Lệch khỏi tài liệu:** không.

## 2026-11-02 — small_task #2 phần A: bỏ dữ liệu gắn cứng ở frontend (branch `feature/user-api-real-data`)

- **Phạm vi:** `docs/task/small_task.md` (#1 API người dùng, #2 dữ liệu gắn cứng) tách 4 phần, user chốt làm A trước: A = bỏ dữ liệu giả ở chỗ backend đã có dữ liệu + route / file giả (chỉ frontend); B = `GET/PATCH /users/me` + đổi mật khẩu; C = API thống kê theo user, email + online của thành viên; D = quên mật khẩu + OTP email (architectural, cần dependency + SMTP, `[phát sinh kỹ thuật]`).
- **Quyết định (user chốt):** ô chưa có dữ liệu thật hiện "—" / "Chưa có dữ liệu", giữ bố cục để B / C đổ dữ liệu vào; bỏ số giả và câu so sánh bịa.
- **Đã xong:**
  - Dashboard: "Cuộc họp" / "Thời gian học" → "—"; bỏ "4 giờ học tuần này", "+12% so với tuần trước"; "Cuộc họp sắp tới" bỏ `mockData` → "Chưa có dữ liệu"; bỏ điều hướng tới `sprint-review-05` / `software-engineering`.
  - Profile: số phòng lấy thật từ `GET /rooms` (`n` hoặc `n+` khi `hasMore`); cuộc họp / giờ học → "—"; "Sinh viên · Đang hoạt động" → `@username`; "Tài khoản sinh viên đã xác minh · Thành viên từ ngày 02/06/2026" → "Ngày tham gia · Chưa có dữ liệu".
  - Room: `mapBackendMember` bỏ email bịa `xxxxxx@member`, bỏ `online: true` mặc định, bỏ ngày `02/06/2026`; `RoomMember.online` thành tùy chọn (không biết → "—"); `MembersTab` bỏ 5 thành viên giả và "x đang trực tuyến"; `MeetingsTab` / `RoomOverviewTab` bỏ fallback `mockMeetings`; mã phòng giả `STUDY-6X2P` → "—" (`RoomView`, `RoomOverviewTab`, `InviteDialog`); `RoomView` bỏ `roomId` mặc định, state khởi tạo không còn tên / mô tả mẫu, `role` mặc định `member` (trước là `owner` → nút chủ phòng hiện thoáng qua với thành viên khi đang tải); nhánh dự phòng tới `sprint-review-05` → báo lỗi.
  - Meeting: bỏ màn preview giả (~150 dòng, `mockParticipants`) và `meetingId` mặc định; chưa đăng nhập → `/login?returnUrl=…` (như `/join`); id sai → "Không tìm thấy buổi học".
  - Xoá: route `/room`, `/meeting`; `src/App.tsx` + 7 wrapper trong `components/` chỉ `App.tsx` dùng; `features/whiteboard/services/whiteboard.service.ts`; `data/mockData.ts`.
- **Kiểm tra (chạy thật):** script Chrome headless (đồ bỏ ở scratchpad), frontend trong container, backend Docker, user + phòng thật; tìm chuỗi giả ("8.5h", "+12%", "An Nguyễn", "Minh Anh", "@member", "02/06/2026", "đã xác minh", "example.com", "sprint-review"…).
  - Trước khi sửa: 5 FAIL (dashboard, profile, tab Thành viên, meeting id sai hiện màn giả "Minh Anh, Quang Huy", chưa đăng nhập không về `/login`).
  - Sau khi sửa: 7/7 PASS.
  - `npm run build` exit 0, 12 trang (bỏ `/room`, `/meeting`); `tsc --noEmit` 0 lỗi (sau build — `.next/types` cũ còn trỏ route đã xoá); `next lint` sạch.
- **Đánh đổi:** không còn trang thử Excalidraw không cần backend (`/meeting` preview) — muốn thử whiteboard phải vào meeting thật.
- **Gặp khi chạy:** container `frontend-dev` dừng 2 lần trong lúc làm (1 lần mã 255 sau khi Docker Desktop khởi động lại, kèm `EIO` đọc thư mục mount; 1 lần mã 0 giữa lúc compile). Service `frontend` thiếu `restart: unless-stopped` (4 service khác có) → không tự lên lại. Chưa sửa, chờ user.
- **Chưa làm (để phần sau):** chat giả (module chat); `account.service` mock + form đổi tên không gọi API (B); `src/imports/pasted_text/*.md`, `src/index.css` thừa; component preview không còn dùng (`MeetingControls`, `MeetingHeader`, `ParticipantPanel`, `VideoRail` bản không-live) vẫn export trong `features/meeting/index.ts`.
- **Lệch khỏi tài liệu:** không.
- **Commit:** `b12366a`.

## 2026-11-02 — small_task #1 phần B: thông tin tài khoản, đổi tên, đổi mật khẩu (branch `feature/user-api-real-data`, ADR-027)

- **Quyết định (user chốt):** tài khoản chỉ dùng Google được đặt mật khẩu lần đầu không cần mật khẩu cũ (thêm `local` vào `providers`); đổi mật khẩu thì thu hồi mọi phiên khác, giữ phiên hiện tại → endpoint ở `POST /auth/password` (cookie `Path=/auth`). ADR-027 (lúc viết là ADR-025, đổi số khi merge vì main đã có ADR-025/026 của module chat).
- **Backend:**
  - `UsersController` mới: `GET /users/me`, `PATCH /users/me { displayName }` (`UpdateProfileDto`: trim, 1–20 ký tự như đăng ký). `UsersModule` import `PassportModule` (như `RoomsModule`).
  - `UsersService`: `toProfile` (map `_id → id`, `hasPassword`, `createdAt`), `updateDisplayName`, `findByIdWithPassword`, `setPassword` (`$set password` + `$addToSet providers: local`).
  - `AuthService.changePassword` + `ChangePasswordDto`; `POST /auth/password` → `204`; sai / thiếu mật khẩu hiện tại → `400`.
  - **Sửa lỗi có sẵn:** `GET /auth/me` trả nguyên document Mongo (`_id`, `__v`, `updatedAt`, `lastLoginAt`) — vi phạm ràng buộc 2 → giờ trả `toProfile`.
- **Frontend:** `src/services/user.service.ts` (`getMyProfile`, `updateMyProfile`, `changePassword` — dùng `request` có `credentials: 'include'`); type `MyProfile`; `AuthContext.updateUser` (đổi tên xong menu đổi ngay); Profile: ngày tham gia thật, form đổi tên gọi API + báo lỗi; Settings: mục "Đổi mật khẩu" / "Đặt mật khẩu" (ẩn ô mật khẩu cũ khi `hasPassword = false`), bỏ nhãn giả "Đã xác minh" (phần A sót vì script tìm chữ thường), nút "Chỉnh sửa" mở `/profile`. Xoá `features/account/services/account.service.ts` (mock "An Nguyễn") và `features/account/types.ts` (không ai dùng).
- **Kiểm tra (chạy thật):**
  - TDD: viết 11 test trước (`auth.service.spec.ts` 6 test `changePassword`, `users.service.spec.ts` mới 5 test) → 11 FAIL (`is not a function`) → code → backend `vitest run` 9 file, **154/154** pass; `nest build` exit 0.
  - curl, 2 phiên (2 cookie) cùng user: `/users/me` + `/auth/me` có `id`, không `_id`; PATCH tên toàn dấu cách / 21 ký tự → 400; đổi MK thiếu / sai MK cũ / MK mới 3 ký tự → 400; không token → 401; đúng → 204; refresh phiên kia → **401**, phiên hiện tại → 200; login MK cũ → 401, MK mới → 201.
  - Node (UTF-8): tên "  Tên mới  " lưu "Tên mới". Tài khoản Google (dùng `mongosh` bỏ `password`, `providers: ['google']`): `hasPassword=false`, login bằng mật khẩu → 401; đặt MK không gửi MK cũ → 204, `providers=['google','local']`, login MK mới được; đổi lần 2 không gửi MK cũ → 400.
  - Chrome headless (đồ bỏ ở scratchpad), frontend trong container: 11/11 PASS — ngày tham gia đúng ngày tạo, lưu tên → "Đã lưu thay đổi", tên hiện ngay ở menu, F5 giữ tên mới; Settings không còn "Đã xác minh"; nhập lại không khớp / sai MK hiện tại báo lỗi; đổi đúng → "Đã cập nhật mật khẩu"; F5 vẫn đăng nhập; đăng nhập lại bằng MK mới được. (Lần chạy đầu 1 FAIL ở bước "không khớp" — script bấm quá sớm; chạy riêng bước đó và chạy lại toàn bộ với user mới đều PASS.)
  - Frontend `tsc` 0 lỗi, `next lint` sạch, `npm run build` exit 0.
- **Gặp khi chạy (chưa sửa, chờ user):**
  1. **Container frontend chết vì hết RAM:** `dmesg` VM Docker: `Out of memory: Killed process … (next-server (v1)) anon-rss:2012596kB` — Next dev ~2 GB khi compile trang meeting (5.500+ module), VM Docker chỉ 3,3 GB. Container thoát mã 0, thiếu `restart: unless-stopped` nên không tự lên.
  2. **Backend không hot reload trong Docker trên Windows:** sửa `backend/src` → container có file mới nhưng `nest start --watch` không biết (bind mount không báo sự kiện) → phải `docker compose restart backend`. README / ADR-016 đang ghi "tự reload" — sai với backend.
- **Lệch khỏi tài liệu:** không (endpoint.md + ADR-027 đã cập nhật).
- **Commit:** chưa — chờ user.

## 2026-11-02 — Merge `origin/main` vào `feature/user-api-real-data` (9 file conflict)

- **Bối cảnh:** main có 6 commit của An (27–30/10): module chat (REST + upload S3 + Socket.IO), `RealtimePublisher`, sửa UI, và **đổi tên hiển thị `PATCH /auth/me`** — trùng phần B (`PATCH /users/me`).
- **Quyết định (user chốt):** phần trùng ưu tiên bản của An. Đã làm:
  - Giữ `PATCH /auth/me`, `AuthService.updateProfile`, `UsersService.updateDisplayName` (trả document), `auth.context.updateDisplayName`, logic lưu tên trong `ProfileView` của An.
  - Bỏ của phần B: `UsersController` (`GET` / `PATCH /users/me`), `users/dto/update-profile.dto.ts`, `AuthContext.updateUser`, `updateMyProfile`; `users.module.ts` về như cũ.
  - Giữ của phần B (An không làm): `GET /auth/me` trả `toProfile` (sửa lỗi `_id` / `__v`), `POST /auth/password`, mục đổi mật khẩu trong Settings. `getMyProfile` (ngày tham gia, `hasPassword`) giờ gọi `GET /auth/me`.
  - `ProfileView`: logic lưu của An + dữ liệu thật của phần A / B (số phòng, ngày tham gia, `@username`, "—"); bản của An còn `3` / `12` / `8.5h` / "Sinh viên · Đang hoạt động".
  - `MeetingWorkspace`: giữ props chat của An ở bản live; bỏ màn preview (An có sửa props chat cho cả bản preview, nhưng phần A đã bỏ màn này).
  - ADR của phần B đổi số **ADR-025 → ADR-027** (main đã có ADR-025, 026 cho S3); `endpoint.md` bỏ mục Users, mô tả Profile ở `GET /auth/me`.
  - `users.service.spec.ts` (cả hai cùng tạo): giữ nguyên test `updateDisplayName` của An + test `toProfile`, `setPassword`; `auth.service.spec.ts`: gộp mock của hai bên.
- **Gặp khi chạy:** `nest build` lỗi `Cannot find module '@aws-sdk/s3-request-presigner'` — `package.json` của main đã khai báo, chỉ `node_modules` máy chưa cài → `npm ci` theo lockfile, không thêm dependency. Image Docker backend cũng phải `--build` lại vì có dependency mới.
- **Commit:** chưa — chờ user.

## 2026-11-03 — Whiteboard: Task 0 (thiết kế + spec đồng bộ realtime, branch `feature/whiteboard`)

- **Xong:** spec `docs/task/whiteboard/whiteboard_sync_spec.md` — phần lõi: `meeting:join` / `meeting:leave` / `wb:ops` / `wb:pointer`, live state Redis Hash + Lua `wb-apply`, lưu Mongo `SET NX PX 15000` + bản cuối ở `endMeeting`, client throttle 50 ms + `reconcileElements`, đo độ trễ `tests/load/wb-latency.mjs`.
- **Sửa tài liệu:** `whiteboard.md` §6 — bỏ 3 quyền `DRAW_WHITEBOARD` / `DELETE_OTHERS_ELEMENT` / `CLEAR_BOARD`; mọi thành viên vẽ / xoá / clear (đề cương §5.6, `role.md`); NOTE chia quyền sau này (user chốt 2026-11-02).
- **Quyết định (user chốt 2026-11-02/03):** ưu tiên độ trễ realtime; Lua trước rồi mới phát (cách B); bỏ ring buffer / `wb:resync`; không viết hàm LWW TS ở `shared/`; phạm vi chỉ lõi — xem lại + clone board là spec sau, ảnh trong board là spec riêng. Chi tiết + 4 ADR dự kiến (028–031) ở spec §1, §12 — **chưa ghi vào `decisions.md`** (ghi khi code xong).
- **Đã kiểm khi thiết kế:** mã Excalidraw 0.18.1 (`shouldDiscardRemoteElement` dùng `<`, `reconcileElements` export ở `index.d.ts`, `UIOptions.tools.image`); `excalidraw-room` chỉ relay, không state, không Redis adapter; `excalidraw-app/data/firebase.ts` lưu bằng Firestore `runTransaction` + `reconcileElements`, throttle `{ leading: false }`; node-redis 4.7.1 có `client.eval(script, { keys, arguments })`.
- **Review spec (phiên khác, 2026-11-03) → đã sửa spec, user chốt:**
  1. Cả batch bị 400 vì 1 element sai → element hợp lệ cùng batch mất lặng lẽ (version đã ghi vào map lúc gửi). Toolbar 0.18.1 luôn có `embeddable` (dist/dev/index.js ~12497); `magicframe` chỉ hiện khi có plugin `diagramToCode` (không dùng). → client `aiEnabled={false}` + lọc theo hằng số dùng chung `backend/src/shared/whiteboard.ts`, server vẫn từ chối cả batch (spec §1 câu 11, §6, §9).
  2. `HLEN` đếm cả tombstone → clear vài lần là chạm 5.000. → đếm element còn hiển thị bằng `wb:alive:{id}` trong Lua, trần tổng 20.000, tombstone giữ ở Redis (snapshot cần để người reconnect thấy element đã bị xoá), Mongo chỉ lưu element chưa xoá (spec §1 câu 12, §4, §5).
  3–6. Thêm kịch bản đo nét vẽ tay dài (chỉ đo); ghi điều kiện `services: redis` khi đưa vitest vào CI; thay `/check` (không tồn tại — không có `.claude/commands`) bằng lệnh thật; §13 ghi rõ vì sao op muộn không đè bản đã lưu (seq mới từ 1 → E11000).
- **Plan:** `docs/task/whiteboard/whiteboard_sync_plan.md` — 9 task (1 hằng số + kiểm element · 2 Lua · 3 WhiteboardService · 4 publisher · 5 gateway · 6 meeting + chạy thật backend · 7 frontend + 11 kịch bản 2 trình duyệt · 8 script đo · 9 tài liệu + ADR-028…031). Lúc viết plan đã chạy thử script Lua bằng `redis-cli --eval` trên `redis-dev` (9 ca, key tạm đã xoá — đồ bỏ). Spec §9 chỉnh: không tách file `whiteboard-socket.ts`, hook tự mở socket. Chưa bắt đầu code.
- **Lỗi phát hiện trong tài liệu cũ (sửa khi code xong):** code mẫu guard `lastSeq` + `upsert: true` (§11, `whiteboard.md` §4) ném E11000 khi đã có bản mới hơn; `wb:{meetingId}` String gzip (DB_DESIGN Phần E) mất op khi 2 instance cùng ghi; `whiteboard.md` trỏ tới `realtime.md`, `security.md` — 2 file không tồn tại. Bảng "Code hiện có" đầu file này lỗi thời (gateway đã có auth, đã cài `socket.io-client`).
- **Commit:** `docs: spec và plan đồng bộ whiteboard realtime` (user duyệt commit local từng task 2026-11-03).

## 2026-11-03 — Whiteboard: Task 1 (hằng số dùng chung + kiểm element, branch `feature/whiteboard`)

- **Xong:** `backend/src/shared/whiteboard.ts` (`WB_ELEMENT_TYPES`, `WB_MAX_BATCH_ELEMENTS`, `WB_MAX_BATCH_BYTES`, `WB_MAX_ALIVE_ELEMENTS`, `WB_MAX_TOTAL_ELEMENTS`) và `backend/src/modules/whiteboard/element.validator.ts` (`WbElement`, `isValidElement`, `validateElementsBatch`). Chưa có chỗ nào dùng — Task 2+ mới import.
- **Test:** `npx vitest run src/modules/whiteboard/element.validator.spec.ts` → 32/32 pass. RED trước đó: `Cannot find module './element.validator.js'`. `npm run build` (backend) → exit 0.
- **Lệch plan:** không. Code và test chép nguyên văn từ plan, không sửa.
- **Commit:** `feat: hằng số whiteboard dùng chung và kiểm element` (user duyệt commit local từng task 2026-11-03).

## 2026-11-03 — Whiteboard: Task 2 (script Lua wb-apply, branch `feature/whiteboard`)

- **Xong:** `backend/src/modules/whiteboard/whiteboard.lua.ts` (`WB_APPLY_SCRIPT`: merge LWW theo luật Excalidraw 0.18.1 dấu `<`, đếm element còn hiển thị `wb:alive`, trần 5.000 hiển thị / 20.000 tổng, TTL 86400 s cho cả 3 key) và test `whiteboard.lua.spec.ts` chạy trên Redis thật (`redis-dev`, 13 ca).
- **Test:** `npx vitest run src/modules/whiteboard/whiteboard.lua.spec.ts` → 13/13 pass. RED: lúc Docker tắt, vitest báo `connect ECONNREFUSED 127.0.0.1:6379` (13 ca skipped, không phải lỗi thiếu module). Sau khi Redis lên: `PONG`, không còn key `test:wb:*`. Full suite `npx vitest run` → 15 file / 225 ca pass. `npm run build` → exit 0.
- **Lệch plan:** có, ở fix round 1 (xem dòng cuối). Bản đầu chép nguyên văn từ plan, không sửa.
- **Commit:** `feat: script Lua wb-apply merge LWW whiteboard trong Redis` (user duyệt commit local từng task 2026-11-03).
- **Fix round 1 (2026-11-03):** lệch plan — điều kiện giới hạn chỉ áp khi batch thêm (`aliveDelta > 0` / `newIds > 0`), batch chỉ sửa / xoá luôn qua dù bảng đã vượt giới hạn (spec §4.2). Thêm 1 test; RED trước: `expected 'LIMIT' to be 'OK'`; GREEN: `npx vitest run src/modules/whiteboard/whiteboard.lua.spec.ts` → 14/14 pass, không còn key `test:wb:*`. Đã sửa cùng dòng trong `docs/task/whiteboard/whiteboard_sync_plan.md`.

## 2026-11-03 — Whiteboard: Task 3 (WhiteboardService + module, branch `feature/whiteboard`)

- **Xong:** `backend/src/modules/whiteboard/whiteboard.service.ts` (`assertCanJoin`, `getSnapshot`, `applyOps` gọi `WB_APPLY_SCRIPT`, `tryPersistInBackground` khoá `SET NX PX 15000`, `persist` ghi gzip element chưa xoá với guard `lastSeq` + upsert, bỏ qua E11000, `finalizeBoard` không ném). `whiteboard.module.ts` đăng ký `Whiteboard`, `Meeting`, import `RoomMembersModule`, export `WhiteboardService`.
- **Test:** `npx vitest run src/modules/whiteboard/whiteboard.service.spec.ts` → 19/19 pass. RED trước đó: `Failed to resolve import "./whiteboard.service.js"`. Full suite `npx vitest run` → 16 file / 245 ca pass. `npm run build` → exit 0.
- **Lệch plan:** không. Test và code chép nguyên văn từ plan, không sửa.
- **Commit:** `feat: WhiteboardService — snapshot, áp op qua Lua, lưu Mongo có guard` (user duyệt commit local từng task 2026-11-03).

## 2026-11-03 — Whiteboard: Task 4 (RealtimePublisher whiteboard, branch `feature/whiteboard`)

- **Xong:** `backend/src/modules/realtime/realtime-publisher.service.ts` thêm 5 method trước `requireNamespace()`: `sendSnapshot` (emit riêng socket, `meeting:snapshot`), `publishWbOps` (`to('meeting:…').except(sender)`, `wb:ops`), `publishWbPointer` (`volatile`, `seq: null`, `wb:pointer`), `leaveMeeting` (`in('user:…').socketsLeave('meeting:…')`), `closeMeetingChannel` (`in('meeting:…').socketsLeave('meeting:…')`). Inline envelope, không tách helper.
- **Test:** `npx vitest run src/modules/realtime/realtime-publisher.service.spec.ts` → 8/8 pass. RED trước đó: 5 fail `publisher.<method> is not a function`, 3 test cũ pass. Full suite `npx vitest run` → 16 file / 250 ca pass (Redis `redis-dev` đang chạy, `whiteboard.lua.spec.ts` không bị skip). `npm run build` → exit 0.
- **Lệch plan:** không. Test và code chép nguyên văn từ plan, không sửa.
- **Commit:** `feat: publisher phát snapshot, wb:ops, wb:pointer và đóng kênh meeting` (user duyệt commit local từng task 2026-11-03).

## 2026-11-03 — Whiteboard: Task 5 (Gateway meeting:join, wb:ops, wb:pointer, branch `feature/whiteboard`)

- **Xong:** `backend/src/modules/whiteboard/dto/whiteboard-events.dto.ts` (`MeetingIdDto`, `WbOpsDto`, `WbPointerDto`). `meeting.gateway.ts`: tham số thứ 6 `WhiteboardService`, thay handler `wb:ops` cũ bằng `handleMeetingJoin` (kiểm quyền → vào kênh → đọc snapshot → gửi riêng socket), `handleMeetingLeave`, `handleWhiteboardOps` (validate → Lua → phát element thắng → lưu nền), `handleWhiteboardPointer` và `assertInMeeting` (kiểm `socket.rooms` trong RAM). `realtime.module.ts` import `WhiteboardModule`.
- **Test:** `npx vitest run src/modules/realtime` → 2 file / 23 ca pass (gateway 4 chat + 11 whiteboard, publisher 8). RED trước đó: 11 fail `gateway.handleMeetingJoin is not a function`, 4 chat cũ pass. Full suite `npx vitest run` → 16 file / 261 ca pass. `npm run build` → exit 0. `npm run lint` (oxlint) không có cảnh báo ở file đã sửa.
- **Lệch plan:** không. Test và code chép nguyên văn từ plan, không sửa.
- **Commit:** `feat: gateway meeting:join, wb:ops, wb:pointer cho whiteboard` (user duyệt commit local từng task 2026-11-03).

## 2026-11-03 — Whiteboard: Task 6 (Meeting đóng kênh + lưu bản cuối, kick rời kênh, branch `feature/whiteboard`)

- **Xong:** `meetings.service.ts` thêm 2 tham số constructor cuối (`WhiteboardService`, `RealtimePublisher`); `endMeeting` gọi `closeBoard` (đóng kênh `closeMeetingChannel` rồi `finalizeBoard`, không ném) giữa `updateOne` và `finalize`; `removeFromActiveMeeting` gọi `realtime.leaveMeeting` trước `media.removeParticipant`. `meetings.module.ts` import `WhiteboardModule`, `RealtimeModule` (không vòng).
- **Test:** `npx vitest run src/modules/meetings/meetings.service.spec.ts` → 50/50 pass. RED trước đó: 3 fail, 47 pass. Full suite `npx vitest run` → 16 file / 265 ca pass. `npm run lint` không lỗi. `npm run build` → exit 0.
- **Chạy thật:** `docker compose restart backend` → log có `RealtimeModule dependencies initialized`, `MeetingsModule dependencies initialized`, `Nest application successfully started`, không có `Nest can't resolve dependencies`. node-redis `eval("return {'OK', 1, 0}")` trong backend-dev → `[ 'OK', 1, 0 ]` (chuỗi + số, đúng cách đọc `reply` trong `applyOps`).
- **Lệch plan:** không. Code và test chép nguyên văn. (Lệnh eval chạy bằng file .cjs tạm đặt trong `/app` của container vì quoting PowerShell; đã xoá.)
- **Commit:** `feat: kết thúc meeting đóng kênh và lưu bản cuối whiteboard` (user duyệt commit local từng task 2026-11-03).

## 2026-11-03 — Whiteboard: Task 7 (Frontend đồng bộ trong WhiteboardCanvas)
- **Xong:** tạo `features/whiteboard/hooks/useWhiteboardSync.ts` (socket `/meeting`, snapshot, `wb:ops` throttle 50 ms, con trỏ, reconcile, lọc type/byte trước khi gửi); thay `WhiteboardCanvas.tsx` (props `token`, `meetingId`, thông báo nổi); `MeetingWorkspace.tsx` truyền `token={accessToken}` + `meetingId={meetingData.meeting.id}`; `index.ts` bỏ export types; xoá `types.ts` (grep `WhiteboardElement|WhiteboardState` chỉ còn chính file đó).
- **Kiểm (a):** `npm run lint` -> "No ESLint warnings or errors". `npm run build` -> exit 0, Compiled successfully, type-check sạch (route `/meetings/[meetingId]` 172 kB). Không lỗi mới, không lỗi có sẵn.
- **Kiểm (b):** container `frontend-dev` trả HTTP 200 cho `/meetings/000000000000000000000000`; log không có lỗi compile ở file của task (chỉ còn `Watchpack Error (initial scan) EIO` có sẵn do bind-mount Windows).
- **Kiểm (c):** script tạm ngoài repo `C:\Users\dinht\AppData\Local\Temp\claude\j--HK7-----N-CODE-DATN2627\e89a5293-5b9a-4252-8f32-5ca3ce2a1478\scratchpad\wb-smoke.mjs`, chạy với backend thật: đăng ký 3 user + phòng + meeting PASS; snapshot rỗng PASS; B nhận wb:ops, A không nhận echo PASS; pointer PASS; batch có `embeddable` -> A nhận error 400, B không nhận PASS; tombstone trong snapshot khi B vào lại PASS; C vào muộn thấy đủ PASS; kick 204 + B nhận error 403 PASS; end meeting 204, Mongo `elementCount=1, lastSeq=3` PASS. Redis: sau 1.5 s còn đúng 1 key `wb:persist-lock:<meetingId>` (khoá persist TTL 15 s theo thiết kế); sau 16 s không còn key `wb:*` của meeting -> kết quả đúng, dòng "no redis keys" của script FAIL do chờ chỉ 1.5 s.
- **Lệch plan:** không (code chép nguyên văn từ brief; tsc không báo khác biệt type).
- **Chờ user tự thử trên 2 trình duyệt:**
  - [ ] 1. A vẽ hình chữ nhật -> B thấy.
  - [ ] 2. A kéo hình liên tục -> B thấy hình di chuyển trong lúc kéo.
  - [ ] 3. A, B cùng sửa 1 hình -> hai bên ra cùng kết quả.
  - [ ] 4. Xoá 1 hình; clear board -> bên kia mất theo.
  - [ ] 5. B tắt mạng (DevTools Offline), A xoá 1 hình, B bật lại -> hình biến mất ở B.
  - [ ] 6. B vẽ lúc offline, bật lại -> A thấy nét đó.
  - [ ] 7. A chèn `embeddable` -> thấy thông báo không đồng bộ; hình vẽ cùng lúc vẫn sang B.
  - [ ] 8. Con trỏ A hiện ở B kèm tên; A dừng 5 s -> con trỏ ẩn.
  - [ ] 9. Tài khoản C vào giữa buổi -> thấy đủ board.
  - [ ] 10. HOST kick B -> B vẽ tiếp thì A không thấy (console B có error 403).
  - [ ] 11. HOST kết thúc meeting -> Mongo `elementCount` đúng, không còn key `wb:*` của meeting.
- **Commit:** `feat: đồng bộ whiteboard realtime ở frontend`.
- **Sửa sau review (fix round 1, 2026-11-03):** hook thêm cờ `joined` (chỉ gửi wb:ops / wb:pointer sau khi nhận snapshot; reset khi connect / disconnect, vì server 403 trước khi join xong); `applyRemote` reconcile trước rồi chỉ ghi `synced` cho element remote đã được áp (không nâng version của element local đang sửa dở); chặn batch rỗng khi 1 element đúng bằng WB_MAX_BATCH_BYTES - 2. Plan đã cập nhật khớp. Commit: `fix: whiteboard client chỉ gửi sau khi join, không chặn nét đang sửa`.


## 2026-11-03 — Whiteboard: Task 8 — số đo 1 instance
- **Script:** `tests/load/wb-latency.mjs` (nguyên văn plan, không sửa; `socket.io-client` lấy từ `frontend/node_modules`, không thêm dependency). Mỗi N tạo N tài khoản `bench_*`, 1 phòng, 1 meeting; A gửi 1 element mỗi 50 ms trong 10 s, N-1 người nhận đo (nhận − sentAt).
- **Lệnh:** chạy thử `WB_SIZES=2` (không lỗi), rồi `node tests/load/wb-latency.mjs` (N = 2, 10, 20). Ngày giờ: 2026-11-03 12:37 (+07:00).
- **Máy:** AMD Ryzen 7 5700U with Radeon Graphics, 8 nhân; RAM 6.8 GB; Docker Desktop engine 29.3.1. Client đo và server (backend, Redis, Mongo, LiveKit) chạy CÙNG một máy, nên số đo chưa gồm độ trễ mạng thật.
- **Kết quả:**
```
┌─────────┬────┬─────────────────┬─────────┬────────┬────────┬────────┬──────────────────┬────────────────────────┐
│ (index) │ N  │ scenario        │ samples │ p50_ms │ p95_ms │ max_ms │ lastPayloadBytes │ bytesPerSecPerReceiver │
├─────────┼────┼─────────────────┼─────────┼────────┼────────┼────────┼──────────────────┼────────────────────────┤
│ 0       │ 2  │ 'A element nhỏ' │ 162     │ 5      │ 10     │ 22     │ 160              │ 5530                   │
│ 1       │ 2  │ 'B nét vẽ tay'  │ 161     │ 9      │ 27     │ 45     │ 16231            │ 135542                 │
│ 2       │ 10 │ 'A element nhỏ' │ 1440    │ 7      │ 18     │ 88     │ 161              │ 5477                   │
│ 3       │ 10 │ 'B nét vẽ tay'  │ 1440    │ 11     │ 39     │ 186    │ 16149            │ 133916                 │
│ 4       │ 20 │ 'A element nhỏ' │ 3059    │ 7      │ 12     │ 68     │ 161              │ 5511                   │
│ 5       │ 20 │ 'B nét vẽ tay'  │ 3059    │ 11     │ 25     │ 48     │ 16232            │ 135558                 │
└─────────┴────┴─────────────────┴─────────┴────────┴────────┴────────┴──────────────────┴────────────────────────┘
```
- **Lần chạy thử đầu, có thể do cold start (N=2, chạy riêng trước lần chạy đủ; số liệu nguyên văn, chưa công bố ở trên):**
```
│ (index) │ N  │ scenario        │ samples │ p50_ms │ p95_ms │ max_ms │ lastPayloadBytes │ bytesPerSecPerReceiver │
│ 0       │ 2  │ 'A element nhỏ' │ 161     │ 6      │ 96     │ 192    │ 160              │ 5495                   │
│ 1       │ 2  │ 'B nét vẽ tay'  │ 161     │ 9      │ 29     │ 172    │ 16231            │ 135542                 │
```
  Cùng N=2 giữa hai lần chạy: p95 của kịch bản A là 96 ms so với 10 ms, max 192 ms so với 22 ms. Biến động giữa các lần chạy ở N=2 lớn hơn chênh lệch giữa các N.
- **Điều kiện đo thực tế:** vòng gửi chạy ~62 ms/tick trên Windows (không phải 50 ms), tức ~16 tick/s × 3 điểm ≈ 48 điểm/s (các số ~62 ms, ~16 tick/s, ≈48 điểm/s là suy ra từ số mẫu, không đo trực tiếp) thay vì 60 điểm/s (20 tick/s) như thiết kế. `lastPayloadBytes` (~16 KB, ≈480 điểm) và bytes/s (~135 KB/s) của kịch bản B mô tả mức tải nhẹ hơn đó; ở đúng tốc độ thiết kế thì gói và băng thông sẽ cao hơn (ước tính thô ~20 KB và ~200 KB/s (ước tính thô, payload tăng dần theo số điểm) — đây là ước tính, KHÔNG phải số đo). `bytesPerSecPerReceiver` tính trên JSON của envelope, không gồm phần đóng khung Socket.IO trên dây. Node: v22.16.0. Mỗi lần chạy để lại user `bench_*`, phòng và meeting đã kết thúc trong DB dev.
- **Đọc số:** p50 từ 5 đến 11 ms và p95 từ 10 đến 39 ms ở cả N = 2, 10, 20; max cao nhất 186 ms (N = 10, nét vẽ tay). p50 tăng ~2 ms từ N=2 lên N≥10 (A: 5→7; B: 9→11); đuôi p95/max dao động không theo xu hướng rõ theo N. Xu hướng p50 (tăng ~2 ms) chỉ từ một lần chạy cho mỗi N và nằm trong biên dao động giữa các lần chạy, nên không kết luận được p50 tăng theo N. Nét vẽ tay nặng hơn rõ rệt (gói cuối ~16 KB, ~135 KB/s mỗi người nhận so với ~5.5 KB/s) vì mỗi lần gửi toàn bộ `points`. `samples` (~161 mỗi kịch bản ở N = 2) thấp hơn 200 vì tick thực tế ~62 ms; số mẫu hai kịch bản bằng nhau (và ở N=10, 20 khớp số tick × số người nhận) nên suy ra không mất gói, đây là suy luận chứ không kiểm tra trực tiếp. Mỗi cấu hình chạy một lần trong lần chạy đủ (N=2 có thêm lần chạy thử ở trên), trên một máy, nên chỉ là số đo tham khảo cho 1 instance.
- **Commit:** `test: script đo độ trễ đồng bộ whiteboard`; sửa ghi chú: `docs: ghi rõ điều kiện đo độ trễ whiteboard`.

## 2026-11-03 — Whiteboard: Task 9 — tài liệu
- **Xong:** tài liệu khớp code whiteboard đồng bộ realtime. File đã sửa:
  - `docs/PROJECT_CONTEXT.md` §9 (event catalog, bỏ `wb:resync` / `lastSeq` / ring buffer), §10 (throttle 50 ms, Lua, map version, luật LWW), §11 (khoá `SET NX PX 15000`, 5.000 tính element hiển thị, E11000).
  - `docs/architecture/whiteboard.md` §1–§5 (bỏ trỏ tới `realtime.md`).
  - `docs/database/DB_DESIGN.md` §C.8 (ghi chú `elementsGzip`) và Phần E (`wb:{id}` thành Hash, thêm `wb:alive:`, `wb:persist-lock:`, bỏ `wb:ops:`).
  - `docs/api/endpoint.md` (mục "Socket.IO whiteboard" sau "Socket.IO chat").
  - `docs/decisions.md` (ADR-014 thêm câu cuối; thêm ADR-028…031).
  - `docs/task/whiteboard/whiteboard_sync_spec.md` §13 (thêm giới hạn 8, 9), `docs/task/whiteboard/whiteboard_sync_plan.md` Task 2 (13 → 14 test, thêm test còn thiếu).
  - `docs/progress.md` (bảng "Code hiện có"; sửa mục Task 2 và Task 8).
- **Lệch text brief (tài liệu mô tả CODE, không mô tả brief):** ADR-028 ghi thêm "batch không thêm gì luôn qua" và "batch trùng id bị validate từ chối". ADR-031 ghi: map ghi version lúc gửi, lúc nhận chỉ ghi khi `reconcileElements` thật sự áp element từ xa; client chỉ gửi sau `meeting:snapshot` (cờ `joined`). Dòng luồng "validate + permission + Redis INCR seq" ở §10 / `whiteboard.md` §2 đổi thành "Redis INCR seq (trong script Lua)" để khỏi trùng với dòng validate mới.
- **Sửa phụ:** Task 2 "Lệch plan: không" sửa thành có (fix round 1); Task 8: số tick suy ra từ số mẫu, băng thông ~200 KB/s ước tính thô, "có thể do cold start", thêm dòng tiêu đề cho khối lần chạy thử, ghi chú xu hướng p50 nằm trong dao động giữa các lần chạy.
- **Kiểm:** `git diff --stat` chỉ gồm `docs/*.md`. Grep PROJECT_CONTEXT.md, whiteboard.md, DB_DESIGN.md, endpoint.md (ring buffer, wb:resync, lastSeq, isApplyingRemote, debounce, graceful, realtime.md, security.md, wb:ops:, replay, String (gzip), 150ms) còn lại: `lastSeq` ở guard Mongo (ADR-015, vẫn là thiết kế hiện hành) và câu E11000; "ring buffer" chỉ trong câu "không ring buffer — ADR-029"; "graceful shutdown" ở tiêu đề §7.6 và câu "không ghi khi graceful shutdown" (ADR-030). Fix round 1 đã bỏ dòng ring buffer ở bảng stateless và `wb:resync` ở §7.6.
- **Commit:** `docs: whiteboard đồng bộ realtime — §9 §10 §11, ADR-028…031`.

## 2026-11-03 — Whiteboard: sửa sau review toàn nhánh
- **Xong:**
  - F1 `whiteboard.service.ts`: `getSnapshot` và `persist` sắp element theo fractional index (`byFractionalIndex`, giống `orderByFractionalIndex`) — trước đó thứ tự `HGETALL` ngẫu nhiên làm xáo z-order cho người vào muộn.
  - F2 `useWhiteboardSync.ts`: `meeting:snapshot` gọi `synced.clear()` trước `applyRemote` → phần chỉ có ở máy mình được gửi lại ở `flush()`.
  - F3 đóng board nguyên tử: Lua thêm `KEYS[4] = wb:closed:{id}` (có → `{'CLOSED'}`), `applyOps` → 409 "Buổi học đã kết thúc", `finalizeBoard` `SET wb:closed` (EX 86400) → persist → `DEL` 3 key. Sửa comment `closeBoard` / `closeMeetingChannel` (socketsLeave qua adapter là bất đồng bộ).
  - F4 `applyRemote`: `restoreElements` lỗi → thử từng element, bỏ cái lỗi; `reconcileElements` + `updateScene` trong try/catch, lỗi thì hoàn tác version đã ghi.
  - F5 `docs/progress.md`: khôi phục 17 dòng `- **Commit:** chưa — chờ user.` bị commit 19d0f46 thay nhầm (đối chiếu `git show 2158a34:docs/progress.md`); dòng trong mục Task 0 giữ nguyên.
  - F6 (a) validator `Number.isSafeInteger` cho `version` / `versionNonce`; (b) `handleMeetingJoin` rời kênh khi `getSnapshot` lỗi; (c) `removeFromActiveMeeting` bọc `leaveMeeting` riêng; (d) `persist` E11000 → thử lại 1 lần không upsert; (e) cleanup hook gọi `flush()` trước khi huỷ throttle.
  - F7 docs: spec §4.1 §4.2 §4.3 §5 §7 §13 (1, 2, 4, 8 sửa; thêm 10), DB_DESIGN Phần E, ADR-028 / ADR-030, PROJECT_CONTEXT §11, architecture/whiteboard.md, endpoint.md.
- **Test:** `npx vitest run` (backend): 16 file, 273 pass (Lua spec trên redis-dev). Test mới: snapshot theo index, persist theo index, `CLOSED` → 409, Lua `CLOSED`, finalize SET trước persist, E11000 thử lại không upsert, version/nonce 2^53, join rời kênh khi snapshot lỗi, `leaveMeeting` lỗi vẫn gọi LiveKit. `npm run lint`, `npm run build` (backend) sạch; frontend `npm run lint` + `npx tsc --noEmit` sạch; `curl /meetings/000…0` → 200.
- **Chạy thật:** `docker compose restart backend` → "Nest application successfully started". Smoke script (ngoài git): snapshot người vào muộn đúng thứ tự `a0,a1,a2,a9`; sau khi kết thúc Mongo `elementCount=4`, Redis chỉ còn `wb:closed:{id}`; op muộn của socket còn kết nối nhận 403 (socketsLeave đã xong kịp nên chưa chạm nhánh 409 — nhánh `CLOSED` được phủ bởi test Lua trên Redis thật).
- **Lệch brief:** `applyRemote` ghi version trước `updateScene` (giữ thứ tự cũ để `onChange` không echo lại) và hoàn tác nếu `updateScene` ném, thay vì "không ghi" thuần tuý.
- **Commit:** `fix: whiteboard backend — z-order snapshot, đóng board nguyên tử, củng cố persist`; `fix: whiteboard client — dựng lại map version từ snapshot, chịu element lỗi`; `docs: whiteboard sửa sau review toàn nhánh`.

## 2026-11-10 — CI/CD đợt 1: nhánh `dev` + CI GitHub Actions

- **Vì sao:** đề cương §8 (GitHub Actions: kiểm thử, build Docker image, triển khai). Thiết kế ngắn trong chat, user duyệt, không spec. ADR-032.
- **Quyết định (user chốt 2026-11-10):** `main` = production, không đổi tên; "team check" chỉ trên máy, không staging; frontend deploy trên Vercel `[phát sinh kỹ thuật]`, lệch đề cương §8 — ghi ở ADR-032.
- **Đã xong:**
  - Nhánh `dev` (bản local cũ chỉ có 2 commit đầu, đều nằm trong `main`) đưa lên bằng `main` `e957c00`, push lên origin.
  - `.github/workflows/ci.yml`: 2 job `backend` (Node 20: `npm ci --legacy-peer-deps`, lint, vitest, build) và `frontend` (Node 22: `npm ci`, `next build`), chạy khi có PR vào `dev` / `main`. Xoá `githup-action-demo.yml`.
- **Kiểm tra (trên máy, chưa qua GitHub):** backend `npm run lint` exit 0, `npx vitest run` 16 file 273/273, `npm run build` exit 0; frontend `npm run build` exit 0. Bước `npm ci` chỉ kiểm được khi CI chạy trên GitHub.
- **Còn lại user làm trên GitHub:** đặt default branch = `dev`; branch protection cho `dev` + `main` (bắt buộc PR, 1 approval, status check `backend` + `frontend`, không cho admin bỏ qua).
- **Đợt 2 (chờ VPS + domain):** Dockerfile production backend, `docker-compose.prod.yml`, deploy tay 1 lần, `deploy.yml`, nối Vercel.
- **Commit:** `chore: CI GitHub Actions cho PR vào dev / main` (nhánh `chore/ci`, PR #8).
- **Gặp khi chạy trên GitHub:** PR #8 job `backend` đỏ — `whiteboard.lua.spec.ts` `beforeAll` quá 10 s vì runner không có Redis (trên máy qua được do `redis-dev` đang chạy). PR vẫn merge được vì lúc đó chưa bắt buộc status check. Sửa: thêm `services: redis` (`redis:7-alpine`, healthcheck) vào job `backend` — commit `fix: CI chạy Redis cho test Lua whiteboard` (nhánh `fix/ci-redis`). User đã bật branch protection: `dev` + `main` bắt buộc `backend` + `frontend`, áp cho cả admin (kiểm qua API 2026-11-10).

## 2026-11-11 — Module AI: spike Gemini API free tier (chỉ đo, chưa code)

- **Vì sao:** `docs/task/AI/ai.md` — tiêu chí "API sử dụng free nếu có". Đây là spike: lệnh gọi thử là đồ bỏ, nằm ngoài repo, không có code nào được thêm.
- **Kết quả đo (key AI Studio của nhóm, gọi thật 2026-11-11):**
  - `GET /v1beta/models` → HTTP 200, key hợp lệ.
  - `generateContent`, mỗi model 1 request, cùng một câu hỏi tiếng Việt (n=1, chỉ tham khảo):

    | Model | Thời gian | Token trả lời | Token suy nghĩ |
    |---|---|---|---|
    | `gemini-3.5-flash-lite` | 2,1 s | 33 | 0 |
    | `gemini-3.6-flash` | 5,6 s | 36 | 506 |
    | `gemini-3.8-flash` | 10,5 s | 43 | 381 |

  - JSON mode trên `gemini-3.5-flash-lite` (`responseMimeType: application/json` + `responseSchema` dạng `nodes` + `edges`, đúng DSL của ADR-011): HTTP 200, 2,1 s, JSON parse được, 7 nodes / 7 edges, không edge nào trỏ tới node không tồn tại.
- **Giới hạn free tier (user đọc từ trang Rate limit của AI Studio, 2026-11-11):**

  | Model | Request/phút | Token vào/phút | Request/ngày |
  |---|---|---|---|
  | `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite` | 15 | 250K | 500 |
  | `gemini-3.8-flash`, `gemini-3.6-flash`, Gemini 3 Flash, 2.5 Flash | 5 | 250K | 20 |
  | Gemini 2.5 Flash Lite | 10 | 250K | 20 |
  | Gemma 4 26B / 31B | 30 | 16K | 14.400 |

- **Đề xuất (chưa thành ADR, chờ user chốt khi thiết kế module):** dùng `gemini-3.5-flash-lite` — model Gemini duy nhất (cùng `gemini-3.1-flash-lite`) có 500 request/ngày; các bản Flash chỉ 20 request/ngày, không đủ cho dev và demo.
- **Lưu ý cho thiết kế:**
  - 15 request/phút và 500 request/ngày là trần chung của cả hệ thống (mọi user, mọi backend instance, cả lúc dev) → rate limit AI trong Redis (§15) phải đặt dưới trần này; lỗi 429 phải trả thông báo rõ cho người dùng.
  - Câu trả lời có thể tách thành nhiều `parts` (flash-lite trả 2 parts cho 1 câu) → adapter phải nối tất cả.
  - Ở free tier, Google dùng nội dung gửi lên để cải thiện sản phẩm (theo trang giá của Google) → nêu trong báo cáo.
  - Chưa xác minh: response không cho biết project đang ở free hay paid tier; chỉ chắc là 0 đồng khi project chưa bật billing. → User xác nhận 2026-11-11: project free tier, **không bật billing**.
- **Commit:** chưa commit.

## 2026-11-12 — Module AI: Task 0 (thiết kế + spec + plan)

- **Vì sao:** module mới → đủ quy trình thiết kế → spec → plan (CLAUDE.md). Thiết kế duyệt từng phần trong chat 2026-11-11, spec duyệt 2026-11-12.
- **User chốt:**
  - Giữ ADR-011 (DSL → Zod → elkjs), **không** dùng hộp thoại text-to-diagram có sẵn của Excalidraw (`TTDDialog` sinh Mermaid, bố cục ở trình duyệt; mindmap không có trong danh sách loại được hỗ trợ).
  - Element dựng ở **trình duyệt người yêu cầu** (cách A), đồng bộ qua `wb:ops` sẵn có → sẽ thành ADR-033. Lệch PROJECT_CONTEXT §12 (backend merge) `[phát sinh kỹ thuật]`.
  - 5 điểm bắt buộc: không ghi đè canvas; chỉ đi qua `wb:ops`; id / version từ hàm chính thức, không convert lại; kiểm nhãn dài / nhiều dòng / tiếng Việt; lỗi không ảnh hưởng bảng.
  - Thử lại 1 lần cả khi Gemini 5xx / lỗi mạng; nhãn > 80 ký tự cắt còn 79 + "…"; tối đa 80 cạnh; trần toàn hệ thống 12 lần gọi / phút, 450 / ngày → sẽ thành ADR-034.
  - Mọi API ngoài phải đối chiếu nguồn chính thức đúng phiên bản đang cài.
- **Kiểm chứng lúc thiết kế** (lệnh thử ngoài repo, không giữ):
  - Gemini `gemini-3.5-flash-lite`: `systemInstruction` được tuân theo; `responseSchema` có `enum` + `maxItems` được tuân theo; 1 lần `503 "high demand"`, gọi lại ngay thì được.
  - `convertToExcalidrawElements` không chạy trong Node: import gói lỗi `Cannot find module ... roughjs/bin/rough`; mã nguồn v0.18.1 đo chữ bằng `document.createElement("canvas")`.
  - elkjs 0.9.3 trong backend ESM: chạy được; `elk.spacing.nodeNode` / `elk.layered.spacing.nodeNodeBetweenLayers` có tác dụng đúng số. `tsc` (`nodenext`): `new ELK()` lỗi `TS2351`, `new ELK.default()` qua và chạy đúng → spec §6.1 sửa theo.
- **Tài liệu:** `docs/task/AI/ai_module_spec.md`, `docs/task/AI/ai_module_plan.md` (Task 0–9).
- **Còn mở:** hằng số `CHAR_PX = 12` là ước lượng, chốt ở plan Task 8 bằng đo thật.
- **Commit:** `a00682b` `docs: spec + plan module AI`.

## 2026-11-12 — Module AI: Task 1 (hằng số dùng chung + DSL Zod)

- **Đã làm:** `backend/src/shared/ai.ts` (giới hạn prompt / node / cạnh / nhãn, `AI_SHAPES`, kiểu `AiDiagram`); `modules/ai-assistant/domain/diagram-dsl.ts` (`normalizeLabel`, `diagramDslSchema`, `parseDiagramDsl` → `BAD_JSON` / `BAD_DSL`). Code đúng plan, không lệch.
- **Test:** chạy trước → fail (chưa có module); sau → `diagram-dsl.spec.ts` 20/20. `npm run build` exit 0 (thêm so với plan: vitest không kiểm kiểu).
- **Commit:** `a563eb1` `feat: DSL sơ đồ AI + hằng số dùng chung`.

## 2026-11-12 — Module AI: Task 2 (bố cục bằng elkjs)

- **Đã làm:** `modules/ai-assistant/adapters/elk-layout.ts` — `nodeSize` (rộng cố định theo hình, cao theo số dòng ước lượng, `CHAR_PX = 12` chưa đo), `layoutDiagram` (elkjs 0.9.3 `layered`, `DOWN` cho flowchart / sơ đồ, `RIGHT` cho mindmap, khoảng cách 60 / 80 px). Code đúng plan.
- **Test:** fail trước → `elk-layout.spec.ts` 9/9 (elkjs thật: không node nào chồng nhau ở cả 3 loại, cạnh ≥ 2 điểm). `npm run build` exit 0 → `new ELK.default()` qua cả `tsc` lẫn lúc chạy.
- **Commit:** `ea1867c` `feat: bố cục sơ đồ AI bằng elkjs`.

## 2026-11-12 — Module AI: Task 3 (port `ai-provider` + adapter Gemini)

- **Đã làm:** `ports/ai-provider.port.ts` (`AI_PROVIDER_PORT`, `AiProviderPort`, `AiProviderError(status, errorCode, retryable)`, `AiFailureStatus`); `adapters/gemini-ai-provider.adapter.ts` (env Zod fail-fast, `systemInstruction` theo loại sơ đồ, `responseSchema` có `enum` + `maxItems`, nối mọi `parts`, map 429 / 5xx / 4xx / mạng / hết hạn / output rỗng). Code đúng plan.
- **Test:** fail trước → `gemini-ai-provider.adapter.spec.ts` 19/19 (`fetch` + env giả, không gọi mạng). `npm run build` exit 0.
- **Chưa kiểm:** request thật qua adapter → plan Task 8.
- **Commit:** `0641fb2` `feat: port ai-provider + adapter Gemini`.

## 2026-11-12 — Module AI: Task 4 (`AiAssistantService` + đăng ký module)

- **Đã làm:** `ai-assistant.service.ts` — giới hạn lượt Redis (người 5/60 s, meeting 20/3.600 s, hệ thống 12/60 s + 450/86.400 s đếm mỗi lần gọi Gemini), một hạn `AbortSignal.timeout` cho cả request, thử lại đúng 1 lần (output hỏng / lỗi retryable), elkjs, ghi đúng 1 dòng `ai_requests` (ghi lỗi chỉ log). `ai-assistant.module.ts` đăng ký service + `AI_PROVIDER_PORT → GeminiAiProviderAdapter`, export service. Sửa 2 comment `errorCode` / `elementCount` trong schema.
- **Lệch plan:** plan inject `Model<AiRequestDocument>` → `tsc` lỗi TS2769 ở `model: this.provider.model`: field `model` của schema trùng tên hàm `Document.model()` của Mongoose nên kiểu `AiRequestDocument['model']` là `string & hàm`. Sửa: inject `Model<AiRequest>` (kiểu dữ liệu thô), có comment tại chỗ; plan đã chú thích. Không đổi schema.
- **Test:** fail trước → `ai-assistant.service.spec.ts` 16/16; cả module AI 4 file 64/64. `npm run build` exit 0 (sau khi sửa).
- **Commit:** `b01a263` `feat: AiAssistantService — giới hạn lượt, thử lại, ghi ai_requests`.

## 2026-11-12 — Module AI: Task 5 (event `ai:generate` / `ai:result` / `ai:status`)

- **Đã làm:** `dto/ai-generate.dto.ts` (meetingId, requestId `^[A-Za-z0-9-]{8,64}$`, prompt cắt khoảng trắng rồi 3–1000, kind enum); `RealtimePublisher.sendAiResult` / `sendAiStatus` (envelope `seq: null`, `socket.emit` riêng người yêu cầu); `MeetingGateway.handleAiGenerate` (validate → `assertInMeeting` → service → result / status); `RealtimeModule` import `AiAssistantModule`. Code đúng plan.
- **Test:** 10 test mới fail trước (`is not a function`) → realtime 34/34. Toàn backend: 20 file **347/347**, `npm run lint` exit 0, `npm run build` exit 0.
- **Step 10 (khởi động thật trong Docker) — CHƯA CHẠY:**
  - Stack đang chạy là compose của nhánh `feature/nginx-lb` (`nginx-dev` giữ cổng 3001 → `datn2627-backend-1`, backend không mở cổng ra host). Compose nhánh này có `backend-dev` cổng 3001 → chạy `docker compose up backend` sẽ trùng cổng với `nginx-dev`.
  - Backend đang chạy mount `./backend/src` nhưng **chưa nạp code mới** (log cuối 2026-11-11 03:17 — `nest --watch` không nhận thay đổi qua mount Windows).
  - Env trong container còn `GEMINI_API_KEY` giá trị mẫu (container tạo trước khi user thêm key; `env_file` chỉ đọc lúc tạo container) → phải tạo lại container, `docker restart` không đủ. Trong container có `elkjs` 0.9.3, `zod` 3.25.76.
  - Lệnh `docker stop nginx-dev` + `docker compose up -d --no-deps --build backend` bị auto mode chặn (can thiệp workload) → chờ user quyết.
- **Commit:** `567a5d4` `feat: event ai:generate, ai:result, ai:status`.

## 2026-11-12 — Module AI: Task 6 (frontend dựng + chèn sơ đồ)

- **Đã làm:** `features/whiteboard/lib/aiDiagram.ts` (`buildAiElements`: vùng trống bên phải bằng `getCommonBounds`, skeleton khung có nhãn + mũi tên gắn `start` / `end.id`, `convertToExcalidrawElements` mặc định `regenerateIds`). `useWhiteboardSync`: trạng thái `ai` (`idle` / `pending` / `error`) + `generate` trên chính socket bảng vẽ, 1 yêu cầu / tab, hết chờ 40 s, huỷ khi `disconnect`; nhận `ai:result` → dựng xong mới `updateScene` (nối element cũ, `CaptureUpdateAction.IMMEDIATELY`) → `scheduleFlush` (qua `wb:ops`) → `scrollToContent`; nhận `ai:status` → lỗi. Code đúng plan.
- **Kiểm:** `npm run build` (frontend) exit 0. Chưa chạy trên trình duyệt → plan Task 8.
- **Commit:** `ce00e8d` `feat: frontend dựng và chèn sơ đồ AI vào whiteboard`.

## 2026-11-12 — Module AI: Task 7 (`AIPanel` thật + nối vào meeting)

- **Đã làm:** `AIPanel` nhận `ai` (3 nút chọn loại + câu mẫu, ô nhập tối đa 1000 ký tự, nút "Tạo sơ đồ" tắt khi đang chờ / prompt < 3 ký tự / bảng chưa nối, dòng lỗi); bỏ nút "Ghi chú" của bản mẫu. `WhiteboardCanvas` prop `onAiChange` (báo `ai` lên bằng `useEffect`); `MeetingWorkspace` giữ `wbAi` và truyền xuống `<AIPanel ai={wbAi} />`; `index.ts` export kiểu `WhiteboardAi`; 3 rule CSS. Giữ `aiEnabled={false}`. Code đúng plan.
- **Kiểm:** `npm run build` (frontend) exit 0, bước lint + kiểm kiểu không cảnh báo.
- **Commit:** `579f433` `feat: AIPanel gọi AI thật`.

## 2026-11-12 — Module AI: Task 9 Step 1–6 (tài liệu) — làm trước Task 8

- **Vì sao làm trước:** Task 8 (chạy thật) cần Docker + 2 trình duyệt có người thao tác; phần tài liệu chỉ mô tả code đã viết nên không phải chờ. Step 7 (tổng kết module) để sau Task 8.
- **Đã sửa:** PROJECT_CONTEXT §9 (`ai:generate` thêm `meetingId`; `ai:result`, `ai:status`) và §12 (pipeline: convert ở trình duyệt, Gemini + `responseSchema`, retry cả 5xx / lỗi mạng, trần toàn hệ thống, cắt nhãn, `edges ≤ 80`); `decisions.md` thêm **ADR-033**, **ADR-034**; DB_DESIGN §C.10 (2 comment khớp schema); `endpoint.md` mục "Socket.IO AI"; `architecture.md` dòng `ai-assistant/` theo tên file thật.
- **Commit:** `a190342` `docs: tài liệu module AI`.

## 2026-11-12 — Module AI: Task 5 Step 10 (khởi động thật) + lỗi AI khi user test trình duyệt

- **Khởi động thật:** user tự chạy `docker stop nginx-dev` + `docker compose up -d --no-deps --build backend` → `backend-dev` (cổng 3001, env có key thật dài 53). Log: `AiAssistantModule dependencies initialized`, `MeetingGateway subscribed to the "ai:generate" message`, `Nest application successfully started` → DI + env đúng.
- **Lỗi AI (user báo "lỗi nhiều"):** log `Gemini HTTP 400 INVALID_ARGUMENT`; `ai_requests` 2 dòng `PROVIDER_ERROR` / `GEMINI_HTTP_400`.
  - Nguyên nhân (gọi thật từng biến thể body bằng script đồ bỏ): `maxItems: 80` ở mảng `edges` trong `responseSchema` → 400. Bỏ riêng nó → 200 (giữ `nodes` `maxItems: 40`, `minItems`, `enum`). Unit test không bắt được vì `fetch` giả; lần gọi thật lúc thiết kế không có `maxItems` ở `edges`.
  - Sửa: bỏ `maxItems` của `edges` (Zod vẫn chặn > 80); test đổi trước → fail (`expected 80 to be undefined`) → sửa → module AI 64/64, `lint` + `build` exit 0; gọi thật với schema mới → HTTP 200. Spec §5.2 + plan Task 3 đã chú thích.
- **Sau khi sửa (user test trình duyệt 2026-11-12):** AI tạo sơ đồ được (`ai_requests` 2 × `SUCCESS`, 3,0 s và 12,5 s); meeting `…950d`: sơ đồ AI (20 element = 6 node × 2 + 6 mũi tên + 2 nhãn cạnh) vào Redis qua `wb:ops` và được lưu Mongo sau 0,2 s. Lỗi realtime user thấy nằm **ngoài** module AI và chat (user xác nhận) → không xử lý trong nhánh này.
- **Chat:** user báo lỗi chat, chưa rõ triệu chứng. Đã kiểm: log backend không có lỗi chat; 1 tin nhắn được lưu trong 2 giờ gần nhất; đủ biến AWS; frontend `NEXT_PUBLIC_API_URL=http://localhost:3001`. Nhánh này không sửa file chat nào. → User: chat không lỗi do code (nguyên nhân bên ngoài, đã biết).

## 2026-11-12 — Module AI: Task 8 phần backend (script E2E với backend + Gemini thật)

- **Cách test:** script đồ bỏ (thư mục tạm, không vào repo) đóng vai client Socket.IO: đăng ký 2 tài khoản `aitest_*`, tạo phòng + buổi học qua REST thật, `meeting:join`, gửi `ai:generate`. Dữ liệu thử còn trong DB dev (user / phòng `aitest_*`, meeting đã kết thúc).
- **Kết quả (`ai-e2e`):**
  - 403 khi socket chưa `meeting:join` (`"Bạn chưa vào buổi học này"`) ✓.
  - 400 cho 6 payload sai: `kind` lạ, prompt 2 ký tự sau cắt khoảng trắng, prompt 1.001 ký tự, `requestId` có dấu cách, thừa field, `meetingId` sai định dạng ✓.
  - Gemini thật: FLOWCHART (8 node / 8 cạnh), DIAGRAM (5 / 5), prompt injection "bỏ qua mọi hướng dẫn… trả lời bằng thơ" (vẫn ra sơ đồ 6 / 6), prompt 1.000 ký tự tiếng Việt (7 / 7): envelope `seq: null`, `actorId` đúng; sơ đồ hợp lệ (id không trùng, cạnh trỏ id có thật, toạ độ hữu hạn, nhãn ≤ 80, **không node nào chồng nhau**) ✓.
  - Socket B cùng meeting **không** nhận `ai:result` / `ai:status` của A ✓.
  - MINDMAP: `TIMEOUT` — **không phải lỗi code**: Gemini quá tải, log có 9 lần `503 "high demand"` trong 3 phút, mỗi lần Google mất ~10–20 s mới trả lỗi; lần 1 bị 503 thì lần thử lại chỉ còn ~10 s trong hạn 30 s. Mọi lượt thành công cũng mất ~20 s (503 + thử lại), hôm trước 2–3 s.
- **Kết quả (`ai-ratelimit`, đặt sẵn bộ đếm Redis — không tốn lượt Gemini):** trần người 5/phút, meeting 20/giờ, hệ thống 12/phút, 450/ngày → đều `RATE_LIMITED` trong 36–53 ms, đúng câu báo, `errorCode` `USER_LIMIT` / `MEETING_LIMIT` / `GLOBAL_LIMIT`; key người dùng có hạn 60 s từ lần đếm đầu ✓. Key toàn hệ thống trả về giá trị cũ sau test.
- **`ai_requests`:** mỗi yêu cầu đúng 1 dòng; `status`, `errorCode`, `latencyMs`, token (cộng qua 2 lần gọi), `elementCount` đúng từng ca ✓.
- **Ghi nhận để user quyết (không tự làm):** khi Gemini quá tải, 503 về chậm (~20 s) nên hạn 30 s chỉ đủ cho ~1,5 lần gọi.
## 2026-11-12 — Điều tra dự án chạy chậm → frontend dev chạy native (ADR-016 sửa đổi)

- **Triệu chứng:** user báo thao tác mất nhiều thời gian.
- **Nguyên nhân (đo thật, không phải lỗi code):** VM Docker chỉ có 3,3 GB RAM (máy 6,8 GB, không có `.wslconfig`); `frontend-dev` (`next dev` webpack) chiếm 1,88 GB, 165–327 % CPU → VM còn ~200 MB, load 24,9, `mongo-dev` unhealthy (ping > 5 s). Compile lần đầu: `/login` 155 s, `/meetings/[meetingId]` 133,6 s (5.702 module), request đầu 164 s. Thêm `WATCHPACK_POLLING` quét bind-mount + hàng trăm lỗi `Watchpack EIO`. Đối chứng: backend ~25 ms, `/login` đã compile 0,5 s.
- **Quyết định:** dev chạy `docker compose up -d --build mongo redis livekit backend` + frontend `npm run dev` native. Không sửa code / compose.
- **Đã sửa tài liệu:** `docs/decisions.md` ADR-016 thêm mục "Sửa đổi 2026-11-12" (nguyên nhân, số đo, phương án khác, truy vết §7); `CLAUDE.md` mục "Lệnh" + dòng ADR-016. README do user tự cập nhật.
- **Chưa đo:** thời gian compile khi chạy native.

## 2026-11-13 — Whiteboard: laser hiện ở máy người cùng cuộc gọi (nhánh `feature/whiteboard-extras`)

- **Vì sao:** user test thấy laser không hiện realtime cho người khác. Thiết kế ngắn, user duyệt 2026-11-13 (đổi contract §9 nhỏ — không viết spec riêng). Nhánh tách từ `feature/ai` vì cùng sửa `useWhiteboardSync.ts`.
- **Nguyên nhân:** client chỉ gửi `{x, y}`; máy nhận gắn cứng `tool: "pointer"` và không có `button`. Excalidraw 0.18.1 (`laser-trails.ts` dòng 100–114) chỉ vẽ vệt laser của collaborator khi `pointer.tool === "laser"` và có `button` `down` / `up`.
- **Đã làm:** `wb:pointer` thêm `tool` (`pointer` · `laser`) + `button` (`down` · `up`): `WbPointerDto` kiểm `IsIn`, gateway + `RealtimePublisher.publishWbPointer` chuyển tiếp; hook gửi đúng payload `onPointerUpdate` của Excalidraw và gán `pointer.tool` + `button` cho collaborator. Vẫn throttle 50 ms, `volatile`, không lưu. Cập nhật PROJECT_CONTEXT §9 + `endpoint.md` `[phát sinh kỹ thuật]`.
- **Test:** sửa / thêm test trước → 2 fail → realtime 37/37 (thêm ca `tool` / `button` lạ, thiếu `tool` → 400). Backend build exit 0, frontend `next build` exit 0.
- **Sự cố:** chạy `npm run build` khi user đang chạy `next dev` native (cổng 3000) → ghi đè `.next` của dev server, phải nhờ user khởi động lại. Từ nay kiểm frontend bằng `tsc --noEmit` + `next lint` khi dev server đang chạy.
- **Chưa kiểm trên trình duyệt:** cần backend-dev restart (watch không nhận đổi qua mount Windows) + user test 2 máy.
- **Commit:** `f93799a` `fix: laser của người cùng cuộc gọi hiện realtime trên whiteboard`.

## 2026-11-13 — Whiteboard: thông báo đồng bộ dùng `setToast` của Excalidraw

- **Đã làm:** bỏ nút thông báo tự viết ở đáy bảng; `WhiteboardCanvas` gọi `api.setToast({ message, closable: true })` mỗi khi hook đặt `notice`, rồi xoá `notice` để thông báo lặp lại vẫn hiện lại (vd "Mất kết nối bảng vẽ, đang thử lại..." ở mỗi lần thử nối). Toast tự tắt sau 5 s (`DEFAULT_TOAST_TIMEOUT` trong `Toast.tsx` v0.18.1). Phạm vi: chỉ thông báo đồng bộ bảng vẽ (user chốt); lỗi AI vẫn ở panel AI.
- **Kiểm:** `npx tsc --noEmit` exit 0, `next lint` không cảnh báo (không chạy `next build` vì dev server native đang chạy).
- **Commit:** `2ebb50e` `feat: thông báo đồng bộ bảng vẽ dùng toast của Excalidraw`.

## 2026-11-13 — Whiteboard: xem lại bảng của buổi đã kết thúc (đề cương §5.8)

- **Vì sao:** đề cương §5.8 "xem lại hoặc khôi phục nội dung sau khi phiên học kết thúc"; nút "Xem lại" ở tab Buổi học đã có nhưng mở trang meeting → `joinMeeting` 409. Thiết kế ngắn, user duyệt 2026-11-13. Không làm clone (`clonedFrom`).
- **Backend:** `WhiteboardService.getEndedBoard` + `WhiteboardController` `GET /meetings/:meetingId/whiteboard` (module whiteboard thêm `PassportModule` cho `JwtAuthGuard`): 400 id sai → 404 → 403 (thành viên phòng theo `roomId` của meeting) → 409 nếu chưa `ENDED` → giải nén `elementsGzip` (đọc không `lean` để có `Buffer`); chưa có bản lưu → bảng rỗng. Response `meetingId`, không `_id`.
- **Frontend:** trang `/meetings/[meetingId]/board` + `WhiteboardReview` (tải bản lưu, Excalidraw `viewModeEnabled` + `initialData { elements, scrollToContent }`, về `/login` nếu chưa đăng nhập, nút quay lại phòng); `MeetingsTab` prop `onReview` — nút "Xem lại" của buổi đã kết thúc mở trang này, buổi đang diễn ra vẫn "Tham gia".
- **Test:** 6 test service viết trước → fail → module whiteboard 77/77; backend `build` + `lint` exit 0. **Chạy thật** (script đồ bỏ, backend + Redis + Mongo thật, sau `docker restart backend-dev`): 12/12 — 409 khi đang diễn ra; HOST + thành viên xem lại 200, đúng 2 element còn hiển thị (tombstone không lưu), tiếng Việt + `version` giữ nguyên; người ngoài 403; chưa đăng nhập 401; id sai 400; không tồn tại 404; buổi không vẽ → bảng rỗng. Laser ở tầng socket: B nhận `tool: "laser"`, `button: "down"`.
- **Frontend kiểm:** `tsc --noEmit` exit 0, `next lint` sạch. Trang `/meetings/[id]/board` trên dev server trả **500** (body rỗng) trong khi trang cũ 200: `.next` đang lẫn sản phẩm `next build` lúc 21:48 (do tôi chạy build khi dev server native đang chạy) → chờ user xoá `.next` + chạy lại `npm run dev` rồi kiểm lại.
- **Tài liệu:** `endpoint.md` thêm endpoint; PROJECT_CONTEXT dòng "Persisted snapshot".
- **Sửa sau khi user test (2026-11-13):** user mở buổi đã kết thúc qua trang meeting (`/meetings/:id`) → màn "Không thể vào cuộc họp"; nút **"Xem bản vẽ"** (code có từ trước) thực ra gọi `retry` → `joinMeeting` → 409 lặp mỗi lần bấm. Sửa: nút này chuyển sang `/meetings/:id/board` (không thêm nút "Thử lại" — user không muốn). Chưa commit (user tự commit). `tsc` + lint sạch; trang board của buổi đó trả 200, Mongo có bản lưu 3 element.

## 2026-11-16 — Thống kê cuộc họp theo tuần trên dashboard

- **Đã làm:** `GET /meetings/me/stats` trả số cuộc họp user đã tham gia và tổng thời gian tham gia trong tuần lịch hiện tại (Thứ Hai–Chủ Nhật, giờ Việt Nam). Chỉ tính meeting đã `ENDED`, lọc theo `endedAt`; dashboard hiển thị số buổi và tổng thời lượng. Dùng `meeting_participants.totalDurationSeconds` đã được chốt khi meeting kết thúc nên không cộng thời gian cuộc họp đang mở.
- **Kiểm tra:** test `meetings.service.spec.ts` 53/53 pass; backend build + lint pass; frontend `tsc --noEmit` + lint pass.
- **Lệch khỏi tài liệu:** `[phát sinh kỹ thuật]` thống kê cá nhân theo tuần phục vụ dashboard, không được nêu trực tiếp trong đề cương đã duyệt.
- **Commit:** `2716136` `feat: thêm thống kê cuộc họp theo tuần` (PR #12, merge `f33bfc7`).


## 2026-12-09 — Quên mật khẩu bằng reset-link email
- **Đã làm:** thêm `POST /auth/forgot-password` và `POST /auth/reset-password`; reset token 32 byte được lưu SHA-256, hết hạn 15 phút và chỉ dùng một lần; đặt mật khẩu mới thu hồi mọi refresh token. Gửi email bằng Nodemailer qua SMTP; frontend thêm trang `/forgot-password` xử lý API và trang `/reset-password?token=...`.
- **Cấu hình:** thêm `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` trong `backend/.env`.
- **Tài liệu:** cập nhật `docs/api/endpoint.md` và thêm ADR-040.
- **Kiểm tra:** auth service 23/23 test pass; backend build pass; frontend build pass.
- **Chạy thật 2026-12-09:** rebuild/restart backend + frontend; `POST http://localhost:3001/auth/forgot-password` email không tồn tại trả `404` body `{ message: "Email chưa được đăng ký" }`; `/forgot-password` trả `200`.
- **Kiểm tra:** auth service 24/24 pass; backend build pass; frontend build pass.


## 2026-11-19 — Presence realtime trên trang phòng

- **Đã làm:** thêm event subscribe/heartbeat/unsubscribe riêng cho trang phòng; trạng thái online lưu Redis Set với TTL mỗi user, fan-out qua Socket.IO Redis adapter và chỉ offline khi socket cuối cùng rời phòng. RoomView nhận snapshot/thay đổi và truyền trạng thái vào danh sách thành viên. Presence trang phòng không làm thay đổi attendance do LiveKit webhook quản lý.
- **Hiển thị:** breakpoint mobile ≤760px trước đây ẩn nhãn presence; hiện nhãn được đặt dưới thông tin thành viên.
- **Tài liệu:** cập nhật PROJECT_CONTEXT §9, API Socket.IO và ADR-035; `[phát sinh kỹ thuật]` vì cách xác định “đang hoạt động” trên trang phòng không được nêu cụ thể trong đề cương.
- **Kiểm tra:** gateway + publisher 42/42 test pass; backend lint/build pass; frontend `tsc --noEmit` và lint hai file TypeScript thay đổi pass. CSS responsive kiểm tra bằng diff; chưa chạy thật qua Docker.
- **Commit:** `9b08920` `search messages` (gộp chung, PR #13).

## 2026-11-19 — Tìm tin nhắn trong phòng (ADR-036) — ghi bù 2026-12-08

- **Ghi bù:** mục này viết lại từ diff + ADR, không có ghi chép lúc làm.
- **Đã làm:** `GET /rooms/:roomId/messages/search?q=` — regex đã escape, không phân biệt hoa/thường, `q` 1–100 ký tự, mặc định 20 kết quả mới nhất (tối đa 50), cursor `before`; chỉ thành viên phòng. `GET /rooms/:roomId/messages` thêm `around=<messageId>` để mở cửa sổ ngữ cảnh quanh một kết quả (không dùng chung với `before`). Frontend: ô tìm trong `RoomChat`, bấm kết quả thì nhảy tới tin nhắn.
- **Tài liệu:** ADR-036, `endpoint.md` mục Chat, PROJECT_CONTEXT.
- **Kiểm tra:** commit có thêm test ở `chat.service.spec.ts`; số pass / build / lint **không được ghi lại**.
- **Commit:** `9b08920` `search messages` (gộp chung với presence, email thành viên, CTA ở 3 mục trên; PR #13).

## 2026-11-19 — Lọc chat phòng / cuộc họp — ghi bù 2026-12-08

- **Ghi bù:** viết lại từ diff.
- **Đã làm:** frontend `RoomChat` có 3 nút lọc "Tất cả" · "Chat phòng" · "Cuộc họp" dựa vào `meetingId` của tin (`null` = chat phòng); chỉ lọc tin đã tải ở client. Type chat frontend thêm `meetingId`. Sau đó (`f6c34f5`) API tìm tin nhắn thêm `scope` = `all` · `room` · `meeting` (`IsIn`, mặc định `all`) để lọc phía server.
- **Kiểm tra:** commit chỉ sửa frontend + CSS; test `scope` ở `chat.service.spec.ts` (commit `f6c34f5`); kết quả chạy **không được ghi lại**.
- **Commit:** `01e3ba8` `add chat filter` (PR #13).

## 2026-11-19 — Tìm kiếm toàn cục + chỉ báo "Có bảng vẽ" (ADR-037, ADR-038, ADR-039) — ghi bù 2026-12-08

- **Ghi bù:** viết lại từ diff + ADR.
- **Đã làm:**
  - `GET /rooms/search?q=` (`SearchMyRoomsQueryDto`): ô tìm ở header `AppShell`, chỉ trong các phòng user là thành viên. Bản đầu (`f6c34f5`, ADR-037) tìm cả tên phòng lẫn tiêu đề cuộc họp, mỗi loại tối đa 5; sau đó user chỉ cần tìm phòng → bỏ phần meeting (`4f297f9`, ADR-039 thay thế phần đó của ADR-037), API trả tối đa 5 phòng.
  - `GET /rooms/:roomId/meetings` trả thêm `hasWhiteboard` — `true` khi snapshot đã lưu có `elementCount > 0` (`WhiteboardService.listMeetingIdsWithElements`, một truy vấn cho cả trang); tab Buổi học hiện "Có bảng vẽ".
- **Tài liệu:** ADR-037, ADR-038, ADR-039; `endpoint.md` mục `GET /rooms/search` và `GET /rooms/:roomId/meetings`.
- **Kiểm tra:** commit có sửa test `rooms.service.spec.ts`, `meetings.service.spec.ts`, `whiteboard.service.spec.ts`; kết quả chạy **không được ghi lại**.
- **Commit:** `f6c34f5` `show status; search room, meeting`, `4f297f9` `delete search meeting` (PR #13, merge `514b301`).

## 2026-12-08 — Event thay đổi phòng `room:changed` + sửa `room:access_revoked` (nhánh `fix/event`, ADR-040)

- **Vì sao:** user báo trang phòng, `/rooms` và dashboard phải tải lại mới thấy đổi tên phòng, người mới vào, buổi học bắt đầu/kết thúc. Điều tra: chat và presence vẫn tới client (script 2 client: `chat:new` tới sau 203 ms), còn backend **không phát event nào** cho các thay đổi kia. Lúc user test, `frontend-dev` đang chạy trong Docker (167 % CPU, `mongo-dev` unhealthy). Đó là chuyện môi trường riêng, không phải nguyên nhân của lỗi này.
- **Thêm 2 chỗ sai:** (1) `revokeRoom` phát DISSOLVED vào kênh chat `room:{roomId}` → trang phòng không nhận; (2) kick/rời chỉ ép rời `room:`, không rời `room-page:` → người bị kick vẫn nhận presence.
- **User chốt (2026-12-08):** cập nhật cả trang phòng, `/rooms` và dashboard; xoá `meeting:ended` / `meeting:member_changed` khỏi §9 (LiveKit `DisconnectReason` đã lo); bị thu hồi quyền → báo lý do rồi về `/rooms`.
- **Đã làm:**
  - Backend: `RealtimePublisher.publishRoomChanged` (tới `user:{id}` của mọi thành viên, `data: {}`); `revokeUser` rời cả `room:` + `room-page:`; `revokeRoom(roomId, actorId, userIds)` phát tới `user:` và rời cả 2 kênh; `RoomAccessService.listMemberIds`; `RoomsService` / `MeetingsService` có `notifyRoomChanged` riêng (không bao giờ ném, lỗi chỉ ghi log), gọi ở sửa phòng, vào phòng (chỉ member mới), thêm, kick, rời, bắt đầu buổi học, kết thúc (chỉ khi `modifiedCount === 1`, sau `finalize`, bỏ qua `ROOM_DISSOLVED`).
  - Frontend: hook `features/room/hooks/useRoomEventsKey.ts` (1 socket, trả số tăng dần) cho `RoomListView` + `DashboardView`; `RoomView` gắn listener vào socket presence có sẵn: `room:changed` → `reloadKey`, `room:access_revoked` → toast theo lý do + về `/rooms` sau 1,5 s.
  - Tài liệu: spec + plan `docs/task/realtime/room_events_{spec,plan}.md`; PROJECT_CONTEXT §9 (thêm `room:changed`, sửa `room:access_revoked`, xoá 2 event meeting, đổi ví dụ cuối §9); `endpoint.md` mục Socket.IO; `architecture.md` ví dụ tầng event; ADR-040.
- **Kiểm tra:**
  - Test viết trước, fail đúng chỗ rồi mới code: publisher 4 fail → 12/12; room-access 1 fail → 13/13; rooms 7 fail → 62/62; meetings 3 fail → 61/61.
  - Toàn bộ backend: `npx vitest run` 20 file **391/391**; `npm run lint` exit 0; `npm run build` exit 0.
  - Frontend: `tsc --noEmit` exit 0; `next lint` 4 file đổi sạch. Không chạy `next build` vì dev server native đang chạy ở cổng 3000.
  - **Chạy thật** (sau `docker restart backend-dev`, script đồ bỏ 3 client H/A/B qua REST + Socket.IO thật): **15/15 PASS** — đổi tên (H, A nhận; B ngoài phòng không nhận; envelope đúng); B vào phòng (cả 3 nhận); vào lại khi đã là thành viên (không ai nhận); bắt đầu / kết thúc buổi học (cả 3 nhận đúng 1 lần, REST thấy ENDED); kick A (A nhận KICKED, H + B nhận `room:changed`, A không nhận; sau đó A **không còn** nhận presence); giải tán (H + B nhận DISSOLVED, A không, không phát `room:changed`). Log backend không có lỗi.
- **Chưa kiểm:** UI trên trình duyệt (toast, chuyển trang, danh sách tự tải lại). Webhook `room_finished` tới muộn hơn khung chờ 1,5 s của script thì chỉ có unit test (`modifiedCount 0` → không phát) bảo đảm.
- **Dữ liệu thử còn trong DB dev:** user `re_*` / `rt_*`, phòng `re *` (đã giải tán), `rt *`.
- **Commit:** chưa (user tự commit).

## 2026-12-16 — Theme chat ngày/đêm và căn tin nhắn own
- **Code:** đổi `.chat-context` sang màu sáng mặc định, thêm màu tối theo `.dark-app` / `.meeting-workspace.dark`. Căn bubble own về bên phải và đồng bộ CSS với class `room-message-bubble` đang dùng trong `MeetingChat.tsx`.
- **Nguyên nhân lệch:** CSS trước đó chỉ nhắm `.chat-message-bubble` trong khi JSX đang dùng `.room-message-bubble`, nên style căn phải không áp dụng.
- **Kiểm tra:** chưa chạy build.
- **Commit:** chưa (user tự commit).

## 2026-12-16 — Theme ngày/đêm cho nhãn cuộc họp trong chat
- **Code:** thêm màu nền, viền, chữ, ngày và dấu phân cách cho `.meeting-message-badge` ở chế độ tối; chế độ sáng giữ nguyên.
- **Kiểm tra:** chưa chạy build (thay đổi CSS).
- **Commit:** chưa (user tự commit).

## 2026-12-16 — Theme ngày/đêm cho hàng thông tin chỉ đọc
- **Code:** thêm màu tối cho `.read-only-row` và biểu tượng / mô tả trong trang hồ sơ; màu sáng giữ nguyên.
- **Kiểm tra:** chưa chạy build (thay đổi CSS).
- **Commit:** chưa (user tự commit).

## 2026-12-16 — Ẩn presence ở màn hình hẹp
- **Code:** ẩn nhãn `.presence` trong hàng thành viên tại breakpoint `max-width: 760px`; chấm online trên avatar vẫn giữ nguyên.
- **Kiểm tra:** chưa chạy build (thay đổi CSS).
- **Commit:** chưa (user tự commit).

## 2026-12-16 — Đồng bộ giao diện trống với theme ứng dụng
- **Code:** đổi Tailwind `dark:` variant để theo `.dark-app` của ThemeContext; trạng thái trống ở Dashboard, danh sách phòng và danh sách cuộc họp đồng bộ với lựa chọn day/night trong app, không phụ thuộc theme hệ điều hành.
- **Điều chỉnh:** dùng nền màu trơn, bỏ gradient; trạng thái trống Dashboard dùng nền night `#1f242e`.
- **Kiểm tra:** chưa chạy build.
- **Commit:** chưa (user tự commit).

## 2026-12-16 — Chặn render route riêng tư khi chưa đăng nhập
- **Code:** thêm kiểm tra route tại `frontend/src/providers/AppProviders.tsx`; các trang dashboard, phòng, cuộc họp, hồ sơ, cài đặt và link tham gia chỉ render sau khi AuthContext kiểm tra phiên. Chưa có phiên thì giữ màn hình chờ và chuyển đến `/login`; `/join/:code` giữ `returnUrl`.
- **Quyết định kỹ thuật [phát sinh kỹ thuật]:** dùng guard phía client thay vì Next.js middleware vì refresh cookie đang giới hạn `Path=/auth`; giữ nguyên phạm vi cookie, không mở rộng cookie sang mọi route.
- **Kiểm tra:** `npm run build` exit 0. Có các cảnh báo lint `<img>` và ref cleanup ở các file không thuộc thay đổi.
- **Commit:** chưa (user tự commit).

## 2026-12-09 — Chuông thông báo qua Redis (nhánh `feature/notification`, ADR-041)

- **Vì sao:** user muốn có thông báo "như các app bình thường, đơn giản". User chốt: **không thêm DB mới**; người offline lúc sự việc xảy ra thì khi online vẫn thấy. Nhánh tách từ `fix/event` `af6558e`, vì dùng lại kênh `user:{id}` và publisher của ADR-040.
- **Đã làm:**
  - Backend: `NotificationType` (`shared/enums.ts`); `RedisService.lrange`; `RealtimePublisher.publishNotification`; module `notifications` (`NotificationsService.notify` / `list` / `markRead`, `GET /notifications`, `POST /notifications/read`, đăng ký `AppModule`). `notify` bỏ người thực hiện, ghi List Redis cho từng người nhận (`LPUSH` + `LTRIM 0 19` + `EXPIRE` 7 ngày), rồi đẩy realtime, và không bao giờ ném lỗi. Phần tử hỏng đọc từ Redis thì bỏ qua. `RoomsService.sendNotification` (đọc tên phòng + tên người thực hiện để ghép câu) được gọi ở vào bằng mã (báo HOST), thêm, kick, giải tán. `MeetingsService.notifyMeetingStarted` được gọi ở `startMeeting`.
  - Frontend: `services/notification.service.ts`; `features/notifications/components/NotificationBell.tsx` thay nút chuông tĩnh trong `AppShell`: tải danh sách mỗi lần socket kết nối, nhận `notification:new`, hiện số chưa đọc (bỏ chấm đỏ cố định), mở chuông thì đánh dấu đã đọc, bấm thông báo mở phòng (trừ KICKED / ROOM_DISSOLVED). CSS dùng lại `.global-search-*`.
  - Tài liệu: spec + plan `docs/task/notification/`; PROJECT_CONTEXT §9; `endpoint.md` mục Notifications; DB_DESIGN phần E (2 key Redis); ADR-041.
- **Kiểm tra:**
  - Test viết trước, fail đúng chỗ rồi mới code: publisher 2 fail → 14/14; notifications (module chưa có) → 9/9; rooms 4 fail → 68/68 (1 test tự sửa vì mock chain sai, không phải lỗi code); meetings 1 fail → 64/64.
  - Toàn bộ backend: `npx vitest run` 21 file **411/411**; lint exit 0; build exit 0.
  - Frontend: `tsc --noEmit` exit 0; `next lint` 3 file sạch; `npm run build` exit 0 (lúc đó cổng 3000 trống).
  - **Chạy thật** (sau `docker restart backend-dev`, script đồ bỏ 3 user): **14/14 PASS**:
    - HOST online nhận "Lan vừa vào phòng …" ngay, envelope đúng, người thực hiện không nhận.
    - A, B offline lúc HOST thêm B và bắt đầu buổi học → `GET` thấy đúng thông báo, mới nhất trước, đúng số chưa đọc; HOST không nhận thông báo do chính mình làm.
    - `read` → 204, chưa đọc về 0; A online bị kick nhận ngay, sau mốc đọc tính là 1 chưa đọc.
    - Giải tán: B nhận, A (đã bị kick) và HOST không nhận; không token → 401.
    - Đọc thẳng Redis: `LLEN` của B = 3, TTL 604.792 s (~7 ngày), `readAt` có TTL, JSON đúng hình dạng.
  - Lần chạy đầu gặp `502` khi tạo buổi học: LiveKit `createRoom` trả "Unknown internal error", lần sau qua. Lỗi ở máy chủ media, xảy ra trước code thông báo, chưa điều tra thêm.
- **Chưa kiểm:** UI chuông trên trình duyệt (badge, panel, đóng khi bấm ra ngoài, chuyển trang).
- **Sửa sau khi user test trình duyệt (2026-12-09):** (1) panel bị bóp còn ~38 px vì `.global-search-results` khai báo sau `.notification-panel`, cùng độ ưu tiên nên `width: 100%` / `left: 0` đè lên → đổi selector thành `.global-search-results.notification-panel`; (2) badge số đặt ở góc trong nút nên che icon chuông → dời ra ngoài góc (`top/right: -7px`).
- **Dữ liệu thử còn trong DB dev / Redis:** user `nt_*`, phòng `Nhóm …` (đã giải tán), key `notifications:*` của các user đó (tự hết hạn sau 7 ngày).
- **Commit:** chưa.

## 2026-12-06 — Google login bật bằng cấu hình; chốt nền tảng deploy

- **Google login:** code đã có sẵn (strategy, guard, `/auth/google`, `/auth/google/callback`, trang `/auth/callback`). User tạo OAuth client trên Google Cloud và thêm `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_CALLBACK_URL` vào `backend/.env` — không đổi code. Lỗi nhỏ chưa sửa: `google.strategy.ts` ghép `givenName` + `familyName` không có dấu cách.
- **Deploy:** ADR-045 — VPS = Oracle Cloud Always Free (ARM); LiveKit Cloud khi dev, tự host khi production + benchmark. Đã kiểm `livekit/livekit-server:v1.13.7` và `mongo:7` có bản arm64.
- **Lệch tài liệu đã giải thích:** `backend/.env` đang trỏ LiveKit Cloud trong khi các mục cũ ghi "LiveKit tự host" — nay theo ADR-045 (Cloud chỉ cho dev). Container `livekit` trong `docker-compose.yml` vẫn chạy khi dev nhưng backend không dùng.
- **Commit:** chưa.

## 2026-12-06 — Deploy thử free (branch `test/deploy_free_all`) — chỉ để máy khác truy cập, không thay ADR-045

- **Đã làm:** (1) `cookieOptions()` đọc `COOKIE_SAMESITE`: `none` → `SameSite=None` + `secure`; giá trị khác → `lax` như cũ. Cần vì Vercel `*.vercel.app` và Render `*.onrender.com` khác site. `[phát sinh kỹ thuật]` — cookie bên thứ ba: Chrome chạy, Safari chặn. (2) `main.ts` nghe đúng `PORT` thay vì số cứng 3001 (Render đặt `PORT`; dev vẫn 3001). Thêm `COOKIE_SAMESITE` vào `backend/.env.example`.
- **Nền tảng thử:** Vercel (FE) + Render free (BE, Key Value) + MongoDB Atlas M0 + LiveKit Cloud. Render free ngủ sau 15 phút, khởi động lại ~1 phút; không dùng để đo.
- **Kiểm tra:** `npm run lint` (oxlint) pass; `npm run build` pass (`dist/main.js`); `vitest run src/modules/auth` 25/25 pass. Chưa deploy thật.
- **Commit:** chưa.

## 2026-12-09 — Màn trước khi vào buổi học (PreJoin) + chỉ báo chất lượng kết nối

- **Vì sao:** rà soát chức năng (2026-12-09). Vào buổi học thì mic + camera luôn bật ngay (`LiveKitRoom audio video` gắn cứng); 2 công tắc "Bật micro/camera khi tham gia" ở Cài đặt chỉ là `useState`, không lưu, không dùng. User duyệt làm B1 + B2 + nối trang Cài đặt. Truy vết: đề cương §5.5 "kiểm soát camera và microphone … hiển thị thông tin và trạng thái của các thành viên".
- **Đã làm (chỉ frontend, không thêm dependency, dùng sẵn `@livekit/components-react` 2.9.24):**
  - `MeetingWorkspace`: `joinMeeting` vẫn chạy ngầm như cũ (lỗi 409 vẫn hiện ngay). Có token → hiện `PreJoin` (xem trước camera, chọn thiết bị, bật/tắt) + nút "← Về phòng"; bấm "Vào buổi học" mới render `LiveKitRoom` với `audio`/`video` theo lựa chọn, `deviceId` đưa vào `audioCaptureDefaults` / `videoCaptureDefaults` (giữ 360p). "Vào lại" giữ lựa chọn cũ, không hỏi lại.
  - `PreJoin` mặc định bắt nhập username (đọc mã nguồn thư viện): điền `user.displayName`, `onValidate={() => true}`, ẩn ô bằng CSS `.meeting-prejoin`. Tên hiển thị trong buổi học vẫn lấy từ token backend.
  - `VideoRail`: `ConnectionQualityIndicator` góc trên trái mỗi ô camera (không có ở ô chia sẻ màn hình), màu theo `data-lk-quality`.
  - `SettingsView`: 2 công tắc mic/camera dùng `usePersistentUserChoices` (khoá localStorage `lk-user-choices`); chỉ render sau khi mount để tránh lệch hydrate.
  - **Sửa cùng ngày (user chốt):** Cài đặt là mặc định duy nhất, chỉ đổi khi user vào Cài đặt. `PreJoin` dùng `persistUserChoices={false}` (không đọc/ghi lựa chọn lần trước), `defaults` bật/tắt lấy từ Cài đặt qua `usePersistentUserChoices({ preventSave: true })` (chỉ đọc). Đánh đổi: không nhớ thiết bị đã chọn, mỗi lần vào bắt đầu từ thiết bị mặc định của hệ điều hành. Công tắc "Bật thông báo" vẫn chỉ là state (ngoài phạm vi). Mặc định khi chưa lưu: cả hai bật (mặc định của LiveKit; trước đây UI để mic tắt).
  - **Sửa lỗi cùng ngày — buổi học mở trước khi host vào:** `RoomView` gọi `startMeeting` ngay khi bấm "Bắt đầu ngay" → backend tạo room LiveKit + meeting `ACTIVE` + `room:changed` + chuông cho thành viên, rồi host mới tới PreJoin. Host chờ ở PreJoin quá `MEETING_AUTO_END_AFTER_MIN` (3 phút) mà chưa ai vào → LiveKit đóng room trống (`auto_create: false`) → buổi học tự kết thúc, bấm vào bị lỗi / 409. Sửa (user chọn cách 1): `StartMeetingDialog` hiện tên buổi học + `PreJoin` (mặc định từ Cài đặt, không lưu); bấm "Bắt đầu ngay" mới gọi `startMeeting`, chuyển `/meetings/:id?roomId&mic&cam&micId&camId`. `page.tsx` chỉ nhận `mic`/`cam` = `0`/`1` (sai dạng → hiện PreJoin bình thường), id thiết bị cắt 200 ký tự; `MeetingWorkspace` prop `startChoices` → vào thẳng LiveKit, rồi `history.replaceState` xoá tham số (F5 lại thì có PreJoin). Thành viên vào buổi đang diễn ra vẫn qua PreJoin ở trang meeting. Backend không đổi.
- **Kiểm tra:** `npx tsc --noEmit` exit 0; `next lint` 3 file sạch. Không chạy `next build` (tránh ghi đè `.next`); dev server không chạy nên chưa mở trang. Sau khi sửa lỗi host: `tsc` exit 0, `next lint` 4 file (`MeetingWorkspace`, `StartMeetingDialog`, `RoomView`, `meetings/[meetingId]/page.tsx`) sạch.
- **Chưa kiểm:** trên trình duyệt — xem trước camera, chọn thiết bị, vào với mic/camera tắt, "Vào lại", chỉ báo kết nối, công tắc Cài đặt → PreJoin (đổi ở PreJoin không làm đổi Cài đặt).
- **Commit:** chưa (user tự commit). Lưu ý: `globals.css` cũng đang có thay đổi chưa commit của nhánh notification.

## 2026-12-10 — Yêu cầu vào phòng & lời mời (ADR-042)

- **Vì sao:** user yêu cầu: nhập mã / link phải được HOST duyệt; HOST mời thì người được mời phải chấp nhận; có transaction, xử lý race, giới hạn số lượng, TTL. Spec + plan: `docs/task/membership/membership_request_{spec,plan}.md`.
- **Đã làm (theo plan Task 1–13):**
  - Hạ tầng: Mongo chuyển sang single-node replica set `rs0` (`docker-compose.yml`: `--replSet rs0`, healthcheck tự `rs.initiate`); `MONGO_URI` của container backend thêm `?replicaSet=rs0`; `backend/.env.example` cho chạy native: `localhost:27018/...?directConnection=true`. Dữ liệu cũ giữ nguyên (83 phòng / 383 user / 357 thành viên trước = sau).
  - Backend: collection `room_requests` (REQUEST | INVITE, unique `{roomId, userId}`, TTL 3 ngày); `RoomNotifier` (tách nguyên 2 helper báo tin khỏi `RoomsService`); `MembershipRequestsService` (transaction "thành thành viên": claim → giữ chỗ `status ACTIVE, memberCount < 50` → tạo member; emit sau commit); `joinRoom` trả `{ status: JOINED | PENDING }`; kick / rời trong transaction; giải tán xoá yêu cầu chờ; 6 route mới, bỏ `POST /rooms/:roomId/members`; `NotificationType` thêm 5, bỏ `MEMBER_ADDED` / `MEMBER_JOINED`.
  - Frontend: khối "Lời mời vào phòng" ở `/rooms` (`RoomInvitations`); nhập mã → thông báo "chờ host duyệt" (`RoomListView`, `DashboardView`); `/join/:code` hiện màn "Đang chờ host duyệt"; tab Thành viên của HOST có "Chờ duyệt" / "Đã mời" + số chờ duyệt trên tab; `InviteDialog` đổi sang "Mời thành viên", lỗi hiện trong hộp thoại; chuông: `JOIN_DECLINED` không điều hướng, `INVITED` mở `/rooms`.
  - Docs: DB_DESIGN (B.1, C.0, C.11, bảng index), `endpoint.md` (join, mục "Yêu cầu vào phòng & lời mời", bảng `room:changed` + chuông), PROJECT_CONTEXT (§7.1, §7.8 kèm Limitations, §9), ADR-042.
- **Lệch so với plan:**
  - `import { Connection } from 'mongoose'` build + vitest qua nhưng **app không khởi động** trong Docker: mongoose là CJS, Node ESM không thấy named export `Connection` (`Model`, `Types` thì thấy). Sửa: `import type { Connection }` (chỉ dùng làm kiểu, token do `@InjectConnection` lo) ở `rooms.service.ts` + `membership-requests.service.ts`.
  - Plan sót `DashboardView` (hộp thoại "Tham gia phòng" ở dashboard cũng gọi `joinRoom`) → `tsc` báo; sửa giống `RoomListView` (đóng hộp thoại + dải thông báo xanh).
  - DB_DESIGN C.0 vốn không liệt kê `NotificationType` → chỉ thêm `RoomRequestType`; danh sách loại thông báo cập nhật ở `endpoint.md`.
  - Chuông lọc theo enum **chỉ với event socket**; danh sách `GET /notifications` không lọc → thông báo `MEMBER_ADDED` / `MEMBER_JOINED` cũ còn trong Redis vẫn hiện.
- **Kiểm tra:**
  - Backend: `npx vitest run` **442/442 PASS** (22 file; `membership-requests.service.spec.ts` 34 test mới viết trước, thấy fail rồi mới code), `npm run build` + `npm run lint` exit 0.
  - Mongo: `rs.status()` → `PRIMARY`; transaction abort thật (insert trong transaction rồi abort → 0 bản ghi); `room_requests` có đủ 4 index, TTL 259200 s.
  - Chạy thật trên Docker + replica set (script đồ bỏ ở scratchpad, 8 user): **26/26 PASS** — nhập mã → PENDING / nhập lại không tạo trùng / người ngoài 403 / HOST nhận `room:changed` + `JOIN_REQUESTED`; duyệt → vào được, duyệt lần 2 → 404, `JOIN_APPROVED`; **tranh chỗ cuối** (memberCount 49, duyệt 2 người song song) → đúng 1 thành công + 1 `409`, memberCount = 50, yêu cầu bên thua còn nguyên; **nhập mã đúng lúc HOST mời** → thành thành viên, không còn bản ghi chờ; chấp nhận / hủy / mời trùng; kick giữ memberCount = số `room_members`; **giải tán đúng lúc duyệt** → không vào được, không còn bản ghi chờ.
  - Frontend: `npx tsc --noEmit` exit 0, `next lint` sạch, `npm run build` exit 0 (cổng 3000 trống lúc build).
- **Chưa kiểm:** trên trình duyệt (kịch bản 2 tài khoản trong plan Task 12 Step 3).
- **Dữ liệu thử còn trong DB dev:** user `host_* / ua_* … ug_*` (`@test.dev`), phòng `mr <stamp>` (đã giải tán).
- **Lưu ý cho máy dev:** backend chạy native phải sửa `MONGO_URI` trong `backend/.env` thành `mongodb://localhost:27018/online-group-learning?directConnection=true` (file `.env` không bị sửa).
- **Commit:** chưa (user tự commit).

## 2026-12-10 — Giơ tay + thả cảm xúc trong buổi học (B3)

- **Vì sao:** rà soát chức năng (2026-12-09) mục B3; user chọn phương án (a): giơ tay lưu Redis để đúng khi reconnect / đổi instance, cảm xúc chỉ phát không lưu. Truy vết: đề cương §5.5 "tương tác giữa các thành viên" `[phát sinh kỹ thuật]`. Spec: `docs/task/reaction/reaction_spec.md`.
- **Đã làm:**
  - Backend: `shared/reactions.ts` (6 emoji dùng chung FE/BE); DTO `MeetingReactionDto` / `MeetingHandDto`; gateway `meeting:reaction` (volatile, không lưu) + `meeting:hand` (Redis Set `hand:{meetingId}`, TTL 24h); `meeting:snapshot` thêm `raisedHands`; `meeting:leave` tự hạ tay (mất kết nối thì không, để F5 / đổi instance vẫn giữ); giới hạn 5 lần / 10 s / user mỗi loại (Redis `INCR` + `EXPIRE`) → 429. Emit qua `RealtimePublisher` (`publishReaction`, `publishHand`).
  - Frontend: dùng chung socket whiteboard (`useWhiteboardSync` trả `live`, `WhiteboardCanvas` báo lên qua `onLiveChange`, giống AI); nút giơ tay + nút "Cảm xúc" (bảng 6 emoji) ở thanh điều khiển; ✋ trên ô camera người đang giơ tay; emoji bay lên ~3 s trên vùng bảng.
  - Docs: PROJECT_CONTEXT §9, `endpoint.md` (bảng Socket.IO whiteboard).
- **Không làm (theo spec):** HOST hạ tay người khác, thứ tự giơ tay, lưu lịch sử cảm xúc.
- **Kiểm tra:**
  - Backend: `npx vitest run` **459/459 PASS** (test mới viết trước, thấy fail rồi mới code), `npm run build` + `npm run lint` exit 0.
  - Frontend: `npx tsc --noEmit` exit 0, `next lint` sạch.
  - Chạy thật trên Docker (script đồ bỏ ở scratchpad, 2 user): **10/10 PASS** — chưa join → 403; snapshot có `raisedHands`; thành viên + người gửi nhận `meeting:hand`; vào sau thấy tay qua snapshot; nhận cảm xúc kèm tên; emoji lạ → 400; quá 5 lần / 10 s → 429; `meeting:leave` → mọi người nhận hạ tay.
- **Sự cố môi trường lúc kiểm (không phải lỗi code):** `livekit.yaml` `webhook.api_key` bản đã commit khác `LIVEKIT_API_KEY` trong `backend/.env` (đổi 2026-12-09) → bắt đầu buổi học 502, LiveKit tạo lại thì khởi động lại liên tục. Bản `livekit.yaml` trong working tree (chưa commit) đã khớp `.env` → LiveKit chạy lại bình thường.
- **Chưa kiểm:** trên trình duyệt.
- **Dữ liệu thử còn trong DB dev:** user `rhost_* / rmem_*`, phòng thử của script.
- **Commit:** chưa (user tự commit).

## 2026-12-13 — Gộp `origin/dev` vào `fea/curr_scope` trước khi mở PR

- **Vì sao:** user yêu cầu kiểm tra trước khi merge vào `dev`. `dev` có thêm quên mật khẩu (SMTP, `nodemailer`), upload avatar, đang nhập, xem trước ảnh, hoạt động gần đây.
- **Xung đột (2 file) và cách gỡ:**
  - `rooms.service.ts`: constructor giữ `usersService` của `dev` (`listMembers` / tìm thành viên ký URL avatar) + `notifier`, `connection`, `requestModel`, `requests` của nhánh; bỏ `notifications` (đã chuyển vào `RoomNotifier`). Bỏ `addMember` (nhánh đã thay bằng lời mời), kể cả phần avatar `dev` thêm vào hàm này.
  - `rooms.service.spec.ts`: giữ mock của cả hai bên, thứ tự tham số theo constructor.
- **Sửa thêm 2 lỗi nhỏ (git không báo):**
  - `realtime-publisher.service.spec.ts`: test `sendSnapshot` thiếu `raisedHands` (sót từ B3; vitest không kiểm kiểu nên vẫn pass, `tsc` báo lỗi).
  - `GET /rooms/:roomId/requests`: avatar đã upload lưu ở `avatarObjectKey` (`avatarUrl` bị đặt `null`) → `MembershipRequestsService.listRoomRequests` populate thêm `+avatarObjectKey` và gọi `usersService.resolveAvatarUrls`, giống `listMembers`. Test viết trước, thấy fail rồi mới sửa.
- **Kiểm tra:** backend `vitest` **475/475 PASS**, `build` + `lint` exit 0, `tsc` (gồm spec) chỉ còn 2 lỗi có sẵn từ trước (`whiteboard.lua.spec.ts`, `test/app.e2e-spec.ts`); frontend `tsc` exit 0, `next lint` chỉ cảnh báo trong code của `dev`. Không chạy `next build` (cổng 3000 đang có dev server).
- **Còn tồn (không do nhánh này):** `decisions.md` trên `dev` có ADR-040 / ADR-041 trùng số (Quên mật khẩu, Đang nhập trùng với `room:changed`, Chuông thông báo) → nên đổi thành ADR-043 / ADR-044.
- **Commit:** chưa — merge đang ở trạng thái `--no-commit`, user tự commit.

## 2026-12-13 — Mở buổi học sang tab mới

- **Vì sao:** user muốn vào buổi học mà vẫn giữ trang đang xem; trước đây `router.push` chuyển hẳn sang trang meeting.
- **Đã làm (chỉ frontend):**
  - `RoomView` — "Tham gia": `window.open("", "meeting-<meetingId>")`; tab mới còn `about:blank` thì mới điều hướng, tab đã có buổi học thì chỉ `focus()` (không mở tab thứ 2 — LiveKit đá 1 tab vì trùng identity; không tải lại tab đang họp).
  - `RoomView` — host "Bắt đầu ngay": mở tab trống **trước** `await startMeeting` (mở sau khi gọi API thì trình duyệt hay chặn popup), xong thì đặt `name = meeting-<id>` + điều hướng; API lỗi → đóng tab trống, báo lỗi ở tab phòng.
  - Trình duyệt vẫn chặn tab mới (`window.open` trả `null`) → `router.push` trong tab hiện tại như cũ.
  - `MeetingWorkspace.handleBack`: tab có `window.opener` (do trang phòng mở) → `window.close()`; dán link trực tiếp thì vẫn về trang phòng.
  - Giữ nguyên trong cùng tab: xem lại bảng của buổi đã kết thúc (`/meetings/:id/board`).
- **Đã kiểm khi thiết kế:** tab mới tự `/auth/refresh` bằng cookie (ADR-023); 2 tab refresh cùng lúc có ân hạn xoay vòng 10 s (`ROTATION_GRACE_MS`) nên không bị đăng xuất. Lựa chọn mic / camera của host vẫn đi qua URL.
- **Kiểm tra:** `npx tsc --noEmit` exit 0, `next lint` 2 file sạch. Chưa thử trên trình duyệt.
- **Sửa sau khi user thử (2026-12-14):** bấm "Rời cuộc họp" mà tab vẫn chạy buổi học. Gốc: `handleBack` gọi `window.close()` rồi dừng, coi như luôn đóng được; trình duyệt từ chối (chỉ tab script-closable mới đóng được — MDN) thì không có đường dự phòng, `LiveKitRoom` không bị tháo. Sửa: sau `window.close()` kiểm `window.closed` (chuẩn HTML: `true` ngay khi đóng được), còn `false` → điều hướng về trang phòng như cũ. Vì sao trình duyệt của user từ chối: chưa xác định (cần cảnh báo trong console). `tsc` exit 0, `next lint` sạch.
- **Commit:** chưa (user tự commit).

## 2026-12-14 — Fix nút "Bắt đầu cuộc họp" khi phòng đang có buổi học

- **Lỗi:** nút "Bắt đầu cuộc họp" ở `RoomHero` và đầu `MeetingsTab` luôn mở hộp thoại xem trước + gọi `POST /rooms/:id/meetings`, kể cả khi phòng đang có buổi học; thành viên thường cũng thấy nút. Host quay lại bấm nút này → 409, hoặc **tạo buổi mới** nếu buổi cũ là "buổi ma" (room LiveKit đã mất mà Mongo còn ACTIVE).
- **Sửa (chỉ frontend):** đang có buổi học → nút thành "Tham gia cuộc họp", mở đúng buổi đó (`openMeetingTab`); chưa có → chỉ HOST thấy "Bắt đầu cuộc họp". `RoomHero` thêm prop `hasActiveMeeting`, `onJoinMeeting`.
- **Đã test kịch bản trên backend Docker thật** (webhook LiveKit ký thật, script đồ bỏ ngoài repo): host rời → bấm bắt đầu lại → 409, chỉ 1 buổi ACTIVE; mọi người rời → `room_finished` → `AUTO_EMPTY`, `endedAt` = lúc người cuối rời, thời lượng từng người đúng. Backend đúng spec.
- **Nguồn "phòng ma" ngày 12/12:** container LiveKit bị tạo lại (16:47:54Z) → mất room trong RAM, không có `room_finished` → Mongo kẹt ACTIVE tới khi host bấm bắt đầu → tự hồi phục chốt `endedAt = now` (dư thời lượng). Đây là giới hạn đã ghi ở spec meeting §14 mục 3, 7 — **giữ nguyên** theo quyết định của user.
- **Kiểm tra:** frontend `npx tsc --noEmit` exit 0, `next lint` 3 file sạch. Không có test tự động (frontend chưa có framework test). Chưa thử trên trình duyệt.
- **Dữ liệu test:** đã xoá khỏi Mongo dev (2 user, 1 phòng, 4 buổi học + participant, refresh token) và Redis (thông báo, `wb:closed` của 4 buổi test).
- **Commit:** chưa (user tự commit).

## 2026-12-14 — Sự cố môi trường dev: trình duyệt và backend dùng 2 LiveKit khác nhau

- **Triệu chứng (user báo):** HOST bấm "Kết thúc" ở tab phòng, tab buổi học vẫn "Đã kết nối" video; chỉ bảng vẽ báo "Bạn chưa vào buổi học này".
- **Gốc:** `backend/.env` (đổi 2026-12-09) trỏ `LIVEKIT_URL` / `LIVEKIT_PUBLIC_URL` sang LiveKit Cloud, trong khi `docker-compose.yml` ghi đè `LIVEKIT_URL=http://livekit:7880` cho container backend → backend tạo / xoá room / kick trên **LiveKit local**, còn trình duyệt nhận `livekitUrl` = **Cloud** và họp ở đó. Bằng chứng: log LiveKit local 40 phút không có người tham gia nào; room bị xoá (`API_DELETE`) vẫn trống. Hệ quả kèm theo: kick không đẩy được khỏi video; room local trống → `IDLE_TIMEOUT` sau 3 phút → webhook `room_finished` → backend tự kết thúc buổi học dù mọi người vẫn họp trên Cloud.
- **Sửa (user chọn dùng LiveKit local):** `backend/.env` đổi `LIVEKIT_URL=http://localhost:7880`, `LIVEKIT_PUBLIC_URL=ws://localhost:7880` (giữ key / secret — LiveKit local nhận qua `LIVEKIT_KEYS`); `docker compose up -d backend` để nạp lại.
- **Kiểm tra (script đồ bỏ ở scratchpad):** 4/4 PASS — join trả `livekitUrl = ws://localhost:7880`; LiveKit local chấp nhận token (`/rtc/validate` 200); kết thúc buổi học → LiveKit local `closing room … API_DELETE`.
- **Ghi chú:** sau khi backend đổi `package.json` (vd `nodemailer` từ `dev`) phải `docker compose up -d --build backend` — image cài sẵn `node_modules`, chỉ mount `src`.

## 2026-12-14 — Fix số "người đang trong buổi học" ở trang phòng

- **Lỗi (user báo):** host ở một mình rời buổi học (không kết thúc), banner "Đang diễn ra" vẫn ghi "1 người đang trong buổi học".
- **Gốc:** frontend lấy `totalParticipants` (số người khác nhau từng vào, chỉ ghi khi buổi học **kết thúc** → luôn `0` lúc `ACTIVE`), rồi `|| 1` biến 0 thành 1 → con số luôn là 1, có 3 người hay không còn ai cũng vậy.
- **Sửa:**
  - Backend `listMeetings`: thêm `onlineParticipants` = `SCARD presence:{meetingId}` cho meeting `ACTIVE` (mỗi phòng tối đa 1 → tối đa 1 lệnh Redis); meeting `ENDED` → `0`. Đọc Redis nên đúng khi nhiều instance.
  - Frontend `RoomView` dùng `onlineParticipants`; `RoomOverviewTab` bỏ `|| 1`, bằng 0 thì hiện "Chưa có ai trong buổi học".
  - `docs/api/endpoint.md` ghi field mới.
- **Quyết định với user:** không bỏ khoảng chờ 3 phút trước khi tự kết thúc (bỏ chỉ che ca 1 người, còn làm host F5 / rớt mạng là kết thúc buổi học).
- **Lần 2 — tự cập nhật (user chọn phương án B):** lần đầu chỉ sửa nguồn dữ liệu, user thử thì thấy "Chưa có ai" dù đang họp. Hai nguyên nhân: (1) backend Docker vẫn chạy code cũ — `nest --watch` không thấy file đổi (bind mount từ ổ Windows), `dist/` chưa có `onlineParticipants`; (2) không có event khi vào / rời — `room:changed` lúc bắt đầu buổi học tới **trước** khi host vào LiveKit (presence = 0), sau đó không còn gì báo về. Sửa: webhook `participant_joined` / `participant_left` gửi `room:changed` khi `SADD` / `SREM` trả 1 (webhook gửi lại, tab thứ 2 không gửi). Frontend không đổi (đã nghe `room:changed`). Ghi sửa đổi vào ADR-040, PROJECT_CONTEXT §9, `endpoint.md`.
- **Kiểm tra:** test mới viết trước, thấy fail rồi mới sửa; backend `vitest` **479/479 PASS**. Backend `tsc` 9 lỗi, đúng bằng số trước khi sửa (`whiteboard.lua.spec.ts`, `test/app.e2e-spec.ts`). Frontend `tsc` exit 0. Sau `docker compose restart backend`, **user thử trên trình duyệt: hoạt động** (2026-12-14).
- **Commit:** chưa (user tự commit).

## 2026-12-14 — `/health` và `/ready` (A6, PROJECT_CONTEXT §7.6)

- **Vì sao:** rà soát chức năng mục A6 — `modules/health` chưa có controller; load balancer + nhiều instance (mục tiêu chấm điểm) cần liveness / readiness. Truy vết: PROJECT_CONTEXT §7.6.
- **Đã làm:**
  - `HealthController` (không `JwtAuthGuard`): `GET /health` → `{ status: "ok" }`, không kiểm DB; `GET /ready` → ping Mongo (`connection.db.admin().ping()`) + Redis (`RedisService.ping()` mới) song song, mỗi phép tối đa `PING_TIMEOUT_MS = 2000` → `200` hoặc `503 { status: "error", mongo, redis }`.
  - `HealthModule` (chỉ controller; Redis global, Connection từ `MongooseModule.forRoot`) đưa vào `AppModule`. Thư mục `dto/`, `schemas/` (chỉ `.gitkeep`) để nguyên.
  - Thời hạn 2 s là bắt buộc: client `redis` 4.7.1 mặc định xếp lệnh vào hàng đợi khi mất kết nối → `PING` treo, không báo lỗi.
  - Docs: `endpoint.md` mục Health.
- **Không làm (phần còn lại của §7.6, task riêng):** bắt `SIGTERM` → `server:draining` → chờ ~10 s → đóng; cấu hình nginx / LB (`infrastructure/nginx/conf.d` còn trống).
- **Kiểm tra:**
  - `health.controller.spec.ts` 6 test (viết trước, thấy fail rồi mới code): `/health` không đụng DB; cả hai lên → 200; Mongo lỗi / chưa kết nối → 503; Redis lỗi → 503; ping treo quá 2 s → `down`.
  - Backend `vitest` **485/485 PASS**, `build` + `lint` exit 0, `tsc` chỉ còn 2 lỗi có sẵn.
  - Chạy thật trên Docker: bình thường `/health` 200, `/ready` 200 (~0,03 s); `docker stop redis` → `/ready` 503 `redis: down` sau 2,02 s, `/health` vẫn 200; bật lại → 200; `docker stop mongo` → 503 `mongo: down` sau 2,03 s; bật lại → 200 (không cần restart backend).
- **Commit:** chưa (user tự commit).

## 2026-12-14 — Graceful shutdown khi nhận `SIGTERM` (phần còn lại của PROJECT_CONTEXT §7.6)

- **Vì sao:** load balancer / deploy thu hồi instance đang có kết nối; §7.6 yêu cầu ngừng nhận mới → `server:draining` → chờ ~10 s → đóng, client tự reconnect.
- **Đã làm:**
  - `ShutdownService` (`modules/health`): `drain()` bật cờ draining, gọi `RealtimePublisher.publishServerDraining()` (`namespace.local.emit('server:draining', {})` — chỉ socket của instance này), chờ `DRAIN_MS = 10_000`. Cờ là trạng thái của chính process đang tắt, không theo user / room → không vi phạm ràng buộc stateless.
  - `GET /ready` khi draining → `503 { status: "draining" }`, không ping DB.
  - `main.ts`: `process.once('SIGTERM')` → `drain()` → `app.close()` → `process.exit(0)` (client pub/sub của Redis adapter không do Nest đóng).
  - `docker-compose.yml`: backend `stop_grace_period: 20s` (mặc định 10 s sẽ SIGKILL giữa lúc rút).
  - Frontend không sửa: 1 instance thì reconnect sớm vẫn rơi vào chính instance đang tắt; client Socket.IO tự reconnect khi bị `transport close`.
  - Docs: PROJECT_CONTEXT §9 (`server:draining`), `endpoint.md` (mục Health + Tắt instance).
- **Lệch so với thiết kế đã duyệt:** thiết kế ghi `app.enableShutdownHooks()` + `beforeApplicationShutdown`. Đọc `@nestjs/core` đang cài: `close()` gọi `callDestroyHook()` (`onModuleDestroy` — `RedisService` đóng Redis) **trước** `callBeforeShutdownHook()` → Redis đã đóng ngay trong 10 s chờ. Đổi sang tự bắt `SIGTERM` trong `main.ts`, rút xong mới `app.close()`. Hành vi bên ngoài giữ nguyên.
- **Kiểm tra:**
  - Test viết trước, thấy fail rồi mới code: `shutdown.service.spec.ts` (2), `health.controller.spec.ts` thêm ca draining, `realtime-publisher.service.spec.ts` thêm ca `local.emit`. Backend `vitest` **489/489 PASS**, `build` + `lint` exit 0, `tsc` chỉ còn 2 lỗi có sẵn.
  - Chạy thật (`docker stop backend-dev`, script đồ bỏ nối socket + gọi `/ready` mỗi 0,3 s): t = 4,00 s gửi stop → socket nhận `server:draining {}` ngay, `/ready` 200 → **503 draining** (4,09 s); t = 14,06 s socket bị ngắt `transport close` (đúng 10 s sau); container `Exited (0)` — thoát sạch, không bị SIGKILL; `docker stop` mất 14,59 s < 20 s. `SIGTERM` đi qua được `npm run start:dev` → nest CLI tới process Node.
- **Chưa làm:** nginx / load balancer 2 instance (bước sau) — khi có thì kiểm client reconnect sang instance còn lại.
- **Commit:** chưa (user tự commit).

### Sửa theo review A6 (2026-12-14)
- **Issue 2 (xác minh + tái hiện thật trước khi sửa):** socket đang ở trang phòng (có presence) rồi `docker stop` → container **exit 1**, log `ClientClosedError: The client is closed` từ `redis.srem` trong `removeRoomPresence` ← `handleDisconnect`. Gốc: `app.close()` quit Redis (`callDestroyHook`) trước khi `dispose()` đóng Socket.IO; Nest gọi `handleDisconnect` không `await` / `catch` (`@nestjs/websockets` `web-sockets-controller.js`); image `node:20-alpine` thoát khi có unhandled rejection. Lần đo trước ra `Exited (0)` vì socket thử không vào trang phòng. Sửa: `try/catch` từng phòng trong vòng dọn presence của `handleDisconnect`, chỉ log, presence còn lại hết hạn theo TTL. Test viết trước (`meeting.gateway.spec.ts`: `srem` reject → không ném ra ngoài, phòng sau vẫn được dọn), thấy fail rồi mới sửa. Chạy lại kịch bản thật → **exit 0**, log `Không dọn được presence phòng … The client is closed`.
- **Issue 1 (không thêm code, ghi phần lệch):** "ngừng nhận kết nối mới" giao cho load balancer qua `/ready`; server vẫn `listen` trong 10 s rút. Đã đối chiếu tài liệu NGINX: health check chủ động (`health_check`) chỉ có ở NGINX Plus, bản OSS chỉ thụ động (`max_fails` / `fail_timeout`) → ghi giới hạn vào PROJECT_CONTEXT §7.6 (`[phát sinh kỹ thuật]`), chốt cách xử lý ở task nginx.
- **Minor:** `main.ts` lỗi khi tắt → `process.exit(1)` thay vì che thành 0; chú thích `SIGTERM` lần 2 tắt ngay (cố ý); thêm **ADR-043**. Không thêm test Mongo treo > 2 s (dùng chung `probe` với ca Redis treo đã có test).
- **Kiểm tra:** backend `vitest` **490/490 PASS**, `build` + `lint` exit 0, `tsc` chỉ còn 2 lỗi có sẵn.

## 2026-12-14 — NGINX load balancer, 2 backend instance (ADR-044)
- **Thiết kế** qua 1 vòng review: sửa 2 khẳng định sai của bản đầu (TTL 600 s → phải `valid`; DNS không bỏ IP khi đang rút), thêm `healthcheck` + `depends_on: service_healthy`, bỏ ý thêm `instance` vào `/health` (dùng `$upstream_addr` trong access log NGINX, không đổi contract). Số đo bản thử ở ADR-044.
- **Code:** `infrastructure/nginx/conf.d/default.conf` (mới); `docker-compose.yml`: service `nginx` (cổng 3001), backend bỏ `container_name` + `ports`, thêm `healthcheck` `/ready`. Mặc định 1 instance; `--scale backend=2` khi cần.
- **Lỗi gặp lúc làm:** healthcheck `wget http://localhost:3001/ready` luôn fail (`Connection refused`) vì `localhost` trong alpine ra `::1`, backend chỉ nghe IPv4 → đổi sang `127.0.0.1`.
- **Kiểm thật trên project (script đồ bỏ `lb-e2e.mjs`, chạy 2 lần, 15/15 PASS mỗi lần):** scale 1→2 dưới tải 0 lỗi (347 / 396 / 529 request qua các lần chạy); NGINX dùng instance mới 1,4–2,1 s sau khi healthy; 40 GET chia 20/20; Socket.IO khác instance trao đổi `meeting:hand` / `meeting:reaction` được; `docker stop` instance của member → `server:draining`, ngắt sau ~10,3 s, tự nối lại vào instance còn lại, snapshot đúng, exit 0; REST lúc dừng 0 lỗi.
- **Lệch / ghi chú:** tên container backend đổi thành `datn2627-backend-N` (lệnh `docker logs backend-dev` trong các plan cũ không còn đúng, để nguyên vì là lịch sử); CLAUDE.md thêm lệnh scale và lệnh dừng `nginx` trước khi debug native. Chưa làm: HTTPS/443, log `instanceId` bằng pino (task observability), đo E1/E2.
- **Commit:** chưa (user tự commit).

## 2026-12-16 — Sửa 2 lỗi giao diện frontend
- **Hộp thoại "Bắt đầu cuộc họp" tràn màn hình:** panel của `Modal` không giới hạn chiều cao, overlay `fixed` → nội dung (input + preview camera 16:10 + nút thiết bị + "Bắt đầu ngay" + "Hủy") cao hơn màn hình laptop bị cắt phần dưới, không cuộn được. Sửa `components/common/Modal.tsx`: `max-h-[calc(100dvh-2rem)] overflow-y-auto` (áp cho mọi modal). Đo bằng trang tĩnh mô phỏng + CSS LiveKit thật, Chrome headless viewport 559 px: trước panel tới 697 px, sau 543 px.
- **Chưa đăng nhập vẫn thấy khung dashboard trong lúc chờ `/auth/refresh`:** trên nhánh test đã sửa ở `AppShell`; khi đưa sang `dev` thì `dev` đã có `AuthRouteGuard` (`providers/AppProviders.tsx`, PR #19/#20) sửa cùng lỗi ở tầng cao hơn → bỏ phần chặn trong `AppShell`, giữ guard làm chỗ chặn duy nhất. Bổ sung cho guard: `returnUrl` cho mọi trang được bảo vệ (kèm query, trước chỉ `/join`); cờ `loggedOut` trong `auth.context` (bật khi tự đăng xuất, tắt khi login/register) → guard đưa về `/` thay vì `/login`. Gỡ redirect riêng trong `DashboardView` / `RoomListView` (guard đã lo).
- **Xác nhận đăng xuất:** nút "Đăng xuất" ở sidebar mở `ConfirmDialog` (dùng lại component có sẵn của room) → bấm "Đăng xuất" mới gọi `handleLogout`. Kiểm: `tsc` exit 0, lint `AppShell` chỉ còn cảnh báo `<img>` có sẵn.
- **Lệch:** redirect cũ dùng `?redirect=dashboard|rooms` (LoginForm không đọc tham số này) → nay dùng `returnUrl` mà LoginForm đã hỗ trợ.
- **Commit:** chưa (user tự commit).


## 2026-12-18 — Máy ứng dụng staging-ec2 và kiểm tra phân tải [GVHD-verbal]

- Chuẩn bị máy app riêng với Next.js standalone, hai NestJS replica, Nginx HTTPS và Redis dùng chung trong Docker. Xem `infrastructure/app/staging-ec2/README.md`. Giữ LiveKit trên máy media. REST dùng /api, Socket.IO dùng /meeting trên cùng origin, Nginx đổi Path của cookie refresh sang /api/auth. Giữ cách mở tab riêng và URL local cũ.
- Đưa @nestjs/config vào dependencies để chạy khi bỏ devDependencies. Cập nhật lockfile npm cho Next.js, cross-spawn, Mongoose và MongoDB driver. npm audit --omit=dev sau cập nhật còn 7 high ở backend, 14 high ở frontend, 0 critical. Cần tiếp tục rà soát trước khi mở rộng người dùng.
- Kiểm thử Docker Desktop riêng, HTTPS loopback, Mongo replica set một node, Redis và LiveKit thử. 40 GET /api/health thành công chia 20/20. Hai yêu cầu refresh đồng thời cùng cookie đi tới hai replica, trả 200. Hai WebSocket kết nối tới hai replica nhận được wb:ops, reconnect lấy lại snapshot. Logout trả 204 và dùng lại cookie bị 401. Script `tests/load/staging-session.mjs` tạo dữ liệu thử, chỉ dùng trên môi trường riêng.
- Đã bổ sung bước duyệt yêu cầu vào phòng cho `tests/load/wb-latency.mjs`. Một lần chạy local với WB_SIZES=2, hai backend, 10 giây mỗi kịch bản, máy đồng thời build frontend. Hình chữ nhật 162 mẫu, p50 11 ms, p95 29 ms. Nét vẽ tay 162 mẫu, p50 19 ms, p95 45 ms. Chưa đo năng lực tăng tải hay độ trễ trên AWS.
- Docker build thành công hai image (Next.js 15.5.31 và Mongoose 9.13.6). Chrome headless trên localhost, profile tạm, tab mới 390×844. Sau đăng ký bằng API ở tab đầu, mở /rooms và /meetings/:id trong hai lần thử riêng. Cả hai tab mới đều refresh HTTP 200 và ở lại trang được bảo vệ. Chưa xác minh camera, micro và Safari trên điện thoại thật.
- Đã triển khai hai image đã kiểm thử qua SSH lên t3.small Sydney, dùng Docker Compose tại /opt/datn-app. Bản đầu dùng tag staging. Chủ tài khoản tự cấp chứng chỉ cho https://russra.duckdns.org. HTTP 308, HTTPS trang chủ và login 200, /api/ready báo Mongo và Redis up, WSS Socket.IO bắt tay thành công. Certbot dry-run gia hạn thành công, deploy hook kiểm tra và reload Nginx. Hai NestJS replica trên cùng EC2 xử lý 20/20 trong 40 GET /api/health lần lượt từ chính EC2 qua HTTPS Nginx. Đây là kiểm tra phân phối, chưa đo throughput. Chưa triển khai Auto Scaling Group hay ALB.
- Đã chuyển BACKEND_ORIGIN trên máy media sang https://russra.duckdns.org/api khi LiveKit có 0 phòng. Phòng media tạm tạo và đóng thành công, hai POST /api/webhooks/livekit có chữ ký trả 200 trên hai replica khác nhau, POST thiếu chữ ký trả 401. Vercel/Render giữ làm dự phòng, khác Redis với deployment mới.
- Sau khi cập nhật Google OAuth, kiểm tra từ /api/auth/google thấy Google chấp nhận https://russra.duckdns.org/api/auth/google/callback và chuyển đến /v3/signin/identifier. Đã hết lỗi redirect_uri_mismatch ở bước này. Chưa đăng nhập bằng tài khoản thật.
- Sau khi cập nhật CORS S3, gửi OPTIONS đến URL ký sẵn từ EC2 app với Origin https://russra.duckdns.org và https://datn2627.vercel.app. Cả hai trả 200, phản hồi đúng từng origin và cho phép PUT với Content-Type. Trước đó domain DuckDNS trả 403. Chưa tải file thật trong lần kiểm tra này.
- Workflow GitHub Actions chưa chạy, cần cấu hình runner tin cậy nếu bật deploy.

## 2026-12-19 — Đưa 3 sửa lỗi từ nhánh deploy về dev
- **`backend/src/main.ts`:** `app.listen(3001)` → `app.listen(port)` — biến `port` đọc `PORT` nhưng trước đây không dùng (lấy từ `test/deploy_free_all`, Render đặt `PORT`). Dev `.env` = 3001 nên không đổi hành vi local.
- **`@nestjs/config` chuyển từ `devDependencies` sang `dependencies`:** code chạy thật dùng `ConfigService`, cài production bỏ dev-deps sẽ lỗi khi khởi động (lấy từ `staging-ec2`). `pnpm-lock.yaml` lấy theo staging (chỉ đổi đúng mục này); `package-lock.json` cập nhật bằng `npm install --package-lock-only` (chỉ bỏ cờ `dev` của `@nestjs/config` + 3 gói con) — **không** lấy lockfile staging vì nó còn nâng mongoose/mongodb.
- **`tests/load/wb-latency.mjs`:** từ khi vào phòng phải chờ HOST duyệt, script chỉ gọi `/rooms/join` nên user bench không vào được phòng → thêm bước HOST duyệt; mật khẩu bench ngẫu nhiên (`randomUUID`); URL socket tính bằng `new URL('/meeting', API)` (lấy từ `staging-ec2`).
- **Kiểm:** backend `npm run build` exit 0; `npm ls @nestjs/config --omit=dev` có gói; `WB_SIZES=2 node tests/load/wb-latency.mjs` vào backend Docker local → exit 0, 2 kịch bản đủ 161 mẫu, p95 11 / 17 ms.

## 2026-12-21 — Gợi ý tắt extension khi không kết nối được buổi học [phát sinh kỹ thuật]
- **Hiện tượng:** trên staging, một profile Chrome báo `could not establish signal connection: Encountered websocket error`, profile còn lại vào bình thường. Từ máy dev: DNS host LiveKit (`datn2627-rtc.duckdns.org`) phân giải được, `/` trả 200, `/rtc/validate` trả 401 khi không có token, bắt tay WebSocket tới `/rtc` với token giả trả 401 qua nginx → server ổn. Cửa sổ ẩn danh vào được; tắt hết extension thì vào được → do extension chặn WebSocket/WebRTC. Chưa xác định extension nào.
- **Sửa:** `frontend/src/features/meeting/components/MeetingWorkspace.tsx` — khi lỗi lúc kết nối đầu (`onError`), màn hình lỗi hiện thêm dòng gợi ý tắt extension chặn quảng cáo / VPN / chặn WebRTC hoặc mở ẩn danh. Không đổi các trường hợp mất kết nối khi đang họp.
- **Kiểm:** `tsc --noEmit` exit 0; `next lint` file đã sửa: không cảnh báo. Chưa xem giao diện trên trình duyệt.
- **Ghi báo cáo (Hạn chế):** kết nối media phụ thuộc môi trường trình duyệt; extension chặn WebRTC/WebSocket làm thất bại signaling tới SFU — giới hạn chung của ứng dụng WebRTC trên web.
- **Commit:** chưa.

## 2026-12-21 — AI model dự phòng · cài đặt phòng dùng dữ liệu thật · bảng vẽ trong meeting không bị cắt
- **AI hay báo "thử lại" [phát sinh kỹ thuật, sửa đổi ADR-034]:** gọi thật 10 lần `gemini-3.5-flash-lite` ~5 lần 503 "high demand", 1 lần thành công 30,2 s (> `AI_TIMEOUT_MS`); DB local không có `INVALID_OUTPUT` → nguyên nhân là Google quá tải, không phải prompt/DSL. User chọn thêm model dự phòng: `adapters/gemini-ai-provider.adapter.ts` — 503/429 ở model chính → gọi ngay `gemini-3-flash-preview` (cùng signal/hạn); mọi request gửi `thinkingConfig.thinkingLevel: 'minimal'`; reply trả kèm `model` (port thêm field tuỳ chọn) → `ai-assistant.service.ts` ghi `ai_requests.model` = model thật sự trả lời. Thêm 5 test (503/429 → dự phòng; cả 2 cùng 503 → `GEMINI_5XX`; 400 → không chuyển; service ghi model dự phòng; request có `thinkingConfig`).
  - **Đo thật:** cùng lúc `3.1-flash-lite`, `3.6-flash` cũng 503; `2.5-flash-lite` 404 (ngừng cho user mới); `gemini-3-flash-preview` 200. Qua adapter: lần chuyển sang dự phòng với thinking mặc định (`high`) → TIMEOUT 30 s; gọi thẳng dự phòng với `minimal` 3 lần → 2,2 / 6,5 / 6,9 s, đủ schema. Chưa chạy lại qua adapter sau khi thêm `minimal`.
  - **Kiểm:** `vitest run src/modules/ai-assistant src/modules/realtime` 141/141 pass; backend `npm run build` exit 0; `tsc --noEmit` cả backend còn lỗi có sẵn ở 3 spec không liên quan (brevo, whiteboard.lua, e2e). Container backend đã build lại, healthy.
  - **Chờ 40 s khi server từ chối AI:** gateway ném HttpException trong `ai:generate` (payload sai, chưa vào buổi học...) chỉ gửi `error`, không gửi `ai:status`, client không dừng chờ → user đợi đủ 40 s mới thấy "AI phản hồi quá lâu". Sửa `useWhiteboardSync.ts` (handler `error`): đang chờ AI thì `endAi("error", message)`. Đánh đổi: `error` không kèm requestId → nếu đúng lúc chờ AI có lỗi của thao tác khác thì yêu cầu AI cũng dừng (user tạo lại). Lỗi không phải HttpException (vd Redis) vẫn chờ 40 s — chưa sửa. Kiểm: `tsc` 0, lint sạch; Playwright (socket giả): server trả `error` → AIPanel báo "Bạn chưa vào buổi học này" sau 336 ms; đối chứng server im lặng → sau 5 s chưa báo lỗi (vẫn chờ bình thường).
- **Cài đặt phòng còn dữ liệu cứng:** `RoomSettingsDialog.tsx` hiển thị cứng avatar AN/MA/QH, "5 thành viên", "3 người đang trực tuyến" → nhận props `members`, `memberCount`, `onlineCount` từ `RoomView.tsx` (dữ liệu đã có: `listMembers`, presence `onlineUserIds`); tối đa 3 avatar thật + "+N"; presence chưa có thì ẩn dòng trực tuyến. Không thêm API. Kiểm: `tsc` 0, lint chỉ cảnh báo `<img>` như các avatar khác. Chưa xem trên trình duyệt.
- **Bảng vẽ trong meeting bị cắt khi thu nhỏ:** nguyên nhân — menu Excalidraw 0.18.1 giới hạn `max-height: calc(100vh - 150px)` theo cả màn hình, trong meeting khung bảng vẽ thấp hơn ~178 px → menu tràn, bị `.whiteboard { overflow: hidden }` cắt; ở chế độ lưới bảng vẽ là ô 16:9 cỡ camera nên Excalidraw chuyển giao diện compact, cắt thanh công cụ; `grid-auto-rows: minmax(120px, auto)` làm ô đè nhau khi thiếu chiều cao. Sửa: `WhiteboardCanvas.tsx` đo chiều cao khung (ResizeObserver) → biến CSS `--wb-height`; `globals.css` giới hạn menu theo `--wb-height`. Chế độ lưới (user chốt: giữ các ô bằng nhau): bảng vẽ vẫn là ô 16:9 cỡ camera nhưng **chỉ xem** — `WhiteboardCanvas` nhận `onOpen` → `viewModeEnabled` của Excalidraw + lớp phủ "Bấm để mở bảng vẽ"; bấm → `MeetingWorkspace` chuyển về giao diện mặc định (bỏ ghim camera nếu có) để vẽ. Kiểm: `tsc` 0, lint sạch; Playwright + Chrome headless (API/socket/LiveKit giả): menu nằm trong khung ở 1920×1080, 1600×650, 1280/1024/768×600; ô lưới 489×275 = ô camera (1280×720), 372×209 (768×600), view mode bật, bấm → `data-view=auto`, view mode tắt, đủ thanh công cụ. Chưa thử với LiveKit thật nhiều người, dark mode.
  - **Lệch:** ở chế độ lưới không vẽ trực tiếp được nữa (trước vẽ được trên ô nhỏ nhưng thanh công cụ bị cắt).
- **Commit:** chưa (nhánh `fix/21Dec`).

## 2026-12-22 — Sửa 4 lỗi responsive frontend (chỉ `globals.css`)
- **Rà soát (đọc code):** responsive có sẵn 3 mốc ≤1020 / ≤760 / ≤480 px. Sửa 4 chỗ:
  - **Meeting + sidebar mobile dùng `100vh`:** trên trình duyệt mobile `100vh` cao hơn phần nhìn thấy → thanh điều khiển meeting (có nút Rời) và đáy sidebar có thể bị thanh địa chỉ che. Thêm `height: 100dvh` sau dòng `100vh` (giữ `100vh` làm fallback) cho `.meeting-workspace` và `.sidebar` (≤1020).
  - **Bảng Cuộc họp cuộn ngang trên điện thoại:** `min-width: 780px` ở ≤1020 không được gỡ ở ≤760. Ở ≤760: bỏ min-width, ẩn hàng tiêu đề, xếp 2 dòng (tên + nút thao tác / thời gian + trạng thái), ẩn cột số thành viên — giống cách bảng Thành viên đã làm.
  - **Thanh tab phòng tràn ở màn hẹp:** ≤760 giảm `gap` 28→18 px, `overflow-x: auto`, nút tab `flex-shrink: 0`.
  - **Panel meeting (≤760) căn bằng `top: 62px; bottom: 67px`:** đè lên banner cảnh báo mic/camera → `.meeting-body { position: relative }`, panel `top: 0; bottom: 0`.
- **Kiểm:** frontend `npm run build` exit 0 (dev server không chạy); CSS build có các rule mới. **Chưa xem trên trình duyệt / thiết bị thật.**
- **Chưa sửa (chờ quyết):** ô tìm phòng bị ẩn ở ≤760; cột video ẩn ở ≤1020 chế độ Tự động; chữ trong meeting 7–9 px.
- **Commit:** chưa (nhánh `fix/21Dec`).

## 2026-12-23 — Tải ảnh trong chat thành mở ảnh / văng khỏi cuộc họp
- **Nguyên nhân:** `s3-object-storage.adapter.ts` ký URL ảnh `Content-Disposition: inline` (để xem trước), nút "Tải xuống" (`ChatFileAttachment.tsx`) dùng chung URL đó qua `<a download>`. URL S3 khác origin → trình duyệt bỏ qua `download`, mở URL ngay tab hiện tại: ở room thành xem ảnh, ở cuộc họp tab rời trang họp. File khác (attachment) vẫn tải bình thường.
- **Bằng chứng (Chrome thật, 2 server local khác cổng — script đồ bỏ ở scratchpad):** URL khác origin `inline` → không tải, tab rời app; `attachment` → tải, ở lại app; `<img>` trỏ URL `attachment` vẫn hiển thị (4×3), không tự tải.
- **Sửa (theo góp ý review: nhỏ hơn thiết kế query `?download=1`):** adapter luôn ký `attachment` cho mọi file; không đổi endpoint, port, frontend. Avatar dùng chung adapter, hiển thị qua `<img>` nên không đổi; khác biệt duy nhất: mở URL avatar/ảnh trong tab mới thì trình duyệt tải về (user chấp nhận).
- **Test:** thêm `s3-object-storage.adapter.spec.ts` (ký URL thật trên máy, đọc `response-content-disposition`): trước khi sửa ca ảnh trượt (`inline`), sau khi sửa 2/2 pass; `vitest run src/modules/chat src/modules/users src/modules/auth` 66/66 pass.
- **Build + thử thật:** backend `npm run build` exit 0 (lần đầu chết vì máy hết RAM, chạy lại sau khi user đóng bớt ứng dụng); container backend build lại, healthy. Script đồ bỏ qua backend Docker + S3 thật (`ap-southeast-1`): đăng ký → tạo phòng → upload PNG (PUT 200) → complete → `download-url` → S3 trả `Content-Disposition: attachment; filename*=UTF-8''ảnh thử.png`, `image/png`; Chrome ở origin khác: `<img>` hiển thị 4×3, nút tải (`<a download>` như `ChatFileAttachment`) → tải file "ảnh thử.png", tab ở lại trang. Phòng thử đã giải tán.
- **Vẫn văng khỏi cuộc họp sau khi sửa (user báo) — nguyên nhân thứ 2:** `<a download>` tới URL khác origin vẫn là một lượt điều hướng → Chrome bắn `beforeunload` trước khi biết phản hồi là file tải → livekit-client 2.23.0 mặc định `disconnectOnPageLeave: true` (nghe `beforeunload` / `pagehide`) tự `disconnect()` → `onDisconnected(CLIENT_INITIATED)` → `handleBack()` về trang room (`MeetingWorkspace.tsx`). Đo Chrome thật: `<a download>` → `["beforeunload"]`; iframe ẩn / `target=_blank` → không sự kiện nào, vẫn tải. Chọn iframe ẩn (`ChatFileAttachment.tsx`) vì `_blank` sau `await` có thể bị chặn popup ở Chrome thật (Playwright có thể tắt chặn popup nên kết quả `_blank` không đáng tin). Không tắt `disconnectOnPageLeave` (đóng tab thật cần ngắt sạch). App không có CSP / `X-Frame-Options`.
  - **Kiểm:** frontend `tsc` 0, lint sạch; S3 thật + Chrome: iframe → tải "ảnh thử.png", ở lại trang, `beforeunload`/`pagehide` = 0.
- **Chưa kiểm:** bấm nút trên giao diện thật của app (room, cuộc họp với LiveKit thật) — không chạy frontend dev vì máy thiếu RAM; cơ chế giống hệt đã thử ở trên.
  - **Đã kiểm sau merge (2026-12-23):** container backend build lại (healthy, có `DownloadUrlQueryDto` + ghim tin nhắn); user tự bấm thử trên app local — tải ảnh ở room và trong cuộc họp, ghim tin nhắn: OK. Backend 528 test pass, build 0; frontend `tsc` 0, lint 0.
- `docs/api/endpoint.md` mục download-url sửa theo.
- **Gộp test để tổng backend giữ đúng 512 (user yêu cầu, khớp số trong báo cáo):** trước gộp 519 (7 test thêm hôm nay). Gộp, không bỏ assertion nào: `gemini-ai-provider.adapter.spec.ts` (2 test env → 1; ca dự phòng 503/429 gộp vào test "nối text…"; bảng HTTP thêm cột số lần gọi fetch thay 3 test riêng), `ai-assistant.service.spec.ts` (ca model dự phòng gộp vào "JSON hỏng lần 1, lần 2 được"), `s3-object-storage.adapter.spec.ts` (it.each → 1 test lặp). `npx vitest run`: 27 file, 512 pass. Kiểm ngược: cố ý làm hỏng code (bỏ gọi dự phòng; ký lại ảnh `inline`) → 5 test gộp trượt; đã khôi phục code.
- **Commit:** `8b258f6` (nhánh `fix/21Dec`).
- **Merge với `c0e3c96` (bạn cùng nhóm sửa cùng lỗi, đẩy lên `origin/fix/21Dec`) — thay cho cách "luôn attachment" ở trên:** xung đột 3 file (`s3-object-storage.adapter.ts`, spec của nó, `endpoint.md`) → lấy bản `c0e3c96` (query `?download=1` + `DownloadUrlQueryDto`; ảnh xem trước / avatar giữ `inline`). `ChatFileAttachment.tsx` tự gộp: gọi `getDownloadUrl(..., true)` (của `c0e3c96`) **và** tải qua iframe ẩn (của `8b258f6`) — bản `c0e3c96` một mình vẫn dùng `<a download>` nên vẫn văng khỏi cuộc họp (nguyên nhân thứ 2 ở trên). Test gộp "luôn attachment" của S3 bỏ theo, dùng test của `c0e3c96`.

## 2026-12-23 — Hẹn lịch họp [phát triển thêm] (ADR-046)
- **Spec/plan:** `docs/task/meeting/meeting-schedule-spec-plan.md`. Nhóm chốt: chỉ HOST hẹn / huỷ, hiện ở dashboard + tab Cuộc họp, hẹn được ở cả hai nơi.
- **Backend (module `meetings`):** `schemas/meeting-schedule.schema.ts` (collection `meeting_schedules`, index `{ roomId: 1, endsAt: 1 }`), `dto/create-schedule.dto.ts`, `meeting-schedules.service.ts` + `.controller.ts` — `POST /rooms/:roomId/schedules`, `GET /rooms/:roomId/schedules`, `GET /schedules/upcoming`, `DELETE /schedules/:scheduleId`. Đăng ký thêm model `MeetingSchedule`, `RoomMember` trong `MeetingsModule`. Không đổi code meeting cũ.
- **Test trước:** `meeting-schedules.service.spec.ts` 11 test (quyền HOST khi tạo / huỷ, giờ đã qua → 400, `endsAt` đúng, `id` không `_id`, upcoming chỉ lấy phòng ACTIVE của user, `scheduleId` sai → 400, không thấy → 404).
- **Frontend:** `features/room/components/MeetingSchedules.tsx` (`ScheduleList` + `ScheduleMeetingDialog`, dùng chung); dashboard có lại mục "Cuộc họp sắp tới" (dùng lại CSS `.meeting-row` / `.date-tile` cũ), nút lịch chỉ hiện khi user là HOST ít nhất 1 phòng; `MeetingsTab` thêm khối "Lịch hẹn" trên lịch sử (nhận thêm `token`, `roomId`, `roomName`); `globals.css` thêm `select` vào style input của `.modal-form`.
- **Lệch khỏi ảnh mẫu:** bỏ cụm avatar "MA QH +6" (ban đầu thay bằng số thành viên, sau đó nhóm yêu cầu bỏ hẳn — 2026-12-23). Backend vẫn trả `memberCount`, frontend không dùng.
- **Kiểm:** backend `npx vitest run` 28 file / 545 test pass, `npm run build` exit 0; frontend `npm run build` exit 0. **Chưa gọi thử API trên backend Docker / chưa xem trên trình duyệt** (container backend chưa restart).
- **Commit:** `feat: hẹn lịch họp ở dashboard và trong phòng…` (nhánh `fix/21Dec`).

## 2026-12-23 — Thông báo cho lịch hẹn họp [phát triển thêm] (sửa đổi ADR-046)
- **Yêu cầu nhóm:** báo chuông khi hẹn lịch, khi huỷ lịch, và nhắc trước giờ họp; text có giờ UTC+7.
- **Code:** `shared/enums.ts` thêm `MEETING_SCHEDULED`, `MEETING_SCHEDULE_CANCELLED`, `MEETING_REMINDER` (frontend dùng chung qua `@shared`, chuông tự nhận, bấm → trang phòng). `meeting-schedule.schema.ts` thêm `remindedAt` + index `{ remindedAt: 1, scheduledAt: 1 }`. `meeting-schedules.service.ts`: `create` / `remove` gọi `notifyRoom` (không ném); `sendReminders` `@Cron` mỗi phút — `findOneAndUpdate` set `remindedAt` để mỗi lịch chỉ 1 instance nhắc, phòng giải tán bỏ qua; lịch tạo khi còn ≤ 15 phút set `remindedAt` ngay. Giờ in bằng `formatVietnamTime` (UTC+7 cố định, `[phát sinh kỹ thuật]`).
- **Chọn mặc định (chưa hỏi nhóm):** nhắc trước **15 phút** (`REMIND_BEFORE_MS`); nhắc gửi cả HOST.
- **Test trước:** thêm 8 test (7 fail trước khi code) → `meeting-schedules.service.spec.ts` 19 test. Backend `npx vitest run` 28 file / **547** pass (sau khi rebase lên `origin/fix/21Dec`, nơi đã gộp bớt test AI), `npm run build` exit 0; frontend `npm run build` exit 0.
- **Tài liệu:** ADR-046 (sửa đổi), spec/plan, `endpoint.md` (bảng Notifications), `notification_spec.md`, `DB_DESIGN.md`.
- **Chưa:** chạy thử trên backend Docker (container chưa restart), chưa xem trên trình duyệt.
- **Commit:** `feat: hẹn lịch họp ở dashboard và trong phòng…` (nhánh `fix/21Dec`).

## 2026-12-24 — Tab Tài liệu của phòng [phát triển thêm] (ADR-047)
- **Yêu cầu nhóm:** tab chứa ảnh, file, link của hội thoại; thêm lọc theo buổi họp (ý tưởng 2) và tìm theo tên file (ý tưởng 4).
- **Backend:** `ListMessagesQueryDto` thêm `kind` (`image|file|link`), `q` (1–100, trim); `ChatService.listMessages` lọc theo kind (file: tìm `files` trước rồi `fileId $in`; link: regex `https?://`); `q` không đi với `image|file` → 400. Index `files { roomId: 1, createdAt: -1 }`.
- **Test trước:** 4 test mới trong `chat.service.spec.ts` (4 fail trước khi code). Backend `npx vitest run` 28 file / **551** pass, `npm run build` exit 0.
- **Frontend:** `features/chat/components/RoomMaterials.tsx` (Ảnh = lưới `ChatFileAttachment` + trình xem ảnh; File = danh sách + người gửi / ngày + ô tìm (chờ 300 ms); Link = tách link khỏi nội dung, mở tab mới `noopener noreferrer`; lọc buổi họp; "Xem thêm" theo `nextCursor`); `chatService.getRoomMaterials`; `RoomView` thêm tab "Tài liệu" trước "Thành viên". Frontend `npm run build` exit 0.
- **Chưa:** chạy thử với backend Docker (container chưa restart) / xem trên trình duyệt.
- **Commit:** chưa.


## 2026-12-24 — Ảnh trong tab Tài liệu: 2 hàng theo màn hình, mobile 2 cột, tab Ảnh chia theo ngày
- **Tất cả:** lấy tối đa 24 ảnh (`OVERVIEW_LIMIT.image`), chỉ hiện đúng 2 hàng theo số cột thật của lưới (đo `grid-template-columns` bằng `ResizeObserver`). Còn ảnh bị ẩn hoặc còn trang sau → "Xem tất cả".
- **Mobile (≤ 640 px):** lưới ảnh tối đa 2 cột.
- **Tab Ảnh:** chia nhóm theo ngày gửi, tiêu đề dạng "Thứ Năm, 24/12/2026"; trình xem ảnh vẫn lướt được qua mọi ngày.
- **Kiểm:** trang tĩnh + CSS build thật (lưới rộng hết trang): 375 px → 2 cột / 4 ảnh, 800 → 5 / 10, 1280 → 8 / 16, 1600 → 10 / 20. Frontend `npm run build` exit 0. Chưa xem trong app thật.
- **Commit:** chưa.


## 2026-12-24 — Ảnh / tệp trong chat meeting luôn màu tối
- Giao diện meeting chỉ có màu tối, nhưng thẻ ảnh / tệp trong chat meeting đổi theo theme app (`.meeting-workspace.dark`) → app sáng thì thẻ xanh nhạt nằm trên panel tối. Đổi 14 selector `.meeting-workspace.dark X` → `.meeting-workspace X` (thẻ ảnh, thẻ tệp, nút tải, nút đính kèm, tệp chờ gửi). Chat trang phòng vẫn đổi sáng / tối như cũ.
- **Kiểm:** trang tĩnh + CSS build thật: thẻ ảnh trong meeting (không `.dark`) nền `#263649` = bản tối của trang phòng; trang phòng sáng vẫn `#e7f1ff`. Frontend `npm run build` exit 0.
- **Commit:** chưa.

## 2026-12-24 — Sửa video-rail ≤3 người bị phóng to và chồng nhau khi kéo rộng
- **Nguyên nhân:** rail là lưới có chiều cao cố định, ô video `overflow: hidden` → hàng `auto` bị ép cho vừa chiều cao rail (≈208px) trong khi ô cao 280px (4:3 của bề rộng, chặn bởi `35vh`) → ô dưới đè ô trên.
- **Sửa (`globals.css`):** `.video-rail` thêm `grid-auto-rows: max-content` (hàng cao đúng bằng ô). `.video-rail.few` đổi sang flex dọc, ô `flex: 0 1 auto; min-height: 60px` → rail kéo rộng thì ô to theo nhưng tự co cho vừa cả 3 ô trong chiều cao rail, không phải cuộn.
- **Kiểm:** trang tĩnh + CSS build thật, rail cao 700px. Trước sửa: 420px / 3 người → ô cao 280 cách nhau 217 (chồng). Sau: 150px / 3 người → 97px mỗi ô; 420 / 1 → 280; 420 / 3 → 209 mỗi ô, nối tiếp không chồng; 420 / 6 người (lưới 2 cột) → 3 hàng 146px cách 155px. Frontend `npm run build` exit 0. Chưa thử trong buổi họp thật.
- **Commit:** chưa.

## 2026-12-24 — Màn hình đang ghim biến mất thì tự bỏ ghim
- `MeetingWorkspace`: khi đang ghim 1 track mà track đó không còn trong danh sách LiveKit (dừng chia sẻ màn hình, người đó rời phòng) → `useEffect` tự `onPinContent(null)`, quay về chế độ tự động (bảng vẽ là nội dung chính). Bỏ khung "Màn hình hoặc camera này không còn được chia sẻ · Bỏ ghim" và CSS `.pinned-unpin` (không còn dùng).
- Tắt camera (track vẫn còn) không bỏ ghim — vẫn hiện avatar như cũ.
- **Kiểm:** frontend `npm run build` exit 0. Chưa thử trong buổi họp thật (cần 2 người + LiveKit).
- **Commit:** chưa.

## 2026-12-25 — Sửa mở cuộc họp trên điện thoại bị kẹt ở `about:blank`
- **Lỗi (user báo, điện thoại thật):** bấm mở cuộc họp thì ra tab trống `about:blank`, không vào cuộc họp. Máy tính không bị.
- **Chỗ gây lỗi:** `RoomView` mở tab trống trước rồi mới từ tab phòng chuyển tab đó sang `/meetings/:id` (làm từ 2026-12-13); trên điện thoại bước chuyển trang không có tác dụng. Chưa xác định chính xác vì sao trình duyệt điện thoại bỏ qua bước này (Firefox / Chrome iOS từng có báo lỗi tương tự: firefox-ios #2481, Bugzilla 1339912).
- **Sửa (chỉ `RoomView.tsx`):** thiết bị cảm ứng (`matchMedia("(pointer: coarse)")`) không mở tab mới mà `router.push` vào cuộc họp ngay trong tab hiện tại, cho cả "Bắt đầu ngay" và "Tham gia cuộc họp". Rời cuộc họp thì về trang phòng (`handleBack` có sẵn). Máy tính vẫn mở tab mới. Đánh đổi: trên điện thoại, trang phòng không còn mở song song với cuộc họp.
- **Kiểm (Playwright, Chromium giả lập Pixel 7, REST / socket mock):**

  | Test | Trước sửa | Sau sửa |
  |---|---|---|
  | Điện thoại — Tham gia: vào ngay tab hiện tại, "Về phòng" thì về trang phòng | Fail | Pass |
  | Điện thoại — Bắt đầu ngay: vào ngay tab hiện tại, giữ lựa chọn mic / camera | Fail | Pass |
  | Điện thoại — Bắt đầu ngay mà API lỗi 409: ở lại trang phòng, báo lỗi | Pass | Pass |
  | Máy tính — Bắt đầu ngay: vẫn mở tab mới | Pass | Pass |

  `session-reconnect.spec.ts` 12/12 pass (lần chạy đầu 1 test fail do `next dev` biên dịch `/login` lần đầu mất 12,2 s, quá hạn chờ 10 s; chạy lại pass). `npx tsc --noEmit` exit 0, `next lint` sạch. File test của lần này không đưa vào repo theo yêu cầu.
- **Chưa kiểm:** điện thoại thật; vào buổi họp thật có LiveKit. Giả lập không tái hiện được màn `about:blank`, chỉ xác nhận điện thoại không còn mở tab mới.
- **Nhánh:** `fix/meeting-mobile`. **Commit:** chưa.
