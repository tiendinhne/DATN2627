# RusSra trên EC2 ứng dụng

Máy app Ubuntu 24.04 x86_64 tách khỏi máy LiveKit. Nginx phục vụ HTTPS cho Next.js và hai NestJS replica trên cùng máy. Hai replica dùng chung MongoDB 8.0 trên EC2, Redis và S3. Redis có volume AOF. Máy app vẫn là điểm lỗi chung. Cấu hình này chưa có EC2 Auto Scaling.

## MongoDB staging từ 19/12/2026

AWS dùng `datn_staging` độc lập với Atlas của Render. Dữ liệu được chép một lần, trừ phiên đăng nhập và mã đặt lại mật khẩu. Hai môi trường có khóa JWT riêng. Metadata tệp vẫn trỏ về cùng đối tượng S3. Tránh xóa các tệp cũ nếu chưa kiểm tra ảnh hưởng tới Render.

- Máy app đã có `/opt/datn-app/compose.override.yaml` tương ứng với [compose.mongo.yaml](compose.mongo.yaml). Docker Compose tự nạp tệp này cùng `compose.yaml`. Script deploy giữ nguyên override và `.env.backend` trên EC2. Khi chuyển máy phải cài lại override, tài khoản và phục hồi dữ liệu riêng.
- MongoDB và các backend dùng mạng nội bộ `datn-app_database`. MongoDB chạy replica set một node `rs0` để duyệt và rời phòng bằng transaction. Một node không cung cấp dự phòng. Giới hạn RAM là 640 MiB, cache WiredTiger 256 MiB và oplog 128 MiB. Không mở cổng 27017. Giữ lại volume `datn-app_mongo-data` khi thay container. Tránh `docker compose down -v`.
- Sao lưu thủ công bằng `sudo /opt/datn-app/backup-mongo.sh` trên máy app. Khi dựng máy mới, cài [backup-mongo.sh](backup-mongo.sh) tại đường dẫn đó với quyền 700 của root. Chọn lúc ít ghi dữ liệu. Bản nén và checksum nằm trong `/opt/datn-app/backups`. Đây là bản sao cùng ổ đĩa. Trước khi xóa EC2 cần lưu một bản mã hóa ở nơi độc lập và kiểm thử phục hồi. Chưa có lịch tự động.
- Trước khi đổi phiên bản, kiểm tra `docker compose config --quiet`, `docker compose ps` và `docker stats --no-stream`. Khi phục hồi, tạo DB thử riêng và đối chiếu số bản ghi cùng index trước khi chuyển. Không ghi đè dữ liệu đang dùng.

## Kiểm tra trước khi chuyển

Trong thư mục gốc trên Linux cần Docker Compose từ 2.30 (env_file raw), Node 22, OpenSSL, curl và Bash. Dùng Docker Desktop hoặc máy build, tránh build trên t3.small.

```bash
npm ci --prefix frontend
for s in backend frontend; do
  docker build --platform linux/amd64 --target "$s" -f infrastructure/app/staging-ec2/Dockerfile -t "datn-app-$s:staging" .
done
bash infrastructure/app/staging-ec2/check.sh
```

Bài kiểm tra tạo mạng Docker riêng, Mongo replica set một node, Redis, LiveKit thử, chứng chỉ tạm và hai người dùng. Kiểm tra đăng ký, refresh đồng thời, kết nối WSS, đồng bộ bảng vẽ, kết nối lại và logout. Các cổng thử chỉ bind loopback 18082 và 18443. Không dùng file env thật cho bài thử này.

## Chuẩn bị LiveKit Cloud cho AWS sau T11

Staging tiếp tục dùng LiveKit self-host trên EC2 trong T11. Không đổi cấu hình khi đang đo. Backend đã trả URL media cho trình duyệt qua API join. Giữ nguyên các biến frontend.

Sau T11, nếu chuyển Cloud, chọn project riêng cho AWS. Lưu ba biến sau trong `livekit-aws.env` ngoài repo, dùng giá trị thực của cùng một project. Chỉ truyền hostname công khai qua tham số dòng lệnh. Giữ bí mật API key và secret.

```dotenv
LIVEKIT_URL=wss://<project>.livekit.cloud
LIVEKIT_API_KEY=<key>
LIVEKIT_API_SECRET=<secret>
```

Lệnh kiểm tra dưới đây chỉ kiểm tra định dạng cục bộ. Không gọi SSH, không xác thực key với LiveKit. Khi bỏ `--cloud-host`, script chỉ chấp nhận host EC2 cũ. Script chuyển URL thành HTTPS cho API và WSS cho trình duyệt. Nếu khai báo thêm `LIVEKIT_PUBLIC_URL`, URL đó phải dùng WSS và trùng hostname.

