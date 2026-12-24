# T11 — Benchmark backend, bảng vẽ realtime và LiveKit SFU

Ngày 20/12/2026, nhánh `staging-ec2`. Nhóm đo khả năng chia tải của tầng ứng dụng [GVHD-verbal] theo [PROJECT_CONTEXT §7](../PROJECT_CONTEXT.md) và kiểm tra WebRTC cùng bảng vẽ [phát sinh kỹ thuật] theo [các kịch bản B1–B6](../architecture/webrtc.md). Kết quả phục vụ mục 3.1 và 5.9 của [đề cương](../DATN_decuong.md).

Bản T11.1 tính lại từ [dữ liệu T11](T11/) đã thu, giữ nguyên dữ liệu thô. [Bảng tự sinh](T11/summary.md) ghi số trung bình và độ lệch chuẩn. Các mốc 8–12 người video và 20–30 người audio ở tài liệu kiến trúc là mục tiêu thiết kế.

## Tóm tắt

| Tầng | Kết quả thực đo chính | Chưa chứng minh |
|---|---|---|
| REST trên laptop | 55.980/55.980 yêu cầu trong 24 lượt đo trả HTTP 200. Ở phiên đối chứng với 50 yêu cầu đồng thời, một replica đạt 181,4 ± 8,9 yêu cầu/giây và hai replica đạt 180,1 ± 39,2. Nginx chia gần đều giữa hai replica. | Lợi ích tăng thông lượng ổn định, nguyên nhân nghẽn hoặc hiệu năng trên nhiều máy |
| Bảng vẽ trên laptop | Số lần nhận bằng số kỳ vọng ở các nhóm được đếm. Khi một người vẽ, p95 trung bình cao nhất là 49 ms, lượt cao nhất 59 ms. Khi 10 người cùng vẽ, các mốc tương ứng là 174,7 ms và 247 ms. Sau ngắt Socket.IO 10 giây, client nhận đủ hình của các client khác. | Chuyển mạng thực, phục hồi media và khả năng phát lại từng thao tác trong lúc mất kết nối |
| LiveKit tự host | 41/49 lượt đạt. B1 có một lượt đạt với 20 publisher và 20 subscriber riêng, băng thông ra 85,58 Mbps. B2 dùng một video 720p và 30 subscriber đạt 3/3. B3 với 20 nguồn âm thanh đạt 3/3, 30 nguồn đạt 0/3. | Công suất tối đa, số người thật cùng bật camera, chất lượng cảm nhận và độ ổn định dài hạn |
| Kết nối | 8/49 lượt có tester hết thời gian chờ kết nối. Trong lượt B4 r3, máy SFU quan sát được STUN hai chiều. Máy sinh tải ghi nhận lỗi bộ đệm nhận UDP. | Tỷ lệ lỗi của người dùng thật, nguyên nhân và giai đoạn kết nối bị lỗi |

**Quyết định sau T11.** Giữ LiveKit self-host. Nhóm bỏ qua T12 nên chưa đánh giá cuộc gọi trên thiết bị thật qua Wi-Fi và mạng di động. Mức 20 + 20 là một lần thử ngắn. Nhóm dừng tăng tải vì RAM khả dụng trên máy SFU xuống 81 MiB sau lượt đo, đồng thời máy sinh tải có dấu hiệu quá tải.

## 1. Môi trường và cách đo

| Vai trò | Cấu hình |
|---|---|
| Stack backend cục bộ (A, B) | Docker Desktop trên laptop Windows 11, VM 16 vCPU, 3,3 GiB RAM. Project riêng `datn-t11-48219` ([compose](../../tests/load/compose.bench.yaml)): Nginx 1.28 → 1 hoặc 2 backend `datn-app-backend:staging` (image `fdf27ca652cb`, build 18/12/2026, **có thể không khớp HEAD** `7a98dc0`), MongoDB 7 replica set 1 node, Redis 7, LiveKit dev. Stack dev của dự án vẫn chạy song song trên cùng VM (nhàn). Máy sinh tải là chính laptop đó (Node 22.16) |
| Máy sinh tải WebRTC (C) | EC2 `datn-app-staging` t3.small (2 vCPU, 2 GiB), Sydney. Máy này cũng đang chạy web staging (không có người dùng thật trong lúc đo). LiveKit CLI 3.0.2 (`lk perf load-test`) |
| Máy SFU (C) | EC2 `datn-livekit-staging` t3.micro (2 vCPU burstable, 1 GiB), LiveKit v1.13.7, `network_mode: host`, UDP 7882 / TCP 7881, TURN bật |

