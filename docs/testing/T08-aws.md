# T08 — Kiểm thử chức năng RusSra trên AWS

Ngày 19/12/2026, kiểm thử https://russra.duckdns.org. API trả về `datn2627-rtc.duckdns.org` khi cấp quyền vào họp. Đối chiếu mã nguồn `staging-ec2` tại `27918aa`. SSH đến hai EC2 hết thời gian chờ nên chưa đối chiếu trực tiếp bản chạy trên máy chủ và log. Không kiểm thử buổi học trên Render.

## Cách thử

Hai Chrome headless với profile và tài khoản mới độc lập. Một cửa sổ desktop, một cửa sổ có kích thước điện thoại. Mỗi tài khoản thao tác trong một phòng tạo riêng cho lần chạy. Các bước tài khoản, quản lý phòng và S3 dùng fetch trong trình duyệt. Các bước realtime dùng Socket.IO và trang họp Next.js. Camera và microphone được mô phỏng. Một canvas có đồng hồ thay thế nguồn chia sẻ màn hình để tránh truyền nội dung cá nhân.

## Kết quả

Kiểm thử backend tại máy phát triển đạt 512/512 ca trong 26 tệp. Chạy lại từ bản sao riêng với thư viện cài theo `backend/package-lock.json` của `27918aa` cũng đạt 512/512. Các kết quả dưới đây ghi riêng những gì quan sát được qua web AWS.

| Ca | Thao tác | Kết quả quan sát |
|---|---|---|
| 01 | Truy cập web, login, readiness và RTC | HTTP chuyển HTTPS bằng 308, login và RTC trả 200. Mongo và Redis báo up. Webhook thiếu chữ ký trả 401. |
| 02 | Đăng ký, đăng nhập, sửa tên, đổi mật khẩu | Đạt. Đọc lại đúng tên, đăng nhập lại được bằng mật khẩu mới. |
| 03 | Đăng nhập Google | Google chuyển tới màn hình nhập tài khoản. Chưa xác minh phiên sau khi đăng nhập thật. |
| 04 | Upload ảnh đại diện PNG nhỏ trên S3 | Đạt. Tải lại và so sánh trùng từng byte. |
| 05 | Host tạo phòng, người khác gửi yêu cầu, host duyệt | Đạt. Trước duyệt, đọc tin nhắn trả 403. Sau duyệt thành viên đọc được phòng. |
| 06 | Gửi tin nhắn và tìm kiếm | Đạt. Người thứ hai nhận sự kiện chat, đọc lại lịch sử và tìm được nội dung. |
| 07 | Gửi tệp TXT trong chat | Đạt. Upload bằng trình duyệt, xác nhận, gửi tin kèm tệp, người kia tải xuống đúng từng byte. |
| 08 | Mở trang họp trong tab mới | Đạt. Hai phiên riêng đều nhận 200 khi refresh và join. Không bị về login. Mở trực tiếp URL họp ở tab mới, chưa kiểm tra trình chặn popup trên điện thoại thật. |
| 09 | Thông báo bắt đầu học | Đạt. Nhận sự kiện, có số chưa đọc, đánh dấu đọc đưa số chưa đọc về 0. |
| 10 | Giơ tay và thả cảm xúc | Đạt. Hai phía nhận được sự kiện của nhau. |
| 11 | Vẽ, ngắt và nối lại socket, đọc bảng đã lưu | Đạt. Nét hình chữ nhật đến máy bên kia, còn trong snapshot và REST sau khi kết thúc. |
| 12 | Tạo lưu đồ 3 bước bằng AI | Đạt ở mức sự kiện. Máy chủ trả về nodes và edges. Chưa đánh giá bố cục trên màn hình. |
| 13 | Phân quyền kết thúc, lịch sử, rời và giải tán | Đạt. Thành viên kết thúc nhận 403, host kết thúc thành công. Lịch sử ở lần đầu ghi nhận 2 người, 57 giây. Sau rời phòng, thành viên đọc chat bị từ chối. |
| 14 | Đăng xuất và thử refresh lại | Đạt. Refresh trả 401. |
| 15 | Âm thanh và camera | Có dữ liệu audio và khung hình video giải mã ở hai chiều. Chưa kết luận chất lượng âm thanh hay độ mượt. |
| 16 | Micro, camera và chia sẻ | Đổi trạng thái mic và camera thành công. Khi ghim luồng chia sẻ canvas trên máy nhận, bộ đếm khung hình giải mã tăng từ 28 lên 68 trong 5 giây. |
| 17 | F5 trang buổi học trên màn hình 412 × 915 | Refresh và join lần hai cùng trả 200. Bấm "Vào buổi học" ở màn hình xem trước, nhận lại media. Không thấy chuyển về login. |
| 18 | Chọn Thêm → Công cụ → Lưới và xem chia sẻ ở chiều rộng 412 px | Chưa xác nhận. Lần chạy cuối không thu lại được kết quả. Cần thử trên điện thoại thật. |

