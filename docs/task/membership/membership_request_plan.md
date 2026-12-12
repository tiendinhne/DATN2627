# Yêu cầu vào phòng & Lời mời — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Vào phòng bằng mã / link phải được HOST duyệt, HOST thêm người bằng lời mời mà người đó phải chấp nhận; mọi thay đổi membership chạy trong Mongo transaction — không phá các chức năng phòng đang chạy.

**Architecture:** Collection mới `room_requests` (REQUEST | INVITE, TTL 3 ngày). Logic yêu cầu / lời mời nằm trong `MembershipRequestsService` mới; `RoomsService.joinRoom` chỉ còn kiểm thành viên rồi giao cho service này. Hai helper báo tin (`room:changed`, chuông) được chuyển nguyên từ `RoomsService` sang `RoomNotifier` để cả hai service dùng chung. Mongo chuyển sang single-node replica set để có transaction.

**Tech Stack:** NestJS 11 · Mongoose 9.10.1 (`connection.transaction`) · MongoDB 7 replica set · Socket.IO (event có sẵn `room:changed`, `notification:new`) · Next.js 15 + React 19 · vitest.

**Spec:** `docs/task/membership/membership_request_spec.md` — đọc cùng plan này.

## Global Constraints

- ESM: mọi import tương đối kết thúc `.js` (`from './room-notifier.service.js'`).
- Response trả `id` / `roomId` / `userId`, không `_id`.
- Validate mọi entry point: body qua DTO, `:roomId` / `:userId` kiểm `Types.ObjectId.isValid` (400).
- Quyền enforce ở backend bằng `RoomAction.ADD_MEMBER` trong `shared/permissions.ts`; frontend chỉ ẩn / hiện.
- Không state trong RAM: mọi state ở Mongo / Redis.
- Emit chỉ qua `RealtimePublisher` (qua `RoomNotifier`), **sau commit**, không bao giờ trong callback transaction.
- `MAX_ROOM_MEMBERS = 50`, `MAX_PENDING_REQUESTS = 50`, `MAX_PENDING_INVITES = 50`, `REQUEST_TTL_SECONDS = 259200`.
- Mọi bản ghi `room_requests` có `createdAt <= now − 3 ngày` coi như không tồn tại.
- Lệnh `npm` / `npx` chạy bằng **PowerShell**. Không chạy `next build` khi dev server native đang chạy cổng 3000 — kiểm frontend bằng `npx tsc --noEmit` + `npx next lint`.
- **Không commit** — user tự commit. Mỗi task kết thúc bằng bước kiểm, không có bước `git commit`.
- Code có chú thích ngắn tiếng Việt như phần còn lại của repo.

## Bản đồ file

| File | Việc |
|---|---|
| `docker-compose.yml`, `backend/.env.example` | Mongo replica set `rs0`, `MONGO_URI` |
| `backend/src/shared/enums.ts` | `RoomRequestType`; `NotificationType` thêm 5, bỏ 2 |
| `backend/src/modules/rooms/schemas/room-request.schema.ts` (mới) | schema + index + TTL |
| `backend/src/modules/rooms/room-notifier.service.ts` (mới) | `roomChanged`, `roomChangedTo`, `send` (chuyển từ `RoomsService`) |
| `backend/src/modules/rooms/membership-requests.service.ts` (mới) + `.spec.ts` | toàn bộ luồng yêu cầu / lời mời + transaction "thành thành viên" |
| `backend/src/modules/rooms/rooms.service.ts` + `.spec.ts` | dùng `RoomNotifier`; kick / leave trong transaction; dissolve xoá requests; `joinRoom` giao cho `MembershipRequestsService`; bỏ `addMember` |
| `backend/src/modules/rooms/rooms.controller.ts`, `rooms.module.ts` | 6 route mới, bỏ `POST :roomId/members`; đăng ký provider + model |
| `frontend/src/types/backend.ts`, `frontend/src/services/room.service.ts` | type + hàm gọi API mới |
| `frontend/src/features/room/components/RoomListView.tsx`, `RoomInvitations.tsx` (mới) | nhập mã → PENDING; khối "Lời mời vào phòng" |
| `frontend/src/app/join/[code]/page.tsx` | màn "Đang chờ host duyệt" |
| `frontend/src/features/room/components/RoomView.tsx`, `MembersTab.tsx`, `InviteDialog.tsx` | khối "Chờ duyệt" / "Đã mời", mời thay cho thêm |
| `frontend/src/features/notifications/components/NotificationBell.tsx` | điều hướng theo loại mới |
| `frontend/src/app/globals.css` | vài class cho khối chờ duyệt / lời mời |
| `docs/...` | DB_DESIGN, endpoint, PROJECT_CONTEXT, ADR-042, progress |

---

### Task 1: Mongo single-node replica set

**Files:**
- Modify: `docker-compose.yml` (service `mongo`, `backend.environment.MONGO_URI`)
- Modify: `backend/.env.example:10`

**Interfaces:**
- Produces: Mongo chạy replica set `rs0`, host `mongo:27017` trong mạng Compose → `connection.transaction()` dùng được.

- [ ] **Step 1: Sửa service `mongo` trong `docker-compose.yml`**

Thay khối `mongo:` hiện tại bằng:

```yaml
  mongo:
    image: mongo:7
    container_name: mongo-dev
    restart: unless-stopped
    # Single-node replica set: chỉ để có transaction (spec membership §4), KHÔNG phải HA
    command: ["--replSet", "rs0", "--bind_ip_all"]
    ports:
      - "27018:27017"
    volumes:
      - mongo-data:/data/db
    healthcheck:
      # Lần đầu chưa có replica set → rs.initiate. Chỉ healthy khi node đã là PRIMARY (ghi được)
      test: ["CMD", "mongosh", "--quiet", "--eval", "try { rs.status() } catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] }) }; quit(db.hello().isWritablePrimary ? 0 : 1)"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 10s
```

- [ ] **Step 2: Sửa `MONGO_URI` của service `backend`**

```yaml
      MONGO_URI: mongodb://mongo:27017/online-group-learning?replicaSet=rs0
```

- [ ] **Step 3: Sửa `backend/.env.example` dòng 10**

```
# Chạy backend native (ngoài Docker): directConnection vì member host "mongo:27017" không phân giải được từ máy Windows
MONGO_URI=mongodb://localhost:27018/online-group-learning?directConnection=true
```

- [ ] **Step 4: Khởi động lại Mongo, kiểm replica set + dữ liệu cũ còn**

Run (PowerShell):
```powershell
docker compose up -d mongo
docker compose ps mongo
docker exec mongo-dev mongosh --quiet --eval "rs.status().members.map(m => m.stateStr)"
docker exec mongo-dev mongosh --quiet online-group-learning --eval "db.rooms.countDocuments()"
```
Expected: `mongo` **healthy**; in ra `[ 'PRIMARY' ]`; số phòng giống trước khi đổi (volume giữ nguyên).

- [ ] **Step 5: Kiểm transaction thật sự abort được**

```powershell
docker exec mongo-dev mongosh --quiet online-group-learning --eval "const s = db.getMongo().startSession(); s.startTransaction(); s.getDatabase('online-group-learning').tx_probe.insertOne({ a: 1 }); s.abortTransaction(); print(db.tx_probe.countDocuments())"
```
Expected: `0`.

- [ ] **Step 6: Backend vẫn chạy với URI mới**

```powershell
docker compose up -d --build backend
docker compose logs backend --tail 30
```
Expected: không có lỗi `MongoServerSelectionError` / `ReplicaSetNoPrimary`; log `Nest application successfully started`. Nếu user đang chạy backend native thì nhắc user sửa `MONGO_URI` trong `backend/.env` theo Step 3.

- [ ] **Step 7: Không commit** (user tự commit).

---

### Task 2: Enum + schema `room_requests`

**Files:**
- Modify: `backend/src/shared/enums.ts`
- Create: `backend/src/modules/rooms/schemas/room-request.schema.ts`
- Modify: `backend/src/modules/rooms/rooms.module.ts`

**Interfaces:**
- Produces: `RoomRequestType.REQUEST | INVITE`; `NotificationType.JOIN_REQUESTED | JOIN_APPROVED | JOIN_DECLINED | INVITED | INVITE_ACCEPTED`; class `RoomRequest`, `RoomRequestSchema`, type `RoomRequestDocument`, hằng `REQUEST_TTL_SECONDS`; model đăng ký tên `RoomRequest.name` trong `RoomsModule`.

Schema thuần → không viết test (CLAUDE.md). `MEMBER_ADDED` / `MEMBER_JOINED` **chưa bỏ** ở task này (còn được dùng tới Task 7).

- [ ] **Step 1: Thêm enum vào `backend/src/shared/enums.ts`**

Ngay sau `enum RoomStatus`:

```ts
// Bản ghi chờ trong room_requests (spec membership §2.1): người dùng xin vào, hoặc HOST mời
export enum RoomRequestType {
  REQUEST = 'REQUEST',
  INVITE = 'INVITE',
}
```

Trong `enum NotificationType`, thêm sau `ROOM_DISSOLVED`:

```ts
  JOIN_REQUESTED = 'JOIN_REQUESTED',
  JOIN_APPROVED = 'JOIN_APPROVED',
  JOIN_DECLINED = 'JOIN_DECLINED',
  INVITED = 'INVITED',
  INVITE_ACCEPTED = 'INVITE_ACCEPTED',
```

- [ ] **Step 2: Tạo `backend/src/modules/rooms/schemas/room-request.schema.ts`**

```ts
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
// Field tham chiếu dùng SchemaTypes.ObjectId: Types.ObjectId bị @nestjs/mongoose biến thành Mixed (không ép kiểu)
import { Document, SchemaTypes, Types } from 'mongoose';
import { RoomRequestType } from '../../../shared/enums.js';

// Hết hạn sau 3 ngày (spec membership §2.2): TTL index, Mongo tự xoá → không cần cron / distributed lock
export const REQUEST_TTL_SECONDS = 3 * 24 * 60 * 60;

export type RoomRequestDocument = RoomRequest & Document;

// Việc đang chờ: người dùng xin vào (REQUEST) hoặc HOST mời (INVITE).
// Xử lý xong (duyệt / từ chối / hủy / chấp nhận) = xoá bản ghi, không giữ lịch sử
@Schema({ collection: 'room_requests' })
export class RoomRequest {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Room', required: true })
  roomId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ type: String, enum: RoomRequestType, required: true })
  type!: RoomRequestType;

  // Chỉ có với INVITE: HOST đã mời
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  invitedBy?: Types.ObjectId | null;

  // Mốc hết hạn (TTL). Nhập mã lại khi đang chờ KHÔNG đặt lại → không gia hạn mãi được
  @Prop({ type: Date, default: () => new Date() })
  createdAt!: Date;
}

export const RoomRequestSchema = SchemaFactory.createForClass(RoomRequest);

// Mỗi người tối đa 1 việc đang chờ / phòng — cũng là chốt chặn race "nhập mã đúng lúc HOST mời"
RoomRequestSchema.index({ roomId: 1, userId: 1 }, { unique: true });
RoomRequestSchema.index({ roomId: 1, type: 1 });
RoomRequestSchema.index({ userId: 1, type: 1 });
RoomRequestSchema.index({ createdAt: 1 }, { expireAfterSeconds: REQUEST_TTL_SECONDS });
```

- [ ] **Step 3: Đăng ký model trong `rooms.module.ts`**

Thêm import:
```ts
import { RoomRequest, RoomRequestSchema } from './schemas/room-request.schema.js';
```
Thêm vào mảng `MongooseModule.forFeature([...])`:
```ts
      // Yêu cầu vào phòng / lời mời đang chờ (spec membership §2.1)
      { name: RoomRequest.name, schema: RoomRequestSchema },
```

- [ ] **Step 4: Kiểm build + test cũ**

```powershell
Set-Location backend
npm run build
npx vitest run src/modules/rooms
```
Expected: build exit 0; test rooms pass như trước (chưa đổi logic).

- [ ] **Step 5: Không commit.**

---

### Task 3: Chuyển `notifyRoomChanged` / `sendNotification` sang `RoomNotifier`

Refactor thuần (chuyển nguyên code), để Task 5–6 dùng chung. Test hiện có phải pass **không sửa assertion**.

**Files:**
- Create: `backend/src/modules/rooms/room-notifier.service.ts`
- Modify: `backend/src/modules/rooms/rooms.service.ts` (constructor, 9 chỗ gọi, xoá 2 hàm private dòng 445–480)
- Modify: `backend/src/modules/rooms/rooms.module.ts` (providers)
- Modify: `backend/src/modules/rooms/rooms.service.spec.ts` (`build()`)

**Interfaces:**
- Produces:
  - `RoomNotifier.roomChanged(roomId: string, actorId: string): Promise<void>` — `room:changed` tới mọi thành viên, không bao giờ ném.
  - `RoomNotifier.roomChangedTo(roomId: string, actorId: string, userIds: string[]): void` — tới người cụ thể, không bao giờ ném.
  - `RoomNotifier.send(input: { roomId: string; actorId: string; userIds: string[]; type: NotificationType; text: (roomName: string, actorName: string) => string }): Promise<void>` — không bao giờ ném.
  - Constructor `RoomsService(roomModel, memberModel, access, redis, userModel, meetings, realtime, notifier)`.

- [ ] **Step 1: Tạo `room-notifier.service.ts`**