- Mỗi cấu hình có ít nhất ba lượt thử, riêng B1 N=20 dừng sau một lượt. Bảng ghi trung bình ± độ lệch chuẩn mẫu (n−1) giữa các lượt có số liệu. Với một lượt đạt, chỉ ghi giá trị đơn. Các cột p50, p95 và max là trung bình của thống kê từng lượt. Cực trị của một lượt được ghi riêng.
- Script: [rest-bench.mjs](../../tests/load/rest-bench.mjs), [wb-latency.mjs](../../tests/load/wb-latency.mjs), [wb-concurrent.mjs](../../tests/load/wb-concurrent.mjs), runner cục bộ [t11-local.ps1](../../tests/load/t11-local.ps1), runner SFU [t11-sfu.sh](../../tests/load/t11-sfu.sh), tổng hợp + biểu đồ [t11-summarize.py](../../tests/load/t11-summarize.py). Không thêm dependency (socket.io-client lấy từ `frontend/node_modules`, biểu đồ SVG bằng thư viện chuẩn Python).
- Cục bộ lấy `docker stats` mỗi 2–3 giây. Trên EC2 lấy mẫu CPU, steal, MemAvailable, số byte vào/ra của interface và RSS tiến trình. Trong các tệp SFU, 116 khoảng lấy mẫu cách nhau 2 giây theo timestamp nguyên giây, 4.850 khoảng cách nhau 1 giây. Hai cột `rx_mbps` và `tx_mbps` lưu số Mbit tăng thêm mỗi vòng. T11.1 tính Mbps bằng tổng Mbit chia tổng thời gian giữa các mốc, gồm khoảng từ mẫu liền trước tới mẫu đầu cửa sổ. Sai số làm tròn timestamp và bộ đếm vẫn còn.

## 2. A — REST qua Nginx, 1 và 2 replica

`GET /rooms` có JWT, aggregate MongoDB với hai `$lookup`. Mỗi mức chạy warm-up 5 giây trước ba lượt, phát yêu cầu trong 20 giây mỗi lượt, giữ 10 hoặc 50 yêu cầu đồng thời, timeout 5 giây. Phiên 1 đo một replica lúc 05:33 và hai replica lúc 06:22 UTC. Phiên 2 đo gần nhau hơn, 06:47–06:53 UTC. Mỗi lần chạy script tạo một tài khoản cùng ba phòng nên số bản ghi toàn database có thể thay đổi.

RPS = số phản hồi 200 chia số giây từ lúc bắt đầu lượt tới khi chờ xong các yêu cầu cuối. Với dữ liệu cũ, dùng `endedAt − startedAt` (20,032–21,085 giây), giữ nguyên trường `rps` cũ trong JSONL tính theo 20 giây danh nghĩa. Các lượt mới dùng `elapsedS` từ đồng hồ đơn điệu.

| Phiên | Replica | Concurrency | rps | p50 (ms) | p95 (ms) | Lỗi | CPU backend (%) | CPU MongoDB (%) | Request theo upstream |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 1 | 10 | 75,5 ± 20,2 | 120,7 ± 31,8 | 258,3 ± 54,7 | 0 | 118 ± 11 | 95 ± 16 | 4714 |
| 1 | 1 | 50 | 111,2 ± 11,8 | 407,8 ± 32,1 | 731,7 ± 160,4 | 0 | 100 ± 5 | 100 ± 3 | 7315 |
| 1 | 2 | 10 | 62,6 ± 1,7 | 128,3 ± 13,4 | 377,0 ± 11,3 | 0 | 185 ± 18 | 143 ± 16 | 2059 / 2058 |
| 1 | 2 | 50 | 72,3 ± 18,4 | 578,4 ± 243,6 | 1601,2 ± 548,0 | 0 | 213 ± 34 | 176 ± 11 | 2477 / 2477 |
| 2 | 1 | 10 | 102,9 ± 75,4 | 162,5 ± 179,8 | 414,6 ± 438,5 | 0 | 109 ± 10 | 98 ± 32 | 6313 |
| 2 | 1 | 50 | 181,4 ± 8,9 | 249,6 ± 13,8 | 430,2 ± 26,2 | 0 | 97 ± 5 | 75 ± 14 | 11886 |
| 2 | 2 | 10 | 135,2 ± 9,5 | 61,2 ± 4,9 | 179,0 ± 13,8 | 0 | 200 ± 11 | 134 ± 11 | 4285 / 4285 |
| 2 | 2 | 50 | 180,1 ± 39,2 | 272,5 ± 83,8 | 636,7 ± 289,7 | 0 | 207 ± 17 | 146 ± 14 | 5709 / 5709 |

CPU là tổng phần trăm các container cùng loại, 100% tương ứng một vCPU. Cột upstream đếm toàn bộ dòng log Nginx trong khoảng chạy, gồm cả tạo dữ liệu và warm-up. Khi có hai replica, chênh lệch tối đa là một yêu cầu trên mỗi nhóm log.

![REST rps](T11/charts/rest-rps.svg) ![REST p95](T11/charts/rest-p95.svg)

