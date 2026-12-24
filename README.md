# DATN2627 - RusSra
HỆ THỐNG HỌC NHÓM TRỰC TUYẾN DỰA TRÊN WEBRTC, TÍCH HỢP BẢNG VẼ CỘNG TÁC THÔNG MINH

Phòng học nhóm trên web: gọi âm thanh và video, chia sẻ màn hình, nhắn tin, bảng vẽ nhiều người cùng thao tác, trợ lý AI tạo sơ đồ.

- **Frontend:** Next.js 15, React 19, Tailwind, shadcn/ui, Excalidraw, LiveKit client
- **Backend:** NestJS (ESM), Mongoose/MongoDB, Socket.IO, Redis
- **Media:** LiveKit SFU (tự host, kèm TURN) · **AI:** Google Gemini · **Tệp:** AWS S3

Bản chạy thật (staging): https://russra.duckdns.org. Kiến trúc: [docs/architecture/architecture.md](docs/architecture/architecture.md).

## Cách chạy trên máy (sau khi vừa clone)

**Cần cài sẵn:** Docker Desktop, Node.js 22 và npm (không dùng pnpm).

### 1. Tạo file env cho backend

```powershell
Copy-Item backend/.env.example backend/.env
```

Chạy local thì giữ nguyên giá trị mẫu. Muốn đăng nhập Google thì điền `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Muốn upload tệp, dùng AI hoặc gửi email quên mật khẩu thì điền khoá AWS S3, `GEMINI_API_KEY`, `BREVO_API_KEY` tương ứng.

### 2. Chạy backend và dịch vụ trong Docker

```powershell
docker compose up -d --build mongo redis livekit backend nginx
docker compose logs -f backend    # đợi backend báo sẵn sàng, Ctrl+C để thoát xem log
```

Mọi request vào backend đi qua Nginx ở http://localhost:3001 (REST và Socket.IO).

### 3. Chạy frontend native (terminal khác)

```powershell
Set-Location frontend
npm install
npm run dev
```

Mở http://localhost:3000. Lần đầu mở mỗi trang phải chờ compile, nên mở trước một lượt trước khi demo.

Frontend chạy ngoài Docker vì `next dev` trong VM Docker làm cạn RAM, trang đầu mất 2–3 phút để compile (ADR-016). Nếu vẫn muốn một lệnh cho tất cả thì dùng `docker compose up -d --build` (chậm hơn nhiều).

### Ghi chú

- Sửa `backend/src` mà backend không tự nạp lại thì chạy `docker compose restart backend`. Sửa `package.json` hoặc cấu hình thì chạy `docker compose up -d --build backend`.
- Chạy 2 backend sau Nginx: `docker compose up -d --scale backend=2 backend`. Về lại 1: `--scale backend=1`.
- Không chạy `npm run start:dev` (backend) cùng lúc với container backend, vì trùng cổng 3001. Muốn debug backend ngoài Docker thì tắt trước: `docker compose stop nginx backend`.
- Tắt: `docker compose down` (dữ liệu MongoDB vẫn giữ trong volume).

## Kiểm thử

```powershell
# Backend (cần Redis ở cổng 6379: docker compose up -d redis)
Set-Location backend
npx vitest run --maxWorkers=1

# Frontend (không chạy khi npm run dev đang mở cổng 3000)
Set-Location ../frontend
npx tsc --noEmit
npm run build
```

Test giao diện Playwright chạy trên bản build production, xem `frontend/playwright.config.ts` và workflow `.github/workflows/ci.yml`.

## Triển khai (staging trên AWS)

- Một EC2 app: Nginx (HTTPS) → frontend + 2 backend, Redis, MongoDB replica set. Một EC2 riêng chạy LiveKit và TURN. Cấu hình ở `infrastructure/app/staging-ec2/` và `infrastructure/livekit/staging-ec2/`.
- CI/CD bằng GitHub Actions: CI chạy cho mọi PR. Workflow `staging-ec2.yml` build và test image, rồi deploy hoặc rollback lên EC2 qua OIDC và SSM khi được chọn thủ công và duyệt. Xem `infrastructure/app/staging-ec2/README.md` và [docs/testing/T15-cicd.md](docs/testing/T15-cicd.md).

## Nhánh

| Nhánh | Vai trò |
|---|---|
| `dev` | Phát triển. Mọi thay đổi code đi qua PR vào đây |
| `staging-ec2` | Nhánh chính để nộp: `dev` + hạ tầng AWS + workflow deploy. Đây là bản đang chạy trên staging, tag phiên bản (`v1.0.0`) gắn trên nhánh này |

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [docs/DATN_decuong.md](docs/DATN_decuong.md) | Đề cương đã duyệt |
| [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) | Đặc tả kỹ thuật |
| [docs/decisions.md](docs/decisions.md) | Các quyết định kỹ thuật (ADR) |
| [docs/architecture/](docs/architecture/) | Kiến trúc, WebRTC, bảng vẽ |
| [docs/api/endpoint.md](docs/api/endpoint.md), [docs/database/DB_DESIGN.md](docs/database/DB_DESIGN.md) | Endpoint, schema |
| [docs/testing/](docs/testing/) | Kết quả kiểm thử và benchmark (T08–T15) |
| [docs/progress.md](docs/progress.md) | Nhật ký tiến độ |
