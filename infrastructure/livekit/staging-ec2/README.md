# LiveKit staging trên EC2

AWS đã cấp region Asia Pacific (Sydney), `ap-southeast-2`, cho project staging. Một EC2 Ubuntu 24.04 chạy LiveKit và TURN tích hợp. NestJS trên Render tạo phòng, cấp token và nhận webhook tại `https://datn2627.onrender.com/webhooks/livekit`. Trình duyệt nhận URL media từ NestJS. Cấu hình này dùng một node và không cần Redis của ứng dụng.

## EC2 và DNS

1. Với tài khoản đăng ký theo giao diện Projects, mở AWS Settings → project → Overview → Additional Info → Region để xem vùng đã được cấp. Ngay trong project, chọn **Create and manage cloud infrastructure** ở góc trên bên phải để vào Console, rồi tìm EC2. Xem số dư credit và thời hạn Free Plan trước khi tạo máy. Dùng Ubuntu Server 24.04 LTS x86_64 và loại instance hiển thị đủ điều kiện trong project. Có thể bắt đầu với `t3.micro` để test kết nối nếu đủ điều kiện. EC2, EBS, IPv4 và lưu lượng ra đều cần tính vào ngân sách. [Region của project](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.html)
2. Tạo máy trong public subnet có Internet Gateway, bật public IPv4. Trong Security Group mở TCP 22 từ IP quản trị. Mở TCP 80, 443, 7881 và UDP 7882, 3478 cho người dùng. Giữ TCP 7880, 8443 và 5349 nội bộ. Nginx định tuyến theo hostname TLS trên cổng 443 tới HTTPS/WSS (8443) hoặc TURN/TLS (5349), vì [LiveKit v1.13.7 quảng bá TURN/TLS trên 443](https://github.com/livekit/livekit/blob/v1.13.7/pkg/service/roommanager.go#L999). Cho phép outbound tới Internet để cấp chứng chỉ, tìm IP ngoài và gửi webhook.
3. Tạo hai bản ghi DNS A cho RTC và TURN cùng trỏ tới IPv4 của EC2. Nếu dùng dịch vụ DNS có proxy HTTP, chọn DNS-only. Kiểm tra cả hai hostname bằng `Resolve-DnsName` trên Windows trước khi xin chứng chỉ. Nếu dùng public IP tự cấp, kiểm tra và cập nhật DNS sau khi stop/start instance.
4. Từ thư mục gốc của repo, dùng PowerShell để chép phần triển khai lên EC2. Thay đường dẫn khóa và IP bằng thông tin của instance.

```powershell
scp -i "C:/path/staging.pem" -r infrastructure/livekit/staging-ec2 ubuntu@PUBLIC_IP:~/
ssh -i "C:/path/staging.pem" ubuntu@PUBLIC_IP
```

## Cài trên máy Ubuntu mới

Các lệnh dưới đây dùng trong cùng phiên Bash. Điền hai hostname đã trỏ về EC2. Nginx mặc định trên Ubuntu phục vụ HTTP từ `/var/www/html` cho bước xác minh của Certbot. Chủ tài khoản staging đã chọn đăng ký Let's Encrypt không kèm email.

```bash
export RTC_HOST='datn2627-rtc.duckdns.org'
export TURN_HOST='datn2627-turn.duckdns.org'

sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2 nginx libnginx-mod-stream certbot gettext-base openssl
sudo systemctl enable --now docker nginx
sudo install -d -m 0755 /opt/datn-livekit
sudo install -m 0644 ~/staging-ec2/compose.yaml ~/staging-ec2/*.conf.template /opt/datn-livekit/
sudo certbot certonly --webroot -w /var/www/html --cert-name datn-media \
  -d "$RTC_HOST" -d "$TURN_HOST" --register-unsafely-without-email --agree-tos --non-interactive
envsubst '${RTC_HOST} ${TURN_HOST}' < ~/staging-ec2/nginx.conf.template | sudo tee /etc/nginx/conf.d/datn-livekit.conf >/dev/null
envsubst '${RTC_HOST} ${TURN_HOST}' < ~/staging-ec2/stream.conf.template | sudo tee /etc/nginx/datn-stream.conf >/dev/null
# Nạp stream ở cấp cao nhất của Nginx, bên ngoài khối http.
if ! sudo grep -Fxq 'include /etc/nginx/datn-stream.conf;' /etc/nginx/nginx.conf; then
  printf '\ninclude /etc/nginx/datn-stream.conf;\n' | sudo tee -a /etc/nginx/nginx.conf >/dev/null
fi
sudo nginx -t && sudo systemctl reload nginx
```

Sinh key staging trên EC2 một lần. Lệnh giữ nguyên bộ key đã tạo khi chạy lại. Nếu đổi hostname, cập nhật cả chứng chỉ, Nginx và `TURN_HOST` trong file này.

```bash
sudo env TURN_HOST="$TURN_HOST" bash -eu <<'SETUP'
cd /opt/datn-livekit
if [ ! -e .env ]; then
  umask 077
  key=$(openssl rand -hex 12)
  secret=$(openssl rand -hex 32)
  printf '%s\n' "LIVEKIT_API_KEY=$key" "LIVEKIT_API_SECRET=$secret" \
    "TURN_HOST=$TURN_HOST" 'BACKEND_ORIGIN=https://datn2627.onrender.com' > .env
fi
SETUP
cd /opt/datn-livekit
sudo docker compose config --quiet && sudo docker compose up -d
sudo docker compose ps
```

Certbot lưu chứng chỉ gia hạn vào cùng lineage. Cài deploy hook để Nginx và TURN đọc chứng chỉ mới. LiveKit khởi động lại có thể ngắt cuộc gọi đang diễn ra.

```bash
sudo tee /etc/letsencrypt/renewal-hooks/deploy/datn-livekit >/dev/null <<'HOOK'
#!/bin/sh
set -eu
[ "$RENEWED_LINEAGE" = /etc/letsencrypt/live/datn-media ] || exit 0
systemctl reload nginx
cd /opt/datn-livekit
docker compose restart livekit
HOOK
sudo chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/datn-livekit
sudo systemctl enable --now certbot.timer
sudo certbot renew --dry-run
```

## Kết nối backend và kiểm tra

Service Render `datn2627` dùng nhánh `test/deploy_free_all`. Nhánh `staging-ec2` lưu cấu hình máy media. Vercel tiếp tục dùng URL API Render.

Kết thúc các buổi học đang diễn ra trước khi chuyển vì backend kiểm tra phòng trên máy chủ LiveKit đang được cấu hình. Trong Render → datn2627 → Environment, sao lưu bốn giá trị hiện tại vào trình quản lý mật khẩu, rồi cập nhật cùng một lần.

| Biến | Giá trị mới |
|---|---|
| `LIVEKIT_URL` | `https://datn2627-rtc.duckdns.org` |
| `LIVEKIT_PUBLIC_URL` | `wss://datn2627-rtc.duckdns.org` |
| `LIVEKIT_API_KEY` | Giá trị cùng tên trong `/opt/datn-livekit/.env` trên EC2 |
| `LIVEKIT_API_SECRET` | Giá trị cùng tên trong `/opt/datn-livekit/.env` trên EC2 |

Chọn **Save and deploy** để dùng bản build hiện tại. Khi Render báo **Live**, kiểm tra webhook có chữ ký rồi thử tạo buổi học mới.

1. Từ ngoài EC2, chạy `curl -fsS https://<RTC_HOST>/` và kiểm tra chứng chỉ TURN với `openssl s_client -connect <TURN_HOST>:443 -servername <TURN_HOST> -verify_hostname <TURN_HOST> -verify_return_error`.
2. Đăng nhập hai tài khoản qua Wi-Fi và 4G. Tạo một meeting qua ứng dụng, tham gia bằng cả hai máy, kiểm tra mic, camera và chia sẻ màn hình. Kiểm tra Render nhận POST có chữ ký tại `/webhooks/livekit` với HTTP 200 khi người dùng vào và rời.
3. Thử trên Wi-Fi trường. Để kiểm tra TURN riêng, dùng client thử nghiệm có ICE transport policy `relay` với token cho phòng do backend tạo. Trong `chrome://webrtc-internals`, xem candidate pair đang truyền dữ liệu và xác nhận local candidate có type `relay`. Để kiểm tra riêng TURN/TLS, xác nhận URL của candidate dùng `turns:` qua TCP 443.
4. Khi dừng thử nghiệm, kiểm tra chi phí và các volume/IP còn cấp phát trong AWS. Nếu cần quay về media provider cũ, khôi phục bộ bốn biến LiveKit cũ trên Render rồi redeploy sau khi kết thúc các cuộc gọi thử.

[LiveKit deployment](https://docs.livekit.io/transport/self-hosting/deployment/) · [LiveKit ports](https://docs.livekit.io/transport/self-hosting/ports-firewall/) · [EC2 Free Tier](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html)
