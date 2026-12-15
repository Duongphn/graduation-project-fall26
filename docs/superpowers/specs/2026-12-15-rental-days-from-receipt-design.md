# Thuê theo số ngày, tính từ lúc nhận đồ — Thiết kế

Ngày: 2026-12-15 · Trạng thái: chờ duyệt

## Mục đích

Hiện người thuê chọn khoảng ngày (từ ngày… đến ngày…). Nếu nhận hàng trễ (giao chậm, lý do khác) thì người thuê mất ngày đã trả tiền. Mục tiêu: người thuê trả tiền N ngày thì được dùng đủ N ngày, tính từ ngày thực sự nhận đồ.

## Mục tiêu / Không làm / Thất bại nếu

- **Mục tiêu:** người thuê chỉ chọn số ngày (2 → `maxDays`, mặc định 30). Thời gian thuê bắt đầu ở ngày nhận đồ (người thuê xác nhận, hoặc hệ thống tự xác nhận sau `receiptAutoConfirmHours`).
- **Không làm:** đặt lịch trước cho người thuê kế tiếp; tính theo giờ chính xác; chuyển đổi dữ liệu đơn cũ.
- **Thất bại nếu:** hai đơn còn hoạt động cùng lúc trên một món đồ chơi; người thuê kéo dài thời gian thuê bằng cách không bấm xác nhận nhận hàng (đã được chặn bởi tự xác nhận); đơn cũ đang chạy bị tính sai.

## Cách tiếp cận

- **A. Theo ngày lịch (đã chọn).** Ngày nhận là ngày thứ 1, hạn trả là hết ngày thứ N (giờ VN). Lúc nhận đồ, ghi `period.startDate = ngày nhận (VN)`, `period.endDate = startDate + N − 1`. Dùng lại `rentalEnd`, `computeLateFee`, `returnReminderDue` và phần hiển thị ngày. Đánh đổi: nhận lúc tối muộn vẫn tính trọn ngày đó.
- B. Chính xác theo giờ (nhận + N×24h). Công bằng hơn nhưng phải viết lại phí trễ, nhắc trả, hiển thị. Không chọn.
- Về lịch: đã chọn **không đặt trước** (thay vì giữ lịch kèm vài ngày dự phòng và dời ngày kết thúc), vì ngày kết thúc không biết trước nên lịch không còn hứa được gì.

## Quy tắc nghiệp vụ

1. **Một đơn hoạt động mỗi món.** Món đồ chơi có đơn ở trạng thái không kết thúc (PENDING … DISPUTING) thì không nhận yêu cầu mới. Lỗi 409 với thông báo tiếng Việt kiểu "Đồ chơi đang được thuê, vui lòng quay lại sau". Không còn gợi ý khoảng ngày trống.
2. **Tạo yêu cầu / báo giá:** đầu vào `{ toyId, days }`. Giá = `days × dailyRate` như hiện tại (`pricing.days` đã có).
3. **Hạn chủ đồ phản hồi / hạn thanh toán:** chỉ còn `ownerResponseHours` / `paymentHours`, bỏ trần "hết ngày bắt đầu" (`endOfStartDay`).
4. **Hạn gửi hàng (đề xuất của Claude, bạn sửa nếu cần):** setting mới `rental.shipHours` (mặc định 48h) tính từ lúc thanh toán. Thay quy tắc cũ "tới ngày bắt đầu mà chưa gửi thì người thuê huỷ miễn phí": quá hạn gửi hàng mà chưa gửi thì người thuê huỷ không mất phí; trước hạn thì vẫn mất `cancelFeeRate` như cũ. Không tự huỷ đơn khi quá hạn (chỉ mở quyền huỷ miễn phí), để giữ phạm vi nhỏ.
5. **Nhận đồ (`receive` và tự xác nhận `RECEIPT_CONFIRM`):** ghi `period` như mục A, rồi đặt timer `RETURN_REMINDER` theo `period.endDate` mới. Phí trễ, nhắc trả, quá hạn giữ nguyên logic.
6. **Đơn cũ:** đơn đã có `period` từ trước giữ nguyên cách tính cũ (không ghi đè `period` khi nhận nếu đơn được tạo theo kiểu cũ).

## Những chỗ bị ảnh hưởng (để người làm lập kế hoạch)

- Model `RentalOrder`: `period` không bắt buộc (chỉ có sau khi nhận); cần cách phân biệt đơn mới/cũ (ví dụ cờ hoặc dựa vào việc `period` có từ lúc tạo).
- `rental-time.ts` (`assertBookablePeriod`, `suggestFreeRange`, `ownerResponseDue`, `paymentDue`, `endOfStartDay`), `rental-cancel-policy.ts`, `rental-system.service.ts`, `rental-order.service.ts` (quote, create, accept, receive), `rental-order.repository.ts` (`findOccupied` → kiểm tra có đơn hoạt động), validation, mapper/DTO (`period` có thể chưa có), OpenAPI, `system-settings` (thêm `shipHours`).
- `atlas-toy-catalog.repository.ts` (lịch bận của món đồ chơi) và `ai-advisor.repository.ts` (lọc đơn đang thuê theo `period`): đổi sang trạng thái "đang được thuê" theo đơn hoạt động.
- Frontend: `rental-booking-card.tsx` đổi từ chọn khoảng ngày sang chọn số ngày, hiện trạng thái "đang được thuê"; `rental-request-api.ts`; các chỗ hiển thị ngày thuê (`rental-parts.tsx`, `rental-display.ts`) hiện "Bắt đầu khi nhận hàng · N ngày" khi chưa có `period`.
- Tests backend và frontend liên quan; tài liệu `server/docs/api/` cho rental.

## Để người làm tự quyết

Tên field/cờ phân biệt đơn cũ, mã lỗi cụ thể, cách trình bày ô chọn số ngày.
