# T15 — CI/CD cho staging EC2

Ngày 21/12/2026 · Nhánh `staging-ec2` · [phát sinh kỹ thuật]

Đích phát hành là EC2 app Sydney `i-0889aeb4f60154cb8`, Nginx, Next.js và hai replica NestJS. MongoDB rs0 và Redis chạy riêng trên cùng máy. LiveKit self-host có EC2 riêng. Nhóm Auto Scaling T14 đã được gỡ sau phép đo.

## Khi nào pipeline chạy?

| Sự kiện | Kiểm tra | Kết nối EC2 |
|---|---|---|
| PR vào `dev` hoặc `main` | Backend lint, Vitest với Redis, build NestJS, build Next.js | Không |
| PR vào `staging-ec2` | Như trên và Playwright cho điều hướng, phòng và giao diện responsive | Không |
| Push vào `staging-ec2` hoặc chọn `verify` | CI staging, kiểm tra script, build hai image và thử stack HTTPS riêng | Không |
| Chọn `preflight` trên `staging-ec2` | Sau khi duyệt, kiểm tra SSM, SSH, Compose và HTTPS mà không thay phiên bản | Có |
| Chọn `deploy` trên `staging-ec2` | CI phải đạt, runner triển khai build và kiểm thử hai image trước khi chuyển chúng | Chỉ bước phát hành |
| Chọn `rollback` trên `staging-ec2` | Lấy bản trước trên EC2, kiểm tra lại sức khỏe. Bỏ qua build và CI để khôi phục được khi bản mới hỏng | Chỉ bước phát hành |

[CI](../../.github/workflows/ci.yml) giữ tên job `backend` và `frontend`. [Staging EC2](../../.github/workflows/staging-ec2.yml) gọi lại CI và chỉ cấp quyền lấy OIDC cho job release. Playwright chạy ba bộ test hiện có và tự bổ sung `session-reconnect.spec.ts` khi T13 được đưa lên nhánh. Loại trừ ảnh chuẩn Windows khi chạy trên Linux. Cần tính tới khả năng gián đoạn phiên khi triển khai.

## Cấu hình phía GitHub trước lần chạy thật

1. Nhánh mặc định `dev` đã có workflow sau PR #25. Chọn nhánh `staging-ec2` khi Run workflow. Nếu danh sách trên `dev` chưa có `preflight`, dùng API workflow_dispatch với ref `staging-ec2` và input operation `preflight`.
2. Environment `staging-ec2` giới hạn nhánh cùng tên, yêu cầu `tiendinhne` duyệt. Kiểm tra SHA và nội dung workflow trước khi duyệt vì tài khoản Ubuntu được phép sudo.
3. Trong CloudShell Sydney, chạy `python3 -u ~/setup-ssm.py` với [script thiết lập](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/setup-ssm.py). Script chỉ gắn profile vào app nếu chưa có profile. Chờ `T15_SSM_ONLINE`. Cần SSM Agent hoạt động và EC2 Instance Connect trên Ubuntu. Không mở rộng rule SSH.
4. Runner Ubuntu do GitHub cấp nhận thông tin xác thực AWS tạm qua [OIDC](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws). Role `datn-t15-github` cho phép tạo phiên [SSH qua SSM](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-getting-started-enable-ssh-connections.html) và gửi public key cho ubuntu trên EC2 app. [Script kết nối](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/ssm-release.sh) tạo khóa riêng từng lần, xác minh host key và dùng lại kết nối cho SSH và SCP. Không lưu khóa SSH riêng hay AWS access key trên GitHub.
5. Chạy preflight trước lần phát hành đầu. Khi có `T15_PREFLIGHT_OK`, chờ phòng trống, kiểm tra đĩa và sao lưu nếu thay đổi dữ liệu rồi mới chọn deploy.

| Tên | Loại | Nội dung |
|---|---|---|
| `STAGING_APP_IP` | Variable | IPv4 hiện tại của EC2 app |
| `STAGING_APP_INSTANCE_ID` | Variable | `i-0889aeb4f60154cb8` |
| `STAGING_APP_KNOWN_HOSTS` | Variable | Dòng known_hosts đầy đủ của IP trên, đã đối chiếu fingerprint qua kênh tin cậy |