```ts
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Room } from './schemas/room.schema.js';
import type { RoomDocument } from './schemas/room.schema.js';
import { User } from '../users/schemas/user.schema.js';
import type { UserDocument } from '../users/schemas/user.schema.js';
import { RoomAccessService } from '../room-members/room-access.service.js';
import { RealtimePublisher } from '../realtime/realtime-publisher.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationType } from '../../shared/enums.js';

// Báo tin SAU KHI thao tác phòng đã ghi DB xong: room:changed (ADR-040) + chuông (ADR-041).
// Dùng chung cho RoomsService và MembershipRequestsService.
// KHÔNG BAO GIỜ ném: thao tác chính đã xong, lỗi báo tin chỉ ghi log (spec room_events §2.1, notification §4)
@Injectable()
export class RoomNotifier {
  private readonly logger = new Logger(RoomNotifier.name);

  constructor(
    @InjectModel(Room.name) private roomModel: Model<RoomDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    private access: RoomAccessService,
    private realtime: RealtimePublisher,
    private notifications: NotificationsService,
  ) {}

  // room:changed tới mọi thành viên phòng — client tự gọi lại REST
  async roomChanged(roomId: string, actorId: string) {
    try {
      const userIds = await this.access.listMemberIds(roomId);
      this.realtime.publishRoomChanged({ actorId, roomId, userIds });
    } catch (err) {
      this.logger.error(`Không báo được room:changed cho room ${roomId}: ${err}`);
    }
  }

  // room:changed tới người cụ thể chưa là thành viên (người xin vào / người được mời) — spec membership §5.2
  roomChangedTo(roomId: string, actorId: string, userIds: string[]) {
    try {
      this.realtime.publishRoomChanged({ actorId, roomId, userIds });
    } catch (err) {
      this.logger.error(`Không báo được room:changed cho room ${roomId}: ${err}`);
    }
  }

  // Thông báo ở chuông: đọc lại tên phòng + tên người thực hiện để ghép câu
  async send(input: {
    roomId: string;
    actorId: string;
    userIds: string[];
    type: NotificationType;
    text: (roomName: string, actorName: string) => string;
  }) {
    try {
      const [room, actor] = await Promise.all([
        this.roomModel.findById(input.roomId).select('name').lean().exec(),
        this.userModel.findById(input.actorId).select('displayName').lean().exec(),
      ]);
      await this.notifications.notify({
        userIds: input.userIds,
        actorId: input.actorId,
        type: input.type,
        roomId: input.roomId,
        text: input.text(room?.name ?? '', actor?.displayName || 'Một thành viên'),
      });
    } catch (err) {
      this.logger.error(`Không gửi được thông báo ${input.type} của room ${input.roomId}: ${err}`);
    }
  }
}
```

- [ ] **Step 2: Sửa `RoomsService` dùng `RoomNotifier`**

- Import: bỏ `import { NotificationsService } from '../notifications/notifications.service.js';`, thêm `import { RoomNotifier } from './room-notifier.service.js';`.
- Constructor: thay `private notifications: NotificationsService,` bằng
  ```ts
      // room:changed + chuông, dùng chung với MembershipRequestsService
      private notifier: RoomNotifier,
  ```
- Thay mọi `await this.notifyRoomChanged(` bằng `await this.notifier.roomChanged(` (updateRoom, joinRoom, addMember, kickMember, leaveRoom).
- Thay mọi `await this.sendNotification(` bằng `await this.notifier.send(` (joinRoom, addMember, kickMember, dissolveRoom).
- Xoá hai hàm private `notifyRoomChanged` và `sendNotification` (khối dòng 445–480 cùng chú thích).

- [ ] **Step 3: Đăng ký provider trong `rooms.module.ts`**

```ts
import { RoomNotifier } from './room-notifier.service.js';
...
  providers: [RoomsService, RoomNotifier],
```

- [ ] **Step 4: Sửa `build()` trong `rooms.service.spec.ts`**

Thêm import đầu file:
```ts
import { RoomNotifier } from './room-notifier.service.js';
```
Trong `build()`, ngay trước `const service = new RoomsService(`:
```ts
  // RoomNotifier thật dựng trên các mock → assertion cũ trên realtime / notifications giữ nguyên
  const notifier = new RoomNotifier(
    roomModel as any,
    userModel as any,
    access as any,
    realtime as any,
    notifications as any,
  );
```
Trong lời gọi `new RoomsService(...)`, thay `notifications as any,` bằng `notifier as any,`.

- [ ] **Step 5: Chạy test + build**

```powershell
Set-Location backend
npx vitest run src/modules/rooms
npm run build
npm run lint
```
Expected: toàn bộ test rooms PASS (số test như trước), build + lint exit 0.

- [ ] **Step 6: Không commit.**

---

### Task 4: Kick / Leave trong transaction; Dissolve xoá yêu cầu

**Files:**
- Modify: `backend/src/modules/rooms/rooms.service.ts` (constructor, `removeMember`, `dissolveRoom`)
- Test: `backend/src/modules/rooms/rooms.service.spec.ts`

**Interfaces:**
- Consumes: `RoomRequest` model (Task 2), `RoomNotifier` (Task 3).
- Produces: constructor `RoomsService(roomModel, memberModel, access, redis, userModel, meetings, realtime, notifier, connection, requestModel)`.

- [ ] **Step 1: Sửa `build()` trong spec — thêm transaction giả + requestModel**

Trong `build()`, trước `const notifier = ...`:
```ts
  // Transaction giả: chạy callback ngay với session giả → test kiểm { session } được truyền (spec membership §3.4)
  const session = { id: 'session' };
  const connection = { transaction: vi.fn(async (fn: (s: unknown) => unknown) => fn(session)) };
  const requestModel = { deleteMany: q({ deletedCount: 0 }) };
```
Thêm `connection as any, requestModel as any,` vào cuối lời gọi `new RoomsService(...)`, và thêm `session, connection, requestModel` vào object `return`.

- [ ] **Step 2: Sửa 2 test cũ cho đúng chữ ký có session**

Trong `describe('kickMember')`, test `'kick thành công → xoá bản ghi, giảm memberCount 1'`:
```ts
  it('kick thành công → xoá bản ghi, giảm memberCount 1', async () => {
    const { service, memberModel, roomModel, access, realtime, session } = build();

    await service.kickMember(userId, roomId, targetId);

    expect(access.assertRoomPermission).toHaveBeenCalledWith(userId, roomId, 'KICK_MEMBER');
    expect(memberModel.deleteOne).toHaveBeenCalledWith({ roomId, userId: targetId }, { session });
    expect(roomModel.updateOne).toHaveBeenCalledWith({ _id: roomId }, { $inc: { memberCount: -1 } }, { session });
    expect(realtime.revokeUser).toHaveBeenCalledWith(roomId, targetId, userId, 'KICKED');
  });
```
Trong `describe('leaveRoom')`, test `'MEMBER → xoá bản ghi của mình, giảm memberCount 1'`:
```ts
  it('MEMBER → xoá bản ghi của mình, giảm memberCount 1', async () => {
    const { service, memberModel, roomModel, realtime, session } = build();

    await service.leaveRoom(userId, roomId);

    expect(memberModel.deleteOne).toHaveBeenCalledWith({ roomId, userId }, { session });
    expect(roomModel.updateOne).toHaveBeenCalledWith({ _id: roomId }, { $inc: { memberCount: -1 } }, { session });
    expect(realtime.revokeUser).toHaveBeenCalledWith(roomId, userId, userId, 'LEFT');
  });
```

- [ ] **Step 3: Thêm test mới (cuối file)**

```ts
describe('transaction membership — kick / rời / giải tán (spec membership §3.5)', () => {
  const targetId = new Types.ObjectId().toString();

  it('kick → xoá thành viên + giảm memberCount trong CÙNG một transaction', async () => {
    const { service, connection, memberModel, roomModel } = build();
    // Ghi lại các lệnh chạy bên trong callback transaction
    let insideCalls = 0;
    connection.transaction.mockImplementation(async (fn: (s: unknown) => unknown) => {
      const result = await fn({ id: 'session' });
      insideCalls = memberModel.deleteOne.mock.calls.length + roomModel.updateOne.mock.calls.length;
      return result;
    });

    await service.kickMember(userId, roomId, targetId);

    expect(connection.transaction).toHaveBeenCalledTimes(1);
    expect(insideCalls).toBe(2);
  });

  it('kick người không có trong phòng → transaction không giảm memberCount, 404', async () => {
    const { service, memberModel, roomModel } = build();
    memberModel.deleteOne.mockReturnValue(query({ deletedCount: 0 }));

    await expect(service.kickMember(userId, roomId, targetId)).rejects.toBeInstanceOf(NotFoundException);
    expect(roomModel.updateOne).not.toHaveBeenCalled();
  });

  it('rời phòng → dùng transaction', async () => {
    const { service, connection } = build();

    await service.leaveRoom(userId, roomId);

    expect(connection.transaction).toHaveBeenCalledTimes(1);
  });

  it('giải tán → xoá mọi yêu cầu / lời mời của phòng, SAU khi đổi status DISSOLVED', async () => {
    const { service, roomModel, requestModel } = build();

    await service.dissolveRoom(userId, roomId);

    expect(requestModel.deleteMany).toHaveBeenCalledWith({ roomId });
    expect(roomModel.updateOne.mock.invocationCallOrder[0]).toBeLessThan(
      requestModel.deleteMany.mock.invocationCallOrder[0],
    );
  });
});
```

- [ ] **Step 4: Chạy để thấy fail**

```powershell
Set-Location backend
npx vitest run src/modules/rooms/rooms.service.spec.ts
```
Expected: FAIL ở 2 test đã sửa (deleteOne / updateOne chưa có `{ session }`) và 4 test mới (`connection.transaction` không được gọi, `requestModel.deleteMany` không được gọi).

- [ ] **Step 5: Sửa `rooms.service.ts`**

Import:
```ts
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { RoomRequest } from './schemas/room-request.schema.js';
import type { RoomRequestDocument } from './schemas/room-request.schema.js';
```
(thay 2 dòng import `@nestjs/mongoose` và `mongoose` hiện có).

Constructor — thêm cuối danh sách tham số:
```ts
    // Transaction cho mọi thay đổi membership (spec membership §3.5) — Mongo replica set (Task 1)
    @InjectConnection() private connection: Connection,
    @InjectModel(RoomRequest.name) private requestModel: Model<RoomRequestDocument>,
```

Thay toàn bộ hàm `removeMember`:
```ts
  // Xoá thành viên + giảm memberCount trong 1 transaction (spec membership §3.5):
  // crash giữa 2 lệnh không làm lệch memberCount — giới hạn 50 thành viên dựa vào con số này.
  // Chỉ giảm khi thật sự xoá được → kick và tự rời cùng lúc không trừ 2 lần
  private async removeMember(roomId: string, userId: string) {
    return this.connection.transaction(async (session) => {
      const result = await this.memberModel.deleteOne({ roomId, userId }, { session }).exec();
      if (result.deletedCount !== 1) {
        return false;
      }
      await this.roomModel.updateOne({ _id: roomId }, { $inc: { memberCount: -1 } }, { session }).exec();
      return true;
    });
  }
```

Trong `dissolveRoom`, ngay sau lệnh `updateOne` đổi status DISSOLVED:
```ts
    // Bước đổi status ở trên là chốt chặn: mọi transaction thêm thành viên đòi status ACTIVE trên cùng document
    // → không cần trạng thái DISSOLVING (spec membership §3.5). Yêu cầu / lời mời đang chờ hết ý nghĩa → xoá
    await this.requestModel.deleteMany({ roomId }).exec();
```

Sửa chú thích trong `createRoom` (dòng "Không có transaction (Mongo standalone)") thành:
```ts
      // createRoom chưa dùng transaction (ngoài phạm vi spec membership) → tự xoá room để không bỏ lại room không có HOST.
```

- [ ] **Step 6: Chạy lại toàn bộ test backend + build + lint**

```powershell
npx vitest run
npm run build
npm run lint
```
Expected: tất cả PASS; build + lint exit 0.

- [ ] **Step 7: Không commit.**

---

### Task 5: `MembershipRequestsService` — transaction "thành thành viên", duyệt / từ chối / chấp nhận

**Files:**
- Create: `backend/src/modules/rooms/membership-requests.service.ts`
- Create: `backend/src/modules/rooms/membership-requests.service.spec.ts`
- Modify: `backend/src/modules/rooms/rooms.module.ts` (providers)

**Interfaces:**
- Consumes: `RoomRequest` model + `REQUEST_TTL_SECONDS` (Task 2), `RoomNotifier` (Task 3), `RoomAccessService.assertRoomPermission(userId, roomId, action)`.
- Produces:
  - `export const MAX_ROOM_MEMBERS = 50`, `MAX_PENDING_REQUESTS = 50`, `MAX_PENDING_INVITES = 50`
  - `export function isDuplicateKey(err: unknown): boolean`
  - `approveRequest(hostId: string, roomId: string, targetUserId: string): Promise<void>`
  - `removeRequest(hostId: string, roomId: string, targetUserId: string): Promise<void>`
  - `acceptInvitation(userId: string, roomId: string): Promise<void>`
  - `declineInvitation(userId: string, roomId: string): Promise<void>`
  - Constructor `(requestModel, roomModel, memberModel, userModel, connection, access, notifier)`.

- [ ] **Step 1: Viết test (file mới `membership-requests.service.spec.ts`)**

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { MembershipRequestsService, MAX_ROOM_MEMBERS } from './membership-requests.service.js';
import { REQUEST_TTL_SECONDS } from './schemas/room-request.schema.js';
import { NotificationType, RoomRequestType, RoomRole, RoomStatus } from '../../shared/enums.js';

// Query Mongoose giả: lean/sort/populate/select/limit nối chuỗi, exec() trả result
function query(result: unknown) {
  const chain: any = {
    lean: vi.fn(() => chain),
    sort: vi.fn(() => chain),
    populate: vi.fn(() => chain),
    select: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    exec: vi.fn().mockResolvedValue(result),
  };
  return chain;
}
const q = (result: unknown) => vi.fn((..._args: any[]) => query(result));
const duplicateKeyError = () => Object.assign(new Error('E11000 duplicate key'), { code: 11000 });

const hostId = new Types.ObjectId().toString();
const roomId = new Types.ObjectId().toString();
const targetId = new Types.ObjectId().toString();

function build() {
  const requestModel = {
    create: vi.fn().mockResolvedValue({}),
    findOne: q(null),
    findOneAndDelete: q(null),
    find: q([]),
    updateOne: q({ modifiedCount: 0 }),
    deleteOne: q({ deletedCount: 1 }),
    countDocuments: q(0),
  };
  const roomModel = { updateOne: q({ modifiedCount: 1 }), findById: q(null) };
  const memberModel = { create: vi.fn().mockResolvedValue([{}]), findOne: q(null) };
  const userModel = { findOne: q(null) };
  // Transaction giả: chạy callback ngay với session giả
  const session = { id: 'session' };
  const connection = { transaction: vi.fn(async (fn: (s: unknown) => unknown) => fn(session)) };
  const access = { assertRoomPermission: vi.fn().mockResolvedValue({ role: RoomRole.HOST }) };
  const notifier = {
    roomChanged: vi.fn().mockResolvedValue(undefined),
    roomChangedTo: vi.fn(),
    send: vi.fn().mockResolvedValue(undefined),
  };
  const service = new MembershipRequestsService(
    requestModel as any,
    roomModel as any,
    memberModel as any,
    userModel as any,
    connection as any,
    access as any,
    notifier as any,
  );
  return { service, requestModel, roomModel, memberModel, userModel, session, connection, access, notifier };
}

