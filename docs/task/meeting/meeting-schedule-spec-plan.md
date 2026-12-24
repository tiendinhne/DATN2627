# Hẹn lịch họp (meeting schedule)

## Spec

### Truy vết

- Đề cương §6.3 nêu "một phòng có thể mở nhiều buổi meeting" và "lịch sử meeting được lưu trong phòng"; **không** nói tới hẹn lịch trước.
- Hẹn lịch là `[phát triển thêm]` — yêu cầu trực tiếp của nhóm (2026-12-23), không có trong văn bản GVHD.
- Đã chốt với nhóm: **chỉ HOST** hẹn và huỷ lịch; lịch hiện ở **dashboard** ("Cuộc họp sắp tới") và **tab Cuộc họp của phòng**; hẹn được ở cả hai nơi.

### Phạm vi

- Lịch hẹn chỉ là **thông tin hiển thị**. Đến giờ, HOST vẫn bấm "Bắt đầu cuộc họp" như hiện nay; lịch không tự tạo meeting, không gắn với `meetings`.
- Thông báo chuông (sửa đổi 2026-12-23, nhóm yêu cầu): hẹn lịch, huỷ lịch, nhắc trước 15 phút — xem mục "Thông báo".
- Không làm: lịch lặp lại, sửa lịch, tự bắt đầu meeting, realtime danh sách lịch khi có lịch mới.
- Không thêm dependency.

### Schema — collection mới `meeting_schedules`

| Field | Kiểu | Ghi chú |
|---|---|---|
| `roomId` | ObjectId → Room | bắt buộc |
| `title` | string ≤ 100 | bắt buộc, trim |
| `scheduledAt` | Date | giờ bắt đầu (UTC) |
| `endsAt` | Date | `scheduledAt + durationMinutes` — lưu sẵn để lọc "chưa kết thúc" bằng index |
| `createdBy` | ObjectId → User | HOST tạo lịch |
| `createdAt`, `updatedAt` | Date | `timestamps: true` |

- Index `{ roomId: 1, endsAt: 1 }` — cả 2 query đọc đều lọc theo `roomId` + `endsAt > now`.
- Vì sao collection riêng, không thêm trạng thái `SCHEDULED` vào `meetings`: unique index "1 meeting ACTIVE / room", default `startedAt`, job kiểm HOST và webhook LiveKit đều dựa vào vòng đời `ACTIVE → ENDED`. Lịch hẹn không có room LiveKit, không có participant → tách riêng thì không đụng code meeting đang chạy.
- Xoá lịch là xoá cứng (không cần lịch sử lịch đã huỷ).

### Quyền

- Dùng lại `RoomAction.MANAGE_MEETING` (HOST) cho tạo / huỷ — không thêm action mới.
- Xem lịch: thành viên của phòng còn hoạt động (`assertRoomAccess`).

### REST

| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| POST | `/rooms/:roomId/schedules` | HOST | Tạo lịch. Body `{ title, scheduledAt, durationMinutes }` → 201 `Schedule` |
| GET | `/rooms/:roomId/schedules` | thành viên | Lịch chưa kết thúc của phòng, sớm nhất trước, tối đa 20 |
| GET | `/schedules/upcoming` | đăng nhập | Lịch chưa kết thúc ở mọi phòng còn hoạt động mà user là thành viên, sớm nhất trước, tối đa 5 |
| DELETE | `/schedules/:scheduleId` | HOST của phòng chứa lịch | Huỷ lịch → 204 |

Validate (DTO class-validator):
- `title`: string, trim, 1–100 ký tự.
- `scheduledAt`: chuỗi ISO 8601; service kiểm thêm phải **ở tương lai** (400 nếu không).
- `durationMinutes`: số nguyên 15–240.
- `scheduleId` không phải ObjectId → 400; không tìm thấy → 404.

Response `Schedule` (`id`, không `_id`):
```json
{ "id", "roomId", "roomName", "memberCount", "title", "scheduledAt", "endsAt", "durationMinutes", "createdBy" }
```
`roomName` dùng cho dashboard (hiện tên phòng). `memberCount` hiện chưa dùng ở frontend (đã bỏ khỏi giao diện theo yêu cầu nhóm).

### Múi giờ

- Trình duyệt đổi giá trị `<input type="datetime-local">` sang ISO UTC (`new Date(value).toISOString()`) trước khi gửi; hiển thị lại theo giờ trình duyệt. Backend chỉ lưu và so sánh UTC.

### Nhiều user / nhiều instance

