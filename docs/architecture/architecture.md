# Architecture

## 1. Topology [CONFIRMED]

Đúng với staging đang chạy (nhánh `staging-ec2`, cập nhật 24/12/2026). Kế hoạch ban đầu đặt frontend trên Vercel, tên miền `app.` / `api.` riêng và 3 backend. Staging AWS chạy frontend và backend sau cùng một Nginx, cùng một tên miền, với 2 backend.

```
Browser
 ├─ https://russra.duckdns.org (443) → EC2 app (t3.small, Sydney)
 │     NGINX 1.28 (TLS, reverse proxy, load balancer)
 │       ├─ /            → frontend (Next.js)
 │       ├─ /api/        → backend-1 / backend-2 (NestJS, REST)
 │       └─ /socket.io/  → backend-1 / backend-2 (Socket.IO, WSS)
 │                           │
 │                  REDIS 7 + MONGODB 8 rs0 (shared state, cùng máy)
 │
 ├─ wss://datn2627-rtc.duckdns.org (443)    → EC2 LiveKit (t3.micro)
 │     NGINX stream đọc SNI ─┬─ rtc  → LiveKit 7880 (signaling)
 │                           └─ turn → TURN/TLS 5349 (fallback khi chặn UDP)
 ├─ UDP 7882 / TCP 7881      → LiveKit media (SRTP)
 ├─ UDP 3478                 → TURN/UDP
 └─ HTTPS (URL ký sẵn)       → AWS S3 (ảnh, tệp chat)

LiveKit ──webhook HTTPS──► NGINX app ──► backend
Backend ──► Gemini (AI), Brevo (email), Google OAuth
```

Media WebRTC là UDP/SRTP đi **thẳng** tới LiveKit. NGINX của máy app chỉ proxy HTTP và WebSocket. Số backend thay đổi bằng `docker compose --scale`; NGINX phân giải tên `backend` qua DNS Docker nên tự nhận replica mới ([T10](../testing/T10-aws.md)). Cấu hình: `infrastructure/app/staging-ec2/`, `infrastructure/livekit/staging-ec2/` (chỉ có trên nhánh `staging-ec2`).

Bản free trên nhánh `test/deploy_free_all` dùng Vercel (frontend), Render (backend) và LiveKit Cloud. Bản này không dùng cho đo đạc.

## 2. Trách nhiệm từng thành phần

| Thành phần | Chịu trách nhiệm | KHÔNG chịu trách nhiệm |
|---|---|---|
| Next.js | UI, interaction, auth state, LiveKit client, Socket.IO client, Excalidraw host | quyết định permission |
| NestJS | auth/authz, room/meeting/user, sinh LiveKit token, nhận LiveKit webhook, Socket.IO gateway, whiteboard authority, AI pipeline, persistence | media transport |
| LiveKit | media transport, SFU forwarding, simulcast/dynacast, congestion control, TURN | business logic |
| Redis | live whiteboard state, seq counter, ring buffer, presence, rate limit, distributed lock, Socket.IO pub/sub | persistence lâu dài |
| MongoDB | persistence | state thay đổi liên tục (số người online) |
| NGINX | TLS, reverse proxy, **load balancer** (máy app); định tuyến TLS theo SNI cho LiveKit và TURN (máy LiveKit) | media |

## 3. Nguồn sự thật [CONFIRMED]

Bảng này là quy tắc bất di bất dịch. Mọi tranh cãi "cái này ai quản" tra ở đây.

| Dữ liệu | Nguồn sự thật | Đường truyền |
|---|---|---|
| Audio/Video/Screen media | **LiveKit SFU** | WebRTC SRTP/UDP |
| Ai đang trong meeting | **LiveKit** | webhook → backend |
| Mic/Camera on-off | **LiveKit** track mute state | LiveKit events |
| Chat message | **Backend / MongoDB** | Socket.IO |
| Whiteboard element | **Redis (live) → Mongo (persist)** | Socket.IO |
| Room/Meeting/role | **Backend / MongoDB** | REST + Socket.IO |
| Cursor, typing | ephemeral, không lưu | Socket.IO |

**Client không được tự báo "tôi đã join".** Nếu cả LiveKit và Socket.IO cùng phát presence, hai nguồn sẽ lệch khi mạng chập chờn và không có cách nào biết cái nào đúng.

## 4. Module map [CONFIRMED]