// Lời gọi notifier.send thứ i; text là hàm (tên phòng, tên người làm) → gọi thử để kiểm câu
function sent(notifier: ReturnType<typeof build>['notifier'], i = 0) {
  const input = notifier.send.mock.calls[i][0];
  return { ...input, text: input.text('Nhóm Toán', 'Lan') };
}

// Bản ghi chờ đã claim được (findOneAndDelete trả về)
const claimed = (type: RoomRequestType, invitedBy: string | null = null) =>
  query({ type, invitedBy: invitedBy ? new Types.ObjectId(invitedBy) : null });

describe('approveRequest — transaction "thành thành viên" (spec §3.4)', () => {
  afterEach(() => vi.useRealTimers());

  it('userId sai định dạng → 400, không kiểm quyền', async () => {
    const { service, access } = build();

    await expect(service.approveRequest(hostId, roomId, 'abc')).rejects.toBeInstanceOf(BadRequestException);
    expect(access.assertRoomPermission).not.toHaveBeenCalled();
  });

  it('MEMBER gọi → 403, không mở transaction', async () => {
    const { service, access, connection } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.approveRequest(hostId, roomId, targetId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(access.assertRoomPermission).toHaveBeenCalledWith(hostId, roomId, 'ADD_MEMBER');
    expect(connection.transaction).not.toHaveBeenCalled();
  });

  it('không còn yêu cầu (đã xử lý ở tab khác / hết hạn) → 404, không giữ chỗ, không tạo thành viên', async () => {
    const { service, roomModel, memberModel, notifier } = build();

    await expect(service.approveRequest(hostId, roomId, targetId)).rejects.toBeInstanceOf(NotFoundException);
    expect(roomModel.updateOne).not.toHaveBeenCalled();
    expect(memberModel.create).not.toHaveBeenCalled();
    expect(notifier.send).not.toHaveBeenCalled();
  });

  it('claim chỉ lấy bản ghi còn hạn: createdAt > now − 3 ngày, trong session', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T00:00:00Z'));
    const { service, requestModel, session } = build();

    await service.approveRequest(hostId, roomId, targetId).catch(() => undefined);

    expect(requestModel.findOneAndDelete).toHaveBeenCalledWith(
      {
        roomId,
        userId: targetId,
        type: RoomRequestType.REQUEST,
        createdAt: { $gt: new Date(Date.now() - REQUEST_TTL_SECONDS * 1000) },
      },
      { session },
    );
  });

  it('thành công → giữ chỗ (ACTIVE, < 50) + tạo MEMBER cùng session; báo SAU khi transaction xong', async () => {
    const { service, requestModel, roomModel, memberModel, session, connection, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));
    // Trong callback transaction tuyệt đối chưa được báo tin (callback có thể chạy lại khi retry)
    connection.transaction.mockImplementation(async (fn: (s: unknown) => unknown) => {
      const result = await fn(session);
      expect(notifier.roomChanged).not.toHaveBeenCalled();
      expect(notifier.send).not.toHaveBeenCalled();
      return result;
    });

    await service.approveRequest(hostId, roomId, targetId);

    expect(connection.transaction).toHaveBeenCalledTimes(1);
    expect(roomModel.updateOne).toHaveBeenCalledWith(
      { _id: roomId, status: RoomStatus.ACTIVE, deletedAt: null, memberCount: { $lt: MAX_ROOM_MEMBERS } },
      { $inc: { memberCount: 1 } },
      { session },
    );
    expect(memberModel.create).toHaveBeenCalledWith(
      [{ roomId, userId: targetId, role: RoomRole.MEMBER, invitedBy: null }],
      { session },
    );
    expect(notifier.roomChanged).toHaveBeenCalledWith(roomId, hostId);
    expect(sent(notifier)).toMatchObject({
      roomId,
      actorId: hostId,
      userIds: [targetId],
      type: NotificationType.JOIN_APPROVED,
      text: 'Bạn đã được duyệt vào phòng "Nhóm Toán"',
    });
  });

  it('phòng đủ 50 → 409 "đã đủ", không tạo thành viên, không báo', async () => {
    const { service, requestModel, roomModel, memberModel, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));
    roomModel.updateOne.mockReturnValue(query({ modifiedCount: 0 }));
    roomModel.findById.mockReturnValue(query({ status: RoomStatus.ACTIVE, deletedAt: null }));

    const err = await service.approveRequest(hostId, roomId, targetId).catch((e) => e);

    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Phòng đã đủ 50 thành viên');
    expect(memberModel.create).not.toHaveBeenCalled();
    expect(notifier.send).not.toHaveBeenCalled();
  });

  it('phòng vừa bị giải tán → 409 "Phòng không còn hoạt động"', async () => {
    const { service, requestModel, roomModel } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));
    roomModel.updateOne.mockReturnValue(query({ modifiedCount: 0 }));
    roomModel.findById.mockReturnValue(query({ status: RoomStatus.DISSOLVED, deletedAt: null }));

    const err = await service.approveRequest(hostId, roomId, targetId).catch((e) => e);

    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Phòng không còn hoạt động');
  });

  it('đã là thành viên qua đường khác (E11000) → không lỗi, xoá bản ghi chờ còn sót, không báo', async () => {
    const { service, requestModel, memberModel, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));
    memberModel.create.mockRejectedValue(duplicateKeyError());

    await expect(service.approveRequest(hostId, roomId, targetId)).resolves.toBeUndefined();
    expect(requestModel.deleteOne).toHaveBeenCalledWith({ roomId, userId: targetId });
    expect(notifier.send).not.toHaveBeenCalled();
  });

  it('lỗi Mongo khác khi tạo thành viên → ném lại (transaction abort), không xoá bản ghi chờ', async () => {
    const { service, requestModel, memberModel } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));
    memberModel.create.mockRejectedValue(new Error('mongo down'));

    await expect(service.approveRequest(hostId, roomId, targetId)).rejects.toThrow('mongo down');
    expect(requestModel.deleteOne).not.toHaveBeenCalled();
  });
});

