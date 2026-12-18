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
5. Xác nhận không có buổi học đang diễn ra. Tạm ngừng tạo buổi mới trên Render. Cả hai môi trường có thể truy cập cùng MongoDB, nhưng Redis nội bộ Render không dùng được từ EC2. Tránh cho hai backend khác Redis cùng xử lý cron hoặc webhook trên dữ liệu thật. Giữ cấu hình Render để có thể quay lại.
6. Chạy lệnh dưới đây từ máy đã kiểm thử hai image ở trên. Bỏ `--tested` để build lại. Script truyền image qua SSH, cài Compose và Nginx ở `/opt/datn-app`, rồi gọi HTTPS `/api/ready` và `/login`. Khi cập nhật có thể gián đoạn kết nối. Ghi lại APP_TAG cũ trước khi cập nhật.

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

Muốn quay lại Render, đợi phòng trống, dừng backend EC2, khôi phục BACKEND_ORIGIN thành `https://datn2627.onrender.com`, tạo lại container media và mở lại Render/Vercel. Giữ nguyên volume Redis. Nếu chỉ quay về bản app cũ, khôi phục APP_TAG và bộ file Compose/template tương ứng rồi chạy lại Compose và tạo lại Nginx.

Workflow `Staging EC2` chạy thủ công trên nhánh staging-ec2 khi workflow đã có trên nhánh mặc định. Chế độ mặc định chỉ build và kiểm thử. Deploy yêu cầu runner Linux x86_64 riêng có nhãn `datn-staging-linux`, được phép SSH từ IP quản trị, các biến STAGING_APP_IP, STAGING_APP_INSTANCE_ID, STAGING_APP_KNOWN_HOSTS và secret STAGING_APP_SSH_KEY. Chỉ dùng runner tin cậy có giới hạn quyền chạy workflow, khóa triển khai riêng và nhánh được bảo vệ. Không cần đưa file env Render hoặc khóa SSH cá nhân lên GitHub.