```
backend/src/
├── main.ts              bootstrap, ValidationPipe, Socket.IO Redis adapter
├── config/              socket-io.config.ts
├── common/              redis.module.ts, object-storage.module.ts, services/redis.service.ts
├── shared/              enums, permissions (bảng tra quyền), reactions, whiteboard, ai
└── modules/
    ├── auth/            [hexagonal]  + ports/password-reset-mail.port, adapters/brevo-password-reset-mail.adapter
    ├── users/           [layered]    schemas
    ├── rooms/           [layered]    dto, schemas
    ├── room-members/    [layered]    dto, schemas
    ├── meetings/        [hexagonal]  + ports/media.port, adapters/livekit-media.adapter, media-webhook.controller, meeting-schedules
    ├── whiteboard/      [layered]    whiteboard.service + whiteboard.lua (LWW merge nguyên tử trên Redis), element.validator
    ├── chat/            [hexagonal]  + ports/object-storage.port, adapters/s3-object-storage.adapter
    ├── ai-assistant/    [hexagonal]  + domain/diagram-dsl, ports/ai-provider.port, adapters/{gemini-ai-provider.adapter, elk-layout}
    ├── notifications/   [layered]
    ├── realtime/        gateways/meeting.gateway, realtime-publisher.service (mọi emit đi qua đây), dto
    └── health/          liveness + readiness cho LB/ASG

frontend/src/{app, features, components, hooks, services, context, providers, lib, types}
infrastructure/{nginx (dev), livekit (dev + staging-ec2), app/staging-ec2, app/t14-*}
```

Quy tắc nhận diện: có `domain/` + `ports/` → hexagonal. Chỉ có `*.service.ts` → layered. Xem ADR-019.

## 5. Event-driven [CONFIRMED]

Ba tầng, **không được gộp**:

| Tầng | Tên | Phạm vi | Cơ chế |
|---|---|---|---|
| Domain event | `meeting.ended` | trong 1 process | `EventEmitter2` |
| Realtime event | `room:changed` | server → client | Socket.IO |
| Cross-instance fan-out | — | giữa các backend instance | Socket.IO Redis adapter |

Domain event đổi tự do. Realtime event là contract với client, đổi phải sửa frontend.

**Catalog domain event dự kiến** [PLANNED]:

| Event | Phát bởi | Nghe bởi |
|---|---|---|
| `room.dissolved` | rooms | meetings, room-members |
| `meeting.started` | meetings | whiteboard (tạo/clone board) |
| `meeting.ended` | meetings | whiteboard (persist), chat (chốt count), participant (chốt duration), realtime |
| `participant.joined` | meetings (webhook) | meetings, realtime |
| `participant.left` | meetings (webhook) | meetings (đóng session, presence), realtime |
| `room.finished` | meetings (webhook) | meetings (chốt `AUTO_EMPTY` / `ROOM_DISSOLVED` — ADR-022) |
| `whiteboard.ops-applied` | whiteboard | realtime, persistence scheduler |
| `chat.message-sent` | chat | realtime |
| `ai.diagram-generated` | ai-assistant | whiteboard |
| `member.imported` | import-export | rooms (memberCount), realtime |

Hiện `room.dissolved` và kick / rời phòng → meetings **gọi thẳng** `MeetingsService` (`endActiveMeetingOfRoom`, `removeFromActiveMeeting`), chưa dùng `EventEmitter2` (chưa cài, mới có 1 nơi nghe) `[phát sinh kỹ thuật]` — spec meeting §8.

Listener phải **idempotent** và **không được ném lỗi làm hỏng luồng chính**: persist whiteboard thất bại không được làm `endMeeting` thất bại theo.

## 6. Domain model [CONFIRMED]

```
User
 ├── owns / joins ──► Room  (lâu dài, join code + link)
 │                     ├── RoomMember (HOST|MEMBER)
 │                     ├── Message (chat theo room, meetingId tuỳ chọn)
 │                     ├── MeetingSchedule (lịch hẹn)
 │                     └── has many ──► Meeting
 │                                       ├── MeetingParticipant
 │                                       ├── Whiteboard (1–1)
 │                                       └── LiveKit Room (1–1, name = meetingId)
```

**Lifecycle:**
- Room: `ACTIVE → DISSOLVED` (chỉ HOST, soft delete)
- Meeting chuyển từ `ACTIVE` sang `ENDED` khi HOST chủ động kết thúc, giải tán phòng, phòng trống quá hạn hoặc HOST rời quá hạn dù còn thành viên. Staging đặt `MEETING_AUTO_END_AFTER_MIN=1` (ADR-022).
- Một room tối đa 1 meeting ACTIVE (enforce bằng unique partial index)
- Chỉ HOST được tạo và kết thúc meeting
