
### 1. Đăng ký, OTP, đăng nhập (41/41)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Đăng ký: email sai định dạng → 400 |  |
| Đạt | Đăng ký: số điện thoại sai → 400 |  |
| Đạt | Đăng ký: mật khẩu không có số → 400 |  |
| Đạt | Đăng ký: mật khẩu quá ngắn → 400 |  |
| Đạt | Đăng ký: họ tên có số → 400 |  |
| Đạt | Đăng ký: email đã tồn tại → 409/400 |  |
| Đạt | Đăng ký: SĐT đã tồn tại → 409/400 |  |
| Đạt | Đăng ký B (chủ đồ): gửi OTP |  |
| Đạt | Đăng ký B (chủ đồ): OTP sai → 400 |  |
| Đạt | Đăng ký B (chủ đồ): gửi lại OTP trước 60s → 429 |  |
| Đạt | Đăng ký B (chủ đồ): OTP đúng → tạo tài khoản |  |
| Đạt | Đăng ký B (chủ đồ): dùng lại OTP đã dùng → lỗi |  |
| Đạt | Đăng ký QA admin: gửi OTP |  |
| Đạt | Đăng ký QA admin: OTP sai → 400 |  |
| Đạt | Đăng ký QA admin: gửi lại OTP trước 60s → 429 |  |
| Đạt | Đăng ký QA admin: OTP đúng → tạo tài khoản |  |
| Đạt | Đăng ký QA admin: dùng lại OTP đã dùng → lỗi |  |
| Đạt | Chuẩn bị: nâng QA admin lên role ADMIN trong DB |  |
| Đạt | Đăng nhập: bỏ trống → 400 |  |
| Đạt | Đăng nhập: tài khoản không tồn tại → 401 |  |
| Đạt | Đăng nhập: sai mật khẩu → 401 |  |
| Đạt | Đăng nhập A bằng SĐT |  |
| Đạt | Đăng nhập B bằng email viết HOA (không phân biệt hoa thường) |  |
| Đạt | Đăng nhập QA admin |  |
| Đạt | Token admin mang role ADMIN |  |
| Đạt | Đăng nhập trả access + refresh token |  |
| Đạt | Gọi API cần đăng nhập không có token → 401 |  |
| Đạt | Token giả → 401 |  |
| Đạt | Làm mới token bằng refresh token |  |
| Đạt | Dùng lại refresh token cũ sau khi xoay vòng → bị từ chối |  |
| Đạt | Đăng xuất |  |
| Đạt | Refresh token sau khi đăng xuất → bị từ chối |  |
| Đạt | Quên mật khẩu với email chưa đăng ký: không lộ email có tồn tại hay không (200) hoặc 404 rõ ràng |  |
| Đạt | Quên mật khẩu B: gửi mã |  |
| Đạt | Quên mật khẩu: mã sai → 400 |  |
| Đạt | Quên mật khẩu: mã đúng → resetToken |  |
| Đạt | Đặt lại mật khẩu yếu → 400 |  |
| Đạt | Đặt lại mật khẩu (giữ nguyên mật khẩu B) → 200 hoặc từ chối trùng mật khẩu cũ |  |
| Đạt | B vẫn đăng nhập được sau luồng quên mật khẩu |  |
| Đạt | Sai mật khẩu nhiều lần: thông báo đếm lùi số lần thử |  |
| Đạt | Đăng nhập đúng sau vài lần sai (chưa tới ngưỡng khoá) |  |