**Nhận định.**
- Cả 24 lượt đều không có lỗi HTTP hoặc timeout. Với một replica, CPU backend trung bình dao động từ 96,8% đến 118,2% theo cấu hình. Đây là CPU toàn container, bao gồm cả các luồng ngoài event loop.
- Với một replica và concurrency 50, thông lượng tăng từ 111,2 rps ở phiên 1 lên 181,4 rps ở phiên 2. Với concurrency 10 ở phiên 2, một replica lần lượt đạt khoảng 23, 113 và 173 rps. Biến động lớn giữa các lần chạy hạn chế khả năng suy luận.
- Trong phiên 2, thêm replica ở concurrency 10 đi kèm mức tăng từ 102,9 lên 135,2 rps. Ở concurrency 50, hai mức chênh khoảng 1,3 rps và p95 trung bình tăng từ 430,2 lên 636,7 ms. Kết quả chưa cho thấy lợi ích thông lượng nhất quán. [T10](T10-aws.md) xác nhận phân phối yêu cầu và chia sẻ trạng thái trên AWS, còn các số REST này được đo trên laptop.
- CPU MongoDB và tổng CPU backend tăng khi thêm replica. MongoDB, event loop, tài nguyên CPU dùng chung và tiến trình sinh tải đều là các giả thuyết cần kiểm chứng riêng. Chưa có phép đo độ trễ event loop, thời gian truy vấn hay thử trên hai máy độc lập để quy nguyên nhân.

## 3. B — Bảng vẽ realtime

### 3.1 Một người vẽ, N−1 người nhận ([wb-latency.mjs](../../tests/load/wb-latency.mjs))

Người gửi phát `wb:ops` mỗi 50 ms (đúng throttle client) trong 10 s, người nhận đo `nhận − sentAt` (cùng đồng hồ máy). Rectangle: 1 element nhỏ ~167 B. Freedraw: 1 nét dài dần, mỗi lần gửi **toàn bộ** mảng điểm như Excalidraw.

| Replica | N | Kiểu | p50 (ms) | p95 (ms) | max (ms) | Nhận/kỳ vọng | Payload cuối (B) | B/s mỗi người nhận |
|---:|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | 2 | rectangle | 7,0 ± 0,0 | 11,3 ± 1,5 | 18,7 ± 4,0 | 100% | 167 | 5 650 |
| 1 | 2 | freedraw | 11,0 ± 0,0 | 18,0 ± 1,7 | 51,7 ± 25,7 | 100% | 16 293 | 136 739 |
| 1 | 10 | rectangle | 10,0 ± 1,0 | 17,3 ± 2,9 | 60,7 ± 57,9 | 100% | 168 | 5 678 |
| 1 | 10 | freedraw | 16,7 ± 1,5 | 35,0 ± 1,7 | 99,0 ± 44,3 | 100% | 16 322 | 137 305 |
| 1 | 20 | rectangle | 9,7 ± 2,9 | 17,3 ± 6,8 | 36,7 ± 18,8 | 100% | 168 | 5 701 |
| 1 | 20 | freedraw | 18,0 ± 1,7 | 37,7 ± 8,5 | 71,3 ± 23,0 | 100% | 16 354 | 137 858 |
| 2 | 2 | rectangle | 11,3 ± 1,5 | 24,3 ± 0,6 | 85,7 ± 76,6 | 100% | 167 | 5 650 |
| 2 | 2 | freedraw | 14,7 ± 3,8 | 38,0 ± 16,6 | 67,0 ± 37,5 | 100% | 16 321 | 137 289 |
| 2 | 10 | rectangle | 11,3 ± 0,6 | 26,3 ± 4,5 | 48,0 ± 9,2 | 100% | 168 | 5 678 |
| 2 | 10 | freedraw | 20,7 ± 3,1 | 49,0 ± 9,5 | 145,7 ± 89,3 | 100% | 16 425 | 138 969 |
| 2 | 20 | rectangle | 10,0 ± 1,0 | 24,3 ± 0,6 | 60,0 ± 23,6 | 100% | 168 | 5 690 |
| 2 | 20 | freedraw | 18,3 ± 3,5 | 40,7 ± 8,4 | 81,0 ± 1,0 | 100% | 16 464 | 139 526 |

![Rectangle p95](T11/charts/wb-p95-rectangle.svg) ![Freedraw p95](T11/charts/wb-p95-freedraw.svg)

- Cả 36 lượt có tổng số lần nhận bằng kỳ vọng, gồm 28.272/28.272 với một replica và 28.338/28.338 với hai replica. P95 trung bình của từng cấu hình cao nhất là 49 ms. Hai lượt riêng lẻ vượt 50 ms, lần lượt 57 ms và 59 ms trong kịch bản freedraw hai replica.
- P95 trung bình tăng 3–20 ms khi chuyển từ một lên hai replica, tùy N và kiểu nét. Chênh lệch nhỏ nhất là freedraw N=20 (37,7 lên 40,7 ms). Redis Pub/Sub là một chi phí có thể có khi chuyển op giữa các replica. T11 chưa phân nhóm độ trễ theo từng cặp backend để tách chi phí này khỏi nhiễu đo.
- *Thực đo:* Freedraw gửi lại toàn bộ nét: payload cuối nét 10 s ~16 KB, mỗi người nhận ~137 KB/s. *Suy ra:* ở N=20 backend phải phát ~19 × 137 KB/s ≈ 2,6 MB/s (~21 Mbps) chỉ cho một người vẽ — đây là ứng viên tối ưu đầu tiên nếu cần (spec whiteboard §11 đã ghi "chỉ đo, chưa tối ưu").

