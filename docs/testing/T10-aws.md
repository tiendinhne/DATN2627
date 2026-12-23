# T10 — Chia tải và trạng thái dùng chung trên AWS

Ngày 19/12/2026, [staging](https://russra.duckdns.org), nhánh `staging-ec2`. Yêu cầu [GVHD-verbal] theo [PROJECT_CONTEXT §7](../PROJECT_CONTEXT.md). Đo trên một EC2 t3.small đặt Nginx, Next.js, các tiến trình NestJS, Redis và MongoDB. LiveKit chạy trên EC2 riêng.

## Kết quả chia tải

Mỗi lượt gửi tuần tự 30 yêu cầu HTTPS tới `/api/health` từ EC2 app qua Nginx và đếm `upstream` trong access log. Chỉ tăng số container backend. Không khởi động lại Nginx.

| Thời điểm UTC | Backend 1 | Backend 2 | Backend 3 | HTTP 200 |
|---|---:|---:|---:|---:|
| 15:53:07 | 15 | 15 | — | 30/30 |
| 15:53:19 | 10 | 10 | 10 | 30/30 |
| 15:55:33 | 15 | 15 | — | 30/30 |

Địa chỉ trong mạng ứng dụng ở lần chạy này lần lượt là `172.18.0.4`, `172.18.0.5`, `172.18.0.7`, cổng 3001. IP có thể đổi khi tạo lại container. [Nginx](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/nginx.conf.template) phân giải tên dịch vụ qua DNS Docker. Đợt đo chứng minh việc phân phối yêu cầu và phát hiện replica. Chưa đo thông lượng tối đa, độ trễ khi tải cao hoặc khả năng chịu lỗi cả máy.

## Ba kết nối trên ba backend

Lượt `f53c1f3b` từ máy quản trị qua HTTPS và WSS công khai. Hai tài khoản, ba kết nối Socket.IO độc lập. Đối chiếu ID do client nhận với log `MeetingGateway` từng container và các dòng 101 của Nginx. Bảng chỉ ghi tiền tố ID.

| Kết nối | Trước khi rút | Sau khi rút |
|---|---|---|
| Chủ phòng | Backend 1, `Tmy99O` | Giữ nguyên |
| Thành viên | Backend 2, `AvAx9g` | Giữ nguyên |
| Tab thứ hai của chủ phòng | Backend 3, `ZYa0ax` | Backend 2, `JYd6yG` |

- Hai yêu cầu refresh đồng thời cho mỗi tài khoản đến backend 1 và 3. Cả bốn trả 200, mỗi cặp chỉ xoay cookie một lần. Sau logout, refresh trả 401 cho cả hai tài khoản.
- Thành viên xin vào, chủ duyệt. Cả hai tab còn lại nhận đúng ID hình chữ nhật do tab đầu gửi. Ba kết nối nhận tin từ chủ và thành viên. Lịch sử trả đúng một bản của tin đầu.
- 15:54:38 UTC gửi SIGTERM cho backend 3. Chỉ một client nhận `server:draining`. Backend chờ 10 giây rồi thoát với mã 0. Từ khi client báo `transport close` đến lúc nhận lại snapshot có nét vẽ là **2,351 giây** trong lần đo này. Tin nhắn gửi sau khi nối lại đến cả ba kết nối. Chủ kết thúc buổi, thành viên rời phòng và chủ giải tán phòng.
- Trong 13 lần gọi `/api/ready` lúc rút có 10 lần 200 và 3 lần 503. Ba lần 503 đều do backend 3 lúc 15:54:40, 15:54:43 và 15:54:47 UTC. [HealthController](../../backend/src/modules/health/health.controller.ts) trả 503 trong thời gian rút. Nginx đang kiểm tra lỗi thụ động, vẫn có thể gửi request mới tới tiến trình này. Chưa chứng minh chuyển đổi hoàn toàn không gián đoạn.

## Đối chiếu cách lưu trạng thái

| Dữ liệu | Cách thực hiện | Phạm vi xác minh |
|---|---|---|
| Phiên | JWT cùng khóa giữa các replica, hash refresh trong MongoDB | Refresh đồng thời và logout |
| Socket và chat | [Redis adapter](../../backend/src/main.ts), MongoDB lưu tin, Redis INCR cấp số thứ tự | Nhận chéo backend và đọc lại lịch sử |
| Bảng vẽ | Redis lưu trạng thái đang vẽ, MongoDB lưu bản bền vững | Đồng bộ và nhận lại snapshot sau khi rút replica |
| Thành viên | Transaction MongoDB cập nhật membership và bộ đếm | Duyệt và rời phòng trên AWS |
| Presence, giới hạn tần suất | Redis dùng chung | Đối chiếu mã nguồn, chưa đo tranh chấp dưới tải |
| Job kiểm tra chủ phòng | MongoDB cấp quyền xử lý bằng findOneAndUpdate có thời hạn | Đối chiếu mã nguồn, chưa mô phỏng tiến trình chết khi đang giữ quyền |
| Tệp | S3, metadata trong MongoDB | Đã upload và tải lại ở [T08](T08-aws.md) |

Socket, hàng đợi gửi chat trên từng kết nối và cờ tắt tiến trình vẫn ở bộ nhớ cục bộ. Client phải đăng ký lại phòng và nhận snapshot sau reconnect. T10 dùng Socket.IO client với WebSocket, không truyền camera hay màn hình. Máy app, Redis và MongoDB một node vẫn là điểm lỗi chung. Đây là mở rộng thủ công ở tầng ứng dụng, chưa có EC2 Auto Scaling.

## Lỗi và điều chỉnh

- T09 đã chọn MongoDB standalone. T10 kiểm tra transaction chỉ đọc gặp `20 IllegalOperation`. Đã sao lưu, giữ volume, chuyển thành `rs0` một node có keyfile theo [hướng dẫn MongoDB](https://www.mongodb.com/docs/manual/tutorial/convert-standalone-to-replica-set/). Kiểm tra lại transaction thành công và không phát hiện phòng đang hoạt động bị lệch số thành viên. Backup sau chuyển đổi qua kiểm tra gzip và SHA-256.
- Lượt đầu `18d935ba` nhận nhầm tin trước ở tab thứ ba do script chỉ đợi một người nhận. Đã sửa để chờ đủ các tab trước khi gửi tin tiếp và đã thu hồi hai phiên thử còn mở. Lượt `3594272c` chạy lại chế độ tiêu chuẩn với hai backend sau khi rút bản tạm cũng đạt.

Sau thử nghiệm, ba buổi đều ở trạng thái ENDED, ba phòng DISSOLVED, mỗi buổi có một bản lưu bảng vẽ và không còn refresh token hiệu lực của sáu tài khoản thử. Tài khoản và lịch sử vẫn còn trong database staging. Container thứ ba đã được dọn. Hai backend ban đầu đều khỏe, MongoDB là PRIMARY của rs0 và Redis báo up.

## Tái hiện trong buổi thử riêng

1. Dùng máy đã có Node 22 và dependencies frontend. Kiểm tra staging không có người đang học. Trong `/opt/datn-app` trên EC2 với quyền quản trị, kiểm tra `docker compose ps`, bảo đảm chỉ có hai backend khỏe và chưa có container thứ ba.
2. Chạy `docker compose up -d --no-deps --no-recreate --wait --scale backend=3 backend`. Đợi DNS cập nhật và kiểm tra `docker compose ps`. Xác định container mới và ghi lại ID.
3. Từ thư mục gốc trên máy quản trị, chạy `node tests/load/staging-session.mjs https://russra.duckdns.org --create-test-users --expect-drain`. Mỗi lần chạy tạo hai tài khoản và một phòng mới. Bỏ `--expect-drain` để tự thử reconnect với hai backend.
4. Khi client in `WAIT server:draining`, xác nhận qua log ba socket nằm trên ba backend. Dùng `docker stop --timeout 25 <ID-mới>` cho đúng container tạm trước lúc LiveKit hết thời gian chờ phòng trống. Kiểm tra client nhận snapshot, chat, kết thúc và logout. Đối chiếu log trước khi dọn container tạm đã dừng. Giữ hai backend ban đầu.
5. Để đo tại mỗi mức, dùng lệnh sau trên máy app. Nếu có yêu cầu khác cùng đường dẫn trong lúc đo, cần tách mẫu hoặc đo lại.

```bash
start=$(date -u +%FT%T.%NZ)
for i in $(seq 1 30); do
  curl --silent --show-error --max-time 5 --output /dev/null --write-out '%{http_code}\n' \
    --resolve russra.duckdns.org:443:127.0.0.1 https://russra.duckdns.org/api/health
done | sort | uniq -c
docker logs --since "$start" datn-app-nginx-1 2>&1 |
  awk '$3=="GET" && $4=="/api/health" {print $2,$5}' | sort | uniq -c
```