```bash
dir=infrastructure/app/staging-ec2
python "$dir/upload-env.py" "$MEDIA_ENV" --livekit-only --cloud-host "$CLOUD_HOST" --check
python -B "$dir/test_upload_env.py" -v
```

Chỉ sau khi quyết định chuyển, cấu hình [webhook Cloud](https://docs.livekit.io/home/server/webhooks/) trỏ tới `https://russra.duckdns.org/api/webhooks/livekit`, ký bằng chính key trên. Không dùng chung project của Render. Đối chiếu hostname với dashboard AWS staging trước khi chuẩn bị bản chờ. Gán `MEDIA_ENV` là đường dẫn file, `CLOUD_HOST` là hostname thuần.

```bash
python "$dir/upload-env.py" "$MEDIA_ENV" "$IP" "$INSTANCE_ID" "$KEY" --livekit-only --cloud-host "$CLOUD_HOST"
```

Lệnh SSH này tạo `/opt/datn-app/.env.backend.livekit-next` trên máy app, chỉ thay bốn biến LiveKit trong bản sao của `.env.backend`. Lệnh từ chối ghi đè bản chờ và không khởi động lại dịch vụ. Không commit hay in file này vì trong đó có cả bí mật backend. Trước khi áp dụng cần kiểm tra key bằng API LiveKit, xác nhận webhook, phòng trống và các biến khác vẫn khớp với cấu hình hiện hành. Khi chuyển, giữ một bản dự phòng của `.env.backend` chỉ root đọc được, cập nhật cả hai backend cùng lúc rồi xác minh URL join, audio, video và webhook kết thúc. Nếu cần quay lại, đợi phòng trống rồi khôi phục file trước chuyển đổi và tạo lại cả hai backend.

## Triển khai lần đầu

1. Tạo instance app ở Sydney, t3.small nếu đủ điều kiện, 16 GiB gp3. Mở TCP 80, 443 công khai và 22 chỉ từ IP quản trị. Không mở cổng dịch vụ nội bộ. Cập nhật hostname DuckDNS mới về IPv4 này. Sau khi stop/start, kiểm tra lại IP, DNS, SSH và danh sách IP Atlas.
2. Đối chiếu fingerprint SSH ed25519 với console output của EC2 trước khi lưu host key. Các lệnh sau chạy từ thư mục gốc. Đặt các biến IP, INSTANCE_ID, APP_HOST, KEY, STAGING_ENV trên máy quản trị. APP_HOST là hostname thuần. STAGING_ENV là đường dẫn tới file đầy đủ dành riêng cho AWS ngoài repo. Dùng mỗi dòng một KEY=value, không có comment cuối dòng.
3. Sau khi chủ tài khoản đồng ý [điều khoản Let's Encrypt](https://letsencrypt.org/repository/), chạy lệnh sau. Script kiểm tra instance ID và DNS trước khi cấp chứng chỉ. Kiểm tra phiên bản Docker Compose sau khi cài.

```bash
dir=infrastructure/app/staging-ec2
scp -i "$KEY" -o StrictHostKeyChecking=yes "$dir/bootstrap.sh" "ubuntu@$IP:"
ssh -i "$KEY" -o StrictHostKeyChecking=yes "ubuntu@$IP" \
  "sudo bash bootstrap.sh '$APP_HOST' '$INSTANCE_ID' && sudo docker compose version"
ssh -t -i "$KEY" "ubuntu@$IP" \
  "sudo certbot certonly --webroot -w /var/www/html --cert-name datn-app -d '$APP_HOST' --register-unsafely-without-email"
python "$dir/upload-env.py" "$STAGING_ENV" "$IP" "$INSTANCE_ID" "$KEY"
```

4. Cho phép IP máy app /32 trên Atlas nếu cần. Thêm URI chuyển hướng Google `https://<APP_HOST>/api/auth/google/callback` và origin HTTPS của app vào CORS của bucket S3 cho các thao tác upload đang dùng. Giữ các origin cũ trong quá trình chuyển.
5. Trước khi khởi động backend lần đầu trên máy mới, kiểm tra không có buổi đang học và chuẩn bị database riêng. Dùng file env staging có LiveKit EC2 và JWT riêng. Nếu file được tạo từ Render, thay thông tin kết nối trước khi chạy. Không cho hai backend khác LiveKit cùng chạy job trên chung database.

   Với MongoDB trên EC2, chép `compose.mongo.yaml` thành `/opt/datn-app/compose.override.yaml`. Chỉ chạy các bước khởi tạo sau trên **máy mới có volume trống**, bằng root trong thư mục đó. UID và GID của mongodb trong image hiện tại là 999. Tạo keyfile một lần. Chờ mongod nghe cổng trước khi gọi `rs.initiate`. Healthcheck chỉ đạt sau khi node trở thành PRIMARY.

   ```bash
   (set -eC; umask 077; openssl rand -base64 512 > .mongo-keyfile; chown 999:999 .mongo-keyfile; chmod 400 .mongo-keyfile)
   docker compose up -d mongo redis
   # Chờ lệnh ping trả về ok trước khi khởi tạo rs0.
   docker compose exec -T mongo mongosh --quiet --eval 'db.adminCommand({ping:1})'
   docker compose exec -T mongo mongosh --quiet --eval 'rs.initiate({_id:"rs0", members:[{_id:0,host:"mongo:27017"}]})'
   docker compose up -d --wait --wait-timeout 90 mongo
   ```

   Tạo quản trị viên `stagingAdmin` trong `admin` từ localhost trong container, lưu mật khẩu ở `.mongo-admin` chỉ root đọc được. Đăng nhập quản trị rồi tạo `stagingApp` chỉ có quyền `readWrite` trên `datn_staging`. Dùng mật khẩu ngẫu nhiên riêng, đặt `MONGO_URI` trong `.env.backend` theo mẫu `mongodb://stagingApp:<password>@mongo:27017/datn_staging?authSource=datn_staging&retryWrites=false&replicaSet=rs0`. Không đưa secrets vào Git. Khôi phục dữ liệu nếu có trước bước 6.
6. Máy app phải có `compose.yaml`, `compose.override.yaml`, MongoDB và Redis đang chạy. Chạy lệnh dưới đây từ máy đã kiểm thử hai image mang tag `staging` ở trên. Bỏ `--tested` để build và kiểm thử lại. Script truyền image qua SSH, cài Compose và Nginx ở `/opt/datn-app`, rồi gọi HTTPS `/api/ready` và `/login`. Khi cập nhật có thể gián đoạn kết nối. Lần cài đầu chưa có phiên bản dự phòng.

```bash
bash "$dir/deploy.sh" "$IP" "$INSTANCE_ID" "$KEY" 2 --tested
curl -fsS "https://$APP_HOST/api/ready"
```

7. Sau khi app sẵn sàng, sửa duy nhất BACKEND_ORIGIN trên **máy media** thành `https://<APP_HOST>/api`. Compose media tự nối `/webhooks/livekit`. Tạo lại container LiveKit từ `/opt/datn-livekit` khi phòng trống. Kiểm tra webhook ký hợp lệ trả 200, tạo và kết thúc buổi học trên web mới. Kiểm tra đăng nhập Google, tải file, mở tab họp trên mobile, F5, camera, microphone, chat và bảng vẽ. Chạy `sudo certbot renew --dry-run` trên máy app.

## Vận hành

Xem [T10 kiểm thử chia tải và kết nối lại](../../../docs/testing/T10-aws.md) để tái hiện bài thử tăng từ hai lên ba backend rồi rút replica tạm.

Trên máy app dùng `sudo -i` rồi `cd /opt/datn-app`. Tránh in `docker compose config` vì có chứa secret. Dùng `docker compose config --quiet`, `docker compose ps`, `docker stats --no-stream` và `docker compose logs --tail 50 nginx`. Log 101 xuất hiện khi socket đóng. Dùng địa chỉ upstream để kiểm tra chia tải.

```bash
docker compose up -d --wait --scale backend=2
docker compose exec -T nginx nginx -t
```

Render dùng LiveKit Cloud và dữ liệu riêng, các thay đổi trên AWS sau ngày sao chép sẽ không xuất hiện ở Render.

## CI/CD và khôi phục

Xem [T15 — cấu hình GitHub, điều kiện chạy và kiểm chứng](../../../docs/testing/T15-cicd.md). Khi push lên `staging-ec2`, workflow tự kiểm thử. Chọn thủ công `deploy` khi phòng trống hoặc `rollback` để quay về phiên bản trước.

Nếu cần khôi phục từ máy quản trị đã ghim SSH host key, chạy từ gốc repo trên Linux. Script đọc `releases/previous` trên EC2, không cần build hoặc tải image mới.

```bash
bash infrastructure/app/staging-ec2/deploy.sh "$IP" "$INSTANCE_ID" "$KEY" 2 --rollback
```

Giữ image của phiên bản hiện tại và phiên bản được trỏ tới bởi `/opt/datn-app/releases/previous`. Script giữ lại cấu hình Compose và template Nginx, tag và số replica của phiên bản trước. Không khôi phục dữ liệu hay file môi trường. Nếu có thay đổi schema không tương thích, cần kế hoạch phục hồi dữ liệu riêng.