### 2. Hồ sơ, địa chỉ, ảnh đại diện (26/26)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Ngày sinh ở tương lai → 400 |  |
| Đạt | Ngày sinh trước 1900 → 400 |  |
| Đạt | Ngày sinh không có thật (30/02) → 400 |  |
| Đạt | Giới thiệu > 200 ký tự → 400 |  |
| Đạt | Sửa trường ngoài danh sách cho phép (email) → 400 |  |
| Đạt | Tự nâng role qua PATCH profile → 400 |  |
| Đạt | Giới tính không hợp lệ → 400 |  |
| Đạt | Sửa giới tính, xoá giới thiệu bằng chuỗi rỗng |  |
| Đạt | Hồ sơ phản ánh thay đổi (gender=female, bio=null) |  |
| Đạt | Hồ sơ không lộ passwordHash |  |
| Đạt | Ảnh đại diện: file giả đuôi .png → 400 |  |
| Đạt | Ảnh đại diện: SVG → 400 |  |
| Đạt | Ảnh đại diện: > 5 MB → 400 |  |
| Đạt | Ảnh đại diện: PNG hợp lệ |  |
| Đạt | Địa chỉ: SĐT sai → 400 |  |
| Đạt | Địa chỉ: tên người nhận 1 ký tự → 400 |  |
| Đạt | Địa chỉ: số nhà < 3 ký tự → 400 |  |
| Đạt | Địa chỉ: thiếu tỉnh → 400 |  |
| Đạt | Thêm địa chỉ thứ 2 làm mặc định |  |
| Đạt | Chỉ có đúng 1 địa chỉ mặc định, và là địa chỉ mới |  |
| Đạt | Sửa địa chỉ của người khác → 404 |  |
| Đạt | Xoá địa chỉ của người khác → 404 |  |
| Đạt | Xoá địa chỉ mặc định |  |
| Đạt | Xoá địa chỉ mặc định → địa chỉ cũ nhất còn lại thành mặc định |  |
| Đạt | Sửa địa chỉ đã xoá → 404 |  |
| Đạt | B thêm địa chỉ (dùng cho luồng bán/thuê) |  |

### 3. Phân quyền (7/7)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | User gọi API admin (/admin/users) → 403 |  |
| Đạt | User gọi API admin (/admin/toys) → 403 |  |
| Đạt | User tự cộng tiền ví qua API admin → 403 |  |
| Đạt | User xem hàng đợi CCCD → 403 |  |
| Đạt | Admin gọi API chỉ dành cho user (profile) → 403 |  |
| Đạt | Admin gọi ví cá nhân → 403 |  |
| Đạt | Admin xem danh sách tài khoản |  |

### 4. Xác minh danh tính (CCCD) (23/23)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | CCCD: số CCCD 5 chữ số → 400 |  |
| Đạt | CCCD: SĐT không phải di động VN → 400 |  |
| Đạt | CCCD: thiếu ảnh chân dung → 400 |  |
| Đạt | CCCD: ảnh mặt trước là SVG → 400 |  |
| Đạt | CCCD: ảnh giả mạo đuôi .png → 400 |  |
| Đạt | CCCD: B nộp hồ sơ hợp lệ |  |
| Đạt | CCCD: nộp lần 2 khi đang chờ duyệt → 409 |  |
| Đạt | CCCD: trạng thái mới nhất = pending và không lộ URL ảnh | Trả link ký tạm thời cho chính chủ khi đang chờ duyệt (đúng ý đồ); tài liệu API ghi "không lộ URL" là lệch |
| Đạt | Hồ sơ B: verificationStatus = pending |  |
| Đạt | Admin xem hàng đợi CCCD |  |
| Đạt | Admin xem chi tiết hồ sơ (link ảnh ký tạm thời) |  |
| Đạt | Chi tiết hồ sơ có URL ảnh có hạn |  |
| Đạt | Admin từ chối không có lý do → 400 |  |
| Đạt | Admin từ chối hồ sơ B kèm lý do |  |
| Đạt | Duyệt lại hồ sơ đã bị từ chối → 409 |  |
| Đạt | B thấy trạng thái rejected kèm lý do |  |
| Đạt | B nhận thông báo bị từ chối CCCD |  |
| Đạt | B nộp lại hồ sơ sau khi bị từ chối |  |
| Đạt | A nộp số CCCD trùng với B: được nộp, bị chặn khi duyệt | Nhận hồ sơ, nhưng chặn ở bước admin duyệt (409 ID_CARD_ALREADY_VERIFIED) – xem 4b |
| Đạt | Admin duyệt hồ sơ B |  |
| Đạt | Duyệt lại lần 2 → 409 |  |
| Đạt | Hồ sơ B: verificationStatus = verified |  |
| Đạt | Tài khoản đã xác minh nộp lại CCCD → bị chặn |  |

