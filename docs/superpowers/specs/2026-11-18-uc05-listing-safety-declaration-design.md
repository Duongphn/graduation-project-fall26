# UC05 – Khai báo an toàn khi đăng tin, chặn SĐT/link, số ảnh 3–8

Ngày: 2026-11-18 · Nhánh: `UC5` · Kích thước: thay đổi nhỏ (theo phần đăng tin UC04 trong tài liệu use case)

## Mục đích

Người đăng tin cho thuê hoặc bán phải tự cam kết đồ chơi an toàn trước khi gửi tin đi duyệt, để họ chịu trách nhiệm về món đồ mình đăng. Hệ thống lưu lại thời điểm cam kết, để sau này chứng minh được người đăng đã cam kết.

## Hiện trạng

- Chặn SĐT, email, link trong tên và mô tả: **đã có** ở form (`toy-listing-schema.ts`) và ở server (`assertNoContactDetails`), cả khi tạo lẫn khi sửa. Task này không đổi gì phần đó.
- Số ảnh: tin thuê cần 3–8 ảnh, tin bán cần 4–8 ảnh (`LISTING_PHOTO_LIMITS` ở cả server và frontend).
- Khai báo an toàn: tin thuê/bán **chưa có**. Bảng kiểm `moderation.safetyChecklist` là của Admin khi duyệt (UC27), còn bảng kiểm ở form quyên góp chỉ kiểm tra ở frontend.

## Mục tiêu

1. Form đăng/sửa tin thuê và bán có mục "Cam kết an toàn" gồm các ô tick bắt buộc. Chưa tick đủ thì không gửi được.
2. Server từ chối tin thuê/bán thiếu cam kết và lưu thời điểm cam kết vào tin.
3. Tin bán cần tối thiểu 3 ảnh (giống tin thuê): cả hai loại tin đều cần 3–8 ảnh.

## Ngoài phạm vi

- Không hiện cam kết cho Admin trên màn duyệt tin, không lưu từng mục đã tick.
- Không đổi bài quyên góp (`donate`): bài quyên góp có bảng kiểm riêng, giới hạn ảnh 3–10 giữ nguyên.
- Không chuyển đổi dữ liệu cho các tin đã có: tin cũ không có `safetyDeclaredAt`, và chỉ có trường này khi được sửa lại.

## Các cách đã xét

| Cách | Mô tả | Đánh đổi |
|---|---|---|
| A | Chỉ thêm ô tick bắt buộc ở frontend | Nhanh nhất, nhưng không có lưu vết và gọi API trực tiếp thì bỏ qua được |
| **B (đã chọn)** | Ô tick ở frontend, server bắt buộc cờ cam kết và lưu `safetyDeclaredAt` | Thêm một trường, một hàm kiểm tra và test; mỗi lần gửi tin đều có lưu vết |
| C | Như B, lưu thêm từng mục và hiện cho Admin | Phải sửa thêm màn duyệt tin và mapper; vượt quá mục đích "người đăng có trách nhiệm" |

Người dùng chọn B.

## Thiết kế

### Frontend (`frontend/src/features/toy-listings`)

- Trong `toy-listing-schema.ts`, thêm hằng `LISTING_SAFETY_COMMITMENTS` (key, tiêu đề, gợi ý) và trường `safety` (object boolean) vào schema form. Thêm `.refine`: mọi mục phải là `true`, kèm thông báo "Vui lòng xác nhận đủ các cam kết an toàn."
- Component mới `listing-safety-section.tsx`: danh sách checkbox kèm bộ đếm `x/5`, đặt ngay trước panel đăng tin. Phong cách giống `donation-safety-section.tsx`.
- Mặc định mọi ô đều chưa tick, kể cả khi sửa tin, vì mỗi lần sửa thì tin quay về Chờ duyệt nên phải cam kết lại.
- `toy-listing-api.ts`: `appendListingFields` gửi thêm `safetyDeclaration=true`.
- `LISTING_PHOTO_LIMITS.sell.min` đổi từ 4 thành 3.

Các mục cam kết đề xuất (builder có thể chỉnh câu chữ):
1. Không có cạnh sắc, mảnh vỡ, nứt có thể gây thương tích.
2. Độ tuổi khai báo phù hợp với các chi tiết nhỏ (nguy cơ hóc với trẻ dưới 3 tuổi).
3. Pin (nếu có) không phồng, không rò rỉ; nắp pin được vặn chặt.
4. Không thuộc danh mục bị cấm hoặc bị thu hồi; đã được vệ sinh sạch sẽ.
5. Ảnh và mô tả đúng hiện trạng, không che giấu lỗi.

### Server (`server/src`)

- `models/toy.model.ts` và `IToy`: thêm `safetyDeclaredAt?: Date` (không bắt buộc ở schema, vì có tin cũ và bài quyên góp).
- `validations/toy-listing.validation.ts`:
  - Hàm `parseSafetyDeclaration(raw)` nhận `true` hoặc `"true"`.
  - `assertSafetyDeclared(listingType, declared)`: với `rent`/`sell` thiếu cam kết thì ném `400 SAFETY_DECLARATION_REQUIRED`, `details.field = 'safetyDeclaration'`, thông báo "Vui lòng xác nhận cam kết an toàn trước khi đăng tin."
  - Input của create và update có thêm `safetyDeclaration?: boolean`.
  - `LISTING_PHOTO_LIMITS.sell.min` đổi thành 3. Cảnh báo `TOO_FEW_PHOTOS` của Admin dùng chung hằng này nên tự khớp theo.
- `services/toy-listing.service.ts`:
  - `create`: kiểm tra cam kết cùng chỗ với các rule khác, trước khi tải ảnh lên; lưu `safetyDeclaredAt: new Date()`.
  - `update` cho tin thuê/bán: cũng bắt buộc cam kết (kiểm tra trước khi tải ảnh) và ghi lại `safetyDeclaredAt`. Bài quyên góp sửa qua route này thì bỏ qua bước kiểm tra.
- DTO trả về có thêm `safetyDeclaredAt` (nếu có).
- Cập nhật `server/docs/api/toys.md` và openapi của route listings: trường `safetyDeclaration`, mã lỗi mới, tin bán 3–8 ảnh.

### Test

- Server: tạo/sửa tin thuê và tin bán khi thiếu cam kết thì nhận 400 `SAFETY_DECLARATION_REQUIRED` và không tải ảnh nào lên; có cam kết thì lưu `safetyDeclaredAt`; tin bán 3 ảnh được nhận, 2 ảnh bị từ chối. Sửa các test hiện tại đang dựa vào mốc 4 ảnh hoặc chưa gửi cam kết.
- Frontend: chưa tick đủ thì không submit và hiện lỗi; tick đủ thì `FormData` có `safetyDeclaration`; tin bán 3 ảnh hợp lệ.

## Để builder tự quyết

Câu chữ của các mục cam kết, vị trí chính xác của mục cam kết trong form, và cách báo lỗi `SAFETY_DECLARATION_REQUIRED` từ server lên form (gắn vào mục cam kết).
