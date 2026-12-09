# Plan — `room:changed` + sửa `room:access_revoked`

Spec: `room_events_spec.md` (cùng thư mục). Nhánh `fix/event`. Với service có logic thì viết test trước: test fail → code → test pass.

| # | Việc | Kiểm |
|---|---|---|
| 1 | `RealtimePublisher.publishRoomChanged`; `revokeUser` rời thêm `room-page:`; `revokeRoom(roomId, actorId, userIds)` phát tới `user:` và rời cả 2 kênh | `realtime-publisher.service.spec.ts`: sửa 2 test cũ, thêm test mới |
| 2 | `RoomAccessService.listMemberIds` | test trong spec của room-access |
| 3 | `RoomsService`: `notifyRoomChanged` cho `updateRoom` / `joinRoom` (chỉ member mới) / `addMember` / `kickMember` / `leaveRoom`; `dissolveRoom` truyền id thành viên; lỗi phát không làm hỏng request | `rooms.service.spec.ts` |
| 4 | `MeetingsService`: `notifyRoomChanged` cho `startMeeting`, `endMeeting` (chỉ khi `modifiedCount === 1` và reason ≠ `ROOM_DISSOLVED`, sau `finalize`) | `meetings.service.spec.ts` |
| 5 | Frontend: hook `useRoomEventsKey`; `RoomListView`, `DashboardView` thêm key vào deps; `RoomView` nghe `room:changed` → reload, `room:access_revoked` → toast + về `/rooms` | `tsc --noEmit` + `next lint` (không `next build` khi dev server đang chạy) |
| 6 | Tài liệu: PROJECT_CONTEXT §9 (thêm `room:changed`, sửa `room:access_revoked`, xoá 2 event meeting), `endpoint.md` mục Socket.IO, ADR-040, `progress.md` | đọc lại diff |
| 7 | Chạy thật: restart `backend-dev`, script đồ bỏ 3 client (HOST, A, B mới) qua REST thật: đổi tên → A nhận; B join → HOST + A nhận; bắt đầu / kết thúc buổi học → nhận; kick A → A nhận `access_revoked`, HOST + B nhận `room:changed`; giải tán → mọi người nhận `DISSOLVED` | output script |
| 8 | Toàn bộ backend: `npx vitest run`, `npm run lint`, `npm run build` | output |