### 4b. CCCD trùng số (GB-01, chặn lúc duyệt) (5/5)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Admin duyệt hồ sơ A dùng số CCCD đã xác minh cho B → 409 |  |
| Đạt | Thông báo 409 không lộ số CCCD |  |
| Đạt | Sau 409, hồ sơ A quay về pending |  |
| Đạt | Admin từ chối hồ sơ trùng số của A |  |
| Đạt | A vẫn chưa xác minh (rejected) |  |

### 5. Đăng tin cho thuê / bán và kiểm duyệt (60/62)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | A chưa xác minh đăng tin → 403 |  |
| Đạt | Admin đăng tin → 403 |  |
| Đạt | Không đăng nhập đăng tin → 401 |  |
| Đạt | Tin thuê 2 ảnh (< 3) → 400 |  |
| Đạt | Tin thuê 9 ảnh (> 8) → 400 |  |
| Đạt | Tin bán 3 ảnh (< 4) → 400 |  |
| Đạt | Ảnh giả mạo → 400 |  |
| Đạt | Ảnh > 5 MB → 400 |  |
| Đạt | Thiếu cam kết an toàn → 400 |  |
| Đạt | Cam kết an toàn = "on" → 400 |  |
| Đạt | Mô tả chứa SĐT → 400 |  |
| Đạt | Tên chứa link → 400 |  |
| Đạt | Mô tả chứa email → 400 |  |
| Đạt | Mô tả < 50 ký tự → 400 |  |
| Đạt | Tên > 100 ký tự → 400 |  |
| Đạt | Giá thuê 4.000đ/ngày (< 5.000) → 400 |  |
| Đạt | Tiền cọc < giá 1 ngày → 400 |  |
| Đạt | Giá thuê lẻ (30000.5) → 400 |  |
| Đạt | Giá bán 9.000đ (< 10.000) → 400 |  |
| Đạt | Tin bán kèm tiền cọc → 400 |  |
| Đạt | Danh mục không tồn tại → 400 |  |
| Đạt | Độ tuổi min > max → 400 |  |
| Đạt | Tự gửi status=active khi đăng → 400 |  |
| **Lỗi** | Tình trạng (condition) ngoài danh sách chuẩn → nên bị từ chối | 201: server nhận condition tuỳ ý |
| Đạt | B đăng tin cho thuê hợp lệ (pending) |  |
| Đạt | Tin mới ở trạng thái pending |  |
| Đạt | B đăng tin bán hợp lệ (pending) |  |
| Đạt | Tin pending không xem được công khai → 404 |  |
| Đạt | Ẩn tin đang chờ duyệt → 409 |  |
| Đạt | Người khác sửa tin của B → 403/404 |  |
| Đạt | Người khác xoá tin của B → 403/404 |  |
| Đạt | B xoá tin của mình |  |
| Đạt | Danh sách tin của B có các tin pending |  |
| Đạt | Lọc trạng thái không hợp lệ → 400 |  |
| Đạt | Admin xem hàng đợi duyệt tin |  |
| Đạt | Admin xem chi tiết tin chờ duyệt |  |
| Đạt | Duyệt tin thiếu 1 mục kiểm tra an toàn → 400 |  |
| Đạt | Duyệt với expectedUpdatedAt cũ (tin đã đổi) → 409 |  |
| Đạt | Admin duyệt tin cho thuê |  |
| Đạt | Admin duyệt thêm tin phụ |  |
| Đạt | Admin duyệt thêm tin phụ |  |
| Đạt | Tin đã duyệt xem được công khai |  |
| Đạt | Thông tin chủ đồ công khai chỉ có id + tên |  |
| Đạt | Từ chối tin không có lý do → 400 |  |
| Đạt | Admin từ chối tin bán kèm lý do |  |
| Đạt | B nhận thông báo tin bị từ chối |  |
| Đạt | Hiện lại tin bị từ chối → 409 |  |
| Đạt | B sửa tin bị từ chối → gửi duyệt lại |  |
| Đạt | Tin bị từ chối sau khi sửa quay về pending |  |
| Đạt | Admin duyệt tin bán sau khi sửa |  |
| Đạt | Đổi loại tin sau khi đã duyệt → 400 |  |
| Đạt | B ẩn tin đang hiển thị |  |
| Đạt | Tin đã ẩn không xem được công khai → 404 |  |
| **Lỗi** | Ẩn lại tin đã ẩn → 409 | 200 |
| Đạt | B hiện lại tin (chưa sửa → active ngay) |  |
| Đạt | Tin hiện lại xem được công khai |  |
| Đạt | Hiện tin đang hiển thị → 409 |  |
| Đạt | Tìm kiếm: minPrice không phải số → 400 |  |
| Đạt | Tìm kiếm: sort=distance thiếu toạ độ → 400 |  |
| Đạt | Lịch trống: khoảng ngày trong quá khứ → 400 |  |
| Đạt | Chi tiết toy id sai định dạng → 400/404 |  |
| Đạt | Trang chủ (showcase) có tin cho thuê mới duyệt |  |