### Cách đọc kết quả media

Lần đầu script không thu được thống kê từ trang. Sau khi bật theo dõi trang trước khi điều hướng, đọc được số byte âm thanh và số khung hình video giải mã từ getStats. Lần kiểm tra chia sẻ tiếp theo đã giả định độ rộng cố định 640 px. Khi khung hình hiển thị nhỏ, máy nhận chỉ nhận được lớp 320 px. Vì vậy phép đo cuối so sánh số khung hình giải mã ở hai thời điểm.

Trong chế độ tự động trên màn hình nhỏ, video được đo có kích thước hiển thị 0 × 0 và số khung hình camera không tăng trong 4 giây dù số byte âm thanh tăng. Trong `frontend/src/app/globals.css`, media query ở 1020 px ẩn `.video-rail`. `MeetingWorkspace.tsx` bật adaptiveStream. Cần phân biệt video bị ẩn với mất kết nối media. Lần thử ghim dùng thao tác lập trình trên DOM, không chứng minh người dùng bấm được nút đang ẩn.

### Rủi ro cần xử lý tại T09

**Cập nhật sau T08 ngày 19/12/2026** — Đã tách database theo hướng giữ Atlas cho Render và sao chép dữ liệu ứng dụng sang MongoDB riêng trên EC2. Phần dưới mô tả rủi ro và đề xuất ban đầu. Xem [tiến độ T09](../progress.md) để biết kết quả kiểm tra sau chuyển đổi.

Render đã chuyển sang LiveKit Cloud và vẫn dùng chung database MongoDB với AWS theo thông tin chủ dự án. Redis và LiveKit của hai môi trường tách biệt. Nếu truy cập cùng buổi qua backend khác, nhánh tự phục hồi có thể chuyển buổi học thành ENDED do không tìm thấy phòng trên máy media của nó. Job kiểm tra host hết hạn cũng chọn công việc trong cùng collection. Xem `backend/src/modules/meetings/meetings.service.ts` tại startMeeting, joinMeeting, checkHostTimeouts và processHostTimeout.

Trong `livekit-media.adapter.ts`, `getRoomAttendance` trả về `empty: true` khi LiveKit trả lỗi không tìm thấy phòng. Trong `meetings.service.spec.ts`, ca “room LiveKit không còn” xác nhận nhánh join chuyển buổi sang trạng thái kết thúc và trả 409. Chưa cố tình tái hiện xung đột trên dữ liệu chung.

Đề xuất giữ database hiện tại trên AWS và đổi riêng tên database trong `MONGO_URI` của Render, ví dụ `datn_render` trên cùng Atlas cluster nếu tài khoản được cấp quyền. Database mới sẽ trống. Tránh mở cùng buổi ở hai web vẫn chưa loại trừ job nền. Nếu chưa thể tách, cân nhắc tạm dừng Render trong lúc kiểm thử AWS.

Sau khi tách, tạo phòng thử trên AWS và kiểm tra phòng không xuất hiện ở Render. Để chủ phòng thoát trong lúc thành viên còn ở lại, quay lại trước hạn và xác nhận buổi vẫn hoạt động. Lặp lại nhưng chờ quá hạn và xác nhận lịch sử chỉ ghi một lần kết thúc.

### Dữ liệu kiểm thử

Bốn lần chạy dùng các tiền tố `t08_86de09e1`, `t08_4dda6e07`, `t08_c73a4ca2` và `t08_52fd4838`, mỗi lần tối đa hai tài khoản. Ba lần đầu đã xác nhận giải tán phòng và đăng xuất. Chưa xác minh bước dọn phòng lần cuối. Tài khoản, lịch sử và hai đối tượng S3 thử nghiệm (ảnh đại diện, tệp chat) có thể còn lưu. Chưa xóa trực tiếp dữ liệu trong MongoDB hay S3.

### Cần xác nhận thủ công

- Trên điện thoại thật, đăng nhập Google, bấm bắt đầu từ phòng, kiểm tra tab mới và quay lại tab cũ. Thử đổi Wi-Fi sang 4G.
- Hai thiết bị thật xác nhận nghe rõ tiếng, thấy camera chuyển động và đọc được màn hình chia sẻ từ laptop.
- Dùng hộp thư thử do nhóm quản lý để xác nhận link quên mật khẩu, đặt lại và đăng nhập. Không gửi link hoặc mật khẩu qua chat.
- Xác nhận cách trình bày sơ đồ AI, bố cục di động và thao tác vẽ bằng cảm ứng.
