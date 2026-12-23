# T14 — Kết quả thử Auto Scaling của backend NestJS

Ngày 20/12/2026 tại Sydney. Tất cả mốc giờ dưới đây theo UTC. [Cấu hình và hướng dẫn thử lại](../T14-aws.md).

**Đạt mục tiêu tự tăng và giảm số backend EC2.** Trong 11 phút, số target Healthy của ALB thay đổi **1 → 2 → 1**. Cả 1.236 yêu cầu `/health` đều hợp lệ. [Log CloudShell](scale.txt) ghi rõ hai alarm kích hoạt các policy tương ứng. Lần tạo nhóm ban đầu từ 0 lên 1 do người dùng thực hiện được loại khỏi kết quả.

## Cách thử

- EC2 app có IP riêng `172.31.35.211` chạy [t14-load.py](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-load.py) qua ALB nội bộ `datn-t14-alb`. Đích là backend thử, độc lập với hai container đang phục vụ website. Không phát tải tới website công khai, LiveKit hoặc cơ sở dữ liệu thật.
- Nhóm `datn-t14-asg` có giới hạn 1–2 EC2. [t14-scale.py](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-scale.py) cấu hình hai policy theo tổng RequestCount mỗi phút của ALB. Đạt 90 yêu cầu trong một phút thì thêm một máy. Dưới 20 yêu cầu mỗi phút trong hai phút liên tiếp thì bớt một máy. Các ngưỡng thấp này dành cho buổi thử.
- Máy app gửi GET `/health` qua HTTP, thiết lập kết nối mới cho từng yêu cầu. Đáp ứng hợp lệ phải có HTTP 200 và JSON với `status=ok`. Mỗi phút còn kiểm tra `/ready` qua hai IP của ALB. Các lệnh kiểm tra này tách khỏi thống kê `/health`, do vậy RequestCount của ALB có thể khác số dòng yêu cầu phát tải.
- Kiểm tra độc lập trên máy app khoảng 15 giây một lần. Trong từng namespace mạng của MongoDB và Redis T14, lọc các kết nối TCP ESTABLISHED vào cổng 27018 và 6379 tương ứng, chỉ ghi nhận IP của hai subnet thử (172.31.0.0/20 và 172.31.16.0/20). Không thu nội dung gói tin. IP qua hai subnet cho biết có các máy khách riêng cùng kết nối dịch vụ dữ liệu. Đây không phải số request mỗi backend xử lý.

## Kết quả HTTP

[Log từng phút](load.jsonl). Mốc thời gian mỗi dòng là cuối phút của máy phát tải, không căn theo phút tròn của CloudWatch.

| Pha | Mức gửi dự kiến | HTTP 200 hợp lệ | Lỗi | Khoảng p95 từng phút |
|---|---:|---:|---:|---:|
| Cao, 5 phút | 4 yêu cầu/giây | 1.200/1.200 | 0 | 5,15–6,51 ms |
| Thấp, 6 phút | 1 yêu cầu/10 giây | 36/36 | 0 | 10,14–29,76 ms |

P95 của mỗi phút tính theo phần tử thứ `ceil(0,95 × n)` trong danh sách thời gian phản hồi hợp lệ đã sắp xếp. Pha thấp chỉ có 6 yêu cầu/phút nên p95 ở đó trùng giá trị lớn nhất từng phút. Không gộp hoặc so hai pha để kết luận tăng tốc.

## Diễn biến trên AWS và máy app

Đối chiếu [Activity của ASG và chỉ số CloudWatch](scale.txt) với [kết nối TCP và bộ nhớ trên máy app](peers.jsonl). Ba số trong bảng lần lượt là Desired, InService và Healthy. Script CloudShell lấy mẫu khoảng 12 giây một lần.

