# RusSra trên EC2 ứng dụng

Đây là máy Ubuntu 24.04 x86_64 mới, tách khỏi máy LiveKit. Một Nginx phục vụ HTTPS, Next.js và hai NestJS replica trên cùng máy. Hai replica chia sẻ MongoDB Atlas, Redis và S3. Redis chỉ nghe trên mạng Docker, có volume AOF. Máy app vẫn là điểm lỗi chung. Cấu hình này chưa có EC2 Auto Scaling.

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

## Triển khai lần đầu

1. Tạo instance app ở Sydney, t3.small nếu đủ điều kiện, 16 GiB gp3. Mở TCP 80, 443 công khai và 22 chỉ từ IP quản trị. Không mở cổng dịch vụ nội bộ. Cập nhật hostname DuckDNS mới về IPv4 này. Sau khi stop/start, kiểm tra lại IP, DNS, SSH và danh sách IP Atlas.
2. Đối chiếu fingerprint SSH ed25519 với console output của EC2 trước khi lưu host key. Các lệnh sau chạy từ thư mục gốc. Đặt các biến IP, INSTANCE_ID, APP_HOST, KEY, RENDER_ENV trên máy quản trị. APP_HOST là hostname thuần. RENDER_ENV là đường dẫn tới bản xuất Render ở ngoài repo. Dùng mỗi dòng một KEY=value, không có comment cuối dòng.
3. Sau khi chủ tài khoản đồng ý [điều khoản Let's Encrypt](https://letsencrypt.org/repository/), chạy lệnh sau. Script kiểm tra instance ID và DNS trước khi cấp chứng chỉ. Kiểm tra phiên bản Docker Compose sau khi cài.

```bash
dir=infrastructure/app/staging-ec2
scp -i "$KEY" -o StrictHostKeyChecking=yes "$dir/bootstrap.sh" "ubuntu@$IP:"
ssh -i "$KEY" -o StrictHostKeyChecking=yes "ubuntu@$IP" \
  "sudo bash bootstrap.sh '$APP_HOST' '$INSTANCE_ID' && sudo docker compose version"
ssh -t -i "$KEY" "ubuntu@$IP" \
  "sudo certbot certonly --webroot -w /var/www/html --cert-name datn-app -d '$APP_HOST' --register-unsafely-without-email"
python "$dir/upload-env.py" "$RENDER_ENV" "$IP" "$INSTANCE_ID" "$KEY"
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

Trên máy app dùng `sudo -i` rồi `cd /opt/datn-app`. Tránh in `docker compose config` vì có chứa secret. Dùng `docker compose config --quiet`, `docker compose ps`, `docker stats --no-stream` và `docker compose logs --tail 50 nginx`. Log 101 xuất hiện khi socket đóng. Dùng địa chỉ upstream để kiểm tra chia tải.

```bash
docker compose up -d --wait --scale backend=2
docker compose exec -T nginx nginx -t
```

## CI/CD và khôi phục

Xem [T15 — cấu hình GitHub, điều kiện chạy và kiểm chứng](../../../docs/testing/T15-cicd.md). Khi push lên `staging-ec2`, workflow tự kiểm thử. Chọn thủ công `deploy` khi phòng trống hoặc `rollback` để quay về phiên bản trước.

Nếu cần khôi phục từ máy quản trị đã ghim SSH host key, chạy từ gốc repo trên Linux. Script đọc `releases/previous` trên EC2, không cần build hoặc tải image mới.

```bash
bash infrastructure/app/staging-ec2/deploy.sh "$IP" "$INSTANCE_ID" "$KEY" 2 --rollback
```

Giữ image của phiên bản hiện tại và phiên bản được trỏ tới bởi `/opt/datn-app/releases/previous`. Script giữ lại cấu hình Compose và template Nginx, tag và số replica của phiên bản trước. Không khôi phục dữ liệu hay file môi trường. Nếu có thay đổi schema không tương thích, cần kế hoạch phục hồi dữ liệu riêng.
