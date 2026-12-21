# T15 — CI/CD cho staging EC2

Ngày 21/12/2026 · Nhánh `staging-ec2` · [phát sinh kỹ thuật]

Đích phát hành là EC2 app Sydney `i-0889aeb4f60154cb8`, Nginx, Next.js và hai replica NestJS. MongoDB rs0 và Redis chạy riêng trên cùng máy. LiveKit self-host có EC2 riêng. Nhóm Auto Scaling T14 đã được gỡ sau phép đo.

## Khi nào pipeline chạy?

| Sự kiện | Kiểm tra | Có quyền SSH |
|---|---|---|
| PR vào `dev` hoặc `main` | Backend lint, Vitest với Redis, build NestJS, build Next.js | Không |
| PR vào `staging-ec2` | Như trên và Playwright cho điều hướng, phòng và giao diện responsive | Không |
| Push vào `staging-ec2` hoặc chọn `verify` | CI staging, kiểm tra script, build hai image và thử stack HTTPS riêng | Không |
| Chọn `deploy` trên `staging-ec2` | CI phải đạt, runner triển khai build và kiểm thử hai image trước khi chuyển chúng | Chỉ bước phát hành |
| Chọn `rollback` trên `staging-ec2` | Lấy bản trước trên EC2, kiểm tra lại sức khỏe. Bỏ qua build và CI để khôi phục được khi bản mới hỏng | Chỉ bước phát hành |

[CI](../../.github/workflows/ci.yml) giữ tên job `backend` và `frontend`. [Staging EC2](../../.github/workflows/staging-ec2.yml) gọi lại CI và chỉ cấp biến SSH cho bước cuối. Playwright chạy ba bộ test hiện có và tự bổ sung `session-reconnect.spec.ts` khi T13 được đưa lên nhánh. Loại trừ ảnh chuẩn Windows khi chạy trên Linux. Cần tính tới khả năng gián đoạn phiên khi triển khai.

## Cấu hình phía GitHub trước lần chạy thật

