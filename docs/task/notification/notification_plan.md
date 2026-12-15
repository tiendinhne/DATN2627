# Plan — Thông báo (chuông) qua Redis

Spec: `notification_spec.md`. Nhánh `feature/notification`. Service có logic thì viết test trước: test fail → code → test pass.

| # | Việc | Kiểm |
|---|---|---|
| 1 | `shared/enums.ts` `NotificationType`; `RedisService.lrange`; `RealtimePublisher.publishNotification` | `realtime-publisher.service.spec.ts` |
| 2 | Module `notifications`: `NotificationsService` (`notify`, `list`, `markRead`) + controller `GET /notifications`, `POST /notifications/read`; đăng ký `AppModule` | `notifications.service.spec.ts` |
| 3 | Gọi `notify` ở `RoomsService` (thêm, vào bằng mã, kick, giải tán) và `MeetingsService.startMeeting` | `rooms.service.spec.ts`, `meetings.service.spec.ts` |
| 4 | Frontend: service + `NotificationBell` trong `AppShell` + CSS | `tsc --noEmit` + `next lint` |
| 5 | Tài liệu: PROJECT_CONTEXT §9, `endpoint.md`, DB_DESIGN phần E, ADR-041, `progress.md` | đọc diff |
| 6 | Chạy thật: restart `backend-dev`, script 2 client: thông báo tới ngay khi online; offline rồi `GET` thấy; `read` đưa số về 0; người thao tác không nhận | output script + đọc key Redis |
| 7 | Backend `vitest` toàn bộ + lint + build | output |