- Không giữ state trong bộ nhớ instance (ràng buộc 5) — mọi thứ đọc / ghi Mongo, request rơi vào instance nào cũng đúng.
- 20 thành viên mở dashboard = 20 lần đọc độc lập (3 query nhỏ qua index), không broadcast.
- Không realtime: thành viên khác thấy lịch mới khi tải lại dashboard / tab. Chấp nhận vì lịch hẹn không cần tức thời.
- Kick / rời phòng → không còn trong `room_members` → tự mất khỏi `/schedules/upcoming`. Phòng giải tán → bị lọc theo `status: ACTIVE`.

### Thông báo (dùng lại chuông ADR-041)

| Khi | Loại | Gửi cho | Nội dung |
|---|---|---|---|
| HOST hẹn lịch | `MEETING_SCHEDULED` | thành viên trừ HOST | `Phòng "{room}" có lịch họp "{title}" lúc 14:00 22/06` |
| HOST huỷ lịch | `MEETING_SCHEDULE_CANCELLED` | thành viên trừ HOST | `Lịch họp "{title}" lúc 14:00 22/06 của phòng "{room}" đã bị huỷ` |
| 15 phút trước giờ bắt đầu | `MEETING_REMINDER` | mọi thành viên kể cả HOST | `Sắp tới giờ họp "{title}" của phòng "{room}" — bắt đầu lúc 14:00` |

- Giờ in theo UTC+7 cố định `[phát sinh kỹ thuật]` — text tạo sẵn ở backend.
- Gửi lỗi chỉ ghi log, không làm hỏng thao tác hẹn / huỷ.
- Nhắc: `@Cron` mỗi phút trên mọi instance; `findOneAndUpdate({ remindedAt: null, scheduledAt ∈ (now, now+15'] }, { $set: { remindedAt: now } })` → mỗi lịch đúng 1 instance nhận rồi mới gửi (không nhắc 2 lần). Phòng đã giải tán → bỏ qua. Lịch tạo khi còn ≤ 15 phút → set `remindedAt` ngay.

### Giao diện

- **Dashboard** — mục "Cuộc họp sắp tới" (theo ảnh mẫu): ô ngày / tháng, tên lịch, tên phòng, giờ + thời lượng, nút "Tham gia" → vào trang phòng. Nút lịch góc phải mở hộp thoại hẹn lịch: chọn phòng (chỉ các phòng user là HOST), tên, ngày giờ, thời lượng. Không có lịch → dòng "Chưa có lịch họp sắp tới". HOST thấy nút huỷ ở từng lịch của phòng mình.
- **Tab Cuộc họp của phòng** — khối "Lịch hẹn" phía trên lịch sử buổi học. HOST có nút "Hẹn lịch" (cùng hộp thoại, phòng cố định) và nút huỷ. Thành viên chỉ xem.

## Plan

1. `schemas/meeting-schedule.schema.ts` + đăng ký model trong `MeetingsModule` (kèm `RoomMember` để đọc phòng của user).
2. `dto/create-schedule.dto.ts`.
3. `meeting-schedules.service.ts` — `create`, `listByRoom`, `listUpcoming`, `remove`. **Test trước** trong `meeting-schedules.service.spec.ts`: thành viên thường không tạo / huỷ được, giờ trong quá khứ bị chặn, `endsAt` đúng, `scheduleId` sai → 400, không tìm thấy → 404, upcoming chỉ lấy phòng ACTIVE của user, response có `id` không `_id`.
4. `meeting-schedules.controller.ts` + đăng ký trong module.
5. Frontend: `types/backend.ts` thêm `Schedule`; `services/meeting.service.ts` thêm 4 hàm gọi API; `ScheduleMeetingDialog.tsx` (dùng chung cho dashboard và phòng); mục "Cuộc họp sắp tới" trong `DashboardView`; khối lịch hẹn trong `MeetingsTab`.
6. Tài liệu: `docs/api/endpoint.md`, `docs/database/DB_DESIGN.md`, ADR-046 trong `docs/decisions.md`, `docs/progress.md`.
7. Kiểm tra: `npx vitest run` (backend), `npm run build` (backend + frontend), gọi thử API trên backend Docker.

## Tiêu chí hoàn thành

- HOST hẹn lịch (ở dashboard hoặc trong phòng) → lịch hiện ở dashboard của mọi thành viên phòng và ở tab Cuộc họp của phòng.
- Thành viên thường không thấy nút hẹn / huỷ; gọi API thủ công thì bị 403.
- Giờ trong quá khứ, thời lượng ngoài 15–240, tên rỗng → 400 với thông báo rõ ràng.
- Lịch đã qua giờ kết thúc tự biến mất khỏi danh sách.
- HOST huỷ lịch → lịch biến mất sau khi tải lại.