describe('removeRequest — HOST từ chối yêu cầu / hủy lời mời', () => {
  it('từ chối REQUEST → xoá, báo người xin vào (room:changed + chuông JOIN_DECLINED)', async () => {
    const { service, requestModel, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(query({ type: RoomRequestType.REQUEST }));

    await service.removeRequest(hostId, roomId, targetId);

    expect(requestModel.findOneAndDelete).toHaveBeenCalledWith({
      roomId,
      userId: targetId,
      createdAt: { $gt: expect.any(Date) },
    });
    expect(notifier.roomChangedTo).toHaveBeenCalledWith(roomId, hostId, [targetId]);
    expect(sent(notifier)).toMatchObject({
      userIds: [targetId],
      type: NotificationType.JOIN_DECLINED,
      text: 'Yêu cầu vào phòng "Nhóm Toán" bị từ chối',
    });
  });

  it('hủy INVITE → báo người được mời tải lại, không gửi chuông', async () => {
    const { service, requestModel, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(query({ type: RoomRequestType.INVITE }));

    await service.removeRequest(hostId, roomId, targetId);

    expect(notifier.roomChangedTo).toHaveBeenCalledWith(roomId, hostId, [targetId]);
    expect(notifier.send).not.toHaveBeenCalled();
  });

  it('không còn bản ghi → 404', async () => {
    const { service } = build();

    await expect(service.removeRequest(hostId, roomId, targetId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('MEMBER → 403, không xoá', async () => {
    const { service, access, requestModel } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.removeRequest(hostId, roomId, targetId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(requestModel.findOneAndDelete).not.toHaveBeenCalled();
  });
});

describe('acceptInvitation / declineInvitation — người được mời', () => {
  it('roomId sai định dạng → 400', async () => {
    const { service } = build();

    await expect(service.acceptInvitation(targetId, 'abc')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.declineInvitation(targetId, 'abc')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('chấp nhận → transaction với INVITE của CHÍNH người gọi, báo HOST đã chấp nhận', async () => {
    const { service, requestModel, session, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.INVITE, hostId));

    await service.acceptInvitation(targetId, roomId);

    expect(requestModel.findOneAndDelete).toHaveBeenCalledWith(
      { roomId, userId: targetId, type: RoomRequestType.INVITE, createdAt: { $gt: expect.any(Date) } },
      { session },
    );
    expect(notifier.roomChanged).toHaveBeenCalledWith(roomId, targetId);
    expect(sent(notifier)).toMatchObject({
      actorId: targetId,
      userIds: [hostId],
      type: NotificationType.INVITE_ACCEPTED,
      text: 'Lan đã chấp nhận lời mời vào phòng "Nhóm Toán"',
    });
  });

  it('không có lời mời (đã hủy / hết hạn / mời người khác) → 404', async () => {
    const { service } = build();

    await expect(service.acceptInvitation(targetId, roomId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('từ chối → xoá INVITE của chính mình, báo HOST tải lại', async () => {
    const { service, requestModel, notifier } = build();
    requestModel.findOneAndDelete.mockReturnValue(query({ type: RoomRequestType.INVITE, invitedBy: new Types.ObjectId(hostId) }));

    await service.declineInvitation(targetId, roomId);

    expect(requestModel.findOneAndDelete).toHaveBeenCalledWith({
      roomId,
      userId: targetId,
      type: RoomRequestType.INVITE,
      createdAt: { $gt: expect.any(Date) },
    });
    expect(notifier.roomChangedTo).toHaveBeenCalledWith(roomId, targetId, [hostId]);
  });

  it('từ chối khi không có lời mời → 404', async () => {
    const { service } = build();

    await expect(service.declineInvitation(targetId, roomId)).rejects.toBeInstanceOf(NotFoundException);
  });
});
```

- [ ] **Step 2: Chạy để thấy fail**

```powershell
Set-Location backend
npx vitest run src/modules/rooms/membership-requests.service.spec.ts
```
Expected: FAIL — `Cannot find module './membership-requests.service.js'`.

- [ ] **Step 3: Tạo `membership-requests.service.ts`**

```ts
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { RoomRequest, REQUEST_TTL_SECONDS } from './schemas/room-request.schema.js';
import type { RoomRequestDocument } from './schemas/room-request.schema.js';
import { Room } from './schemas/room.schema.js';
import type { RoomDocument } from './schemas/room.schema.js';
import { RoomMember } from '../room-members/schemas/room-member.schema.js';
import type { RoomMemberDocument } from '../room-members/schemas/room-member.schema.js';
import { User } from '../users/schemas/user.schema.js';
import type { UserDocument } from '../users/schemas/user.schema.js';
import { RoomAccessService } from '../room-members/room-access.service.js';
import { RoomNotifier } from './room-notifier.service.js';
import { NotificationType, RoomRequestType, RoomRole, RoomStatus } from '../../shared/enums.js';
import { RoomAction } from '../../shared/permissions.js';

// Giới hạn (spec membership §2.2)
export const MAX_ROOM_MEMBERS = 50;
export const MAX_PENDING_REQUESTS = 50;
export const MAX_PENDING_INVITES = 50;

const NOT_FOUND_MESSAGE = 'Yêu cầu không còn tồn tại hoặc đã hết hạn';

// Lỗi trùng unique index của Mongo
export function isDuplicateKey(err: unknown): boolean {
  return (err as { code?: number })?.code === 11000;
}

// Bản ghi tạo trước mốc này coi như đã hết hạn: TTL monitor của Mongo xoá trễ tới ~60 s (spec §3)
function cutoff(): Date {
  return new Date(Date.now() - REQUEST_TTL_SECONDS * 1000);
}

function assertObjectId(value: string, field: string) {
  if (!Types.ObjectId.isValid(value)) {
    throw new BadRequestException(`${field} không hợp lệ`);
  }
}

// Ném trong callback transaction khi người đó đã là thành viên → transaction abort, xử lý ở ngoài
class AlreadyMemberError extends Error {}

type ClaimedRequest = { invitedBy?: Types.ObjectId | null };

// Yêu cầu vào phòng (nhập mã / link) và lời mời của HOST (spec membership).
// Mọi lần thêm thành viên đi qua admit() — một transaction duy nhất.
@Injectable()
export class MembershipRequestsService {
  constructor(
    @InjectModel(RoomRequest.name) private requestModel: Model<RoomRequestDocument>,
    @InjectModel(Room.name) private roomModel: Model<RoomDocument>,
    @InjectModel(RoomMember.name) private memberModel: Model<RoomMemberDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectConnection() private connection: Connection,
    private access: RoomAccessService,
    private notifier: RoomNotifier,
  ) {}

  // POST /rooms/:roomId/requests/:userId/approve — HOST duyệt yêu cầu vào phòng
  async approveRequest(hostId: string, roomId: string, targetUserId: string) {
    assertObjectId(targetUserId, 'userId');
    await this.access.assertRoomPermission(hostId, roomId, RoomAction.ADD_MEMBER);
    await this.approveFor(hostId, roomId, targetUserId);
  }

  // DELETE /rooms/:roomId/requests/:userId — HOST từ chối yêu cầu hoặc hủy lời mời.
  // Chỉ xoá 1 document → không cần transaction; findOneAndDelete vẫn bảo đảm chỉ 1 bên xử lý
  async removeRequest(hostId: string, roomId: string, targetUserId: string) {
    assertObjectId(targetUserId, 'userId');
    await this.access.assertRoomPermission(hostId, roomId, RoomAction.ADD_MEMBER);
    const removed = await this.requestModel
      .findOneAndDelete({ roomId, userId: targetUserId, createdAt: { $gt: cutoff() } })
      .lean()
      .exec();
    if (!removed) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    // Người xin vào / người được mời tải lại trang /rooms của họ
    this.notifier.roomChangedTo(roomId, hostId, [targetUserId]);
    if (removed.type === RoomRequestType.REQUEST) {
      await this.notifier.send({
        roomId,
        actorId: hostId,
        userIds: [targetUserId],
        type: NotificationType.JOIN_DECLINED,
        text: (roomName) => `Yêu cầu vào phòng "${roomName}" bị từ chối`,
      });
    }
  }

  // POST /rooms/:roomId/invitations/accept — chính người được mời
  async acceptInvitation(userId: string, roomId: string) {
    assertObjectId(roomId, 'roomId');
    await this.joinByInvitation(userId, roomId);
  }

  // DELETE /rooms/:roomId/invitations/me — người được mời từ chối
  async declineInvitation(userId: string, roomId: string) {
    assertObjectId(roomId, 'roomId');
    const removed = await this.requestModel
      .findOneAndDelete({ roomId, userId, type: RoomRequestType.INVITE, createdAt: { $gt: cutoff() } })
      .lean()
      .exec();
    if (!removed) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    // HOST (người mời) tải lại danh sách "Đã mời"
    if (removed.invitedBy) {
      this.notifier.roomChangedTo(roomId, userId, [String(removed.invitedBy)]);
    }
  }

  // Duyệt REQUEST của userId: HOST bấm duyệt, hoặc HOST mời người đang xin vào
  private async approveFor(hostId: string, roomId: string, userId: string) {
    const request = await this.admit(roomId, userId, RoomRequestType.REQUEST);
    if (request) {
      await this.notifier.roomChanged(roomId, hostId);
      await this.notifier.send({
        roomId,
        actorId: hostId,
        userIds: [userId],
        type: NotificationType.JOIN_APPROVED,
        text: (roomName) => `Bạn đã được duyệt vào phòng "${roomName}"`,
      });
    }
    return { status: 'JOINED' as const };
  }

  // Nhận INVITE của userId: người được mời bấm chấp nhận, hoặc nhập mã khi đã được mời
  private async joinByInvitation(userId: string, roomId: string) {
    const request = await this.admit(roomId, userId, RoomRequestType.INVITE);
    if (request) {
      await this.notifier.roomChanged(roomId, userId);
      await this.notifier.send({
        roomId,
        actorId: userId,
        userIds: request.invitedBy ? [String(request.invitedBy)] : [],
        type: NotificationType.INVITE_ACCEPTED,
        text: (roomName, actorName) => `${actorName} đã chấp nhận lời mời vào phòng "${roomName}"`,
      });
    }
    return 'JOINED' as const;
  }

  // Transaction "thành thành viên" (spec §3.4): claim bản ghi chờ → giữ chỗ → tạo member.
  // Bất kỳ bước nào lỗi → abort, bản ghi chờ còn nguyên. Side effect do nơi gọi làm SAU khi hàm này trả về.
  // Trả bản ghi đã claim; null nếu người đó đã là thành viên (không có gì để báo).
  private async admit(roomId: string, userId: string, type: RoomRequestType): Promise<ClaimedRequest | null> {
    try {
      return await this.connection.transaction(async (session) => {
        // 1. Claim: ai xoá được thì người đó xử lý — 2 tab / 2 instance bấm cùng lúc chỉ 1 bên qua
        const request = await this.requestModel
          .findOneAndDelete({ roomId, userId, type, createdAt: { $gt: cutoff() } }, { session })
          .lean()
          .exec();
        if (!request) {
          throw new NotFoundException(NOT_FOUND_MESSAGE);
        }

        // 2. Giữ chỗ: điều kiện ACTIVE + còn chỗ nằm ngay trong lệnh ghi → 2 transaction tranh chỗ cuối,
        //    hoặc đụng lệnh giải tán, bị Mongo tuần tự hoá bằng write conflict (spec §3.5, §3.6)
        const seat = await this.roomModel
          .updateOne(
            { _id: roomId, status: RoomStatus.ACTIVE, deletedAt: null, memberCount: { $lt: MAX_ROOM_MEMBERS } },
            { $inc: { memberCount: 1 } },
            { session },
          )
          .exec();
        if (seat.modifiedCount !== 1) {
          const room = await this.roomModel.findById(roomId, 'status deletedAt', { session }).lean().exec();
          const active = room?.status === RoomStatus.ACTIVE && !room.deletedAt;
          throw new ConflictException(
            active ? `Phòng đã đủ ${MAX_ROOM_MEMBERS} thành viên` : 'Phòng không còn hoạt động',
          );
        }

        // 3. Tạo thành viên. Trùng unique {roomId, userId} = đã vào bằng đường khác
        try {
          await this.memberModel.create(
            [{ roomId, userId, role: RoomRole.MEMBER, invitedBy: request.invitedBy ?? null }],
            { session },
          );
        } catch (err) {
          if (isDuplicateKey(err)) throw new AlreadyMemberError();
          throw err;
        }
        return request;
      });
    } catch (err) {
      if (!(err instanceof AlreadyMemberError)) throw err;
      // Transaction đã abort (bản ghi chờ được trả lại) → xoá nó, coi như đã vào (spec §3.4 bước 3)
      await this.requestModel.deleteOne({ roomId, userId }).exec();
      return null;
    }
  }
}
```

- [ ] **Step 4: Đăng ký provider trong `rooms.module.ts`**

```ts
import { MembershipRequestsService } from './membership-requests.service.js';
...
  providers: [RoomsService, RoomNotifier, MembershipRequestsService],
```

- [ ] **Step 5: Chạy test**

```powershell
npx vitest run src/modules/rooms/membership-requests.service.spec.ts
npm run build
npm run lint
```
Expected: toàn bộ test file PASS; build + lint exit 0.

- [ ] **Step 6: Không commit.**

---

### Task 6: `MembershipRequestsService` — nhập mã, mời, danh sách

**Files:**
- Modify: `backend/src/modules/rooms/membership-requests.service.ts`
- Test: `backend/src/modules/rooms/membership-requests.service.spec.ts`

**Interfaces:**
- Consumes: `approveFor`, `joinByInvitation`, `admit`, `cutoff`, hằng giới hạn (Task 5).
- Produces:
  - `requestToJoin(userId: string, roomId: string, ownerId: string): Promise<'PENDING' | 'JOINED'>`
  - `invite(hostId: string, roomId: string, email: string): Promise<{ status: 'INVITED' | 'JOINED' }>`
  - `listRoomRequests(hostId: string, roomId: string): Promise<{ items: Array<{ userId: string; type: RoomRequestType; displayName: string; email: string; avatarUrl: string | null; createdAt: Date }> }>`
  - `listMyInvitations(userId: string): Promise<{ items: Array<{ roomId: string; roomName: string; invitedByName: string; createdAt: Date }> }>`

- [ ] **Step 1: Thêm test (cuối file spec)**

```ts
describe('requestToJoin — nhập mã / mở link khi chưa là thành viên (spec §3.1)', () => {
  const userId = targetId;

  it('chưa có gì → tạo REQUEST, báo HOST (room:changed + chuông JOIN_REQUESTED), trả PENDING', async () => {
    const { service, requestModel, notifier } = build();

    const res = await service.requestToJoin(userId, roomId, hostId);

    expect(res).toBe('PENDING');
    expect(requestModel.countDocuments).toHaveBeenCalledWith({
      roomId,
      type: RoomRequestType.REQUEST,
      createdAt: { $gt: expect.any(Date) },
    });
    expect(requestModel.create).toHaveBeenCalledWith({
      roomId,
      userId,
      type: RoomRequestType.REQUEST,
      invitedBy: null,
    });
    expect(notifier.roomChangedTo).toHaveBeenCalledWith(roomId, userId, [hostId]);
    expect(sent(notifier)).toMatchObject({
      actorId: userId,
      userIds: [hostId],
      type: NotificationType.JOIN_REQUESTED,
      text: 'Lan xin vào phòng "Nhóm Toán"',
    });
  });

  it('đang chờ duyệt → PENDING, không tạo mới, không đặt lại createdAt, không báo lại', async () => {
    const { service, requestModel, notifier } = build();
    requestModel.findOne.mockReturnValue(query({ type: RoomRequestType.REQUEST }));

    const res = await service.requestToJoin(userId, roomId, hostId);

    expect(res).toBe('PENDING');
    expect(requestModel.create).not.toHaveBeenCalled();
    expect(requestModel.updateOne).not.toHaveBeenCalled();
    expect(notifier.send).not.toHaveBeenCalled();
  });

  it('đã được HOST mời → thành thành viên ngay (transaction INVITE), báo HOST, trả JOINED', async () => {
    const { service, requestModel, memberModel, notifier } = build();
    requestModel.findOne.mockReturnValue(query({ type: RoomRequestType.INVITE }));
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.INVITE, hostId));

    const res = await service.requestToJoin(userId, roomId, hostId);

    expect(res).toBe('JOINED');
    expect(memberModel.create).toHaveBeenCalledTimes(1);
    expect(requestModel.create).not.toHaveBeenCalled();
    expect(sent(notifier)).toMatchObject({ userIds: [hostId], type: NotificationType.INVITE_ACCEPTED });
  });

  it('phòng đã có 50 yêu cầu chờ → 409, không tạo', async () => {
    const { service, requestModel } = build();
    requestModel.countDocuments.mockReturnValue(query(50));

    await expect(service.requestToJoin(userId, roomId, hostId)).rejects.toBeInstanceOf(ConflictException);
    expect(requestModel.create).not.toHaveBeenCalled();
  });

  it('trùng unique vì bản ghi hết hạn chưa bị TTL xoá → ghi đè thành yêu cầu mới, báo HOST', async () => {
    const { service, requestModel, notifier } = build();
    requestModel.create.mockRejectedValue(duplicateKeyError());
    requestModel.updateOne.mockReturnValue(query({ modifiedCount: 1 }));

    const res = await service.requestToJoin(userId, roomId, hostId);

    expect(res).toBe('PENDING');
    expect(requestModel.updateOne).toHaveBeenCalledWith(
      { roomId, userId, createdAt: { $lte: expect.any(Date) } },
      { $set: { type: RoomRequestType.REQUEST, invitedBy: null, createdAt: expect.any(Date) } },
    );
    expect(notifier.send).toHaveBeenCalledTimes(1);
  });

  it('trùng unique vì HOST vừa mời cùng lúc → thành thành viên (JOINED)', async () => {
    const { service, requestModel, memberModel } = build();
    requestModel.findOne
      .mockReturnValueOnce(query(null)) // lúc kiểm trước khi tạo: chưa có gì
      .mockReturnValueOnce(query({ type: RoomRequestType.INVITE })); // sau khi tạo trùng: là lời mời của HOST
    requestModel.create.mockRejectedValue(duplicateKeyError());
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.INVITE, hostId));

    const res = await service.requestToJoin(userId, roomId, hostId);

    expect(res).toBe('JOINED');
    expect(memberModel.create).toHaveBeenCalledTimes(1);
  });
});

describe('invite — HOST mời bằng email (spec §3.2)', () => {
  const email = 'minh@example.com';
  const invitee = { _id: new Types.ObjectId(targetId), displayName: 'Minh' };

  it('MEMBER gọi → 403, không tìm user', async () => {
    const { service, access, userModel } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.invite(hostId, roomId, email)).rejects.toBeInstanceOf(ForbiddenException);
    expect(userModel.findOne).not.toHaveBeenCalled();
  });

  it('email chưa đăng ký → 404, không tạo', async () => {
    const { service, requestModel } = build();

    await expect(service.invite(hostId, roomId, email)).rejects.toBeInstanceOf(NotFoundException);
    expect(requestModel.create).not.toHaveBeenCalled();
  });

  it('người đó đã là thành viên → 409, không tạo', async () => {
    const { service, userModel, memberModel, requestModel } = build();
    userModel.findOne.mockReturnValue(query(invitee));
    memberModel.findOne.mockReturnValue(query({ role: RoomRole.MEMBER }));

    const err = await service.invite(hostId, roomId, email).catch((e) => e);

    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Người này đã ở trong phòng');
    expect(memberModel.findOne).toHaveBeenCalledWith({ roomId, userId: targetId });
    expect(requestModel.create).not.toHaveBeenCalled();
  });

  it('đã mời, đang chờ → 409', async () => {
    const { service, userModel, requestModel } = build();
    userModel.findOne.mockReturnValue(query(invitee));
    requestModel.findOne.mockReturnValue(query({ type: RoomRequestType.INVITE }));

    const err = await service.invite(hostId, roomId, email).catch((e) => e);

    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Đã mời người này, đang chờ chấp nhận');
  });

  it('người đó đang xin vào → duyệt luôn (transaction REQUEST), trả JOINED', async () => {
    const { service, userModel, requestModel, memberModel, notifier } = build();
    userModel.findOne.mockReturnValue(query(invitee));
    requestModel.findOne.mockReturnValue(query({ type: RoomRequestType.REQUEST }));
    requestModel.findOneAndDelete.mockReturnValue(claimed(RoomRequestType.REQUEST));

    const res = await service.invite(hostId, roomId, email);

    expect(res).toEqual({ status: 'JOINED' });
    expect(memberModel.create).toHaveBeenCalledTimes(1);
    expect(sent(notifier)).toMatchObject({ actorId: hostId, userIds: [targetId], type: NotificationType.JOIN_APPROVED });
  });

  it('bình thường → tạo INVITE (invitedBy = HOST), báo người được mời, trả INVITED', async () => {
    const { service, userModel, requestModel, notifier } = build();
    userModel.findOne.mockReturnValue(query(invitee));

    const res = await service.invite(hostId, roomId, email);

    expect(res).toEqual({ status: 'INVITED' });
    expect(userModel.findOne).toHaveBeenCalledWith({ email });
    expect(requestModel.create).toHaveBeenCalledWith({
      roomId,
      userId: targetId,
      type: RoomRequestType.INVITE,
      invitedBy: hostId,
    });
    expect(notifier.roomChangedTo).toHaveBeenCalledWith(roomId, hostId, [targetId]);
    expect(sent(notifier)).toMatchObject({
      actorId: hostId,
      userIds: [targetId],
      type: NotificationType.INVITED,
      text: 'Lan mời bạn vào phòng "Nhóm Toán"',
    });
  });

  it('phòng đã có 50 lời mời chờ → 409, không tạo', async () => {
    const { service, userModel, requestModel } = build();
    userModel.findOne.mockReturnValue(query(invitee));
    requestModel.countDocuments.mockReturnValue(query(50));

    await expect(service.invite(hostId, roomId, email)).rejects.toBeInstanceOf(ConflictException);
    expect(requestModel.countDocuments).toHaveBeenCalledWith({
      roomId,
      type: RoomRequestType.INVITE,
      createdAt: { $gt: expect.any(Date) },
    });
    expect(requestModel.create).not.toHaveBeenCalled();
  });
});

describe('listRoomRequests / listMyInvitations', () => {
  const createdAt = new Date('2026-12-09T00:00:00Z');

  it('MEMBER xem danh sách chờ của phòng → 403', async () => {
    const { service, access } = build();
    access.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(service.listRoomRequests(hostId, roomId)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('HOST: yêu cầu + lời mời còn hạn, mới trước, bỏ user đã bị xoá', async () => {
    const { service, requestModel } = build();
    const rows = query([
      {
        userId: { _id: new Types.ObjectId(targetId), email: 'lan@x.dev', displayName: 'Lan', avatarUrl: null },
        type: RoomRequestType.REQUEST,
        createdAt,
      },
      { userId: null, type: RoomRequestType.INVITE, createdAt },
    ]);
    requestModel.find.mockReturnValue(rows);

    const res = await service.listRoomRequests(hostId, roomId);

    expect(requestModel.find).toHaveBeenCalledWith({ roomId, createdAt: { $gt: expect.any(Date) } });
    expect(rows.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(rows.limit).toHaveBeenCalledWith(100);
    expect(rows.populate).toHaveBeenCalledWith('userId', 'email displayName avatarUrl');
    expect(res).toEqual({
      items: [
        { userId: targetId, type: RoomRequestType.REQUEST, displayName: 'Lan', email: 'lan@x.dev', avatarUrl: null, createdAt },
      ],
    });
  });

  it('lời mời của tôi: chỉ còn hạn, bỏ phòng đã giải tán / đã xoá', async () => {
    const { service, requestModel } = build();
    const rows = query([
      {
        roomId: { _id: new Types.ObjectId(roomId), name: 'Nhóm Toán', status: RoomStatus.ACTIVE, deletedAt: null },
        invitedBy: { displayName: 'Minh' },
        createdAt,
      },
      {
        roomId: { _id: new Types.ObjectId(), name: 'Cũ', status: RoomStatus.DISSOLVED, deletedAt: null },
        invitedBy: { displayName: 'Minh' },
        createdAt,
      },
      { roomId: null, invitedBy: null, createdAt },
    ]);
    requestModel.find.mockReturnValue(rows);

    const res = await service.listMyInvitations(targetId);

    expect(requestModel.find).toHaveBeenCalledWith({
      userId: targetId,
      type: RoomRequestType.INVITE,
      createdAt: { $gt: expect.any(Date) },
    });
    expect(res).toEqual({ items: [{ roomId, roomName: 'Nhóm Toán', invitedByName: 'Minh', createdAt }] });
  });
});
```

- [ ] **Step 2: Chạy để thấy fail**

```powershell
npx vitest run src/modules/rooms/membership-requests.service.spec.ts
```
Expected: FAIL — `service.requestToJoin is not a function` (và tương tự cho `invite`, `listRoomRequests`, `listMyInvitations`); các test Task 5 vẫn PASS.

- [ ] **Step 3: Thêm code vào `membership-requests.service.ts`**

Ngay dưới `const NOT_FOUND_MESSAGE = ...` thêm:
```ts
const ALREADY_INVITED_MESSAGE = 'Đã mời người này, đang chờ chấp nhận';

// room_requests sau populate — userId / roomId = null nếu user / phòng đã bị xoá
type PopulatedRequest = {
  userId: { _id: unknown; email?: string; displayName?: string; avatarUrl?: string | null } | null;
  type: RoomRequestType;
  createdAt: Date;
};
type PopulatedInvitation = {
  roomId: { _id: unknown; name: string; status: RoomStatus; deletedAt?: Date | null } | null;
  invitedBy: { displayName?: string } | null;
  createdAt: Date;
};
```

Trong class, thêm ngay sau constructor:
```ts
  // Gọi từ RoomsService.joinRoom khi người nhập mã CHƯA là thành viên (spec §3.1)
  async requestToJoin(userId: string, roomId: string, ownerId: string): Promise<'PENDING' | 'JOINED'> {
    const existing = await this.findPending(roomId, userId);
    // Đã được mời → hai bên đã đồng ý
    if (existing?.type === RoomRequestType.INVITE) return this.joinByInvitation(userId, roomId);
    // Đang chờ duyệt: trả PENDING, KHÔNG đặt lại createdAt (không gia hạn mãi được)
    if (existing) return 'PENDING';

    await this.assertPendingLimit(
      roomId,
      RoomRequestType.REQUEST,
      MAX_PENDING_REQUESTS,
      'Phòng đang có quá nhiều yêu cầu chờ duyệt',
    );
    const created = await this.insertPending(roomId, userId, RoomRequestType.REQUEST, null);
    // HOST vừa mời đúng lúc mình nhập mã (unique index chặn 1 bên) → hai bên đã đồng ý
    if (created.type === RoomRequestType.INVITE) return this.joinByInvitation(userId, roomId);
    if (created.inserted) {
      this.notifier.roomChangedTo(roomId, userId, [ownerId]);
      await this.notifier.send({
        roomId,
        actorId: userId,
        userIds: [ownerId],
        type: NotificationType.JOIN_REQUESTED,
        text: (roomName, actorName) => `${actorName} xin vào phòng "${roomName}"`,
      });
    }
    return 'PENDING';
  }

  // POST /rooms/:roomId/invitations — HOST mời người đã có tài khoản bằng email (spec §3.2)
  async invite(hostId: string, roomId: string, email: string) {
    await this.access.assertRoomPermission(hostId, roomId, RoomAction.ADD_MEMBER);

    const user = await this.userModel.findOne({ email }).lean().exec();
    if (!user) {
      throw new NotFoundException('Email này chưa đăng ký tài khoản');
    }
    const userId = String(user._id);

    const member = await this.memberModel.findOne({ roomId, userId }).lean().exec();
    if (member) {
      throw new ConflictException('Người này đã ở trong phòng');
    }

    const existing = await this.findPending(roomId, userId);
    // Người đó đang xin vào → hai bên đã đồng ý, duyệt luôn
    if (existing?.type === RoomRequestType.REQUEST) return this.approveFor(hostId, roomId, userId);
    if (existing) {
      throw new ConflictException(ALREADY_INVITED_MESSAGE);
    }

    await this.assertPendingLimit(
      roomId,
      RoomRequestType.INVITE,
      MAX_PENDING_INVITES,
      'Phòng đang có quá nhiều lời mời chờ chấp nhận',
    );
    const created = await this.insertPending(roomId, userId, RoomRequestType.INVITE, hostId);
    // Người đó vừa nhập mã đúng lúc HOST mời → duyệt luôn
    if (created.type === RoomRequestType.REQUEST) return this.approveFor(hostId, roomId, userId);
    if (!created.inserted) {
      throw new ConflictException(ALREADY_INVITED_MESSAGE);
    }

    this.notifier.roomChangedTo(roomId, hostId, [userId]);
    await this.notifier.send({
      roomId,
      actorId: hostId,
      userIds: [userId],
      type: NotificationType.INVITED,
      text: (roomName, actorName) => `${actorName} mời bạn vào phòng "${roomName}"`,
    });
    return { status: 'INVITED' as const };
  }

  // GET /rooms/:roomId/requests — HOST xem yêu cầu + lời mời còn hạn, mới trước
  async listRoomRequests(hostId: string, roomId: string) {
    await this.access.assertRoomPermission(hostId, roomId, RoomAction.ADD_MEMBER);
    const rows = await this.requestModel
      .find({ roomId, createdAt: { $gt: cutoff() } })
      .sort({ createdAt: -1 })
      .limit(MAX_PENDING_REQUESTS + MAX_PENDING_INVITES)
      .populate('userId', 'email displayName avatarUrl')
      .lean()
      .exec();
    return {
      items: (rows as unknown as PopulatedRequest[])
        .filter((row) => row.userId !== null)
        .map((row) => ({
          userId: String(row.userId!._id),
          type: row.type,
          displayName: row.userId!.displayName ?? '',
          email: row.userId!.email ?? '',
          avatarUrl: row.userId!.avatarUrl ?? null,
          createdAt: row.createdAt,
        })),
    };
  }

  // GET /rooms/invitations — lời mời còn hạn của tôi, chỉ phòng còn hoạt động
  async listMyInvitations(userId: string) {
    const rows = await this.requestModel
      .find({ userId, type: RoomRequestType.INVITE, createdAt: { $gt: cutoff() } })
      .sort({ createdAt: -1 })
      .limit(MAX_PENDING_INVITES)
      .populate('roomId', 'name status deletedAt')
      .populate('invitedBy', 'displayName')
      .lean()
      .exec();
    return {
      items: (rows as unknown as PopulatedInvitation[])
        .filter((row) => row.roomId !== null && row.roomId.status === RoomStatus.ACTIVE && !row.roomId.deletedAt)
        .map((row) => ({
          roomId: String(row.roomId!._id),
          roomName: row.roomId!.name,
          invitedByName: row.invitedBy?.displayName ?? '',
          createdAt: row.createdAt,
        })),
    };
  }
```

Trong class, thêm cạnh các hàm private khác:
```ts
  // Việc đang chờ còn hạn của userId trong phòng (nếu có)
  private findPending(roomId: string, userId: string) {
    return this.requestModel.findOne({ roomId, userId, createdAt: { $gt: cutoff() } }).lean().exec();
  }

  // Chống spam danh sách của HOST (spec §2.2). Đếm rồi mới tạo, không transaction → có thể vượt vài bản ghi
  // khi nhiều người gửi cùng lúc: chấp nhận, đây không phải bất biến dữ liệu (spec §3.1)
  private async assertPendingLimit(roomId: string, type: RoomRequestType, max: number, message: string) {
    const count = await this.requestModel.countDocuments({ roomId, type, createdAt: { $gt: cutoff() } }).exec();
    if (count >= max) {
      throw new ConflictException(message);
    }
  }

  // Tạo bản ghi chờ. Trùng unique {roomId, userId}:
  //  - bản ghi hết hạn chưa bị TTL xoá → ghi đè bằng bản mới;
  //  - còn hạn → trả loại đang có để nơi gọi quyết định (spec §3.1)
  private async insertPending(
    roomId: string,
    userId: string,
    type: RoomRequestType,
    invitedBy: string | null,
  ): Promise<{ inserted: boolean; type: RoomRequestType }> {
    try {
      await this.requestModel.create({ roomId, userId, type, invitedBy });
      return { inserted: true, type };
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
    }
    const overwritten = await this.requestModel
      .updateOne(
        { roomId, userId, createdAt: { $lte: cutoff() } },
        { $set: { type, invitedBy, createdAt: new Date() } },
      )
      .exec();
    if (overwritten.modifiedCount === 1) {
      return { inserted: true, type };
    }
    // Bản ghi đang có vừa bị xử lý giữa hai lệnh → coi như cùng loại mình gửi; lần gọi sau sẽ tạo lại
    const current = await this.findPending(roomId, userId);
    return { inserted: false, type: current?.type ?? type };
  }
```

- [ ] **Step 4: Chạy test + build + lint**

```powershell
npx vitest run src/modules/rooms/membership-requests.service.spec.ts
npm run build
npm run lint
```
Expected: toàn bộ PASS; build + lint exit 0.

- [ ] **Step 5: Không commit.**

---

### Task 7: Nối vào `RoomsService.joinRoom`, controller, bỏ thêm thành viên trực tiếp

**Files:**
- Modify: `backend/src/modules/rooms/rooms.service.ts` (`joinRoom`, xoá `addMember`, `isDuplicateKey`, constructor)
- Modify: `backend/src/modules/rooms/rooms.controller.ts`
- Modify: `backend/src/shared/enums.ts` (bỏ `MEMBER_ADDED`, `MEMBER_JOINED`)
- Test: `backend/src/modules/rooms/rooms.service.spec.ts`

**Interfaces:**
- Consumes: `MembershipRequestsService.requestToJoin / invite / approveRequest / removeRequest / acceptInvitation / declineInvitation / listRoomRequests / listMyInvitations`, `isDuplicateKey` (Task 5–6).
- Produces: `RoomsService.joinRoom(userId, code): Promise<{ status: 'JOINED'; room: RoomResponse } | { status: 'PENDING'; room: { id: string; name: string } }>`; constructor `(..., connection, requestModel, requests)`.

- [ ] **Step 1: Sửa spec `rooms.service.spec.ts`**

a) `build()`: thêm
```ts
  // Luồng yêu cầu vào phòng đã có test riêng (membership-requests.service.spec.ts) → ở đây chỉ giả lập
  const requests = { requestToJoin: vi.fn().mockResolvedValue('PENDING') };
```
và thêm `requests as any,` vào cuối `new RoomsService(...)`, thêm `requests` vào object `return`.

b) Trong `describe('joinRoom')`, thay 2 test `'thành viên mới → thêm MEMBER, tăng memberCount'` và `'đã là thành viên → trả room với role hiện có, không tăng memberCount'` bằng:
```ts
  it('đã là thành viên → JOINED với role hiện có, không gửi yêu cầu', async () => {
    const { service, roomModel, memberModel, requests } = build();
    const room = fakeRoom();
    roomModel.findOne.mockReturnValue(query(room));
    memberModel.findOne.mockReturnValue(query({ role: RoomRole.HOST }));

    const res = await service.joinRoom(userId, 'ABCDEFGH');

    expect(memberModel.findOne).toHaveBeenCalledWith({ roomId: room._id, userId });
    expect(res).toMatchObject({ status: 'JOINED', room: { id: roomId, myRole: RoomRole.HOST } });
    expect(requests.requestToJoin).not.toHaveBeenCalled();
  });

  it('chưa là thành viên → gửi yêu cầu, trả PENDING chỉ kèm id + tên phòng, không tạo thành viên', async () => {
    const { service, roomModel, memberModel, requests } = build();
    const ownerId = new Types.ObjectId();
    roomModel.findOne.mockReturnValue(query(fakeRoom({ ownerId })));

    const res = await service.joinRoom(userId, 'ABCDEFGH');

    expect(requests.requestToJoin).toHaveBeenCalledWith(userId, roomId, String(ownerId));
    expect(res).toEqual({ status: 'PENDING', room: { id: roomId, name: 'Nhóm Toán' } });
    expect(memberModel.create).not.toHaveBeenCalled();
  });

  it('đã được HOST mời → JOINED (MEMBER), memberCount + 1', async () => {
    const { service, roomModel, requests } = build();
    roomModel.findOne.mockReturnValue(query(fakeRoom()));
    requests.requestToJoin.mockResolvedValue('JOINED');

    const res = await service.joinRoom(userId, 'ABCDEFGH');

    expect(res).toMatchObject({ status: 'JOINED', room: { id: roomId, myRole: RoomRole.MEMBER, memberCount: 2 } });
  });
```

c) Xoá toàn bộ `describe('addMember', ...)`.

d) Trong `describe('room:changed — ...')`:
- xoá test `'vào phòng bằng mã (thành viên mới) → phát'` và `'HOST thêm thành viên → phát (người được thêm nằm trong danh sách thành viên)'`;
- sửa test `'vào phòng khi đã là thành viên → không phát (không có gì đổi)'`: xoá dòng `memberModel.create.mockRejectedValue(duplicateKeyError());` (giữ `memberModel.findOne.mockReturnValue(query({ role: RoomRole.MEMBER }));`).

e) Trong `describe('thông báo ở chuông ...')`:
- xoá test `'có người vào phòng bằng mã → báo HOST, kèm tên người vào và tên phòng'` và `'HOST thêm thành viên → báo người được thêm'`;
- sửa test `'vào lại khi đã là thành viên → không báo'`: xoá dòng `memberModel.create.mockRejectedValue(duplicateKeyError());`.

f) Nếu sau khi xoá, `duplicateKeyError` chỉ còn dùng ở `describe('createRoom...')` thì giữ; nếu không còn chỗ nào dùng thì xoá hàm (lint báo).

- [ ] **Step 2: Chạy để thấy fail**

```powershell
npx vitest run src/modules/rooms/rooms.service.spec.ts
```
Expected: FAIL ở 3 test joinRoom mới (response chưa có `status`, `requestToJoin` chưa được gọi).

- [ ] **Step 3: Sửa `rooms.service.ts`**

Import: thêm
```ts
import { MembershipRequestsService, isDuplicateKey } from './membership-requests.service.js';
```
và xoá hàm `isDuplicateKey` cục bộ (dòng 47–50). Bỏ `NotificationType` khỏi import enums nếu không còn dùng (dissolve / kick vẫn dùng → giữ).

Constructor — thêm cuối:
```ts
    // Người nhập mã chưa là thành viên → gửi yêu cầu / nhận lời mời (spec membership §3.1)
    private requests: MembershipRequestsService,
```

Thay toàn bộ hàm `joinRoom`:
```ts
  // POST /rooms/join — thành viên thì vào luôn; chưa là thành viên thì gửi yêu cầu chờ HOST duyệt,
  // hoặc thành thành viên ngay nếu HOST đã mời (spec membership §3.1)
  async joinRoom(userId: string, code: string) {
    await this.checkRateLimit(
      `ratelimit:join:${userId}`,
      JOIN_RATE_LIMIT,
      'Bạn nhập mã quá nhiều lần, vui lòng đợi 1 phút',
    );

    // Sai mã và phòng đã giải tán trả cùng một lỗi → không lộ phòng nào từng tồn tại
    const room = await this.roomModel
      .findOne({ joinCode: code, status: RoomStatus.ACTIVE, deletedAt: null })
      .lean()
      .exec();
    if (!room) {
      throw new NotFoundException('Mã phòng không đúng hoặc phòng không còn hoạt động');
    }

    const member = await this.memberModel.findOne({ roomId: room._id, userId }).lean().exec();
    if (member) {
      return { status: 'JOINED' as const, room: toRoomResponse(room, member.role) };
    }

    const result = await this.requests.requestToJoin(userId, String(room._id), String(room.ownerId));
    if (result === 'PENDING') {
      // Chưa là thành viên: chỉ cho biết tên phòng, không lộ mã / mô tả
      return { status: 'PENDING' as const, room: { id: String(room._id), name: room.name } };
    }
    return {
      status: 'JOINED' as const,
      room: toRoomResponse({ ...room, memberCount: (room.memberCount ?? 0) + 1 }, RoomRole.MEMBER),
    };
  }
```

Xoá toàn bộ hàm `addMember` (khối "POST /rooms/:roomId/members — chỉ HOST ..."). Nếu `ConflictException` không còn dùng trong file thì bỏ khỏi import.

- [ ] **Step 4: Bỏ 2 giá trị enum cũ trong `shared/enums.ts`**

Xoá `MEMBER_ADDED = 'MEMBER_ADDED',` và `MEMBER_JOINED = 'MEMBER_JOINED',` khỏi `NotificationType` (thông báo cũ trong Redis vẫn hiện vì đã lưu sẵn `text`).

- [ ] **Step 5: Sửa `rooms.controller.ts`**

Import:
```ts
import { MembershipRequestsService } from './membership-requests.service.js';
```
Constructor:
```ts
  constructor(
    private roomsService: RoomsService,
    // Yêu cầu vào phòng + lời mời (spec membership §5.1)
    private requests: MembershipRequestsService,
  ) {}
```
Ngay sau route `@Get('search')` (TRƯỚC `@Get(':roomId')`):
```ts
  // GET /rooms/invitations — lời mời vào phòng của tôi. Phải khai báo trước ':roomId'
  @Get('invitations')
  myInvitations(@Req() req: any) {
    return this.requests.listMyInvitations(req.user.id);
  }
```
Thay route `@Post(':roomId/members')` (addMember) bằng:
```ts
  // GET /rooms/:roomId/requests — HOST xem yêu cầu vào phòng + lời mời đang chờ
  @Get(':roomId/requests')
  listRequests(@Req() req: any, @Param('roomId') roomId: string) {
    return this.requests.listRoomRequests(req.user.id, roomId);
  }

  // POST /rooms/:roomId/requests/:userId/approve — HOST duyệt
  @Post(':roomId/requests/:userId/approve')
  @HttpCode(204)
  approve(@Req() req: any, @Param('roomId') roomId: string, @Param('userId') userId: string) {
    return this.requests.approveRequest(req.user.id, roomId, userId);
  }

  // DELETE /rooms/:roomId/requests/:userId — HOST từ chối yêu cầu hoặc hủy lời mời
  @Delete(':roomId/requests/:userId')
  @HttpCode(204)
  removeRequest(@Req() req: any, @Param('roomId') roomId: string, @Param('userId') userId: string) {
    return this.requests.removeRequest(req.user.id, roomId, userId);
  }

  // POST /rooms/:roomId/invitations  { email } — HOST mời người đã có tài khoản (thay cho thêm trực tiếp)
  @Post(':roomId/invitations')
  invite(@Req() req: any, @Param('roomId') roomId: string, @Body() dto: AddMemberDto) {
    return this.requests.invite(req.user.id, roomId, dto.email);
  }

  // POST /rooms/:roomId/invitations/accept — người được mời chấp nhận → trả phòng (đã là thành viên)
  @Post(':roomId/invitations/accept')
  @HttpCode(200)
  async acceptInvitation(@Req() req: any, @Param('roomId') roomId: string) {
    await this.requests.acceptInvitation(req.user.id, roomId);
    return { room: await this.roomsService.getRoom(req.user.id, roomId) };
  }

  // DELETE /rooms/:roomId/invitations/me — người được mời từ chối
  @Delete(':roomId/invitations/me')
  @HttpCode(204)
  declineInvitation(@Req() req: any, @Param('roomId') roomId: string) {
    return this.requests.declineInvitation(req.user.id, roomId);
  }
```

- [ ] **Step 6: Chạy toàn bộ kiểm backend**

```powershell
npx vitest run
npm run build
npm run lint
```
Expected: tất cả test PASS; build + lint exit 0. `grep` lại: không còn `MEMBER_ADDED` / `MEMBER_JOINED` / `addMember` trong `backend/src`.

- [ ] **Step 7: Không commit.**

---

### Task 8: Chạy thật trên Docker + replica set (script đồ bỏ)

**Files:**
- Create (KHÔNG trong repo): `membership-e2e.mjs` ở thư mục scratchpad của phiên. Script đồ bỏ, không commit.

**Interfaces:**
- Consumes: toàn bộ REST Task 7, event `room:changed` / `notification:new`, container `mongo-dev`.

- [ ] **Step 1: Khởi động lại backend để nạp code mới**

```powershell
docker compose up -d --build backend
docker compose logs backend --tail 30
```
Expected: app khởi động, không lỗi Mongo. (Nếu dùng container `backend-dev` có watch: `docker restart backend-dev`.)

- [ ] **Step 2: Viết script**

```js
// Script ĐỒ BỎ (không commit): chạy thật luồng duyệt / mời trên backend Docker + Mongo replica set.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const API = 'http://localhost:3001';
const DB = 'online-group-learning';
// socket.io-client chỉ có trong frontend/node_modules
const requireFromFrontend = createRequire('J:/HK7/ĐỒ ÁN/CODE/DATN2627/frontend/package.json');
const { io } = requireFromFrontend('socket.io-client');
const stamp = Date.now().toString(36).slice(-6);

let pass = 0;
let fail = 0;
function check(label, ok, detail) {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${ok ? '' : ` — ${JSON.stringify(detail)}`}`);
}

async function call(token, method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function register(name) {
  const email = `${name}_${stamp}@test.dev`;
  const r = await call(null, 'POST', '/auth/register', {
    email,
    username: `${name}_${stamp}`,
    displayName: name,
    password: 'secret123',
  });
  if (r.status !== 201) throw new Error(`register ${name}: ${r.status} ${JSON.stringify(r.body)}`);
  return { name, email, token: r.body.accessToken, id: r.body.user.id };
}

// Chạy biểu thức JS trong mongosh của container, trả kết quả (JSON)
function mongo(expr) {
  const out = execFileSync('docker', ['exec', 'mongo-dev', 'mongosh', '--quiet', DB, '--eval', `print(JSON.stringify(${expr}))`]);
  return JSON.parse(out.toString().trim());
}
const memberCount = (roomId) => mongo(`db.rooms.findOne({ _id: ObjectId('${roomId}') }).memberCount`);
const realMembers = (roomId) => mongo(`db.room_members.countDocuments({ roomId: ObjectId('${roomId}') })`);
const pendingDocs = (roomId, userId) =>
  mongo(`db.room_requests.countDocuments({ roomId: ObjectId('${roomId}'), userId: ObjectId('${userId}') })`);
const syncCount = (roomId) =>
  mongo(`db.rooms.updateOne({ _id: ObjectId('${roomId}') }, { $set: { memberCount: db.room_members.countDocuments({ roomId: ObjectId('${roomId}') }) } }).acknowledged`);

// Nghe room:changed + notification:new của 1 user
function listen(user) {
  const events = [];
  const socket = io(`${API}/meeting`, { auth: { token: user.token }, transports: ['websocket'] });
  socket.on('room:changed', (e) => events.push({ name: 'room:changed', roomId: e.roomId }));
  socket.on('notification:new', (e) => events.push({ name: 'notification:new', type: e.data?.notification?.type }));
  return { events, close: () => socket.disconnect(), ready: new Promise((r) => socket.on('connect', r)) };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const host = await register('host');
const users = {};
for (const n of ['ua', 'ub', 'uc', 'ud', 'ue', 'uf', 'ug']) users[n] = await register(n);
const { ua: a, ub: b, uc: c, ud: d, ue: e, uf: f, ug: g } = users;

const room = (await call(host.token, 'POST', '/rooms', { name: `mr ${stamp}` })).body;
const L = { host: listen(host), a: listen(a) };
await Promise.all(Object.values(L).map((l) => l.ready));

// 1. Nhập mã → PENDING, chưa vào được
const j1 = await call(a.token, 'POST', '/rooms/join', { code: room.joinCode });
check('1a nhập mã → PENDING, chỉ id + name', j1.status === 200 && j1.body.status === 'PENDING' && j1.body.room.id === room.id && !('joinCode' in j1.body.room), j1);
check('1b chưa duyệt → GET phòng 403', (await call(a.token, 'GET', `/rooms/${room.id}`)).status === 403);
const j1again = await call(a.token, 'POST', '/rooms/join', { code: room.joinCode });
check('1c nhập lại → vẫn PENDING, đúng 1 bản ghi', j1again.body?.status === 'PENDING' && pendingDocs(room.id, a.id) === 1, j1again);
const list1 = await call(host.token, 'GET', `/rooms/${room.id}/requests`);
check('1d HOST thấy yêu cầu của A', list1.body?.items?.some((i) => i.userId === a.id && i.type === 'REQUEST'), list1);
check('1e người ngoài gọi danh sách chờ → 403', (await call(a.token, 'GET', `/rooms/${room.id}/requests`)).status === 403);
await wait(500);
check('1f HOST nhận room:changed + chuông JOIN_REQUESTED',
  L.host.events.some((x) => x.name === 'room:changed' && x.roomId === room.id) && L.host.events.some((x) => x.type === 'JOIN_REQUESTED'),
  L.host.events);

// 2. Duyệt
const ap = await call(host.token, 'POST', `/rooms/${room.id}/requests/${a.id}/approve`);
check('2a duyệt → 204', ap.status === 204, ap);
check('2b A vào được phòng', (await call(a.token, 'GET', `/rooms/${room.id}`)).status === 200);
check('2c duyệt lần 2 → 404', (await call(host.token, 'POST', `/rooms/${room.id}/requests/${a.id}/approve`)).status === 404);
await wait(500);
check('2d A nhận chuông JOIN_APPROVED', L.a.events.some((x) => x.type === 'JOIN_APPROVED'), L.a.events);
check('2e memberCount = số room_members', memberCount(room.id) === realMembers(room.id), [memberCount(room.id), realMembers(room.id)]);

// 3. Tranh chỗ cuối: memberCount = 49 rồi duyệt B, C cùng lúc
for (const u of [b, c]) await call(u.token, 'POST', '/rooms/join', { code: room.joinCode });
mongo(`db.rooms.updateOne({ _id: ObjectId('${room.id}') }, { $set: { memberCount: 49 } }).acknowledged`);
const race = await Promise.all([b, c].map((u) => call(host.token, 'POST', `/rooms/${room.id}/requests/${u.id}/approve`)));
const statuses = race.map((r) => r.status).sort();
check('3a đúng 1 duyệt thành công, 1 bị 409', statuses[0] === 204 && statuses[1] === 409, race);
check('3b memberCount = 50 sau tranh chấp', memberCount(room.id) === 50, memberCount(room.id));
const loser = race[0].status === 409 ? b : c;
check('3c yêu cầu của bên thua vẫn còn (transaction abort)', pendingDocs(room.id, loser.id) === 1);
syncCount(room.id); // trả memberCount về số thật để các bước sau còn chỗ

// 4. Nhập mã đúng lúc HOST mời
const [jd, inv] = await Promise.all([
  call(d.token, 'POST', '/rooms/join', { code: room.joinCode }),
  call(host.token, 'POST', `/rooms/${room.id}/invitations`, { email: d.email }),
]);
check('4a D thành thành viên dù 2 request song song', (await call(d.token, 'GET', `/rooms/${room.id}`)).status === 200, { jd, inv });
check('4b không còn bản ghi chờ của D', pendingDocs(room.id, d.id) === 0);

// 5. Lời mời: chấp nhận / hủy / mời trùng
await call(host.token, 'POST', `/rooms/${room.id}/invitations`, { email: e.email });
const invList = await call(e.token, 'GET', '/rooms/invitations');
check('5a E thấy lời mời', invList.body?.items?.some((i) => i.roomId === room.id), invList);
const acc = await call(e.token, 'POST', `/rooms/${room.id}/invitations/accept`);
check('5b E chấp nhận → 200 { room } MEMBER', acc.status === 200 && acc.body?.room?.id === room.id && acc.body?.room?.myRole === 'MEMBER', acc);
await call(host.token, 'POST', `/rooms/${room.id}/invitations`, { email: f.email });
check('5c HOST hủy lời mời F → 204', (await call(host.token, 'DELETE', `/rooms/${room.id}/requests/${f.id}`)).status === 204);
check('5d F chấp nhận lời mời đã hủy → 404', (await call(f.token, 'POST', `/rooms/${room.id}/invitations/accept`)).status === 404);
check('5e mời người đã là thành viên → 409', (await call(host.token, 'POST', `/rooms/${room.id}/invitations`, { email: e.email })).status === 409);

// 6. Kick trong transaction
check('6a kick E → 204', (await call(host.token, 'DELETE', `/rooms/${room.id}/members/${e.id}`)).status === 204);
check('6b memberCount = số room_members sau kick', memberCount(room.id) === realMembers(room.id), [memberCount(room.id), realMembers(room.id)]);

// 7. Giải tán đúng lúc duyệt
await call(g.token, 'POST', '/rooms/join', { code: room.joinCode });
const [dis, apG] = await Promise.all([
  call(host.token, 'POST', `/rooms/${room.id}/dissolve`),
  call(host.token, 'POST', `/rooms/${room.id}/requests/${g.id}/approve`),
]);
check('7a giải tán → 204', dis.status === 204, dis);
check('7b G không vào được phòng đã giải tán', (await call(g.token, 'GET', `/rooms/${room.id}`)).status === 404, apG);
check('7c không còn bản ghi chờ nào của phòng', mongo(`db.room_requests.countDocuments({ roomId: ObjectId('${room.id}') })`) === 0);

Object.values(L).forEach((l) => l.close());
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
```

- [ ] **Step 3: Chạy script**

```powershell
node <scratchpad>\membership-e2e.mjs
docker compose logs backend --tail 50
```
Expected: `22 PASS / 0 FAIL`; log backend không có stack trace lỗi (409 / 404 dự kiến chỉ là response).

- [ ] **Step 4: Ghi lại kết quả + dữ liệu thử còn trong DB dev** (user `*_<stamp>`, phòng `mr <stamp>` đã giải tán) để Task 13 ghi vào progress. Không commit.

---

### Task 9: Frontend — type + hàm gọi API

**Files:**
- Modify: `frontend/src/types/backend.ts`
- Modify: `frontend/src/services/room.service.ts`

**Interfaces:**
- Produces: type `JoinRoomResponse`, `RoomRequestType`, `RoomPendingItem`, `MyInvitation`; hàm `joinRoom` (đổi kiểu trả), `inviteMember`, `listRoomRequests`, `approveRequest`, `removeRequest`, `listMyInvitations`, `acceptInvitation`, `declineInvitation`; **bỏ** `addMember`.

- [ ] **Step 1: Thêm type vào `types/backend.ts`** (sau `RoomSearchResponse`)

```ts
// POST /rooms/join (spec membership §5.1): thành viên → JOINED; chưa là thành viên → PENDING chờ HOST duyệt
export type JoinRoomResponse =
  | { status: 'JOINED'; room: Room }
  | { status: 'PENDING'; room: { id: string; name: string } };

export type RoomRequestType = 'REQUEST' | 'INVITE';

// GET /rooms/:roomId/requests — HOST xem yêu cầu vào phòng / lời mời đang chờ
export interface RoomPendingItem {
  userId: string;
  type: RoomRequestType;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  createdAt: string;
}

// GET /rooms/invitations — lời mời vào phòng của tôi
export interface MyInvitation {
  roomId: string;
  roomName: string;
  invitedByName: string;
  createdAt: string;
}
```

- [ ] **Step 2: Sửa `services/room.service.ts`**

Import type: thêm `JoinRoomResponse`, `MyInvitation`, `RoomPendingItem`.

Thay `joinRoom`:
```ts
export const joinRoom = (token: string, code: string) =>
  request<JoinRoomResponse>(token, '/rooms/join', { method: 'POST', body: JSON.stringify({ code }) });
```
Thay `addMember` bằng:
```ts
// HOST mời bằng email (thay cho thêm trực tiếp) — JOINED nếu người đó đang xin vào
export const inviteMember = (token: string, roomId: string, email: string) =>
  request<{ status: 'INVITED' | 'JOINED' }>(token, `/rooms/${roomId}/invitations`, {
    method: 'POST',
    body: JSON.stringify({ email }),
  });

export const listRoomRequests = (token: string, roomId: string) =>
  request<{ items: RoomPendingItem[] }>(token, `/rooms/${roomId}/requests`);

export const approveRequest = (token: string, roomId: string, userId: string) =>
  request<void>(token, `/rooms/${roomId}/requests/${userId}/approve`, { method: 'POST' });

// HOST từ chối yêu cầu hoặc hủy lời mời
export const removeRequest = (token: string, roomId: string, userId: string) =>
  request<void>(token, `/rooms/${roomId}/requests/${userId}`, { method: 'DELETE' });

export const listMyInvitations = (token: string) =>
  request<{ items: MyInvitation[] }>(token, '/rooms/invitations');

export const acceptInvitation = (token: string, roomId: string) =>
  request<{ room: Room }>(token, `/rooms/${roomId}/invitations/accept`, { method: 'POST' });

export const declineInvitation = (token: string, roomId: string) =>
  request<void>(token, `/rooms/${roomId}/invitations/me`, { method: 'DELETE' });
```

- [ ] **Step 3: Kiểm**

```powershell
Set-Location frontend
npx tsc --noEmit
```
Expected: lỗi **chỉ** ở `RoomView.tsx` (import `addMember`), `RoomListView.tsx` và `app/join/[code]/page.tsx` (`room.id` không có trên `JoinRoomResponse`) — sửa ở Task 10–11.

- [ ] **Step 4: Không commit.**

---

### Task 10: Frontend — nhập mã, link, khối "Lời mời vào phòng"

**Files:**
- Create: `frontend/src/features/room/components/RoomInvitations.tsx`
- Modify: `frontend/src/features/room/components/RoomListView.tsx`
- Modify: `frontend/src/app/join/[code]/page.tsx`
- Modify: `frontend/src/app/globals.css`

**Interfaces:**
- Consumes: `joinRoom`, `listMyInvitations`, `acceptInvitation`, `declineInvitation`, `MyInvitation` (Task 9); `useRoomEventsKey` (có sẵn).
- Produces: `RoomInvitations({ token, reloadKey, onAccepted }: { token: string; reloadKey: number; onAccepted: (roomId: string) => void })`.

- [ ] **Step 1: Tạo `RoomInvitations.tsx`**

```tsx
"use client";

import { useEffect, useState } from "react";
import { Check, MailOpen, X } from "lucide-react";
import { acceptInvitation, declineInvitation, listMyInvitations } from "@/services/room.service";
import type { MyInvitation } from "@/types/backend";

// Khối "Lời mời vào phòng" trên trang /rooms (spec membership §6). Ẩn khi không có lời mời.
// reloadKey tăng khi có room:changed (HOST mời / hủy) → tải lại
export function RoomInvitations({
  token,
  reloadKey,
  onAccepted,
}: {
  token: string;
  reloadKey: number;
  onAccepted: (roomId: string) => void;
}) {
  const [items, setItems] = useState<MyInvitation[]>([]);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [localKey, setLocalKey] = useState(0);

  useEffect(() => {
    let active = true;
    listMyInvitations(token)
      .then((res) => {
        if (active) setItems(res.items);
      })
      .catch(() => {
        if (active) setItems([]);
      });
    return () => {
      active = false;
    };
  }, [token, reloadKey, localKey]);

  if (items.length === 0) return null;

  const handle = async (roomId: string, accept: boolean) => {
    setBusyRoomId(roomId);
    setError("");
    try {
      if (accept) {
        await acceptInvitation(token, roomId);
        onAccepted(roomId);
        return;
      }
      await declineInvitation(token, roomId);
    } catch (err) {
      // 404: lời mời đã bị hủy / hết hạn; 409: phòng đã đủ hoặc đã giải tán
      setError(err instanceof Error ? err.message : "Không xử lý được lời mời");
    } finally {
      setBusyRoomId(null);
      setLocalKey((k) => k + 1);
    }
  };

  return (
    <section className="panel-card invitations-card">
      <div className="section-heading">
        <div>
          <h2>Lời mời vào phòng</h2>
          <p>{items.length} lời mời đang chờ bạn</p>
        </div>
      </div>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      {items.map((item) => (
        <div className="pending-row" key={item.roomId}>
          <MailOpen size={18} />
          <div className="member-info">
            <strong>{item.roomName}</strong>
            <span>{item.invitedByName ? `${item.invitedByName} mời bạn` : "Bạn được mời"}</span>
          </div>
          <div className="pending-actions">
            <button
              className="button primary small"
              disabled={busyRoomId === item.roomId}
              onClick={() => handle(item.roomId, true)}
              type="button"
            >
              <Check size={14} /> Chấp nhận
            </button>
            <button
              className="button secondary small"
              disabled={busyRoomId === item.roomId}
              onClick={() => handle(item.roomId, false)}
              type="button"
            >
              <X size={14} /> Từ chối
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

export default RoomInvitations;
```

- [ ] **Step 2: Sửa `RoomListView.tsx`**

Import:
```tsx
import { RoomInvitations } from "./RoomInvitations";
```
State (cạnh `joinCode`):
```tsx
  // Thông báo sau khi gửi yêu cầu vào phòng (chờ HOST duyệt)
  const [notice, setNotice] = useState("");
```
Trong `handleJoinRoom`, thay 2 dòng `const room = await joinRoom(...)` + `router.push(...)` bằng:
```tsx
      const result = await joinRoom(token, joinCode.trim().toUpperCase());
      if (result.status === "JOINED") {
        router.push(`/rooms/${result.room.id}`);
        return;
      }
      // Chưa là thành viên → đã gửi yêu cầu, chờ HOST duyệt (spec membership §6)
      setModal(null);
      setJoinCode("");
      setNotice(`Đã gửi yêu cầu vào phòng "${result.room.name}", chờ host duyệt`);
```
Trong JSX, ngay sau khối `<div className="room-heading">...</div>` (trước `{error ? (`):
```tsx
        {notice && (
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
            {notice}
          </div>
        )}
        <RoomInvitations
          token={token}
          reloadKey={roomEventsKey}
          onAccepted={(roomId) => router.push(`/rooms/${roomId}`)}
        />
```

- [ ] **Step 3: Sửa `app/join/[code]/page.tsx`**

State: thêm `const [pendingRoom, setPendingRoom] = useState('');`.
Thay khối `joinRoom(token, code).then(...).catch(...)` bằng:
```tsx
    joinRoom(token, code)
      .then((result) => {
        if (result.status === 'JOINED') {
          router.replace(`/rooms/${result.room.id}`);
          return;
        }
        // Chưa là thành viên → yêu cầu đã gửi, chờ HOST duyệt (spec membership §6)
        setPendingRoom(result.room.name);
      })
      .catch((err: Error) => setError(err.message));
```
Trong JSX, thay `{error ? (` bằng `{pendingRoom ? (` + khối chờ duyệt, rồi `) : error ? (` như cũ:
```tsx
        {pendingRoom ? (
          <>
            <p className="mb-2 text-base font-semibold text-slate-800">Đang chờ host duyệt</p>
            <p className="mb-4 text-sm text-slate-500">
              Yêu cầu vào phòng &quot;{pendingRoom}&quot; đã được gửi. Bạn sẽ nhận thông báo khi được duyệt.
            </p>
            <Link href="/rooms" className="inline-block text-sm font-medium text-blue-600 hover:underline">
              Về danh sách phòng
            </Link>
          </>
        ) : error ? (
```

- [ ] **Step 4: Thêm CSS cuối `globals.css`**

```css
/* Yêu cầu vào phòng / lời mời đang chờ (spec membership §6) */
.invitations-card {
  margin-bottom: 22px;
  padding: 20px 24px;
}

.pending-block {
  padding: 4px 24px 16px;
  border-bottom: 1px solid #e7e9f1;
}

.pending-block h3 {
  margin: 8px 0;
  font-size: 13px;
  font-weight: 700;
}

.pending-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
}

.pending-row .member-info {
  flex: 1;
  min-width: 0;
}

.pending-actions {
  display: flex;
  gap: 8px;
}
```

- [ ] **Step 5: Kiểm**

```powershell
npx tsc --noEmit
npx next lint --file src/features/room/components/RoomInvitations.tsx --file src/features/room/components/RoomListView.tsx --file "src/app/join/[code]/page.tsx"
```
Expected: tsc chỉ còn lỗi ở `RoomView.tsx` (`addMember`) — sửa ở Task 11; lint 3 file sạch.

- [ ] **Step 6: Không commit.**

---

### Task 11: Frontend — tab Thành viên (HOST), hộp thoại mời, chuông

**Files:**
- Modify: `frontend/src/features/room/components/MembersTab.tsx`
- Modify: `frontend/src/features/room/components/RoomView.tsx`
- Modify: `frontend/src/features/room/components/InviteDialog.tsx`
- Modify: `frontend/src/features/notifications/components/NotificationBell.tsx`

**Interfaces:**
- Consumes: `inviteMember`, `listRoomRequests`, `approveRequest`, `removeRequest`, `RoomPendingItem` (Task 9); CSS `.pending-block`, `.pending-row`, `.pending-actions` (Task 10).
- Produces: `MembersTab` props thêm `pending?: RoomPendingItem[]`, `onApprove?: (item: RoomPendingItem) => void`, `onRemovePending?: (item: RoomPendingItem) => void`.

- [ ] **Step 1: Sửa `MembersTab.tsx`**

Import:
```tsx
import { Check, MoreHorizontal, ShieldCheck, Trash2, UserRound, Users, X } from "lucide-react";
import type { RoomPendingItem } from "@/types/backend";
```
Props interface thêm:
```tsx
  // Chỉ HOST: yêu cầu vào phòng + lời mời đang chờ (spec membership §6)
  pending?: RoomPendingItem[];
  onApprove?: (item: RoomPendingItem) => void;
  onRemovePending?: (item: RoomPendingItem) => void;
```
Destructure thêm `pending = [], onApprove, onRemovePending,`. Trong thân hàm:
```tsx
  const requests = pending.filter((item) => item.type === "REQUEST");
  const invites = pending.filter((item) => item.type === "INVITE");
```
Chèn ngay trước `<div className="member-list">`:
```tsx
      {canManage && requests.length > 0 && (
        <div className="pending-block">
          <h3>Chờ duyệt ({requests.length})</h3>
          {requests.map((item) => (
            <div className="pending-row" key={item.userId}>
              <div className="member-info">
                <strong>{item.displayName || item.email}</strong>
                <span>{item.email}</span>
              </div>
              <div className="pending-actions">
                <button className="button primary small" onClick={() => onApprove?.(item)} type="button">
                  <Check size={14} /> Duyệt
                </button>
                <button className="button secondary small" onClick={() => onRemovePending?.(item)} type="button">
                  <X size={14} /> Từ chối
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {canManage && invites.length > 0 && (
        <div className="pending-block">
          <h3>Đã mời ({invites.length})</h3>
          {invites.map((item) => (
            <div className="pending-row" key={item.userId}>
              <div className="member-info">
                <strong>{item.displayName || item.email}</strong>
                <span>{item.email}</span>
              </div>
              <div className="pending-actions">
                <button className="button secondary small" onClick={() => onRemovePending?.(item)} type="button">
                  <X size={14} /> Hủy lời mời
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
```

- [ ] **Step 2: Sửa `RoomView.tsx`**

Import từ `@/services/room.service`: thay `addMember,` bằng `approveRequest, inviteMember, listRoomRequests, removeRequest,` (giữ thứ tự chữ cái như khối hiện có). Import type: `import type { Meeting as BackendMeeting, Room as BackendRoom, RoomPendingItem } from "@/types/backend";`.

State (sau `reloadKey`):
```tsx
  // HOST: yêu cầu vào phòng + lời mời đang chờ
  const [pending, setPending] = useState<RoomPendingItem[]>([]);
```
Trong `.then((roomData) => { ... })` của `getRoom`, sau `setMemberCount(...)`:
```tsx
        // Chỉ HOST tải danh sách chờ (thành viên thường gọi sẽ bị backend trả 403)
        if (roomData.myRole === "HOST") {
          listRoomRequests(token, roomId)
            .then((res) => setPending(res.items))
            .catch(() => setPending([]));
        }
```
Thay toàn bộ `handleInviteMember` bằng:
```tsx
  // Mời bằng email (spec membership §3.2). Lỗi ném lại để InviteDialog hiện ngay trong hộp thoại
  const handleInviteMember = async (email: string) => {
    if (!token) return;
    const result = await inviteMember(token, roomId, email);
    notify(result.status === "JOINED" ? `Đã thêm ${email} vào phòng.` : `Đã gửi lời mời tới ${email}.`);
    reload();
  };

  // HOST duyệt yêu cầu / từ chối yêu cầu / hủy lời mời. 404, 409 → báo đúng lỗi backend rồi tải lại
  const handlePendingAction = async (item: RoomPendingItem, approve: boolean) => {
    if (!token) return;
    const name = item.displayName || item.email;
    try {
      if (approve) {
        await approveRequest(token, roomId, item.userId);
        notify(`Đã duyệt ${name} vào phòng.`);
      } else {
        await removeRequest(token, roomId, item.userId);
        notify(item.type === "INVITE" ? `Đã hủy lời mời ${name}.` : `Đã từ chối ${name}.`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Không thực hiện được", "error");
    } finally {
      reload();
    }
  };

  const pendingRequestCount = pending.filter((item) => item.type === "REQUEST").length;
```
Trong `<nav className="tabs">`, thay `{item}` bên trong nút bằng:
```tsx
            {item === "Thành viên" && pendingRequestCount > 0 ? `${item} · ${pendingRequestCount} chờ duyệt` : item}
```
Trong `<MembersTab ...>` thêm:
```tsx
          pending={pending}
          onApprove={(item) => handlePendingAction(item, true)}
          onRemovePending={(item) => handlePendingAction(item, false)}
```

- [ ] **Step 3: Sửa `InviteDialog.tsx`**

State: `const [submitError, setSubmitError] = useState("");`
Thay `handleSubmit`:
```tsx
  const handleSubmit = async () => {
    if (!selected || isSending) return;
    setIsSending(true);
    setSubmitError("");
    try {
      await onInvite(selected.email);
    } catch (err) {
      // 409 đã mời / đã ở trong phòng / quá nhiều lời mời → hiện ngay trong hộp thoại (spec membership §6)
      setSubmitError(err instanceof Error ? err.message : "Không gửi được lời mời");
    } finally {
      setIsSending(false);
    }
  };
```
`Modal`: `title="Mời thành viên"`, `subtitle="Tìm bạn học theo email hoặc username để gửi lời mời vào phòng."`.
Ngay trước `<div className="dialog-actions">`:
```tsx
        {submitError && <p className="dialog-eyebrow text-red-600">{submitError}</p>}
```
Nút gửi: `{isSending ? "Đang gửi..." : "Gửi lời mời"}`.

- [ ] **Step 4: Sửa `NotificationBell.tsx`**

```tsx
// Không điều hướng: không còn quyền vào phòng / bị từ chối
const NO_LINK = [NotificationType.KICKED, NotificationType.ROOM_DISSOLVED, NotificationType.JOIN_DECLINED];
```
Trong `openItem`, thay `router.push(\`/rooms/${item.roomId}\`);` bằng:
```tsx
    // Lời mời: chưa là thành viên → mở /rooms để chấp nhận ở khối "Lời mời vào phòng"
    router.push(item.type === NotificationType.INVITED ? "/rooms" : `/rooms/${item.roomId}`);
```

- [ ] **Step 5: Kiểm frontend**

```powershell
npx tsc --noEmit
npx next lint --file src/features/room/components/MembersTab.tsx --file src/features/room/components/RoomView.tsx --file src/features/room/components/InviteDialog.tsx --file src/features/notifications/components/NotificationBell.tsx
```
Expected: tsc exit 0; lint sạch. Nếu dev server native không chạy ở cổng 3000 thì chạy thêm `npm run build`; đang chạy thì KHÔNG build.

- [ ] **Step 6: Không commit.**

---

### Task 12: Kiểm toàn bộ + nhờ user thử trên trình duyệt

- [ ] **Step 1: Backend**

```powershell
Set-Location backend
npx vitest run
npm run build
npm run lint
```
Expected: tất cả PASS, exit 0. Dán số test vào báo cáo.

- [ ] **Step 2: Frontend**

```powershell
Set-Location ../frontend
npx tsc --noEmit
npx next lint
```
Expected: exit 0.

- [ ] **Step 3: Kịch bản để user thử trên trình duyệt** (2 tài khoản, 2 trình duyệt)

1. B nhập mã phòng của A → toast "Đã gửi yêu cầu…"; A thấy chuông + tab "Thành viên · 1 chờ duyệt" không cần F5.
2. A bấm Duyệt → B thấy phòng xuất hiện ở `/rooms` + chuông "được duyệt".
3. A mời C bằng email → C thấy khối "Lời mời vào phòng" ở `/rooms`; bấm Chấp nhận → vào phòng.
4. A mời lại C → lỗi hiện **trong** hộp thoại.
5. Mở `/join/<mã>` bằng tài khoản mới → màn "Đang chờ host duyệt".
6. Chức năng cũ: tạo phòng, đổi tên, kick, rời phòng, giải tán, bắt đầu buổi học vẫn như trước.

- [ ] **Step 4: Không commit.**

---

### Task 13: Tài liệu

**Files:**
- Modify: `docs/database/DB_DESIGN.md`, `docs/api/endpoint.md`, `docs/PROJECT_CONTEXT.md`, `docs/decisions.md`, `docs/progress.md`

- [ ] **Step 1: `DB_DESIGN.md`**
  - C.0 Enum: thêm `RoomRequestType = REQUEST | INVITE`; `NotificationType` thêm `JOIN_REQUESTED, JOIN_APPROVED, JOIN_DECLINED, INVITED, INVITE_ACCEPTED`, bỏ `MEMBER_ADDED, MEMBER_JOINED`.
  - B.1 danh sách collection: thêm `room_requests`.
  - Thêm mục **C.11 `room_requests`**: bảng field §2.1 của spec, 4 index (unique `{roomId, userId}`, `{roomId, type}`, `{userId, type}`, TTL `createdAt` 259200 s), ghi chú "xử lý xong = xoá, không lịch sử; bản ghi hết hạn chưa bị TTL xoá được lọc bằng `createdAt > now − 3 ngày`".

- [ ] **Step 2: `endpoint.md`**
  - `### POST /rooms/join`: response mới `{ status: "JOINED", room } | { status: "PENDING", room: { id, name } }`.
  - Xoá mục `### POST /rooms/:roomId/members`; thêm 6 mục theo bảng spec §5.1 (`GET /rooms/invitations`, `GET /rooms/:roomId/requests`, `POST .../requests/:userId/approve`, `DELETE .../requests/:userId`, `POST /rooms/:roomId/invitations`, `POST .../invitations/accept`, `DELETE .../invitations/me`), mỗi mục ghi quyền, body, response, lỗi 400 / 403 / 404 / 409.
  - Bảng `room:changed` (dòng ~324–326) + bảng chuông (dòng ~420–421): thay 2 dòng `POST /rooms/:roomId/members` / `POST /rooms/join` bằng các dòng theo spec §5.2.

- [ ] **Step 3: `PROJECT_CONTEXT.md`**
  - §7.1 bảng stateless thêm dòng: `Thêm / bớt thành viên + memberCount | 2 lệnh rời rạc | **Mongo transaction** (single-node replica set)`.
  - Thêm §7.8 "Transaction": mọi thay đổi membership chạy trong `connection.transaction`; emit sau commit; **Limitations:** single-node replica set chỉ để có transaction, không HA, Mongo vẫn là single point of failure (như Redis §7.5); event có thể mất nếu crash ngay sau commit — Outbox Pattern để Future work.
  - §9 dòng `room:changed`: thêm "và tới người liên quan chưa là thành viên (người xin vào / được mời) — spec membership §5.2".

- [ ] **Step 4: `decisions.md` — ADR-042**

```markdown
## ADR-042 — Vào phòng cần duyệt, thêm thành viên bằng lời mời; membership đổi trong Mongo transaction `[phát sinh kỹ thuật]`

**Decision:** Nhập mã / link tạo yêu cầu chờ HOST duyệt; HOST mời bằng email, người được mời phải chấp nhận. Lưu ở collection `room_requests` (TTL 3 ngày). Mọi thay đổi membership (duyệt, chấp nhận, nhập mã khi đã được mời, kick, rời) chạy trong Mongo transaction; Mongo chuyển sang single-node replica set. Giới hạn 50 thành viên / phòng, giữ chỗ bằng `updateOne` có điều kiện `status: ACTIVE, memberCount < 50` trong transaction.
**Reason:** user yêu cầu (2026-12-09). Transaction giữ `memberCount` đúng khi nhiều request đồng thời trên nhiều instance (P5, P9). Đổi status DISSOLVED là bước đầu của giải tán và mọi transaction thêm thành viên ghi cùng document `rooms` → write conflict tuần tự hoá, không cần trạng thái `DISSOLVING`.
**Alternatives:** thêm `status` vào `room_members`; lưu Redis; không transaction (chỉ lệnh atomic từng document); trạng thái `DISSOLVING`.
**Rejected because:** `status` trong `room_members` buộc mọi truy vấn quyền phải lọc thêm, sót một chỗ là lỗ hổng; Redis mất dữ liệu thì mất lời mời; không transaction thì crash giữa các lệnh làm lệch `memberCount`; `DISSOLVING` thêm chỗ kẹt khi crash mà không chặn thêm trường hợp nào.
**Limitations:** single-node replica set không có HA; event sau commit có thể mất khi crash — Outbox Pattern để sau. Đổi TTL phải `collMod`.
```

- [ ] **Step 5: `progress.md`** — mục mới 2026-12-xx: đã làm (theo Task 1–11), số test backend, kết quả script Task 8 (22/22 hay không), chỗ lệch tài liệu, dữ liệu thử còn trong DB dev, "Commit: chưa (user tự commit)". Sửa bảng "Code hiện có" dòng Rooms: "vào phòng cần duyệt, thêm thành viên bằng lời mời (ADR-042)".

- [ ] **Step 6: Không commit.**

---

## Self-review (đã chạy khi viết plan)

- **Phủ spec:** §1 Q1–Q6 → Task 1, 4, 5–7; §2 → Task 2, hằng ở Task 5; §3.1 → Task 6–7; §3.2 → Task 6; §3.3–3.4 → Task 5; §3.5 → Task 4; §3.6 → test Task 5–6 + script Task 8; §4 → Task 1 + Task 13; §5 → Task 7 + 13; §6 → Task 9–11; §7 → Task 5–8, 12; §8 → Task 13.
- **Tên nhất quán:** `RoomNotifier.roomChanged / roomChangedTo / send`; `MembershipRequestsService.requestToJoin / invite / approveRequest / removeRequest / acceptInvitation / declineInvitation / listRoomRequests / listMyInvitations`; `isDuplicateKey`, `MAX_ROOM_MEMBERS`, `REQUEST_TTL_SECONDS` — dùng đúng tên ở mọi task.
- **Không vòng import:** `rooms.service.ts` → `membership-requests.service.ts` một chiều; `acceptInvitation` trả phòng qua `RoomsService.getRoom` ở controller thay vì import `toRoomResponse` ngược lại.