## Kiểm chứng và khôi phục

1. Trong Actions → Staging EC2 → Run workflow, chọn nhánh `staging-ec2` và `verify`. [build-check.sh](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/build-check.sh) gắn tag theo commit, run ID và lần chạy. [check.sh](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/check.sh) thử HTTPS, refresh song song, WSS tới hai backend, bảng vẽ, reconnect và logout trong project Compose tạm.
2. Chọn `deploy` trên phiên bản được duyệt. [deploy.sh](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/deploy.sh) ghim host key và kiểm tra instance ID. Trong cùng lượt deploy, chuyển đúng hai image đã qua thử bằng Docker qua SSH. Không dùng lại image của lượt verify khác.
3. [release.sh](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/release.sh) khóa triển khai bằng flock, lưu tag, số replica, Compose và Nginx hiện hành. Chỉ thay backend, frontend và Nginx. Giữ nguyên `.env.backend`, `compose.override.yaml`, khóa MongoDB và volume. Chờ container khỏe, kiểm tra số replica, `nginx -t` và HTTPS 200 cho `/api/ready`, `/login` qua loopback với chứng chỉ thật trước khi ghi APP_TAG. Kiểm tra thêm hai URL công khai để xác nhận DNS và đường vào từ Internet.
4. Nếu bước kích hoạt lỗi, script thử khôi phục bản cũ và vẫn trả lỗi để CI báo đỏ. Đối chiếu log `Restored` và sức khỏe ứng dụng. Nếu lỗi chỉ phát hiện sau khi phát hành thành công, chọn `rollback` hoặc dùng [lệnh từ máy quản trị](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/README.md#cicd-và-khôi-phục). Lần cài đầu, mất máy, mất image, lỗi dữ liệu hoặc tiến trình bị dừng đột ngột có thể cần xử lý thủ công. Việc thay hai backend có thể ngắt WebSocket.
5. Lưu URL của từng lượt chạy, SHA, tag trước/sau, số replica và kết quả HTTP vào biên bản. Không sao chép cookie, token hay nội dung env.

## Bằng chứng cục bộ

- `actionlint 1.7.12` đạt trên hai workflow. Kiểm tra cú pháp Bash và Node đạt. Bốn test env bổ sung đã chạy ở máy local khi có file test tương ứng.
- [test-release.sh](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/test-release.sh) mô phỏng deploy, rollback, lỗi sức khỏe, Nginx, HTTP 302, HTTPS thất bại, thiếu image và thiếu override. Hai cấu hình Compose được phân tích bằng Docker Compose với env giả.
- Backend lint đạt, 121/121 test thuộc auth, realtime và health đạt. TypeScript backend và frontend đạt với Playwright 1.66.1 trỏ tới thư mục tạm vì bộ cài local thiếu package.
- Kiểm tra chỉ đọc EC2 ngày 21/12 lúc 03:35 UTC. Có hai container backend và một frontend dùng tag `staging`, các container này cùng MongoDB, Redis đều khỏe. File `.env` chưa ghi APP_TAG, nên script lấy tag mặc định `staging` làm bản phục hồi khi phát hành lần đầu với T15. Có flock và còn 9,6 GiB đĩa. Compose chính và template Nginx khớp SHA-256 trong repo. SHA-256 của override trùng sau khi bỏ hai dòng chú thích của `compose.mongo.yaml`. Hai URL công khai trả 200. Kết nối SSH từ máy quản trị có lúc timeout, cần IP đầu ra ổn định cho runner.
- Hai image `t15-local-7a98dc0` được build từ thư mục làm việc có thay đổi chưa commit. [check.sh](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/check.sh) đạt trên Docker Desktop qua HTTPS và WSS với hai backend khác nhau, chat, bảng vẽ, reconnect, logout. Project tạm đã dọn. Bằng chứng này áp dụng cho thư mục local. Chưa triển khai hoặc rollback thật.