1. GitHub xác nhận nhánh mặc định là `dev` ngày 21/12/2026. Push vào `staging-ec2` chạy kiểm tra độc lập. Để có nút Run workflow, [GitHub yêu cầu workflow thủ công nằm trên nhánh mặc định](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch). Đưa workflow lên `dev` qua PR đã duyệt khi cần bật chế độ thủ công, sau đó chọn đúng nhánh `staging-ec2` khi chạy.
2. Trong Settings → Environments, tạo [environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) `staging-ec2`, giới hạn đúng nhánh `staging-ec2`, bảo vệ nhánh và cấu hình người duyệt nếu gói hỗ trợ. Đặt các giá trị trong bảng ở cấp environment. Không để khóa riêng trong repo, log hay biến công khai.
3. Dùng runner Linux x64 tin cậy có nhãn `datn-staging-linux`, Docker Compose từ 2.30, Python 3, Bash, OpenSSL, curl và OpenSSH. Giới hạn quyền truy cập runner cho workflow phát hành đã duyệt. Với repo public, tránh runner dùng chung hoặc tồn tại lâu có quyền vào mạng staging. Nếu chưa cô lập được runner, chỉ dùng `verify` và triển khai từ máy quản trị. Xem [khuyến cáo GitHub về self-hosted runner](https://docs.github.com/en/actions/reference/security/secure-use#hardening-for-self-hosted-runners).
4. Cho phép SSH 22 từ IP quản trị của runner tới máy app. Kiểm tra còn đủ dung lượng cho cả hai phiên bản, hai dịch vụ dữ liệu đang chạy, chứng chỉ TLS còn hạn, phòng học trống và đã có bản sao lưu phù hợp nếu thay đổi dữ liệu. Không cần mở cổng DB hay cấp quyền IAM quản trị cho workflow.

| Tên | Loại | Nội dung |
|---|---|---|
| `STAGING_APP_IP` | Variable | IPv4 hiện tại của EC2 app |
| `STAGING_APP_INSTANCE_ID` | Variable | `i-0889aeb4f60154cb8` |
| `STAGING_APP_KNOWN_HOSTS` | Variable | Dòng known_hosts đầy đủ của IP trên, đã đối chiếu fingerprint qua kênh tin cậy |
| `STAGING_APP_SSH_KEY` | Secret | Khóa triển khai riêng của tài khoản ubuntu, đã được phép chạy lệnh qua sudo trên máy app |

## Kiểm chứng và khôi phục

1. Trong Actions → Staging EC2 → Run workflow, chọn nhánh `staging-ec2` và `verify`. [build-check.sh](../../infrastructure/app/staging-ec2/build-check.sh) gắn tag theo commit, run ID và lần chạy. [check.sh](../../infrastructure/app/staging-ec2/check.sh) thử HTTPS, refresh song song, WSS tới hai backend, bảng vẽ, reconnect và logout trong project Compose tạm.
2. Chọn `deploy` trên phiên bản được duyệt. [deploy.sh](../../infrastructure/app/staging-ec2/deploy.sh) ghim host key và kiểm tra instance ID. Trong cùng lượt deploy, chuyển đúng hai image đã qua thử bằng Docker qua SSH. Không dùng lại image của lượt verify khác.
3. [release.sh](../../infrastructure/app/staging-ec2/release.sh) khóa triển khai bằng flock, lưu tag, số replica, Compose và Nginx hiện hành. Chỉ thay backend, frontend và Nginx. Giữ nguyên `.env.backend`, `compose.override.yaml`, khóa MongoDB và volume. Chờ container khỏe, kiểm tra số replica, `nginx -t` và HTTPS 200 cho `/api/ready`, `/login` qua loopback với chứng chỉ thật trước khi ghi APP_TAG. Kiểm tra thêm hai URL công khai để xác nhận DNS và đường vào từ Internet.
4. Nếu bước kích hoạt lỗi, script thử khôi phục bản cũ và vẫn trả lỗi để CI báo đỏ. Đối chiếu log `Restored` và sức khỏe ứng dụng. Nếu lỗi chỉ phát hiện sau khi phát hành thành công, chọn `rollback` hoặc dùng [lệnh từ máy quản trị](../../infrastructure/app/staging-ec2/README.md#cicd-và-khôi-phục). Lần cài đầu, mất máy, mất image, lỗi dữ liệu hoặc tiến trình bị dừng đột ngột có thể cần xử lý thủ công. Việc thay hai backend có thể ngắt WebSocket.
5. Lưu URL của từng lượt chạy, SHA, tag trước/sau, số replica và kết quả HTTP vào biên bản. Không sao chép cookie, token hay nội dung env.

## Bằng chứng cục bộ

- `actionlint 1.7.12` đạt trên hai workflow. Kiểm tra cú pháp Bash và Node đạt. Bốn test env bổ sung đã chạy ở máy local khi có file test tương ứng.
- [test-release.sh](../../infrastructure/app/staging-ec2/test-release.sh) mô phỏng deploy, rollback, lỗi sức khỏe, Nginx, HTTP 302, HTTPS thất bại, thiếu image và thiếu override. Hai cấu hình Compose được phân tích bằng Docker Compose với env giả.
- Backend lint đạt, 121/121 test thuộc auth, realtime và health đạt. TypeScript backend và frontend đạt với Playwright 1.66.1 trỏ tới thư mục tạm vì bộ cài local thiếu package.
- Kiểm tra chỉ đọc EC2 ngày 21/12 lúc 03:35 UTC. Có hai container backend và một frontend dùng tag `staging`, các container này cùng MongoDB, Redis đều khỏe. File `.env` chưa ghi APP_TAG, nên script lấy tag mặc định `staging` làm bản phục hồi khi phát hành lần đầu với T15. Có flock và còn 9,6 GiB đĩa. Compose chính và template Nginx khớp SHA-256 trong repo. SHA-256 của override trùng sau khi bỏ hai dòng chú thích của `compose.mongo.yaml`. Hai URL công khai trả 200. Kết nối SSH từ máy quản trị có lúc timeout, cần IP đầu ra ổn định cho runner.
- Hai image `t15-local-7a98dc0` được build từ thư mục làm việc có thay đổi chưa commit. [check.sh](../../infrastructure/app/staging-ec2/check.sh) đạt trên Docker Desktop qua HTTPS và WSS với hai backend khác nhau, chat, bảng vẽ, reconnect, logout. Project tạm đã dọn. Bằng chứng này áp dụng cho thư mục local. Chưa triển khai hoặc rollback thật.