| Giờ UTC | Quan sát |
|---|---|
| 15:42:22 | 1/1/1. Máy đầu tiên là `i-03b8b5e2fc596639e`. |
| 15:43:30 | Web staging trả 200 ở `/api/ready`. Bắt đầu tăng tải qua ALB nội bộ. |
| 15:44:11–15:47:57 | Một IP `172.31.7.67` ở 2a kết nối cả MongoDB và Redis. |
| 15:46:15 | Alarm `datn-t14-out` tăng Desired từ 1 lên 2. |
| 15:46:24 → 15:46:36 | 2/1/1 → 2/2/1. Máy mới đã vào nhóm phục vụ, ALB vẫn chỉ xác nhận một target khỏe. |
| 15:48:13 | Có thêm IP `172.31.21.77` ở 2c. Lần đối chiếu bằng `ss` cùng thời điểm cho thấy mỗi IP có 9 kết nối TCP tới MongoDB và 3 tới Redis. |
| 15:48:25 | Lần đầu ghi nhận 2/2/2, sau alarm 130 giây. Máy mới là `i-03e354ea3d37b32c3`. |
| 15:48:31 | Hoàn tất 5 phút tải cao, giảm tần suất gửi. |
| 15:53:05 | Alarm `datn-t14-in` giảm Desired từ 2 về 1. |
| 15:53:16 | 1/1/1. Chỉ máy mới còn Healthy. Activity của máy cũ vẫn ở `WaitingForELBConnectionDraining`. |
| 15:54:31–15:54:45 | Kết thúc phát tải. Web staging trả 200 ở `/api/ready`. Lần lấy mẫu TCP lúc 15:54:45 vẫn thấy cả hai IP. |
| 16:11:24 và 16:11:27 | Chỉ còn IP ở 2c kết nối cả hai dịch vụ dữ liệu. Cả hai IP của ALB trả 200 cho `/ready` và `/health`. Web staging trả 200 cho `/api/ready`. |

CloudWatch ghi nhận 242 yêu cầu/phút từ 15:44 đến 15:46 và 8 yêu cầu/phút từ 15:49 đến 15:51. Dữ liệu trong log dừng ở phút 15:51. Thời điểm kích hoạt policy lấy từ Activity của ASG.

## Phạm vi kết luận

Log xác nhận ASG tự điều chỉnh số máy theo tải và ALB đã nhận máy mới làm target khỏe. Khoảng 130 giây tính đến lần quan sát đầu tiên thấy hai target khỏe, bao gồm độ trễ lấy mẫu. Không có mẫu TCP giữa 15:54:45 và 16:11:24. Chưa xác định được thời điểm EC2 cũ chuyển sang trạng thái `Terminated`.

Bài thử đánh giá khả năng tự thay đổi số máy theo số request trên ALB với endpoint nhẹ. T14 chưa đo công suất tối đa, phân phối request cụ thể theo từng máy, khả năng duy trì WebSocket khi thu hồi máy hoặc hiệu năng video. MongoDB và Redis dùng chung một EC2 vẫn là điểm lỗi chung. Xem [T10](../T10-aws.md) cho bằng chứng về xử lý phiên, chat và bảng vẽ giữa các replica trên cùng máy.

## T14.11 — Sau buổi thử

Sau khi đã lưu kết quả, chủ dự án đặt Desired, Min và Max về 0 để dọn tài nguyên. Lần điều chỉnh thủ công này diễn ra sau phép đo 1 → 2 → 1.

Máy app ghi nhận số kết nối TCP từ backend thử xuống 0 lúc 16:33:29 UTC. [Log dọn trên EC2 app](cleanup-app.txt) xác nhận đã gỡ hai container, ba volume, mạng Docker riêng và thư mục `/opt/datn-t14`. Đã kiểm tra không còn cổng nghe 27018 và 6380. Web staging trả HTTP 200 trước và sau khi dọn, hai backend và cơ sở dữ liệu staging vẫn khỏe.

Lần đầu chạy [script dọn AWS](https://github.com/tiendinhne/DATN2627/blob/staging-ec2/infrastructure/app/t14-asg/t14-cleanup.py), AWS trả `ResourceInUse` khi xóa target group sau ALB. Chủ dự án xác nhận lần chạy lại trong CloudShell trả `T14_CLEANUP_OK`. Phạm vi gồm ASG và policy, hai alarm, ALB, target group, launch template, gói cài cùng bucket S3 riêng, ba security group thử và IAM dành cho backend thử.

Hậu kiểm qua SSH lúc 16:37:13 UTC xác nhận máy app chỉ còn nhóm mạng staging `sg-09d4b4d435f8c91e9`, tên DNS của ALB không còn phân giải, bucket thử trả 404 và web trả 200. Các trạng thái IAM và Auto Scaling dựa trên kết quả CloudShell do chủ dự án cung cấp.
