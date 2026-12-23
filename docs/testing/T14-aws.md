# T14 — Hướng dẫn thử AWS Auto Scaling cho backend NestJS

**Trạng thái ngày 20/12/2026** — [Đã xác nhận tự tăng và giảm 1 → 2 → 1, sau đó dọn tài nguyên T14.11](T14/README.md). Nhóm tạo qua Console với Launch Template `lt-00327ba7494edd286` đã được gỡ. Các ID bên dưới thuộc lần thử đã kết thúc. Đây là thí nghiệm E5 trong [ADR-013](../decisions.md#adr-013--aws-chỉ-dùng-cho-thí-nghiệm-e5), điều chỉnh theo staging thực tế [T10](T10-aws.md). Chỉ mở rộng backend NestJS. Giữ nguyên LiveKit, DNS, web công khai và dữ liệu thật.

## 1. Kiểm tra trước khi tạo tài nguyên

**Đã đối chiếu quota qua ảnh Service Quotas của chủ dự án ngày 20/12/2026.** Hạn mức áp dụng là 16 vCPU, đang dùng 4, còn 12. Giá trị 5 là mặc định AWS. Với hai EC2 t3.micro bổ sung, mức sử dụng dự kiến cao nhất là 8/16 vCPU nếu các máy khác giữ nguyên. Chưa cần xin tăng quota.

1. Chọn project hiện tại, Sydney `ap-southeast-2`. Xem số credit còn lại, ngày hết hạn và cảnh báo chi tiêu. [AWS (new) Free Tier](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html) có EC2 Auto Scaling và Elastic Load Balancing. Quyền của project, ngân sách và hạn mức thực tế vẫn cần kiểm tra. Không cần tự động chuyển sang Paid.
2. Mở [hạn mức EC2 tại Sydney](https://ap-southeast-2.console.aws.amazon.com/servicequotas/home/services/ec2/quotas/L-1216C47A?region=ap-southeast-2) hoặc vào Service Quotas → AWS services → Amazon EC2, tìm **Running On-Demand Standard**, mã `L-1216C47A`. Đọc **Applied account-level quota** và số vCPU đang dùng. Số Total Quotas trên Dashboard chỉ đếm các hạn mức. Nếu không có số sử dụng, vào EC2 → Instances, lọc Running, kiểm tra loại máy và mô hình mua. [Hạn mức tính theo vùng và vCPU](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-on-demand-instances.html).
3. Nếu chỉ có máy app t3.small và máy LiveKit t3.micro On-Demand, tổng là 4 vCPU. Mỗi t3.micro mới cần thêm 2 vCPU theo [bảng EC2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/cpu-options-supported-instances-values.html). Thử **1 → 2 → 1** trong nhóm mới cần còn trống ít nhất 4 vCPU, tức tổng quota tối thiểu 8 trong ví dụ này. Nếu thiếu, kiểm tra quyền yêu cầu nâng hạn mức qua Service Quotas. Chưa tạo ALB khi chưa đủ hạn mức. Không tắt hai máy hiện tại để nhường chỗ.
4. EC2 → Load Balancers, Target Groups, Launch Templates và Auto Scaling Groups. Kiểm tra có mở được các trang này. VPC → Subnets, chọn VPC của máy app. Xác nhận có ít nhất hai subnet ở hai AZ khác nhau, chẳng hạn 2a và 2c, mỗi subnet /27 hoặc rộng hơn, còn ít nhất 8 IPv4 theo [yêu cầu ALB](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html). Chưa bấm Create.
5. Chủ dự án chọn bỏ qua dự toán chi tiết cho phiên thử. [ALB](https://aws.amazon.com/elasticloadbalancing/pricing/), EC2, EBS, IPv4 công khai và lưu lượng có thể tiêu hao credit. ASG giới hạn 1–2 máy. Cần dọn stack sau khi lưu kết quả.

### 1.1. Chuẩn bị mạng cho bài thử

**T14.2 đã kiểm tra.** Theo bảng VPC do chủ dự án cung cấp ngày 20/12/2026, ba subnet đều Available trong VPC `vpc-03a7e64b0377c2e6b`. Chọn 2a và 2c cho ALB và ASG thử nghiệm. Máy app ở 2b làm client trong VPC.

| AZ | Subnet ID | CIDR | IPv4 còn trống |
|---|---|---|---:|
| ap-southeast-2a | `subnet-0e9edb8b2f2ffdc6a` | 172.31.0.0/20 | 4091 |
| ap-southeast-2c | `subnet-08b29a8787174544f` | 172.31.16.0/20 | 4091 |
| ap-southeast-2b | `subnet-0c7557cfecb0e32d1` | 172.31.32.0/20 | 4089 |

Cả ba là subnet public có tự cấp IPv4 công khai. Giữ nguyên thiết lập subnet. Ở bước tạo ALB chọn **Internal**. Khi chuẩn bị Launch Template, kiểm tra riêng nhu cầu IPv4 công khai và kết nối ra ngoài của máy mới.

**T14.3 đã có hai nhóm.** Ảnh danh sách Security Groups xác nhận tên và ID. Chưa đối chiếu được rule đã lưu. Bảng dưới là cấu hình cần kiểm tra. Không tạo lại nhóm hoặc gắn hai nhóm này vào máy app hay máy LiveKit.

| Nhóm mới | Inbound | Nguồn |
|---|---|---|
| `datn-t14-alb-sg` (`sg-05499af3903b659f1`) | HTTP TCP 80 | IPv4 riêng của máy app chạy client thử, dạng /32. Dùng `172.31.35.211/32` nếu vẫn khớp với Private IPv4 của datn-app-staging. |
| `datn-t14-backend-sg` (`sg-012a873b11e831450`) | Custom TCP 3001 | `sg-05499af3903b659f1` |

Sau khi tạo cả hai nhóm, chọn `datn-t14-alb-sg` → Outbound rules → Edit outbound rules. [AWS không cho đổi trực tiếp loại đích của rule IPv4 CIDR sang security group](https://docs.aws.amazon.com/vpc/latest/userguide/working-with-security-group-rules.html).

1. Bấm **Delete** ở dòng outbound mặc định `All traffic → 0.0.0.0/0` của nhóm ALB. Nếu đang sửa dòng đó và gặp lỗi đỏ, xóa chính dòng đang sửa. Chưa bấm lưu.
2. Bấm **Add rule** để tạo dòng mới. Chọn **Custom TCP**, port **3001**, Destination type **Custom**. Trong Destination, chọn `datn-t14-backend-sg` từ danh sách.
3. Bấm **Save rules** một lần. Kiểm tra outbound của nhóm ALB chỉ còn TCP 3001 đến nhóm backend cho cả request và health check.

Giữ nguyên outbound của nhóm backend ở bước này. Không mở inbound Internet hay SSH trong hai nhóm.

### 1.2. T14.4 kiểm tra máy app trước khi chọn nơi chạy dữ liệu thử

Sau khi chủ dự án cập nhật My IP, SSH đã xác minh đúng instance của máy app, IPv4 riêng `172.31.35.211`. Ba mẫu 13:55:25–13:55:33 UTC ngày 20/12/2026 khi tải nhẹ cho thấy MemAvailable 975, 968 và 964 MiB trên tổng 1.905 MiB, không có swap. Đĩa gốc còn 9,6 GiB. Hai backend, frontend, MongoDB và Redis có health check khỏe. MongoDB dùng khoảng 208–209 MiB, Redis dưới 6 MiB. Đây chỉ là số đo ngắn khi chưa sinh tải.

Docker Compose 2.40.3, có sẵn image MongoDB 8.0 và Redis 7 Alpine. Chưa thấy dịch vụ nghe TCP 27018 hoặc 6380, chưa có thư mục `/opt/datn-t14`. MongoDB và Redis staging không publish cổng ra host. Chỉ kiểm tra hệ thống, chưa thay đổi dịch vụ.

**Đã chạy bộ thử ngắn.** [Project Compose datn-t14](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-data/compose.yaml) trong `/opt/datn-t14` có mạng, volume và thông tin xác thực riêng. Không dùng dữ liệu của `datn-app`. MongoDB rs0 giới hạn 512 MiB và 0,65 CPU, Redis 64 MiB và 0,25 CPU. Máy app dùng chung tài nguyên với web. Đo lại khi có tải và dừng bộ thử nếu web mất readiness hoặc thiếu bộ nhớ.

**Nhóm dữ liệu.** Chủ dự án đã tạo `datn-t14-data-sg` (`sg-047450e8d6ef9356b`) và xác nhận hai inbound TCP riêng 27018 và 6380 chỉ nhận từ `datn-t14-backend-sg` (`sg-012a873b11e831450`). Các nhóm cũ của máy app không mở hai cổng này cho nguồn khác. [AWS cộng quyền của các nhóm](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html). Trên EC2 → Instances → datn-app-staging → Actions → Security → Change security groups, giữ nhóm cũ và thêm nhóm dữ liệu. Không gắn nhóm này vào backend hay SFU.

**Đã xác minh gắn nhóm lúc 14:18 UTC.** IMDSv2 trên máy app trả về cả `sg-09d4b4d435f8c91e9` và `sg-047450e8d6ef9356b`. Kiểm tra dữ liệu thử lần nữa đạt, web trả HTTP 200. Danh sách nhóm gắn trên máy chưa chứng minh được kết nối từ EC2 khác.

**Kết quả lúc 14:09 UTC.** [Script khởi tạo](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-data/init.sh) ban đầu gặp lỗi tương thích `assert.commandWorked` trong mongosh và đã tự dừng riêng hai container. Đã sửa, chạy lại bằng `--resume` giữ nguyên volume và mật khẩu. [Phép thử với driver Node.js](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-data/check.cjs) đạt hai lần từ máy app qua IP riêng.

| Kiểm tra | Kết quả |
|---|---|
| MongoDB 172.31.35.211:27018 | rs0 PRIMARY, insert/read/delete trong transaction thành công, đọc ẩn danh bị chặn |
| Redis 172.31.35.211:6380 | Hai kết nối đọc chung key và gửi nhận pub/sub, PING ẩn danh bị chặn |
| Tài nguyên | MongoDB 121,4 MiB, Redis 3,64 MiB. RAM khả dụng 824–836 MiB, đĩa còn 9,4 GiB, chưa thấy OOM |
| Web staging | Ba lần liên tiếp gọi HTTPS `/api/ready` qua Nginx trên máy app trả 200 |

Chưa kiểm tra đường mạng từ máy ASG. Ở T14.5 cần chạy lại phép thử từ backend đầu tiên qua security group của nó. URI MongoDB cho replica set một node dùng `directConnection=true`. Chỉ dùng dữ liệu giả trong VPC vì hai giao thức này chưa cấu hình TLS. Tệp `private/backend.env` trên máy app thuộc root, quyền 600. Không in ra màn hình, không đưa vào Git, AMI hoặc user data.

Kiểm tra lại bằng `sudo /opt/datn-t14/check.sh` trên máy app. Nếu cần dừng, chạy `sudo docker compose -p datn-t14 -f /opt/datn-t14/compose.yaml stop`. Hai container không tự khởi động lại sau reboot. Khi cả hai đã dừng, chạy `sudo /opt/datn-t14/init.sh --resume` để kiểm tra tài nguyên, dùng lại bộ khóa và khởi động lại. Redis thử không lưu bền.

Trên đúng máy app, các lệnh sau chỉ đọc thông tin hệ thống. Kiểm tra thêm tải khi sử dụng web trước khi quyết định có chạy thêm MongoDB và Redis thử nghiệm trên máy này.

```bash
free -m
df -h /
uptime
sudo docker stats --no-stream --format "{{.Name}} {{.MemUsage}} {{.CPUPerc}}"
```

## 2. Sơ đồ thử riêng trong VPC

```text
Web hiện tại → Nginx trên EC2 app → 2 backend Docker hiện tại
Media       → LiveKit EC2 riêng

Máy khách thử trong VPC → ALB internal HTTP:80 → Target Group HTTP:3001
                                                  ├── EC2 NestJS A
                                                  └── EC2 NestJS B khi tăng tải
                         A và B → cùng MongoDB rs0 và Redis thử nghiệm
```

ALB chia yêu cầu HTTP và tiếp nhận [WebSocket](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html). ASG khởi tạo và thu hồi EC2, [tự đăng ký và gỡ máy khỏi target group](https://docs.aws.amazon.com/autoscaling/ec2/userguide/autoscaling-load-balancer.html). Cấu hình này thử độc lập từ trong VPC, không yêu cầu mua domain hay sửa chứng chỉ DuckDNS. Không đưa cổng media, TURN hay SFU vào ALB. Nếu sau này cần chuyển web qua ALB, lập bước chuyển và hoàn tác riêng cho Nginx, cookie, OAuth, webhook và Socket.IO.

## 3. Chuẩn bị trước khi bật ALB

### T14.5 — Bản backend dùng cho Launch Template

- Đã đối chiếu hai backend đang chạy dùng cùng image amd64 `sha256:fdf27ca652cbb130c16f9c3b2f4ffdbbdac2a9ddf2a3e7b5aecfddd18614d5fc`. HEAD local là `7a98dc0`, chưa có bằng chứng gắn build image với commit. T13 chỉ thay frontend.
- [Script chuẩn bị](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/prepare.sh) đã chạy một lần trên EC2 app. Container tạm chỉ nghe loopback, dùng tài khoản của dữ liệu thử, JWT riêng và cấu hình vô hiệu hóa tích hợp ngoài. Cả `/health` và `/ready` trả 200. Đã dừng container tạm, web hiện tại vẫn trả 200. Không dùng bản này để chứng minh media, AI, upload hoặc đăng nhập Google.
- Bộ cài `/opt/datn-t14/release.tar` khoảng 74 MiB, SHA-256 `0645b2f8d5dbfefe3402fd2c299497d6d7a8929a81937ea996ba9dd2d896b7df`. File có thông tin xác thực T14. Chỉ lưu tại thư mục riêng của root và nơi lưu trữ riêng được chủ dự án duyệt. Không đưa vào Git, chat, AMI hoặc user data.
- Đã tải lên `s3://russra-t14-syd-7a98dc0/t14/0645b2f8d5dbfefe3402fd2c299497d6d7a8929a81937ea996ba9dd2d896b7df.tar` từ máy app. PUT có điều kiện không ghi đè và kiểm tra tài khoản sở hữu bucket. S3 trả HTTP 200, mã SHA-256 khớp và SSE-S3. Chưa thử tải xuống qua instance profile. Khi kết thúc T14, rà lại việc xóa bộ cài thử trên S3 và EC2 cùng các thông tin xác thực thử.
- [User data](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/user-data.sh) dùng tên bucket trên và mã SHA-256 của bản đã đóng gói. Chọn Amazon Linux 2023 x86_64, EBS mã hóa và xóa khi thu hồi máy, IMDSv2 bắt buộc, hop limit 1. Cần đường ra STS, S3 và kho gói Docker. Script lấy ID tài khoản của máy bằng [GetCallerIdentity](https://docs.aws.amazon.com/STS/latest/APIReference/API_GetCallerIdentity.html), kiểm tra chủ bucket khi tải và kiểm tra checksum trước giải nén. Script thử Mongo/Redis từ EC2 mới rồi mới chạy NestJS. Chưa chạy thử trên máy mới.

#### Cấp quyền tải bộ cài cho máy trong ASG

1. Vào IAM → Policies → Create policy → JSON. Dán [read-release.json](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/read-release.json), chọn Next, đặt tên `DatnT14ReadRelease` và chọn Create policy. Đây là policy quyền truy cập của role, không dán vào phần Bucket policy hoặc Trust policy.
2. Vào IAM → Roles → Create role. Chọn AWS service, service và use case đều là EC2. Chỉ chọn policy `DatnT14ReadRelease`, đặt tên `datn-t14-backend-role` và tạo role. Khi tạo qua IAM Console, [instance profile được tạo cùng tên](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_use_switch-role-ec2_instance-profiles.html).
3. Dành profile này cho Launch Template T14. Không gắn vào máy app hay SFU. Policy giới hạn ở `s3:GetObject` qua HTTPS trên đúng một object. Nếu đổi bản đóng gói, cập nhật đồng thời SHA-256 trong policy và user data.
4. Việc tải bộ cài lên cần quyền ghi riêng của người triển khai. Chưa mở rộng quyền cho các EC2 trong ASG. Chỉ thử khởi chạy khi đã xác minh object, chi phí và đường mạng.

#### Tải bộ cài đã kiểm tra lên S3

Chủ dự án xác nhận đã tạo role đọc. Từ EC2 app, HEAD ẩn danh tới bucket trả HTTP 403 và vùng Sydney. Kết quả này chưa xác nhận cấu hình bảo vệ hoặc quyền của role. File `/opt/datn-t14/release.tar` có quyền 600, dung lượng 77.414.400 byte, mã SHA-256 vẫn trùng với mã đã chốt.

1. Mở [CloudShell](https://docs.aws.amazon.com/cloudshell/latest/userguide/getting-started.html) trong project Sydney, chọn Actions → Upload file và tải [t14-authorize.py](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-authorize.py) từ repo lên. Chạy `python3 ~/t14-authorize.py`. Script kiểm tra tài khoản sở hữu bucket, region, bốn cờ chặn truy cập công khai, ACL và SSE-S3 trước khi ký.
2. Actions → Download file, nhập đường dẫn mà script in. Tệp `t14-put.url.txt` chứa [URL ký sẵn](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html), hiệu lực tối đa 15 phút. Giữ ngoài repo và không dán nội dung vào chat. Chữ ký ràng buộc mã SHA-256 và [điều kiện không ghi đè](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html). URL vẫn có thể dùng lại trước khi hết hạn nếu object bị xóa.
3. Từ PowerShell trên máy quản trị đã xác minh SSH, truyền nội dung file qua stdin cho [upload-release.py](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/upload-release.py) trên máy app. Dùng đường dẫn file và khóa thực tế của máy quản trị. Tham số sau tên script là ID tài khoản AWS sở hữu bucket. Không đưa URL vào tham số, clipboard, log hoặc user data.

   ```powershell
   Get-Content -Raw -LiteralPath $ticket | ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes -i $key ubuntu@13.239.86.119 "sudo -n python3 -B /opt/datn-t14/upload-release.py $accountId"
   ```

4. Chỉ ghi nhận thành công khi S3 trả 200, checksum và SSE-S3 khớp. Nếu 412, giữ nguyên file hiện có và kiểm tra phiên bản trên S3. Nếu URL hết hạn, chạy lại bước 1. Không cấp quyền ghi cho role của ASG.

#### Tạo Launch Template sau khi kiểm tra S3

Tại Sydney, vào EC2 → Launch Templates → Create launch template. [Hướng dẫn của AWS cho Auto Scaling](https://docs.aws.amazon.com/autoscaling/ec2/userguide/create-launch-template.html) phân biệt cấu hình dùng chung của máy với subnet do ASG chọn.

| Trường | Giá trị cho T14 |
|---|---|
| Launch template name | `datn-t14-backend-lt` |
| Version description | `T14 NestJS amd64 0645b2f8` |
| Auto Scaling guidance | Bật |
| AMI | Amazon Linux 2023 **Standard** do Amazon cung cấp, x86_64 |
| Instance type | `t3.micro` |
| Key pair | Có thể chọn key pair hiện có để dự phòng. Không mở SSH trong nhóm backend. |
| Subnet, Availability Zone | Giữ Don't include in launch template. Chọn 2a và 2c ở ASG sau. |
| Firewall | Select existing security group → chỉ `datn-t14-backend-sg` (`sg-012a873b11e831450`). Không thêm network interface thủ công. |
| Storage | Root gp3 8 GiB hoặc kích thước tối thiểu của AMI nếu lớn hơn. Bật mã hóa và Delete on termination. |
| Advanced details → IAM instance profile | `datn-t14-backend-role` |
| Instance metadata | Endpoint Enabled, V2 only (token required), hop limit 1 |
| Advanced details → User data | Chọn hoặc dán nguyên [user-data.sh](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/user-data.sh), bắt đầu bằng `#!/bin/bash`. Để trống ô đã mã hóa base64. |

Tạo template rồi ghi lại ID và phiên bản. Chưa chọn Launch instance from template. Subnet của bài thử hiện tự cấp IPv4 công khai cho máy mới, phục vụ kết nối ra ngoài và có thể phát sinh phí. Chỉ ALB nội bộ được phép gửi lưu lượng đến TCP 3001. Theo dõi credit khi chạy.

### T14.6 — Cấu hình Target Group cho NestJS nếu tạo thủ công

Nếu chạy script mục 4 thì bỏ qua thao tác tạo thủ công.

Vào EC2 → Load Balancing → Target Groups → Create target group ở Sydney. Chọn Instances, tên `datn-t14-tg`, HTTP cổng 3001, IPv4, VPC `vpc-03a7e64b0377c2e6b`, HTTP1. Tắt Target optimizer vì [ALB không hỗ trợ WebSocket khi bật tùy chọn này](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html).

Chọn health check HTTP, Traffic port, đường dẫn `/ready`, success code 200. Đề xuất cho bài thử là interval 10 giây, timeout 5 giây, healthy và unhealthy threshold đều 2. [HealthController](../../backend/src/modules/health/health.controller.ts) trả 503 khi đang rút tiến trình hoặc khi MongoDB hay Redis chưa sẵn sàng. ALB đi thẳng đến NestJS, không qua Nginx nên không có tiền tố `/api`. Hai lần kiểm tra lỗi có thể kéo dài hơn thời gian rút 10 giây. Cần đo khi scale-in.

Ở Register targets, bỏ trống danh sách rồi chọn Create target group. Không thêm máy app hoặc LiveKit. [ASG sẽ tự đăng ký máy mới và gỡ máy bị thu hồi](https://docs.aws.amazon.com/autoscaling/ec2/userguide/autoscaling-load-balancer.html) sau khi gắn target group. Kiểm tra phiên bản Launch Template trước khi tạo ASG.

### T14.7 — Tạo ALB nội bộ qua Console

Chủ dự án đã xác nhận tạo Target Group ở T14.6. Tiếp tục thủ công, bỏ qua script tạo stack ở mục 4. Tại Sydney chọn EC2 → Load Balancers → Create load balancer → Application Load Balancer. Đặt tên `datn-t14-alb`, Internal, IPv4. Chọn VPC máy app, subnet 2a và 2c ở mục 1.1. Bỏ nhóm default, chỉ giữ `datn-t14-alb-sg`. Listener HTTP 80 chuyển tiếp đến `datn-t14-tg` cổng 3001. Lưu DNS nội bộ sau khi tạo. Target Group trống cho tới khi ASG đăng ký máy.

Sau khi cập nhật nguồn SSH, lúc 15:39:33 UTC ngày 20/12/2026, máy app phân giải được `internal-datn-t14-alb-1905121781.ap-southeast-2.elb.amazonaws.com`. Dùng `curl --resolve` kiểm tra từng địa chỉ, giữ nguyên Host của ALB. Hai địa chỉ này thuộc ALB. Cần theo dõi số EC2 backend qua ASG và Target Group.

| Địa chỉ ALB | Subnet | GET /health | GET /ready |
|---|---|---:|---:|
| 172.31.3.219 | ap-southeast-2a | 200 | 200 |
| 172.31.19.168 | ap-southeast-2c | 200 | 200 |

Cùng lúc, `GET /api/ready` qua HTTPS trên máy app trả 200, cả hai container dữ liệu T14 đang chạy và RAM khả dụng là 791 MiB.

### T14.8 — Tạo Auto Scaling Group qua Console

EC2 → Auto Scaling Groups → Create Auto Scaling group. Chọn tên `datn-t14-asg`, template `lt-00327ba7494edd286` và cố định phiên bản có user data T14. Giữ t3.micro On-Demand, VPC `vpc-03a7e64b0377c2e6b`, hai subnet 2a và 2c ở mục 1.1. Chọn Attach to an existing load balancer → Choose from your load balancer target groups → `datn-t14-tg`.

Đặt Desired 1, Min 1, Max 2. Giữ health check EC2, tạm tắt health check ELB bổ sung của ASG để tránh tự thay máy khi đang kiểm tra lỗi khởi động. ALB vẫn kiểm tra `/ready`. Chọn No scaling policies cho tới khi xác minh máy đầu tiên Healthy trong Target Group. Kiểm tra Activity của ASG nếu không thấy máy được tạo.

### T14.9–T14.10 — Gắn policy vào ASG hiện có và quan sát

Đã hoàn thành với ASG tạo qua Console. [Log CloudShell](T14/scale.txt) ghi lại cả hai alarm và các lần thay đổi số máy. Các bước dưới đây dùng khi cần đo lại trên nhóm hiện có. Không chạy `t14.py` để tạo thêm stack.

Trong CloudShell Sydney, chọn Actions → Upload file và chọn [t14-scale.py](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-scale.py), rồi chạy:

```bash
python3 -u ~/t14-scale.py | tee ~/t14-scale.log
```

Script kiểm tra tên ASG, giới hạn 1–2 máy, template, ALB, target group và target đầu tiên. Hai policy Step Scaling dùng tổng `RequestCount` mỗi phút trên ALB nội bộ. `datn-t14-out` thêm một máy khi đạt ít nhất 90 yêu cầu trong một phút. `datn-t14-in` giảm một máy khi dưới 20 yêu cầu mỗi phút trong hai phút liên tiếp. Warmup 120 giây. Chỉ dùng ngưỡng này cho demo. Không chỉnh Desired thủ công.

Khi có `T14_READY`, giữ CloudShell mở. Trên máy app, chạy [t14-load.py](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-load.py) với đối số là tên DNS nội bộ của T14. Gửi tối đa 4 yêu cầu/giây trong 5 phút rồi 1 yêu cầu mỗi 10 giây trong 6 phút vào `/health`, kiểm tra thêm `/ready`. Script CloudShell theo dõi tối đa khoảng 20 phút. Lưu `t14-scale.log` chứa thời gian UTC, Desired, InService, Healthy, ID máy, Activity và RequestCount. Chỉ xác nhận scale tự động khi có cả chuỗi 1 → 2 → 1 và nguyên nhân từ alarm trong Activity.

### Điều kiện trước khi chạy thử với ALB và ASG

- **Chốt bản code.** Ghi commit và mã nhận diện image. Không dùng thư mục đang được Claude sửa dở để build bản đo. Sau T13, xác nhận lại hợp đồng HTTP, Socket.IO, biến môi trường và cách shutdown.
- **Dữ liệu chung.** [Compose hiện tại](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/compose.yaml) dùng `redis:6379`, [MongoDB](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/staging-ec2/compose.mongo.yaml) nằm trong mạng Docker riêng. Các tên này không tự phân giải được từ EC2 khác. Không sao chép nguyên máy app hoặc chạy Mongo/Redis độc lập trên từng replica. Ưu tiên một bộ MongoDB rs0 và Redis thử nghiệm dùng dữ liệu giả, tách hoàn toàn khỏi dịch vụ đang chạy. Chỉ tận dụng máy app nếu đo lại đủ RAM, CPU và đĩa cho bộ thử. Nếu cần EC2 dữ liệu riêng, tính thêm quota và chi phí trước. Xác minh địa chỉ mà rs0 công bố có thể truy cập từ cả hai backend, thử transaction, Redis pub/sub và xác thực. Không đưa cổng dữ liệu ra Internet.
- **Mạng.** Dùng security group riêng. ALB chỉ nhận TCP 80 từ IP riêng của máy khách thử với /32. Backend chỉ nhận TCP 3001 từ nhóm ALB. Dịch vụ dữ liệu thử chỉ nhận cổng cần dùng từ nhóm backend trên địa chỉ riêng. [Hướng dẫn security group ALB](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-update-security-groups.html). Không mở SSH toàn Internet. Tránh thay đổi nhóm hoặc cổng của DB staging.
- **Khởi chạy máy.** Chuẩn bị Launch Template với image backend cố định, IMDSv2, IAM role giới hạn quyền, EBS tự xóa khi thu hồi máy. Không nhúng secret vào AMI, user data hoặc Git. Kiểm tra đường mạng đến nguồn image, dịch vụ cấp cấu hình và các phụ thuộc. ALB nội bộ không cấp kết nối Internet cho máy đích. Kiểm tra máy thử chạy được HTTP 3001 qua IP riêng, `GET /health` và `GET /ready` trả 200 trước khi phát tải. Không tạo NAT Gateway theo mặc định.

## 4. Phương án CloudFormation cho môi trường chưa tạo ALB và ASG

Trong AWS CloudShell của project Sydney, Actions → Upload file, chọn [t14.py](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14.py). Chạy:

```bash
python3 -u ~/t14.py | tee ~/t14.log
```

- Script kiểm tra Launch Template, mạng, nhóm bảo mật và metadata bộ cài trên S3. Với `--check`, script chỉ kiểm tra. Nếu stack `datn-t14-demo` đã tồn tại, chạy lại chỉ theo dõi. Nếu trạng thái là ROLLBACK_COMPLETE, đọc Events và xử lý nguyên nhân trước khi dọn stack lỗi.
- Stack tạo Target Group trống hoặc dùng lại `datn-t14-tg` phù hợp. ALB `datn-t14-alb` là internal, listener HTTP 80. ASG `datn-t14-asg` dùng phiên bản Launch Template đã kiểm, Min/Desired/Max = 1/1/2. ASG dùng health check EC2 để tránh thay máy hàng loạt do phụ thuộc chung. ALB kiểm tra `/ready` riêng. Máy đầu tiên phải Healthy trước khi thử.
- Dùng [Step Scaling](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-simple-step.html) với [RequestCount của ALB](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-cloudwatch-metrics.html), tổng trên mỗi phút. Tăng 1 máy khi đạt ít nhất 90 trong 1 phút, giảm 1 máy khi dưới 20 trong 2 phút liên tiếp. Warmup 120 giây, bỏ qua điểm đo thiếu. Đây là ngưỡng minh họa chọn cho demo ngắn. Không suy ra giới hạn tải production.
- Khi có `T14_DNS` và `Healthy=1`, chạy [t14-load.py](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-load.py) trên máy app bằng Python 3, truyền DNS nội bộ làm đối số. Script chỉ truy cập ALB T14 tại hai subnet đã chọn. Mức cao tối đa 4 yêu cầu mỗi giây trong 5 phút, mức thấp 1 yêu cầu mỗi 10 giây trong 6 phút để CloudWatch vẫn có điểm đo. Đường dẫn `/health` đo khả năng tự co giãn, chưa đại diện cho tải phòng học. Dừng khi lỗi liên tiếp hoặc readiness mất.
- CloudShell ghi Desired, InService, Healthy và ID máy mỗi 12 giây. Đối chiếu nguyên nhân Activity với hai alarm và lưu log. Nếu SSH đến máy app timeout, kiểm tra IP và SSH My IP của nhóm máy app. Không mở ALB ra ngoài.
- Đóng CloudShell không dừng tài nguyên. Sau khi lưu bằng chứng và xác nhận dọn, chọn CloudFormation → Stacks → `datn-t14-demo` → Resources để kiểm tra rồi Delete. Target Group tạo ngoài stack, Launch Template, các security group, IAM role, S3 và container dữ liệu thử có vòng đời riêng.

## 5. Bằng chứng và dọn tài nguyên

Đã lưu [báo cáo, log CloudShell, số liệu HTTP và kết nối dữ liệu](T14/README.md). Bằng chứng này dùng được sau khi gỡ môi trường thử.

### T14.11 — Dọn nhóm thử tạo qua Console tại Sydney

1. Dừng phát tải và lưu bằng chứng. Trong `datn-t14-asg`, đặt Desired, Min và Max về 0. Chờ EC2 rời nhóm. Không terminate máy app hoặc máy LiveKit.
2. Tải [t14-cleanup.py](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-cleanup.py) vào CloudShell của đúng tài khoản thử. Script chỉ áp dụng cho tài nguyên của lượt đo ngày 20/12/2026. Chạy `python3 -u ~/t14-cleanup.py --delete-t14 | tee ~/t14-cleanup.log`. Xem [thứ tự gỡ tài nguyên của AWS](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-process-shutdown.html).
3. Script kiểm tra nhóm trống, gỡ alarm, ASG cùng policy, ALB và target group. Sau đó xử lý gói S3, bucket riêng, launch template, ba nhóm mạng T14 và IAM riêng. Khi tháo nhóm dữ liệu trên card mạng của máy app, chỉ giữ nhóm staging đã đối chiếu. Nếu có dòng `CHECK`, kiểm tra phần còn lại trước khi chạy lại. Không xóa cưỡng bức khi còn tài nguyên đang dùng chung.
4. Trên EC2 app, xác nhận không còn kết nối backend tới bộ dữ liệu thử, kiểm tra đúng project `datn-t14`, volume và thư mục. Dùng `sudo docker compose -p datn-t14 -f /opt/datn-t14/compose.yaml down --volumes`, rồi gỡ file riêng của T14 gồm gói cài và thông tin đăng nhập thử. Kiểm tra cổng 27018 và 6380 đã đóng, hai backend staging khỏe và `/api/ready` trả 200.

### Phạm vi kiểm tra khi thử lại

- Dùng một lượng yêu cầu HTTP có giới hạn trên đường dẫn thử của ALB nội bộ, với ngưỡng policy đủ thấp để thử an toàn. Không chạy tải vào web công khai, LiveKit hoặc DB thật. Không chỉnh Desired bằng tay trong lượt chứng minh tự động.
- Ghi mốc UTC, biểu đồ CloudWatch, lịch sử Activity của ASG, Desired/InService, trạng thái Healthy và log nhận yêu cầu từ hai instance khác nhau. Chờ tải giảm và quan sát nhóm tự về 1. Đếm lỗi, thời gian khởi động và thời gian phục hồi Socket.IO. Kiểm tra chat, bảng vẽ và refresh chéo máy qua dữ liệu giả nếu môi trường thử hỗ trợ. Mức request HTTP không cho biết số WebSocket đang mở hay công suất SFU.
- Nếu chưa quan sát đủ hai chiều, ghi phần còn thiếu. T10 đã chứng minh scale thủ công trên một máy. T14 cần chứng minh policy thay đổi số EC2 trong nhóm.
- Sau khi lưu bằng chứng, chỉ dọn tài nguyên có tên/tag T14 đã đối chiếu ID và được phép xóa. Dừng tác nhân phát tải, đưa nhóm thử về 0 và gỡ ASG để tránh tạo lại máy, xóa ALB rồi target group. Rà lại launch template, AMI/snapshot, volume, IP, log, alarm, nhóm mạng và dữ liệu thử. Xác minh staging ban đầu vẫn khỏe và kiểm tra Billing khi có số liệu. Không xóa máy app hoặc máy LiveKit hiện có.