### 6. Ví: admin cộng tiền (5/6)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Cộng tiền 0đ → 400 |  |
| Đạt | Cộng tiền âm → 400 |  |
| Đạt | Cộng tiền số lẻ → 400 |  |
| Đạt | Cộng tiền > 100 triệu → 400 |  |
| Đạt | Cộng tiền cho user không tồn tại → 404 |  |
| **Lỗi** | Cộng tiền cho tài khoản admin → bị từ chối | 201 undefined |

### 7. Mua bán (BF-03) (20/22)

| | Kịch bản | Ghi chú |
|---|---|---|
| **Lỗi** | [L1] A (chưa xác minh CCCD) đã đặt mua thành công tin bán của B → lỗi: phải bị chặn USER_NOT_VERIFIED | POST /purchase-orders/buy-now trả 201, đơn PO261126-DMR87 |
| Đạt | Đơn mua: tổng = 150.000 + 30.000 phí giao |  |
| Đạt | Ví A bị trừ đúng tổng thanh toán (tiền vào ký quỹ) |  |
| Đạt | Món đã có người mua → không còn hiển thị công khai |  |
| Đạt | Mua lại món đã bán → 409 |  |
| Đạt | Người mua xem chi tiết đơn |  |
| Đạt | Người bán xem chi tiết đơn |  |
| Đạt | Đơn xuất hiện trong "Đơn bán" của B |  |
| Đạt | Đơn xuất hiện trong "Đơn mua" của A |  |
| Đạt | Người mua xác nhận nhận hàng khi chưa giao → 409 | Bị chặn đúng nhưng trả 400 INVALID_ORDER_STATUS (luồng thuê dùng 409) |
| Đạt | Người mua bấm "đã giao" → 403/404 |  |
| Đạt | Người bán giao hàng thiếu đơn vị vận chuyển → 400 |  |
| Đạt | Ảnh đóng gói URL sai → 400 |  |
| Đạt | Người bán xác nhận đã giao (GHN, mã vận đơn) |  |
| **Lỗi** | Ảnh đóng gói trỏ tới URL ngoài Cloudinary của hệ thống → nên bị từ chối | server nhận URL ảnh bất kỳ (https://example.com/...) |
| Đạt | Giao hàng lần 2 → 409 | Bị chặn đúng nhưng trả 400 INVALID_ORDER_STATUS (luồng thuê dùng 409) |
| Đạt | Người bán tự xác nhận "đã nhận hàng" → 403/404 |  |
| Đạt | Người mua xác nhận đã nhận hàng → hoàn tất |  |
| Đạt | Đơn mua chuyển COMPLETED |  |
| Đạt | Người bán nhận tiền = tổng - phí nền tảng |  |
| Đạt | Xác nhận nhận hàng lần 2 → 409 | Bị chặn đúng nhưng trả 400 INVALID_ORDER_STATUS (luồng thuê dùng 409) |
| Đạt | Tin của B chuyển sang "Đã bán" |  |

### 8. Xác minh CCCD cho A (1/1)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | A đã xác minh |  |

### 9. Thuê đồ chơi (BF-02) – báo giá và tạo yêu cầu (18/18)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Báo giá: ngày nhận trong quá khứ → 400 |  |
| Đạt | Báo giá: ngày trả trước ngày nhận → 400 |  |
| Đạt | Báo giá: ngày sai định dạng → 400 |  |
| Đạt | Báo giá: đồ chơi không tồn tại → 404 |  |
| Đạt | Báo giá thuê cho tin bán → 404 |  |
| Đạt | Báo giá 3 ngày |  |
| Đạt | Báo giá: 3 ngày × 30.000 = 90.000, cọc 150.000, tổng 240.000 |  |
| Đạt | B thuê đồ của chính mình → 403 |  |
| Đạt | Admin tạo đơn thuê → 403 |  |
| Đạt | A gửi yêu cầu thuê R1 |  |
| Đạt | R1 ở trạng thái PENDING, có hạn chủ đồ phản hồi |  |
| Đạt | Yêu cầu trùng lịch với R1 → 409 |  |
| Đạt | Lịch trống hiển thị khoảng R1 đã giữ |  |
| Đạt | Người thuê tự chấp nhận yêu cầu → 403 |  |
| Đạt | Thanh toán khi chủ đồ chưa chấp nhận → 409 |  |
| Đạt | Từ chối không có lý do → 400 |  |
| Đạt | B từ chối R1 kèm lý do |  |
| Đạt | Chấp nhận đơn đã từ chối → 409 |  |

### 10. Thuê đồ chơi – luồng đầy đủ đến hoàn cọc (GOOD) (26/27)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Sau khi R1 bị từ chối, lịch được trả lại: A tạo R2 cùng ngày |  |
| Đạt | B thấy R2 trong danh sách chờ duyệt |  |
| **Lỗi** | Chủ đồ xem được thông tin uy tín người thuê | {"fullName":"QA Tester ToyFlow","avatar":"https://res.cloudinary.com/mhxted5w/image/upload/v1795680266/toyflow/avatars/txdzyx0wlqwkqydiqh0k.png","verified":true |
| Đạt | Danh sách đơn: role không hợp lệ → 400 |  |
| Đạt | B chấp nhận R2 |  |
| Đạt | R2 ACCEPTED với hạn thanh toán |  |
| Đạt | Chủ đồ bấm thanh toán → 403 |  |
| Đạt | A thanh toán R2 từ ví (tiền vào ký quỹ) |  |
| Đạt | Ví A bị trừ đúng 240.000 |  |
| Đạt | Thanh toán lần 2 → 409 |  |
| Đạt | Giao đồ không có ảnh → 400 |  |
| Đạt | Giao đồ 11 ảnh → 400 |  |
| Đạt | Người thuê bấm giao đồ → 403 |  |
| Đạt | Trả đồ khi chưa nhận → 409 |  |
| Đạt | B giao đồ kèm 2 ảnh (SHIPPING) |  |
| Đạt | Nhận đồ không có ảnh → 400 |  |
| Đạt | A nhận đồ kèm ảnh (IN_USE) |  |
| Đạt | Trả đồ ghi chú > 500 ký tự → 400 |  |
| Đạt | A trả đồ (RETURNING) |  |
| Đạt | Trả đúng hạn: không phí trễ |  |
| Đạt | Người thuê tự tất toán → 403 |  |
| Đạt | Tất toán kết quả không hợp lệ → 400 |  |
| Đạt | B tất toán GOOD (COMPLETED) |  |
| Đạt | Hoàn cọc 150.000 về ví A |  |
| Đạt | B nhận tiền thuê trừ phí nền tảng (90.000 - 9000) |  |
| Đạt | Lịch sử trạng thái đủ các bước |  |
| Đạt | Tất toán lần 2 → 409 |  |

### 11. Thuê – báo hư hỏng và tranh chấp (UC11, UC19) (6/6)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | A thuê R3 (cọc 600.000) |  |
| Đạt | R3 đi tới bước trả đồ |  |
| Đạt | Báo hư hỏng mô tả < 10 ký tự → 400 |  |
| Đạt | Báo hư hỏng không có ảnh bằng chứng → 400 |  |
| Đạt | B báo hư hỏng kèm 2 ảnh → DISPUTING |  |
| Đạt | R3 chuyển DISPUTING, tiền vẫn giữ trong ký quỹ |  |

### 11b. Tranh chấp – phân xử của admin (14/14)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Admin thấy tranh chấp của R3 trong danh sách mở |  |
| Đạt | Số tiền bị đóng băng = R + D = 700.000 |  |
| Đạt | Admin xem chi tiết tranh chấp |  |
| Đạt | Chi tiết có ảnh giao/nhận/trả và bằng chứng hư hỏng |  |
| Đạt | Tranh chấp không tồn tại → 404 |  |
| Đạt | Phân xử khi chưa hết hạn phản hồi 72h → 409 |  |
| Đạt | Giả lập hết 72h (sửa timer.dueAt của tranh chấp QA trong DB) |  |
| Đạt | Admin phân xử: người thuê có lỗi, bồi thường 50% cọc |  |
| Đạt | R3 COMPLETED sau phân xử |  |
| Đạt | A nhận lại cọc trừ bồi thường: 600.000 - 300.000 = 300.000 |  |
| Đạt | B nhận 100.000 - phí 10000 + 300.000 bồi thường |  |
| Đạt | Phân xử lần 2 → 409 DISPUTE_ALREADY_RESOLVED |  |
| Đạt | A nhận thông báo kết quả tranh chấp |  |
| Đạt | Tranh chấp chuyển sang danh sách đã giải quyết |  |

### 12. Quyên góp cho cá nhân (BF-04) (31/31)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Tin tặng 2 ảnh (< 3) → 400 |  |
| Đạt | Tin tặng có SĐT trong mô tả → 400 |  |
| Đạt | Ghi chú cho tổ chức nhưng không chọn tổ chức → 400 |  |
| Đạt | Chọn tổ chức nhưng thiếu cách bàn giao → 400 |  |
| Đạt | Tổ chức không tồn tại → 404 |  |
| Đạt | B đăng tin tặng (pending) |  |
| Đạt | Tin tặng: giá = 0, listingType donate |  |
| Đạt | Xin nhận tin tặng chưa được duyệt → bị chặn |  |
| Đạt | Admin duyệt tin tặng |  |
| Đạt | B xin nhận đồ của chính mình → bị chặn |  |
| Đạt | Lời nhắn > 1000 ký tự → 400 |  |
| Đạt | A gửi yêu cầu xin nhận |  |
| Đạt | Gửi yêu cầu lần 2 cho cùng món → 409 |  |
| Đạt | B thấy yêu cầu của A trong "yêu cầu đến" |  |
| Đạt | A thấy yêu cầu trong "yêu cầu của tôi" |  |
| Đạt | Người xin tự chấp nhận yêu cầu → 403/404 |  |
| Đạt | B chấp nhận yêu cầu của A |  |
| Đạt | Chấp nhận lần 2 → 409 |  |
| Đạt | Người tặng dùng ảnh do người khác tải lên → bị từ chối |  |
| Đạt | Ảnh bàn giao không đúng thư mục HANDOVER → 400 |  |
| Đạt | Mã vận đơn khi tự mang đến → 400 |  |
| Đạt | B bàn giao qua vận chuyển kèm ảnh |  |
| Đạt | Người tặng tự xác nhận đã nhận → 403/404 |  |
| Đạt | A xác nhận đã nhận đồ |  |
| Đạt | Yêu cầu quyên góp hoàn tất |  |
| Đạt | Hiện lại tin tặng đã trao → 409 TOY_DONATED |  |
| Đạt | Từ chối yêu cầu không có lý do → 400 |  |
| Đạt | B từ chối yêu cầu kèm lý do |  |
| Đạt | Huỷ yêu cầu đã bị từ chối → 409 |  |
| Đạt | Sau khi bị từ chối, A có thể gửi yêu cầu mới |  |
| Đạt | A tự huỷ yêu cầu đang chờ |  |

### 13. Quyên góp cho tổ chức (UC33) (4/4)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | B đăng tin tặng kèm tổ chức nhận |  |
| Đạt | Tin có donationTarget = tổ chức |  |
| Đạt | Admin duyệt tin tặng tổ chức |  |
| Đạt | A (đã xác minh) đăng tin tặng tổ chức bằng vận chuyển |  |

### 13b. Quyên góp cho tổ chức – xử lý của admin (6/6)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Duyệt tin → tự tạo yêu cầu Pending tới tổ chức (decider ADMIN, ghi chú người tặng) |  |
| Đạt | Hồ sơ người tặng B đếm 1 món đã trao (completedDonations) |  |
| Đạt | Người tặng tự chấp nhận yêu cầu tới tổ chức → bị chặn (admin quyết định) |  |
| Đạt | Admin (thay tổ chức) chấp nhận |  |
| Đạt | B mang đồ đến điểm nhận của tổ chức |  |
| Đạt | Admin xác nhận đã nhận thiếu người xác nhận/kênh → 422 |  |

### 13c. Quyên góp cho tổ chức – admin xác nhận đã nhận (2/2)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Admin xác nhận tổ chức đã nhận (kèm ảnh, người xác nhận, kênh điện thoại) |  |
| Đạt | Yêu cầu tới tổ chức hoàn tất |  |

### 14. Rút tiền (18/18)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Rút dưới mức tối thiểu → 400 |  |
| Đạt | Rút số lẻ → 400 |  |
| Đạt | Số tài khoản có chữ → 400 |  |
| Đạt | Tên chủ tài khoản 1 ký tự → 400 |  |
| Đạt | Rút vượt số dư khả dụng → bị từ chối |  |
| Đạt | Lệnh rút 100.000 đang chờ được tạm giữ trong ví |  |
| Đạt | Tạo lệnh rút thứ 2 khi lệnh trước đang chờ → 409 |  |
| Đạt | User tự duyệt lệnh rút → 403 |  |
| Đạt | Mã lệnh rút sai → 400 |  |
| Đạt | Trạng thái xử lý không hợp lệ → 400 |  |
| Đạt | Admin xử lý lệnh rút 1 với status approved (= đã chuyển khoản) |  |
| Đạt | Sau khi duyệt: tiền tạm giữ được giải phóng (đã chi trả) |  |
| Đạt | Xử lý lại lệnh đã chi trả → 409 |  |
| Đạt | B tạo lệnh rút 50.000 sau khi lệnh trước hoàn tất |  |
| Đạt | Từ chối lệnh rút không có lý do → nên yêu cầu ghi chú |  |
| Đạt | Admin từ chối lệnh rút 2 kèm ghi chú |  |
| Đạt | Sau hoàn tất lệnh 1 + từ chối lệnh 2: số dư khả dụng không đổi, không còn tạm giữ |  |
| Đạt | Xử lý lại lệnh đã hoàn tất → 409 |  |

### 15. Chat (12/12)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | A mở chat với chủ đồ về tin cho thuê |  |
| Đạt | Chủ đồ mở chat về tin của chính mình → bị chặn |  |
| Đạt | Gửi tin nhắn rỗng → 400 |  |
| Đạt | Tin nhắn quá dài → 400 |  |
| Đạt | A gửi tin nhắn có SĐT + email |  |
| Đạt | SĐT và email trong chat bị che (***) |  |
| Đạt | B có tin chưa đọc |  |
| Đạt | B đọc tin nhắn |  |
| Đạt | B đánh dấu đã đọc |  |
| Đạt | B trả lời |  |
| Đạt | Admin không đọc được chat riêng qua API người dùng |  |
| Đạt | Mở chat theo đơn thuê R2 |  |

### 16. Báo cáo vi phạm (13/13)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Báo cáo unsafe_toy thiếu danh sách vấn đề → 400 |  |
| Đạt | Mô tả báo cáo < 10 ký tự → 400 |  |
| Đạt | Báo cáo tin của chính mình → bị chặn |  |
| Đạt | A báo cáo tin không an toàn |  |
| Đạt | Báo cáo trùng khi báo cáo trước còn chờ → 409 |  |
| Đạt | B báo cáo tài khoản A |  |
| Đạt | Báo cáo tin nhắn do chính mình gửi → bị chặn |  |
| Đạt | Admin thấy báo cáo, unsafe_toy đứng đầu |  |
| Đạt | Xử lý báo cáo ghi chú < 5 ký tự → 400 |  |
| Đạt | Khoá tài khoản từ báo cáo nhưng thiếu thời hạn → 400 |  |
| Đạt | Admin bác bỏ báo cáo tin |  |
| Đạt | Xử lý lại báo cáo đã xong → 409 |  |
| Đạt | Admin cảnh cáo A từ báo cáo của B |  |

### 17. Khoá / mở khoá tài khoản (UC29) (11/11)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | Khoá tài khoản lý do < 20 ký tự → 400 |  |
| Đạt | Khoá với thời hạn không hợp lệ → 400 |  |
| Đạt | Admin khoá chính mình → bị chặn |  |
| Đạt | Admin khoá B 7 ngày (hoặc bị chặn vì B còn đơn dở dang) |  |
| Đạt | Token của B mất hiệu lực ngay khi bị khoá → 401 |  |
| Đạt | B đăng nhập khi bị khoá → bị chặn, có lý do |  |
| Đạt | Tin của tài khoản bị khoá bị ẩn khỏi sàn |  |
| Đạt | Admin mở khoá B |  |
| Đạt | B đăng nhập lại được sau khi mở khoá |  |
| Đạt | Tin của B hiển thị lại sau khi mở khoá |  |
| Đạt | Mở khoá tài khoản không bị khoá → 409 |  |

### 18. Thông báo, nhật ký admin, mua hàng bổ sung (12/12)

| | Kịch bản | Ghi chú |
|---|---|---|
| Đạt | A có thông báo chưa đọc |  |
| Đạt | Đánh dấu đã đọc thông báo của người khác → 404 |  |
| Đạt | A đánh dấu đã đọc 1 thông báo |  |
| Đạt | A đánh dấu đã đọc tất cả |  |
| Đạt | Số thông báo chưa đọc về 0 |  |
| Đạt | Xem cài đặt thông báo |  |
| Đạt | Admin xem nhật ký thao tác |  |
| Đạt | Nhật ký có thao tác của QA admin (duyệt/khoá/cộng tiền) |  |
| Đạt | User xem nhật ký admin → 403 |  |
| Đạt | Báo giá mua tự đến lấy: phí giao 0 |  |
| Đạt | B tự mua tin của mình → 400 |  |
| Đạt | Sau lỗi tự mua, món đồ vẫn mở bán (khoá được hoàn tác) |  |