### 3.2 B5 nhiều người cùng vẽ + B6 ngắt 10 s ([wb-concurrent.mjs](../../tests/load/wb-concurrent.mjs))

Mỗi client cố gắng gửi một rectangle riêng mỗi 50 ms trong 180 giây. Với 10 client, tốc độ lý thuyết là 200 op/giây. Trung bình đo được khoảng 168 op/giây với một replica và 176 op/giây với hai replica. Ở giữa lượt, client cuối ngắt socket 10 giây rồi kết nối và gửi lại `meeting:join`. Tỷ lệ nhận chính tính trên N−1 client không bị ngắt. P95 dùng độ trễ của tất cả tin nhận được, gồm cả client cuối khi online.

| Replica | N | op gửi | Tỷ lệ nhận | p50 (ms) | p95 (ms) | p99 (ms) | Nối lại → snapshot (ms) | Element thiếu trong snapshot | Nhận sau nối lại | Lỗi socket |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 5 | 14 611 ± 41 | 100% | 17,0 ± 2,0 | 85,7 ± 48,3 | 156,3 ± 115,7 | 403 ± 386 | 0 | 100% | 0 |
| 1 | 10 | 30 224 ± 259 | 100% | 27,3 ± 7,0 | 174,7 ± 85,0 | 693,7 ± 807,0 | 330 ± 303 | 0 | 100% | 0 |
| 2 | 5 | 14 627 ± 103 | 100% | 15,3 ± 2,5 | 46,0 ± 12,5 | 71,7 ± 23,0 | 173 ± 103 | 0 | 100% | 0 |
| 2 | 10 | 31 616 ± 117 | 100% | 47,7 ± 10,0 | 160,3 ± 17,7 | 241,3 ± 29,0 | 451 ± 36 | 0 | 100% | 0 |

- Trong 12 lượt, các client liên tục kết nối ghi nhận 873.836/873.836 lần nhận ở một replica và 907.805/907.805 ở hai replica. Sau khi nối lại, tỷ lệ nhận op phát sau snapshot là 1,0000 theo số liệu làm tròn. Snapshot có đủ hình của N−1 client khác, phiên bản không thấp hơn mốc đã gửi trước khi bắt đầu nối lại. Thời gian từ `connect()` tới snapshot là 90–834 ms.
- Với 10 người cùng vẽ, p95 trung bình lần lượt là 174,7 và 160,3 ms. P95 cao nhất của một lượt là 247 và 172 ms. Ở một replica, p99 dao động 136–1.619 ms. Máy sinh tải dùng chung laptop với toàn bộ stack nên cần thận trọng khi so sánh đuôi phân phối.
- B6 mô phỏng ngắt bằng `socket.disconnect()` rồi `connect()`. Cả hai bài bảng vẽ đếm số lần nhận, chưa đối chiếu duy nhất từng cặp mã op và người nhận. B6 đo trạng thái cuối cùng qua snapshot, không kiểm tra phát lại toàn bộ op trong 10 giây mất kết nối. [T10](T10-aws.md) đã đo riêng một lần rút backend (2,351 giây).
- *Lỗi của script, đã sửa:* bản đầu cho client vừa nối lại gửi op trước khi `meeting:join` xong; server từ chối đúng thiết kế (`403 Bạn chưa vào buổi học này`) và tỷ lệ nhận còn 99,95–100%. Frontend thật chỉ gửi sau snapshot, nên script được sửa theo, chạy lại toàn bộ 1 replica. Số liệu bản lỗi giữ ở `T11/local/backend-1/wb-concurrent.before-fix.jsonl`.
- Chat realtime: không đo tải trong T11. Chức năng chat chéo replica đã kiểm ở [T10](T10-aws.md).

## 4. C — LiveKit SFU self-host trên t3.micro

### 4.1 Ánh xạ kịch bản sang `lk perf load-test` và số participant thực tế

[Mã nguồn CLI 3.0.2](https://github.com/livekit/livekit-cli/blob/v3.0.2/pkg/loadtester/loadtest.go) tách publisher và subscriber thành các kết nối riêng. [Layout](https://github.com/livekit/livekit-cli/blob/v3.0.2/pkg/loadtester/loadtester.go) quyết định số nguồn và lớp video nhận. Các lượt video chính dùng H264. Mỗi lượt đặt thời lượng 60 giây, riêng B4 là 180 giây, tốc độ vào dự kiến 5 tester/giây. Phòng `t11-*` tạo qua `RoomServiceClient` rồi xóa sau lượt. Backend bỏ qua webhook khi tên phòng không phải ObjectId.

| Kịch bản | Tham số chính | Publisher | Subscriber | Participant thực tế | Track kỳ vọng mỗi subscriber | Sai khác so với phòng học thật |
|---|---|---:|---:|---:|---:|---|
| B1 N | `--video-publishers N --audio-publishers N --subscribers N --video-resolution medium`, layout `4x4` (N ≤ 12) hoặc `5x5` (N=16, 20) | N (video 360p simulcast + audio) | N | 2N | 2N | Thật: N người vừa publish vừa xem, N(N−1) luồng video. Ở đây N² luồng và 2N kết nối. Cả `4x4` và `5x5` đều cho subscriber nhận lớp LOW 320×180 (giống ô nhỏ của lưới + adaptive stream) |
| B2 N | `--video-publishers 1 --subscribers N --video-resolution high --layout speaker` | 1 (video 720p simulcast, không audio) | N | N+1 | 1 | Video giả thay cho **screen share** — không chứng minh chia sẻ màn hình thật |
| B3 N | `--audio-publishers N --subscribers N --layout 5x5` | N (audio) | N | 2N | Tối đa 25 nguồn mỗi subscriber | Ở N=30 CLI hiển thị mẫu số 900 theo số nguồn phát, còn layout giới hạn tối đa 750 lượt nhận track đồng thời. |
| B4 | Nền 8 publisher (video+audio) + 8 subscriber trong 180 s; mỗi 30 s thêm 2 publisher + 2 subscriber ở lại 25 s rồi rời (`T11_CHURN="30 2"`) | 8–10 | 8–10 | 16–20 | — | Churn 20% theo số publisher của N=10. Track nhận của subscriber nền > kỳ vọng vì nhận cả track của người vào/ra |

### 4.2 Kết quả

Mỗi lượt cần có kết quả CLI, mã thoát 0, đủ track theo cấu hình và không có lỗi kết nối hay lỗi subscriber, kể cả từng đợt vào/ra của B4. Trong dữ liệu này, 41/49 lượt đạt. Cả tám lượt có lỗi kết nối vẫn trả mã thoát 0. B3 N=30 lỗi ở cả ba lượt ngay cả khi dùng mốc thấp hơn là 750 track.

Các cột chất lượng và tài nguyên dùng riêng những lượt đạt. Cửa sổ lấy mẫu tính lùi từ mốc kết thúc CLI theo thời lượng cấu hình, bỏ 5 giây đầu và 2 giây cuối. CPU là phần trăm tổng hai vCPU của cả máy, tách riêng steal. Cột cực trị là trung bình cực trị từng lượt. Gói mất là tổng số gói CLI báo mất trong các lượt đạt. Xem [độ lệch chuẩn và tỷ lệ kết nối từng nhóm](T11/summary.md).

| Kịch bản | Kết nối dự kiến | Lượt đạt / tổng | Track nhận | Gói mất | Bitrate nhận tổng (Mbps) | CPU SFU TB (%) | CPU SFU max (%) | Steal max (%) | RAM khả dụng min (MiB) | RSS LiveKit (MiB) | SFU ra (Mbps) | CPU máy tải TB (%) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| B1 N=2 | 4 | 3/3 | 100% | 0 | 0,68 | 3,3 ± 0,1 | 4,8 | 15,9 | 447 | 86 | 0,88 ± 0,00 | chưa đo |
| B1 N=4 | 8 | 3/3 | 100% | 0 | 2,40 | 5,3 ± 0,3 | 7,0 | 15,9 | 433 | 104 | 3,21 ± 0,00 | chưa đo |
| B1 N=6 | 12 | 3/3 | 100% | 0 | 5,90 | 7,6 ± 0,3 | 10,2 | 26,3 | 403 | 129 | 7,54 ± 0,10 | chưa đo |
| B1 N=8 | 16 | 3/3 | 100% | 0 | 10,70 | 9,7 ± 0,5 | 13,5 | 38,2 | 387 | 144 | 13,53 ± 0,14 | 20,5 |
| B1 N=10 | 20 | 3/3 | 100% | 0 | 16,10 | 13,0 ± 0,7 | 16,4 | 34,5 | 351 | 180 | 20,20 ± 0,04 | 25,6 |
| B1 N=12 | 24 | 4/6 | 100% | 0 | 23,55 | 16,8 ± 0,6 | 20,7 | 42,7 | 318 | 219 | 29,99 ± 0,11 | 31,3 |
| B1 N=16 | 32 | 3/3 | 100% | 1 | 41,07 | 25,8 ± 1,2 | 34,8 | 32,4 | 208 | 311 | 52,39 ± 0,95 | 42,4 |
| B1 N=20 | 40 | 1/1 (dừng) | 100% | 0 | 64,70 | 37,6 | 45,4 | 30,9 | 115 | 420 | 85,58 | 55,5 |
| B2 N=5 | 6 | 3/3 | 100% | 0 | 6,70 | 2,9 ± 0,1 | 4,7 | 16,3 | 373 | 147 | 7,62 ± 0,09 | 7,9 |
| B2 N=10 | 11 | 3/3 | 100% | 0 | 13,40 | 3,8 ± 0,1 | 7,9 | 10,5 | 417 | 107 | 15,33 ± 0,04 | 9,9 |
| B2 N=20 | 21 | 1/3 | 100% | 0 | 26,80 | 6,3 | 8,4 | 10,8 | 400 | 125 | 30,52 | 11,9 |
| B2 N=30 | 31 | 3/3 | 100% | 0 | 39,70 | 7,5 ± 0,1 | 9,3 | 25,1 | 381 | 144 | 45,43 ± 0,07 | 14,9 |
| B3 N=10 | 20 | 3/3 | 100% | 0 | 2,00 | 10,5 ± 1,0 | 13,4 | 31,1 | 387 | 142 | 4,91 ± 0,05 | 20,9 |
| B3 N=20 | 40 | 3/3 | 100% | 0 | 7,60 | 26,7 ± 0,2 | 33,2 | 42,3 | 285 | 245 | 19,54 ± 0,10 | 41,6 |
| B3 N=30 | 60 | **0/3** | — | — | chưa đo | chưa đo | chưa đo | chưa đo | chưa đo | chưa đo | chưa đo | chưa đo |
| B4 N=10 | 16–20 | 2/3 | 5/5 đợt vào/ra mỗi lượt đạt | 0 | 12,10 | 14,8 ± 0,2 | 53,7 | 47,8 | 280 | 232 | 18,56 ± 0,07 | 27,3 |

CPU máy sinh tải B1 N=2–6 thiếu mẫu do script dừng sớm. B3 N=30 không có lượt đạt nên các ô tài nguyên và chất lượng để trống. Bitrate nhận tổng do `lk` báo cho nhóm chính, còn băng thông SFU bao gồm mọi lưu lượng trên interface. B4 có thêm track từ nhóm nền và nhóm vào/ra, nên mẫu số cố định của CLI không phản ánh tổng track có thể nhận. Hai lượt B4 đạt đều ghi nhận đủ năm đợt vào/ra.

![CPU SFU](T11/charts/sfu-sfuCpu.svg) ![Egress SFU](T11/charts/sfu-sfuTx.svg)

Đồ thị chỉ vẽ lượt đạt; B3 N=30 không có điểm. B1 N=20 là 1 lượt, không có thanh lỗi.

**Nhận định.**
- B1 tăng từ 0,88 lên 85,58 Mbps khi N tăng từ 2 lên 20. Mức tăng gần dạng N² trong dải đo. B2 tăng gần tuyến tính với số subscriber, đạt 45,43 Mbps ở N=30. Không suy ra tốc độ đỉnh theo giây từ số Mbit mỗi vòng do khoảng lấy mẫu thay đổi.
- B3 N=20 (400 track audio) có băng thông ra 19,54 Mbps và CPU trung bình 26,7%. B2 N=30 (30 track video) có băng thông ra 45,43 Mbps và CPU 7,5%. CPU không tăng đơn thuần theo bitrate. Cần đo thêm số gói mỗi giây và chi phí xử lý để kiểm tra nguyên nhân.
- Tại B1 N=20, RSS LiveKit cao nhất trong cửa sổ đo là 420 MiB, RAM khả dụng thấp nhất là 115 MiB. Trên toàn bộ tệp `T11/sfu/B1-n20/r1/sfu.csv`, hai mốc tương ứng là 432 MiB và 81 MiB. Đây là lý do dừng tăng tải. Chưa đo được xu hướng bộ nhớ trong buổi dài.
- Các máy t3 ghi nhận steal CPU tăng trong nhiều lượt. Chưa có dữ liệu CloudWatch để xác nhận CPU credit hay nguyên nhân cụ thể của biến động này.
- Với 40 tester ở B1 N=20, CPU trung bình máy sinh tải là 55,5%. Bộ đếm UDP (`T11/sfu/counters-B1-n20.txt`) trên máy này tăng 18.268 lỗi bộ đệm nhận trong khoảng 07:31:11–07:33:09 UTC, gồm cả thời gian trước và sau lượt. Bộ đếm hệ điều hành tính cho cả máy. Không thể quy toàn bộ lỗi cho WebRTC.
- B1 N=8 và 10 đạt 3/3 ở mỗi mức, N=12 đạt 4/6, N=16 đạt 3/3 và N=20 đạt 1/1. B1 N=16 lượt 3 (`T11/sfu/B1-n16/r3/lk.txt`) có một gói mất, CLI hiển thị `1 (0%)` vì làm tròn. Chưa thể chuyển các mốc này thành cam kết số người dùng thật hay chất lượng video 360p ở đầu nhận.

### 4.3 Lỗi kết nối — giữ lại để phân tích

| Lượt | Thời điểm UTC | Tester lỗi | Track nhận |
|---|---|---:|---|
| B1 N=12 r2 | 06:08:55 | 22/24 | 0/288 |
| B1 N=12 r5 | 06:16:54 | 18/24 | 0/288 |
| B2 N=20 r2 | 06:34:11 | 16/21 | 4/20 |
| B2 N=20 r3 | 06:36:32 | 21/21 | 0/20 |
| B3 N=30 r1, r2, r3 | 07:05–07:10 | 29/60, 59/60, 32/60 | 75/900, 0/900, 0/900 |
| B4 r3 | 07:20:43 | 8/16 nền + 19/20 churn | 0/128 |

- Tám lượt có tester hết thời gian chờ kết nối, từ lỗi một phần đến toàn bộ. Hai lượt nhận được một phần track là B2 N=20 r2 và B3 N=30 r1. Các mức N lớn hơn đôi khi đạt sau khi mức thấp hơn gặp lỗi. Tỷ lệ 8/49 (16,33%) mô tả tập lượt thử với các tải khác nhau, không ước lượng xác suất lỗi của một người học.
- Ở cả tám lượt lỗi, tệp lấy mẫu SFU kết thúc sớm hơn mốc kết thúc CLI 27–38 giây. Không dùng các mẫu thiếu này để loại trừ CPU hoặc kết luận về tình trạng tài nguyên trong toàn lượt. Các lần đọc bộ đếm ENA được lưu cho khoảng B1 N=20 không cho thấy số lỗi tăng.
- Ghi nhận STUN (`T11/sfu/stun-analysis.txt`) trên máy SFU ở B4 r3 cho thấy lưu lượng hai chiều với IP public máy sinh tải (khoảng 1.750 gói mỗi nhóm kích thước và chiều). Số đếm gộp theo IP chưa ghép từng request với response theo từng kết nối. Chưa xác nhận mọi client hoàn tất ICE, chọn được cặp candidate hoặc hoàn thành DTLS.
- `RcvbufErrors` cộng dồn trên máy app lần lượt là 19.945 lúc 07:15, 26.687 lúc 07:26, 26.798 lúc 07:31 và 45.066 lúc 07:33. Máy SFU ghi nhận 0 trong các lần đọc được lưu. Khoảng tăng lớn nhất lại bao gồm B1 N=20, một lượt đạt, nên chưa thể dùng riêng bộ đếm này để giải thích lỗi.
- **Chưa xác định nguyên nhân.** Giả thuyết cần kiểm chứng gồm tải trên tiến trình mô phỏng, xử lý UDP, đường truyền và quá trình thiết lập kết nối. Nếu điều tra tiếp, đối chiếu log từng client với mốc ICE/DTLS hai đầu và thu đủ mẫu đến sau khi CLI thoát. Không quy lỗi cho SFU hay máy sinh tải khi chưa cô lập được nguyên nhân.

### 4.4 Kịch bản chưa chạy hoặc chạy tương đương

- **B5** (bảng vẽ cùng lúc) và **B6** phía socket: chạy ở mục 3.2.
- **B6 phía media** (ngắt mạng 10 s rồi LiveKit tự nối lại): **chưa đo**. `lk perf load-test` không có chế độ ngắt mạng; cắt mạng thật trên EC2 đang chạy web staging có rủi ro.
- **Jitter và thời gian join p50/p95** chưa có dữ liệu. Chỉ số Join OK dùng số tester nhóm chính không xuất hiện trong thông báo `could not connect` chia tổng tester nhóm chính. B4 báo riêng số lỗi trong năm đợt vào/ra.
- **Screen share thật:** chưa đo; B2 dùng video giả 720p.

## 5. Phân tích điểm nghẽn — tầng ứng dụng và tầng media

| | Tầng ứng dụng (NestJS + Socket.IO + Redis + MongoDB) | Tầng media (LiveKit SFU) |
|---|---|---|
| Cách scale đã kiểm | Thêm replica sau Nginx, trạng thái dùng chung ở Redis/MongoDB | Một SFU duy nhất, không scale ngang |
| Tính đúng khi scale | Nginx chia gần đều, số lần nhận khớp kỳ vọng, snapshot đủ hình của các client khác. T10 xác nhận kết nối chéo replica. | Chưa thử mở rộng SFU |
| Dấu hiệu cần theo dõi | CPU của backend, MongoDB và nhiễu từ máy sinh tải | RAM khả dụng, lưu lượng ra, steal CPU và lỗi thiết lập kết nối |
| Lợi ích của thêm replica | Chưa đo được nhất quán trên một máy | — |

Luồng media đi qua LiveKit. Backend vẫn xử lý cấp token, webhook và trạng thái buổi học. T11 đo hai tầng ở hai môi trường khác nhau, chưa xác định thành phần nào giới hạn số người dùng của toàn hệ thống trước.

## 6. Giới hạn của thực nghiệm

- Ở A/B, máy sinh tải là laptop chạy stack cục bộ. Ở C, máy sinh tải t3.small tách khỏi máy SFU t3.micro nhưng dùng chung tài nguyên với web staging. Hai EC2 cùng vùng Sydney. Chưa đánh giá tuyến mạng từ điện thoại hoặc laptop ở Việt Nam.
- A/B dùng image `fdf27ca652cb` (18/12/2026), có thể không khớp HEAD. MongoDB cục bộ là bản 7, staging là 8.0.
- Tester `lk` là client Go mô phỏng, không mã hoá/giải mã video, không phải trình duyệt; không đo chất lượng hình/tiếng cảm nhận.
- Mỗi lượt SFU chỉ 60 s (B4: 180 s); chưa đo ổn định dài hạn.
- B1 N=20 dừng sau một lượt vì RAM khả dụng sau lượt xuống dưới 100 MiB. B2 N=20 có một lượt đạt trong ba lượt. Các chỉ số chất lượng và tài nguyên của hai cấu hình này không có độ lệch chuẩn mẫu.
- Chưa đo trạng thái CPU credit của hai máy t3 (cần CloudWatch).

## 7. Chi phí và tác động tới staging

- Không tạo tài nguyên AWS mới, không đổi cấu hình, DNS, firewall, webhook. Không chạy tải vào LiveKit Cloud, Render hay Vercel. Trước mỗi lượt script kiểm tra không có phòng LiveKit nào ngoài `t11-*` (0 meeting ACTIVE trong `datn_staging` lúc bắt đầu).
- Từ các bộ đếm interface SFU trong 49 lượt (bỏ smoke), tổng gửi khoảng 7,25 GB, tổng nhận khoảng 1,09 GB. Các mốc này gồm lưu lượng nền trong cửa sổ thu mẫu, có thể thiếu phần cuối của lượt lỗi. Chưa đối chiếu hóa đơn AWS, không dùng số byte để suy chi phí thực trả.
- Trên máy app còn thư mục `/opt/datn-app/.t11-bench` (CLI `lk` 3.0.2) để tái hiện. Capture STUN trên máy SFU đã dừng và xoá file thô.

## 8. Tái hiện

Để kiểm tra lại số liệu hiện có, chạy riêng bước 3. Để đo mới, dùng bản sao dự án với thư mục kết quả trống, giữ nguyên dữ liệu gốc để đối chiếu. Script cục bộ dừng nếu đã có đầu ra của phần được chọn. Script SFU từ chối ghi đè thư mục lượt đo và kiểm tra cả URL trong tệp cấu hình lẫn URL trong container backend trước khi thao tác phòng. Chỉ chạy trên LiveKit self-host staging của nhóm. Không chạy benchmark trên LiveKit Cloud.

1. Cục bộ (PowerShell, gốc repo, chỉ khi stack benchmark đã có image `datn-app-backend:staging`):
   ```powershell
   powershell -File tests/load/t11-local.ps1 -Replicas 1
   powershell -File tests/load/t11-local.ps1 -Replicas 2
   # chạy lại riêng một phần: -Steps rest | wb | wbc
   docker compose -p datn-t11-48219 -f tests/load/compose.bench.yaml stop
   ```
2. SFU (Git Bash, gốc repo, máy có SSH key ngoài repo; kiểm tra staging không có người học):
   ```bash
   bash tests/load/t11-sfu.sh B1-n10 3 60 -- --video-publishers 10 --audio-publishers 10 --subscribers 10 --video-resolution medium --video-codec h264 --layout 4x4
   bash tests/load/t11-sfu.sh B2-n30 3 60 -- --video-publishers 1 --subscribers 30 --video-resolution high --video-codec h264 --layout speaker
   bash tests/load/t11-sfu.sh B3-n20 3 60 -- --audio-publishers 20 --subscribers 20 --layout 5x5
   T11_CHURN="30 2" bash tests/load/t11-sfu.sh B4-n10 3 180 -- --video-publishers 8 --audio-publishers 8 --subscribers 8 --video-resolution medium --video-codec h264 --layout 4x4
   ```
   Biến `T11_APP_IP`, `T11_SFU_IP` đổi IP khi EC2 khởi động lại; `T11_FIRST_RUN=4` để chạy bổ sung r4… không ghi đè.
3. Tổng hợp: `python tests/load/t11-summarize.py` → `docs/testing/T11/summary.md`, `summary.json`, `charts/*.svg`.

## 9. Dữ liệu thô

- `T11/local/` và `T11/sfu/` chỉ lưu trên máy nhóm, không commit (`.gitignore`). Repo giữ `T11/summary.*` và `T11/charts/`.
- `T11/local/backend-{1,2}/`: `rest-c{10,50}.jsonl` (phiên 2) và `*.first.jsonl` (phiên 1), `wb-latency.jsonl`, `wb-concurrent.jsonl`, `wb-concurrent.before-fix.jsonl` (bản script lỗi), `docker-stats.csv`, `upstream-*.txt` (đếm upstream từ log Nginx), `meta-*.json`, `exit-codes.txt`.
- Dữ liệu báo cáo không cần khóa hoặc token. IP trong bảng phân tích STUN được rút gọn, một số tệp bộ đếm vẫn có IP máy. Rà soát trước khi chia sẻ dữ liệu công khai.
- `T11/sfu/<kịch bản>/r<k>/` chứa `lk.txt` (kèm `[churnK]` ở B4), `sfu.csv`, `app.csv` và `meta.txt`. Lượt thử 1+1 trong `smoke/` được loại khỏi bảng. Xem `counters-B1-n20.txt` và `stun-analysis.txt` cho mục 4.3.
